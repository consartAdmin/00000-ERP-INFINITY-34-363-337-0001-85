// ╔══════════════════════════════════════════════════════════════════════╗
// ║ purchasingRoutes.js — /api/purchasing (Compras)                      ║
// ║ Telas: public/purchaseQuotations (cotações) e                        ║
// ║        public/purchaseOrders (ordens de compra)                      ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { Router } from 'express';
import { requireAuth } from '../middleware/authMiddleware.js';
import c from '../controllers/purchasingController.js';

const router = Router();
router.use(requireAuth);
router.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

/* buscas */
router.get('/products/search', c.searchProducts);
router.get('/products/by-ids', c.productsByIds);
router.get('/products/below-minimum', c.belowMinimum);
router.get('/products/replenishment', c.replenishment);
router.get('/suppliers/search', c.searchSuppliers);
router.post('/suppliers/suggest', c.suggestSuppliers);

/* cotações */
router.get('/quotations', c.listQuotations);
router.post('/quotations', c.createQuotation);
router.get('/quotations/:id(\\d+)', c.getQuotation);
router.put('/quotations/:id(\\d+)', c.saveQuotation);
router.delete('/quotations/:id(\\d+)', c.deleteQuotation);
router.post('/quotations/:id(\\d+)/status', c.setQuotationStatus);
router.post('/quotations/:id(\\d+)/duplicate', c.duplicateQuotation);
router.post('/quotations/:id(\\d+)/generate-orders', c.generateOrders);
router.get('/quotations/:id(\\d+)/request-pdf', c.quotationRequestPdf);
router.get('/quotations/:id(\\d+)/comparison-pdf', c.comparisonPdf);
router.get('/quotations/:id(\\d+)/request-email', c.quotationRequestEmailDefaults);
router.post('/quotations/:id(\\d+)/request-email', c.sendQuotationRequestEmail);
router.post('/quotations/:id(\\d+)/request-sent', c.markRequestSent);

/* ordens de compra */
router.get('/orders', c.listOrders);
router.get('/orders/export', c.exportOrders);
router.post('/orders', c.createOrder);
router.get('/orders/:id(\\d+)', c.getOrder);
router.put('/orders/:id(\\d+)', c.updateOrder);
router.delete('/orders/:id(\\d+)', c.deleteOrder);
router.post('/orders/:id(\\d+)/status', c.setOrderStatus);
router.get('/orders/:id(\\d+)/pdf', c.orderPdf);
router.get('/orders/:id(\\d+)/email', c.orderEmailDefaultsCtrl);
router.post('/orders/:id(\\d+)/email', c.sendOrderEmail);
router.get('/orders/:id(\\d+)/inbound-invoices', c.inboundCandidates);
router.post('/orders/:id(\\d+)/inbound-invoices', c.linkInbound);
router.delete('/orders/:id(\\d+)/inbound-invoices/:inboundId(\\d+)', c.unlinkInbound);

export default router;
