// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: public/includes/js/excelImportModal.js                        ║
// ║ Modal genérico "Importar do Excel" (implantação)                    ║
// ║ Serve fornecedores, fabricantes, produtos, tabelas de preços,       ║
// ║ transportadoras… (tipos em services/excelImport/types).             ║
// ║ Fluxo: modelo .xlsx → escolher arquivo → análise (sem gravar) →     ║
// ║ Importar (lote, pode ser desfeito na tela Implantação).             ║
// ║ Só aparece com IMPLANTACAO_EXCEL_IMPORT = ON (Funcionalidades).     ║
// ║                                                                      ║
// ║ Uso: mountExcelImportButton({ type: 'suppliers', button: '#btnX',   ║
// ║        onDone: () => recarregar() })                                 ║
// ║      openExcelImportModal('products', { onDone })                    ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { showCenterModal } from '/public/includes/js/centerAlertModal.js';

const API = '/api/excel-import';

const STATUS_PILL = Object.freeze({
  new: '<span class="summary-pill summary-pill--success">Novo</span>',
  exists: '<span class="summary-pill summary-pill--info">Já cadastrado</span>',
  error: '<span class="summary-pill summary-pill--danger">Erro</span>',
});

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

const money = (v) => (v === '' || v === null || v === undefined || Number.isNaN(Number(v))
  ? ''
  : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));

let statusPromise = null;

/** { enabled, types[] } — lido uma vez por página. */
export function getExcelImportStatus({ refresh = false } = {}) {
  if (!statusPromise || refresh) {
    statusPromise = fetch(`${API}/status?_=${Date.now()}`, {
      credentials: 'include', cache: 'no-store', headers: { Accept: 'application/json' },
    })
      .then((r) => (r.ok ? r.json() : { enabled: false, types: [] }))
      .catch(() => ({ enabled: false, types: [] }));
  }
  return statusPromise;
}

/** Mostra o botão só com a funcionalidade ligada e liga o clique ao modal. */
export async function mountExcelImportButton({ type, button, onDone } = {}) {
  const btn = typeof button === 'string' ? document.querySelector(button) : button;
  if (!btn) return false;
  const st = await getExcelImportStatus();
  if (!st?.enabled) {
    btn.style.display = 'none';
    return false;
  }
  btn.style.display = '';
  btn.addEventListener('click', () => openExcelImportModal(type, { onDone }));
  return true;
}

/* ──────────────────────────────────────────────────────────
   Modal
────────────────────────────────────────────────────────── */

const st = { modal: null, def: null, file: null, preview: null, busy: false, onDone: null };

function buildModal() {
  if (st.modal) return st.modal;
  const wrap = document.createElement('div');
  wrap.id = 'excelImportModal';
  wrap.className = 'modal';
  wrap.innerHTML = `
    <div class="modal__backdrop" data-xi-close></div>
    <div class="modal__dialog">
      <div class="modal__panel modal-width-10" role="dialog" aria-modal="true" aria-labelledby="xiTitle">
        <header class="modal__header modal-header-color-6">
          <div>
            <h3 id="xiTitle" class="modal__title">Importar do Excel</h3>
            <div id="xiSub" class="muted" style="font-size:.8rem;"></div>
          </div>
          <button type="button" class="modal__close" aria-label="Fechar" data-xi-close>&times;</button>
        </header>
        <div class="modal__body">
          <div class="modal-section">
            <div class="modal-form-grid modal-form-grid--4" style="align-items:end;">
              <div class="fields fields-h-5 fields-w-full fields-font-3 modal-field--span-2">
                <label for="xiFile">Planilha (.xlsx, .xls ou .csv)</label>
                <input id="xiFile" type="file" accept=".xlsx,.xls,.csv" />
              </div>
              <div class="btn-inline btn-gap-4">
                <button type="button" id="xiAnalyze" class="btn btn-search btn-sm" disabled>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>
                  <span>Analisar</span>
                </button>
              </div>
              <div class="btn-inline btn-gap-4 btn-position-right">
                <button type="button" id="xiTemplate" class="btn btn-toolbar btn-sm" title="Planilha modelo com as colunas aceitas">
                  <svg class="btn-ico-excel" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>
                  <span>Baixar modelo</span>
                </button>
                <button type="button" id="xiExample" class="btn btn-toolbar btn-sm" title="Planilha preenchida com dados fictícios">
                  <svg class="btn-ico-excel" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>
                  <span>Exemplo</span>
                </button>
              </div>
            </div>
            <label id="xiUpdateRow" class="row center" style="gap:6px; justify-content:flex-start; font-size:.85rem; margin-top:8px;">
              <input id="xiUpdate" type="checkbox" />
              <span id="xiUpdateLabel">Atualizar os que já existem. Desmarcado: eles são pulados.</span>
            </label>
          </div>
          <div id="xiSummary" class="modal-section" style="display:none; margin-top:10px;"></div>
          <div id="xiTableWrap" class="table-scroll table-row-h-28" style="max-height:46vh; display:none;">
            <table class="table table-fixed table-zebra table-zebra-hover table-sticky-head" style="width:100%;">
              <thead><tr id="xiHead"></tr></thead>
              <tbody id="xiTbody"></tbody>
            </table>
          </div>
        </div>
        <footer class="modal__footer modal-footer-color-2">
          <button type="button" class="btn btn-cancel btn-sm" data-xi-close>Cancelar</button>
          <button type="button" id="xiRun" class="btn btn-save btn-sm" disabled>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21V9"/><path d="m7 14 5-5 5 5"/><path d="M5 3h14"/></svg>
            <span id="xiRunLabel">Importar</span>
          </button>
        </footer>
      </div>
    </div>`;
  document.body.appendChild(wrap);
  st.modal = wrap;

  wrap.querySelectorAll('[data-xi-close]').forEach((el) => el.addEventListener('click', closeModal));
  wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });
  const fileInput = wrap.querySelector('#xiFile');
  fileInput.addEventListener('change', () => {
    st.file = fileInput.files?.[0] || null;
    st.preview = null;
    render();
    wrap.querySelector('#xiAnalyze').disabled = !st.file;
    if (st.file) void analyze();
  });
  wrap.querySelector('#xiAnalyze').addEventListener('click', () => void analyze());
  wrap.querySelector('#xiTemplate').addEventListener('click', () => void download('template'));
  wrap.querySelector('#xiExample').addEventListener('click', () => void download('example'));
  wrap.querySelector('#xiUpdate').addEventListener('change', updateRun);
  wrap.querySelector('#xiRun').addEventListener('click', () => void runImport());
  return wrap;
}

export async function openExcelImportModal(type, { onDone } = {}) {
  const status = await getExcelImportStatus();
  const def = (status?.types || []).find((t) => t.type === type);
  if (!def) {
    showCenterModal({ variant: 'error', title: 'Importar do Excel', message: 'Importação não disponível.' });
    return;
  }
  const m = buildModal();
  st.def = def;
  st.onDone = onDone || null;
  st.file = null;
  st.preview = null;
  m.querySelector('#xiTitle').textContent = `Importar ${def.title.toLowerCase()} do Excel`;
  m.querySelector('#xiSub').textContent = `Implantação: ${def.description}. Nada é gravado antes de você conferir.`;
  m.querySelector('#xiUpdateLabel').textContent = `Atualizar os ${def.many} que já existem (${def.update_hint}). Desmarcado: eles são pulados.`;
  m.querySelector('#xiUpdateRow').style.display = def.no_update ? 'none' : '';
  m.querySelector('#xiFile').value = '';
  m.querySelector('#xiUpdate').checked = false;
  m.querySelector('#xiAnalyze').disabled = true;
  m.querySelector('#xiHead').innerHTML = [
    '<th class="table-col-w-2">Linha</th>',
    '<th class="table-col-w-5">Situação</th>',
    '<th class="table-col-w-10 th-left">Observações</th>',
    ...def.preview.map((c) => `<th class="table-col-w-${Math.min(10, c.w || 6)}">${esc(c.label)}</th>`),
  ].join('');
  render();
  m.classList.add('is-open');
  setTimeout(() => m.querySelector('#xiFile')?.focus(), 30);
}

function closeModal() {
  if (st.busy) return;
  st.modal?.classList.remove('is-open');
}

/* ──────────────────────────────────────────────────────────
   Render
────────────────────────────────────────────────────────── */

function importable() {
  const s = st.preview?.summary;
  if (!s) return 0;
  return s.new + (st.modal?.querySelector('#xiUpdate')?.checked ? s.exists : 0);
}

function updateRun() {
  const btn = st.modal?.querySelector('#xiRun');
  const label = st.modal?.querySelector('#xiRunLabel');
  if (!btn || !label || !st.def) return;
  const n = importable();
  btn.disabled = st.busy || n === 0;
  label.textContent = st.busy ? 'Importando…' : (n ? `Importar ${n} ${n === 1 ? st.def.one : st.def.many}` : 'Importar');
}

function cell(col, v) {
  if (col.money) return esc(money(v));
  if (col.pct) return v === '' || v === null || v === undefined ? '' : `${esc(Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 2 }))}%`;
  return esc(v);
}

function render() {
  const m = st.modal;
  if (!m) return;
  const sumEl = m.querySelector('#xiSummary');
  const wrapEl = m.querySelector('#xiTableWrap');
  const tbody = m.querySelector('#xiTbody');
  const p = st.preview;
  if (!p) {
    sumEl.style.display = 'none';
    wrapEl.style.display = 'none';
    tbody.innerHTML = '';
    updateRun();
    return;
  }
  const s = p.summary;
  const extra = (p.extra_summary || []).map((x) => `<span class="summary-pill summary-pill--${esc(x.tone || 'primary')}">${esc(x.text)}</span>`).join('');
  const ignored = p.ignored_columns?.length
    ? `<div class="muted" style="font-size:.78rem; margin-top:6px;">Colunas ignoradas (nome não reconhecido): ${esc(p.ignored_columns.join(', '))}</div>`
    : '';
  sumEl.innerHTML = `
    <div class="btn-inline btn-gap-4" style="flex-wrap:wrap;">
      <span class="summary-pill summary-pill--primary">${s.total} linha${s.total === 1 ? '' : 's'}</span>
      <span class="summary-pill summary-pill--success">${s.new} novo${s.new === 1 ? '' : 's'}</span>
      <span class="summary-pill summary-pill--info">${s.exists} já cadastrado${s.exists === 1 ? '' : 's'}</span>
      <span class="summary-pill summary-pill--danger">${s.errors} com erro (não entram)</span>
      <span class="summary-pill summary-pill--warning">${s.warnings} com aviso</span>
      ${extra}
    </div>
    <div class="muted" style="font-size:.78rem; margin-top:6px;">Abas lidas: ${esc((p.sheets_read || []).join(', '))} · Colunas lidas: ${esc((p.recognized_columns || []).join(', '))}</div>
    ${ignored}`;
  sumEl.style.display = '';

  const rank = (r) => (r.status === 'error' ? 0 : (r.warnings?.length ? 1 : 2));
  const rows = [...(p.rows || [])].sort((a, b) => rank(a) - rank(b) || a.line - b.line);
  tbody.innerHTML = rows.slice(0, 1500).map((r) => {
    const notes = [
      ...(r.errors || []).map((e) => `<span style="color:var(--danger, #b91c1c);">${esc(e)}</span>`),
      ...(r.warnings || []).map((w) => `<span class="muted">${esc(w)}</span>`),
      r.status === 'exists' ? `<span class="muted">${esc(r.existing_label ? `${r.existing_label}` : `#${r.existing_id}`)}</span>` : '',
    ].filter(Boolean).join(' · ');
    return `<tr>
      <td>${esc(r.sheet ? `${r.sheet} ${r.line}` : r.line)}</td>
      <td>${STATUS_PILL[r.status] || ''}</td>
      <td style="white-space:normal; text-align:left" title="${esc(notes.replace(/<[^>]+>/g, ""))}">${notes}</td>
      ${st.def.preview.map((c) => `<td>${cell(c, r.display?.[c.key])}</td>`).join('')}
    </tr>`;
  }).join('') + (rows.length > 1500 ? `<tr><td colspan="${st.def.preview.length + 3}" class="muted">… mais ${rows.length - 1500} linhas (todas entram na importação)</td></tr>` : '');
  wrapEl.style.display = '';
  updateRun();
}

/* ──────────────────────────────────────────────────────────
   Ações
────────────────────────────────────────────────────────── */

async function postFile(url, extra = {}) {
  const fd = new FormData();
  fd.append('file', st.file);
  for (const [k, v] of Object.entries(extra)) fd.append(k, v);
  const res = await fetch(url, { method: 'POST', body: fd, credentials: 'include' });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.ok === false) throw new Error(json.error || `HTTP ${res.status}`);
  return json;
}

async function analyze() {
  if (!st.file || st.busy) return;
  const btn = st.modal.querySelector('#xiAnalyze');
  btn.disabled = true;
  try {
    st.preview = await postFile(`${API}/${st.def.type}/preview`);
    render();
  } catch (e) {
    st.preview = null;
    render();
    showCenterModal({ variant: 'error', title: 'Planilha', message: esc(e.message || 'Não foi possível ler a planilha.') });
  } finally {
    btn.disabled = !st.file;
  }
}

export async function downloadExcelImportFile(type, kind = 'template') {
  const res = await fetch(`${API}/${type}/${kind}`, { credentials: 'include' });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new Error(json.error || `HTTP ${res.status}`);
  }
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  const cd = res.headers.get('Content-Disposition') || '';
  a.download = (cd.match(/filename="?([^";]+)"?/) || [])[1] || `${kind === 'example' ? 'exemplo' : 'modelo'}-importar-${type}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

async function download(kind) {
  try {
    await downloadExcelImportFile(st.def.type, kind);
  } catch (e) {
    showCenterModal({ variant: 'error', title: kind === 'example' ? 'Exemplo' : 'Modelo', message: esc(e.message || 'Não foi possível baixar.') });
  }
}

async function runImport() {
  const n = importable();
  if (!st.file || !n || st.busy) return;
  const d = st.def;
  const update = st.modal.querySelector('#xiUpdate').checked;
  const s = st.preview.summary;
  const parts = [`${s.new} ${s.new === 1 ? `${d.one} novo` : `${d.many} novos`} ${s.new === 1 ? 'será cadastrado' : 'serão cadastrados'}.`];
  if (s.exists) parts.push(`${s.exists} já ${s.exists === 1 ? 'cadastrado será' : 'cadastrados serão'} ${update ? 'atualizado' : 'pulado'}${s.exists === 1 ? '' : 's'}.`);
  if (s.errors) parts.push(`${s.errors} ${s.errors === 1 ? 'linha com erro fica' : 'linhas com erro ficam'} de fora.`);
  parts.push('Se precisar, a importação pode ser desfeita na tela Implantação.');

  const ok = await showCenterModal({
    variant: 'warning', title: 'Confirmar importação', message: esc(parts.join(' ')),
    okText: `Importar ${n}`, closeText: 'Cancelar',
  });
  if (ok !== true) return;

  st.busy = true;
  updateRun();
  try {
    const out = await postFile(`${API}/${d.type}`, { update_existing: update ? '1' : '0' });
    st.busy = false;
    closeModal();
    const lines = [
      `${out.created} cadastrado${out.created === 1 ? '' : 's'}`,
      out.updated ? `${out.updated} atualizado${out.updated === 1 ? '' : 's'}` : '',
      out.skipped ? `${out.skipped} pulado${out.skipped === 1 ? '' : 's'} (já existia${out.skipped === 1 ? '' : 'm'})` : '',
      out.errors ? `${out.errors} com erro` : '',
    ].filter(Boolean).join(' · ');
    const failed = (out.failed || []).slice(0, 8).map((f) => `Linha ${esc(f.line)}: ${esc(f.error)}`).join('<br>');
    await showCenterModal({
      variant: out.failed?.length ? 'warning' : 'success',
      title: `Importação concluída (lote ${esc(out.batch_id)})`,
      message: [lines, out.note ? esc(out.note) : '', failed].filter(Boolean).join('<br><br>'),
      timeoutMs: out.failed?.length || out.note ? null : 6000,
    });
    if (typeof st.onDone === 'function') await st.onDone(out);
  } catch (e) {
    st.busy = false;
    updateRun();
    showCenterModal({ variant: 'error', title: 'Importação', message: esc(e.message || 'Falha na importação.') });
  }
}

export default { mountExcelImportButton, openExcelImportModal, getExcelImportStatus, downloadExcelImportFile };
