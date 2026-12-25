// ╔══════════════════════════════════════════════════════════════════════╗
// ║ productsStockLocationsQuery.repository.js — consultas do saldo por   ║
// ║ localização (tela Estoque por Localização + aba Localização do       ║
// ║ produto). Só leitura.                                                ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';

const FROM_SQL = `
  FROM public."productsStockLocations" sl
  JOIN LATERAL (
    SELECT p.product_id, p.product_code, p.description, p.product_location_id
      FROM public."products" p
     WHERE p.product_stock_id = sl.product_stock_id
     ORDER BY p.product_id
     LIMIT 1
  ) p ON TRUE
  LEFT JOIN public."productsStockLots" l ON l.lot_id = sl.lot_id
  LEFT JOIN public."productsGrades" pg ON pg.product_grade_id = sl.product_grade_id
  LEFT JOIN public."grades" g ON g.grade_id = pg.grade_id
  LEFT JOIN public."productsLocations" pl ON pl.id = sl.product_location_id
  LEFT JOIN public."locationLocals" ll ON ll.id = pl.store_id
`;

const LOCATION_LABEL_SQL = `
  CASE WHEN pl.id IS NULL THEN 'SEM LOCAL' ELSE
    NULLIF(CONCAT_WS(' / ',
      NULLIF(btrim(ll.name), ''),
      'Corredor ' || NULLIF(btrim(pl.corredor), ''),
      'Prat. ' || NULLIF(btrim(pl.prateleira), ''),
      'Band. ' || NULLIF(btrim(pl.bandeja), ''),
      'Box ' || NULLIF(btrim(pl.box), '')
    ), '')
  END
`;

const SELECT_SQL = `
  SELECT
    sl.stock_location_id,
    sl.product_stock_id,
    sl.product_grade_id,
    sl.lot_id,
    sl.product_location_id,
    sl.qty_on_hand,
    sl.updated_at,
    p.product_id,
    p.product_code,
    p.description AS product_description,
    COALESCE(g.grade, g.description) AS grade_name,
    l.lot_code,
    l.expires_at,
    pl.store_id,
    ll.name AS local_name,
    pl.corredor,
    pl.prateleira,
    pl.bandeja,
    pl.box,
    COALESCE(pl.is_active, true) AS location_active,
    COALESCE(${LOCATION_LABEL_SQL}, 'Localização #' || pl.id) AS location_label,
    (pl.id IS NOT NULL AND pl.id = p.product_location_id) AS is_primary,
    CASE WHEN pl.id IS NULL THEN 'none'
         WHEN pl.id = p.product_location_id THEN 'primary'
         ELSE 'other' END AS location_kind
`;

const ORDER_SQL = {
  product: 'p.description',
  code: 'p.product_code',
  grade: 'grade_name',
  lot: 'l.lot_code',
  expires: 'l.expires_at',
  location: 'location_label',
  kind: 'location_kind',
  qty: 'sl.qty_on_hand',
};

function buildWhere({ q = '', storeId = '', corredor = '', kind = '' } = {}) {
  const where = ['sl.qty_on_hand > 0'];
  const params = [];

  const term = String(q || '').trim();
  if (term) {
    params.push(`%${term}%`);
    const i = params.length;
    where.push(`(
      p.product_code ILIKE $${i} OR p.description ILIKE $${i} OR l.lot_code ILIKE $${i}
      OR ll.name ILIKE $${i} OR pl.corredor ILIKE $${i} OR pl.prateleira ILIKE $${i}
      OR pl.bandeja ILIKE $${i} OR pl.box ILIKE $${i}
      -- código de barras: products.barcode ou qualquer unidade (productsBarCode)
      -- de qualquer produto do mesmo estoque (EXISTS: não duplica a linha)
      OR EXISTS (
        SELECT 1 FROM public."products" pq
         WHERE pq.product_stock_id = sl.product_stock_id
           AND (pq.barcode ILIKE $${i}
             OR EXISTS (SELECT 1 FROM public."productsBarCode" pbq
                         WHERE pbq.product_code = pq.product_code
                           AND pbq.barcode ILIKE $${i}))
      )
    )`);
  }

  const store = String(storeId ?? '').trim();
  if (store === 'none') {
    where.push('pl.id IS NULL');
  } else if (store && Number.isFinite(Number(store))) {
    params.push(Number(store));
    where.push(`pl.store_id = $${params.length}`);
  }

  const corr = String(corredor || '').trim();
  if (corr) {
    params.push(corr.toUpperCase());
    where.push(`upper(btrim(pl.corredor)) = $${params.length}`);
  }

  const k = String(kind || '').trim();
  if (k === 'primary') where.push('pl.id IS NOT NULL AND pl.id = p.product_location_id');
  else if (k === 'other') where.push('pl.id IS NOT NULL AND pl.id IS DISTINCT FROM p.product_location_id');
  else if (k === 'none') where.push('pl.id IS NULL');

  return { whereSql: `WHERE ${where.join(' AND ')}`, params };
}

export async function listStockLocations({
  q = '', storeId = '', corredor = '', kind = '',
  orderBy = 'product', orderDir = 'asc', limit = 50, offset = 0, all = false,
} = {}) {
  const { whereSql, params } = buildWhere({ q, storeId, corredor, kind });
  const col = ORDER_SQL[orderBy] || ORDER_SQL.product;
  const dir = String(orderDir).toLowerCase() === 'desc' ? 'DESC' : 'ASC';
  const order = `${col} ${dir} NULLS LAST, p.product_code, (pl.id = p.product_location_id) DESC NULLS LAST, l.expires_at NULLS LAST, sl.stock_location_id`;

  const lim = Math.max(1, Math.min(500, Number(limit) || 50));
  const off = Math.max(0, Number(offset) || 0);
  const paging = all ? '' : `LIMIT ${lim} OFFSET ${off}`;

  const [rowsRs, totRs] = await Promise.all([
    pool.query(`${SELECT_SQL} ${FROM_SQL} ${whereSql} ORDER BY ${order} ${paging}`, params),
    pool.query(
      `SELECT COUNT(*)::int AS total, COALESCE(SUM(sl.qty_on_hand), 0)::numeric AS qty,
              COUNT(DISTINCT sl.product_stock_id)::int AS products,
              COUNT(DISTINCT sl.product_location_id)::int AS locations,
              COUNT(*) FILTER (WHERE pl.id IS NULL)::int AS without_location
         ${FROM_SQL} ${whereSql}`,
      params,
    ),
  ]);

  const t = totRs.rows[0] || {};
  return {
    rows: rowsRs.rows,
    total: Number(t.total || 0),
    totals: {
      qty: Number(t.qty || 0),
      products: Number(t.products || 0),
      locations: Number(t.locations || 0),
      withoutLocation: Number(t.without_location || 0),
    },
  };
}

/** Lotes (ou produtos sem lote) cuja soma dos locais ≠ saldo. */
export async function countMismatches(productStockId = null) {
  const params = [];
  let lotFilter = '';
  let stockFilter = '';
  if (productStockId != null) {
    params.push(Number(productStockId));
    lotFilter = 'AND l.product_stock_id = $1';
    stockFilter = 'AND ps.product_stock_id = $1';
  }
  const { rows } = await pool.query(
    `SELECT
       (SELECT COUNT(*)::int
          FROM public."productsStockLots" l
          LEFT JOIN (SELECT lot_id, SUM(qty_on_hand) AS qty FROM public."productsStockLocations"
                      WHERE lot_id IS NOT NULL GROUP BY lot_id) s ON s.lot_id = l.lot_id
         WHERE CASE WHEN COALESCE(l.is_active, true) AND l.deleted_at IS NULL
                    THEN GREATEST(COALESCE(l.qty_on_hand, 0), 0) ELSE 0 END <> COALESCE(s.qty, 0)
           ${lotFilter})
       +
       (SELECT COUNT(*)::int
          FROM public."productsStock" ps
          LEFT JOIN (SELECT product_stock_id, SUM(qty_on_hand) AS qty FROM public."productsStockLocations"
                      WHERE lot_id IS NULL GROUP BY product_stock_id) s ON s.product_stock_id = ps.product_stock_id
         WHERE NOT EXISTS (SELECT 1 FROM public."productsStockLots" x WHERE x.product_stock_id = ps.product_stock_id)
           AND GREATEST(COALESCE(ps.stock_qty, 0), 0) <> COALESCE(s.qty, 0)
           ${stockFilter}) AS mismatches`,
    params,
  );
  return Number(rows[0]?.mismatches || 0);
}

export async function listFilterOptions() {
  const [locals, corridors] = await Promise.all([
    pool.query(
      `SELECT DISTINCT ll.id, ll.name
         FROM public."productsStockLocations" sl
         JOIN public."productsLocations" pl ON pl.id = sl.product_location_id
         JOIN public."locationLocals" ll ON ll.id = pl.store_id
        WHERE sl.qty_on_hand > 0
        ORDER BY ll.name`,
    ),
    pool.query(
      `SELECT DISTINCT upper(btrim(pl.corredor)) AS corredor
         FROM public."productsStockLocations" sl
         JOIN public."productsLocations" pl ON pl.id = sl.product_location_id
        WHERE sl.qty_on_hand > 0 AND NULLIF(btrim(pl.corredor), '') IS NOT NULL
        ORDER BY 1`,
    ),
  ]);
  return { locals: locals.rows, corridors: corridors.rows.map((r) => r.corredor) };
}

/** Saldo de um produto por local, na ordem de saída (principal → outros → sem local; FEFO). */
export async function getProductStockLocations(productCode) {
  const code = String(productCode || '').trim();
  const prod = await pool.query(
    `SELECT p.product_id, p.product_code, p.description, p.product_stock_id
       FROM public."products" p WHERE p.product_code = $1 ORDER BY p.product_id LIMIT 1`,
    [code],
  );
  const product = prod.rows[0];
  if (!product) return null;
  if (!product.product_stock_id) {
    return { product, rows: [], totals: { qty: 0, locations: 0, lots: 0 }, mismatches: 0 };
  }

  const { rows } = await pool.query(
    `${SELECT_SQL} ${FROM_SQL}
      WHERE sl.product_stock_id = $1 AND sl.qty_on_hand > 0
      ORDER BY (pl.id IS NOT NULL AND pl.id = p.product_location_id) DESC,
               (pl.id IS NULL) ASC,
               pl.id NULLS LAST,
               l.expires_at NULLS LAST, l.lot_code, sl.stock_location_id`,
    [product.product_stock_id],
  );
  const qty = rows.reduce((s, r) => s + Number(r.qty_on_hand || 0), 0);
  return {
    product,
    rows: rows.map((r, i) => ({ ...r, exit_order: i + 1, share: qty > 0 ? Number(r.qty_on_hand) / qty : 0 })),
    totals: {
      qty,
      locations: new Set(rows.map((r) => r.product_location_id ?? 'none')).size,
      lots: new Set(rows.filter((r) => r.lot_id != null).map((r) => r.lot_id)).size,
    },
    mismatches: await countMismatches(product.product_stock_id),
  };
}
