import { notify } from '/public/includes/js/listPage.js';

// ╔══════════════════════════════════════════════════════════════════════╗
// ║ usersProfile.utils.js                                               ║
// ║ Utilitários do módulo Perfis de Usuários                            ║
// ╚══════════════════════════════════════════════════════════════════════╝

export const $ = (selector, root = document) => root.querySelector(selector);

export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

export function getApiRows(result) {
  if (Array.isArray(result)) return result;
  if (Array.isArray(result?.data)) return result.data;
  if (Array.isArray(result?.rows)) return result.rows;
  if (Array.isArray(result?.data?.rows)) return result.data.rows;
  return [];
}

export function formatDateTime(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

export function showMessage(message, type = 'info') {
  // antes caía no alert() nativo (window.Alert não existe nesta tela)
  return notify(message, { warn: 'warning' }[type] || type);
}
