// ╔══════════════════════════════════════════════════════════════════════╗
// ║ documentNumbering.page.js — Tela Numeração dos documentos           ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { openDocumentNumberingModal, docNumberingHeaders } from '/public/includes/js/documentNumbering.js';

const GEAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

const tbody = document.getElementById('dnBody');

function situation(r) {
  if (!r.available) return '<span class="summary-pill summary-pill--warning">Sem tabela</span>';
  if (r.optional && !r.enabled) return '<span class="summary-pill summary-pill--info">Digitado à mão</span>';
  if (!r.configured) return '<span class="summary-pill summary-pill--info">Padrão</span>';
  return '<span class="summary-pill summary-pill--success">Configurado</span>';
}

async function load() {
  try {
    const res = await fetch('/api/document-numbering', { credentials: 'include', cache: 'no-store', headers: docNumberingHeaders() });
    const data = await res.json();
    if (!res.ok || data?.ok === false) throw new Error(data?.error || `Erro ${res.status}`);
    const rows = data.data || [];
    tbody.innerHTML = rows.map((r) => `
      <tr data-key="${esc(r.key)}" style="cursor:pointer" title="Duplo clique para alterar">
        <td class="td-left"><b>${esc(r.label)}</b></td>
        <td>${r.use_prefix ? `<code>${esc(r.prefix)}</code>` : '—'}</td>
        <td>${r.digits ? esc(r.digits) : '—'}</td>
        <td>${esc(r.last_used_label || '—')}</td>
        <td><b style="font-family:ui-monospace,Consolas,monospace">${esc(r.preview || '—')}</b></td>
        <td>${situation(r)}</td>
        <td><button type="button" class="btn btn-toolbar btn-tool-icon" data-edit="${esc(r.key)}" title="Alterar numeração" aria-label="Alterar numeração de ${esc(r.label)}" ${r.available ? '' : 'disabled'}>${GEAR}</button></td>
      </tr>`).join('') || '<tr><td colspan="7" class="text-center text-muted">Nenhum módulo.</td></tr>';
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="7" class="text-center text-muted">${esc(err.message || 'Erro ao carregar.')}</td></tr>`;
  }
}

tbody.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-edit]');
  if (btn && !btn.disabled) openDocumentNumberingModal(btn.dataset.edit, { onSaved: load });
});
tbody.addEventListener('dblclick', (e) => {
  const tr = e.target.closest('tr[data-key]');
  if (tr) openDocumentNumberingModal(tr.dataset.key, { onSaved: load });
});

load();
