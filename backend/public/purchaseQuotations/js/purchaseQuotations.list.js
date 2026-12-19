// ╔══════════════════════════════════════════════════════════════════════╗
// ║ purchaseQuotations.list.js — lista de Cotações de Compra             ║
// ║ Filtro no servidor (status/período/busca); ordenação e paginação na  ║
// ║ tela. Clique na linha abre o editor (purchaseQuotation.html?id=).    ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { createSortableTable } from '/public/includes/js/sortableTable.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import {
  api, notify, confirmCenter, escapeHtml, fmtMoney, fmtDate, statusPill, QUOTATION_STATUS, openPdf,
} from './purchasing.shared.js';

const $ = (s) => document.querySelector(s);
const COLS = 10;
const rowById = new Map();
const state = { rows: [], sorted: [], sortColumn: 'quotation_number', sortDirection: 'desc', page: 1, pageSize: 50 };

const editorUrl = (id) => `purchaseQuotation.html${id ? `?id=${id}` : ''}`;

function sortValue(row, col) {
  switch (col) {
    case 'quotation_number': return row.quotation_id;
    case 'items_count': case 'suppliers_count': case 'prices_count': case 'orders_count': case 'winners_total':
      return Number(row[col]) || 0;
    case 'status': return ['DRAFT', 'QUOTING', 'FINISHED', 'CANCELLED'].indexOf(row.status);
    default: return String(row[col] ?? '');
  }
}

function refresh() {
  const f = state.sortDirection === 'desc' ? -1 : 1;
  state.sorted = [...state.rows].sort((a, b) => {
    const va = sortValue(a, state.sortColumn);
    const vb = sortValue(b, state.sortColumn);
    if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * f;
    return String(va).localeCompare(String(vb), 'pt-BR', { numeric: true }) * f;
  });
  const pages = Math.max(1, Math.ceil(state.sorted.length / state.pageSize));
  state.page = Math.min(Math.max(1, state.page), pages);
  render(state.sorted.slice((state.page - 1) * state.pageSize, state.page * state.pageSize));
  const total = state.sorted.length;
  $('#qtInfo').textContent = `${total} ${total === 1 ? 'registro encontrado' : 'registros encontrados'}`;
  $('#pageInfo').textContent = `Página ${state.page} de ${pages}`;
  $('#btnPrev').disabled = state.page <= 1;
  $('#btnNext').disabled = state.page >= pages;
  const open = state.rows.filter((r) => ['DRAFT', 'QUOTING'].includes(r.status)).length;
  const fin = state.rows.filter((r) => r.status === 'FINISHED').length;
  $('#sumOpen').textContent = `${open} ${open === 1 ? 'aberta' : 'abertas'}`;
  $('#sumFinished').textContent = `${fin} ${fin === 1 ? 'finalizada' : 'finalizadas'}`;
}

function render(rows) {
  const body = $('#qtBody');
  if (!rows.length) {
    body.innerHTML = `<tr><td colspan="${COLS}">${state.rows.length ? 'Nenhuma cotação nesta página.' : 'Nenhuma cotação encontrada. Clique em "Nova cotação" para começar.'}</td></tr>`;
    return;
  }
  body.innerHTML = '';
  rowById.clear();
  rows.forEach((r) => {
    const tr = document.createElement('tr');
    const cells = r.items_count * r.suppliers_count;
    tr.innerHTML = `
      <td><b>${escapeHtml(r.quotation_number)}</b></td>
      <td class="td-left"><span style="display:block;max-width:clamp(200px,26vw,640px);overflow:hidden;text-overflow:ellipsis"><b>${escapeHtml(r.title || '(sem título)')}</b></span>${r.created_by_name ? `<small>${escapeHtml(r.created_by_name)}</small>` : ''}</td>
      <td>${fmtDate(r.quotation_date)}</td>
      <td>${fmtDate(r.response_due) || '—'}</td>
      <td>${r.items_count}</td>
      <td>${r.suppliers_count}</td>
      <td>${cells ? `${r.prices_count}/${cells}` : '—'}</td>
      <td>${r.winners_total ? fmtMoney(r.winners_total) : '—'}</td>
      <td>${r.orders_count ? `${r.orders_count} · ${fmtMoney(r.orders_total)}` : '—'}</td>
      <td>${statusPill(QUOTATION_STATUS, r.status)}</td>
`;
    tr.dataset.id = r.quotation_id;
    tr.style.whiteSpace = 'nowrap';
    rowById.set(String(r.quotation_id), r);
    body.appendChild(tr);
  });
}

async function handleAction(action, row) {
  try {
    if (action === 'open') { window.location.href = editorUrl(row.quotation_id); return; }
    if (action === 'pdf') { await openPdf(`/quotations/${row.quotation_id}/comparison-pdf`, { filename: `mapa-comparativo-${row.quotation_number}.pdf` }); return; }
    if (action === 'copy') {
      if (!await confirmCenter(`Criar uma nova cotação com os mesmos itens e fornecedores de ${row.quotation_number} (sem os preços)?`, { title: 'Duplicar cotação', confirmLabel: 'Duplicar' })) return;
      const data = await api.post(`/quotations/${row.quotation_id}/duplicate`);
      window.location.href = editorUrl(data.quotation.quotation_id);
      return;
    }
    if (action === 'delete') {
      if (!await confirmCenter(`Excluir a cotação ${row.quotation_number}? Os preços digitados serão perdidos.`, { title: 'Excluir cotação', confirmLabel: 'Excluir' })) return;
      await api.del(`/quotations/${row.quotation_id}`);
      notify('Cotação excluída.');
      await load();
    }
  } catch (error) {
    notify(error.message, 'error');
  }
}

async function load() {
  $('#qtBody').innerHTML = `<tr><td colspan="${COLS}">Carregando cotações...</td></tr>`;
  const params = new URLSearchParams();
  const q = $('#qtSearch').value.trim();
  if (q) params.set('q', q);
  if ($('#qtStatus').value) params.set('status', $('#qtStatus').value);
  if ($('#qtFrom').value) params.set('from', $('#qtFrom').value);
  if ($('#qtTo').value) params.set('to', $('#qtTo').value);
  try {
    state.rows = await api.get(`/quotations?${params}`);
  } catch (error) {
    state.rows = [];
    $('#qtBody').innerHTML = `<tr><td colspan="${COLS}">Erro ao carregar: ${escapeHtml(error.message)}</td></tr>`;
    return;
  }
  state.page = 1;
  refresh();
}

function boot() {
  $('#btnNova').addEventListener('click', () => { window.location.href = editorUrl(); });
  let searchTimer = null;
  $('#qtSearch').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(load, 350); });
  bindRowContextMenu($('#qtBody'), {
    rowSelector: 'tr[data-id]',
    onDoubleClick: (tr) => { const r = rowById.get(tr.dataset.id); if (r) handleAction('open', r); },
    getItems: (tr) => {
      const r = rowById.get(tr.dataset.id);
      if (!r) return [];
      return [
        { label: 'Abrir cotação', icon: 'edit', onSelect: () => handleAction('open', r) },
        { label: 'Mapa comparativo (PDF)', icon: 'document', onSelect: () => handleAction('pdf', r) },
        { label: 'Duplicar (sem preços)', icon: 'copy', onSelect: () => handleAction('copy', r) },
        { label: 'Excluir', icon: 'delete', danger: true, onSelect: () => handleAction('delete', r) },
      ];
    },
  });
  $('#btnLimpar').addEventListener('click', () => {
    $('#qtSearch').value = ''; $('#qtStatus').value = 'OPEN'; $('#qtFrom').value = ''; $('#qtTo').value = '';
    load();
  });
  $('#qtSearch').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); load(); } });
  ['#qtStatus', '#qtFrom', '#qtTo'].forEach((s) => $(s).addEventListener('change', load));
  $('#btnPrev').addEventListener('click', () => { state.page -= 1; refresh(); });
  $('#btnNext').addEventListener('click', () => { state.page += 1; refresh(); });
  $('#pageSize').addEventListener('change', (e) => { state.pageSize = Number(e.target.value) || 50; state.page = 1; refresh(); });
  createSortableTable({
    table: '#qtTable',
    defaultColumn: state.sortColumn,
    defaultDirection: state.sortDirection,
    allowedColumns: ['quotation_number', 'title', 'quotation_date', 'response_due', 'items_count', 'suppliers_count', 'prices_count', 'winners_total', 'orders_count', 'status'],
    onSort: ({ column, direction }) => { state.sortColumn = column; state.sortDirection = direction; state.page = 1; refresh(); },
  });
  load();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
else boot();
