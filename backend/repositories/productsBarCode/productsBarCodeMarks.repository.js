// ╔══════════════════════════════════════════════════════════════════════╗
// ║ productsBarCodeMarks.repository.js — marcas únicas por produto       ║
// ║ standard (Saída / unidade padrão) e inbound_standard (Entrada NF-e): ║
// ║ marcar uma unidade desmarca as outras do mesmo product_code.         ║
// ║ ensureProductsBarCodeMarks: coluna inbound_standard (boot)           ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import { TB_PRODUCTS_BAR_CODE, PK_PRODUCTS_BAR_CODE } from './productsBarCode.constants.js';

const MARKS = ['standard', 'inbound_standard'];

export async function clearOtherMarks(db, row, data = {}) {
  if (!row?.product_code || !row?.[PK_PRODUCTS_BAR_CODE]) return;
  for (const mark of MARKS) {
    if (data[mark] !== true) continue;
    await db.query(
      `UPDATE ${TB_PRODUCTS_BAR_CODE}
          SET ${mark} = FALSE, updated_at = NOW()
        WHERE product_code = $1
          AND ${PK_PRODUCTS_BAR_CODE} <> $2
          AND ${mark} IS TRUE`,
      [row.product_code, row[PK_PRODUCTS_BAR_CODE]]
    );
  }
}

export async function ensureProductsBarCodeMarks() {
  await pool.query(
    `ALTER TABLE ${TB_PRODUCTS_BAR_CODE} ADD COLUMN IF NOT EXISTS inbound_standard BOOLEAN DEFAULT FALSE`
  );
}
