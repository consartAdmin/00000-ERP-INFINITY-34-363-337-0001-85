// ╔══════════════════════════════════════════════════════════════════════╗
// ║ stockReplenishment.js — Dashboard: Reposição de estoque (Início)    ║
// ║ CONSART ERP                                                        ║
// ║                                                                      ║
// ║ ✅ Comprar agora (no ponto de pedido ou abaixo)                     ║
// ║ ✅ Pedido mínimo por fornecedor (Σ comprar × cost_price)            ║
// ║ ✅ Vai faltar nos próximos 30 dias (pedir até)                      ║
// ║ ✅ Cobertura do estoque em dias                                      ║
// ║ ✅ KPIs: itens p/ comprar, compra estimada, fornecedors prontos,    ║
// ║          acima do máximo                                             ║
// ║                                                                      ║
// ║ Fonte: GET /api/productsStock/replenishment/dashboard                ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { moneyBR, fetchDashboard } from './dashboardUtils.js';
import { escapeHtml, formatInteger } from './taxDashboardShared.js';
import { neoPalette, neoLedColumns, neoHBars, neoShortMoney, neoEmpty } from './neoCharts.js?v=20261220-5';

const DASHBOARD_KEY = 'stock-replenishment';
const ENDPOINT = '/api/productsStock/replenishment/dashboard';
const MODULE_URL = '/public/productsStock/productsStock.html';

function qty(value) {
    return Number(value || 0).toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 3 });
}

function dayMonth(value) {
    const iso = String(value || '').slice(0, 10);
    if (!iso) return '—';
    const [, m, d] = iso.split('-');
    return `${d}/${m}`;
}

function getCard(root) {
    return root.querySelector(`.dash-card[data-dashboard-key="${DASHBOARD_KEY}"]`);
}

export const stockReplenishmentDashboard = {

    key: DASHBOARD_KEY,

    render() {
        // Layout "números primeiro": 4 números grandes, depois
        // Comprar agora (largo) + Pedido por fornecedor, Vai faltar + Cobertura.
        return `
          <article class="dash-card dash-card--analytics dash-card--replenishment dash-card--block dash-card--fin2" data-dashboard-key="${DASHBOARD_KEY}">
            <div class="sales-analytics stock-lots-dash fin2">

              <section class="sales-analytics__period stock-lots-dash__top dash-block__top">
                <span class="stock-lots-dash__caption dash-block__caption" data-rep-caption>Carregando reposição…</span>
                <a class="stock-lots-dash__link" href="${MODULE_URL}" title="Abrir Estoque Mín./Máx.">Abrir Estoque Mín./Máx. →</a>
              </section>

              <section class="fin2__kpis">
                <a class="fin2-kpi" style="--k:#dc2626" href="${MODULE_URL}">
                  <span class="fin2-kpi__label">Itens para comprar agora</span>
                  <strong class="fin2-kpi__value" data-rep-field="buyItems">0</strong>
                  <small class="fin2-kpi__hint" data-rep-field="buyHint">no ponto de pedido ou abaixo</small>
                </a>
                <a class="fin2-kpi" style="--k:#1d4ed8" href="${MODULE_URL}">
                  <span class="fin2-kpi__label">Compra estimada</span>
                  <strong class="fin2-kpi__value" data-rep-field="buyValue">R$ 0,00</strong>
                  <small class="fin2-kpi__hint">comprar × custo do produto</small>
                </a>
                <a class="fin2-kpi" style="--k:#7c3aed" href="${MODULE_URL}">
                  <span class="fin2-kpi__label">Fornecedores prontos p/ pedir</span>
                  <strong class="fin2-kpi__value" data-rep-field="readyValue">0 de 0</strong>
                  <small class="fin2-kpi__hint" data-rep-field="readyHint"></small>
                </a>
                <a class="fin2-kpi" style="--k:#0891b2" href="${MODULE_URL}">
                  <span class="fin2-kpi__label">Acima do máximo</span>
                  <strong class="fin2-kpi__value" data-rep-field="overValue">R$ 0,00</strong>
                  <small class="fin2-kpi__hint" data-rep-field="overHint"></small>
                </a>
              </section>

              <section class="neo-row neo-row--stock">
                <section class="fin2-panel neo-panel">
                  <header class="fin2-panel__header"><h3>Cobertura do estoque (dias)</h3></header>
                  <div class="fin2-panel__body" data-rep-chart="coverage"></div>
                </section>
                <section class="fin2-panel neo-panel">
                  <header class="fin2-panel__header"><h3>Compra por fornecedor</h3><a class="fin2-panel__link" href="${MODULE_URL}">Ver reposição →</a></header>
                  <div class="fin2-panel__body" data-rep-chart="orders"></div>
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
            const data = await fetchDashboard(`${ENDPOINT}?limit=8`);
            renderAll(card, data || {});
        } catch (error) {
            console.error('[dashboard][stock-replenishment] Failed to load:', error);
            card.querySelector('[data-rep-caption]').textContent = 'Não foi possível carregar a reposição de estoque.';
            card.querySelectorAll('[data-rep-list], [data-rep-chart]').forEach((el) => {
                el.innerHTML = '<div class="analytics-abc-ranking__empty">Sem dados.</div>';
            });
        }
    },
};

function setField(card, field, text) {
    const el = card.querySelector(`[data-rep-field="${field}"]`);
    if (el) el.textContent = text;
}

function renderAll(card, data) {
    const s = data.settings || {};
    const situations = Array.isArray(data.situations) ? data.situations : [];
    const by = (key) => situations.find((x) => x.key === key) || { items: 0, buy_value: 0, over_value: 0, color: '#64748b' };

    card.querySelector('[data-rep-caption]').textContent =
        `REPOSIÇÃO DE ESTOQUE · mínimo, máximo e prazo de entrega do fornecedor · consumo dos últimos ${s.consumption_days || 90} dias`;

    renderOrders(card, data.orders || []);
    renderCoverage(card, data.coverage || []);

    const buy = by('BUY');
    const zero = by('ZERO_SALES');
    const over = by('OVER');
    const orders = data.orders || [];
    const withMin = orders.filter((o) => o.min_order_value > 0);
    const ready = withMin.filter((o) => o.reached).length;

    setField(card, 'buyItems', formatInteger(buy.items + zero.items));
    setField(card, 'buyHint', `no ponto de pedido ou abaixo · ${formatInteger(zero.items)} zerado(s) com venda`);
    setField(card, 'buyValue', moneyBR(buy.buy_value + zero.buy_value));
    setField(card, 'readyValue', `${formatInteger(ready)} de ${formatInteger(withMin.length)}`);
    setField(card, 'readyHint', withMin.length
        ? 'atingem o pedido mínimo'
        : 'cadastre o pedido mínimo em Parâmetros de reposição');
    setField(card, 'overValue', moneyBR(over.over_value));
    setField(card, 'overHint', `${formatInteger(over.items)} itens · capital parado`);
}

function renderOrders(card, orders) {
    const container = card.querySelector('[data-rep-chart="orders"]');
    if (!orders.length) {
        container.innerHTML = neoEmpty('Nenhum fornecedor com itens para comprar.');
        return;
    }

    const p = neoPalette();
    const colors = [p.blue, p.cyan, p.violet, p.pink];
    const sorted = [...orders].sort((a, b) => Number(b.total) - Number(a.total));
    const items = sorted.slice(0, 4).map((o, index) => ({
        label: o.min_order_value > 0
            ? `${o.supplier_name} · ${o.reached ? 'pode pedir' : `faltam ${moneyBR(o.missing)}`}`
            : o.supplier_name,
        value: Number(o.total || 0),
        color: colors[index],
    }));
    const rest = sorted.slice(4);
    if (rest.length) {
        items.push({
            label: `Outros ${rest.length}`,
            value: rest.reduce((sum, o) => sum + Number(o.total || 0), 0),
            color: p.slate,
        });
    }

    container.innerHTML = `
      ${neoHBars(items, { format: neoShortMoney, w: 460, label: 'Compra sugerida por fornecedor' })}
      <p class="neo-note">Sugerido = quantidade a comprar × custo do cadastro</p>`;
}

function renderCoverage(card, buckets) {
    const container = card.querySelector('[data-rep-chart="coverage"]');
    if (!buckets.length || !buckets.some((b) => b.value > 0)) {
        container.innerHTML = neoEmpty('Sem produtos com consumo no período.');
        return;
    }

    const p = neoPalette();
    const tones = [p.red, p.amber, p.cyan, p.green, p.violet, p.blue];
    container.innerHTML = `
      ${neoLedColumns({
        labels: buckets.map((b) => b.label),
        values: buckets.map((b) => Number(b.value || 0)),
        colors: buckets.map((b, index) => tones[index % tones.length]),
        format: (v) => formatInteger(v),
        titles: buckets.map((b) => `${b.label}: ${formatInteger(b.value)} produto(s)`),
        w: Math.max(340, buckets.length * 64),
        h: 300,
        label: 'Produtos por dias de cobertura',
    })}
      <p class="neo-note">Quantos produtos duram cada faixa de dias, pelo consumo médio</p>`;
}
