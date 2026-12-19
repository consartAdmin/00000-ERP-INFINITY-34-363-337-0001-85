// ╔══════════════════════════════════════════════════════════════════════════╗
// ║ fiscalCheck.repository.js — CONSART ERP | Notas de Entrada              ║
// ║ Situação fiscal dos itens: vínculo atual do produto (productsFiscalV2)  ║
// ║ e classificações ativas por NCM (fiscalClassificationV2).               ║
// ╚══════════════════════════════════════════════════════════════════════════╝

'use strict';

import { q } from './_shared.js';

const digits = (value) => String(value ?? '').replace(/\D/g, '');

/**
 * @param {{ product_code?: string, ncm?: string }[]} items
 * @returns {{ links: Record<string, object>, byNcm: Record<string, object[]> }}
 */
export async function getInboundFiscalCheck(items = []) {
  const list = Array.isArray(items) ? items : [];
  const productCodes = [...new Set(list
    .map((item) => String(item?.product_code ?? '').trim())
    .filter(Boolean))];
  const ncms = [...new Set(list
    .map((item) => digits(item?.ncm))
    .filter((ncm) => ncm.length === 8))];

  const links = {};
  const byNcm = Object.fromEntries(ncms.map((ncm) => [ncm, []]));

  if (productCodes.length) {
    const { rows } = await q(
      `SELECT DISTINCT ON (pf.product_code)
              pf.product_code,
              fc.fiscal_classification_id,
              fc.classification_name,
              regexp_replace(COALESCE(fc.ncm_code, ''), '[^0-9]', '', 'g') AS ncm_code,
              fc.cest_code,
              fc.is_active AS classification_active
         FROM public."productsFiscalV2" pf
         JOIN public."fiscalClassificationV2" fc
           ON fc.fiscal_classification_id = pf.fiscal_classification_id
        WHERE pf.product_code = ANY($1::text[])
          AND pf.is_current = true
          AND pf.is_active = true
        ORDER BY pf.product_code, pf.version DESC NULLS LAST`,
      [productCodes]
    );
    rows.forEach((row) => { links[row.product_code] = row; });
  }

  if (ncms.length) {
    const { rows } = await q(
      `SELECT fc.fiscal_classification_id,
              fc.classification_name,
              regexp_replace(fc.ncm_code, '[^0-9]', '', 'g') AS ncm_code,
              fc.cest_code,
              fc.fiscal_profile_id,
              fp.profile_name
         FROM public."fiscalClassificationV2" fc
         LEFT JOIN public."fiscalProfileV2" fp
           ON fp.fiscal_profile_id = fc.fiscal_profile_id
        WHERE fc.is_active = true
          AND regexp_replace(fc.ncm_code, '[^0-9]', '', 'g') = ANY($1::text[])
        ORDER BY fc.classification_name`,
      [ncms]
    );
    rows.forEach((row) => { (byNcm[row.ncm_code] ||= []).push(row); });
  }

  return { links, byNcm };
}
