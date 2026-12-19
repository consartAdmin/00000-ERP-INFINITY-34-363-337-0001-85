// grades.init.js — Cadastro de Grades (padrão Consart)
import { createSortableTable } from '/public/includes/js/sortableTable.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import {
  findGrade, handleDelete, handleNextPage, handlePageSize, handlePreviousPage,
  handleSave, handleSearch, handleSort, handleStatus, handleToggleActive, loadGrades,
} from './grades.actions.js?v=grd-03';
import { exportGrades } from './grades.export.js';
import { closeModal, isModalOpen, openCreateModal, openEditModal } from './grades.modal.js';
import { elements, state } from './grades.state.js';

const IDS = ['gradesTable', 'listaGrades', 'apTableInfo', 'infoPagina', 'pagAnterior', 'pagProxima',
  'apRowsPerPage', 'inputBusca', 'selectStatus', 'btnNovaGrade', 'btnExportPdf', 'btnExportExcel',
  'gradeModal', 'gradeModalBackdrop', 'modalTitulo', 'modalCaption', 'btnFecharModal', 'btnCancelar',
  'btnSalvar', 'formGrade', 'inputGrade', 'inputDescricao', 'inputAtivo', 'ativoField'];

const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

function init() {
  IDS.forEach((id) => { elements[id] = document.getElementById(id); });
  state.status = elements.selectStatus.value;

  elements.btnNovaGrade.addEventListener('click', openCreateModal);
  elements.btnExportPdf?.addEventListener('click', () => exportGrades('pdf', elements.btnExportPdf));
  elements.btnExportExcel?.addEventListener('click', () => exportGrades('xlsx', elements.btnExportExcel));
  [elements.btnFecharModal, elements.btnCancelar, elements.gradeModalBackdrop].forEach((el) => el?.addEventListener('click', closeModal));
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !isModalOpen()) return;
    if (document.querySelector('.center-modal-layer:not(.is-leaving)')) return;
    closeModal();
  });
  elements.formGrade.addEventListener('submit', handleSave);
  elements.inputBusca.addEventListener('input', debounce((e) => handleSearch(e.target.value), 250));
  elements.selectStatus.addEventListener('change', (e) => handleStatus(e.target.value));
  elements.pagAnterior.addEventListener('click', handlePreviousPage);
  elements.pagProxima.addEventListener('click', handleNextPage);
  elements.apRowsPerPage.addEventListener('change', (e) => handlePageSize(e.target.value));

  createSortableTable({
    table: elements.gradesTable, defaultColumn: state.orderBy, defaultDirection: state.orderDir,
    onSort: ({ column, direction }) => handleSort(column, direction),
  });

  bindRowContextMenu(elements.listaGrades, {
    onDoubleClick: (tr) => openEditModal(findGrade(tr.dataset.id)),
    getItems: (tr) => {
      const row = findGrade(tr.dataset.id);
      if (!row) return [];
      const inactive = row.is_active === false;
      return [
        { label: 'Editar', icon: 'edit', onSelect: () => openEditModal(row) },
        { label: inactive ? 'Ativar' : 'Inativar', icon: inactive ? 'play' : 'pause', onSelect: () => handleToggleActive(row) },
        { label: 'Excluir', icon: 'delete', danger: true, onSelect: () => handleDelete(row) },
      ];
    },
  });

  loadGrades();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
else init();
