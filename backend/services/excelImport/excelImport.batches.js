// ╔══════════════════════════════════════════════════════════════════════╗
// ║ services/excelImport/excelImport.batches.js                         ║
// ║ Lote de cada importação (quem, quando, arquivo, quantos) e os       ║
// ║ registros CRIADOS por ele, para "Desfazer importação".              ║
// ║ Tabelas: public."excelImportBatches" e "excelImportBatchItems".     ║
// ║ Desfazer apaga só o que o lote criou e que ainda não foi usado      ║
// ║ (o que dá erro de vínculo fica e é contado). Atualizações não       ║
// ║ voltam.                                                             ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';

const TB = 'public."excelImportBatches"';
const TBI = 'public."excelImportBatchItems"';

let ensured = null;

export function ensureExcelImportBatchTables() {
  if (!ensured) {
    ensured = (async () => {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS ${TB} (
          batch_id     SERIAL PRIMARY KEY,
          import_type  VARCHAR(40) NOT NULL,
          file_name    VARCHAR(255),
          user_id      INTEGER,
          user_name    VARCHAR(150),
          created      INTEGER NOT NULL DEFAULT 0,
          updated      INTEGER NOT NULL DEFAULT 0,
          skipped      INTEGER NOT NULL DEFAULT 0,
          errors       INTEGER NOT NULL DEFAULT 0,
          status       VARCHAR(20) NOT NULL DEFAULT 'RUNNING',
          undone_at    TIMESTAMP,
          undo_result  JSONB,
          created_at   TIMESTAMP NOT NULL DEFAULT NOW(),
          finished_at  TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_eib_type ON ${TB}(import_type, created_at DESC);
        CREATE TABLE IF NOT EXISTS ${TBI} (
          item_id      BIGSERIAL PRIMARY KEY,
          batch_id     INTEGER NOT NULL REFERENCES ${TB}(batch_id) ON DELETE CASCADE,
          entity       VARCHAR(60) NOT NULL,
          entity_key   VARCHAR(80) NOT NULL,
          label        VARCHAR(255),
          created_at   TIMESTAMP NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_eibi_batch ON ${TBI}(batch_id);
      `);
    })().catch((e) => { ensured = null; throw e; });
  }
  return ensured;
}

export async function startBatch({ type, fileName, user }) {
  await ensureExcelImportBatchTables();
  const { rows } = await pool.query(
    `INSERT INTO ${TB} (import_type, file_name, user_id, user_name)
     VALUES ($1, $2, $3, $4) RETURNING batch_id`,
    [type, String(fileName || '').slice(0, 255) || null,
      Number.isInteger(Number(user?.id)) ? Number(user.id) : null,
      user?.name ? String(user.name).slice(0, 150) : null],
  );
  return rows[0].batch_id;
}

/** Registra um registro criado pelo lote (para desfazer). */
export async function addCreated(batchId, entity, key, label = null) {
  if (!batchId) return;
  await pool.query(
    `INSERT INTO ${TBI} (batch_id, entity, entity_key, label) VALUES ($1, $2, $3, $4)`,
    [batchId, entity, String(key), label ? String(label).slice(0, 255) : null],
  );
}

export async function finishBatch(batchId, result) {
  if (!batchId) return;
  await pool.query(
    `UPDATE ${TB}
        SET created = $2, updated = $3, skipped = $4, errors = $5,
            status = 'DONE', finished_at = NOW()
      WHERE batch_id = $1`,
    [batchId, result.created || 0, result.updated || 0, result.skipped || 0, result.errors || 0],
  );
}

export async function listBatches({ type = null, limit = 100 } = {}) {
  await ensureExcelImportBatchTables();
  const params = [];
  let where = '';
  if (type) { params.push(type); where = `WHERE import_type = $1`; }
  params.push(Math.min(Math.max(Number(limit) || 100, 1), 500));
  const { rows } = await pool.query(
    `SELECT b.*, (SELECT COUNT(*)::int FROM ${TBI} i WHERE i.batch_id = b.batch_id) AS created_items
       FROM ${TB} b ${where}
      ORDER BY b.created_at DESC
      LIMIT $${params.length}`,
    params,
  );
  return rows;
}

export async function getBatch(batchId) {
  await ensureExcelImportBatchTables();
  const { rows } = await pool.query(`SELECT * FROM ${TB} WHERE batch_id = $1`, [batchId]);
  return rows[0] || null;
}

/**
 * Desfaz um lote: chama removers[entity](client, key) para cada item criado,
 * do último para o primeiro, cada um num SAVEPOINT (o que falhar fica).
 */
export async function undoBatch(batchId, removers = {}) {
  const batch = await getBatch(batchId);
  if (!batch) {
    const e = new Error('Importação não encontrada.');
    e.status = 404;
    throw e;
  }
  if (batch.status === 'UNDONE') {
    const e = new Error('Esta importação já foi desfeita.');
    e.status = 409;
    throw e;
  }

  const { rows: items } = await pool.query(
    `SELECT * FROM ${TBI} WHERE batch_id = $1 ORDER BY item_id DESC`,
    [batchId],
  );

  const prev = batch.undo_result || {};
  const result = { removed: 0, kept: 0, kept_items: [] };
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const it of items) {
      const fn = removers[it.entity];
      if (!fn) { result.kept += 1; continue; }
      await client.query('SAVEPOINT undo_item');
      try {
        await fn(client, it.entity_key);
        await client.query('RELEASE SAVEPOINT undo_item');
        await client.query(`DELETE FROM ${TBI} WHERE item_id = $1`, [it.item_id]);
        result.removed += 1;
      } catch (e) {
        await client.query('ROLLBACK TO SAVEPOINT undo_item');
        result.kept += 1;
        if (result.kept_items.length < 20) {
          result.kept_items.push({
            label: it.label || it.entity_key,
            error: e?.code === '23503' ? 'já usado em outro lançamento' : (e?.message || 'erro'),
          });
        }
      }
    }
    await client.query(
      `UPDATE ${TB} SET status = $2, undone_at = NOW(), undo_result = $3 WHERE batch_id = $1`,
      [batchId, result.kept ? 'PARTIAL_UNDO' : 'UNDONE',
        JSON.stringify({ ...result, removed_total: (Number(prev.removed_total ?? prev.removed) || 0) + result.removed })],
    );
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
  return result;
}
