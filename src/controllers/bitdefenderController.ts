import { FastifyRequest, FastifyReply } from 'fastify'
import { Op } from 'sequelize'

import BitdefenderLicense, { BITDEFENDER_LICENSE_STATUSES } from '../models/BitdefenderLicense'
import BitdefenderLicenseType from '../models/BitdefenderLicenseType'
import BitdefenderAlert from '../models/BitdefenderAlert'
import Client from '../models/Client'
import Ticket from '../models/Ticket'
import { TicketError, changeStatus, createTicket } from '../utils/tickets'
import { nowInBusinessTimezone } from '../utils/payablesAlert'
import { bitdefenderSettings, isBitdefenderEnabled } from '../utils/bitdefender/settings'
import { available, daysUntil, expiryFor, suggestedStart, urgencyOf } from '../utils/bitdefender/schedule'
import { resolveRenewalTickets, runBitdefenderAlerts } from '../utils/bitdefender/alerts'
import { syncGravityZone, testGravityZone } from '../utils/bitdefender/gravityzone'
import seedBitdefenderTypes from '../seeds/bitdefenderTypesSeed'
import BitdefenderCompany from '../models/BitdefenderCompany'
import { discoverCompanies, importCompanyLicense, listCompanies } from '../utils/bitdefender/companies'
import { BitdefenderError } from '../utils/bitdefender/settings'

type Req = FastifyRequest<{ Params: { id: string }; Querystring: Record<string, any>; Body: Record<string, any> }>

const isDate = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)

// Campos calculados que a tela usa (dias restantes, disponíveis, urgência).
function present(license: BitdefenderLicense, today: string) {
    const json: any = license.toJSON()
    const days_left = license.expiresAt ? daysUntil(license.expiresAt, today) : null
    return {
        ...json,
        days_left,
        available: available(license.quantity, license.used),
        urgency: days_left === null || license.status !== 'Ativa' ? 'ok' : urgencyOf(days_left),
    }
}

function pickLicense(b: Record<string, any>) {
    const data: Record<string, any> = {}
    for (const k of [
        'description', 'license_key', 'quantity', 'used', 'status', 'startsAt', 'expiresAt', 'duration_months', 'auto_renew', 'notes',
        'ClientId', 'BitdefenderLicenseTypeId', 'SubscriptionId', 'gravityzone_company_id',
    ])
        if (b[k] !== undefined) data[k] = b[k] === '' ? null : b[k]
    return data
}

function validateLicense(data: Record<string, any>, creating: boolean): string | null {
    if (creating && !data.ClientId) return 'Informe o cliente.'
    if (creating && !data.BitdefenderLicenseTypeId) return 'Informe o tipo de licença.'
    // Disponível (em estoque) não tem vencimento ainda: basta a vigência em meses, usada na ativação.
    const stock = data.status === 'Disponível'
    if (creating && !stock && !data.expiresAt) return 'Informe a data de vencimento.'
    if (creating && stock && !data.expiresAt && !(Number(data.duration_months) > 0)) return 'Informe a vigência em meses da licença disponível (ex.: 12, 36).'
    if (data.expiresAt !== undefined && data.expiresAt !== null && !isDate(data.expiresAt)) return 'Data de vencimento inválida.'
    if (data.duration_months !== undefined && data.duration_months !== null && !(Number.isInteger(Number(data.duration_months)) && Number(data.duration_months) > 0 && Number(data.duration_months) <= 120))
        return 'Vigência inválida (meses).'
    if (data.startsAt && !isDate(data.startsAt)) return 'Data de início inválida.'
    if (data.status && !(BITDEFENDER_LICENSE_STATUSES as readonly string[]).includes(data.status)) return 'Status inválido.'
    for (const k of ['quantity', 'used'])
        if (data[k] !== undefined && (!Number.isInteger(Number(data[k])) || Number(data[k]) < 0)) return `Quantidade inválida (${k}).`
    if (creating && !(Number(data.quantity) > 0)) return 'Informe a quantidade contratada.'
    return null
}

// Licença atual (mesmo cliente e tipo) que a Disponível vai suceder, e as datas sugeridas.
async function activationPlan(license: BitdefenderLicense) {
    const today = nowInBusinessTimezone().date
    const current = await BitdefenderLicense.findOne({
        where: {
            id: { [Op.ne]: license.id },
            ClientId: license.ClientId,
            BitdefenderLicenseTypeId: license.BitdefenderLicenseTypeId,
            status: { [Op.in]: ['Ativa', 'Expirada'] },
            expiresAt: { [Op.ne]: null },
        } as any,
        order: [['expiresAt', 'DESC']],
    })
    const startsAt = suggestedStart(current?.expiresAt, today)
    return {
        current: current ? { id: current.id, status: current.status, expiresAt: current.expiresAt } : null,
        startsAt,
        expiresAt: license.duration_months ? expiryFor(startsAt, license.duration_months) : license.expiresAt,
        duration_months: license.duration_months,
    }
}

class bitdefenderController {
    // Bloqueia todas as rotas do módulo quando bitdefender_enabled != true (as outras empresas nem enxergam).
    static async guard(req: FastifyRequest, res: FastifyReply) {
        if (!(await isBitdefenderEnabled()))
            return res.status(404).send({ message: 'Módulo Bitdefender desativado. Ative em Configurações (bitdefender_enabled = true).' })
    }

    static async settings(req: Req, res: FastifyReply) {
        return res.send(await bitdefenderSettings())
    }

    // ── Tipos de licença ──────────────────────────────────────
    static async types(req: Req, res: FastifyReply) {
        await seedBitdefenderTypes()
        const where = req.query.all ? {} : { active: true }
        return res.send(await BitdefenderLicenseType.findAll({ where, order: [['name', 'ASC']] }))
    }

    static async storeType(req: Req, res: FastifyReply) {
        const { name, description, sku, unit, gravityzone_product_code, active, is_addon } = req.body
        if (!name?.trim()) return res.status(400).send({ message: 'Informe o nome do tipo de licença.' })
        return res.send(
            await BitdefenderLicenseType.create({ name: name.trim(), description, sku, unit: unit || 'endpoints', gravityzone_product_code, active, is_addon: !!is_addon }),
        )
    }

    static async updateType(req: Req, res: FastifyReply) {
        const type = await BitdefenderLicenseType.findByPk(req.params.id)
        if (!type) return res.status(404).send({ message: 'Tipo não encontrado.' })
        const { name, description, sku, unit, gravityzone_product_code, active, is_addon } = req.body
        await type.update({ name: name ?? type.name, description, sku, unit, gravityzone_product_code, active, ...(is_addon !== undefined ? { is_addon: !!is_addon } : {}) })
        return res.send(type)
    }

    static async destroyType(req: Req, res: FastifyReply) {
        const type = await BitdefenderLicenseType.findByPk(req.params.id)
        if (!type) return res.status(404).send({ message: 'Tipo não encontrado.' })
        if (await BitdefenderLicense.count({ where: { BitdefenderLicenseTypeId: type.id } })) {
            await type.update({ active: false })
            return res.send({ message: 'Tipo em uso: foi apenas desativado.', type })
        }
        await type.destroy()
        return res.send({ message: 'Tipo excluído.' })
    }

    // ── Licenças ──────────────────────────────────────────────
    static async index(req: Req, res: FastifyReply) {
        const { ClientId, status, BitdefenderLicenseTypeId, expiring, q } = req.query
        const today = nowInBusinessTimezone().date

        const where: any = {}
        if (ClientId) where.ClientId = ClientId
        if (BitdefenderLicenseTypeId) where.BitdefenderLicenseTypeId = BitdefenderLicenseTypeId
        if (status) where.status = { [Op.in]: String(status).split(',') }
        if (expiring) {
            const limit = new Date(`${today}T00:00:00Z`)
            limit.setUTCDate(limit.getUTCDate() + Number(expiring))
            where.expiresAt = { [Op.lte]: limit.toISOString().slice(0, 10) }
        }
        if (q)
            where[Op.or] = [
                { description: { [Op.like]: `%${q}%` } },
                { license_key: { [Op.like]: `%${q}%` } },
                { '$Client.name$': { [Op.like]: `%${q}%` } },
            ]

        const rows = await BitdefenderLicense.findAll({
            where,
            include: [{ model: Client, attributes: ['id', 'name'] }, BitdefenderLicenseType],
            order: [['expiresAt', 'ASC']],
        })
        return res.send(rows.map((r) => present(r, today)))
    }

    static async show(req: Req, res: FastifyReply) {
        const license = await BitdefenderLicense.findByPk(req.params.id, {
            include: [{ model: Client, attributes: ['id', 'name'] }, BitdefenderLicenseType],
        })
        if (!license) return res.status(404).send({ message: 'Licença não encontrada.' })

        const [alerts, tickets] = await Promise.all([
            BitdefenderAlert.findAll({ where: { BitdefenderLicenseId: license.id }, order: [['id', 'DESC']] }),
            Ticket.findAll({ where: { BitdefenderLicenseId: license.id } as any, order: [['id', 'DESC']] }),
        ])
        return res.send({ ...present(license, nowInBusinessTimezone().date), alerts, tickets })
    }

    static async store(req: Req, res: FastifyReply) {
        const data = pickLicense(req.body)
        const error = validateLicense(data, true)
        if (error) return res.status(400).send({ message: error })
        if (!(await Client.findByPk(data.ClientId))) return res.status(400).send({ message: 'Cliente não encontrado.' })
        if (!(await BitdefenderLicenseType.findByPk(data.BitdefenderLicenseTypeId))) return res.status(400).send({ message: 'Tipo não encontrado.' })
        return res.send(await BitdefenderLicense.create(data as any))
    }

    static async update(req: Req, res: FastifyReply) {
        const license = await BitdefenderLicense.findByPk(req.params.id)
        if (!license) return res.status(404).send({ message: 'Licença não encontrada.' })
        const data = pickLicense(req.body)
        const error = validateLicense(data, false)
        if (error) return res.status(400).send({ message: error })
        // Vencimento novo no futuro reativa a licença expirada.
        if (data.status && data.status !== 'Disponível' && !(data.expiresAt ?? license.expiresAt))
            return res.status(400).send({ message: 'Informe o vencimento (ou use "Ativar" para calcular pela vigência).' })
        if (data.expiresAt && license.status === 'Expirada' && !data.status && data.expiresAt >= nowInBusinessTimezone().date) data.status = 'Ativa'
        await license.update(data)
        return res.send(license)
    }

    static async destroy(req: Req, res: FastifyReply) {
        const license = await BitdefenderLicense.findByPk(req.params.id)
        if (!license) return res.status(404).send({ message: 'Licença não encontrada.' })
        await BitdefenderAlert.destroy({ where: { BitdefenderLicenseId: license.id } })
        await Ticket.update({ BitdefenderLicenseId: null } as any, { where: { BitdefenderLicenseId: license.id } as any })
        await license.destroy()
        return res.send({ message: 'Licença excluída.' })
    }

    // Renovação: novo vencimento (e opcionalmente nova quantidade). Os marcos de alerta reiniciam para o novo ciclo
    // e o chamado de renovação aberto recebe a nota e é resolvido.
    static async renew(req: Req, res: FastifyReply) {
        const license = await BitdefenderLicense.findByPk(req.params.id)
        if (!license) return res.status(404).send({ message: 'Licença não encontrada.' })
        const { expiresAt, quantity, resolve_ticket = true } = req.body
        if (license.status === 'Disponível') return res.status(400).send({ message: 'Licença disponível: use "Ativar".' })
        if (!isDate(expiresAt) || (license.expiresAt && expiresAt <= license.expiresAt)) return res.status(400).send({ message: 'Informe um vencimento posterior ao atual.' })

        const previous = license.expiresAt
        await license.update({ expiresAt, status: 'Ativa', ...(quantity ? { quantity: Number(quantity) } : {}) })

        if (resolve_ticket)
            await resolveRenewalTickets(license.id, `Licença renovada: vencimento de ${previous} para ${expiresAt}.`, (req as any).__user?.user?.username || null)
        return res.send(license)
    }

    // Ativa uma licença Disponível. Início padrão: dia seguinte ao vencimento da licença atual do mesmo cliente e tipo
    // (a que está Ativa, ou a última Expirada); vencimento = início + vigência. Os dois podem ser informados.
    static async activationPreview(req: Req, res: FastifyReply) {
        const license = await BitdefenderLicense.findByPk(req.params.id)
        if (!license) return res.status(404).send({ message: 'Licença não encontrada.' })
        return res.send(await activationPlan(license))
    }

    static async activate(req: Req, res: FastifyReply) {
        const license = await BitdefenderLicense.findByPk(req.params.id)
        if (!license) return res.status(404).send({ message: 'Licença não encontrada.' })
        if (license.status !== 'Disponível') return res.status(400).send({ message: 'Só licenças com status "Disponível" podem ser ativadas.' })

        const plan = await activationPlan(license)
        const startsAt = req.body?.startsAt || plan.startsAt
        if (!isDate(startsAt)) return res.status(400).send({ message: 'Data de início inválida.' })
        const expiresAt = req.body?.expiresAt || (license.duration_months ? expiryFor(startsAt, license.duration_months) : license.expiresAt)
        if (!isDate(expiresAt) || expiresAt < startsAt) return res.status(400).send({ message: 'Informe o vencimento ou a vigência em meses.' })

        await license.update({ status: 'Ativa', startsAt, expiresAt, activatedAt: new Date() })
        return res.send(license)
    }

    // Abre um chamado (base de chamados do sistema) vinculado à licença.
    static async openTicket(req: Req, res: FastifyReply) {
        const license = await BitdefenderLicense.findByPk(req.params.id, { include: [BitdefenderLicenseType] })
        if (!license) return res.status(404).send({ message: 'Licença não encontrada.' })
        const b = req.body
        try {
            const ticket = await createTicket({
                subject: b.subject || `Bitdefender: ${(license as any).BitdefenderLicenseType?.name || 'licença'} #${license.id}`,
                description: b.description || null,
                type: b.type || 'Solicitação',
                gravidade: b.gravidade || null,
                ClientId: license.ClientId,
                ContactId: b.ContactId || null,
                requester_name: b.requester_name || null,
                requester_email: b.requester_email || null,
            })
            await ticket.update({ BitdefenderLicenseId: license.id } as any)
            return res.send(ticket)
        } catch (err) {
            if (err instanceof TicketError) return res.status(400).send({ message: err.message })
            throw err
        }
    }

    // Visão por cliente: contratadas, em uso, disponíveis, ativas e a vencer.
    static async summary(req: Req, res: FastifyReply) {
        const today = nowInBusinessTimezone().date
        const where: any = req.query.ClientId ? { ClientId: req.query.ClientId } : {}
        const licenses = await BitdefenderLicense.findAll({ where, include: [{ model: Client, attributes: ['id', 'name'] }, BitdefenderLicenseType], order: [['id', 'ASC']] })

        const totals = { licenses: 0, active: 0, stock: 0, stock_quantity: 0, expired: 0, expiring_30: 0, expiring_90: 0, quantity: 0, used: 0, available: 0 }
        const byClient = new Map<number, any>()
        const byType = new Map<number, any>()

        for (const l of licenses as any[]) {
            const days = l.expiresAt ? daysUntil(l.expiresAt, today) : Infinity
            const isActive = l.status === 'Ativa'
            const c = byClient.get(l.ClientId) || { ClientId: l.ClientId, name: l.Client?.name, licenses: 0, active: 0, stock: 0, stock_quantity: 0, stock_by_type: [] as any[], quantity: 0, used: 0, available: 0, next_expiration: null, expiring_90: 0 }
            const t = byType.get(l.BitdefenderLicenseTypeId) || { id: l.BitdefenderLicenseTypeId, name: l.BitdefenderLicenseType?.name, unit: l.BitdefenderLicenseType?.unit, quantity: 0, used: 0, available: 0 }

            totals.licenses++
            c.licenses++
            if (l.status === 'Expirada') totals.expired++
            if (l.status === 'Disponível') {
                totals.stock++
                totals.stock_quantity += l.quantity
                c.stock++
                c.stock_quantity += l.quantity
                // Períodos de tipos diferentes não se somam: o estoque é agrupado por tipo, na ordem de ativação.
                let group = c.stock_by_type.find((g: any) => g.BitdefenderLicenseTypeId === l.BitdefenderLicenseTypeId)
                if (!group) {
                    group = { BitdefenderLicenseTypeId: l.BitdefenderLicenseTypeId, name: l.BitdefenderLicenseType?.name, count: 0, quantity: 0, months: [] as number[], total_months: 0 }
                    c.stock_by_type.push(group)
                }
                group.count++
                group.quantity += l.quantity
                if (l.duration_months) {
                    group.months.push(l.duration_months)
                    group.total_months += l.duration_months
                }
            }
            if (isActive) {
                totals.active++
                c.active++
                for (const target of [totals, c, t]) {
                    target.quantity += l.quantity
                    target.used += l.used
                    target.available += available(l.quantity, l.used)
                }
                if (days <= 30) totals.expiring_30++
                if (days <= 90) {
                    totals.expiring_90++
                    c.expiring_90++
                }
                if (l.expiresAt && (!c.next_expiration || l.expiresAt < c.next_expiration)) c.next_expiration = l.expiresAt
            }
            byClient.set(l.ClientId, c)
            byType.set(l.BitdefenderLicenseTypeId, t)
        }

        return res.send({ totals, clients: [...byClient.values()].sort((a, b) => a.name?.localeCompare(b.name)), types: [...byType.values()] })
    }

    // ── Notificações (alertas disparados) ─────────────────────
    static async notifications(req: Req, res: FastifyReply) {
        const where: any = req.query.all ? {} : { read_at: null }
        const rows = await BitdefenderAlert.findAll({
            where,
            include: [{ model: BitdefenderLicense, attributes: ['id', 'ClientId', 'expiresAt', 'status'] }],
            order: [['id', 'DESC']],
            limit: 100,
        })
        return res.send({ unread: await BitdefenderAlert.count({ where: { read_at: null } }), data: rows })
    }

    static async readNotification(req: Req, res: FastifyReply) {
        await BitdefenderAlert.update({ read_at: new Date() }, { where: { id: req.params.id, read_at: null } })
        return res.send({ ok: true })
    }

    static async readAllNotifications(req: Req, res: FastifyReply) {
        await BitdefenderAlert.update({ read_at: new Date() }, { where: { read_at: null } })
        return res.send({ ok: true })
    }

    static async runAlerts(req: Req, res: FastifyReply) {
        return res.send(await runBitdefenderAlerts())
    }

    static async testGravityZone(req: Req, res: FastifyReply) {
        return res.send(await testGravityZone())
    }

    // ── Empresas do GravityZone ───────────────────────────────
    static async companies(req: Req, res: FastifyReply) {
        return res.send(await listCompanies())
    }

    static async discoverCompanies(req: Req, res: FastifyReply) {
        return res.send(await discoverCompanies())
    }

    // Vincula (ou desvincula, ClientId null) a empresa a um cliente; também marca/desmarca "ignorar".
    static async updateCompany(req: Req, res: FastifyReply) {
        const company = await BitdefenderCompany.findByPk(req.params.id)
        if (!company) return res.status(404).send({ message: 'Empresa não encontrada.' })
        const data: any = {}
        if (req.body.ClientId !== undefined) {
            const id = req.body.ClientId || null
            if (id && !(await Client.findByPk(id))) return res.status(400).send({ message: 'Cliente não encontrado.' })
            data.ClientId = id
            data.match_source = id ? 'manual' : null
        }
        if (req.body.ignored !== undefined) data.ignored = !!req.body.ignored
        await company.update(data)
        return res.send(company)
    }

    static async importCompany(req: Req, res: FastifyReply) {
        try {
            return res.send(await importCompanyLicense(Number(req.params.id), Number(req.body?.BitdefenderLicenseTypeId)))
        } catch (err) {
            if (err instanceof BitdefenderError) return res.status(400).send({ message: err.message })
            throw err
        }
    }

    static async syncGravityZone(req: Req, res: FastifyReply) {
        return res.send(await syncGravityZone({ licenseId: req.body?.licenseId ? Number(req.body.licenseId) : undefined }))
    }
}

export default bitdefenderController
