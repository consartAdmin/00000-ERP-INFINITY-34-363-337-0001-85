// grades.utils.js — helpers (avisos/confirmações via centerAlertModal)
import { showCenterModal } from '/public/includes/js/centerAlertModal.js';

export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#039;');
}

export async function showToast(message, variant = 'info') {
  try {
    await showCenterModal({
      variant,
      title: { success: 'Sucesso', error: 'Erro', warning: 'Atenção' }[variant] || 'Informação',
      message, timeoutMs: variant === 'success' ? 2500 : null,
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
