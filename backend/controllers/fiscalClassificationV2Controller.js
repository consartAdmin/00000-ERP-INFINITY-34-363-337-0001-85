// ╔═════════════════════════════════════════════════════════════════════════╗
// ║ fiscalClassificationV2Controller.js — Express Controller (ESM)          ║
// ╚═════════════════════════════════════════════════════════════════════════╝

import * as svc from '../repositories/fiscalClassificationV2/fiscalClassificationV2.index.js';

const bool = (value) => value === undefined ? undefined : ['true', '1'].includes(String(value).toLowerCase());
const pagination = (q) => ({ limit: Math.min(Math.max(Number(q.limit) || 100, 1), 500), offset: Math.max(Number(q.offset) || 0, 0) });
function sendError(res, error) {
  const status = error.status || (error.code === '23505' ? 409 : error.code === '23503' ? 422 : 500);
  res.status(status).json({ ok: false, code: error.code === '23505' ? 'DUPLICATE_CLASSIFICATION' : 'FISCAL_CLASSIFICATION_ERROR', message: error.message });
}

export async function list(req, res) {
  try { res.json({ ok: true, data: await svc.list({ active: bool(req.query.active), search: req.query.search, ncm: req.query.ncm, cest: req.query.cest, ...pagination(req.query) }) }); }
  catch (error) { sendError(res, error); }
}
export async function getById(req, res) {
  try {
    const data = await svc.getById(req.params.id);
    if (!data) return res.status(404).json({ ok: false, code: 'CLASSIFICATION_NOT_FOUND' });
    res.json({ ok: true, data });
  } catch (error) { sendError(res, error); }
}
export async function create(req, res) {
  try {
    if (!req.body.classification_name?.trim()) return res.status(400).json({ ok: false, code: 'CLASSIFICATION_NAME_REQUIRED' });
    res.status(201).json({ ok: true, data: await svc.create(req.body) });
  } catch (error) { sendError(res, error); }
}
export async function update(req, res) {
  try {
    const data = await svc.update(req.params.id, req.body);
    if (!data) return res.status(404).json({ ok: false, code: 'CLASSIFICATION_NOT_FOUND' });
    res.json({ ok: true, data });
  } catch (error) { sendError(res, error); }
}
export async function setActive(req, res) {
  try {
    if (typeof req.body.is_active !== 'boolean') return res.status(400).json({ ok: false, code: 'IS_ACTIVE_REQUIRED' });
    const data = await svc.setActive(req.params.id, req.body.is_active);
    if (!data) return res.status(404).json({ ok: false, code: 'CLASSIFICATION_NOT_FOUND' });
    res.json({ ok: true, data });
  } catch (error) { sendError(res, error); }
}

/**
 * POST /api/v2/fiscal-classifications/export
 * Body: { format: 'pdf' | 'xlsx', ids: number[], filters: { query, ncm, cest, profileName, active } }
 * A tela filtra/ordena a lista; envia os IDs na ordem exibida e os rótulos dos filtros.
 */
export async function exportReport(req, res) {
  try {
    const format = String(req.body?.format || '').toLowerCase();
    if (!['pdf', 'xlsx'].includes(format)) {
      return res.status(400).json({ ok: false, code: 'INVALID_FORMAT', message: 'Formato inválido (pdf ou xlsx).' });
    }
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.slice(0, 20000) : [];
    const src = req.body?.filters || {};
    const filters = {
      query: String(src.query ?? '').slice(0, 120),
      ncm: String(src.ncm ?? '').slice(0, 20),
      cest: String(src.cest ?? '').slice(0, 20),
      profileName: String(src.profileName ?? '').slice(0, 120),
      active: ['true', 'false', 'all'].includes(String(src.active)) ? String(src.active) : 'all',
    };
    const rows = await svc.listByIds(ids);
    const stamp = new Date().toISOString().slice(0, 10);

    if (format === 'pdf') {
      const { generateFiscalClassificationsPdf } = await import('../generationPdf/generationFiscalClassificationsPdf.js');
      const pdf = await generateFiscalClassificationsPdf({ rows, filters });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="classificacoes-fiscais-${stamp}.pdf"`);
      res.setHeader('Content-Length', pdf.length);
      return res.end(pdf);
    }

    const { buildFiscalClassificationsWorkbook } = await import('../generationPdf/generationFiscalClassificationsExcel.js');
    const workbook = await buildFiscalClassificationsWorkbook({ rows, filters });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="classificacoes-fiscais-${stamp}.xlsx"`);
    await workbook.xlsx.write(res);
    return res.end();
  } catch (error) {
    console.error('[fiscalClassificationV2] export ERR:', error);
    if (!res.headersSent) sendError(res, error);
  }
}
