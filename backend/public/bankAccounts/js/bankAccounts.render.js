'use strict';
// bankAccounts.render.js — tabela (situação em summary-pill; ações no botão direito / duplo clique)
import { $ } from './bankAccounts.utils.js';
import { state } from './bankAccounts.state.js';
import { escHtml as esc, statusPill } from '/public/includes/js/listPage.js';
const LABELS = { ASAAS: 'Asaas', MANUAL: 'Manual', OTHER_API: 'Outra API', AUTOMATIC: 'Automático', NONE: 'Sem boleto' };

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

export function renderBankAccounts(items) {
  const tbody = $('#bankAccountsTableBody');
  const sorted = sortItems(items);
  const total = sorted.length;
  state.totalPages = Math.max(1, Math.ceil(total / state.pageSize));
  state.page = Math.min(Math.max(1, state.page), state.totalPages);
  const start = (state.page - 1) * state.pageSize;
  const visibleItems = sorted.slice(start, start + state.pageSize);
  tbody.innerHTML = visibleItems.length
    ? visibleItems.map((item) => {
      const account = [item.account_number, item.account_digit].filter(Boolean).join('-') || '—';
      return `
      <tr data-id="${esc(item.id)}" title="Duplo clique para editar · botão direito para mais ações">
        <td>${esc(item.id)}</td>
        <td class="td-left"><strong>${esc(item.name)}</strong></td>
        <td class="td-left">${esc(item.bank_name || '—')}</td>
        <td>${esc(item.agency || '—')}</td>
        <td>${esc(account)}</td>
        <td>${esc(LABELS[item.integration_provider] || item.integration_provider || '—')}</td>
        <td>${esc(LABELS[item.boleto_mode] || item.boleto_mode || '—')}</td>
        <td>${item.is_default ? '<span class="summary-pill summary-pill--info">Padrão</span>' : '<span class="muted">—</span>'}</td>
        <td>${statusPill(item.is_active, 'Ativa', 'Inativa')}</td>
      </tr>`;
    }).join('')
    : '<tr><td colspan="9" class="text-center text-muted">Nenhuma conta bancária encontrada.</td></tr>';
  $('#apTableInfo').textContent = `${total} ${total === 1 ? 'registro' : 'registros'}`;
  $('#apPageInfo').textContent = `Página ${state.page} de ${state.totalPages}`;
  $('#btnPreviousPage').disabled = state.page <= 1;
  $('#btnNextPage').disabled = state.page >= state.totalPages;
  $('#apRowsPerPage').value = String(state.pageSize);
}
