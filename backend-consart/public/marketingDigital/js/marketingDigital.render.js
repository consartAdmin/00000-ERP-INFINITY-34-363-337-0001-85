// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: public/marketingDigital/js/marketingDigital.render.js         ║
// ║ Resumo consolidado, cards, tabela por campanha e lançamentos         ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { CHANNELS, els, PLATFORMS, SLUG_BY_CODE, state, STATUS_LABELS } from './marketingDigital.config.js';
import {
  dash, escapeHtml, fmtDate, fmtDec, fmtInt, fmtMoney, fmtPct, fmtRoas, totals, withRatios,
} from './marketingDigital.utils.js';

const card = (label, value, hint = '') => `
  <div class="md-card">
    <div class="md-card__label">${label}</div>
    <div class="md-card__value">${value}</div>
    ${hint ? `<div class="md-card__hint">${hint}</div>` : ''}
  </div>`;

const statusBadge = (s) => `<span class="md-status md-status--${escapeHtml(s)}">${STATUS_LABELS[s] || escapeHtml(s)}</span>`;

export const isApi = (r) => String(r.source || '').endsWith('-api');

const channelLabel = (slug, c) => CHANNELS[slug]?.[c] || c || '';

function metricCells(t) {
  return `
    <td class="md-num">${fmtMoney(t.cost)}</td>
    <td class="md-num">${fmtInt(t.impressions)}</td>
    <td class="md-num">${fmtInt(t.clicks)}</td>
    <td class="md-num">${dash(t.ctr != null, fmtPct(t.ctr))}</td>
    <td class="md-num">${dash(t.cpc != null, fmtMoney(t.cpc))}</td>
    <td class="md-num">${fmtInt(t.leads)}</td>
    <td class="md-num">${dash(t.cpl != null, fmtMoney(t.cpl))}</td>
    <td class="md-num">${fmtDec(t.conversions)}</td>`;
}

// ═══════════════════════════════════════════════════════════════════
// RESUMO CONSOLIDADO (todas as plataformas)
// ═══════════════════════════════════════════════════════════════════

export function renderSummary() {
  const byCode = Object.fromEntries(state.summary.map((r) => [r.platform, r]));
  const lines = Object.entries(PLATFORMS).map(([slug, p]) => ({
    slug,
    label: p.label,
    code: p.code,
    t: withRatios({
      cost: 0, impressions: 0, reach: 0, clicks: 0, leads: 0, conversations: 0, conversions: 0, convValue: 0,
      ...byCode[p.code],
    }),
  }));

  const all = totals(lines.map((l) => l.t));

  els.summaryCards.innerHTML = [
    card('Investimento total', fmtMoney(all.cost)),
    card('Leads', fmtInt(all.leads), dash(all.cpl != null, `CPL ${fmtMoney(all.cpl)}`)),
    card('Conversões', fmtDec(all.conversions), dash(all.cpa != null, `CPA ${fmtMoney(all.cpa)}`)),
    card('Receita atribuída', fmtMoney(all.convValue)),
    card('ROAS', dash(all.roas != null, fmtRoas(all.roas))),
    card('Cliques', fmtInt(all.clicks), dash(all.ctr != null, `CTR ${fmtPct(all.ctr)}`)),
  ].join('');

  const rowHtml = (label, t, dotCode = '') => `
    <tr>
      <td>${dotCode ? `<span class="md-dot md-dot--${dotCode}"></span>` : ''}${label}</td>
      <td class="md-num">${fmtMoney(t.cost)}</td>
      <td class="md-num">${dash(all.cost > 0, fmtPct((t.cost / all.cost) * 100))}</td>
      <td class="md-num">${fmtInt(t.impressions)}</td>
      <td class="md-num">${fmtInt(t.clicks)}</td>
      <td class="md-num">${dash(t.ctr != null, fmtPct(t.ctr))}</td>
      <td class="md-num">${dash(t.cpc != null, fmtMoney(t.cpc))}</td>
      <td class="md-num">${fmtInt(t.leads)}</td>
      <td class="md-num">${dash(t.cpl != null, fmtMoney(t.cpl))}</td>
      <td class="md-num">${fmtDec(t.conversions)}</td>
      <td class="md-num">${fmtMoney(t.convValue)}</td>
      <td class="md-num">${dash(t.roas != null, fmtRoas(t.roas))}</td>
    </tr>`;

  els.summaryBody.innerHTML = lines.map((l) => rowHtml(l.label, l.t, l.code)).join('')
    + rowHtml('<strong>Total</strong>', all);
}

// ═══════════════════════════════════════════════════════════════════
// ABA DA PLATAFORMA
// ═══════════════════════════════════════════════════════════════════

export function filteredRows() {
  const campaign = els.fltCampaign.value;
  const channel = els.fltChannel.value;
  const status = els.fltStatus.value;

  return state.rows.filter((r) => (!campaign || r.campaignName === campaign)
    && (!channel || r.channel === channel)
    && (!status || r.status === status));
}

/** Reconstrói os selects de campanha/canal mantendo a seleção quando possível. */
export function renderFilterOptions() {
  const slug = state.platform;

  const keep = (select, options, firstLabel) => {
    const current = select.value;
    select.innerHTML = `<option value="">${firstLabel}</option>`
      + options.map(([v, l]) => `<option value="${escapeHtml(v)}">${escapeHtml(l)}</option>`).join('');
    select.value = options.some(([v]) => v === current) ? current : '';
  };

  const campaigns = [...new Set(state.rows.map((r) => r.campaignName))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  keep(els.fltCampaign, campaigns.map((c) => [c, c]), 'Todas as campanhas');
  keep(els.fltChannel, Object.entries(CHANNELS[slug]), 'Todos');
}

export function renderPlatform() {
  const slug = state.platform;
  const rows = filteredRows();
  const t = totals(rows);

  els.platformCards.innerHTML = [
    card('Investimento', fmtMoney(t.cost)),
    card('Impressões', fmtInt(t.impressions), dash(t.cpm != null, `CPM ${fmtMoney(t.cpm)}`)),
    card('Alcance', fmtInt(t.reach)),
    card('Cliques', fmtInt(t.clicks), dash(t.ctr != null, `CTR ${fmtPct(t.ctr)}`)),
    card('CPC médio', dash(t.cpc != null, fmtMoney(t.cpc))),
    card('Leads', fmtInt(t.leads), dash(t.cpl != null, `CPL ${fmtMoney(t.cpl)}`)),
    card('Conversas', fmtInt(t.conversations), dash(t.cpconv != null, `Custo/conversa ${fmtMoney(t.cpconv)}`)),
    card('Conversões', fmtDec(t.conversions), dash(t.cpa != null, `CPA ${fmtMoney(t.cpa)}`)),
    card('ROAS', dash(t.roas != null, fmtRoas(t.roas)), `Receita ${fmtMoney(t.convValue)}`),
  ].join('');

  renderCampaigns(rows);
  renderEntries(slug, rows);
}

function renderCampaigns(rows) {
  const groups = new Map();
  rows.forEach((r) => {
    if (!groups.has(r.campaignName)) groups.set(r.campaignName, []);
    groups.get(r.campaignName).push(r);
  });

  const list = [...groups.entries()]
    .map(([name, items]) => ({
      name,
      days: new Set(items.map((i) => i.date)).size,
      // status do lançamento mais recente (rows já vêm por data desc)
      status: items[0].status,
      t: totals(items),
    }))
    .sort((a, b) => b.t.cost - a.t.cost);

  els.campaignBody.innerHTML = list.length
    ? list.map((c) => `
      <tr>
        <td>${escapeHtml(c.name)}</td>
        <td>${statusBadge(c.status)}</td>
        <td class="md-num">${c.days}</td>
        ${metricCells(c.t)}
        <td class="md-num">${dash(c.t.roas != null, fmtRoas(c.t.roas))}</td>
      </tr>`).join('')
    : '<tr><td colspan="12" class="md-empty">Nenhuma campanha no período.</td></tr>';
}

function renderEntries(slug, rows) {
  els.entriesTotal.textContent = String(rows.length);
  els.entriesBody.innerHTML = rows.length
    ? rows.map((r) => `
      <tr data-id="${r.id}">
        <td>${fmtDate(r.date)}</td>
        <td>${escapeHtml(r.campaignName)}${isApi(r) ? '<span class="md-source" title="Importado da API — atualizado a cada sincronização">API</span>' : ''}</td>
        <td>${escapeHtml(isApi(r) ? '—' : channelLabel(slug, r.channel))}</td>
        <td>${statusBadge(r.status)}</td>
        <td class="md-num">${fmtMoney(r.cost)}</td>
        <td class="md-num">${fmtInt(r.impressions)}</td>
        <td class="md-num">${fmtInt(r.reach)}</td>
        <td class="md-num">${fmtInt(r.clicks)}</td>
        <td class="md-num">${fmtInt(r.leads)}</td>
        <td class="md-num">${fmtInt(r.conversations)}</td>
        <td class="md-num">${fmtDec(r.conversions)}</td>
        <td class="md-num">${fmtMoney(r.convValue)}</td>
        <td class="md-notes" title="${escapeHtml(r.notes)}">${escapeHtml(r.notes)}</td>
        <td class="md-actions">
          ${isApi(r) ? '' : `<button type="button" class="btn btn-edit btn-sm" data-action="edit" data-id="${r.id}" title="Editar">✏️</button>`}
          <button type="button" class="btn btn-delete btn-sm" data-action="delete" data-id="${r.id}" title="Excluir">🗑️</button>
        </td>
      </tr>`).join('')
    : `<tr><td colspan="14" class="md-empty">Nenhum lançamento de ${PLATFORMS[slug].label} no período. Use ➕ Novo lançamento.</td></tr>`;
}

export { SLUG_BY_CODE };
