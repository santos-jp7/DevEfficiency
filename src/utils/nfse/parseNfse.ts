// Leitura do XML da NFS-e devolvido pela Sefin Nacional (só os campos usados no sistema e no DANFSe).
import { DOMParser } from '@xmldom/xmldom'

const child = (parent: any, tag: string): any => (parent ? parent.getElementsByTagName(tag)[0] || null : null)
const text = (parent: any, tag: string): string | null => {
    const node = child(parent, tag)
    return node ? String(node.textContent ?? '').trim() : null
}

function pessoa(node: any) {
    if (!node) return null
    const end = child(node, 'end') || child(node, 'enderNac')
    const endNac = child(end, 'endNac')
    return {
        documento: text(node, 'CNPJ') || text(node, 'CPF') || text(node, 'NIF') || '',
        im: text(node, 'IM'),
        nome: text(node, 'xNome') || '',
        fantasia: text(node, 'xFant'),
        email: text(node, 'email'),
        fone: text(node, 'fone'),
        endereco: end
            ? {
                  logradouro: text(end, 'xLgr'),
                  numero: text(end, 'nro'),
                  complemento: text(end, 'xCpl'),
                  bairro: text(end, 'xBairro'),
                  cMun: text(endNac || end, 'cMun'),
                  uf: text(end, 'UF'),
                  cep: text(endNac || end, 'CEP'),
              }
            : null,
    }
}

export function parseNfseXml(xml: string) {
    const doc = new DOMParser().parseFromString(xml, 'text/xml')
    const inf = child(doc, 'infNFSe')
    if (!inf) throw new Error('XML da NFS-e sem o grupo infNFSe.')
    const id = String(inf.getAttribute('Id') || '')
    const dps = child(inf, 'infDPS')
    const valoresNfse = child(inf, 'valores') // o primeiro "valores" dentro de infNFSe é o da NFS-e (antes do DPS)
    const valoresDps = child(dps, 'valores')
    const serv = child(dps, 'serv')
    const tribMun = child(valoresDps, 'tribMun')
    const tribFed = child(valoresDps, 'tribFed')
    const piscofins = child(tribFed, 'piscofins')
    const regTrib = child(dps, 'regTrib')
    const ibscbs = child(inf, 'IBSCBS') // da NFS-e (calculado pela Sefin); se ausente, o da DPS
    const ibsVal = child(ibscbs, 'valores')
    const gIBSCBS = child(ibscbs, 'gIBSCBS')

    return {
        chaveAcesso: id.replace(/^NFS/, ''),
        numero: text(inf, 'nNFSe'),
        cStat: text(inf, 'cStat'),
        ambGer: text(inf, 'ambGer'),
        tpEmis: text(inf, 'tpEmis'),
        dhProc: text(inf, 'dhProc'),
        localEmissao: text(inf, 'xLocEmi'),
        localPrestacao: text(inf, 'xLocPrestacao'),
        localIncidencia: text(inf, 'xLocIncid'),
        tributacaoNacional: text(inf, 'xTribNac'),
        tributacaoMunicipal: text(inf, 'xTribMun'),
        nbsDescricao: text(inf, 'xNBS'),
        emitente: pessoa(child(inf, 'emit')),
        ibscbs: ibscbs
            ? {
                  finNFSe: text(ibscbs, 'finNFSe'),
                  cIndOp: text(ibscbs, 'cIndOp'),
                  cLocalidadeIncid: text(ibscbs, 'cLocalidadeIncid'),
                  xLocalidadeIncid: text(ibscbs, 'xLocalidadeIncid'),
                  cst: text(gIBSCBS || ibscbs, 'CST'),
                  cClassTrib: text(gIBSCBS || ibscbs, 'cClassTrib'),
                  vBC: text(ibsVal, 'vBC'),
                  vCalcReeRepRes: text(ibsVal, 'vCalcReeRepRes'),
                  pIBSUF: text(ibscbs, 'pIBSUF'),
                  pIBSMun: text(ibscbs, 'pIBSMun'),
                  pCBS: text(ibscbs, 'pCBS'),
                  pRedAliqUF: text(ibscbs, 'pRedAliqUF'),
                  pRedAliqMun: text(ibscbs, 'pRedAliqMun'),
                  pRedAliqCBS: text(ibscbs, 'pRedAliqCBS'),
                  pAliqEfetUF: text(ibscbs, 'pAliqEfetUF'),
                  pAliqEfetMun: text(ibscbs, 'pAliqEfetMun'),
                  pAliqEfetCBS: text(ibscbs, 'pAliqEfetCBS'),
                  vIBSUF: text(ibscbs, 'vIBSUF'),
                  vIBSMun: text(ibscbs, 'vIBSMun'),
                  vIBSTot: text(ibscbs, 'vIBSTot'),
                  vCBS: text(ibscbs, 'vCBS'),
                  vTotNF: text(ibscbs, 'vTotNF'),
              }
            : null,
        valores: {
            vBC: text(valoresNfse, 'vBC'),
            pAliqAplic: text(valoresNfse, 'pAliqAplic'),
            vISSQN: text(valoresNfse, 'vISSQN'),
            vTotalRet: text(valoresNfse, 'vTotalRet'),
            vLiq: text(valoresNfse, 'vLiq'),
        },
        dps: {
            id: dps ? String(dps.getAttribute('Id') || '') : '',
            dhEmi: text(dps, 'dhEmi'),
            tpAmb: text(dps, 'tpAmb'),
            tpEmit: text(dps, 'tpEmit'),
            prestadorIm: text(child(dps, 'prest'), 'IM'),
            regApTribSN: text(regTrib, 'regApTribSN'),
            regEspTrib: text(regTrib, 'regEspTrib'),
            tribISSQN: text(tribMun, 'tribISSQN'),
            vDescIncond: text(child(valoresDps, 'vDescCondIncond'), 'vDescIncond'),
            vDescCond: text(child(valoresDps, 'vDescCondIncond'), 'vDescCond'),
            vRetIRRF: text(tribFed, 'vRetIRRF'),
            vRetCP: text(tribFed, 'vRetCP'),
            vRetCSLL: text(tribFed, 'vRetCSLL'),
            vPis: text(piscofins, 'vPis'),
            vCofins: text(piscofins, 'vCofins'),
            tpRetPisCofins: text(piscofins, 'tpRetPisCofins'),
            destinatario: pessoa(child(dps, 'dest')),
            intermediario: pessoa(child(dps, 'interm')),
            competencia: text(dps, 'dCompet'),
            serie: text(dps, 'serie'),
            numero: text(dps, 'nDPS'),
            tomador: pessoa(child(dps, 'toma')),
            opSimpNac: text(child(dps, 'regTrib'), 'opSimpNac'),
            cTribNac: text(serv, 'cTribNac'),
            cTribMun: text(serv, 'cTribMun'),
            cNBS: text(serv, 'cNBS'),
            descricao: text(serv, 'xDescServ'),
            infoComplementar: text(serv, 'xInfComp'),
            vServ: text(valoresDps, 'vServ'),
            tpRetISSQN: text(tribMun, 'tpRetISSQN'),
            pAliq: text(tribMun, 'pAliq'),
            pTotTribSN: text(valoresDps, 'pTotTribSN'),
        },
    }
}

export type ParsedNfse = ReturnType<typeof parseNfseXml>
