import {
  downloadXmls,
  generateExport,
  handleSaleDocClick,
  goToPage,
  changePageSize,
  loadReport,
  openExportModal,
  resetFilters,
  setActiveTab
} from './pdvSalesReport.actions.js';

import { Modal } from '/public/includes/js/modal.js';
import { elements, setupDateRangeFilter } from './pdvSalesReport.form.js';

function bindEvents() {
  setupDateRangeFilter();
  elements.btnApplyFilters?.addEventListener('click', loadReport);
  elements.btnResetFilters?.addEventListener('click', resetFilters);

  elements.tabButtons.forEach((button) => {
    button.addEventListener('click', () => {
      setActiveTab(button.dataset.tab);
    });
  });

  Modal.setup();
  elements.btnExportPdf?.addEventListener('click', () => openExportModal('pdf'));
  elements.btnExportXlsx?.addEventListener('click', () => openExportModal('xlsx'));
  elements.btnGenerateReport?.addEventListener('click', generateExport);
  elements.tbodyByProduct?.addEventListener('click', handleSaleDocClick);
  elements.btnPreviousPage?.addEventListener('click', () => goToPage(-1));
  elements.btnNextPage?.addEventListener('click', () => goToPage(1));
  elements.rowsPerPage?.addEventListener('change', () => changePageSize(elements.rowsPerPage.value));
  if (elements.rowsPerPage) changePageSize(elements.rowsPerPage.value);
  elements.filterSaleType?.addEventListener('change', loadReport);

  elements.btnDownloadXmls?.addEventListener(
    'click',
    downloadXmls
  );
}

function init() {
  bindEvents();
  loadReport();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, {
    once: true
  });
} else {
  init();
}