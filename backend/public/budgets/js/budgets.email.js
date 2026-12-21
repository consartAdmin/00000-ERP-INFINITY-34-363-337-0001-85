import { formatDocNumber } from '/public/includes/js/documentNumbering.js';
// ╔══════════════════════════════════════════════════════════════════════╗
// ║ budgets.email.js — Enviar orçamento (PDF) por e-mail ao cliente      ║
// ║ CONSART ERP | Frontend (ESM)                                        ║
// ║ - Botão ✉ na coluna Ações da lista (data-act="email")               ║
// ║ - Modal criado por JS no <body> (fora do editor) com modals.css     ║
// ║ - Avisos com showCenterModal                                        ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { API_BASE } from './budgets.core.js';
import { authHeaders, handleAuthFail } from './budgets.infra.js';
import { showCenterModal } from '/public/includes/js/centerAlertModal.js';
import { Modal } from '/public/includes/js/modal.js';

const MODAL_ID = 'budgetEmailModal';

const routes = {
  defaults: (id) => `${API_BASE}/api/budgets/${encodeURIComponent(id)}/email-defaults`,
  send: (id) => `${API_BASE}/api/budgets/${encodeURIComponent(id)}/send-email`,
};

let currentBudgetId = null;
let sending = false;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Header do modal é <div>: o topGradientBar se injeta após o 1º <header> da página
function modalTemplate() {
  return `
  <div id="${MODAL_ID}" class="modal" aria-hidden="true">
    <div class="modal__backdrop" data-modal-close></div>

    <div class="modal__dialog">
      <section class="modal__panel modal-width-5" role="dialog" aria-modal="true"
        aria-labelledby="budgetEmailModalTitle" tabindex="-1">
        <div class="modal__header modal-header-color-3">
          <div>
            <h2 id="budgetEmailModalTitle" class="modal__title">Enviar orçamento por e-mail</h2>
            <p class="modal__subtitle" id="budgetEmailSubtitle">O PDF do orçamento vai anexado.</p>
          </div>
          <button type="button" class="modal__close" data-modal-close title="Fechar" aria-label="Fechar">&times;</button>
        </div>

        <div class="modal__body modal-section">
          <form id="budgetEmailForm" class="fields-lines fields-v-gap-3" novalidate>
            <div class="fields-inline fields-gap-3">
              <div class="fields fields-grow fields-h-6 fields-font-3">
                <label for="budgetEmailCustomer">Cliente</label>
                <input type="text" id="budgetEmailCustomer" readonly />
              </div>
              <div class="fields fields-grow fields-h-6 fields-font-3">
                <label for="budgetEmailAccount">Enviar de</label>
                <select id="budgetEmailAccount"></select>
              </div>
            </div>

            <div class="fields-inline fields-gap-3">
              <div class="fields fields-w-full fields-h-6 fields-font-3">
                <label for="budgetEmailTo">Para</label>
                <input type="text" id="budgetEmailTo" autocomplete="email" inputmode="email"
                  placeholder="cliente@email.com; compras@email.com" />
                <small>Para enviar a várias pessoas, separe os e-mails por vírgula ou ponto e vírgula.</small>
              </div>
            </div>

            <div class="fields-inline fields-gap-3">
              <div class="fields fields-w-full fields-h-6 fields-font-3">
                <label for="budgetEmailSubject">Assunto</label>
                <input type="text" id="budgetEmailSubject" />
              </div>
            </div>

            <div class="fields-inline fields-gap-3">
              <div class="fields fields-w-full fields-h-10 fields-font-3">
                <label for="budgetEmailMessage">Mensagem</label>
                <textarea id="budgetEmailMessage" rows="9"></textarea>
              </div>
            </div>

            <div class="fields-inline fields-gap-3">
              <span class="summary-pill" id="budgetEmailAttachment">📎 PDF do orçamento</span>
            </div>
          </form>
        </div>

        <footer class="modal__footer modal-footer-color-3">
          <button type="button" class="btn btn-cancel btn-sm" data-modal-close>Cancelar</button>
          <button type="button" class="btn btn-new btn-sm" id="btnBudgetEmailSend">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h18v14H3z"/><path d="m3 6 9 7 9-7"/></svg>
            <span>Enviar e-mail</span>
          </button>
        </footer>
      </section>
    </div>
  </div>`;
}

function ensureModal() {
  let modal = document.getElementById(MODAL_ID);
  if (modal) return modal;

  document.body.insertAdjacentHTML('beforeend', modalTemplate());
  modal = document.getElementById(MODAL_ID);

  modal.querySelector('#btnBudgetEmailSend')?.addEventListener('click', sendCurrentBudgetEmail);
  modal.querySelector('#budgetEmailForm')?.addEventListener('submit', (event) => {
    event.preventDefault();
    sendCurrentBudgetEmail();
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
  const btn = document.getElementById('btnBudgetEmailSend');
  if (!btn) return;
  btn.disabled = on;
  const label = btn.querySelector('span');
  if (label) label.textContent = on ? 'Enviando...' : 'Enviar e-mail';
}

export async function openBudgetEmailModal(id) {
  const budgetId = Number(id);
  if (!Number.isFinite(budgetId) || budgetId <= 0) {
    return alertError('Enviar por e-mail', 'Orçamento inválido.');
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
    console.error('[budgets][email] defaults:', error);
    return alertError('Enviar por e-mail', error?.message || 'Falha ao carregar os dados do e-mail.');
  }

  const data = result.data;
  const modal = ensureModal();
  currentBudgetId = budgetId;

  modal.querySelector('#budgetEmailSubtitle').textContent =
    `Orçamento nº ${formatDocNumber('BUDGETS', budgetId)}. O PDF vai anexado.`;
  modal.querySelector('#budgetEmailCustomer').value = data.customer_name || '';
  modal.querySelector('#budgetEmailTo').value = data.to || '';
  modal.querySelector('#budgetEmailSubject').value = data.subject || '';
  modal.querySelector('#budgetEmailMessage').value = data.message || '';
  modal.querySelector('#budgetEmailAttachment').textContent = `📎 ${formatDocNumber('BUDGETS', budgetId)}${data.customer_name ? ` - ${data.customer_name}` : ""}.pdf`;

  const select = modal.querySelector('#budgetEmailAccount');
  const accounts = Array.isArray(data.accounts) ? data.accounts : [];
  select.innerHTML = accounts.length
    ? accounts.map((acc) => `
        <option value="${escapeHtml(acc.id)}" ${acc.is_default ? 'selected' : ''}>
          ${escapeHtml(acc.label && acc.label !== acc.email_address
            ? `${acc.label} (${acc.email_address})`
            : acc.email_address)}
        </option>`).join('')
    : '<option value="">Nenhuma conta configurada</option>';
  select.disabled = accounts.length <= 1;

  setSending(false);
  Modal.setup();
  Modal.open(modal, { focusSelector: data.to ? '#budgetEmailSubject' : '#budgetEmailTo' });
}

async function sendCurrentBudgetEmail() {
  if (sending || !currentBudgetId) return;

  const modal = document.getElementById(MODAL_ID);
  const to = modal.querySelector('#budgetEmailTo').value.trim();
  const accountId = modal.querySelector('#budgetEmailAccount').value;

  if (!to) {
    await alertError('Enviar por e-mail', 'Informe o e-mail do cliente.');
    modal.querySelector('#budgetEmailTo').focus();
    return;
  }

  if (!accountId) {
    await alertError(
      'Enviar por e-mail',
      'Nenhuma conta de e-mail configurada para envio. Cadastre em Configurações > E-mail.'
    );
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
        account_id: Number(accountId),
        subject: modal.querySelector('#budgetEmailSubject').value,
        message: modal.querySelector('#budgetEmailMessage').value,
      }),
    });

    const result = await readJson(response);
    if (result.authFailed) return;

    if (!response.ok || result.data?.ok === false) {
      const details = result.data?.details ? ` (${result.data.details})` : '';
      throw new Error((result.data?.error || 'Não foi possível enviar o e-mail.') + details);
    }

    Modal.close(MODAL_ID);
    await showCenterModal({
      variant: 'success',
      title: 'E-mail enviado',
      message: `O orçamento nº ${escapeHtml(currentBudgetId)} foi enviado para <b>${escapeHtml(result.data.to || to)}</b>.`,
      buttons: [{ label: 'OK', variant: 'primary', action: () => true }],
    });
  } catch (error) {
    console.error('[budgets][email] send:', error);
    await alertError('Erro ao enviar e-mail', error?.message || 'Falha ao enviar o e-mail.');
  } finally {
    setSending(false);
  }
}
