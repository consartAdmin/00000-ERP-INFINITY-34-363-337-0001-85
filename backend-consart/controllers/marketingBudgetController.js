// ╔═════════════════════════════════════════════════════════════════════╗
// ║ marketingBudgetController.js — controle de gasto do Meta Ads        ║
// ║ Orçamento por campanha/conjunto, pausar/ativar e teto diário.       ║
// ║ Toda alteração enviada ao Meta fica em marketingAdsChangeLog.       ║
// ╚═════════════════════════════════════════════════════════════════════╝

import * as adsApi from '../repositories/marketingAds/marketingAds.index.js';
import {
  activeDailyTotal, listMetaBudgets, setMetaStatus, updateMetaBudget,
} from '../services/marketing/metaBudgetApi.js';

const PLATFORM = 'META';
const MAX_BUDGET = 1000000; // R$ — trava contra erro de digitação (ex.: zeros a mais)

function sendError(res, error) {
  const status = error.status || 500;
  if (status >= 500) console.error('[marketingBudgetController]', error);
  return res.status(status).json({ ok: false, error: error.message || 'Erro interno no servidor.' });
}

const userOf = (req) => {
  const id = Number(req.user?.user_id ?? req.user?.id);
  return { userId: Number.isInteger(id) && id > 0 ? id : null, userName: req.user?.name || null };
};

const money = (v) => (v == null ? '' : Number(v).toFixed(2));

/** Procura a campanha ou o conjunto pelo id na lista atual do Meta. */
function findObject(campaigns, id) {
  for (const c of campaigns) {
    if (c.id === id) return c;
    const a = (c.adsets || []).find((x) => x.id === id);
    if (a) return a;
  }
  return null;
}

/** Bloqueia se a soma dos diários ligados passar do teto (e estiver aumentando). */
function checkCap(settings, campaigns, patch) {
  const current = activeDailyTotal(campaigns);
  const projected = activeDailyTotal(campaigns, patch);
  if (settings.dailyCap && projected > settings.dailyCap && projected > current) {
    throw adsApi.badRequest(
      `Bloqueado pelo teto diário: os orçamentos diários ligados somariam R$ ${money(projected)}, `
      + `acima do teto de R$ ${money(settings.dailyCap)}. Aumente o teto ou reduza outra campanha.`,
    );
  }
  return { current, projected };
}

async function loadState() {
  const [data, settings] = await Promise.all([listMetaBudgets(), adsApi.getMetaBudgetSettings()]);
  return { ...data, settings };
}

/** GET /meta-ads/budgets */
export async function list(req, res) {
  try {
    const state = await loadState();
    return res.json({ ok: true, ...state, activeDailyTotal: activeDailyTotal(state.campaigns) });
  } catch (error) {
    return sendError(res, error);
  }
}

/** PUT /meta-ads/budgets/:id { budget } — em reais, mantém o tipo (diário/vitalício). */
export async function updateBudget(req, res) {
  const id = String(req.params.id || '');
  const budget = Number(req.body?.budget);
  const user = userOf(req);
  let obj = null;

  try {
    if (!Number.isFinite(budget) || budget <= 0) throw adsApi.badRequest('Informe um orçamento maior que zero.');
    if (budget > MAX_BUDGET) throw adsApi.badRequest('Valor de orçamento alto demais. Confira os zeros.');

    const state = await loadState();
    obj = findObject(state.campaigns, id);
    if (!obj) throw Object.assign(new Error('Campanha ou conjunto não encontrado na conta.'), { status: 404 });
    if (!obj.budgetType) throw adsApi.badRequest('Esse item não tem orçamento próprio.');

    const totals = obj.budgetType === 'DAILY'
      ? checkCap(state.settings, state.campaigns, { id, budget })
      : null;

    await updateMetaBudget(id, budget);
    await adsApi.logChange({
      platform: PLATFORM, objectType: obj.level, objectId: id, objectName: obj.name,
      action: obj.budgetType === 'DAILY' ? 'DAILY_BUDGET' : 'LIFETIME_BUDGET',
      oldValue: money(obj.budget), newValue: money(budget), ...user,
    });

    return res.json({ ok: true, id, budgetType: obj.budgetType, before: obj.budget, after: budget, totals });
  } catch (error) {
    if (obj) {
      await adsApi.logChange({
        platform: PLATFORM, objectType: obj.level, objectId: id, objectName: obj.name,
        action: obj.budgetType === 'LIFETIME' ? 'LIFETIME_BUDGET' : 'DAILY_BUDGET',
        oldValue: money(obj.budget), newValue: money(budget), ok: false, error: error.message, ...user,
      }).catch(() => {});
    }
    return sendError(res, error);
  }
}

/** POST /meta-ads/budgets/:id/status { status: ACTIVE | PAUSED } */
export async function updateStatus(req, res) {
  const id = String(req.params.id || '');
  const status = String(req.body?.status || '').toUpperCase();
  const user = userOf(req);
  let obj = null;

  try {
    if (!['ACTIVE', 'PAUSED'].includes(status)) throw adsApi.badRequest('Status inválido (ACTIVE ou PAUSED).');

    const state = await loadState();
    obj = findObject(state.campaigns, id);
    if (!obj) throw Object.assign(new Error('Campanha ou conjunto não encontrado na conta.'), { status: 404 });

    const totals = status === 'ACTIVE' ? checkCap(state.settings, state.campaigns, { id, status }) : null;

    await setMetaStatus(id, status);
    await adsApi.logChange({
      platform: PLATFORM, objectType: obj.level, objectId: id, objectName: obj.name,
      action: status === 'ACTIVE' ? 'ACTIVATE' : 'PAUSE', oldValue: obj.status, newValue: status, ...user,
    });

    return res.json({ ok: true, id, status, totals });
  } catch (error) {
    if (obj) {
      await adsApi.logChange({
        platform: PLATFORM, objectType: obj.level, objectId: id, objectName: obj.name,
        action: status === 'ACTIVE' ? 'ACTIVATE' : 'PAUSE', oldValue: obj.status, newValue: status,
        ok: false, error: error.message, ...user,
      }).catch(() => {});
    }
    return sendError(res, error);
  }
}

/** PUT /meta-ads/budget-settings { dailyCap } — vazio/0 = sem teto. */
export async function saveSettings(req, res) {
  try {
    const raw = req.body?.dailyCap;
    const dailyCap = raw === '' || raw == null ? null : Number(raw);
    if (dailyCap != null && (!Number.isFinite(dailyCap) || dailyCap < 0 || dailyCap > MAX_BUDGET)) {
      throw adsApi.badRequest('Teto diário inválido.');
    }
    const before = await adsApi.getMetaBudgetSettings();
    const settings = await adsApi.saveMetaBudgetSettings({ dailyCap }, userOf(req).userId);
    await adsApi.logChange({
      platform: PLATFORM, objectType: 'account', objectId: 'settings', objectName: 'Teto diário',
      action: 'DAILY_CAP', oldValue: money(before.dailyCap), newValue: money(settings.dailyCap), ...userOf(req),
    });
    return res.json({ ok: true, settings });
  } catch (error) {
    return sendError(res, error);
  }
}

/** GET /meta-ads/budget-log */
export async function changeLog(req, res) {
  try {
    const rows = await adsApi.listChanges({ platform: PLATFORM, limit: req.query.limit });
    return res.json({ ok: true, rows });
  } catch (error) {
    return sendError(res, error);
  }
}

export default { list, updateBudget, updateStatus, saveSettings, changeLog };
