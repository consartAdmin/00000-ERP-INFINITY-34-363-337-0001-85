// ╔══════════════════════════════════════════════════════════════════════════╗
// ║ productsCostHistory.repository.js — CONSART ERP | Produtos               ║
// ║ Memória de cálculo e histórico do preço de custo                         ║
// ║                                                                          ║
// ║ Toda mudança de products.cost_price é gravada por um TRIGGER no banco    ║
// ║ (vale para qualquer tela/rotina). Quem altera pode informar o contexto   ║
// ║ (origem, usuário, memória de cálculo) com setCostContext() dentro da     ║
// ║ mesma transação; sem contexto o trigger grava como MANUAL, ou como       ║
// ║ INDUSTRIALIZADO (com as matérias-primas) se o produto tem composição.    ║
// ║                                                                          ║
// ║ Notas de entrada lançadas antes do histórico existir entram na leitura   ║
// ║ (listCostHistory) calculadas a partir dos dados gravados no item.        ║
// ╚══════════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import {
  computeInboundCosts,
  normalizeApportion,
  DEFAULT_COST_SETTINGS,
} from '../../public/inboundInvoices/js/inboundInvoices.cost.js';

export const TB_COST_HISTORY = 'public."productsCostHistory"';
const CTX_KEY = 'consart.cost_ctx';

let ensurePromise = null;

/** Cria (uma vez por processo) a tabela, a função e o trigger do histórico. */
export function ensureCostHistory() {
  ensurePromise ??= (async () => {
    await pool.query(`CREATE TABLE IF NOT EXISTS ${TB_COST_HISTORY} (
      id BIGSERIAL PRIMARY KEY,
      product_id BIGINT,
      product_code TEXT NOT NULL,
      old_cost NUMERIC(18,6),
      new_cost NUMERIC(18,6),
      source VARCHAR(20) NOT NULL DEFAULT 'MANUAL',
      inbound_id BIGINT,
      inbound_item_id BIGINT,
      details JSONB,
      user_id TEXT,
      user_name TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "productsCostHistory_code_idx"
      ON ${TB_COST_HISTORY} (product_code, created_at DESC)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "productsCostHistory_item_idx"
      ON ${TB_COST_HISTORY} (inbound_item_id)`);

    await pool.query(`CREATE OR REPLACE FUNCTION public.fn_products_cost_history()
    RETURNS trigger AS $fn$
    DECLARE
      raw TEXT;
      ctx JSONB;
      src TEXT;
      det JSONB;
      comp JSONB;
      old_cost NUMERIC;
    BEGIN
      IF TG_OP = 'UPDATE' THEN
        IF NEW.cost_price IS NOT DISTINCT FROM OLD.cost_price THEN
          RETURN NEW;
        END IF;
        old_cost := OLD.cost_price;
      ELSE
        IF COALESCE(NEW.cost_price, 0) = 0 THEN
          RETURN NEW;
        END IF;
        old_cost := NULL;
      END IF;

      raw := current_setting('${CTX_KEY}', true);
      BEGIN
        ctx := NULLIF(raw, '')::jsonb;
      EXCEPTION WHEN others THEN
        ctx := NULL;
      END;
      ctx := COALESCE(ctx, '{}'::jsonb);

      -- Contexto de outro produto (ex.: NF-e do componente recalculando o
      -- industrializado na mesma transação): aproveita só o usuário.
      IF ctx ? 'product_code' AND ctx->>'product_code' IS DISTINCT FROM NEW.product_code::text THEN
        src := NULL;
        det := NULL;
      ELSE
        src := ctx->>'source';
        det := ctx->'details';
      END IF;

      IF src IS NULL AND to_regclass('public."productsComposition"') IS NOT NULL THEN
        EXECUTE 'SELECT jsonb_agg(jsonb_build_object(
                   ''code'', c.component_code,
                   ''description'', m.description,
                   ''quantity'', c.quantity,
                   ''cost'', COALESCE(m.cost_price, 0),
                   ''subtotal'', ROUND((COALESCE(m.cost_price, 0) * c.quantity)::numeric, 4)
                 ) ORDER BY c.position, c.component_code)
                   FROM public."productsComposition" c
                   LEFT JOIN public.products m ON m.product_code = c.component_code
                  WHERE c.product_code = $1'
          INTO comp USING NEW.product_code;
        IF comp IS NOT NULL THEN
          src := 'INDUSTRIALIZADO';
          det := jsonb_build_object('kind', 'COMPOSITE', 'components', comp);
        END IF;
      END IF;

      IF src IS NULL THEN
        src := CASE WHEN TG_OP = 'INSERT' THEN 'CADASTRO' ELSE 'MANUAL' END;
      END IF;

      -- O histórico nunca pode impedir a gravação do produto
      BEGIN
        INSERT INTO public."productsCostHistory"
          (product_id, product_code, old_cost, new_cost, source,
           inbound_id, inbound_item_id, details, user_id, user_name)
        VALUES
          (NEW.product_id, NEW.product_code, old_cost, NEW.cost_price, src,
           NULLIF(det->>'inbound_id', '')::bigint,
           NULLIF(det->>'inbound_item_id', '')::bigint,
           det, ctx->>'user_id', ctx->>'user_name');
      EXCEPTION WHEN others THEN
        RAISE WARNING 'productsCostHistory: %', SQLERRM;
      END;

      RETURN NEW;
    END
    $fn$ LANGUAGE plpgsql`);

    const trg = await pool.query(
      `SELECT 1 FROM pg_trigger
        WHERE tgname = 'trg_products_cost_history'
          AND tgrelid = 'public.products'::regclass`
    );
    if (!trg.rowCount) {
      await pool.query(`CREATE TRIGGER trg_products_cost_history
        AFTER INSERT OR UPDATE OF cost_price ON public.products
        FOR EACH ROW EXECUTE PROCEDURE public.fn_products_cost_history()`);
    }
  })().catch((err) => {
    ensurePromise = null;
    throw err;
  });
  return ensurePromise;
}

/**
 * Informa ao trigger quem/por que está mudando o custo (vale até o fim da
 * transação do `client`). Fora de transação vale só para o próximo comando,
 * então chame dentro do BEGIN…COMMIT.
 */
export async function setCostContext(client, ctx = {}) {
  const payload = {
    source: ctx.source || undefined,
    product_code: ctx.product_code ? String(ctx.product_code) : undefined,
    user_id: ctx.user_id != null ? String(ctx.user_id) : undefined,
    user_name: ctx.user_name || undefined,
    details: ctx.details || undefined,
  };
  await client.query('SELECT set_config($1, $2, true)', [CTX_KEY, JSON.stringify(payload)]);
}

export async function clearCostContext(client) {
  await client.query('SELECT set_config($1, \'\', true)', [CTX_KEY]);
}

/** Usuário do request no formato do contexto. */
export function costUserFromReq(req) {
  const u = req?.user || {};
  return {
    user_id: u.user_id ?? u.id ?? null,
    user_name: u.name || null,
  };
}

// --------------------------------------------------------------------------
// Leitura
// --------------------------------------------------------------------------

async function getUnitsFactorCol(db) {
  const r = await db.query(`SELECT column_name FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'units'`);
  const set = new Set(r.rows.map((x) => String(x.column_name).toLowerCase()));
  return ['factor', 'multiplier', 'multiplicador', 'conversion_factor', 'fator',
    'fator_conversao', 'qtde_base', 'qtd_base', 'quantidade_base'].find((c) => set.has(c)) || null;
}

async function loadUnitFactors(db, units) {
  const list = [...new Set(units.map((u) => String(u || '').trim().toUpperCase()).filter(Boolean))];
  const out = new Map();
  if (!list.length) return out;
  const col = await getUnitsFactorCol(db);
  if (!col) return out;
  const r = await db.query(
    `SELECT UPPER(unit) AS unit, ${col} AS factor FROM public."units" WHERE UPPER(unit) = ANY($1::text[])`,
    [list]
  );
  for (const row of r.rows) {
    const f = Number(row.factor);
    if (Number.isFinite(f) && f > 0) out.set(row.unit, f);
  }
  return out;
}

const SUPPLIER_JOIN = `
  LEFT JOIN (
    SELECT regexp_replace(tax_id, '\\D', '', 'g') AS tax, MAX(name) AS supplier_name
      FROM public."suppliers"
     WHERE tax_id IS NOT NULL
     GROUP BY regexp_replace(tax_id, '\\D', '', 'g')
  ) sup ON sup.tax = regexp_replace(COALESCE(inv.issuer, ''), '\\D', '', 'g')`;

/**
 * Histórico do custo de um produto + memória de cálculo de cada mudança.
 * Notas de entrada lançadas antes do histórico entram como source NFE
 * (legacy=true), calculadas com os dados gravados no item.
 */
export async function listCostHistory(productCode, { limit = 200 } = {}) {
  await ensureCostHistory();
  const code = String(productCode || '').trim();

  const prodRes = await pool.query(
    `SELECT product_id, product_code, description, cost_price,
            to_jsonb(p)->>'unit' AS unit
       FROM public.products p
      WHERE product_code = $1
      LIMIT 1`,
    [code]
  );
  const product = prodRes.rows[0];
  if (!product) {
    const e = new Error('Produto não encontrado.');
    e.status = 404;
    throw e;
  }

  const histRes = await pool.query(
    `SELECT h.id, h.old_cost, h.new_cost, h.source, h.inbound_id, h.inbound_item_id,
            h.details, h.user_id, h.user_name, h.created_at,
            inv.invoice_number, inv.series, inv.access_key, inv.issuer,
            inv.issue_date, sup.supplier_name,
            to_jsonb(inv)->>'cte_number' AS cte_number,
            to_jsonb(inv)->>'cte_carrier_name' AS cte_carrier_name,
            (to_jsonb(inv)->>'cte_freight_value')::numeric AS cte_freight_value
       FROM ${TB_COST_HISTORY} h
       LEFT JOIN public."inboundInvoices" inv ON inv.inbound_id = h.inbound_id
       ${SUPPLIER_JOIN}
      WHERE h.product_code = $1
      ORDER BY h.created_at DESC, h.id DESC
      LIMIT $2`,
    [code, Math.min(1000, Math.max(1, Number(limit) || 200))]
  );

  const recorded = histRes.rows.map((r) => ({
    id: Number(r.id),
    created_at: r.created_at,
    source: r.source,
    old_cost: r.old_cost == null ? null : Number(r.old_cost),
    new_cost: r.new_cost == null ? null : Number(r.new_cost),
    user_name: r.user_name || null,
    legacy: false,
    invoice: r.inbound_id ? {
      inbound_id: Number(r.inbound_id),
      number: r.invoice_number,
      series: r.series,
      access_key: r.access_key,
      issue_date: r.issue_date,
      supplier_name: r.supplier_name || r.issuer || null,
      cte_number: r.cte_number,
      cte_carrier_name: r.cte_carrier_name,
      cte_freight_value: r.cte_freight_value == null ? null : Number(r.cte_freight_value),
    } : null,
    details: r.details || null,
  }));

  const legacy = await listLegacyInboundEntries(product, recorded);
  const all = [...recorded, ...legacy].sort((a, b) => {
    const d = new Date(b.created_at) - new Date(a.created_at);
    return d !== 0 ? d : (b.id || 0) - (a.id || 0);
  });

  // Custo anterior das notas antigas = custo da entrada imediatamente anterior
  for (let i = 0; i < all.length; i += 1) {
    if (all[i].legacy && all[i].old_cost == null) {
      const prev = all[i + 1];
      all[i].old_cost = prev ? prev.new_cost : null;
    }
  }

  return {
    product: {
      product_id: Number(product.product_id),
      product_code: product.product_code,
      description: product.description,
      unit: product.unit || null,
      cost_price: product.cost_price == null ? null : Number(product.cost_price),
    },
    history: all,
  };
}

/** Itens de notas lançadas deste produto que ainda não têm linha no histórico. */
async function listLegacyInboundEntries(product, recorded) {
  const known = new Set(recorded.map((r) => r.details?.inbound_item_id).filter(Boolean).map(Number));
  recorded.forEach((r) => { if (r.invoice && r.details?.inbound_item_id) known.add(Number(r.details.inbound_item_id)); });

  const itemsRes = await pool.query(
    `SELECT i.inbound_item_id, i.inbound_id, to_jsonb(i) AS item,
            inv.invoice_number, inv.series, inv.access_key, inv.issuer, inv.issue_date,
            COALESCE(inv.stock_applied_at, inv.created_at) AS posted_at,
            to_jsonb(inv)->>'cte_number' AS cte_number,
            to_jsonb(inv)->>'cte_carrier_name' AS cte_carrier_name,
            (to_jsonb(inv)->>'cte_freight_value')::numeric AS cte_freight_value,
            to_jsonb(inv)->>'cte_apportion' AS cte_apportion,
            (to_jsonb(inv)->>'manual_other_expenses')::numeric AS manual_other_expenses,
            sup.supplier_name
       FROM public."inboundInvoiceItems" i
       JOIN public."inboundInvoices" inv ON inv.inbound_id = i.inbound_id
       ${SUPPLIER_JOIN}
      WHERE (i.product_id = $1 OR TRIM(i.product_code::text) = $2)
        AND inv.stock_applied IS TRUE
      ORDER BY posted_at DESC
      LIMIT 100`,
    [product.product_id, String(product.product_code).trim()]
  );

  const rows = itemsRes.rows.filter((r) => !known.has(Number(r.inbound_item_id)));
  if (!rows.length) return [];

  const factors = await loadUnitFactors(pool, rows.map((r) => r.item?.unit));

  // Notas sem composição gravada: recalcula a nota inteira (o rateio do CT-e depende dos outros itens)
  const needCalc = [...new Set(rows.filter((r) => !r.item?.cost_breakdown).map((r) => Number(r.inbound_id)))];
  const calcByItem = new Map();
  if (needCalc.length) {
    const allItems = await pool.query(
      `SELECT inbound_id, inbound_item_id, to_jsonb(i) AS item
         FROM public."inboundInvoiceItems" i
        WHERE inbound_id = ANY($1::bigint[])
        ORDER BY inbound_id, inbound_item_id`,
      [needCalc]
    );
    const byInvoice = new Map();
    allItems.rows.forEach((r) => {
      const k = Number(r.inbound_id);
      if (!byInvoice.has(k)) byInvoice.set(k, []);
      byInvoice.get(k).push(r);
    });
    for (const [invId, list] of byInvoice) {
      const head = rows.find((r) => Number(r.inbound_id) === invId);
      const calc = computeInboundCosts(list.map((x) => x.item), {
        settings: DEFAULT_COST_SETTINGS,
        cteFreight: Number(head?.cte_freight_value || 0),
        apportion: head?.cte_apportion ? normalizeApportion(head.cte_apportion) : undefined,
        manualOther: Number(head?.manual_other_expenses || 0),
      });
      list.forEach((x, idx) => calcByItem.set(Number(x.inbound_item_id), {
        ...calc.rows[idx], settings: calc.settings, apportion: calc.apportion, recalculated: true,
      }));
    }
  }

  return rows.map((r) => {
    const it = r.item || {};
    const factor = factors.get(String(it.unit || '').trim().toUpperCase()) || 1;
    const stored = it.cost_breakdown || null;
    const parts = stored || calcByItem.get(Number(r.inbound_item_id)) || null;
    // Sem composição gravada = nota lançada antes de 17/12/2026, quando o custo
    // era só o valor unitário do produto (vUnCom ÷ fator).
    const unitCost = stored
      ? Number(stored.unit_cost ?? it.final_unit_cost ?? it.unit_price ?? 0)
      : Number(it.unit_price ?? 0);
    const details = buildInboundDetails({ item: it, parts, factor, inboundId: r.inbound_id });
    if (!stored) details.applied_simple = true;
    return {
      id: null,
      created_at: r.posted_at,
      source: 'NFE',
      old_cost: null,
      new_cost: unitCost > 0 ? Math.round((unitCost / factor) * 100) / 100 : null,
      user_name: null,
      legacy: true,
      invoice: {
        inbound_id: Number(r.inbound_id),
        number: r.invoice_number,
        series: r.series,
        access_key: r.access_key,
        issue_date: r.issue_date,
        supplier_name: r.supplier_name || r.issuer || null,
        cte_number: r.cte_number,
        cte_carrier_name: r.cte_carrier_name,
        cte_freight_value: r.cte_freight_value == null ? null : Number(r.cte_freight_value),
      },
      details,
    };
  });
}

/** Memória de cálculo de um item de NF-e de entrada (formato gravado no histórico). */
export function buildInboundDetails({ item = {}, parts = null, factor = 1, inboundId = null, invoice = null } = {}) {
  const p = parts || {};
  return {
    kind: 'NFE',
    inbound_id: inboundId != null ? Number(inboundId) : (item.inbound_id != null ? Number(item.inbound_id) : null),
    inbound_item_id: item.inbound_item_id != null ? Number(item.inbound_item_id) : null,
    invoice_number: invoice?.invoice_number ?? null,
    series: invoice?.series ?? null,
    description: item.description ?? item.product_description ?? null,
    unit: item.unit || null,
    quantity: Number(item.quantity || 0),
    unit_price: Number(item.unit_price || 0),
    icms_cst: item.icms_cst ?? null,
    cfop: item.cfop ?? null,
    factor: Number(factor) > 0 ? Number(factor) : 1,
    parts: {
      product: Number(p.product || 0),
      discount: Number(p.discount || 0),
      freight: Number(p.freight || 0),
      insurance: Number(p.insurance || 0),
      other: Number(p.other || 0),
      ipi: Number(p.ipi || 0),
      icms_st: Number(p.icms_st || 0),
      fcp_st: Number(p.fcp_st || 0),
      cte_freight: Number(p.cte_freight || 0),
      cte_weight_percent: Number(p.cte_weight_percent || 0),
      st_charged: Boolean(p.st_charged),
      total: Number(p.total || 0),
      unit_cost: p.unit_cost == null ? null : Number(p.unit_cost),
    },
    st_value_not_added: !p.st_charged && Number(item.icms_st_value || 0) > 0 ? Number(item.icms_st_value) : 0,
    settings: p.settings || null,
    apportion: p.apportion || null,
    recalculated: Boolean(p.recalculated) || !parts,
  };
}
