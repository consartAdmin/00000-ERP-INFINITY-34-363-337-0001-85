// ╔══════════════════════════════════════════════════════════════════════╗
// ║ cashReconciliationController.js — Conciliação do extrato x Caixa    ║
// ║ /api/caixa/conciliacao (com login)                                  ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { parseStatement } from '../services/bankStatement/bankStatementParsers.js';
import {
  getMapping,
  importStatement,
  listImports,
  deleteImport,
  getReconciliation,
  linkLine,
  unlinkLine,
  ignoreLine,
  setCashChecked,
  listLinkCandidates,
  postLines,
  listUnnamedPosted,
  fillUnnamedPosted,
} from '../repositories/cashReconciliation/cashReconciliation.repository.js';

const MAX_FILE_BYTES = 10 * 1024 * 1024;

function fail(res, err) {
  if (err?.statusCode === 400 || err?.statusCode === 404) {
    return res.status(err.statusCode).json({ ok: false, error: err.message });
  }
  console.error('[CAIXA][CONCILIACAO]', err);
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

/** POST /conciliacao/ler { format, file_name, file_base64, bank_account_id, mapping? } */
export const lerExtrato = wrap(async (req) => {
  const body = req.body || {};
  const b64 = String(body.file_base64 || '').replace(/^data:[^,]*,/, '');
  if (!b64) {
    const err = new Error('Escolha o arquivo do extrato.');
    err.statusCode = 400;
    throw err;
  }
  const buffer = Buffer.from(b64, 'base64');
  if (!buffer.length || buffer.length > MAX_FILE_BYTES) {
    const err = new Error('Arquivo vazio ou maior que 10 MB.');
    err.statusCode = 400;
    throw err;
  }
  const mapping = body.mapping && typeof body.mapping === 'object'
    ? body.mapping
    : await getMapping(body.bank_account_id);
  return parseStatement({ format: body.format, buffer, fileName: body.file_name || '', mapping });
});

/** POST /conciliacao/importar { bank_account_id, format, file_name, lines, balance_end, mapping } */
export const importarExtrato = wrap(async (req) => importStatement({
  ...(req.body || {}),
  user: req.user?.name || (req.user?.user_id ? String(req.user.user_id) : null),
}));

export const listarImportacoes = wrap(async (req) => listImports({ bank_account_id: req.query.bank_account_id }));

export const excluirImportacao = wrap(async (req, res) => {
  const out = await deleteImport(req.params.id);
  if (!out) {
    res.status(404).json({ ok: false, error: 'Importação não encontrada.' });
    return null;
  }
  return out;
});

export const resultadoImportacao = wrap(async (req) => getReconciliation(req.params.id, {
  tolerance: req.query.tolerancia ?? req.query.tolerance ?? 3,
}));

export const vincularLinha = wrap(async (req) => linkLine(req.params.id, req.body?.cash_movement_id));
export const desvincularLinha = wrap(async (req) => unlinkLine(req.params.id));
export const ignorarLinha = wrap(async (req) => ignoreLine(req.params.id, req.body?.ignored !== false));
export const candidatosLinha = wrap(async (req) => listLinkCandidates(req.params.id, { days: req.query.dias }));
export const lancarLinhas = wrap(async (req) => postLines(req.body?.items));
export const marcarConferido = wrap(async (req) => setCashChecked(req.params.id, req.body?.checked !== false));

/** GET /conciliacao/sem-nome?bank_account_id= — lançados pela conciliação sem Nome */
export const listarSemNome = wrap(async (req) => listUnnamedPosted({ bank_account_id: req.query.bank_account_id }));
/** POST /conciliacao/sem-nome/preencher { ids } */
export const preencherSemNome = wrap(async (req) => fillUnnamedPosted(req.body?.ids));
