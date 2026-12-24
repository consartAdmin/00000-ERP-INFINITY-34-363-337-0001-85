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

// Ordenação feita no servidor: vale para todas as páginas
state.sortColumn = '';
state.sortDirection = 'asc';

function filters() {
  return {
    fromDate: $('#arrFromDate').value,
    toDate: $('#arrToDate').value,
    receivableStatus: $('#arrStatus').value,
    search: $('#arrSearch').value.trim(),
    onlyDivergences: $('#arrOnlyDivergences').checked,
    page: state.page,
    pageSize: state.pageSize,
    orderBy: state.sortColumn,
    orderDirection: state.sortColumn ? state.sortDirection : '',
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
    renderRows(sales.items || []);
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
  onSort: ({ column, direction }) => {
    state.sortColumn = column;
    state.sortDirection = direction;
    state.page = 1;
    return load();
  },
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
