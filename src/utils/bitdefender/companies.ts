import { Op } from 'sequelize'

import BitdefenderCompany from '../../models/BitdefenderCompany'
import BitdefenderLicense from '../../models/BitdefenderLicense'
import BitdefenderLicenseType from '../../models/BitdefenderLicenseType'
import Client from '../../models/Client'
import { GravityZoneClient } from '../../providers/GravityZone'
import { bitdefenderSettings, BitdefenderError } from './settings'

const toDate = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null)

// Nome comparável: sem acento, caixa, pontuação e sufixos societários (LTDA, ME, EIRELI, S/A...).
export function normalizeName(name: string): string {
    return String(name || '')
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toUpperCase()
        .replace(/[^A-Z0-9 ]+/g, ' ')
        .replace(/\b(LTDA|ME|EPP|EIRELI|S ?A|SA|CIA|COMPANHIA|MEI|SS|SLU)\b/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
}

// Cliente sugerido: nome (fantasia ou razão social) igual após normalizar; se não houver, um único cliente que
// contém o nome da empresa (ou vice-versa). Mais de uma possibilidade → sem sugestão (a equipe escolhe).
export function suggestClient(companyName: string, clients: { id: number; name?: string | null; corporate_name?: string | null }[]): number | null {
    const target = normalizeName(companyName)
    if (!target) return null
    const names = (c: any) => [c.name, c.corporate_name].map(normalizeName).filter(Boolean)
    const exact = clients.filter((c) => names(c).includes(target))
    if (exact.length === 1) return exact[0].id
    if (exact.length > 1) return null
    const partial = clients.filter((c) => names(c).some((n) => n.length >= 4 && target.length >= 4 && (n.includes(target) || target.includes(n))))
    return partial.length === 1 ? partial[0].id : null
}

export type DiscoverResult = { skipped?: string; found: number; created: number; linked: number; errors: string[] }

// Busca as empresas no GravityZone, guarda a licença de cada uma e sugere o cliente pelo nome.
// Vínculos confirmados (manual) nunca são trocados.
export async function discoverCompanies(): Promise<DiscoverResult> {
    const result: DiscoverResult = { found: 0, created: 0, linked: 0, errors: [] }
    const settings = await bitdefenderSettings()
    if (!settings.enabled) return { ...result, skipped: 'Módulo Bitdefender desativado.' }
    const gz = new GravityZoneClient(settings.gravityzone.api_url)
    if (!gz.configured) return { ...result, skipped: 'Defina GRAVITYZONE_API_KEY para buscar as empresas.' }

    const companies = await gz.listAllCompanies()
    result.found = companies.length
    const clients = await Client.findAll({ attributes: ['id', 'name', 'corporate_name'] })

    for (const c of companies) {
        let license: any = null
        let license_error: string | null = null
        try {
            license = await gz.getLicenseInfo(c.id)
        } catch (err: any) {
            license_error = String(err?.message || err).slice(0, 500)
            result.errors.push(`${c.name}: ${license_error}`)
        }

        const [row, created] = await BitdefenderCompany.findOrCreate({
            where: { gravityzone_company_id: c.id },
            defaults: { gravityzone_company_id: c.id, name: c.name },
        })
        if (created) result.created++

        const update: any = {
            name: c.name,
            discoveredAt: new Date(),
            license_error,
            ...(license
                ? {
                      license_key: license.licenseKey || null,
                      total_slots: license.totalSlots ?? null,
                      used_slots: license.usedSlots ?? null,
                      expiresAt: toDate(license.expiryDate),
                      license_payload: license,
                  }
                : {}),
        }
        // Já vinculada por licença cadastrada com este companyId → usa esse cliente.
        if (row.match_source !== 'manual') {
            const fromLicense = await BitdefenderLicense.findOne({ where: { gravityzone_company_id: c.id }, attributes: ['ClientId'] })
            const suggestion = fromLicense?.ClientId || suggestClient(c.name, clients as any)
            if (suggestion && suggestion !== row.ClientId) {
                update.ClientId = suggestion
                update.match_source = fromLicense ? 'manual' : 'auto'
                result.linked++
            }
        }
        await row.update(update)
    }
    return result
}

// Lista para a tela: empresa, licença no GravityZone, cliente vinculado e a licença daqui que corresponde.
export async function listCompanies() {
    const rows = await BitdefenderCompany.findAll({ include: [{ model: Client, attributes: ['id', 'name'] }], order: [['name', 'ASC']] })
    const licenses = await BitdefenderLicense.findAll({
        where: { gravityzone_company_id: { [Op.in]: rows.map((r) => r.gravityzone_company_id) } } as any,
        attributes: ['id', 'gravityzone_company_id', 'license_key', 'gravityzone_license_key', 'status', 'BitdefenderLicenseTypeId'],
    })
    return rows.map((r) => {
        const own = licenses.filter((l) => l.gravityzone_company_id === r.gravityzone_company_id)
        const key = (r.license_key || '').toUpperCase()
        const imported = own.find((l) => key && [l.license_key, l.gravityzone_license_key].some((k) => k && k.toUpperCase() === key)) || own.find((l) => l.status === 'Ativa')
        return { ...r.toJSON(), licenses: own.length, imported_license_id: imported?.id || null }
    })
}

// Cria a licença Ativa a partir da licença da empresa no GravityZone (ou só vincula, se já existir pela chave).
export async function importCompanyLicense(companyRowId: number, typeId: number) {
    const company = await BitdefenderCompany.findByPk(companyRowId)
    if (!company) throw new BitdefenderError('Empresa não encontrada.')
    if (!company.ClientId) throw new BitdefenderError('Vincule a empresa a um cliente antes de importar.')
    if (!company.expiresAt) throw new BitdefenderError('O GravityZone não retornou licença para esta empresa.')
    const type = await BitdefenderLicenseType.findByPk(typeId)
    if (!type) throw new BitdefenderError('Informe o tipo de licença.')

    const key = company.license_key || null
    // Mesma chave, licença não Disponível e de tipo que não é add-on (a sincronização antiga copiou a chave para add-ons).
    const existing = key
        ? ((await BitdefenderLicense.findAll({
              where: { [Op.or]: [{ license_key: key }, { gravityzone_license_key: key }], status: { [Op.ne]: 'Disponível' } } as any,
              include: [BitdefenderLicenseType],
              order: [['id', 'ASC']],
          })).find((l: any) => !l.BitdefenderLicenseType?.is_addon) || null)
        : null
    const data = {
        ClientId: company.ClientId,
        quantity: company.total_slots ?? 1,
        used: company.used_slots ?? 0,
        expiresAt: company.expiresAt,
        source: 'GravityZone' as const,
        gravityzone_company_id: company.gravityzone_company_id,
        gravityzone_license_key: key,
        gravityzone_payload: company.license_payload,
        gravityzone_synced_at: new Date(),
    }
    if (existing) {
        await existing.update(data)
        return { license: existing, created: false }
    }
    const license = await BitdefenderLicense.create({ ...data, license_key: key, BitdefenderLicenseTypeId: type.id, status: 'Ativa' } as any)
    return { license, created: true }
}
