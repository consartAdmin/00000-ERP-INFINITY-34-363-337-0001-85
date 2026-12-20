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
} from './taxDashboardShared.js';

import { showCenterModal } from '/public/includes/js/centerAlertModal.js';

import {
    neoPalette,
    neoTaxColor,
    neoRings,
    neoValueList,
    neoWaterfall,
    neoLines,
    neoEmpty,
    neoPct,
} from './neoCharts.js?v=20261220-6';


// ======================================================================
// CONFIG
// ======================================================================

const DASHBOARD_KEY =
    'sales-taxes';

const ENDPOINT =
    '/api/dashboard/sales-taxes';

// Rows shown before "Ver todos".
const PRODUCT_PREVIEW = 8;

const HISTORY_MONTHS = 12;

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

              <section class="neo-row neo-row--taxes">
                <section class="fin2-panel neo-panel">
                  <header class="fin2-panel__header"><h3>Composição dos impostos</h3></header>
                  <div class="fin2-panel__body" data-tax-chart="rings"></div>
                </section>
                <section class="fin2-panel neo-panel">
                  <header class="fin2-panel__header"><h3>Do faturamento ao líquido</h3></header>
                  <div class="fin2-panel__body" data-tax-chart="waterfall"></div>
                </section>
                <section class="fin2-panel neo-panel">
                  <header class="fin2-panel__header"><h3>Carga tributária · ${HISTORY_MONTHS} meses</h3></header>
                  <div class="fin2-panel__body" data-tax-chart="history"></div>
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
    const colors = new Map(counted.map((tax, index) => [tax.key, neoTaxColor(tax.key, index)]));
    card._taxColors = colors;

    renderRings(card, counted, byTax.filter((tax) => tax.informative), summary, colors);
    renderWaterfall(card, counted, summary, colors);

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

function renderTaxTable(card, items, summary, colors) {
    const container = card.querySelector('[data-tax-list="byTax"]');
    if (!container) return;

    const counted = items.filter((tax) => !tax.informative);
    const informative = items.filter((tax) => tax.informative);

    if (!items.length) {
        container.innerHTML = '<div class="analytics-abc-ranking__empty">Sem impostos no período.</div>';
        return;
    }

    const rows = counted.map((tax) => {
        const title = `${tax.label} — ${moneyBR(tax.value)} — ${formatPercentage(tax.rateOverRevenue)} do faturamento — ` +
            `${formatPercentage(tax.percentage, 1)} dos impostos` +
            (tax.estimated ? ' — estimado pelo Regime Tributário cadastrado' : '');

        return `
          <tr title="${escapeHtml(title)}"${tax.estimated ? ' class="is-estimated"' : ''}>
            <td><i class="tax-dot" style="background:${colorFor(colors, tax.key)}"></i>${escapeHtml(tax.label)}</td>
            <td>${moneyBR(tax.value)}</td>
            <td>${formatPercentage(tax.rateOverRevenue)}</td>
            <td><strong>${formatPercentage(tax.percentage, 1)}</strong></td>
          </tr>`;
    }).join('');

    const informativeBlock = informative.length ? `
      <div class="tax-informative" title="Valores informativos: não entram no total de impostos.">
        <div class="tax-informative__title">Reforma tributária · informativo, fora do total</div>
        ${informative.map((tax) => `
          <div class="tax-informative__row">
            <span>${escapeHtml(cleanInformativeLabel(tax.label))} (${formatPercentage(tax.rateOverRevenue)})</span>
            <strong>${moneyBR(tax.value)}</strong>
          </div>`).join('')}
      </div>` : '';

    container.innerHTML = `
      <table class="tax-table">
        <thead>
          <tr><th>Imposto</th><th>Valor</th><th>% fatur.</th><th>% impostos</th></tr>
        </thead>
        <tbody>
          ${rows || '<tr><td colspan="4" class="tax-table__empty">Sem impostos somados no período.</td></tr>'}
        </tbody>
        ${counted.length ? `
        <tfoot>
          <tr>
            <td>TOTAL</td>
            <td>${moneyBR(summary?.totalTaxes)}</td>
            <td>${formatPercentage(summary?.effectiveRate)}</td>
            <td>100%</td>
          </tr>
        </tfoot>` : ''}
      </table>
      ${informativeBlock}
    `;
}


// ======================================================================
// COMPOSIÇÃO (ROSCA)
// ======================================================================

function renderTaxDonut(card, counted, summary, colors) {
    const container = card.querySelector('[data-tax-chart="byTaxDonut"]');
    if (!container) return;

    if (!counted.length) {
        container.innerHTML = '<div class="analytics-product-pie__empty">Sem dados para exibir.</div>';
        return;
    }

    const items = counted.map((tax) => ({
        label: tax.label,
        value: Number(tax.value || 0),
        color: colorFor(colors, tax.key),
    }));

    container.innerHTML = `
      <div class="tax-donut__chart">
        ${donutSvg(items, { centerLabel: 'Total', centerValue: moneyBR(summary?.totalTaxes) })}
      </div>
      ${legendHtml(items)}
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

    if (!items.length) {
        container.innerHTML = '<div class="analytics-abc-ranking__empty">Sem impostos no período.</div>';
        return;
    }

    const expanded = card.dataset.taxProductsExpanded === 'true';
    const visible = expanded ? items : items.slice(0, PRODUCT_PREVIEW);

    container.classList.toggle('is-expanded', expanded);
    container.innerHTML = `
      <table class="tax-table tax-table--products">
        <thead>
          <tr><th>Produto</th><th class="tax-col--sold">Vendido</th><th>Imposto</th><th>Carga</th></tr>
        </thead>
        <tbody>
          ${visible.map((item) => `
            <tr title="${escapeHtml(item.label)} — impostos ${moneyBR(item.value)} sobre ${moneyBR(item.netTotal)} vendidos — carga ${formatPercentage(item.effectiveRate)}">
              <td class="tax-table__product">${escapeHtml(item.label)}</td>
              <td class="tax-col--sold">${moneyBR(item.netTotal)}</td>
              <td><strong>${moneyBR(item.value)}</strong></td>
              <td><span class="tax-rate tax-rate--${rateTone(item.effectiveRate)}">${formatPercentage(item.effectiveRate)}</span></td>
            </tr>`).join('')}
        </tbody>
      </table>
      <div class="tax-table__footer">
        <span class="tax-rate-legend">Carga:
          <span class="tax-rate tax-rate--low">até 10%</span>
          <span class="tax-rate tax-rate--mid">10–20%</span>
          <span class="tax-rate tax-rate--high">acima de 20%</span>
        </span>
        ${items.length > PRODUCT_PREVIEW ? `
          <button type="button" class="tax-link" data-tax-action="toggleProducts">
            ${expanded ? 'Ver menos' : `Ver todos (${formatInteger(items.length)})`}
          </button>` : ''}
      </div>
    `;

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

        renderHistory(container, Array.isArray(data?.months) ? data.months : []);
    } catch (error) {
        console.warn('[dashboard][sales-taxes] History unavailable:', error);
        if (card.dataset.taxLoadToken === token) {
            container.innerHTML = '<div class="analytics-product-pie__empty">Evolução indisponível.</div>';
        }
    }
}

function renderHistory(container, months) {
    if (!months.length || !months.some((month) => Number(month.totalTaxes) > 0)) {
        container.innerHTML = neoEmpty('Sem impostos nos últimos meses.');
        return;
    }

    // Começa no primeiro mês com imposto: antes disso não há o que comparar.
    const first = months.findIndex((month) => Number(month.totalTaxes) > 0);
    const shown = months.slice(Math.max(0, first));
    const rates = shown.map((month) => Number(month.effectiveRate || 0));
    const used = rates.filter((rate) => rate > 0);
    const hasZero = rates.some((rate) => rate <= 0);
    const min = hasZero ? 0 : Math.max(0, Math.floor(Math.min(...used)) - 1);
    const max = Math.ceil(Math.max(...used)) + 1;
    const partial = shown.find((month) => month.partial);

    if (shown.length < 2) {
        container.innerHTML = `
          <div class="neo-empty">Carga de ${neoPct(rates[0] || 0, 2)} em ${escapeHtml(shown[0]?.label || '')}.<br>A linha aparece a partir do 2º mês com impostos.</div>`;
        return;
    }

    container.innerHTML = `
      ${neoLines({
        labels: shown.map((month) => String(month.label || '').split('/')[0]),
        series: [{ label: 'Carga', color: neoPalette().violet, values: rates }],
        format: (value) => neoPct(value, 1),
        min,
        max,
        ticks: Math.max(2, Math.min(5, max - min)),
        average: true,
        w: 520,
        h: 300,
        label: 'Carga tributária por mês',
    })}
      ${partial ? `<p class="neo-note">* ${escapeHtml(partial.label)} até ${formatDateBR(partial.endDate)}</p>` : ''}
    `;
}


// ======================================================================
// ANÉIS + CASCATA
// ======================================================================

function shortTaxLabel(label) {
    return String(label || '').replace(/\s*\(.*\)\s*/, '').trim();
}

function renderRings(card, counted, informative, summary, colors) {
    const container = card.querySelector('[data-tax-chart="rings"]');
    if (!container) return;

    if (!counted.length) {
        container.innerHTML = neoEmpty('Sem impostos no período.');
        return;
    }

    const sorted = [...counted].sort((a, b) => Number(b.value) - Number(a.value));
    const top = sorted.slice(0, 4);
    const rest = sorted.slice(4).reduce((sum, tax) => sum + Number(tax.value || 0), 0);
    const items = top.map((tax) => ({
        label: shortTaxLabel(tax.label),
        value: Number(tax.value || 0),
        color: colors.get(tax.key),
    }));
    if (rest > 0) items.push({ label: 'Outros', value: rest, color: neoPalette().slate });

    const total = items.reduce((sum, item) => sum + item.value, 0);
    const info = informative.map((tax) => `${cleanInformativeLabel(tax.label)} ${moneyBR(tax.value)}`).join(' · ');

    container.innerHTML = `
      ${neoRings(items, { center: formatPercentage(summary?.effectiveRate), caption: 'carga', total, size: 200, label: 'Composição dos impostos' })}
      ${neoValueList(items, { total })}
      ${info ? `<p class="neo-note" title="Informativo, não entra no total">Informativo: ${escapeHtml(info)}</p>` : ''}
    `;
}

function renderWaterfall(card, counted, summary, colors) {
    const container = card.querySelector('[data-tax-chart="waterfall"]');
    if (!container) return;

    // Mesma base dos resumos: Líquido = Faturamento − impostos.
    const revenue = Number(summary?.totalRevenue || summary?.coveredRevenue || 0);
    const sorted = [...counted].sort((a, b) => Number(b.value) - Number(a.value));
    const top = sorted.slice(0, 5);
    const rest = sorted.slice(5).reduce((sum, tax) => sum + Number(tax.value || 0), 0);
    const palette = neoPalette();

    const steps = [{ label: 'Faturamento', value: revenue, color: palette.blue, kind: 'total' }];
    top.forEach((tax) => steps.push({ label: shortTaxLabel(tax.label), value: Number(tax.value || 0), color: colors.get(tax.key), kind: 'minus' }));
    if (rest > 0) steps.push({ label: 'Outros', value: rest, color: palette.slate, kind: 'minus' });
    steps.push({ label: 'Líquido', value: netAfterTaxes(summary), color: palette.green, kind: 'total' });

    container.innerHTML = neoWaterfall({ steps, w: Math.max(620, steps.length * 120), h: 320, label: 'Do faturamento ao líquido' });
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
