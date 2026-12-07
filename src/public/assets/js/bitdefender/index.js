let __api__ = null

const emptyLicense = () => ({
    id: null, ClientId: null, BitdefenderLicenseTypeId: null, description: '', quantity: 1, used: 0,
    startsAt: '', expiresAt: '', duration_months: null, status: 'Ativa', license_key: '', gravityzone_company_id: '', auto_renew: false, notes: '',
})

new Vue({
    el: '#bitdefender',
    data: {
        disabled: false,
        settings: {},
        tab: 'clients',
        tabs: [
            { id: 'clients', label: 'Por cliente' },
            { id: 'licenses', label: 'Licenças' },
            { id: 'types', label: 'Tipos de licença' },
            { id: 'gravityzone', label: 'GravityZone' },
            { id: 'notifications', label: 'Notificações' },
        ],
        summary: {},
        licenses: [],
        types: [],
        allTypes: [],
        clients: [],
        notifications: { unread: 0, data: [] },
        showRead: false,
        filters: { ClientId: '', status: '', BitdefenderLicenseTypeId: '', expiring: '', q: '' },
        form: emptyLicense(),
        typeForm: {},
        renew: {},
        activation: {},
        detail: { tickets: [], alerts: [] },
        newTicket: { subject: '' },
        saving: false,
        gzCompanies: [],
        gzOnlyPending: false,
        gzShowIgnored: false,
        discovering: false,
    },
    computed: {
        gzVisible() {
            return this.gzCompanies.filter((c) => (this.gzShowIgnored || !c.ignored) && (!this.gzOnlyPending || !c.imported_license_id))
        },
    },
    watch: {
        tab(t) {
            if (t === 'gravityzone' && !this.gzCompanies.length) this.loadCompanies()
        },
    },
    methods: {
        moment,
        fmt(d) {
            return d ? moment(d).format('DD/MM/YYYY') : '-'
        },
        fail(err) {
            console.error(err)
            alert((err.response && err.response.data && err.response.data.message) || 'Ocorreu um erro.')
        },
        modal(id, action) {
            const el = document.getElementById(id)
            const m = bootstrap.Modal.getInstance(el) || new bootstrap.Modal(el)
            action === 'hide' ? m.hide() : m.show()
        },
        async reload() {
            await Promise.all([this.loadSummary(), this.loadLicenses(), this.loadNotifications()])
        },
        async loadSummary() {
            this.summary = (await __api__.get('/api/bitdefender/summary')).data
        },
        async loadLicenses() {
            const params = {}
            Object.keys(this.filters).forEach((k) => this.filters[k] && (params[k] = this.filters[k]))
            this.licenses = (await __api__.get('/api/bitdefender/licenses', { params })).data
        },
        async loadTypes() {
            this.allTypes = (await __api__.get('/api/bitdefender/license-types?all=1')).data
            this.types = this.allTypes.filter((t) => t.active)
        },
        async loadNotifications() {
            this.notifications = (await __api__.get('/api/bitdefender/notifications' + (this.showRead ? '?all=1' : ''))).data
        },
        filterClient(id) {
            this.filters.ClientId = id
            this.tab = 'licenses'
            this.loadLicenses()
        },

        openLicense(l) {
            this.form = l ? Object.assign(emptyLicense(), JSON.parse(JSON.stringify(l))) : emptyLicense()
            if (!l && this.filters.ClientId) this.form.ClientId = this.filters.ClientId
            this.modal('licenseModal')
        },
        async saveLicense() {
            this.saving = true
            try {
                const body = Object.assign({}, this.form)
                if (body.status === 'Disponível') body.expiresAt = body.expiresAt || null
                ;['Client', 'BitdefenderLicenseType', 'days_left', 'available', 'urgency', 'gravityzone_payload', 'gravityzone_last_error'].forEach((k) => delete body[k])
                if (body.id) await __api__.put('/api/bitdefender/licenses/' + body.id, body)
                else await __api__.post('/api/bitdefender/licenses', body)
                this.modal('licenseModal', 'hide')
                await this.reload()
            } catch (err) {
                this.fail(err)
            } finally {
                this.saving = false
            }
        },
        async removeLicense() {
            if (!confirm('Excluir esta licença? Os alertas são apagados e os chamados ficam, sem o vínculo.')) return
            try {
                await __api__.delete('/api/bitdefender/licenses/' + this.form.id)
                this.modal('licenseModal', 'hide')
                await this.reload()
            } catch (err) {
                this.fail(err)
            }
        },
        openRenew(l) {
            this.renew = { id: l.id, current: l.expiresAt, expiresAt: moment(l.expiresAt).add(1, 'year').format('YYYY-MM-DD'), quantity: l.quantity, resolve_ticket: true }
            this.modal('renewModal')
        },
        async saveRenew() {
            try {
                await __api__.post('/api/bitdefender/licenses/' + this.renew.id + '/renew', this.renew)
                this.modal('renewModal', 'hide')
                await this.reload()
            } catch (err) {
                this.fail(err)
            }
        },
        async openActivate(l) {
            try {
                const { data } = await __api__.get('/api/bitdefender/licenses/' + l.id + '/activation')
                this.activation = Object.assign({ id: l.id }, data)
                this.modal('activateModal')
            } catch (err) {
                this.fail(err)
            }
        },
        recalcActivation() {
            const a = this.activation
            if (a.duration_months && a.startsAt) a.expiresAt = moment(a.startsAt).add(a.duration_months, 'months').subtract(1, 'day').format('YYYY-MM-DD')
        },
        async saveActivate() {
            try {
                await __api__.post('/api/bitdefender/licenses/' + this.activation.id + '/activate', {
                    startsAt: this.activation.startsAt,
                    expiresAt: this.activation.expiresAt,
                })
                this.modal('activateModal', 'hide')
                await this.reload()
            } catch (err) {
                this.fail(err)
            }
        },
        async openDetail(l) {
            try {
                this.detail = (await __api__.get('/api/bitdefender/licenses/' + l.id)).data
                this.newTicket = { subject: '' }
                this.modal('detailModal')
            } catch (err) {
                this.fail(err)
            }
        },
        async createTicket() {
            try {
                const { data } = await __api__.post('/api/bitdefender/licenses/' + this.detail.id + '/tickets', this.newTicket)
                location.href = '../tickets/i?id=' + data.id
            } catch (err) {
                this.fail(err)
            }
        },

        openType(t) {
            this.typeForm = t ? Object.assign({}, t) : { name: '', description: '', sku: '', unit: 'endpoints', gravityzone_product_code: '', active: true }
            this.modal('typeModal')
        },
        async saveType() {
            try {
                if (this.typeForm.id) await __api__.put('/api/bitdefender/license-types/' + this.typeForm.id, this.typeForm)
                else await __api__.post('/api/bitdefender/license-types', this.typeForm)
                this.modal('typeModal', 'hide')
                await this.loadTypes()
            } catch (err) {
                this.fail(err)
            }
        },
        async removeType(t) {
            if (!confirm('Excluir o tipo "' + t.name + '"? Se estiver em uso, será apenas desativado.')) return
            try {
                const { data } = await __api__.delete('/api/bitdefender/license-types/' + t.id)
                if (data.message) alert(data.message)
                await this.loadTypes()
            } catch (err) {
                this.fail(err)
            }
        },

        async loadCompanies() {
            // _type declarado já na carga para o Vue 2 enxergar a escolha do tipo (reatividade).
            this.gzCompanies = (await __api__.get('/api/bitdefender/gravityzone/companies')).data.map((c) => Object.assign({ _type: undefined }, c))
        },
        async discover() {
            this.discovering = true
            try {
                const { data } = await __api__.post('/api/bitdefender/gravityzone/companies/discover')
                if (data.skipped) alert(data.skipped)
                else
                    alert(data.found + ' empresa(s) encontrada(s), ' + data.created + ' nova(s), ' + data.linked + ' vínculo(s) sugerido(s) pelo nome.' +
                        (data.errors.length ? '\n\nSem licença/erro:\n' + data.errors.slice(0, 10).join('\n') : ''))
                await this.loadCompanies()
            } catch (err) {
                this.fail(err)
            } finally {
                this.discovering = false
            }
        },
        async linkCompany(c, clientId) {
            try {
                await __api__.put('/api/bitdefender/gravityzone/companies/' + c.id, { ClientId: clientId ? Number(clientId) : null })
                await this.loadCompanies()
            } catch (err) {
                this.fail(err)
            }
        },
        async ignoreCompany(c) {
            await __api__.put('/api/bitdefender/gravityzone/companies/' + c.id, { ignored: !c.ignored })
            await this.loadCompanies()
        },
        async importCompany(c) {
            try {
                const { data } = await __api__.post('/api/bitdefender/gravityzone/companies/' + c.id + '/import', { BitdefenderLicenseTypeId: c._type })
                alert(data.created ? 'Licença #' + data.license.id + ' criada.' : 'Licença #' + data.license.id + ' já existia: dados atualizados e vinculada.')
                await Promise.all([this.loadCompanies(), this.reload()])
            } catch (err) {
                this.fail(err)
            }
        },
        async readOne(n) {
            await __api__.post('/api/bitdefender/notifications/' + n.id + '/read')
            await this.loadNotifications()
        },
        async readAll() {
            await __api__.post('/api/bitdefender/notifications/read-all')
            await this.loadNotifications()
        },
        async runAlerts() {
            try {
                const { data } = await __api__.post('/api/bitdefender/alerts/run')
                alert(data.skipped || data.alerts + ' alerta(s) novo(s), ' + data.tickets + ' chamado(s) aberto(s), ' + data.expired + ' licença(s) expirada(s).')
                await this.reload()
            } catch (err) {
                this.fail(err)
            }
        },
        async testGz() {
            try {
                const { data } = await __api__.post('/api/bitdefender/gravityzone/test', {})
                alert((data.ok ? '✅ ' : '❌ ') + data.message + '\n\nEndereço: ' + data.endpoint)
            } catch (err) {
                this.fail(err)
            }
        },
        async syncGz() {
            try {
                const { data } = await __api__.post('/api/bitdefender/gravityzone/sync', {})
                const lines = (data.errors || []).map((e) => '• Licença #' + e.id + ': ' + e.message)
                    .concat((data.unmatched || []).map((u) => '• Empresa ' + u.companyId + ': ' + u.message))
                alert(data.skipped || data.synced + ' licença(s) sincronizada(s)' + (data.tickets_resolved ? ', ' + data.tickets_resolved + ' chamado(s) de renovação resolvido(s)' : '') +
                    (lines.length ? '\n\nVerificar:\n' + lines.join('\n') : '.'))
                await this.reload()
            } catch (err) {
                this.fail(err)
            }
        },
    },
    async mounted() {
        const token = localStorage.getItem('token')
        const expires_in = localStorage.getItem('expires_in')
        const type = localStorage.getItem('type')
        if (!token || !expires_in || !type || expires_in <= new Date().valueOf()) return (location.href = '/')

        __api__ = axios.create({ headers: { Authorization: [type, token].join(' ') } })

        try {
            this.settings = (await __api__.get('/api/bitdefender/settings')).data
            if (!this.settings.enabled) return (this.disabled = true)

            const params = new URLSearchParams(location.search)
            if (params.get('ClientId')) {
                this.filters.ClientId = Number(params.get('ClientId'))
                this.tab = 'licenses'
            }
            if (params.get('tab')) this.tab = params.get('tab')

            const [clients] = await Promise.all([__api__.get('/api/clients'), this.loadTypes(), this.reload()])
            this.clients = clients.data
        } catch (err) {
            if (err.response && err.response.status === 401) {
                localStorage.clear()
                location.href = '/'
            } else this.fail(err)
        }
    },
})
