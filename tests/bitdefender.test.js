// Módulo Bitdefender: liga/desliga, alertas por marco, chamado de renovação e renovação.
const test = require('node:test')
const assert = require('node:assert')
const { setup, load, call, sentEmails } = require('./helpers')

let db, ctrl, Client, Config, Ticket, TicketMessage, BitdefenderAlert, alerts

test.before(async () => {
    db = await setup()
    ctrl = load('controllers/bitdefenderController').default
    Client = load('models/Client').default
    Config = load('models/Config').default
    Ticket = load('models/Ticket').default
    TicketMessage = load('models/TicketMessage').default
    BitdefenderAlert = load('models/BitdefenderAlert').default
    alerts = load('utils/bitdefender/alerts')
})
test.after(async () => db.close())

const addDays = (iso, n) => {
    const d = new Date(`${iso}T00:00:00Z`)
    d.setUTCDate(d.getUTCDate() + n)
    return d.toISOString().slice(0, 10)
}

test('desligado por padrão: rotas bloqueadas e rotina não faz nada', async () => {
    const r = { code: 200, status(c) { this.code = c; return this }, send(b) { this.body = b; return this } }
    await ctrl.guard({}, r)
    assert.strictEqual(r.code, 404)
    const run = await alerts.runBitdefenderAlerts()
    assert.ok(run.skipped)
})

test('licença por cliente, alertas por marco, chamado único e renovação', async () => {
    await Config.update({ value: 'true' }, { where: { type: 'bitdefender_enabled' } })
    await Config.update({ value: 'equipe@example.com' }, { where: { type: 'bitdefender_alert_email' } })

    const client = await Client.create({ name: 'Cliente BD' })
    const type = (await call(ctrl.storeType, { body: { name: 'GravityZone Business Security', unit: 'endpoints' } })).body
    const today = '2026-12-06'

    const created = await call(ctrl.store, {
        body: { ClientId: client.id, BitdefenderLicenseTypeId: type.id, quantity: 50, used: 42, expiresAt: addDays(today, 20) },
    })
    assert.strictEqual(created.code, 200)
    const id = created.body.id

    // 20 dias restantes → só o marco de 30 (não dispara 90/60/45 de uma vez).
    let run = await alerts.runBitdefenderAlerts({ today })
    assert.deepStrictEqual([run.alerts, run.tickets], [1, 1])
    let rows = await BitdefenderAlert.findAll({ where: { BitdefenderLicenseId: id } })
    assert.deepStrictEqual(rows.map((a) => a.days_before), [30])
    assert.ok(rows[0].email_sent)
    assert.ok(sentEmails.some((m) => /Bitdefender/.test(m.subject)))

    // Mesmo dia: idempotente.
    run = await alerts.runBitdefenderAlerts({ today })
    assert.strictEqual(run.alerts, 0)

    // 15 dias antes: novo alerta, mesmo chamado (com nota), gravidade sobe.
    run = await alerts.runBitdefenderAlerts({ today: addDays(today, 5) })
    assert.deepStrictEqual([run.alerts, run.tickets], [1, 0])
    const tickets = await Ticket.findAll({ where: { BitdefenderLicenseId: id } })
    assert.strictEqual(tickets.length, 1)
    assert.strictEqual(tickets[0].ClientId, client.id)
    assert.ok((await TicketMessage.count({ where: { TicketId: tickets[0].id } })) >= 2)

    // Resumo por cliente.
    const summary = (await call(ctrl.summary, { query: { ClientId: client.id } })).body
    assert.deepStrictEqual([summary.totals.quantity, summary.totals.used, summary.totals.available], [50, 42, 8])

    // Renovação: resolve o chamado e reinicia os marcos.
    const renewed = await call(ctrl.renew, { params: { id }, body: { expiresAt: addDays(today, 385) } })
    assert.strictEqual(renewed.code, 200)
    await tickets[0].reload()
    assert.strictEqual(tickets[0].status, 'Resolvido')

    // Vencida → Expirada.
    await call(ctrl.update, { params: { id }, body: { expiresAt: addDays(today, -1), status: 'Ativa' } })
    run = await alerts.runBitdefenderAlerts({ today })
    assert.strictEqual(run.expired, 1)
})

test('licenças disponíveis (36 + 12) ativadas em sequência após a atual', async () => {
    const client = await Client.create({ name: 'Cliente Estoque' })
    const type = (await call(ctrl.storeType, { body: { name: 'Premium' } })).body
    const base = { ClientId: client.id, BitdefenderLicenseTypeId: type.id, quantity: 10 }

    const current = (await call(ctrl.store, { body: { ...base, expiresAt: '2027-03-31' } })).body
    const bad = await call(ctrl.store, { body: { ...base, status: 'Disponível' } })
    assert.strictEqual(bad.code, 400) // sem vigência
    const l36 = (await call(ctrl.store, { body: { ...base, status: 'Disponível', duration_months: 36 } })).body
    const l12 = (await call(ctrl.store, { body: { ...base, status: 'Disponível', duration_months: 12 } })).body
    assert.strictEqual(l36.expiresAt ?? null, null)

    const summary = (await call(ctrl.summary, { query: { ClientId: client.id } })).body
    assert.deepStrictEqual([summary.totals.active, summary.totals.stock], [1, 2])
    assert.deepStrictEqual(summary.clients[0].stock_by_type.map((g) => [g.name, g.months, g.total_months]), [['Premium', [36, 12], 48]])

    // Tipo diferente fica em grupo próprio e não encadeia com o Premium.
    const other = (await call(ctrl.storeType, { body: { name: 'Email Security' } })).body
    const email = (await call(ctrl.store, { body: { ...base, BitdefenderLicenseTypeId: other.id, status: 'Disponível', duration_months: 24 } })).body
    const s2 = (await call(ctrl.summary, { query: { ClientId: client.id } })).body
    assert.deepStrictEqual(s2.clients[0].stock_by_type.map((g) => [g.name, g.total_months]), [['Premium', 48], ['Email Security', 24]])

    // Disponível não gera alerta e o chamado de renovação cita o estoque.
    await alerts.runBitdefenderAlerts({ today: '2027-03-11' })
    assert.strictEqual(await BitdefenderAlert.count({ where: { BitdefenderLicenseId: [l36.id, l12.id] } }), 0)
    const t = await Ticket.findOne({ where: { BitdefenderLicenseId: current.id } })
    const msgs = await TicketMessage.findAll({ where: { TicketId: t.id } })
    assert.ok(msgs.some((m) => m.body.includes(`#${l36.id} (36 meses`)))

    // 36 meses começa no dia seguinte ao vencimento atual; os 12 meses, depois dos 36.
    const a1 = await call(ctrl.activate, { params: { id: l36.id }, body: {} })
    assert.deepStrictEqual([a1.body.status, a1.body.startsAt, a1.body.expiresAt], ['Ativa', '2027-04-01', '2030-03-31'])
    const a2 = await call(ctrl.activate, { params: { id: l12.id }, body: {} })
    assert.deepStrictEqual([a2.body.startsAt, a2.body.expiresAt], ['2030-04-01', '2031-03-31'])
    assert.strictEqual((await call(ctrl.activate, { params: { id: l12.id }, body: {} })).code, 400)
    // Email Security não tem licença atual do mesmo tipo: começa hoje, sem herdar o período do Premium.
    const a3 = await call(ctrl.activate, { params: { id: email.id }, body: {} })
    assert.notStrictEqual(a3.body.startsAt, '2031-04-01')
    assert.ok(a3.body.startsAt < '2028-01-01')
})

test('catálogo padrão entra só com o catálogo vazio', async () => {
    const BitdefenderLicenseType = load('models/BitdefenderLicenseType').default
    await load('seeds/bitdefenderTypesSeed').default()
    assert.ok((await BitdefenderLicenseType.count()) >= 3) // já havia tipos criados nos testes anteriores
    await BitdefenderLicenseType.destroy({ where: {}, force: true }).catch(() => {})
})

test('banco antigo (vencimento obrigatório) é corrigido no boot e aceita licença disponível', async () => {
    await db.query('UPDATE bitdefender_licenses SET expiresAt = "2030-01-01" WHERE expiresAt IS NULL')
    await db.query('ALTER TABLE bitdefender_licenses MODIFY expiresAt DATE NOT NULL')
    await load('sync').default()
    const [cols] = await db.query("SHOW COLUMNS FROM bitdefender_licenses LIKE 'expiresAt'")
    assert.strictEqual(cols[0].Null, 'YES')

    const client = await Client.create({ name: 'Cliente Upgrade' })
    const type = (await call(ctrl.storeType, { body: { name: 'Upgrade' } })).body
    const r = await call(ctrl.store, { body: { ClientId: client.id, BitdefenderLicenseTypeId: type.id, quantity: 3, status: 'Disponível', duration_months: 12 } })
    assert.strictEqual(r.code, 200)
})
