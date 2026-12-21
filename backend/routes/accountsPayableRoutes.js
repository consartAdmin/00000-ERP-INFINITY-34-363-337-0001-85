// ╔══════════════════════════════════════════════════════════════════════╗
// ║ accountsPayableRoutes.js — Express Routes                           ║
// ║ CONSART ERP — Rotas /api/accounts-payable                           ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { Router } from 'express';

import {
  listAccountsPayable,
  exportAccountsPayablePdf,
  exportAccountsPayableExcel,
  getAccountsPayable,
  createAccountsPayable,
  updateAccountsPayable,
  deleteAccountsPayable,
  payAccountsPayable,
  payDebtAccountsPayable,
  syncDebtsAccountsPayable,
  deleteAccountsPayableBatch,
  updateAccountsPayableDigitableLine,
  getAccountsPayableAttachments,
  createAccountsPayableFromNfeEntry,
  signAccountsPayableAttachmentUpload,
  confirmAccountsPayableAttachmentUpload,
  downloadAccountsPayableAttachment,
  signReadAccountsPayableAttachment,
  countAccountsPayableAttachments,
  deleteAccountsPayableAttachment,
  diagAccountsPayableUpload
} from '../controllers/accountsPayableController.js';
import { nfeLookup, nfeRequestXml, createPayablesFromNfeKey } from '../controllers/nfePayablesController.js';

const router = Router();

// Exportacoes e rotas fixas devem ficar antes de /:id.
router.get('/accounts-payable/export/pdf', exportAccountsPayablePdf);
router.get('/accounts-payable/export/excel', exportAccountsPayableExcel);
router.post('/accounts-payable/from-nfe-entry', createAccountsPayableFromNfeEntry);
router.get('/accounts-payable/sync-debts', syncDebtsAccountsPayable);
router.post('/accounts-payable/delete-batch', deleteAccountsPayableBatch);

router.get('/accounts-payable', listAccountsPayable);
router.post('/accounts-payable', createAccountsPayable);

// Upload direto no GCS por URL assinada.
router.post('/upload/accounts-payable/anexo/sign', signAccountsPayableAttachmentUpload);
router.post('/upload/accounts-payable/anexo/confirm', confirmAccountsPayableAttachmentUpload);
router.get('/upload/accounts-payable/anexo/sign-read', signReadAccountsPayableAttachment);
router.get('/upload/accounts-payable/diag', diagAccountsPayableUpload);

// Conta e pagamento.
// App Financeiro: contas a pagar pela DANFE (antes de /:id)
router.get('/accounts-payable/nfe-lookup/:key', nfeLookup);
router.post('/accounts-payable/nfe-lookup/:key/request-xml', nfeRequestXml);
router.post('/accounts-payable/from-nfe-key', createPayablesFromNfeKey);

router.get('/accounts-payable/:id', getAccountsPayable);
router.put('/accounts-payable/:id', updateAccountsPayable);
router.delete('/accounts-payable/:id', deleteAccountsPayable);
router.put('/accounts-payable/:id/digitable-line', updateAccountsPayableDigitableLine);
router.post('/accounts-payable/:id/pay', payAccountsPayable);
router.post('/accounts-payable/:id/pay-debt', payDebtAccountsPayable);

// Os dois nomes permanecem por compatibilidade.
router.get('/accounts-payable/:id/attachments', getAccountsPayableAttachments);
router.get('/accounts-payable/:id/anexos', getAccountsPayableAttachments);
router.get('/accounts-payable/:id/anexos/count', countAccountsPayableAttachments);
router.get(
  '/accounts-payable/:id/anexos/:attachmentId/download',
  downloadAccountsPayableAttachment
);
router.delete(
  '/accounts-payable/:id/anexos/:attachmentId',
  deleteAccountsPayableAttachment
);

export default router;
