// ╔════════════════════════════════════════════════════════════╗
// ║ implementationConsart.utils.js — Helpers e rótulos          ║
// ║ Avisos/confirmações via centerAlertModal (sem alert nativo) ║
// ╚════════════════════════════════════════════════════════════╝

import { showCenterModal } from '/public/includes/js/centerAlertModal.js';

export const $ = (id) => document.getElementById(id);

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export const norm = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

export function dateBR(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '—';
}
export const isoDay = (value) => (/^(\d{4}-\d{2}-\d{2})/.exec(String(value || '')) || [])[1] || '';
export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const pill = (text, tone) => `<span class="summary-pill summary-pill--${tone}">${esc(text)}</span>`;

export const PROJECT_STATUS = {
  NAO_INICIADA: ['Não iniciada', 'warning'], EM_ANDAMENTO: ['Em andamento', 'info'],
  CONCLUIDA: ['Concluída', 'success'], CANCELADA: ['Cancelada', 'danger'], LATE: ['Atrasada', 'danger'],
};
export const ITEM_STATUS = {
  NAO_INICIADO: ['Não iniciado', 'warning'], EM_ANDAMENTO: ['Em andamento', 'info'],
  CONCLUIDO: ['Concluído', 'success'], NAO_CONTRATADO: ['Não contratado', 'danger'],
};
export const TRAINING = { AGENDADO: ['Agendado', 'info'], FEITO: ['Feito', 'success'], NAO_PRECISA: ['Não precisa', 'primary'] };
export const DEMAND_STATUS = {
  ABERTA: ['Aberta', 'primary'], EM_ANALISE: ['Em análise', 'warning'], EM_DESENVOLVIMENTO: ['Em desenvolvimento', 'info'],
  ENTREGUE: ['Entregue', 'success'], RECUSADA: ['Recusada', 'danger'],
};
export const DEMAND_TYPE = { MELHORIA: 'Melhoria', CUSTOMIZACAO: 'Customização', ERRO: 'Erro', DUVIDA: 'Dúvida' };
export const PRIORITY = { ALTA: ['Alta', 'danger', 1], MEDIA: ['Média', 'warning', 2], BAIXA: ['Baixa', 'success', 3] };

export const statusPill = (map, code) => (map[code] ? pill(map[code][0], map[code][1]) : esc(code || '—'));

export function bar(pct) {
  const p = Math.max(0, Math.min(100, Math.round(pct || 0)));
  return `<span class="impl-bar${p === 100 ? ' is-done' : ''}"><i style="width:${p}%"></i></span><span class="impl-pct">${p}%</span>`;
}

export async function showToast(message, variant = 'info') {
  try {
    await showCenterModal({
      variant,
      title: { success: 'Sucesso', error: 'Erro', warning: 'Atenção' }[variant] || 'Informação',
      message,
      timeoutMs: variant === 'success' ? 2200 : null,
      buttons: [{ label: 'OK', variant: 'ok' }],
    });
  } catch { /* sem modal */ }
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
  } catch { return false; }
}

export function openModal(el) { el?.classList.add('is-open'); }
export function closeModal(el) { el?.classList.remove('is-open'); }

/** Abre o seletor de arquivo e devolve o File escolhido (ou null). */
export function pickFile(input = $('fileInputGeneric')) {
  return new Promise((resolve) => {
    input.value = '';
    const onChange = () => { input.removeEventListener('change', onChange); resolve(input.files?.[0] || null); };
    input.addEventListener('change', onChange);
    input.click();
  });
}

/** Compara para ordenar: números, datas ISO e textos pt-BR. */
export function compareBy(col, dir = 'asc') {
  return (a, b) => {
    let va = a?.[col]; let vb = b?.[col];
    let res;
    if (typeof va === 'number' || typeof vb === 'number') res = (Number(va) || 0) - (Number(vb) || 0);
    else {
      va = va == null || va === '' ? '\uffff' : String(va); vb = vb == null || vb === '' ? '\uffff' : String(vb);
      res = va.localeCompare(vb, 'pt-BR', { numeric: true, sensitivity: 'base' });
    }
    return dir === 'desc' ? -res : res;
  };
}

export function userOptions(users, selectedId) {
  return '<option value="">—</option>' + users.map((u) => `<option value="${u.user_id}"${Number(selectedId) === Number(u.user_id) ? ' selected' : ''}>${esc(u.name)}</option>`).join('');
}
