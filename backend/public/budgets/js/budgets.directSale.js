// ╔══════════════════════════════════════════════════════════════════════╗
// ║ budgets.directSale.js — botão "Venda Direta" do orçamento            ║
// ║ Finaliza o orçamento como venda sem NF-e (não vira Pedido):          ║
// ║ baixa estoque, gera contas a receber e imprime comprovante           ║
// ║ "sem valor fiscal". Depois disso o orçamento fica travado.           ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { $, ROUTES, state } from './budgets.core.js';
import { authHeaders, fetchSafe, handleAuthFail, toast } from './budgets.infra.js';
import { showCenterModal } from '/public/includes/js/centerAlertModal.js';

export const DIRECT_SALE_STATUS = 'VENDA_DIRETA';

// Status em que o orçamento já foi encerrado por outro caminho.
const FINISHED_STATUSES = new Set([
  'VENDA_DIRETA',
  'FATURADO',
  'FATURADA',
  'CONVERTIDO',
  'CONVERTED',
  'CANCELADO',
  'USO_CONSUMO',
]);

const esc = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

const brl = (value) => Number(value || 0).toLocaleString('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

function currentStatus() {
  return String(state.editing?.header?.status || '').trim().toUpperCase();
}

export function isDirectSaleBudget() {
  return currentStatus() === DIRECT_SALE_STATUS;
}

export function directSaleNumber(id) {
  return `VD-${Number(id)}`;
}

function setVisible(element, visible) {
  if (!element) return;
  element.hidden = !visible;
  if (visible) element.style.removeProperty('display');
  else element.style.setProperty('display', 'none', 'important');
}

// Funcionalidades: BUDGET_DIRECT_SALE = ON libera o botão Venda Direta.
// Sem resposta da API fica desligado (o backend também bloqueia).
export function isDirectSaleEnabled() {
  return state.directSaleEnabled === true;
}

export async function initDirectSaleFeature() {
  let on = false;
  try {
    const out = await fetchSafe(ROUTES.directSaleFeature, {
      method: 'GET',
      headers: authHeaders(),
      cache: 'no-store',
    });
    if (out.ok) {
      const feature = out.json?.feature ?? out.json?.data?.feature ?? {};
      on = feature.enabled !== false
        && String(feature.optionCode ?? feature.option_code ?? 'OFF').toUpperCase() === 'ON';
    }
  } catch (error) {
    console.warn('[budgets][direct-sale] Falha ao ler BUDGET_DIRECT_SALE:', error?.message || error);
  }

  state.directSaleEnabled = on;
  document.body?.classList.toggle('budget-direct-sale-off', !on);

  // Parâmetros: "Ticket da Venda Direta" só faz sentido com a função ligada
  const ticketRow = document.getElementById('settingDirectSaleTicketFormat')
    ?.closest('.budget-setting-row');
  setVisible(ticketRow, on);

  try { applyDirectSaleUI(); } catch { }
  return on;
}

// Mostra/esconde o botão e trava o editor quando já é Venda Direta.
export function applyDirectSaleUI() {
  const status = currentStatus();
  const directSale = status === DIRECT_SALE_STATUS;

  setVisible($('#btnVendaDireta'), isDirectSaleEnabled() && !FINISHED_STATUSES.has(status));

  // Separação e ticket só existem depois de finalizada
  setVisible($('#btnDirectSaleSeparation'), directSale);
  setVisible($('#btnDirectSaleTicket'), directSale);

  if (directSale) {
    // Venda sem nota: não salva por cima, não emite NF-e, não vira pedido.
    setVisible($('#btnSalvar'), false);
    setVisible($('#btnGenerateNfe'), false);
    setVisible($('#btnTransformarPedido'), false);
  } else {
    setVisible($('#btnSalvar'), true);
  }

  let tag = $('#directSaleTag');
  const title = $('#editorTitle');
  if (directSale && title) {
    if (!tag) {
      tag = document.createElement('span');
      tag.id = 'directSaleTag';
      tag.className = 'direct-sale-tag';
      title.insertAdjacentElement('afterend', tag);
    }
    tag.textContent = `VENDA DIRETA ${directSaleNumber(state.selectedId)} · SEM VALOR FISCAL`;
    tag.hidden = false;
  } else if (tag) {
    tag.hidden = true;
  }
}

function paymentsSummaryHtml() {
  const payments = Array.isArray(state.editing?.payments) ? state.editing.payments : [];
  if (!payments.length) {
    return '<li>Sem forma de pagamento: <b>não gera contas a receber</b></li>';
  }
  return payments
    .map((p) => {
      const name = p.payment_method_name || p.method_name || p.name || 'Pagamento';
      return `<li>${esc(name)}: <b>${brl(p.amount ?? p.value)}</b></li>`;
    })
    .join('');
}

// "200,00" / "1.234,56" / "200.5" → número (0 se vazio/inválido)
function parseMoneyBR(value) {
  let s = String(value ?? '').trim().replace(/[^\d,.-]/g, '');
  if (!s) return 0;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
}

// Valor recebido digitado no modal (0 = sem troco)
function readReceived() {
  return parseMoneyBR(document.getElementById('dsReceived')?.value);
}

function bindChangeField(total) {
  const input = document.getElementById('dsReceived');
  const out = document.getElementById('dsChange');
  if (!input || !out) return;
  const update = () => {
    const received = readReceived();
    if (!received) {
      out.textContent = '—';
      out.classList.remove('is-short');
      return;
    }
    const change = Math.round((received - total) * 100) / 100;
    out.textContent = change >= 0 ? brl(change) : `faltam ${brl(-change)}`;
    out.classList.toggle('is-short', change < 0);
  };
  input.addEventListener('input', update);
  input.addEventListener('blur', () => {
    const v = readReceived();
    if (v) input.value = v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    update();
  });
  update();
}

async function postDirectSale(id, received = 0) {
  const out = await fetchSafe(ROUTES.directSale(id), {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ confirm: true, ...(received > 0 ? { received } : {}) }),
  });

  if (!out.ok) {
    if (handleAuthFail(out.status, out.text)) return null;
    const msg = out.json?.message || out.json?.error || out.text || 'Não foi possível finalizar a Venda Direta.';
    throw new Error(String(msg).slice(0, 420));
  }

  return out.json || {};
}

export async function finishDirectSale() {
  if (!isDirectSaleEnabled()) {
    return toast.warn('Venda Direta', 'Venda Direta desligada. Libere em Funcionalidades (BUDGET_DIRECT_SALE).');
  }

  const id = Number(state.selectedId);
  if (!Number.isFinite(id) || id <= 0) {
    return toast.warn('Atenção', 'Salve o orçamento antes de finalizar a Venda Direta.');
  }

  if (FINISHED_STATUSES.has(currentStatus())) {
    return toast.warn('Venda Direta', 'Este orçamento já foi finalizado.');
  }

  const header = state.editing?.header || {};
  const customer = $('#cliNome')?.value || header.customer_name || '';
  const totalText = String($('#totalGeral')?.textContent || '')
    .replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.');
  const total = Number(header.total_amount) > 0 ? Number(header.total_amount) : Number(totalText) || 0;
  const items = Array.isArray(state.editing?.items) ? state.editing.items.length : 0;

  const message = `
    <div class="direct-sale-confirm">
      <p>Finalizar o orçamento <b>#${id}</b> como <b>Venda Direta ${directSaleNumber(id)}</b>, sem emitir NF-e.</p>
      <table class="direct-sale-confirm__summary">
        <tr><td>Cliente</td><td><b>${esc(customer) || '—'}</b></td></tr>
        <tr><td>Itens</td><td><b>${items}</b></td></tr>
        <tr><td>Total</td><td><b>${brl(total)}</b></td></tr>
      </table>
      <div class="direct-sale-change">
        <div class="fields fields-h-6 fields-font-3">
          <label for="dsReceived">Valor recebido (R$)</label>
          <input id="dsReceived" type="text" inputmode="decimal" autocomplete="off" placeholder="0,00">
        </div>
        <div class="direct-sale-change__troco"><small>Troco</small><b id="dsChange">—</b></div>
      </div>
      <p class="direct-sale-confirm__label">O sistema vai:</p>
      <ul>
        <li>Baixar o estoque dos itens</li>
        <li>Gerar contas a receber pelas formas de pagamento:</li>
        <ul>${paymentsSummaryHtml()}</ul>
        <li>Marcar o orçamento como <b>VENDA DIRETA</b> (não pode mais ser alterado, virar pedido nem emitir NF-e)</li>
        <li>Imprimir o comprovante <b>sem valor fiscal</b> (com valor recebido e troco)</li>
      </ul>
      <p class="direct-sale-confirm__hint">Valor recebido é opcional: em branco, o ticket sai sem troco. Alterações não salvas não entram na venda nem na prévia. "Imprimir prévia" gera o ticket marcado como PRÉVIA sem finalizar.</p>
    </div>`;

  setTimeout(() => bindChangeField(total), 0);

  const shortOfTotal = () => {
    const received = readReceived();
    if (received > 0 && received < total) {
      toast.warn('Venda Direta', `Valor recebido menor que o total (${brl(total)}).`);
      document.getElementById('dsReceived')?.focus();
      return true;
    }
    return false;
  };

  const result = await showCenterModal({
    variant: 'warning',
    title: 'Venda Direta (sem NF-e)',
    message,
    closeOnEscape: true,
    timeoutMs: null,
    buttons: [
      { label: 'Cancelar', variant: 'cancel' },
      {
        label: '🖨 Imprimir prévia',
        className: 'cm-btn',
        keepOpen: true,
        action: async () => {
          if (shortOfTotal()) return;
          const actions = await import('./budgets.actions.js');
          await actions.openDirectSaleTicketPreview(id, { received: readReceived() });
        },
      },
      {
        label: 'Confirmar Venda Direta',
        variant: 'primary',
        action: async () => {
          if (shortOfTotal()) throw new Error('Valor recebido menor que o total.');
          try {
            const out = await postDirectSale(id, readReceived());
            return out ? { done: true, out } : { done: false };
          } catch (error) {
            toast.error('Venda Direta', error?.message || 'Falha ao finalizar.');
            throw error;
          }
        },
      },
    ],
  });

  if (!result?.done) return;

  const out = result.out || {};
  state.editing.header.status = DIRECT_SALE_STATUS;
  const statusInput = $('#status');
  if (statusInput) statusInput.value = DIRECT_SALE_STATUS;
  applyDirectSaleUI();

  try {
    const list = await import('./budgets.list.js');
    await list.fetchBudgets();
  } catch { /* lista recarrega na próxima abertura */ }

  const receivables = out.receivables || {};
  const failed = Array.isArray(receivables.failed) ? receivables.failed.length : 0;
  const created = Number(receivables.receivablesCreated || 0) + Number(receivables.receivablesReused || 0);
  const financeLine = receivables.ok === false || failed
    ? `<li class="direct-sale-warn">Contas a receber: ${failed ? `${failed} parcela(s) com erro` : esc(receivables.error || 'falha')}. Confira em Contas a Receber.</li>`
    : `<li>Contas a receber: <b>${created}</b> título(s)</li>`;

  const actions = await import('./budgets.actions.js');

  await showCenterModal({
    variant: 'success',
    title: `Venda Direta ${esc(out.direct_sale_number || directSaleNumber(id))} finalizada`,
    message: `
      <ul>
        <li>Estoque baixado: <b>${Number(out.stock?.moved || 0)}</b> movimento(s)</li>
        ${financeLine}
      </ul>
      <p class="direct-sale-confirm__hint">Os dois PDFs continuam nos botões Separação e Ticket do orçamento.</p>`,
    timeoutMs: null,
    buttons: [
      { label: 'Fechar', variant: 'cancel' },
      {
        label: 'PDF de separação',
        variant: 'primary',
        action: async (modalRef) => {
          await actions.openSeparationPdf(id);
          modalRef?.close?.('separation');
        },
      },
      {
        label: 'Imprimir ticket',
        variant: 'primary',
        action: async (modalRef) => {
          await actions.openDirectSaleTicket(id);
          modalRef?.close?.('ticket');
        },
      },
    ],
  });
}

export function bindDirectSaleButton() {
  const bindPdf = (selector, fnName) => {
    const el = $(selector);
    if (!el || el.dataset.directSaleBound) return;
    el.dataset.directSaleBound = '1';
    el.addEventListener('click', async () => {
      if (!state.selectedId) return;
      const actions = await import('./budgets.actions.js');
      await actions[fnName](state.selectedId);
    });
  };
  bindPdf('#btnDirectSaleSeparation', 'openSeparationPdf');
  bindPdf('#btnDirectSaleTicket', 'openDirectSaleTicket');

  const btn = $('#btnVendaDireta');
  if (!btn || btn.dataset.directSaleBound) return;
  btn.dataset.directSaleBound = '1';
  btn.addEventListener('click', () => {
    finishDirectSale().catch((error) => {
      console.error('[budgets][direct-sale]', error);
    });
  });
}
