// ╔══════════════════════════════════════════════════════════════════════╗
// ║ excelImportController.js — Importar do Excel (implantação)          ║
// ║ GET  /api/excel-import/status            → liberado? + tipos        ║
// ║ GET  /api/excel-import/batches           → últimas importações      ║
// ║ POST /api/excel-import/batches/:id/undo  → desfaz um lote           ║
// ║ GET  /api/excel-import/:type/template    → modelo .xlsx             ║
// ║ GET  /api/excel-import/:type/example     → exemplo .xlsx            ║
// ║ POST /api/excel-import/:type/preview     → valida sem gravar (file) ║
// ║ POST /api/excel-import/:type             → grava (file)             ║
// ║ Modelo/exemplo/status não exigem a funcionalidade (baixados também  ║
// ║ em Funcionalidades). O resto exige IMPLANTACAO_EXCEL_IMPORT = ON.   ║
// ╚══════════════════════════════════════════════════════════════════════╝

import multer from 'multer';
import { buildWorkbookFile } from '../services/excelImport/excelImport.engine.js';
import { getImportType, listImportTypes } from '../services/excelImport/excelImport.registry.js';
import { analyze, run, undo } from '../services/excelImport/excelImport.runner.js';
import { listBatches } from '../services/excelImport/excelImport.batches.js';
import { isImplantationImportOn, IMPLANTATION_IMPORT_FEATURE } from '../services/excelImport/excelImport.feature.js';

const ALLOWED_EXT = /\.(xlsx|xls|csv)$/i;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_EXT.test(file.originalname || '')) return cb(null, true);
    return cb(new Error('Envie um arquivo .xlsx, .xls ou .csv.'));
  },
}).single('file');

export function handleUpload(req, res, next) {
  upload(req, res, (err) => {
    if (!err) return next();
    const msg = err?.code === 'LIMIT_FILE_SIZE' ? 'Arquivo maior que 15 MB.' : (err?.message || 'Falha ao receber o arquivo.');
    return res.status(400).json({ ok: false, error: msg });
  });
}

async function guard(res) {
  if (await isImplantationImportOn()) return true;
  res.status(403).json({
    ok: false,
    error: `Importação do Excel desligada. Libere em Funcionalidades (${IMPLANTATION_IMPORT_FEATURE}).`,
  });
  return false;
}

const userOf = (req) => ({
  id: req.user?.user_id ?? req.user?.id ?? null,
  name: req.user?.name ?? req.user?.username ?? req.user?.email ?? null,
});

function fail(res, e, ctx) {
  const status = Number(e?.status) || 400;
  if (status >= 500) console.error(`[excelImport.${ctx}]`, e);
  res.status(status).json({ ok: false, error: e?.message || 'Falha na importação.' });
}

export async function status(_req, res) {
  res.json({ ok: true, enabled: await isImplantationImportOn(), feature: IMPLANTATION_IMPORT_FEATURE, types: listImportTypes() });
}

export async function batches(req, res) {
  try {
    res.json({ ok: true, rows: await listBatches({ type: req.query.type || null, limit: req.query.limit }) });
  } catch (e) { fail(res, e, 'batches'); }
}

export async function undoBatch(req, res) {
  try {
    if (!(await guard(res))) return;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ ok: false, error: 'Lote inválido.' });
    res.json({ ok: true, ...(await undo(id)) });
  } catch (e) { fail(res, e, 'undo'); }
}

function sendXlsx(res, buf, filename) {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(buf);
}

export async function template(req, res) {
  try {
    const def = getImportType(req.params.type);
    sendXlsx(res, buildWorkbookFile(def), `modelo-importar-${def.fileSlug || def.type}.xlsx`);
  } catch (e) { fail(res, e, 'template'); }
}

export async function example(req, res) {
  try {
    const def = getImportType(req.params.type);
    sendXlsx(res, buildWorkbookFile(def, { example: true }), `exemplo-importar-${def.fileSlug || def.type}.xlsx`);
  } catch (e) { fail(res, e, 'example'); }
}

export async function preview(req, res) {
  try {
    if (!(await guard(res))) return;
    if (!req.file?.buffer) return res.status(400).json({ ok: false, error: 'Selecione a planilha.' });
    res.json({ ok: true, ...(await analyze(req.params.type, req.file.buffer)) });
  } catch (e) { fail(res, e, 'preview'); }
}

export async function runImport(req, res) {
  try {
    if (!(await guard(res))) return;
    if (!req.file?.buffer) return res.status(400).json({ ok: false, error: 'Selecione a planilha.' });
    const updateExisting = ['1', 'true', 'on', 'sim'].includes(String(req.body?.update_existing || '').toLowerCase());
    const out = await run(req.params.type, req.file.buffer, {
      updateExisting, user: userOf(req), fileName: req.file.originalname,
    });
    res.json({ ok: true, ...out });
  } catch (e) { fail(res, e, 'run'); }
}

export default { status, batches, undoBatch, template, example, preview, runImport, handleUpload };
