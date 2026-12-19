// ╔════════════════════════════════════════════════════════════╗
// ║ customerSegments.init.js — Segmentos de Cliente              ║
// ║ Padrão Consart: colunas ordenáveis (sortableTable), duplo    ║
// ║ clique edita, botão direito (rowContextMenu) com Editar /    ║
// ║ Ativar-Inativar / Excluir. Serve BH3 e Consart ERP.          ║
// ╚════════════════════════════════════════════════════════════╝

import { createSortableTable } from '/public/includes/js/sortableTable.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import { state } from './customerSegments.state.js';
import {
  loadSegments, findSegment,
  handleSearch, handleStatus, handleSort,
  handlePreviousPage, handleNextPage, handlePageSize,
  handleNew, handleEdit, handleToggleActive, handleDelete, handleSave,
} from './customerSegments.actions.js?v=cseg-01';
import { closeSegmentModal, isSegmentModalOpen } from './customerSegments.modal.js';
import { exportSegments } from './customerSegments.export.js';

const $ = (id) => document.getElementById(id);

function debounce(fn, delay) {
  let timer = null;
  return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), delay); };
}

function cacheRefs() {
  state.refs = {
    table: $('segmentsTable'),
    tableBody: $('segmentsTableBody'),
    tableInfo: $('segmentsTableInfo'),
    pageInfo: $('segmentsPageInfo'),
    previous: $('btnPreviousPage'),
    next: $('btnNextPage'),
    search: $('searchSegment'),
    status: $('filterStatus'),
    pageSize: $('segmentsRowsPerPage'),
    newButton: $('btnNewSegment'),
    exportPdf: $('btnExportPdf'),
    exportExcel: $('btnExportExcel'),

    modal: $('segmentModal'),
    modalBackdrop: $('segmentModalBackdrop'),
    modalTitle: $('segmentModalTitle'),
    modalCaption: $('segmentModalCaption'),
    closeModal: $('btnCloseSegmentModal'),
    cancelModal: $('btnCancelSegment'),
    form: $('segmentForm'),
    saveButton: $('btnSaveSegment'),

    inputCode: $('segmentCode'),
    inputName: $('segmentName'),
    inputDescription: $('segmentDescription'),
    inputIsActive: $('segmentIsActive'),
  };
}

function bindEvents() {
  const refs = state.refs;

  refs.newButton?.addEventListener('click', handleNew);
  refs.exportPdf?.addEventListener('click', () => exportSegments('pdf', refs.exportPdf));
  refs.exportExcel?.addEventListener('click', () => exportSegments('xlsx', refs.exportExcel));

  [refs.closeModal, refs.cancelModal, refs.modalBackdrop].forEach((el) => el?.addEventListener('click', closeSegmentModal));
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !isSegmentModalOpen()) return;
    if (document.querySelector('.center-modal-layer:not(.is-leaving)')) return;
    closeSegmentModal();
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
    onDoubleClick: (tr) => handleEdit(findSegment(tr.dataset.id)),
    getItems: (tr) => {
      const row = findSegment(tr.dataset.id);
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
  await loadSegments();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}
