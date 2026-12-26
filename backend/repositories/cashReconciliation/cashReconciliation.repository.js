// ╔════════════════════════════════════════════════════════════════════╗
// ║ cashReconciliation.repository.js — Extrato bancário x Caixa        ║
// ║ - importa linhas (FITID único por conta: reimportar não duplica)   ║
// ║ - compara com "cashMoviments" da mesma conta bancária:             ║
// ║   mesmo tipo + mesmo total + data até N dias → Conciliado          ║
// ║ - Faltam no Caixa (com sugestão), Valor diferente, Só no Caixa     ║
// ║ - Lançar no Caixa / Vincular / Ignorar / Está certo                ║
// ╚════════════════════════════════════════════════════════════════════╝

import crypto from 'node:crypto';
import pool from '../../config/db.js';
import { ensureReconciliationSchema } from './cashReconciliation.schema.js';
import { ensureTransfersSchema } from '../cashMoviments/cashTransfers.schema.js';
import { createMovement } from '../cashMoviments/cashMovimentsCreate.repository.js';
import { pay as payAccountPayable } from '../accountsPayable/accountsPayablePay.repository.js';
import { getById as getAccountPayable } from '../accountsPayable/accountsPayableQuery.repository.js';
import { ensureDebtPayableColumns } from '../debtsPayables/debtsPayables.index.js';
import { calculateBalance } from '../bankAccountsBalance/bankAccountsBalanceCalculate.repository.js';
import { MOVEMENT_TOTAL_SQL, MOVEMENT_TYPE_SQL } from '../bankAccountsBalance/bankAccountsBalance.sql.js';

const DAY_MS = 86400000;

function badRequest(message) {
  const err = new Error(message);
  err.statusCode = 400;
  return err;
}

function notFound(message) {
  const err = new Error(message);
  err.statusCode = 404;
  return err;
}

async function q(text, params = [], db = pool) {
  await ensureReconciliationSchema();
  await ensureTransfersSchema(); // coluna "cashMoviments".transfer_id
  return db.query(text, params);
}

const toId = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

const round2 = (n) => Math.round(Number(n) * 100) / 100;
const dayNum = (iso) => Math.round(Date.parse(`${String(iso).slice(0, 10)}T00:00:00Z`) / DAY_MS);
const isoDate = (v) => {
  if (!v) return null;
  if (v instanceof Date) {
    return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  }
  return String(v).slice(0, 10);
};

/** Texto do histórico sem acentos, números e pontuação (para aprender e comparar nomes) */
export function descriptionKey(text) {
  return String(text || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[0-9]+/g, ' ')
    .replace(/[^A-Z ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
}

const OPERATION_WORDS = /^(TRANSFERENCIA|TRANSF|PIX|TED|DOC|PAGAMENTO|PAGTO|PAG|COMPRA|DEBITO|CREDITO|BOLETO|RECEBIMENTO|ENVIO|APLICACAO|RESGATE|SAQUE|DEPOSITO|ESTORNO|REEMBOLSO|DEB|CRED|TARIFA|COBRANCA)\b/;

/**
 * Nome para o Caixa tirado do histórico do extrato.
 * Ex.: "Transferência enviada pelo Pix - JOAO SILVA - •••.123.456-•• - BCO X" → "JOAO SILVA"
 *      "Compra no débito - PADARIA BOM PAO" → "PADARIA BOM PAO"; "TARIFA PACOTE" → "TARIFA PACOTE"
 */
const LEAD_WORDS = new Set([
  'PIX', 'TED', 'DOC', 'ENVIADO', 'ENVIADA', 'RECEBIDO', 'RECEBIDA', 'PAGTO', 'PAGAMENTO', 'PAG', 'TRANSF',
  'TRANSFERENCIA', 'SISPAG', 'BOLETO', 'TIT', 'TITULO', 'DE', 'DO', 'DA', 'PELO', 'NO', 'EFETUADO', 'EMITIDO',
  'COMPRA', 'DEBITO', 'CREDITO', 'CARTAO', 'QR', 'CODE', 'INT', 'ELETRONICO', 'ENV', 'REC',
]);

export function nameFromDescription(text) {
  const raw = String(text || '').replace(/\s+/g, ' ').trim();
  if (!raw) return '';
  const parts = raw.split(/\s+[-–|]\s+/).map((p) => p.trim()).filter(Boolean);
  const plain = (p) => p.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  const isOperation = (p) => OPERATION_WORDS.test(plain(p));
  const isNoise = (p) => /[•*]{2,}|^\d[\d./-]*$|^(AGENCIA|AG|CONTA|CC|CPF|CNPJ)\b/.test(plain(p));
  let name = '';
  if (parts.length > 1 && isOperation(parts[0])) {
    name = parts.slice(1).find((p) => !isNoise(p) && !isOperation(p)) || '';
  }
  if (!name) name = parts.find((p) => !isNoise(p)) || raw;
  // "PIX ENVIADO JOSE CARLOS" → "JOSE CARLOS"; "PAGTO CEMIG" → "CEMIG" (tarifa fica como está)
  const words = name.split(' ');
  let i = 0;
  while (i < words.length - 1 && LEAD_WORDS.has(plain(words[i]).replace(/[^A-Z]/g, ''))) i += 1;
  const rest = words.slice(i).join(' ');
  if (i > 0 && name === name.toUpperCase() && /[A-Za-zÀ-ú]{3,}/.test(rest)) name = rest;
  return name.slice(0, 120).trim();
}

const STOP_WORDS = new Set([
  'PIX', 'TED', 'DOC', 'ENVIADO', 'ENVIADA', 'RECEBIDO', 'RECEBIDA', 'PAGTO', 'PAGAMENTO', 'PAG', 'BOLETO',
  'TRANSF', 'TRANSFERENCIA', 'CREDITO', 'DEBITO', 'LTDA', 'EIRELI', 'COMPRA', 'CARTAO', 'SISPAG', 'TIT',
  'TITULO', 'DE', 'DA', 'DO', 'DOS', 'DAS', 'E', 'EM', 'PARA', 'CONTA', 'SA', 'ME', 'EPP', 'INT', 'QR', 'CODE',
]);

function nameTokens(text) {
  return new Set(descriptionKey(text).split(' ').filter((w) => w.length >= 3 && !STOP_WORDS.has(w)));
}

export function similarity(a, b) {
  const ta = nameTokens(a);
  if (!ta.size) return 0;
  let shared = 0;
  for (const w of nameTokens(b)) if (ta.has(w)) shared += 1;
  return shared;
}

/* =========================== contas ================================ */

async function getBankAccount(id) {
  const { rows } = await q(
    `SELECT ba.id, ba.name, ba.agency, ba.account_number, ba.account_digit, b.name AS bank_name, b.code AS bank_code
       FROM "bankAccounts" ba
       LEFT JOIN "banks" b ON b.id = ba.bank_id
      WHERE ba.id = $1`,
    [id]
  );
  return rows[0] || null;
}

async function requireBankAccount(id) {
  const accountId = toId(id);
  if (!accountId) throw badRequest('Escolha a conta bancária.');
  const account = await getBankAccount(accountId);
  if (!account) throw badRequest('Conta bancária não encontrada.');
  return account;
}

/* ===================== mapeamento do Excel ========================= */

export async function getMapping(bankAccountId) {
  const id = toId(bankAccountId);
  if (!id) return null;
  const { rows } = await q('SELECT mapping FROM "bankStatementMappings" WHERE bank_account_id = $1', [id]);
  return rows[0]?.mapping || null;
}

async function saveMapping(bankAccountId, mapping, db) {
  if (!mapping || mapping.date === null || mapping.date === undefined) return;
  await q(
    `INSERT INTO "bankStatementMappings" (bank_account_id, mapping, updated_at)
     VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (bank_account_id) DO UPDATE SET mapping = EXCLUDED.mapping, updated_at = NOW()`,
    [bankAccountId, JSON.stringify(mapping)],
    db
  );
}

/* ============================ importar ============================= */

function cleanLine(raw) {
  const lineDate = isoDate(raw?.line_date);
  const amount = round2(raw?.amount);
  if (!lineDate || !/^\d{4}-\d{2}-\d{2}$/.test(lineDate)) return null;
  if (!Number.isFinite(amount) || amount === 0) return null;
  return {
    line_date: lineDate,
    amount,
    description: String(raw?.description || '').trim().slice(0, 500) || 'Lançamento',
    document_number: raw?.document_number ? String(raw.document_number).trim().slice(0, 80) : null,
    fitid: raw?.fitid ? String(raw.fitid).trim().slice(0, 160) : null,
  };
}

/**
 * Grava as linhas do extrato. Excel/PDF não têm FITID: usa um código
 * calculado (data + valor + histórico + ordem do repetido no arquivo).
 */
export async function importStatement({
  bank_account_id, format, file_name, lines, balance_end, mapping, user, period_start, period_end,
} = {}) {
  const account = await requireBankAccount(bank_account_id);
  const fmt = String(format || '').toUpperCase();
  if (!['OFX', 'EXCEL', 'PDF'].includes(fmt)) throw badRequest('Formato inválido.');
  if (!Array.isArray(lines) || !lines.length) throw badRequest('O extrato não tem lançamentos.');

  const valid = [];
  const invalid = [];
  const seen = new Map();
  for (const raw of lines) {
    if (raw?.skipped) continue;
    const line = cleanLine(raw);
    if (!line) { invalid.push(raw); continue; }
    const base = `${line.line_date}|${line.amount.toFixed(2)}|${descriptionKey(line.description)}|${line.document_number || ''}`;
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    if (!line.fitid) {
      line.fitid = `H${crypto.createHash('sha1').update(`${base}|${n}`).digest('hex').slice(0, 32)}`;
    } else if (seen.get(`F|${line.fitid}`)) {
      // FITID repetido no mesmo arquivo (acontece em alguns bancos)
      line.fitid = `${line.fitid}#${n}`;
    }
    seen.set(`F|${line.fitid}`, 1);
    valid.push(line);
  }
  if (invalid.length) {
    throw badRequest(`${invalid.length} linha(s) sem data ou valor válidos. Corrija antes de conciliar.`);
  }
  if (!valid.length) throw badRequest('O extrato não tem lançamentos.');

  const dates = valid.map((l) => l.line_date).sort();
  // Período do arquivo (OFX traz DTSTART/DTEND); nunca menor que as datas das linhas
  const validIso = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
  const pStart = [validIso(period_start), dates[0]].filter(Boolean).sort()[0];
  const pEnd = [validIso(period_end), dates[dates.length - 1]].filter(Boolean).sort().pop();
  const balance = balance_end === null || balance_end === undefined || balance_end === '' ? null : round2(balance_end);

  const client = await pool.connect();
  try {
    await ensureReconciliationSchema();
    await client.query('BEGIN');
    // Mesmo arquivo/período de novo: reaproveita a importação (não cria outra)
    const balanceValue = Number.isFinite(balance) ? balance : null;
    const { rows: [existing] } = await client.query(
      `SELECT id FROM "bankStatementImports"
        WHERE bank_account_id = $1 AND period_start = $2 AND period_end = $3
        ORDER BY id DESC LIMIT 1`,
      [account.id, pStart, pEnd]
    );
    let imp;
    if (existing) {
      ({ rows: [imp] } = await client.query(
        `UPDATE "bankStatementImports"
            SET file_name = $2, format = $3, balance_end = COALESCE($4, balance_end),
                lines_count = GREATEST(lines_count, $5), created_by = COALESCE($6, created_by), created_at = NOW()
          WHERE id = $1 RETURNING *`,
        [existing.id, file_name ? String(file_name).slice(0, 200) : null, fmt, balanceValue, valid.length, user || null]
      ));
    } else {
      ({ rows: [imp] } = await client.query(
        `INSERT INTO "bankStatementImports"
           (bank_account_id, file_name, format, period_start, period_end, balance_end, lines_count, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING *`,
        [account.id, file_name ? String(file_name).slice(0, 200) : null, fmt, pStart, pEnd, balanceValue, valid.length, user || null]
      ));
    }

    // Mesmo lançamento vindo de outro arquivo (ex.: Excel e depois OFX do mesmo mês):
    // por data + valor, só entra o que passar da quantidade que já existe na conta.
    const groups = new Map();
    for (const line of valid) {
      const key = `${line.line_date}|${line.amount.toFixed(2)}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(line);
    }

    let inserted = 0;
    for (const [key, group] of groups) {
      const [day, amount] = key.split('|');
      const { rows: existingRows } = await client.query(
        `SELECT fitid FROM "bankStatementLines"
          WHERE bank_account_id = $1 AND line_date = $2 AND amount = $3`,
        [account.id, day, amount]
      );
      const existingFitids = new Set(existingRows.map((r) => r.fitid));
      let room = group.length - existingRows.length;
      for (const line of group) {
        if (room <= 0) break;
        if (existingFitids.has(line.fitid)) continue;
        const res = await client.query(
          `INSERT INTO "bankStatementLines"
             (import_id, bank_account_id, fitid, line_date, description, document_number, amount)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (bank_account_id, fitid) DO NOTHING`,
          [imp.id, account.id, line.fitid, line.line_date, line.description, line.document_number, line.amount]
        );
        inserted += res.rowCount;
        room -= res.rowCount;
      }
    }

    if (fmt === 'EXCEL') await saveMapping(account.id, mapping, client);
    await client.query('COMMIT');
    return { import_id: Number(imp.id), inserted, duplicates: valid.length - inserted, total: valid.length };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function listImports({ bank_account_id } = {}) {
  const id = toId(bank_account_id);
  const { rows } = await q(
    `SELECT i.id, i.bank_account_id, ba.name AS bank_account_name, i.file_name, i.format,
            to_char(i.period_start, 'YYYY-MM-DD') AS period_start,
            to_char(i.period_end, 'YYYY-MM-DD') AS period_end,
            i.balance_end, i.lines_count, i.created_at
       FROM "bankStatementImports" i
       LEFT JOIN "bankAccounts" ba ON ba.id = i.bank_account_id
      WHERE ($1::bigint IS NULL OR i.bank_account_id = $1)
      ORDER BY i.created_at DESC
      LIMIT 100`,
    [id]
  );
  return rows;
}

export async function deleteImport(id) {
  const importId = toId(id);
  if (!importId) throw badRequest('Importação inválida.');
  // As linhas ficam (outras importações do mesmo período usam as mesmas linhas);
  // apaga só as que não estão vinculadas e não aparecem em outra importação.
  const { rows: [imp] } = await q('SELECT * FROM "bankStatementImports" WHERE id = $1', [importId]);
  if (!imp) return null;
  await q(
    `DELETE FROM "bankStatementLines" l
      WHERE l.import_id = $1
        AND l.status = 'PENDING'
        AND NOT EXISTS (
          SELECT 1 FROM "bankStatementImports" o
           WHERE o.id <> $1 AND o.bank_account_id = l.bank_account_id
             AND l.line_date BETWEEN o.period_start AND o.period_end
        )`,
    [importId]
  );
  await q('DELETE FROM "bankStatementImports" WHERE id = $1', [importId]);
  return { id: importId };
}

/* ============================ comparar ============================= */

async function loadMovements(bankAccountId, from, to, extraIds = []) {
  const { rows } = await q(
    `SELECT m.id,
            to_char(m.movement_date, 'YYYY-MM-DD') AS movement_day,
            to_char(m.movement_date, 'DD/MM/YYYY HH24:MI') AS movement_label,
            CASE WHEN ${MOVEMENT_TYPE_SQL} LIKE 'ENTR%' THEN 1 ELSE -1 END AS sign,
            ${MOVEMENT_TOTAL_SQL} AS total,
            m.supplier_name, m.document_type, m.document_number, m.notes,
            m.chart_account_id, coa.code AS chart_account_code, coa.description AS chart_account_name,
            m.transfer_id
       FROM "cashMoviments" m
       LEFT JOIN "chartOfAccounts" coa ON coa.id = m.chart_account_id
      WHERE m.is_active = TRUE
        AND (${MOVEMENT_TYPE_SQL} LIKE 'ENTR%' OR ${MOVEMENT_TYPE_SQL} LIKE 'SAID%')
        AND (
          (m.bank_account_id = $1 AND m.movement_date >= $2::date AND m.movement_date < ($3::date + 1))
          OR m.id = ANY($4::bigint[])
        )
      ORDER BY m.movement_date, m.id`,
    [bankAccountId, from, to, extraIds]
  );
  return rows.map((r) => ({
    ...r,
    id: Number(r.id),
    sign: Number(r.sign),
    total: round2(r.total),
    signed: round2(Number(r.sign) * Number(r.total)),
    day: dayNum(r.movement_day),
    name: r.supplier_name || r.notes || '',
  }));
}

function movementView(m) {
  if (!m) return null;
  return {
    id: m.id,
    date: m.movement_day,
    label: m.movement_label,
    type: m.sign > 0 ? 'ENTRADA' : 'SAIDA',
    total: m.total,
    name: m.supplier_name || '',
    notes: m.notes || '',
    document_type: m.document_type || '',
    document_number: m.document_number || '',
    chart_account: m.chart_account_code ? `${m.chart_account_code} ${m.chart_account_name || ''}`.trim() : '',
    is_transfer: !!m.transfer_id,
  };
}

/** Sugestões para o que falta no Caixa: histórico já vinculado, palavras-chave e conta a pagar em aberto */
async function buildSuggestions(bankAccountId, pendingLines) {
  if (!pendingLines.length) return new Map();

  // 1) aprendizado: linhas já vinculadas com o mesmo histórico (sem números)
  const { rows: learned } = await q(
    `SELECT l.description, m.supplier_name, m.document_type, m.chart_account_id, m.category, m.subcategory,
            coa.code AS chart_account_code, coa.description AS chart_account_name
       FROM "bankStatementLines" l
       JOIN "cashMoviments" m ON m.id = l.cash_movement_id
       LEFT JOIN "chartOfAccounts" coa ON coa.id = m.chart_account_id
      WHERE l.bank_account_id = $1 AND l.status = 'LINKED'
      ORDER BY l.updated_at DESC
      LIMIT 3000`,
    [bankAccountId]
  );
  const byKey = new Map();
  for (const r of learned) {
    const key = descriptionKey(r.description);
    if (key && !byKey.has(key)) byKey.set(key, r);
  }

  // 2) palavras-chave → conta do plano de contas pelo nome
  const { rows: accounts } = await q(
    `SELECT id, code, description FROM "chartOfAccounts"
      WHERE is_active = TRUE AND allows_posting = TRUE
      ORDER BY code`
  );
  const findAccount = (re) => accounts.find((a) => re.test(descriptionKey(a.description)));
  const tarifa = findAccount(/TARIFA|DESPESAS? BANCARIA|SERVICOS? BANCARIO/);
  const juros = findAccount(/JUROS (PAGOS|PASSIVOS)|DESPESAS? FINANCEIRA|JUROS/);
  const iof = findAccount(/IOF/) || tarifa;

  // 3) contas a pagar em aberto com o mesmo valor (saídas)
  await ensureDebtPayableColumns().catch(() => {});
  const minDay = Math.min(...pendingLines.map((l) => l.day)) - 15;
  const maxDay = Math.max(...pendingLines.map((l) => l.day)) + 15;
  const { rows: payables } = await q(
    `SELECT ap.id, ap.supplier_name, ap.invoice_number, ap.chart_account_id, ap.category_id, ap.subcategory_id,
            to_char(ap.due_date, 'YYYY-MM-DD') AS due_date,
            ROUND((COALESCE(ap.total_value, 0) - COALESCE(ap.amount_paid, 0))::numeric, 2) AS balance,
            coa.code AS chart_account_code, coa.description AS chart_account_name
       FROM public."accountsPayable" ap
       LEFT JOIN "chartOfAccounts" coa ON coa.id = ap.chart_account_id
      WHERE UPPER(COALESCE(ap.status, 'PENDING')) NOT IN ('PAID', 'CANCELED', 'CANCELLED')
        AND ap.debt_id IS NULL
        AND ap.due_date BETWEEN (DATE '1970-01-01' + $1::int) AND (DATE '1970-01-01' + $2::int)
        AND (COALESCE(ap.total_value, 0) - COALESCE(ap.amount_paid, 0)) > 0`,
    [minDay, maxDay]
  ).catch(() => ({ rows: [] }));

  const usedPayables = new Set();
  const out = new Map();
  for (const line of pendingLines) {
    const key = descriptionKey(line.description);
    const learnedRow = byKey.get(key);
    let s = null;

    if (line.amount < 0) {
      const payable = payables
        .filter((p) => !usedPayables.has(p.id) && Math.abs(Number(p.balance) - Math.abs(line.amount)) < 0.005)
        .map((p) => ({ p, diff: Math.abs(dayNum(p.due_date) - line.day), sim: similarity(line.description, p.supplier_name) }))
        .filter((x) => x.diff <= 15)
        .sort((a, b) => b.sim - a.sim || a.diff - b.diff)[0]?.p;
      if (payable) {
        usedPayables.add(payable.id);
        s = {
          source: 'PAYABLE',
          reason: `Conta a pagar #${payable.id} em aberto (venc. ${payable.due_date.split('-').reverse().join('/')})`,
          accounts_payable_id: Number(payable.id),
          supplier_name: payable.supplier_name || '',
          document_number: payable.invoice_number || null,
          chart_account_id: payable.chart_account_id ? Number(payable.chart_account_id) : null,
          chart_account: payable.chart_account_code ? `${payable.chart_account_code} ${payable.chart_account_name || ''}`.trim() : '',
          category: payable.category_id ?? null,
          subcategory: payable.subcategory_id ?? null,
        };
      }
    }

    if (!s && learnedRow) {
      s = {
        source: 'HISTORY',
        reason: 'Igual a um lançamento já conciliado',
        supplier_name: learnedRow.supplier_name || '',
        document_type: learnedRow.document_type || null,
        chart_account_id: learnedRow.chart_account_id ? Number(learnedRow.chart_account_id) : null,
        chart_account: learnedRow.chart_account_code ? `${learnedRow.chart_account_code} ${learnedRow.chart_account_name || ''}`.trim() : '',
        category: learnedRow.category ?? null,
        subcategory: learnedRow.subcategory ?? null,
      };
    }

    if (!s && line.amount < 0) {
      let acc = null;
      let word = '';
      if (/\bIOF\b/.test(key)) { acc = iof; word = 'IOF'; }
      else if (/\bTAR\b|TARIFA|CESTA|PACOTE|MANUT|ANUIDADE/.test(key)) { acc = tarifa; word = 'tarifa'; }
      else if (/\bJUROS\b|ENCARGO/.test(key)) { acc = juros; word = 'juros'; }
      if (acc) {
        s = {
          source: 'KEYWORD',
          reason: `Pelo texto do extrato (${word})`,
          supplier_name: '',
          chart_account_id: Number(acc.id),
          chart_account: `${acc.code} ${acc.description}`,
        };
      }
    }

    if (s) out.set(line.id, s);
  }
  return out;
}

/**
 * Resultado da conciliação de uma importação.
 * @param {number} importId
 * @param {{ tolerance?: number }} opts  dias de diferença aceitos (0 a 10)
 */
export async function getReconciliation(importId, { tolerance = 3 } = {}) {
  const id = toId(importId);
  if (!id) throw badRequest('Importação inválida.');
  const tol = Math.max(0, Math.min(10, Number.parseInt(tolerance, 10) || 0));

  const { rows: [imp] } = await q(
    `SELECT i.*, to_char(i.period_start, 'YYYY-MM-DD') AS p_start, to_char(i.period_end, 'YYYY-MM-DD') AS p_end
       FROM "bankStatementImports" i WHERE i.id = $1`,
    [id]
  );
  if (!imp) throw notFound('Importação não encontrada.');
  const account = await getBankAccount(imp.bank_account_id);

  const { rows: lineRows } = await q(
    `SELECT id, to_char(line_date, 'YYYY-MM-DD') AS line_date, description, document_number, amount, status, cash_movement_id
       FROM "bankStatementLines"
      WHERE bank_account_id = $1 AND line_date BETWEEN $2::date AND $3::date
      ORDER BY line_date, id`,
    [imp.bank_account_id, imp.p_start, imp.p_end]
  );
  const lines = lineRows.map((r) => ({
    ...r,
    id: Number(r.id),
    amount: round2(r.amount),
    cash_movement_id: r.cash_movement_id ? Number(r.cash_movement_id) : null,
    day: dayNum(r.line_date),
  }));

  const linkedIds = lines.filter((l) => l.cash_movement_id).map((l) => l.cash_movement_id);
  const from = new Date((dayNum(imp.p_start) - tol) * DAY_MS).toISOString().slice(0, 10);
  const to = new Date((dayNum(imp.p_end) + tol) * DAY_MS).toISOString().slice(0, 10);
  const movements = await loadMovements(imp.bank_account_id, from, to, linkedIds);
  const movById = new Map(movements.map((m) => [m.id, m]));

  // Lançamentos do Caixa já usados por linhas de OUTROS períodos/importações
  const { rows: usedElsewhere } = await q(
    `SELECT cash_movement_id FROM "bankStatementLines"
      WHERE cash_movement_id = ANY($1::bigint[]) AND NOT (id = ANY($2::bigint[]))`,
    [movements.map((m) => m.id), lines.map((l) => l.id)]
  );
  const used = new Set(usedElsewhere.map((r) => Number(r.cash_movement_id)));

  const matched = [];
  const ignored = [];
  const pending = [];
  for (const line of lines) {
    if (line.status === 'IGNORED') { ignored.push({ line }); continue; }
    if (line.status === 'LINKED' && line.cash_movement_id && movById.has(line.cash_movement_id)) {
      used.add(line.cash_movement_id);
      matched.push({ line, movement: movById.get(line.cash_movement_id), how: 'MANUAL' });
      continue;
    }
    pending.push(line);
  }

  // Automático: mesmo sinal, mesmo total, data até `tol` dias; o par mais perto primeiro
  const pairs = [];
  for (const line of pending) {
    for (const m of movements) {
      if (used.has(m.id) || Math.sign(m.signed) !== Math.sign(line.amount)) continue;
      if (Math.abs(m.signed - line.amount) >= 0.005) continue;
      const diff = Math.abs(m.day - line.day);
      if (diff > tol) continue;
      const docBonus = line.document_number && m.document_number
        && String(m.document_number).replace(/^0+/, '') === String(line.document_number).replace(/^0+/, '') ? 5 : 0;
      pairs.push({ line, m, diff, sim: similarity(line.description, m.name) + docBonus });
    }
  }
  pairs.sort((a, b) => a.diff - b.diff || b.sim - a.sim || a.m.id - b.m.id);
  const lineDone = new Set();
  for (const p of pairs) {
    if (lineDone.has(p.line.id) || used.has(p.m.id)) continue;
    lineDone.add(p.line.id);
    used.add(p.m.id);
    matched.push({ line: p.line, movement: p.m, how: 'AUTO' });
  }
  let missing = pending.filter((l) => !lineDone.has(l.id));

  // Valor diferente: mesmo sinal, data até `tol`, nome parecido, valor diferente
  const diffPairs = [];
  for (const line of missing) {
    for (const m of movements) {
      if (used.has(m.id) || Math.sign(m.signed) !== Math.sign(line.amount)) continue;
      const diff = Math.abs(m.day - line.day);
      if (diff > tol) continue;
      const sim = similarity(line.description, m.name);
      if (sim < 1) continue;
      diffPairs.push({ line, m, diff, sim, gap: Math.abs(m.signed - line.amount) });
    }
  }
  diffPairs.sort((a, b) => b.sim - a.sim || a.gap - b.gap || a.diff - b.diff);
  const valueDiff = [];
  const diffLine = new Set();
  for (const p of diffPairs) {
    if (diffLine.has(p.line.id) || used.has(p.m.id)) continue;
    diffLine.add(p.line.id);
    used.add(p.m.id);
    valueDiff.push({ line: p.line, movement: p.m, difference: round2(p.line.amount - p.m.signed) });
  }
  missing = missing.filter((l) => !diffLine.has(l.id));

  // Só no Caixa: dentro do período do extrato, sem par e não marcado "Está certo"
  const startDay = dayNum(imp.p_start);
  const endDay = dayNum(imp.p_end);
  const candidates = movements.filter((m) => !used.has(m.id) && m.day >= startDay && m.day <= endDay && !linkedIds.includes(m.id));
  const { rows: checkedRows } = await q(
    'SELECT cash_movement_id FROM "bankStatementCashChecked" WHERE cash_movement_id = ANY($1::bigint[])',
    [candidates.map((m) => m.id)]
  );
  const checked = new Set(checkedRows.map((r) => Number(r.cash_movement_id)));
  const onlyCash = candidates.filter((m) => !checked.has(m.id)).map((m) => {
    const twin = movements.find((o) => o.id !== m.id && o.signed === m.signed
      && Math.abs(o.day - m.day) <= 10 && similarity(o.name, m.name) >= 1 && used.has(o.id));
    return {
      movement: movementView(m),
      hint: twin ? `Mesmo valor e nome do lançamento #${twin.id} (${twin.movement_label}), que já está no extrato: possível duplicado` : '',
    };
  });

  const suggestions = await buildSuggestions(imp.bank_account_id, missing);

  const lineView = (l) => ({
    id: l.id,
    date: l.line_date,
    description: l.description,
    name: nameFromDescription(l.description),
    document_number: l.document_number || '',
    amount: l.amount,
    type: l.amount > 0 ? 'ENTRADA' : 'SAIDA',
    status: l.status,
  });

  const sum = (arr, sign) => round2(arr.reduce((acc, l) => acc + (Math.sign(l.amount) === sign ? Math.abs(l.amount) : 0), 0));
  const allActive = lines.filter((l) => l.status !== 'IGNORED');

  let caixaBalance = null;
  try {
    const bal = await calculateBalance(imp.bank_account_id, imp.p_end);
    caixaBalance = bal?.balance ?? null;
  } catch {
    caixaBalance = null;
  }

  return {
    import: {
      id: Number(imp.id),
      file_name: imp.file_name,
      format: imp.format,
      period_start: imp.p_start,
      period_end: imp.p_end,
      balance_end: imp.balance_end === null ? null : round2(imp.balance_end),
      created_at: imp.created_at,
    },
    bank_account: account,
    tolerance: tol,
    kpis: {
      lines: lines.length,
      entradas: sum(allActive, 1),
      saidas: sum(allActive, -1),
      matched: matched.length,
      missing: missing.length,
      missing_entradas: sum(missing, 1),
      missing_saidas: sum(missing, -1),
      value_diff: valueDiff.length,
      only_cash: onlyCash.length,
      only_cash_total: round2(onlyCash.reduce((acc, o) => acc + o.movement.total, 0)),
      ignored: ignored.length,
      caixa_balance: caixaBalance,
    },
    missing: missing.map((l) => ({ line: lineView(l), suggestion: suggestions.get(l.id) || null })),
    value_diff: valueDiff.map((p) => ({ line: lineView(p.line), movement: movementView(p.movement), difference: p.difference })),
    only_cash: onlyCash,
    matched: matched
      .sort((a, b) => a.line.day - b.line.day || a.line.id - b.line.id)
      .map((p) => ({ line: lineView(p.line), movement: movementView(p.movement), how: p.how })),
    ignored: ignored.map((p) => ({ line: lineView(p.line) })),
  };
}

/* ============================== ações ============================== */

async function getLine(id, db = pool) {
  const lineId = toId(id);
  if (!lineId) throw badRequest('Linha do extrato inválida.');
  const { rows: [line] } = await q(
    `SELECT l.*, to_char(l.line_date, 'YYYY-MM-DD') AS line_day
       FROM "bankStatementLines" l WHERE l.id = $1`,
    [lineId],
    db
  );
  if (!line) throw notFound('Linha do extrato não encontrada.');
  return line;
}

export async function linkLine(lineId, cashMovementId) {
  const line = await getLine(lineId);
  const movementId = toId(cashMovementId);
  if (!movementId) throw badRequest('Escolha o lançamento do Caixa.');
  const { rows: [m] } = await q('SELECT id, bank_account_id FROM "cashMoviments" WHERE id = $1 AND is_active = TRUE', [movementId]);
  if (!m) throw badRequest('Lançamento do Caixa não encontrado.');
  const { rows: [other] } = await q(
    'SELECT id FROM "bankStatementLines" WHERE cash_movement_id = $1 AND id <> $2 LIMIT 1',
    [movementId, line.id]
  );
  if (other) throw badRequest(`Esse lançamento do Caixa já está ligado a outra linha do extrato (#${other.id}).`);
  await q(
    `UPDATE "bankStatementLines" SET status = 'LINKED', cash_movement_id = $1, updated_at = NOW() WHERE id = $2`,
    [movementId, line.id]
  );
  await q('DELETE FROM "bankStatementCashChecked" WHERE cash_movement_id = $1', [movementId]);
  return { id: Number(line.id), cash_movement_id: movementId };
}

export async function unlinkLine(lineId) {
  const line = await getLine(lineId);
  await q(
    `UPDATE "bankStatementLines" SET status = 'PENDING', cash_movement_id = NULL, updated_at = NOW() WHERE id = $1`,
    [line.id]
  );
  return { id: Number(line.id) };
}

export async function ignoreLine(lineId, ignored = true) {
  const line = await getLine(lineId);
  await q(
    `UPDATE "bankStatementLines" SET status = $1, cash_movement_id = NULL, updated_at = NOW() WHERE id = $2`,
    [ignored ? 'IGNORED' : 'PENDING', line.id]
  );
  return { id: Number(line.id), status: ignored ? 'IGNORED' : 'PENDING' };
}

export async function setCashChecked(cashMovementId, checked = true) {
  const id = toId(cashMovementId);
  if (!id) throw badRequest('Lançamento do Caixa inválido.');
  if (checked) {
    await q('INSERT INTO "bankStatementCashChecked" (cash_movement_id) VALUES ($1) ON CONFLICT DO NOTHING', [id]);
  } else {
    await q('DELETE FROM "bankStatementCashChecked" WHERE cash_movement_id = $1', [id]);
  }
  return { cash_movement_id: id, checked: !!checked };
}

/** Lançamentos do Caixa da conta perto da data da linha, para Vincular (qualquer valor) */
export async function listLinkCandidates(lineId, { days = 10 } = {}) {
  const line = await getLine(lineId);
  const amount = round2(line.amount);
  const d = Math.max(1, Math.min(60, Number.parseInt(days, 10) || 10));
  const day = dayNum(line.line_day);
  const from = new Date((day - d) * DAY_MS).toISOString().slice(0, 10);
  const to = new Date((day + d) * DAY_MS).toISOString().slice(0, 10);
  const movements = await loadMovements(line.bank_account_id, from, to);
  const { rows: usedRows } = await q(
    'SELECT cash_movement_id FROM "bankStatementLines" WHERE cash_movement_id = ANY($1::bigint[])',
    [movements.map((m) => m.id)]
  );
  const usedSet = new Set(usedRows.map((r) => Number(r.cash_movement_id)));
  return movements
    .filter((m) => Math.sign(m.signed) === Math.sign(amount) && !usedSet.has(m.id))
    .map((m) => ({ ...movementView(m), gap: round2(Math.abs(m.signed - amount)), sim: similarity(line.description, m.name) }))
    .sort((a, b) => a.gap - b.gap || b.sim - a.sim)
    .slice(0, 50);
}

/**
 * Lança no Caixa as linhas que faltam e já concilia.
 * items: [{ line_id, supplier_name, chart_account_id, document_type, notes,
 *           category, subcategory, accounts_payable_id, movement_date }]
 */
export async function postLines(items = []) {
  if (!Array.isArray(items) || !items.length) throw badRequest('Nenhuma linha escolhida.');
  if (items.length > 500) throw badRequest('Lance no máximo 500 linhas por vez.');
  const results = [];

  for (const item of items) {
    try {
      const line = await getLine(item?.line_id);
      if (line.status !== 'PENDING' || line.cash_movement_id) {
        results.push({ line_id: Number(line.id), ok: false, error: 'Linha já conciliada ou ignorada.' });
        continue;
      }
      const account = await getBankAccount(line.bank_account_id);
      const amount = round2(line.amount);
      const isIn = amount > 0;
      const day = /^\d{4}-\d{2}-\d{2}/.test(String(item?.movement_date || '')) ? String(item.movement_date).slice(0, 10) : line.line_day;
      const notes = String(item?.notes ?? '').trim() || `Conciliação extrato ${account?.name || ''}: ${line.description || ''}`.trim();

      let payable = null;
      const payableId = toId(item?.accounts_payable_id);
      if (payableId && !isIn) {
        await ensureDebtPayableColumns().catch(() => {});
        payable = await getAccountPayable(payableId);
        if (!payable) throw badRequest(`Conta a pagar #${payableId} não encontrada.`);
        if (payable.debt_id) throw badRequest(`A conta a pagar #${payableId} é de Compromisso Financeiro: pague pela parcela.`);
      }

      const movement = await createMovement({
        movement_date: `${day}T12:00:00`,
        movement_type: isIn ? 'ENTRADA' : 'SAIDA',
        cash_account: account?.name || '',
        bank_account_id: line.bank_account_id,
        amount: Math.abs(amount),
        document_type: item?.document_type || null,
        document_number: item?.document_number || line.document_number || (payable ? payable.invoice_number || String(payable.id) : null),
        supplier_name: String(item?.supplier_name || '').trim() || (payable?.supplier_name ?? null) || nameFromDescription(line.description) || null,
        notes,
        penalty_amount: 0,
        interest_amount: 0,
        fee_amount: 0,
        category: item?.category ?? (payable?.category_id != null ? String(payable.category_id) : null),
        subcategory: item?.subcategory ?? (payable?.subcategory_id != null ? String(payable.subcategory_id) : null),
        chart_account_id: item?.chart_account_id ?? payable?.chart_account_id ?? null,
        is_active: true,
      });

      await q(
        `UPDATE "bankStatementLines" SET status = 'LINKED', cash_movement_id = $1, updated_at = NOW() WHERE id = $2`,
        [movement.id, line.id]
      );

      let paid = null;
      if (payable) {
        paid = await payAccountPayable(payable.id, {
          payment_date: day,
          paid_increment: Math.abs(amount),
          observacao: `Conciliação do extrato ${account?.name || ''}`.trim(),
        });
      }

      results.push({
        line_id: Number(line.id),
        ok: true,
        cash_movement_id: Number(movement.id),
        accounts_payable_id: paid ? Number(paid.id) : null,
      });
    } catch (err) {
      results.push({ line_id: toId(item?.line_id), ok: false, error: err?.statusCode ? err.message : 'Erro ao lançar.' });
      if (!err?.statusCode) console.error('[CONCILIACAO][LANCAR]', err);
    }
  }

  return {
    posted: results.filter((r) => r.ok).length,
    failed: results.filter((r) => !r.ok).length,
    results,
  };
}

/**
 * Lançamentos feitos pela conciliação que ficaram sem Nome no Caixa,
 * com o nome proposto a partir do histórico do extrato.
 */
export async function listUnnamedPosted({ bank_account_id } = {}) {
  const params = [];
  let where = '';
  const accId = toId(bank_account_id);
  if (accId) { params.push(accId); where = `AND l.bank_account_id = $1`; }
  const { rows } = await q(
    `SELECT m.id, to_char(m.movement_date, 'YYYY-MM-DD') AS movement_date, m.movement_type,
            (COALESCE(m.amount,0) + COALESCE(m.penalty_amount,0) + COALESCE(m.interest_amount,0) + COALESCE(m.fee_amount,0))::float AS total,
            m.cash_account, l.description
       FROM "bankStatementLines" l
       JOIN "cashMoviments" m ON m.id = l.cash_movement_id
      WHERE COALESCE(TRIM(m.supplier_name), '') = ''
        AND COALESCE(m.is_active, true) = true
        ${where}
      ORDER BY m.movement_date, m.id`,
    params
  );
  return rows
    .map((r) => ({ ...r, id: Number(r.id), name: nameFromDescription(r.description) }))
    .filter((r) => r.name);
}

/** Preenche o Nome dos lançamentos escolhidos (só os que continuam sem nome). */
export async function fillUnnamedPosted(ids = []) {
  const wanted = new Set((Array.isArray(ids) ? ids : []).map(toId).filter(Boolean));
  if (!wanted.size) throw badRequest('Nenhum lançamento escolhido.');
  const list = (await listUnnamedPosted()).filter((r) => wanted.has(r.id));
  let updated = 0;
  for (const r of list) {
    const out = await q(
      `UPDATE "cashMoviments" SET supplier_name = $1
        WHERE id = $2 AND COALESCE(TRIM(supplier_name), '') = ''`,
      [r.name, r.id]
    );
    updated += out.rowCount || 0;
  }
  return { updated };
}
