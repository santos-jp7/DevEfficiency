import axios from 'axios'

// Cliente da GravityZone Cloud API (JSON-RPC 2.0).
//   URL:  {gravityzone_api_url}/v1.0/jsonrpc/{serviço}   (ex.: .../licensing, .../companies, .../network)
//   Auth: Basic base64("<API_KEY>:")  — a chave vem de GRAVITYZONE_API_KEY (Control Center → Minha conta → Chaves API,
//         com os serviços Licensing, Companies e Network habilitados).
export class GravityZoneError extends Error {
    constructor(message: string, public code?: number, public data?: unknown) {
        super(message)
    }
}

export type GzLicenseInfo = {
    licenseKey?: string
    expiryDate?: string
    usedSlots?: number
    totalSlots?: number
    reservedSlots?: number
    manageExchange?: boolean
    manageEncryption?: boolean
    [k: string]: unknown
}

export class GravityZoneClient {
    private id = 0
    private apiKey: string

    constructor(private baseUrl: string, apiKey: string = process.env.GRAVITYZONE_API_KEY || '') {
        // Chave colada no .env/compose costuma vir com espaços, quebra de linha ou aspas: tudo isso dá 401.
        this.apiKey = cleanKey(apiKey)
        this.baseUrl = (baseUrl || '').trim().replace(/\/+$/, '')
    }

    get endpoint() {
        return this.baseUrl
    }

    get configured() {
        return !!this.apiKey && !!this.baseUrl
    }

    async call<T = any>(service: string, method: string, params: Record<string, unknown> = {}): Promise<T> {
        if (!this.configured) throw new GravityZoneError('GravityZone não configurado: defina GRAVITYZONE_API_KEY.')
        const { data } = await axios.post(
            `${this.baseUrl.replace(/\/$/, '')}/v1.0/jsonrpc/${service}`,
            { jsonrpc: '2.0', method, params, id: String(++this.id) },
            {
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Basic ${Buffer.from(`${this.apiKey}:`).toString('base64')}`,
                },
                timeout: 30000,
            },
        )
        if (data?.error) throw new GravityZoneError(data.error.data?.details || data.error.message, data.error.code, data.error.data)
        return data?.result as T
    }

    // Licença da empresa (cliente) gerenciada. Sem companyId = a própria empresa parceira.
    getLicenseInfo(companyId?: string) {
        return this.call<GzLicenseInfo>('licensing', 'getLicenseInfo', companyId ? { companyId } : {})
    }

    // Uso mensal (licenças mensais / MSP).
    getMonthlyUsage(targetMonth: string, companyId?: string) {
        return this.call('licensing', 'getMonthlyUsage', { targetMonth, ...(companyId ? { companyId } : {}) })
    }

    getCompanyDetails(companyId?: string) {
        return this.call('companies', 'getCompanyDetails', companyId ? { companyId } : {})
    }

    findCompaniesByName(nameFilter: string) {
        return this.call<any[]>('companies', 'findCompaniesByName', { nameFilter })
    }

    // Empresas filhas da parceira (para vincular empresas do GravityZone aos clientes daqui).
    getCompaniesList(parentId?: string, page = 1, perPage = 100) {
        return this.call<{ items?: any[]; pagesCount?: number; page?: number; total?: number }>('network', 'getNetworkInventoryItems', {
            ...(parentId ? { parentId } : {}),
            filters: { type: { companies: true }, depth: { allItemsRecursively: true } },
            page,
            perPage,
        })
    }

    // Todas as empresas gerenciadas (todas as páginas). Itens: { id, name, type, ... }.
    async listAllCompanies(maxPages = 50): Promise<{ id: string; name: string }[]> {
        const out: { id: string; name: string }[] = []
        for (let page = 1; page <= maxPages; page++) {
            const res = await this.getCompaniesList(undefined, page, 100)
            for (const item of res?.items || []) if (item?.id) out.push({ id: String(item.id), name: String(item.name || item.id) })
            if (!res?.pagesCount || page >= res.pagesCount) break
        }
        return out
    }
}

export function cleanKey(raw: string): string {
    return String(raw || '')
        .trim()
        .replace(/^['"]+|['"]+$/g, '')
        .replace(/\s+/g, '')
}
