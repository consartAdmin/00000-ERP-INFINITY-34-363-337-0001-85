// ╔══════════════════════════════════════════════════════════════════════╗
// ║ sellerByUser.js — UI Usuário x Vendedor | CONSART ERP               ║
// ║ Path: /public/sellerByUser/sellerByUser.js                          ║
// ║ API: /api/seller-by-user                                            ║
// ║ ✅ UPDATE: Modais (User + Seller), atalhos, Enter nos inputs, UX     ║
// ║ ✅ REVIEW: setas (▾) clicáveis + click no campo abre modal           ║
// ╚══════════════════════════════════════════════════════════════════════╝

// (Opcional) Modais inline — se você não tiver estes arquivos ainda,
// comente os imports abaixo.
import { openUsersModalSearch } from '/public/modalsSearch/usersModalSearch.js';
import { openSellersModalSearch } from '/public/modalsSearch/sellersModalSearch.js';
import { askConfirm, notify } from '/public/includes/js/listPage.js';
import { Modal } from '/public/includes/js/modal.js';
import { createSortableTable } from '/public/includes/js/sortableTable.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';

const $ = (id) => document.getElementById(id);

// ----------------------------------------------------------
// Estado
// ----------------------------------------------------------
const state = {
  editingId: null,
  situacao: 'active', // active | inactive | all
  q: '',
  rows: [],
  filtered: [],
  page: 1,
  pageSize: 50,
  sort: { column: 'user_name', direction: 'asc' },
};

// ----------------------------------------------------------
// API helpers
// ----------------------------------------------------------
const API_BASE = '';
const api = {
  list: (q = {}) => jget(`/api/seller-by-user?${new URLSearchParams(q).toString()}`),
  listByUser: (userId) => jget(`/api/seller-by-user/user/${encodeURIComponent(userId)}`),
  create: (body) => jpost('/api/seller-by-user', body),
  update: (id, body) => jput(`/api/seller-by-user/${encodeURIComponent(id)}`, body),
  remove: (id) => jdel(`/api/seller-by-user/${encodeURIComponent(id)}`),
  setPrimary: (userId, id) =>
    jpatch(`/api/seller-by-user/user/${encodeURIComponent(userId)}/${encodeURIComponent(id)}/primary`, {}),
  setActive: (id, active) => jpatch(`/api/seller-by-user/${encodeURIComponent(id)}/active`, { active }),
};

// ----------------------------------------------------------
// Fetch wrappers
// ----------------------------------------------------------
async function jget(url) {
  const r = await fetch(API_BASE + url, { headers: { Accept: 'application/json' } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}
async function jpost(url, body) {
  const r = await fetch(API_BASE + url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body || {}),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}
async function jput(url, body) {
  const r = await fetch(API_BASE + url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body || {}),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}
async function jpatch(url, body) {
  const r = await fetch(API_BASE + url, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body || {}),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}
async function jdel(url) {
  const r = await fetch(API_BASE + url, { method: 'DELETE', headers: { Accept: 'application/json' } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}

// ----------------------------------------------------------
// UI helpers
// ----------------------------------------------------------
function esc(v) {
  return (v ?? '').toString().replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function fmtDate(v) {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleString('pt-BR');
}

const userName = (r) => r.user_name || r.user_login || r.user_nome || '';
const sellerName = (r) => r.seller_name || r.seller_nome || r.seller_apelido || '';

// ----------------------------------------------------------
// Filtro, ordenação e paginação (no navegador)
// ----------------------------------------------------------
function applyFilters() {
  const q = state.q.toLocaleLowerCase('pt-BR');
  state.filtered = state.rows.filter((r) => {
    if (state.situacao === 'active' && !r.active) return false;
    if (state.situacao === 'inactive' && r.active) return false;
    if (!q) return true;
    return [r.id, r.user_id, r.seller_id, userName(r), sellerName(r)]
      .some((v) => String(v ?? '').toLocaleLowerCase('pt-BR').includes(q));
  });

  const { column, direction } = state.sort;
  const f = direction === 'desc' ? -1 : 1;
  const pick = {
    id: (r) => Number(r.id) || 0,
    user_name: (r) => userName(r),
    seller_name: (r) => sellerName(r),
    is_primary: (r) => (r.is_primary ? 1 : 0),
    active: (r) => (r.active ? 1 : 0),
    updated_at: (r) => new Date(r.updated_at || r.created_at || 0).getTime() || 0,
  }[column] || ((r) => String(r[column] ?? ''));
  state.filtered.sort((a, b) => {
    const va = pick(a); const vb = pick(b);
    if (typeof va === 'number') return (va - vb) * f;
    return String(va).localeCompare(String(vb), 'pt-BR', { numeric: true, sensitivity: 'base' }) * f;
  });

  const pages = Math.max(1, Math.ceil(state.filtered.length / state.pageSize));
  state.page = Math.min(Math.max(state.page, 1), pages);
  renderTable();
}

// ----------------------------------------------------------
// Render
// ----------------------------------------------------------
function renderTable() {
  const tbody = $('listaSBU');
  const total = state.filtered.length;
  const pages = Math.max(1, Math.ceil(total / state.pageSize));
  const start = (state.page - 1) * state.pageSize;
  const rows = state.filtered.slice(start, start + state.pageSize);

  $('apTableInfo').textContent = `${total} ${total === 1 ? 'vínculo' : 'vínculos'}`;
  $('apPageInfo').textContent = `Página ${state.page} de ${pages}`;
  $('btnPreviousPage').disabled = state.page <= 1;
  $('btnNextPage').disabled = state.page >= pages;

  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="loading-cell">Nenhum vínculo encontrado.</td></tr>';
    return;
  }

  tbody.innerHTML = rows.map((r) => `
    <tr data-id="${esc(r.id)}">
      <td>${esc(r.id)}</td>
      <td class="sbu-left" title="${esc(userName(r))}"><span class="sbu-id">#${esc(r.user_id)}</span>${esc(userName(r) || '—')}</td>
      <td class="sbu-left" title="${esc(sellerName(r))}"><span class="sbu-id">#${esc(r.seller_id)}</span>${esc(sellerName(r) || '—')}</td>
      <td>${r.is_primary ? '<span class="sbu-badge sbu-badge--principal">★ Principal</span>' : '—'}</td>
      <td>${r.active ? '<span class="sbu-badge sbu-badge--ativo">Ativo</span>' : '<span class="sbu-badge sbu-badge--inativo">Inativo</span>'}</td>
      <td>${esc(fmtDate(r.updated_at || r.created_at))}</td>
    </tr>
  `).join('');
}

// ----------------------------------------------------------
// Load (a Situação vai para a API; antes "Incluir inativos" não trazia os inativos)
// ----------------------------------------------------------
async function load() {
  $('listaSBU').innerHTML = '<tr><td colspan="6" class="loading-cell">Carregando...</td></tr>';
  try {
    const q = { limit: 1000, offset: 0 };
    if (state.situacao === 'active') q.active = true;
    else if (state.situacao === 'inactive') q.active = false;
    else q.include_inactive = true;
    const j = await api.list(q);
    state.rows = j.rows || j.data || [];
  } catch (e) {
    state.rows = [];
    notify(e.message || 'Falha ao carregar os vínculos.', 'error');
  }
  applyFilters();
}

// ----------------------------------------------------------
// Modal Novo / Editar
// ----------------------------------------------------------
function openForm(row = null) {
  state.editingId = row ? Number(row.id) : null;
  $('sbuModalTitle').textContent = row ? `Editar vínculo #${row.id}` : 'Novo vínculo';
  $('inputUserId').value = row?.user_id ?? '';
  $('inputUserName').value = row ? `#${row.user_id} — ${userName(row)}` : '';
  $('inputSellerId').value = row?.seller_id ?? '';
  $('inputSellerName').value = row ? `#${row.seller_id} — ${sellerName(row)}` : '';
  $('selPrincipal').value = row?.is_primary ? 'true' : 'false';
  $('selAtivo').value = row && !row.active ? 'false' : 'true';
  Modal.open('sbuModal', { focusSelector: '#inputUserName' });
}

function pickUser() {
  try {
    openUsersModalSearch({
      apiBase: API_BASE,
      onPick: (u) => {
        const id = u.user_id ?? u.id ?? u.userId ?? u.usuario_id ?? null;
        if (!id) return notify('Usuário sem ID retornado pela busca.', 'warning');
        $('inputUserId').value = String(id);
        $('inputUserName').value = `#${id} — ${u.name || u.nome || u.login || ''}`;
      },
    });
  } catch (e) {
    notify('Busca de usuários indisponível.', 'error');
  }
}

function pickSeller() {
  try {
    openSellersModalSearch({
      apiBase: API_BASE,
      onPick: (s) => {
        const id = s.seller_id ?? s.id ?? s.sellerId ?? s.vendedor_id ?? null;
        if (!id) return notify('Vendedor sem ID retornado pela busca.', 'warning');
        $('inputSellerId').value = String(id);
        $('inputSellerName').value = `#${id} — ${s.name || s.nome || s.nickname || ''}`;
      },
    });
  } catch (e) {
    notify('Busca de vendedores indisponível.', 'error');
  }
}

async function onSave(ev) {
  ev?.preventDefault?.();
  const user_id = Number($('inputUserId').value || 0);
  const seller_id = Number($('inputSellerId').value || 0);
  const is_primary = $('selPrincipal').value === 'true';
  const active = $('selAtivo').value === 'true';

  if (!user_id) return notify('Escolha o usuário.', 'warning');
  if (!seller_id) return notify('Escolha o vendedor.', 'warning');

  try {
    if (state.editingId) await api.update(state.editingId, { user_id, seller_id, is_primary, active });
    else await api.create({ user_id, seller_id, is_primary, active });
    Modal.close('sbuModal');
    notify(state.editingId ? 'Vínculo atualizado.' : 'Vínculo criado.', 'success');
    state.editingId = null;
    await load();
  } catch (e) {
    notify(e.message || 'Falha ao salvar.', 'error');
  }
}

// ----------------------------------------------------------
// Ações da linha (botão direito)
// ----------------------------------------------------------
function findRow(tr) {
  return state.rows.find((x) => String(x.id) === String(tr?.dataset.id));
}

async function setPrimary(row) {
  try {
    await api.setPrimary(Number(row.user_id), Number(row.id));
    notify('Vendedor principal atualizado.', 'success');
    await load();
  } catch (e) { notify(e.message || 'Falha ao definir principal.', 'error'); }
}

async function toggleActive(row) {
  try {
    await api.setActive(Number(row.id), !row.active);
    notify(row.active ? 'Vínculo inativado.' : 'Vínculo ativado.', 'success');
    await load();
  } catch (e) { notify(e.message || 'Falha ao alterar a situação.', 'error'); }
}

async function removeRow(row) {
  const ok = await askConfirm(`Excluir o vínculo de <b>${esc(userName(row))}</b> com <b>${esc(sellerName(row))}</b>? Essa ação não pode ser desfeita.`, 'Excluir vínculo', 'Excluir');
  if (!ok) return;
  try {
    await api.remove(Number(row.id));
    notify('Vínculo excluído.', 'success');
    await load();
  } catch (e) { notify(e.message || 'Falha ao excluir.', 'error'); }
}

// ----------------------------------------------------------
// Events
// ----------------------------------------------------------
function bind() {
  Modal.setup();

  let t = null;
  $('inputBusca').addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(() => { state.q = $('inputBusca').value.trim(); state.page = 1; applyFilters(); }, 350);
  });
  $('inputBusca').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault(); clearTimeout(t);
    state.q = $('inputBusca').value.trim(); state.page = 1; applyFilters();
  });
  $('selSituacao').addEventListener('change', () => { state.situacao = $('selSituacao').value; state.page = 1; load(); });
  $('btnNovo').addEventListener('click', () => openForm());
  $('btnPreviousPage').addEventListener('click', () => { state.page -= 1; applyFilters(); });
  $('btnNextPage').addEventListener('click', () => { state.page += 1; applyFilters(); });
  $('apRowsPerPage').addEventListener('change', () => { state.pageSize = Number($('apRowsPerPage').value) || 50; state.page = 1; applyFilters(); });

  $('sbuForm').addEventListener('submit', onSave);
  document.querySelectorAll('[data-pick]').forEach((btn) => {
    btn.addEventListener('click', () => (btn.dataset.pick === 'user' ? pickUser() : pickSeller()));
  });
  $('inputUserName').addEventListener('click', pickUser);
  $('inputSellerName').addEventListener('click', pickSeller);
  $('inputUserName').addEventListener('keydown', (e) => { if (e.key === 'F2' || e.key === 'Enter') { e.preventDefault(); pickUser(); } });
  $('inputSellerName').addEventListener('keydown', (e) => { if (e.key === 'F2' || e.key === 'Enter') { e.preventDefault(); pickSeller(); } });

  bindRowContextMenu($('listaSBU'), {
    rowSelector: 'tr[data-id]',
    onDoubleClick: (tr) => { const r = findRow(tr); if (r) openForm(r); },
    getItems: (tr) => {
      const r = findRow(tr);
      if (!r) return [];
      return [
        { label: 'Editar', icon: 'edit', onSelect: () => openForm(r) },
        r.is_primary ? null : { label: 'Definir como principal', icon: 'confirm', onSelect: () => setPrimary(r) },
        { label: r.active ? 'Inativar' : 'Ativar', icon: r.active ? 'pause' : 'play', onSelect: () => toggleActive(r) },
        { label: 'Excluir', icon: 'delete', danger: true, onSelect: () => removeRow(r) },
      ];
    },
  });

  createSortableTable({
    table: $('sbuTable'),
    defaultColumn: 'user_name',
    defaultDirection: 'asc',
    onSort: ({ column, direction }) => { state.sort = { column, direction }; applyFilters(); },
  });
}

// ----------------------------------------------------------
// Boot
// ----------------------------------------------------------
document.addEventListener('DOMContentLoaded', async () => {
  bind();
  await load();
});
