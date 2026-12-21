// ╔══════════════════════════════════════════════════════════════════════╗
// ║ services/excelImport/excelImport.runner.js                          ║
// ║ analyze(): lê + valida sem gravar (pré-visualização)                ║
// ║ run():     grava linha a linha num lote (excelImportBatches)        ║
// ║ undo():    desfaz o lote (apaga só o que ele criou)                 ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { readWorkbook, labelsOf } from './excelImport.engine.js';
import {
  startBatch, finishBatch, addCreated, undoBatch, getBatch,
} from './excelImport.batches.js';
import { getImportType } from './excelImport.registry.js';

async function prepare(def, buffer) {
  const sheets = readWorkbook(buffer, def);
  const prepared = await def.prepare(sheets);
  return { sheets, ...prepared };
}

function summarize(rows) {
  return {
    total: rows.length,
    new: rows.filter((r) => r.status === 'new').length,
    exists: rows.filter((r) => r.status === 'exists').length,
    errors: rows.filter((r) => r.status === 'error').length,
    warnings: rows.filter((r) => r.warnings?.length).length,
  };
}

const publicRow = (r) => ({
  line: r.line,
  sheet: r.sheet || null,
  status: r.status,
  existing_id: r.existingId ?? null,
  existing_label: r.existingLabel ?? null,
  display: r.display || {},
  errors: r.errors || [],
  warnings: r.warnings || [],
});

/** Pré-visualização: valida tudo sem gravar nada. */
export async function analyze(type, buffer) {
  const def = getImportType(type);
  const { sheets, rows, extraSummary } = await prepare(def, buffer);
  const recognized = labelsOf(def.sheet.columns, sheets.main.recognized);
  for (const ex of def.extraSheets || []) {
    const s = sheets.extras[ex.key];
    if (s) recognized.push(...labelsOf(ex.columns, s.recognized).map((l) => `${ex.name}: ${l}`));
  }
  return {
    type: def.type,
    sheet: sheets.main.sheetName,
    sheets_read: [sheets.main.sheetName, ...Object.values(sheets.extras).map((s) => s.sheetName)],
    recognized_columns: recognized,
    ignored_columns: [
      ...sheets.main.ignored,
      ...Object.values(sheets.extras).flatMap((s) => s.ignored.map((i) => `${s.sheetName}: ${i}`)),
    ],
    summary: summarize(rows),
    extra_summary: extraSummary || [],
    rows: rows.map(publicRow),
  };
}

/**
 * Grava: cria os novos; os que já existem são pulados ou atualizados
 * (updateExisting). Linhas com erro nunca são gravadas.
 */
export async function run(type, buffer, { updateExisting = false, user = null, fileName = '' } = {}) {
  const def = getImportType(type);
  const { rows, ctx } = await prepare(def, buffer);
  const batchId = await startBatch({ type: def.type, fileName, user });
  const result = { batch_id: batchId, created: 0, updated: 0, skipped: 0, errors: 0, failed: [] };
  const track = (entity, key, label) => addCreated(batchId, entity, key, label);

  if (typeof def.beforeRun === 'function') {
    try {
      await def.beforeRun(rows, { ctx, track, updateExisting, batchId, user, fileName });
    } catch (e) {
      // nada das linhas foi gravado: fecha o lote (o que já foi criado pode ser desfeito)
      result.errors = rows.length;
      await finishBatch(batchId, result);
      throw e;
    }
  }

  for (const r of rows) {
    if (r.status === 'error') { result.errors += 1; continue; }
    if (r.status === 'exists' && !updateExisting) { result.skipped += 1; continue; }
    try {
      const action = await def.importRow(r, { ctx, track, updateExisting, batchId, user });
      if (action === 'updated') result.updated += 1;
      else if (action === 'skipped') result.skipped += 1;
      else result.created += 1;
    } catch (e) {
      result.errors += 1;
      result.failed.push({ line: r.line, label: r.label || '', error: e?.message || String(e) });
    }
  }

  if (typeof def.afterRun === 'function') {
    try {
      const extra = await def.afterRun(rows, { ctx, track, batchId, result });
      if (extra) Object.assign(result, extra);
    } catch (e) {
      result.failed.push({ line: 0, label: 'Finalização', error: e?.message || String(e) });
    }
  }

  await finishBatch(batchId, result);
  return result;
}

export async function undo(batchId) {
  const batch = await getBatch(batchId);
  if (!batch) {
    const e = new Error('Importação não encontrada.');
    e.status = 404;
    throw e;
  }
  const def = getImportType(batch.import_type, { allowLegacy: true });
  return undoBatch(batchId, def?.removers || {});
}
