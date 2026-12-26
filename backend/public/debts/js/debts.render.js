// js/debts.table.js
'use strict';

import { els } from './debts.config.js';
import { state } from './debts.state.js';
import { API_BASE, fetchJSON } from './debts.api.js';
import {
  buildQuery,
  escapeHtml,
  formatDate,
  formatMoney,
  getStatusBadge,
  toNumber,
  showToast
} from './debts.utils.js';
import { getFilters } from './debts.filters.js';
import { getDebtTypeName } from './debts.types.js';
import { actionIconsHtml } from '/public/includes/js/actionIcons.js';
import { displayCpfCnpj } from '/public/includes/js/documentMask.js';

// "pagas/total", ex.: 1/3
function formatInstallments(row) {
  const total = Math.max(Number(row.installments_count || row.installment_total || 1), 1);
  const paid = Math.max(Number(row.installments_paid || 0), 0);
  return `${paid}/${total}`;
}

// Valores distintos das parcelas, um por linha (parcelas variáveis); sem lista, usa a média
function formatInstallmentAmounts(row) {
  const amounts = Array.isArray(row.installment_amounts) && row.installment_amounts.length
    ? row.installment_amounts
    : [row.installment_avg_amount];
  // Destaca o valor da próxima parcela a pagar
  const next = row.next_installment_amount != null ? toNumber(row.next_installment_amount) : null;
  let marked = false;
  return amounts.map((value) => {
    const text = escapeHtml(formatMoney(value));
    if (!marked && amounts.length > 1 && next != null && Math.abs(toNumber(value) - next) < 0.005) {
      marked = true;
      return `<strong title="Valor da próxima parcela">${text}</strong>`;
    }
    return text;
  }).join('<br>');
}

// Próxima parcela em aberto; em vermelho com "N em atraso" quando há parcelas vencidas
function formatNextDue(row) {
  const due = row.next_due_date || (toNumber(row.open_amount) > 0 ? row.due_date : null);
  if (!due) return '<span class="text-muted">-</span>';
  const overdue = Number(row.overdue_installments || 0);
  const total = Math.max(Number(row.installments_count || row.installment_total || 1), 1);
  if (overdue > 0) {
    const label = overdue === 1 ? '1 parcela em atraso' : `${overdue} parcelas em atraso`;
    return `<span class="money-danger">${escapeHtml(formatDate(due))}</span><br><small class="money-danger" title="Em atraso: ${escapeHtml(formatMoney(row.overdue_amount))}">${label}</small>`;
  }
  const n = row.next_installment_number;
  return `${escapeHtml(formatDate(due))}${n && total > 1 ? `<br><small>Parcela ${escapeHtml(n)}/${total}</small>` : ''}`;
}

export function renderTable() {
  const rows = Array.isArray(state.rows) ? state.rows : [];
  const currentPage = Math.max(Number(state.page || 1), 1);
  const totalPages = Math.max(Number(state.pages || 1), 1);
  const totalRecords = Math.max(Number(state.total || 0), 0);

  if (!els.tableBody) {
    console.error('[debts.table] Elemento #tableBody não encontrado.');
    return;
  }

  if (!rows.length) {
    els.tableBody.innerHTML = `
      <tr>
        <td colspan="11" class="empty-row">
          Nenhuma dívida encontrada.
        </td>
      </tr>
    `;
  } else {
    els.tableBody.innerHTML = rows.map((row) => {
      const debtId = escapeHtml(row.id || row.debt_id || '');
      const description = escapeHtml(row.description || '');
      const paidAmount = toNumber(row.paid_amount);
      const status = String(row.status || '').toUpperCase();
      const isOverdue = status !== 'PAGO' && (status === 'VENCIDO' || Number(row.overdue_installments || 0) > 0);

      return `
        <tr data-id="${debtId}" data-description="${description}" title="Duplo clique edita · botão direito: mais ações">
          <td>
            ${escapeHtml(row.code || row.id || row.debt_id || '-')}
          </td>

          <td class="td-left debt-col-desc">
            ${description || '-'}
          </td>

          <td class="td-left debt-col-creditor">
            ${escapeHtml(row.creditor_name || '-')}${row.creditor_document ? `<br><small>${escapeHtml(displayCpfCnpj(row.creditor_document))}</small>` : ''}
          </td>

          <td>
            ${escapeHtml(getDebtTypeName(row.debt_type) || '-')}
          </td>

          <td>
            ${formatNextDue(row)}
          </td>

          <td>
            ${escapeHtml(formatInstallments(row))}
          </td>

          <td>
            ${formatInstallmentAmounts(row)}
          </td>

          <td>
            ${escapeHtml(formatMoney(row.original_amount))}
          </td>

          <td class="${paidAmount > 0 ? 'money-success' : ''}">
            ${escapeHtml(formatMoney(row.paid_amount))}
          </td>

          <td class="${isOverdue ? 'money-danger' : ''}">
            ${escapeHtml(formatMoney(row.open_amount))}
          </td>

          <td>
            ${getStatusBadge(isOverdue ? 'VENCIDO' : row.status)}
          </td>

          <td class="row-actions-cell" style="display:none">
            ${actionIconsHtml([
              { action: 'edit', title: 'Editar dívida', attrs: { 'data-action': 'edit', 'data-id': row.id || row.debt_id || '' } },
              { action: 'payment', title: 'Pagamentos', attrs: { 'data-action': 'payments', 'data-id': row.id || row.debt_id || '', 'data-description': row.description || '' } },
              { action: 'delete', title: 'Excluir dívida', attrs: { 'data-action': 'delete', 'data-id': row.id || row.debt_id || '' } },
            ])}
          </td>
        </tr>
      `;
    }).join('');
  }

  if (els.apTableInfo) {
    els.apTableInfo.textContent =
      `${totalRecords} ${totalRecords === 1 ? 'registro' : 'registros'}`;
  }

  if (els.pageInfo) {
    els.pageInfo.textContent =
      `Página ${currentPage} de ${totalPages}`;
  }

  if (els.pageSize && String(els.pageSize.value) !== String(state.limit)) {
    const hasOption = Array.from(els.pageSize.options)
      .some((option) => Number(option.value) === state.limit);
    if (hasOption) els.pageSize.value = String(state.limit);
  }

  if (els.btnPrevPage) {
    els.btnPrevPage.disabled =
      state.loading || currentPage <= 1;
  }

  if (els.btnNextPage) {
    els.btnNextPage.disabled =
      state.loading || currentPage >= totalPages;
  }
}

export async function loadDebts() {
  try {
    state.loading = true;

    if (els.btnPrevPage) {
      els.btnPrevPage.disabled = true;
    }

    if (els.btnNextPage) {
      els.btnNextPage.disabled = true;
    }

    els.tableBody.innerHTML = `
      <tr>
        <td colspan="11" class="empty-row">
          Carregando dívidas...
        </td>
      </tr>
    `;

    const qs = buildQuery(getFilters());
    const url = qs
      ? `${API_BASE}/debts?${qs}`
      : `${API_BASE}/debts`;

    const data = await fetchJSON(url);

    const payload = data?.data && typeof data.data === 'object' ? data.data : data;
    const pagination = payload?.pagination || payload?.meta || {};

    state.rows = Array.isArray(payload?.rows)
      ? payload.rows
      : Array.isArray(payload?.items)
        ? payload.items
        : Array.isArray(payload?.results)
          ? payload.results
          : [];

    state.page = Math.max(Number(payload?.page ?? pagination?.page ?? state.page), 1);
    state.limit = Math.max(Number(payload?.limit ?? payload?.pageSize ?? pagination?.limit ?? pagination?.pageSize ?? state.limit), 1);
    state.total = Math.max(Number(payload?.total ?? payload?.count ?? pagination?.total ?? state.rows.length), 0);
    state.pages = Math.max(Number(payload?.pages ?? payload?.totalPages ?? pagination?.pages ?? pagination?.totalPages ?? Math.ceil(state.total / state.limit)), 1);
  } catch (error) {
    console.error('[debts] loadDebts', error);

    state.rows = [];
    state.total = 0;
    state.pages = 1;

    els.tableBody.innerHTML = `
      <tr>
        <td colspan="11" class="empty-row">
          Erro ao carregar dívidas.
        </td>
      </tr>
    `;

    showToast(
      error?.message || 'Erro ao carregar dívidas.',
      'error'
    );
  } finally {
    state.loading = false;
    renderTable();
  }
}
