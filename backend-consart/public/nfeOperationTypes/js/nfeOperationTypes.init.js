// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: nfeOperationTypes.init.js                                      ║
// ║ MODULE: Operações Fiscais da NF-e — Bootstrap / ações                ║
// ║ Lista carregada uma vez; filtros, ordenação e paginação na tela.     ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { showCenterModal } from '/public/includes/js/centerAlertModal.js';
import { Modal } from '/public/includes/js/modal.js';
import { createSortableTable } from '/public/includes/js/sortableTable.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import * as api from './nfeOperationTypes.api.js';
import { renderFooter, renderMessage, renderTable } from './nfeOperationTypes.render.js';

const MODAL_ID = 'opModal';
const $ = (selector) => document.querySelector(selector);

const state = {
  allRows: [],
  filteredRows: [],
  filters: { query: '', receivable: 'all', stock: 'all', active: 'true' },
  sortColumn: 'name',
  sortDirection: 'asc',
  page: 1,
  pageSize: 50,
  editingRow: null,
};

/* ── avisos (centerAlertModal) ───────────────────────────────────────── */

function notify(message, type = 'success') {
  const variant = ['error', 'warning', 'info'].includes(type) ? type : 'success';
  showCenterModal({
    variant,
    title: variant === 'error' ? 'Erro' : (variant === 'warning' ? 'Atenção' : 'Operações Fiscais'),
    message: String(message ?? ''),
    timeoutMs: variant === 'success' ? 2500 : undefined,
  });
}

async function confirmCenter(message, { title = 'Confirmar', confirmLabel = 'Confirmar' } = {}) {
  const button = await showCenterModal({
    variant: 'warning',
    title,
    message: String(message ?? ''),
    timeoutMs: null,
    buttons: [{ label: 'Cancelar', variant: 'cancel' }, { label: confirmLabel, variant: 'confirm' }],
  });
  return String(button?.variant || '').toLowerCase() === 'confirm';
}

/* ── filtros / ordenação / paginação ─────────────────────────────────── */

const normalize = (value) => String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function syncFiltersFromDom() {
  state.filters.query = ($('#opSearch')?.value || '').trim();
  state.filters.receivable = $('#opFilterReceivable')?.value || 'all';
  state.filters.stock = $('#opFilterStock')?.value || 'all';
  state.filters.active = $('#opFilterActive')?.value || 'all';
  state.page = 1;
}

function resetFiltersDom() {
  if ($('#opSearch')) $('#opSearch').value = '';
  if ($('#opFilterReceivable')) $('#opFilterReceivable').value = 'all';
  if ($('#opFilterStock')) $('#opFilterStock').value = 'all';
  if ($('#opFilterActive')) $('#opFilterActive').value = 'true';
}

function matches(row) {
  const { query, receivable, stock, active } = state.filters;
  if (active !== 'all' && String(row.active !== false) !== active) return false;
  if (receivable !== 'all' && String(Boolean(row.generates_receivable)) !== receivable) return false;
  if (stock !== 'all' && String(Boolean(row.moves_stock)) !== stock) return false;
  if (query) {
    const haystack = normalize([
      row.operation_type_id, row.code, row.name, row.nature_operation, row.cfop_internal, row.cfop_interstate,
    ].join(' '));
    if (!normalize(query).split(/\s+/).every((term) => haystack.includes(term))) return false;
  }
  return true;
}

function sortValue(row, column) {
  switch (column) {
    case 'operation_type_id': return Number(row.operation_type_id) || 0;
    case 'active': return row.active === false ? 1 : 0;
    case 'generates_receivable':
    case 'moves_stock': return row[column] ? 0 : 1;
    default: return normalize(row[column]);
  }
}

function applyFiltersAndSort() {
  const factor = state.sortDirection === 'desc' ? -1 : 1;
  const column = state.sortColumn;
  state.filteredRows = state.allRows.filter(matches).sort((a, b) => {
    const va = sortValue(a, column);
    const vb = sortValue(b, column);
    if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * factor;
    if (!va && vb) return 1; // vazios sempre no fim
    if (va && !vb) return -1;
    return String(va).localeCompare(String(vb), 'pt-BR', { numeric: true }) * factor;
  });
  const totalPages = Math.max(1, Math.ceil(state.filteredRows.length / state.pageSize));
  state.page = Math.min(Math.max(state.page, 1), totalPages);
}

function refreshView() {
  applyFiltersAndSort();
  const start = (state.page - 1) * state.pageSize;
  renderTable(state.filteredRows.slice(start, start + state.pageSize), {
    hasAny: state.allRows.length > 0,
    onAction: handleRowAction,
  });
  renderFooter(state);
}

async function loadOperations() {
  renderMessage('Carregando operações...');
  try {
    state.allRows = await api.listAll();
    refreshView();
  } catch (error) {
    console.error('[nfeOperationTypes] Erro ao carregar', error);
    state.allRows = [];
    state.filteredRows = [];
    renderMessage(`Erro ao carregar operações fiscais: ${error.message || ''}`);
    renderFooter(state);
  }
}

function applyFilters() {
  syncFiltersFromDom();
  refreshView();
}

/* ── formulário ──────────────────────────────────────────────────────── */

function fillForm(row, { copy = false } = {}) {
  const data = row || {};
  $('#opId').value = copy ? '' : (data.operation_type_id || '');
  $('#opCode').value = copy ? '' : (data.code || '');
  $('#opName').value = copy && data.name ? `${data.name} (cópia)` : (data.name || '');
  $('#opNature').value = data.nature_operation || '';
  $('#opCfopInternal').value = data.cfop_internal || '';
  $('#opCfopInterstate').value = data.cfop_interstate || '';
  $('#opReceivable').value = String(Boolean(data.generates_receivable));
  $('#opStock').value = String(row ? data.moves_stock !== false : true);
  $('#opEnabled').value = String(copy || !row ? true : data.active !== false);

  const editing = Boolean(row && !copy);
  $('#opTitle').textContent = editing ? `Editar operação ${data.code || ''}`.trim() : 'Nova operação';

  const toggle = $('#btnToggleActive');
  if (toggle) {
    toggle.style.display = editing ? '' : 'none';
    const active = data.active !== false;
    toggle.textContent = active ? '⏸ Desativar' : '▶ Reativar';
    toggle.className = `btn ${active ? 'btn-danger' : 'btn-new'} btn-sm btn-position-left`;
  }
}

function readForm() {
  const text = (id) => ($(id)?.value || '').trim();
  return {
    id: Number(text('#opId')) || null,
    payload: {
      code: text('#opCode').toUpperCase(),
      name: text('#opName'),
      nature_operation: text('#opNature'),
      cfop_internal: text('#opCfopInternal') || null,
      cfop_interstate: text('#opCfopInterstate') || null,
      generates_receivable: $('#opReceivable')?.value === 'true',
      moves_stock: $('#opStock')?.value === 'true',
      active: $('#opEnabled')?.value === 'true',
    },
  };
}

function validate(payload) {
  if (!payload.code) return { field: 'opCode', message: 'Informe o código da operação.' };
  if (!payload.name) return { field: 'opName', message: 'Informe o nome da operação.' };
  if (!payload.nature_operation) return { field: 'opNature', message: 'Informe a natureza da operação.' };
  if (payload.cfop_internal && !/^\d{4}$/.test(payload.cfop_internal)) return { field: 'opCfopInternal', message: 'CFOP interno deve ter 4 dígitos.' };
  if (payload.cfop_interstate && !/^\d{4}$/.test(payload.cfop_interstate)) return { field: 'opCfopInterstate', message: 'CFOP interestadual deve ter 4 dígitos.' };
  return null;
}

function openForm(row, options) {
  state.editingRow = row && !options?.copy ? row : null;
  fillForm(row, options);
  Modal.open(MODAL_ID, { focusSelector: row && !options?.copy ? '#opName' : '#opCode' });
}

let saving = false;
async function saveOperation(event) {
  event?.preventDefault();
  if (saving) return;
  const { id, payload } = readForm();
  const error = validate(payload);
  if (error) {
    notify(error.message, 'warning');
    $(`#${error.field}`)?.focus();
    return;
  }

  const button = $('#btnSalvar');
  saving = true;
  if (button) button.disabled = true;
  try {
    if (id) await api.update(id, payload);
    else await api.create(payload);
    Modal.close(MODAL_ID);
    await loadOperations();
    notify(id ? 'Operação fiscal atualizada.' : 'Operação fiscal cadastrada.');
  } catch (err) {
    notify(`Erro ao salvar operação fiscal: ${err.message}`, 'error');
  } finally {
    saving = false;
    if (button) button.disabled = false;
  }
}

/* ── ações da linha ──────────────────────────────────────────────────── */

const label = (row) => `${row.code} — ${row.name}`;

async function toggleActive(row, { fromModal = false } = {}) {
  const activate = row.active === false;
  const verb = activate ? 'Reativar' : 'Desativar';
  const ok = await confirmCenter(
    `${verb} a operação ${label(row)}?` + (activate ? '' : ' Ela deixa de aparecer para novos orçamentos e notas.'),
    { title: `${verb} operação`, confirmLabel: verb },
  );
  if (!ok) return;
  try {
    await api.setActive(row.operation_type_id, activate);
    if (fromModal) Modal.close(MODAL_ID);
    await loadOperations();
    notify(`Operação ${activate ? 'reativada' : 'desativada'} com sucesso.`);
  } catch (error) {
    notify(`Erro ao ${verb.toLowerCase()} operação: ${error.message}`, 'error');
  }
}

async function deleteOperation(row) {
  const ok = await confirmCenter(
    `Excluir permanentemente a operação ${label(row)}? Se ela já estiver em uso, desative em vez de excluir.`,
    { title: 'Excluir operação', confirmLabel: 'Excluir' },
  );
  if (!ok) return;
  try {
    await api.remove(row.operation_type_id);
    await loadOperations();
    notify('Operação fiscal excluída.');
  } catch (error) {
    notify(error.message, 'error');
  }
}

function handleRowAction(action, row) {
  if (action === 'copy') openForm(row, { copy: true });
  else if (action === 'toggle') toggleActive(row);
  else if (action === 'delete') deleteOperation(row);
  else openForm(row);
}

/* ── exportação ──────────────────────────────────────────────────────── */

const FILTER_LABELS = { all: 'Todos', true: 'Sim', false: 'Não' };
const STATUS_LABELS = { all: 'Todas', true: 'Ativas', false: 'Inativas' };

async function exportOperations(format, button) {
  const text = button?.querySelector('span');
  const original = text?.textContent;
  if (button) button.disabled = true;
  if (text) text.textContent = 'Gerando...';
  try {
    const { query, receivable, stock, active } = state.filters;
    const blob = await api.exportReport(
      format,
      state.filteredRows.map((row) => row.operation_type_id),
      {
        query,
        receivable: FILTER_LABELS[receivable],
        stock: FILTER_LABELS[stock],
        status: STATUS_LABELS[active],
      },
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `operacoes-fiscais-${new Date().toISOString().slice(0, 10)}.${format}`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  } catch (error) {
    notify(`Não foi possível gerar o relatório: ${error.message}`, 'error');
  } finally {
    if (button) button.disabled = false;
    if (text) text.textContent = original;
  }
}

/* ── boot ────────────────────────────────────────────────────────────── */

function bindEvents() {
  $('#btnNovo')?.addEventListener('click', () => openForm(null));
  $('#btnExportPdf')?.addEventListener('click', (event) => exportOperations('pdf', event.currentTarget));
  $('#btnExportExcel')?.addEventListener('click', (event) => exportOperations('xlsx', event.currentTarget));
  let searchTimer = null;
  $('#opSearch')?.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(applyFilters, 350);
  });
  // Botão direito / duplo clique (antes 1 clique em qualquer ponto da linha abria o modal)
  const rowOf = (tr) => state.allRows.find((r) => String(r.operation_type_id) === tr.dataset.id);
  bindRowContextMenu($('#opBody'), {
    rowSelector: 'tr[data-id]',
    onDoubleClick: (tr) => { const row = rowOf(tr); if (row) handleRowAction('edit', row); },
    getItems: (tr) => {
      const row = rowOf(tr);
      if (!row) return [];
      const active = row.active !== false;
      return [
        { label: 'Editar', icon: 'edit', onSelect: () => handleRowAction('edit', row) },
        { label: 'Duplicar', icon: 'copy', onSelect: () => handleRowAction('copy', row) },
        { label: active ? 'Inativar' : 'Reativar', icon: active ? 'pause' : 'play', onSelect: () => handleRowAction('toggle', row) },
        { label: 'Excluir', icon: 'delete', danger: true, onSelect: () => handleRowAction('delete', row) },
      ];
    },
  });
  $('#btnLimparFiltros')?.addEventListener('click', () => { resetFiltersDom(); applyFilters(); });
  $('#btnPrev')?.addEventListener('click', () => { state.page -= 1; refreshView(); });
  $('#btnNext')?.addEventListener('click', () => { state.page += 1; refreshView(); });
  $('#pageSize')?.addEventListener('change', (event) => {
    state.pageSize = Number(event.target.value) || 50;
    state.page = 1;
    refreshView();
  });
  $('#btnToggleActive')?.addEventListener('click', () => {
    if (state.editingRow) toggleActive(state.editingRow, { fromModal: true });
  });
  $('#opForm')?.addEventListener('submit', saveOperation);
  $('#opSearch')?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); applyFilters(); }
  });
  ['#opFilterReceivable', '#opFilterStock', '#opFilterActive'].forEach((selector) => {
    $(selector)?.addEventListener('change', applyFilters);
  });
  ['#opCfopInternal', '#opCfopInterstate'].forEach((selector) => {
    $(selector)?.addEventListener('input', (event) => {
      event.target.value = event.target.value.replace(/\D/g, '').slice(0, 4);
    });
  });
}

async function boot() {
  try {
    Modal.setup();
    bindEvents();
    createSortableTable({
      table: '#opTable',
      defaultColumn: state.sortColumn,
      defaultDirection: state.sortDirection,
      allowedColumns: [
        'operation_type_id', 'code', 'name', 'cfop_internal', 'cfop_interstate',
        'generates_receivable', 'moves_stock', 'active',
      ],
      onSort: ({ column, direction }) => {
        state.sortColumn = column;
        state.sortDirection = direction;
        state.page = 1;
        refreshView();
      },
    });
    await loadOperations();
  } catch (error) {
    console.error('[nfeOperationTypes] Falha na inicialização:', error);
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
else boot();
