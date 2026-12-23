// ╔══════════════════════════════════════════════════════════════════════════╗
// ║ inboundCost.repository.js — CONSART ERP | Notas de Entrada              ║
// ║ Composição do custo: colunas do CT-e, parâmetros e leitura do XML CT-e   ║
// ╚══════════════════════════════════════════════════════════════════════════╝

'use strict';

import { parseStringPromise } from 'xml2js';

import { TB_INVOICES, TB_III, q } from './_shared.js';
import {
  DEFAULT_COST_SETTINGS,
  normalizeCostSettings,
} from '../../public/inboundInvoices/js/inboundInvoices.cost.js';

const TB_COST_SETTINGS = 'public."inboundCostSettings"';

export const CTE_HEADER_COLUMNS = Object.freeze([
  'cte_access_key',
  'cte_number',
  'cte_carrier_name',
  'cte_carrier_tax_id',
  'cte_total_value',
  'cte_freight_value',
  'cte_apportion',
  // Outras despesas digitadas na nota (rateadas como o CT-e)
  'manual_other_expenses',
  // DIFAL da compra de outro estado: CALC | GUIDE (valor da guia) | NONE
  'difal_mode',
  'difal_guide_value',
  // Operação de entrada (engrenagem): plano de contas, grupo... do Contas a Pagar
  'operation_code',
]);

/**
 * Alíquota interna de ICMS de cada produto (perfil fiscal do cadastro fiscal atual).
 * Falha aqui não pode travar a nota: devolve mapa vazio e o DIFAL usa a alíquota padrão.
 * @returns {Promise<Map<string, number>>} product_code → icms_rate
 */
export async function loadInternalIcmsRates(productCodes = [], client = null) {
  const codes = [...new Set((productCodes || []).map((c) => String(c || '').trim()).filter(Boolean))];
  const out = new Map();
  if (!codes.length) return out;
  const runner = client || { query: q };
  try {
    if (client) await client.query('SAVEPOINT sp_internal_icms');
    const r = await runner.query(
      `SELECT DISTINCT ON (pf.product_code) pf.product_code, fp.icms_rate
         FROM public."productsFiscalV2" pf
         JOIN public."fiscalClassificationV2" fc ON fc.fiscal_classification_id = pf.fiscal_classification_id
         LEFT JOIN public."fiscalProfileV2" fp ON fp.fiscal_profile_id = fc.fiscal_profile_id
        WHERE pf.product_code = ANY($1::text[])
          AND pf.is_current IS NOT FALSE
          AND pf.is_active IS NOT FALSE
        ORDER BY pf.product_code, pf.products_fiscal_id DESC`,
      [codes]
    );
    if (client) await client.query('RELEASE SAVEPOINT sp_internal_icms');
    for (const row of r.rows) {
      const n = Number(row.icms_rate);
      if (Number.isFinite(n) && n > 0) out.set(String(row.product_code).trim(), n);
    }
  } catch (err) {
    if (client) await client.query('ROLLBACK TO SAVEPOINT sp_internal_icms').catch(() => {});
    console.warn('[INBOUND][DIFAL] Alíquota interna do cadastro fiscal indisponível:', err?.message);
  }
  return out;
}


let ensurePromise = null;

/** Cria (uma vez por processo) as colunas e a tabela de parâmetros do custo. */
export function ensureCostColumns() {
  ensurePromise ??= (async () => {
    await q(`ALTER TABLE ${TB_INVOICES}
      ADD COLUMN IF NOT EXISTS cte_access_key VARCHAR(44),
      ADD COLUMN IF NOT EXISTS cte_number VARCHAR(20),
      ADD COLUMN IF NOT EXISTS cte_carrier_name VARCHAR(160),
      ADD COLUMN IF NOT EXISTS cte_carrier_tax_id VARCHAR(20),
      ADD COLUMN IF NOT EXISTS cte_total_value NUMERIC(15,2),
      ADD COLUMN IF NOT EXISTS cte_freight_value NUMERIC(15,2) DEFAULT 0,
      ADD COLUMN IF NOT EXISTS cte_apportion VARCHAR(10),
      ADD COLUMN IF NOT EXISTS manual_other_expenses NUMERIC(15,2) DEFAULT 0,
      ADD COLUMN IF NOT EXISTS difal_mode VARCHAR(10),
      ADD COLUMN IF NOT EXISTS difal_guide_value NUMERIC(15,2),
      ADD COLUMN IF NOT EXISTS operation_code VARCHAR(30)`);

    await q(`ALTER TABLE ${TB_III}
      ADD COLUMN IF NOT EXISTS cte_freight_share NUMERIC(15,4),
      ADD COLUMN IF NOT EXISTS final_total_cost NUMERIC(15,4),
      ADD COLUMN IF NOT EXISTS final_unit_cost NUMERIC(18,6),
      ADD COLUMN IF NOT EXISTS cost_breakdown JSONB`);

    await q(`CREATE TABLE IF NOT EXISTS ${TB_COST_SETTINGS} (
      id SMALLINT PRIMARY KEY DEFAULT 1,
      settings JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by TEXT
    )`);
  })().catch((err) => {
    ensurePromise = null;
    throw err;
  });
  return ensurePromise;
}

export async function getCostSettings(client = null) {
  await ensureCostColumns();
  const runner = client || { query: q };
  const r = await runner.query(`SELECT settings FROM ${TB_COST_SETTINGS} WHERE id = 1`);
  return normalizeCostSettings(r.rows[0]?.settings || DEFAULT_COST_SETTINGS);
}

/**
 * UF da empresa para o DIFAL: a do parâmetro; senão a da empresa (enterprises)
 * com o CNPJ do destinatário; senão a da primeira empresa ativa.
 */
export async function resolveCompanyUf(settings = null, recipient = '', client = null) {
  const fixed = String(settings?.company_uf || '').trim().toUpperCase();
  if (fixed) return fixed;
  const runner = client || { query: q };
  try {
    if (client) await client.query('SAVEPOINT sp_company_uf');
    const r = await runner.query(
      `SELECT UPPER(TRIM(state)) AS uf
         FROM enterprises
        WHERE COALESCE(is_active, true) = true
          AND NULLIF(TRIM(state), '') IS NOT NULL
        ORDER BY (regexp_replace(COALESCE(cnpj, ''), '\\D', '', 'g') = $1) DESC, id ASC
        LIMIT 1`,
      [String(recipient || '').replace(/\D/g, '')]
    );
    if (client) await client.query('RELEASE SAVEPOINT sp_company_uf');
    return r.rows[0]?.uf || '';
  } catch (err) {
    if (client) await client.query('ROLLBACK TO SAVEPOINT sp_company_uf').catch(() => {});
    console.warn('[INBOUND][DIFAL] UF da empresa indisponível:', err?.message);
    return '';
  }
}

export async function saveCostSettings(raw, userName = null) {
  await ensureCostColumns();
  const settings = normalizeCostSettings(raw);
  await q(
    `INSERT INTO ${TB_COST_SETTINGS} (id, settings, updated_at, updated_by)
     VALUES (1, $1::jsonb, NOW(), $2)
     ON CONFLICT (id) DO UPDATE
       SET settings = EXCLUDED.settings, updated_at = NOW(), updated_by = EXCLUDED.updated_by`,
    [JSON.stringify(settings), userName]
  );
  return settings;
}

function first(node) {
  return Array.isArray(node) ? node[0] : node;
}

function text(node) {
  const v = first(node);
  if (v === undefined || v === null) return '';
  if (typeof v === 'object') return String(v._ ?? '').trim();
  return String(v).trim();
}

function money(node) {
  const n = Number(String(text(node)).replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

function findInfCte(parsed) {
  const root = parsed?.cteProc || parsed?.CTeProc || parsed;
  const cte = first(root?.CTe) || first(parsed?.CTe);
  return first(cte?.infCte) || null;
}

/** Lê o XML do CT-e: valor da prestação, carga, transportadora e NF-es citadas. */
export async function parseCteXml(xmlContent) {
  const parsed = await parseStringPromise(xmlContent, { explicitArray: true, trim: true });
  const inf = findInfCte(parsed);
  if (!inf) {
    const e = new Error('O arquivo não é um XML de CT-e (infCte não encontrado).');
    e.code = 'INFCTE_NOT_FOUND';
    throw e;
  }

  const root = parsed?.cteProc || parsed?.CTeProc || {};
  const protKey = text(first(first(root?.protCTe)?.infProt)?.chCTe);
  const idKey = String(inf?.$?.Id || '').replace(/\D/g, '');
  const ide = first(inf.ide) || {};
  const emit = first(inf.emit) || {};
  const vPrest = first(inf.vPrest) || {};
  const norm = first(inf.infCTeNorm) || {};
  const carga = first(norm.infCarga) || {};
  const infDoc = first(norm.infDoc) || {};

  const nfeKeys = (infDoc.infNFe || [])
    .map((n) => text(n?.chave).replace(/\D/g, ''))
    .filter((k) => k.length === 44);

  return {
    cte_access_key: (protKey || idKey || '').replace(/\D/g, '').slice(0, 44) || null,
    cte_number: text(ide.nCT) || null,
    cte_carrier_name: text(emit.xNome) || null,
    cte_carrier_tax_id: text(emit.CNPJ) || text(emit.CPF) || null,
    cte_total_value: money(vPrest.vTPrest),
    cargo_value: money(carga.vCarga),
    nfe_keys: Array.from(new Set(nfeKeys)),
  };
}

/** Totais (vNF) das notas de entrada já importadas, por chave. */
export async function findInvoiceTotalsByKeys(keys = []) {
  const list = (keys || []).filter(Boolean);
  if (!list.length) return {};
  const r = await q(
    `SELECT access_key, total_amount FROM ${TB_INVOICES} WHERE access_key = ANY($1::text[])`,
    [list]
  );
  const out = {};
  for (const row of r.rows) out[String(row.access_key)] = Number(row.total_amount || 0);
  return out;
}
