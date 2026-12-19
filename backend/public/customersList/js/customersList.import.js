// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: customersList.import.js                                       ║
// ║ MODULE: Customers List — Importar Excel (implantação)               ║
// ║ CONSART ERP                                                         ║
// ║ Botão #btnImport só aparece com a funcionalidade                    ║
// ║ CUSTOMERS_EXCEL_IMPORT = ON (tela Funcionalidades).                 ║
// ║ Fluxo: modelo .xlsx → escolher arquivo → Analisar (pré-visualização ║
// ║ sem gravar) → Importar. Modal no padrão modals.css, criado aqui     ║
// ║ para servir customersList e customersListConsart.                   ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { API_BASE } from './customersList.config.js';
import { showCenterModal } from '/public/includes/js/centerAlertModal.js';

const URLS = Object.freeze({
  feature: `${API_BASE}/api/app-features/CUSTOMERS_EXCEL_IMPORT/resolve`,
  template: `${API_BASE}/api/customers/import/template`,
  preview: `${API_BASE}/api/customers/import/preview`,
  run: `${API_BASE}/api/customers/import`,
});

const STATUS_PILL = Object.freeze({
  new: '<span class="summary-pill summary-pill--success">Novo</span>',
  exists: '<span class="summary-pill summary-pill--info">Já cadastrado</span>',
  error: '<span class="summary-pill summary-pill--danger">Erro</span>',
});

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

function formatDoc(d) {
  const s = String(d || '');
  if (s.length === 14) return s.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (s.length === 11) return s.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return s;
}

const imp = {
  modal: null,
  file: null,
  preview: null,
  busy: false,
  onDone: null,
};

/* ──────────────────────────────────────────────────────────
   Funcionalidade
────────────────────────────────────────────────────────── */

async function isImportEnabled() {
  try {
    const res = await fetch(`${URLS.feature}?_=${Date.now()}`, {
      credentials: 'include',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return false;
    const json = await res.json().catch(() => ({}));
    const feature = json?.feature ?? json?.data?.feature ?? null;
    return Boolean(feature)
      && feature.enabled !== false
      && String(feature.optionCode ?? feature.option_code ?? 'OFF').toUpperCase() === 'ON';
  } catch {
    return false;
  }
}

export async function initCustomersImport(loadAndRender) {
  imp.onDone = loadAndRender;
  const btn = document.getElementById('btnImport');
  if (!btn) return;
  if (!(await isImportEnabled())) {
    btn.style.display = 'none';
    return;
  }
  btn.style.display = '';
  btn.addEventListener('click', openImportModal);
}

/* ──────────────────────────────────────────────────────────
   Modal
────────────────────────────────────────────────────────── */

function buildModal() {
  if (imp.modal) return imp.modal;

  const wrap = document.createElement('div');
  wrap.id = 'customersImportModal';
  wrap.className = 'modal';
  wrap.innerHTML = `
    <div class="modal__backdrop" data-imp-close></div>
    <div class="modal__dialog">
      <div class="modal__panel modal-width-10" role="dialog" aria-modal="true" aria-labelledby="impTitle">
        <header class="modal__header modal-header-color-6">
          <div>
            <h3 id="impTitle" class="modal__title">Importar clientes do Excel</h3>
            <div class="muted" style="font-size:.8rem;">Implantação: cadastra os clientes de uma planilha de uma vez. Nada é gravado antes de você conferir.</div>
          </div>
          <button type="button" class="modal__close" aria-label="Fechar" data-imp-close>&times;</button>
        </header>

        <div class="modal__body">
          <div class="modal-section">
            <div class="modal-form-grid modal-form-grid--4" style="align-items:end;">
              <div class="fields fields-h-5 fields-w-full fields-font-3 modal-field--span-2">
                <label for="impFile">Planilha (.xlsx, .xls ou .csv)</label>
                <input id="impFile" type="file" accept=".xlsx,.xls,.csv" />
              </div>
              <div class="btn-inline btn-gap-4">
                <button type="button" id="impAnalyze" class="btn btn-search btn-sm" disabled>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>
                  <span>Analisar</span>
                </button>
              </div>
              <div class="btn-inline btn-gap-4 btn-position-right">
                <button type="button" id="impTemplate" class="btn btn-toolbar btn-sm" title="Baixar planilha modelo com as colunas aceitas">
                  <svg class="btn-ico-excel" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>
                  <span>Baixar modelo</span>
                </button>
              </div>
            </div>

            <label class="row center" style="gap:6px; justify-content:flex-start; font-size:.85rem; margin-top:8px;">
              <input id="impUpdate" type="checkbox" />
              Atualizar os clientes que já existem (mesmo CNPJ/CPF). Desmarcado: eles são pulados.
            </label>
          </div>

          <div id="impSummary" class="modal-section" style="display:none"></div>

          <div id="impTableWrap" class="table-scroll table-row-h-28" style="max-height:48vh; display:none;">
            <table class="table table-fixed table-zebra table-zebra-hover table-sticky-head" style="width:100%;">
              <thead>
                <tr>
                  <th class="table-col-w-2">Linha</th>
                  <th class="table-col-w-5">Situação</th>
                  <th class="table-col-w-10">Nome Fantasia</th>
                  <th class="table-col-w-6">CNPJ/CPF</th>
                  <th class="table-col-w-6">Cidade/UF</th>
                  <th class="table-col-w-12">Observações</th>
                </tr>
              </thead>
              <tbody id="impTbody"></tbody>
            </table>
          </div>
        </div>

        <footer class="modal__footer modal-footer-color-2">
          <button type="button" class="btn btn-cancel btn-sm" data-imp-close>Cancelar</button>
          <button type="button" id="impRun" class="btn btn-save btn-sm" disabled>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21V9"/><path d="m7 14 5-5 5 5"/><path d="M5 3h14"/></svg>
            <span id="impRunLabel">Importar</span>
          </button>
        </footer>
      </div>
    </div>`;

  document.body.appendChild(wrap);
  imp.modal = wrap;

  wrap.querySelectorAll('[data-imp-close]').forEach((el) => el.addEventListener('click', closeImportModal));
  wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeImportModal(); });

  const fileInput = wrap.querySelector('#impFile');
  fileInput.addEventListener('change', () => {
    imp.file = fileInput.files?.[0] || null;
    imp.preview = null;
    renderPreview();
    wrap.querySelector('#impAnalyze').disabled = !imp.file;
    if (imp.file) void analyzeFile();
  });
  wrap.querySelector('#impAnalyze').addEventListener('click', () => void analyzeFile());
  wrap.querySelector('#impTemplate').addEventListener('click', () => void downloadTemplate());
  wrap.querySelector('#impUpdate').addEventListener('change', updateRunButton);
  wrap.querySelector('#impRun').addEventListener('click', () => void runImport());

  return wrap;
}

function openImportModal() {
  const m = buildModal();
  imp.file = null;
  imp.preview = null;
  m.querySelector('#impFile').value = '';
  m.querySelector('#impUpdate').checked = false;
  m.querySelector('#impAnalyze').disabled = true;
  renderPreview();
  m.classList.add('is-open');
  setTimeout(() => m.querySelector('#impFile')?.focus(), 30);
}

function closeImportModal() {
  if (imp.busy) return;
  imp.modal?.classList.remove('is-open');
}

/* ──────────────────────────────────────────────────────────
   Render
────────────────────────────────────────────────────────── */

function importableCount() {
  const s = imp.preview?.summary;
  if (!s) return 0;
  const update = imp.modal?.querySelector('#impUpdate')?.checked;
  return s.new + (update ? s.exists : 0);
}

function updateRunButton() {
  const btn = imp.modal?.querySelector('#impRun');
  const label = imp.modal?.querySelector('#impRunLabel');
  if (!btn || !label) return;
  const n = importableCount();
  btn.disabled = imp.busy || n === 0;
  label.textContent = imp.busy
    ? 'Importando…'
    : (n ? `Importar ${n} cliente${n === 1 ? '' : 's'}` : 'Importar');
}

function renderPreview() {
  const m = imp.modal;
  if (!m) return;
  const summaryEl = m.querySelector('#impSummary');
  const wrapEl = m.querySelector('#impTableWrap');
  const tbody = m.querySelector('#impTbody');
  const p = imp.preview;

  if (!p) {
    summaryEl.style.display = 'none';
    wrapEl.style.display = 'none';
    tbody.innerHTML = '';
    updateRunButton();
    return;
  }

  const s = p.summary;
  const ignored = p.ignored_columns?.length
    ? `<div class="muted" style="font-size:.78rem; margin-top:6px;">Colunas ignoradas (nome não reconhecido): ${esc(p.ignored_columns.join(', '))}</div>`
    : '';
  summaryEl.innerHTML = `
    <div class="btn-inline btn-gap-4" style="flex-wrap:wrap;">
      <span class="summary-pill summary-pill--primary">${s.total} linha${s.total === 1 ? '' : 's'}</span>
      <span class="summary-pill summary-pill--success">${s.new} novo${s.new === 1 ? '' : 's'}</span>
      <span class="summary-pill summary-pill--info">${s.exists} já cadastrado${s.exists === 1 ? '' : 's'}</span>
      <span class="summary-pill summary-pill--danger">${s.errors} com erro (não entram)</span>
      <span class="summary-pill summary-pill--warning">${s.warnings} com aviso</span>
    </div>
    <div class="muted" style="font-size:.78rem; margin-top:6px;">Colunas lidas: ${esc((p.recognized_columns || []).join(', '))}</div>
    ${ignored}`;
  summaryEl.style.display = '';

  // Erros primeiro, depois avisos, depois o resto (na ordem da planilha)
  const rank = (r) => (r.status === 'error' ? 0 : (r.warnings?.length ? 1 : 2));
  const rows = [...(p.rows || [])].sort((a, b) => rank(a) - rank(b) || a.line - b.line);

  tbody.innerHTML = rows.map((r) => {
    const notes = [
      ...(r.errors || []).map((e) => `<span style="color:var(--danger, #b91c1c);">${esc(e)}</span>`),
      ...(r.warnings || []).map((w) => `<span class="muted">${esc(w)}</span>`),
      r.status === 'exists' ? `<span class="muted">Cliente #${esc(r.existing_id)}</span>` : '',
    ].filter(Boolean).join(' · ');
    const place = [r.city, r.state].filter(Boolean).join('/');
    return `<tr>
      <td>${esc(r.line)}</td>
      <td>${STATUS_PILL[r.status] || ''}</td>
      <td title="${esc(r.legal_name)}">${esc(r.trade_name)}</td>
      <td>${esc(formatDoc(r.tax_id))}</td>
      <td>${esc(place)}</td>
      <td>${notes}</td>
    </tr>`;
  }).join('');
  wrapEl.style.display = '';
  updateRunButton();
}

/* ──────────────────────────────────────────────────────────
   Ações
────────────────────────────────────────────────────────── */

async function postFile(url, extra = {}) {
  const fd = new FormData();
  fd.append('file', imp.file);
  for (const [k, v] of Object.entries(extra)) fd.append(k, v);
  const res = await fetch(url, { method: 'POST', body: fd, credentials: 'include' });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.ok === false) throw new Error(json.error || `HTTP ${res.status}`);
  return json;
}

async function analyzeFile() {
  if (!imp.file || imp.busy) return;
  const btn = imp.modal.querySelector('#impAnalyze');
  btn.disabled = true;
  try {
    imp.preview = await postFile(URLS.preview);
    renderPreview();
  } catch (e) {
    imp.preview = null;
    renderPreview();
    showCenterModal({ variant: 'error', title: 'Planilha', message: esc(e.message || 'Não foi possível ler a planilha.') });
  } finally {
    btn.disabled = !imp.file;
  }
}

async function downloadTemplate() {
  try {
    const res = await fetch(URLS.template, { credentials: 'include' });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      throw new Error(json.error || `HTTP ${res.status}`);
    }
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'modelo-importar-clientes.xlsx';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  } catch (e) {
    showCenterModal({ variant: 'error', title: 'Modelo', message: esc(e.message || 'Não foi possível baixar o modelo.') });
  }
}

async function runImport() {
  const n = importableCount();
  if (!imp.file || !n || imp.busy) return;

  const update = imp.modal.querySelector('#impUpdate').checked;
  const s = imp.preview.summary;
  const one = (k) => k === 1;
  const parts = [one(s.new)
    ? '1 cliente novo será cadastrado.'
    : `${s.new} clientes novos serão cadastrados.`];
  if (s.exists) {
    const verb = update ? 'atualizado' : 'pulado';
    parts.push(one(s.exists)
      ? `1 já cadastrado será ${verb}.`
      : `${s.exists} já cadastrados serão ${verb}s.`);
  }
  if (s.errors) {
    parts.push(one(s.errors)
      ? '1 linha com erro fica de fora.'
      : `${s.errors} linhas com erro ficam de fora.`);
  }

  const ok = await showCenterModal({
    variant: 'warning',
    title: 'Confirmar importação',
    message: esc(parts.join(' ')),
    okText: `Importar ${n}`,
    closeText: 'Cancelar',
  });
  if (ok !== true) return;

  imp.busy = true;
  updateRunButton();
  try {
    const out = await postFile(URLS.run, { update_existing: update ? '1' : '0' });
    imp.busy = false;
    closeImportModal();

    const lines = [
      `${out.created} cadastrado${out.created === 1 ? '' : 's'}`,
      out.updated ? `${out.updated} atualizado${out.updated === 1 ? '' : 's'}` : '',
      out.skipped ? `${out.skipped} pulado${out.skipped === 1 ? '' : 's'} (já existia${out.skipped === 1 ? '' : 'm'})` : '',
      out.errors ? `${out.errors} com erro` : '',
    ].filter(Boolean).join(' · ');
    const failed = (out.failed || []).slice(0, 8)
      .map((f) => `Linha ${esc(f.line)}: ${esc(f.error)}`).join('<br>');

    await showCenterModal({
      variant: out.failed?.length ? 'warning' : 'success',
      title: 'Importação concluída',
      message: failed ? `${lines}<br><br>${failed}` : lines,
      timeoutMs: out.failed?.length ? null : 6000,
    });
    if (typeof imp.onDone === 'function') await imp.onDone();
  } catch (e) {
    imp.busy = false;
    updateRunButton();
    showCenterModal({ variant: 'error', title: 'Importação', message: esc(e.message || 'Falha na importação.') });
  }
}
