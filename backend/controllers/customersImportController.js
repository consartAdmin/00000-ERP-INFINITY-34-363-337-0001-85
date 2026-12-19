// ╔════════════════════════════════════════════════════════════════════╗
// ║ customersImportController.js — Importar clientes do Excel          ║
// ║ (implantação de cliente novo)                                      ║
// ║ GET  /api/customers/import/status    → liberado? (appFeature)      ║
// ║ GET  /api/customers/import/template  → modelo .xlsx                ║
// ║ GET  /api/customers/import/example   → exemplo .xlsx (5 clientes)  ║
// ║ (modelo/exemplo não exigem a funcionalidade: baixados também na    ║
// ║  tela Funcionalidades antes de ligar)                              ║
// ║ POST /api/customers/import/preview   → valida sem gravar (file)    ║
// ║ POST /api/customers/import           → grava (file, update_existing)║
// ║ Liberado pela funcionalidade CUSTOMERS_EXCEL_IMPORT = ON           ║
// ╚════════════════════════════════════════════════════════════════════╝

import multer from 'multer';
import {
  analyze,
  importRows,
  buildTemplate,
  buildExample,
} from '../repositories/customers/customersImport.repository.js';
import { runWithCustomersTable } from '../repositories/customers/customers.table.js';
import { getErpCompany } from '../utils/erpCompany.js';
import { isCustomersExcelImportOn } from '../services/customersExcelImportSetting.js';

const ALLOWED_EXT = /\.(xlsx|xls|csv)$/i;

export const uploadCustomersFile = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_EXT.test(file.originalname || '')) return cb(null, true);
    return cb(new Error('Envie um arquivo .xlsx, .xls ou .csv.'));
  },
}).single('file');

/** Roda o multer e devolve erro 400 legível. */
export function handleUpload(req, res, next) {
  uploadCustomersFile(req, res, (err) => {
    if (!err) return next();
    const msg = err?.code === 'LIMIT_FILE_SIZE'
      ? 'Arquivo maior que 10 MB.'
      : (err?.message || 'Falha ao receber o arquivo.');
    return res.status(400).json({ ok: false, error: msg });
  });
}

async function guard(res) {
  if (await isCustomersExcelImportOn()) return true;
  res.status(403).json({
    ok: false,
    error: 'Importação de clientes desligada. Libere em Funcionalidades (CUSTOMERS_EXCEL_IMPORT).',
  });
  return false;
}

// O contexto da empresa (BH3 x Consart) se perde nos eventos do multer:
// reaplica a tabela da request antes de ler/gravar.
const inCompany = (req, fn) => runWithCustomersTable(getErpCompany(req), fn);

export async function status(_req, res) {
  res.json({ ok: true, enabled: await isCustomersExcelImportOn() });
}

function sendXlsx(res, buf, filename) {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(buf);
}

export async function template(_req, res) {
  try {
    sendXlsx(res, buildTemplate(), 'modelo-importar-clientes.xlsx');
  } catch (e) {
    console.error('[customersImport.template]', e);
    res.status(500).json({ ok: false, error: e?.message || 'Falha ao gerar o modelo.' });
  }
}

export async function example(_req, res) {
  try {
    sendXlsx(res, buildExample(), 'exemplo-importar-clientes.xlsx');
  } catch (e) {
    console.error('[customersImport.example]', e);
    res.status(500).json({ ok: false, error: e?.message || 'Falha ao gerar o exemplo.' });
  }
}

export async function preview(req, res) {
  try {
    if (!(await guard(res))) return;
    if (!req.file?.buffer) return res.status(400).json({ ok: false, error: 'Selecione a planilha.' });
    const out = await inCompany(req, () => analyze(req.file.buffer));
    res.json({ ok: true, ...out });
  } catch (e) {
    console.error('[customersImport.preview]', e);
    res.status(400).json({ ok: false, error: e?.message || 'Não foi possível ler a planilha.' });
  }
}

export async function runImport(req, res) {
  try {
    if (!(await guard(res))) return;
    if (!req.file?.buffer) return res.status(400).json({ ok: false, error: 'Selecione a planilha.' });
    const updateExisting = ['1', 'true', 'on', 'sim'].includes(String(req.body?.update_existing || '').toLowerCase());
    const out = await inCompany(req, () => importRows(req.file.buffer, { updateExisting }));
    res.json({ ok: true, ...out });
  } catch (e) {
    console.error('[customersImport.run]', e);
    res.status(400).json({ ok: false, error: e?.message || 'Falha na importação.' });
  }
}

export default { status, template, example, preview, runImport, handleUpload };
