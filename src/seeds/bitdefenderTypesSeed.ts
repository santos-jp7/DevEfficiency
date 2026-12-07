import BitdefenderLicenseType from '../models/BitdefenderLicenseType'

// Tipos mais comuns do portfólio GravityZone. Só entram quando o catálogo está vazio (primeiro uso do módulo),
// então não aparecem para quem não liga o Bitdefender e não voltam se forem excluídos/desativados depois.
const DEFAULT_TYPES = [
    { name: 'GravityZone Business Security', unit: 'endpoints', description: 'Antimalware, firewall, controle de conteúdo e dispositivos para estações e servidores.' },
    { name: 'GravityZone Business Security Premium', unit: 'endpoints', description: 'Business Security + Risk Analytics, sandbox e proteção avançada contra ameaças.' },
    { name: 'GravityZone Business Security Enterprise', unit: 'endpoints', description: 'Premium + EDR/XDR.' },
    { name: 'GravityZone Elite', unit: 'endpoints', description: 'Linha anterior ao Premium (clientes legados).' },
    { name: 'GravityZone Ultra', unit: 'endpoints', description: 'Linha anterior ao Enterprise com EDR (clientes legados).' },
    { name: 'GravityZone EDR Cloud', unit: 'endpoints', description: 'Detecção e resposta em endpoints (add-on).' },
    { name: 'GravityZone Security for Email', unit: 'caixas de e-mail', description: 'Proteção de e-mail (Microsoft 365 / Google Workspace / Exchange).' },
    { name: 'GravityZone Security for Mobile', unit: 'dispositivos', description: 'Proteção para dispositivos móveis.' },
    { name: 'GravityZone Full Disk Encryption', unit: 'endpoints', description: 'Criptografia de disco (add-on).' },
    { name: 'GravityZone Patch Management', unit: 'endpoints', description: 'Gerenciamento de patches (add-on).' },
    { name: 'GravityZone Security for Virtualized Environments', unit: 'servidores', description: 'Proteção para ambientes virtualizados (por VM/servidor).' },
    { name: 'GravityZone Cloud MSP Security', unit: 'endpoints', description: 'Licenciamento mensal MSP por uso.' },
]

// Nomes dos add-ons do catálogo padrão (marcados como add-on uma única vez, quando a coluna é criada).
export const ADDON_TYPE_NAMES = ['GravityZone EDR Cloud', 'GravityZone Full Disk Encryption', 'GravityZone Patch Management']

export async function markDefaultAddons(): Promise<void> {
    if (await BitdefenderLicenseType.count({ where: { is_addon: true } })) return
    await BitdefenderLicenseType.update({ is_addon: true }, { where: { name: ADDON_TYPE_NAMES } })
}

export default async function seedBitdefenderTypes(): Promise<void> {
    if (await BitdefenderLicenseType.count()) return
    await BitdefenderLicenseType.bulkCreate(DEFAULT_TYPES.map((t) => ({ ...t, is_addon: ADDON_TYPE_NAMES.includes(t.name) })))
}
