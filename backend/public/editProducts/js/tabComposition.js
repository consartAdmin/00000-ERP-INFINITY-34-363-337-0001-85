// ╔══════════════════════════════════════════════════════════════════════╗
// ║ tabComposition.js — Aba Composição (produto industrializado)        ║
// ║ CONSART ERP — ESM                                                   ║
// ║ - Lista de matérias-primas (produtos cadastrados) com fração        ║
// ║ - Custo = Σ custo × fração (gravado no cadastro ao salvar)          ║
// ║ - Estoque baixado das matérias-primas (backend)                     ║
// ║ API: GET/PUT /api/products-composition/:product_code                ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { openProductsModalSearch } from '/public/modalsSearch/productsModalSearch.js';

function esc(value) {
  return String(value ?? '').replace(/[&<>'"]/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;',
  }[c]));
}

// "0,25" / "0.25" / "1.234,5" → número (ponto sozinho é decimal)
function parseFraction(value) {
  let s = String(value ?? '').trim().replace(/\s+/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export async function initCompositionTab(ctx, { productCode }) {
  const panel = document.getElementById('aba-composicao');
  if (!panel) return;

  const code = String(productCode ?? '').trim();
  const url = `${ctx.API_BASE}/api/products-composition/${encodeURIComponent(code)}`;

  const el = {
    toggle: document.getElementById('compIsComposite'),
    add: document.getElementById('btnCompAdd'),
    save: document.getElementById('btnCompSave'),
    body: document.getElementById('compBody'),
    count: document.getElementById('compKpiCount'),
    cost: document.getElementById('compKpiCost'),
    saved: document.getElementById('compKpiSaved'),
    avail: document.getElementById('compKpiAvail'),
    total: document.getElementById('compTotalCost'),
  };

  const money = (v) => `R$ ${ctx.Num.formatBR(v || 0, 2)}`;
  const qtyFmt = (v) => ctx.Num.formatBR(v || 0, 3);
  const fracFmt = (v) => {
    const n = Number(v || 0);
    const decimals = Math.min(6, Math.max(3, (String(n).split('.')[1] || '').length));
    return ctx.Num.formatBR(n, decimals);
  };

  let state = { items: [], saved_cost: 0 };

  function lockCostField(locked) {
    const cost = document.getElementById('cost_price');
    if (!cost) return;
    cost.readOnly = locked;
    cost.classList.toggle('comp-cost-locked', locked);
    const label = cost.previousElementSibling;
    if (label && label.tagName === 'SPAN') {
      label.dataset.baseText ||= label.textContent;
      label.textContent = locked ? '🏭 Custo (composição)' : label.dataset.baseText;
    }
    cost.title = locked
      ? 'Produto industrializado: custo calculado pelas matérias-primas (aba Composição).'
      : '';
  }

  // Custo do produto (aba Preços) = custo calculado pelas matérias-primas
  function syncCostField(data) {
    const cost = document.getElementById('cost_price');
    if (!cost || !data?.is_composite) return;
    cost.value = ctx.Num.formatBR(data.saved_cost, 2);
    cost.dispatchEvent(new Event('input', { bubbles: true }));
  }

  // Aba Preços: lista somente leitura das matérias-primas (dados salvos)
  function renderPricesBox(data) {
    const box = document.getElementById('pricesCompositionBox');
    const body = document.getElementById('pricesCompositionBody');
    if (!box || !body) return;
    const items = data?.is_composite ? (data.items || []) : [];
    box.hidden = !items.length;
    body.innerHTML = items.map((it) => `
      <tr>
        <td>${esc(it.product_code)}</td>
        <td class="td-left" title="${esc(it.description)}">${esc(it.description)}</td>
        <td>${esc(it.unit || 'UN')}</td>
        <td class="num">${esc(fracFmt(it.quantity))}</td>
        <td class="num">${money(it.cost_price)}</td>
        <td class="num">${money(it.subtotal)}</td>
      </tr>`).join('');
    const total = document.getElementById('pricesCompositionTotal');
    if (total) total.textContent = money(data?.total_cost || 0);
  }

  function calc() {
    let total = 0;
    let avail = null;

    for (const it of state.items) {
      it.subtotal = Math.round(Number(it.cost_price || 0) * Number(it.quantity || 0) * 10000) / 10000;
      it.can_make = it.quantity > 0 ? Math.floor((Number(it.stock_qty || 0) / it.quantity) * 1000) / 1000 : 0;
      total += it.subtotal;
      avail = avail == null ? it.can_make : Math.min(avail, it.can_make);
    }

    el.count.textContent = String(state.items.length);
    el.cost.textContent = money(total);
    el.total.textContent = money(total);
    el.saved.textContent = money(state.saved_cost);
    el.avail.textContent = qtyFmt(Math.max(0, avail ?? 0));
  }

  function render() {
    const on = !!el.toggle.checked;
    panel.classList.toggle('comp-off', !on);
    el.add.disabled = !on;

    if (!state.items.length) {
      el.body.innerHTML = `<tr><td colspan="9" class="muted" style="padding:12px 14px;">${
        on ? 'Clique em "+ Matéria-prima" para adicionar os produtos que formam este item.'
          : 'Produto normal: ligue "Produto industrializado" para montar a composição.'
      }</td></tr>`;
      calc();
      return;
    }

    calc();

    el.body.innerHTML = state.items.map((it, i) => `
      <tr data-i="${i}">
        <td>${esc(it.product_code)}</td>
        <td class="comp-desc" title="${esc(it.description)}">${esc(it.description)}</td>
        <td>${esc(it.unit || 'UN')}</td>
        <td class="num"><input class="comp-qty" data-i="${i}" inputmode="decimal" value="${esc(fracFmt(it.quantity))}"></td>
        <td class="num">${money(it.cost_price)}</td>
        <td class="num">${money(it.subtotal)}</td>
        <td class="num ${Number(it.stock_qty) < Number(it.quantity) ? 'comp-low' : ''}">${qtyFmt(it.stock_qty)}</td>
        <td class="num">${qtyFmt(it.can_make)}</td>
        <td class="num"><button type="button" class="comp-del" data-i="${i}" title="Remover matéria-prima" aria-label="Remover">✕</button></td>
      </tr>`).join('');
  }

  async function load() {
    try {
      const out = await ctx.jfetch(url);
      const data = out?.data || {};
      state = { items: data.items || [], saved_cost: Number(data.saved_cost || 0) };
      el.toggle.checked = !!data.is_composite;
      lockCostField(!!data.is_composite);
      syncCostField(data);
      renderPricesBox(data);
      render();
    } catch (err) {
      el.body.innerHTML = `<tr><td colspan="9" class="muted" style="padding:12px 14px;">Falha ao carregar: ${esc(err.message)}</td></tr>`;
    }
  }

  async function addFromPick(p) {
    const pickCode = String(p?.sku || p?.product_code || '').trim();
    if (!pickCode) return;
    if (pickCode === code) {
      ctx.toast('O produto não pode ser matéria-prima dele mesmo.', 'warning');
      return;
    }
    if (state.items.some((it) => it.product_code === pickCode)) {
      ctx.toast(`${pickCode} já está na composição.`, 'warning');
      return;
    }

    // Custo / estoque / unidade da matéria-prima
    let info = null;
    try {
      const out = await ctx.jfetch(`${ctx.API_BASE}/api/products-composition/component/${encodeURIComponent(pickCode)}`);
      info = out?.data || null;
    } catch { /* usa o que o modal trouxe */ }

    if (info?.is_composite) {
      ctx.toast(`${pickCode} já é um produto industrializado e não pode ser matéria-prima.`, 'warning');
      return;
    }

    state.items.push({
      product_code: pickCode,
      description: p.description || p.descricao || info?.description || '',
      unit: info?.unit || p.unit || p.unidade || 'UN',
      quantity: 1,
      cost_price: Number(info?.cost_price ?? p.cost_price ?? 0),
      stock_qty: Number(info?.stock_qty ?? p.stock ?? p.stock_qty ?? 0),
    });
    render();
    el.body.querySelector(`input.comp-qty[data-i="${state.items.length - 1}"]`)?.select();
  }

  async function save() {
    const on = !!el.toggle.checked;
    const items = on
      ? state.items.map((it) => ({ product_code: it.product_code, quantity: it.quantity }))
      : [];

    if (on && !items.length) {
      ctx.toast('Adicione ao menos uma matéria-prima ou desligue "Produto industrializado".', 'warning');
      return;
    }
    if (items.some((it) => !(Number(it.quantity) > 0))) {
      ctx.toast('Informe a fração de todas as matérias-primas.', 'warning');
      return;
    }

    try {
      el.save.disabled = true;
      const out = await ctx.jfetch(url, { method: 'PUT', body: JSON.stringify({ items }) });
      const data = out?.data || {};
      state = { items: data.items || [], saved_cost: Number(data.saved_cost || 0) };
      el.toggle.checked = !!data.is_composite;
      lockCostField(!!data.is_composite);

      syncCostField(data);
      renderPricesBox(data);

      render();
      ctx.toast(
        data.is_composite
          ? `✅ Composição salva. Custo atualizado para ${money(data.saved_cost)}.`
          : '✅ Produto voltou a ser normal (sem composição).',
        'success',
      );
    } catch (err) {
      ctx.toast(`❌ ${err.message}`, 'error');
    } finally {
      el.save.disabled = false;
    }
  }

  el.toggle.addEventListener('change', render);
  el.add.addEventListener('click', () => {
    openProductsModalSearch({ apiBase: ctx.API_BASE, onPick: addFromPick });
  });
  el.save.addEventListener('click', save);

  el.body.addEventListener('change', (e) => {
    const input = e.target.closest('input.comp-qty');
    if (!input) return;
    const it = state.items[Number(input.dataset.i)];
    if (!it) return;
    it.quantity = parseFraction(input.value);
    render();
  });

  el.body.addEventListener('click', (e) => {
    const btn = e.target.closest('button.comp-del');
    if (!btn) return;
    state.items.splice(Number(btn.dataset.i), 1);
    render();
  });

  await load();
}
