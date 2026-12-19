// ╔══════════════════════════════════════════════════════════════════════════════╗
// ║ productsActiveBatch.js — Ativar / Desativar Produtos em lote (padrão Consart)║
// ║ - Lista paginada no servidor (GET /api/products-active/batch/list)          ║
// ║ - Busca ao digitar (mín. 3 letras) + Situação                               ║
// ║ - ▶/⏸ na barra: selecionados (ou, sem seleção, todos do filtro)             ║
// ║ - Botão direito: ativar/desativar só a linha (POST batch/set)               ║
// ╚══════════════════════════════════════════════════════════════════════════════╝

import { askConfirm, escHtml as esc, notify } from '/public/includes/js/listPage.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import { createSortableTable } from '/public/includes/js/sortableTable.js';

const API_BASE = (window.getApiBase?.() || window.apiBase || '').replace(/\/$/, '');
const ROUTES = Object.freeze({
  LIST: '/api/products-active/batch/list',
  ACTIVATE: '/api/products-active/batch/activate',
  DEACTIVATE: '/api/products-active/batch/deactivate',
  SET: '/api/products-active/batch/set',
});

const $ = (id) => document.getElementById(id);
const collator = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });
const STATUS_LABEL = { all: 'Todos', active: 'Ativos', inactive: 'Inativos' };

const state = {
  page: 1,
  limit: Number($('pageSize')?.value) || 50,
  total: 0,
  q: '',
  status: 'all',
  rows: [],
  selected: new Set(),
  sortColumn: 'product_id',
  sortDirection: 'desc',
  loading: false,
};

async function request(url, options = {}) {
  const res = await fetch(url, { headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, ...options });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json?.ok === false) throw new Error(json?.message || json?.error || `Erro HTTP ${res.status}`);
  return json;
}

function normalize(row) {
  return {
    product_id: row.product_id ?? row.id,
    sku: row.product_code ?? row.sku ?? row.code ?? '',
    description: row.product_description ?? row.description ?? row.name ?? row.product_name ?? '',
    is_active: row.is_active !== false,
  };
}

function sortedRows() {
  const col = state.sortColumn;
  const dir = state.sortDirection === 'desc' ? -1 : 1;
  return [...state.rows].sort((a, b) => {
    if (col === 'product_id') return (Number(a.product_id) - Number(b.product_id)) * dir;
    if (col === 'is_active') return ((a.is_active ? 0 : 1) - (b.is_active ? 0 : 1)) * dir;
    return collator.compare(String(a[col] ?? ''), String(b[col] ?? '')) * dir;
  });
}

/* ── Render ──────────────────────────────────────────────── */
function render() {
  const rows = sortedRows();
  $('productsBody').innerHTML = rows.length
    ? rows.map((p) => {
      const id = String(p.product_id);
      return `<tr data-id="${esc(id)}" style="white-space:nowrap;" title="Botão direito para ativar/desativar este produto">
        <td><input type="checkbox" class="row-check" data-id="${esc(id)}" ${state.selected.has(id) ? 'checked' : ''} aria-label="Selecionar produto ${esc(p.sku || id)}"></td>
        <td class="text-center">${esc(id)}</td>
        <td class="text-center"><strong>${esc(p.sku || '—')}</strong></td>
        <td class="td-left">${esc(p.description || '—')}</td>
        <td class="text-center">${p.is_active
          ? '<span class="summary-pill summary-pill--success">Ativo</span>'
          : '<span class="summary-pill summary-pill--danger">Inativo</span>'}</td>
      </tr>`;
    }).join('')
    : `<tr><td colspan="5" class="text-center text-muted">${state.q ? 'Nenhum produto encontrado para a busca.' : 'Nenhum produto encontrado.'}</td></tr>`;

  const pages = Math.max(1, Math.ceil(state.total / state.limit));
  $('tableInfo').textContent = `${state.total.toLocaleString('pt-BR')} ${state.total === 1 ? 'produto' : 'produtos'}`;
  $('pageInfo').textContent = `Página ${state.page} de ${pages}`;
  $('prevPage').disabled = state.page <= 1;
  $('nextPage').disabled = state.page >= pages;
  const ids = rows.map((p) => String(p.product_id));
  $('selectAll').checked = ids.length > 0 && ids.every((id) => state.selected.has(id));
  const n = state.selected.size;
  $('sumSelected').textContent = `${n} selecionado${n === 1 ? '' : 's'}`;
}

/* ── Dados ───────────────────────────────────────────────── */
async function loadProducts() {
  if (state.loading) return;
  state.loading = true;
  const params = new URLSearchParams({ page: String(state.page), limit: String(state.limit), status: state.status });
  if (state.q.length >= 3) params.set('q', state.q);
  try {
    const data = await request(`${API_BASE}${ROUTES.LIST}?${params}`);
    const rows = Array.isArray(data?.data) ? data.data : (Array.isArray(data) ? data : []);
    state.rows = rows.map(normalize);
    state.total = Number(data?.total ?? rows.length) || 0;
    render();
  } catch (err) {
    $('productsBody').innerHTML = `<tr><td colspan="5" class="text-center text-muted">Erro ao buscar produtos: ${esc(err.message)}</td></tr>`;
  } finally {
    state.loading = false;
  }
}

/* ── Ações ───────────────────────────────────────────────── */
async function runBatch(activate) {
  let payload;
  let target;
  if (state.selected.size) {
    payload = { status: state.status, product_ids: [...state.selected] };
    target = `<strong>${state.selected.size}</strong> produto(s) selecionado(s)`;
  } else {
    // Sem seleção: todos do filtro atual (exige busca ≥ 3 ou situação ≠ Todos)
    payload = { status: state.status };
    if (state.q.length >= 3) payload.q = state.q;
    if (!payload.q && state.status === 'all') {
      await notify('Marque os produtos na lista, ou filtre por uma busca (mín. 3 letras) ou pela situação, para não alterar o cadastro inteiro.', 'warning');
      return;
    }
    target = `<strong>todos os ${state.total.toLocaleString('pt-BR')} produto(s) do filtro</strong> (situação: ${STATUS_LABEL[state.status]}${payload.q ? `, busca "${esc(payload.q)}"` : ''})`;
  }
  const verb = activate ? 'ATIVAR' : 'DESATIVAR';
  const ok = await askConfirm(`Você vai <strong>${verb}</strong> ${target}. Continuar?`, activate ? 'Ativar em lote' : 'Desativar em lote', activate ? 'Ativar' : 'Desativar');
  if (!ok) return;
  try {
    await request(`${API_BASE}${activate ? ROUTES.ACTIVATE : ROUTES.DEACTIVATE}`, { method: 'POST', body: JSON.stringify(payload) });
    await notify(activate ? 'Produtos ativados.' : 'Produtos desativados.', 'success');
    await loadProducts();
  } catch (err) {
    await notify(`Falha na operação em lote. ${esc(err.message)}`, 'error');
  }
}

async function setOne(p, activate) {
  const ok = await askConfirm(
    `${activate ? 'Ativar' : 'Desativar'} o produto <strong>${esc(p.sku)}</strong> — ${esc(p.description)}?`,
    activate ? 'Ativar produto' : 'Desativar produto', activate ? 'Ativar' : 'Desativar');
  if (!ok) return;
  try {
    await request(`${API_BASE}${ROUTES.SET}`, { method: 'POST', body: JSON.stringify({ is_active: activate, product_ids: [String(p.product_id)] }) });
    await loadProducts();
  } catch (err) {
    await notify(`Falha ao atualizar o produto. ${esc(err.message)}`, 'error');
  }
}

/* ── Eventos ─────────────────────────────────────────────── */
let searchTimer;
$('searchInput').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    const q = $('searchInput').value.trim();
    if (q && q.length < 3) return;
    state.q = q; state.page = 1; loadProducts();
  }, 400);
});
$('statusFilter').addEventListener('change', (e) => { state.status = e.target.value; state.page = 1; loadProducts(); });
$('pageSize').addEventListener('change', (e) => { state.limit = Number(e.target.value) || 50; state.page = 1; loadProducts(); });
$('prevPage').addEventListener('click', () => { if (state.page > 1) { state.page -= 1; loadProducts(); } });
$('nextPage').addEventListener('click', () => { state.page += 1; loadProducts(); });
$('btnActivate').addEventListener('click', () => runBatch(true));
$('btnDeactivate').addEventListener('click', () => runBatch(false));
$('btnClearSelection').addEventListener('click', () => { state.selected.clear(); render(); });

$('productsBody').addEventListener('change', (e) => {
  const chk = e.target.closest('.row-check');
  if (!chk) return;
  if (chk.checked) state.selected.add(chk.dataset.id); else state.selected.delete(chk.dataset.id);
  render();
});
$('selectAll').addEventListener('change', (e) => {
  state.rows.forEach((p) => {
    const id = String(p.product_id);
    if (e.target.checked) state.selected.add(id); else state.selected.delete(id);
  });
  render();
});

bindRowContextMenu($('productsBody'), {
  rowSelector: 'tr[data-id]',
  getItems: (tr) => {
    const p = state.rows.find((r) => String(r.product_id) === tr.dataset.id);
    if (!p) return [];
    return p.is_active
      ? [{ label: 'Desativar este produto', icon: 'pause', danger: true, onSelect: () => setOne(p, false) }]
      : [{ label: 'Ativar este produto', icon: 'play', onSelect: () => setOne(p, true) }];
  },
});

createSortableTable({
  table: '#productsTable',
  defaultColumn: state.sortColumn,
  defaultDirection: state.sortDirection,
  allowedColumns: ['product_id', 'sku', 'description', 'is_active'],
  onSort: ({ column, direction }) => { state.sortColumn = column; state.sortDirection = direction; render(); },
});

loadProducts();
