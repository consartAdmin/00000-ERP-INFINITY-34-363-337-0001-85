// ╔════════════════════════════════════════════════════════════════════╗
// ║ mobilizedItemLocations.repository.js — Localização com saldo       ║
// ║ Tabela: public."mobilizedItemLocations"                            ║
// ║  Um item do Mobilizado pode ficar em várias localizações, cada uma ║
// ║  com a sua quantidade (saldo). O que não estiver em nenhuma        ║
// ║  localização aparece como "Sem local" (quantidade − soma).         ║
// ║  location_bin_id = id do mapa de localizações (/api/locations/map) ║
// ║  quando escolhida na busca; NULL quando digitada (ex.: "Sala 2").  ║
// ╚════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import { TB_I, TB_L } from './mobilized.constants.js';
import { asInt, asNumericStr, safeStr } from './mobilized.sanitizers.js';
import { q } from './mobilized.utils.js';

/* ──────────────────────────────────────────────────────────────
   Schema (cria na primeira chamada; não destrói nada existente)
────────────────────────────────────────────────────────────── */
let schemaReady = null;

export function ensureMobilizedLocationsSchema() {
  if (!schemaReady) {
    schemaReady = (async () => {
      await q(`
        CREATE TABLE IF NOT EXISTS ${TB_L} (
          mobilized_item_location_id SERIAL PRIMARY KEY,
          mobilized_item_id          INTEGER NOT NULL REFERENCES ${TB_I}(mobilized_item_id) ON DELETE CASCADE,
          location_bin_id            INTEGER NULL,
          location_label             VARCHAR(200) NOT NULL,
          quantity                   NUMERIC(15,4) NOT NULL DEFAULT 0 CHECK (quantity >= 0),
          notes                      VARCHAR(200) NULL,
          created_at                 TIMESTAMP DEFAULT NOW(),
          updated_at                 TIMESTAMP DEFAULT NOW()
        );
      `);
      await q(`
        CREATE INDEX IF NOT EXISTS "mobilizedItemLocations_item_idx"
          ON ${TB_L} (mobilized_item_id);
      `);
      await q(`
        CREATE UNIQUE INDEX IF NOT EXISTS "mobilizedItemLocations_item_label_uk"
          ON ${TB_L} (mobilized_item_id, LOWER(location_label));
      `);
    })().catch((err) => { schemaReady = null; throw err; });
  }
  return schemaReady;
}

/* ──────────────────────────────────────────────────────────────
   Leitura
────────────────────────────────────────────────────────────── */
/** { [mobilized_item_id]: [{ mobilized_item_location_id, location_bin_id, location_label, quantity, notes }] } */
export async function listLocationsByItemIds(itemIds = []) {
  const ids = [...new Set(itemIds.map(asInt).filter(Boolean))];
  if (!ids.length) return {};
  await ensureMobilizedLocationsSchema();
  const res = await q(`
    SELECT mobilized_item_location_id, mobilized_item_id, location_bin_id, location_label, quantity, notes
      FROM ${TB_L}
     WHERE mobilized_item_id = ANY($1::int[])
     ORDER BY mobilized_item_id, quantity DESC, LOWER(location_label)`, [ids]);
  const map = {};
  res.rows.forEach((row) => { (map[row.mobilized_item_id] ||= []).push(row); });
  return map;
}

/** Acrescenta `locations` (array) e `located_quantity` em cada item. */
export async function attachLocations(items = []) {
  if (!items.length) return items;
  const map = await listLocationsByItemIds(items.map((item) => item.mobilized_item_id));
  items.forEach((item) => {
    const list = map[item.mobilized_item_id] || [];
    item.locations = list;
    item.located_quantity = list.reduce((sum, row) => sum + Number(row.quantity || 0), 0);
  });
  return items;
}

/* ──────────────────────────────────────────────────────────────
   Gravação: substitui todas as localizações do item
────────────────────────────────────────────────────────────── */
function normalizeLocations(list) {
  if (!Array.isArray(list)) throw new Error('invalid locations');
  const seen = new Set();
  return list.map((entry) => {
    const label = safeStr(entry?.location_label, 200);
    if (!label) throw new Error('Localização sem nome: escolha ou digite a localização.');
    const key = label.toLowerCase();
    if (seen.has(key)) throw new Error(`Localização repetida: ${label}.`);
    seen.add(key);
    const qty = asNumericStr(entry?.quantity, { allowNull: false });
    if (qty === null || Number(qty) < 0) throw new Error(`Saldo inválido na localização ${label}.`);
    return {
      location_bin_id: asInt(entry?.location_bin_id) || null,
      location_label: label,
      quantity: qty,
      notes: safeStr(entry?.notes, 200) || null,
    };
  }).filter((entry) => Number(entry.quantity) > 0);
}

/** Confere antes de gravar o item: soma dos saldos não pode passar da quantidade. */
export function checkLocationsTotal(list, itemQuantity) {
  const rows = normalizeLocations(list);
  const total = rows.reduce((sum, row) => sum + Number(row.quantity), 0);
  const qty = Number(itemQuantity || 0);
  if (total - qty > 1e-9) {
    throw new Error(`Localização: a soma dos saldos (${total}) passa da quantidade do item (${qty}).`);
  }
  return rows;
}

export async function replaceItemLocations(mobilized_item_id, list) {
  const itemId = asInt(mobilized_item_id);
  if (!itemId) throw new Error('invalid mobilized_item_id');
  const rows = normalizeLocations(list);
  await ensureMobilizedLocationsSchema();

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const itemRes = await client.query(`SELECT quantity FROM ${TB_I} WHERE mobilized_item_id = $1 FOR UPDATE`, [itemId]);
    if (!itemRes.rowCount) throw new Error('invalid mobilized_item_id');
    const itemQty = Number(itemRes.rows[0].quantity || 0);
    const total = rows.reduce((sum, row) => sum + Number(row.quantity), 0);
    if (total - itemQty > 1e-9) {
      throw new Error(`Localização: a soma dos saldos (${total}) passa da quantidade do item (${itemQty}).`);
    }
    await client.query(`DELETE FROM ${TB_L} WHERE mobilized_item_id = $1`, [itemId]);
    for (const row of rows) {
      await client.query(`
        INSERT INTO ${TB_L} (mobilized_item_id, location_bin_id, location_label, quantity, notes, created_at, updated_at)
        VALUES ($1, $2, $3, $4, $5, NOW(), NOW())`,
      [itemId, row.location_bin_id, row.location_label, row.quantity, row.notes]);
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => { });
    throw err;
  } finally {
    client.release();
  }
  const map = await listLocationsByItemIds([itemId]);
  return map[itemId] || [];
}
