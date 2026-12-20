// Payment Methods — module initialization

'use strict';

import {
  changePageSize,
  createPaymentMethod,
  getPaymentMethodsElements,
  handleFilterInput,
  handleStructuredFilter,
  getRowMenuItems,
  handleSort,
  loadPaymentMethods,
  openRowForEdit,
  resetPaymentMethodsFilters,
  showNextPage,
  showPreviousPage,
  submitPaymentMethod,
} from './paymentMethods.actions.js';
import { getPaymentMethodsForm } from './paymentMethods.form.js';
import { setupPaymentMethodsModal } from './paymentMethods.modal.js';
import { createSortableTable } from '/public/includes/js/sortableTable.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';

let initialized = false;

export function initPaymentMethods() {
  if (initialized) return;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initialize, { once: true });
  } else {
    initialize();
  }
}

function initialize() {
  if (initialized) return;
  if (!setupPaymentMethodsModal()) {
    console.error('[paymentMethods] Modal ou formulário não encontrado.');
    return;
  }

  const elements = getPaymentMethodsElements();
  const form = getPaymentMethodsForm();

  if (!elements.tbody || !form) {
    console.error('[paymentMethods] Estrutura HTML obrigatória não encontrada.');
    return;
  }

  initialized = true;
  elements.searchForm?.addEventListener('submit', event => event.preventDefault());
  elements.newButton?.addEventListener('click', createPaymentMethod);
  elements.filter?.addEventListener('input', handleFilterInput);
  const structuredFilters = [
    [elements.typeFilter, 'type'],
    [elements.installmentsFilter, 'installments'],
    [elements.statusFilter, 'status'],
    [elements.tpagFilter, 'tpag'],
  ];
  structuredFilters.forEach(([element, name]) => {
    if (!element) return;
    element.dataset.filter = name;
    element.addEventListener('change', handleStructuredFilter);
  });
  elements.clearFiltersButton?.addEventListener('click', resetPaymentMethodsFilters);
  bindRowContextMenu(elements.tbody, {
    rowSelector: 'tr[data-id]',
    onDoubleClick: openRowForEdit,
    getItems: getRowMenuItems,
  });
  if (elements.table) {
    createSortableTable({ table: elements.table, defaultColumn: 'name', defaultDirection: 'asc', onSort: handleSort });
  }
  elements.previousButton?.addEventListener('click', showPreviousPage);
  elements.nextButton?.addEventListener('click', showNextPage);
  elements.pageSize?.addEventListener('change', changePageSize);
  form.addEventListener('submit', submitPaymentMethod);

  loadPaymentMethods();
}

// HTML entry point:
// <script type="module" src="./paymentMethods.init.js"></script>
initPaymentMethods();
