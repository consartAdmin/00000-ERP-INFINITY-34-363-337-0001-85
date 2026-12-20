// ╔══════════════════════════════════════════════════════════════╗
// ║ budgets.priceTableMode.js — Tabela de preços do cliente      ║
// ║ Parâmetro global price_table_mode:                           ║
// ║   LINK_ONLY     → só a tabela vinculada (campo travado)      ║
// ║   LINK_EDITABLE → vem a do cliente, pode trocar no orçamento ║
// ║   MANUAL        → vínculo ignorado, vendedor escolhe         ║
// ║ CONSART ERP | ESM                                            ║
// ╚══════════════════════════════════════════════════════════════╝

'use strict';

import { $, state, catalogs, budgetSettings } from './budgets.core.js';
import { isSinglePriceMode } from './budgets.priceMode.js';

export const PRICE_TABLE_MODES = Object.freeze({
  LINK_ONLY: 'LINK_ONLY',
  LINK_EDITABLE: 'LINK_EDITABLE',
  MANUAL: 'MANUAL',
});

export function normalizePriceTableMode(value) {
  const v = String(value || '').trim().toUpperCase();
  return Object.values(PRICE_TABLE_MODES).includes(v) ? v : PRICE_TABLE_MODES.LINK_ONLY;
}

export function getPriceTableMode() {
  return normalizePriceTableMode(budgetSettings.price_table_mode);
}

// true quando o vendedor pode escolher/trocar a tabela no orçamento.
export function isPriceTableEditable() {
  return !isSinglePriceMode() && getPriceTableMode() !== PRICE_TABLE_MODES.LINK_ONLY;
}

export function isManualPriceTableMode() {
  return !isSinglePriceMode() && getPriceTableMode() === PRICE_TABLE_MODES.MANUAL;
}

function tableName(id) {
  const cat = catalogs.priceTablesById?.[String(id)];
  return cat?.name || `Tabela ${id}`;
}

/**
 * Monta o select #tabela com as tabelas disponíveis (modos editáveis).
 * priceMap: { [price_id]: preço } do produto atual (null = todas as tabelas).
 */
export function fillEditablePriceTableSelect({ priceMap = null } = {}) {
  const sel = $('#tabela');
  if (!sel) return;

  const header = state.editing?.header || {};
  const selectedId = header.price_id != null ? String(header.price_id) : '';
  const customerId = header.customer_price_id != null ? String(header.customer_price_id) : '';

  let ids = (catalogs.priceTables || []).map((t) => String(t.id));
  if (priceMap) {
    const withPrice = new Set(
      Object.keys(priceMap).filter((k) => Number.isFinite(Number(priceMap[k]))),
    );
    ids = ids.filter((id) => withPrice.has(id));
    for (const k of withPrice) if (!ids.includes(k)) ids.push(k);
  }

  sel.innerHTML = '';

  if (!selectedId || !ids.includes(selectedId)) {
    const ph = document.createElement('option');
    ph.value = '';
    ph.textContent = selectedId && priceMap
      ? 'Produto sem preço na tabela escolhida'
      : (ids.length ? 'Selecione a tabela…' : 'Nenhuma tabela de preço');
    sel.appendChild(ph);
  }

  for (const id of ids) {
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = id === customerId && !isManualPriceTableMode()
      ? `${tableName(id)} (do cliente)`
      : tableName(id);
    sel.appendChild(opt);
  }

  sel.value = ids.includes(selectedId) ? selectedId : '';
  sel.disabled = !header.customer_id || ids.length === 0;
}

// Grava no cabeçalho a tabela escolhida no select (modos editáveis).
export function syncHeaderPriceTableFromSelect() {
  if (!isPriceTableEditable() || !state.editing?.header) return;
  const v = $('#tabela')?.value || '';
  if (!v) return;
  state.editing.header.price_id = Number(v);
  state.editing.header.price_table_name = tableName(v);
}

// Botão "+" (vincular tabela ao cliente) não faz sentido no modo manual.
export function applyPriceTableModeUI() {
  const btn = $('#btnLinkPriceTable');
  if (btn) btn.hidden = isManualPriceTableMode();

  const label = document.querySelector('label[for="tabela"]');
  if (label) {
    label.textContent = isManualPriceTableMode() ? 'Tabela de preço *' : 'Tabela de preço';
  }

  if (isPriceTableEditable() && state.editing?.header?.customer_id) {
    fillEditablePriceTableSelect();
  }
}
