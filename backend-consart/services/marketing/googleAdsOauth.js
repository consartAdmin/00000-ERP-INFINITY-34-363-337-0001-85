// ╔══════════════════════════════════════════════════════════════════════╗
// ║ services/marketing/googleAdsOauth.js — conexão com a conta Google   ║
// ║ Botão "Conectar conta Google" no ERP → consentimento no Google →    ║
// ║ callback grava o refresh token (cifrado) em marketingAdsSettings.   ║
// ║ Assim ninguém precisa copiar/colar token.                           ║
// ║                                                                      ║
// ║ Variáveis de ambiente:                                               ║
// ║   GOOGLE_ADS_CLIENT_ID / GOOGLE_ADS_CLIENT_SECRET  cliente OAuth Web ║
// ║   GOOGLE_ADS_REDIRECT_URI  opcional (senão vem da tela do ERP)       ║
// ║   GOOGLE_ADS_REFRESH_TOKEN opcional (alternativa ao botão)           ║
// ║ O token é cifrado com AES-256-GCM usando uma chave derivada do       ║
// ║ client secret: trocar o secret exige conectar de novo.               ║
// ╚══════════════════════════════════════════════════════════════════════╝

import crypto from 'node:crypto';
import * as adsApi from '../../repositories/marketingAds/marketingAds.index.js';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const SCOPES = ['https://www.googleapis.com/auth/adwords', 'openid', 'email'];

const CONNECTION_KEY = 'google_ads_oauth';
const STATE_PREFIX = 'google_oauth_state_';
const STATE_TTL_MIN = 15;
export const CALLBACK_PATH = '/api/marketing/google-ads/oauth/callback';

function apiError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

export function oauthClient() {
  const clientId = String(process.env.GOOGLE_ADS_CLIENT_ID || '').trim();
  const clientSecret = String(process.env.GOOGLE_ADS_CLIENT_SECRET || '').trim();
  return { clientId, clientSecret, configured: Boolean(clientId && clientSecret) };
}

// ── Cifra do refresh token ──

const keyOf = (secret) => crypto.createHash('sha256').update(`consart-google-ads:${secret}`).digest();

function encrypt(text, secret) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyOf(secret), iv);
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64')).join('.');
}

function decrypt(payload, secret) {
  const [iv, tag, data] = String(payload).split('.').map((p) => Buffer.from(p, 'base64'));
  const decipher = crypto.createDecipheriv('aes-256-gcm', keyOf(secret), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

// ── Redirect URI ──

/** Aceita só https (ou localhost em teste) terminando no caminho do callback. */
export function validRedirectUri(uri) {
  try {
    const u = new URL(String(uri));
    const local = ['localhost', '127.0.0.1'].includes(u.hostname);
    return (u.protocol === 'https:' || (local && u.protocol === 'http:'))
      && u.pathname.endsWith(CALLBACK_PATH) && !u.search && !u.hash;
  } catch {
    return false;
  }
}

function resolveRedirectUri(fromScreen) {
  const fixed = String(process.env.GOOGLE_ADS_REDIRECT_URI || '').trim();
  const uri = fixed || String(fromScreen || '').trim();
  if (!validRedirectUri(uri)) throw apiError('Endereço de retorno (redirect URI) inválido.');
  return uri;
}

function safeReturnTo(url, redirectUri) {
  try {
    const u = new URL(String(url));
    // Volta só para o mesmo servidor do callback (evita redirecionar para fora)
    return u.origin === new URL(redirectUri).origin ? u.toString() : null;
  } catch {
    return null;
  }
}

// ── Fluxo ──

/** Gera a URL de consentimento do Google. Chamado pela tela (JWT). */
export async function startOauth({ redirectUri, returnTo, userId }) {
  const client = oauthClient();
  if (!client.configured) {
    throw apiError('Cliente OAuth do Google não configurado (GOOGLE_ADS_CLIENT_ID e GOOGLE_ADS_CLIENT_SECRET).');
  }
  const uri = resolveRedirectUri(redirectUri);
  const state = crypto.randomBytes(20).toString('hex');

  await adsApi.purgeSettings(STATE_PREFIX, STATE_TTL_MIN);
  await adsApi.saveSetting(`${STATE_PREFIX}${state}`, {
    redirectUri: uri, returnTo: safeReturnTo(returnTo, uri), userId: userId || null,
  }, userId);

  const qs = new URLSearchParams({
    client_id: client.clientId,
    redirect_uri: uri,
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent', // garante o refresh token mesmo se já autorizou antes
    include_granted_scopes: 'true',
    state,
  });
  return { url: `${AUTH_URL}?${qs}`, redirectUri: uri };
}

async function tokenRequest(params) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString(),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) {
    const msg = json.error_description || json.error || `HTTP ${res.status}`;
    const hint = json.error === 'invalid_grant'
      ? ' A conexão com o Google expirou ou foi revogada: clique em "Conectar conta Google" de novo.'
      : '';
    throw apiError(`Google OAuth: ${msg}.${hint}`, 502);
  }
  return json;
}

function emailFromIdToken(idToken) {
  try {
    const payload = JSON.parse(Buffer.from(String(idToken).split('.')[1], 'base64url').toString('utf8'));
    return payload.email || null;
  } catch {
    return null;
  }
}

/** Callback público: troca o code pelo refresh token e grava. Retorna { returnTo, email }. */
export async function finishOauth({ code, state }) {
  if (!/^[a-f0-9]{40}$/.test(String(state || ''))) throw apiError('Pedido de conexão inválido.');
  const saved = await adsApi.takeSetting(`${STATE_PREFIX}${state}`);
  if (!saved) throw apiError('Pedido de conexão expirado ou já usado. Tente de novo pelo ERP.');
  const ageMin = (Date.now() - new Date(saved.updatedAt).getTime()) / 60000;
  if (ageMin > STATE_TTL_MIN) throw apiError('Pedido de conexão expirado. Tente de novo pelo ERP.');
  if (!code) throw apiError('O Google não devolveu a autorização.');

  const client = oauthClient();
  const tokens = await tokenRequest({
    grant_type: 'authorization_code',
    code: String(code),
    client_id: client.clientId,
    client_secret: client.clientSecret,
    redirect_uri: saved.value.redirectUri,
  });
  if (!tokens.refresh_token) {
    throw apiError('O Google não devolveu o refresh token. Remova o acesso do app na conta Google e conecte de novo.');
  }

  const email = emailFromIdToken(tokens.id_token);
  await adsApi.saveSetting(CONNECTION_KEY, {
    refreshToken: encrypt(tokens.refresh_token, client.clientSecret),
    email,
    connectedAt: new Date().toISOString(),
    connectedBy: saved.value.userId || null,
  }, saved.value.userId || null);
  cachedAccess = null;

  return { returnTo: saved.value.returnTo, email };
}

/** Situação da conexão (nunca devolve o token). */
export async function connectionInfo() {
  const row = await adsApi.getSetting(CONNECTION_KEY);
  if (row?.value?.refreshToken) {
    return { connected: true, via: 'erp', email: row.value.email || null, connectedAt: row.value.connectedAt || null };
  }
  if (String(process.env.GOOGLE_ADS_REFRESH_TOKEN || '').trim()) return { connected: true, via: 'env', email: null };
  return { connected: false };
}

async function refreshToken() {
  const client = oauthClient();
  const row = await adsApi.getSetting(CONNECTION_KEY);
  if (row?.value?.refreshToken) {
    try {
      return decrypt(row.value.refreshToken, client.clientSecret);
    } catch {
      throw apiError('A conexão com o Google não pôde ser lida (o client secret mudou?). Conecte a conta Google de novo.');
    }
  }
  const env = String(process.env.GOOGLE_ADS_REFRESH_TOKEN || '').trim();
  if (env) return env;
  throw apiError('Conta Google não conectada. Clique em "Conectar conta Google" na aba Google Ads.');
}

let cachedAccess = null; // { token, expiresAt }
let pendingAccess = null; // renovação em andamento (consultas em paralelo usam a mesma)

async function renewAccessToken() {
  const client = oauthClient();
  if (!client.configured) {
    throw apiError('Cliente OAuth do Google não configurado (GOOGLE_ADS_CLIENT_ID e GOOGLE_ADS_CLIENT_SECRET).');
  }
  const json = await tokenRequest({
    grant_type: 'refresh_token',
    refresh_token: await refreshToken(),
    client_id: client.clientId,
    client_secret: client.clientSecret,
  });
  cachedAccess = { token: json.access_token, expiresAt: Date.now() + (Number(json.expires_in) || 3600) * 1000 };
  return cachedAccess.token;
}

/** Access token válido (renova pelo refresh token, cache até 1 min antes de expirar). */
export async function getAccessToken() {
  if (cachedAccess && cachedAccess.expiresAt > Date.now() + 60000) return cachedAccess.token;
  pendingAccess ||= renewAccessToken().finally(() => { pendingAccess = null; });
  return pendingAccess;
}

/** Desconecta: revoga no Google (melhor esforço) e apaga o token salvo. */
export async function disconnect() {
  const row = await adsApi.takeSetting(CONNECTION_KEY);
  cachedAccess = null;
  if (!row?.value?.refreshToken) return { revoked: false };
  try {
    const token = decrypt(row.value.refreshToken, oauthClient().clientSecret);
    const res = await fetch(REVOKE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token }).toString(),
    });
    return { revoked: res.ok };
  } catch (err) {
    console.warn('[googleAdsOauth] revogar:', err.message);
    return { revoked: false };
  }
}
