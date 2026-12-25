// ╔══════════════════════════════════════════════════════════════════════╗
// ║ implantacaoScriptsController.js — /api/implantacao-scripts          ║
// ║ Consart ERP > Implantação de Clientes > Scripts do banco (menu,     ║
// ║ Funcionalidades, cadastros padrão, estoque e trava dos jobs para o  ║
// ║ banco de um cliente novo, lidos de um banco do ERP).                ║
// ╚══════════════════════════════════════════════════════════════════════╝

import * as repo from '../repositories/implantacaoScripts/implantacaoScripts.repository.js';

const userOf = (req) => ({
  id: req.user?.user_id ?? req.user?.id ?? null,
  name: req.user?.name ?? req.user?.username ?? req.user?.email ?? null,
});

function fail(res, e, ctx) {
  const status = Number(e?.status) || 500;
  if (status >= 500) console.error(`[implantacaoScripts.${ctx}]`, e);
  res.status(status).json({ ok: false, error: e?.message || 'Falha nos scripts do banco.' });
}

export async function source(req, res) {
  try {
    res.json({ ok: true, ...(await repo.getSource(req.query.source_db)) });
  } catch (e) { fail(res, e, 'source'); }
}

export async function generate(req, res) {
  try {
    const { clientName, modelName, sourceDb, selection } = req.body || {};
    const out = await repo.generateScript({ clientName, modelName, sourceDb, selection, user: userOf(req) });
    res.json({ ok: true, ...out });
  } catch (e) { fail(res, e, 'generate'); }
}

export async function history(req, res) {
  try {
    res.json({ ok: true, rows: await repo.listHistory(req.query.limit) });
  } catch (e) { fail(res, e, 'history'); }
}

export async function models(_req, res) {
  try {
    res.json({ ok: true, rows: await repo.listModels() });
  } catch (e) { fail(res, e, 'models'); }
}

export async function saveModel(req, res) {
  try {
    const { name, selection } = req.body || {};
    res.json({ ok: true, ...(await repo.saveModel({ name, selection, user: userOf(req) })) });
  } catch (e) { fail(res, e, 'saveModel'); }
}

export async function deleteModel(req, res) {
  try {
    res.json({ ok: true, ...(await repo.deleteModel(req.params.id)) });
  } catch (e) { fail(res, e, 'deleteModel'); }
}

export default { source, generate, history, models, saveModel, deleteModel };
