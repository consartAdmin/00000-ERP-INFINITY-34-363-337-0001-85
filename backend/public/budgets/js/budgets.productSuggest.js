// ╔══════════════════════════════════════════════════════════════════════╗
// ║ budgets.productSuggest.js — Sugestões no campo PRODUTO (orçamento)   ║
// ║ SKU, descrição e estoque à direita (industrializado: quanto dá para  ║
// ║ produzir). Escolher faz o mesmo que a lupa (applyProductSelection).  ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { API_BASE } from './budgets.core.js';
import { authHeaders, fetchSafe } from './budgets.infra.js';
import { initSuggestList, esc } from './budgets.suggestList.js';

const LIMIT = 20;
const MAX_LINES = 40;

/* Uma linha por produto × grade × unidade (U.M). */
function expandVariants(rows) {
  const lines = [];
  for (const p of rows) {
    const grades = Array.isArray(p.grades) && p.grades.length ? p.grades : [null];
    const units = Array.isArray(p.units) && p.units.length
      ? p.units
      : [{ unit: p.unit || 'UN', fator: 1, standard: true }];
    for (const g of grades) {
      for (const u of units) {
        lines.push({ ...p, _grade: g, _unit: u });
        if (lines.length >= MAX_LINES) return lines;
      }
    }
  }
  return lines;
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function fmtQty(v) {
  return num(v).toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 3 });
}

function stockOf(p) {
  if (p?.is_composite) return num(p.composite_available_qty);
  return num(p?.stock_qty ?? p?.stock ?? p?.qty_available ?? 0);
}

export function initProductSuggest({ input, onPick, onOpenFullSearch }) {
  if (!input) return;
  initSuggestList({
    input,
    id: 'prodBuscaSuggest',
    variant: 'suggest-list--product',
    head: ['SKU', 'Descrição', 'Grade', 'U.M', 'Estoque'],
    emptyText: 'Nenhum produto encontrado para',
    async fetchRows(q) {
      const url = `${API_BASE}/api/products/search?q=${encodeURIComponent(q)}&limit=${LIMIT}&sort=description&dir=asc&composite=1&variants=1`;
      const out = await fetchSafe(url, { method: 'GET', headers: authHeaders() });
      const rows = out?.ok ? (out.json?.rows || out.json?.data || []) : [];
      return { rows: expandVariants(rows), total: 0, more: num(out?.json?.total) > rows.length };
    },
    renderRow(p) {
      const sku = p.product_code ?? p.sku ?? '';
      const desc = p.description ?? p.descricao ?? '';
      const ref = p.manufacturer_ref ?? '';
      const unit = p._unit?.unit || p.unit || '';
      const fator = num(p._unit?.fator) || 1;
      const grade = p._grade?.grade || '—';
      // estoque é na unidade base; numa caixa (fator > 1) mostra quantas caixas fecham
      const base = stockOf(p);
      const stock = fator > 1 ? Math.floor(base / fator) : base;
      const cls = stock > 0 ? 'is-pos' : (stock < 0 ? 'is-neg' : 'is-zero');
      const title = p.is_composite ? 'Industrializado: quanto dá para produzir' : 'Estoque disponível';
      return `
          <span class="suggest-list__muted">${esc(sku)}</span>
          <span class="suggest-list__main">${esc(desc)}${ref ? ` <small>· Ref. ${esc(ref)}</small>` : ''}</span>
          <span class="suggest-list__muted">${esc(grade)}</span>
          <span class="suggest-list__muted">${esc(unit)}${fator > 1 ? ` <small>(${fmtQty(fator)})</small>` : ''}</span>
          <span class="suggest-list__stock ${cls}" title="${title}">
            ${p.is_composite ? '<i class="suggest-list__tag">IND</i>' : ''}${fmtQty(stock)}
          </span>`;
    },
    onPick,
    onOpenFullSearch,
    isPicked: () => !!input.dataset.sku,
    onTextChanged() {
      // texto mudou: o produto escolhido antes deixa de valer
      if (input.value !== (input.dataset.desc || '')) {
        input.dataset.sku = '';
        input.dataset.pid = '';
      }
    },
    onPickedEnter: () => document.getElementById('qtd')?.focus(),
  });
}
