// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: public/includes/js/documentNumbering.js                       ║
// ║ ⚙ Numeração dos documentos: prefixo (nomenclatura) opcional +       ║
// ║ próximo número de cada módulo. Não deixa salvar número que já       ║
// ║ existe (o backend confere de novo).                                  ║
// ║                                                                      ║
// ║ Uso:                                                                 ║
// ║   openDocumentNumberingModal('BUDGETS', { onSaved })                 ║
// ║   mountDocumentNumberingButton('#btnNumbering', 'ORDERS', {onSaved}) ║
// ║   await loadDocNumberFormats(); formatDocNumber('BUDGETS', 1875)     ║
// ║     → "ORC-001875" (sem ⚙ salva → "1875")                            ║
// ║ Módulos: services/documentNumbering/documentNumbering.registry.js   ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

const API = '/api/document-numbering';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

// Token do login (login.js grava em localStorage 'token' e 'auth_token').
// A API exige Authorization: Bearer (requireAuth); só o cookie não basta.
function getAuthToken() {
  const keys = ['token', 'auth_token', 'access_token', 'accessToken'];
  for (const store of [localStorage, sessionStorage]) {
    for (const k of keys) {
      try {
        const v = String(store.getItem(k) || '').trim();
        if (v.length > 20) return v;
      } catch { /* storage bloqueado */ }
    }
  }
  return '';
}

export function docNumberingHeaders(extra = {}) {
  const headers = { Accept: 'application/json', ...extra };
  const token = getAuthToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    credentials: 'include',
    cache: 'no-store',
    headers: docNumberingHeaders(body ? { 'Content-Type': 'application/json' } : {}),
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.ok === false) {
    const msg = res.status === 401
      ? 'Sua sessão expirou ou não foi reconhecida. Saia e entre de novo no sistema.'
      : (data?.error || `Erro ${res.status}`);
    const err = new Error(msg);
    Object.assign(err, { status: res.status, payload: data });
    throw err;
  }
  return data.data;
}

// ──────────────────────────────────────────────────────────
// Formato de exibição (orçamentos, pedidos, inventário)
// ──────────────────────────────────────────────────────────
let formats = null;
let formatsPromise = null;

export function loadDocNumberFormats({ refresh = false } = {}) {
  if (!formatsPromise || refresh) {
    formatsPromise = api('/formats')
      .then((d) => { formats = d || {}; return formats; })
      .catch(() => { formats = formats || {}; return formats; });
  }
  return formatsPromise;
}

export function formatNumber(n, { use_prefix = false, prefix = '', digits = 0 } = {}) {
  const num = String(Math.trunc(Number(n)));
  const year = String(new Date().getFullYear());
  const p = use_prefix ? String(prefix || '').split('{ANO}').join(year) : '';
  const d = Math.max(0, Math.min(10, Number(digits) || 0));
  return p + (d ? num.padStart(d, '0') : num);
}

/** Número de exibição; sem formato carregado/salvo devolve o próprio id. */
export function formatDocNumber(key, id) {
  if (id === null || id === undefined || id === '') return '';
  const fmt = formats?.[key];
  const n = Number(id);
  if (!fmt || !Number.isFinite(n)) return String(id);
  return formatNumber(n, fmt);
}

// ──────────────────────────────────────────────────────────
// Modal
// ──────────────────────────────────────────────────────────
const st = { modal: null, info: null, onSaved: null, busy: false, checkTimer: null, checkSeq: 0 };

function buildModal() {
  if (st.modal) return st.modal;
  const wrap = document.createElement('div');
  wrap.id = 'documentNumberingModal';
  wrap.className = 'modal';
  wrap.style.setProperty('--modal-z-index', '100050');
  wrap.innerHTML = `
    <div class="modal__backdrop" data-dn-close></div>
    <div class="modal__dialog">
      <div class="modal__panel modal-width-5" role="dialog" aria-modal="true" aria-labelledby="dnTitle">
        <header class="modal__header modal-header-color-6">
          <div>
            <h3 id="dnTitle" class="modal__title">🔢 Numeração</h3>
            <div id="dnSub" style="font-size:.8rem; color:#64748b;"></div>
          </div>
          <button type="button" class="modal__close" aria-label="Fechar" data-dn-close>&times;</button>
        </header>
        <div class="modal__body">
          <div class="modal-section">
            <label id="dnEnabledRow" class="row center" style="gap:8px; justify-content:flex-start; font-size:.9rem; margin-bottom:10px;">
              <input id="dnEnabled" type="checkbox" />
              <span>Gerar o número automático quando o Nº do documento ficar em branco</span>
            </label>
            <label class="row center" style="gap:8px; justify-content:flex-start; font-size:.9rem; margin-bottom:10px;">
              <input id="dnUsePrefix" type="checkbox" />
              <span>Usar prefixo (nomenclatura)</span>
            </label>
            <div class="modal-form-grid modal-form-grid--2" style="align-items:start;">
              <div class="fields fields-h-5 fields-w-full fields-font-3">
                <label for="dnPrefix">Prefixo</label>
                <input id="dnPrefix" type="text" maxlength="15" autocomplete="off" placeholder="Ex.: ORC-, FAT, PED/" />
                <small id="dnPrefixHint" style="color:#64748b;">Até 15 caracteres: letras, números e - / . _ #</small>
              </div>
              <div class="fields fields-h-5 fields-w-full fields-font-3">
                <label for="dnDigits">Dígitos (zeros à esquerda)</label>
                <select id="dnDigits">
                  <option value="0">Sem zeros à esquerda</option>
                  ${[3, 4, 5, 6, 7, 8].map((d) => `<option value="${d}">${d} dígitos (${'1'.padStart(d, '0')})</option>`).join('')}
                </select>
              </div>
              <div class="fields fields-h-5 fields-w-full fields-font-3">
                <label for="dnNext">Próximo número</label>
                <input id="dnNext" type="text" inputmode="numeric" autocomplete="off" />
                <small id="dnLastHint" style="color:#64748b;"></small>
              </div>
              <div style="border:1px solid #dbe4ee; border-radius:8px; padding:10px 12px; background:#f8fafc;">
                <div id="dnPreviewLabel" style="font-size:.78rem; color:#64748b;">O próximo vai sair como</div>
                <div id="dnPreview" style="font-family:ui-monospace,Consolas,monospace; font-size:1.5rem; font-weight:800; color:#1d4ed8; word-break:break-all;">—</div>
              </div>
            </div>
            <div id="dnAlert" style="display:none; margin-top:10px; border-radius:8px; padding:9px 12px; font-size:.85rem;"></div>
            <div id="dnHint" style="margin-top:10px; border-radius:8px; padding:9px 12px; font-size:.82rem; background:#eff6ff; border:1px solid #bfdbfe; color:#1e3a8a;"></div>
          </div>
        </div>
        <footer class="modal__footer modal-footer-color-2">
          <button type="button" class="btn btn-cancel btn-sm" data-dn-close>Cancelar</button>
          <button type="button" id="dnSave" class="btn btn-save btn-sm">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8"/><path d="M7 3v5h8"/></svg>
            <span>Salvar</span>
          </button>
        </footer>
      </div>
    </div>`;
  document.body.appendChild(wrap);
  st.modal = wrap;

  const $ = (s) => wrap.querySelector(s);
  wrap.querySelectorAll('[data-dn-close]').forEach((el) => el.addEventListener('click', closeModal));
  wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });
  $('#dnUsePrefix').addEventListener('change', () => { syncPrefixState(); render(); scheduleCheck(); });
  $('#dnEnabled').addEventListener('change', () => { render(); });
  $('#dnPrefix').addEventListener('input', () => { render(); scheduleCheck(); });
  $('#dnDigits').addEventListener('change', () => { render(); scheduleCheck(); });
  $('#dnNext').addEventListener('input', () => {
    const el = $('#dnNext');
    const clean = el.value.replace(/\D/g, '').slice(0, 12);
    if (clean !== el.value) el.value = clean;
    render();
    scheduleCheck();
  });
  $('#dnSave').addEventListener('click', save);
  return wrap;
}

function readForm() {
  const $ = (s) => st.modal.querySelector(s);
  return {
    enabled: $('#dnEnabled').checked,
    use_prefix: $('#dnUsePrefix').checked,
    prefix: $('#dnPrefix').value.trim(),
    digits: Number($('#dnDigits').value) || 0,
    next_number: $('#dnNext').value.replace(/\D/g, ''),
  };
}

function syncPrefixState() {
  const $ = (s) => st.modal.querySelector(s);
  const on = $('#dnUsePrefix').checked;
  $('#dnPrefix').disabled = !on;
  if (!on) $('#dnPrefix').value = '';
  else if (!$('#dnPrefix').value && st.info?.prefix) $('#dnPrefix').value = st.info.prefix;
}

function showAlert(kind, html) {
  const el = st.modal.querySelector('#dnAlert');
  if (!html) { el.style.display = 'none'; el.innerHTML = ''; return; }
  const colors = kind === 'error'
    ? 'background:#fef2f2; border:1px solid #fecaca; color:#991b1b;'
    : 'background:#f0fdf4; border:1px solid #bbf7d0; color:#166534;';
  el.style.cssText = `display:block; margin-top:10px; border-radius:8px; padding:9px 12px; font-size:.85rem; ${colors}`;
  el.innerHTML = html;
}

/** Validação local (rápida) + estado do botão Salvar. */
function render() {
  if (!st.modal || !st.info) return;
  const $ = (s) => st.modal.querySelector(s);
  const f = readForm();
  const info = st.info;
  const active = info.optional ? f.enabled : true;
  const next = Number(f.next_number) || 0;
  const min = Number(info.min_next_current ?? info.min_next) || 1;
  const fmt = { use_prefix: f.use_prefix, prefix: f.prefix, digits: f.digits };

  $('#dnLastHint').innerHTML = info.last_used_current
    ? `Último usado: <b>${esc(info.last_used_label_current || info.last_used_current)}</b>. Aceita ${min} ou maior.`
    : 'Nenhum número usado ainda.';
  $('#dnPreview').textContent = next ? formatNumber(next, fmt) : '—';
  $('#dnPreview').style.color = active ? '#1d4ed8' : '#94a3b8';
  $('#dnPreview').style.textDecoration = '';

  let error = '';
  if (f.use_prefix && !f.prefix) error = 'Escreva o prefixo ou desmarque "Usar prefixo".';
  else if (f.use_prefix && !/^[A-Za-z0-9À-ÿ\-/._#{}]*$/.test(f.prefix)) error = 'Use no prefixo só letras, números e os sinais - / . _ # (sem espaço).';
  else if (info.kind === 'serial' && f.prefix.includes('{ANO}')) error = '{ANO} não pode ser usado aqui: este número não recomeça por ano.';
  else if (!next) error = 'Informe o próximo número.';
  else if (f.digits && String(next).length > f.digits) error = `O número ${next} tem mais de ${f.digits} dígitos.`;
  else if (st.serverCheck && st.serverCheck.exists) {
    error = `O ${esc(info.one)} <b>${esc(st.serverCheck.preview)}</b> já existe. Para não repetir número, o próximo precisa ser <b>${min} ou maior</b>.`;
  } else if (next < min) {
    error = `O número <b>${esc(formatNumber(next, fmt))}</b> fica abaixo do último usado (${esc(info.last_used_label_current || info.last_used_current)}) e poderia repetir. O próximo precisa ser <b>${min} ou maior</b>.`;
  }

  if (error) {
    $('#dnNext').style.borderColor = '#dc2626';
    $('#dnPreview').style.color = '#94a3b8';
    $('#dnPreview').style.textDecoration = 'line-through';
    showAlert('error', `⚠ ${error}`);
  } else {
    $('#dnNext').style.borderColor = '';
    showAlert(null, '');
  }
  $('#dnSave').disabled = st.busy || !!error;
}

/** Confere no servidor (número existente / último usado para o prefixo digitado). */
function scheduleCheck() {
  clearTimeout(st.checkTimer);
  st.serverCheck = null;
  st.checkTimer = setTimeout(async () => {
    const seq = ++st.checkSeq;
    const f = readForm();
    if (!f.next_number || (f.use_prefix && !f.prefix)) return;
    if (f.digits && f.next_number.length > f.digits) return;
    try {
      const r = await api(`/${st.info.key}/check`, { method: 'POST', body: f });
      if (seq !== st.checkSeq) return;
      st.serverCheck = r;
      st.info.min_next_current = r.min_next;
      st.info.last_used_current = r.last_used;
      st.info.last_used_label_current = r.last_used_label;
      render();
    } catch { /* validação do servidor no Salvar */ }
  }, 300);
}

export async function openDocumentNumberingModal(key, { onSaved } = {}) {
  const m = buildModal();
  const $ = (s) => m.querySelector(s);
  st.onSaved = onSaved || null;
  st.serverCheck = null;
  let info;
  try {
    info = await api(`/${encodeURIComponent(key)}`);
  } catch (err) {
    const { showCenterModal } = await import('/public/includes/js/centerAlertModal.js');
    showCenterModal({ variant: 'error', title: 'Numeração', message: err.message || 'Não foi possível abrir a numeração.' });
    return;
  }
  st.info = { ...info, min_next_current: info.min_next, last_used_current: info.last_used, last_used_label_current: info.last_used_label };

  $('#dnTitle').textContent = `🔢 Numeração — ${info.label}`;
  $('#dnSub').textContent = info.updated_at
    ? `Última alteração: ${new Date(info.updated_at).toLocaleString('pt-BR')}${info.updated_by ? ` por ${info.updated_by}` : ''}`
    : 'Próximo número e prefixo dos novos documentos.';
  $('#dnEnabledRow').style.display = info.optional ? '' : 'none';
  $('#dnEnabled').checked = info.optional ? !!info.enabled : true;
  $('#dnUsePrefix').checked = !!info.use_prefix;
  $('#dnPrefix').value = info.use_prefix ? info.prefix : '';
  $('#dnPrefixHint').textContent = info.kind === 'text'
    ? 'Até 15 caracteres: letras, números e - / . _ # · {ANO} = ano atual'
    : 'Até 15 caracteres: letras, números e - / . _ #';
  $('#dnDigits').value = String(info.digits || 0);
  if (!$('#dnDigits').value) $('#dnDigits').value = '0';
  $('#dnNext').value = String(info.next_number || info.min_next || 1);
  $('#dnHint').textContent = `${info.kind === 'serial' ? 'Os documentos já lançados mantêm o número. ' : ''}${info.hint || ''}`;
  syncPrefixState();
  render();
  m.classList.add('is-open');
  m.setAttribute('aria-hidden', 'false');
  setTimeout(() => $('#dnNext')?.focus(), 30);
}

function closeModal() {
  if (st.busy) return;
  st.modal?.classList.remove('is-open');
  st.modal?.setAttribute('aria-hidden', 'true');
}

async function save() {
  if (st.busy) return;
  const f = readForm();
  st.busy = true;
  render();
  try {
    const saved = await api(`/${st.info.key}`, { method: 'PUT', body: f });
    st.busy = false;
    await loadDocNumberFormats({ refresh: true });
    closeModal();
    const { showCenterModal } = await import('/public/includes/js/centerAlertModal.js');
    showCenterModal({
      variant: 'success',
      title: 'Numeração salva',
      message: saved.active
        ? `O próximo ${esc(saved.one)} vai sair como <b>${esc(saved.preview)}</b>.`
        : 'Numeração automática desligada: o Nº do documento continua sendo digitado.',
    });
    if (typeof st.onSaved === 'function') st.onSaved(saved);
  } catch (err) {
    st.busy = false;
    const p = err.payload || {};
    if (p.code === 'NUMBER_IN_USE') {
      st.info.min_next_current = p.min_next;
      st.info.last_used_current = p.last_used;
    }
    render();
    showAlert('error', `⚠ ${esc(err.message || 'Não foi possível salvar.')}`);
  }
}

/** Liga um botão ⚙ ao modal do módulo. */
export function mountDocumentNumberingButton(button, key, { onSaved } = {}) {
  const btn = typeof button === 'string' ? document.querySelector(button) : button;
  if (!btn || btn.dataset.dnBound) return false;
  btn.dataset.dnBound = '1';
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    openDocumentNumberingModal(key, { onSaved });
  });
  return true;
}

export const NUMBERING_GEAR_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h16"/><path d="M4 15h16"/><path d="M10 3 8 21"/><path d="M16 3l-2 18"/></svg>';

export default {
  loadDocNumberFormats,
  formatDocNumber,
  formatNumber,
  openDocumentNumberingModal,
  mountDocumentNumberingButton,
};
