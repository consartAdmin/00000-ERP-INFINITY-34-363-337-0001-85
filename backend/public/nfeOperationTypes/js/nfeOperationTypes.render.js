// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: nfeOperationTypes.render.js                                    ║
// ║ MODULE: Operações Fiscais da NF-e — Render (lista + rodapé)          ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { actionIconsHtml } from '/public/includes/js/actionIcons.js';

const COLUMNS = 9;
const $ = (selector) => document.querySelector(selector);
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const messageRow = (text) => `<tr><td colspan="${COLUMNS}">${escapeHtml(text)}</td></tr>`;

const yesNoPill = (value) => (value
  ? '<span class="summary-pill summary-pill--primary">Sim</span>'
  : '<span class="summary-pill">Não</span>');

const statusPill = (active) => (active
  ? '<span class="summary-pill summary-pill--success">Ativa</span>'
  : '<span class="summary-pill summary-pill--danger">Inativa</span>');

const cfopCell = (value) => (value ? `<b>${escapeHtml(value)}</b>` : '—');

export function renderTable(rows, { hasAny, onAction }) {
  const body = $('#opBody');
  if (!body) return;

  if (!rows.length) {
    body.innerHTML = messageRow(hasAny ? 'Nenhuma operação encontrada com esses filtros.' : 'Nenhuma operação cadastrada.');
    return;
  }

  body.innerHTML = '';
  rows.forEach((row) => {
    const active = row.active !== false;
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${escapeHtml(row.operation_type_id)}</td>
      <td><b>${escapeHtml(row.code)}</b></td>
      <td class="td-left"><b>${escapeHtml(row.name || '(sem nome)')}</b>${row.nature_operation
        ? `<br><small>${escapeHtml(row.nature_operation)}</small>` : ''}</td>
      <td>${cfopCell(row.cfop_internal)}</td>
      <td>${cfopCell(row.cfop_interstate)}</td>
      <td>${yesNoPill(row.generates_receivable)}</td>
      <td>${yesNoPill(row.moves_stock)}</td>
      <td>${statusPill(active)}</td>
      <td>${actionIconsHtml([
        { action: 'edit', title: 'Editar', attrs: { 'data-action': 'edit' } },
        { action: 'copy', title: 'Duplicar', attrs: { 'data-action': 'copy' } },
        active
          ? { action: 'pause', title: 'Desativar', attrs: { 'data-action': 'toggle' } }
          : { action: 'play', title: 'Reativar', attrs: { 'data-action': 'toggle' } },
        { action: 'delete', title: 'Excluir', attrs: { 'data-action': 'delete' } },
      ])}</td>`;

    tr.addEventListener('click', (event) => {
      const button = event.target.closest('[data-action]');
      if (button) event.stopPropagation();
      onAction(button?.dataset.action || 'edit', row);
    });
    body.appendChild(tr);
  });
}

export function renderFooter({ allRows, filteredRows, page, pageSize }) {
  const total = filteredRows.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);

  const info = $('#apTableInfo');
  if (info) {
    info.textContent = total > pageSize
      ? `${start}–${end} de ${plural(total, 'registro', 'registros')}`
      : plural(total, 'registro encontrado', 'registros encontrados');
  }
  if ($('#paginacaoInfo')) $('#paginacaoInfo').textContent = `Página ${page} de ${totalPages}`;
  if ($('#btnPrev')) $('#btnPrev').disabled = page <= 1;
  if ($('#btnNext')) $('#btnNext').disabled = page >= totalPages;

  // Selos: contam todas as operações (não só o filtro de status)
  const activeCount = allRows.filter((row) => row.active !== false).length;
  const missingCfop = allRows.filter((row) => row.active !== false && !row.cfop_internal && !row.cfop_interstate).length;
  if ($('#sumActive')) $('#sumActive').textContent = plural(activeCount, 'ativa', 'ativas');
  if ($('#sumInactive')) $('#sumInactive').textContent = plural(allRows.length - activeCount, 'inativa', 'inativas');
  const sumMissing = $('#sumMissingCfop');
  if (sumMissing) {
    // summary-pill ignora [hidden]: usar style.display
    sumMissing.textContent = `${missingCfop} ativa${missingCfop === 1 ? '' : 's'} sem CFOP`;
    sumMissing.style.display = missingCfop ? '' : 'none';
  }
}

export function renderMessage(text) {
  const body = $('#opBody');
  if (body) body.innerHTML = messageRow(text);
}
