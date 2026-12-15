// ╔══════════════════════════════════════════════════════════════════════╗
// ║ whatsappOnboardingController.js — conectar número do WhatsApp        ║
// ║ Business app ao ERP (coexistência) via Embedded Signup da Meta.      ║
// ║                                                                      ║
// ║ GET  /api/whatsapp/onboarding/config    → app_id, config_id, versão  ║
// ║ POST /api/whatsapp/onboarding/complete  → troca o code, inscreve o   ║
// ║      app na WABA e pede a sincronização de contatos e histórico.     ║
// ║                                                                      ║
// ║ Variáveis: WHATSAPP_APP_ID, WHATSAPP_APP_SECRET (troca do code),     ║
// ║ WHATSAPP_ES_CONFIG_ID (configuração do Login do Facebook para        ║
// ║ Empresas). Sem a chave do app, usa o WHATSAPP_TOKEN.                 ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { getWhatsAppConfig, parseGraphResponse } from '../services/whatsapp/whatsappCloudClient.js';
import accountsRepo from '../repositories/whatsappAccounts/whatsappAccounts.repository.js';
import { cnpjDigits, isValidCnpjOrCpf } from '../repositories/whatsappAccounts/whatsappAccounts.helpers.js';
import { clearWhatsAppAccountCache } from '../services/whatsapp/whatsappAccountResolver.js';

const DEFAULT_APP_ID = '2318948002261274'; // consart-talk-integration (não é segredo)
const DEFAULT_ES_CONFIG_ID = '1107009159027905'; // config "ERP Coexistencia" (não é segredo)

function onboardingEnv(env = process.env) {
  return {
    appId: String(env.WHATSAPP_APP_ID || DEFAULT_APP_ID).trim(),
    appSecret: String(env.WHATSAPP_APP_SECRET || '').trim(),
    configId: String(env.WHATSAPP_ES_CONFIG_ID || DEFAULT_ES_CONFIG_ID).trim(),
  };
}

const graph = (version, path) => `https://graph.facebook.com/${version}/${path}`;
const isId = (v) => /^\d{5,25}$/.test(String(v || ''));

async function step(name, fn) {
  try {
    return { step: name, ok: true, result: await fn() };
  } catch (error) {
    return { step: name, ok: false, error: error?.message || String(error) };
  }
}

export function getOnboardingConfig(req, res) {
  const { appId, appSecret, configId } = onboardingEnv();
  const { apiVersion } = getWhatsAppConfig();
  res.json({
    ok: true,
    app_id: appId,
    config_id: configId || null,
    api_version: apiVersion,
    can_exchange_code: Boolean(appSecret),
  });
}

export async function completeOnboarding(req, res) {
  const { code, waba_id: wabaId, phone_number_id: phoneNumberId, business_id: businessId } = req.body || {};
  if (!isId(wabaId) || !isId(phoneNumberId)) {
    return res.status(400).json({ ok: false, error: 'waba_id e phone_number_id são obrigatórios (só dígitos).' });
  }

  const cnpj = cnpjDigits(req.body?.cnpj);
  if (cnpj && !isValidCnpjOrCpf(cnpj)) {
    return res.status(400).json({ ok: false, error: 'CNPJ inválido.' });
  }

  const { appId, appSecret } = onboardingEnv();
  const { apiVersion, token: systemToken } = getWhatsAppConfig();
  const steps = [];
  let token = systemToken;
  let businessToken = null;

  if (code && appSecret) {
    const exchange = await step('troca do code', async () => {
      const url = new URL(graph(apiVersion, 'oauth/access_token'));
      url.searchParams.set('client_id', appId);
      url.searchParams.set('client_secret', appSecret);
      url.searchParams.set('code', String(code));
      const data = await parseGraphResponse(await fetch(url));
      if (!data.access_token) throw new Error('Resposta sem access_token.');
      token = data.access_token;
      businessToken = data.access_token;
      return 'token de negócio obtido';
    });
    steps.push(exchange);
  } else {
    steps.push({ step: 'troca do code', ok: false, skipped: true, error: 'WHATSAPP_APP_SECRET ausente: usando WHATSAPP_TOKEN.' });
  }

  if (!token) {
    return res.status(500).json({ ok: false, error: 'Sem token para falar com a Meta.', steps });
  }

  const post = async (path, body) => parseGraphResponse(await fetch(graph(apiVersion, path), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  }));

  steps.push(await step('inscrever app na WABA', () => post(`${wabaId}/subscribed_apps`)));
  steps.push(await step('sincronizar contatos', () => post(`${phoneNumberId}/smb_app_data`, {
    messaging_product: 'whatsapp', sync_type: 'smb_app_state_sync',
  })));
  steps.push(await step('sincronizar histórico', () => post(`${phoneNumberId}/smb_app_data`, {
    messaging_product: 'whatsapp', sync_type: 'history',
  })));

  // Salva no painel de contas (por CNPJ). O token só vai se veio da troca do code.
  if (cnpj) {
    steps.push(await step('salvar no painel de contas', async () => {
      const current = await accountsRepo.findByCnpj(cnpj);
      const data = {
        cnpj,
        company_name: String(req.body?.company_name || current?.company_name || cnpj).trim().slice(0, 200),
        waba_id: String(wabaId),
        phone_number_id: String(phoneNumberId),
        ...(businessId && isId(businessId) ? { business_id: String(businessId) } : {}),
        ...(businessToken ? { access_token: businessToken } : {}),
        is_active: true,
      };
      const row = await accountsRepo.upsertByCnpj(data, req.user?.id ?? null);
      clearWhatsAppAccountCache();
      return `conta #${row.id} ${businessToken ? 'com' : 'sem'} token`;
    }));
  }

  console.log('[whatsapp-onboarding]', JSON.stringify({
    user_id: req.user?.id ?? null, cnpj: cnpj || null, waba_id: wabaId, phone_number_id: phoneNumberId,
    business_id: businessId || null, steps: steps.map(s => ({ step: s.step, ok: s.ok, error: s.error })),
  }));

  return res.json({
    ok: steps.filter(s => !s.skipped).every(s => s.ok),
    waba_id: wabaId,
    phone_number_id: phoneNumberId,
    business_id: businessId || null,
    steps,
  });
}

export default { getOnboardingConfig, completeOnboarding };
