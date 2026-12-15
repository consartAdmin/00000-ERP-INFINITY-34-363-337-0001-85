// ╔══════════════════════════════════════════════════════════════════════╗
// ║ whatsappAccountResolver.js — qual número/token usar para enviar      ║
// ║                                                                      ║
// ║ Ordem:                                                               ║
// ║ 1. Conta do painel (public."whatsappAccounts") pelo CNPJ informado   ║
// ║    ou, sem CNPJ, pelo CNPJ da empresa ativa deste ERP (enterprises). ║
// ║ 2. ERP central: WHATSAPP_ACCOUNTS_API_URL + WHATSAPP_ACCOUNTS_API_KEY║
// ║    (cópias de cliente 00001/00002 perguntam ao painel do 00000).     ║
// ║ 3. .env do serviço (WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID),      ║
// ║    como era antes do painel.                                         ║
// ║ Resultado guardado por 60 s por CNPJ.                                ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { getWhatsAppConfig } from './whatsappCloudClient.js';
import { cnpjDigits, decryptToken } from '../../repositories/whatsappAccounts/whatsappAccounts.helpers.js';

const CACHE_MS = 60_000;
const cache = new Map();

export function clearWhatsAppAccountCache() {
  cache.clear();
}

async function defaultDeps() {
  const [{ findByCnpj }, enterpriseMod] = await Promise.all([
    import('../../repositories/whatsappAccounts/whatsappAccounts.repository.js'),
    import('../../repositories/enterprise/enterprise.index.js'),
  ]);
  return {
    findByCnpj,
    ownCnpj: async () => cnpjDigits((await enterpriseMod.default.findActive())?.cnpj),
    fetchImpl: fetch,
  };
}

function fromAccount(account, token, base, source) {
  return {
    token,
    phoneNumberId: String(account.phone_number_id),
    apiVersion: base.apiVersion,
    configured: true,
    source,
    cnpj: account.cnpj,
    accountId: account.id ?? null,
    templateName: account.template_name || null,
    templateLanguage: account.template_language || null,
    companyName: account.company_name || null,
  };
}

async function fromCentral(cnpj, env, fetchImpl) {
  const url = String(env.WHATSAPP_ACCOUNTS_API_URL || '').trim().replace(/\/+$/, '');
  const key = String(env.WHATSAPP_ACCOUNTS_API_KEY || '').trim();
  if (!url || !key) return null;
  const res = await fetchImpl(`${url}/api/whatsapp/accounts/by-cnpj/${cnpj}`, {
    headers: { 'X-WhatsApp-Accounts-Key': key, Accept: 'application/json' },
  });
  if (res.status === 404) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `ERP central respondeu HTTP ${res.status}`);
  return data.account || null;
}

/**
 * Configuração de envio no formato do whatsappCloudClient
 * ({ token, phoneNumberId, apiVersion, configured }) + source/cnpj/template.
 */
export async function resolveWhatsAppConfig({ cnpj = null, env = process.env, deps = null } = {}) {
  const base = getWhatsAppConfig(env);
  const envConfig = { ...base, source: 'env', cnpj: null, templateName: null, templateLanguage: null };

  let d;
  try {
    d = deps || await defaultDeps();
  } catch (error) {
    console.error('[whatsappAccountResolver] deps:', error?.message || error);
    return envConfig;
  }

  let target = cnpjDigits(cnpj);
  if (!target) {
    try { target = cnpjDigits(await d.ownCnpj()); } catch { target = ''; }
  }
  if (!target) return envConfig;

  const hit = cache.get(target);
  if (hit && hit.expires > Date.now()) return hit.value;

  let value = null;
  try {
    const local = await d.findByCnpj(target);
    if (local && local.is_active !== false && local.phone_number_id && local.access_token) {
      value = fromAccount(local, decryptToken(local.access_token), base, 'account');
    }
  } catch (error) {
    console.error('[whatsappAccountResolver] conta local:', error?.message || error);
  }

  if (!value) {
    try {
      const remote = await fromCentral(target, env, d.fetchImpl || fetch);
      if (remote && remote.is_active !== false && remote.phone_number_id && remote.access_token) {
        value = fromAccount(remote, remote.access_token, base, 'central');
      }
    } catch (error) {
      console.error('[whatsappAccountResolver] ERP central:', error?.message || error);
    }
  }

  value = value || { ...envConfig, cnpj: target };
  cache.set(target, { value, expires: Date.now() + CACHE_MS });
  return value;
}

export default { resolveWhatsAppConfig, clearWhatsAppAccountCache };
