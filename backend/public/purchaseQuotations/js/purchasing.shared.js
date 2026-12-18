// ╔══════════════════════════════════════════════════════════════════════╗
// ║ purchasing.shared.js — utilitários das telas de Compras              ║
// ║ (Cotações de Compra e Ordens de Compra)                              ║
// ║ - api: fetch com token para /api/purchasing                          ║
// ║ - avisos/confirmação (centerAlertModal)                              ║
// ║ - formatação BR, autocomplete, PDF, modal de e-mail                  ║
// ║ Regras de zoom: popups posicionados por rect dividem por             ║
// ║ window.CONSART_UI_ZOOM (ver erp-00002-ui-zoom-bold).                 ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { showCenterModal } from '/public/includes/js/centerAlertModal.js';
import { Modal } from '/public/includes/js/modal.js';

export const BASE = '/api/purchasing';

/* ── auth / fetch ────────────────────────────────────────────────────── */
function getAuthToken() {
  const keys = ['token', 'authToken', 'accessToken', 'access_token', 'auth_token', 'jwt'];
  for (const storage of [window.localStorage, window.sessionStorage]) {
    for (const key of keys) {
      const value = storage.getItem(key);
      if (value) return value.replace(/^Bearer\s+/i, '').trim();
    }
    const auth = storage.getItem('auth') || storage.getItem('user');
    if (auth) {
      try {
        const parsed = JSON.parse(auth);
        const value = parsed?.token || parsed?.accessToken || parsed?.access_token;
        if (value) return String(value).replace(/^Bearer\s+/i, '').trim();
      } catch { /* ignora */ }
    }
  }
  return null;
}

function headers(json) {
  const token = getAuthToken();
  return {
    Accept: 'application/json',
    ...(json ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function request(path, { method = 'GET', body } = {}) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    credentials: 'include',
    cache: 'no-store',
    headers: headers(body !== undefined),
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) {
    throw new Error(data.error || data.message || `Erro HTTP ${response.status}`);
  }
  return data.data;
}

export const api = {
  get: (path) => request(path),
  post: (path, body = {}) => request(path, { method: 'POST', body }),
  put: (path, body = {}) => request(path, { method: 'PUT', body }),
  del: (path) => request(path, { method: 'DELETE' }),
  async blob(path) {
    const response = await fetch(`${BASE}${path}`, { credentials: 'include', cache: 'no-store', headers: headers(false) });
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      throw new Error(data?.error || data?.message || `Erro HTTP ${response.status}`);
    }
    return response.blob();
  },
};

/* ── avisos ──────────────────────────────────────────────────────────── */
export function notify(message, type = 'success', title = 'Compras') {
  const variant = ['error', 'warning', 'info'].includes(type) ? type : 'success';
  showCenterModal({
    variant,
    title: variant === 'error' ? 'Erro' : (variant === 'warning' ? 'Atenção' : title),
    message: String(message ?? ''),
    timeoutMs: variant === 'success' ? 2500 : undefined,
  });
}

export async function confirmCenter(message, { title = 'Confirmar', confirmLabel = 'Confirmar' } = {}) {
  const button = await showCenterModal({
    variant: 'warning',
    title,
    message: String(message ?? ''),
    timeoutMs: null,
    buttons: [{ label: 'Cancelar', variant: 'cancel' }, { label: confirmLabel, variant: 'confirm' }],
  });
  return String(button?.variant || '').toLowerCase() === 'confirm';
}

/* ── formatação ──────────────────────────────────────────────────────── */
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export const fmtMoney = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const fmtNum = (v, d = 2) => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
export const fmtQty = (v) => Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 });
/** Preço: 2 casas, ou até 4 quando há frações de centavo. */
export function fmtPrice(v) {
  if (v === null || v === undefined || v === '') return '';
  const n = Number(v);
  const frac = Math.abs(n * 100 - Math.round(n * 100)) > 1e-6;
  return n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: frac ? 4 : 2 });
}
export const fmtDate = (v) => (v ? String(v).slice(0, 10).split('-').reverse().join('/') : '');
export const fmtPct = (v) => (v === null || v === undefined ? '—' : `${v > 0 ? '+' : ''}${fmtNum(v, 1)}%`);
export const todayIso = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
export function addDaysIso(days) {
  const d = new Date();
  d.setDate(d.getDate() + Number(days || 0));
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function fmtTaxId(v) {
  const d = String(v || '').replace(/\D/g, '');
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return v || '';
}

export const QUOTATION_STATUS = {
  DRAFT: { label: 'Rascunho', pill: '' },
  QUOTING: { label: 'Em cotação', pill: 'summary-pill--primary' },
  FINISHED: { label: 'Finalizada', pill: 'summary-pill--success' },
  CANCELLED: { label: 'Cancelada', pill: 'summary-pill--danger' },
};
export const ORDER_STATUS = {
  OPEN: { label: 'Aberta', pill: '' },
  SENT: { label: 'Enviada', pill: 'summary-pill--primary' },
  PARTIAL: { label: 'Recebida parcial', pill: 'summary-pill--warning' },
  RECEIVED: { label: 'Recebida', pill: 'summary-pill--success' },
  CANCELLED: { label: 'Cancelada', pill: 'summary-pill--danger' },
};
export function statusPill(map, status) {
  const s = map[status] || { label: status, pill: '' };
  return `<span class="summary-pill ${s.pill}">${escapeHtml(s.label)}</span>`;
}

/* ── PDF ─────────────────────────────────────────────────────────────── */
export async function openPdf(path, { filename = 'documento.pdf', download = false } = {}) {
  const blob = await api.blob(path);
  const url = URL.createObjectURL(blob);
  if (download) {
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
  } else {
    const win = window.open(url, '_blank');
    if (!win) {
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
    }
  }
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export async function withBusy(button, fn, label = 'Aguarde...') {
  const text = button?.querySelector('span');
  const original = text?.textContent;
  if (button) button.disabled = true;
  if (text) text.textContent = label;
  try {
    return await fn();
  } finally {
    if (button) button.disabled = false;
    if (text) text.textContent = original;
  }
}

/* ── autocomplete (lista flutuante sob o input) ──────────────────────── */
export function createAutocomplete(input, { search, render, onPick, minLength = 2, delay = 250 }) {
  const box = document.createElement('div');
  box.className = 'pc-ac';
  box.hidden = true;
  document.body.appendChild(box);
  let timer = null;
  let items = [];
  let active = -1;
  let seq = 0;

  const zoom = () => Number(window.CONSART_UI_ZOOM || 1) || 1;
  function place() {
    const r = input.getBoundingClientRect();
    const z = zoom();
    box.style.left = `${(r.left + window.scrollX) / z}px`;
    box.style.top = `${(r.bottom + window.scrollY) / z + 2}px`;
    box.style.minWidth = `${r.width / z}px`;
  }
  function close() { box.hidden = true; active = -1; }
  function paint() {
    box.innerHTML = items.length
      ? items.map((it, i) => `<div class="pc-ac__item${i === active ? ' is-active' : ''}" data-i="${i}">${render(it)}</div>`).join('')
      : '<div class="pc-ac__empty">Nada encontrado.</div>';
    place();
    box.hidden = false;
  }
  function pick(i) {
    const it = items[i];
    if (!it) return;
    close();
    onPick(it);
  }
  async function run() {
    const q = input.value.trim();
    if (q.length < minLength) { close(); return; }
    const my = ++seq;
    try {
      const result = await search(q);
      if (my !== seq) return;
      items = result || [];
      active = items.length ? 0 : -1;
      paint();
    } catch (error) {
      console.warn('[compras] busca', error);
    }
  }
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, delay); });
  input.addEventListener('keydown', (e) => {
    if (box.hidden) { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(timer); run(); } return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(items.length - 1, active + 1); paint(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(0, active - 1); paint(); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(active); }
    else if (e.key === 'Escape') { close(); }
  });
  box.addEventListener('mousedown', (e) => {
    const el = e.target.closest('[data-i]');
    if (el) { e.preventDefault(); pick(Number(el.dataset.i)); }
  });
  input.addEventListener('blur', () => setTimeout(close, 150));
  window.addEventListener('resize', () => { if (!box.hidden) place(); });
  window.addEventListener('scroll', () => { if (!box.hidden) place(); }, true);
  return { close };
}

/* ── modal de e-mail (pedido de cotação / ordem de compra) ───────────── */
let emailResolve = null;
function ensureEmailModal() {
  let modal = document.getElementById('pcEmailModal');
  if (modal) return modal;
  modal = document.createElement('div');
  modal.className = 'modal modal-width-6 modal-header-color-3 modal-footer-color-3';
  modal.id = 'pcEmailModal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-hidden', 'true');
  modal.innerHTML = `
    <div class="modal__backdrop" data-modal-close="backdrop"></div>
    <div class="modal__dialog">
      <section class="modal__panel" role="document">
        <header class="modal__header">
          <h3 class="modal__title" id="pcEmailTitle">Enviar por e-mail</h3>
          <button type="button" class="modal__close" data-modal-close aria-label="Fechar">✕</button>
        </header>
        <form id="pcEmailForm" class="modal__body modal-section" autocomplete="off" novalidate>
          <div class="modal-form-grid modal-form-grid--6 fields-value-bold">
            <div class="fields fields-h-6 fields-w-full fields-font-3 modal-field--span-full">
              <label for="pcEmailTo">Para (separe vários com vírgula)</label>
              <input id="pcEmailTo" type="text" class="pc-no-upper" required>
            </div>
            <div class="fields fields-h-6 fields-w-full fields-font-3 modal-field--span-full">
              <label for="pcEmailAccount">Enviar pela conta</label>
              <select id="pcEmailAccount"></select>
            </div>
            <div class="fields fields-h-6 fields-w-full fields-font-3 modal-field--span-full">
              <label for="pcEmailSubject">Assunto</label>
              <input id="pcEmailSubject" type="text">
            </div>
            <div class="fields fields-w-full fields-font-3 modal-field--span-full">
              <label for="pcEmailMessage">Mensagem</label>
              <textarea id="pcEmailMessage" rows="9" class="pc-textarea"></textarea>
            </div>
            <small class="modal-field--span-full pc-muted" id="pcEmailHint">O PDF vai anexado.</small>
          </div>
        </form>
        <footer class="modal__footer">
          <button type="button" class="btn btn-toolbar btn-sm" data-modal-close><span>Cancelar</span></button>
          <button type="submit" form="pcEmailForm" class="btn btn-new btn-sm" id="pcEmailSend"><span>✉️ Enviar</span></button>
        </footer>
      </section>
    </div>`;
  document.body.appendChild(modal);
  modal.addEventListener('modal:close', () => { if (emailResolve) { emailResolve(null); emailResolve = null; } });
  return modal;
}

/**
 * Abre o modal com os dados padrão (GET defaultsPath) e envia (POST sendPath).
 * extraBody: campos a mais no POST (ex.: supplier_id). Resolve com o retorno do envio ou null.
 */
export async function sendEmailDialog({ title, defaultsPath, sendPath, extraBody = {}, hint = '' }) {
  const modal = ensureEmailModal();
  const defaults = await api.get(defaultsPath);
  modal.querySelector('#pcEmailTitle').textContent = title;
  modal.querySelector('#pcEmailTo').value = defaults.to || '';
  modal.querySelector('#pcEmailSubject').value = defaults.subject || '';
  modal.querySelector('#pcEmailMessage').value = defaults.message || '';
  modal.querySelector('#pcEmailHint').textContent = hint || 'O PDF vai anexado.';
  const sel = modal.querySelector('#pcEmailAccount');
  sel.innerHTML = (defaults.accounts || []).map((a) => `<option value="${a.id}"${a.is_default ? ' selected' : ''}>${escapeHtml(a.label)} (${escapeHtml(a.email_address)})</option>`).join('')
    || '<option value="">Nenhuma conta configurada (Configurações > E-mail)</option>';

  return new Promise((resolve) => {
    emailResolve = resolve;
    const form = modal.querySelector('#pcEmailForm');
    const button = modal.querySelector('#pcEmailSend');
    form.onsubmit = async (event) => {
      event.preventDefault();
      const to = modal.querySelector('#pcEmailTo').value.trim();
      if (!to) { notify('Informe o e-mail do destinatário.', 'warning'); return; }
      try {
        const result = await withBusy(button, () => api.post(sendPath, {
          ...extraBody,
          to: to.toLowerCase(),
          subject: modal.querySelector('#pcEmailSubject').value,
          message: modal.querySelector('#pcEmailMessage').value,
          account_id: Number(sel.value) || undefined,
        }), 'Enviando...');
        const r = emailResolve;
        emailResolve = null;
        Modal.close(modal);
        notify(`E-mail enviado para ${result.to}.`);
        r?.(result);
      } catch (error) {
        notify(`Não foi possível enviar: ${error.message}`, 'error');
      }
    };
    Modal.open(modal, { focusSelector: '#pcEmailTo' });
  });
}
