import { $, $$ } from './pdvSalesReport.utils.js';

export const elements = {
  btnApplyFilters: document.getElementById('btn-apply-filters'),
  btnResetFilters: document.getElementById('btn-reset-filters'),

  btnExportPdf: document.getElementById('btn-export-pdf'),
  btnExportXlsx: document.getElementById('btn-export-xlsx'),
  btnGenerateReport: document.getElementById('btn-generate-report'),
  exportReportType: document.getElementById('sel-pdv-report-type'),
  exportModalTitle: document.getElementById('pdv-export-title'),

  btnDownloadXmls: document.getElementById('btn-download-xmls'),

  filterDateRange: document.getElementById('filter-date-range'),
  filterSaleType: document.getElementById('filter-sale-type'),
  filterCustomerId: document.getElementById('filter-customer-id'),
  filterProductId: document.getElementById('filter-product-id'),
  filterMonth: document.getElementById('filter-month'),
  filterYear: document.getElementById('filter-year'),

  tabButtons: document.querySelectorAll('[role="tab"]'),
  tabPanels: document.querySelectorAll('.sr-tab-panel'),

  tbodyByDay: document.getElementById('tbody-by-day'),
  tbodyByCustomer: document.getElementById('tbody-by-customer'),
  tbodyByProduct: document.getElementById('tbody-by-product'),

  // Rodapé: contador e paginação
  tableInfo: document.getElementById('apTableInfo'),
  totalAll: document.getElementById('pdvTotalAll'),
  totalNfce: document.getElementById('pdvTotalNfce'),
  totalNonFiscal: document.getElementById('pdvTotalNonFiscal'),
  pageInfo: document.getElementById('apPageInfo'),
  btnPreviousPage: document.getElementById('btnPreviousPage'),
  btnNextPage: document.getElementById('btnNextPage'),
  rowsPerPage: document.getElementById('apRowsPerPage')
};

// Período escolhido no <date-range-field> (datas ISO aaaa-mm-dd ou '').
export function getDateRange() {
  const range = elements.filterDateRange?.value || {};
  return {
    startDate: String(range.startDate || '').trim(),
    endDate: String(range.endDate || '').trim()
  };
}

export function buildQueryParams() {
  const params = new URLSearchParams();
  const { startDate, endDate } = getDateRange();
  if (startDate) params.set('startDate', startDate);
  if (endDate) params.set('endDate', endDate);
  const saleType = elements.filterSaleType?.value;
  if (saleType && saleType !== 'TODAS') params.set('saleType', saleType);

  const fields = [
    ['month', elements.filterMonth],
    ['year', elements.filterYear],
    ['customerId', elements.filterCustomerId],
    ['productId', elements.filterProductId]
  ];

  fields.forEach(([key, input]) => {
    if (input?.value) params.set(key, input.value);
  });
  return params;
}

// Período e Mês/Ano não se misturam: escolher um limpa o outro
// (mesmo comportamento do Relatório de Vendas).
export function setupDateRangeFilter() {
  const range = elements.filterDateRange;
  if (!range || range.dataset.bound === 'true') return;

  range.addEventListener('range-change', () => {
    const { startDate, endDate } = getDateRange();
    if (!startDate && !endDate) return;
    if (elements.filterMonth) elements.filterMonth.value = '';
    if (elements.filterYear) elements.filterYear.value = '';
  });

  elements.filterMonth?.addEventListener('change', () => {
    if (!elements.filterMonth.value) return;
    range.value = { startDate: '', endDate: '' };
  });

  range.dataset.bound = 'true';
}

export function clearFilters() {
  if (elements.filterDateRange) {
    elements.filterDateRange.value = { startDate: '', endDate: '' };
  }
  if (elements.filterSaleType) elements.filterSaleType.value = 'TODAS';
  [
    elements.filterCustomerId,
    elements.filterProductId,
    elements.filterMonth,
    elements.filterYear
  ].forEach((input) => { if (input) input.value = ''; });
}
