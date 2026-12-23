// ╔══════════════════════════════════════════════════════════════════════╗
// ║ nfeInutilizarEvents.render.js — Tabela, detalhes e feedback visual  ║
// ║ MODULE: NF-e Inutilização de Numeração                              ║
// ║ CONSART ERP                                                         ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { showCenterModal } from '/public/includes/js/centerAlertModal.js';
import { displayCpfCnpj } from '/public/includes/js/documentMask.js';
import { state } from './nfeInutilizarEvents.state.js';
import {
  escapeHtml,
  formatCnpj,
  formatDateTime,
  getMessageText,
  prettyJson,
  safeJsonString,
  truncate,
} from './nfeInutilizarEvents.utils.js';
import {
  getDisplayStatus,
  getDisplayStatusClass,
} from './nfeInutilizarEvents.validation.js';

/* =======================================================================
 * Feedback / loading states
 * ======================================================================= */
export function setFeedback(el, message, type = 'info') {
  // Sem painel de mensagens na tela: erros aparecem no modal central (padrão Consart).
  if (!el?.feedback) {
    if (type === 'error') showCenterModal({ variant: 'error', title: 'Inutilização de NF-e', message: message || 'Erro.' });
    return;
  }

  el.feedback.textContent = message || 'Pronto para operação.';
  el.feedback.className = 'nfei-feedback';
  el.feedback.dataset.type = type;

  if (type) el.feedback.classList.add(`is-${type}`);
}

export function setTableStatus(el, message) {
  if (!el?.tableStatus) return;
  el.tableStatus.textContent = message || '—';
}

export function setTotalRows(el, total) {
  const n = Number(total ?? 0);
  const info = document.getElementById('apTableInfo');
  if (info) info.textContent = `${n} ${n === 1 ? 'registro' : 'registros'}`;
  if (el?.totalRows) el.totalRows.textContent = String(n);
}

export function setSubmitLoading(el, loading) {
  state.submitting = Boolean(loading);

  if (!el?.btnSubmit) return;
  el.btnSubmit.disabled = state.submitting;
  const label = el.btnSubmit.querySelector('span') || el.btnSubmit;
  label.textContent = state.submitting ? 'Enviando...' : 'Finalizar inutilização';
}

export function setRefreshLoading(el, loading) {
  if (!el?.btnRefresh) return;
  el.btnRefresh.disabled = Boolean(loading);
  el.btnRefresh.textContent = loading
    ? 'Atualizando...'
    : 'Atualizar lista';
}

export function setDetailLoading(el, loading) {
  state.loadingDetail = Boolean(loading);

  if (loading && el?.detailsPanel) {
    el.detailsPanel.innerHTML = `
      <div class="nfei-empty-box">Carregando detalhes...</div>
    `;
  }
}

/* =======================================================================
 * Tabela
 * ======================================================================= */
function getRowMessage(item) {
  if (typeof item?.message === 'string') return item.message;
  if (item?.message != null) return safeJsonString(item.message);
  return '';
}

function renderEmptyRow(el) {
  el.tbodyInutilizacoes.innerHTML = `
    <tr>
      <td colspan="10" class="nfei-empty">Nenhum registro encontrado.</td>
    </tr>
  `;
}

// Situação em português, na pílula do design system
const STATUS_PILL = {
  INUTILIZADA: ['success', 'Inutilizada'], AUTHORIZED: ['success', 'Inutilizada'], DONE: ['success', 'Inutilizada'],
  SUCCESS: ['success', 'Inutilizada'], 'CONCLUÍDO': ['success', 'Inutilizada'],
  PENDING: ['warning', 'Pendente'], SENT: ['info', 'Enviada'], PROCESSING: ['info', 'Processando'],
  REJECTED: ['danger', 'Rejeitada'], ERROR: ['danger', 'Erro'],
};
export function statusPillHtml(item) {
  const key = getDisplayStatus(item);
  const [tone, label] = STATUS_PILL[key] || ['', key];
  return `<span class="summary-pill${tone ? ` summary-pill--${tone}` : ''}" style="border:1px solid #e2e8f0">${escapeHtml(label)}</span>`;
}

function renderRow(item) {
  const displayStatus = getDisplayStatus(item);

  const rawMessage = getRowMessage(item);
  const escapedMessage = rawMessage ? escapeHtml(rawMessage) : '—';

  const protocol = item?.protocol ? escapeHtml(String(item.protocol)) : '—';
  const cnpj = item?.companyCnpj ? (displayCpfCnpj(item.companyCnpj) || formatCnpj(item.companyCnpj)) : '—';
  const faixa = `${item?.numberStart ?? '—'} → ${item?.numberEnd ?? '—'}`;
  const createdAt = formatDateTime(item?.createdAt);
  const id = escapeHtml(String(item?.id ?? ''));

  return `
    <tr data-id="${id}" style="white-space:nowrap">
      <td class="mono">${escapeHtml(String(item?.id ?? '—'))}</td>

      <td>${statusPillHtml(item)}</td>

      <td class="mono">${escapeHtml(cnpj)}</td>
      <td>${escapeHtml(String(item?.model ?? '—'))}</td>
      <td>${escapeHtml(String(item?.serie ?? '—'))}</td>
      <td class="mono">${escapeHtml(faixa)}</td>
      <td>${escapeHtml(String(item?.year ?? '—'))}</td>
      <td class="mono">${protocol}</td>
      <td title="${escapedMessage}">${truncate(escapedMessage, 80)}</td>
      <td>${escapeHtml(createdAt)}</td>

    </tr>
  `;
}

export function renderTable(el) {
  const items = Array.isArray(state.items) ? state.items : [];

  setTotalRows(el, items.length);

  if (!el?.tbodyInutilizacoes) return;

  if (!items.length) {
    renderEmptyRow(el);
    return;
  }

  el.tbodyInutilizacoes.innerHTML = items.map(renderRow).join('');
}

/* =======================================================================
 * Detalhes
 * ======================================================================= */
function detailItem(label, value) {
  return `
    <div class="fields fields-w-full fields-font-3">
      <label>${escapeHtml(label)}</label>
      <div><b>${value ?? '—'}</b></div>
    </div>
  `;
}

export function renderDetailsError(el, id, error) {
  if (el?.detailTitleBadge) {
    el.detailTitleBadge.textContent = `Registro #${id}`;
  }

  if (el?.detailsPanel) {
    el.detailsPanel.innerHTML = `
      <div class="nfei-empty-box">
        Não foi possível carregar os detalhes: ${escapeHtml(error?.message || 'Erro desconhecido')}
      </div>
    `;
  }
}

export function renderDetails(el, item) {
  if (!el?.detailsPanel) return;

  if (!item) {
    if (el.detailTitleBadge) {
      el.detailTitleBadge.textContent = 'Detalhes';
    }

    el.detailsPanel.innerHTML = `
      <div class="nfei-empty-box">Registro não encontrado.</div>
    `;
    return;
  }

  const displayStatus = getDisplayStatus(item);

  if (el.detailTitleBadge) {
    el.detailTitleBadge.textContent = `Inutilização #${item?.id ?? '—'} • ${(STATUS_PILL[displayStatus] || [, displayStatus])[1]}`;
  }

  el.detailsPanel.innerHTML = `
    <div class="modal-form-grid modal-form-grid--4">
      ${detailItem('ID', escapeHtml(String(item?.id ?? '—')))}
      ${detailItem(
        'Situação',
        statusPillHtml(item)
      )}
      ${detailItem(
        'CNPJ',
        escapeHtml(displayCpfCnpj(item?.companyCnpj || '') || '—')
      )}
      ${detailItem('Modelo', escapeHtml(String(item?.model ?? '—')))}

      ${detailItem('Série', escapeHtml(String(item?.serie ?? '—')))}
      ${detailItem(
        'Número inicial',
        `<span class="mono">${escapeHtml(String(item?.numberStart ?? '—'))}</span>`
      )}
      ${detailItem(
        'Número final',
        `<span class="mono">${escapeHtml(String(item?.numberEnd ?? '—'))}</span>`
      )}
      ${detailItem('Ano', escapeHtml(String(item?.year ?? '—')))}

      ${detailItem(
        'Protocolo',
        `<span class="mono">${escapeHtml(item?.protocol || '—')}</span>`
      )}
      ${detailItem('Criada em', escapeHtml(formatDateTime(item?.createdAt)))}
      ${detailItem('Atualizada em', escapeHtml(formatDateTime(item?.updatedAt)))}
    </div>

    <div class="modal-divider modal-divider--soft"></div>
    ${detailItem('Justificativa', escapeHtml(item?.justification || '—'))}
    ${detailItem('Mensagem da SEFAZ', escapeHtml(getMessageText(item?.message)))}
    <details style="margin-top:12px">
      <summary>Dados técnicos (envio e retorno)</summary>
      <h4>Envio (JSON)</h4><pre style="white-space:pre-wrap;max-height:220px;overflow:auto">${escapeHtml(prettyJson(item?.requestPayload))}</pre>
      <h4>Retorno (JSON)</h4><pre style="white-space:pre-wrap;max-height:220px;overflow:auto">${escapeHtml(prettyJson(item?.responsePayload))}</pre>
      <h4>XML enviado</h4><pre style="white-space:pre-wrap;max-height:220px;overflow:auto">${escapeHtml(item?.xmlRequest || '—')}</pre>
      <h4>XML de retorno</h4><pre style="white-space:pre-wrap;max-height:220px;overflow:auto">${escapeHtml(item?.xmlResponse || '—')}</pre>
    </details>
  `;
}
