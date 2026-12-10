import { uiConfirm } from '/public/includes/js/centerDialogs.js';
// ╔══════════════════════════════════════════════════════════════════════╗
// ║ supplierReturns.modal.js — Diálogos de confirmação e alerta          ║
// ║ CONSART ERP | Devolução ao Fornecedor                                ║
// ║ Ponto único para trocar os diálogos nativos por modais do ERP.       ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

export function confirmAction(message) {
  return uiConfirm(message);
}

export function showAlert(message) {
  window.alert(message);
}
