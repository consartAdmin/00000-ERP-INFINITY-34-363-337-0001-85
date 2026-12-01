// ╔══════════════════════════════════════════════════════════════════════╗
// ║ services/marketing/metaBudgetApi.js — orçamento e status no Meta    ║
// ║ Lista campanhas/conjuntos com orçamento e gasto de hoje, altera o   ║
// ║ orçamento e pausa/ativa. Precisa da permissão ads_management.       ║
// ║                                                                      ║
// ║ Valores do Meta vêm em centavos da moeda da conta (BRL: /100). Aqui  ║
// ║ tudo entra e sai em reais.                                           ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { graphGet, graphGetAll, graphPost, metaConfig } from './metaAdsApi.js';

const HIDDEN_STATUSES = ['DELETED', 'ARCHIVED'];

function apiError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function requireConfig() {
  const cfg = metaConfig();
  if (!cfg.configured) {
    throw apiError('Integração com o Meta não configurada (META_ACCESS_TOKEN e META_AD_ACCOUNT_ID).');
  }
  return cfg;
}

const url = (cfg, path, params = {}) => {
  const qs = new URLSearchParams({ ...params, access_token: cfg.token });
  return `https://graph.facebook.com/${cfg.version}/${path}?${qs}`;
};

const toReais = (cents) => (cents == null || cents === '' ? null : Number(cents) / 100);
const toCents = (reais) => Math.round(Number(reais) * 100);

function budgetOf(obj) {
  const daily = toReais(obj.daily_budget);
  const lifetime = toReais(obj.lifetime_budget);
  if (daily > 0) return { budgetType: 'DAILY', budget: daily };
  if (lifetime > 0) return { budgetType: 'LIFETIME', budget: lifetime };
  return { budgetType: null, budget: null };
}

function mapObject(obj, level) {
  return {
    id: String(obj.id),
    level,
    name: obj.name || obj.id,
    status: obj.status, // configurado: ACTIVE | PAUSED
    effectiveStatus: obj.effective_status,
    ...budgetOf(obj),
    budgetRemaining: toReais(obj.budget_remaining),
    stopTime: obj.end_time || obj.stop_time || null,
  };
}

/**
 * Conta + campanhas (com conjuntos quando o orçamento é por conjunto) e o gasto de hoje.
 */
export async function listMetaBudgets() {
  const cfg = requireConfig();

  const [account, campaigns, adsets, todayRows] = await Promise.all([
    graphGet(url(cfg, cfg.account, { fields: 'name,currency,account_status,disable_reason,spend_cap,amount_spent' })),
    graphGetAll(url(cfg, `${cfg.account}/campaigns`, {
      fields: 'id,name,status,effective_status,objective,daily_budget,lifetime_budget,budget_remaining,stop_time',
      limit: '500',
    })),
    graphGetAll(url(cfg, `${cfg.account}/adsets`, {
      fields: 'id,name,campaign_id,status,effective_status,daily_budget,lifetime_budget,budget_remaining,end_time',
      limit: '500',
    })),
    graphGetAll(url(cfg, `${cfg.account}/insights`, {
      level: 'adset', date_preset: 'today', fields: 'campaign_id,adset_id,spend', limit: '500',
    })),
  ]);

  const spendCampaign = {};
  const spendAdset = {};
  for (const r of todayRows) {
    const v = Number(r.spend) || 0;
    spendCampaign[r.campaign_id] = (spendCampaign[r.campaign_id] || 0) + v;
    spendAdset[r.adset_id] = (spendAdset[r.adset_id] || 0) + v;
  }

  const visible = (o) => !HIDDEN_STATUSES.includes(String(o.effective_status || '').toUpperCase());

  const rows = campaigns.filter(visible).map((c) => {
    const campaign = { ...mapObject(c, 'campaign'), objective: c.objective, spendToday: spendCampaign[c.id] || 0 };
    // Orçamento no conjunto (ABO): mostra os conjuntos para editar lá.
    campaign.adsets = campaign.budgetType
      ? []
      : adsets
        .filter((a) => String(a.campaign_id) === campaign.id && visible(a))
        .map((a) => ({ ...mapObject(a, 'adset'), campaignId: campaign.id, spendToday: spendAdset[a.id] || 0 }));
    return campaign;
  });

  return {
    account: {
      id: cfg.account,
      name: account.name,
      currency: account.currency,
      status: account.account_status, // 1 = ativa; 2 = desativada; 3 = pagamento pendente...
      disableReason: account.disable_reason,
      spendCap: toReais(account.spend_cap) || null,
      amountSpent: toReais(account.amount_spent) || 0,
    },
    campaigns: rows,
  };
}

/**
 * Soma dos orçamentos DIÁRIOS do que está ligado (campanhas com orçamento +
 * conjuntos ligados das campanhas sem orçamento). patch = { id, status?, budget? }
 * simula a alteração antes de enviá-la ao Meta.
 */
export function activeDailyTotal(campaigns, patch = null) {
  const view = (o) => (patch && o.id === patch.id
    ? { ...o, status: patch.status ?? o.status, budget: patch.budget ?? o.budget }
    : o);
  const daily = (o) => (o.budgetType === 'DAILY' ? Number(o.budget) || 0 : 0);

  let total = 0;
  for (const raw of campaigns) {
    const c = view(raw);
    if (c.status !== 'ACTIVE') continue;
    if (c.budgetType) total += daily(c);
    else (c.adsets || []).map(view).filter((a) => a.status === 'ACTIVE').forEach((a) => { total += daily(a); });
  }
  return Math.round(total * 100) / 100;
}

/** Lê o objeto e confirma que é da conta configurada (não deixa mexer em outra conta). */
export async function getMetaObject(id) {
  const cfg = requireConfig();
  if (!/^\d{5,25}$/.test(String(id))) throw apiError('Id do Meta inválido.');
  const obj = await graphGet(url(cfg, id, { fields: 'id,name,account_id,status,daily_budget,lifetime_budget' }));
  if (`act_${obj.account_id}` !== cfg.account) {
    throw apiError('Essa campanha não pertence à conta de anúncios configurada.', 403);
  }
  return { ...mapObject(obj, null), raw: obj };
}

/** Altera o orçamento mantendo o tipo atual (diário ou vitalício). */
export async function updateMetaBudget(id, budget) {
  const cfg = requireConfig();
  const obj = await getMetaObject(id);
  if (!obj.budgetType) {
    throw apiError('Essa campanha não tem orçamento próprio: o orçamento fica nos conjuntos de anúncios.');
  }
  const field = obj.budgetType === 'DAILY' ? 'daily_budget' : 'lifetime_budget';
  await graphPost(url(cfg, id), { [field]: String(toCents(budget)) });
  return { before: obj, field };
}

export async function setMetaStatus(id, status) {
  const cfg = requireConfig();
  if (!['ACTIVE', 'PAUSED'].includes(status)) throw apiError('Status inválido (ACTIVE ou PAUSED).');
  const obj = await getMetaObject(id);
  await graphPost(url(cfg, id), { status });
  return { before: obj };
}
