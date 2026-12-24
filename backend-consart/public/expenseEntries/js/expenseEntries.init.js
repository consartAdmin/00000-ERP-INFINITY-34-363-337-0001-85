// ╔══════════════════════════════════════════════════════════════════════╗
// ║ expenseEntries.init.js — Initialization and events (CONSART ERP)    ║
// ║ Path: backend/public/expenseEntries/expenseEntries.init.js           ║
// ╚══════════════════════════════════════════════════════════════════════╝

import {
  cancelEntry,
  clearFilters,
  deleteEntry,
  importXmlFile,
  loadList,
  nextPage,
  openEdit,
  openNew,
  postEntry,
  previousPage,
  saveCurrent,
} from './expenseEntries.actions.js';
import { initImportFromDfe } from '/public/inboundInvoices/js/inboundInvoices.dfe.js';
import { apiBase } from './expenseEntries.config.js';
import { setupExpenseEntriesModal } from './expenseEntries.modal.js';
import { loadVehicleOptions } from './expenseEntries.form.js';
import { setupAttachments } from './expenseEntries.attachments.js';
import { setupClassification } from './expenseEntries.classification.js';
import { setupSupplierSearch } from './expenseEntries.supplier.js';
import { state } from './expenseEntries.state.js';
import { $, toast, canPost, canCancel, canDelete } from './expenseEntries.utils.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import { attachCpfCnpjMask } from '/public/includes/js/documentMask.js';
import { createSortableTable } from '/public/includes/js/sortableTable.js';

// Período (emissão): <date-range-field> → hidden #fDateFrom / #fDateTo
function syncDateRange(event) {
  const field = $('#fDateRange');
  if (!field) return;
  const value = field.value || {};
  const detail = event?.detail || {};
  $('#fDateFrom').value = detail.startDate ?? detail.start_date ?? value.startDate ?? value.start_date ?? '';
  $('#fDateTo').value = detail.endDate ?? detail.end_date ?? value.endDate ?? value.end_date ?? '';
}

// Ordenação pelos cabeçalhos (o backend aceita "coluna direção")
function setupSorting() {
  const table = $('#expenseEntriesTable');
  if (!table) return;
  state.sortable = createSortableTable({
    table,
    defaultColumn: 'issueDate',
    defaultDirection: 'desc',
    allowedColumns: ['expenseEntryId', 'issueDate', 'documentType', 'documentNumber', 'supplierName', 'supplierDocument', 'totalExpenseValue', 'status'],
    onSort: async ({ column, direction }) => {
      $('#fOrderBy').value = `${column} ${direction}`;
      state.page = 1;
      await loadList();
    },
  });
}

function bindEvents() {
  $('#btnNew').addEventListener('click', openNew);
  // Busca enquanto digita (350 ms); CNPJ/CPF ganha máscara e busca pelos dígitos
  let searchTimer = null;
  const reload = () => { state.page = 1; loadList(); };
  ['#fQ', '#fSupplierDoc'].forEach((sel) => $(sel).addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(reload, 350);
  }));
  attachCpfCnpjMask($('#fSupplierDoc'));
  $('#btnClear').addEventListener('click', clearFilters);
  $('#btnPrevious').addEventListener('click', previousPage);
  $('#btnNext').addEventListener('click', nextPage);

  $('#pageSize').addEventListener('change', () => {
    state.page = 1;
    loadList();
  });

  $('#fDateRange')?.addEventListener('range-change', (event) => {
    syncDateRange(event);
    state.page = 1;
    loadList();
  });

  $('#fStatus').addEventListener('change', () => {
    state.page = 1;
    loadList();
  });

  $('#fQ').addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    state.page = 1;
    loadList();
  });

  $('#form').addEventListener('submit', saveCurrent);

  // Botão direito: Lançar / Editar / Cancelar / Excluir (conforme a situação); duplo clique edita
  bindRowContextMenu($('#tbody'), {
    rowSelector: 'tr[data-id]',
    onDoubleClick: (tr) => { if (tr.dataset.status !== 'POSTED') openEdit(Number(tr.dataset.id)); },
    getItems: (tr) => {
      const id = Number(tr.dataset.id);
      const status = tr.dataset.status;
      return [
        canPost(status) && { label: 'Lançar (gera o Contas a Pagar)', icon: 'confirm', onSelect: () => postEntry(id) },
        status !== 'POSTED' && { label: 'Editar', icon: 'edit', onSelect: () => openEdit(id) },
        canCancel(status) && { label: 'Cancelar entrada', icon: 'cancel', onSelect: () => cancelEntry(id) },
        canDelete(status) && { label: 'Excluir', icon: 'delete', danger: true, onSelect: () => deleteEntry(id) },
      ].filter(Boolean);
    },
  });

  $('#btnImportXml').addEventListener('click', () => $('#xmlFile').click());
  $('#xmlFile').addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) await importXmlFile(file);
  });
}

// Reaproveita o modal "Importar do DF-e" de Entradas Fiscais: lista a caixa
// de entrada DF-e, baixa o XML e entrega ao mesmo fluxo do "Importar XML".
function setupImportFromDfe() {
  initImportFromDfe({
    core: {
      toast: {
        error: (title, message) => toast(`${title}: ${message}`, 'error'),
      },
    },
    ROUTES: {
      nfeInboxList: () => `${apiBase}/api/nfe-inbox`,
      nfeInboxXmlById: (id) => `${apiBase}/api/nfe-inbox/${encodeURIComponent(String(id))}/xml`,
    },
    state: { actions: { importXmlFile } },
    refs: {
      btnImportFromDfe: $('#btnImportFromDfe'),
      dfeModal: $('#dfeImportModal'),
      dfeModalBackdrop: $('#dfeImportBackdrop'),
      dfeModalClose: $('#btnCloseDfeModal'),
      dfeSearch: $('#dfeSearch'),
      dfeOnlyPending: $('#dfeOnlyPending'),
      dfeReload: $('#btnReloadDfe'),
      dfeTbody: $('#dfeTableBody'),
      dfeStatus: $('#dfeStatus'),
    },
  });
}

export function initExpenseEntries() {
  setupExpenseEntriesModal();
  bindEvents();
  setupAttachments();
  setupClassification();
  setupSupplierSearch();
  setupSorting();
  setupImportFromDfe();
  loadVehicleOptions();
  loadList();
}

initExpenseEntries();
