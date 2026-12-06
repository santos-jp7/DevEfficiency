// Regras puras dos alertas de vencimento Bitdefender (não usa banco).
const test = require('node:test')
const assert = require('node:assert')
const path = require('path')

const s = require(path.join(__dirname, '..', '.test-build', 'src', 'utils', 'bitdefender', 'schedule'))
const M = s.DEFAULT_ALERT_DAYS

test('marcos padrão 90,60,45,30,15,7,3,1', () => {
    assert.deepStrictEqual(s.parseAlertDays(''), [90, 60, 45, 30, 15, 7, 3, 1])
    assert.deepStrictEqual(s.parseAlertDays('7, 30;30 x 1'), [30, 7, 1])
})

test('dias até o vencimento', () => {
    assert.strictEqual(s.daysUntil('2027-01-01', '2026-12-31'), 1)
    assert.strictEqual(s.daysUntil('2026-12-01', '2026-12-06'), -5)
    assert.strictEqual(s.daysUntil('2027-03-06', '2026-12-06'), 90)
})

test('marco atual: só o menor marco que cobre os dias restantes', () => {
    assert.strictEqual(s.currentMilestone(120, M), null)
    assert.strictEqual(s.currentMilestone(90, M), 90)
    assert.strictEqual(s.currentMilestone(61, M), 90)
    assert.strictEqual(s.currentMilestone(20, M), 30)
    assert.strictEqual(s.currentMilestone(2, M), 3)
    assert.strictEqual(s.currentMilestone(1, M), 1)
    assert.strictEqual(s.currentMilestone(0, M), null)
})

test('cada marco dispara uma única vez na contagem regressiva', () => {
    const fired = new Set()
    for (let d = 120; d >= 0; d--) {
        const m = s.currentMilestone(d, M)
        if (m !== null) fired.add(m)
    }
    assert.deepStrictEqual([...fired], M)
})

test('disponíveis e gravidade', () => {
    assert.strictEqual(s.available(50, 42), 8)
    assert.strictEqual(s.available(5, 9), 0)
    assert.strictEqual(s.gravidadeOf(3), 'Crítico')
    assert.strictEqual(s.gravidadeOf(25), 'Alto')
    assert.strictEqual(s.gravidadeOf(45), 'Médio')
    assert.strictEqual(s.gravidadeOf(90), 'Baixo')
})

test('vigência e início sugerido para licença disponível', () => {
    assert.strictEqual(s.expiryFor('2027-01-01', 36), '2029-12-31')
    assert.strictEqual(s.expiryFor('2027-01-31', 1), '2027-02-27')
    assert.strictEqual(s.suggestedStart('2027-05-10', '2026-12-06'), '2027-05-11')
    assert.strictEqual(s.suggestedStart('2026-11-01', '2026-12-06'), '2026-12-06')
    assert.strictEqual(s.suggestedStart(null, '2026-12-06'), '2026-12-06')
})
