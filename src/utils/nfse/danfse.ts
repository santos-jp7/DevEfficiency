// DANFSe: representação em PDF da NFS-e, gerada localmente a partir do XML autorizado
// (não depende da API de DANFSe do ADN, cuja disponibilidade oscilou em 2026).
import ejs from 'ejs'
import fs from 'fs'
import QRCode from 'qrcode'
import path from 'path'
import puppeteer from 'puppeteer'
import { parseNfseXml } from './parseNfse'

export const pdfRenderer = {
    // Trocado nos testes (sem Chrome).
    async render(html: string): Promise<Buffer> {
        const browser = await puppeteer.launch({
            headless: 'new',
            executablePath: '/usr/bin/google-chrome',
            args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu'],
        })
        try {
            const page = await browser.newPage()
            await page.setContent(html, { waitUntil: 'networkidle0' })
            await page.emulateMediaType('screen')
            return Buffer.from(await page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true }))
        } finally {
            await browser.close()
        }
    },
}

const brl = (v: unknown) =>
    v === null || v === undefined || v === '' ? '—' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

function formatDoc(doc?: string | null) {
    const d = String(doc || '').replace(/\D/g, '')
    if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')
    if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4')
    return doc || ''
}

// Data/hora como está no XML (horário local do emissor). withSeconds: "dd/mm/aaaa hh:mm:ss".
function formatDateTime(v?: string | null, withSeconds = false) {
    if (!v) return '-'
    const m = v.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?/)
    if (!m) return v
    const time = m[4] ? ` ${m[4]}:${m[5]}${withSeconds ? `:${m[6] || '00'}` : ''}` : ''
    return `${m[3]}/${m[2]}/${m[1]}${time}`
}

let logoCache: string | null | undefined
function nfseLogo(): string | null {
    if (logoCache === undefined) {
        try {
            logoCache = `data:image/png;base64,${fs.readFileSync(path.resolve('src', 'views', 'nfse-logo.png')).toString('base64')}`
        } catch {
            logoCache = null
        }
    }
    return logoCache
}

// URL do QR Code do DANFSe oficial: consulta pública da NFS-e no portal nacional.
export function consultaPublicaUrl(chave: string) {
    return `https://www.nfse.gov.br/ConsultaPublica?tpc=1&chave=${encodeURIComponent(chave)}`
}

// QR Code em SVG (síncrono, sem depender de rede no Chrome).
function qrSvg(text: string): string {
    const qr = QRCode.create(text, { errorCorrectionLevel: 'M' })
    const n = qr.modules.size
    const m = 2
    let path = ''
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.modules.get(y, x)) path += `M${x + m} ${y + m}h1v1h-1z`
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 2 * m} ${n + 2 * m}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${path}" fill="#000"/></svg>`
}

export function danfseHtml(xmlNfse: string, ambiente: 'producao' | 'producao_restrita', opts: { preview?: boolean } = {}): string {
    const nfse = parseNfseXml(xmlNfse)
    const template = fs.readFileSync(path.resolve('src', 'views', 'danfse.ejs'), 'utf-8')
    return ejs.render(template, {
        nfse,
        homologacao: ambiente !== 'producao',
        preview: !!opts.preview,
        brl,
        formatDoc,
        formatDateTime,
        logo: nfseLogo(),
        consultaUrl: consultaPublicaUrl(nfse.chaveAcesso),
        qrCode: opts.preview ? '' : qrSvg(consultaPublicaUrl(nfse.chaveAcesso)),
        chaveFormatada: nfse.chaveAcesso.replace(/(.{4})/g, '$1 ').trim(),
    })
}

export interface DanfseCert {
    keyPem: string
    certPem: string
}

// Gera o DANFSe a partir do XML (a API de DANFSe do ADN foi descontinuada). O certificado é aceito por compatibilidade.
export async function danfsePdf(xmlNfse: string, ambiente: 'producao' | 'producao_restrita', _cert?: DanfseCert | null): Promise<Buffer> {
    return pdfRenderer.render(danfseHtml(xmlNfse, ambiente))
}
