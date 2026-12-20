// ╔══════════════════════════════════════════════════════════════╗
// ║ budgets.customerEdit.js — Editar cliente no orçamento        ║
// ║ Botão ao lado do Cliente: "+" sem cliente (cadastro rápido)  ║
// ║ e lápis com cliente escolhido (abre a Edição de Clientes     ║
// ║ completa num modal, via iframe customersEdit.html?embed=1).  ║
// ║ Ao salvar, o orçamento recarrega os dados do cliente.        ║
// ╚══════════════════════════════════════════════════════════════╝

'use strict';

import { $, state } from './budgets.core.js';
import { toast } from './budgets.infra.js';
import { Modal } from '/public/includes/js/modal.js';

const MODAL_ID = 'customerEditModal';
const FRAME_ID = 'customerEditFrame';
const EDIT_PAGE = '/public/customersEdit/customersEdit.html';

const ICON_PLUS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
const ICON_EDIT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';

let bound = false;
let onSavedCallback = null;
let currentMode = '';

function fmtDoc(v) {
  const d = String(v || '').replace(/\D+/g, '');
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return String(v || '').trim();
}

/* Prefixo do sistema no gateway (ex.: /sodiminas em erp.consart.com.br/sodiminas).
   O iframe precisa dele: sem o prefixo, as chamadas /api/ da página do cliente
   iam para o sistema da raiz (outra empresa) e davam "Cliente não encontrado". */
function appBasePath() {
  const p = window.location.pathname;
  const i = p.indexOf('/public/');
  return i > 0 ? p.slice(0, i) : '';
}

const pageUrl = (path) => appBasePath() + (window.erpCompanyUrl ? window.erpCompanyUrl(path) : path);

/* Cliente do orçamento: só vale se o campo ainda mostra o nome escolhido. */
export function getBudgetCustomerId() {
  const header = state.editing?.header || {};
  const id = header.customer_id;
  if (id == null || id === '') return null;

  const typed = String($('#cliBusca')?.value || '').trim();
  const name = String(header.customer_name || header.nome_razao_social || '').trim();
  if (!typed || (name && typed !== name)) return null;

  return id;
}

/* Troca o botão entre "+" (novo) e lápis (editar). */
export function syncCustomerButton() {
  const btn = $('#btnCliNovo');
  if (!btn) return;

  const mode = getBudgetCustomerId() ? 'edit' : 'new';
  if (mode === currentMode) return;
  currentMode = mode;

  const label = mode === 'edit' ? 'Editar cliente' : 'Cadastrar novo cliente';
  btn.innerHTML = mode === 'edit' ? ICON_EDIT : ICON_PLUS;
  btn.title = label;
  btn.setAttribute('aria-label', label);
  btn.dataset.mode = mode;
  const sr = btn.parentElement?.querySelector('.sr-only');
  if (sr) sr.textContent = mode === 'edit' ? 'Editar cliente' : 'Novo cliente';
}

function frame() {
  return document.getElementById(FRAME_ID);
}

function onFrameMessage(ev) {
  if (ev.origin !== window.location.origin) return;
  if (ev.source !== frame()?.contentWindow) return;

  const type = ev.data?.type;
  if (type === 'customersEdit:close') {
    Modal.close(MODAL_ID);
    return;
  }

  if (type === 'customersEdit:saved') {
    Modal.close(MODAL_ID);
    toast.success('Cliente', 'Alterações do cliente gravadas.', 2000);
    const cb = onSavedCallback;
    if (typeof cb === 'function') cb(ev.data.customerId, ev.data.customer || null);
  }
}

function saveFromFrame() {
  const doc = frame()?.contentDocument;
  const form = doc?.getElementById('formCliente');
  if (!form) {
    toast.warn('Cliente', 'A edição do cliente ainda está carregando.');
    return;
  }
  form.requestSubmit();
}

function bindOnce() {
  if (bound) return;
  bound = true;

  Modal.setup();
  window.addEventListener('message', onFrameMessage);
  $('#btnCustomerEditSave')?.addEventListener('click', saveFromFrame);

  // Ao fechar, descarrega a página do cliente (não fica rodando por trás).
  document.getElementById(MODAL_ID)?.addEventListener('modal:close', () => {
    const f = frame();
    if (f) f.src = 'about:blank';
  });
}

export function openCustomerEditModal({ customerId, onSaved } = {}) {
  if (customerId == null || customerId === '') return;
  bindOnce();

  onSavedCallback = onSaved || null;

  const name = String($('#cliBusca')?.value || '').trim();
  const doc = fmtDoc($('#cliDoc')?.value);
  const sub = $('#customerEditModalSubtitle');
  if (sub) sub.textContent = [name, doc].filter(Boolean).join(' · ') || 'Cliente';

  const f = frame();
  if (f) f.src = pageUrl(`${EDIT_PAGE}?id=${encodeURIComponent(customerId)}&embed=1`);

  Modal.open(MODAL_ID, { focusSelector: '#btnCustomerEditSave' });
}

/* Mantém o botão sincronizado (vários pontos mudam o cliente sem evento). */
export function initCustomerEditButton() {
  bindOnce();
  syncCustomerButton();
  $('#cliBusca')?.addEventListener('input', syncCustomerButton);
  setInterval(syncCustomerButton, 400);
}
