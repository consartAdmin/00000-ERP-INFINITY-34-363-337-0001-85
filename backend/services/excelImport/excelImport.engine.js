// ╔══════════════════════════════════════════════════════════════════════╗
// ║ services/excelImport/excelImport.engine.js                          ║
// ║ Motor genérico de "Importar do Excel" (implantação)                 ║
// ║ - Lê XLSX/XLS/CSV, acha o cabeçalho pelos nomes em pt-BR (aliases)  ║
// ║ - Monta modelo/exemplo .xlsx (aba de dados + abas extras + Ajuda)   ║
// ║ - Helpers de texto, número BR, data BR, CNPJ/CPF, booleano S/N      ║
// ║ Cada cadastro (types/*.js) só descreve colunas e como gravar.       ║
// ╚══════════════════════════════════════════════════════════════════════╝

import XLSX from 'xlsx';

export const MAX_IMPORT_ROWS = 5000;

/* ──────────────────────────────────────────────────────────
   Helpers
────────────────────────────────────────────────────────── */

export const norm = (v) => String(v ?? '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/[^a-z0-9]/g, '');

export const text = (v) => {
  if (v == null) return '';
  return String(v).replace(/\s+/g, ' ').trim();
};

export const upper = (v) => text(v).toUpperCase();

export const digits = (v) => text(v).replace(/\D+/g, '');

/** "1.234,56" | "1234.56" | 1234.56 | "R$ 10" → número (null se vazio/inválido). */
export function num(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = String(v).replace(/[R$\s%]/g, '').trim();
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** S/N, Sim/Não, 1/0, Ativo/Inativo. Vazio → fallback. */
export function bool(v, fallback = true) {
  const s = norm(v);
  if (!s) return fallback;
  if (['n', 'nao', 'inativo', 'false', '0', 'i', 'no'].includes(s)) return false;
  return true;
}

/** Data do Excel (número serial), dd/mm/aaaa, aaaa-mm-dd → 'aaaa-mm-dd' (null se vazia, undefined se inválida). */
export function dateISO(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number' && Number.isFinite(v)) {
    const d = XLSX.SSF.parse_date_code(v);
    if (!d || !d.y) return undefined;
    return `${String(d.y).padStart(4, '0')}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`;
  }
  const s = text(v);
  let m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (m) {
    let y = Number(m[3]);
    if (y < 100) y += 2000;
    return checkDate(y, Number(m[2]), Number(m[1]));
  }
  m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return checkDate(Number(m[1]), Number(m[2]), Number(m[3]));
  return undefined;
}

function checkDate(y, mo, d) {
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return undefined;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Excel costuma perder o zero à esquerda do CNPJ/CPF numérico. */
export function fixTaxId(raw, hint = '') {
  let d = digits(raw);
  if (!d) return '';
  const pj = ['j', 'pj', 'juridica', 'cnpj'].includes(norm(hint));
  if (d.length === 13 || (d.length === 12 && pj)) d = d.padStart(14, '0');
  else if (d.length === 10 || d.length === 9) d = d.padStart(11, '0');
  return d;
}

export function isValidCpf(c) {
  if (!/^\d{11}$/.test(c) || /^(\d)\1{10}$/.test(c)) return false;
  const calc = (len) => {
    let sum = 0;
    for (let i = 0; i < len; i += 1) sum += Number(c[i]) * (len + 1 - i);
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return calc(9) === Number(c[9]) && calc(10) === Number(c[10]);
}

export function isValidCnpj(c) {
  if (!/^\d{14}$/.test(c) || /^(\d)\1{13}$/.test(c)) return false;
  const calc = (len) => {
    const w = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    let sum = 0;
    for (let i = 0; i < len; i += 1) sum += Number(c[i]) * w[i];
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return calc(12) === Number(c[12]) && calc(13) === Number(c[13]);
}

/** Valida CNPJ/CPF já sem pontuação. Devolve a mensagem de erro ou ''. */
export function taxIdError(tax) {
  if (!tax) return '';
  if (tax.length === 11) return isValidCpf(tax) ? '' : 'CPF inválido';
  if (tax.length === 14) return isValidCnpj(tax) ? '' : 'CNPJ inválido';
  return 'CNPJ/CPF com quantidade de dígitos errada';
}

export function formatTaxId(d) {
  const s = String(d || '');
  if (s.length === 14) return s.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (s.length === 11) return s.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return s;
}

export function withCnpjDigits(base12) {
  const d = base12.split('').map(Number);
  const calc = (len, w) => {
    let sum = 0;
    for (let i = 0; i < len; i += 1) sum += d[i] * w[i];
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  d.push(calc(12, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]));
  d.push(calc(13, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]));
  return formatTaxId(d.join(''));
}

export function ean13(base12) {
  const d = String(base12).split('').map(Number);
  const sum = d.reduce((acc, n, i) => acc + n * (i % 2 ? 3 : 1), 0);
  return `${base12}${(10 - (sum % 10)) % 10}`;
}

export function isValidGtin(code) {
  const s = digits(code);
  if (![8, 12, 13, 14].includes(s.length) || s !== text(code).replace(/\s/g, '')) return false;
  const body = s.slice(0, -1).split('').reverse().map(Number);
  const sum = body.reduce((acc, n, i) => acc + n * (i % 2 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10 === Number(s.slice(-1));
}

/** Corta strings no tamanho da coluna. */
export function clip(payload, maxLen = {}) {
  for (const [k, max] of Object.entries(maxLen)) {
    if (typeof payload[k] === 'string' && payload[k].length > max) payload[k] = payload[k].slice(0, max);
  }
  return payload;
}

/* ──────────────────────────────────────────────────────────
   Leitura
────────────────────────────────────────────────────────── */

function aliasMap(columns) {
  const map = new Map();
  for (const col of columns) {
    map.set(norm(col.label), col.key);
    map.set(norm(col.key), col.key);
    for (const a of col.aliases || []) map.set(norm(a), col.key);
  }
  return map;
}

/**
 * Lê uma aba. sheet = { name, columns, anyOf: [keys que identificam o cabeçalho] }.
 * pickSheet: nome da aba; se não existir usa a 1ª (só quando first=true).
 */
function readOne(wb, sheetDef, { first = false } = {}) {
  const wanted = wb.SheetNames.find((n) => norm(n) === norm(sheetDef.name))
    || (sheetDef.aliases || []).map((a) => wb.SheetNames.find((n) => norm(n) === norm(a))).find(Boolean);
  const sheetName = wanted || (first ? wb.SheetNames[0] : null);
  if (!sheetName) return null;

  const matrix = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], {
    header: 1, defval: '', raw: true, blankrows: false,
  });

  const aliases = aliasMap(sheetDef.columns);
  let headerIdx = -1;
  let map = [];
  for (let i = 0; i < Math.min(matrix.length, 10); i += 1) {
    const m = (matrix[i] || []).map((h) => aliases.get(norm(h)) || null);
    if (sheetDef.anyOf.some((k) => m.includes(k))) {
      headerIdx = i;
      map = m;
      break;
    }
  }

  if (headerIdx < 0) {
    if (!first) return { sheetName, rows: [], recognized: [], ignored: [], missingHeader: true };
    const need = sheetDef.anyOf.map((k) => `"${sheetDef.columns.find((c) => c.key === k)?.label || k}"`).join(' ou ');
    throw new Error(`Não achei o cabeçalho na aba "${sheetName}". A 1ª linha precisa ter a coluna ${need} (baixe o modelo).`);
  }

  const recognized = [...new Set(map.filter(Boolean))];
  const ignored = (matrix[headerIdx] || []).map((h, i) => (map[i] ? null : text(h))).filter(Boolean);

  const rows = [];
  for (let i = headerIdx + 1; i < matrix.length; i += 1) {
    const line = matrix[i] || [];
    if (!line.some((c) => text(c))) continue;
    const obj = { __line: i + 1, __sheet: sheetName };
    map.forEach((key, col) => {
      if (key && obj[key] === undefined) obj[key] = line[col];
    });
    rows.push(obj);
  }

  return { sheetName, rows, recognized, ignored };
}

/** Lê a aba principal (obrigatória) e as extras (opcionais) do tipo. */
export function readWorkbook(buffer, def) {
  const wb = XLSX.read(buffer, { type: 'buffer', raw: false, cellDates: false });
  if (!wb.SheetNames.length) throw new Error('A planilha está vazia.');

  const main = readOne(wb, def.sheet, { first: true });
  const extras = {};
  let total = main.rows.length;
  for (const ex of def.extraSheets || []) {
    const r = readOne(wb, ex);
    if (r && !r.missingHeader) {
      extras[ex.key] = r;
      total += r.rows.length;
    }
  }

  if (total > (def.maxRows || MAX_IMPORT_ROWS)) {
    throw new Error(`A planilha tem ${total} linhas. O limite por importação é ${def.maxRows || MAX_IMPORT_ROWS}; divida em arquivos menores.`);
  }

  return { main, extras };
}

/* ──────────────────────────────────────────────────────────
   Modelo / exemplo
────────────────────────────────────────────────────────── */

function sheetFromRows(columns, dataRows) {
  const header = columns.map((c) => c.label);
  const ws = XLSX.utils.aoa_to_sheet([header, ...dataRows.map((r) => columns.map((c) => r[c.key] ?? ''))]);
  ws['!cols'] = columns.map((c) => ({ wch: Math.max(12, c.label.length + 3) }));
  return ws;
}

/**
 * Gera o .xlsx de um tipo. example=false → modelo com 1 linha (col.example);
 * example=true → def.example (objeto { main: [...], <extraKey>: [...] }).
 */
export function buildWorkbookFile(def, { example = false } = {}) {
  const wb = XLSX.utils.book_new();
  const ex = example ? (def.example || {}) : null;

  const mainRows = ex ? (ex.main || []) : [Object.fromEntries(def.sheet.columns.map((c) => [c.key, c.example ?? '']))];
  XLSX.utils.book_append_sheet(wb, sheetFromRows(def.sheet.columns, mainRows), def.sheet.name);

  for (const s of def.extraSheets || []) {
    const rows = ex ? (ex[s.key] || []) : [Object.fromEntries(s.columns.map((c) => [c.key, c.example ?? '']))];
    XLSX.utils.book_append_sheet(wb, sheetFromRows(s.columns, rows), s.name);
  }

  const help = [
    ['Como preencher'],
    [example
      ? '• Os dados desta planilha são fictícios, só para testar a importação.'
      : '• Apague a linha de exemplo e preencha uma linha por registro.'],
    ...(def.help || []).map((h) => [`• ${h}`]),
    ['• As colunas podem ficar vazias, mudar de ordem ou ser removidas. O cabeçalho é reconhecido pelo nome.'],
    [`• Até ${def.maxRows || MAX_IMPORT_ROWS} linhas por arquivo (somando as abas).`],
    ['• Nada é gravado antes de você conferir a análise na tela.'],
    [''],
    ['Colunas aceitas'],
    ...[def.sheet, ...(def.extraSheets || [])].flatMap((s) => [
      [`Aba ${s.name}`],
      ...s.columns.map((c) => [`   ${c.label}${c.required ? ' (obrigatória)' : ''}${c.hint ? ` — ${c.hint}` : ''}`]),
    ]),
  ];
  const ws = XLSX.utils.aoa_to_sheet(help);
  ws['!cols'] = [{ wch: 120 }];
  XLSX.utils.book_append_sheet(wb, ws, 'Instruções');

  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

/** Rótulos das colunas reconhecidas (para a tela). */
export function labelsOf(columns, keys) {
  return keys.map((k) => columns.find((c) => c.key === k)?.label || k);
}
