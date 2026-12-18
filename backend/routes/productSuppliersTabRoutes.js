// ╔══════════════════════════════════════════════════════════════════════╗
// ║ productSuppliersTabRoutes.js — Fornecedores do produto (aba)        ║
// ║ GET /api/products-supplier-links/:product_code                      ║
// ║ PUT /api/products-supplier-links/:product_code                      ║
// ║     { items:[{ supplier_id, supplier_product_code, is_primary }] }  ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { Router } from 'express';
import { listProductSuppliers, saveProductSuppliers } from '../services/productSuppliersTab.js';

const router = Router();

function sendError(res, error, scope) {
  const status = Number(error?.status || error?.statusCode) || 500;
  if (status >= 500) console.error(`[productSuppliersTab.${scope}]`, error);
  return res.status(status).json({
    ok: false,
    code: error?.code || 'PRODUCT_SUPPLIERS_ERROR',
    error: error?.message || 'Erro nos fornecedores do produto.',
  });
}

router.get('/:product_code', async (req, res) => {
  try {
    const data = await listProductSuppliers(req.params.product_code);
    return res.json({ ok: true, data });
  } catch (error) {
    return sendError(res, error, 'get');
  }
});

router.put('/:product_code', async (req, res) => {
  try {
    const data = await saveProductSuppliers(req.params.product_code, req.body?.items);
    return res.json({ ok: true, data });
  } catch (error) {
    return sendError(res, error, 'put');
  }
});

export default router;
