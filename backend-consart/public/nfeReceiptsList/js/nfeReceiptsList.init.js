// ╔══════════════════════════════════════════════════════════════════════╗
// ║ nfeReceiptsList.init.js — Entry point do módulo Canhotos Digitais   ║
// ║ CONSART ERP                                                         ║
// ║ HTML importa somente este arquivo do módulo.                        ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { getPageElements } from './nfeReceiptsList.config.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import { state } from './nfeReceiptsList.state.js';
import { readPageSize } from './nfeReceiptsList.form.js';
import { bindSignatureModal, ensureSignatureModal } from './nfeReceiptsList.modal.js';
import {
  applyFilters,
  changePageSize,
  exportExcel,
  exportPdf,
  handleLoadError,
  handleTableClick,
  loadReceipts,
  nextPage,
  previousPage
} from './nfeReceiptsList.actions.js';

let searchTimer = null;

function bindEnterToSearch(input) {
  // Busca ao digitar (350 ms) ou Enter
  input?.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(applyFilters, 350);
  });
  input?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      clearTimeout(searchTimer);
      applyFilters();
    }
  });
}

const ROW_MENU = [
  ['danfe', 'Abrir DANFE', 'document'],
  ['xml', 'Abrir XML', 'xml'],
  ['signature', 'Ver assinatura', 'contract'],
  ['map', 'Ver localização (GPS)', 'view'],
];

// Sem colunas de ações: botão direito; duplo clique abre a assinatura (ou o DANFE)
function bindRowMenu(tbody) {
  if (!tbody) return;
  bindRowContextMenu(tbody, {
    rowSelector: 'tr[data-id]',
    onDoubleClick: (tr) => {
      const btn = ['signature', 'danfe'].map((a) => tr.querySelector(`[data-action="${a}"]`)).find((b) => b && !b.disabled);
      btn?.click();
    },
    getItems: (tr) => ROW_MENU.map(([act, label, icon]) => {
      const btn = tr.querySelector(`[data-action="${act}"]`);
      return btn && !btn.disabled ? { label, icon, onSelect: () => btn.click() } : null;
    }),
  });
}

function bindPageEvents() {
  const els = getPageElements();

  els.dateFrom?.addEventListener('change', applyFilters);
  els.dateTo?.addEventListener('change', applyFilters);
  els.btnExcel?.addEventListener('click', exportExcel);
  els.btnPdf?.addEventListener('click', exportPdf);
  els.statusFilter?.addEventListener('change', applyFilters);
  els.tableBody?.addEventListener('click', handleTableClick);
  els.btnPrevious?.addEventListener('click', previousPage);
  els.btnNext?.addEventListener('click', nextPage);
  els.pageSize?.addEventListener('change', changePageSize);

  bindEnterToSearch(els.searchInput);
  bindRowMenu(els.tableBody);
}

async function bootstrap() {
  ensureSignatureModal();
  bindSignatureModal();
  bindPageEvents();

  state.limit = readPageSize() || state.limit;

  try {
    await loadReceipts();
  } catch (error) {
    handleLoadError(error);
  }
}

bootstrap();
