// ╔════════════════════════════════════════════════════════════════════╗
// ║ centerDialogs.js — substitutos de alert/confirm/prompt (ESM)       ║
// ║ Todos usam o showCenterModal do design system (centerAlertModal).  ║
// ╚════════════════════════════════════════════════════════════════════╝
//
// Antes                         Depois
// alert('Salvo!')               uiAlert('Salvo!')
// if (confirm('Excluir?'))      if (await uiConfirm('Excluir?'))
// const v = prompt('Qtd', 1)    const v = await uiPrompt('Qtd', 1)
//
// - O texto é escapado (pode vir do usuário/API) e \n vira quebra de linha.
// - uiAlert escolhe a cor pelo texto (erro → error, sucesso → success,
//   demais → warning); passe { variant, title } para fixar.
// - uiConfirm resolve true só no botão de confirmar (ESC/fundo = false).
// - uiPrompt resolve o texto digitado ou null (cancelar), igual ao prompt().
// - Também ficam em window.uiAlert/uiConfirm/uiPrompt para scripts antigos
//   (sem type="module"): basta a página carregar este arquivo ou o core.js.

import { showCenterModal } from '/public/includes/js/centerAlertModal.js';

const TITLES = {
  error: 'Erro',
  warning: 'Atenção',
  success: 'Sucesso',
  info: 'Aviso',
};

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function toHtml(message) {
  return escapeHtml(message).replace(/\r?\n/g, '<br>');
}

function guessVariant(message) {
  const text = String(message ?? '').toLowerCase();
  if (/(erro|falha|falhou|não foi possível|nao foi possivel|inválid|invalid|negad)/.test(text)) return 'error';
  if (/(sucesso|salv[oa]s?\b|atualizad|cadastrad|excluíd|excluid|removid|gerad[oa]|enviad|conclu[ií]d|finalizad|copiad|importad)/.test(text)) return 'success';
  return 'warning';
}

function normalizeOptions(opts) {
  return typeof opts === 'string' ? { title: opts } : (opts || {});
}

/** Aviso simples (substitui alert). Retorna Promise que resolve ao fechar. */
export function uiAlert(message, opts) {
  const o = normalizeOptions(opts);
  const variant = o.variant || guessVariant(message);
  return showCenterModal({
    variant,
    title: o.title || TITLES[variant] || 'Aviso',
    message: toHtml(message),
    ...(o.timeoutMs !== undefined ? { timeoutMs: o.timeoutMs } : {}),
  });
}

/** Confirmação (substitui confirm). Resolve true/false. */
export async function uiConfirm(message, opts) {
  const o = normalizeOptions(opts);
  const result = await showCenterModal({
    variant: o.variant || 'warning',
    title: o.title || 'Confirmar',
    message: toHtml(message),
    okText: o.okText || 'Confirmar',
    closeText: o.closeText || 'Cancelar',
    timeoutMs: null,
  });
  return result === true;
}

let promptSeq = 0;

/** Campo de texto (substitui prompt). Resolve o texto ou null. */
export async function uiPrompt(message, defaultValue = '', opts) {
  const o = normalizeOptions(opts);
  promptSeq += 1;
  const inputId = `cmPromptInput${promptSeq}`;
  const type = o.type || 'text';

  const pending = showCenterModal({
    variant: o.variant || 'info',
    title: o.title || 'Informe',
    message: `
      <div class="fields fields-h-6">
        <span>${toHtml(message)}</span>
        <input id="${inputId}" type="${escapeHtml(type)}" value="${escapeHtml(defaultValue ?? '')}" autocomplete="off">
      </div>`,
    closeOnEscape: true,
    buttons: [
      { label: o.closeText || 'Cancelar', variant: 'cancel', action: () => null },
      {
        label: o.okText || 'Confirmar',
        variant: 'ok',
        action: (modalRef) => {
          const input = modalRef.card.querySelector(`#${inputId}`);
          return input ? String(input.value) : '';
        },
      },
    ],
  });

  window.setTimeout(() => {
    const input = document.getElementById(inputId);
    if (!input) return;
    input.focus();
    input.select?.();
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      input.closest('.center-modal')?.querySelector('.cm-footer .cm-ok')?.click();
    });
  }, 30);

  const result = await pending;
  return typeof result === 'string' ? result : null;
}

window.uiAlert = uiAlert;
window.uiConfirm = uiConfirm;
window.uiPrompt = uiPrompt;

export default { uiAlert, uiConfirm, uiPrompt };
