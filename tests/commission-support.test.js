// "Comissão + suporte" (licença paga pelo cliente ao fornecedor + suporte cobrado por nós: duas cobranças/NFS-e) e
// ajuste do valor pago ao fornecedor depois de ganhar a oportunidade no CRM.
const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const { setup, teardown, call, model, controller } = require('./helpers')

let M, PC, O
const s = {}

before(async () => {
    await setup()
    M = Object.fromEntries(['Client', 'Supplier', 'Product', 'Protocol', 'Billing', 'BillingProtocol', 'Opportunity'].map((n) => [n, model(n)]))
    PC = controller('protocolsController')
    O = controller('crm/opportunitiesController')
    s.client = await M.Client.create({ name: 'Cliente Suporte', due_day: 10 })
    s.supplier = await M.Supplier.create({ name: 'Bitdefender', default_commission_percent: 20 })
    s.product = await M.Product.create({ description: 'GravityZone', value: 1000 })
})
after(teardown)

const billingsOf = async (ProtocolId) =>
    (await M.BillingProtocol.findAll({ where: { ProtocolId }, include: [M.Billing] })).map((bp) => ({
        value: Number(bp.value),
        ClientId: bp.Billing.ClientId,
        SupplierId: bp.Billing.SupplierId,
    }))

test('comissão + suporte: comissão ao fornecedor e serviços direto ao cliente', async () => {
    const r = await call(PC.storeStandalone, {
        body: {
            ClientId: s.client.id,
            products: [{ ProductId: s.product.id, value: 1000 }],
            registers: [{ type: 'Despesa', description: 'Suporte mensal', value: 300 }],
            billing_mode: 'Comissão',
            CommissionSupplierId: s.supplier.id,
            commission_direct_services: true,
        },
    })
    assert.equal(r.code, 201, JSON.stringify(r.body))
    assert.equal(r.body.commission.client_total, 1000, 'fornecedor recebe só a licença')
    assert.equal(r.body.commission.value, 200, '20% sobre a licença')
    assert.equal(r.body.commission.direct_total, 300)

    const lines = await billingsOf(r.body.id)
    assert.equal(lines.length, 2)
    assert.deepEqual(lines.find((l) => l.SupplierId), { value: 200, ClientId: null, SupplierId: s.supplier.id })
    assert.deepEqual(lines.find((l) => l.ClientId), { value: 300, ClientId: s.client.id, SupplierId: null })
})

test('ganha no CRM: valor pago ao fornecedor pode ser corrigido e refaz a cobrança', async () => {
    const opp = await M.Opportunity.create({
        title: 'Licenças',
        ClientId: s.client.id,
        stage: 'Negociação',
        billing_mode: 'Comissão',
        CommissionSupplierId: s.supplier.id,
        commission_percent: 20,
    })
    let r = await call(O.win, { params: { id: opp.id }, body: { mode: 'protocol', products: [{ ProductId: s.product.id, value: 1000 }] } })
    assert.equal(r.code, 201, JSON.stringify(r.body))
    const ProtocolId = r.body.ProtocolId
    assert.deepEqual((await billingsOf(ProtocolId)).map((l) => l.value), [200])

    r = await call(O.wonValues, { params: { id: opp.id }, body: { supplier_total: 1500 } })
    assert.equal(r.code, 200, JSON.stringify(r.body))
    assert.equal(r.body.protocol_value, 1500)
    assert.equal(Number(r.body.estimated_value), 1500)
    const p = await M.Protocol.findByPk(ProtocolId)
    assert.equal(p.status, 'Liberado para pagamento')
    assert.equal(p.supplier_total, 1500)
    assert.deepEqual((await billingsOf(ProtocolId)).map((l) => l.value), [300], 'cobrança ao fornecedor refeita com 20% de 1500')

    // Cobrança já faturada: não refaz automaticamente.
    const bp = await M.BillingProtocol.findOne({ where: { ProtocolId } })
    await M.Billing.update({ status: 'faturada' }, { where: { id: bp.BillingId }, hooks: false })
    r = await call(O.wonValues, { params: { id: opp.id }, body: { supplier_total: 1800 } })
    assert.equal(r.code, 400)
})

test('ganhar em modo OS por comissão leva o valor da oportunidade ao protocolo', async () => {
    const opp = await M.Opportunity.create({
        title: 'Licenças via OS',
        ClientId: s.client.id,
        stage: 'Negociação',
        estimated_value: 13104,
        billing_mode: 'Comissão',
        CommissionSupplierId: s.supplier.id,
        commission_percent: 24,
    })
    const r = await call(O.win, { params: { id: opp.id }, body: { mode: 'os' } })
    assert.equal(r.code, 201, JSON.stringify(r.body))
    const p = await M.Protocol.findByPk(r.body.ProtocolId)
    assert.equal(p.supplier_total, 13104)
    assert.equal(p.commission_value, 3144.96)
})
