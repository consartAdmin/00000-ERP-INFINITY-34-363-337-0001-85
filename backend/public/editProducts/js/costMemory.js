// ╔══════════════════════════════════════════════════════════════════════╗
// ║ costMemory.js — Memória de cálculo do custo (aba Preços)             ║
// ║ CONSART ERP — ESM                                                   ║
// ║ - Botão 🧮 ao lado do Preço Custo abre o modal                       ║
// ║ - Esquerda: conta do lançamento selecionado (NF-e, manual, ind.)     ║
// ║ - Direita: histórico de toda mudança do custo                        ║
// ║ API: GET /api/products/:product_code/cost-history (+ /pdf, /excel)   ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import {
  fmtMoney, fmtDateTime, sourceLabel, variationPercent, headerLines, memoryLines, settingsText,
} from './costMemory.lines.js';

const ICON_PDF = '<svg class="btn-ico-pdf" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 2.5H7A2 2 0 0 0 5 4.5V10M5 19.5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 2.5V8h5"/><rect x="1.5" y="10.5" width="16" height="8" rx="1.6" fill="currentColor" stroke="none"/><text x="9.5" y="16.6" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="6.2" font-weight="700" fill="#fff" stroke="none">PDF</text></svg>';
const ICON_XLS = ICON_PDF.replace('btn-ico-pdf', 'btn-ico-excel').replace('>PDF<', '>XLS<');

function esc(value) {
  return String(value ?? '').replace(/[&<>'"]/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;',
  }[c]));
}

const MODAL_HTML = `
  <div class="modal__backdrop" data-cost-memory-close aria-hidden="true"></div>
  <div class="modal__dialog">
    <section class="modal__panel modal-width-9" role="dialog" aria-modal="true" aria-labelledby="costMemoryTitle">
      <header class="modal__header">
        <div>
          <h2 id="costMemoryTitle" class="modal__title">🧮 Memória de cálculo do custo</h2>
          <p id="costMemorySubtitle"></p>
        </div>
        <button type="button" class="modal__close" data-cost-memory-close aria-label="Fechar">✕</button>
      </header>
      <div class="modal__body">
        <div class="mc-grid">
          <div>
            <h3 class="mc-title">Lançamento selecionado</h3>
            <div id="costMemorySource" class="mc-src"></div>
            <div class="table-scroll--rounded">
              <table class="table table-zebra table-sticky-head mc-left" aria-label="Composição do custo">
                <thead><tr><th class="th-left">Composição</th><th class="num">Valor (R$)</th></tr></thead>
                <tbody id="costMemoryLines"></tbody>
              </table>
            </div>
            <div id="costMemorySettings" class="mc-note"></div>
          </div>
          <div>
            <h3 class="mc-title">Histórico do preço de custo</h3>
            <div class="table-scroll--rounded mc-hist-scroll">
              <table class="table table-zebra table-zebra-hover table-sticky-head mc-hist" aria-label="Histórico do preço de custo">
                <thead><tr><th>Data</th><th class="th-left">Origem</th><th class="num">Anterior</th><th class="num">Novo</th><th class="num">Var.</th><th>Usuário</th></tr></thead>
                <tbody id="costMemoryHistory"></tbody>
              </table>
            </div>
            <div class="mc-note">Clique numa linha para ver a memória daquele lançamento. Duplo clique na NF-e abre a nota de entrada.</div>
          </div>
        </div>
      </div>
      <footer class="modal__footer">
        <button type="button" class="btn btn-toolbar btn-icon-only" data-cost-memory-pdf title="Gerar PDF" aria-label="Gerar PDF">${ICON_PDF}</button>
        <button type="button" class="btn btn-toolbar btn-icon-only" data-cost-memory-excel title="Exportar Excel" aria-label="Exportar Excel">${ICON_XLS}</button>
        <button type="button" class="btn btn-toolbar btn-sm" data-cost-memory-close>Fechar</button>
      </footer>
    </section>
  </div>`;

export function initCostMemory(ctx, { productCode } = {}) {
  const code = String(productCode ?? '').trim();
  const costInput = document.getElementById('cost_price');
  if (!code || !costInput || document.getElementById('btnCostMemory')) return;

  const base = `${ctx.API_BASE}/api/products/${encodeURIComponent(code)}/cost-history`;

  // Botão colado no campo Preço Custo
  const row = document.createElement('div');
  row.className = 'mc-row';
  costInput.parentNode.insertBefore(row, costInput);
  row.appendChild(costInput);
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'btnCostMemory';
  btn.className = 'btn btn-toolbar btn-icon-only mc-open';
  btn.title = 'Memória de cálculo do custo';
  btn.setAttribute('aria-label', 'Memória de cálculo do custo');
  btn.textContent = '🧮';
  row.appendChild(btn);

  let modal = null;
  let data = null;
  let selected = 0;

  function ensureModal() {
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'costMemoryModal';
    modal.className = 'modal';
    modal.setAttribute('aria-hidden', 'true');
    modal.innerHTML = MODAL_HTML;
    document.body.appendChild(modal);

    modal.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-cost-memory-close]')) return close();
      if (ev.target.closest('[data-cost-memory-pdf]')) return window.open(`${base}/pdf?entry=${selected}`, '_blank');
      if (ev.target.closest('[data-cost-memory-excel]')) { window.location.href = `${base}/excel`; return undefined; }
      const tr = ev.target.closest('#costMemoryHistory tr[data-index]');
      if (tr) { selected = Number(tr.dataset.index); render(); }
      return undefined;
    });
    modal.addEventListener('dblclick', (ev) => {
      const tr = ev.target.closest('#costMemoryHistory tr[data-inbound]');
      if (!tr) return;
      const appBase = window.location.pathname.replace(/\/editProducts\/.*$/, '');
      window.open(`${appBase}/inboundInvoices/inboundInvoices.html?id=${encodeURIComponent(tr.dataset.inbound)}`, '_blank');
    });
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && modal.classList.contains('is-open')) close();
    });
    return modal;
  }

  function close() {
    modal?.classList.remove('is-open');
    modal?.setAttribute('aria-hidden', 'true');
  }

  function renderHistory() {
    const body = modal.querySelector('#costMemoryHistory');
    const list = data?.history || [];
    if (!list.length) {
      body.innerHTML = '<tr><td colspan="6" class="mc-empty">Nenhuma mudança de custo registrada ainda.</td></tr>';
      return;
    }
    body.innerHTML = list.map((h, i) => {
      const v = variationPercent(h);
      const vTxt = v == null ? '' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmtMoney(Math.abs(v))}%`;
      const cls = v == null ? '' : v > 0 ? 'up' : v < 0 ? 'dn' : '';
      const user = h.user_name || (h.source === 'INDUSTRIALIZADO' ? 'SISTEMA' : '');
      return `<tr data-index="${i}"${h.invoice?.inbound_id ? ` data-inbound="${h.invoice.inbound_id}"` : ''} class="${i === selected ? 'is-selected' : ''}">
        <td>${esc(fmtDateTime(h.created_at))}</td>
        <td>${esc(sourceLabel(h))}</td>
        <td class="num">${h.old_cost == null ? '' : fmtMoney(h.old_cost)}</td>
        <td class="num">${h.new_cost == null ? '' : fmtMoney(h.new_cost)}</td>
        <td class="num ${cls}">${vTxt}</td>
        <td>${esc(user)}</td>
      </tr>`;
    }).join('');
  }

  function renderMemory() {
    const entry = data?.history?.[selected];
    const src = modal.querySelector('#costMemorySource');
    const body = modal.querySelector('#costMemoryLines');
    const note = modal.querySelector('#costMemorySettings');
    if (!entry) {
      src.innerHTML = 'Sem lançamentos para mostrar.';
      body.innerHTML = '';
      note.textContent = '';
      return;
    }
    src.innerHTML = headerLines(entry).map(esc).join('<br>');
    body.innerHTML = memoryLines(entry).map((l) => `
      <tr class="mc-${l.kind}"><td>${esc(l.label)}</td><td class="num">${esc(l.value)}</td></tr>`).join('');
    note.textContent = settingsText(entry);
  }

  function render() {
    const p = data?.product || {};
    modal.querySelector('#costMemorySubtitle').textContent =
      `${p.product_code || code} · ${p.description || ''} · Custo atual R$ ${fmtMoney(p.cost_price)}`;
    renderHistory();
    renderMemory();
  }

  async function open() {
    ensureModal();
    selected = 0;
    data = null;
    modal.querySelector('#costMemorySource').textContent = 'Carregando…';
    modal.querySelector('#costMemoryLines').innerHTML = '';
    modal.querySelector('#costMemoryHistory').innerHTML = '';
    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
    try {
      const res = await ctx.jfetch(base);
      data = res?.data || { history: [] };
      render();
    } catch (err) {
      modal.querySelector('#costMemorySource').textContent = `Não foi possível carregar: ${err.message}`;
    }
  }

  btn.addEventListener('click', open);
}
