// ╔══════════════════════════════════════════════════════════════╗
// ║ FILE: servicesConsartRoutes.js                               ║
// ║ MODULE: Cadastro de serviços (CONSART ERP)                   ║
// ║ BASE: /api/services-consart                                  ║
// ╚══════════════════════════════════════════════════════════════╝

'use strict';

import { Router } from 'express';
import { requireAuth } from '../middleware/authMiddleware.js';
import {
  list,
  categories,
  categoryTree,
  createCategory,
  plans,
  createPlan,
  updatePlan,
  getById,
  create,
  update,
  remove,
} from '../controllers/servicesConsartController.js';

const router = Router();

// Montado em /api/services-consart: protege só este módulo
router.use(requireAuth);

router.get('/', list);
router.get('/categories', categories);
router.get('/category-tree', categoryTree);
router.post('/category-tree', createCategory);
router.get('/plans', plans);
router.post('/plans', createPlan);
router.put('/plans/:id', updatePlan);
router.get('/:id', getById);
router.post('/', create);
router.put('/:id', update);
router.delete('/:id', remove);

export default router;
