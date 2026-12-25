// ╔══════════════════════════════════════════════════════════════════════╗
// ║ bankStatementParsers.js — Leitura do extrato bancário                ║
// ║ OFX (padrão dos bancos), Excel/CSV (colunas indicadas pelo usuário)  ║
// ║ e PDF (texto extraído com pdf.js, conferido pelo usuário)            ║
// ║ Saída comum: { lines: [{ line_date, description, amount, fitid,      ║
// ║   document_number, error, skipped }], period_start, period_end,      ║
// ║   balance_end }  — amount com sinal (entrada +, saída −)             ║
// ╚══════════════════════════════════════════════════════════════════════╝

import XLSX from 'xlsx';

export const FORMATS = Object.freeze(['OFX', 'EXCEL', 'PDF']);

/* ============================ helpers ============================== */

const pad2 = (n) => String(n).padStart(2, '0');

function isoFromParts(y, m, d) {
  const year = Number(y) < 100 ? 2000 + Number(y) : Number(y);
  const month = Number(m);
  const day = Number(d);
  if (!year || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCMonth() !== month - 1) return null;
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

/** "25/12/2026" | "25/12/26" | "2026-12-25" | Date | serial do Excel → "YYYY-MM-DD" */
export function parseDateBR(value, fallbackYear = null) {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return isoFromParts(value.getFullYear(), value.getMonth() + 1, value.getDate());
  }
  if (typeof value === 'number' && value > 20000 && value < 80000) {
    const p = XLSX.SSF.parse_date_code(value);
    return p ? isoFromParts(p.y, p.m, p.d) : null;
  }
  const s = String(value).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return isoFromParts(m[1], m[2], m[3]);
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/);
  if (m) return isoFromParts(m[3], m[2], m[1]);
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})\b/);
  if (m && fallbackYear) return isoFromParts(fallbackYear, m[2], m[1]);
  return null;
}

/**
 * "1.234,56" | "-1.234,56" | "1.234,56 D" | "(123,45)" | "R$ 10,00-" | 1234.56 → número com sinal.
 * D / "-" / parênteses = saída (negativo). Retorna null se não for valor.
 */
export function parseMoneyBR(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value * 100) / 100 : null;
  let s = String(value).trim().toUpperCase().replace(/R\$\s*/g, '').replace(/\s+/g, ' ');
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1).trim(); }
  if (/\s*D$/.test(s)) { negative = true; s = s.replace(/\s*D$/, ''); }
  else if (/\s*C$/.test(s)) s = s.replace(/\s*C$/, '');
  if (s.endsWith('-')) { negative = true; s = s.slice(0, -1).trim(); }
  if (s.startsWith('-')) { negative = true; s = s.slice(1).trim(); }
  if (s.startsWith('+')) s = s.slice(1).trim();
  if (!/^\d[\d.,]*$/.test(s)) return null;
  let num;
  if (s.includes(',')) num = Number(s.replace(/\./g, '').replace(',', '.'));
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) num = Number(s.replace(/\./g, ''));
  else num = Number(s);
  if (!Number.isFinite(num)) return null;
  num = Math.round(num * 100) / 100;
  return negative ? -num : num;
}

const SALDO_RE = /\bSALDO\b|\bS\s*A\s*L\s*D\s*O\b/i;

function decodeText(buffer) {
  const utf8 = buffer.toString('utf8');
  // Arquivos em Windows-1252 viram "�" no UTF-8
  if (utf8.includes('\uFFFD')) return buffer.toString('latin1');
  return utf8;
}

function finishResult(lines, extra = {}) {
  const dates = lines.filter((l) => !l.skipped && l.line_date).map((l) => l.line_date).sort();
  return {
    lines,
    balance_end: null,
    ...extra,
    period_start: extra.period_start || dates[0] || null,
    period_end: extra.period_end || dates[dates.length - 1] || null,
  };
}

/* =============================== OFX =============================== */

function ofxTag(block, tag) {
  // SGML (sem fechamento) ou XML (<TAG>valor</TAG>)
  const re = new RegExp(`<${tag}>([^<\\r\\n]*)`, 'i');
  const m = block.match(re);
  return m ? m[1].trim() : '';
}

function ofxDate(value) {
  const m = String(value || '').match(/^(\d{4})(\d{2})(\d{2})/);
  return m ? isoFromParts(m[1], m[2], m[3]) : null;
}

export function parseOfx(buffer) {
  const text = decodeText(buffer);
  if (!/<OFX>/i.test(text)) {
    const err = new Error('Arquivo não parece ser um OFX (falta a marca <OFX>).');
    err.statusCode = 400;
    throw err;
  }
  const blocks = text.split(/<STMTTRN>/i).slice(1).map((b) => b.split(/<\/STMTTRN>/i)[0]);
  const lines = blocks.map((b) => {
    const amount = parseMoneyBR(ofxTag(b, 'TRNAMT').replace(/\s/g, ''));
    const memo = ofxTag(b, 'MEMO');
    const name = ofxTag(b, 'NAME');
    const description = [name, memo].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' ').trim();
    const line = {
      line_date: ofxDate(ofxTag(b, 'DTPOSTED')),
      description: description || ofxTag(b, 'TRNTYPE') || 'Lançamento',
      amount,
      fitid: ofxTag(b, 'FITID') || null,
      document_number: ofxTag(b, 'CHECKNUM') || ofxTag(b, 'REFNUM') || null,
    };
    if (!line.line_date) line.error = 'Data não lida';
    else if (amount === null || amount === 0) line.error = 'Valor não lido';
    return line;
  });

  const ledger = text.split(/<LEDGERBAL>/i)[1] || '';
  const balance = ledger ? parseMoneyBR(ofxTag(ledger, 'BALAMT').replace(/\s/g, '')) : null;

  return finishResult(lines, {
    period_start: ofxDate(ofxTag(text, 'DTSTART')),
    period_end: ofxDate(ofxTag(text, 'DTEND')),
    balance_end: balance,
    account_info: {
      bank_id: ofxTag(text, 'BANKID') || null,
      branch_id: ofxTag(text, 'BRANCHID') || null,
      account_id: ofxTag(text, 'ACCTID') || null,
    },
  });
}

/* ============================ Excel / CSV ========================== */

function detectDelimiter(text) {
  const sample = text.split(/\r?\n/).slice(0, 20).join('\n');
  const counts = { ';': 0, ',': 0, '\t': 0, '|': 0 };
  for (const ch of sample) if (ch in counts) counts[ch] += 1;
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
}

function readSheetRows(buffer, fileName = '') {
  let wb;
  if (/\.(csv|txt)$/i.test(fileName)) {
    const text = decodeText(buffer);
    wb = XLSX.read(text, { type: 'string', FS: detectDelimiter(text), raw: true });
  } else {
    wb = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  }
  const sheet = wb.Sheets[wb.SheetNames[0]];
  if (!sheet) return [];
  return XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true, blankrows: false });
}

const norm = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();

function findHeaderRow(rows) {
  for (let i = 0; i < Math.min(rows.length, 40); i += 1) {
    const cells = rows[i].map(norm);
    const hasDate = cells.some((c) => /^DATA|^DT\b|DATE/.test(c));
    const hasValue = cells.some((c) => /VALOR|QUANTIA|MONTANTE|DEBITO|CREDITO|AMOUNT/.test(c));
    if (hasDate && hasValue) return i;
  }
  return -1;
}

function guessMapping(header) {
  const cells = header.map(norm);
  const find = (re) => { const i = cells.findIndex((c) => re.test(c)); return i >= 0 ? i : null; };
  const debit = find(/DEBITO|SAIDA/);
  const credit = find(/CREDITO|ENTRADA/);
  const amount = find(/^VALOR|VALOR \(|QUANTIA|MONTANTE|AMOUNT/);
  return {
    date: find(/^DATA|^DT\b|DATE/),
    description: find(/HISTORICO|LANCAMENTO|DESCRICAO|DESCRIC|MEMO|DETALHE|ESTABELECIMENTO/),
    document: find(/DOCUMENTO|^DOC|N[º°O]? ?DOC/),
    amount: amount ?? null,
    debit,
    credit,
    mode: amount === null && (debit !== null || credit !== null) ? 'split' : 'signed',
  };
}

function cleanMapping(mapping, width) {
  const idx = (v) => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isInteger(n) && n >= 0 && n < width ? n : null;
  };
  return {
    header_row: Number.isInteger(Number(mapping?.header_row)) ? Number(mapping.header_row) : null,
    date: idx(mapping?.date),
    description: idx(mapping?.description),
    document: idx(mapping?.document),
    amount: idx(mapping?.amount),
    debit: idx(mapping?.debit),
    credit: idx(mapping?.credit),
    mode: mapping?.mode === 'split' ? 'split' : 'signed',
  };
}

export function parseSpreadsheet(buffer, fileName, savedMapping = null) {
  const rows = readSheetRows(buffer, fileName);
  if (!rows.length) {
    const err = new Error('A planilha está vazia.');
    err.statusCode = 400;
    throw err;
  }
  const width = rows.reduce((w, r) => Math.max(w, r.length), 0);

  let headerRow = Number.isInteger(savedMapping?.header_row) && savedMapping.header_row < rows.length
    ? savedMapping.header_row
    : findHeaderRow(rows);
  const header = headerRow >= 0 ? rows[headerRow] : rows[0].map((_, i) => `Coluna ${XLSX.utils.encode_col(i)}`);
  if (headerRow < 0) headerRow = -1;

  const guessed = guessMapping(header);
  const hasSaved = savedMapping && savedMapping.date !== null && savedMapping.date !== undefined;
  const mapping = cleanMapping(hasSaved ? savedMapping : { ...guessed, header_row: headerRow }, width);
  mapping.header_row = headerRow;

  const columns = Array.from({ length: width }, (_, i) => ({
    index: i,
    letter: XLSX.utils.encode_col(i),
    title: String(header[i] ?? '').trim() || `Coluna ${XLSX.utils.encode_col(i)}`,
  }));

  const ready = mapping.date !== null
    && (mapping.mode === 'split' ? (mapping.debit !== null || mapping.credit !== null) : mapping.amount !== null);

  const lines = [];
  if (ready) {
    for (let r = headerRow + 1; r < rows.length; r += 1) {
      const row = rows[r];
      const rawDate = row[mapping.date];
      const description = mapping.description !== null ? String(row[mapping.description] ?? '').trim() : '';
      let amount = null;
      if (mapping.mode === 'split') {
        const d = mapping.debit !== null ? parseMoneyBR(row[mapping.debit]) : null;
        const c = mapping.credit !== null ? parseMoneyBR(row[mapping.credit]) : null;
        if (d) amount = -Math.abs(d);
        else if (c) amount = Math.abs(c);
      } else {
        amount = parseMoneyBR(row[mapping.amount]);
      }
      const lineDate = parseDateBR(rawDate);
      if (!lineDate && (amount === null || amount === 0) && !description) continue;
      const line = {
        line_date: lineDate,
        description: description || 'Lançamento',
        amount,
        fitid: null,
        document_number: mapping.document !== null ? String(row[mapping.document] ?? '').trim() || null : null,
        row: r + 1,
      };
      if (SALDO_RE.test(description)) line.skipped = 'Saldo (não é lançamento)';
      else if (amount === null || amount === 0) {
        if (!lineDate) continue;
        line.skipped = 'Sem valor';
      } else if (!lineDate) line.error = 'Data não lida';
      lines.push(line);
    }
  }

  return { ...finishResult(lines), columns, mapping, header_row: headerRow, mapping_ready: ready };
}

/* =============================== PDF =============================== */

const MONEY_TOKEN_RE = /\(?-?\s?(?:R\$\s?)?\d{1,3}(?:\.\d{3})*,\d{2}\)?(?:\s?[CD](?![A-Z]))?-?/g;

async function pdfTextLines(buffer) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await getDocument({ data: new Uint8Array(buffer), useSystemFonts: true, isEvalSupported: false }).promise;
  const out = [];
  for (let p = 1; p <= doc.numPages; p += 1) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const rows = new Map();
    for (const item of content.items) {
      if (!item.str || !item.str.trim()) continue;
      const y = Math.round(item.transform[5] / 3) * 3;
      if (!rows.has(y)) rows.set(y, []);
      rows.get(y).push({ x: item.transform[4], s: item.str });
    }
    [...rows.entries()]
      .sort((a, b) => b[0] - a[0])
      .forEach(([, items]) => out.push(items.sort((a, b) => a.x - b.x).map((i) => i.s.trim()).join(' ').replace(/\s+/g, ' ').trim()));
  }
  await doc.cleanup?.();
  return out;
}

export async function parsePdf(buffer) {
  let textLines;
  try {
    textLines = await pdfTextLines(buffer);
  } catch (e) {
    console.error('[EXTRATO][PDF]', e?.message || e);
    const err = new Error('Não foi possível ler o PDF (arquivo protegido ou corrompido).');
    err.statusCode = 400;
    throw err;
  }
  if (!textLines.some((l) => /\d{2}\/\d{2}/.test(l))) {
    const err = new Error('O PDF não tem texto legível (parece uma imagem escaneada). Exporte o extrato em OFX ou Excel.');
    err.statusCode = 400;
    throw err;
  }

  // Ano de referência: primeira data completa do documento
  const yearMatch = textLines.join(' ').match(/\b\d{2}\/\d{2}\/(\d{4})\b/);
  const fallbackYear = yearMatch ? Number(yearMatch[1]) : new Date().getFullYear();

  const lines = [];
  let lastDate = null;
  for (const text of textLines) {
    const dateMatch = text.match(/^(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)\s+(.*)$/);
    let rest = text;
    if (dateMatch) {
      const d = parseDateBR(dateMatch[1], fallbackYear);
      if (d) { lastDate = d; rest = dateMatch[2]; }
    }
    const tokens = [...rest.matchAll(MONEY_TOKEN_RE)];
    if (!tokens.length || !lastDate) continue;
    // Com 2+ valores na linha, o último costuma ser o saldo do dia
    const pick = tokens.length >= 2 ? tokens[tokens.length - 2] : tokens[0];
    const amount = parseMoneyBR(pick[0].replace(/\s/g, ' ').trim());
    let description = rest.slice(0, tokens[0].index).trim();
    if (!description) continue;
    let documentNumber = null;
    const docMatch = description.match(/\s(\d{4,})$/);
    if (docMatch) { documentNumber = docMatch[1]; description = description.slice(0, docMatch.index).trim(); }
    const line = { line_date: lastDate, description, amount, fitid: null, document_number: documentNumber };
    if (SALDO_RE.test(description)) line.skipped = 'Saldo (não é lançamento)';
    else if (amount === null || amount === 0) line.skipped = 'Sem valor';
    lines.push(line);
  }

  if (!lines.length) {
    const err = new Error('Nenhum lançamento encontrado no PDF. Exporte o extrato em OFX ou Excel.');
    err.statusCode = 400;
    throw err;
  }
  return finishResult(lines);
}

/* ============================ entrada ============================== */

export async function parseStatement({ format, buffer, fileName, mapping }) {
  const fmt = String(format || '').toUpperCase();
  if (fmt === 'OFX') return parseOfx(buffer);
  if (fmt === 'EXCEL') return parseSpreadsheet(buffer, fileName, mapping);
  if (fmt === 'PDF') return parsePdf(buffer);
  const err = new Error('Formato inválido. Use OFX, Excel/CSV ou PDF.');
  err.statusCode = 400;
  throw err;
}
