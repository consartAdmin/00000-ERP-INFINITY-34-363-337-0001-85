// ╔══════════════════════════════════════════════════════════════════════╗
// ║ promotions.render.js — Tabelas, resumo e rodapé das 3 abas           ║
// ║ Ordenação e paginação no navegador (a API devolve a lista inteira).  ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { actionIconsHtml } from '/public/includes/js/actionIcons.js';
import {
  REASON_PILL, RESULT_PILL, STATUS_PILL,
  brl, dateBR, dom, esc, kpi, pct, pill, qty, shortDate, signedPct, state,
} from './promotions.state.js';

// Ações ficam escondidas na linha (td.row-actions-cell) e aparecem no botão direito.
const COLSPAN = { list: 13, camp: 10, sug: 11, perf: 10 };
const STATUS_ORDER = { ENDING: 1, ACTIVE: 2, SCHEDULED: 3, FLAGGED: 4, ENDED: 5 };
const REASON_ORDER = { EXPIRING: 1, STALE: 2, ABOVE_MAX: 3, CURVE_C: 4 };
const RESULT_ORDER = { GOOD: 1, WEAK: 2, NEW: 3, BAD: 4, WAITING: 5 };

function sortValue(tab, row, column) {
  if (column === 'status') return STATUS_ORDER[row.status] ?? 9;
  if (column === 'reason') return REASON_ORDER[row.reason] ?? 9;
  if (column === 'result') return RESULT_ORDER[row.result] ?? 9;
  if (column === 'curve') return row.curve || 'Z';
  return row[column];
}

export function sortedRows(tab) {
  const rows = [...(state.data[tab] || [])];
  const { column, direction } = state.sort[tab];
  if (!column) return rows;
  const dir = direction === 'desc' ? -1 : 1;
  return rows.sort((a, b) => {
    const va = sortValue(tab, a, column);
    const vb = sortValue(tab, b, column);
    const na = va === null || va === undefined || va === '';
    const nb = vb === null || vb === undefined || vb === '';
    if (na && nb) return 0;
    if (na) return 1;
    if (nb) return -1;
    if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
    return String(va).localeCompare(String(vb), 'pt-BR', { numeric: true }) * dir;
  });
}

function pageSlice(rows) {
  const pages = Math.max(1, Math.ceil(rows.length / state.pageSize));
  if (state.page > pages) state.page = pages;
  const start = (state.page - 1) * state.pageSize;
  return { pageRows: rows.slice(start, start + state.pageSize), pages };
}

function productCell(row) {
  const campaign = row.campaign_name
    ? ` ${pill('primary', `🎯 ${row.campaign_name}`, 'Campanha')}`
    : '';
  return `<td class="td-left" title="${esc(row.description)}"><span style="display:block;max-width:clamp(130px,calc(26vw - 230px),560px);overflow:hidden;text-overflow:ellipsis"><b>${esc(row.product_code)}</b> · ${esc(row.description)}</span>${campaign}</td>`;
}

function checkCell(tab, key) {
  const checked = state.selected[tab].has(key) ? ' checked' : '';
  return `<td class="table-cell-select"><input type="checkbox" data-select="${esc(key)}"${checked} aria-label="Selecionar"></td>`;
}

// ----------------------------------------------------------------------
// Linhas
// ----------------------------------------------------------------------

function listRow(r) {
  const key = r.promotion_id ? String(r.promotion_id) : `code:${r.product_code}`;
  const [tone, label] = STATUS_PILL[r.status] || ['', r.status];
  const statusText = r.status === 'ENDING' && r.days_left !== null
    ? (r.days_left === 0 ? 'Termina hoje' : `Termina em ${r.days_left} ${r.days_left === 1 ? 'dia' : 'dias'}`)
    : label;
  const marginCell = r.margin_pct === null
    ? '—'
    : (r.below_min_margin ? `<b class="read-only-text__value--danger" title="Abaixo da margem mínima">${pct(r.margin_pct)} ⚠</b>` : pct(r.margin_pct));
  const open = r.status === 'ACTIVE' || r.status === 'ENDING' || r.status === 'SCHEDULED';
  const icons = r.promotion_id
    ? actionIconsHtml([
      open && { action: 'edit', title: 'Alterar promoção', attrs: { 'data-act': 'edit', 'data-id': r.promotion_id } },
      open && { action: 'pause', title: 'Encerrar agora', attrs: { 'data-act': 'end', 'data-id': r.promotion_id } },
      !open && { action: 'copy', title: 'Repetir promoção', attrs: { 'data-act': 'repeat', 'data-code': r.product_code } },
    ])
    : actionIconsHtml([{ action: 'add', title: 'Definir preço promocional', attrs: { 'data-act': 'promo', 'data-code': r.product_code } }]);

  return `<tr data-key="${esc(key)}" style="white-space:nowrap">
    ${r.promotion_id && open ? checkCell('list', key) : '<td class="table-cell-select"></td>'}
    ${productCell(r)}
    <td class="td-left"><span style="display:block;max-width:clamp(70px,calc(10vw - 65px),220px);overflow:hidden;text-overflow:ellipsis" title="${esc(r.group_name || '')}">${esc(r.group_name || '—')}</span></td>
    <td class="td-right">${brl(r.regular_price)}</td>
    <td class="td-right"><b>${brl(r.promo_price)}</b></td>
    <td class="td-right">${pct(r.discount_pct, 0)}</td>
    <td class="td-right">${marginCell}</td>
    <td class="td-center">${dateBR(r.starts_at)}</td>
    <td class="td-center">${r.ends_at ? dateBR(r.ends_at) : (r.promotion_id ? 'Sem data' : '—')}</td>
    <td class="td-center">${pill(tone, statusText, r.reason_label ? `Motivo: ${r.reason_label}` : '')}</td>
    <td class="td-right">${qty(r.stock_qty)}</td>
    <td class="td-right">${r.status === 'SCHEDULED' || !r.promotion_id ? '—' : qty(r.sold_qty)}</td>
    <td class="td-right">${r.status === 'SCHEDULED' || !r.promotion_id ? '—' : brl(r.sold_revenue)}</td>
    <td class="row-actions-cell" style="display:none">${icons}</td>
  </tr>`;
}

function sugRow(r) {
  const key = r.product_code;
  const others = r.reasons.length > 1 ? ` +${r.reasons.length - 1}` : '';
  let reasonText = r.reason_label;
  if (r.reason === 'EXPIRING') reasonText = `Vence em ${r.days_to_expire} ${r.days_to_expire === 1 ? 'dia' : 'dias'}`;
  else if (r.reason === 'STALE') reasonText = 'Parado';
  else if (r.reason === 'CURVE_C') reasonText = `Curva C · ${Math.round(r.coverage_months)} meses de estoque`;
  else if (r.reason === 'ABOVE_MAX') reasonText = 'Acima do máximo';

  const discount = r.margin_limited
    ? `<span class="read-only-text__value--warning" title="Limitado pela margem mínima de ${pct(state.settings.min_margin_pct, 0)}">${r.suggested_discount_pct}% ⚠</span>`
    : `${r.suggested_discount_pct}%`;

  return `<tr data-key="${esc(key)}" style="white-space:nowrap">
    ${checkCell('sug', key)}
    ${productCell(r)}
    <td class="td-center">${pill(REASON_PILL[r.reason], reasonText + others, r.reasons_label)}</td>
    <td class="td-right">${qty(r.stock_qty)}</td>
    <td class="td-right">${brl(r.stock_cost)}</td>
    <td class="td-center">${r.last_sale ? dateBR(r.last_sale) : 'Sem venda em 1 ano'}</td>
    <td class="td-right">${r.never_sold_365 ? `${r.days_without_sale}+` : r.days_without_sale}</td>
    <td class="td-center">${r.next_expiry ? dateBR(r.next_expiry) : '—'}</td>
    <td class="td-center"><b>${esc(r.curve || '—')}</b></td>
    <td class="td-right">${brl(r.regular_price)}</td>
    <td class="td-right">${discount}</td>
    <td class="row-actions-cell" style="display:none">${actionIconsHtml([
      { action: 'add', title: 'Colocar em promoção', attrs: { 'data-act': 'promo', 'data-code': r.product_code } },
      { action: 'view', title: 'Abrir produto', attrs: { 'data-act': 'product', 'data-code': r.product_code } },
    ])}</td>
  </tr>`;
}

function perfRow(r) {
  const variation = r.variation_pct === null
    ? '—'
    : `<b class="${r.variation_pct >= 0 ? 'read-only-text__value--success' : 'read-only-text__value--danger'}">${signedPct(r.variation_pct)}</b>`;
  return `<tr style="white-space:nowrap">
    ${productCell(r)}
    <td class="td-center">${shortDate(r.starts_at)} a ${shortDate(r.ends_at || r.win_end)}</td>
    <td class="td-right">${qty(r.per_day_before)}</td>
    <td class="td-right">${qty(r.per_day_promo)}</td>
    <td class="td-right">${variation}</td>
    <td class="td-right">${brl(r.revenue)}</td>
    <td class="td-right">${brl(r.discount_given)}</td>
    <td class="td-right">${brl(r.gross_profit)}</td>
    <td class="td-right">${pct(r.margin_pct)}</td>
    <td class="td-center">${pill(RESULT_PILL[r.result], r.result_label)}</td>
  </tr>`;
}

function campRow(c) {
  const [tone, label] = STATUS_PILL[c.status] || ['', c.status];
  const statusText = c.status === 'ENDING' && c.days_left !== null
    ? (c.days_left === 0 ? 'Termina hoje' : `Termina em ${c.days_left} ${c.days_left === 1 ? 'dia' : 'dias'}`)
    : label;
  const open = c.status !== 'ENDED';
  const discount = c.discount_value > 0
    ? (c.discount_type === 'FIXED' ? brl(c.discount_value) : pct(c.discount_value, 0))
    : '—';
  const warn = c.below_min_margin
    ? ` <span class="read-only-text__value--danger" title="${c.below_min_margin} abaixo da margem mínima">⚠</span>`
    : '';
  const icons = actionIconsHtml([
    { action: 'view', title: 'Ver produtos da campanha', attrs: { 'data-act': 'camp-view', 'data-id': c.campaign_id } },
    open && { action: 'add', title: 'Adicionar produtos', attrs: { 'data-act': 'camp-add', 'data-id': c.campaign_id } },
    { action: 'edit', title: 'Alterar campanha', attrs: { 'data-act': 'camp-edit', 'data-id': c.campaign_id } },
    { action: 'document', title: 'PDF dos produtos da campanha', attrs: { 'data-act': 'camp-pdf', 'data-id': c.campaign_id } },
    open && { action: 'pause', title: 'Encerrar campanha', attrs: { 'data-act': 'camp-end', 'data-id': c.campaign_id } },
    !open && { action: 'undo', title: 'Reabrir campanha', attrs: { 'data-act': 'camp-reopen', 'data-id': c.campaign_id } },
    !c.products_total && { action: 'delete', title: 'Excluir campanha (sem produtos)', attrs: { 'data-act': 'camp-delete', 'data-id': c.campaign_id } },
  ]);
  return `<tr data-key="${esc(c.campaign_id)}" style="white-space:nowrap">
    <td class="td-left" title="${esc(c.description || c.name)}"><b>${esc(c.name)}</b>${c.description ? ` · ${esc(c.description)}` : ''}</td>
    <td class="td-center">${dateBR(c.starts_at)} a ${c.ends_at ? dateBR(c.ends_at) : 'sem data'}</td>
    <td class="td-center">${pill(tone, statusText)}</td>
    <td class="td-right">${discount}</td>
    <td class="td-right" title="Promoções abertas / produtos que já passaram pela campanha">${c.products_open} / ${c.products_total}${warn}</td>
    <td class="td-right">${qty(c.sold_qty)}</td>
    <td class="td-right">${brl(c.sold_revenue)}</td>
    <td class="td-right">${brl(c.discount_given)}</td>
    <td class="td-right">${brl(c.gross_profit)}</td>
    <td class="td-right">${pct(c.margin_pct)}</td>
    <td class="row-actions-cell" style="display:none">${icons}</td>
  </tr>`;
}

const ROW = { list: listRow, camp: campRow, sug: sugRow, perf: perfRow };
const EMPTY = {
  list: 'Nenhuma promoção encontrada. Use "Nova promoção" ou a aba Sugestões.',
  camp: 'Nenhuma campanha. Use "Nova campanha" para juntar várias promoções (ex.: Black Friday).',
  sug: 'Nenhuma sugestão com os filtros escolhidos.',
  perf: 'Nenhuma promoção no período escolhido.',
};

export function renderMessage(tab, text) {
  dom.tbodies[tab].innerHTML = `<tr><td colspan="${COLSPAN[tab]}" class="td-center">${esc(text)}</td></tr>`;
}

export function renderTable() {
  const tab = state.tab;
  const rows = sortedRows(tab);
  const { pageRows, pages } = pageSlice(rows);
  dom.tbodies[tab].innerHTML = pageRows.length
    ? pageRows.map(ROW[tab]).join('')
    : `<tr><td colspan="${COLSPAN[tab]}" class="td-center">${esc(EMPTY[tab])}</td></tr>`;

  dom.pageInfo.textContent = `Página ${state.page} de ${pages}`;
  dom.btnPrev.disabled = state.page <= 1;
  dom.btnNext.disabled = state.page >= pages;
  syncCheckAll();
  renderFooter();
}

export function syncCheckAll() {
  const tab = state.tab;
  const box = dom.checkAll[tab];
  if (!box) return;
  const keys = [...dom.tbodies[tab].querySelectorAll('input[data-select]')].map((i) => i.dataset.select);
  box.checked = keys.length > 0 && keys.every((k) => state.selected[tab].has(k));
  dom.tbodies[tab].querySelectorAll('tr[data-key]').forEach((tr) => {
    tr.classList.toggle('is-selected', state.selected[tab].has(tr.dataset.key));
  });
}

// ----------------------------------------------------------------------
// Resumo (KPIs) e rodapé
// ----------------------------------------------------------------------

export function renderKpis() {
  const tab = state.tab;
  const s = state.summary[tab];
  if (!s) {
    dom.kpis.innerHTML = '';
    return;
  }
  const current = tab === 'list' ? dom.statusFilter.value
    : tab === 'sug' ? dom.reasonFilter.value
      : tab === 'camp' ? dom.campStatusFilter.value : '';
  if (tab === 'list') {
    dom.kpis.innerHTML = [
      kpi('success', 'Ativas', String(s.active), { filter: 'ACTIVE', active: current === 'ACTIVE' }),
      kpi('info', 'Agendadas', String(s.scheduled), { filter: 'SCHEDULED', active: current === 'SCHEDULED' }),
      kpi('warning', `Terminam em ${state.settings.ending_soon_days} dias`, String(s.ending), { filter: 'ENDING', active: current === 'ENDING' }),
      s.flagged ? kpi('', 'Marcados sem preço', String(s.flagged), { filter: 'FLAGGED', active: current === 'FLAGGED', title: 'Marcados como Promocional na Edição de Produtos, sem preço promocional' }) : '',
      kpi('primary', 'Vendido em promoção', brl(s.sold_revenue), { title: 'Promoções ativas, desde o início de cada uma' }),
      kpi('primary', 'Margem média', pct(s.avg_margin_pct), { title: `Margem mínima: ${pct(state.settings.min_margin_pct, 0)}` }),
    ].join('');
  } else if (tab === 'camp') {
    dom.kpis.innerHTML = [
      kpi('success', 'Ativas', String(s.active), { filter: 'ACTIVE', active: current === 'ACTIVE' }),
      kpi('info', 'Agendadas', String(s.scheduled), { filter: 'SCHEDULED', active: current === 'SCHEDULED' }),
      kpi('warning', `Terminam em ${state.settings.ending_soon_days} dias`, String(s.ending), { filter: 'ENDING', active: current === 'ENDING' }),
      kpi('primary', 'Faturado', brl(s.sold_revenue), { title: 'Campanhas da lista' }),
      kpi('info', 'Lucro bruto', `${brl(s.gross_profit)} (${pct(s.margin_pct)})`),
      kpi('warning', 'Desconto concedido', brl(s.discount_given)),
    ].join('');
  } else if (tab === 'sug') {
    dom.kpis.innerHTML = [
      kpi('danger', 'Estoque parado', `${s.STALE.count} itens · ${brl(s.STALE.stock_cost)}`, { filter: 'STALE', active: current === 'STALE' }),
      kpi('warning', 'Lote vencendo', `${s.EXPIRING.count} itens · ${brl(s.EXPIRING.stock_cost)}`, { filter: 'EXPIRING', active: current === 'EXPIRING' }),
      kpi('info', 'Curva C com estoque alto', `${s.CURVE_C.count} itens`, { filter: 'CURVE_C', active: current === 'CURVE_C' }),
      kpi('primary', 'Acima do estoque máximo', `${s.ABOVE_MAX.count} itens`, { filter: 'ABOVE_MAX', active: current === 'ABOVE_MAX' }),
    ].join('');
  } else {
    dom.kpis.innerHTML = [
      kpi('primary', 'Faturado em promoção', brl(s.revenue)),
      kpi('success', 'Qtd. vendida', s.qty_variation_pct === null ? qty(s.qty_promo) : `${signedPct(s.qty_variation_pct)} vs. antes`, { title: 'Venda por dia na promoção contra o mesmo nº de dias antes' }),
      kpi('info', 'Lucro bruto', `${brl(s.gross_profit)} (${pct(s.margin_pct)})`),
      kpi('warning', 'Desconto concedido', brl(s.discount_given)),
      kpi('danger', 'Custo parado liberado', brl(s.stock_cost_released), { title: 'Custo do que saiu nas promoções por estoque parado, validade, curva C ou excesso' }),
    ].join('');
  }
}

export function renderFooter() {
  const tab = state.tab;
  const rows = state.data[tab] || [];
  const s = state.summary[tab];
  const pills = [];
  if (tab === 'list') {
    const n = state.selected.list.size;
    pills.push(kpi('success', `${rows.length} ${rows.length === 1 ? 'registro' : 'registros'}`, ''));
    pills.push(kpi('info', 'Selecionadas', String(n)));
    dom.btnBatchEdit.disabled = n === 0;
    dom.btnBatchEnd.disabled = n === 0;
  } else if (tab === 'camp') {
    pills.push(kpi('success', `${rows.length} ${rows.length === 1 ? 'campanha' : 'campanhas'}`, ''));
    pills.push(kpi('info', 'Produtos em promoção', String(s?.products_open ?? 0)));
    pills.push(kpi('primary', 'Faturado', brl(s?.sold_revenue)));
  } else if (tab === 'sug') {
    const n = state.selected.sug.size;
    pills.push(kpi('success', `${rows.length} ${rows.length === 1 ? 'sugestão' : 'sugestões'}`, ''));
    pills.push(kpi('primary', 'Custo parado', brl(s?.stock_cost)));
    pills.push(kpi('info', 'Selecionados', String(n)));
    dom.btnBatchPromo.disabled = n === 0;
  } else {
    pills.push(kpi('success', `${rows.length} ${rows.length === 1 ? 'promoção' : 'promoções'} no período`, ''));
    pills.push(kpi('primary', 'Faturado', brl(s?.revenue)));
    pills.push(kpi('info', 'Lucro bruto', brl(s?.gross_profit)));
  }
  dom.footInfo.innerHTML = pills.join('');
}
