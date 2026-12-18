// ╔══════════════════════════════════════════════════════════════════════╗
// ║ budgets.customerSuggest.js — Sugestões no campo CLIENTE (orçamento)  ║
// ║ Razão social (+ fantasia), CNPJ/CPF e cidade/UF à direita.           ║
// ║ Escolher faz o mesmo que a busca (applyPickedCustomer).              ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { ROUTES, state } from './budgets.core.js';
import { authHeaders, fetchSafe } from './budgets.infra.js';
import { initSuggestList, esc } from './budgets.suggestList.js';

const LIMIT = 20;

function fmtDoc(v) {
  const d = String(v || '').replace(/\D+/g, '');
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return String(v || '');
}

export function initCustomerSuggest({ input, onPick, onOpenFullSearch }) {
  if (!input) return;
  initSuggestList({
    input,
    id: 'cliBuscaSuggest',
    variant: 'suggest-list--customer',
    head: ['Cliente', 'CNPJ/CPF', 'Cidade'],
    emptyText: 'Nenhum cliente encontrado para',
    async fetchRows(q) {
      const url = ROUTES.customersSearch(q).replace(/limit=\d+/, `limit=${LIMIT}`);
      const out = await fetchSafe(url, { method: 'GET', headers: authHeaders() });
      const rows = out?.ok ? (out.json?.rows || (Array.isArray(out.json) ? out.json : [])) : [];
      return { rows, more: rows.length >= LIMIT };
    },
    renderRow(c) {
      const legal = c.legal_name || c.nome_razao_social || c.trade_name || '';
      const trade = c.trade_name || c.nome_fantasia || '';
      const showTrade = trade && trade.trim().toUpperCase() !== legal.trim().toUpperCase();
      const city = [c.city, c.state].filter(Boolean).join(' / ');
      return `
          <span class="suggest-list__main">${esc(legal)}${showTrade ? ` <small>· ${esc(trade)}</small>` : ''}</span>
          <span class="suggest-list__muted">${esc(fmtDoc(c.tax_id || c.cnpj_cpf))}</span>
          <span class="suggest-list__muted suggest-list__right">${esc(city)}</span>`;
    },
    onPick,
    onOpenFullSearch,
    isPicked: () => {
      const h = state.editing?.header || {};
      return !!h.customer_id && input.value.trim() === String(h.customer_name || '').trim();
    },
    onPickedEnter: () => document.getElementById('prodBusca')?.focus(),
  });
}
