// Cartão "Licenças Bitdefender" na ficha do cliente. Só aparece com o módulo ativo (bitdefender_enabled = true).
;(function () {
    var clientId = new URLSearchParams(location.search).get('id')
    var token = localStorage.getItem('token')
    var type = localStorage.getItem('type')
    if (!clientId || !token || !type) return
    var headers = { Authorization: type + ' ' + token }
    var get = function (url) { return fetch(url, { headers: headers }).then(function (r) { return r.ok ? r.json() : null }) }
    var esc = function (t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] }) }
    var br = function (d) { return d ? d.split('-').reverse().join('/') : '-' }

    get('/api/bitdefender/settings').then(function (s) {
        if (!s || !s.enabled) return
        return Promise.all([get('/api/bitdefender/licenses?ClientId=' + clientId), get('/api/bitdefender/summary?ClientId=' + clientId)]).then(function (r) {
            var licenses = r[0] || []
            var t = (r[1] && r[1].totals) || {}
            var c = (r[1] && r[1].clients && r[1].clients[0]) || {}
            var stock = (c.stock_by_type || []).map(function (g) {
                return '<li><b>' + esc(g.name) + '</b>: ' + g.count + ' licença(s)' + (g.months.length ? ' — ' + g.months.join(' + ') + ' meses' : '') + '</li>'
            }).join('')
            var rows = licenses.map(function (l) {
                var warn = l.status === 'Ativa' && l.days_left <= 30 ? ' class="table-warning"' : ''
                return '<tr' + warn + '><td>' + esc(l.BitdefenderLicenseType && l.BitdefenderLicenseType.name) + '<div class="small text-muted">' + esc(l.description) +
                    '</div></td><td>' + l.quantity + '</td><td>' + l.used + '</td><td>' + l.available + '</td><td>' + esc(l.status) + '</td><td>' + (l.expiresAt ? br(l.expiresAt) : (l.duration_months ? l.duration_months + ' meses, ao ativar' : '-')) + '</td></tr>'
            }).join('')
            var html = '<div class="card my-4"><div class="card-header d-flex justify-content-between align-items-center">' +
                '<span><i class="fa-solid fa-shield-halved me-1"></i> Licenças Bitdefender</span>' +
                '<a class="btn btn-sm btn-outline-dark" href="/bitdefender/?ClientId=' + encodeURIComponent(clientId) + '">Gerenciar</a></div>' +
                '<div class="card-body"><p class="small mb-2">Ativas: <b>' + (t.active || 0) + '</b> · Contratadas: <b>' + (t.quantity || 0) +
                '</b> · Em uso: <b>' + (t.used || 0) + '</b> · Livres: <b>' + (t.available || 0) + '</b> · Disponíveis p/ ativar: <b>' + (t.stock || 0) + '</b> · Vencem em 90 dias: <b>' + (t.expiring_90 || 0) + '</b></p>' +
                (stock ? '<p class="small mb-1">Disponíveis para ativar, por tipo:</p><ul class="small">' + stock + '</ul>' : '') +
                (rows ? '<div class="table-responsive"><table class="table table-sm border mb-0"><thead><tr><th>Tipo</th><th>Qtd.</th><th>Em uso</th><th>Livres</th><th>Status</th><th>Vencimento</th></tr></thead><tbody>' +
                    rows + '</tbody></table></div>' : '<p class="text-muted small mb-0">Nenhuma licença para este cliente.</p>') + '</div></div>'
            // Fora do elemento do Vue (#client), para a re-renderização da ficha não apagar o cartão.
            var container = document.getElementById('client')
            if (container) container.insertAdjacentHTML('afterend', '<div class="container px-4">' + html + '</div>')
        })
    }).catch(function () {})
})()
