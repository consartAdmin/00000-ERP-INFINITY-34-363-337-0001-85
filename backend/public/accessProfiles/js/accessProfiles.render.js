// ╔══════════════════════════════════════════════════════════════════════╗
// ║ accessProfiles.render.js                                            ║
// ║ Renderização da tabela de perfis                                    ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { PERMISSION_KEYS, SELECTORS } from './accessProfiles.config.js';
import { $, escapeHtml } from './accessProfiles.utils.js';

const COLSPAN = 11;

function renderMessage(message, className) {
  const tbody = $(SELECTORS.tableBody);
  if (tbody) {
    tbody.innerHTML = `
      <tr>
        <td colspan="${COLSPAN}" class="${className}">${escapeHtml(message)}</td>
      </tr>
    `;
  }
}

export function renderLoading() {
  renderMessage('Carregando perfis...', 'apf-loading');
  const info = $(SELECTORS.tableInfo);
  if (info) info.textContent = 'Carregando...';
}

export function renderError(message) {
  renderMessage(message, 'apf-error');
  const info = $(SELECTORS.tableInfo);
  if (info) info.textContent = 'Erro ao carregar';
}

function flagCell(profile, key) {
  if (profile.is_custom) {
    return '<td class="apf-col-flag"><span class="apf-flag-custom" title="Permissões definidas por módulo">por módulo</span></td>';
  }
  return profile[key]
    ? '<td class="apf-col-flag"><span class="apf-flag-yes">✔</span></td>'
    : '<td class="apf-col-flag"><span class="apf-flag-no">—</span></td>';
}

export function renderTable(rows = []) {
  const tbody = $(SELECTORS.tableBody);
  const info = $(SELECTORS.tableInfo);
  if (!tbody) return;

  if (info) info.textContent = `${rows.length} perfis`;

  if (!rows.length) {
    renderMessage('Nenhum perfil encontrado.', 'apf-empty');
    return;
  }

  tbody.innerHTML = rows.map((p) => `
    <tr data-id="${escapeHtml(p.id)}" data-system="${p.is_system ? '1' : ''}">
      <td>${escapeHtml(p.sort_order)}</td>
      <td class="apf-left" title="${escapeHtml(p.name)}">
        ${escapeHtml(p.name)}
        ${p.is_system ? '<span class="apf-badge system" title="Perfil do sistema">SISTEMA</span>' : ''}
      </td>
      <td class="apf-left">${escapeHtml(p.code)}</td>
      <td class="apf-left" title="${escapeHtml(p.description || '')}">${escapeHtml(p.description || '-')}</td>
      ${PERMISSION_KEYS.map((k) => flagCell(p, k)).join('')}
      <td>${escapeHtml(p.users_count ?? 0)}</td>
      <td><span class="apf-badge ${p.is_active ? 'on' : 'off'}">${p.is_active ? 'Ativo' : 'Inativo'}</span></td>
    </tr>
  `).join('');
}
