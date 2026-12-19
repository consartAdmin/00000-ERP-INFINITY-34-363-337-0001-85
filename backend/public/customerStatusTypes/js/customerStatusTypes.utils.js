// ╔════════════════════════════════════════════════════════════╗
// ║ customerStatusTypes.utils.js — Helpers                       ║
// ║ Avisos/confirmações via centerAlertModal (sem alert nativo)  ║
// ╚════════════════════════════════════════════════════════════╝

import { showCenterModal } from '/public/includes/js/centerAlertModal.js';

export const DEFAULT_COLOR = '#FF0000';
export const FALLBACK_COLOR = '#64748B';

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

export const isValidHexColor = (value) => /^#[0-9A-F]{6}$/i.test(String(value || '').trim());

export function normalizeHexColor(value) {
  const raw = String(value ?? '').trim().toUpperCase();
  if (!raw) return '';
  return raw.startsWith('#') ? raw : `#${raw}`;
}

export const safeColor = (value, fallback = FALLBACK_COLOR) => (isValidHexColor(value) ? String(value).toUpperCase() : fallback);

export async function showToast(message, variant = 'info') {
  try {
    await showCenterModal({
      variant,
      title: { success: 'Sucesso', error: 'Erro', warning: 'Atenção' }[variant] || 'Informação',
      message,
      timeoutMs: variant === 'success' ? 2500 : null,
      buttons: [{ label: 'OK', variant: 'ok' }],
    });
  } catch { window.alert(message); }
}

export async function askConfirm(message, title = 'Confirmar', okLabel = 'Confirmar') {
  try {
    return (await showCenterModal({
      variant: 'warning', title, message, timeoutMs: null,
      buttons: [
        { label: 'Cancelar', variant: 'cancel', action: () => false },
        { label: okLabel, variant: 'ok', action: () => true },
      ],
    })) === true;
  } catch { return window.confirm(message); }
}
