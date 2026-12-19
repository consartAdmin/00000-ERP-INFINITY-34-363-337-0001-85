// ╔══════════════════════════════════════════════════════════════════════════════╗
// ║ customersSegmentsBatch.js — Segmentos de Clientes em Lote (padrão Consart)   ║
// ║ - Lista paginada no servidor (GET /api/customers/segments/batch-list)       ║
// ║ - Busca ao digitar (aceita CNPJ/CPF com máscara), filtro com/sem segmento    ║
// ║ - Seleção múltipla + aplicar segmento (POST batch-apply)                     ║
// ║ - Botão direito: aplicar só neste cliente / desvincular (POST unlink)        ║
// ╚══════════════════════════════════════════════════════════════════════════════╝

import { askConfirm, escHtml as esc, notify } from '/public/includes/js/listPage.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import { createSortableTable } from '/public/includes/js/sortableTable.js';
import { displayCpfCnpj } from '/public/includes/js/documentMask.js';

const API_BASE = (window.getApiBase?.() || window.apiBase || '').replace(/\/$/, '');
const ROUTES = Object.freeze({
  BATCH_LIST: '/api/customers/segments/batch-list',
  BATCH_APPLY: '/api/customers/segments/batch-apply',
  UNLINK: '/api/customers/segments/unlink',
  SEGMENTS_LIST: '/api/customerSegments',
});

const $ = (id) => document.getElementById(id);
const dash = '<span class="muted">—</span>';
const collator = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });

const state = {
  page: 1,
  limit: Number($('pageSize')?.value) || 50,
  total: 0,
  q: '',
  filter: 'all',
  rows: [],
  selected: new Set(),
  sortColumn: 'name',
  sortDirection: 'asc',
  loading: false,
};

async function request(url, options = {}) {
  const res = await fetch(url, { headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, ...options });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json?.ok === false) throw new Error(json?.message || json?.error || `Erro HTTP ${res.status}`);
  return json;
}

const nameOf = (c) => String(c.trade_name || c.legal_name || '').trim();
const phoneOf = (c) => String(c.mobile_number || c.phone_number || '').trim();
const segmentOf = (c) => [c.segment_code, c.segment_name].filter(Boolean).join(' — ');

function sortValue(c, col) {
  if (col === 'customer_id') return Number(c.customer_id) || 0;
  if (col === 'name') return nameOf(c);
  if (col === 'phone') return phoneOf(c);
  if (col === 'segment') return segmentOf(c);
  if (col === 'has_segment') return c.has_segment ? 0 : 1;
  return String(c[col] ?? '');
}

function sortedRows() {
  const dir = state.sortDirection === 'desc' ? -1 : 1;
  return [...state.rows].sort((a, b) => {
    const va = sortValue(a, state.sortColumn);
    const vb = sortValue(b, state.sortColumn);
    return (typeof va === 'number' ? va - vb : collator.compare(String(va), String(vb))) * dir;
  });
}

/* ── Render ──────────────────────────────────────────────── */
function render() {
  const tbody = $('customersBody');
  const rows = sortedRows();
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="8" class="text-center text-muted">${state.q ? 'Nenhum cliente encontrado para a busca.' : 'Nenhum cliente encontrado.'}</td></tr>`;
  } else {
    tbody.innerHTML = rows.map((c) => {
      const id = String(c.customer_id);
      const legal = String(c.legal_name || '').trim();
      const trade = String(c.trade_name || '').trim();
      const main = trade || legal || '-';
      const sub = legal && trade && legal !== trade ? legal : '';
      return `<tr data-id="${esc(id)}" style="white-space:nowrap;" title="Botão direito para aplicar ou desvincular">
        <td><input type="checkbox" class="row-check" data-id="${esc(id)}" ${state.selected.has(id) ? 'checked' : ''} aria-label="Selecionar cliente ${esc(id)}"></td>
        <td class="text-center">${esc(id)}</td>
        <td class="td-left" style="max-width:clamp(220px,24vw,520px);overflow:hidden;text-overflow:ellipsis;"><strong>${esc(main)}</strong>${sub ? `<div class="muted" style="font-size:.75rem;overflow:hidden;text-overflow:ellipsis;">${esc(sub)}</div>` : ''}</td>
        <td class="text-center">${c.tax_id ? esc(displayCpfCnpj(c.tax_id)) : dash}</td>
        <td class="td-left">${c.email ? esc(c.email) : dash}</td>
        <td class="text-center">${phoneOf(c) ? esc(phoneOf(c)) : dash}</td>
        <td class="td-left">${segmentOf(c) ? esc(segmentOf(c)) : dash}</td>
        <td class="text-center">${c.has_segment
          ? '<span class="summary-pill summary-pill--success">Com segmento</span>'
          : '<span class="summary-pill summary-pill--warning">Sem segmento</span>'}</td>
      </tr>`;
    }).join('');
  }

  const pages = Math.max(1, Math.ceil(state.total / state.limit));
  $('tableInfo').textContent = `${state.total.toLocaleString('pt-BR')} ${state.total === 1 ? 'cliente' : 'clientes'}`;
  $('pageInfo').textContent = `Página ${state.page} de ${pages}`;
  $('prevPage').disabled = state.page <= 1;
  $('nextPage').disabled = state.page >= pages;
  const ids = rows.map((c) => String(c.customer_id));
  $('selectAll').checked = ids.length > 0 && ids.every((id) => state.selected.has(id));
  updateSelectionInfo();
}

function updateSelectionInfo() {
  const n = state.selected.size;
  $('sumSelected').textContent = `${n} selecionado${n === 1 ? '' : 's'}`;
}

/* ── Dados ───────────────────────────────────────────────── */
async function loadSegments() {
  try {
    const data = await request(`${API_BASE}${ROUTES.SEGMENTS_LIST}?limit=500&active=true`);
    const list = data.rows || data.data || (Array.isArray(data) ? data : []);
    $('segmentSelect').innerHTML = '<option value="">Selecione um segmento…</option>' + list
      .filter((s) => (s.segment_id ?? s.id) != null)
      .map((s) => `<option value="${esc(s.segment_id ?? s.id)}">${esc([s.segment_code, s.segment_name ?? s.name].filter(Boolean).join(' — '))}</option>`)
      .join('');
  } catch (err) {
    await notify(`Não foi possível carregar os segmentos. ${esc(err.message)}`, 'warning');
  }
}

async function loadCustomers() {
  if (state.loading) return;
  state.loading = true;
  const params = new URLSearchParams();
  if (state.q) params.set('q', state.q);
  params.set('limit', String(state.limit));
  params.set('offset', String((state.page - 1) * state.limit));
  if (state.filter === 'linked') params.set('hasSegment', 'true');
  if (state.filter === 'unlinked') params.set('hasSegment', 'false');
  try {
    const data = await request(`${API_BASE}${ROUTES.BATCH_LIST}?${params}`);
    state.rows = data.rows || [];
    state.total = Number(data.total ?? state.rows.length) || 0;
    render();
  } catch (err) {
    $('customersBody').innerHTML = `<tr><td colspan="8" class="text-center text-muted">Erro ao buscar clientes: ${esc(err.message)}</td></tr>`;
  } finally {
    state.loading = false;
  }
}

/* ── Ações ───────────────────────────────────────────────── */
const selectedSegment = () => {
  const sel = $('segmentSelect');
  return { id: sel.value, label: sel.selectedOptions?.[0]?.textContent?.trim() || '' };
};

async function applySegment(ids) {
  if (!ids.length) { await notify('Marque ao menos um cliente na lista para aplicar o segmento.', 'warning'); return; }
  const seg = selectedSegment();
  if (!seg.id) { await notify('Escolha o <strong>Segmento a aplicar</strong> na barra de filtros.', 'warning'); $('segmentSelect').focus(); return; }
  const ok = await askConfirm(
    `Aplicar o segmento <strong>${esc(seg.label)}</strong> para <strong>${ids.length}</strong> cliente(s)? Quem já tem segmento terá o segmento trocado.`,
    'Aplicar segmento em lote', 'Aplicar segmento');
  if (!ok) return;
  try {
    await request(`${API_BASE}${ROUTES.BATCH_APPLY}`, {
      method: 'POST',
      body: JSON.stringify({ customerIds: ids.map(Number), segment_id: Number(seg.id) }),
    });
    await notify(`Segmento aplicado para ${ids.length} cliente(s).`, 'success');
    await loadCustomers();
  } catch (err) {
    await notify(`Não foi possível aplicar o segmento. ${esc(err.message)}`, 'error');
  }
}

async function unlink(c) {
  const ok = await askConfirm(
    `Remover o segmento do cliente <strong>${esc(nameOf(c) || c.customer_id)}</strong>${c.tax_id ? ` (${esc(displayCpfCnpj(c.tax_id))})` : ''}?`,
    'Desvincular segmento', 'Desvincular');
  if (!ok) return;
  try {
    await request(`${API_BASE}${ROUTES.UNLINK}`, { method: 'POST', body: JSON.stringify({ customer_id: Number(c.customer_id) }) });
    state.selected.delete(String(c.customer_id));
    await loadCustomers();
  } catch (err) {
    await notify(`Não foi possível remover o segmento. ${esc(err.message)}`, 'error');
  }
}

/* ── Eventos ─────────────────────────────────────────────── */
let searchTimer;
$('searchInput').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    const q = $('searchInput').value.trim();
    if (q && q.length < 3) return; // mínimo 3 caracteres
    state.q = q; state.page = 1; loadCustomers();
  }, 400);
});
$('segmentFilter').addEventListener('change', (e) => { state.filter = e.target.value; state.page = 1; loadCustomers(); });
$('pageSize').addEventListener('change', (e) => { state.limit = Number(e.target.value) || 50; state.page = 1; loadCustomers(); });
$('prevPage').addEventListener('click', () => { if (state.page > 1) { state.page -= 1; loadCustomers(); } });
$('nextPage').addEventListener('click', () => { state.page += 1; loadCustomers(); });
$('btnApply').addEventListener('click', () => applySegment([...state.selected]));
$('btnClearSelection').addEventListener('click', () => { state.selected.clear(); render(); });

$('customersBody').addEventListener('change', (e) => {
  const chk = e.target.closest('.row-check');
  if (!chk) return;
  if (chk.checked) state.selected.add(chk.dataset.id); else state.selected.delete(chk.dataset.id);
  render();
});
$('selectAll').addEventListener('change', (e) => {
  state.rows.forEach((c) => {
    const id = String(c.customer_id);
    if (e.target.checked) state.selected.add(id); else state.selected.delete(id);
  });
  render();
});

const rowOf = (tr) => state.rows.find((c) => String(c.customer_id) === tr?.dataset.id);
bindRowContextMenu($('customersBody'), {
  rowSelector: 'tr[data-id]',
  getItems: (tr) => {
    const c = rowOf(tr);
    if (!c) return [];
    const seg = selectedSegment();
    const items = [{
      label: seg.id ? `Aplicar "${seg.label}" neste cliente` : 'Aplicar segmento (escolha na barra)',
      icon: 'confirm',
      onSelect: () => applySegment([String(c.customer_id)]),
    }];
    if (c.has_segment) items.push({ label: 'Desvincular segmento', icon: 'cancel', danger: true, onSelect: () => unlink(c) });
    return items;
  },
});

createSortableTable({
  table: '#customersTable',
  defaultColumn: state.sortColumn,
  defaultDirection: state.sortDirection,
  allowedColumns: ['customer_id', 'name', 'tax_id', 'email', 'phone', 'segment', 'has_segment'],
  onSort: ({ column, direction }) => { state.sortColumn = column; state.sortDirection = direction; render(); },
});

loadSegments();
loadCustomers();
