// ╔══════════════════════════════════════════════════════════════════════╗
// ║ financialOverview.js — Dashboard: Financeiro (Início, slide 1)      ║
// ║ CONSART ERP                                                        ║
// ║                                                                      ║
// ║ Layout "números primeiro" (2026-12-20):                              ║
// ║ barra do topo (resumo + período + links), 4 números grandes com a    ║
// ║ tendência acumulada no período, gráfico de barras entradas × saídas  ║
// ║ por semana e a lista "Vence nos próximos 7 dias".                    ║
// ║                                                                      ║
// ║ ✅ KPIs: saldo previsto, a receber, a pagar, inadimplência          ║
// ║ ✅ Barras a receber × a pagar (previsto, por semana ou mês)         ║
// ║ ✅ Próximos vencimentos (/api/dashboard/proximos-vencimentos)       ║
// ║                                                                      ║
// ║ Usa as mesmas rotas dos cards antigos (/api/dashboard/...).          ║
// ║ Cada parte respeita a permissão do card antigo correspondente.       ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { moneyBR, fetchDashboard } from './dashboardUtils.js';
import { escapeHtml, formatInteger, formatPercentage } from './taxDashboardShared.js';
import { loadFinancialFlow } from './financialChartUtils.js?v=20261106-1';
import {
    getFinancialPeriod,
    financialPeriodQuery,
    financialPeriodLabel,
    renderFinancialPeriodPicker,
    bindFinancialPeriodPicker,
    onFinancialPeriodChange,
} from './dashboardPeriod.js?v=20261106-1';
import { showCenterModal } from '/public/includes/js/centerAlertModal.js';
import {
    neoPalette, neoLines, neoPairBars, neoRings, neoValueList, neoLegend, neoEmpty, neoShortMoney,
} from './neoCharts.js?v=20261220-5';

const DASHBOARD_KEY = 'financial-overview';
const RECEIVABLE_URL = '/public/accountsReceivable/accountsReceivable.html';
const PAYABLE_URL = '/public/accountsPayable/accountsPayable.html';

/** Cards antigos do slide Financeiro: a permissão de cada um continua valendo. */
export const FINANCIAL_ACCESS_KEYS = Object.freeze([
    'daily-receivables',
    'daily-payables',
    'monthly-receivables',
    'monthly-payables',
    'total-receivables',
    'total-payables',
    'customer-overdue',
    'overdue-expenses',
    'receivables-chart',
    'payables-chart',
]);

const COLORS = Object.freeze({
    receivable: '#2563eb',
    received: '#10b981',
    payable: '#f97316',
    paid: '#ef4444',
    overdue: '#dc2626',
    balance: '#1d4ed8',
    open: '#64748b',
});

function getCard(root) {
    return root.querySelector(`.dash-card[data-dashboard-key="${DASHBOARD_KEY}"]`);
}

function sum(rows, field) {
    return (Array.isArray(rows) ? rows : []).reduce((total, row) => total + Number(row?.[field] || 0), 0);
}

function safe(promise) {
    return promise.catch((error) => {
        console.warn('[dashboard][financial-overview] Partial load failed:', error);
        return null;
    });
}

function value(data) {
    return Number(data?.valor ?? data?.total ?? 0);
}

function titles(n) {
    return `${formatInteger(n)} ${Number(n) === 1 ? 'título' : 'títulos'}`;
}

export const financialOverviewDashboard = {

    key: DASHBOARD_KEY,

    /** Preenchido pelo includeDashboard.js antes do render(). */
    allowed: new Set(),

    can(side) {
        const a = this.allowed;
        if (side === 'receivable') return a.has('daily-receivables') || a.has('monthly-receivables') || a.has('total-receivables') || a.has('receivables-chart');
        if (side === 'payable') return a.has('daily-payables') || a.has('monthly-payables') || a.has('total-payables') || a.has('payables-chart');
        return a.has(side);
    },

    render() {
        const rec = this.can('receivable');
        const pay = this.can('payable');
        const kpi = (field, label, color, href, show) => `
                <a class="fin2-kpi" style="--k:${color}" href="${href}"${show ? '' : ' hidden'}>
                  <span class="fin2-kpi__label">${label}</span>
                  <strong class="fin2-kpi__value" data-fin-field="${field}">—</strong>
                  <small class="fin2-kpi__hint" data-fin-field="${field}Hint"></small>
                  <span class="fin2-kpi__spark" data-fin-spark="${field}"></span>
                </a>`;

        return `
          <article class="dash-card dash-card--analytics dash-card--block dash-card--fin2" data-dashboard-key="${DASHBOARD_KEY}">
            <div class="fin2">

              <section class="stock-lots-dash__top dash-block__top">
                <span class="stock-lots-dash__caption" data-fin-caption>Carregando financeiro…</span>
                ${renderFinancialPeriodPicker()}
                <span class="dash-block__links">
                  ${rec ? `<a class="stock-lots-dash__link" href="${RECEIVABLE_URL}">Contas a Receber →</a>` : ''}
                  ${pay ? `<a class="stock-lots-dash__link" href="${PAYABLE_URL}">Contas a Pagar →</a>` : ''}
                </span>
              </section>

              <section class="fin2__kpis">
                ${kpi('periodBalance', 'Saldo previsto no período', COLORS.balance, RECEIVABLE_URL, rec && pay)}
                ${kpi('periodReceivable', 'A receber no período', COLORS.received, RECEIVABLE_URL, rec)}
                ${kpi('periodPayable', 'A pagar no período', COLORS.payable, PAYABLE_URL, pay)}
                ${kpi('customerOverdue', 'Inadimplência de clientes', COLORS.overdue, RECEIVABLE_URL, this.can('customer-overdue'))}
              </section>

              <section class="neo-row neo-row--fin">
                <section class="fin2-panel neo-panel"${rec || pay ? '' : ' hidden'}>
                  <header class="fin2-panel__header"><h3 data-fin-chart-title>Entradas × saídas</h3></header>
                  <div class="fin2-panel__body" data-fin-bars></div>
                </section>

                <section class="fin2-panel neo-panel"${rec || pay ? '' : ' hidden'}>
                  <header class="fin2-panel__header"><h3>Realizado no período</h3></header>
                  <div class="fin2-panel__body" data-fin-realized></div>
                </section>

                <section class="fin2-panel neo-panel"${rec || pay ? '' : ' hidden'}>
                  <header class="fin2-panel__header">
                    <h3>Vence nos próximos 7 dias</h3>
                    <a class="stock-lots-dash__link" href="${rec ? RECEIVABLE_URL : PAYABLE_URL}">Ver todos →</a>
                  </header>
                  <div class="fin2-panel__body" data-fin-upcoming></div>
                </section>
              </section>

            </div>
          </article>
        `;
    },

    async load(root) {
        const card = getCard(root);
        if (!card) return;

        if (card.dataset.finBound !== '1') {
            card.dataset.finBound = '1';
            bindFinancialPeriodPicker(card, {
                onError: (message) => showCenterModal({ variant: 'warning', title: 'Período', message }),
            });
            onFinancialPeriodChange(() => {
                card.classList.add('is-loading');
                loadAll(this, card).finally(() => card.classList.remove('is-loading'));
            });
        }

        await loadAll(this, card);
    },
};

async function loadAll(dashboard, card) {
    const period = getFinancialPeriod();
    const query = financialPeriodQuery(period);
    const rec = dashboard.can('receivable');
    const pay = dashboard.can('payable');
    const skip = Promise.resolve(null);
    const tipos = [rec && 'receber', pay && 'pagar'].filter(Boolean).join(',');

    const [flow, recPeriod, payPeriod, overdue, expenses, upcoming] = await Promise.all([
        rec || pay ? safe(loadFinancialFlow(query)) : skip,
        rec ? safe(fetchDashboard(`/api/dashboard/total-receber-mes?${query}`)) : skip,
        pay ? safe(fetchDashboard(`/api/dashboard/total-pagar-mes?${query}`)) : skip,
        dashboard.can('customer-overdue') ? safe(fetchDashboard(`/api/dashboard/inadimplencia?${query}`)) : skip,
        dashboard.can('overdue-expenses') ? safe(fetchDashboard(`/api/dashboard/inadimplencia-despesas?${query}`)) : skip,
        tipos ? safe(fetchDashboard(`/api/dashboard/proximos-vencimentos?dias=6&limit=1&tipos=${tipos}`)) : skip,
    ]);

    const label = financialPeriodLabel(period);
    const receivables = rec ? flow?.receivables || [] : [];
    const payables = pay ? flow?.payables || [] : [];
    const received = sum(receivables, 'settled');
    const paid = sum(payables, 'settled');

    card.querySelector('[data-fin-caption]').textContent =
        `Contas a receber e a pagar · ${label} · por data de vencimento`;

    const recValue = value(recPeriod);
    const payValue = value(payPeriod);

    setField(card, 'periodBalance', moneyBR(recValue - payValue));
    setField(card, 'periodBalanceHint', `a receber ${moneyBR(recValue)} − a pagar ${moneyBR(payValue)}`);
    setField(card, 'periodReceivable', moneyBR(recValue));
    setField(card, 'periodReceivableHint', `${moneyBR(received)} já recebido no período`);
    setField(card, 'periodPayable', moneyBR(payValue));
    setField(card, 'periodPayableHint', `${moneyBR(paid)} já pago no período`);

    if (overdue) {
        const n = Number(overdue.titulosAbertos ?? overdue.qtd ?? 0);
        setField(card, 'customerOverdue', moneyBR(overdue.totalAberto || 0));
        let hint = n ? `${titles(n)} vencido(s) no período` : 'Nenhum título vencido no período';
        if (expenses) hint += ` · despesas atrasadas ${formatPercentage(expenses.percentual ?? expenses.perc ?? 0, 1)}`;
        setField(card, 'customerOverdueHint', hint);
    }

    // Tendência acumulada no período (previsto por dia de vencimento).
    const cumulative = (rows) => {
        let acc = 0;
        return rows.map((r) => (acc += Number(r.expected || 0)));
    };
    const recCum = cumulative(receivables);
    const payCum = cumulative(payables);
    sparkline(card, 'periodReceivable', recCum, COLORS.received);
    sparkline(card, 'periodPayable', payCum, COLORS.payable);
    sparkline(card, 'periodBalance', recCum.map((v, i) => v - (payCum[i] || 0)), COLORS.balance);

    renderBars(card, receivables, payables, rec, pay);
    renderRealized(card, { rec, pay, recValue, payValue, received, paid, overdue: overdue ? Number(overdue.totalAberto || 0) : null });
    renderUpcoming(card, upcoming, rec, pay);
}

function setField(card, field, text) {
    const el = card.querySelector(`[data-fin-field="${field}"]`);
    if (el) el.textContent = text;
}

function sparkline(card, field, values, color) {
    const host = card.querySelector(`[data-fin-spark="${field}"]`);
    if (!host) return;
    if (values.length < 2 || values.every((v) => v === 0)) {
        host.innerHTML = '';
        return;
    }
    const w = 200;
    const h = 40;
    const max = Math.max(...values);
    const min = Math.min(0, ...values);
    const range = max - min || 1;
    const pts = values.map((v, i) => `${((i / (values.length - 1)) * w).toFixed(1)},${(h - 3 - ((v - min) / range) * (h - 6)).toFixed(1)}`).join(' ');
    host.innerHTML = `
      <svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
        <polygon points="0,${h} ${pts} ${w},${h}" fill="${color}" opacity=".10"></polygon>
        <polyline points="${pts}" fill="none" stroke="${color}" stroke-width="2" vector-effect="non-scaling-stroke"></polyline>
      </svg>`;
}

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** Agrupa os dias em semanas (até 62 dias) ou meses (períodos maiores). */
function groupFlow(receivables, payables) {
    const days = receivables.length ? receivables : payables;
    const byMonth = days.length > 62;
    const buckets = [];
    const index = new Map();
    const dm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

    days.forEach((row, i) => {
        const iso = String(row.date || '').slice(0, 10);
        const key = byMonth ? iso.slice(0, 7) : String(Math.floor(i / 7));
        if (!index.has(key)) {
            index.set(key, buckets.length);
            buckets.push({
                label: byMonth ? `${MONTHS[Number(iso.slice(5, 7)) - 1]}/${iso.slice(2, 4)}` : dm(iso),
                first: iso, last: iso, rec: 0, pay: 0,
            });
        }
        buckets[index.get(key)].last = iso;
    });

    const add = (rows, field) => rows.forEach((row, i) => {
        const iso = String(row.date || '').slice(0, 10);
        const key = byMonth ? iso.slice(0, 7) : String(Math.floor(i / 7));
        const b = buckets[index.get(key)];
        if (b) b[field] += Number(row.expected || 0);
    });
    add(receivables, 'rec');
    add(payables, 'pay');

    if (!byMonth) buckets.forEach((b) => { b.label = b.first === b.last ? dm(b.first) : `${dm(b.first)}–${dm(b.last)}`; });
    return { buckets, byMonth };
}

function shortMoney(v) {
    const n = Number(v || 0);
    if (Math.abs(n) >= 1_000_000) return `R$ ${(n / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`;
    if (Math.abs(n) >= 1_000) return `R$ ${(n / 1_000).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} mil`;
    return `R$ ${n.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}`;
}

function renderBars(card, receivables, payables, rec, pay) {
    const host = card.querySelector('[data-fin-bars]');
    if (!host) return;
    const p = neoPalette();
    const { buckets, byMonth } = groupFlow(receivables, payables);
    const title = card.querySelector('[data-fin-chart-title]');
    if (title) title.textContent = `Entradas × saídas por ${byMonth ? 'mês' : 'semana'} · previsto`;

    if (!buckets.length || buckets.every((b) => !b.rec && !b.pay)) {
        host.innerHTML = neoEmpty('Nenhum título vencendo no período.');
        return;
    }

    const series = [
        rec && { label: 'A receber', color: p.blue, values: buckets.map((b) => b.rec) },
        pay && { label: 'A pagar', color: p.red, values: buckets.map((b) => b.pay) },
    ].filter(Boolean);
    const labels = buckets.map((b) => b.label);
    const chart = buckets.length >= 3
        ? neoLines({ labels, series, w: 900, h: 300, label: 'A receber e a pagar previstos' })
        : neoPairBars({
            groups: buckets.map((b) => ({ label: b.label, a: b.rec, b: b.pay })),
            first: { label: 'A receber', color: p.blue },
            second: { label: 'A pagar', color: p.red },
            w: 900, h: 300,
        });
    host.innerHTML = chart + (series.length > 1 ? neoLegend(series) : '');
}

function renderRealized(card, { rec, pay, recValue, payValue, received, paid, overdue }) {
    const host = card.querySelector('[data-fin-realized]');
    if (!host) return;
    const p = neoPalette();
    const items = [];
    const pcts = [];
    const pct = (part, whole) => (whole > 0 ? (part / whole) * 100 : 0);
    if (rec) {
        items.push({ label: 'Recebido', value: received, color: p.blue, fraction: pct(received, recValue) / 100, title: `Recebido ${moneyBR(received)} de ${moneyBR(recValue)}` });
        pcts.push(pct(received, recValue));
    }
    if (pay) {
        items.push({ label: 'Pago', value: paid, color: p.red, fraction: pct(paid, payValue) / 100, title: `Pago ${moneyBR(paid)} de ${moneyBR(payValue)}` });
        pcts.push(pct(paid, payValue));
    }
    if (overdue != null && rec) {
        items.push({ label: 'Vencido sem pagar', value: overdue, color: p.amber, fraction: pct(overdue, recValue) / 100, title: `Inadimplência ${moneyBR(overdue)}` });
        pcts.push(pct(overdue, recValue));
    }
    if (!items.length || (!recValue && !payValue)) {
        host.innerHTML = neoEmpty('Nenhum título no período.');
        return;
    }
    const first = items[0];
    host.innerHTML = neoRings(items, {
        center: `${Math.round(pcts[0])}%`,
        caption: first.label,
        label: 'Realizado no período',
    }) + neoValueList(items, { pcts });
}

const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

function renderUpcoming(card, data, rec, pay) {
    const host = card.querySelector('[data-fin-upcoming]');
    if (!host) return;
    if (!data) {
        host.innerHTML = neoEmpty('Não foi possível carregar os vencimentos.');
        return;
    }
    const p = neoPalette();
    const byDay = new Map((Array.isArray(data.porDia) ? data.porDia : []).map((d) => [d.dueDate, d]));
    const today = new Date();
    const groups = [];
    for (let i = 0; i < 7; i += 1) {
        const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
        const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const row = byDay.get(iso) || {};
        groups.push({ label: i === 0 ? 'hoje' : WEEKDAYS[d.getDay()], a: rec ? Number(row.receber || 0) : 0, b: pay ? Number(row.pagar || 0) : 0 });
    }
    if (groups.every((g) => !g.a && !g.b)) {
        host.innerHTML = neoEmpty('Nada vence nos próximos 7 dias.');
        return;
    }
    const kilo = (v) => (Number(v) >= 1000 ? `${(Number(v) / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}k` : Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 0 }));
    host.innerHTML = neoPairBars({
        groups,
        first: { label: 'A receber', color: p.blue },
        second: { label: 'A pagar', color: p.red },
        format: (v) => (Number(v) > 0 ? kilo(v) : ''),
        w: 460, h: 300,
        label: 'Vencimentos dos próximos 7 dias',
    }) + neoLegend([rec && { label: 'A receber', color: p.blue }, pay && { label: 'A pagar', color: p.red }].filter(Boolean));
}

export default financialOverviewDashboard;
