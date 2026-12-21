// ╔══════════════════════════════════════════════════════════════════════╗
// ║ documentNumberingController.js — /api/document-numbering            ║
// ║ ⚙ Numeração: próximo número + prefixo de cada módulo                ║
// ╚══════════════════════════════════════════════════════════════════════╝

import {
  listDocumentNumbering,
  getDocumentNumbering,
  checkDocumentNumbering,
  saveDocumentNumbering,
  getDisplayFormats,
} from '../services/documentNumbering/documentNumbering.service.js';

function noCache(res) {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
}

function fail(res, err, where) {
  const status = Number(err?.status) || 500;
  if (status >= 500) console.error(`[documentNumbering.${where}]`, err);
  return res.status(status).json({
    ok: false,
    error: err?.message || 'Erro na numeração.',
    code: err?.code || null,
    min_next: err?.min_next ?? null,
    last_used: err?.last_used ?? null,
  });
}

export async function list(req, res) {
  noCache(res);
  try {
    return res.json({ ok: true, data: await listDocumentNumbering() });
  } catch (err) { return fail(res, err, 'list'); }
}

export async function formats(req, res) {
  noCache(res);
  try {
    return res.json({ ok: true, data: await getDisplayFormats() });
  } catch (err) { return fail(res, err, 'formats'); }
}

export async function getOne(req, res) {
  noCache(res);
  try {
    return res.json({ ok: true, data: await getDocumentNumbering(req.params.key) });
  } catch (err) { return fail(res, err, 'get'); }
}

export async function check(req, res) {
  noCache(res);
  try {
    return res.json({ ok: true, data: await checkDocumentNumbering(req.params.key, req.body || {}) });
  } catch (err) { return fail(res, err, 'check'); }
}

export async function save(req, res) {
  noCache(res);
  try {
    return res.json({ ok: true, data: await saveDocumentNumbering(req.params.key, req.body || {}, req.user || null) });
  } catch (err) { return fail(res, err, 'save'); }
}

export default { list, formats, getOne, check, save };
