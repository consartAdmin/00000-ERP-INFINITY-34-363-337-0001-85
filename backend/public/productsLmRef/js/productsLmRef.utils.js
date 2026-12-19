// productsLmRef.utils.js — helpers da tela Vínculo Ref. (CONSART ERP)
import { showCenterModal } from '/public/includes/js/centerAlertModal.js';
import { formatCpfCnpj } from '/public/includes/js/documentMask.js';

export const qs = (sel) => document.querySelector(sel);
export const apiBase = () => window.API_BASE || window.location.origin;

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

export const fmtDoc = (v) => {
  const d = String(v ?? '').replace(/\D/g, '');
  return d ? formatCpfCnpj(d) : '';
};

export function fmtDateTime(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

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
