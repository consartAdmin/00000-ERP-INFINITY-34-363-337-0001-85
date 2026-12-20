// Payment Methods — user and data actions

'use strict';

import {
  deletePaymentMethod,
  getPaymentMethod,
  listPaymentMethods,
  savePaymentMethod,
  setPaymentMethodActive,
} from './paymentMethods.api.js';
import { SELECTORS } from './paymentMethods.config.js';
import { readPaymentMethodsForm } from './paymentMethods.form.js';
import { closePaymentMethodsModal, openPaymentMethodsModal } from './paymentMethods.modal.js';
import { renderPaymentMethods, renderTableMessage } from './paymentMethods.render.js';
import {
  paymentMethodsState,
  clearFilters,
  setFilter,
  setFilteredRows,
  setPage,
  setPageSize,
  setQuery,
  setRows,
  setSort,
} from './paymentMethods.state.js';
import { $, escapeHtml, normalizeListResponse, normalizePaymentMethod } from './paymentMethods.utils.js';
import { validatePaymentMethod } from './paymentMethods.validation.js';
import { askConfirm, notify } from '/public/includes/js/listPage.js';

export async function loadPaymentMethods() {
  renderTableMessage('Carregando...');

  try {
    const json = await listPaymentMethods();
    setRows(normalizeListResponse(json));
    populateFilterOptions();
    applyPaymentMethodsFilter();
  } catch (error) {
    console.error('[paymentMethods][list]', error);
    renderTableMessage('Erro ao carregar dados.');
  }
}

export function createPaymentMethod() {
  openPaymentMethodsModal();
}

export async function editPaymentMethod(id) {
  if (!id) return notify('ID inválido para edição.', 'warning');

  try {
    const json = await getPaymentMethod(id);
    openPaymentMethodsModal(normalizePaymentMethod(json?.data || json));
  } catch (error) {
    console.error('[paymentMethods][edit]', error);
    notify(`Falha ao carregar: ${error.message}`, 'error');
  }
}

export async function removePaymentMethod(id) {
  if (!id) return notify('ID inválido para exclusão.', 'warning');
  const ok = await askConfirm('Excluir esta forma de pagamento? Esta ação não pode ser desfeita.', 'Excluir forma de pagamento', 'Excluir');
  if (!ok) return;

  try {
    await deletePaymentMethod(id);
    await loadPaymentMethods();
    notify('Forma de pagamento excluída.', 'success');
  } catch (error) {
    console.error('[paymentMethods][delete]', error);
    notify(`Falha ao excluir: ${error.message}`, 'error');
  }
}

export async function togglePaymentMethod(id, currentActive) {
  if (!id) return notify('ID inválido.', 'warning');

  try {
    await setPaymentMethodActive(id, !currentActive);
    await loadPaymentMethods();
  } catch (error) {
    console.error('[paymentMethods][toggle]', error);
    notify(`Falha ao alterar a situação: ${error.message}`, 'error');
  }
}

export async function submitPaymentMethod(event) {
  event.preventDefault();

  const formData = readPaymentMethodsForm();
  if (!formData) return;

  const validation = validatePaymentMethod(formData.payload);
  if (!validation.valid) {
    notify(validation.errors.join('<br>'), 'warning');
    return;
  }

  try {
    const json = await savePaymentMethod(formData.id, formData.payload);
    closePaymentMethodsModal();
    await loadPaymentMethods();
    window.dispatchEvent(new CustomEvent('paymentMethods:saved', {
      detail: json?.data || json,
    }));
  } catch (error) {
    console.error('[paymentMethods][save]', error);
    notify(`Falha ao salvar: ${error.message}`, 'error');
  }
}

export function applyPaymentMethodsFilter() {
  const query = paymentMethodsState.query.toLocaleLowerCase('pt-BR');
  const filters = paymentMethodsState.filters;
  const rows = paymentMethodsState.rows.filter(raw => {
      const row = normalizePaymentMethod(raw);
      const matchesQuery = !query || [row.name, row.type, row.nfe_tpag]
        .some(value => String(value).toLocaleLowerCase('pt-BR').includes(query));
      const matchesType = !filters.type || String(row.type) === filters.type;
      const matchesInstallments = !filters.installments
        || String(row.installments) === filters.installments;
      const matchesStatus = !filters.status
        || (filters.status === 'active' ? row.active : !row.active);
      const matchesTpag = !filters.tpag || String(row.nfe_tpag) === filters.tpag;

      return matchesQuery && matchesType && matchesInstallments && matchesStatus && matchesTpag;
    });

  setFilteredRows(sortRows(rows));
  setPage(1);
  renderPaymentMethods();
}

function fillSelect(selector, values, emptyLabel) {
  const select = $(selector);
  if (!select) return;
  const currentValue = select.value;
  select.innerHTML = `<option value="">${emptyLabel}</option>`
    + values.map(value => `<option value="${escapeHtml(value)}">${escapeHtml(value)}</option>`).join('');
  select.value = values.map(String).includes(currentValue) ? currentValue : '';
}

export function populateFilterOptions() {
  const rows = paymentMethodsState.rows.map(normalizePaymentMethod);
  const unique = (field, numeric = false) => [...new Set(rows.map(row => row[field]))]
    .filter(value => value !== '' && value !== null && value !== undefined)
    .sort(numeric ? (a, b) => Number(a) - Number(b) : (a, b) => String(a).localeCompare(String(b), 'pt-BR'));

  fillSelect(SELECTORS.typeFilter, unique('type'), 'Todos');
  fillSelect(SELECTORS.installmentsFilter, unique('installments', true), 'Todas');
  fillSelect(SELECTORS.tpagFilter, unique('nfe_tpag', true), 'Todos');
}

export function handleFilterInput(event) {
  setQuery(event.target.value);
  applyPaymentMethodsFilter();
}

export function handleStructuredFilter(event) {
  setFilter(event.target.dataset.filter, event.target.value);
  applyPaymentMethodsFilter();
}

export function resetPaymentMethodsFilters() {
  clearFilters();
  const elements = getPaymentMethodsElements();
  [elements.filter, elements.typeFilter, elements.installmentsFilter,
    elements.tpagFilter].forEach(element => {
    if (element) element.value = '';
  });
  if (elements.statusFilter) elements.statusFilter.value = 'active';
  applyPaymentMethodsFilter();
}

// Botão direito na linha (padrão Consart): Editar / Ativar-Inativar / Excluir
export function getRowMenuItems(tr) {
  const id = tr?.dataset.id;
  if (!id) return [];
  const active = tr.dataset.active === 'true';
  return [
    { label: 'Editar', icon: 'edit', onSelect: () => editPaymentMethod(id) },
    { label: active ? 'Inativar' : 'Ativar', icon: active ? 'pause' : 'play', onSelect: () => togglePaymentMethod(id, active) },
    { label: 'Excluir', icon: 'delete', danger: true, onSelect: () => removePaymentMethod(id) },
  ];
}

export function openRowForEdit(tr) {
  if (tr?.dataset.id) editPaymentMethod(tr.dataset.id);
}

const SORT_VALUE = {
  id: row => Number(row.id) || 0,
  installments: row => Number(row.installments) || 0,
  nfe_tpag: row => Number(row.nfe_tpag) || 0,
  gaps: row => Number(row.gap_one) || 0,
  active: row => (row.active ? 1 : 0),
  updated_at: row => (row.updated_at ? new Date(row.updated_at).getTime() : 0),
};

function sortRows(rows) {
  const { column, direction } = paymentMethodsState.sort;
  const factor = direction === 'desc' ? -1 : 1;
  const pick = SORT_VALUE[column] || (row => String(row[column] ?? ''));
  return [...rows].sort((a, b) => {
    const va = pick(normalizePaymentMethod(a));
    const vb = pick(normalizePaymentMethod(b));
    if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * factor;
    return String(va).localeCompare(String(vb), 'pt-BR', { numeric: true }) * factor;
  });
}

export function handleSort({ column, direction }) {
  setSort(column, direction);
  applyPaymentMethodsFilter();
}

export function showPreviousPage() {
  setPage(paymentMethodsState.page - 1);
  renderPaymentMethods();
}

export function showNextPage() {
  setPage(paymentMethodsState.page + 1);
  renderPaymentMethods();
}

export function changePageSize(event) {
  setPageSize(event.target.value);
  renderPaymentMethods();
}

export function getPaymentMethodsElements() {
  return {
    searchForm: $(SELECTORS.searchForm),
    newButton: $(SELECTORS.newButton),
    filter: $(SELECTORS.filter),
    typeFilter: $(SELECTORS.typeFilter),
    installmentsFilter: $(SELECTORS.installmentsFilter),
    statusFilter: $(SELECTORS.statusFilter),
    tpagFilter: $(SELECTORS.tpagFilter),
    clearFiltersButton: $(SELECTORS.clearFiltersButton),
    tbody: $(SELECTORS.tableBody),
    previousButton: $(SELECTORS.previousButton),
    nextButton: $(SELECTORS.nextButton),
    pageSize: $(SELECTORS.pageSize),
    table: $(SELECTORS.table),
  };
}
