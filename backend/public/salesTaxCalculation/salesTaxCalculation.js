/* ╔════════════════════════════════════════════════════════════════════╗
   ║ salesTaxCalculation.js — Cálculo de Impostos | CONSART ERP (ESM)   ║
   ║ Abas Documentos / Itens / Divergências na mesma área da tabela.       ║
   ║ Período aplica ao trocar a data; busca filtra ao digitar.          ║
   ║ Documento: duplo clique ou botão dir. → detalhe em modal.          ║
   ║ API: /api/sales-tax                                                ║
   ╚════════════════════════════════════════════════════════════════════╝ */

'use strict';

import { Modal } from '/public/includes/js/modal.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import { createSortableTable } from '/public/includes/js/sortableTable.js';

const API_BASE = `${window.location.origin}/api`;
const $ = (id) => document.getElementById(id);

const dom = {
  dateFromInput: $('dateFromInput'),
  dateToInput: $('dateToInput'),
  searchInput: $('searchInput'),
  btnCalculatePeriod: $('btnCalculatePeriod'),
  btnGeneratePdf: $('btnGeneratePdf'),
  btnGenerateExcel: $('btnGenerateExcel'),
  feedbackBox: $('feedbackBox'),
  badgeDivergences: $('badgeDivergences'),
  tableCalculations: $('tableCalculations'),
  tbodyCalculations: $('tbodyCalculations'),
  theadItems: $('theadItems'),
  tbodyItems: $('tbodyItems'),
  theadReconciliation: $('theadReconciliation'),
  tbodyReconciliation: $('tbodyReconciliation'),
  orderModalTitle: $('orderModalTitle'),
  orderModalPills: $('orderModalPills'),
  theadOrderItems: $('theadOrderItems'),
  tbodyOrderItems: $('tbodyOrderItems'),
  theadOrderRec: $('theadOrderRec'),
  tbodyOrderRec: $('tbodyOrderRec'),
};

const state = {
  view: 'orders',
  calculations: [],
  items: [],
  reconciliation: [],
  sort: { column: 'issue_date', direction: 'desc' },
};

/* ── utilitários ─────────────────────────────────────────────────── */

function moneyBR(value) {
  return Number(value || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function numberBR(value, digits = 2) {
  return Number(value || 0).toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function formatDateBR(dateValue) {
  if (!dateValue) return '-';
  const [y, m, d] = String(dateValue).slice(0, 10).split('-');
  return d ? `${d}/${m}/${y}` : String(dateValue);
}

const norm = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function setFeedback(message, type = 'success') {
  if (!dom.feedbackBox) return;
  dom.feedbackBox.hidden = false;
  dom.feedbackBox.textContent = message;
  dom.feedbackBox.className = `tax-feedback tax-feedback--${type}`;
}

function clearFeedback() {
  if (!dom.feedbackBox) return;
  dom.feedbackBox.hidden = true;
  dom.feedbackBox.textContent = '';
  dom.feedbackBox.className = 'tax-feedback';
}

async function fetchJSON(url, options = {}) {
  const response = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...options });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  if (!response.ok) throw new Error(data?.details || data?.error || `HTTP ${response.status}`);
  return data;
}

function validatePeriod() {
  const date_from = dom.dateFromInput?.value?.trim() || '';
  const date_to = dom.dateToInput?.value?.trim() || '';
  if (!date_from || !date_to) throw new Error('Informe a data inicial e a data final.');
  if (date_from > date_to) throw new Error('A data inicial não pode ser maior que a data final.');
  return { date_from, date_to };
}

/* ── colunas (itens e divergências: 15 → 11 e 10 → 7, cabem sem rolar de lado) ── */

const ITEMS_HEAD = `
  <tr>
    <th class="th-left tax-col-product">Produto</th>
    <th class="th-right">Qtd / Un</th>
    <th class="th-right">Unitário</th>
    <th class="th-right">Líquido</th>
    <th class="th-right">Custo</th>
    <th class="th-right">ICMS</th>
    <th class="th-right" title="PIS + COFINS">PIS / COFINS</th>
    <th class="th-right" title="IPI + FCP">IPI / FCP</th>
    <th class="th-right">Carga est.</th>
    <th class="th-right">Lucro bruto</th>
    <th class="th-right tax-col-pct">Margem</th>
  </tr>`;

const REC_HEAD = `
  <tr>
    <th class="tax-col-id">ID</th>
    <th>Documento</th>
    <th class="th-left">SKU / Divergência</th>
    <th class="th-right">Esperado</th>
    <th class="th-right">Atual</th>
    <th class="th-right">Diferença</th>
    <th>Situação</th>
    <th class="th-left">Detalhes</th>
  </tr>`;

const sub = (text) => (text ? `<span class="tax-sub">${text}</span>` : '');

function itemRow(item) {
  const marginClass = Number(item.gross_margin_percent || 0) < 0 ? 'tax-text-danger' : 'tax-text-success';
  return `
    <tr>
      <td class="th-left tax-col-product" title="${escapeHtml(item.description)}"><span class="tax-main">${escapeHtml(item.description)}</span>${sub(`SKU ${escapeHtml(item.sku)}`)}</td>
      <td class="td-right">${numberBR(item.quantity, 3)}${sub(escapeHtml(item.unit || ''))}</td>
      <td class="td-right">${moneyBR(item.unit_price)}</td>
      <td class="td-right">${moneyBR(item.net_value)}</td>
      <td class="td-right">${moneyBR(item.cost_total)}</td>
      <td class="td-right">${moneyBR(item.icms_value)}</td>
      <td class="td-right">${moneyBR(item.pis_value)}${sub(moneyBR(item.cofins_value))}</td>
      <td class="td-right">${moneyBR(item.ipi_value)}${sub(moneyBR(item.fcp_value))}</td>
      <td class="td-right">${moneyBR(item.estimated_tax_burden)}</td>
      <td class="td-right">${moneyBR(item.gross_profit_value)}</td>
      <td class="td-right ${marginClass}">${numberBR(item.gross_margin_percent)}%</td>
    </tr>`;
}

function recRow(row) {
  const status = String(row.status || 'OPEN').toUpperCase();
  const resolved = status === 'RESOLVED';
  const money = (v) => (v == null ? '-' : moneyBR(v));
  return `
    <tr>
      <td>${row.reconciliation_id ?? '-'}</td>
      <td>${escapeHtml(recDocument(row))}</td>
      <td class="th-left"><span class="tax-main">${escapeHtml(row.sku || '-')}</span>${sub(escapeHtml(row.divergence_type || ''))}</td>
      <td class="td-right">${money(row.expected_value)}</td>
      <td class="td-right">${money(row.actual_value)}</td>
      <td class="td-right">${money(row.difference_value)}</td>
      <td><span class="tax-badge ${resolved ? 'tax-badge--resolved' : 'tax-badge--open'}">${resolved ? 'Resolvida' : 'Aberta'}</span></td>
      <td class="th-left" title="${escapeHtml(row.details || '')}">${escapeHtml(row.details || '')}</td>
    </tr>`;
}

/* Documento da divergência: pelo cálculo (NF-e / NFC-e) ou pedido antigo */
function recDocument(row) {
  const calc = state.calculations.find((c) => String(c.sales_tax_calc_id) === String(row.sales_tax_calc_id));
  if (calc?.document_label) return calc.document_label;
  if (row.reference_type === 'NFE') return `NF-e #${row.reference_id}`;
  if (row.reference_type === 'NFCE') return `NFC-e #${row.reference_id}`;
  return row.order_id != null ? `Pedido ${row.order_id}` : '-';
}

/* Origem do documento (linha de baixo da coluna Documento) */
function documentOrigin(row) {
  if (row.source_type === 'NFCE') return 'PDV';
  if (row.source_type === 'NFE') return row.order_id != null ? `Pedido ${row.order_id}` : 'NF-e emitida';
  return 'Pedido (cálculo antigo)';
}

const emptyRow = (cols, text) => `<tr><td colspan="${cols}" class="tax-empty">${text}</td></tr>`;

/* ── render ──────────────────────────────────────────────────────── */

function renderSummary(data) {
  const s = data?.summary || {};
  $('cardGrossTotal').textContent = moneyBR(s.gross_total);
  $('cardDiscountTotal').textContent = moneyBR(s.discount_total);
  $('cardNetTotal').textContent = moneyBR(s.net_total);
  $('cardTaxBurdenTotal').textContent = moneyBR(s.tax_burden_total);
  $('cardCostTotal').textContent = moneyBR(s.cost_total);
  $('cardGrossProfitTotal').textContent = moneyBR(s.gross_profit_total);
  $('cardMarginPercent').textContent = `${numberBR(s.margin_percent)}%`;
  $('detailCalculationsCount').textContent = String(s.calculations_count || 0);
  $('detailIcmsTotal').textContent = moneyBR(s.icms_total);
  $('detailPisTotal').textContent = moneyBR(s.pis_total);
  $('detailCofinsTotal').textContent = moneyBR(s.cofins_total);
  $('detailIpiTotal').textContent = moneyBR(s.ipi_total);
  $('detailFcpTotal').textContent = moneyBR(s.fcp_total);
  $('detailFreightTotal').textContent = moneyBR(s.freight_total);
}

function matches(row, fields) {
  const q = norm(dom.searchInput?.value.trim());
  if (!q) return true;
  return fields.some((f) => norm(row[f]).includes(q));
}

function sortedCalculations() {
  const { column, direction } = state.sort;
  const dir = direction === 'asc' ? 1 : -1;
  const rows = state.calculations.filter((r) => matches(r, ['order_number', 'document_label', 'order_id', 'customer_name', 'sales_tax_calc_id']));
  return rows.sort((a, b) => {
    const x = a[column]; const y = b[column];
    const nx = Number(x); const ny = Number(y);
    if (x != null && y != null && !Number.isNaN(nx) && !Number.isNaN(ny) && column !== 'issue_date') return (nx - ny) * dir;
    return String(x ?? '').localeCompare(String(y ?? ''), 'pt-BR') * dir;
  });
}

function renderCalculations() {
  const rows = sortedCalculations();
  if (!rows.length) {
    dom.tbodyCalculations.innerHTML = emptyRow(8, state.calculations.length ? 'Nenhum documento para esta busca.' : 'Nenhum cálculo no período. Use o ícone Calcular período.');
    return;
  }
  dom.tbodyCalculations.innerHTML = rows.map((row) => `
    <tr data-id="${escapeHtml(row.sales_tax_calc_id)}" title="Duplo clique ou botão direito: ver itens e divergências do documento">
      <td>${escapeHtml(row.sales_tax_calc_id)}</td>
      <td><span class="tax-main">${escapeHtml(row.order_number ?? row.order_id ?? '-')}</span>${sub(escapeHtml(documentOrigin(row)))}</td>
      <td>${formatDateBR(row.issue_date)}</td>
      <td class="th-left" title="${escapeHtml(row.customer_name || '')}">${escapeHtml(row.customer_name || '')}</td>
      <td class="td-right">${moneyBR(row.net_total)}</td>
      <td class="td-right">${moneyBR(row.tax_burden_total)}</td>
      <td class="td-right">${moneyBR(row.gross_profit_total)}</td>
      <td class="td-right ${Number(row.margin_percent) < 0 ? 'tax-text-danger' : ''}">${numberBR(row.margin_percent)}%</td>
    </tr>`).join('');
}

function renderItems() {
  const rows = state.items.filter((r) => matches(r, ['sku', 'description']));
  dom.tbodyItems.innerHTML = rows.length ? rows.map(itemRow).join('') : emptyRow(11, 'Nenhum item no período.');
}

function renderReconciliation() {
  const rows = state.reconciliation.filter((r) => matches(r, ['sku', 'divergence_type', 'details', 'order_id']));
  dom.tbodyReconciliation.innerHTML = rows.length ? rows.map(recRow).join('') : emptyRow(8, 'Nenhuma divergência no período.');
  const open = state.reconciliation.filter((r) => String(r.status || 'OPEN').toUpperCase() !== 'RESOLVED').length;
  dom.badgeDivergences.hidden = !open;
  dom.badgeDivergences.textContent = String(open);
}

function renderAll() {
  renderCalculations();
  renderItems();
  renderReconciliation();
}

function setView(view) {
  state.view = view;
  document.body.dataset.taxView = view;
  document.querySelectorAll('[data-tax-tab]').forEach((b) => b.classList.toggle('is-active', b.dataset.taxTab === view));
}

/* ── API ─────────────────────────────────────────────────────────── */

const calculatePeriod = (date_from, date_to) => fetchJSON(`${API_BASE}/sales-tax/calculate-period`, {
  method: 'POST',
  body: JSON.stringify({ date_from, date_to }),
});
const loadPeriodSummary = (date_from, date_to) => fetchJSON(`${API_BASE}/sales-tax/period?${new URLSearchParams({ date_from, date_to })}`);
const loadCalculationById = (id) => fetchJSON(`${API_BASE}/sales-tax/${encodeURIComponent(id)}`);

async function loadPeriod() {
  try {
    clearFeedback();
    const { date_from, date_to } = validatePeriod();
    const data = await loadPeriodSummary(date_from, date_to);
    state.calculations = data.calculations || [];
    state.items = data.items || [];
    state.reconciliation = data.reconciliation || [];
    renderSummary(data);
    renderAll();
  } catch (error) {
    console.error(error);
    setFeedback(`Erro ao carregar o período: ${error.message}`, 'error');
  }
}

/* ── ações ───────────────────────────────────────────────────────── */

async function handleCalculatePeriodClick() {
  const button = dom.btnCalculatePeriod;
  try {
    clearFeedback();
    const { date_from, date_to } = validatePeriod();
    button.disabled = true;
    const result = await calculatePeriod(date_from, date_to);
    await loadPeriod();
    // mensagem depois do loadPeriod (ele limpa o aviso)
    const skipped = Array.isArray(result.skipped) ? result.skipped : [];
    let msg = `Período calculado: ${result.nfe_found ?? 0} NF-e e ${result.nfce_found ?? 0} NFC-e, ${result.calculated_count} cálculos gerados.`;
    if (skipped.length) {
      const first = skipped[0];
      msg += ` ${skipped.length} não calculado(s). Ex.: ${first.document || ''}: ${first.error}`;
    }
    setFeedback(msg, skipped.length ? 'error' : 'success');
  } catch (error) {
    console.error(error);
    setFeedback(`Erro ao calcular período: ${error.message}`, 'error');
  } finally {
    button.disabled = false;
  }
}

function exportPeriod(kind) {
  try {
    clearFeedback();
    const { date_from, date_to } = validatePeriod();
    window.open(`${API_BASE}/sales-tax/export/${kind}?${new URLSearchParams({ date_from, date_to })}`, '_blank');
  } catch (error) {
    setFeedback(`Erro ao exportar: ${error.message}`, 'error');
  }
}

async function openOrder(id) {
  try {
    clearFeedback();
    const data = await loadCalculationById(id);
    const h = data?.header || {};
    dom.orderModalTitle.textContent = `${h.document_label || `Pedido ${h.order_number ?? h.order_id ?? id}`} · ${formatDateBR(h.issue_date)}${h.customer_name ? ` · ${h.customer_name}` : ''}`;
    dom.orderModalPills.innerHTML = [
      ['Líquida', moneyBR(h.net_total)],
      ['Carga', moneyBR(h.tax_burden_total)],
      ['Custo', moneyBR(h.cost_total)],
      ['Lucro', `${moneyBR(h.gross_profit_total)} · ${numberBR(h.margin_percent)}%`],
      ['ICMS', moneyBR(h.icms_total)], ['PIS', moneyBR(h.pis_total)], ['COFINS', moneyBR(h.cofins_total)],
      ['IPI', moneyBR(h.ipi_total)], ['FCP', moneyBR(h.fcp_total)], ['Frete', moneyBR(h.freight_total)],
    ].map(([label, value]) => `<div class="summary-pill">${label} <b>${value}</b></div>`).join('');
    const items = data.items || [];
    const rec = data.reconciliation || [];
    dom.tbodyOrderItems.innerHTML = items.length ? items.map(itemRow).join('') : emptyRow(11, 'Nenhum item.');
    dom.tbodyOrderRec.innerHTML = rec.length ? rec.map(recRow).join('') : emptyRow(8, 'Nenhuma divergência neste documento.');
    Modal.open('orderModal');
  } catch (error) {
    console.error(error);
    setFeedback(`Erro ao abrir o documento: ${error.message}`, 'error');
  }
}

/* ── início ──────────────────────────────────────────────────────── */

function setDefaultDates() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const lastDay = String(new Date(year, now.getMonth() + 1, 0).getDate()).padStart(2, '0');
  dom.dateFromInput.value = `${year}-${month}-01`;
  dom.dateToInput.value = `${year}-${month}-${lastDay}`;
}

function bind() {
  document.querySelectorAll('[data-tax-tab]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.taxTab)));
  dom.dateFromInput.addEventListener('change', loadPeriod);
  dom.dateToInput.addEventListener('change', loadPeriod);

  let timer = null;
  dom.searchInput.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(renderAll, 250);
  });

  dom.btnCalculatePeriod.addEventListener('click', handleCalculatePeriodClick);
  dom.btnGeneratePdf.addEventListener('click', () => exportPeriod('pdf'));
  dom.btnGenerateExcel.addEventListener('click', () => exportPeriod('excel'));

  [dom.theadItems, dom.theadOrderItems].forEach((el) => { el.innerHTML = ITEMS_HEAD; });
  [dom.theadReconciliation, dom.theadOrderRec].forEach((el) => { el.innerHTML = REC_HEAD; });

  createSortableTable({
    table: dom.tableCalculations,
    defaultColumn: state.sort.column,
    defaultDirection: state.sort.direction,
    onSort: ({ column, direction }) => {
      state.sort = { column, direction };
      renderCalculations();
    },
  });

  bindRowContextMenu(dom.tbodyCalculations, {
    rowSelector: 'tr[data-id]',
    onDoubleClick: (tr) => openOrder(tr.dataset.id),
    getItems: (tr) => [
      { label: 'Ver itens e divergências', icon: 'view', onSelect: () => openOrder(tr.dataset.id) },
    ],
  });
}

Modal.setup();
bind();
setDefaultDates();
loadPeriod();
