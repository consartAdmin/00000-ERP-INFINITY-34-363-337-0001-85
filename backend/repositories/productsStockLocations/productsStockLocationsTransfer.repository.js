// ╔══════════════════════════════════════════════════════════════════════╗
// ║ productsStockLocationsTransfer.repository.js — Transferir entre      ║
// ║ localizações (Fase 2). O saldo do lote/produto NÃO muda: só sai de   ║
// ║ uma linha de public."productsStockLocations" e entra em outra.       ║
// ║                                                                      ║
// ║ Destino: product_location_id do próprio produto, ou etiqueta LOC-    ║
// ║ (public."locationsBarCode") → endereço Local/Corredor/Prateleira/    ║
// ║ Bandeja/Posição → acha ou cria a linha de productsLocations do       ║
// ║ produto com esse endereço.                                           ║
// ║ Kardex: public."productMovements" movement_type 'TRANSFERENCIA'      ║
// ║ (estoque antes = depois), metadata com de/para.                      ║
// ║ Grava com SET LOCAL erp.stock_loc_manual = 'on' (gatilhos de         ║
// ║ sincronização não interferem).                                       ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';

const norm = (v) => String(v ?? '').trim();
const up = (v) => norm(v).toUpperCase();

function httpError(message, statusCode = 400, code = 'TRANSFER_INVALID') {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

/** Etiqueta LOC- → endereço (mesma leitura do coletor). */
export async function resolveLocationBarcode(barcode, client = pool) {
  const code = norm(barcode);
  if (!code) return null;
  const { rows } = await client.query(
    `SELECT lb.id, lb.barcode, lb.local_id,
            ll.name AS local, lc.name AS corredor, ls.name AS prateleira,
            lbin.name AS bandeja, lp.name AS position
       FROM public."locationsBarCode" lb
       LEFT JOIN public."locationLocals" ll ON ll.id = lb.local_id
       LEFT JOIN public."locationCorridors" lc ON lc.id = lb.corridor_id
       LEFT JOIN public."locationShelves" ls ON ls.id = lb.shelf_id
       LEFT JOIN public."locationBins" lbin ON lbin.id = lb.bin_id
       LEFT JOIN public."locationPositions" lp ON lp.id = lb.position_id
      WHERE upper(lb.barcode) = upper($1) AND COALESCE(lb.active, true) = true
      LIMIT 1`,
    [code],
  );
  const r = rows[0];
  if (!r) return null;
  return {
    location_barcode_id: r.id,
    barcode: r.barcode,
    store_id: r.local_id ?? null,
    local: r.local || '',
    corredor: r.corredor || '',
    prateleira: r.prateleira || '',
    bandeja: r.bandeja || '',
    box: r.position || '',
  };
}

const SAME_ADDRESS_SQL = `
  pl.product_code = $1
  AND upper(btrim(COALESCE(pl.corredor, '')))   = $2
  AND upper(btrim(COALESCE(pl.prateleira, ''))) = $3
  AND upper(btrim(COALESCE(pl.bandeja, '')))    = $4
  AND upper(btrim(COALESCE(pl.box, '')))        = $5
`;

/** Acha (ou cria, se create) a localização do produto com o endereço da etiqueta. */
export async function findProductLocationByAddress(client, productCode, addr, { create = false } = {}) {
  const params = [productCode, up(addr.corredor), up(addr.prateleira), up(addr.bandeja), up(addr.box)];
  const { rows } = await client.query(
    `SELECT pl.id, pl.store_id, COALESCE(pl.is_active, true) AS is_active
       FROM public."productsLocations" pl
      WHERE ${SAME_ADDRESS_SQL}
        AND (pl.store_id IS NULL OR $6::int IS NULL OR pl.store_id = $6::int)
      ORDER BY (pl.store_id IS NOT DISTINCT FROM $6::int) DESC, COALESCE(pl.is_active, true) DESC, pl.id
      LIMIT 1`,
    [...params, addr.store_id ?? null],
  );
  if (rows[0]) {
    const row = rows[0];
    if (!row.is_active || (row.store_id == null && addr.store_id != null)) {
      await client.query(
        `UPDATE public."productsLocations"
            SET is_active = true, store_id = COALESCE(store_id, $2), updated_at = now()
          WHERE id = $1`,
        [row.id, addr.store_id ?? null],
      );
    }
    return Number(row.id);
  }
  if (!create) return null;

  const observacao = [addr.local, addr.corredor, addr.prateleira, addr.bandeja, addr.box, addr.barcode]
    .map(norm).filter(Boolean).join(' / ');
  const ins = await client.query(
    `INSERT INTO public."productsLocations"
       (product_code, store_id, corredor, prateleira, bandeja, box, observacao, is_active, created_at, updated_at)
     VALUES ($1, $2, NULLIF($3, ''), NULLIF($4, ''), NULLIF($5, ''), NULLIF($6, ''), $7, true, now(), now())
     RETURNING id`,
    [productCode, addr.store_id ?? null, norm(addr.corredor), norm(addr.prateleira), norm(addr.bandeja), norm(addr.box), observacao || null],
  );
  return Number(ins.rows[0].id);
}

async function locationLabel(client, productLocationId) {
  if (!productLocationId) return 'SEM LOCAL';
  const { rows } = await client.query(
    `SELECT NULLIF(CONCAT_WS(' / ',
              NULLIF(btrim(ll.name), ''),
              'Corredor ' || NULLIF(btrim(pl.corredor), ''),
              'Prat. ' || NULLIF(btrim(pl.prateleira), ''),
              'Band. ' || NULLIF(btrim(pl.bandeja), ''),
              'Box ' || NULLIF(btrim(pl.box), '')), '') AS label
       FROM public."productsLocations" pl
       LEFT JOIN public."locationLocals" ll ON ll.id = pl.store_id
      WHERE pl.id = $1`,
    [productLocationId],
  );
  return rows[0]?.label || `Localização #${productLocationId}`;
}

/**
 * Saldo de um produto numa localização lida pela etiqueta (coletor, passo 2).
 * → { product, location, rows: [{ stock_location_id, lot_id, lot_code, expires_at, grade_name, qty_on_hand }] }
 */
export async function getProductBalanceAtBarcode(productCode, barcode) {
  const addr = await resolveLocationBarcode(barcode);
  if (!addr) throw httpError('Etiqueta de localização não encontrada.', 404, 'LOCATION_NOT_FOUND');
  const prod = await pool.query(
    `SELECT product_code, description, product_stock_id FROM public."products"
      WHERE product_code = $1 ORDER BY product_id LIMIT 1`,
    [norm(productCode)],
  );
  const product = prod.rows[0];
  if (!product) throw httpError('Produto não encontrado.', 404, 'PRODUCT_NOT_FOUND');

  const client = await pool.connect();
  let locId = null;
  try {
    locId = await findProductLocationByAddress(client, product.product_code, addr, { create: false });
  } finally {
    client.release();
  }
  if (!locId) return { product, location: addr, product_location_id: null, rows: [] };

  const { rows } = await pool.query(
    `SELECT sl.stock_location_id, sl.lot_id, sl.product_grade_id, sl.qty_on_hand,
            l.lot_code, l.expires_at, COALESCE(g.grade, g.description) AS grade_name
       FROM public."productsStockLocations" sl
       LEFT JOIN public."productsStockLots" l ON l.lot_id = sl.lot_id
       LEFT JOIN public."productsGrades" pg ON pg.product_grade_id = sl.product_grade_id
       LEFT JOIN public."grades" g ON g.grade_id = pg.grade_id
      WHERE sl.product_stock_id = $1 AND sl.product_location_id = $2 AND sl.qty_on_hand > 0
      ORDER BY l.expires_at NULLS LAST, l.lot_code, sl.stock_location_id`,
    [product.product_stock_id, locId],
  );
  return { product, location: addr, product_location_id: locId, rows };
}

/** Opções de destino de um produto: as localizações dele (com o saldo de cada). */
export async function listProductDestinations(productCode) {
  const { rows } = await pool.query(
    `SELECT pl.id AS product_location_id,
            NULLIF(CONCAT_WS(' / ',
              NULLIF(btrim(ll.name), ''),
              'Corredor ' || NULLIF(btrim(pl.corredor), ''),
              'Prat. ' || NULLIF(btrim(pl.prateleira), ''),
              'Band. ' || NULLIF(btrim(pl.bandeja), ''),
              'Box ' || NULLIF(btrim(pl.box), '')), '') AS label,
            (pl.id = p.product_location_id) AS is_primary,
            COALESCE((SELECT SUM(sl.qty_on_hand) FROM public."productsStockLocations" sl
                       WHERE sl.product_location_id = pl.id), 0) AS qty_on_hand
       FROM public."productsLocations" pl
       JOIN LATERAL (SELECT product_location_id FROM public."products"
                      WHERE product_code = pl.product_code ORDER BY product_id LIMIT 1) p ON TRUE
       LEFT JOIN public."locationLocals" ll ON ll.id = pl.store_id
      WHERE pl.product_code = $1 AND COALESCE(pl.is_active, true) = true
      ORDER BY (pl.id = p.product_location_id) DESC, pl.id`,
    [norm(productCode)],
  );
  return rows.map((r) => ({ ...r, label: r.label || `Localização #${r.product_location_id}` }));
}

/**
 * Transfere.
 * items: [{ stock_location_id, qty }]
 * to:    { product_location_id } | { location_barcode }  (mesmo destino p/ todos)
 *        ou por item: items[i].to_product_location_id / items[i].to_location_barcode
 */
export async function transferStockLocations({ items = [], to = {}, reason = '', userName = null, userId = null, origin = 'web' } = {}) {
  if (!Array.isArray(items) || !items.length) throw httpError('Nenhum item para transferir.');

  const client = await pool.connect();
  const done = [];
  const skipped = [];
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL erp.stock_loc_manual = 'on'");

    let sharedAddr = null;
    const sharedBarcode = norm(to.location_barcode);
    if (sharedBarcode) {
      sharedAddr = await resolveLocationBarcode(sharedBarcode, client);
      if (!sharedAddr) throw httpError(`Etiqueta ${sharedBarcode} não encontrada.`, 404, 'LOCATION_NOT_FOUND');
    }

    for (const [idx, item] of items.entries()) {
      const qty = Math.round(Number(item.qty) * 1000) / 1000;
      if (!Number.isFinite(qty) || qty <= 0) throw httpError(`Linha ${idx + 1}: quantidade inválida.`);

      const src = await client.query(
        `SELECT sl.*, p.product_code, p.description
           FROM public."productsStockLocations" sl
           JOIN LATERAL (SELECT product_code, description FROM public."products"
                          WHERE product_stock_id = sl.product_stock_id ORDER BY product_id LIMIT 1) p ON TRUE
          WHERE sl.stock_location_id = $1
          FOR UPDATE OF sl`,
        [Number(item.stock_location_id)],
      );
      const s = src.rows[0];
      if (!s) throw httpError(`Linha ${idx + 1}: saldo de origem não encontrado (atualize a tela).`, 404, 'SOURCE_NOT_FOUND');
      if (qty > Number(s.qty_on_hand) + 1e-9) {
        throw httpError(`${s.product_code}: só há ${Number(s.qty_on_hand)} na origem; não dá para transferir ${qty}.`, 409, 'INSUFFICIENT');
      }

      // destino
      let destId = null;
      const itemBarcode = norm(item.to_location_barcode);
      const destPl = item.to_product_location_id ?? to.product_location_id;
      if (itemBarcode || (sharedAddr && destPl == null)) {
        const addr = itemBarcode ? await resolveLocationBarcode(itemBarcode, client) : sharedAddr;
        if (!addr) throw httpError(`Etiqueta ${itemBarcode} não encontrada.`, 404, 'LOCATION_NOT_FOUND');
        destId = await findProductLocationByAddress(client, s.product_code, addr, { create: true });
      } else if (destPl != null && destPl !== '') {
        const chk = await client.query(
          `SELECT id FROM public."productsLocations" WHERE id = $1 AND product_code = $2`,
          [Number(destPl), s.product_code],
        );
        if (!chk.rowCount) throw httpError(`${s.product_code}: localização de destino não pertence ao produto.`);
        destId = Number(destPl);
      } else {
        throw httpError('Informe o destino (etiqueta LOC- ou localização do produto).');
      }
      if (Number(destId) === Number(s.product_location_id)) {
        // Em lote, o que já está no destino é só pulado.
        if (items.length > 1) { skipped.push({ product_code: s.product_code, reason: 'já está no destino' }); continue; }
        throw httpError(`${s.product_code}: origem e destino são o mesmo local.`);
      }

      // sai da origem
      await client.query(
        `UPDATE public."productsStockLocations" SET qty_on_hand = qty_on_hand - $2, updated_at = now()
          WHERE stock_location_id = $1`,
        [s.stock_location_id, qty],
      );
      await client.query(
        `DELETE FROM public."productsStockLocations" WHERE stock_location_id = $1 AND qty_on_hand = 0`,
        [s.stock_location_id],
      );
      // entra no destino (mesmo lote/grade)
      const upd = await client.query(
        `UPDATE public."productsStockLocations"
            SET qty_on_hand = qty_on_hand + $4, updated_at = now()
          WHERE product_stock_id = $1 AND COALESCE(lot_id, 0) = COALESCE($2::bigint, 0)
            AND product_location_id = $3`,
        [s.product_stock_id, s.lot_id, destId, qty],
      );
      if (!upd.rowCount) {
        await client.query(
          `INSERT INTO public."productsStockLocations"
             (product_stock_id, product_grade_id, lot_id, product_location_id, qty_on_hand)
           VALUES ($1, $2, $3, $4, $5)`,
          [s.product_stock_id, s.product_grade_id, s.lot_id, destId, qty],
        );
      }

      const [fromLabel, toLabel, lot, stock] = await Promise.all([
        locationLabel(client, s.product_location_id),
        locationLabel(client, destId),
        s.lot_id ? client.query('SELECT lot_code FROM public."productsStockLots" WHERE lot_id = $1', [s.lot_id]) : null,
        client.query('SELECT COALESCE(stock_qty, 0) AS q FROM public."productsStock" WHERE product_stock_id = $1', [s.product_stock_id]),
      ]);
      const lotCode = lot?.rows?.[0]?.lot_code || null;
      const stockQty = Number(stock.rows[0]?.q || 0);
      const notes = `Transferência: ${fromLabel} → ${toLabel}${norm(reason) ? ` · ${norm(reason)}` : ''}`;

      await client.query(
        `INSERT INTO public."productMovements" (
           product_code, movement_type, origin_module, origin_table, origin_id,
           quantity, previous_stock, new_stock, lot_code, notes, metadata, user_id
         ) VALUES ($1, 'TRANSFERENCIA', 'productsStockLocations', 'productsStockLocations', $2,
                   $3, $4, $4, $5, $6, $7::jsonb, $8)`,
        [
          s.product_code,
          String(s.stock_location_id),
          qty,
          stockQty,
          lotCode,
          notes.slice(0, 500),
          JSON.stringify({
            source: 'stockLocationTransfer',
            origin,
            user_name: userName || null,
            reason: norm(reason) || null,
            lot_id: s.lot_id ? Number(s.lot_id) : null,
            product_grade_id: s.product_grade_id ?? null,
            from_product_location_id: s.product_location_id ? Number(s.product_location_id) : null,
            to_product_location_id: Number(destId),
            from_label: fromLabel,
            to_label: toLabel,
          }),
          userId != null && userId !== '' ? String(userId) : null,
        ],
      );

      done.push({
        product_code: s.product_code,
        lot_code: lotCode,
        qty,
        from: fromLabel,
        to: toLabel,
        to_product_location_id: Number(destId),
      });
    }

    if (!done.length) throw httpError('Os itens escolhidos já estão nesse local.');
    await client.query('COMMIT');
    return { ok: true, transferred: done, skipped };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
