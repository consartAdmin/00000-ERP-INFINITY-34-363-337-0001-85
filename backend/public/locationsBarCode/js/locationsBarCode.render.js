// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: locationsBarCode.render.js                                   ║
// ║ MODULE: Locations Barcode — Render                                 ║
// ║ CONSART ERP · Frontend · ESM                                       ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { state } from './locationsBarCode.state.js';
import { $, escapeHtml } from './locationsBarCode.utils.js';

export function findRowById(id) {
  return state.cacheBarcodes.find((row) => String(row.id) === String(id)) || null;
}

export function getTotalPages() {
  return Math.max(1, Math.ceil(state.filteredBarcodes.length / state.pageSize));
}

const collator = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });

function sortRows(rows) {
  const col = state.sortColumn;
  const dir = state.sortDirection === 'desc' ? -1 : 1;
  return [...rows].sort((a, b) => {
    if (col === 'id') return (Number(a.id) - Number(b.id)) * dir;
    if (col === 'active') return ((a.active ? 0 : 1) - (b.active ? 0 : 1)) * dir;
    return collator.compare(String(a[col] ?? ''), String(b[col] ?? '')) * dir;
  });
}

export function getPaginatedRows() {
  const start = (state.currentPage - 1) * state.pageSize;
  return sortRows(state.filteredBarcodes).slice(start, start + state.pageSize);
}

export function renderRow(row) {
  const checked = state.selectedIds.has(Number(row.id)) ? 'checked' : '';
  const pill = row.active
    ? '<span class="summary-pill summary-pill--success">Ativo</span>'
    : '<span class="summary-pill summary-pill--danger">Inativo</span>';
  return `<tr data-row-id="${escapeHtml(row.id)}" style="white-space:nowrap;" title="Duplo clique para ver detalhes · botão direito para mais ações">
    <td><input type="checkbox" class="row-check" data-id="${escapeHtml(row.id)}" ${checked} aria-label="Selecionar"></td>
    <td class="text-center">${escapeHtml(row.id)}</td>
    <td class="td-left"><strong>${escapeHtml(row.barcode)}</strong></td>
    <td class="td-left">${escapeHtml(row.local)}</td>
    <td class="text-center">${escapeHtml(row.corredor)}</td>
    <td class="text-center">${escapeHtml(row.prateleira)}</td>
    <td class="text-center">${escapeHtml(row.bandeja)}</td>
    <td class="text-center">${row.position ? escapeHtml(row.position) : '<span class="muted">—</span>'}</td>
    <td class="text-center">${pill}</td>
  </tr>`;
}

export function renderTable() {
  const tbody = $('#tableBody');
  if (!tbody) return;
  const rows = getPaginatedRows();
  tbody.innerHTML = rows.length
    ? rows.map(renderRow).join('')
    : '<tr><td colspan="9" class="text-center text-muted">Nenhum registro encontrado.</td></tr>';
  updatePaginationInfo();
  updateTotalInfo();
}

export function setTableLoading() {
  const tbody = $('#tableBody');
  if (tbody) tbody.innerHTML =
    '<tr><td colspan="9" class="text-center text-muted">Carregando...</td></tr>';
}

export function setTableError(message) {
  const tbody = $('#tableBody');
  if (tbody) tbody.innerHTML =
    `<tr><td colspan="9" class="text-center text-muted">Erro: ${escapeHtml(message)}</td></tr>`;
}

export function updatePaginationInfo() {
  const info = $('#pageInfo');
  if (info) info.textContent = `Página ${state.currentPage} de ${getTotalPages()}`;
}

export function updateTotalInfo() {
  const count = state.filteredBarcodes.length;
  const text = `${count.toLocaleString('pt-BR')} ${count === 1 ? 'registro' : 'registros'}`;
  const info = $('#apTableInfo');
  if (info) info.textContent = text;
  const selected = $('#sumSelected');
  if (selected) {
    const n = state.selectedIds.size;
    selected.textContent = `${n} selecionado${n === 1 ? '' : 's'}`;
    selected.style.display = n ? '' : 'none';
  }
}

export function highlightRow(id) {
  const row = document.querySelector(`[data-row-id="${CSS.escape(String(id))}"]`);
  if (!row) return;
  row.scrollIntoView({ behavior: 'smooth', block: 'center' });
  row.style.outline = '3px solid #2563eb';
  setTimeout(() => { row.style.outline = ''; }, 1800);
}

