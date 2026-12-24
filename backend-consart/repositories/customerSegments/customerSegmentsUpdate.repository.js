// ╔════════════════════════════════════════════════════════════════════╗
// ║ customerSegmentsUpdate.repository.js — update() / remove()         ║
// ║ update não altera segment_code; remove é soft por padrão           ║
// ╚════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import { tbl, nowSql } from './customerSegments.constants.js';
import { erpTable } from '../../utils/erpCompanyContext.js';
import { normalizePayload } from './customerSegments.sanitizers.js';
import { ensureTable } from './customerSegmentsSchema.repository.js';
import { getById } from './customerSegmentsQuery.repository.js';

/* ──────────────────────────────────────────────────────────────
   update() — não altera segment_code
────────────────────────────────────────────────────────────── */
export async function update(id, input = {}) {
  await ensureTable();

  const data = normalizePayload(input);

  if (!Object.keys(data).length) {
    return getById(id);
  }

  const sets = [];
  const vals = [];

  Object.entries(data).forEach(([col, val]) => {
    vals.push(val);
    sets.push(`${col} = $${vals.length}`);
  });

  const sql = `
    UPDATE ${tbl()}
    SET ${sets.join(', ')}, updated_at = ${nowSql}
    WHERE segment_id = $${vals.length + 1}
    RETURNING *;
  `;

  const { rows } = await pool.query(sql, [...vals, Number(id)]);
  return rows[0] || null;
}

/* ──────────────────────────────────────────────────────────────
   countUsage() — clientes e subsegmentos que usam o segmento
   (tabelas da empresa da request: BH3 ou Consart)
────────────────────────────────────────────────────────────── */
async function countUsage(id) {
  const count = async (table) => {
    try {
      const { rows } = await pool.query(
        `SELECT COUNT(*)::int AS n FROM ${erpTable(table)} WHERE segment_id = $1;`,
        [Number(id)]
      );
      return rows?.[0]?.n || 0;
    } catch (err) {
      if (err?.code === '42P01') return 0; // tabela não existe neste banco
      throw err;
    }
  };
  return {
    customers: await count('public."customers"'),
    subSegments: await count('public."customerSubSegments"'),
  };
}

/* ──────────────────────────────────────────────────────────────
   remove()
────────────────────────────────────────────────────────────── */
export async function remove(id, { hard = false } = {}) {
  await ensureTable();

  if (hard) {
    // A FK de customers é ON DELETE SET NULL: sem essa checagem os clientes
    // perderiam o segmento em silêncio. Em uso → erro (controller devolve 409).
    const usage = await countUsage(id);
    if (usage.customers || usage.subSegments) {
      const parts = [];
      if (usage.customers) parts.push(`${usage.customers} cliente(s)`);
      if (usage.subSegments) parts.push(`${usage.subSegments} subsegmento(s)`);
      const err = new Error(`Segmento em uso por ${parts.join(' e ')}. Inative em vez de excluir.`);
      err.code = 'SEGMENT_IN_USE';
      throw err;
    }

    await pool.query(`DELETE FROM ${tbl()} WHERE segment_id = $1;`, [Number(id)]);
    return { ok: true, hard: true };
  }

  await pool.query(
    `
      UPDATE ${tbl()}
      SET is_active = FALSE, updated_at = ${nowSql}
      WHERE segment_id = $1;
    `,
    [Number(id)]
  );

  return { ok: true, hard: false };
}
