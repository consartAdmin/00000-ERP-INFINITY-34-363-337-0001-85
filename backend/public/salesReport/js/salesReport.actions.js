'use strict';

import { buildPdfUrl, buildXlsxUrl, fetchSalesReport } from './salesReport.api.js';
import { resetFilters } from './salesReport.filters.js';
import { getCostMode, getFiltersFromDOM, setCostMode } from './salesReport.form.js';
import { showMessage } from './salesReport.modal.js';
import {
  renderActiveTable,
  renderReport,
  setLoading,
  updateCostModeUI,
} from './salesReport.render.js';
import { dom, state } from './salesReport.state.js';
import { $, $$ } from './salesReport.utils.js';
import { Modal } from '/public/includes/js/modal.js';

export function setupTabs() {
  const container = $('.tabs');
  if (!container) return;

  const buttons = $$('.tab[data-tab]', container);
  const panels = $$('.tab-panel[data-panel]', container);

  const activate = (tabName) => {
    state.activeTab = tabName;
    state.page = 1;
    buttons.forEach((button) => {
      const active = button.dataset.tab === tabName;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', String(active));
      button.tabIndex = active ? 0 : -1;
    });
    panels.forEach((panel) => {
      const active = panel.dataset.panel === tabName;
      panel.classList.toggle('is-active', active);
      panel.hidden = !active;
    });
    renderActiveTable();
  };

  buttons.forEach((button) => button.addEventListener('click', () => activate(button.dataset.tab)));
  activate(buttons.find((button) => button.classList.contains('is-active'))?.dataset.tab || 'day');
}

export async function loadAndRenderSalesReport({ initial = false } = {}) {
  try {
    setLoading(true);
    renderReport(await fetchSalesReport(initial ? {} : getFiltersFromDOM()));
  } catch (error) {
    console.error('[salesReport] Erro ao carregar relatório', error);
    showMessage({
      variant: 'error',
      title: 'Erro ao carregar relatório',
      message: error?.message || 'Verifique o console para mais detalhes.',
    });
  } finally {
    setLoading(false);
  }
}

export function exportCurrentTableToCsv() {
  const activePanel = $('.tab-panel.is-active');
  const table = activePanel?.querySelector('table');
  if (!table) {
    showMessage({ variant: 'info', title: 'Exportar CSV', message: 'Nenhuma tabela disponível para exportação.' });
    return;
  }

  const csv = Array.from(table.querySelectorAll('tr')).map((row) =>
    Array.from(row.querySelectorAll('th, td'))
      .map((cell) => `"${(cell.textContent || '').replace(/"/g, '""').trim()}"`)
      .join(';')
  ).join('\n');

  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' }));
  const link = document.createElement('a');
  const suffix = $('.tab.is-active')?.dataset.tab || 'relatorio';
  link.href = url;
  link.download = `salesReport_${suffix}_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function openPdf(mode) {
  window.open(buildPdfUrl(getFiltersFromDOM(), mode), '_blank', 'noopener');
}

function downloadXlsx(mode) {
  const link = document.createElement('a');
  link.href = buildXlsxUrl(getFiltersFromDOM(), mode);
  link.download = '';
  document.body.appendChild(link);
  link.click();
  link.remove();
}

// Ícones PDF / Excel abrem o modal de opções; "Gerar" usa Tipo de Relatório
// + Custo do modal e os filtros atuais da tela.
const EXPORT_MODAL_ID = 'sales-export-modal';
let exportFormat = 'pdf';

function openExportModal(format) {
  exportFormat = format === 'xlsx' ? 'xlsx' : 'pdf';
  if (dom.exportModalTitle) dom.exportModalTitle.textContent = exportFormat === 'xlsx' ? 'Gerar Excel' : 'Gerar PDF';
  Modal.open(EXPORT_MODAL_ID, { focusSelector: '#sel-report-type' });
}

function generateReport() {
  const mode = dom.reportType?.value || 'full';
  Modal.close(EXPORT_MODAL_ID);
  if (exportFormat === 'xlsx') return downloadXlsx(mode);
  return openPdf(mode);
}

// Select "Custo": Atual / Dia da Venda (salvo no navegador) e recarrega o relatório.
async function handleCostModeChange(event) {
  const mode = event.currentTarget.value;
  if (mode === getCostMode()) return;
  setCostMode(mode);
  updateCostModeUI();
  await loadAndRenderSalesReport();
}

export function bindActions() {
  dom.btnBack?.addEventListener('click', () => window.history.back());
  // Sem botão Aplicar: o relatório recarrega ao trocar qualquer filtro
  [dom.seller, dom.customer, dom.product, dom.saleKind]
    .forEach((el) => el?.addEventListener('change', () => loadAndRenderSalesReport()));
  dom.dateRange?.addEventListener('range-change', () => loadAndRenderSalesReport());
  dom.btnReset?.addEventListener('click', async () => {
    resetFilters();
    await loadAndRenderSalesReport({ initial: true });
  });
  Modal.setup();
  dom.btnExportPdf?.addEventListener('click', () => openExportModal('pdf'));
  dom.btnExportXlsx?.addEventListener('click', () => openExportModal('xlsx'));
  dom.btnGenerateReport?.addEventListener('click', generateReport);
  dom.costModeSelect?.addEventListener('change', handleCostModeChange);
  dom.btnPreviousPage?.addEventListener('click', () => {
    if (state.page <= 1) return;
    state.page -= 1;
    renderActiveTable();
  });
  dom.btnNextPage?.addEventListener('click', () => {
    const rows = state.activeTab === 'customer'
      ? state.reportData.byCustomer
      : state.activeTab === 'product'
        ? state.reportData.byProduct
        : state.reportData.byDay;
    const totalPages = Math.max(1, Math.ceil(rows.length / state.pageSize));
    if (state.page >= totalPages) return;
    state.page += 1;
    renderActiveTable();
  });
  dom.rowsPerPage?.addEventListener('change', () => {
    const pageSize = Number(dom.rowsPerPage.value);
    state.pageSize = Number.isInteger(pageSize) && pageSize > 0 ? pageSize : 50;
    state.page = 1;
    renderActiveTable();
  });
}
