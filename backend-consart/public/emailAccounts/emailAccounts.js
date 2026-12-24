// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: emailAccounts.js                                               ║
// ║ MODULE: Contas de E-mail — lista + modal no padrão CONSART           ║
// ║ Lista carregada uma vez; filtros, ordenação e paginação na tela.     ║
// ║ API: /api/email/accounts (DELETE = desativar)                        ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { showCenterModal } from '/public/includes/js/centerAlertModal.js';
import { Modal } from '/public/includes/js/modal.js';
import { createSortableTable } from '/public/includes/js/sortableTable.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';

const API_BASE = '/api/email/accounts';
const MODAL_ID = 'eaModal';
const COLUMNS = 6;
const $ = (selector) => document.querySelector(selector);

const PROVIDER_MODAL_ID = 'epModal';

// Provedores vêm de /api/email/accounts/providers (tabela email_providers).
// Esta lista só é usada se a API falhar.
const FALLBACK_PROVIDERS = [
  { code: 'gmail', name: 'Gmail', smtp_host: 'smtp.gmail.com', smtp_port: 587, smtp_secure: false, imap_host: 'imap.gmail.com', imap_port: 993, imap_secure: true },
  { code: 'outlook', name: 'Outlook', smtp_host: 'smtp-mail.outlook.com', smtp_port: 587, smtp_secure: false, imap_host: 'outlook.office365.com', imap_port: 993, imap_secure: true },
  { code: 'office365', name: 'Office 365', smtp_host: 'smtp.office365.com', smtp_port: 587, smtp_secure: false, imap_host: 'outlook.office365.com', imap_port: 993, imap_secure: true },
  { code: 'hostinger', name: 'Hostinger', smtp_host: 'smtp.hostinger.com', smtp_port: 465, smtp_secure: true, imap_host: 'imap.hostinger.com', imap_port: 993, imap_secure: true },
  { code: 'zoho', name: 'Zoho', smtp_host: 'smtp.zoho.com', smtp_port: 465, smtp_secure: true, imap_host: 'imap.zoho.com', imap_port: 993, imap_secure: true },
];

const state = {
  allRows: [],
  filteredRows: [],
  filters: { query: '', provider: 'all', active: 'true' },
  sortColumn: 'label',
  sortDirection: 'asc',
  page: 1,
  pageSize: 50,
  editingRow: null,
  providers: [],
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
  if (!response.ok) {
    const message = (data && typeof data === 'object' && (data.message || data.error))
      || (typeof data === 'string' && data) || `Erro HTTP ${response.status}`;
    throw new Error(message);
  }
  return data;
}

function extractRows(payload) {
  if (Array.isArray(payload)) return payload;
  for (const key of ['accounts', 'rows', 'items', 'data']) {
    if (Array.isArray(payload?.[key])) return payload[key];
  }
  return [];
}

function extractOne(payload) {
  if (!payload || typeof payload !== 'object') return null;
  for (const key of ['account', 'row', 'item', 'data']) {
    const value = payload[key];
    if (value && typeof value === 'object' && !Array.isArray(value)) return extractOne(value) || value;
  }
  return payload.id != null ? payload : null;
}

const api = {
  listAll: async () => extractRows(await apiFetch(`${API_BASE}?onlyActive=false&limit=1000`)),
  getById: async (id) => extractOne(await apiFetch(`${API_BASE}/${id}`)),
  create: (payload) => apiFetch(API_BASE, { method: 'POST', body: JSON.stringify(payload) }),
  update: (id, payload) => apiFetch(`${API_BASE}/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deactivate: (id) => apiFetch(`${API_BASE}/${id}`, { method: 'DELETE' }),
  listProviders: async () => {
    const data = await apiFetch(`${API_BASE}/providers`);
    return Array.isArray(data?.providers) ? data.providers : [];
  },
  createProvider: async (payload) => (await apiFetch(`${API_BASE}/providers`, { method: 'POST', body: JSON.stringify(payload) }))?.provider,
  reactivate: (id) => apiFetch(`${API_BASE}/${id}`, { method: 'PUT', body: JSON.stringify({ is_active: true }) }),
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

const isActive = (row) => toBool(row?.is_active, true);
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const normalize = (value) => String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const providerCode = (value) => String(value || 'custom').toLowerCase();
const findProvider = (code) => state.providers.find((p) => String(p.code).toLowerCase() === providerCode(code)) || null;
function providerLabel(value) {
  const code = providerCode(value);
  if (code === 'custom') return 'Personalizado';
  return findProvider(code)?.name || String(value || '—');
}

function notify(message, type = 'success') {
  const variant = ['error', 'warning', 'info'].includes(type) ? type : 'success';
  showCenterModal({
    variant,
    title: variant === 'error' ? 'Erro' : (variant === 'warning' ? 'Atenção' : 'Contas de E-mail'),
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

function syncFiltersFromDom() {
  state.filters.query = ($('#eaSearch')?.value || '').trim();
  state.filters.provider = $('#eaFilterProvider')?.value || 'all';
  state.filters.active = $('#eaFilterActive')?.value || 'all';
  state.page = 1;
}

function resetFiltersDom() {
  if ($('#eaSearch')) $('#eaSearch').value = '';
  if ($('#eaFilterProvider')) $('#eaFilterProvider').value = 'all';
  if ($('#eaFilterActive')) $('#eaFilterActive').value = 'true';
}

function matches(row) {
  const { query, provider, active } = state.filters;
  if (active !== 'all' && String(isActive(row)) !== active) return false;
  if (provider !== 'all' && String(row.provider || 'custom').toLowerCase() !== provider) return false;
  if (query) {
    const haystack = normalize([
      row.id, row.label, row.email_address, row.provider, providerLabel(row.provider),
      row.smtp_host, row.smtp_user, row.imap_host, row.imap_user,
    ].join(' '));
    if (!normalize(query).split(/\s+/).every((term) => haystack.includes(term))) return false;
  }
  return true;
}

function sortValue(row, column) {
  switch (column) {
    case 'id': return Number(row.id) || 0;
    case 'is_active': return isActive(row) ? 0 : 1;
    case 'provider': return normalize(providerLabel(row.provider));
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
    if (!va && vb) return 1;
    if (va && !vb) return -1;
    return String(va).localeCompare(String(vb), 'pt-BR', { numeric: true }) * factor;
  });
  const totalPages = Math.max(1, Math.ceil(state.filteredRows.length / state.pageSize));
  state.page = Math.min(Math.max(state.page, 1), totalPages);
}

/* ── render ──────────────────────────────────────────────────────────── */

const messageRow = (text) => `<tr><td colspan="${COLUMNS}">${escapeHtml(text)}</td></tr>`;

function serverCell(host, port, secure, emptyText) {
  if (!host) return `<span class="summary-pill">${escapeHtml(emptyText)}</span>`;
  return `<b>${escapeHtml(host)}</b>${port ? `:${escapeHtml(port)}` : ''}`
    + `<br><small>${toBool(secure, false) ? 'SSL/TLS' : 'Sem SSL / STARTTLS'}</small>`;
}

const statusPill = (active) => (active
  ? '<span class="summary-pill summary-pill--success">Ativa</span>'
  : '<span class="summary-pill summary-pill--danger">Inativa</span>');

function renderTable(rows) {
  const body = $('#eaBody');
  if (!body) return;
  if (!rows.length) {
    body.innerHTML = messageRow(state.allRows.length
      ? 'Nenhuma conta encontrada com esses filtros.'
      : 'Nenhuma conta de e-mail cadastrada.');
    return;
  }

  body.innerHTML = '';
  rows.forEach((row) => {
    const active = isActive(row);
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${escapeHtml(row.id)}</td>
      <td class="td-left"><b>${escapeHtml(row.label || '(sem rótulo)')}</b><br><small>${escapeHtml(row.email_address || '')}</small></td>
      <td>${escapeHtml(providerLabel(row.provider))}</td>
      <td>${serverCell(row.smtp_host, row.smtp_port, row.smtp_secure, 'Não configurado')}</td>
      <td>${serverCell(row.imap_host, row.imap_port, row.imap_secure, 'Sem IMAP')}</td>
      <td>${statusPill(active)}</td>`;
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
      ? `${start}–${end} de ${plural(total, 'registro', 'registros')}`
      : plural(total, 'conta', 'contas');
  }
  if ($('#paginacaoInfo')) $('#paginacaoInfo').textContent = `Página ${page} de ${totalPages}`;
  if ($('#btnPrev')) $('#btnPrev').disabled = page <= 1;
  if ($('#btnNext')) $('#btnNext').disabled = page >= totalPages;

  const activeCount = allRows.filter(isActive).length;
  const noImap = allRows.filter((row) => isActive(row) && !row.imap_host).length;
  if ($('#sumActive')) $('#sumActive').textContent = plural(activeCount, 'ativa', 'ativas');
  if ($('#sumInactive')) $('#sumInactive').textContent = plural(allRows.length - activeCount, 'inativa', 'inativas');
  const sumNoImap = $('#sumNoImap');
  if (sumNoImap) {
    sumNoImap.textContent = `${noImap} ativa${noImap === 1 ? '' : 's'} sem IMAP`;
    sumNoImap.style.display = noImap ? '' : 'none';
  }
}

function refreshView() {
  applyFiltersAndSort();
  const start = (state.page - 1) * state.pageSize;
  renderTable(state.filteredRows.slice(start, start + state.pageSize));
  renderFooter();
}

async function loadAccounts() {
  const body = $('#eaBody');
  if (body) body.innerHTML = messageRow('Carregando contas...');
  try {
    state.allRows = await api.listAll();
    refreshView();
  } catch (error) {
    console.error('[emailAccounts] Erro ao carregar', error);
    state.allRows = [];
    state.filteredRows = [];
    if (body) body.innerHTML = messageRow(`Erro ao carregar contas de e-mail: ${error.message || ''}`);
    renderFooter();
  }
}

function applyFilters() {
  syncFiltersFromDom();
  refreshView();
}

/* ── formulário ──────────────────────────────────────────────────────── */

function setEditingUi(row) {
  const editing = Boolean(row);
  $('#eaTitle').textContent = editing
    ? `Editar conta de e-mail · ${row.label || row.email_address || `#${row.id}`}`
    : 'Nova conta de e-mail';
  document.querySelectorAll('.js-pass-hint').forEach((el) => { el.style.display = editing ? '' : 'none'; });
  document.querySelectorAll('.js-pass-required').forEach((el) => { el.style.display = editing ? 'none' : ''; });
  const passPlaceholder = editing ? '•••••• (em branco mantém a atual)' : '';
  $('#eaSmtpPass').placeholder = passPlaceholder;
  $('#eaImapPass').placeholder = passPlaceholder;

  const toggle = $('#btnToggleActive');
  if (toggle) {
    toggle.style.display = editing ? '' : 'none';
    const active = isActive(row);
    toggle.textContent = active ? '⏸ Desativar' : '▶ Reativar';
    toggle.className = `btn ${active ? 'btn-danger' : 'btn-new'} btn-sm btn-position-left`;
  }
}

function fillForm(row) {
  const data = row || {};
  $('#eaId').value = data.id ?? '';
  $('#eaLabel').value = data.label ?? '';
  $('#eaEmail').value = data.email_address ?? data.email ?? '';
  setProviderValue(data.provider);
  $('#eaActive').value = String(row ? isActive(data) : true);
  $('#eaSmtpHost').value = data.smtp_host ?? '';
  $('#eaSmtpPort').value = data.smtp_port ?? 587;
  $('#eaSmtpSecure').value = String(toBool(data.smtp_secure, false));
  $('#eaSmtpUser').value = data.smtp_user ?? '';
  $('#eaSmtpPass').value = '';
  $('#eaImapHost').value = data.imap_host ?? '';
  $('#eaImapPort').value = data.imap_port ?? '';
  $('#eaImapSecure').value = String(toBool(data.imap_secure, true));
  $('#eaImapUser').value = data.imap_user ?? '';
  $('#eaImapPass').value = '';
  setEditingUi(row);
}

function readForm() {
  const text = (id) => ($(id)?.value || '').trim();
  const port = (id, fallback) => {
    const n = Number.parseInt(text(id), 10);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  return {
    id: Number(text('#eaId')) || null,
    payload: {
      label: text('#eaLabel'),
      email_address: text('#eaEmail'),
      provider: text('#eaProvider') || 'custom',
      smtp_host: text('#eaSmtpHost'),
      smtp_port: port('#eaSmtpPort', null),
      smtp_secure: $('#eaSmtpSecure')?.value === 'true',
      smtp_user: text('#eaSmtpUser'),
      smtp_pass: $('#eaSmtpPass')?.value || '',
      imap_host: text('#eaImapHost') || null,
      imap_port: port('#eaImapPort', null),
      imap_secure: $('#eaImapSecure')?.value === 'true',
      imap_user: text('#eaImapUser') || null,
      imap_pass: $('#eaImapPass')?.value || null,
      is_active: $('#eaActive')?.value === 'true',
    },
  };
}

function validate(payload, editing) {
  if (!payload.label) return { field: 'eaLabel', message: 'Informe o rótulo da conta.' };
  if (!payload.email_address) return { field: 'eaEmail', message: 'Informe o e-mail.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email_address)) return { field: 'eaEmail', message: 'Informe um e-mail válido.' };
  if (!payload.smtp_host) return { field: 'eaSmtpHost', message: 'Informe o servidor SMTP.' };
  if (!payload.smtp_port) return { field: 'eaSmtpPort', message: 'Informe uma porta SMTP válida.' };
  if (!payload.smtp_user) return { field: 'eaSmtpUser', message: 'Informe o usuário SMTP.' };
  if (!editing && !payload.smtp_pass) return { field: 'eaSmtpPass', message: 'Informe a senha SMTP no cadastro.' };
  return null;
}

function applyProviderPreset() {
  const cfg = findProvider($('#eaProvider').value);
  if (!cfg) return;
  if (cfg.smtp_host) $('#eaSmtpHost').value = cfg.smtp_host;
  if (cfg.smtp_port) $('#eaSmtpPort').value = cfg.smtp_port;
  $('#eaSmtpSecure').value = String(toBool(cfg.smtp_secure, false));
  if (cfg.imap_host) $('#eaImapHost').value = cfg.imap_host;
  if (cfg.imap_port) $('#eaImapPort').value = cfg.imap_port;
  $('#eaImapSecure').value = String(toBool(cfg.imap_secure, true));
  const email = ($('#eaEmail').value || '').trim();
  if (email && !$('#eaSmtpUser').value) $('#eaSmtpUser').value = email;
  if (email && !$('#eaImapUser').value) $('#eaImapUser').value = email;
}

/* ── provedores ──────────────────────────────────────────────────────── */

function providerOptionsHtml() {
  return ['<option value="custom">Personalizado</option>']
    .concat(state.providers.map((p) => `<option value="${escapeHtml(providerCode(p.code))}">${escapeHtml(p.name)}</option>`))
    .join('');
}

function renderProviderSelects() {
  const formSelect = $('#eaProvider');
  if (formSelect) {
    const current = formSelect.value || 'custom';
    formSelect.innerHTML = providerOptionsHtml();
    setProviderValue(current);
  }
  const filter = $('#eaFilterProvider');
  if (filter) {
    const current = filter.value || 'all';
    filter.innerHTML = `<option value="all">Todos</option>${providerOptionsHtml()}`;
    filter.value = [...filter.options].some((o) => o.value === current) ? current : 'all';
  }
}

// Seleciona o provedor; se a conta usa um código fora da lista, ele entra como opção.
function setProviderValue(value) {
  const select = $('#eaProvider');
  if (!select) return;
  const code = providerCode(value);
  if (![...select.options].some((o) => o.value === code)) {
    select.insertAdjacentHTML('beforeend', `<option value="${escapeHtml(code)}">${escapeHtml(value)}</option>`);
  }
  select.value = code;
}

async function loadProviders() {
  try {
    state.providers = await api.listProviders();
  } catch (error) {
    console.warn('[emailAccounts] Provedores indisponíveis, usando lista padrão', error);
    state.providers = FALLBACK_PROVIDERS;
  }
  renderProviderSelects();
}

function openProviderModal() {
  $('#epForm')?.reset();
  $('#epSmtpPort').value = 587;
  $('#epSmtpSecure').value = 'false';
  $('#epImapPort').value = 993;
  $('#epImapSecure').value = 'true';
  Modal.open(PROVIDER_MODAL_ID, { focusSelector: '#epName' });
}

let savingProvider = false;
async function saveProvider(event) {
  event?.preventDefault();
  if (savingProvider) return;
  const text = (id) => ($(id)?.value || '').trim();
  const payload = {
    name: text('#epName'),
    smtp_host: text('#epSmtpHost') || null,
    smtp_port: Number.parseInt(text('#epSmtpPort'), 10) || null,
    smtp_secure: $('#epSmtpSecure')?.value === 'true',
    imap_host: text('#epImapHost') || null,
    imap_port: Number.parseInt(text('#epImapPort'), 10) || null,
    imap_secure: $('#epImapSecure')?.value === 'true',
  };
  if (!payload.name) {
    notify('Informe o nome do provedor.', 'warning');
    $('#epName')?.focus();
    return;
  }

  const button = $('#btnSalvarProvedor');
  savingProvider = true;
  if (button) button.disabled = true;
  try {
    const created = await api.createProvider(payload);
    await loadProviders();
    Modal.close(PROVIDER_MODAL_ID);
    if (created?.code) {
      setProviderValue(created.code);
      applyProviderPreset();
    }
    notify(`Provedor ${created?.name || payload.name} cadastrado.`);
  } catch (err) {
    notify(`Erro ao cadastrar provedor: ${err.message}`, 'error');
  } finally {
    savingProvider = false;
    if (button) button.disabled = false;
  }
}

function openCreate() {
  state.editingRow = null;
  fillForm(null);
  Modal.open(MODAL_ID, { focusSelector: '#eaLabel' });
}

async function openEdit(row) {
  state.editingRow = row;
  fillForm(row);
  Modal.open(MODAL_ID, { focusSelector: '#eaLabel' });
  try {
    const full = await api.getById(row.id);
    if (full && state.editingRow?.id === row.id) {
      state.editingRow = { ...row, ...full };
      fillForm(state.editingRow);
    }
  } catch (error) {
    console.warn('[emailAccounts] Detalhe da conta indisponível, usando dados da lista', error);
  }
}

let saving = false;
async function saveAccount(event) {
  event?.preventDefault();
  if (saving) return;
  const { id, payload } = readForm();
  const error = validate(payload, Boolean(id));
  if (error) {
    notify(error.message, 'warning');
    $(`#${error.field}`)?.focus();
    return;
  }

  const body = { ...payload };
  if (id) {
    // Em edição a senha só é enviada se o usuário digitou uma nova
    if (!body.smtp_pass) delete body.smtp_pass;
    if (!body.imap_pass) delete body.imap_pass;
  } else {
    ['imap_host', 'imap_port', 'imap_user', 'imap_pass'].forEach((key) => {
      if (body[key] == null || body[key] === '') delete body[key];
    });
  }

  const button = $('#btnSalvar');
  saving = true;
  if (button) button.disabled = true;
  try {
    if (id) await api.update(id, body);
    else await api.create(body);
    Modal.close(MODAL_ID);
    await loadAccounts();
    notify(id ? 'Conta de e-mail atualizada.' : 'Conta de e-mail cadastrada.');
  } catch (err) {
    notify(`Erro ao salvar conta de e-mail: ${err.message}`, 'error');
  } finally {
    saving = false;
    if (button) button.disabled = false;
  }
}

/* ── ações da linha ──────────────────────────────────────────────────── */

const accountLabel = (row) => `${row.label || '(sem rótulo)'} — ${row.email_address || ''}`;

async function toggleActive(row, { fromModal = false } = {}) {
  const activate = !isActive(row);
  const verb = activate ? 'Reativar' : 'Desativar';
  const ok = await confirmCenter(
    `${verb} a conta ${accountLabel(row)}?` + (activate ? '' : ' Ela deixa de enviar e receber e-mails pelo sistema.'),
    { title: `${verb} conta`, confirmLabel: verb },
  );
  if (!ok) return;
  try {
    if (activate) await api.reactivate(row.id);
    else await api.deactivate(row.id);
    if (fromModal) Modal.close(MODAL_ID);
    await loadAccounts();
    notify(`Conta ${activate ? 'reativada' : 'desativada'} com sucesso.`);
  } catch (error) {
    notify(`Erro ao ${verb.toLowerCase()} conta: ${error.message}`, 'error');
  }
}

function handleRowAction(action, row) {
  if (action === 'toggle') toggleActive(row);
  else openEdit(row);
}

/* ── boot ────────────────────────────────────────────────────────────── */

function bindEvents() {
  $('#btnNovo')?.addEventListener('click', openCreate);
  let searchTimer = null;
  $('#eaSearch')?.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(applyFilters, 350);
  });
  // Botão direito / duplo clique (antes 1 clique em qualquer lugar da linha abria o modal)
  const rowOf = (tr) => state.allRows.find((r) => String(r.id) === tr.dataset.id);
  bindRowContextMenu($('#eaBody'), {
    rowSelector: 'tr[data-id]',
    onDoubleClick: (tr) => { const row = rowOf(tr); if (row) openEdit(row); },
    getItems: (tr) => {
      const row = rowOf(tr);
      if (!row) return [];
      const active = isActive(row);
      return [
        { label: 'Editar', icon: 'edit', onSelect: () => handleRowAction('edit', row) },
        { label: active ? 'Inativar' : 'Reativar', icon: active ? 'pause' : 'play', onSelect: () => handleRowAction('toggle', row) },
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
  $('#eaForm')?.addEventListener('submit', saveAccount);
  $('#eaProvider')?.addEventListener('change', applyProviderPreset);
  $('#btnNovoProvedor')?.addEventListener('click', openProviderModal);
  $('#epForm')?.addEventListener('submit', saveProvider);
  $('#eaSearch')?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); applyFilters(); }
  });
  ['#eaFilterProvider', '#eaFilterActive'].forEach((selector) => {
    $(selector)?.addEventListener('change', applyFilters);
  });
}

async function boot() {
  try {
    Modal.setup();
    bindEvents();
    createSortableTable({
      table: '#eaTable',
      defaultColumn: state.sortColumn,
      defaultDirection: state.sortDirection,
      allowedColumns: ['id', 'label', 'provider', 'smtp_host', 'imap_host', 'is_active'],
      onSort: ({ column, direction }) => {
        state.sortColumn = column;
        state.sortDirection = direction;
        state.page = 1;
        refreshView();
      },
    });
    await Promise.all([loadProviders(), loadAccounts()]);
    refreshView(); // nomes dos provedores na lista
  } catch (error) {
    console.error('[emailAccounts] Falha na inicialização:', error);
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
else boot();
