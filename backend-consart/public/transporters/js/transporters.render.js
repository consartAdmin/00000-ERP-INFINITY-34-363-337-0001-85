// ╔══════════════════════════════════════════════════════════════════════╗
// ║ transporters.render.js — Renderização de tabela e anexos            ║
// ║ CONSART ERP                                                         ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { getPageElements } from './transporters.config.js';
import { state } from './transporters.state.js';
import { getModalElements } from './transporters.modal.js';
import { escapeHtml, formatBytes, formatCnpj, formatCpf, formatDate, formatPhone } from './transporters.utils.js';

export function renderAttachments(rows = []) {
  const els = getModalElements();

  if (!Array.isArray(rows) || rows.length === 0) {
    els.attachmentsTable.innerHTML = `
      <tr><td colspan="4" class="tpm-empty-row">Nenhum anexo.</td></tr>
    `;
    return;
  }

  els.attachmentsTable.innerHTML = rows.map((file) => {
    const id = file.attachment_id ?? file.id ?? '';
    const fileName = file.file_name ?? file.original_name ?? file.name ?? 'Anexo';
    const size = formatBytes(file.size_bytes ?? file.size);
    const createdAt = formatDate(file.created_at);
    const url = file.file_url ?? file.url ?? file.signed_url ?? '';

    const openButton = url
      ? `<a class="btn btn-toolbar btn-sm" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">Abrir</a>`
      : '';

    return `
      <tr>
        <td>${escapeHtml(fileName)}</td>
        <td>${escapeHtml(size)}</td>
        <td>${escapeHtml(createdAt)}</td>
        <td>
          <div class="tpm-attachment-actions">
            ${openButton}
            <button type="button" class="btn btn-danger btn-sm" data-attachment-delete="${escapeHtml(id)}">Excluir</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}
