// Regras puras (sem banco) dos alertas de vencimento das licenças Bitdefender.

export const DEFAULT_ALERT_DAYS = [90, 60, 45, 30, 15, 7, 3, 1]

// "90, 60,45" → [90, 60, 45] (ordem decrescente, sem repetidos/inválidos). Vazio/ruim → padrão.
export function parseAlertDays(raw?: string | null): number[] {
    const days = String(raw ?? '')
        .split(/[,;\s]+/)
        .map((v) => Number(v))
        .filter((v) => Number.isInteger(v) && v > 0 && v <= 730)
    const unique = [...new Set(days)].sort((a, b) => b - a)
    return unique.length ? unique : DEFAULT_ALERT_DAYS
}

// Dias corridos entre duas datas YYYY-MM-DD (positivo = vencimento no futuro).
export function daysUntil(expiresAt: string, today: string): number {
    const a = Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10))
    const b = Date.UTC(+expiresAt.slice(0, 4), +expiresAt.slice(5, 7) - 1, +expiresAt.slice(8, 10))
    return Math.round((b - a) / 86400000)
}

// Marco que vale hoje: o menor marco ≥ dias restantes. Licença cadastrada com 20 dias recebe só o alerta de 30
// (não dispara 90/60/45 de uma vez). Vencida (dias ≤ 0) → null (tratada como expirada).
export function currentMilestone(daysLeft: number, milestones: number[]): number | null {
    if (daysLeft <= 0) return null
    const eligible = milestones.filter((m) => m >= daysLeft)
    return eligible.length ? Math.min(...eligible) : null
}

export type UrgencyLevel = 'expirada' | 'critico' | 'alto' | 'medio' | 'baixo' | 'ok'

// Gravidade do chamado/cor da tela pela proximidade do vencimento.
export function urgencyOf(daysLeft: number): UrgencyLevel {
    if (daysLeft <= 0) return 'expirada'
    if (daysLeft <= 7) return 'critico'
    if (daysLeft <= 30) return 'alto'
    if (daysLeft <= 60) return 'medio'
    if (daysLeft <= 90) return 'baixo'
    return 'ok'
}

export function gravidadeOf(daysLeft: number): 'Crítico' | 'Alto' | 'Médio' | 'Baixo' {
    const u = urgencyOf(daysLeft)
    return u === 'expirada' || u === 'critico' ? 'Crítico' : u === 'alto' ? 'Alto' : u === 'medio' ? 'Médio' : 'Baixo'
}

// Início sugerido para ativar uma licença Disponível: dia seguinte ao vencimento da licença atual (ou hoje, se já venceu).
export function suggestedStart(currentExpiresAt: string | null | undefined, today: string): string {
    if (!currentExpiresAt || currentExpiresAt < today) return today
    return addMonths(currentExpiresAt, 0, 1)
}

// Soma meses (e dias) a uma data YYYY-MM-DD; dia 31 + 1 mês cai no último dia do mês seguinte.
export function addMonths(iso: string, months: number, days = 0): string {
    const [y, m, d] = iso.split('-').map(Number)
    const target = new Date(Date.UTC(y, m - 1 + months, 1))
    const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
    target.setUTCDate(Math.min(d, last) + days)
    return target.toISOString().slice(0, 10)
}

// Vencimento de uma licença de N meses que começa em `start` (36 meses a partir de 01/01/2027 → 31/12/2029).
export const expiryFor = (start: string, months: number) => addMonths(start, months, -1)

export const available = (quantity: number, used: number) => Math.max(0, (quantity || 0) - (used || 0))
