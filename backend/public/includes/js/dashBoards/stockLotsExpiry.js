// ╔══════════════════════════════════════════════════════════════════════╗
// ║ stockLotsExpiry.js — Dashboard: Validade dos lotes (Início)         ║
// ║ CONSART ERP                                                        ║
// ║                                                                      ║
// ║ ✅ Lotes por situação (faixas de Estoque por Lote → Alertas)        ║
// ║ ✅ Valor em estoque por situação (rosca)                            ║
// ║ ✅ Próximos a vencer (FEFO)                                          ║
// ║ ✅ Vencimentos por mês (próximos 6 meses)                           ║
// ║ ✅ KPIs: vencido, primeira faixa, bloqueados, sem validade          ║
// ║                                                                      ║
// ║ Fonte: GET /api/productsStockLots/dashboard                          ║
// ║ Liga/desliga: "Card no Dashboard / início" nos parâmetros de alerta ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { moneyBR, fetchDashboard } from './dashboardUtils.js';
import { escapeHtml, formatInteger } from './taxDashboardShared.js';
import { neoPalette, neoRings, neoValueList, neoLedColumns, neoShortMoney, neoMoney, neoEmpty } from './neoCharts.js?v=20261220-6';

const DASHBOARD_KEY = 'stock-lots-expiry';
const ENDPOINT = '/api/productsStockLots/dashboard';
const MODULE_URL = '/public/productsStockLots/productsStockLots.html';
const MONTHS = 6;
const MONTH_NAMES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

function qty(value) {
    return Number(value || 0).toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 3 });
}

function dateBR(value) {
    const iso = String(value || '').slice(0, 10);
    if (!iso) return '—';
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
}

function lotsLabel(n) {
    return `${formatInteger(n)} ${Number(n) === 1 ? 'lote' : 'lotes'}`;
}

function getCard(root) {
    return root.querySelector(`.dash-card[data-dashboard-key="${DASHBOARD_KEY}"]`);
}

export const stockLotsExpiryDashboard = {

    key: DASHBOARD_KEY,

    render() {
        // Layout "números primeiro": 4 números grandes, depois
        // Próximos a vencer (largo) + Lotes por situação, Vencimentos por mês + Valor por situação.
        return `
          <article class="dash-card dash-card--analytics dash-card--lots dash-card--block dash-card--fin2" data-dashboard-key="${DASHBOARD_KEY}">
            <div class="sales-analytics stock-lots-dash fin2">

              <section class="sales-analytics__period stock-lots-dash__top dash-block__top">
                <span class="stock-lots-dash__caption dash-block__caption" data-lots-caption>Carregando lotes…</span>
                <a class="stock-lots-dash__link" href="${MODULE_URL}" title="Abrir Estoque por Lote">Abrir Estoque por Lote →</a>
              </section>

              <div class="stock-lots-dash__off" data-lots-off hidden>
                O card de validade está desligado em <b>Estoque por Lote → Alertas de validade → Card no Dashboard / início</b>.
              </div>

              <section class="fin2__kpis" data-lots-kpis>
                <a class="fin2-kpi" style="--k:#dc2626" href="${MODULE_URL}" data-lots-kpi="expired">
                  <span class="fin2-kpi__label">Valor vencido em estoque</span>
                  <strong class="fin2-kpi__value" data-lots-field="expiredValue">R$ 0,00</strong>
                  <small class="fin2-kpi__hint" data-lots-field="expiredHint"></small>
                </a>
                <a class="fin2-kpi" style="--k:#ea580c" href="${MODULE_URL}" data-lots-kpi="first">
                  <span class="fin2-kpi__label" data-lots-field="firstLabel">Vence em até 30 dias</span>
                  <strong class="fin2-kpi__value" data-lots-field="firstValue">R$ 0,00</strong>
                  <small class="fin2-kpi__hint" data-lots-field="firstHint"></small>
                </a>
                <a class="fin2-kpi" style="--k:#d97706" href="${MODULE_URL}" data-lots-kpi="window">
                  <span class="fin2-kpi__label" data-lots-field="windowLabel">Vence em até 180 dias</span>
                  <strong class="fin2-kpi__value" data-lots-field="windowValue">R$ 0,00</strong>
                  <small class="fin2-kpi__hint" data-lots-field="windowHint"></small>
                </a>
                <a class="fin2-kpi" style="--k:#64748b" href="${MODULE_URL}" data-lots-kpi="pending">
                  <span class="fin2-kpi__label">Sem validade · bloqueados</span>
                  <strong class="fin2-kpi__value" data-lots-field="pendingValue">0 · 0</strong>
                  <small class="fin2-kpi__hint" data-lots-field="pendingHint"></small>
                </a>
              </section>

              <section class="neo-row neo-row--stock" data-lots-panels>
                <section class="fin2-panel neo-panel">
                  <header class="fin2-panel__header"><h3>Lotes por situação</h3></header>
                  <div class="fin2-panel__body" data-lots-chart="rings"></div>
                </section>
                <section class="fin2-panel neo-panel">
                  <header class="fin2-panel__header"><h3>Vencimentos por mês</h3><a class="fin2-panel__link" href="${MODULE_URL}">Ver lotes →</a></header>
                  <div class="fin2-panel__body" data-lots-chart="months"></div>
                </section>
              </section>
            </div>
          </article>
        `;
    },

    async load(root) {
        const card = getCard(root);
        if (!card) return;

        try {
            const data = await fetchDashboard(`${ENDPOINT}?months=${MONTHS}&limit=8`);
            renderAll(card, data || {});
        } catch (error) {
            console.error('[dashboard][stock-lots-expiry] Failed to load:', error);
            renderError(card, error);
        }
    },
};

function setField(card, field, text) {
    const el = card.querySelector(`[data-lots-field="${field}"]`);
    if (el) el.textContent = text;
}

function renderError(card, error) {
    const lotMode = /lote/i.test(String(error?.message || ''));

    // Empresa sem estoque por lote: o slide mostra só a Reposição.
    if (lotMode) {
        // Classe (e não hidden): a paginação do carrossel controla o hidden.
        card.classList.add('is-not-lot-mode');
        return;
    }

    card.querySelector('[data-lots-caption]').textContent = lotMode
        ? 'O estoque desta empresa não está no modo por lote.'
        : 'Não foi possível carregar a validade dos lotes.';
    card.querySelectorAll('[data-lots-list], [data-lots-chart]').forEach((el) => {
        el.innerHTML = '<div class="analytics-abc-ranking__empty">Sem dados.</div>';
    });
}

function renderAll(card, data) {
    const situations = Array.isArray(data.situations) ? data.situations : [];
    const enabled = data.enabled !== false;

    card.querySelector('[data-lots-off]').hidden = enabled;
    card.querySelector('[data-lots-panels]').hidden = !enabled;
    card.querySelector('[data-lots-kpis]').hidden = !enabled;

    const total = situations.reduce((sum, s) => sum + Number(s.lots || 0), 0);
    card.querySelector('[data-lots-caption]').textContent = enabled
        ? `${lotsLabel(total)} com saldo · faixas definidas em Alertas de validade`
        : 'Validade dos lotes';
    if (!enabled) return;

    renderRings(card, situations);
    renderMonths(card, Array.isArray(data.byMonth) ? data.byMonth : []);
    renderKpis(card, data, situations);
}

// Cor cadastrada em Alertas de validade; sem cor, usa a do tema.
function situationColor(situation) {
    const p = neoPalette();
    const map = { EXPIRED: p.red, OK: p.green, NONE: p.slate };
    return situation.color || map[situation.key] || p.amber;
}

function renderRings(card, situations) {
    const container = card.querySelector('[data-lots-chart="rings"]');
    const items = situations
        .filter((s) => Number(s.lots || 0) > 0)
        .map((s) => ({
            label: s.days !== undefined && /^B\d$/.test(s.key) ? `Até ${s.days} dias` : s.label,
            value: Number(s.lots || 0),
            money: Number(s.value || 0),
            color: situationColor(s),
        }));

    if (!items.length) {
        container.innerHTML = neoEmpty('Nenhum lote com saldo.');
        return;
    }

    const total = items.reduce((sum, item) => sum + item.value, 0);
    items.forEach((item) => { item.title = `${item.label}: ${lotsLabel(item.value)} · ${neoMoney(item.money)}`; });

    container.innerHTML = `
      ${neoRings(items, { center: formatInteger(total), caption: 'lotes', total, size: 200, label: 'Lotes por situação' })}
      ${neoValueList(items, { total, format: (v) => formatInteger(v) })}`;
}

function renderMonths(card, months) {
    const container = card.querySelector('[data-lots-chart="months"]');
    if (!months.length || !months.some((m) => m.value > 0)) {
        container.innerHTML = neoEmpty('Nenhum vencimento nos próximos meses.');
        return;
    }

    const p = neoPalette();
    const labels = months.map((m) => {
        const [y, mo] = String(m.month).split('-');
        return `${MONTH_NAMES[Number(mo) - 1]}/${String(y).slice(2)}`;
    });

    container.innerHTML = `
      ${neoLedColumns({
        labels,
        values: months.map((m) => Number(m.value || 0)),
        colors: months.map((m, index) => (index === 0 ? p.red : index < 3 ? p.amber : p.cyan)),
        format: neoShortMoney,
        titles: months.map((m, index) => `${labels[index]}: ${lotsLabel(m.lots)} · ${neoMoney(m.value)}`),
        w: Math.max(380, months.length * 72),
        h: 300,
        label: 'Valor dos lotes que vencem por mês',
    })}
      <p class="neo-note">Custo dos lotes que vencem em cada mês · mês atual a partir de hoje</p>`;
}

function renderKpis(card, data, situations) {
    const bands = situations.filter((s) => /^B\d$/.test(s.key));
    const first = bands[0];
    const last = bands[bands.length - 1];
    const sumOf = (list) => list.reduce((acc, s) => ({ lots: acc.lots + s.lots, value: acc.value + s.value, qty: acc.qty + s.qty }), { lots: 0, value: 0, qty: 0 });

    const expired = situations.find((s) => s.key === 'EXPIRED') || { lots: 0, value: 0, qty: 0 };
    setField(card, 'expiredValue', moneyBR(expired.value));
    setField(card, 'expiredHint', `${lotsLabel(expired.lots)} · ${qty(expired.qty)} un.`);

    if (first) {
        const f = sumOf([first]);
        setField(card, 'firstLabel', `VENCE EM ATÉ ${first.days} DIAS`);
        setField(card, 'firstValue', moneyBR(f.value));
        setField(card, 'firstHint', `${lotsLabel(f.lots)} · faixa ${first.label}`);
    }

    if (last) {
        const w = sumOf(bands);
        setField(card, 'windowLabel', `VENCE EM ATÉ ${last.days} DIAS`);
        setField(card, 'windowValue', moneyBR(w.value));
        setField(card, 'windowHint', `${lotsLabel(w.lots)} somando ${bands.length} faixa(s)`);
    }

    const none = situations.find((s) => s.key === 'NONE') || { lots: 0 };
    setField(card, 'pendingValue', `${formatInteger(none.lots)} · ${formatInteger(data.blockedLots || 0)}`);
    setField(card, 'pendingHint', 'lotes sem validade · lotes bloqueados');
}
