// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: fiscalClassification.init.js                                 ║
// ║ MODULE: Fiscal Classification — Bootstrap                          ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { createSortableTable } from '/public/includes/js/sortableTable.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import {
  applyFilters,
  copyClassification,
  editClassification,
  findClassification,
  toggleClassificationActive,
  goToNextPage,
  goToPreviousPage,
  loadClassifications,
  newClassification,
  saveClassification,
  setPageSize,
  setSort,
  toggleEditingActive,
} from './fiscalClassification.actions.js';
import {
  applyRates2026,
  bindDecimalInputs,
  getClassificationForm,
} from './fiscalClassification.form.js';
import { exportClassifications } from './fiscalClassification.export.js';
import { configureModal } from './fiscalClassification.modal.js';
import { loadFiscalProfiles } from './fiscalClassification.profiles.js';
import { state } from './fiscalClassification.state.js';
import { $ } from './fiscalClassification.utils.js';

function bindEvents() {
  $('#btnNovo')?.addEventListener('click', newClassification);
  $('#btnExportPdf')?.addEventListener('click', (event) => exportClassifications('pdf', event.currentTarget));
  $('#btnExportExcel')?.addEventListener('click', (event) => exportClassifications('xlsx', event.currentTarget));
  $('#btnPrev')?.addEventListener('click', goToPreviousPage);
  $('#btnNext')?.addEventListener('click', goToNextPage);
  $('#pageSize')?.addEventListener('change', (event) => setPageSize(event.target.value));
  $('#btnAplicar2026')?.addEventListener('click', applyRates2026);
  $('#btnToggleActive')?.addEventListener('click', toggleEditingActive);
  getClassificationForm()?.addEventListener('submit', saveClassification);

  ['#busca', '#buscaNcm', '#buscaCest'].forEach((selector) => {
    let timer = null;
    $(selector)?.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(applyFilters, 300); });
  });
  bindRowContextMenu($('#bodyTable'), {
    onDoubleClick: (tr) => { const row = findClassification(tr.dataset.id); if (row) editClassification(row); },
    getItems: (tr) => {
      const row = findClassification(tr.dataset.id);
      if (!row) return [];
      const inactive = row.is_active === false;
      return [
        { label: 'Editar', icon: 'edit', onSelect: () => editClassification(row) },
        { label: 'Duplicar', icon: 'copy', onSelect: () => copyClassification(row) },
        { label: inactive ? 'Reativar' : 'Desativar', icon: inactive ? 'play' : 'pause', onSelect: () => toggleClassificationActive(row) },
      ];
    },
  });

  ['#filtroPerfil', '#filtroAtivo'].forEach((selector) => {
    $(selector)?.addEventListener('change', applyFilters);
  });
}

async function bootFiscalClassification() {
  try {
    configureModal();
    bindDecimalInputs();
    bindEvents();

    createSortableTable({
      table: '#classificationTable',
      defaultColumn: state.sortColumn,
      defaultDirection: state.sortDirection,
      allowedColumns: [
        'fiscal_classification_id', 'classification_name', 'ncm_code', 'cest_code',
        'ibscbs_cst', 'profile_name', 'is_active',
      ],
      onSort: setSort,
    });

    await loadFiscalProfiles();
    await loadClassifications();
  } catch (error) {
    console.error('[fiscalClassification] Falha na inicialização:', error);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootFiscalClassification, { once: true });
} else {
  bootFiscalClassification();
}
