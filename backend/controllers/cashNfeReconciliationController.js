// ╔══════════════════════════════════════════════════════════════════════╗
// ║ cashNfeReconciliationController.js — Saídas do Caixa x DF-e         ║
// ║ /api/caixa/conciliacao-dfe (com login)                              ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import {
  getDfeReconciliation,
  listMovementCandidates,
  listNoteCandidates,
  linkMovements,
  unlinkMovements,
  setNoteIgnored,
  setMovementNoInvoice,
  listChartGroups,
} from '../repositories/cashNfeReconciliation/cashNfeReconciliation.repository.js';

function fail(res, err) {
  if (err?.statusCode === 400 || err?.statusCode === 404) {
    return res.status(err.statusCode).json({ ok: false, error: err.message });
  }
  console.error('[CAIXA][CONCILIACAO-DFE]', err);
  return res.status(500).json({ ok: false, error: 'Erro interno do servidor' });
}

const wrap = (fn) => async (req, res) => {
  try {
    const data = await fn(req, res);
    if (!res.headersSent) res.json({ ok: true, data });
  } catch (err) {
    fail(res, err);
  }
};

const userOf = (req) => req.user?.name || (req.user?.user_id ? String(req.user.user_id) : null);

/** GET /?inicio=&fim=&conta=&plano=&dias= */
export const resultado = wrap(async (req) => getDfeReconciliation({
  start: req.query.inicio,
  end: req.query.fim,
  bank_account_id: req.query.conta,
  chart_prefix: req.query.plano,
  days: req.query.dias,
}));

export const gruposPlano = wrap(async () => listChartGroups());
export const candidatosNota = wrap(async (req) => listMovementCandidates(req.params.id, { days: req.query.dias }));
export const candidatosSaida = wrap(async (req) => listNoteCandidates(req.params.id, { days: req.query.dias }));

/** POST /notas/:id/vincular { cash_movement_ids: [], preencher: true } */
export const vincular = wrap(async (req) => linkMovements(req.params.id, req.body?.cash_movement_ids, {
  fill: req.body?.preencher === true,
  user: userOf(req),
}));

export const desvincular = wrap(async (req) => unlinkMovements(req.params.id, req.body?.cash_movement_id));
export const ignorarNota = wrap(async (req) => setNoteIgnored(req.params.id, req.body?.ignored !== false, userOf(req)));
export const semNota = wrap(async (req) => setMovementNoInvoice(req.params.id, req.body?.no_invoice !== false, userOf(req)));
