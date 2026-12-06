import BitdefenderLicense from '../../models/BitdefenderLicense'
import { GravityZoneClient } from '../../providers/GravityZone'
import { bitdefenderSettings } from './settings'

export type SyncResult = { skipped?: string; synced: number; errors: { id: number; message: string }[] }

// Normaliza a data do GravityZone ("2027-03-01T00:00:00" / ISO) para YYYY-MM-DD.
const toDate = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null)

// Atualiza quantidade, uso e vencimento das licenças vinculadas a uma empresa do GravityZone
// (gravityzone_company_id preenchido). Campos locais (descrição, observações, tipo, cliente) não são tocados.
export async function syncGravityZone(options: { licenseId?: number } = {}): Promise<SyncResult> {
    const settings = await bitdefenderSettings()
    if (!settings.enabled) return { skipped: 'Módulo Bitdefender desativado.', synced: 0, errors: [] }

    const client = new GravityZoneClient(settings.gravityzone.api_url)
    if (!client.configured) return { skipped: 'Defina GRAVITYZONE_API_KEY para sincronizar.', synced: 0, errors: [] }

    const where: any = options.licenseId ? { id: options.licenseId } : {}
    const licenses = (await BitdefenderLicense.findAll({ where })).filter((l) => l.gravityzone_company_id)

    const result: SyncResult = { synced: 0, errors: [] }
    for (const license of licenses) {
        try {
            const info = await client.getLicenseInfo(license.gravityzone_company_id || undefined)
            const expiresAt = toDate(info?.expiryDate)
            await license.update({
                source: 'GravityZone',
                quantity: Number(info?.totalSlots ?? license.quantity),
                used: Number(info?.usedSlots ?? license.used),
                ...(expiresAt ? { expiresAt } : {}),
                ...(expiresAt && license.status === 'Expirada' && expiresAt >= new Date().toISOString().slice(0, 10) ? { status: 'Ativa' as const } : {}),
                gravityzone_license_key: (info?.licenseKey as string) || license.gravityzone_license_key,
                gravityzone_payload: info as object,
                gravityzone_synced_at: new Date(),
                gravityzone_last_error: null,
            })
            result.synced++
        } catch (err: any) {
            const message = `${describeError(err)} [${client.endpoint}]`
            result.errors.push({ id: license.id, message })
            await license.update({ gravityzone_last_error: message.slice(0, 500) }).catch(() => {})
            console.error(`[bitdefender] GravityZone: licença #${license.id} (companyId ${license.gravityzone_company_id}): ${message}`)
        }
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
