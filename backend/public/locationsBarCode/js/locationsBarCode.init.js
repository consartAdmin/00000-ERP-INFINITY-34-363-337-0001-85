// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: locationsBarCode.init.js                                     ║
// ║ MODULE: Locations Barcode — Initialization                         ║
// ║ DESCRIPTION: Ponto único de entrada carregado pelo HTML            ║
// ║ CONSART ERP · Frontend · ESM                                       ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import {
  applyFilters, changePageSize, clearFilters, closeDetailsModal,
  deactivateCurrentBarcode, generateBarcodes, handleCheckAll,
  handleTableChange, loadBarcodes, nextPage, rowMenuItems,
  openDetails, previousPage, printCurrentLabel, printSelectedLabels,
  readScannerBarcode,
} from './locationsBarCode.actions.js';
import { forceCloseModalOnLoad } from './locationsBarCode.modal.js';
import { renderTable } from './locationsBarCode.render.js';
import { state } from './locationsBarCode.state.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import { createSortableTable } from '/public/includes/js/sortableTable.js';
import { loadLabelModels } from './locationsBarCode.print.js';
import { $, debounce, focusScanner } from './locationsBarCode.utils.js';

/* =====================================================================
   EVENT BINDINGS
===================================================================== */

function bindEvents() {
  $('#btnGenerate')?.addEventListener('click', generateBarcodes);
  $('#btnPrintSelected')?.addEventListener('click', printSelectedLabels);
  $('#btnPrint')?.addEventListener('click', printCurrentLabel);
  $('#btnDeactivate')?.addEventListener('click', deactivateCurrentBarcode);
  $('#btnCloseModal')?.addEventListener('click', closeDetailsModal);
  $('#btnPrevious')?.addEventListener('click', previousPage);
  $('#btnNext')?.addEventListener('click', nextPage);
  $('#pageSize')?.addEventListener('change', (event) =>
    changePageSize(event.target.value));
  $('#checkAll')?.addEventListener('change', handleCheckAll);
  $('#tableBody')?.addEventListener('change', handleTableChange);
  bindRowContextMenu($('#tableBody'), {
    rowSelector: 'tr[data-row-id]',
    onDoubleClick: (tr) => openDetails(tr.dataset.rowId),
    getItems: rowMenuItems,
  });
  $('#detailsModal [data-modal-close]')?.addEventListener('click', closeDetailsModal);
  createSortableTable({
    table: '#barcodesTable',
    defaultColumn: state.sortColumn,
    defaultDirection: state.sortDirection,
    allowedColumns: ['id', 'barcode', 'local', 'corredor', 'prateleira', 'bandeja', 'position', 'active'],
    onSort: ({ column, direction }) => {
      state.sortColumn = column;
      state.sortDirection = direction;
      state.currentPage = 1;
      renderTable();
    },
  });
  $('#scannerInput')?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      readScannerBarcode();
    }
  });
  // Local, Corredor, Prateleira e Bandeja são selects em cascata
  ['#filterLocal', '#filterCorridor', '#filterShelf', '#filterBin']
    .forEach((selector) => {
      $(selector)?.addEventListener('change', applyFilters);
    });
  ['#filterSearch']
    .forEach((selector) => {
      const element = $(selector);
      if (!element) return;
      element.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          applyFilters();
        }
        if (event.key === 'Escape') {
          element.value = '';
          applyFilters();
        }
      });
      element.addEventListener('input', debounce(applyFilters, 250));
    });
  $('#detailsModal')?.addEventListener('click', (event) => {
    if (event.target === event.currentTarget) closeDetailsModal();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeDetailsModal();
  });
}

/* =====================================================================
   BOOTSTRAP
===================================================================== */

function init() {
  forceCloseModalOnLoad();
  bindEvents();
  focusScanner();
  loadBarcodes();
  loadLabelModels();
}

document.readyState === 'loading'
  ? document.addEventListener('DOMContentLoaded', init, { once: true })
  : init();

