// ╔══════════════════════════════════════════════════════════════════════╗
// ║ whatsappAccounts.helpers.js — funções puras das contas de WhatsApp   ║
// ║ (CNPJ, token mascarado, criptografia opcional, validação).           ║
// ║ Sem banco: testadas em whatsappAccounts.helpers.test.js.             ║
// ╚══════════════════════════════════════════════════════════════════════╝

import crypto from 'node:crypto';

/** Só os dígitos do CNPJ/CPF ("57.134.713/0001-65" → "57134713000165"). */
export function cnpjDigits(value) {
  return String(value ?? '').replace(/\D/g, '');
}

/** CNPJ (14) ou CPF (11) válidos pelo dígito verificador. */
export function isValidCnpjOrCpf(value) {
  const d = cnpjDigits(value);
  if (d.length === 11) return isValidCpf(d);
  if (d.length === 14) return isValidCnpj(d);
  return false;
}

function isValidCnpj(d) {
  if (/^(\d)\1+$/.test(d)) return false;
  const calc = (len) => {
    const weights = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = weights.reduce((acc, w, i) => acc + Number(d[i]) * w, 0);
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return calc(12) === Number(d[12]) && calc(13) === Number(d[13]);
}

function isValidCpf(d) {
  if (/^(\d)\1+$/.test(d)) return false;
  const calc = (len) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(d[i]) * (len + 1 - i);
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return calc(9) === Number(d[9]) && calc(10) === Number(d[10]);
}

/** "57134713000165" → "57.134.713/0001-65" (CPF: "000.000.000-00"). */
export function formatCnpj(value) {
  const d = cnpjDigits(value);
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return d;
}

/** Token só com começo e fim, para a tela. */
export function maskToken(token) {
  const t = String(token || '');
  if (!t) return null;
  if (t.length <= 12) return '••••';
  return `${t.slice(0, 6)}…${t.slice(-4)}`;
}

// ── Criptografia opcional do token (AES-256-GCM) ────────────────────────
// Com WHATSAPP_ACCOUNTS_ENC_KEY no .env, o token vai cifrado para o banco
// ("enc:v1:iv:tag:dados", base64). Sem a chave, vai como texto.
const ENC_PREFIX = 'enc:v1:';

function keyFrom(secret) {
  const s = String(secret || '').trim();
  return s ? crypto.createHash('sha256').update(s).digest() : null;
}

export function encryptToken(token, secret = process.env.WHATSAPP_ACCOUNTS_ENC_KEY) {
  const t = String(token ?? '');
  const key = keyFrom(secret);
  if (!t || !key) return t || null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(t, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENC_PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${data.toString('base64')}`;
}

export function decryptToken(stored, secret = process.env.WHATSAPP_ACCOUNTS_ENC_KEY) {
  const s = String(stored ?? '');
  if (!s) return '';
  if (!s.startsWith(ENC_PREFIX)) return s;
  const key = keyFrom(secret);
  if (!key) throw new Error('Token cifrado, mas WHATSAPP_ACCOUNTS_ENC_KEY não está no servidor.');
  const [iv, tag, data] = s.slice(ENC_PREFIX.length).split(':').map((p) => Buffer.from(p, 'base64'));
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

// ── Validação do formulário ─────────────────────────────────────────────
const isMetaId = (v) => /^\d{5,25}$/.test(String(v || ''));
const clean = (v, max) => {
  const s = String(v ?? '').trim();
  return s ? s.slice(0, max) : null;
};

/**
 * Valida e normaliza o corpo de criar/editar.
 * partial=true (edição): só valida os campos enviados.
 * Devolve { data, errors }. token vazio na edição = manter o atual.
 */
export function sanitizeAccountInput(body = {}, { partial = false } = {}) {
  const errors = [];
  const data = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(body, k);

  if (!partial || has('cnpj')) {
    const d = cnpjDigits(body.cnpj);
    if (!isValidCnpjOrCpf(d)) errors.push('CNPJ inválido.');
    else data.cnpj = d;
  }

  for (const [k, max] of [['company_name', 200], ['display_phone', 30], ['template_name', 100],
    ['template_language', 10], ['notes', 2000]]) {
    if (has(k)) data[k] = clean(body[k], max);
  }
  if (!partial && !data.company_name) errors.push('Informe o nome da empresa.');

  for (const k of ['phone_number_id', 'waba_id', 'business_id']) {
    if (!has(k)) continue;
    const v = clean(body[k], 25);
    if (v && !isMetaId(v)) errors.push(`${k} deve ter só números.`);
    data[k] = v;
  }

  if (has('customer_id')) {
    const n = Number(body.customer_id);
    data.customer_id = Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  if (has('is_active')) data.is_active = body.is_active === true || body.is_active === 'true' || body.is_active === 1;
  if (has('access_token')) {
    const t = String(body.access_token ?? '').trim();
    if (t) data.access_token = t; // vazio = não mexe
  }

  return { data, errors };
}

/** Linha do banco → JSON para a tela (sem o token). */
export function toPublicAccount(row) {
  if (!row) return null;
  let token = '';
  try { token = decryptToken(row.access_token); } catch { token = ''; }
  return {
    id: Number(row.id),
    cnpj: row.cnpj,
    cnpj_formatted: formatCnpj(row.cnpj),
    company_name: row.company_name,
    customer_id: row.customer_id ?? null,
    display_phone: row.display_phone,
    phone_number_id: row.phone_number_id,
    waba_id: row.waba_id,
    business_id: row.business_id,
    template_name: row.template_name,
    template_language: row.template_language,
    notes: row.notes,
    is_active: row.is_active !== false,
    has_token: Boolean(row.access_token),
    token_masked: token ? maskToken(token) : (row.access_token ? '(cifrado)' : null),
    ready: Boolean(row.is_active !== false && row.phone_number_id && row.access_token),
    last_check_at: row.last_check_at,
    last_check_ok: row.last_check_ok,
    last_check_message: row.last_check_message,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}
