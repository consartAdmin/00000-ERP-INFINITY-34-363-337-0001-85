import { formatDocNumber } from '/public/includes/js/documentNumbering.js';
// ╔══════════════════════════════════════════════════════════════════════╗
// ║ budgets.whatsapp.js — Enviar orçamento (PDF) pelo WhatsApp           ║
// ║ CONSART ERP | Frontend (ESM)                                        ║
// ║ - Botão WhatsApp na coluna Ações da lista (data-act="whatsapp")     ║
// ║ - Modal criado por JS no <body>, igual ao de e-mail                 ║
// ║ - "Modelo aprovado" funciona sempre; "Documento direto" só chega se ║
// ║   o cliente falou com o número nas últimas 24h (regra da Meta)      ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { API_BASE } from './budgets.core.js';
import { authHeaders, handleAuthFail } from './budgets.infra.js';
import { showCenterModal } from '/public/includes/js/centerAlertModal.js';
import { Modal } from '/public/includes/js/modal.js';

const MODAL_ID = 'budgetWhatsappModal';

const routes = {
  defaults: (id) => `${API_BASE}/api/budgets/${encodeURIComponent(id)}/whatsapp-defaults`,
  send: (id) => `${API_BASE}/api/budgets/${encodeURIComponent(id)}/send-whatsapp`,
};

let currentBudgetId = null;
let currentDefaults = null;
let sending = false;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const STATUS_LABEL = { sent: 'enviado', delivered: 'entregue', read: 'lido', failed: 'falhou', pending: 'pendente' };

function fmtDate(value) {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('pt-BR');
}

function modalTemplate() {
  return `
  <div id="${MODAL_ID}" class="modal" aria-hidden="true">
    <div class="modal__backdrop" data-modal-close></div>

    <div class="modal__dialog">
      <section class="modal__panel modal-width-5" role="dialog" aria-modal="true"
        aria-labelledby="budgetWhatsappModalTitle" tabindex="-1">
        <div class="modal__header modal-header-color-3">
          <div>
            <h2 id="budgetWhatsappModalTitle" class="modal__title">Enviar orçamento pelo WhatsApp</h2>
            <p class="modal__subtitle" id="budgetWhatsappSubtitle">O PDF do orçamento vai junto.</p>
          </div>
          <button type="button" class="modal__close" data-modal-close title="Fechar" aria-label="Fechar">&times;</button>
        </div>

        <div class="modal__body modal-section">
          <form id="budgetWhatsappForm" class="fields-lines fields-v-gap-3" novalidate>
            <div class="fields-inline fields-gap-3">
              <div class="fields fields-grow fields-h-6 fields-font-3">
                <label for="budgetWhatsappCustomer">Cliente</label>
                <input type="text" id="budgetWhatsappCustomer" readonly />
              </div>
              <div class="fields fields-grow fields-h-6 fields-font-3">
                <label for="budgetWhatsappTo">Celular (WhatsApp)</label>
                <input type="tel" id="budgetWhatsappTo" autocomplete="tel" inputmode="tel"
                  placeholder="(31) 99999-9999" />
              </div>
            </div>

            <div class="fields-inline fields-gap-3">
              <div class="fields fields-w-full fields-h-6 fields-font-3">
                <label for="budgetWhatsappMode">Tipo de envio</label>
                <select id="budgetWhatsappMode">
                  <option value="template" selected>Modelo aprovado (recomendado, funciona sempre)</option>
                  <option value="document">Documento com mensagem livre (só se o cliente falou com vocês nas últimas 24h)</option>
                </select>
              </div>
            </div>

            <div class="fields-inline fields-gap-3">
              <div class="fields fields-w-full fields-h-10 fields-font-3">
                <label for="budgetWhatsappMessage">Mensagem</label>
                <textarea id="budgetWhatsappMessage" rows="6"></textarea>
                <small id="budgetWhatsappHint"></small>
              </div>
            </div>

            <div class="fields-inline fields-gap-3">
              <span class="summary-pill" id="budgetWhatsappAttachment">📎 PDF do orçamento</span>
            </div>

            <div class="fields-inline fields-gap-3">
              <small id="budgetWhatsappHistory"></small>
            </div>
          </form>
        </div>

        <footer class="modal__footer modal-footer-color-3">
          <button type="button" class="btn btn-cancel btn-sm" data-modal-close>Cancelar</button>
          <button type="button" class="btn btn-new btn-sm" id="btnBudgetWhatsappSend">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 21l1.6-4.8A8.5 8.5 0 1 1 8 19.6z"/></svg>
            <span>Enviar pelo WhatsApp</span>
          </button>
        </footer>
      </section>
    </div>
  </div>`;
}

function applyMode(modal) {
  const mode = modal.querySelector('#budgetWhatsappMode').value;
  const textarea = modal.querySelector('#budgetWhatsappMessage');
  const hint = modal.querySelector('#budgetWhatsappHint');

  if (mode === 'template') {
    textarea.value = currentDefaults?.template_preview || '';
    textarea.readOnly = true;
    hint.textContent = `Texto do modelo "${currentDefaults?.template || ''}" aprovado na Meta. Para mudar o texto, edite o modelo no WhatsApp Manager.`;
  } else {
    textarea.value = currentDefaults?.caption || '';
    textarea.readOnly = false;
    hint.textContent = 'Fora da janela de 24h a Meta não entrega esta mensagem. Na dúvida, use o modelo aprovado.';
  }
}

function ensureModal() {
  let modal = document.getElementById(MODAL_ID);
  if (modal) return modal;

  document.body.insertAdjacentHTML('beforeend', modalTemplate());
  modal = document.getElementById(MODAL_ID);

  modal.querySelector('#btnBudgetWhatsappSend')?.addEventListener('click', sendCurrentBudgetWhatsapp);
  modal.querySelector('#budgetWhatsappMode')?.addEventListener('change', () => applyMode(modal));
  modal.querySelector('#budgetWhatsappForm')?.addEventListener('submit', (event) => {
    event.preventDefault();
    sendCurrentBudgetWhatsapp();
  });

  return modal;
}

async function readJson(response) {
  const raw = await response.text().catch(() => '');
  if (handleAuthFail(response.status, raw)) return { authFailed: true };

  let data = {};
  try { data = raw ? JSON.parse(raw) : {}; } catch { data = { error: raw }; }
  return { data };
}

function alertError(title, message) {
  return showCenterModal({
    variant: 'error',
    title,
    message: escapeHtml(message),
    buttons: [{ label: 'OK', variant: 'primary', action: () => true }],
  });
}

function setSending(on) {
  sending = on;
  const btn = document.getElementById('btnBudgetWhatsappSend');
  if (!btn) return;
  btn.disabled = on;
  const label = btn.querySelector('span');
  if (label) label.textContent = on ? 'Enviando...' : 'Enviar pelo WhatsApp';
}

export async function openBudgetWhatsappModal(id) {
  const budgetId = Number(id);
  if (!Number.isFinite(budgetId) || budgetId <= 0) {
    return alertError('Enviar pelo WhatsApp', 'Orçamento inválido.');
  }

  let result;
  try {
    const response = await fetch(routes.defaults(budgetId), {
      headers: authHeaders(),
      credentials: 'include',
      cache: 'no-store',
    });
    result = await readJson(response);
    if (result.authFailed) return;
    if (!response.ok || result.data?.ok === false) {
      throw new Error(result.data?.error || `Não foi possível carregar o orçamento #${budgetId}.`);
    }
  } catch (error) {
    console.error('[budgets][whatsapp] defaults:', error);
    return alertError('Enviar pelo WhatsApp', error?.message || 'Falha ao carregar os dados.');
  }

  const data = result.data;
  if (!data.configured) {
    return alertError(
      'WhatsApp não configurado',
      'O WhatsApp ainda não foi configurado neste ERP. Peça ao administrador para cadastrar o token e o número da Meta.'
    );
  }

  const modal = ensureModal();
  currentBudgetId = budgetId;
  currentDefaults = data;

  modal.querySelector('#budgetWhatsappSubtitle').textContent =
    `Orçamento nº ${formatDocNumber('BUDGETS', budgetId)}. O PDF vai junto.`;
  modal.querySelector('#budgetWhatsappCustomer').value = data.customer_name || '';
  modal.querySelector('#budgetWhatsappTo').value = data.phone || '';
  modal.querySelector('#budgetWhatsappMode').value = 'template';
  modal.querySelector('#budgetWhatsappAttachment').textContent =
    `📎 ${formatDocNumber('BUDGETS', budgetId)}${data.customer_name ? ` - ${data.customer_name}` : ''}.pdf`;

  const history = Array.isArray(data.history) ? data.history : [];
  modal.querySelector('#budgetWhatsappHistory').textContent = history.length
    ? 'Últimos envios: ' + history
      .map((h) => `${fmtDate(h.created_at)} para ${h.to_phone} (${STATUS_LABEL[h.status] || h.status})`)
      .join(' · ')
    : '';

  applyMode(modal);
  setSending(false);
  Modal.setup();
  Modal.open(modal, { focusSelector: '#budgetWhatsappTo' });
}

async function sendCurrentBudgetWhatsapp() {
  if (sending || !currentBudgetId) return;

  const modal = document.getElementById(MODAL_ID);
  const to = modal.querySelector('#budgetWhatsappTo').value.trim();
  const mode = modal.querySelector('#budgetWhatsappMode').value;

  if (to.replace(/\D/g, '').length < 10) {
    await alertError('Enviar pelo WhatsApp', 'Informe o celular do cliente com DDD.');
    modal.querySelector('#budgetWhatsappTo').focus();
    return;
  }

  setSending(true);
  try {
    const response = await fetch(routes.send(currentBudgetId), {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      credentials: 'include',
      body: JSON.stringify({
        to,
        mode,
        caption: mode === 'document' ? modal.querySelector('#budgetWhatsappMessage').value : undefined,
      }),
    });

    const result = await readJson(response);
    if (result.authFailed) return;

    if (!response.ok || result.data?.ok === false) {
      const parts = [
        result.data?.error || 'Não foi possível enviar pelo WhatsApp.',
        result.data?.details,
        result.data?.hint,
      ].filter(Boolean);
      throw new Error(parts.join('\n'));
    }

    Modal.close(MODAL_ID);
    await showCenterModal({
      variant: 'success',
      title: 'Enviado pelo WhatsApp',
      message: `O orçamento nº ${escapeHtml(currentBudgetId)} foi enviado para <b>+${escapeHtml(result.data.to || to)}</b>.`,
      buttons: [{ label: 'OK', variant: 'primary', action: () => true }],
    });
  } catch (error) {
    console.error('[budgets][whatsapp] send:', error);
    await alertError('Erro ao enviar pelo WhatsApp', error?.message || 'Falha ao enviar.');
  } finally {
    setSending(false);
  }
}
