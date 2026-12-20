// ╔══════════════════════════════════════════════════════════════════════╗
// ║ productsStockLocationsSchema.repository.js — Saldo por localização   ║
// ║ Tabela public."productsStockLocations" + sincronização com os lotes  ║
// ║                                                                      ║
// ║ Regra: a soma dos locais de um lote = saldo do lote (qty_on_hand,    ║
// ║ lote ativo). O lote continua sendo o saldo oficial; esta tabela só   ║
// ║ diz ONDE ele está.                                                   ║
// ║                                                                      ║
// ║ Gatilhos (instalados só quando a funcionalidade STOCK_BY_LOCATION    ║
// ║ é ligada pela 1ª vez; depois ficam sempre sincronizando):            ║
// ║  • productsStockLots: entrada (+) cai no local principal do produto; ║
// ║    saída (−) sai do local principal, depois dos outros, por último   ║
// ║    do "SEM LOCAL" (product_location_id NULL).                        ║
// ║  • productsStock: só para produto SEM nenhum lote (modo simples),    ║
// ║    linha com lot_id NULL.                                            ║
// ║  Rotinas futuras que informam o local (transferência, inventário por ║
// ║  local) ligam SET LOCAL erp.stock_loc_manual = 'on' e gravam aqui.   ║
// ║                                                                      ║
// ║ stock_loc_reconcile(): confere tudo e acerta diferenças (migração    ║
// ║ inicial = tudo no local principal). Roda no boot com a função ON.    ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';

export const TB_STOCK_LOCATIONS = 'public."productsStockLocations"';

const DDL = `
CREATE TABLE IF NOT EXISTS public."productsStockLocations" (
  stock_location_id   bigserial PRIMARY KEY,
  product_stock_id    bigint  NOT NULL,
  product_grade_id    integer NULL,
  lot_id              bigint  NULL,
  product_location_id bigint  NULL,
  qty_on_hand         numeric(14,3) NOT NULL DEFAULT 0,
  created_at          timestamp without time zone NOT NULL DEFAULT now(),
  updated_at          timestamp without time zone NOT NULL DEFAULT now(),
  CONSTRAINT ck_pslc_qty_nonneg CHECK (qty_on_hand >= 0)
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_pslc_stock') THEN
    ALTER TABLE public."productsStockLocations"
      ADD CONSTRAINT fk_pslc_stock FOREIGN KEY (product_stock_id)
      REFERENCES public."productsStock"(product_stock_id) ON UPDATE CASCADE ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_pslc_lot')
     AND to_regclass('public."productsStockLots"') IS NOT NULL THEN
    ALTER TABLE public."productsStockLocations"
      ADD CONSTRAINT fk_pslc_lot FOREIGN KEY (lot_id)
      REFERENCES public."productsStockLots"(lot_id) ON UPDATE CASCADE ON DELETE CASCADE;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS ux_pslc_stock_lot_location
  ON public."productsStockLocations" (product_stock_id, COALESCE(lot_id, 0), COALESCE(product_location_id, 0));
CREATE INDEX IF NOT EXISTS idx_pslc_lot ON public."productsStockLocations" (lot_id);
CREATE INDEX IF NOT EXISTS idx_pslc_location ON public."productsStockLocations" (product_location_id);

-- Local principal do produto dono do estoque: products.product_location_id
-- (se ativo e do mesmo produto); senão a 1ª localização ativa; senão NULL.
CREATE OR REPLACE FUNCTION public.stock_loc_target(p_stock_id bigint)
RETURNS bigint LANGUAGE sql STABLE AS $f$
  SELECT COALESCE(
    (SELECT pl.id::bigint
       FROM public."products" p
       JOIN public."productsLocations" pl
         ON pl.id = p.product_location_id AND pl.product_code = p.product_code
      WHERE p.product_stock_id = p_stock_id AND COALESCE(pl.is_active, true)
      ORDER BY p.product_id LIMIT 1),
    (SELECT pl.id::bigint
       FROM public."products" p
       JOIN public."productsLocations" pl ON pl.product_code = p.product_code
      WHERE p.product_stock_id = p_stock_id AND COALESCE(pl.is_active, true)
      ORDER BY p.product_id, pl.id LIMIT 1)
  );
$f$;

-- Aplica uma diferença (+ entra no principal, − sai na ordem de saída).
CREATE OR REPLACE FUNCTION public.stock_loc_apply(
  p_stock_id bigint, p_grade_id integer, p_lot_id bigint, p_delta numeric)
RETURNS void LANGUAGE plpgsql AS $f$
DECLARE
  v_target bigint;
  v_left   numeric := 0;
  v_take   numeric;
  r        record;
BEGIN
  IF p_stock_id IS NULL OR p_delta IS NULL OR p_delta = 0 THEN RETURN; END IF;
  v_target := public.stock_loc_target(p_stock_id);

  IF p_delta > 0 THEN
    UPDATE public."productsStockLocations"
       SET qty_on_hand = qty_on_hand + p_delta, product_grade_id = p_grade_id, updated_at = now()
     WHERE product_stock_id = p_stock_id
       AND COALESCE(lot_id, 0) = COALESCE(p_lot_id, 0)
       AND COALESCE(product_location_id, 0) = COALESCE(v_target, 0);
    IF NOT FOUND THEN
      INSERT INTO public."productsStockLocations"
        (product_stock_id, product_grade_id, lot_id, product_location_id, qty_on_hand)
      VALUES (p_stock_id, p_grade_id, p_lot_id, v_target, p_delta);
    END IF;
    RETURN;
  END IF;

  v_left := -p_delta;
  FOR r IN
    SELECT stock_location_id, qty_on_hand
      FROM public."productsStockLocations"
     WHERE product_stock_id = p_stock_id
       AND COALESCE(lot_id, 0) = COALESCE(p_lot_id, 0)
       AND qty_on_hand > 0
     ORDER BY (product_location_id IS NOT DISTINCT FROM v_target AND v_target IS NOT NULL) DESC,
              (product_location_id IS NULL) ASC,
              stock_location_id ASC
     FOR UPDATE
  LOOP
    EXIT WHEN v_left <= 0;
    v_take := LEAST(r.qty_on_hand, v_left);
    UPDATE public."productsStockLocations"
       SET qty_on_hand = qty_on_hand - v_take, updated_at = now()
     WHERE stock_location_id = r.stock_location_id;
    v_left := v_left - v_take;
  END LOOP;

  DELETE FROM public."productsStockLocations"
   WHERE product_stock_id = p_stock_id
     AND COALESCE(lot_id, 0) = COALESCE(p_lot_id, 0)
     AND qty_on_hand = 0;
END;
$f$;

CREATE OR REPLACE FUNCTION public.trg_stock_loc_from_lots()
RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE
  v_old numeric := 0;
  v_new numeric := 0;
BEGIN
  IF COALESCE(current_setting('erp.stock_loc_manual', true), '') = 'on' THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN NULL; -- linhas saem junto (FK ON DELETE CASCADE)
  END IF;

  IF TG_OP = 'UPDATE' AND COALESCE(OLD.is_active, true) AND OLD.deleted_at IS NULL THEN
    v_old := GREATEST(COALESCE(OLD.qty_on_hand, 0), 0);
  END IF;
  IF COALESCE(NEW.is_active, true) AND NEW.deleted_at IS NULL THEN
    v_new := GREATEST(COALESCE(NEW.qty_on_hand, 0), 0);
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- produto passou a ter lote: saldo "sem lote" deixa de valer
    DELETE FROM public."productsStockLocations"
     WHERE product_stock_id = NEW.product_stock_id AND lot_id IS NULL;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.product_stock_id IS DISTINCT FROM NEW.product_stock_id THEN
    DELETE FROM public."productsStockLocations" WHERE lot_id = NEW.lot_id;
    PERFORM public.stock_loc_apply(NEW.product_stock_id, NEW.product_grade_id, NEW.lot_id, v_new);
    RETURN NULL;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.product_grade_id IS DISTINCT FROM NEW.product_grade_id THEN
    UPDATE public."productsStockLocations" SET product_grade_id = NEW.product_grade_id
     WHERE lot_id = NEW.lot_id;
  END IF;

  PERFORM public.stock_loc_apply(NEW.product_stock_id, NEW.product_grade_id, NEW.lot_id, v_new - v_old);
  RETURN NULL;
END;
$f$;

CREATE OR REPLACE FUNCTION public.trg_stock_loc_from_stock()
RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE
  v_old numeric := 0;
  v_new numeric := 0;
BEGIN
  IF COALESCE(current_setting('erp.stock_loc_manual', true), '') = 'on' THEN
    RETURN NULL;
  END IF;
  -- com lote quem manda são os lotes (trigger acima)
  IF to_regclass('public."productsStockLots"') IS NOT NULL AND EXISTS (
    SELECT 1 FROM public."productsStockLots" WHERE product_stock_id = NEW.product_stock_id
  ) THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'UPDATE' THEN v_old := GREATEST(COALESCE(OLD.stock_qty, 0), 0); END IF;
  v_new := GREATEST(COALESCE(NEW.stock_qty, 0), 0);
  PERFORM public.stock_loc_apply(NEW.product_stock_id, NULL, NULL, v_new - v_old);
  RETURN NULL;
END;
$f$;

-- Confere e acerta: soma dos locais = saldo do lote (ou do produto sem lote).
CREATE OR REPLACE FUNCTION public.stock_loc_reconcile()
RETURNS integer LANGUAGE plpgsql AS $f$
DECLARE
  r       record;
  v_fixed integer := 0;
  v_lots  boolean := to_regclass('public."productsStockLots"') IS NOT NULL;
BEGIN
  PERFORM set_config('erp.stock_loc_manual', 'off', true);

  -- localização apagada: o saldo volta para a conta (cai no principal abaixo)
  DELETE FROM public."productsStockLocations" sl
   WHERE sl.product_location_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public."productsLocations" pl WHERE pl.id = sl.product_location_id);

  IF v_lots THEN
    DELETE FROM public."productsStockLocations" sl
     WHERE sl.lot_id IS NULL
       AND EXISTS (SELECT 1 FROM public."productsStockLots" l WHERE l.product_stock_id = sl.product_stock_id);

    FOR r IN
      SELECT l.lot_id, l.product_stock_id, l.product_grade_id,
             CASE WHEN COALESCE(l.is_active, true) AND l.deleted_at IS NULL
                  THEN GREATEST(COALESCE(l.qty_on_hand, 0), 0) ELSE 0 END AS eff,
             COALESCE(s.qty, 0) AS loc_qty
        FROM public."productsStockLots" l
        LEFT JOIN (SELECT lot_id, SUM(qty_on_hand) AS qty
                     FROM public."productsStockLocations" WHERE lot_id IS NOT NULL GROUP BY lot_id) s
          ON s.lot_id = l.lot_id
       WHERE CASE WHEN COALESCE(l.is_active, true) AND l.deleted_at IS NULL
                  THEN GREATEST(COALESCE(l.qty_on_hand, 0), 0) ELSE 0 END <> COALESCE(s.qty, 0)
    LOOP
      PERFORM public.stock_loc_apply(r.product_stock_id, r.product_grade_id, r.lot_id, r.eff - r.loc_qty);
      v_fixed := v_fixed + 1;
    END LOOP;
  END IF;

  FOR r IN
    SELECT ps.product_stock_id,
           GREATEST(COALESCE(ps.stock_qty, 0), 0) AS eff,
           COALESCE(s.qty, 0) AS loc_qty
      FROM public."productsStock" ps
      LEFT JOIN (SELECT product_stock_id, SUM(qty_on_hand) AS qty
                   FROM public."productsStockLocations" WHERE lot_id IS NULL GROUP BY product_stock_id) s
        ON s.product_stock_id = ps.product_stock_id
     WHERE (NOT v_lots OR NOT EXISTS (
              SELECT 1 FROM public."productsStockLots" l WHERE l.product_stock_id = ps.product_stock_id))
       AND GREATEST(COALESCE(ps.stock_qty, 0), 0) <> COALESCE(s.qty, 0)
  LOOP
    PERFORM public.stock_loc_apply(r.product_stock_id, NULL, NULL, r.eff - r.loc_qty);
    v_fixed := v_fixed + 1;
  END LOOP;

  RETURN v_fixed;
END;
$f$;
`;

const TRIGGERS = `
DO $$
BEGIN
  IF to_regclass('public."productsStockLots"') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_stock_loc_from_lots') THEN
    EXECUTE 'CREATE TRIGGER trg_stock_loc_from_lots
             AFTER INSERT OR UPDATE OF qty_on_hand, is_active, deleted_at, product_grade_id, product_stock_id
             ON public."productsStockLots"
             FOR EACH ROW EXECUTE FUNCTION public.trg_stock_loc_from_lots()';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_stock_loc_from_stock') THEN
    EXECUTE 'CREATE TRIGGER trg_stock_loc_from_stock
             AFTER INSERT OR UPDATE OF stock_qty
             ON public."productsStock"
             FOR EACH ROW EXECUTE FUNCTION public.trg_stock_loc_from_stock()';
  END IF;
END $$;
`;

let ensured = null;

/** Cria tabela, funções e gatilhos (idempotente) e acerta diferenças. */
export async function ensureStockLocationsSchema({ reconcile = true } = {}) {
  if (!ensured) {
    ensured = (async () => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('SELECT pg_advisory_xact_lock(2026122010)');
        await client.query(DDL);
        await client.query(TRIGGERS);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        ensured = null;
        throw err;
      } finally {
        client.release();
      }
    })();
  }
  await ensured;
  if (!reconcile) return { ok: true, fixed: 0 };
  return { ok: true, fixed: await reconcileStockLocations() };
}

export async function reconcileStockLocations() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(2026122011)');
    const { rows } = await client.query('SELECT public.stock_loc_reconcile() AS fixed');
    await client.query('COMMIT');
    return Number(rows[0]?.fixed || 0);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function isStockLocationsInstalled() {
  const { rows } = await pool.query(`SELECT to_regclass('public."productsStockLocations"') AS t`);
  return Boolean(rows[0]?.t);
}
