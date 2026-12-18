// ╔══════════════════════════════════════════════════════════════════════╗
// ║ productsCompositionRoutes.js — Produto industrializado (composição) ║
// ║ GET  /api/products-composition/:product_code                        ║
// ║ PUT  /api/products-composition/:product_code  { items:[{product_code, quantity}] } ║
// ║ POST /api/products-composition/recalculate   (todos os custos)      ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { Router } from 'express';
import {
  getComposition,
  saveComposition,
  recalculateCompositeCosts,
  getComponentInfo,
  listCompositeProducts,
} from '../services/productComposition.js';

const router = Router();

function sendError(res, error, scope) {
  const status = Number(error?.status || error?.statusCode) || 500;
  if (status >= 500) console.error(`[productsComposition.${scope}]`, error);
  return res.status(status).json({
    ok: false,
    code: error?.code || 'COMPOSITION_ERROR',
    error: error?.message || 'Erro na composição do produto.',
  });
}

router.post('/recalculate', async (req, res) => {
  try {
    const updated = await recalculateCompositeCosts();
    return res.json({ ok: true, updated });
  } catch (error) {
    return sendError(res, error, 'recalculate');
  }
});

router.get('/', async (req, res) => {
  try {
    const rows = await listCompositeProducts();
    return res.json({ ok: true, rows });
  } catch (error) {
    return sendError(res, error, 'list');
  }
});

router.get('/component/:product_code', async (req, res) => {
  try {
    const data = await getComponentInfo(req.params.product_code);
    return res.json({ ok: true, data });
  } catch (error) {
    return sendError(res, error, 'component');
  }
});

router.get('/:product_code', async (req, res) => {
  try {
    const data = await getComposition(req.params.product_code);
    return res.json({ ok: true, data });
  } catch (error) {
    return sendError(res, error, 'get');
  }
});

router.put('/:product_code', async (req, res) => {
  try {
    const data = await saveComposition(req.params.product_code, req.body?.items || []);
    return res.json({ ok: true, data });
  } catch (error) {
    return sendError(res, error, 'save');
  }
});

export default router;
