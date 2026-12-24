// grades.render.js — tabela (status em summary-pill; ações no botão direito/duplo clique)
import { elements, state } from './grades.state.js';
import { escapeHtml as esc } from './grades.utils.js';

const COLS = 4;
const statusPill = (active) => (active
  ? '<span class="summary-pill summary-pill--success">Ativa</span>'
  : '<span class="summary-pill summary-pill--danger">Inativa</span>');

const renderRow = (row) => `
  <tr data-id="${esc(row.grade_id)}" title="Duplo clique para editar · botão direito para mais ações">
    <td>${esc(row.grade_id)}</td>
    <td class="td-left"><strong>${esc(row.grade || '—')}</strong></td>
    <td class="td-left">${row.description ? esc(row.description) : '<span class="muted">—</span>'}</td>
    <td>${statusPill(row.is_active !== false)}</td>
  </tr>`;

export function renderTable() {
  const total = state.filteredRows.length;
  const totalPages = Math.max(1, Math.ceil(total / state.pageSize));
  if (state.page > totalPages) state.page = totalPages;
  const start = (state.page - 1) * state.pageSize;
  const rows = state.filteredRows.slice(start, start + state.pageSize);

  elements.listaGrades.innerHTML = rows.length
    ? rows.map(renderRow).join('')
    : `<tr><td colspan="${COLS}" class="text-center text-muted">Nenhuma grade encontrada.</td></tr>`;
  elements.apTableInfo.textContent = `${total} ${total === 1 ? 'registro' : 'registros'}`;
  elements.infoPagina.textContent = `Página ${state.page} de ${totalPages}`;
  elements.pagAnterior.disabled = state.page <= 1;
  elements.pagProxima.disabled = state.page >= totalPages;
}

export function renderError(message) {
  elements.listaGrades.innerHTML = `<tr><td colspan="${COLS}" class="text-center text-muted">${esc(message)}</td></tr>`;
}
