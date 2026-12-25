// ╔══════════════════════════════════════════════════════════════════════╗
// ║ productSearchVariants.js — grades e unidades dos produtos da busca  ║
// ║ Usado por GET /api/products/search?variants=1 (sugestões do         ║
// ║ orçamento: cada linha mostra Grade e U.M).                          ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../config/db.js';
import { TB_PRODUCTS_BAR_CODE as PRODUCTS_BAR_CODE_TABLE } from '../repositories/productsBarCode/productsBarCode.constants.js';

/**
 * product_code → { units: [{unit, fator, standard, barcode}], grades: [{product_grade_id, grade}] }
 */
export async function getVariantsByProductCodes(codes = []) {
  const list = Array.from(new Set(
    (Array.isArray(codes) ? codes : []).map((c) => String(c || '').trim()).filter(Boolean),
  ));
  if (!list.length) return {};

  const out = Object.fromEntries(list.map((c) => [c, { units: [], grades: [] }]));

  const unitsQ = pool.query(
    `SELECT b.product_code,
            UPPER(COALESCE(NULLIF(TRIM(b.unit), ''), 'UN')) AS unit,
            COALESCE(b.fator, 1)::float AS fator,
            COALESCE(b.standard, FALSE) AS standard,
            NULLIF(TRIM(b.barcode), '') AS barcode
       FROM ${PRODUCTS_BAR_CODE_TABLE} b
      WHERE b.product_code = ANY($1::text[])
        AND b.is_active IS TRUE
      ORDER BY b.product_code, b.standard DESC NULLS LAST, b.fator ASC NULLS LAST, b.unit ASC`,
    [list],
  ).catch(() => ({ rows: [] }));

  const gradesQ = pool.query(
    `SELECT p.product_code, pg.product_grade_id, pg.grade_id, g.grade
       FROM public."productsGrades" pg
       JOIN public."grades" g ON g.grade_id = pg.grade_id
       JOIN public.products p
         ON (TRIM(p.product_code) = TRIM(pg.product_id) OR TRIM(p.product_id::text) = TRIM(pg.product_id))
      WHERE p.product_code = ANY($1::text[])
        AND COALESCE(pg.is_active, TRUE) = TRUE
      ORDER BY p.product_code, g.grade ASC NULLS LAST, pg.product_grade_id ASC`,
    [list],
  ).catch(() => ({ rows: [] }));

  const [units, grades] = await Promise.all([unitsQ, gradesQ]);

  for (const r of units.rows) {
    const bucket = out[String(r.product_code)];
    if (!bucket) continue;
    const key = `${r.unit}|${r.fator}`;
    if (bucket.units.some((u) => `${u.unit}|${u.fator}` === key)) continue;
    bucket.units.push({ unit: r.unit, fator: Number(r.fator) || 1, standard: !!r.standard, barcode: r.barcode || null });
  }
  for (const r of grades.rows) {
    const bucket = out[String(r.product_code)];
    if (!bucket) continue;
    if (bucket.grades.some((g) => String(g.product_grade_id) === String(r.product_grade_id))) continue;
    bucket.grades.push({ product_grade_id: r.product_grade_id, grade_id: r.grade_id, grade: r.grade });
  }
  return out;
}
