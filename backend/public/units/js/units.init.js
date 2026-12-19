// ╔════════════════════════════════════════════════════════════╗
// ║ units.init.js — Inicialização do módulo Unidades              ║
// ║ Padrão das telas novas: colunas ordenáveis (sortableTable),   ║
// ║ duplo clique edita, botão direito (rowContextMenu) com        ║
// ║ Editar / Ativar-Inativar / Excluir.                           ║
// ╚════════════════════════════════════════════════════════════╝

import { createSortableTable } from '/public/includes/js/sortableTable.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import { UNITS_CONFIG } from './units.config.js';
import { state } from './units.state.js';
import {
  loadUnits,
  findUnit,
  handleSearch,
  handleStatus,
  handleSort,
  handlePreviousPage,
  handleNextPage,
  handlePageSize,
  handleNew,
  handleEdit,
  handleToggleActive,
  handleDelete,
  handleSave,
} from './units.actions.js?v=unt-03';
import { closeUnitModal, isUnitModalOpen } from './units.modal.js?v=unt-03';
import { exportUnits } from './units.export.js?v=unt-03';

const $ = (id) => document.getElementById(id);

function debounce(fn, delay) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

function cacheRefs() {
  state.refs = {
    table: $('unitsTable'),
    tableBody: $('unitsTableBody'),
    tableInfo: $('unitsTableInfo'),
    pageInfo: $('unitsPageInfo'),
    previous: $('btnPreviousPage'),
    next: $('btnNextPage'),

    search: $('searchUnit'),
    status: $('filterStatus'),
    pageSize: $('unitsRowsPerPage'),

    reload: $('btnReload'),
    newButton: $('btnNewUnit'),
    exportPdf: $('btnExportPdf'),
    exportExcel: $('btnExportExcel'),

    modal: $('unitModal'),
    modalBackdrop: $('unitModalBackdrop'),
    modalTitle: $('unitModalTitle'),
    modalCaption: $('unitModalCaption'),
    closeModal: $('btnCloseUnitModal'),
    cancelModal: $('btnCancelUnit'),

    form: $('unitForm'),
    saveButton: $('btnSaveUnit'),

    inputId: $('unitId'),
    inputUnit: $('unit'),
    inputDescription: $('description'),
    inputFator: $('fator'),
    inputIsActive: $('is_active'),
  };
}

function bindEvents() {
  const refs = state.refs;

  refs.newButton?.addEventListener('click', handleNew);
  refs.reload?.addEventListener('click', loadUnits);
  refs.exportPdf?.addEventListener('click', () => exportUnits('pdf', refs.exportPdf));
  refs.exportExcel?.addEventListener('click', () => exportUnits('xlsx', refs.exportExcel));

  [refs.closeModal, refs.cancelModal, refs.modalBackdrop].forEach((el) => el?.addEventListener('click', closeUnitModal));
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !isUnitModalOpen()) return;
    if (document.querySelector('.center-modal-layer:not(.is-leaving)')) return;
    closeUnitModal();
  });

  refs.form?.addEventListener('submit', handleSave);

  refs.search?.addEventListener(
    'input',
    debounce((event) => handleSearch(event.target.value), UNITS_CONFIG.searchDebounceMs)
  );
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
    onDoubleClick: (tr) => handleEdit(findUnit(tr.dataset.id)),
    getItems: (tr) => {
      const row = findUnit(tr.dataset.id);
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

function initializeDefaults() {
  state.pageSize = Number(state.refs.pageSize?.value) || UNITS_CONFIG.defaultPageSize;
  state.status = state.refs.status?.value ?? 'true';
}

async function init() {
  cacheRefs();
  initializeDefaults();
  bindEvents();
  await loadUnits();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}
