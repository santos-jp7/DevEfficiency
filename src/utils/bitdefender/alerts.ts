import { Op } from 'sequelize'

import BitdefenderLicense from '../../models/BitdefenderLicense'
import BitdefenderLicenseType from '../../models/BitdefenderLicenseType'
import BitdefenderAlert from '../../models/BitdefenderAlert'
import Client from '../../models/Client'
import Ticket from '../../models/Ticket'
import TicketMessage from '../../models/TicketMessage'
import { nowInBusinessTimezone } from '../payablesAlert'
import { parseEmails, sendAlertEmail } from '../resendMail'
import { emailLayout, infoBox } from '../emailTemplates'
import { changeStatus } from '../tickets'
import { bitdefenderSettings, isBitdefenderEnabled } from './settings'
import { available, currentMilestone, daysUntil, gravidadeOf } from './schedule'

const OPEN_TICKET_STATUSES = ['Aberto', 'Em análise', 'Aguardando cliente', 'Respondido']
const br = (iso: string) => iso.split('-').reverse().join('/')

export type AlertRunResult = { skipped?: string; expired: number; alerts: number; tickets: number }

function licenseLabel(license: any): string {
    return [license.BitdefenderLicenseType?.name, license.description].filter(Boolean).join(' — ') || `Licença #${license.id}`
}

// Um chamado de renovação por licença e vencimento: reaproveita o que estiver aberto; senão abre outro.
// Criado direto no modelo (e não por createTicket) para NÃO mandar e-mail ao cliente: é tarefa interna da equipe.
async function renewalTicket(license: any, daysLeft: number, text: string): Promise<{ ticket: Ticket; created: boolean }> {
    const existing = await Ticket.findOne({
        where: { BitdefenderLicenseId: license.id, status: { [Op.in]: OPEN_TICKET_STATUSES } } as any,
        order: [['id', 'DESC']],
    })
    if (existing) {
        await TicketMessage.create({ TicketId: existing.id, author_type: 'sistema', body: text, internal: true })
        const gravidade = gravidadeOf(daysLeft)
        if (existing.gravidade !== gravidade) await existing.update({ gravidade })
        return { ticket: existing, created: false }
    }

    const ticket = await Ticket.create({
        subject: `Renovação Bitdefender: ${licenseLabel(license)} vence em ${br(license.expiresAt)}`.slice(0, 160),
        description: text,
        type: 'Solicitação',
        gravidade: gravidadeOf(daysLeft),
        channel: 'Manual',
        ClientId: license.ClientId,
        BitdefenderLicenseId: license.id,
    } as any)
    await TicketMessage.create({ TicketId: ticket.id, author_type: 'sistema', body: text, internal: true })
    return { ticket, created: true }
}

// Rotina diária (idempotente): marca vencidas como "Expirada" e dispara o alerta do marco atual de cada licença.
export async function runBitdefenderAlerts(options: { today?: string } = {}): Promise<AlertRunResult> {
    const result: AlertRunResult = { expired: 0, alerts: 0, tickets: 0 }
    if (!(await isBitdefenderEnabled())) return { ...result, skipped: 'Módulo Bitdefender desativado.' }

    const settings = await bitdefenderSettings()
    const today = options.today || nowInBusinessTimezone().date

    // Vencidas viram "Expirada" (renovar = atualizar a data e voltar para "Ativa").
    const [expired] = await BitdefenderLicense.update(
        { status: 'Expirada' },
        { where: { status: 'Ativa', expiresAt: { [Op.lt]: today } } },
    )
    result.expired = expired

    const licenses = await BitdefenderLicense.findAll({
        where: { status: 'Ativa', auto_renew: false },
        include: [Client, BitdefenderLicenseType],
    })

    const fired: { license: any; days: number; daysLeft: number; ticketId: number | null }[] = []

    for (const license of licenses as any[]) {
        try {
            if (!license.expiresAt) continue
            const daysLeft = daysUntil(license.expiresAt, today)
            const milestone = currentMilestone(daysLeft, settings.alert_days)
            if (milestone === null) continue

            const [alert, created] = await BitdefenderAlert.findOrCreate({
                where: { BitdefenderLicenseId: license.id, expiresAt: license.expiresAt, days_before: milestone },
                defaults: {
                    BitdefenderLicenseId: license.id,
                    expiresAt: license.expiresAt,
                    days_before: milestone,
                    message: `${license.Client?.name || 'Cliente'}: ${licenseLabel(license)} (${license.quantity} ${
                        license.BitdefenderLicenseType?.unit || 'licenças'
                    }) vence em ${daysLeft} dia(s) — ${br(license.expiresAt)}.`,
                },
            })
            if (!created) continue
            result.alerts++

            let ticketId: number | null = null
            if (settings.alert_ticket) {
                const stock = await BitdefenderLicense.findAll({
                    where: { ClientId: license.ClientId, BitdefenderLicenseTypeId: license.BitdefenderLicenseTypeId, status: 'Disponível' },
                    order: [['id', 'ASC']],
                })
                const stockText = stock.length
                    ? `\nLicença(s) disponível(is) em estoque para ativar no vencimento: ${stock
                          .map((l) => `#${l.id} (${l.duration_months ? `${l.duration_months} meses, ` : ''}${l.quantity} un.)`)
                          .join(', ')}.`
                    : '\nNenhuma licença disponível em estoque para este cliente/tipo: providenciar renovação.'
                const text = `Alerta automático de ${milestone} dias: ${alert.message}\nEm uso: ${license.used} de ${license.quantity} (livres: ${available(
                    license.quantity,
                    license.used,
                )}).${stockText}`
                const { ticket, created: newTicket } = await renewalTicket(license, daysLeft, text)
                ticketId = ticket.id
                if (newTicket) result.tickets++
                await alert.update({ TicketId: ticket.id })
            }
            fired.push({ license, days: milestone, daysLeft, ticketId })
        } catch (err) {
            console.error(`[bitdefender] erro no alerta da licença #${license.id}`, err)
        }
    }

    if (fired.length) await emailTeam(fired, settings.alert_email, today)
    return result
}

async function emailTeam(fired: { license: any; days: number; daysLeft: number; ticketId: number | null }[], rawTo: string, today: string) {
    const to = parseEmails(rawTo)
    if (!to.length) return
    try {
        const rows = fired
            .sort((a, b) => a.daysLeft - b.daysLeft)
            .map(
                (f) => `<tr style="border-bottom:1px solid #eee">
            <td style="padding:6px 8px">${f.license.Client?.name || '-'}</td>
            <td style="padding:6px 8px">${licenseLabel(f.license)}</td>
            <td style="padding:6px 8px">${f.license.used}/${f.license.quantity}</td>
            <td style="padding:6px 8px;white-space:nowrap">${br(f.license.expiresAt)} (${f.daysLeft}d)</td>
            <td style="padding:6px 8px">${f.ticketId ? `#${f.ticketId}` : '-'}</td></tr>`,
            )
            .join('')
        const html = emailLayout({
            title: 'Licenças Bitdefender a vencer',
            greeting: 'Equipe,',
            body: `${infoBox([['Data', br(today)], ['Alertas', String(fired.length)]])}
            <table style="border-collapse:collapse;width:100%;font-size:14px">
                <tr style="background:#f4f4f4;text-align:left"><th style="padding:6px 8px">Cliente</th><th style="padding:6px 8px">Licença</th>
                <th style="padding:6px 8px">Uso</th><th style="padding:6px 8px">Vencimento</th><th style="padding:6px 8px">Chamado</th></tr>${rows}
            </table>`,
            accent: '#c0392b',
        })
        await sendAlertEmail({ to, subject: `[Bitdefender] ${fired.length} licença(s) a vencer`, html })
        await BitdefenderAlert.update(
            { email_sent: true },
            { where: { BitdefenderLicenseId: fired.map((f) => f.license.id), days_before: fired.map((f) => f.days), email_sent: false } },
        )
    } catch (err) {
        console.error('[bitdefender] falha ao enviar e-mail de alerta', err)
    }
}

// Resolve os chamados abertos da licença (renovação concluída). Devolve quantos foram resolvidos.
export async function resolveRenewalTickets(licenseId: number, note: string, author: string | null = null): Promise<number> {
    const open = await Ticket.findAll({ where: { BitdefenderLicenseId: licenseId, status: { [Op.in]: OPEN_TICKET_STATUSES } } as any })
    let resolved = 0
    for (const t of open) {
        try {
            await changeStatus(t, 'Resolvido', note, author)
            resolved++
        } catch (err) {
            console.error(`[bitdefender] falha ao resolver o chamado #${t.id}`, err)
        }
    }
    return resolved
}
