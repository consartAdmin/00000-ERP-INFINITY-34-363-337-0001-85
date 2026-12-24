// ╔══════════════════════════════════════════════════════════════════════╗
// ║ types/_finance.js — colunas e buscas do Contas a Receber / Pagar    ║
// ║ Títulos do sistema antigo: em aberto e histórico já pago.           ║
// ║ Nada vai para o Caixa e nenhum boleto é gerado no Asaas.            ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../../config/db.js';
import { norm, text, upper, digits, num, dateISO } from '../excelImport.engine.js';
import { safeRows } from './_common.js';

/** Colunas que marcam o título importado (lote) e o que veio já pago. */
export async function ensureFinanceImportColumns() {
  for (const table of ['accountsReceivable', 'accountsPayable']) {
    try {
      await pool.query(`
        ALTER TABLE public."${table}"
          ADD COLUMN IF NOT EXISTS excel_import_batch_id BIGINT,
          ADD COLUMN IF NOT EXISTS excel_import_paid BOOLEAN NOT NULL DEFAULT FALSE
      `);
    } catch (e) {
      console.warn(`[excelImport] colunas de importação em ${table}:`, e?.message);
    }
  }
}

/** Colunas comuns aos dois (a 1ª coluna, do cliente/fornecedor, fica em cada tipo). */
export const FIN_COLUMNS = [
  { key: 'document_number', label: 'Documento', aliases: ['documento', 'numerodocumento', 'nrodocumento', 'duplicata', 'titulo', 'numerotitulo'], example: '1520/1', hint: 'nº do título/duplicata (com a parcela)' },
  { key: 'invoice_number', label: 'Nota Fiscal', aliases: ['notafiscal', 'nf', 'nfe', 'numeronf', 'numeronota'], example: '1520' },
  { key: 'description', label: 'Descrição', aliases: ['descricao', 'historico', 'referente'], example: 'VENDA NF 1520' },
  { key: 'issue_date', label: 'Emissão', aliases: ['emissao', 'dataemissao', 'datadeemissao', 'data'], example: '05/11/2026' },
  { key: 'due_date', label: 'Vencimento', aliases: ['vencimento', 'datavencimento', 'datadevencimento', 'venc'], required: true, example: '05/12/2026' },
  { key: 'value', label: 'Valor', aliases: ['valor', 'valortitulo', 'valororiginal', 'valordotitulo', 'total'], required: true, example: '1.250,00' },
  { key: 'paid_value', label: 'Valor Pago', aliases: ['valorpago', 'valorrecebido', 'pago', 'recebido'], hint: 'vazio com Data Pagamento = valor cheio' },
  { key: 'payment_date', label: 'Data Pagamento', aliases: ['datapagamento', 'pagamento', 'datarecebimento', 'recebimento', 'databaixa', 'baixa', 'datadepagamento'], hint: 'preenchida = título já pago (histórico)' },
  { key: 'status', label: 'Situação', aliases: ['situacao', 'status', 'estado'], hint: 'Aberto, Pago ou Cancelado (vazio = pela Data Pagamento)' },
  { key: 'fine', label: 'Multa', aliases: ['multa'] },
  { key: 'interest', label: 'Juros', aliases: ['juros'] },
  { key: 'payment_method', label: 'Forma de Pagamento', aliases: ['formadepagamento', 'formapagamento', 'forma', 'meiodepagamento'], example: 'BOLETO', hint: 'pelo nome cadastrado' },
  { key: 'document_type', label: 'Tipo de Documento', aliases: ['tipodedocumento', 'tipodocumento', 'tipodoc'], hint: 'pelo nome cadastrado' },
  { key: 'chart_account', label: 'Plano de Contas', aliases: ['planodecontas', 'planocontas', 'contacontabil', 'conta'], hint: 'código (ex.: 3.1.01) ou nome' },
  { key: 'bank_account', label: 'Conta Bancária', aliases: ['contabancaria', 'banco', 'contacorrente', 'portador'], hint: 'pelo nome cadastrado' },
  { key: 'notes', label: 'Observações', aliases: ['observacoes', 'observacao', 'obs'] },
];

const PAID = ['pago', 'paga', 'quitado', 'quitada', 'liquidado', 'liquidada', 'baixado', 'baixada', 'recebido', 'recebida', 'paid', 'received', 'pg'];
const OPEN = ['aberto', 'aberta', 'emaberto', 'pendente', 'avencer', 'vencido', 'vencida', 'atrasado', 'open', 'pending', 'overdue'];
const CANCEL = ['cancelado', 'cancelada', 'cancelled', 'canceled', 'estornado', 'estornada'];
const PARTIAL = ['parcial', 'pagoparcial', 'parcialmentepago', 'partial'];

/** Lookups por nome dos cadastros do financeiro (uma vez por análise). */
export async function financeLookups() {
  const [methods, docTypes, charts, banks] = await Promise.all([
    safeRows('SELECT "paymentMethods_id" AS id, name FROM public."paymentMethods" WHERE active IS NOT FALSE'),
    safeRows('SELECT id, name FROM public."cashDocumentTypes" WHERE is_active IS NOT FALSE'),
    safeRows('SELECT id, code, description, allows_posting FROM public."chartOfAccounts" WHERE is_active IS NOT FALSE'),
    safeRows('SELECT id, name FROM public."bankAccounts" WHERE is_active IS NOT FALSE'),
  ]);
  const byName = (list, field = 'name') => new Map(list.map((r) => [norm(r[field]), r]));
  const chartByCode = new Map(charts.map((c) => [String(c.code || '').trim(), c]));
  const chartByName = byName(charts, 'description');
  return {
    method: byName(methods),
    docType: byName(docTypes),
    bank: byName(banks),
    chart: (v) => chartByCode.get(text(v)) || chartByName.get(norm(v)) || null,
  };
}

const money = (v) => Math.round(Number(v || 0) * 100) / 100;

/**
 * Lê as colunas do título: { fin, errors, warnings }.
 * kind: 'receivable' | 'payable' (muda só os textos e o status parcial).
 */
export function readFinance(raw, lk, { kind = 'receivable', today = new Date().toISOString().slice(0, 10) } = {}) {
  const errors = [];
  const warnings = [];
  const paidWord = kind === 'payable' ? 'pago' : 'recebido';

  const due = dateISO(raw.due_date);
  if (due === null) errors.push('Sem Vencimento');
  else if (due === undefined) errors.push('Vencimento inválido');
  const issue = dateISO(raw.issue_date);
  if (issue === undefined) errors.push('Emissão inválida');
  const payDate = dateISO(raw.payment_date);
  if (payDate === undefined) errors.push('Data Pagamento inválida');
  if (payDate && payDate > today) warnings.push('Data Pagamento no futuro');

  const value = num(raw.value);
  if (value === null) errors.push('Sem Valor');
  else if (value <= 0) errors.push('Valor precisa ser maior que zero');
  let paid = num(raw.paid_value);
  if (paid !== null && paid < 0) errors.push('Valor Pago inválido');
  const fine = num(raw.fine) || 0;
  const interest = num(raw.interest) || 0;
  if (fine < 0 || interest < 0) errors.push('Multa/Juros inválidos');

  const st = norm(raw.status);
  let status;
  if (st && CANCEL.includes(st)) status = 'CANCELLED';
  else if (st && PARTIAL.includes(st)) status = 'PARTIAL';
  else if (st && PAID.includes(st)) status = 'PAID';
  else if (st && OPEN.includes(st)) status = 'PENDING';
  else if (st) {
    errors.push(`Situação "${text(raw.status)}" não reconhecida (use Aberto, Pago ou Cancelado)`);
    status = 'PENDING';
  } else if (payDate || (paid !== null && value !== null && paid >= value)) status = 'PAID';
  else if (paid) status = 'PARTIAL';
  else status = 'PENDING';

  if (status === 'PAID') {
    if (paid === null || paid === 0) paid = money(value + fine + interest);
    if (!payDate) errors.push(`Título ${paidWord} sem Data Pagamento`);
  } else if (status === 'PARTIAL') {
    if (!paid) errors.push('Parcial sem Valor Pago');
    if (!payDate) warnings.push('Parcial sem Data Pagamento');
  } else if (status === 'PENDING' && paid) {
    warnings.push('Aberto com Valor Pago: fica como parcial');
    status = 'PARTIAL';
  }
  if (status === 'PENDING' || status === 'CANCELLED') paid = paid || 0;
  // Contas a Pagar não tem status parcial: fica Aberto com o valor pago
  if (kind === 'payable' && status === 'PARTIAL') status = 'PENDING';

  const pick = (map, v, label) => {
    if (!text(v)) return null;
    const hit = map.get(norm(v));
    if (!hit) warnings.push(`${label} "${text(v)}" não cadastrado: fica vazio`);
    return hit?.id ?? null;
  };
  const methodId = pick(lk.method, raw.payment_method, 'Forma de Pagamento');
  const docTypeId = pick(lk.docType, raw.document_type, 'Tipo de Documento');
  const bankId = pick(lk.bank, raw.bank_account, 'Conta Bancária');
  let chartId = null;
  if (text(raw.chart_account)) {
    const c = lk.chart(raw.chart_account);
    if (!c) warnings.push(`Plano de Contas "${text(raw.chart_account)}" não cadastrado: fica vazio`);
    else if (c.allows_posting === false) warnings.push(`Plano de Contas "${text(raw.chart_account)}" é sintético: fica vazio`);
    else chartId = c.id;
  }

  return {
    errors,
    warnings,
    fin: {
      document_number: text(raw.document_number).slice(0, 60) || null,
      invoice_number: text(raw.invoice_number).slice(0, 60) || null,
      description: upper(raw.description),
      issue_date: issue || null,
      due_date: due || null,
      payment_date: status === 'PAID' || status === 'PARTIAL' ? (payDate || null) : null,
      value: value === null ? null : money(value),
      paid: money(paid),
      status,
      fine: money(fine),
      interest: money(interest),
      payment_method_id: methodId,
      document_type_id: docTypeId,
      chart_account_id: chartId,
      bank_account_id: bankId,
      notes: text(raw.notes) || null,
    },
  };
}

export const STATUS_LABEL = Object.freeze({
  PENDING: 'Aberto', PARTIAL: 'Parcial', PAID: 'Pago', CANCELLED: 'Cancelado',
});

/** Chave para achar o mesmo título já cadastrado (ou repetido na planilha). */
export const finKey = (partyId, f) => [
  partyId, digits(f.document_number) || upper(f.document_number), f.due_date, Number(f.value || 0).toFixed(2),
].join('|');

/**
 * Remover do desfazer: só apaga o título se ninguém mexeu nele depois da
 * importação (mesmo status/valor pago) e se nada aponta para ele (Caixa,
 * anexos, cobrança Asaas…).
 */
export function financeRemover(table, refCols) {
  let refTables = null;
  return async (client, id) => {
    const { rows } = await client.query(
      `SELECT id, status, amount_paid, excel_import_batch_id,
              (updated_at > created_at + interval '2 minutes') AS changed
         FROM public."${table}" WHERE id = $1`,
      [Number(id)],
    );
    const row = rows[0];
    if (!row) return;
    if (row.changed) throw new Error('alterado depois da importação');
    if (!refTables) {
      const { rows: cols } = await client.query(
        `SELECT c.table_name, c.column_name FROM information_schema.columns c
           JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
          WHERE c.table_schema = 'public' AND c.column_name = ANY($1::text[]) AND c.table_name <> $2`,
        [refCols, table],
      );
      refTables = cols;
    }
    for (const r of refTables) {
      const { rows: used } = await client.query(
        `SELECT 1 FROM public."${r.table_name.replace(/"/g, '')}" WHERE "${r.column_name.replace(/"/g, '')}" = $1 LIMIT 1`,
        [Number(id)],
      );
      if (used.length) throw new Error(`já usado (${r.table_name})`);
    }
    await client.query(`DELETE FROM public."${table}" WHERE id = $1`, [Number(id)]);
  };
}

export const FIN_PREVIEW = [
  { key: 'document', label: 'Documento', w: 4 },
  { key: 'due', label: 'Vencimento', w: 4 },
  { key: 'value', label: 'Valor', w: 4, money: true },
  { key: 'situation', label: 'Aberto/Pago', w: 3 },
  { key: 'paid', label: 'Pago', w: 4, money: true },
  { key: 'paid_at', label: 'Pago em', w: 4 },
];

const br = (iso) => (iso ? iso.split('-').reverse().join('/') : '');

export function finDisplay(f) {
  return {
    document: [f.document_number, f.invoice_number && f.invoice_number !== f.document_number ? `NF ${f.invoice_number}` : ''].filter(Boolean).join(' · '),
    due: br(f.due_date),
    value: f.value ?? '',
    situation: STATUS_LABEL[f.status] || f.status,
    paid: f.paid || '',
    paid_at: br(f.payment_date),
  };
}

export function finSummary(rows) {
  const ok = rows.filter((r) => r.status !== 'error' && r.status !== 'exists');
  const sum = (list, k) => money(list.reduce((a, r) => a + Number(r.src?.fin?.[k] || 0), 0));
  const fmt = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const open = ok.filter((r) => ['PENDING', 'PARTIAL'].includes(r.src.fin.status));
  const paid = ok.filter((r) => r.src.fin.status === 'PAID');
  return [
    { text: `${open.length} em aberto · ${fmt(money(sum(open, 'value') - sum(open, 'paid')))}`, tone: 'warning' },
    { text: `${paid.length} pagos (histórico) · ${fmt(sum(paid, 'paid'))}`, tone: 'success' },
  ];
}
