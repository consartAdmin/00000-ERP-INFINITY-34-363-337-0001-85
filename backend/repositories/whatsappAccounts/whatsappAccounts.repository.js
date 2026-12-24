// ╔══════════════════════════════════════════════════════════════════════╗
// ║ whatsappAccounts.repository.js — contas de WhatsApp Business por     ║
// ║ CNPJ (empresas clientes da Consart ERP).                             ║
// ║ Tabela: public."whatsappAccounts" (criada sob demanda)               ║
// ║ Docs: docs/modules/whatsapp/README.md                                ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import { encryptToken } from './whatsappAccounts.helpers.js';

const TB = 'public."whatsappAccounts"';

let ensured = null;

export function ensureTable() {
  if (!ensured) {
    ensured = pool.query(`
      CREATE TABLE IF NOT EXISTS ${TB} (
        id                  BIGSERIAL PRIMARY KEY,
        cnpj                VARCHAR(14)  NOT NULL UNIQUE,
        company_name        VARCHAR(200) NOT NULL,
        customer_id         INTEGER,
        display_phone       VARCHAR(30),
        phone_number_id     VARCHAR(25),
        waba_id             VARCHAR(25),
        business_id         VARCHAR(25),
        access_token        TEXT,
        template_name       VARCHAR(100),
        template_language   VARCHAR(10),
        notes               TEXT,
        is_active           BOOLEAN      NOT NULL DEFAULT TRUE,
        last_check_at       TIMESTAMPTZ,
        last_check_ok       BOOLEAN,
        last_check_message  TEXT,
        created_by          INTEGER,
        updated_by          INTEGER,
        created_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
        updated_at          TIMESTAMPTZ  NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS "whatsappAccounts_phone_number_id_idx"
        ON ${TB} (phone_number_id);
    `).catch((error) => {
      ensured = null;
      throw error;
    });
  }
  return ensured;
}

export async function list({ q = '', active = null, limit = 200, offset = 0 } = {}) {
  await ensureTable();
  const params = [];
  const where = [];
  const term = String(q || '').trim();
  if (term) {
    params.push(`%${term}%`);
    const digits = term.replace(/\D/g, '');
    let clause = `company_name ILIKE $${params.length} OR display_phone ILIKE $${params.length}`;
    if (digits) {
      params.push(`%${digits}%`);
      clause += ` OR cnpj LIKE $${params.length}`
        + ` OR regexp_replace(COALESCE(display_phone, ''), '\\D', '', 'g') LIKE $${params.length}`;
    }
    where.push(`(${clause})`);
  }
  if (active === true || active === false) {
    params.push(active);
    where.push(`is_active = $${params.length}`);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const { rows: countRows } = await pool.query(`SELECT COUNT(*)::int AS total FROM ${TB} ${whereSql}`, params);
  params.push(Math.min(Math.max(Number(limit) || 200, 1), 500), Math.max(Number(offset) || 0, 0));
  const { rows } = await pool.query(
    `SELECT * FROM ${TB} ${whereSql}
      ORDER BY is_active DESC, company_name ASC
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return { rows, total: countRows[0]?.total || 0 };
}

export async function findById(id) {
  await ensureTable();
  const { rows } = await pool.query(`SELECT * FROM ${TB} WHERE id = $1`, [id]);
  return rows[0] || null;
}

export async function findByCnpj(cnpj) {
  await ensureTable();
  const { rows } = await pool.query(`SELECT * FROM ${TB} WHERE cnpj = $1`, [cnpj]);
  return rows[0] || null;
}

const WRITABLE = [
  'cnpj', 'company_name', 'customer_id', 'display_phone', 'phone_number_id', 'waba_id',
  'business_id', 'access_token', 'template_name', 'template_language', 'notes', 'is_active',
];

function toDbValues(data) {
  const out = {};
  for (const k of WRITABLE) {
    if (!Object.prototype.hasOwnProperty.call(data, k)) continue;
    out[k] = k === 'access_token' ? encryptToken(data[k]) : data[k];
  }
  return out;
}

export async function create(data, userId = null) {
  await ensureTable();
  const values = toDbValues(data);
  const cols = Object.keys(values);
  const params = cols.map((k) => values[k]);
  params.push(userId, userId);
  const { rows } = await pool.query(
    `INSERT INTO ${TB} (${cols.join(', ')}, created_by, updated_by)
     VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}, $${cols.length + 1}, $${cols.length + 2})
     RETURNING *`,
    params,
  );
  return rows[0];
}

export async function update(id, data, userId = null) {
  await ensureTable();
  const values = toDbValues(data);
  const cols = Object.keys(values);
  if (!cols.length) return findById(id);
  const params = cols.map((k) => values[k]);
  params.push(userId, id);
  const { rows } = await pool.query(
    `UPDATE ${TB}
        SET ${cols.map((k, i) => `${k} = $${i + 1}`).join(', ')},
            updated_by = $${cols.length + 1}, updated_at = now()
      WHERE id = $${cols.length + 2}
      RETURNING *`,
    params,
  );
  return rows[0] || null;
}

/** Cria ou atualiza pelo CNPJ (usado no fim do Embedded Signup). */
export async function upsertByCnpj(data, userId = null) {
  const current = await findByCnpj(data.cnpj);
  if (current) return update(current.id, data, userId);
  return create(data, userId);
}

export async function remove(id) {
  await ensureTable();
  const { rowCount } = await pool.query(`DELETE FROM ${TB} WHERE id = $1`, [id]);
  return rowCount > 0;
}

export async function saveCheck(id, ok, message) {
  await ensureTable();
  await pool.query(
    `UPDATE ${TB} SET last_check_at = now(), last_check_ok = $2, last_check_message = $3 WHERE id = $1`,
    [id, Boolean(ok), String(message || '').slice(0, 1000)],
  );
}

export default { ensureTable, list, findById, findByCnpj, create, update, upsertByCnpj, remove, saveCheck };
