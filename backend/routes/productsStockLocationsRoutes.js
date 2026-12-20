// ╔══════════════════════════════════════════════════════════════════════╗
// ║ productsStockLocationsRoutes.js — Estoque por Localização            ║
// ║ Base: /api/products-stock-locations                                 ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { Router } from 'express';

import {
  byProduct,
  exportList,
  filters,
  list,
  status,
} from '../controllers/productsStockLocationsController.js';

const router = Router();

router.get('/status', status);
router.get('/filters', filters);
router.get('/export', exportList);
router.get('/product/:code', byProduct);
router.get('/', list);

export default router;
