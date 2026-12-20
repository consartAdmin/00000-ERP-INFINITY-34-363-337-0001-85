// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: modulePasswords.render.js                                     ║
// ║ MODULE: Senhas dos Módulos — Render                                 ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { state } from './modulePasswords.state.js';
import { $, escapeHtml, fmtDateTime } from './modulePasswords.utils.js';

function badge(ok, okText, offText) {
  return ok
    ? `<span class="module-passwords-badge module-passwords-badge--ok">${okText}</span>`
    : `<span class="module-passwords-badge module-passwords-badge--muted">${offText}</span>`;
}

export const sortState = { column: 'module_code', direction: 'asc' };

function filteredRows() {
  const term = state.search.trim().toLocaleLowerCase('pt-BR');
  const rows = !term ? state.rows : state.rows.filter((row) =>
    [row.module_code, row.action_code, row.description]
      .some((value) => String(value ?? '').toLocaleLowerCase('pt-BR').includes(term))
  );
  const { column, direction } = sortState;
  const dir = direction === 'desc' ? -1 : 1;
  const val = (r) => (column === 'module_password_id' ? Number(r[column]) : String(r[column] ?? '').toLowerCase());
  return [...rows].sort((a, b) => (val(a) < val(b) ? -dir : val(a) > val(b) ? dir : 0));
}

export function renderTable() {
  const tbody = $('#tbody');
  const rows = filteredRows();

  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="8">Nenhuma senha cadastrada.</td></tr>';
  } else {
    tbody.innerHTML = rows.map((row) => {
      const id = escapeHtml(row.module_password_id);
      return `
        <tr data-id="${id}">
          <td>${id}</td>
          <td class="mp-left">${escapeHtml(row.module_code)}</td>
          <td class="mp-left">${escapeHtml(row.action_code)}</td>
          <td class="mp-left col-description" title="${escapeHtml(row.description || '')}">${escapeHtml(row.description || '—')}</td>
          <td>${badge(row.has_password, 'Definida', 'Não definida')}</td>
          <td>${badge(row.is_active, 'Ativa', 'Inativa')}</td>
          <td>${escapeHtml(fmtDateTime(row.updated_at))}</td>
          <td>${escapeHtml(row.updated_by ?? '—')}</td>
        </tr>`;
    }).join('');
  }

  const total = state.rows.length;
  $('#tableInfo').textContent = rows.length === total
    ? `${total} registro${total === 1 ? '' : 's'}`
    : `${rows.length} de ${total} registros`;
}
