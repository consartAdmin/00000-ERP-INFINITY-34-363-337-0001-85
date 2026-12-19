// ╔══════════════════════════════════════════════════════════════════════════╗
// ║ itemLmRef.repository.js — CONSART ERP | Notas de Entrada                ║
// ║ Vínculo do item da NF-e: código do fornecedor (cProd) x fornecedor x    ║
// ║ produto do cadastro (tabela productsLmRef). As próximas notas do mesmo  ║
// ║ fornecedor já chegam com o produto vinculado.                           ║
// ╚══════════════════════════════════════════════════════════════════════════╝

'use strict';

import { pool, TB_PRODUCTS_LM_REF } from './_shared.js';

const onlyDigits = (v) => String(v ?? '').replace(/\D/g, '');

function httpError(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

async function findSupplier(client, { supplierId, issuerTaxId }) {
  const id = Number(supplierId);
  if (Number.isSafeInteger(id) && id > 0) {
    const { rows } = await client.query(
      'SELECT supplier_id, name, tax_id FROM public."suppliers" WHERE supplier_id = $1 LIMIT 1',
      [id],
    );
    return rows[0] || null;
  }
  const taxId = onlyDigits(issuerTaxId);
  if (!taxId) return null;
  const { rows } = await client.query(
    `SELECT supplier_id, name, tax_id
       FROM public."suppliers"
      WHERE regexp_replace(COALESCE(tax_id, ''), '\\D', '', 'g') = $1
      ORDER BY supplier_id
      LIMIT 1`,
    [taxId],
  );
  return rows[0] || null;
}

async function findMapping(client, supplierId, nfProductCode) {
  const { rows } = await client.query(
    `SELECT r.product_lm_ref_id, r.nf_product_code, r.product_code, r.description,
            r.is_active, r.updated_at, p.description AS product_description
       FROM ${TB_PRODUCTS_LM_REF} r
       LEFT JOIN public.products p ON p.product_code = r.product_code
      WHERE r.supplier_id = $1
        AND BTRIM(r.nf_product_code) = $2
      ORDER BY r.is_active DESC, r.product_lm_ref_id DESC
      LIMIT 1`,
    [supplierId, nfProductCode],
  );
  return rows[0] || null;
}

/** Fornecedor da nota + vínculo já gravado para o cProd (se houver). */
export async function getItemLmRef({ supplierId, issuerTaxId, nfProductCode } = {}) {
  const code = String(nfProductCode ?? '').trim();
  const supplier = await findSupplier(pool, { supplierId, issuerTaxId });
  if (!supplier || !code) return { supplier, mapping: null };
  return { supplier, mapping: await findMapping(pool, supplier.supplier_id, code) };
}

/** Cria ou atualiza o vínculo cProd x fornecedor x produto. */
export async function saveItemLmRef({ supplierId, issuerTaxId, nfProductCode, productCode, description } = {}) {
  const code = String(nfProductCode ?? '').trim();
  const sku = String(productCode ?? '').trim();
  if (!code) throw httpError(400, 'LM_REF_NF_CODE_REQUIRED', 'Código do produto na NF-e não informado.');
  if (!sku) throw httpError(400, 'LM_REF_PRODUCT_REQUIRED', 'Selecione o produto do cadastro.');

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const supplier = await findSupplier(client, { supplierId, issuerTaxId });
    if (!supplier) {
      throw httpError(404, 'LM_REF_SUPPLIER_NOT_FOUND',
        'Fornecedor da nota não está cadastrado. Cadastre o fornecedor (CNPJ do emitente) e tente de novo.');
    }

    const { rows: prod } = await client.query(
      'SELECT product_code, description FROM public.products WHERE product_code = $1 LIMIT 1',
      [sku],
    );
    if (!prod[0]) throw httpError(404, 'LM_REF_PRODUCT_NOT_FOUND', `Produto ${sku} não encontrado no cadastro.`);

    const desc = String(description ?? '').trim() || prod[0].description || code;
    const existing = await findMapping(client, supplier.supplier_id, code);

    let row;
    if (existing) {
      ({ rows: [row] } = await client.query(
        `UPDATE ${TB_PRODUCTS_LM_REF}
            SET product_code = $2, description = $3, is_active = TRUE, updated_at = NOW()
          WHERE product_lm_ref_id = $1
          RETURNING product_lm_ref_id, nf_product_code, product_code, description`,
        [existing.product_lm_ref_id, sku, desc],
      ));
    } else {
      ({ rows: [row] } = await client.query(
        `INSERT INTO ${TB_PRODUCTS_LM_REF} (supplier_id, nf_product_code, product_code, description, is_active)
         VALUES ($1, $2, $3, $4, TRUE)
         RETURNING product_lm_ref_id, nf_product_code, product_code, description`,
        [supplier.supplier_id, code, sku, desc],
      ));
    }

    await client.query('COMMIT');
    return {
      supplier,
      mapping: { ...row, product_description: prod[0].description },
      created: !existing,
      previous_product_code: existing?.product_code ?? null,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
