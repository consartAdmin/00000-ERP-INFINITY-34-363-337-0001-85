// ╔══════════════════════════════════════════════════════════════════════╗
// ║ productsComposition.init.js — Produtos Industrializados (lista)      ║
// ║ Editar/Novo abrem o cadastro do produto na aba 🏭 Composição.        ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import { createSortableTable } from '/public/includes/js/sortableTable.js';
import { openProductsModalSearch } from '/public/modalsSearch/productsModalSearch.js';

const BASE = '/api/products-composition';
const $ = (s) => document.querySelector(s);

const state = {
  all: [], filtered: [], page: 1, pageSize: 50,
  sortColumn: 'description', sortDirection: 'asc',
};

function token() {
  for (const k of ['token', 'auth_token', 'authToken', 'accessToken', 'access_token', 'jwt']) {
    const v = localStorage.getItem(k) || sessionStorage.getItem(k);
    if (v) return v.replace(/^Bearer\s+/i, '').trim();
  }
  return null;
}

async function req(url) {
  const t = token();
  const res = await fetch(url, {
    cache: 'no-store',
    credentials: 'include',
    headers: { Accept: 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.ok === false) throw new Error(data.error || data.message || `HTTP ${res.status}`);
  return data;
}

const esc = (v) => String(v ?? '').replace(/[&<>'"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
const money = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const qty = (v) => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });

function editUrl(code) {
  return `/public/editProducts/editProducts.html?product_code=${encodeURIComponent(code)}&tab=composicao`;
}

function applyFilters() {
  const q = String($('#pcSearch').value || '').trim().toUpperCase();
  const active = $('#pcFilterActive').value;

  state.filtered = state.all.filter((r) => {
    if (active !== 'all' && String(r.is_active !== false) !== active) return false;
    if (!q) return true;
    return [r.product_code, r.description, r.components_text].some((v) => String(v || '').toUpperCase().includes(q));
  });

  const dir = state.sortDirection === 'desc' ? -1 : 1;
  const col = state.sortColumn;
  state.filtered.sort((a, b) => {
    const x = a[col]; const y = b[col];
    if (typeof x === 'number' || typeof y === 'number') return (Number(x || 0) - Number(y || 0)) * dir;
    return String(x ?? '').localeCompare(String(y ?? ''), 'pt-BR', { numeric: true }) * dir;
  });
}

function render() {
  applyFilters();
  const total = state.filtered.length;
  const pages = Math.max(1, Math.ceil(total / state.pageSize));
  state.page = Math.min(state.page, pages);
  const rows = state.filtered.slice((state.page - 1) * state.pageSize, state.page * state.pageSize);

  const body = $('#pcBody');
  if (!rows.length) {
    body.innerHTML = `<tr><td colspan="7" class="muted" style="padding:14px">${
      state.all.length ? 'Nenhum produto encontrado com esses filtros.'
        : 'Nenhum produto industrializado ainda. Clique em ＋ para escolher o produto e montar a composição.'
    }</td></tr>`;
  } else {
    body.innerHTML = rows.map((r) => `
      <tr data-code="${esc(r.product_code)}" style="white-space:nowrap;" title="Duplo clique para editar a composição · botão direito para mais ações">
        <td><b>${esc(r.product_code)}</b></td>
        <td class="td-left"><b>${esc(r.description || '(produto não encontrado)')}</b></td>
        <td class="td-left pc-comp" title="${esc(r.components_text)}" style="max-width:clamp(220px,34vw,760px);overflow:hidden;text-overflow:ellipsis;">${esc(r.components_text)}</td>
        <td class="num">${r.components}</td>
        <td class="num"><b>${money(r.cost_price)}</b></td>
        <td class="num">${qty(r.available_qty)}</td>
        <td><span class="summary-pill ${r.is_active !== false ? 'summary-pill--success' : 'summary-pill--danger'}">${r.is_active !== false ? 'Ativo' : 'Inativo'}</span></td>
      </tr>`).join('');
  }

  $('#pcTableInfo').textContent = `${total} registro${total === 1 ? '' : 's'} encontrado${total === 1 ? '' : 's'}`;
  $('#sumActive').textContent = `${state.all.filter((r) => r.is_active !== false).length} ativos`;
  $('#sumNoStock').textContent = `${state.all.filter((r) => !(Number(r.available_qty) > 0)).length} sem matéria-prima`;
  $('#paginacaoInfo').textContent = `Página ${state.page} de ${pages}`;
  $('#btnPrev').disabled = state.page <= 1;
  $('#btnNext').disabled = state.page >= pages;
}

async function load() {
  $('#pcBody').innerHTML = '<tr><td colspan="7" class="muted" style="padding:14px">Carregando...</td></tr>';
  try {
    const data = await req(BASE);
    state.all = Array.isArray(data.rows) ? data.rows : [];
  } catch (err) {
    state.all = [];
    $('#pcBody').innerHTML = `<tr><td colspan="7" class="muted" style="padding:14px">Falha ao carregar: ${esc(err.message)}</td></tr>`;
    return;
  }
  render();
}

function init() {
  $('#pcSearch').addEventListener('input', () => { state.page = 1; render(); });
  $('#pcFilterActive').addEventListener('change', () => { state.page = 1; render(); });
  $('#btnPrev').addEventListener('click', () => { state.page -= 1; render(); });
  $('#btnNext').addEventListener('click', () => { state.page += 1; render(); });
  $('#pageSize').addEventListener('change', (e) => { state.pageSize = Number(e.target.value) || 50; state.page = 1; render(); });

  $('#btnNovo').addEventListener('click', () => {
    openProductsModalSearch({
      apiBase: '',
      onPick: (p) => {
        const code = String(p?.sku || p?.product_code || '').trim();
        if (code) window.location.href = editUrl(code);
      },
    });
  });

  // Sem coluna Ações: duplo clique abre a composição; botão direito com as ações.
  bindRowContextMenu($('#pcBody'), {
    rowSelector: 'tr[data-code]',
    onDoubleClick: (tr) => { window.location.href = editUrl(tr.dataset.code); },
    getItems: (tr) => [
      { label: 'Editar composição', icon: 'edit', onSelect: () => { window.location.href = editUrl(tr.dataset.code); } },
      { label: 'Abrir em nova aba', icon: 'link', onSelect: () => window.open(editUrl(tr.dataset.code), '_blank') },
    ],
  });

  try {
    createSortableTable({
      table: '#pcTable',
      defaultColumn: state.sortColumn,
      defaultDirection: state.sortDirection,
      allowedColumns: ['product_code', 'description', 'components', 'cost_price', 'available_qty', 'is_active'],
      onSort: ({ column, direction }) => {
        state.sortColumn = column; state.sortDirection = direction; state.page = 1; render();
      },
    });
  } catch (err) {
    console.warn('[productsComposition] sortableTable:', err);
  }

  load();
}

document.addEventListener('DOMContentLoaded', init);
