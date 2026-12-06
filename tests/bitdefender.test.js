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

test('catálogo padrão entra só com o catálogo vazio', async () => {
    const BitdefenderLicenseType = load('models/BitdefenderLicenseType').default
    await load('seeds/bitdefenderTypesSeed').default()
    assert.strictEqual(await BitdefenderLicenseType.count(), 1) // já havia um tipo criado no teste anterior
    await BitdefenderLicenseType.destroy({ where: {}, force: true }).catch(() => {})
})
