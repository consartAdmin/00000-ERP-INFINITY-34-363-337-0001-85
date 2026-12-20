import { state } from './accountsReceivableReports.state.js';

import {
  fetchSummary,
  fetchSales,
  exportUrl,
} from './accountsReceivableReports.api.js';

import {
  renderSummary,
  renderRows,
  renderPagination,
  showMessage,
} from './accountsReceivableReports.render.js';

import { createSortableTable } from '/public/includes/js/sortableTable.js';

const $ = (selector) => document.querySelector(selector);

// Ordenação da página atual (o servidor pagina)
state.items = [];
state.sortColumn = '';
state.sortDirection = 'asc';
const NUM_COLS = new Set(['sale_total', 'receivable_value', 'received_value', 'balance', 'difference']);
function sortedItems() {
  const { sortColumn: col, sortDirection: dir } = state;
  if (!col) return state.items;
  const f = dir === 'desc' ? -1 : 1;
  return [...state.items].sort((a, b) => (NUM_COLS.has(col)
    ? Number(a[col] || 0) - Number(b[col] || 0)
    : String(a[col] ?? '').localeCompare(String(b[col] ?? ''), 'pt-BR', { numeric: true })) * f);
}

function filters() {
  return {
    fromDate: $('#arrFromDate').value,
    toDate: $('#arrToDate').value,
    receivableStatus: $('#arrStatus').value,
    search: $('#arrSearch').value.trim(),
    onlyDivergences: $('#arrOnlyDivergences').checked,
    page: state.page,
    pageSize: state.pageSize,
  };
}

async function load() {
  state.loading = true;
  showMessage('');
  renderPagination(state);

  try {
    const current = filters();

    const [summary, sales] = await Promise.all([
      fetchSummary(current),
      fetchSales(current),
    ]);

    state.total = Number(sales.total || 0);
    state.totalPages = Number(sales.totalPages || 1);
    state.page = Number(sales.page || 1);

    renderSummary(summary.data);
    state.items = sales.items || [];
    renderRows(sortedItems());
  } catch (error) {
    renderRows([]);
    showMessage(error.message);
  } finally {
    state.loading = false;
    renderPagination(state);
  }
}

// Sem botão Aplicar: recarrega ao digitar (350 ms) ou trocar qualquer filtro
const reload = () => { state.page = 1; load(); };
let searchTimer = null;
$('#arrSearch').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(reload, 350); });
['#arrStatus', '#arrOnlyDivergences'].forEach((sel) => $(sel).addEventListener('change', reload));
$('#arrSaleDateRange')?.addEventListener('range-change', (event) => {
  const value = event.detail || $('#arrSaleDateRange').value || {};
  $('#arrFromDate').value = value.startDate || '';
  $('#arrToDate').value = value.endDate || '';
  reload();
});

createSortableTable({
  table: $('#arrTable'),
  onSort: ({ column, direction }) => { state.sortColumn = column; state.sortDirection = direction; renderRows(sortedItems()); },
});

$('#arrClear').addEventListener('click', () => {
  $('#arrFromDate').value = '';
  $('#arrToDate').value = '';
  $('#arrStatus').value = '';
  $('#arrSearch').value = '';
  $('#arrOnlyDivergences').checked = false;

  const dateRange = $('#arrSaleDateRange');

  if (typeof dateRange?.clear === 'function') {
    dateRange.clear();
  } else {
    dateRange?.setAttribute('value-start', '');
    dateRange?.setAttribute('value-end', '');
  }

  state.page = 1;
  load();
});

$('#arrSearch').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    clearTimeout(searchTimer);
    reload();
  }
});

$('#btnPreviousPage').addEventListener('click', () => {
  if (state.page > 1) {
    state.page -= 1;
    load();
  }
});

$('#btnNextPage').addEventListener('click', () => {
  if (state.page < state.totalPages) {
    state.page += 1;
    load();
  }
});

$('#apRowsPerPage').addEventListener('change', (event) => {
  state.pageSize = Number(event.target.value);
  state.page = 1;
  load();
});

$('#arrExport').addEventListener('click', () => {
  const current = filters();
  delete current.page;
  delete current.pageSize;
  window.location.href = exportUrl(current);
});

load();
