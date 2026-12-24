// ╔══════════════════════════════════════════════════════════════════════╗
// ║ expenseEntries.render.js — List rendering (CONSART ERP)             ║
// ║ Path: backend/public/expenseEntries/expenseEntries.render.js         ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { state } from './expenseEntries.state.js';
import {
  $,
  badge,
  canCancel,
  canDelete,
  canPost,
  dateBR,
  documentTypeLabel,
  escapeHtml,
  formatTaxId,
  moneyBR,
} from './expenseEntries.utils.js';
import { displayCpfCnpj } from '/public/includes/js/documentMask.js';

export function renderList(pageSizeFallback = 20) {
  const tbody = $('#tbody');
  const rows = state.rows || [];
  const total = Number(state.paging?.total || 0);
  const page = Number(state.paging?.page || state.page || 1);
  const pageSize = Number(state.paging?.pageSize || pageSizeFallback);
  // Soma de todas as despesas do filtro (todas as páginas)
  const totalValue = Number(state.paging?.totalValue || 0);

  const kpiTotal = $('#kpiTotal');
  const kpiPageSum = $('#kpiPageSum');
  const tableInfo = $('#apTableInfo');

  if (kpiTotal) kpiTotal.textContent = String(total);
  if (kpiPageSum) kpiPageSum.textContent = moneyBR(totalValue);
  if (tableInfo) {
    tableInfo.textContent = `${total} registro${total === 1 ? '' : 's'} • ${moneyBR(totalValue)}`;
  }
  $('#pageInfo').textContent = `Página ${page} de ${Math.max(1, Math.ceil(total / pageSize))}`;

  if (!rows.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" class="ee-muted" style="padding:16px;">
          Nenhum registro encontrado.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = rows.map((row) => {
    const id = row.expenseEntryId;
    const document = `${row.documentNumber || '-'}${row.documentSeries ? `/${row.documentSeries}` : ''}`;
    const supplier = row.supplierName || '-';
    const supplierDocument = row.supplierDocument ? displayCpfCnpj(row.supplierDocument) : '—';
    const type = documentTypeLabel(row.documentType);
    const isPosted = String(row.status || '').toUpperCase() === 'POSTED';
    // Fornecedor em 2 linhas (nome + CNPJ/CPF com máscara); ações no botão direito
    return `
      <tr data-id="${id}" data-status="${escapeHtml(String(row.status || 'OPEN').toUpperCase())}" style="white-space:nowrap">
        <td>${id}</td>
        <td>${dateBR(row.issueDate)}</td>
        <td>${type}</td>
        <td>${escapeHtml(document)}</td>
        <td class="td-left" title="${escapeHtml(supplier)}" style="max-width:clamp(220px,30vw,640px);overflow:hidden;text-overflow:ellipsis">
          <div style="overflow:hidden;text-overflow:ellipsis">${escapeHtml(supplier)}</div>
          <small class="muted">${escapeHtml(supplierDocument)}</small>
        </td>
        <td class="ee-right">${moneyBR(row.totalExpenseValue)}</td>
        <td>${badge(row.status)}</td>
      </tr>
    `;
  }).join('');
}
