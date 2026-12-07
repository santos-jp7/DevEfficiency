import { Op } from 'sequelize'

import BitdefenderLicense from '../../models/BitdefenderLicense'
import BitdefenderLicenseType from '../../models/BitdefenderLicenseType'
import { GravityZoneClient, GzLicenseInfo } from '../../providers/GravityZone'
import { bitdefenderSettings } from './settings'
import { resolveRenewalTickets } from './alerts'

// Normaliza a data do GravityZone ("2027-03-01T00:00:00" / ISO) para YYYY-MM-DD.
const toDate = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null)

export type SyncResult = {
    skipped?: string
    synced: number
    errors: { id: number; message: string }[]
    // Empresas cuja licença não pôde ser casada com nenhuma licença ativa daqui (ex.: duas candidatas).
    unmatched: { companyId: string; message: string }[]
    tickets_resolved: number
}

// A API devolve UMA licença por empresa (a principal). Ela só atualiza a licença daqui que for a mesma:
//   1) status Ativa (Disponível, Suspensa, Cancelada e Expirada não são tocadas — Expirada volta a Ativa se casar pela chave);
//   2) tipo que não é add-on;
//   3) a chave bate (license_key ou gravityzone_license_key); sem chave igual, só se houver UMA única candidata.
// Quando o vencimento vindo do GravityZone é posterior ao daqui, o chamado de renovação aberto é resolvido.
export async function syncGravityZone(options: { licenseId?: number } = {}): Promise<SyncResult> {
    const result: SyncResult = { synced: 0, errors: [], unmatched: [], tickets_resolved: 0 }
    const settings = await bitdefenderSettings()
    if (!settings.enabled) return { ...result, skipped: 'Módulo Bitdefender desativado.' }

    const client = new GravityZoneClient(settings.gravityzone.api_url)
    if (!client.configured) return { ...result, skipped: 'Defina GRAVITYZONE_API_KEY para sincronizar.' }

    let companies: string[]
    if (options.licenseId) {
        const one = await BitdefenderLicense.findByPk(options.licenseId)
        companies = one?.gravityzone_company_id ? [one.gravityzone_company_id] : []
    } else {
        const rows = await BitdefenderLicense.findAll({ attributes: ['gravityzone_company_id'], where: { gravityzone_company_id: { [Op.ne]: null } } as any })
        companies = [...new Set(rows.map((r) => r.gravityzone_company_id as string).filter(Boolean))]
    }

    for (const companyId of companies) {
        const candidates = (await BitdefenderLicense.findAll({
            where: { gravityzone_company_id: companyId, status: { [Op.in]: ['Ativa', 'Expirada'] } },
            include: [BitdefenderLicenseType],
            order: [['id', 'ASC']],
        })).filter((l: any) => !l.BitdefenderLicenseType?.is_addon)

        let info: GzLicenseInfo
        try {
            info = await client.getLicenseInfo(companyId)
        } catch (err: any) {
            const message = `${describeError(err)} [${client.endpoint}]`
            for (const l of candidates) {
                result.errors.push({ id: l.id, message })
                await l.update({ gravityzone_last_error: message.slice(0, 500) }).catch(() => {})
            }
            if (!candidates.length) result.unmatched.push({ companyId, message })
            console.error(`[bitdefender] GravityZone: companyId ${companyId}: ${message}`)
            continue
        }

        const key = String(info?.licenseKey || '').toUpperCase()
        const byKey = key ? candidates.filter((l) => [l.license_key, l.gravityzone_license_key].some((k) => k && k.toUpperCase() === key)) : []
        const active = candidates.filter((l) => l.status === 'Ativa')
        const target = byKey.length === 1 ? byKey[0] : byKey.length === 0 && active.length === 1 ? active[0] : null

        if (!target) {
            result.unmatched.push({
                companyId,
                message: candidates.length
                    ? `${candidates.length} licenças candidatas para a chave ${key || '(sem chave)'}: preencha a chave da licença correta.`
                    : 'Nenhuma licença Ativa (não add-on) vinculada a esta empresa.',
            })
            continue
        }

        const expiresAt = toDate(info?.expiryDate)
        const previous = target.expiresAt
        const today = new Date().toISOString().slice(0, 10)
        await target.update({
            source: 'GravityZone',
            quantity: Number(info?.totalSlots ?? target.quantity),
            used: Number(info?.usedSlots ?? target.used),
            ...(expiresAt ? { expiresAt } : {}),
            ...(expiresAt && target.status === 'Expirada' && expiresAt >= today ? { status: 'Ativa' as const } : {}),
            ...(!target.license_key && key ? { license_key: key } : {}),
            gravityzone_license_key: key || target.gravityzone_license_key,
            gravityzone_payload: info as object,
            gravityzone_synced_at: new Date(),
            gravityzone_last_error: null,
        })
        result.synced++

        if (expiresAt && previous && expiresAt > previous)
            result.tickets_resolved += await resolveRenewalTickets(target.id, `Vencimento atualizado pelo GravityZone: ${previous} → ${expiresAt}.`)
    }
    return result
}

// Testa só a chave e o endereço: licença da própria conta (sem companyId).
export async function testGravityZone(): Promise<{ ok: boolean; endpoint: string; message: string; license?: unknown }> {
    const settings = await bitdefenderSettings()
    const client = new GravityZoneClient(settings.gravityzone.api_url)
    if (!client.configured) return { ok: false, endpoint: client.endpoint, message: 'GRAVITYZONE_API_KEY não definida no servidor.' }
    try {
        const license = await client.getLicenseInfo()
        return { ok: true, endpoint: client.endpoint, message: 'Conexão OK: chave aceita pelo GravityZone.', license }
    } catch (err) {
        return { ok: false, endpoint: client.endpoint, message: describeError(err) }
    }
}

// Mensagem legível: erro JSON-RPC do GravityZone, resposta HTTP (401/403/404...) ou falha de rede.
function describeError(err: any): string {
    if (err?.response) {
        const status = err.response.status
        const body = err.response.data
        const detail = body?.error?.data?.details || body?.error?.message || (typeof body === 'string' ? body.slice(0, 200) : JSON.stringify(body)?.slice(0, 200))
        const hint =
            status === 401 ? ' — chave recusada: confira se o endereço da API (gravityzone_api_url) é o "Endereço de acesso" mostrado no GravityZone junto da chave e se a chave tem o serviço Licensing' : status === 403 ? ' — a chave não tem o serviço Licensing habilitado' : status === 404 ? ' — confira gravityzone_api_url' : ''
        return `HTTP ${status}${hint}${detail ? `: ${detail}` : ''}`
    }
    if (err?.code && !err?.data) return `${err.code}: ${err.message}` // rede (ENOTFOUND, ECONNREFUSED, ETIMEDOUT...)
    const code = typeof err?.code === 'number' ? ` (código ${err.code})` : ''
    return `${err?.message || String(err)}${code}`
}
