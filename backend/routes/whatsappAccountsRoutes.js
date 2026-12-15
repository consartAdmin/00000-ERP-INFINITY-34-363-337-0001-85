// ╔══════════════════════════════════════════════════════════════════════╗
// ║ whatsappAccountsRoutes.js — /api/whatsapp/accounts (ESM)             ║
// ║ Painel: só admin. by-cnpj: usuário logado ou chave de serviço.       ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { Router } from 'express';
import { requireAuth } from '../middleware/authMiddleware.js';
import { requireAdmin } from '../middleware/requireAdmin.js';
import ctrl, { hasServiceKey } from '../controllers/whatsappAccountsController.js';

const router = Router();

const wrap = (handler) => (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  return Promise.resolve(handler(req, res, next)).catch((error) => {
    console.error('[whatsappAccountsRoutes]', error);
    if (!res.headersSent) res.status(500).json({ ok: false, error: 'Erro nas contas de WhatsApp.' });
  });
};

// Cópias de cliente chegam com a chave de serviço; o resto precisa de login.
function serviceKeyOrAuth(req, res, next) {
  if (hasServiceKey(req)) {
    req.whatsappService = true;
    return next();
  }
  return requireAuth(req, res, next);
}

router.get('/by-cnpj/:cnpj', serviceKeyOrAuth, wrap(ctrl.getByCnpj));

router.use(requireAuth, requireAdmin);
router.get('/customer-lookup', wrap(ctrl.customerLookup));
router.get('/', wrap(ctrl.listAccounts));
router.post('/', wrap(ctrl.createAccount));
router.get('/:id', wrap(ctrl.getAccount));
router.put('/:id', wrap(ctrl.updateAccount));
router.delete('/:id', wrap(ctrl.deleteAccount));
router.post('/:id/test', wrap(ctrl.testAccount));

export default router;
