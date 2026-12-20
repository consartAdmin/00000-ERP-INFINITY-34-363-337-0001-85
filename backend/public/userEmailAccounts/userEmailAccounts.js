// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: userEmailAccounts.js                                           ║
// ║ MODULE: E-mails por Usuário — lista + modal no padrão CONSART        ║
// ║ Lista carregada uma vez; filtros, ordenação e paginação na tela.     ║
// ║ API: /api/user-email-accounts (GET/POST/PUT/DELETE)                  ║
// ║      /api/users (rows, user_id) · /api/email/accounts (accounts)     ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { showCenterModal } from '/public/includes/js/centerAlertModal.js';
import { Modal } from '/public/includes/js/modal.js';
import { createSortableTable } from '/public/includes/js/sortableTable.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';

const API_LINKS = '/api/user-email-accounts';
const API_USERS = '/api/users';
const API_EMAIL_ACCOUNTS = '/api/email/accounts';
const MODAL_ID = 'ueModal';
const COLUMNS = 7;
const $ = (selector) => document.querySelector(selector);

const state = {
  allRows: [],
  filteredRows: [],
  users: [],
  accounts: [],
  filters: { query: '', user: 'all', account: 'all', isDefault: 'all', permission: 'all' },
  sortColumn: 'user',
  sortDirection: 'asc',
  page: 1,
  pageSize: 50,
  editingRow: null,
};

/* ── API ─────────────────────────────────────────────────────────────── */

function getAuthToken() {
  const keys = ['token', 'authToken', 'accessToken', 'access_token', 'auth_token', 'jwt'];
  for (const storage of [window.localStorage, window.sessionStorage]) {
    for (const key of keys) {
      const value = storage.getItem(key);
      if (value) return value.replace(/^Bearer\s+/i, '').trim();
    }
  }
  return null;
}

async function apiFetch(url, options = {}) {
  const token = getAuthToken();
  const response = await fetch(url, {
    credentials: 'include',
    ...options,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
  const isJson = (response.headers.get('content-type') || '').includes('application/json');
  let data = null;
  try { data = isJson ? await response.json() : await response.text(); } catch { data = null; }
  if (!response.ok || (data && typeof data === 'object' && data.ok === false)) {
    const message = (data && typeof data === 'object' && (data.message || data.error))
      || (typeof data === 'string' && data) || `Erro HTTP ${response.status}`;
    throw new Error(message);
  }
  return data;
}

function extractRows(payload) {
  if (Array.isArray(payload)) return payload;
  for (const key of ['items', 'rows', 'accounts', 'data']) {
    if (Array.isArray(payload?.[key])) return payload[key];
  }
  return [];
}

// /api/users devolve { rows, total, page, limit } com no máximo 200 por página
async function listAllUsers() {
  const limit = 200;
  let page = 1;
  let all = [];
  for (; page <= 20; page += 1) {
    const data = await apiFetch(`${API_USERS}?page=${page}&limit=${limit}&sort=name`);
    const rows = extractRows(data);
    all = all.concat(rows);
    const total = Number(data?.total) || 0;
    if (!rows.length || all.length >= total) break;
  }
  return all;
}

const api = {
  listLinks: async () => extractRows(await apiFetch(`${API_LINKS}?page=1&pageSize=1000`)),
  listUsers: listAllUsers,
  listAccounts: async () => extractRows(await apiFetch(`${API_EMAIL_ACCOUNTS}?onlyActive=false&limit=1000`)),
  create: (payload) => apiFetch(API_LINKS, { method: 'POST', body: JSON.stringify(payload) }),
  update: (id, payload) => apiFetch(`${API_LINKS}/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  remove: (id) => apiFetch(`${API_LINKS}/${id}`, { method: 'DELETE' }),
};

/* ── helpers ─────────────────────────────────────────────────────────── */

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function toBool(value, fallback = false) {
  if (value === true || value === 'true' || value === 1 || value === '1' || value === 't') return true;
  if (value === false || value === 'false' || value === 0 || value === '0' || value === 'f') return false;
  return fallback;
}

const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const normalize = (value) => String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const userId = (user) => user?.user_id ?? user?.id ?? null;

function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function notify(message, type = 'success') {
  const variant = ['error', 'warning', 'info'].includes(type) ? type : 'success';
  showCenterModal({
    variant,
    title: variant === 'error' ? 'Erro' : (variant === 'warning' ? 'Atenção' : 'E-mails por Usuário'),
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

const userLabel = (row) => row.user_name || `Usuário ${row.user_id ?? ''}`;
const accountLabel = (row) => row.email_account_label || row.email_account_address || `Conta ${row.email_account_id ?? ''}`;

/* ── filtros / ordenação / paginação ─────────────────────────────────── */

function syncFiltersFromDom() {
  state.filters.query = ($('#ueSearch')?.value || '').trim();
  state.filters.user = $('#ueFilterUser')?.value || 'all';
  state.filters.account = $('#ueFilterAccount')?.value || 'all';
  state.filters.isDefault = $('#ueFilterDefault')?.value || 'all';
  state.filters.permission = $('#ueFilterPermission')?.value || 'all';
  state.page = 1;
}

function resetFiltersDom() {
  if ($('#ueSearch')) $('#ueSearch').value = '';
  ['#ueFilterUser', '#ueFilterAccount', '#ueFilterDefault', '#ueFilterPermission'].forEach((selector) => {
    if ($(selector)) $(selector).value = 'all';
  });
}

function permissionOf(row) {
  const read = toBool(row.can_read, true);
  const send = toBool(row.can_send, true);
  if (read && send) return 'both';
  if (read) return 'read';
  if (send) return 'send';
  return 'none';
}

function matches(row) {
  const { query, user, account, isDefault, permission } = state.filters;
  if (user !== 'all' && String(row.user_id) !== user) return false;
  if (account !== 'all' && String(row.email_account_id) !== account) return false;
  if (isDefault !== 'all' && String(toBool(row.is_default, false)) !== isDefault) return false;
  if (permission !== 'all' && permissionOf(row) !== permission) return false;
  if (query) {
    const haystack = normalize([
      row.id, row.user_id, row.user_name, row.user_email,
      row.email_account_label, row.email_account_address,
    ].join(' '));
    if (!normalize(query).split(/\s+/).every((term) => haystack.includes(term))) return false;
  }
  return true;
}

function sortValue(row, column) {
  switch (column) {
    case 'id': return Number(row.id) || 0;
    case 'user': return normalize(userLabel(row));
    case 'account': return normalize(accountLabel(row));
    case 'is_default': return toBool(row.is_default, false) ? 0 : 1;
    case 'can_read': return toBool(row.can_read, true) ? 0 : 1;
    case 'can_send': return toBool(row.can_send, true) ? 0 : 1;
    case 'created_at': return new Date(row.created_at || 0).getTime() || 0;
    default: return normalize(row[column]);
  }
}

function applyFiltersAndSort() {
  const factor = state.sortDirection === 'desc' ? -1 : 1;
  const column = state.sortColumn;
  state.filteredRows = state.allRows.filter(matches).sort((a, b) => {
    const va = sortValue(a, column);
    const vb = sortValue(b, column);
    let result;
    if (typeof va === 'number' && typeof vb === 'number') result = va - vb;
    else if (!va && vb) return 1;
    else if (va && !vb) return -1;
    else result = String(va).localeCompare(String(vb), 'pt-BR', { numeric: true });
    // desempate: padrão primeiro, depois conta
    if (result === 0) {
      result = sortValue(a, 'is_default') - sortValue(b, 'is_default')
        || String(sortValue(a, 'account')).localeCompare(String(sortValue(b, 'account')), 'pt-BR');
      return result;
    }
    return result * factor;
  });
  const totalPages = Math.max(1, Math.ceil(state.filteredRows.length / state.pageSize));
  state.page = Math.min(Math.max(state.page, 1), totalPages);
}

/* ── render ──────────────────────────────────────────────────────────── */

const messageRow = (text) => `<tr><td colspan="${COLUMNS}">${escapeHtml(text)}</td></tr>`;

const yesNoPill = (value) => (value
  ? '<span class="summary-pill summary-pill--success">Sim</span>'
  : '<span class="summary-pill summary-pill--danger">Não</span>');

const defaultPill = (value) => (value
  ? '<span class="summary-pill summary-pill--primary">Padrão</span>'
  : '<span>—</span>');

function renderTable(rows) {
  const body = $('#ueBody');
  if (!body) return;
  if (!rows.length) {
    body.innerHTML = messageRow(state.allRows.length
      ? 'Nenhum vínculo encontrado com esses filtros.'
      : 'Nenhum vínculo cadastrado. Clique em "Novo vínculo".');
    return;
  }

  body.innerHTML = '';
  rows.forEach((row) => {
    const userInactive = row.user_is_active != null && !toBool(row.user_is_active, true);
    const accountInactive = row.email_account_is_active != null && !toBool(row.email_account_is_active, true);
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${escapeHtml(row.id)}</td>
      <td class="td-left"><b>${escapeHtml(userLabel(row))}</b>${userInactive ? ' <small>(inativo)</small>' : ''}<br><small>${escapeHtml(row.user_email || '')}</small></td>
      <td class="td-left"><b>${escapeHtml(row.email_account_label || '(sem rótulo)')}</b>${accountInactive ? ' <small>(inativa)</small>' : ''}<br><small>${escapeHtml(row.email_account_address || '')}</small></td>
      <td>${defaultPill(toBool(row.is_default, false))}</td>
      <td>${yesNoPill(toBool(row.can_read, true))}</td>
      <td>${yesNoPill(toBool(row.can_send, true))}</td>
      <td>${escapeHtml(formatDateTime(row.created_at))}</td>`;
    tr.dataset.id = String(row.id);
    body.appendChild(tr);
  });
}

function renderFooter() {
  const { allRows, filteredRows, page, pageSize } = state;
  const total = filteredRows.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);

  if ($('#apTableInfo')) {
    $('#apTableInfo').textContent = total > pageSize
      ? `${start}–${end} de ${plural(total, 'vínculo', 'vínculos')}`
      : plural(total, 'vínculo', 'vínculos');
  }
  if ($('#paginacaoInfo')) $('#paginacaoInfo').textContent = `Página ${page} de ${totalPages}`;
  if ($('#btnPrev')) $('#btnPrev').disabled = page <= 1;
  if ($('#btnNext')) $('#btnNext').disabled = page >= totalPages;

  const users = new Set(allRows.map((row) => String(row.user_id)));
  const accounts = new Set(allRows.map((row) => String(row.email_account_id)));
  const withDefault = new Set(allRows.filter((row) => toBool(row.is_default, false)).map((row) => String(row.user_id)));
  const noDefault = [...users].filter((id) => !withDefault.has(id)).length;

  if ($('#sumUsers')) $('#sumUsers').textContent = plural(users.size, 'usuário', 'usuários');
  if ($('#sumAccounts')) $('#sumAccounts').textContent = plural(accounts.size, 'conta em uso', 'contas em uso');
  const sumNoDefault = $('#sumNoDefault');
  if (sumNoDefault) {
    sumNoDefault.textContent = plural(noDefault, 'sem padrão', 'sem padrão');
    sumNoDefault.style.display = noDefault ? '' : 'none';
  }
}

function refreshView() {
  applyFiltersAndSort();
  const start = (state.page - 1) * state.pageSize;
  renderTable(state.filteredRows.slice(start, start + state.pageSize));
  renderFooter();
}

async function loadLinks() {
  const body = $('#ueBody');
  if (body) body.innerHTML = messageRow('Carregando vínculos...');
  try {
    state.allRows = await api.listLinks();
    refreshView();
  } catch (error) {
    console.error('[userEmailAccounts] Erro ao carregar vínculos', error);
    state.allRows = [];
    state.filteredRows = [];
    if (body) body.innerHTML = messageRow(`Erro ao carregar vínculos: ${error.message || ''}`);
    renderFooter();
  }
}

/* ── selects de usuário / conta ──────────────────────────────────────── */

function fillSelect(select, items, firstOption, valueOf, labelOf) {
  if (!select) return;
  const current = select.value;
  select.innerHTML = `<option value="${escapeHtml(firstOption.value)}">${escapeHtml(firstOption.label)}</option>`
    + items.map((item) => `<option value="${escapeHtml(valueOf(item))}">${escapeHtml(labelOf(item))}</option>`).join('');
  if ([...select.options].some((o) => o.value === current)) select.value = current;
}

const userOptionLabel = (user) => {
  const name = user.name || `Usuário ${userId(user)}`;
  const inactive = user.is_active != null && !toBool(user.is_active, true) ? ' (inativo)' : '';
  return `${name}${user.email ? ` — ${user.email}` : ''}${inactive}`;
};

const accountOptionLabel = (account) => {
  const label = account.label || '(sem rótulo)';
  const inactive = account.is_active != null && !toBool(account.is_active, true) ? ' (inativa)' : '';
  return `${label}${account.email_address ? ` — ${account.email_address}` : ''}${inactive}`;
};

function renderSelects() {
  fillSelect($('#ueUser'), state.users, { value: '', label: 'Selecione' }, (u) => String(userId(u)), userOptionLabel);
  fillSelect($('#ueFilterUser'), state.users, { value: 'all', label: 'Todos' }, (u) => String(userId(u)), (u) => u.name || `Usuário ${userId(u)}`);
  fillSelect($('#ueAccount'), state.accounts, { value: '', label: 'Selecione' }, (a) => String(a.id), accountOptionLabel);
  fillSelect($('#ueFilterAccount'), state.accounts, { value: 'all', label: 'Todas' }, (a) => String(a.id), (a) => a.label || a.email_address || `Conta ${a.id}`);
}

async function loadLookups() {
  const byName = (a, b) => String(a || '').localeCompare(String(b || ''), 'pt-BR');
  const [users, accounts] = await Promise.allSettled([api.listUsers(), api.listAccounts()]);

  if (users.status === 'fulfilled') {
    state.users = users.value.filter((u) => userId(u) != null).sort((a, b) => byName(a.name, b.name));
  } else {
    console.error('[userEmailAccounts] Erro ao carregar usuários', users.reason);
    notify(`Erro ao carregar usuários: ${users.reason?.message || ''}`, 'error');
  }

  if (accounts.status === 'fulfilled') {
    state.accounts = accounts.value.filter((a) => a?.id != null)
      .sort((a, b) => byName(a.label || a.email_address, b.label || b.email_address));
  } else {
    console.error('[userEmailAccounts] Erro ao carregar contas', accounts.reason);
    notify(`Erro ao carregar contas de e-mail: ${accounts.reason?.message || ''}`, 'error');
  }

  renderSelects();
}

/* ── modal ───────────────────────────────────────────────────────────── */

function fillForm(row) {
  const data = row || {};
  $('#ueId').value = data.id ?? '';
  $('#ueUser').value = data.user_id != null ? String(data.user_id) : '';
  $('#ueAccount').value = data.email_account_id != null ? String(data.email_account_id) : '';
  $('#ueDefault').value = String(toBool(data.is_default, false));
  $('#ueCanRead').value = String(toBool(data.can_read, true));
  $('#ueCanSend').value = String(toBool(data.can_send, true));

  $('#ueTitle').textContent = row
    ? `Editar vínculo · ${userLabel(row)} → ${accountLabel(row)}`
    : 'Novo vínculo';
  const remove = $('#btnExcluir');
  if (remove) remove.style.display = row ? '' : 'none';
}

function openCreate() {
  state.editingRow = null;
  fillForm(null);
  const filterUser = $('#ueFilterUser')?.value;
  if (filterUser && filterUser !== 'all') $('#ueUser').value = filterUser;
  Modal.open(MODAL_ID, { focusSelector: '#ueUser' });
}

function openEdit(row) {
  state.editingRow = row;
  fillForm(row);
  Modal.open(MODAL_ID, { focusSelector: '#ueAccount' });
}

let saving = false;
async function saveLink(event) {
  event?.preventDefault();
  if (saving) return;

  const id = Number($('#ueId').value) || null;
  const payload = {
    user_id: Number($('#ueUser').value) || null,
    email_account_id: Number($('#ueAccount').value) || null,
    is_default: $('#ueDefault').value === 'true',
    can_read: $('#ueCanRead').value === 'true',
    can_send: $('#ueCanSend').value === 'true',
  };

  if (!payload.user_id) {
    notify('Selecione o usuário.', 'warning');
    $('#ueUser')?.focus();
    return;
  }
  if (!payload.email_account_id) {
    notify('Selecione a conta de e-mail.', 'warning');
    $('#ueAccount')?.focus();
    return;
  }
  const duplicate = state.allRows.find((row) => Number(row.user_id) === payload.user_id
    && Number(row.email_account_id) === payload.email_account_id
    && Number(row.id) !== id);
  if (duplicate) {
    notify(`Este usuário já está vinculado a esta conta (vínculo #${duplicate.id}).`, 'warning');
    return;
  }

  const button = $('#btnSalvar');
  saving = true;
  if (button) button.disabled = true;
  try {
    if (id) await api.update(id, payload);
    else await api.create(payload);
    Modal.close(MODAL_ID);
    await loadLinks();
    notify(id ? 'Vínculo atualizado.' : 'Vínculo criado.');
  } catch (err) {
    notify(`Erro ao salvar vínculo: ${err.message}`, 'error');
  } finally {
    saving = false;
    if (button) button.disabled = false;
  }
}

async function deleteLink(row, { fromModal = false } = {}) {
  const ok = await confirmCenter(
    `Excluir o vínculo de ${userLabel(row)} com a conta ${accountLabel(row)}? O usuário deixa de ver e usar esta conta.`,
    { title: 'Excluir vínculo', confirmLabel: 'Excluir' },
  );
  if (!ok) return;
  try {
    await api.remove(row.id);
    if (fromModal) Modal.close(MODAL_ID);
    await loadLinks();
    notify('Vínculo excluído.');
  } catch (error) {
    notify(`Erro ao excluir vínculo: ${error.message}`, 'error');
  }
}

function handleRowAction(action, row) {
  if (action === 'delete') deleteLink(row);
  else openEdit(row);
}

/* ── boot ────────────────────────────────────────────────────────────── */

function applyFilters() {
  syncFiltersFromDom();
  refreshView();
}

function bindEvents() {
  $('#btnNovo')?.addEventListener('click', openCreate);
  let searchTimer = null;
  $('#ueSearch')?.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(applyFilters, 350);
  });
  // Botão direito / duplo clique (antes 1 clique em qualquer lugar da linha abria o modal)
  const rowOf = (tr) => state.allRows.find((r) => String(r.id) === tr.dataset.id);
  bindRowContextMenu($('#ueBody'), {
    rowSelector: 'tr[data-id]',
    onDoubleClick: (tr) => { const row = rowOf(tr); if (row) handleRowAction('edit', row); },
    getItems: (tr) => {
      const row = rowOf(tr);
      if (!row) return [];
      return [
        { label: 'Editar', icon: 'edit', onSelect: () => handleRowAction('edit', row) },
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
  $('#btnExcluir')?.addEventListener('click', () => {
    if (state.editingRow) deleteLink(state.editingRow, { fromModal: true });
  });
  $('#ueForm')?.addEventListener('submit', saveLink);
  $('#ueSearch')?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); applyFilters(); }
  });
  ['#ueFilterUser', '#ueFilterAccount', '#ueFilterDefault', '#ueFilterPermission'].forEach((selector) => {
    $(selector)?.addEventListener('change', applyFilters);
  });
}

async function boot() {
  try {
    Modal.setup();
    bindEvents();
    createSortableTable({
      table: '#ueTable',
      defaultColumn: state.sortColumn,
      defaultDirection: state.sortDirection,
      allowedColumns: ['id', 'user', 'account', 'is_default', 'can_read', 'can_send', 'created_at'],
      onSort: ({ column, direction }) => {
        state.sortColumn = column;
        state.sortDirection = direction;
        state.page = 1;
        refreshView();
      },
    });
    resetFiltersDom();
    await Promise.all([loadLookups(), loadLinks()]);
  } catch (error) {
    console.error('[userEmailAccounts] Falha na inicialização:', error);
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
else boot();
