import { uiAlert, uiConfirm } from '/public/includes/js/centerDialogs.js';
// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: productsKits.modal.js                                         ║
// ║ MODULE: Products Kits — Messages and Confirmation                   ║
// ║ CONSART ERP | ESM                                                   ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

export function showMessage(message, type = 'info') {
  if (type === 'error') {
    uiAlert(`Erro: ${message}`);
    return;
  }

  uiAlert(message);
}

export function confirmDeactivateKit() {
  return uiConfirm('Deseja realmente inativar este kit?');
}
