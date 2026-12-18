/* ╔══════════════════════════════════════════════════════════════════╗
 * ║ nfeInbox.modal.js — Modais e mensagens | CONSART ERP (ESM)      ║
 * ╚══════════════════════════════════════════════════════════════════╝ */
'use strict';

import { showCenterModal } from '/public/includes/js/centerAlertModal.js';
import { formatMoney, parseMoney } from './nfeInbox.utils.js';

export function notify(message, type = 'info', title) {
  const variant = String(type || 'info').toLowerCase();
  const modalTitle = title || (variant === 'error' ? 'Erro' : variant === 'success' ? 'Sucesso' : 'Aviso');
  console[variant === 'error' ? 'error' : 'log']('[nfeInbox]', message);

  try {
    if (typeof showCenterModal === 'function') {
      showCenterModal({ title: modalTitle, message: String(message ?? ''), variant, okText: 'OK' });
      return;
    }
  } catch (error) {
    console.error('[nfeInbox] Falha ao abrir o modal central:', error);
  }
  window.alert(String(message ?? ''));
}

export function createModalManager(dom) {
  const setHidden = (element, hidden) => { if (element) element.hidden = hidden; };

  // Modal de detalhes: montado por nfeInbox.detail.js (padrão modal.js).
  // init.js injeta a instância em modals.detail.
  let pendingDetail = null;
  function fillDetail(data = {}) { pendingDetail = data; }

  function fillEntry({ accessKey, issuer, total } = {}) {
    if (dom.$entryChave) dom.$entryChave.textContent = accessKey || '-';
    if (dom.$entryEmitente) dom.$entryEmitente.textContent = issuer || '-';
    if (dom.$entryValor) dom.$entryValor.textContent = total ? formatMoney(total) : '-';
  }

  return {
    detail: null,
    showDetail() { this.detail?.open(pendingDetail || {}); },
    closeDetail() { this.detail?.close(); },
    showEntry: () => setHidden(dom.$entryModal, false),
    closeEntry: () => setHidden(dom.$entryModal, true),
    closeAll() { this.detail?.close(); setHidden(dom.$entryModal, true); },
    fillDetail,
    fillEntry,
    getEntryData: () => ({
      accessKey: (dom.$entryChave?.textContent || '').trim(),
      issuer: (dom.$entryEmitente?.textContent || '').trim(),
      total: parseMoney(dom.$entryValor?.textContent || ''),
    }),
  };
}
