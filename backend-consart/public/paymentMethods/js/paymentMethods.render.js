// Payment Methods — table and pagination rendering

'use strict';

import { GAP_FIELDS, SELECTORS, TABLE_COLUMNS } from './paymentMethods.config.js';
import {
  getTotalPages,
  getVisibleRows,
  paymentMethodsState,
} from './paymentMethods.state.js';
import { $, escapeHtml, normalizePaymentMethod, prettyDate } from './paymentMethods.utils.js';

export function renderPaymentMethods() {
  const rows = getVisibleRows();
  const tbody = $(SELECTORS.tableBody);
  if (!tbody) return;

  if (!rows.length) {
    renderTableMessage('Nenhuma forma de pagamento cadastrada.');
    renderPagination();
    return;
  }

  tbody.innerHTML = rows.map(raw => {
    const row = normalizePaymentMethod(raw);
    const gaps = formatGaps(row);
    return `
      <tr data-id="${escapeHtml(row.id)}" data-active="${row.active}">
        <td>${escapeHtml(row.id)}</td>
        <td class="pm-left" title="${escapeHtml(row.name)}">${escapeHtml(row.name)}</td>
        <td>${escapeHtml(row.type)}</td>
        <td>${escapeHtml(row.installments)}</td>
        <td>${escapeHtml(row.nfe_tpag)}</td>
        <td class="pm-left${gaps ? '' : ' pm-muted'}" title="${escapeHtml(gaps)}">${escapeHtml(gaps || '—')}</td>
        <td>${row.active
          ? '<span class="badge badge-ok">Ativa</span>'
          : '<span class="badge badge-no">Inativa</span>'}</td>
        <td>${row.updated_at ? escapeHtml(prettyDate(row.updated_at)) : ''}</td>
      </tr>
    `;
  }).join('');

  renderPagination();
}

export function renderTableMessage(message) {
  const tbody = $(SELECTORS.tableBody);
  if (!tbody) return;
  tbody.innerHTML = `
    <tr>
      <td colspan="${TABLE_COLUMNS}" class="loading-cell">${escapeHtml(message)}</td>
    </tr>
  `;
}

export function renderPagination() {
  const total = paymentMethodsState.filteredRows.length;
  const totalPages = getTotalPages();
  const info = $(SELECTORS.tableInfo);
  const pageInfo = $(SELECTORS.pageInfo);
  const previous = $(SELECTORS.previousButton);
  const next = $(SELECTORS.nextButton);

  if (info) info.textContent = `${total} ${total === 1 ? 'Registro' : 'Registros'}`;
  if (pageInfo) pageInfo.textContent = `Página ${paymentMethodsState.page} de ${totalPages}`;
  if (previous) previous.disabled = paymentMethodsState.page <= 1;
  if (next) next.disabled = paymentMethodsState.page >= totalPages;
}

// Prazos das parcelas em uma coluna só: "0 / 30 / 60" (até o número de parcelas)
export function formatGaps(row) {
  const count = Math.min(Math.max(Number(row.installments) || 1, 1), GAP_FIELDS.length);
  return GAP_FIELDS.slice(0, count).map(field => Number(row[field]) || 0).join(' / ');
}
