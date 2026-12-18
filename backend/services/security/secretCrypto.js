// ╔══════════════════════════════════════════════════════════════════════╗
// ║ secretCrypto.js — criptografia de segredos gravados no banco        ║
// ║ AES-256-GCM. Formato: enc:v1:<kid>:<iv b64>:<tag b64>:<dados b64>   ║
// ║                                                                      ║
// ║ Chave (kid):                                                         ║
// ║   k = EMAIL_SECRET_KEY (env do Cloud Run; recomendado)               ║
// ║   j = derivada do JWT_SECRET (usada só se EMAIL_SECRET_KEY faltar)   ║
// ║ Texto sem o prefixo "enc:v1:" é tratado como legado (texto puro).    ║
// ╚══════════════════════════════════════════════════════════════════════╝

import crypto from 'node:crypto';

const PREFIX = 'enc:v1:';
const ALGO = 'aes-256-gcm';

function keyFromString(raw, label) {
  const value = String(raw || '').trim();
  if (!value) return null;
  // 32 bytes em base64/hex são usados direto; qualquer outro texto passa por SHA-256
  if (/^[0-9a-f]{64}$/i.test(value)) return Buffer.from(value, 'hex');
  try {
    const b64 = Buffer.from(value, 'base64');
    if (b64.length === 32 && b64.toString('base64').replace(/=+$/, '') === value.replace(/=+$/, '')) return b64;
  } catch { /* segue */ }
  return crypto.createHash('sha256').update(`${label}:${value}`).digest();
}

function keyFor(kid) {
  if (kid === 'k') return keyFromString(process.env.EMAIL_SECRET_KEY, 'consart-email-secret');
  if (kid === 'j') return keyFromString(process.env.JWT_SECRET, 'consart-email-secret-from-jwt');
  return null;
}

/** kid da chave usada para gravar agora */
export function currentKeyId() {
  if (keyFor('k')) return 'k';
  if (keyFor('j')) return 'j';
  return null;
}

export function isEncrypted(value) {
  return typeof value === 'string' && value.startsWith(PREFIX);
}

export function encryptedKeyId(value) {
  return isEncrypted(value) ? value.slice(PREFIX.length).split(':')[0] : null;
}

export function encryptSecret(plain) {
  if (plain === null || plain === undefined || plain === '') return plain;
  const text = String(plain);
  if (isEncrypted(text)) return text;

  const kid = currentKeyId();
  if (!kid) throw new Error('Chave de criptografia ausente (defina EMAIL_SECRET_KEY ou JWT_SECRET).');

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, keyFor(kid), iv);
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${kid}:${iv.toString('base64')}:${tag.toString('base64')}:${data.toString('base64')}`;
}

export function decryptSecret(value) {
  if (!isEncrypted(value)) return value; // legado em texto puro
  const [kid, ivB64, tagB64, dataB64] = value.slice(PREFIX.length).split(':');
  const key = keyFor(kid);
  if (!key) throw new Error(`Chave de criptografia "${kid}" indisponível para abrir a senha.`);

  const decipher = crypto.createDecipheriv(ALGO, key, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

/** true quando o valor precisa ser (re)gravado: texto puro ou chave antiga */
export function needsReencrypt(value) {
  if (value === null || value === undefined || value === '') return false;
  if (!isEncrypted(value)) return true;
  const current = currentKeyId();
  return Boolean(current) && encryptedKeyId(value) !== current && Boolean(keyFor(encryptedKeyId(value)));
}
