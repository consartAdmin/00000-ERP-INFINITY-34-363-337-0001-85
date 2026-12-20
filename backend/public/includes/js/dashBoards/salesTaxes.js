// ╔══════════════════════════════════════════════════════════════════════╗
// ║ salesTaxes.js — Dashboard: Impostos sobre Vendas                   ║
// ║ CONSART ERP                                                        ║
// ║                                                                      ║
// ║ ✅ Impostos por tipo (tabela) + composição em rosca com legenda     ║
// ║ ✅ Impostos por produto (tabela, carga colorida por faixa)          ║
// ║ ✅ Evolução mensal (6 meses) por imposto + carga %                  ║
// ║ ✅ KPIs comparados com o período anterior                          ║
// ║ ✅ Períodos: mês atual/anterior, trimestre, ano, personalizado      ║
// ║ ✅ Exportar Excel / PDF                                             ║
// ║                                                                      ║
// ║ Fonte: snapshot fiscal por item gravado na emissão da NF-e.         ║
// ╚══════════════════════════════════════════════════════════════════════╝

import {
    moneyBR,
    fetchDashboard,
} from './dashboardUtils.js';

import {
    PERIOD_OPTIONS_HTML,
    bindPeriodFilter,
    readPeriod,
    periodQuery,
    previousRange,
    formatDateBR,
    comparisonHtml,
    setKpiHint,
    buildColorMap,
    colorFor,
    donutSvg,
    legendHtml,
    monthlyColumnsSvg,
    monthTitle,
    downloadFile,
    escapeHtml,
    formatPercentage,
    formatInteger,
    formatNumber,
} from './taxDashboardShared.js';

import { drawResponsive, waterfallSvg, stackedMonthsSvg, treemapSvg, rateColor, TAX_TONES } from './taxCharts.js?v=20261220-4';
import { showCenterModal } from '/public/includes/js/centerAlertModal.js';


// ======================================================================
// CONFIG
// ======================================================================

const DASHBOARD_KEY =
    'sales-taxes';

const ENDPOINT =
    '/api/dashboard/sales-taxes';

// Rows shown before "Ver todos".
const PRODUCT_PREVIEW = 8;

const HISTORY_MONTHS = 6;

const RATE_LINE_COLOR = '#f97316';


// ======================================================================
// DASHBOARD
// ======================================================================

export const salesTaxesDashboard = {

    key: DASHBOARD_KEY,


    // ==================================================================
    // RENDER
    // ==================================================================

    render() {

        return `
          <article
            class="dash-card dash-card--analytics dash-card--taxes dash-card--block dash-card--fin2"
            data-dashboard-key="${DASHBOARD_KEY}"
          >

            <div class="sales-analytics sales-taxes fin2">

              <section class="sales-analytics__period stock-lots-dash__top dash-block__top" aria-label="Filtro por período">
                <span class="stock-lots-dash__caption dash-block__caption">Impostos sobre vendas por tipo, por produto e evolução mensal</span>
                <label class="sales-analytics__period-field">
                  <span>Período</span>
                  <select data-tax-filter="periodMode">
                    ${PERIOD_OPTIONS_HTML}
                  </select>
                </label>

                <div class="sales-analytics__custom-dates" data-tax-period-custom hidden>
                  <label class="sales-analytics__period-field">
                    <span>Data inicial</span>
                    <input type="date" data-tax-filter="startDate" />
                  </label>

                  <label class="sales-analytics__period-field">
                    <span>Data final</span>
                    <input type="date" data-tax-filter="endDate" />
                  </label>

                  <button type="button" class="sales-analytics__period-apply" data-tax-action="applyPeriod">
                    Aplicar
                  </button>
                </div>

                <span class="sales-taxes__coverage" data-tax-coverage></span>
                <span class="sales-taxes__regime" data-tax-regime></span>

                <div class="tax-assessment__export" aria-label="Baixar impostos sobre vendas">
                  <button type="button" class="tax-assessment__export-btn is-xlsx" data-tax-export="xlsx"
                    title="Baixar os impostos do período em Excel">
                    Excel
                  </button>
                  <button type="button" class="tax-assessment__export-btn is-pdf" data-tax-export="pdf"
                    title="Baixar os impostos do período em PDF">
                    PDF
                  </button>
                </div>

                <span class="sales-analytics__period-caption" data-tax-period-caption></span>
                <a class="stock-lots-dash__link" href="/public/salesTaxCalculation/salesTaxCalculation.html" title="Abrir Cálculo de Impostos">Abrir Cálculo de Impostos →</a>
              </section>


              <!-- ==================================================== -->
              <!-- NÚMEROS PRIMEIRO                                     -->
              <!-- ==================================================== -->

              <section class="fin2__kpis">
                <div class="fin2-kpi" style="--k:#1d4ed8">
                  <span class="fin2-kpi__label">Faturamento</span>
                  <strong class="fin2-kpi__value" data-tax-field="revenue">R$ 0,00</strong>
                  <small class="fin2-kpi__hint tax-kpi-hint" data-tax-compare="revenue" hidden></small>
                </div>
                <div class="fin2-kpi" style="--k:#dc2626">
                  <span class="fin2-kpi__label">Impostos sobre vendas</span>
                  <strong class="fin2-kpi__value" data-tax-field="totalTaxes">R$ 0,00</strong>
                  <small class="fin2-kpi__hint tax-kpi-hint" data-tax-compare="totalTaxes" hidden></small>
                </div>
                <div class="fin2-kpi" style="--k:#7c3aed">
                  <span class="fin2-kpi__label">Carga tributária</span>
                  <strong class="fin2-kpi__value" data-tax-field="effectiveRate">0,00%</strong>
                  <small class="fin2-kpi__hint tax-kpi-hint" data-tax-compare="effectiveRate" hidden></small>
                </div>
                <div class="fin2-kpi" style="--k:#16a34a">
                  <span class="fin2-kpi__label">Líquido após impostos</span>
                  <strong class="fin2-kpi__value" data-tax-field="netAfterTaxes">R$ 0,00</strong>
                  <small class="fin2-kpi__hint tax-kpi-hint" data-tax-compare="netAfterTaxes" hidden></small>
                </div>
              </section>

              <section class="fin2__hero">
                <section class="fin2-panel">
                  <header class="fin2-panel__header">
                    <h3>Do faturamento ao líquido</h3>
                    <span class="fin2-panel__hint">quanto cada imposto tira de cada venda</span>
                  </header>
                  <div class="fin2-panel__body taxc-box" data-tax-list="byTax" aria-label="Do faturamento ao líquido"></div>
                </section>
                <section class="fin2-panel">
                  <header class="fin2-panel__header">
                    <h3>Impostos mês a mês</h3>
                    <span class="fin2-panel__hint">últimos ${HISTORY_MONTHS} meses · % = carga</span>
                  </header>
                  <div class="fin2-panel__body taxc-box" data-tax-chart="history"></div>
                </section>
              </section>

              <section class="fin2-panel fin2-panel--wide">
                <header class="fin2-panel__header">
                  <h3>Onde está o imposto · produtos</h3>
                  <span class="fin2-panel__hint" data-tax-products-legend></span>
                </header>
                <div class="fin2-panel__body taxc-box" data-tax-list="byProduct" aria-label="Impostos por produto"></div>
              </section>
              </section>

            </div>

          </article>
        `;
    },


    // ==================================================================
    // LOAD
    // ==================================================================

    async load(root) {

        const card = getCard(root);
        if (!card) return;

        try {
            bindPeriodFilter(card, 'tax', () => loadSalesTaxes(card), warn);
            bindExport(card);
            bindProductToggle(card);
            await loadSalesTaxes(card);
        } catch (error) {
            console.error('[dashboard][sales-taxes] Failed to load:', error);
            renderError(card);
        }
    },
};


// ======================================================================
// LOAD
// ======================================================================

function getCard(root) {
    return root.querySelector(`.dash-card[data-dashboard-key="${DASHBOARD_KEY}"]`);
}


function warn(message, variant = 'warning') {
    showCenterModal({ variant, title: variant === 'error' ? 'Erro' : 'Período', message: escapeHtml(message) });
}


async function loadSalesTaxes(card) {
    const period = readPeriod(card, 'tax');
    const data = await fetchDashboard(`${ENDPOINT}?${periodQuery(period)}`);

    console.log('[dashboard][sales-taxes] Response:', data);

    const summary = data?.summary || {};
    const filters = data?.filters || {};

    // Exports use the period on screen, not dates typed but not applied yet.
    card.dataset.taxStartDate = filters.startDate || '';
    card.dataset.taxEndDate = filters.endDate || '';

    updateSummary(card, summary);
    updateCoverage(card, summary, data?.sourcesAvailable !== false, data?.regime);
    updateRegime(card, data?.regime);
    updatePeriodCaption(card, filters);

    const byTax = (Array.isArray(data?.byTax) ? data.byTax : [])
        .filter((tax) => Number(tax?.value || 0) > 0);
    const counted = byTax.filter((tax) => !tax.informative);

    // One color per tax, shared by table, donut and monthly chart.
    const colors = new Map(counted.map((tax, i) => [tax.key, TAX_TONES[i % TAX_TONES.length]]));
    card._taxColors = colors;

    renderTaxTable(card, byTax, summary, colors);
    renderTaxDonut(card, counted, summary, colors);
    renderProductTable(card, Array.isArray(data?.byProduct) ? data.byProduct : []);

    // Secondary data: never blocks the main panels.
    const token = String(Date.now());
    card.dataset.taxLoadToken = token;

    loadComparison(card, period, filters, summary, token);
    loadHistory(card, filters, colors, token);
}


function renderError(card) {
    card.querySelectorAll('[data-tax-list], [data-tax-chart]').forEach((element) => {
        element.innerHTML =
            '<div class="analytics-abc-ranking__empty">Não foi possível carregar os impostos.</div>';
    });
}


// ======================================================================
// PERIOD CAPTION
// ======================================================================

function updatePeriodCaption(card, filters = {}) {
    const caption = card.querySelector('[data-tax-period-caption]');
    if (caption) caption.textContent = `${formatDateBR(filters.startDate)} até ${formatDateBR(filters.endDate)}`;
}


// ======================================================================
// SUMMARY + COMPARISON
// ======================================================================

function netAfterTaxes(summary) {
    return summary?.netAfterTaxes != null
        ? Number(summary.netAfterTaxes)
        : Number(summary?.coveredRevenue || 0) - Number(summary?.totalTaxes || 0);
}

function updateSummary(card, summary) {
    setText(card, 'revenue', moneyBR(Number(summary?.totalRevenue || 0)));
    setText(card, 'totalTaxes', moneyBR(Number(summary?.totalTaxes || 0)));
    setText(card, 'effectiveRate', formatPercentage(summary?.effectiveRate));
    setText(card, 'netAfterTaxes', moneyBR(netAfterTaxes(summary)));

    ['revenue', 'totalTaxes', 'effectiveRate', 'netAfterTaxes'].forEach((field) => {
        setKpiHint(card, `[data-tax-compare="${field}"]`, '');
    });
}

async function loadComparison(card, period, filters, summary, token) {
    const previous = previousRange(period.mode, filters.startDate, filters.endDate);
    if (!previous) return;

    try {
        const data = await fetchDashboard(`${ENDPOINT}?${periodQuery(previous)}`);
        if (card.dataset.taxLoadToken !== token) return;

        const before = data?.summary || {};
        const label = previous.label;

        setKpiHint(card, '[data-tax-compare="revenue"]',
            comparisonHtml(summary.totalRevenue, before.totalRevenue, label));
        setKpiHint(card, '[data-tax-compare="totalTaxes"]',
            comparisonHtml(summary.totalTaxes, before.totalTaxes, label, { invert: true }));
        setKpiHint(card, '[data-tax-compare="effectiveRate"]',
            `<span class="tax-kpi-delta is-flat" title="${formatDateBR(previous.startDate)} até ${formatDateBR(previous.endDate)}">` +
            `${escapeHtml(label)}: ${formatPercentage(before.effectiveRate)}</span>`);
        setKpiHint(card, '[data-tax-compare="netAfterTaxes"]',
            comparisonHtml(netAfterTaxes(summary), netAfterTaxes(before), label));
    } catch (error) {
        console.warn('[dashboard][sales-taxes] Comparison unavailable:', error);
    }
}


// ======================================================================
// IMPOSTOS POR TIPO
// ======================================================================

function cleanInformativeLabel(label) {
    return String(label || '').replace(/\s*\(INFORMATIVO[^)]*\)\s*/i, '').trim();
}

// Barras horizontais (HTML): cabem em painel estreito e no zoom de 150%.
function hbarsHtml(rows, { max } = {}) {
    const top = max || Math.max(...rows.map((r) => Number(r.value || 0)), 1);
    return `
      <ul class="tax-hbars">
        ${rows.map((r) => `
          <li class="tax-hbars__row${r.muted ? ' is-muted' : ''}" title="${escapeHtml(r.title || r.label)}">
            <div class="tax-hbars__head">
              <span class="tax-hbars__label">${escapeHtml(r.label)}</span>
              <span class="tax-hbars__value">${r.valueHtml}</span>
            </div>
            <div class="tax-hbars__track">
              <span class="tax-hbars__bar" style="width:${Math.max(1.5, (Number(r.value || 0) / top) * 100).toFixed(1)}%;background:${r.color}"></span>
            </div>
          </li>`).join('')}
      </ul>`;
}

function renderTaxTable(card, items, summary, colors) {
    const container = card.querySelector('[data-tax-list="byTax"]');
    if (!container) return;

    const counted = items.filter((tax) => !tax.informative).sort((a, b) => Number(b.value) - Number(a.value));
    const informative = items.filter((tax) => tax.informative);
    const revenue = Number(summary?.coveredRevenue || summary?.totalRevenue || 0);

    if (!counted.length || revenue <= 0) {
        container.innerHTML = '<div class="fin2-empty">Sem impostos no período.</div>';
        return;
    }

    // Até 5 impostos na cascata; o resto vira "Outros".
    const main = counted.slice(0, 5);
    const rest = counted.slice(5);
    const steps = main.map((tax) => ({ label: tax.label, value: Number(tax.value || 0), color: colorFor(colors, tax.key) }));
    if (rest.length) {
        steps.push({ label: 'Outros', value: rest.reduce((sum, t) => sum + Number(t.value || 0), 0), color: '#94a3b8' });
    }

    const note = informative.length
        ? `<p class="taxc-note" title="Valores informativos: não entram no total de impostos.">Reforma tributária (informativo, fora do total): ${informative
            .map((tax) => `${escapeHtml(cleanInformativeLabel(tax.label))} ${moneyBR(tax.value)}`).join(' · ')}</p>`
        : '';

    drawResponsive(container, (width) => waterfallSvg(width, { revenue, steps }) + note);
}


// ======================================================================
// COMPOSIÇÃO (ROSCA)
// ======================================================================

function renderTaxDonut(card, counted, summary, colors) {
    const container = card.querySelector('[data-tax-chart="byTaxDonut"]');
    if (!container) return;

    const revenue = Number(summary?.coveredRevenue || summary?.totalRevenue || 0);
    if (!counted.length || revenue <= 0) {
        container.innerHTML = '<div class="analytics-product-pie__empty">Sem dados para exibir.</div>';
        return;
    }

    // Cada fatia = quanto de R$ 100 vendidos vai para o imposto; o resto fica com a empresa.
    const per100 = (value) => (Number(value || 0) / revenue) * 100;
    const taxes = counted.map((tax) => ({
        label: tax.label,
        value: per100(tax.value),
        color: colorFor(colors, tax.key),
    }));
    const net = Math.max(0, 100 - taxes.reduce((sum, t) => sum + t.value, 0));
    const items = [{ label: 'Fica com a empresa', value: net, color: '#d1fae5' }, ...taxes];
    const fmt = (v) => `R$ ${formatNumber(v, 2)}`;

    container.innerHTML = `
      <div class="tax-donut__chart">
        ${donutSvg(items, { centerLabel: 'Impostos', centerValue: fmt(100 - net) })}
      </div>
      <ul class="tax-legend">
        ${items.map((item) => `
          <li title="${escapeHtml(item.label)}">
            <i style="background:${item.color}${item.color === '#d1fae5' ? ';outline:1px solid #34d399' : ''}"></i>
            <span class="tax-legend__name">${escapeHtml(item.label)}</span>
            <strong>${fmt(item.value)}</strong>
          </li>`).join('')}
      </ul>
    `;
}


// ======================================================================
// IMPOSTOS POR PRODUTO
// ======================================================================

function rateTone(rate) {
    const value = Number(rate || 0);
    if (value > 20) return 'high';
    if (value > 10) return 'mid';
    return 'low';
}

function renderProductTable(card, items) {
    const container = card.querySelector('[data-tax-list="byProduct"]');
    if (!container) return;

    const legend = card.querySelector('[data-tax-products-legend]');
    if (legend) {
        legend.innerHTML = `área = imposto · cor = carga:
          <i class="taxc-key" style="background:${rateColor(5)}"></i>até 10%
          <i class="taxc-key" style="background:${rateColor(15)}"></i>10–20%
          <i class="taxc-key" style="background:${rateColor(25)}"></i>acima de 20%`;
    }

    const sorted = [...items].filter((it) => Number(it.value) > 0).sort((a, b) => Number(b.value) - Number(a.value));
    if (!sorted.length) {
        container.innerHTML = '<div class="fin2-empty">Sem impostos no período.</div>';
        return;
    }

    // 14 maiores + "Outros produtos" para o mapa não virar poeira.
    const LIMIT = 14;
    const cells = sorted.slice(0, LIMIT).map((it) => ({
        label: it.label,
        value: Number(it.value),
        rate: Number(it.effectiveRate || 0),
        color: rateColor(it.effectiveRate),
        ink: Number(it.effectiveRate || 0) > 10 ? '#fff' : '#3b1d12',
        title: `${it.label} — impostos ${moneyBR(it.value)} sobre ${moneyBR(it.netTotal)} vendidos — carga ${formatPercentage(it.effectiveRate)}`,
    }));
    const others = sorted.slice(LIMIT);
    if (others.length) {
        const value = others.reduce((sum, it) => sum + Number(it.value), 0);
        const sold = others.reduce((sum, it) => sum + Number(it.netTotal || 0), 0);
        cells.push({
            label: `Outros ${others.length} produtos`,
            value,
            rate: sold > 0 ? (value / sold) * 100 : 0,
            color: '#cbd5e1',
            ink: '#334155',
            title: `Outros ${others.length} produtos — impostos ${moneyBR(value)}`,
        });
    }

    drawResponsive(container, (width) => treemapSvg(width, { items: cells }));
    card._taxProducts = items;
}

function bindProductToggle(card) {
    if (card.dataset.productToggleBound === 'true') return;

    card.addEventListener('click', (event) => {
        if (!event.target.closest('[data-tax-action="toggleProducts"]')) return;

        card.dataset.taxProductsExpanded = card.dataset.taxProductsExpanded === 'true' ? 'false' : 'true';
        renderProductTable(card, card._taxProducts || []);
    });

    card.dataset.productToggleBound = 'true';
}


// ======================================================================
// EVOLUÇÃO MENSAL
// ======================================================================

async function loadHistory(card, filters, colors, token) {
    const container = card.querySelector('[data-tax-chart="history"]');
    if (!container) return;

    container.innerHTML = '<div class="analytics-product-pie__empty">Carregando evolução...</div>';

    try {
        const params = new URLSearchParams({ months: String(HISTORY_MONTHS) });
        if (filters.endDate) params.set('endDate', filters.endDate);

        const data = await fetchDashboard(`${ENDPOINT}/history?${params.toString()}`);
        if (card.dataset.taxLoadToken !== token) return;

        renderHistory(container, Array.isArray(data?.months) ? data.months : [], colors);
    } catch (error) {
        console.warn('[dashboard][sales-taxes] History unavailable:', error);
        if (card.dataset.taxLoadToken === token) {
            container.innerHTML = '<div class="analytics-product-pie__empty">Evolução indisponível.</div>';
        }
    }
}

function renderHistory(container, months, colors) {
    if (!months.length || !months.some((month) => Number(month.totalTaxes) > 0)) {
        container.innerHTML = '<div class="analytics-product-pie__empty">Sem impostos nos últimos meses.</div>';
        return;
    }

    // Series ordered by the total of the whole window, biggest at the bottom.
    const totals = new Map();
    const labels = new Map();
    months.forEach((month) => (month.byTax || []).filter((tax) => !tax.informative && !/INFORMATIVO/i.test(tax.label || '')).forEach((tax) => {
        totals.set(tax.key, (totals.get(tax.key) || 0) + Number(tax.value || 0));
        labels.set(tax.key, tax.label);
    }));

    const keys = [...totals.keys()].sort((a, b) => totals.get(b) - totals.get(a));
    const series = keys.map((key) => ({
        label: labels.get(key),
        color: colorFor(colors, key),
        values: months.map((month) => Number((month.byTax || []).find((tax) => tax.key === key)?.value || 0)),
    }));

    const monthInfo = months.map((month) => ({ ...month, rate: Number(month.effectiveRate || 0), title: monthTitle(month) }));
    const partial = months.find((month) => month.partial);
    const legend = `
      <ul class="tax-legend tax-legend--inline">
        ${series.map((item) => `<li><i style="background:${item.color}"></i><span class="tax-legend__name">${escapeHtml(item.label)}</span></li>`).join('')}
        ${partial ? `<li class="tax-columns__note">* ${escapeHtml(partial.label)} até ${formatDateBR(partial.endDate)}</li>` : ''}
      </ul>`;

    drawResponsive(container, (width) => stackedMonthsSvg(width, { months: monthInfo, series }) + legend);
}


// ======================================================================
// EXPORT
// ======================================================================

function bindExport(card) {
    if (card.dataset.exportBound === 'true') return;

    card.querySelectorAll('[data-tax-export]').forEach((button) => {
        button.addEventListener('click', async () => {
            const format = button.dataset.taxExport;
            const params = new URLSearchParams({ format });

            if (card.dataset.taxStartDate) params.set('startDate', card.dataset.taxStartDate);
            if (card.dataset.taxEndDate) params.set('endDate', card.dataset.taxEndDate);

            try {
                await downloadFile(`${ENDPOINT}/export?${params.toString()}`, button, `impostos_vendas.${format}`);
            } catch (error) {
                console.error('[dashboard][sales-taxes] Failed to export:', error);
                warn('Não foi possível gerar o arquivo de impostos.', 'error');
            }
        });
    });

    card.dataset.exportBound = 'true';
}


// ======================================================================
// CHIPS (REGIME / COBERTURA)
// ======================================================================

function updateRegime(card, regime) {
    const element = card.querySelector('[data-tax-regime]');
    if (!element) return;

    element.classList.toggle('sales-taxes__regime--missing', !regime);

    if (!regime) {
        element.textContent = 'Regime não cadastrado';
        element.title = 'Cadastre o Regime Tributário da empresa para estimar DAS, IRPJ e CSLL neste painel.';
        return;
    }

    element.textContent = regime.label;
    element.title = regime.summary || regime.label;
}


function updateCoverage(card, summary, sourcesAvailable, regime) {
    const element = card.querySelector('[data-tax-coverage]');
    if (!element) return;

    const total = Number(summary?.totalInvoices || 0);
    const covered = Number(summary?.coveredInvoices || 0);
    const missing = Math.max(0, total - covered);

    element.classList.toggle('sales-taxes__coverage--warning', missing > 0 || !sourcesAvailable);

    if (!sourcesAvailable) {
        element.textContent = 'Impostos não registrados nas notas emitidas';
        element.title = 'As tabelas de emissão de NF-e com os impostos por item não foram encontradas.';
        return;
    }

    if (!total) {
        element.textContent = 'Nenhuma nota no período';
        element.title = '';
        return;
    }

    const items = Number(summary?.items || 0);
    const itemsWithRates = Number(summary?.itemsWithRates || 0);

    // Simples/MEI notes carry no item rates by design: the DAS estimate covers them.
    const simplesLike = ['SIMPLES', 'MEI'].includes(regime?.regime);

    if (!simplesLike && covered > 0 && items > 0 && itemsWithRates === 0) {
        element.classList.add('sales-taxes__coverage--warning');
        element.textContent = 'Produtos sem alíquotas na emissão';
        element.title = 'As notas do período foram emitidas sem alíquotas de ICMS/PIS/COFINS. ' +
            'Configure o Perfil Fiscal e a Classificação Fiscal dos produtos (e o CRT da empresa) ' +
            'para que as próximas notas tragam os impostos.';
        return;
    }

    element.textContent = missing > 0
        ? `${formatInteger(covered)} de ${formatInteger(total)} notas com impostos`
        : `${formatInteger(total)} notas com impostos`;

    element.title = missing > 0
        ? `${formatInteger(missing)} nota(s) do período não têm os impostos gravados na emissão e ficaram fora do cálculo. ` +
        'Líquido e carga tributária consideram apenas as notas com impostos.'
        : 'Todas as notas do período têm os impostos gravados na emissão.';
}


function setText(card, field, value) {
    const element = card.querySelector(`[data-tax-field="${field}"]`);
    if (element) element.textContent = value;
}
