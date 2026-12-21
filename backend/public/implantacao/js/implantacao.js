// ╔══════════════════════════════════════════════════════════════════════╗
// ║ implantacao.js — tela Implantação (importar do sistema antigo)      ║
// ║ /api/excel-import/status (tipos + liberado), /batches, /undo        ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import {
  getExcelImportStatus, openExcelImportModal, downloadExcelImportFile,
} from '/public/includes/js/excelImportModal.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js';
import { showCenterModal } from '/public/includes/js/centerAlertModal.js';

const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));
const fmtDate = (v) => (v ? new Date(v).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '');

const DL_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>';
const SITUATION = {
  DONE: '<span class="summary-pill summary-pill--success">Importado</span>',
  RUNNING: '<span class="summary-pill summary-pill--info">Em andamento</span>',
  UNDONE: '<span class="summary-pill summary-pill--danger">Desfeito</span>',
  PARTIAL_UNDO: '<span class="summary-pill summary-pill--warning">Desfeito em parte</span>',
};

let status = null;
let batches = [];

async function loadBatches() {
  try {
    const res = await fetch('/api/excel-import/batches?limit=100', { credentials: 'include', cache: 'no-store' });
    const json = await res.json().catch(() => ({}));
    batches = Array.isArray(json.rows) ? json.rows : [];
  } catch {
    batches = [];
  }
}

function titleOf(type) {
  return (status?.types || []).find((t) => t.type === type)?.title || type;
}

function renderTypes() {
  const enabled = status?.enabled === true;
  $('impOff').style.display = enabled ? 'none' : '';
  const last = new Map();
  for (const b of batches) if (!last.has(b.import_type) && b.status !== 'UNDONE') last.set(b.import_type, b);

  $('typesBody').innerHTML = (status?.types || []).map((t, i) => {
    const b = last.get(t.type);
    const lastTxt = b ? `${esc(b.created)} novo${b.created === 1 ? '' : 's'} em ${esc(new Date(b.created_at).toLocaleDateString('pt-BR'))}` : '<span class="muted">—</span>';
    const own = !t.template.startsWith('/api/customers');
    return `<tr>
      <td>${i + 1}</td>
      <td class="th-left"><b>${esc(t.title)}</b>${t.sheets ? `<span class="muted" style="display:block;font-size:.72rem">Abas: ${esc(t.sheets.join(', '))}</span>` : ''}</td>
      <td class="th-left" style="white-space:normal">${esc(t.description)}</td>
      <td>${lastTxt}</td>
      <td style="white-space:nowrap">
        <button type="button" class="btn btn-load btn-sm" data-dl="template" data-type="${esc(t.type)}" data-url="${esc(t.template)}" title="Baixar modelo">${DL_ICON}<span>Modelo</span></button>
        <button type="button" class="btn btn-load btn-sm" data-dl="example" data-type="${esc(t.type)}" data-url="${esc(t.example)}" title="Baixar exemplo preenchido">${DL_ICON}<span>Exemplo</span></button>
        ${own
          ? `<button type="button" class="btn btn-new btn-sm" data-imp="${esc(t.type)}" ${enabled ? '' : 'disabled'}>Importar</button>`
          : `<a class="btn btn-new btn-sm" href="${esc(t.screen)}" ${enabled ? '' : 'aria-disabled="true"'}>Abrir tela</a>`}
      </td>
    </tr>`;
  }).join('');

  $('typesBody').querySelectorAll('[data-imp]').forEach((btn) => {
    btn.addEventListener('click', () => openExcelImportModal(btn.dataset.imp, { onDone: refreshBatches }));
  });
  $('typesBody').querySelectorAll('[data-dl]').forEach((btn) => {
    btn.addEventListener('click', () => void download(btn));
  });
}

async function download(btn) {
  btn.disabled = true;
  try {
    if (btn.dataset.url.startsWith('/api/excel-import/')) {
      await downloadExcelImportFile(btn.dataset.type, btn.dataset.dl);
    } else {
      const res = await fetch(btn.dataset.url, { credentials: 'include' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(await res.blob());
      const cd = res.headers.get('Content-Disposition') || '';
      a.download = (cd.match(/filename="?([^";]+)"?/) || [])[1] || `${btn.dataset.dl}-importar.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
  } catch (e) {
    showCenterModal({ variant: 'error', title: 'Download', message: esc(e.message || 'Falha ao baixar.') });
  } finally {
    btn.disabled = false;
  }
}

function renderBatches() {
  const body = $('batchesBody');
  if (!batches.length) {
    body.innerHTML = '<tr><td colspan="9" class="text-center text-muted">Nenhuma importação ainda.</td></tr>';
    return;
  }
  body.innerHTML = batches.map((b) => `<tr data-id="${esc(b.batch_id)}">
    <td>${esc(b.batch_id)}</td>
    <td>${esc(fmtDate(b.created_at))}</td>
    <td class="th-left">${esc(titleOf(b.import_type))}</td>
    <td class="th-left" title="${esc(b.file_name)}">${esc(b.file_name)}</td>
    <td class="th-left">${esc(b.user_name || '')}</td>
    <td>${esc(b.created)}</td>
    <td>${esc(b.updated)}</td>
    <td>${esc(b.errors)}</td>
    <td>${SITUATION[b.status] || esc(b.status)}</td>
  </tr>`).join('');
}

async function undo(id) {
  const b = batches.find((x) => String(x.batch_id) === String(id));
  if (!b) return;
  if (b.status === 'UNDONE') {
    showCenterModal({ variant: 'info', title: 'Desfazer', message: 'Esta importação já foi desfeita.' });
    return;
  }
  const ok = await showCenterModal({
    variant: 'warning',
    title: `Desfazer o lote ${esc(id)}?`,
    message: `Apaga os ${esc(b.created_items)} registro(s) criados por esta importação de ${esc(titleOf(b.import_type).toLowerCase())}. `
      + 'O que já foi usado em outro lançamento fica. As atualizações não voltam.',
    okText: 'Desfazer',
    closeText: 'Cancelar',
  });
  if (ok !== true) return;
  try {
    const res = await fetch(`/api/excel-import/batches/${encodeURIComponent(id)}/undo`, { method: 'POST', credentials: 'include' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.ok === false) throw new Error(json.error || `HTTP ${res.status}`);
    const kept = (json.kept_items || []).slice(0, 8).map((k) => `${esc(k.label)}: ${esc(k.error)}`).join('<br>');
    await showCenterModal({
      variant: json.kept ? 'warning' : 'success',
      title: 'Importação desfeita',
      message: `${json.removed} removido(s)${json.kept ? ` · ${json.kept} mantido(s)<br><br>${kept}` : ''}`,
      timeoutMs: json.kept ? null : 5000,
    });
    await refreshBatches();
  } catch (e) {
    showCenterModal({ variant: 'error', title: 'Desfazer', message: esc(e.message || 'Falha ao desfazer.') });
  }
}

async function refreshBatches() {
  await loadBatches();
  renderTypes();
  renderBatches();
}

async function boot() {
  status = await getExcelImportStatus();
  await refreshBatches();
  bindRowContextMenu($('batchesBody'), {
    getItems: (tr) => [{ label: 'Desfazer importação', icon: 'delete', danger: true, onSelect: () => undo(tr.dataset.id) }],
  });
}

boot();
