// ╔══════════════════════════════════════════════════════════════════════╗
// ║ importedItems.repository.js — CONSART ERP | NF-es importadas         ║
// ║ Itens das NF-es do sistema anterior (source_type IMPORTED), lidos    ║
// ║ do XML guardado em "invoicesIssuedImportedXml", para o Relatório de  ║
// ║ Vendas mostrar produtos, quantidades, custo e lucro dessas notas.    ║
// ║ Produto: código do XML (cProd) → products.product_code; se não       ║
// ║ achar, código de barras (cEAN/cProd) → productsBarCode/products.     ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';

export const TB_IMPORTED_ITEMS = 'public."invoicesIssuedImportedItems"';
const TB_INVOICES = 'public."invoicesIssued"';
const TB_IMPORTED_XML = 'public."invoicesIssuedImportedXml"';

let tableReady = null;

export function ensureImportedItemsTable() {
  tableReady ??= pool
    .query(`
      CREATE TABLE IF NOT EXISTS ${TB_IMPORTED_ITEMS} (
        imported_item_id BIGSERIAL PRIMARY KEY,
        invoice_id       BIGINT        NOT NULL,
        item_number      INTEGER       NOT NULL,
        xml_product_code TEXT,
        barcode          TEXT,
        product_code     TEXT,
        description      TEXT,
        unit_code        TEXT,
        quantity         NUMERIC(15,4) NOT NULL DEFAULT 0,
        unit_price       NUMERIC(18,6) NOT NULL DEFAULT 0,
        total_value      NUMERIC(14,2) NOT NULL DEFAULT 0,
        discount_value   NUMERIC(14,2) NOT NULL DEFAULT 0,
        created_at       TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
        UNIQUE (invoice_id, item_number)
      );
      CREATE INDEX IF NOT EXISTS "invoicesIssuedImportedItems_invoice_idx"
        ON ${TB_IMPORTED_ITEMS} (invoice_id);
    `)
    .catch((err) => {
      tableReady = null;
      throw err;
    });
  return tableReady;
}

/**
 * Liga ao cadastro os itens ainda sem produto (product_code NULL).
 * Rodado de novo a cada sincronização: produto cadastrado depois passa a casar.
 */
export async function matchImportedItemsToProducts(invoiceId = null, db = pool) {
  const params = [];
  let scope = '';
  if (invoiceId != null) {
    params.push(invoiceId);
    scope = `AND it2.invoice_id = $${params.length}`;
  }

  const { rowCount } = await db.query(
    `
    UPDATE ${TB_IMPORTED_ITEMS} it
       SET product_code = m.product_code
      FROM (
        SELECT
          it2.imported_item_id,
          COALESCE(
            (SELECT p.product_code::text FROM public."products" p
              WHERE TRIM(p.product_code::text) = TRIM(it2.xml_product_code)
              LIMIT 1),
            (SELECT p.product_code::text FROM public."products" p
              WHERE it2.xml_product_code ~ '^[0-9]+$'
                AND TRIM(p.product_code::text) ~ '^[0-9]+$'
                AND regexp_replace(TRIM(p.product_code::text), '^0+', '')
                  = regexp_replace(TRIM(it2.xml_product_code), '^0+', '')
              ORDER BY p.product_code
              LIMIT 1),
            (SELECT pbc.product_code::text FROM public."productsBarCode" pbc
              WHERE TRIM(pbc.barcode::text) IN (it2.barcode, TRIM(it2.xml_product_code))
                AND COALESCE(pbc.is_active, TRUE) = TRUE
              ORDER BY COALESCE(pbc.standard, FALSE) DESC, pbc.product_code
              LIMIT 1),
            (SELECT p.product_code::text FROM public."products" p
              WHERE NULLIF(TRIM(p.barcode::text), '') IN (it2.barcode, TRIM(it2.xml_product_code))
              ORDER BY p.product_code
              LIMIT 1)
          ) AS product_code
        FROM ${TB_IMPORTED_ITEMS} it2
        WHERE it2.product_code IS NULL
          ${scope}
      ) m
     WHERE it.imported_item_id = m.imported_item_id
       AND m.product_code IS NOT NULL
    `,
    params,
  );
  return rowCount;
}

/** Substitui os itens de uma nota importada pelos itens lidos do XML. */
export async function replaceImportedItems(invoiceId, items = []) {
  const id = Number(invoiceId);
  if (!Number.isSafeInteger(id) || id <= 0) return 0;
  await ensureImportedItemsTable();

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`DELETE FROM ${TB_IMPORTED_ITEMS} WHERE invoice_id = $1`, [id]);
    for (const item of items) {
      await client.query(
        `INSERT INTO ${TB_IMPORTED_ITEMS}
           (invoice_id, item_number, xml_product_code, barcode, description,
            unit_code, quantity, unit_price, total_value, discount_value)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (invoice_id, item_number) DO NOTHING`,
        [
          id,
          item.itemNumber,
          item.code,
          item.barcode,
          item.description,
          item.unit,
          item.quantity || 0,
          item.unitPrice || 0,
          item.total || 0,
          item.discount || 0,
        ],
      );
    }
    await matchImportedItemsToProducts(id, client);
    await client.query('COMMIT');
    return items.length;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* mantém o erro original */ }
    throw err;
  } finally {
    client.release();
  }
}

let syncRunning = null;

/**
 * Lê os itens dos XMLs das notas importadas que ainda não têm itens
 * (notas importadas antes desta versão) e liga os itens sem produto.
 * Chamado pelo Relatório de Vendas; depois da primeira vez quase não faz nada.
 */
export function syncImportedItems() {
  syncRunning ??= (async () => {
    try {
      await ensureImportedItemsTable();
      const hasXmlTable = await pool.query(`SELECT to_regclass('public."invoicesIssuedImportedXml"') AS t`);
      let created = 0;
      if (hasXmlTable.rows[0]?.t) {
        const { rows } = await pool.query(`
          SELECT ii.invoice_id, x.xml
            FROM ${TB_INVOICES} ii
            JOIN ${TB_IMPORTED_XML} x ON x.nfe_key = ii.nfe_key
           WHERE UPPER(COALESCE(ii.source_type, '')) = 'IMPORTED'
             AND NOT EXISTS (
               SELECT 1 FROM ${TB_IMPORTED_ITEMS} it WHERE it.invoice_id = ii.invoice_id
             )
        `);
        if (rows.length) {
          const { parseNfeItems } = await import('./importLegacy.repository.js');
          for (const row of rows) {
            try {
              await replaceImportedItems(row.invoice_id, await parseNfeItems(row.xml));
              created += 1;
            } catch (err) {
              console.error('[IMPORTED ITEMS][SYNC]', { invoiceId: row.invoice_id, error: err?.message || err });
            }
          }
        }
      }
      const matched = await matchImportedItemsToProducts();
      return { invoices: created, matched };
    } finally {
      syncRunning = null;
    }
  })();
  return syncRunning;
}

export default {
  ensureImportedItemsTable,
  replaceImportedItems,
  matchImportedItemsToProducts,
  syncImportedItems,
};
