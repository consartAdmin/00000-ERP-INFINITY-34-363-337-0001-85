// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: fiscalProfile.modal.js                                        ║
// ║ MODULE: Fiscal Profile — Alerts and Confirmation                    ║
// ║ CONSART ERP                                                         ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { showCenterModal } from '/public/includes/js/centerAlertModal.js';

export const toast = {
  info(title, message, timeoutMs = 3800) {
    return showCenterModal({ variant: 'info', title, message, timeoutMs });
  },

  success(title, message, timeoutMs = 4200) {
    return showCenterModal({ variant: 'success', title, message, timeoutMs });
  },

  warn(title, message) {
    return showCenterModal({ variant: 'warning', title, message });
  },

  error(title, message) {
    return showCenterModal({ variant: 'error', title, message });
  },
};

export async function confirmDeleteProfile(profile) {
  const name = String(profile.profile_name ?? '').replace(/[<>&]/g, '');
  return (await showCenterModal({
    variant: 'warning', title: 'Desativar perfil fiscal', timeoutMs: null,
    message: `Desativar o perfil fiscal <strong>"${name}"</strong>? Ele deixa de aparecer para escolher nas classificações.`,
    buttons: [
      { label: 'Cancelar', variant: 'cancel', action: () => false },
      { label: 'Desativar', variant: 'ok', action: () => true },
    ],
  })) === true;
}
