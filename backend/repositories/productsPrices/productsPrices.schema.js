// ╔══════════════════════════════════════════════════════════════════════╗
// ║ productsPrices.schema.js — Garante colunas largas o suficiente     ║
// ║ CONSART ERP | Node.js ESM                                         ║
// ╚══════════════════════════════════════════════════════════════════════╝
//
// markup_percent foi criada como NUMERIC(5,2): aceita no máximo 999,99%.
// Markup de 1.070% (custo 1,00 → venda 11,70) dava "numeric field overflow"
// e a tela mostrava "Falha ao salvar preços: Not Found".
// Aqui alargamos para NUMERIC(10,2) uma única vez por processo (não apaga nada).

import pool from '../../config/db.js';

const WIDE_PRECISION = 10;
const COLUMNS = ['markup_percent', 'gross_profit_pct', 'sale_price'];

let ensured = null;

async function widen() {
  const { rows } = await pool.query(
    `
    SELECT column_name, numeric_precision, numeric_scale
      FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'productsPrices'
       AND column_name = ANY($1::text[])
       AND data_type = 'numeric'
    `,
    [COLUMNS],
  );

  for (const col of rows) {
    const precision = Number(col.numeric_precision);
    if (!Number.isFinite(precision) || precision >= WIDE_PRECISION) continue;

    const scale = Number.isFinite(Number(col.numeric_scale)) ? Number(col.numeric_scale) : 2;
    await pool.query(
      `ALTER TABLE public."productsPrices" ALTER COLUMN "${col.column_name}" TYPE NUMERIC(${WIDE_PRECISION},${scale})`,
    );
    console.info(`[productsPrices.schema] ${col.column_name}: NUMERIC(${precision},${scale}) → NUMERIC(${WIDE_PRECISION},${scale})`);
  }
}

/** Roda uma vez; se falhar (ex.: view dependente), registra e tenta de novo na próxima chamada. */
export async function ensureProductsPricesColumns() {
  if (!ensured) {
    ensured = widen().catch((err) => {
      console.error('[productsPrices.schema] não foi possível alargar as colunas:', err?.message || err);
      ensured = null;
    });
  }
  return ensured;
}

export default { ensureProductsPricesColumns };
