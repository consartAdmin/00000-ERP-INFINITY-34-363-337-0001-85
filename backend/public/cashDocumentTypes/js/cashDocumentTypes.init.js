// ╔════════════════════════════════════════════════════════════╗
// ║ cashDocumentTypes.init.js — Tipos de Documento (Financeiro)   ║
// ║ Padrão Consart: colunas ordenáveis (sortableTable), duplo    ║
// ║ clique edita, botão direito (rowContextMenu) com Editar /    ║
// ║ Ativar-Inativar / Excluir. Serve BH3 e Consart ERP.          ║
// ╚════════════════════════════════════════════════════════════╝

import { createSortableTable } from '/public/includes/js/sortableTable.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import { state } from './cashDocumentTypes.state.js';
import {
  loadDocTypes, findDocType,
  handleSearch, handleStatus, handleSort,
  handlePreviousPage, handleNextPage, handlePageSize,
  handleNew, handleEdit, handleToggleActive, handleDelete, handleSave,
} from './cashDocumentTypes.actions.js?v=cdt-01';
import { closeDocTypeModal, isDocTypeModalOpen } from './cashDocumentTypes.modal.js';
import { exportDocTypes } from './cashDocumentTypes.export.js';

const $ = (id) => document.getElementById(id);

function debounce(fn, delay) {
  let timer = null;
  return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), delay); };
}

function cacheRefs() {
  state.refs = {
    table: $('docTypesTable'),
    tableBody: $('docTypesTableBody'),
    tableInfo: $('docTypesTableInfo'),
    pageInfo: $('docTypesPageInfo'),
    previous: $('btnPreviousPage'),
    next: $('btnNextPage'),
    search: $('searchDocType'),
    status: $('filterStatus'),
    pageSize: $('docTypesRowsPerPage'),
    newButton: $('btnNewDocType'),
    exportPdf: $('btnExportPdf'),
    exportExcel: $('btnExportExcel'),

    modal: $('docTypeModal'),
    modalBackdrop: $('docTypeModalBackdrop'),
    modalTitle: $('docTypeModalTitle'),
    modalCaption: $('docTypeModalCaption'),
    closeModal: $('btnCloseDocTypeModal'),
    cancelModal: $('btnCancelDocType'),
    form: $('docTypeForm'),
    saveButton: $('btnSaveDocType'),

    inputCode: $('docTypeCode'),
    inputName: $('docTypeName'),
    inputIsActive: $('docTypeIsActive'),
  };
}

function bindEvents() {
  const refs = state.refs;

  refs.newButton?.addEventListener('click', handleNew);
  refs.exportPdf?.addEventListener('click', () => exportDocTypes('pdf', refs.exportPdf));
  refs.exportExcel?.addEventListener('click', () => exportDocTypes('xlsx', refs.exportExcel));

  [refs.closeModal, refs.cancelModal, refs.modalBackdrop].forEach((el) => el?.addEventListener('click', closeDocTypeModal));
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !isDocTypeModalOpen()) return;
    if (document.querySelector('.center-modal-layer:not(.is-leaving)')) return;
    closeDocTypeModal();
  });

  refs.form?.addEventListener('submit', handleSave);

  refs.search?.addEventListener('input', debounce((event) => handleSearch(event.target.value), 250));
  refs.status?.addEventListener('change', (event) => handleStatus(event.target.value));

  refs.previous?.addEventListener('click', handlePreviousPage);
  refs.next?.addEventListener('click', handleNextPage);
  refs.pageSize?.addEventListener('change', (event) => handlePageSize(event.target.value));

  createSortableTable({
    table: refs.table,
    defaultColumn: state.orderBy,
    defaultDirection: state.orderDir,
    onSort: ({ column, direction }) => handleSort(column, direction),
  });

  bindRowContextMenu(refs.tableBody, {
    onDoubleClick: (tr) => handleEdit(findDocType(tr.dataset.id)),
    getItems: (tr) => {
      const row = findDocType(tr.dataset.id);
      if (!row) return [];
      const inactive = row.is_active === false;
      return [
        { label: 'Editar', icon: 'edit', onSelect: () => handleEdit(row) },
        { label: inactive ? 'Ativar' : 'Inativar', icon: inactive ? 'play' : 'pause', onSelect: () => handleToggleActive(row) },
        { label: 'Excluir', icon: 'delete', danger: true, onSelect: () => handleDelete(row) },
      ];
    },
  });
}

async function init() {
  cacheRefs();
  state.pageSize = Number(state.refs.pageSize?.value) || 50;
  state.status = state.refs.status?.value ?? 'true';
  bindEvents();
  await loadDocTypes();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}
