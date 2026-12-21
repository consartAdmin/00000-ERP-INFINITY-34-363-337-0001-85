// ╔════════════════════════════════════════════════════════════════════╗
// ║ nfePayablesController.js — Contas a pagar pela DANFE (app)         ║
// ║   GET  /api/accounts-payable/nfe-lookup/:key                       ║
// ║   POST /api/accounts-payable/nfe-lookup/:key/request-xml           ║
// ║   POST /api/accounts-payable/from-nfe-key                          ║
// ╚════════════════════════════════════════════════════════════════════╝

import service from '../services/nfePayables/nfePayables.service.js';

function fail(res, err, context) {
  const status = Number(err?.status) >= 400 && Number(err?.status) < 600 ? Number(err.status) : 500;
  if (status >= 500) console.error(`[nfePayablesController:${context}]`, err);
  return res.status(status).json({
    ok: false,
    error: status >= 500 ? 'Erro ao processar a NF-e.' : err.message,
    message: status >= 500 ? (err?.message || 'Erro ao processar a NF-e.') : err.message,
  });
}

export async function nfeLookup(req, res) {
  try {
    res.json({ ok: true, data: await service.lookup(req.params.key) });
  } catch (err) {
    fail(res, err, 'lookup');
  }
}

export async function nfeRequestXml(req, res) {
  try {
    res.json({ ok: true, data: await service.requestXml(req.params.key) });
  } catch (err) {
    fail(res, err, 'requestXml');
  }
}

export async function createPayablesFromNfeKey(req, res) {
  try {
    res.status(201).json({ ok: true, data: await service.createFromKey(req.body || {}) });
  } catch (err) {
    fail(res, err, 'createFromKey');
  }
}
