// ╔══════════════════════════════════════════════════════════════════════╗
// ║ homeToday.js — Home: "O que precisa de atenção hoje"                ║
// ║ CONSART ERP                                                        ║
// ║                                                                      ║
// ║ Cartões de ação acima do carrossel de dashboards:                    ║
// ║   • Contas vencendo hoje      (daily-receivables / daily-payables)   ║
// ║   • Títulos vencidos          (customer-overdue)                     ║
// ║   • Clientes para contatar    (cartão do dashBoardAlerts.js)         ║
// ║   • Itens para comprar        (stock-replenishment)                  ║
// ║   • Lotes vencendo            (stock-lots-expiry)                    ║
// ║   • NF-e para manifestar      (sales-taxes / tax-assessment)         ║
// ║                                                                      ║
// ║ Cada cartão só aparece com a permissão do dashboard correspondente. ║
// ║ CSS: /public/includes/css/homeToday.css                              ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { moneyBR, fetchDashboard } from './dashboardUtils.js';
import { escapeHtml, formatInteger } from './taxDashboardShared.js';

const URLS = Object.freeze({
    receivable: '/public/accountsReceivable/accountsReceivable.html',
    payable: '/public/accountsPayable/accountsPayable.html',
    stock: '/public/productsStock/productsStock.html',
    lots: '/public/productsStockLots/productsStockLots.html',
    nfeInbox: '/public/nfeInbox/nfeInbox.html',
});

const NFE_INBOX_DAYS = 30;

const ICONS = Object.freeze({
    today: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M5 3 2 6M19 3l3 3"/></svg>',
    overdue: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>',
    buy: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.7 12.4a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6"/></svg>',
    lots: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/></svg>',
    nfe: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/></svg>',
});

function safe(promise) {
    return promise.catch((error) => {
        console.warn('[homeToday] Partial load failed:', error);
        return null;
    });
}

function plural(n, one, many) {
    return `${formatInteger(n)} ${Number(n) === 1 ? one : many}`;
}

function greeting() {
    const hour = new Date().getHours();
    if (hour < 12) return 'Bom dia';
    if (hour < 18) return 'Boa tarde';
    return 'Boa noite';
}

function todayLabel() {
    const text = new Date().toLocaleDateString('pt-BR', {
        weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric',
    });
    return text.charAt(0).toUpperCase() + text.slice(1);
}

function isoDaysAgo(days) {
    const d = new Date();
    d.setDate(d.getDate() - days);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function cardHtml({ key, tone, icon, title, href, action }) {
    return `
      <a class="home-today__card" data-today-card="${key}" data-tone="${tone}" href="${href}" hidden>
        <span class="home-today__icon" aria-hidden="true">${ICONS[icon]}</span>
        <span class="home-today__content">
          <span class="home-today__label">${escapeHtml(title)}</span>
          <strong class="home-today__value" data-today-value>—</strong>
          <span class="home-today__hint" data-today-hint>Carregando…</span>
        </span>
        <span class="home-today__action">${escapeHtml(action)} →</span>
      </a>`;
}

export const homeTodayPanel = {

    allowed: new Set(),

    can(key) {
        return this.allowed.has(key);
    },

    /** Monta a seção (antes do carrossel). Retorna o elemento. */
    mount(root, allowed) {
        this.allowed = allowed instanceof Set ? allowed : new Set();
        const previous = root.querySelector('.home-today');
        if (previous) {
            // Recarga: devolve o cartão "Clientes para contatar" antes de remover o painel antigo.
            const betterDate = previous.querySelector('#alert-better-date');
            const alertsRow = document.querySelector('.dashboard-alerts-row');
            if (betterDate && alertsRow) alertsRow.append(betterDate);
            previous.remove();
        }

        const canRec = this.can('daily-receivables');
        const canPay = this.can('daily-payables');

        const cards = [
            (canRec || canPay) && { key: 'due-today', tone: 'orange', icon: 'today', title: 'Contas vencendo hoje', href: canRec ? URLS.receivable : URLS.payable, action: 'Ver contas' },
            this.can('customer-overdue') && { key: 'overdue', tone: 'red', icon: 'overdue', title: 'Títulos vencidos', href: URLS.receivable, action: 'Ver inadimplência' },
            { key: 'better-date', slot: true },
            this.can('stock-replenishment') && { key: 'buy', tone: 'blue', icon: 'buy', title: 'Itens para comprar', href: URLS.stock, action: 'Ver reposição' },
            this.can('stock-lots-expiry') && { key: 'lots', tone: 'amber', icon: 'lots', title: 'Lotes perto de vencer', href: URLS.lots, action: 'Ver lotes' },
            (this.can('sales-taxes') || this.can('tax-assessment')) && { key: 'nfe', tone: 'purple', icon: 'nfe', title: 'NF-e para manifestar', href: URLS.nfeInbox, action: 'Manifestar' },
        ].filter(Boolean);

        const section = document.createElement('section');
        section.className = 'home-today';
        section.setAttribute('aria-label', 'O que precisa de atenção hoje');
        section.innerHTML = `
          <header class="home-today__header">
            <strong>${greeting()} · o que precisa de atenção hoje</strong>
            <span>${escapeHtml(todayLabel())}</span>
          </header>
          <div class="home-today__grid">
            ${cards.map((c) => (c.slot
                ? `<div class="home-today__slot" data-today-slot="${c.key}" hidden></div>`
                : cardHtml(c))).join('')}
          </div>`;

        root.prepend(section);
        return section;
    },

    /** Coloca o cartão "Clientes para contatar" (dashBoardAlerts.js) no painel. */
    adoptBetterDateCard(section) {
        const card = document.getElementById('alert-better-date');
        const slot = section?.querySelector('[data-today-slot="better-date"]');
        if (!card || !slot) return false;

        const alertsRow = card.closest('.dashboard-alerts-row');
        card.classList.remove('is-compact');
        card.classList.add('is-today');
        slot.replaceWith(card);
        if (alertsRow && !alertsRow.querySelector('.dashboard-alert-card')) alertsRow.hidden = true;
        return true;
    },

    async load(root) {
        const section = root.querySelector('.home-today');
        if (!section) return;

        const has = (key) => Boolean(section.querySelector(`[data-today-card="${key}"]`));
        const skip = Promise.resolve(null);

        const [today, replenishment, lots, nfe] = await Promise.all([
            has('due-today') || has('overdue') ? safe(fetchDashboard('/api/dashboard/hoje-resumo')) : skip,
            has('buy') ? safe(fetchDashboard('/api/productsStock/replenishment/dashboard?limit=1')) : skip,
            has('lots') ? safe(fetchDashboard('/api/productsStockLots/dashboard?months=1&limit=1')) : skip,
            has('nfe') ? safe(fetchDashboard(`/api/nfe-inbox?manifestacao=SEM&limit=1&dataIni=${isoDaysAgo(NFE_INBOX_DAYS)}`)) : skip,
        ]);

        const canRec = this.can('daily-receivables');
        const canPay = this.can('daily-payables');

        if (today) {
            const rec = today.receber || {};
            const pay = today.pagar || {};

            const count = (canRec ? rec.hojeQtd || 0 : 0) + (canPay ? pay.hojeQtd || 0 : 0);
            const parts = [];
            if (canRec) parts.push(`${moneyBR(rec.hojeValor)} a receber`);
            if (canPay) parts.push(`${moneyBR(pay.hojeValor)} a pagar`);
            fill(section, 'due-today', formatInteger(count), parts.join(' · '));

            const overdueQtd = Number(rec.vencidosQtd || 0);
            fill(section, 'overdue', formatInteger(overdueQtd), overdueQtd
                ? `${moneyBR(rec.vencidosValor)} · ${plural(rec.vencidosClientes, 'cliente', 'clientes')}`
                : 'Nenhum cliente em atraso');
        } else {
            fail(section, 'due-today');
            fail(section, 'overdue');
        }

        if (replenishment) {
            const situations = Array.isArray(replenishment.situations) ? replenishment.situations : [];
            const by = (key) => situations.find((s) => s.key === key) || { items: 0, buy_value: 0 };
            const items = Number(by('BUY').items || 0) + Number(by('ZERO_SALES').items || 0);
            const value = Number(by('BUY').buy_value || 0) + Number(by('ZERO_SALES').buy_value || 0);
            const suppliers = (replenishment.orders || []).length;
            fill(section, 'buy', formatInteger(items), items
                ? `${moneyBR(value)} estimado · ${plural(suppliers, 'fornecedor', 'fornecedores')}`
                : 'Estoque acima do ponto de pedido');
        } else {
            fail(section, 'buy');
        }

        if (lots && lots.enabled !== false) {
            const situations = Array.isArray(lots.situations) ? lots.situations : [];
            const first = situations.find((s) => /^B\d$/.test(s.key));
            const expired = situations.find((s) => s.key === 'EXPIRED') || { lots: 0, value: 0 };
            const label = section.querySelector('[data-today-card="lots"] .home-today__label');
            if (first && label) label.textContent = `Lotes vencendo em até ${first.days} dias`;
            const n = Number(first?.lots || 0);
            const hint = Number(expired.lots || 0)
                ? `${moneyBR(expired.value)} já vencido em ${plural(expired.lots, 'lote', 'lotes')}`
                : (n ? `${moneyBR(first.value)} em estoque` : 'Nenhum lote vencido');
            fill(section, 'lots', formatInteger(n), hint);
        } else if (lots && lots.enabled === false) {
            section.querySelector('[data-today-card="lots"]')?.remove();
        } else {
            fail(section, 'lots');
        }

        if (nfe) {
            const total = Number(nfe.total || 0);
            fill(section, 'nfe', formatInteger(total), total
                ? `Recebidas nos últimos ${NFE_INBOX_DAYS} dias sem manifestação`
                : `Tudo manifestado nos últimos ${NFE_INBOX_DAYS} dias`);
        } else {
            fail(section, 'nfe');
        }
    },
};

function fill(section, key, value, hint) {
    const card = section.querySelector(`[data-today-card="${key}"]`);
    if (!card) return;
    card.querySelector('[data-today-value]').textContent = value;
    card.querySelector('[data-today-hint]').textContent = hint;
    card.classList.toggle('is-zero', value === '0');
    card.hidden = false;
}

function fail(section, key) {
    const card = section.querySelector(`[data-today-card="${key}"]`);
    if (!card) return;
    card.querySelector('[data-today-hint]').textContent = 'Não foi possível carregar.';
    card.hidden = false;
}

export default homeTodayPanel;
