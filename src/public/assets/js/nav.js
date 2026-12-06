;(function () {
    var SECTIONS = [
        {
            id: 'operacoes',
            label: 'Operações',
            icon: 'fa-solid fa-clipboard-list',
            items: [
                { label: 'Chamados', href: '/tickets/' },
                { label: 'Ordens de Serviço', href: '/service_orders/' },
                { label: 'Assinaturas', href: '/subscriptions/' },
                // Módulo opcional: só aparece com bitdefender_enabled = true (ver loadOptionalModules).
                { label: 'Licenças Bitdefender', href: '/bitdefender/', module: 'bitdefender' },
                { label: 'Protocolos', href: '/protocols/' },
            ],
        },
        {
            id: 'crm',
            label: 'CRM',
            icon: 'fa-solid fa-handshake',
            items: [
                { label: 'Funil de vendas', href: '/crm/' },
                { label: 'Leads', href: '/crm/leads.html' },
                { label: 'Relatório de vendas', href: '/crm/reports.html' },
            ],
        },
        {
            id: 'clientes',
            label: 'Clientes',
            icon: 'fa-solid fa-users',
            items: [
                { label: 'Clientes', href: '/clients/' },
                { label: 'Projetos', href: '/projects/' },
                { label: 'Cobranças', href: '/billings/' },
            ],
        },
        {
            id: 'financeiro',
            label: 'Financeiro',
            icon: 'fa-solid fa-landmark',
            items: [
                { label: 'Contas a Pagar', href: '/payables/' },
                { label: 'Contas Bancárias', href: '/bank-accounts/' },
                { label: 'Conciliação Bancária', href: '/reconciliation/' },
                { label: 'NFS-e', href: '/nfse/' },
                { label: 'Vendedores', href: '/sellers/' },
                { label: 'Transferências', href: '/bank-transfers/' },
                { label: 'Centros de Custo', href: '/cost-centers/' },
            ],
        },
        {
            id: 'relatorios',
            label: 'Relatórios',
            icon: 'fa-solid fa-chart-line',
            items: [
                { label: 'Fluxo de Caixa', href: '/financial-history/' },
                { label: 'DRE', href: '/dre-report/' },
                { label: 'Despesas', href: '/expense-report/' },
                { label: 'Inadimplência', href: '/commercial-reports/?tab=inadimplencia' },
                { label: 'Vendas e Comissões', href: '/commercial-reports/?tab=vendas' },
                { label: 'Recorrência (MRR)', href: '/commercial-reports/?tab=recorrencia' },
            ],
        },
        {
            id: 'config',
            label: 'Config',
            icon: 'fa-solid fa-gear',
            items: [
                { label: 'Produtos', href: '/products/' },
                { label: 'Fornecedores', href: '/suppliers/' },
                { label: 'Servidores', href: '/servers/' },
                { label: 'Configurações', href: '/config/' },
            ],
        },
    ]

    var path = window.location.pathname

    // Seção/item ativos pela pasta da página (ignora query e a barra final): /crm/lead.html → /crm/.
    function base(href) {
        return href.split('?')[0].replace(/\/$/, '')
    }

    // Páginas com item próprio no menu (ex.: /crm/leads.html) não acendem o item da pasta (/crm/).
    var EXPLICIT = []
    SECTIONS.forEach(function (s) {
        s.items.forEach(function (i) { if (base(i.href).indexOf('.html') !== -1) EXPLICIT.push(base(i.href)) })
    })

    function itemActive(href) {
        var b = base(href)
        if (b.indexOf('.html') !== -1) return path === b
        if (EXPLICIT.indexOf(path) !== -1) return false
        return path === b || path.indexOf(b + '/') === 0
    }

    function sectionActive(s) {
        return s.items.some(function (i) { return itemActive(i.href) })
    }

    // ── Desktop nav ───────────────────────────────────────────────
    function buildDesktop() {
        var html = '<div class="cx-desktop-nav">'
        SECTIONS.forEach(function (s) {
            var active = sectionActive(s)
            html += '<div class="btn-group">'
            html += '<button type="button" class="btn btn-sm dropdown-toggle ' +
                (active ? 'btn-dark' : 'btn-outline-secondary') +
                '" data-bs-toggle="dropdown" aria-expanded="false">' +
                '<i class="' + s.icon + ' me-1"></i>' + s.label +
                '</button>'
            html += '<ul class="dropdown-menu">'
            s.items.forEach(function (item) {
                html += '<li><a class="dropdown-item' + (itemActive(item.href) ? ' active' : '') +
                    '" href="' + item.href + '">' + item.label + '</a></li>'
            })
            html += '</ul></div>'
        })
        html += '</div>'
        return html
    }

    // ── Mobile bottom nav + drawers ───────────────────────────────
    function buildMobile() {
        var TABS = [
            { label: 'Início', icon: 'fa-solid fa-house', href: '/dashboard', direct: true },
            { label: 'Operações', icon: 'fa-solid fa-clipboard-list', section: 'operacoes' },
            { label: 'CRM', icon: 'fa-solid fa-handshake', section: 'crm' },
            { label: 'Clientes', icon: 'fa-solid fa-users', section: 'clientes' },
            { label: 'Financeiro', icon: 'fa-solid fa-landmark', section: 'financeiro' },
            { label: 'Mais', icon: 'fa-solid fa-ellipsis', section: 'mais' },
        ]

        // Merge relatórios + config into "mais"
        var MAIS = { id: 'mais', label: 'Mais', items: [] }
        ;['relatorios', 'config'].forEach(function (id) {
            var s = SECTIONS.find(function (x) { return x.id === id })
            if (s) MAIS.items = MAIS.items.concat(s.items)
        })
        var allSections = SECTIONS.concat([MAIS])

        var bottomBar = '<nav class="cx-bottom-nav" id="cx-bottom-nav">'
        TABS.forEach(function (tab) {
            var active = tab.direct
                ? path === tab.href || path === '/dashboard.html'
                : (function () {
                      var s = allSections.find(function (x) { return x.id === tab.section })
                      return s ? s.items.some(function (i) { return itemActive(i.href) }) : false
                  })()
            if (tab.direct) {
                bottomBar += '<a href="' + tab.href + '" class="cx-bottom-nav__item' +
                    (active ? ' cx-bottom-nav__item--active' : '') + '">' +
                    '<i class="' + tab.icon + '"></i><span>' + tab.label + '</span></a>'
            } else {
                bottomBar += '<button type="button" class="cx-bottom-nav__item' +
                    (active ? ' cx-bottom-nav__item--active' : '') +
                    '" onclick="cxNavToggle(\'' + tab.section + '\')">' +
                    '<i class="' + tab.icon + '"></i><span>' + tab.label + '</span></button>'
            }
        })
        bottomBar += '</nav>'

        // Drawers
        var drawers = ''
        ;['operacoes', 'crm', 'clientes', 'financeiro', 'mais'].forEach(function (id) {
            var s = allSections.find(function (x) { return x.id === id })
            if (!s) return
            drawers += '<div id="cx-drawer-' + id + '" class="cx-drawer" style="display:none">' +
                '<div class="cx-drawer__overlay" onclick="cxNavClose()"></div>' +
                '<div class="cx-drawer__panel">' +
                '<div class="cx-drawer__header">' +
                '<span>' + (s.label || id) + '</span>' +
                '<button class="cx-drawer__close" onclick="cxNavClose()">' +
                '<i class="fa-solid fa-xmark"></i></button></div>' +
                '<ul class="cx-drawer__list">'
            s.items.forEach(function (item) {
                drawers += '<li><a href="' + item.href + '" class="cx-drawer__link' +
                    (itemActive(item.href) ? ' cx-drawer__link--active' : '') + '">' +
                    item.label + '</a></li>'
            })
            drawers += '</ul></div></div>'
        })

        return bottomBar + drawers
    }

    // ── Inject ────────────────────────────────────────────────────
    // Cabeçalho igual em todas as telas: barra do logo + faixa do menu, ambas na mesma largura (.container),
    // logo abaixo da barra do topo. Menus antigos escritos à mão nas páginas são removidos (com a linha <hr> que
    // vinha depois deles), para nenhuma tela ficar com o menu em outro lugar.
    function removeLegacyNav() {
        var candidates = document.querySelectorAll('[data-bs-toggle="dropdown"]')
        for (var i = 0; i < candidates.length; i++) {
            var text = candidates[i].textContent
            if (text.indexOf('Gestão') === -1 && text.indexOf('Operações') === -1) continue
            if (candidates[i].closest('#cx-nav-placeholder')) continue
            var block = candidates[i].closest('.col') || candidates[i].closest('.d-flex')
            if (!block || !block.parentNode) continue
            var next = block.nextElementSibling
            if (next && next.tagName === 'HR') next.parentNode.removeChild(next)
            block.parentNode.removeChild(block)
        }
    }

    function inject() {
        removeLegacyNav()

        var navbar = document.querySelector('nav.navbar')
        if (navbar) {
            var inner = navbar.querySelector('.container, .container-fluid')
            if (inner) inner.className = 'container'
        }

        var placeholder = document.createElement('div')
        placeholder.id = 'cx-nav-placeholder'
        placeholder.className = 'cx-nav-row'
        placeholder.innerHTML = '<div class="container">' + buildDesktop() + '</div>'

        if (navbar && navbar.parentNode) navbar.parentNode.insertBefore(placeholder, navbar.nextSibling)
        else document.body.prepend(placeholder)

        // Mobile: append to body
        var mobileWrap = document.createElement('div')
        mobileWrap.id = 'cx-mobile-nav-root'
        mobileWrap.innerHTML = buildMobile()
        document.body.appendChild(mobileWrap)
    }

    // ── Global helpers ────────────────────────────────────────────
    window.cxNavToggle = function (id) {
        ;['operacoes', 'crm', 'clientes', 'financeiro', 'mais'].forEach(function (sid) {
            var el = document.getElementById('cx-drawer-' + sid)
            if (el) {
                if (sid === id) {
                    el.style.display = el.style.display === 'none' ? 'flex' : 'none'
                } else {
                    el.style.display = 'none'
                }
            }
        })
    }

    window.cxNavClose = function () {
        ;['operacoes', 'crm', 'clientes', 'financeiro', 'mais'].forEach(function (id) {
            var el = document.getElementById('cx-drawer-' + id)
            if (el) el.style.display = 'none'
        })
    }

    // Módulos opcionais (desligados por padrão): o item é removido do menu se o módulo não estiver ativo,
    // e o Bitdefender ganha um contador de notificações de vencimento não lidas.
    function loadOptionalModules() {
        var token = localStorage.getItem('token')
        var type = localStorage.getItem('type')
        if (!token || !type || !window.fetch) return removeModule('bitdefender')
        var headers = { Authorization: type + ' ' + token }
        fetch('/api/bitdefender/settings', { headers: headers })
            .then(function (r) { return r.ok ? r.json() : null })
            .then(function (s) {
                if (!s || !s.enabled) return removeModule('bitdefender')
                return fetch('/api/bitdefender/notifications', { headers: headers })
                    .then(function (r) { return r.ok ? r.json() : null })
                    .then(function (n) { if (n && n.unread) badgeModule('bitdefender', n.unread) })
            })
            .catch(function () { removeModule('bitdefender') })
    }

    function moduleLinks(name) {
        var href = null
        SECTIONS.forEach(function (s) { s.items.forEach(function (i) { if (i.module === name) href = i.href }) })
        return href ? document.querySelectorAll('a[href="' + href + '"]') : []
    }

    function removeModule(name) {
        var links = moduleLinks(name)
        for (var i = 0; i < links.length; i++) {
            var li = links[i].closest('li')
            ;(li || links[i]).parentNode.removeChild(li || links[i])
        }
    }

    function badgeModule(name, count) {
        var links = moduleLinks(name)
        for (var i = 0; i < links.length; i++)
            links[i].insertAdjacentHTML('beforeend', ' <span class="badge bg-danger">' + count + '</span>')
    }

    function start() {
        inject()
        loadOptionalModules()
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start)
    } else {
        start()
    }
})()
