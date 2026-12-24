// ╔════════════════════════════════════════════════════════════╗
// ║ customerStatusTypes.init.js — Status de Clientes             ║
// ║ Padrão Consart: colunas ordenáveis (sortableTable), duplo    ║
// ║ clique edita, botão direito (rowContextMenu) com Editar /    ║
// ║ Ativar-Inativar / Excluir. Serve BH3 e Consart ERP.          ║
// ╚════════════════════════════════════════════════════════════╝

import { createSortableTable } from '/public/includes/js/sortableTable.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import { state } from './customerStatusTypes.state.js';
import {
  loadTypes, findType,
  handleSearch, handleStatus, handleSort,
  handlePreviousPage, handleNextPage, handlePageSize,
  handleNew, handleEdit, handleToggleActive, handleDelete, handleSave,
} from './customerStatusTypes.actions.js?v=cst-01';
import { closeTypeModal, isTypeModalOpen } from './customerStatusTypes.modal.js';
import { renderPreview, syncColorFromPicker, syncColorFromText } from './customerStatusTypes.form.js';
import { exportTypes } from './customerStatusTypes.export.js';

const $ = (id) => document.getElementById(id);

function debounce(fn, delay) {
  let timer = null;
  return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), delay); };
}

function cacheRefs() {
  state.refs = {
    table: $('typesTable'),
    tableBody: $('typesTableBody'),
    tableInfo: $('typesTableInfo'),
    pageInfo: $('typesPageInfo'),
    previous: $('btnPreviousPage'),
    next: $('btnNextPage'),
    search: $('searchType'),
    status: $('filterStatus'),
    pageSize: $('typesRowsPerPage'),
    newButton: $('btnNewType'),
    exportPdf: $('btnExportPdf'),
    exportExcel: $('btnExportExcel'),

    modal: $('typeModal'),
    modalBackdrop: $('typeModalBackdrop'),
    modalTitle: $('typeModalTitle'),
    modalCaption: $('typeModalCaption'),
    closeModal: $('btnCloseTypeModal'),
    cancelModal: $('btnCancelType'),
    form: $('typeForm'),
    saveButton: $('btnSaveType'),

    inputName: $('typeName'),
    inputCode: $('typeCode'),
    inputColor: $('typeColor'),
    inputColorPicker: $('typeColorPicker'),
    inputOrder: $('typeOrder'),
    inputIsActive: $('typeIsActive'),
    colorPreview: $('typeColorPreview'),
  };
}

function bindEvents() {
  const refs = state.refs;

  refs.newButton?.addEventListener('click', handleNew);
  refs.exportPdf?.addEventListener('click', () => exportTypes('pdf', refs.exportPdf));
  refs.exportExcel?.addEventListener('click', () => exportTypes('xlsx', refs.exportExcel));

  [refs.closeModal, refs.cancelModal, refs.modalBackdrop].forEach((el) => el?.addEventListener('click', closeTypeModal));
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !isTypeModalOpen()) return;
    if (document.querySelector('.center-modal-layer:not(.is-leaving)')) return;
    closeTypeModal();
  });

  refs.form?.addEventListener('submit', handleSave);
  refs.inputColor?.addEventListener('input', syncColorFromText);
  refs.inputColorPicker?.addEventListener('input', syncColorFromPicker);
  refs.inputName?.addEventListener('input', renderPreview);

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
    onDoubleClick: (tr) => handleEdit(findType(tr.dataset.id)),
    getItems: (tr) => {
      const row = findType(tr.dataset.id);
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
  await loadTypes();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}
