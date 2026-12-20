// ╔══════════════════════════════════════════════════════════════════════╗
// ║ productsStockLocationsRoutes.js — Estoque por Localização            ║
// ║ Base: /api/products-stock-locations                                 ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { Router } from 'express';

import {
  atLocation,
  byProduct,
  destinations,
  locationByBarcode,
  transfer,
  exportList,
  filters,
  list,
  status,
} from '../controllers/productsStockLocationsController.js';

const router = Router();

router.get('/status', status);
router.get('/filters', filters);
router.get('/export', exportList);
router.get('/product/:code/destinations', destinations);
router.get('/product/:code/at-location', atLocation);
router.get('/product/:code', byProduct);
router.get('/location/:barcode', locationByBarcode);
router.post('/transfer', transfer);
router.get('/', list);

export default router;
