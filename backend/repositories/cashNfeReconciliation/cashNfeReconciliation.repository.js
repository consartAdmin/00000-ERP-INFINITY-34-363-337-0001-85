// ╔════════════════════════════════════════════════════════════════════╗
// ║ cashNfeReconciliation.repository.js — Saídas do Caixa x DF-e       ║
// ║ Cruza as NF-e recebidas no CNPJ (Gestão DF-e, "nfeInbox") com as   ║
// ║ SAÍDAS do Caixa ("cashMoviments") de todas as contas:              ║
// ║  1) vínculo feito à mão ("cashNfeLinks")                           ║
// ║  2) nota já ligada à saída no Caixa (botão Nota, fiscal_document)  ║
// ║  3) Nº Doc da saída = número da nota (+ fornecedor ou valor)       ║
// ║  4) mesmo valor do total ou de uma duplicata + mesmo fornecedor    ║
// ║ Resultado: Notas sem pagamento / Saídas sem nota / Valor diferente ║
// ║            / Conciliadas / Ignoradas. Nada é gravado no cálculo.   ║
// ╚════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import { ensureCashNfeSchema } from './cashNfeReconciliation.schema.js';
import { ensureTransfersSchema } from '../cashMoviments/cashTransfers.schema.js';
import { ensureFiscalDocumentsSchema } from '../cashFiscalDocuments/cashFiscalDocuments.schema.js';
import { ensureReconciliationSchema } from '../cashReconciliation/cashReconciliation.schema.js';
import { MOVEMENT_TOTAL_SQL, MOVEMENT_TYPE_SQL } from '../bankAccountsBalance/bankAccountsBalance.sql.js';
import { similarity } from '../cashReconciliation/cashReconciliation.repository.js';

const DAY_MS = 86400000;
const BEFORE_DAYS = 30; // pagamento antecipado: saída até 30 dias antes da emissão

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

async function q(text, params = []) {
  await ensureCashNfeSchema();
  await ensureTransfersSchema();       // "cashMoviments".transfer_id
  await ensureFiscalDocumentsSchema(); // "cashMoviments".fiscal_document_id
  await ensureReconciliationSchema();  // "bankStatementLines" (data no extrato)
  return pool.query(text, params);
}

/** Consulta opcional: tabela/coluna que não existe neste banco → lista vazia. */
async function qOptional(text, params = []) {
  try {
    return (await q(text, params)).rows;
  } catch (err) {
    if (['42P01', '42703'].includes(err?.code)) return [];
    throw err;
  }
}

const toId = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};
const round2 = (n) => Math.round(Number(n) * 100) / 100;
const same = (a, b) => Math.abs(Number(a) - Number(b)) < 0.005;
const digits = (v) => String(v ?? '').replace(/\D+/g, '');
const dayNum = (iso) => Math.round(Date.parse(`${String(iso).slice(0, 10)}T00:00:00Z`) / DAY_MS);
const isoOf = (n) => new Date(n * DAY_MS).toISOString().slice(0, 10);
const isIso = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));

function todayIso() {
  // data de Brasília (o servidor roda em UTC)
  return new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
}

/** "000091349" → "91349"; "8941/002" → "8941"; vazio se não parecer número de nota */
function normDoc(v) {
  const head = String(v ?? '').split(/[/\\-]/)[0];
  const d = digits(head).replace(/^0+/, '');
  return d.length && d.length <= 9 ? d : '';
}

/** Duplicatas do XML (<cobr><dup><nDup/><dVenc/><vDup/></dup></cobr>) */
function parseDups(cobr) {
  const out = [];
  const re = /<dup>([\s\S]*?)<\/dup>/g;
  let m;
  while ((m = re.exec(String(cobr || '')))) {
    const tag = (t) => (m[1].match(new RegExp(`<${t}>([^<]*)</${t}>`)) || [])[1] || '';
    const value = Number(tag('vDup'));
    if (!(value > 0)) continue;
    out.push({ number: tag('nDup'), due_date: isIso(tag('dVenc')) ? tag('dVenc') : '', value: round2(value) });
  }
  return out;
}

const brl = (n) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const brDate = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '');

/* ============================ leitura ============================== */

const NOTE_SQL = `
  SELECT ni.id, ni.chave_nfe, ni.numero, ni.serie, ni.cnpj_empresa,
         ni.emitente_cnpj, ni.emitente_razao, ni.valor_total::float AS total,
         to_char(COALESCE(ni.data_emissao, ni.data_autorizacao), 'YYYY-MM-DD') AS issue_date,
         ni.situacao,
         substring(ni.xml_completo from '<cobr>[\\s\\S]*?</cobr>') AS cobr,
         EXISTS (SELECT 1 FROM "inboundInvoices" i WHERE i.access_key = ni.chave_nfe) AS has_entry,
         COALESCE(ni.entrada_criada, false) AS entrada_criada,
         EXISTS (SELECT 1 FROM "cashNfeIgnored" g WHERE g.nfe_inbox_id = ni.id) AS ignored
    FROM "nfeInbox" ni`;

const NOTE_FILTER = `
  UPPER(COALESCE(ni.situacao, '')) NOT LIKE '%CANCEL%'
  AND UPPER(COALESCE(ni.situacao, '')) NOT LIKE '%DENEG%'
  AND COALESCE(ni.emitente_cnpj, '') <> COALESCE(ni.cnpj_empresa, '')
  AND UPPER(COALESCE(ni.manifestacao->>'operacao', '')) NOT IN ('DESCONHECIMENTO', 'NAO_REALIZADA')`;

function noteView(r) {
  const dups = parseDups(r.cobr);
  return {
    id: Number(r.id),
    key: r.chave_nfe,
    number: String(r.numero || '').replace(/^0+/, '') || String(r.numero || ''),
    series: r.serie || '',
    issuer_cnpj: digits(r.emitente_cnpj),
    issuer_name: r.emitente_razao || '',
    total: round2(r.total || 0),
    issue_date: r.issue_date,
    has_entry: !!(r.has_entry || r.entrada_criada),
    ignored: !!r.ignored,
    dups,
  };
}

async function loadNotes({ start, end, ids } = {}) {
  const params = [];
  const where = [NOTE_FILTER];
  if (ids) {
    params.push(ids);
    where.push(`ni.id = ANY($${params.length}::int[])`);
  } else {
    params.push(start, end);
    where.push(`COALESCE(ni.data_emissao, ni.data_autorizacao) >= $1::date
                AND COALESCE(ni.data_emissao, ni.data_autorizacao) < ($2::date + INTERVAL '1 day')`);
  }
  let rows;
  try {
    rows = (await q(`${NOTE_SQL} WHERE ${where.join(' AND ')} ORDER BY issue_date, id`, params)).rows;
  } catch (err) {
    // banco sem Nota de Entrada: refaz sem o EXISTS
    if (err?.code !== '42P01') throw err;
    const sql = NOTE_SQL.replace(/EXISTS \(SELECT 1 FROM "inboundInvoices"[^)]*\)/, 'false');
    rows = (await q(`${sql} WHERE ${where.join(' AND ')} ORDER BY issue_date, id`, params)).rows;
  }
  return rows.map(noteView);
}

async function loadMovements({ from, to, ids } = {}) {
  const params = [];
  const where = [`COALESCE(m.is_active, true) = true`, `${MOVEMENT_TYPE_SQL} LIKE 'SAID%'`, `m.transfer_id IS NULL`];
  if (ids) {
    params.push(ids);
    where.push(`m.id = ANY($${params.length}::bigint[])`);
  } else {
    params.push(from, to);
    where.push(`m.movement_date >= $1::date AND m.movement_date < ($2::date + INTERVAL '1 day')`);
  }
  const { rows } = await q(
    `SELECT m.id, to_char(m.movement_date, 'YYYY-MM-DD') AS movement_date,
            m.cash_account, m.bank_account_id, m.amount::float AS amount, ${MOVEMENT_TOTAL_SQL}::float AS total,
            m.supplier_name, m.document_number, m.document_type, m.notes,
            m.chart_account_id, coa.code AS chart_code, coa.description AS chart_name,
            fd.document_number AS fd_number, fd.issuer_tax_id AS fd_tax_id, fd.issuer_name AS fd_issuer,
            EXISTS (SELECT 1 FROM "cashNfeNoInvoice" x WHERE x.cash_movement_id = m.id) AS no_invoice,
            (SELECT to_char(MIN(bl.line_date), 'YYYY-MM-DD') FROM "bankStatementLines" bl
              WHERE bl.cash_movement_id = m.id) AS statement_date
       FROM "cashMoviments" m
       LEFT JOIN "chartOfAccounts" coa ON coa.id = m.chart_account_id
       LEFT JOIN "cashFiscalDocuments" fd ON fd.id = m.fiscal_document_id
      WHERE ${where.join(' AND ')}
      ORDER BY m.movement_date, m.id`,
    params
  );
  return rows.map((r) => ({
    id: Number(r.id),
    date: r.movement_date,
    day: dayNum(r.movement_date),
    account: r.cash_account || '',
    bank_account_id: r.bank_account_id != null ? Number(r.bank_account_id) : null,
    amount: round2(r.amount || 0),
    total: round2(r.total || 0),
    name: r.supplier_name || '',
    notes: r.notes || '',
    document_number: r.document_number || '',
    document_type: r.document_type || '',
    chart_code: r.chart_code || '',
    chart: r.chart_code ? `${r.chart_code} ${r.chart_name || ''}`.trim() : '',
    fd_number: normDoc(r.fd_number),
    fd_tax_id: digits(r.fd_tax_id),
    fd_issuer: r.fd_issuer || '',
    no_invoice: !!r.no_invoice,
    statement_date: r.statement_date || '',
  }));
}

/** CNPJ do fornecedor do Caixa pelo nome no cadastro de Fornecedores */
async function loadSupplierTaxIds() {
  const rows = await qOptional(
    `SELECT UPPER(TRIM(name)) AS name, regexp_replace(COALESCE(tax_id, ''), '\\D', '', 'g') AS tax_id
       FROM suppliers WHERE COALESCE(tax_id, '') <> ''`
  );
  const map = new Map();
  for (const r of rows) if (r.name && r.tax_id) map.set(r.name, r.tax_id);
  return map;
}

/** Contas a Pagar das notas (chave no documento ou parcela da Nota de Entrada) */
async function loadPayables(notes) {
  if (!notes.length) return new Map();
  const rows = await qOptional(
    `WITH n AS (SELECT * FROM unnest($1::int[], $2::text[]) AS t(id, chave))
     SELECT n.id AS nfe_id, ap.id, ap.status, ap.total_value::float AS total_value,
            COALESCE(ap.amount_paid, 0)::float AS amount_paid, to_char(ap.due_date, 'YYYY-MM-DD') AS due_date,
            to_char(ap.payment_date, 'YYYY-MM-DD') AS payment_date
       FROM n
       JOIN "accountsPayable" ap
         ON ap.document_number = n.chave
         OR (ap.source_type = 'INBOUND_INSTALLMENT' AND ap.source_id IN (
               SELECT ii.inbound_installment_id
                 FROM "inboundInvoiceInstallments" ii
                 JOIN "inboundInvoices" i ON i.inbound_id = ii.inbound_id
                WHERE i.access_key = n.chave))
      ORDER BY ap.due_date, ap.id`,
    [notes.map((n) => n.id), notes.map((n) => n.key)]
  );
  const map = new Map();
  for (const r of rows) {
    const list = map.get(Number(r.nfe_id)) || [];
    if (!list.some((x) => x.id === Number(r.id))) {
      const paid = /^(PAI|PAG|QUIT|BAIX)/i.test(String(r.status || '')) || (r.total_value > 0 && r.amount_paid >= r.total_value - 0.005);
      list.push({
        id: Number(r.id),
        due_date: r.due_date,
        total: round2(r.total_value),
        amount_paid: round2(r.amount_paid),
        payment_date: r.payment_date || '',
        paid,
        status: r.status,
      });
    }
    map.set(Number(r.nfe_id), list);
  }
  return map;
}

async function loadLinks({ nfeIds = [], movementIds = [] }) {
  const { rows } = await q(
    `SELECT l.nfe_inbox_id, l.cash_movement_id, ni.numero
       FROM "cashNfeLinks" l
       LEFT JOIN "nfeInbox" ni ON ni.id = l.nfe_inbox_id
      WHERE l.nfe_inbox_id = ANY($1::int[]) OR l.cash_movement_id = ANY($2::bigint[])`,
    [nfeIds, movementIds]
  );
  return rows.map((r) => ({ nfe_id: Number(r.nfe_inbox_id), movement_id: Number(r.cash_movement_id), number: r.numero }));
}

/* ============================ casamento ============================ */

function makeSupplierTest(taxIds) {
  const taxOf = (m) => m.fd_tax_id || taxIds.get(String(m.name || '').trim().toUpperCase()) || '';
  return (note, m) => {
    const tax = taxOf(m);
    if (tax && note.issuer_cnpj) {
      if (tax === note.issuer_cnpj) return true;
      if (tax.length === 14 && note.issuer_cnpj.length === 14 && tax.slice(0, 8) === note.issuer_cnpj.slice(0, 8)) return true;
    }
    return similarity(note.issuer_name, `${m.name} ${m.fd_issuer}`) > 0;
  };
}

/** Valores que uma saída pode ter para esta nota: total ou uma duplicata */
const valueMatches = (note, m) => same(m.amount, note.total) || same(m.total, note.total)
  || note.dups.some((d) => same(m.amount, d.value) || same(m.total, d.value));

function movementView(m) {
  return {
    id: m.id,
    date: m.date,
    account: m.account,
    name: m.name,
    notes: m.notes,
    document_number: m.document_number,
    chart: m.chart,
    amount: m.amount,
    total: m.total,
    statement_date: m.statement_date || '',
  };
}

function noteRef(n) {
  return {
    id: n.id,
    key: n.key,
    number: n.number,
    series: n.series,
    issuer_name: n.issuer_name,
    issuer_cnpj: n.issuer_cnpj,
    total: n.total,
    issue_date: n.issue_date,
    has_entry: n.has_entry,
    dups: n.dups,
  };
}

/**
 * Resultado da conciliação do período (calculado na hora).
 * Filtros de conta e plano de contas valem para a lista "Saídas sem nota";
 * o casamento olha as saídas de todas as contas.
 */
export async function getDfeReconciliation({ start, end, bank_account_id, chart_prefix, days } = {}) {
  const today = todayIso();
  const startIso = isIso(start) ? start : `${today.slice(0, 8)}01`;
  const endIso = isIso(end) ? end : today;
  if (startIso > endIso) throw badRequest('Período inválido.');
  if (dayNum(endIso) - dayNum(startIso) > 370) throw badRequest('Escolha um período de até 12 meses.');
  const windowDays = Math.min(Math.max(Number.parseInt(days, 10) || 60, 0), 180);
  const accountId = toId(bank_account_id);
  const chartPrefix = String(chart_prefix || '').trim();

  const notes = await loadNotes({ start: startIso, end: endIso });
  const from = isoOf(dayNum(startIso) - BEFORE_DAYS);
  const to = isoOf(Math.max(dayNum(endIso) + windowDays, dayNum(endIso)));
  const movements = await loadMovements({ from, to });
  const byId = new Map(movements.map((m) => [m.id, m]));
  const links = await loadLinks({ nfeIds: notes.map((n) => n.id), movementIds: movements.map((m) => m.id) });
  const [taxIds, payables] = await Promise.all([loadSupplierTaxIds(), loadPayables(notes)]);
  const sameSupplier = makeSupplierTest(taxIds);

  const used = new Map();                      // movement id → nfe id
  const matched = new Map(notes.map((n) => [n.id, []])); // nfe id → [{m, how}]
  const manualNotes = new Set();
  const take = (note, m, how) => {
    used.set(m.id, note.id);
    matched.get(note.id).push({ m, how });
  };

  // 1) vínculos feitos à mão (a saída pode estar fora da janela: busca)
  const missingLinked = links.filter((l) => !byId.has(l.movement_id) && matched.has(l.nfe_id)).map((l) => l.movement_id);
  if (missingLinked.length) for (const m of await loadMovements({ ids: missingLinked })) byId.set(m.id, m);
  for (const l of links) {
    const m = byId.get(l.movement_id);
    if (!m) continue;
    if (matched.has(l.nfe_id)) {
      take(notes.find((n) => n.id === l.nfe_id), m, 'MANUAL');
      manualNotes.add(l.nfe_id);
    } else {
      used.set(m.id, l.nfe_id); // vinculada a nota de outro período
    }
  }

  const inWindow = (note, m) => m.day >= dayNum(note.issue_date) - BEFORE_DAYS && m.day <= dayNum(note.issue_date) + windowDays;
  const free = (m) => !used.has(m.id);

  for (const note of notes) {
    if (manualNotes.has(note.id)) continue; // à mão manda: não completa sozinho
    // 2) nota informada no Caixa (botão Nota) com o mesmo número
    for (const m of movements) {
      if (!free(m) || !m.fd_number || m.fd_number !== note.number) continue;
      if ((m.fd_tax_id && m.fd_tax_id === note.issuer_cnpj) || similarity(note.issuer_name, m.fd_issuer || m.name) > 0) {
        take(note, m, 'NOTA_CAIXA');
      }
    }
    // 3) Nº Doc = chave ou número da nota (+ fornecedor ou valor)
    for (const m of movements) {
      if (!free(m)) continue;
      const docDigits = digits(m.document_number);
      if (docDigits.length === 44) {
        if (docDigits === note.key) take(note, m, 'CHAVE');
        continue;
      }
      if (normDoc(m.document_number) !== note.number || !inWindow(note, m)) continue;
      if (sameSupplier(note, m) || valueMatches(note, m)) take(note, m, 'DOCUMENTO');
    }
  }

  // 4) mesmo valor (total ou duplicata) + mesmo fornecedor, data mais próxima
  for (const note of notes) {
    if (manualNotes.has(note.id) || matched.get(note.id).length) continue;
    const targets = note.dups.length > 1 ? note.dups.map((d) => ({ value: d.value, due: d.due_date })) : [{ value: note.total, due: note.issue_date }];
    for (const t of targets) {
      const ref = dayNum(t.due || note.issue_date);
      const pick = movements
        .filter((m) => free(m) && inWindow(note, m) && (same(m.amount, t.value) || same(m.total, t.value)) && sameSupplier(note, m))
        .sort((a, b) => Math.abs(a.day - ref) - Math.abs(b.day - ref) || a.id - b.id)[0];
      if (pick) take(note, pick, note.dups.length > 1 ? 'PARCELA' : 'VALOR');
    }
  }

  // ---------- classificação das notas ----------
  const HOW = {
    MANUAL: 'Vinculado à mão',
    NOTA_CAIXA: 'Nota informada no Caixa',
    CHAVE: 'Chave da NF-e no Nº Doc',
    DOCUMENTO: 'Nº do documento',
    PARCELA: 'Parcelas da nota',
    VALOR: 'Valor + fornecedor',
  };
  const out = { missing: [], value_diff: [], matched: [], ignored: [] };
  const unmatchedNotes = [];

  for (const note of notes) {
    const list = matched.get(note.id);
    const pays = payables.get(note.id) || [];
    const base = { note: noteRef(note), payables: pays };
    if (note.ignored) {
      out.ignored.push({ ...base, kind: 'NOTE', movements: list.map((x) => movementView(x.m)) });
      continue;
    }
    if (!list.length) {
      unmatchedNotes.push(note);
      const openPays = pays.filter((p) => !p.paid);
      let status = '';
      if (!pays.length) status = note.has_entry ? 'Sem conta a pagar' : 'Sem entrada';
      else if (!openPays.length) status = 'Contas a Pagar diz paga, mas a saída não foi achada';
      else if (openPays.every((p) => p.due_date && p.due_date > today)) status = 'Ainda não venceu';
      else status = 'Conta a pagar vencida';
      out.missing.push({ ...base, status, suggestion: null });
      continue;
    }
    const paid = round2(list.reduce((s, x) => s + x.m.amount, 0));
    const remaining = round2(note.total - paid);
    const howSet = [...new Set(list.map((x) => x.how))];
    const row = {
      ...base,
      movements: list.map((x) => movementView(x.m)),
      how: howSet.map((h) => HOW[h] || h).join(' + '),
      manual: howSet.includes('MANUAL'),
      paid,
      remaining,
    };
    if (Math.abs(remaining) < 0.01) {
      out.matched.push(row);
      continue;
    }
    const futureDups = round2(note.dups.filter((d) => d.due_date && d.due_date > today).reduce((s, d) => s + d.value, 0));
    const futurePays = round2(pays.filter((p) => !p.paid && p.due_date && p.due_date > today).reduce((s, p) => s + p.total, 0));
    if (remaining > 0 && (futureDups >= remaining - 0.01 || futurePays >= remaining - 0.01)) {
      row.partial = `${list.length} de ${Math.max(note.dups.length, list.length + 1)} pagas · falta ${brl(remaining)} a vencer`;
      out.matched.push(row);
      continue;
    }
    row.diff_text = remaining > 0 ? `Falta ${brl(remaining)}` : `Pago ${brl(-remaining)} a mais`;
    out.value_diff.push(row);
  }

  // ---------- saídas sem nota (no período, com os filtros) ----------
  const startDay = dayNum(startIso);
  const endDay = dayNum(endIso);
  const inScope = (m) => m.day >= startDay && m.day <= endDay
    && (!accountId || m.bank_account_id === accountId)
    && (!chartPrefix || m.chart_code.startsWith(chartPrefix));
  const onlyCash = [];
  for (const m of movements) {
    if (used.has(m.id) || !inScope(m)) continue;
    if (m.no_invoice) {
      out.ignored.push({ kind: 'MOVEMENT', movement: movementView(m) });
      continue;
    }
    onlyCash.push(m);
  }

  // ---------- sugestões (não casam sozinhas) ----------
  const suggestedMovement = new Set();
  for (const row of out.missing) {
    const note = notes.find((n) => n.id === row.note.id);
    const cand = movements
      .filter((m) => free(m) && !m.no_invoice && !suggestedMovement.has(m.id) && inWindow(note, m) && valueMatches(note, m))
      .map((m) => ({ m, sim: sameSupplier(note, m) ? 1 : 0, diff: Math.abs(m.day - dayNum(note.issue_date)) }))
      .sort((a, b) => b.sim - a.sim || a.diff - b.diff)[0];
    if (cand) {
      suggestedMovement.add(cand.m.id);
      const dup = note.dups.length > 1 ? note.dups.findIndex((d) => same(cand.m.amount, d.value) || same(cand.m.total, d.value)) : -1;
      row.suggestion = {
        movement: movementView(cand.m),
        reason: dup >= 0 ? `Mesmo valor da ${dup + 1}ª parcela` : (cand.sim ? 'Mesmo valor e fornecedor' : 'Mesmo valor, nome diferente'),
      };
    }
  }

  out.only_cash = onlyCash.map((m) => {
    const note = unmatchedNotes
      .filter((n) => (valueMatches(n, m) || sameSupplier(n, m)) && m.day >= dayNum(n.issue_date) - BEFORE_DAYS && m.day <= dayNum(n.issue_date) + windowDays)
      .map((n) => ({ n, score: (valueMatches(n, m) ? 2 : 0) + (sameSupplier(n, m) ? 1 : 0) }))
      .sort((a, b) => b.score - a.score || Math.abs(dayNum(a.n.issue_date) - m.day) - Math.abs(dayNum(b.n.issue_date) - m.day))[0];
    return {
      movement: movementView(m),
      suggestion: note
        ? {
            note: noteRef(note.n),
            reason: note.score >= 3 ? 'Mesmo valor e fornecedor' : note.score === 2 ? 'Mesmo valor' : 'Mesmo fornecedor, valor diferente',
          }
        : null,
    };
  });

  const sum = (arr, f) => round2(arr.reduce((s, x) => s + f(x), 0));
  return {
    period: { start: startIso, end: endIso, days: windowDays },
    kpis: {
      notes: notes.filter((n) => !n.ignored).length,
      notes_total: sum(notes.filter((n) => !n.ignored), (n) => n.total),
      matched: out.matched.length,
      missing: out.missing.length,
      missing_total: sum(out.missing, (r) => r.note.total),
      value_diff: out.value_diff.length,
      only_cash: out.only_cash.length,
      only_cash_total: sum(out.only_cash, (r) => r.movement.amount),
      ignored: out.ignored.length,
    },
    ...out,
  };
}

/* ============================== ações ============================== */

async function requireNote(id) {
  const nfeId = toId(id);
  if (!nfeId) throw badRequest('Nota inválida.');
  const [note] = await loadNotes({ ids: [nfeId] });
  if (!note) throw notFound('Nota não encontrada na Gestão DF-e.');
  return note;
}

/** Saídas que podem ser desta nota (todas as contas) */
export async function listMovementCandidates(nfeId, { days } = {}) {
  const note = await requireNote(nfeId);
  const windowDays = Math.min(Math.max(Number.parseInt(days, 10) || 60, 0), 180);
  const issue = dayNum(note.issue_date);
  const movements = await loadMovements({ from: isoOf(issue - BEFORE_DAYS), to: isoOf(issue + windowDays) });
  const links = await loadLinks({ movementIds: movements.map((m) => m.id) });
  const linkOf = new Map(links.map((l) => [l.movement_id, l]));
  const sameSupplier = makeSupplierTest(await loadSupplierTaxIds());
  const rows = movements
    .map((m) => {
      const link = linkOf.get(m.id);
      const value = valueMatches(note, m);
      const supplier = sameSupplier(note, m);
      return {
        ...movementView(m),
        linked_here: link?.nfe_id === note.id,
        linked_to: link && link.nfe_id !== note.id ? `NF-e ${String(link.number || '').replace(/^0+/, '')}` : '',
        no_invoice: m.no_invoice,
        value_match: value,
        supplier_match: supplier,
        score: (link?.nfe_id === note.id ? 8 : 0) + (value ? 4 : 0) + (supplier ? 2 : 0) + (normDoc(m.document_number) === note.number ? 2 : 0),
        gap: Math.abs(m.day - issue),
      };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.gap - b.gap)
    .slice(0, 80);
  return { note: noteRef(note), movements: rows };
}

/** Notas que podem ser desta saída */
export async function listNoteCandidates(movementId, { days } = {}) {
  const id = toId(movementId);
  if (!id) throw badRequest('Saída inválida.');
  const [m] = await loadMovements({ ids: [id] });
  if (!m) throw notFound('Saída não encontrada no Caixa.');
  const windowDays = Math.min(Math.max(Number.parseInt(days, 10) || 60, 0), 180);
  const notes = (await loadNotes({ start: isoOf(m.day - windowDays), end: isoOf(m.day + BEFORE_DAYS) })).filter((n) => !n.ignored);
  const sameSupplier = makeSupplierTest(await loadSupplierTaxIds());
  const rows = notes
    .map((n) => {
      const value = valueMatches(n, m);
      const supplier = sameSupplier(n, m);
      return {
        ...noteRef(n),
        value_match: value,
        supplier_match: supplier,
        score: (value ? 4 : 0) + (supplier ? 2 : 0) + (normDoc(m.document_number) === n.number ? 2 : 0),
        gap: Math.abs(dayNum(n.issue_date) - m.day),
      };
    })
    .sort((a, b) => b.score - a.score || a.gap - b.gap)
    .slice(0, 80);
  return { movement: movementView(m), notes: rows };
}

/**
 * Vincula saídas a uma nota. fill = preenche Nome e Nº Doc VAZIOS da saída
 * com o emitente e o número da nota.
 */
export async function linkMovements(nfeId, movementIds = [], { fill = false, user = null } = {}) {
  const note = await requireNote(nfeId);
  const ids = [...new Set((Array.isArray(movementIds) ? movementIds : [movementIds]).map(toId).filter(Boolean))];
  if (!ids.length) throw badRequest('Escolha ao menos uma saída do Caixa.');
  const movements = await loadMovements({ ids });
  if (movements.length !== ids.length) throw badRequest('Só saídas ativas do Caixa podem ser vinculadas.');

  const client = await pool.connect();
  try {
    await ensureCashNfeSchema();
    await client.query('BEGIN');
    for (const id of ids) {
      await client.query(
        `INSERT INTO "cashNfeLinks" (nfe_inbox_id, cash_movement_id, created_by) VALUES ($1, $2, $3)
         ON CONFLICT (nfe_inbox_id, cash_movement_id) DO NOTHING`,
        [note.id, id, user]
      );
    }
    await client.query(`DELETE FROM "cashNfeNoInvoice" WHERE cash_movement_id = ANY($1::bigint[])`, [ids]);
    await client.query(`DELETE FROM "cashNfeIgnored" WHERE nfe_inbox_id = $1`, [note.id]);
    let filled = 0;
    if (fill) {
      const r = await client.query(
        `UPDATE "cashMoviments"
            SET supplier_name = COALESCE(NULLIF(TRIM(supplier_name), ''), $2),
                document_number = COALESCE(NULLIF(TRIM(document_number), ''), $3)
          WHERE id = ANY($1::bigint[])
            AND (COALESCE(TRIM(supplier_name), '') = '' OR COALESCE(TRIM(document_number), '') = '')`,
        [ids, note.issuer_name.slice(0, 120) || null, note.number || null]
      );
      filled = r.rowCount || 0;
    }
    await client.query('COMMIT');
    return { linked: ids.length, filled };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** Desfaz os vínculos à mão da nota (ou só de uma saída) */
export async function unlinkMovements(nfeId, movementId = null) {
  const id = toId(nfeId);
  if (!id) throw badRequest('Nota inválida.');
  const mid = toId(movementId);
  const r = mid
    ? await q(`DELETE FROM "cashNfeLinks" WHERE nfe_inbox_id = $1 AND cash_movement_id = $2`, [id, mid])
    : await q(`DELETE FROM "cashNfeLinks" WHERE nfe_inbox_id = $1`, [id]);
  return { removed: r.rowCount || 0 };
}

export async function setNoteIgnored(nfeId, ignored = true, user = null) {
  const note = await requireNote(nfeId);
  if (ignored) {
    await q(`INSERT INTO "cashNfeIgnored" (nfe_inbox_id, created_by) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [note.id, user]);
  } else {
    await q(`DELETE FROM "cashNfeIgnored" WHERE nfe_inbox_id = $1`, [note.id]);
  }
  return { id: note.id, ignored: !!ignored };
}

export async function setMovementNoInvoice(movementId, noInvoice = true, user = null) {
  const id = toId(movementId);
  if (!id) throw badRequest('Saída inválida.');
  const [m] = await loadMovements({ ids: [id] });
  if (!m) throw notFound('Saída não encontrada no Caixa.');
  if (noInvoice) {
    await q(`INSERT INTO "cashNfeNoInvoice" (cash_movement_id, created_by) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [id, user]);
  } else {
    await q(`DELETE FROM "cashNfeNoInvoice" WHERE cash_movement_id = $1`, [id]);
  }
  return { id, no_invoice: !!noInvoice };
}

/** Grupos do plano de contas (1º nível) para o filtro "Saídas consideradas" */
export async function listChartGroups() {
  const rows = await qOptional(
    `SELECT code, description FROM "chartOfAccounts"
      WHERE COALESCE(is_active, true) = true AND code IS NOT NULL AND code !~ '\\.'
      ORDER BY code`
  );
  return rows.map((r) => ({ code: String(r.code), name: r.description || '' }));
}

export const _test = { normDoc, parseDups, brDate };
