import { elements } from './pdvSalesReport.form.js';
import { getCurrentTab, getPaging, getReportData, setPage } from './pdvSalesReport.state.js';
import { escapeHtml, formatCurrencyBR, formatDateBR } from './pdvSalesReport.utils.js';
import { actionIconsHtml } from '/public/includes/js/actionIcons.js';

const NON_FISCAL = 'SEM_VALOR_FISCAL';

function saleTypePill(row) {
  return row.saleType === NON_FISCAL
    ? '<span class="summary-pill summary-pill--warning">Sem valor fiscal</span>'
    : '<span class="summary-pill summary-pill--primary">NFC-e</span>';
}

function saleActions(row) {
  const nonFiscal = row.saleType === NON_FISCAL;
  return actionIconsHtml([
    { action: 'document', title: nonFiscal ? 'Baixar cupom (sem valor fiscal)' : 'Baixar cupom (DANFE NFC-e)',
      attrs: { 'data-sale-doc': 'cupom', 'data-sale-id': row.id } },
    { action: 'xml', title: nonFiscal ? 'Venda sem valor fiscal não tem XML' : 'Baixar XML da NFC-e',
      attrs: { 'data-sale-doc': 'xml', 'data-sale-id': row.id }, disabled: nonFiscal || row.hasXml === false },
  ]);
}

const emptyRow = (colspan) => `
  <tr><td colspan="${colspan}" class="sr-table-empty">
    Nenhum dado para exibir com os filtros atuais.
  </td></tr>`;

function renderRows(tbody, rows, colspan, template) {
  if (!tbody) return;
  tbody.innerHTML = '';
  if (!rows.length) {
    tbody.innerHTML = emptyRow(colspan);
    return;
  }
  const fragment = document.createDocumentFragment();
  rows.forEach((row) => {
    const tr = document.createElement('tr');
    tr.innerHTML = template(row);
    fragment.appendChild(tr);
  });
  tbody.appendChild(fragment);
}

// Rodapé: total geral e por tipo (somados das vendas filtradas)
function renderFooterTotals() {
  const sales = getReportData()?.detailBySale || [];
  let nfce = 0;
  let nonFiscal = 0;
  sales.forEach((s) => {
    if (s.saleType === NON_FISCAL) nonFiscal += Number(s.total || 0);
    else nfce += Number(s.total || 0);
  });
  if (elements.totalAll) elements.totalAll.textContent = formatCurrencyBR(nfce + nonFiscal);
  if (elements.totalNfce) elements.totalNfce.textContent = formatCurrencyBR(nfce);
  if (elements.totalNonFiscal) elements.totalNonFiscal.textContent = formatCurrencyBR(nonFiscal);
}

export function renderSummary(summary = {}) {
  renderFooterTotals();
  const values = summary || {};
  if (elements.summaryTotal) elements.summaryTotal.textContent = formatCurrencyBR(values.totalSold);
  if (elements.summaryOrders) elements.summaryOrders.textContent = String(values.orders ?? 0);
  if (elements.summaryItems) elements.summaryItems.textContent = String(values.itemsSold ?? 0);
  if (elements.summaryTicket) elements.summaryTicket.textContent = formatCurrencyBR(values.avgTicket);
  if (elements.summaryGrossProfit) elements.summaryGrossProfit.textContent = formatCurrencyBR(values.grossProfit);
}

function renderDay(rows) {
  renderRows(elements.tbodyByDay, rows, 4, (row) => `
    <td>${formatDateBR(row.date)}</td><td>${row.orders ?? 0}</td>
    <td>${row.items ?? 0}</td><td>${formatCurrencyBR(row.total)}</td>`);
}

function renderCustomer(rows) {
  renderRows(elements.tbodyByCustomer, rows, 4, (row) => `
    <td>${escapeHtml(row.customer || 'CONSUMIDOR FINAL')}</td><td>${row.orders ?? 0}</td>
    <td>${row.items ?? 0}</td><td>${formatCurrencyBR(row.total)}</td>`);
}

function renderSale(rows) {
  renderRows(elements.tbodyByProduct, rows, 7, (row) => `
    <td>${formatDateBR(row.date)}</td>
    <td>${escapeHtml(row.couponNumber || (row.saleType === NON_FISCAL ? `Venda ${row.id}` : row.id) || '')}</td>
    <td>${saleTypePill(row)}</td>
    <td>${escapeHtml(row.customer || 'CONSUMIDOR FINAL')}</td>
    <td>${row.items ?? 0}</td><td>${formatCurrencyBR(row.total)}</td>
    <td class="pdv-col-actions">${saleActions(row)}</td>`);
}

const ROWS_BY_TAB = { day: 'detailByDay', customer: 'detailByCustomer', product: 'detailBySale' };

/** Linhas da aba ativa (todas, sem paginar). */
export function activeRows() {
  const data = getReportData();
  if (!data) return [];
  return data[ROWS_BY_TAB[getCurrentTab()] || 'detailByDay'] || [];
}

export function totalPages() {
  return Math.max(1, Math.ceil(activeRows().length / getPaging().pageSize));
}

export function renderActiveTab() {
  const data = getReportData();
  if (!data) return;
  const rows = activeRows();
  const pages = totalPages();
  const { page: wanted, pageSize } = getPaging();
  const page = Math.min(wanted, pages);
  setPage(page);
  const pageRows = rows.slice((page - 1) * pageSize, page * pageSize);

  const renderers = { day: renderDay, customer: renderCustomer, product: renderSale };
  (renderers[getCurrentTab()] || renderDay)(pageRows);

  // Rodapé: total de linhas da aba e paginação
  const total = rows.length;
  if (elements.tableInfo) elements.tableInfo.textContent = `${total} ${total === 1 ? 'Registro' : 'Registros'}`;
  if (elements.pageInfo) elements.pageInfo.textContent = `Página ${page} de ${pages}`;
  if (elements.btnPreviousPage) elements.btnPreviousPage.disabled = page <= 1;
  if (elements.btnNextPage) elements.btnNextPage.disabled = page >= pages;
}

export function renderTabSelection(tabKey) {
  elements.tabButtons.forEach((button) => {
    const active = button.dataset.tab === tabKey;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-selected', String(active));
  });
  elements.tabPanels.forEach((panel) => {
    const active = panel.dataset.panel === tabKey ||
      (tabKey === 'product' && panel.dataset.panel === 'sale');
    panel.classList.toggle('is-active', active);
    panel.hidden = !active;
  });
}
