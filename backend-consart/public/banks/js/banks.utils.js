'use strict';
export const $ = (selector, root = document) => root.querySelector(selector);
export function setBusy(element, busy, text = 'Salvando...') {
  if (!element) return;
  if (busy) { element.dataset.oldText = element.textContent; element.textContent = text; }
  else if (element.dataset.oldText) { element.textContent = element.dataset.oldText; delete element.dataset.oldText; }
  element.disabled = busy;
}
export function notify(type, title, message) {
  return import('/public/includes/js/centerAlertModal.js')
    .then((m) => m.showCenterModal({ variant: type, title, message, timeoutMs: type === 'success' ? 2500 : null }));
}

