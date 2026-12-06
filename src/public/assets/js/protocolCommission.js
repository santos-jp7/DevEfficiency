// Bloco "Cobrança" do protocolo (OS, assinatura, avulso e tela do protocolo).
// Direta: eu cobro o cliente. Comissão de terceiro: o fornecedor (Microsoft, Bitdefender...) cobra o cliente pelo
// valor cheio e o sistema gera a cobrança da comissão contra o fornecedor.
// Uso: <protocol-commission :protocol="protocol" :net="totalLiquido"></protocol-commission>
//      e no PUT/POST: { ...ProtocolCommission.payload(protocol) }
// Comissão + suporte (commission_direct_services): os serviços/despesas (:services) saem numa cobrança e NFS-e direto
// ao cliente; só o resto (produtos/licenças) é pago ao fornecedor e entra na base da comissão.
;(function () {
    const round2 = (v) => Math.round((Number(v) || 0) * 100 + Number.EPSILON) / 100
    const brl = (v) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v) || 0)

    let suppliersCache = null
    function loadSuppliers() {
        if (suppliersCache) return suppliersCache
        const token = localStorage.getItem('token')
        const type = localStorage.getItem('type')
        suppliersCache = axios
            .get('/api/suppliers', { headers: { Authorization: [type, token].join(' ') } })
            .then((res) => res.data || [])
            .catch(() => {
                suppliersCache = null
                return []
            })
        return suppliersCache
    }

    window.ProtocolCommission = {
        loadSuppliers,
        isCommission: (protocol) => protocol?.billing_mode === 'Comissão',
        // Campos enviados à API. Valor só vai quando informado na mão; vazio = sugerido pela %.
        payload(protocol) {
            const commission = protocol?.billing_mode === 'Comissão'
            return {
                billing_mode: commission ? 'Comissão' : 'Direto',
                CommissionSupplierId: commission ? protocol.CommissionSupplierId || null : protocol?.CommissionSupplierId || null,
                commission_percent: protocol?.commission_percent ?? '',
                commission_value: commission && protocol.commission_manual ? protocol.commission_value ?? '' : '',
                commission_direct_services: commission && !!protocol.commission_direct_services,
            }
        },
        // Valor pago ao fornecedor: o informado na mão (supplier_total) ou o total menos os serviços cobrados direto.
        supplierNet(protocol, net, services) {
            if (protocol?.supplier_total != null && protocol.supplier_total !== '') return round2(protocol.supplier_total)
            return round2(Math.max((Number(net) || 0) - (protocol?.commission_direct_services ? Number(services) || 0 : 0), 0))
        },
        direct(protocol, services) {
            return protocol?.billing_mode === 'Comissão' && protocol.commission_direct_services ? round2(services) : 0
        },
        expected(protocol, net, services) {
            if (protocol?.commission_manual) return round2(protocol.commission_value)
            const base = window.ProtocolCommission.supplierNet(protocol, net, services)
            return round2((base * (Number(protocol?.commission_percent) || 0)) / 100)
        },
        // Total a receber no protocolo: comissão + serviços cobrados direto.
        due(protocol, net, services) {
            return round2(window.ProtocolCommission.expected(protocol, net, services) + window.ProtocolCommission.direct(protocol, services))
        },
    }

    Vue.component('protocol-commission', {
        props: {
            protocol: { type: Object, required: true },
            net: { type: Number, default: 0 },
            // Total dos serviços/despesas (registros): cobrados direto do cliente em "Comissão + suporte".
            services: { type: Number, default: 0 },
            // Depois de liberado a cobrança já foi gerada: só dá para mudar com o protocolo "Em aberto".
            locked: { type: Boolean, default: false },
            // Oportunidade do CRM: sem recebimentos, só a previsão.
            showReceived: { type: Boolean, default: true },
        },
        data: () => ({ suppliers: [], reviewValue: null, confirming: false }),
        mounted() {
            loadSuppliers().then((list) => (this.suppliers = list))
        },
        computed: {
            commission() {
                return this.protocol.billing_mode === 'Comissão'
            },
            supplierNet() {
                return window.ProtocolCommission.supplierNet(this.protocol, this.net, this.services)
            },
            direct() {
                return window.ProtocolCommission.direct(this.protocol, this.services)
            },
            suggested() {
                return round2((this.supplierNet * (Number(this.protocol.commission_percent) || 0)) / 100)
            },
            expected() {
                return window.ProtocolCommission.expected(this.protocol, this.net, this.services)
            },
            received() {
                return round2((this.protocol.Receipts || []).reduce((s, r) => s + (Number(r.value) || 0), 0))
            },
        },
        methods: {
            brl,
            setMode(mode) {
                this.$set(this.protocol, 'billing_mode', mode)
            },
            pickSupplier(id) {
                this.$set(this.protocol, 'CommissionSupplierId', id || null)
                const supplier = this.suppliers.find((s) => s.id === id)
                if (supplier && supplier.default_commission_percent != null && (this.protocol.commission_percent == null || this.protocol.commission_percent === ''))
                    this.$set(this.protocol, 'commission_percent', Number(supplier.default_commission_percent))
            },
            setManualValue(value) {
                this.$set(this.protocol, 'commission_value', value === '' ? null : Number(value))
                this.$set(this.protocol, 'commission_manual', value !== '')
            },
            // Renovação anual com comissão na mão: confirma (ou corrige) o valor e libera se já estiver na janela.
            async confirmReview() {
                this.confirming = true
                try {
                    const token = localStorage.getItem('token')
                    const type = localStorage.getItem('type')
                    const value = this.reviewValue === null || this.reviewValue === '' ? undefined : this.reviewValue
                    const { data } = await axios.post(
                        `/api/protocols/${this.protocol.id}/confirm-commission`,
                        { commission_value: value },
                        { headers: { Authorization: [type, token].join(' ') } },
                    )
                    alert(data.released ? 'Comissão confirmada e cobrança ao fornecedor liberada.' : 'Comissão confirmada. A cobrança sai quando o vencimento entrar na janela de liberação.')
                    window.location.reload()
                } catch (e) {
                    alert((e.response && e.response.data && e.response.data.message) || 'Não foi possível confirmar a comissão.')
                } finally {
                    this.confirming = false
                }
            },
            useSuggested() {
                this.$set(this.protocol, 'commission_manual', false)
                this.$set(this.protocol, 'commission_value', this.suggested)
            },
        },
        template: `
        <div class="border rounded p-2 mb-3">
            <div class="d-flex flex-wrap align-items-center gap-3 mb-2">
                <strong class="me-2">Cobrança</strong>
                <div class="btn-group btn-group-sm" role="group">
                    <button type="button" class="btn" :class="!commission ? 'btn-dark' : 'btn-outline-dark'" :disabled="locked" @click="setMode('Direto')">Direta ao cliente</button>
                    <button type="button" class="btn" :class="commission ? 'btn-dark' : 'btn-outline-dark'" :disabled="locked" @click="setMode('Comissão')">Comissão de terceiro</button>
                </div>
                <small class="text-muted" v-if="locked">Altere com o protocolo "Em aberto".</small>
            </div>

            <div v-if="protocol.commission_review_pending" class="alert alert-warning py-2 small">
                <strong>Comissão da renovação a revisar.</strong> Licença anual com comissão informada na mão: confirme se o valor
                continua {{ brl(protocol.commission_value) }} ou informe o novo. A cobrança ao fornecedor só sai depois da confirmação.
                <div class="d-flex gap-2 mt-2 align-items-center">
                    <input type="number" step="0.01" min="0" class="form-control form-control-sm" style="max-width:160px" :placeholder="String(protocol.commission_value || '')" v-model="reviewValue">
                    <button type="button" class="btn btn-sm btn-warning" :disabled="confirming" @click="confirmReview">{{ reviewValue ? 'Corrigir e confirmar' : 'Confirmar valor atual' }}</button>
                </div>
            </div>

            <div v-if="commission">
                <p class="small text-muted mb-2">
                    O fornecedor cobra o cliente pelo valor cheio; a cobrança gerada é a da comissão, contra o fornecedor.
                </p>
                <div class="form-check mb-2">
                    <input class="form-check-input" type="checkbox" :id="'direct-' + _uid" :disabled="locked"
                        :checked="!!protocol.commission_direct_services" @change="$set(protocol, 'commission_direct_services', $event.target.checked)">
                    <label class="form-check-label small" :for="'direct-' + _uid">
                        Comissão + suporte: os serviços (suporte/implantação) são cobrados direto do cliente, com boleto e NFS-e próprios
                    </label>
                </div>
                <div class="row g-2">
                    <div class="col-md-5">
                        <label class="form-label small mb-0">Fornecedor (quem paga a comissão)</label>
                        <select class="form-select form-select-sm" :value="protocol.CommissionSupplierId" :disabled="locked" @change="pickSupplier(Number($event.target.value) || null)">
                            <option :value="null">Selecione…</option>
                            <option v-for="s in suppliers" :value="s.id">{{ s.name }}{{ s.default_commission_percent != null ? ' (' + s.default_commission_percent + '%)' : '' }}</option>
                        </select>
                    </div>
                    <div class="col-md-2">
                        <label class="form-label small mb-0">% comissão</label>
                        <input type="number" step="0.01" min="0" max="100" class="form-control form-control-sm" :disabled="locked"
                            :value="protocol.commission_percent" @input="$set(protocol, 'commission_percent', $event.target.value === '' ? null : Number($event.target.value))">
                    </div>
                    <div class="col-md-3">
                        <label class="form-label small mb-0">Valor da comissão (R$)</label>
                        <input type="number" step="0.01" min="0" class="form-control form-control-sm" :disabled="locked"
                            :value="protocol.commission_manual ? protocol.commission_value : suggested" @input="setManualValue($event.target.value)">
                        <div class="form-text" v-if="protocol.commission_manual">
                            Informado na mão.
                            <a href="#" v-if="!locked" @click.prevent="useSuggested">Usar % ({{ brl(suggested) }})</a>
                        </div>
                        <div class="form-text" v-else>Sugerido pela %.</div>
                    </div>
                </div>
                <ul class="small mt-2 mb-0">
                    <li>Valor pago pelo cliente ao fornecedor: <strong>{{ brl(supplierNet) }}</strong><span v-if="protocol.supplier_total != null" class="text-muted"> (informado na mão)</span></li>
                    <li>Comissão a receber do fornecedor: <strong>{{ brl(expected) }}</strong></li>
                    <li v-if="protocol.commission_direct_services">Serviços cobrados do cliente (2ª cobrança/NFS-e): <strong>{{ brl(direct) }}</strong></li>
                    <li v-if="showReceived">Recebido: {{ brl(received) }} &middot; Pendente: <strong>{{ brl(Math.max(expected + direct - received, 0)) }}</strong></li>
                </ul>
            </div>
        </div>`,
    })
})()
