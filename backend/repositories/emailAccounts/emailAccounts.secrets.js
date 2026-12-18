// ╔════════════════════════════════════════════════════════════════════╗
// ║ emailAccounts.secrets.js — senhas SMTP/IMAP criptografadas         ║
// ║ - grava sempre criptografado (services/security/secretCrypto.js)   ║
// ║ - abre só no backend (envio/leitura); nunca devolve ao front       ║
// ║ - migra no boot as senhas antigas em texto puro                    ║
// ╚════════════════════════════════════════════════════════════════════╝

import { EMAIL_ACCOUNTS_TABLE } from './emailAccounts.constants.js';
import { encryptSecret, decryptSecret, needsReencrypt } from '../../services/security/secretCrypto.js';

const SECRET_FIELDS = ['smtp_pass', 'imap_pass'];

export function encryptAccountSecrets(d) {
  const out = { ...d };
  for (const field of SECRET_FIELDS) {
    if (out[field]) out[field] = encryptSecret(out[field]);
  }
  return out;
}

export function decryptAccountSecrets(row) {
  if (!row) return row;
  const out = { ...row };
  for (const field of SECRET_FIELDS) {
    if (out[field]) out[field] = decryptSecret(out[field]);
  }
  return out;
}

/** remove as senhas (para respostas da API) e indica se existem */
export function stripAccountSecrets(row) {
  if (!row) return row;
  const out = { ...row };
  for (const field of SECRET_FIELDS) {
    out[`has_${field}`] = Boolean(out[field]);
    delete out[field];
  }
  return out;
}

/** Boot: criptografa senhas em texto puro (ou gravadas com chave antiga) */
export async function migrateEmailAccountSecrets(pgPool) {
  const { rows } = await pgPool.query(`SELECT id, smtp_pass, imap_pass FROM ${EMAIL_ACCOUNTS_TABLE}`);
  let updated = 0;
  for (const row of rows) {
    const next = {};
    for (const field of SECRET_FIELDS) {
      if (needsReencrypt(row[field])) next[field] = encryptSecret(decryptSecret(row[field]));
    }
    if (!Object.keys(next).length) continue;
    await pgPool.query(
      `UPDATE ${EMAIL_ACCOUNTS_TABLE}
          SET smtp_pass = COALESCE($2, smtp_pass),
              imap_pass = COALESCE($3, imap_pass)
        WHERE id = $1`,
      [row.id, next.smtp_pass ?? null, next.imap_pass ?? null],
    );
    updated += 1;
  }
  return { total: rows.length, updated };
}
