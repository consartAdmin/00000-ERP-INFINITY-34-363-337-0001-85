// ╔══════════════════════════════════════════════════════════════════════╗
// ║ nfeInutilizarEvents.modal.js — Modal "Nova inutilização"            ║
// ║ MODULE: NF-e Inutilização de Numeração                              ║
// ║ CONSART ERP — abre/fecha pelo controlador padrão (modal.js)         ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { Modal } from '/public/includes/js/modal.js';

const MODAL_ID = 'modalNovaInutilizacao';
const OPEN_BUTTON_ID = 'btnNovaInutilizacao';

export const openModal = () => Modal.open(MODAL_ID, { focusSelector: '#numberStart' });
export const closeModal = () => Modal.close(MODAL_ID);

export function initModal() {
  Modal.setup();
  document.getElementById(OPEN_BUTTON_ID)?.addEventListener('click', openModal);
}
