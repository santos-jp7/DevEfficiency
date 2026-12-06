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
            })
            result.synced++
        } catch (err: any) {
            result.errors.push({ id: license.id, message: err?.message || String(err) })
        }
    }
    return result
}
