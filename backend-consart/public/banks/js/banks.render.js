'use strict';
// banks.render.js — tabela (situação em summary-pill; ações no botão direito / duplo clique)
import { $ } from './banks.utils.js';
import { state } from './banks.state.js';
import { escHtml as esc, statusPill } from '/public/includes/js/listPage.js';

// Ordenação no navegador (colunas com data-sort-column)
export function sortItems(items) {
  const { sortColumn: col, sortDirection: dir } = state;
  if (!col) return items;
  const factor = dir === 'desc' ? -1 : 1;
  return [...items].sort((a, b) => {
    const va = a[col]; const vb = b[col];
    if (typeof va === 'number' || typeof vb === 'number' || typeof va === 'boolean') return (Number(va) - Number(vb)) * factor;
    return String(va ?? '').localeCompare(String(vb ?? ''), 'pt-BR', { numeric: true }) * factor;
  });
}

export function renderBanks(items) {
  const tbody = $('#banksTableBody');
  const sorted = sortItems(items);
  const total = sorted.length;
  state.totalPages = Math.max(1, Math.ceil(total / state.pageSize));
  state.page = Math.min(Math.max(1, state.page), state.totalPages);
  const start = (state.page - 1) * state.pageSize;
  const visibleItems = sorted.slice(start, start + state.pageSize);
  tbody.innerHTML = visibleItems.length
    ? visibleItems.map((item) => `
      <tr data-id="${esc(item.id)}" title="Duplo clique para editar · botão direito para mais ações">
        <td>${esc(item.id)}</td>
        <td>${esc(item.code || '—')}</td>
        <td class="td-left"><strong>${esc(item.name)}</strong></td>
        <td>${statusPill(item.is_active)}</td>
      </tr>`).join('')
    : '<tr><td colspan="4" class="text-center text-muted">Nenhum banco encontrado.</td></tr>';
  $('#apTableInfo').textContent = `${total} ${total === 1 ? 'registro' : 'registros'}`;
  $('#apPageInfo').textContent = `Página ${state.page} de ${state.totalPages}`;
  $('#btnPreviousPage').disabled = state.page <= 1;
  $('#btnNextPage').disabled = state.page >= state.totalPages;
  $('#apRowsPerPage').value = String(state.pageSize);
}
