// ╔══════════════════════════════════════════════════════════════════╗
// ║ inboundFiscalCheckController.js — Notas de Entrada (Inbound)     ║
// ║ POST /api/inbound-invoices/fiscal-check                          ║
// ║ Body: { items: [{ product_code, ncm }] }                         ║
// ║ Devolve o vínculo fiscal atual de cada produto e as              ║
// ║ classificações fiscais ativas de cada NCM da nota.               ║
// ╚══════════════════════════════════════════════════════════════════╝

'use strict';

import { getInboundFiscalCheck } from '../repositories/inboundInvoices/fiscalCheck.repository.js';
import { queueErrorEmail } from '../errorEmailReporter.js';

export async function inboundFiscalCheckCtrl(req, res) {
  const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 1000) : [];
  try {
    const data = await getInboundFiscalCheck(items);
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true, data });
  } catch (err) {
    console.error('[INBOUND][FISCAL_CHECK][ERROR]', err);
    queueErrorEmail('INBOUND_FISCAL_CHECK_ERROR', {
      module: 'controllers/inboundFiscalCheckController.js',
      err: { name: err?.name, message: err?.message, code: err?.code, stack: err?.stack },
    });
    return res.status(500).json({ ok: false, error: 'Erro ao consultar a situação fiscal dos itens.' });
  }
}

export default inboundFiscalCheckCtrl;
