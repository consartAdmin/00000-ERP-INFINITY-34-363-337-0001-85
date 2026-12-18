// ╔══════════════════════════════════════════════════════════════════════╗
// ║ tabSuppliers.js — Aba Fornecedores (vários fornecedores por produto) ║
// ║ CONSART ERP — ESM                                                   ║
// ║ - ★ principal = campo "Fornecedor" de Dados Gerais (supplier_id)    ║
// ║ - Notas de Entrada lançadas adicionam o fornecedor sozinhas         ║
// ║ - Último custo / última compra / compras vêm das notas              ║
// ║ API: GET/PUT /api/products-supplier-links/:product_code             ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { openSuppliersModalSearch } from '/public/modalsSearch/suppliersModalSearch.js';

function esc(value) {
  return String(value ?? '').replace(/[&<>'"]/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;',
  }[c]));
}

function fmtDoc(value) {
  const d = String(value ?? '').replace(/\D/g, '');
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return value ? String(value) : '—';
}

function fmtDate(value) {
  if (!value) return '—';
  const m = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('pt-BR');
}

const SOURCE_LABEL = { NFE: 'NF-e', MANUAL: 'Manual', COMPRA: 'Compra' };

export async function initSuppliersTab(ctx, { productCode }) {
  const panel = document.getElementById('aba-fornecedores');
  if (!panel) return;

  const code = String(productCode ?? '').trim();
  const url = `${ctx.API_BASE}/api/products-supplier-links/${encodeURIComponent(code)}`;

  const el = {
    add: document.getElementById('btnSupAdd'),
    save: document.getElementById('btnSupSave'),
    body: document.getElementById('supBody'),
    count: document.getElementById('supKpiCount'),
    primary: document.getElementById('supKpiPrimary'),
    best: document.getElementById('supKpiBest'),
    last: document.getElementById('supKpiLast'),
  };

  const money = (v) => `R$ ${ctx.Num.formatBR(v || 0, 2)}`;
  let items = [];
  let dirty = false;

  function bestItem() {
    return items
      .filter((it) => it.last_unit_cost != null && Number(it.last_unit_cost) > 0)
      .sort((a, b) => Number(a.last_unit_cost) - Number(b.last_unit_cost))[0] || null;
  }

  function renderKpis() {
    el.count.textContent = String(items.length);
    const p = items.find((it) => it.is_primary);
    el.primary.textContent = p ? p.supplier_name : '—';
    el.primary.title = p ? p.supplier_name : '';
    const best = bestItem();
    el.best.textContent = best ? `${money(best.last_unit_cost)} · ${best.supplier_name}` : '—';
    el.best.title = el.best.textContent;
    el.best.classList.toggle('sup-best', !!best);
    const dates = items.map((it) => it.last_purchase_date).filter(Boolean).sort();
    el.last.textContent = dates.length ? fmtDate(dates[dates.length - 1]) : '—';
  }

  function render() {
    renderKpis();
    if (!items.length) {
      el.body.innerHTML = `<tr><td colspan="9" class="muted" style="padding:12px 14px;">Nenhum fornecedor ainda. Ao lançar uma Nota de Entrada o fornecedor aparece aqui, ou clique em "+ Fornecedor".</td></tr>`;
      return;
    }
    const best = bestItem();
    el.body.innerHTML = items.map((it, i) => `
      <tr data-i="${i}">
        <td><button type="button" class="sup-star ${it.is_primary ? 'is-on' : ''}" data-i="${i}"
              title="${it.is_primary ? 'Fornecedor principal' : 'Marcar como principal'}"
              aria-label="Principal">${it.is_primary ? '★' : '☆'}</button></td>
        <td class="sup-l" title="${esc(it.supplier_name)}">${esc(it.supplier_name)}</td>
        <td>${esc(fmtDoc(it.supplier_tax_id))}</td>
        <td><input class="sup-code" data-i="${i}" maxlength="60" value="${esc(it.supplier_product_code || '')}" placeholder="—"></td>
        <td class="num ${best && best === it ? 'sup-best-cell' : ''}">${it.last_unit_cost != null ? money(it.last_unit_cost) : '—'}</td>
        <td title="${it.last_invoice_number ? `NF ${esc(it.last_invoice_number)}` : ''}">${fmtDate(it.last_purchase_date)}</td>
        <td class="num">${Number(it.purchases || 0)}</td>
        <td><span class="sup-tag sup-tag--${esc(it.source || 'MANUAL')}">${esc(SOURCE_LABEL[it.source] || it.source || 'Manual')}</span></td>
        <td><button type="button" class="sup-del" data-i="${i}" title="Remover fornecedor" aria-label="Remover">🗑</button></td>
      </tr>`).join('');
  }

  function applyData(data) {
    items = (data?.items || []).map((it) => ({
      ...it,
      // código que veio da NF-e (sem código manual): não grava como manual
      auto_code: it.manual_code ? null : (it.supplier_product_code || null),
    }));
    dirty = false;
    render();
  }

  // Mantém o select "Fornecedor" de Dados Gerais igual ao principal
  function syncDadosGeraisSelect() {
    const sel = document.getElementById('supplier_id');
    if (!sel) return;
    const p = items.find((it) => it.is_primary);
    const value = p ? String(p.supplier_id) : '';
    if (value && !Array.from(sel.options).some((o) => o.value === value)) {
      sel.add(new Option(p.supplier_name, value));
    }
    sel.value = value;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }

  async function load() {
    try {
      const out = await ctx.jfetch(url);
      applyData(out?.data);
    } catch (err) {
      el.body.innerHTML = `<tr><td colspan="9" class="muted" style="padding:12px 14px;">Falha ao carregar: ${esc(err.message)}</td></tr>`;
    }
  }

  async function add() {
    const picked = await openSuppliersModalSearch({ allowCustomers: false });
    if (!picked) return;
    const sid = Number(picked.supplier_id ?? picked.id);
    if (!sid) return;
    if (items.some((it) => Number(it.supplier_id) === sid)) {
      ctx.toast(`${picked.name || 'Fornecedor'} já está na lista.`, 'warning');
      return;
    }
    items.push({
      supplier_id: sid,
      supplier_name: picked.name || '',
      supplier_tax_id: picked.tax_id || '',
      supplier_product_code: '',
      auto_code: null,
      last_unit_cost: null,
      last_purchase_date: null,
      purchases: 0,
      source: 'MANUAL',
      is_primary: !items.length,
    });
    dirty = true;
    render();
    el.body.querySelector(`input.sup-code[data-i="${items.length - 1}"]`)?.focus();
  }

  async function save() {
    const payload = items.map((it) => {
      const typed = String(it.supplier_product_code || '').trim();
      return {
        supplier_id: it.supplier_id,
        is_primary: !!it.is_primary,
        supplier_product_code: typed && typed !== it.auto_code ? typed : null,
      };
    });
    try {
      el.save.disabled = true;
      const out = await ctx.jfetch(url, { method: 'PUT', body: JSON.stringify({ items: payload }) });
      applyData(out?.data);
      syncDadosGeraisSelect();
      ctx.toast('✅ Fornecedores do produto salvos.', 'success');
    } catch (err) {
      ctx.toast(`❌ ${err.message}`, 'error');
    } finally {
      el.save.disabled = false;
    }
  }

  el.add.addEventListener('click', add);
  el.save.addEventListener('click', save);

  el.body.addEventListener('click', (e) => {
    const star = e.target.closest('button.sup-star');
    if (star) {
      const i = Number(star.dataset.i);
      const turnOn = !items[i]?.is_primary;
      items.forEach((it, k) => { it.is_primary = turnOn && k === i; });
      dirty = true;
      render();
      return;
    }
    const del = e.target.closest('button.sup-del');
    if (del) {
      items.splice(Number(del.dataset.i), 1);
      dirty = true;
      render();
    }
  });

  el.body.addEventListener('input', (e) => {
    const input = e.target.closest('input.sup-code');
    if (!input) return;
    const it = items[Number(input.dataset.i)];
    if (it) { it.supplier_product_code = input.value; dirty = true; }
  });

  // Recarrega ao abrir a aba (pega o fornecedor salvo em Dados Gerais), sem perder edição
  document.querySelector('.aba-btn[data-aba="aba-fornecedores"]')?.addEventListener('click', () => {
    if (!dirty) load();
  });

  await load();
}
