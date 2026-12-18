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
  const lines = Object.entries(PLATFORMS)
    .filter(([slug]) => !state.focus || slug === state.focus)
    .map(([slug, p]) => ({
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
    card(state.focus ? 'Investimento' : 'Investimento total', fmtMoney(all.cost)),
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
  const { campaign, channel, status } = state.filters;

  return state.rows.filter((r) => (!campaign || r.campaignName === campaign)
    && (!channel || r.channel === channel)
    && (!status || r.status === status));
}

/** Reconstrói os selects de campanha/canal mantendo a seleção quando possível. */
export function renderFilterOptions() {
  const slug = state.platform;

  // Mantém o que está aplicado; senão, o que estava escolhido (ainda não aplicado)
  const keep = (select, options, firstLabel, applied) => {
    const current = applied || select.value;
    select.innerHTML = `<option value="">${firstLabel}</option>`
      + options.map(([v, l]) => `<option value="${escapeHtml(v)}">${escapeHtml(l)}</option>`).join('');
    select.value = options.some(([v]) => v === current) ? current : '';
  };

  // A campanha aplicada continua na lista mesmo sem lançamentos no período novo
  const names = state.rows.map((r) => r.campaignName);
  if (state.filters.campaign) names.push(state.filters.campaign);
  const campaigns = [...new Set(names)].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  keep(els.fltCampaign, campaigns.map((c) => [c, c]), 'Todas as campanhas', state.filters.campaign);
  keep(els.fltChannel, Object.entries(CHANNELS[slug]), 'Todos', state.filters.channel);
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

// Veiculação do anúncio (effective_status do Meta)
const AD_STATUS = {
  ACTIVE: ['Ativo', 'ENABLED'],
  PAUSED: ['Pausado', 'PAUSED'],
  CAMPAIGN_PAUSED: ['Campanha pausada', 'PAUSED'],
  ADSET_PAUSED: ['Conjunto pausado', 'PAUSED'],
  PENDING_REVIEW: ['Em análise', 'PAUSED'],
  IN_PROCESS: ['Em processamento', 'PAUSED'],
  DISAPPROVED: ['Reprovado', 'REMOVED'],
  WITH_ISSUES: ['Com problemas', 'REMOVED'],
  PENDING_BILLING_INFO: ['Pagamento pendente', 'REMOVED'],
  ARCHIVED: ['Arquivado', 'REMOVED'],
  DELETED: ['Excluído', 'REMOVED'],
};

function adStatusBadge(ad) {
  const learning = ad.effectiveStatus === 'ACTIVE' && ad.learning === 'LEARNING';
  const [label, css] = learning ? ['Em aprendizado', 'ENABLED'] : (AD_STATUS[ad.effectiveStatus] || [ad.effectiveStatus || '—', 'REMOVED']);
  return `<span class="md-status md-status--${css}">${escapeHtml(label)}</span>`;
}

const adsSupported = () => state.platform === 'meta-ads' && Boolean(state.integrations.meta?.configured);

/** Anúncios de uma campanha (casando pelo nome, que é como a tabela agrupa). */
const adsOf = (campaignName) => (state.ads.rows || []).filter((a) => a.campaignName === campaignName);

const BUDGET_LEVEL = { adset: 'do conjunto', campaign: 'da campanha' };

/** Orçamento que vale para o anúncio (o Meta guarda no conjunto ou na campanha). */
function adBudgetCell(a) {
  if (a.budget == null) return '<td class="md-num">—</td>';
  const kind = a.budgetType === 'LIFETIME' ? 'vitalício' : '/dia';
  const where = BUDGET_LEVEL[a.budgetLevel] || '';
  const tip = a.budgetLevel === 'campaign'
    ? 'Orçamento da campanha (Advantage+), dividido pelo Meta entre os conjuntos'
    : `Orçamento do conjunto ${a.adsetName}`;
  return `<td class="md-num" title="${escapeHtml(tip)}">${fmtMoney(a.budget)}<div class="md-ad__meta">${kind} · ${where}</div></td>`;
}

/**
 * Orçamento diário da campanha: o da campanha (CBO) ou a soma dos conjuntos
 * com anúncio ativo. null quando não há anúncios carregados.
 */
function campaignDailyBudget(campaignName) {
  const ads = adsOf(campaignName);
  if (!ads.length) return null;
  const seen = new Map();
  ads.forEach((a) => {
    if (a.budgetType !== 'DAILY' || a.effectiveStatus !== 'ACTIVE') return;
    const key = a.budgetLevel === 'campaign' ? `c${a.campaignId}` : `s${a.adsetId}`;
    seen.set(key, a.budget);
  });
  if (!seen.size) return null;
  return [...seen.values()].reduce((sum, v) => sum + v, 0);
}

function adRows(campaignName) {
  if (state.ads.loading) return '<tr class="md-ad"><td colspan="13" class="md-empty">Carregando anúncios do Meta...</td></tr>';
  if (state.ads.error) return `<tr class="md-ad"><td colspan="13" class="md-empty">Erro ao carregar anúncios: ${escapeHtml(state.ads.error)}</td></tr>`;
  const ads = adsOf(campaignName);
  if (!ads.length) return '<tr class="md-ad"><td colspan="13" class="md-empty">Nenhum anúncio encontrado para esta campanha.</td></tr>';
  return ads.map((a) => `
    <tr class="md-ad">
      <td>
        <div class="md-ad__info">
          ${a.thumbnail
            ? `<img class="md-ad__thumb" src="${escapeHtml(a.thumbnail)}" alt="" loading="lazy" referrerpolicy="no-referrer" />`
            : '<span class="md-ad__thumb md-ad__thumb--empty">📢</span>'}
          <div>
            <div class="md-ad__name">${a.previewUrl
              ? `<a href="${escapeHtml(a.previewUrl)}" target="_blank" rel="noopener" title="Ver prévia no Meta">${escapeHtml(a.name)}</a>`
              : escapeHtml(a.name)}</div>
            <div class="md-ad__meta">${escapeHtml(a.adsetName)} · Alcance ${fmtInt(a.reach)}</div>
          </div>
        </div>
      </td>
      <td>${adStatusBadge(a)}</td>
      <td class="md-num">—</td>
      ${adBudgetCell(a)}
      <td class="md-num">${fmtMoney(a.cost)}</td>
      <td class="md-num">${fmtInt(a.impressions)}</td>
      <td class="md-num">${fmtInt(a.clicks)}</td>
      <td class="md-num">${dash(a.ctr != null, fmtPct(a.ctr))}</td>
      <td class="md-num">${dash(a.cpc != null, fmtMoney(a.cpc))}</td>
      <td class="md-num">${fmtInt(a.leads)}</td>
      <td class="md-num">${dash(a.cpl != null, fmtMoney(a.cpl))}</td>
      <td class="md-num">—</td>
      <td class="md-num">—</td>
    </tr>`).join('');
}

export function renderCampaigns(rows = filteredRows()) {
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

  const withAds = adsSupported();
  els.btnToggleAds?.classList.toggle('hidden', !withAds || !list.length);
  if (els.btnToggleAds) {
    const allOpen = list.length && list.every((c) => state.expanded.has(c.name));
    els.btnToggleAds.textContent = allOpen ? '📢 Esconder anúncios' : '📢 Ver anúncios';
  }

  els.campaignBody.innerHTML = list.length
    ? list.map((c) => {
      const open = withAds && state.expanded.has(c.name);
      const n = withAds && state.ads.rows ? adsOf(c.name).length : null;
      const daily = withAds && state.ads.rows ? campaignDailyBudget(c.name) : null;
      return `
      <tr${withAds ? ` class="md-campaign-row" data-campaign="${escapeHtml(c.name)}" title="Clique para ver os anúncios"` : ''}>
        <td>${withAds ? `<span class="md-caret">${open ? '▾' : '▸'}</span>` : ''}${escapeHtml(c.name)}${n ? ` <span class="md-ad-count">${n} anúncio${n > 1 ? 's' : ''}</span>` : ''}</td>
        <td>${statusBadge(c.status)}</td>
        <td class="md-num">${c.days}</td>
        <td class="md-num"${daily != null ? ' title="Soma dos orçamentos diários ativos (campanha ou conjuntos)"' : ''}>${daily != null ? fmtMoney(daily) : '—'}</td>
        ${metricCells(c.t)}
        <td class="md-num">${dash(c.t.roas != null, fmtRoas(c.t.roas))}</td>
      </tr>${open ? adRows(c.name) : ''}`;
    }).join('')
    : '<tr><td colspan="13" class="md-empty">Nenhuma campanha no período.</td></tr>';
}

function renderEntries(slug, rows) {
  els.entriesTotal.textContent = String(rows.length);
  els.entriesBody.innerHTML = rows.length
    ? rows.map((r) => `
      <tr data-id="${r.id}">
        <td>${fmtDate(r.date)}</td>
        <td>${escapeHtml(r.campaignName)}${isApi(r) ? '<span class="md-source" title="Importado da API — atualizado a cada sincronização">API</span>' : ''}</td>
        <td>${escapeHtml(r.source === 'meta-api' ? '—' : channelLabel(slug, r.channel))}</td>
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
