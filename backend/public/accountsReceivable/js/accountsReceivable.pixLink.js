// ╔══════════════════════════════════════════════════════════════════════╗
// ║ accountsReceivable.pixLink.js — PIX pago no lugar do boleto          ║
// ║ - Botão direito no título em aberto → "Vincular PIX recebido…"       ║
// ║ - Botão 🔗 da barra → lista "PIX a vincular" (com título sugerido)   ║
// ║ Ao vincular: título Recebido pelo PIX, boleto cancelado no Asaas,    ║
// ║ título duplicado do PIX juntado e 1 ENTRADA no Caixa.                ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { showCenterModal } from './accountsReceivable.alert.js';
import { safeFetch } from './accountsReceivable.api.js';
import { API_BASE } from './accountsReceivable.config.js';
import { $, moneyBR } from './accountsReceivable.utils.js';

// "AAAA-MM-DD" → "DD/MM/AAAA" sem passar por Date (evita voltar 1 dia no fuso)
function dateBR(value) {
  const m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;',
}[c]));

const money2 = (value) => Math.round((Number(value) || 0) * 100) / 100;

const MATCH = {
  CUSTOMER_VALUE: ['Mesmo cliente', 'success'],
  CUSTOMER: ['Mesmo cliente', 'warning'],
  VALUE: ['Mesmo valor', 'info'],
  VALUE_FEES: ['Valor com juros', 'info'],
};

function matchPill(key) {
  const [label, tone] = MATCH[key] || ['—', 'neutral'];
  return key ? `<span class="summary-pill summary-pill--${tone}">${label}</span>` : '<span class="ar-pix-muted">—</span>';
}

const keyOf = (pix) => `${pix.source}:${pix.ref}`;

// Card do centerAlertModal recém-aberto (o último com a classe)
const lastCard = (selector) => [...document.querySelectorAll(selector)].pop() || document;

function parseMoneyInput(value) {
  const raw = String(value ?? '').replace(/[^\d,.-]/g, '');
  if (!raw) return 0;
  const normalized = raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw;
  return money2(Number(normalized));
}

const fmtInput = (value) => money2(value).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Diferença PIX - título: sugere multa de 2% e o resto como juros
function suggestCharges(pixValue, titleValue) {
  const diff = money2(pixValue - titleValue);
  if (diff <= 0) return { fine: 0, interest: 0, discount: money2(-diff) };
  const fine = Math.min(diff, money2(titleValue * 0.02));
  return { fine, interest: money2(diff - fine), discount: 0 };
}

let refreshList = null;
export function onPixLinked(fn) { refreshList = fn; }

/* ------------------------------------------------------------------
   Modal: vincular PIX a um título
------------------------------------------------------------------ */

export async function openPixLinkModal(accountsReceivableId, { preselect = null } = {}) {
  let data;
  try {
    data = await safeFetch(`${API_BASE}/${encodeURIComponent(accountsReceivableId)}/pix-candidates`);
  } catch (error) {
    showCenterModal({ variant: 'error', title: 'Vincular PIX recebido', message: error.message || 'Não foi possível buscar os PIX.' });
    return;
  }

  const title = data?.title || {};
  const candidates = Array.isArray(data?.candidates) ? data.candidates : [];
  const warnings = Array.isArray(data?.warnings) ? data.warnings : [];
  const selectedKey = preselect || (candidates[0] ? keyOf(candidates[0]) : null);
  const titleText = [
    `<b>Título #${escapeHtml(title.id)}</b>`,
    escapeHtml(title.customerName || 'Sem cliente'),
    title.invoiceNumber ? `NF ${escapeHtml(title.invoiceNumber)}` : escapeHtml(title.description || ''),
    escapeHtml(title.documentTypeName || ''),
    title.dueDate ? `venc. ${escapeHtml(dateBR(title.dueDate))}` : '',
    `<b>${escapeHtml(moneyBR(title.value))}</b>`,
  ].filter(Boolean).join(' · ');

  const rows = candidates.map((pix) => `
    <tr>
      <td><input type="radio" name="arPixPick" value="${escapeHtml(keyOf(pix))}" ${keyOf(pix) === selectedKey ? 'checked' : ''}></td>
      <td>${escapeHtml(dateBR(pix.receivedAt))}</td>
      <td class="ar-sync-customer" title="${escapeHtml(pix.payer || '')}"><b>${escapeHtml(pix.payer || '—')}</b></td>
      <td>${escapeHtml(pix.origin || '')}</td>
      <td class="ar-sync-right">${escapeHtml(moneyBR(pix.value))}</td>
      <td>${pix.createdReceivableId ? `#${escapeHtml(pix.createdReceivableId)}` : '—'}</td>
      <td>${matchPill(pix.match)}</td>
    </tr>
  `).join('');

  const body = `
    <div class="ar-link-payment">${titleText}</div>
    ${warnings.map((w) => `<p class="ar-pix-warn">${escapeHtml(w)}</p>`).join('')}
    ${candidates.length ? `
      <p class="ar-pix-hint">PIX que chegaram no Asaas e entradas do Caixa (outros bancos) lançadas como PIX que ainda não pagam nenhum título. A lista começa pelos do mesmo cliente e do mesmo valor.</p>
      <div class="ar-sync-table-wrap ar-pix-table-wrap">
        <table class="ar-sync-table">
          <thead><tr><th></th><th>Recebido em</th><th>Pagador</th><th>Origem</th><th>Valor</th><th>Título criado</th><th>Sugestão</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <div class="ar-pix-grid">
        <div>
          <strong id="arPixDiffTitle" class="ar-pix-section"></strong>
          <div class="ar-pix-fields">
            <label>Multa<input type="text" inputmode="decimal" id="arPixFine" class="ar-pix-input"></label>
            <label>Juros<input type="text" inputmode="decimal" id="arPixInterest" class="ar-pix-input"></label>
            <label>Total recebido<input type="text" id="arPixTotal" class="ar-pix-input" readonly></label>
          </div>
          <small id="arPixDiffHint" class="ar-pix-muted"></small>
        </div>
        <div>
          <strong class="ar-pix-section">O que acontece ao vincular</strong>
          <ol class="ar-pix-steps">
            <li>O título #${escapeHtml(title.id)} fica <b>Recebido</b> na data do PIX, com multa e juros gravados.</li>
            <li>O boleto em aberto é <b>cancelado no Asaas</b> (o cliente não paga duas vezes).</li>
            <li id="arPixStepMerge">O título criado pelo PIX é juntado a este e sai da lista.</li>
            <li>O Caixa fica com <b>1 entrada</b> ligada a este título.</li>
          </ol>
        </div>
      </div>
    ` : '<p class="ar-pix-hint">Nenhum PIX sem título foi encontrado nos últimos 60 dias (Asaas e entradas do Caixa lançadas como PIX).</p>'}
  `;

  const modalPromise = showCenterModal({
    variant: 'info',
    title: `🔗 Vincular PIX recebido ao título #${title.id}`,
    className: 'ar-sync-modal ar-pix-link-modal',
    timeoutMs: null,
    html: true,
    message: body,
    buttons: [
      { label: 'Cancelar', variant: 'cancel' },
      ...(candidates.length ? [{
        label: '🔗 Vincular e dar baixa',
        variant: 'primary',
        action: async ({ card }) => {
          const picked = card.querySelector('input[name="arPixPick"]:checked');
          if (!picked) return undefined;
          const pix = candidates.find((c) => keyOf(c) === picked.value);
          if (!pix) return undefined;
          const fine = parseMoneyInput(card.querySelector('#arPixFine')?.value);
          const interest = parseMoneyInput(card.querySelector('#arPixInterest')?.value);
          try {
            return await safeFetch(`${API_BASE}/${encodeURIComponent(title.id)}/link-pix`, {
              method: 'POST',
              body: JSON.stringify({ source: pix.source, ref: pix.ref, fine, interest }),
            });
          } catch (error) {
            return { ok: false, error: error.message };
          }
        },
      }] : []),
    ],
  });

  // Campos de multa/juros acompanham o PIX escolhido
  const card = lastCard('.center-modal.ar-pix-link-modal');
  const recalc = () => {
    const picked = card.querySelector('input[name="arPixPick"]:checked');
    const pix = candidates.find((c) => keyOf(c) === picked?.value);
    if (!pix) return;
    const s = suggestCharges(pix.value, Number(title.value) || 0);
    const fineEl = card.querySelector('#arPixFine');
    const intEl = card.querySelector('#arPixInterest');
    if (fineEl) fineEl.value = fmtInput(s.fine);
    if (intEl) intEl.value = fmtInput(s.interest);
    const totalEl = card.querySelector('#arPixTotal');
    if (totalEl) totalEl.value = moneyBR(pix.value);
    const diff = money2(pix.value - (Number(title.value) || 0));
    const head = card.querySelector('#arPixDiffTitle');
    const hint = card.querySelector('#arPixDiffHint');
    if (head) {
      head.textContent = diff > 0
        ? `Diferença de ${moneyBR(diff)} (PIX maior que o título)`
        : diff < 0 ? `PIX ${moneyBR(-diff)} menor que o título` : 'PIX igual ao valor do título';
    }
    if (hint) {
      hint.textContent = diff > 0
        ? 'Sugestão: multa de 2% e o resto como juros. Pode ajustar.'
        : diff < 0 ? 'A diferença fica como desconto concedido (o título é baixado pelo valor do PIX).' : '';
    }
    const merge = card.querySelector('#arPixStepMerge');
    if (merge) merge.hidden = !pix.createdReceivableId;
  };
  card.querySelectorAll('input[name="arPixPick"]').forEach((input) => input.addEventListener('change', recalc));
  recalc();

  const result = await modalPromise;
  if (!result || result.label) return; // cancelado

  if (result.ok === false) {
    showCenterModal({ variant: 'error', title: 'Vincular PIX recebido', message: result.error || 'Não foi possível vincular o PIX.' });
    return;
  }

  await refreshList?.();
  const extras = [
    result.cancelledBoletos?.length ? 'O boleto foi cancelado no Asaas.' : '',
    result.mergedReceivableId ? `O título #${result.mergedReceivableId} criado pelo PIX foi juntado a este.` : '',
  ].filter(Boolean).join(' ');
  showCenterModal({
    variant: 'success',
    title: 'PIX vinculado',
    message: `O título #${result.accountsReceivableId} foi recebido por PIX (${moneyBR(result.value)}). ${extras}`.trim(),
  });
}

/* ------------------------------------------------------------------
   Lista "PIX a vincular" (botão 🔗 da barra)
------------------------------------------------------------------ */

function setBadge(count) {
  const badge = $('#arPixBadge');
  if (!badge) return;
  badge.textContent = count > 99 ? '99+' : String(count);
  badge.hidden = !count;
  const label = $('#btnPixToLink .btn-tool-label');
  if (label) label.textContent = `PIX a vincular (${count})`;
}

export async function refreshPixBadge() {
  try {
    const data = await safeFetch(`${API_BASE}/pix-to-link`);
    setBadge(Array.isArray(data?.items) ? data.items.length : 0);
    return data;
  } catch {
    setBadge(0);
    return null;
  }
}

async function askTitleId() {
  const result = await showCenterModal({
    variant: 'info',
    title: 'Escolher o título',
    html: true,
    timeoutMs: null,
    message: '<label class="ar-pix-ask">Nº (ID) do título a receber<input type="number" min="1" id="arPixAskId" class="ar-pix-input"></label>',
    buttons: [
      { label: 'Cancelar', variant: 'cancel' },
      {
        label: 'Continuar',
        variant: 'primary',
        action: ({ card }) => {
          const id = Number(card.querySelector('#arPixAskId')?.value);
          return Number.isSafeInteger(id) && id > 0 ? { id } : undefined;
        },
      },
    ],
  });
  return result?.id || null;
}

export async function openPixToLinkList() {
  let data;
  try {
    data = await safeFetch(`${API_BASE}/pix-to-link`);
  } catch (error) {
    showCenterModal({ variant: 'error', title: 'PIX a vincular', message: error.message || 'Não foi possível buscar os PIX.' });
    return;
  }
  const items = Array.isArray(data?.items) ? data.items : [];
  const warnings = Array.isArray(data?.warnings) ? data.warnings : [];
  setBadge(items.length);

  const rows = items.map((pix, index) => {
    const s = pix.suggestion;
    const sugg = s
      ? `#${escapeHtml(s.id)} · ${escapeHtml(s.invoiceNumber ? `NF ${s.invoiceNumber}` : (s.customerName || ''))} · ${escapeHtml(moneyBR(s.value))}${s.dueDate ? ` (venc. ${escapeHtml(dateBR(s.dueDate))})` : ''}`
      : '<span class="ar-pix-muted">Nenhum título parecido</span>';
    return `
      <tr>
        <td>${escapeHtml(dateBR(pix.receivedAt))}</td>
        <td class="ar-sync-customer" title="${escapeHtml(pix.payer || '')}"><b>${escapeHtml(pix.payer || '—')}</b></td>
        <td>${escapeHtml(pix.origin || '')}</td>
        <td class="ar-sync-right">${escapeHtml(moneyBR(pix.value))}</td>
        <td>${sugg}</td>
        <td>${s ? matchPill(s.match) : ''}</td>
        <td class="ar-pix-actions">
          ${s ? `<button type="button" class="ar-sync-link-btn" data-pix-link="${index}">Vincular</button>` : ''}
          <button type="button" class="ar-sync-link-btn ar-pix-btn-soft" data-pix-pick="${index}">Escolher título</button>
          <button type="button" class="ar-sync-link-btn ar-pix-btn-soft" data-pix-ignore="${index}">Não é de título</button>
        </td>
      </tr>
    `;
  }).join('');

  const listPromise = showCenterModal({
    variant: 'info',
    title: `🔗 PIX a vincular (${items.length})`,
    className: 'ar-sync-modal ar-pix-list-modal',
    timeoutMs: null,
    html: true,
    message: `
      ${warnings.map((w) => `<p class="ar-pix-warn">${escapeHtml(w)}</p>`).join('')}
      <p class="ar-pix-hint">PIX recebidos nos últimos 60 dias que ainda não pagam nenhum título. <b>Vincular</b> abre o título sugerido; <b>Não é de título</b> deixa o PIX só no Caixa (ex.: venda no balcão) e ele sai desta lista.</p>
      ${items.length ? `
        <div class="ar-sync-table-wrap">
          <table class="ar-sync-table">
            <thead><tr><th>Recebido em</th><th>Pagador</th><th>Origem</th><th>Valor</th><th>Título sugerido</th><th>Por quê</th><th>Ação</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>` : '<p class="ar-pix-hint"><b>Nenhum PIX pendente.</b></p>'}
    `,
    buttons: [{ label: 'Fechar', variant: 'cancel' }],
  });

  const card = lastCard('.center-modal.ar-pix-list-modal');
  const closeList = () => card.querySelector('.cm-footer .cm-close')?.click();

  card.querySelectorAll('[data-pix-link]').forEach((btn) => btn.addEventListener('click', () => {
    const pix = items[Number(btn.dataset.pixLink)];
    closeList();
    openPixLinkModal(pix.suggestion.id, { preselect: keyOf(pix) });
  }));
  card.querySelectorAll('[data-pix-pick]').forEach((btn) => btn.addEventListener('click', async () => {
    const pix = items[Number(btn.dataset.pixPick)];
    closeList();
    const id = await askTitleId();
    if (id) openPixLinkModal(id, { preselect: keyOf(pix) });
  }));
  card.querySelectorAll('[data-pix-ignore]').forEach((btn) => btn.addEventListener('click', async () => {
    const pix = items[Number(btn.dataset.pixIgnore)];
    try {
      await safeFetch(`${API_BASE}/pix-to-link/ignore`, {
        method: 'POST',
        body: JSON.stringify({ source: pix.source, ref: pix.ref }),
      });
      btn.closest('tr')?.remove();
      refreshPixBadge();
    } catch (error) {
      showCenterModal({ variant: 'error', title: 'PIX a vincular', message: error.message || 'Não foi possível ignorar o PIX.' });
    }
  }));

  await listPromise;
}

export function bindPixLink({ reload } = {}) {
  onPixLinked(async () => {
    await reload?.();
    refreshPixBadge();
  });
  $('#btnPixToLink')?.addEventListener('click', openPixToLinkList);
  refreshPixBadge();
}
