// ╔══════════════════════════════════════════════════════════════════╗
// ║ inboundLmRefController.js — Notas de Entrada (Inbound)           ║
// ║ GET/POST /api/inbound-invoices/lm-ref                            ║
// ║ Vínculo código do fornecedor (cProd) x fornecedor x produto      ║
// ║ CONSART ERP | ESM                                                ║
// ╚══════════════════════════════════════════════════════════════════╝

'use strict';

import { getItemLmRef, saveItemLmRef } from '../repositories/inboundInvoices/itemLmRef.repository.js';
import { queueErrorEmail } from '../errorEmailReporter.js';

function sendError(res, err, tag) {
  const status = Number(err?.status || err?.statusCode) || 500;
  if (status >= 500) {
    console.error(`[INBOUND][LM_REF][${tag}]`, err);
    queueErrorEmail('INBOUND_LM_REF_ERROR', {
      module: 'controllers/inboundLmRefController.js',
      status,
      err: { name: err?.name, message: err?.message, code: err?.code, stack: err?.stack },
    });
  }
  return res.status(status).json({
    ok: false,
    error: status >= 500 ? 'Erro ao gravar o vínculo do produto.' : err.message,
    code: err?.code,
  });
}

export async function getItemLmRefCtrl(req, res) {
  try {
    const data = await getItemLmRef({
      supplierId: req.query.supplier_id,
      issuerTaxId: req.query.issuer_tax_id,
      nfProductCode: req.query.nf_product_code,
    });
    return res.json({ ok: true, data });
  } catch (err) {
    return sendError(res, err, 'GET');
  }
}

export async function saveItemLmRefCtrl(req, res) {
  const body = req.body || {};
  try {
    const data = await saveItemLmRef({
      supplierId: body.supplier_id,
      issuerTaxId: body.issuer_tax_id,
      nfProductCode: body.nf_product_code,
      productCode: body.product_code,
      description: body.description,
    });
    return res.status(data.created ? 201 : 200).json({ ok: true, data });
  } catch (err) {
    return sendError(res, err, 'SAVE');
  }
}
