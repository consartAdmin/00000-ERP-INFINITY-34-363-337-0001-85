// ╔══════════════════════════════════════════════════════════════════════╗
// ║ inventoryByLocation.repository.js — Inventário por local (Fase 3)    ║
// ║ Só com a funcionalidade STOCK_BY_LOCATION ligada.                    ║
// ║  • item: local da contagem pela etiqueta LOC- (cria o local do       ║
// ║    produto se ainda não existe); "Sistema" = saldo naquele local.    ║
// ║  • finalizar: só os (lote, local) contados mudam; o lote/produto     ║
// ║    recebe a diferença (total = soma dos locais).                     ║
// ║  • reabrir: volta cada local contado ao saldo de antes.              ║
// ║ Grupo = product_stock_id + lot_id + product_location_id (vários      ║
// ║ itens do mesmo grupo, ex. unidades diferentes, somam).               ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import { prepareStockByLocation } from '../../services/stockByLocationSetting.js';
import {
  findProductLocationByAddress,
  resolveLocationBarcode,
} from '../productsStockLocations/productsStockLocationsTransfer.repository.js';
import {
  registerProductMovement,
  MOVEMENT_TYPES,
} from '../productMovements/productMovements.index.js';
import { TB_ITEMS } from './inventory.constants.js';

const TB_SL = 'public."productsStockLocations"';

/** true = inventário trabalha por local (STOCK_BY_LOCATION ligada e instalada). */
export async function isInventoryByLocationOn() {
  try {
    const st = await prepareStockByLocation();
    return Boolean(st?.on);
  } catch (err) {
    console.warn('[inventoryByLocation] status falhou:', err?.message);
    return false;
  }
}

/**
 * Local da contagem a partir do payload (location_barcode = "LOC-…").
 * Acha ou cria a localização do produto. Retorna product_location_id ou null
 * se o payload não traz etiqueta. Só a etiqueta em texto vale: os coletores
 * antigos mandam ids de tabelas diferentes em location_barcode_id /
 * product_location_id, então esses campos não são usados para achar o local.
 */
export async function resolveCountLocation(client, productCode, payload = {}) {
  const barcode = String(payload.location_barcode || '').trim();
  if (!/^LOC-/i.test(barcode)) return null;
  const addr = await resolveLocationBarcode(barcode, client);
  if (!addr) {
    const err = new Error(`Etiqueta de localização ${barcode} não encontrada.`);
    err.statusCode = 404;
    throw err;
  }
  return findProductLocationByAddress(client, productCode, addr, { create: true });
}

/** Saldo de um produto num local (lote específico ou todos os lotes do local). */
export async function locationQty(client, stockId, productLocationId, lotId = null) {
  const params = [Number(stockId), productLocationId == null ? null : Number(productLocationId)];
  let lotSql = '';
  if (lotId != null) {
    params.push(Number(lotId));
    lotSql = 'AND lot_id = $3';
  }
  const { rows } = await client.query(
    `SELECT COALESCE(SUM(qty_on_hand), 0) AS q FROM ${TB_SL}
      WHERE product_stock_id = $1
        AND product_location_id IS NOT DISTINCT FROM $2::bigint ${lotSql}`,
    params,
  );
  return Number(rows[0]?.q || 0);
}

const groupKey = (stockId, lotId, locId) => `${stockId}|${lotId ?? ''}|${locId ?? ''}`;

async function locationLabels(client, ids) {
  const list = [...new Set(ids.filter((v) => v != null).map(Number))];
  if (!list.length) return new Map();
  const { rows } = await client.query(
    `SELECT pl.id,
            NULLIF(CONCAT_WS(' / ',
              NULLIF(btrim(ll.name), ''),
              'Corredor ' || NULLIF(btrim(pl.corredor), ''),
              'Prat. ' || NULLIF(btrim(pl.prateleira), ''),
              'Band. ' || NULLIF(btrim(pl.bandeja), ''),
              'Box ' || NULLIF(btrim(pl.box), '')), '') AS label,
            (pl.id = p.product_location_id) AS is_primary
       FROM public."productsLocations" pl
       LEFT JOIN public."locationLocals" ll ON ll.id = pl.store_id
       LEFT JOIN LATERAL (SELECT product_location_id FROM public."products"
                           WHERE product_code = pl.product_code ORDER BY product_id LIMIT 1) p ON TRUE
      WHERE pl.id = ANY($1::bigint[])`,
    [list],
  );
  return new Map(rows.map((r) => [Number(r.id), { label: r.label || `Localização #${r.id}`, is_primary: r.is_primary === true }]));
}

/** Agrupa os itens contados por (estoque, lote, local). */
async function buildGroups(client, itemRows, { lock = false } = {}) {
  const groups = new Map();
  for (const it of itemRows) {
    const stockId = Number(it.product_stock_id ?? 0);
    if (!Number.isInteger(stockId) || stockId <= 0) continue;
    if (it.counted_qty == null) continue;
    const factor = Number(it.unit_factor ?? 1) || 1;
    const counted = Number(it.counted_qty) * factor;
    if (!Number.isFinite(counted)) continue;
    const lotId = it.lot_id != null ? Number(it.lot_id) : null;
    const locId = it.product_location_id != null ? Number(it.product_location_id) : null;
    const key = groupKey(stockId, lotId, locId);
    if (!groups.has(key)) {
      groups.set(key, {
        stockId, lotId, locId,
        product_code: it.product_code,
        product_name: it.product_name_resolved || it.product_name || '',
        counted: 0,
        items: [],
      });
    }
    const g = groups.get(key);
    g.counted += counted;
    g.items.push(it);
  }

  // produto com lotes ativos exige o lote no item
  const noLot = [...groups.values()].filter((g) => g.lotId == null);
  if (noLot.length) {
    const { rows } = await client.query(
      `SELECT DISTINCT product_stock_id FROM public."productsStockLots"
        WHERE product_stock_id = ANY($1::bigint[])
          AND COALESCE(is_active, true) = true AND deleted_at IS NULL`,
      [[...new Set(noLot.map((g) => g.stockId))]],
    );
    const withLots = new Set(rows.map((r) => Number(r.product_stock_id)));
    const bad = noLot.filter((g) => withLots.has(g.stockId));
    if (bad.length) {
      const err = new Error(
        `Informe o lote dos itens: ${[...new Set(bad.map((g) => g.product_code))].join(', ')} (o produto tem lotes e o inventário é por local).`,
      );
      err.statusCode = 400;
      throw err;
    }
  }

  for (const g of groups.values()) {
    const { rows } = await client.query(
      `SELECT stock_location_id, qty_on_hand FROM ${TB_SL}
        WHERE product_stock_id = $1
          AND COALESCE(lot_id, 0) = COALESCE($2::bigint, 0)
          AND COALESCE(product_location_id, 0) = COALESCE($3::bigint, 0)
        ${lock ? 'FOR UPDATE' : ''}`,
      [g.stockId, g.lotId, g.locId],
    );
    g.before = Number(rows[0]?.qty_on_hand || 0);
    g.delta = Math.round((g.counted - g.before) * 1000) / 1000;
  }
  return [...groups.values()];
}

async function loadItems(client, inventoryId) {
  const { rows } = await client.query(
    `SELECT it.inventory_item_id, it.product_code, it.product_name, it.product_unit_id,
            it.product_location_id, it.system_stock_qty, it.counted_qty, it.lot_id,
            p.product_stock_id, p.description AS product_name_resolved,
            pu.unit, COALESCE(pu.fator, 1) AS unit_factor
       FROM ${TB_ITEMS} it
       JOIN LATERAL (SELECT product_stock_id, description FROM public."products"
                      WHERE product_code = it.product_code ORDER BY product_id LIMIT 1) p ON TRUE
       LEFT JOIN LATERAL (SELECT unit, fator FROM public."productsBarCode" pu
                           WHERE pu.product_unit_id = it.product_unit_id AND pu.product_code = it.product_code
                             AND COALESCE(pu.is_active, true) IS TRUE LIMIT 1) pu ON TRUE
      WHERE it.inventory_id = $1
      ORDER BY it.inventory_item_id`,
    [inventoryId],
  );
  return rows;
}

async function stockTotals(client, stockIds) {
  if (!stockIds.length) return new Map();
  const { rows } = await client.query(
    `SELECT product_stock_id, COALESCE(SUM(qty_on_hand), 0) AS q FROM ${TB_SL}
      WHERE product_stock_id = ANY($1::bigint[]) GROUP BY product_stock_id`,
    [stockIds],
  );
  return new Map(rows.map((r) => [Number(r.product_stock_id), Number(r.q)]));
}

/** Prévia do "Finalizar" por local (não grava nada). */
export async function previewFinalizeByLocation(inventoryId) {
  const client = await pool.connect();
  try {
    const items = await loadItems(client, inventoryId);
    const groups = await buildGroups(client, items);
    const labels = await locationLabels(client, groups.map((g) => g.locId));
    const lotIds = [...new Set(groups.map((g) => g.lotId).filter((v) => v != null))];
    const lots = lotIds.length
      ? (await client.query('SELECT lot_id, lot_code, qty_on_hand FROM public."productsStockLots" WHERE lot_id = ANY($1::bigint[])', [lotIds])).rows
      : [];
    const lotMap = new Map(lots.map((l) => [Number(l.lot_id), l]));
    const totalsBefore = await stockTotals(client, [...new Set(groups.map((g) => g.stockId))]);

    const rows = groups.map((g) => ({
      product_code: g.product_code,
      product_name: g.product_name,
      lot_id: g.lotId,
      lot_code: g.lotId != null ? lotMap.get(g.lotId)?.lot_code || null : null,
      product_location_id: g.locId,
      location_label: g.locId != null ? labels.get(g.locId)?.label || `Localização #${g.locId}` : 'SEM LOCAL',
      is_primary: g.locId != null ? labels.get(g.locId)?.is_primary === true : false,
      is_new: g.before === 0,
      before: g.before,
      counted: g.counted,
      delta: g.delta,
    }));

    const products = new Map();
    for (const g of groups) {
      const p = products.get(g.stockId) || {
        product_code: g.product_code, product_name: g.product_name,
        before: Number(totalsBefore.get(g.stockId) || 0), delta: 0,
      };
      p.delta += g.delta;
      products.set(g.stockId, p);
    }
    const lotsSummary = new Map();
    for (const g of groups.filter((x) => x.lotId != null)) {
      const l = lotsSummary.get(g.lotId) || {
        product_code: g.product_code, lot_code: lotMap.get(g.lotId)?.lot_code || '',
        before: Number(lotMap.get(g.lotId)?.qty_on_hand || 0), delta: 0,
      };
      l.delta += g.delta;
      lotsSummary.set(g.lotId, l);
    }
    const round = (v) => Math.round(v * 1000) / 1000;
    return {
      by_location: true,
      rows,
      products: [...products.values()].map((p) => ({ ...p, after: round(p.before + p.delta) })),
      lots: [...lotsSummary.values()].map((l) => ({ ...l, after: round(l.before + l.delta) })),
    };
  } finally {
    client.release();
  }
}

/**
 * Finaliza por local dentro da transação do finalizeInventory.
 * Grava saldos, kardex (INVENTARIO com o local) e o "antes" de cada local
 * em inventoryItems.system_stock_qty (usado no Reabrir).
 */
export async function applyFinalizeByLocation(client, { inventory, itemRows, applyAdjust, userCtx }) {
  await client.query("SET LOCAL erp.stock_loc_manual = 'on'");
  const groups = await buildGroups(client, itemRows, { lock: true });
  const labels = await locationLabels(client, groups.map((g) => g.locId));

  for (const g of groups) {
    if (applyAdjust && g.delta !== 0) {
      // local contado = quantidade contada
      if (g.counted > 0) {
        const upd = await client.query(
          `UPDATE ${TB_SL} SET qty_on_hand = $4, updated_at = now()
            WHERE product_stock_id = $1 AND COALESCE(lot_id, 0) = COALESCE($2::bigint, 0)
              AND COALESCE(product_location_id, 0) = COALESCE($3::bigint, 0)`,
          [g.stockId, g.lotId, g.locId, g.counted],
        );
        if (!upd.rowCount) {
          const grade = g.lotId != null
            ? (await client.query('SELECT product_grade_id FROM public."productsStockLots" WHERE lot_id = $1', [g.lotId])).rows[0]?.product_grade_id ?? null
            : null;
          await client.query(
            `INSERT INTO ${TB_SL} (product_stock_id, product_grade_id, lot_id, product_location_id, qty_on_hand)
             VALUES ($1, $2, $3, $4, $5)`,
            [g.stockId, grade, g.lotId, g.locId, g.counted],
          );
        }
      } else {
        await client.query(
          `DELETE FROM ${TB_SL}
            WHERE product_stock_id = $1 AND COALESCE(lot_id, 0) = COALESCE($2::bigint, 0)
              AND COALESCE(product_location_id, 0) = COALESCE($3::bigint, 0)`,
          [g.stockId, g.lotId, g.locId],
        );
      }
      // lote / produto recebe a diferença (total = soma dos locais)
      if (g.lotId != null) {
        await client.query(
          `UPDATE public."productsStockLots" SET qty_on_hand = qty_on_hand + $2
            WHERE lot_id = $1`,
          [g.lotId, g.delta],
        );
      } else {
        await client.query(
          `UPDATE public."productsStock" SET stock_qty = COALESCE(stock_qty, 0) + $2
            WHERE product_stock_id = $1`,
          [g.stockId, g.delta],
        );
      }
    }

    // "antes" do local fica no 1º item do grupo (os outros 0) → Reabrir e status
    const [first, ...rest] = g.items;
    await client.query(`UPDATE ${TB_ITEMS} SET system_stock_qty = $2 WHERE inventory_item_id = $1`, [first.inventory_item_id, g.before]);
    if (rest.length) {
      await client.query(
        `UPDATE ${TB_ITEMS} SET system_stock_qty = 0 WHERE inventory_item_id = ANY($1::bigint[])`,
        [rest.map((r) => r.inventory_item_id)],
      );
    }

    const label = g.locId != null ? labels.get(g.locId)?.label || `Localização #${g.locId}` : 'SEM LOCAL';
    const lotCode = g.lotId != null
      ? (await client.query('SELECT lot_code FROM public."productsStockLots" WHERE lot_id = $1', [g.lotId])).rows[0]?.lot_code || null
      : null;
    const after = applyAdjust ? g.counted : g.before;
    await registerProductMovement({
      client,
      product_code: g.product_code,
      movement_type: MOVEMENT_TYPES.INVENTARIO,
      origin_module: 'inventory',
      origin_table: 'inventoryItems',
      origin_id: first.inventory_item_id,
      quantity: after - g.before,
      previous_stock: g.before,
      new_stock: after,
      unit: first.unit || null,
      lot_code: lotCode,
      notes: `Ajuste por finalização de inventário · local ${label}`,
      user_id: userCtx?.id || null,
      metadata: {
        by_location: true,
        inventory_id: inventory.inventory_id,
        inventory_code: inventory.code,
        applyAdjust,
        product_stock_id: g.stockId,
        lot_id: g.lotId,
        product_location_id: g.locId,
        location_label: label,
        counted_final_qty: g.counted,
        inventory_item_ids: g.items.map((i) => i.inventory_item_id),
        rule: 'only counted (lot, location) changes; lot/product += difference',
      },
    });
  }
  return { groups: groups.length };
}

/** true se a última finalização do inventário foi por local (kardex com by_location). */
export async function wasFinalizedByLocation(client, inventoryId) {
  const { rows } = await client.query(
    `SELECT metadata->>'by_location' AS by_location FROM public."productMovements"
      WHERE origin_module = 'inventory' AND origin_table = 'inventoryItems'
        AND movement_type = 'INVENTARIO' AND metadata->>'inventory_id' = $1
      ORDER BY created_at DESC, movement_id DESC
      LIMIT 1`,
    [String(inventoryId)],
  );
  return rows[0]?.by_location === 'true';
}

/** Reabrir: cada local contado volta ao saldo de antes; lote/produto recebem a diferença. */
export async function applyReopenByLocation(client, inventoryId) {
  await client.query("SET LOCAL erp.stock_loc_manual = 'on'");
  const items = await loadItems(client, inventoryId);
  const targets = new Map();
  for (const it of items) {
    const stockId = Number(it.product_stock_id ?? 0);
    if (!Number.isInteger(stockId) || stockId <= 0 || it.counted_qty == null) continue;
    const lotId = it.lot_id != null ? Number(it.lot_id) : null;
    const locId = it.product_location_id != null ? Number(it.product_location_id) : null;
    const key = groupKey(stockId, lotId, locId);
    const t = targets.get(key) || { stockId, lotId, locId, target: 0 };
    t.target += Number(it.system_stock_qty || 0);
    targets.set(key, t);
  }
  for (const t of targets.values()) {
    const { rows } = await client.query(
      `SELECT qty_on_hand FROM ${TB_SL}
        WHERE product_stock_id = $1 AND COALESCE(lot_id, 0) = COALESCE($2::bigint, 0)
          AND COALESCE(product_location_id, 0) = COALESCE($3::bigint, 0) FOR UPDATE`,
      [t.stockId, t.lotId, t.locId],
    );
    const current = Number(rows[0]?.qty_on_hand || 0);
    const delta = Math.round((t.target - current) * 1000) / 1000;
    if (delta === 0) continue;
    if (t.target > 0) {
      const upd = await client.query(
        `UPDATE ${TB_SL} SET qty_on_hand = $4, updated_at = now()
          WHERE product_stock_id = $1 AND COALESCE(lot_id, 0) = COALESCE($2::bigint, 0)
            AND COALESCE(product_location_id, 0) = COALESCE($3::bigint, 0)`,
        [t.stockId, t.lotId, t.locId, t.target],
      );
      if (!upd.rowCount) {
        await client.query(
          `INSERT INTO ${TB_SL} (product_stock_id, lot_id, product_location_id, qty_on_hand) VALUES ($1, $2, $3, $4)`,
          [t.stockId, t.lotId, t.locId, t.target],
        );
      }
    } else {
      await client.query(
        `DELETE FROM ${TB_SL}
          WHERE product_stock_id = $1 AND COALESCE(lot_id, 0) = COALESCE($2::bigint, 0)
            AND COALESCE(product_location_id, 0) = COALESCE($3::bigint, 0)`,
        [t.stockId, t.lotId, t.locId],
      );
    }
    if (t.lotId != null) {
      await client.query(
        'UPDATE public."productsStockLots" SET qty_on_hand = qty_on_hand + $2 WHERE lot_id = $1',
        [t.lotId, delta],
      );
    } else {
      await client.query(
        'UPDATE public."productsStock" SET stock_qty = COALESCE(stock_qty, 0) + $2 WHERE product_stock_id = $1',
        [t.stockId, delta],
      );
    }
  }
  return { groups: targets.size };
}
