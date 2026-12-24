// ╔══════════════════════════════════════════════════════════════════════╗
// ║ types/receivables.js — Importar Contas a Receber do sistema antigo  ║
// ║ Títulos em aberto + histórico já recebido. Cliente pelo CNPJ/CPF,   ║
// ║ código ou nome (precisa estar cadastrado). Não lança no Caixa e não ║
// ║ gera boleto no Asaas: o título recebido é marcado excel_import_paid ║
// ║ (syncReceivableCashMovement não cria ENTRADA para ele).             ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../../config/db.js';
import { norm, text, upper, digits, fixTaxId, formatTaxId } from '../excelImport.engine.js';
import { safeRows } from './_common.js';
import {
  FIN_COLUMNS, FIN_PREVIEW, ensureFinanceImportColumns, financeLookups, readFinance,
  finKey, finDisplay, finSummary, financeRemover,
} from './_finance.js';

const columns = [
  { key: 'tax_id', label: 'CNPJ/CPF Cliente', aliases: ['cnpjcpfcliente', 'cnpjcpf', 'cpfcnpj', 'cnpj', 'cpf', 'documentocliente'], example: '11.222.333/0001-81', hint: 'ou Código / Nome do cliente' },
  { key: 'customer_code', label: 'Código Cliente', aliases: ['codigocliente', 'codcliente', 'idcliente', 'clienteid'] },
  { key: 'customer_name', label: 'Cliente', aliases: ['cliente', 'nomecliente', 'razaosocial', 'nome', 'sacado'], example: 'MERCADO BOM PREÇO LTDA' },
  ...FIN_COLUMNS,
];

async function prepare({ main }) {
  await ensureFinanceImportColumns();
  const [customers, existing, lk] = await Promise.all([
    safeRows(`SELECT customer_id AS id, COALESCE(NULLIF(TRIM(trade_name), ''), legal_name) AS name, legal_name, trade_name,
                     regexp_replace(COALESCE(tax_id, ''), '\\D+', '', 'g') AS doc
                FROM public.customers`),
    safeRows(`SELECT customer_id, document_number, due_date::date::text AS due_date, value FROM public."accountsReceivable"`),
    financeLookups(),
  ]);
  const byDoc = new Map(customers.filter((c) => c.doc).map((c) => [c.doc, c]));
  const byId = new Map(customers.map((c) => [String(c.id), c]));
  const byName = new Map();
  for (const c of customers) {
    for (const n of [c.legal_name, c.trade_name]) {
      const k = norm(n);
      if (!k) continue;
      byName.set(k, byName.has(k) && byName.get(k).id !== c.id ? 'AMBIGUOUS' : c);
    }
  }
  const existingKeys = new Set(existing.map((e) => finKey(e.customer_id, {
    document_number: e.document_number, due_date: e.due_date, value: Number(e.value),
  })));
  const seen = new Map();

  const rows = main.rows.map((raw) => {
    const errors = [];
    const tax = fixTaxId(raw.tax_id);
    const code = digits(raw.customer_code);
    let customer = (tax && byDoc.get(tax)) || (code && byId.get(code)) || null;
    if (!customer && text(raw.customer_name)) {
      const hit = byName.get(norm(raw.customer_name));
      if (hit === 'AMBIGUOUS') errors.push(`Mais de um cliente com o nome "${text(raw.customer_name)}": informe o CNPJ/CPF`);
      else customer = hit || null;
    }
    if (!customer && !errors.length) {
      errors.push(tax || code || text(raw.customer_name)
        ? 'Cliente não cadastrado (importe Clientes antes)'
        : 'Sem cliente (CNPJ/CPF, Código ou Nome)');
    }

    const { fin, errors: fe, warnings } = readFinance(raw, lk, { kind: 'receivable' });
    errors.push(...fe);
    if (!fin.description) {
      fin.description = [fin.invoice_number ? `NF ${fin.invoice_number}` : '', fin.document_number ? `TÍTULO ${fin.document_number}` : '']
        .filter(Boolean).join(' · ') || 'IMPORTADO DO SISTEMA ANTIGO';
    }

    let status = errors.length ? 'error' : 'new';
    let existingLabel = null;
    if (status === 'new') {
      const key = finKey(customer.id, fin);
      if (seen.has(key)) {
        status = 'error';
        errors.push(`Título repetido na planilha (linha ${seen.get(key)})`);
      } else {
        seen.set(key, raw.__line);
        if (existingKeys.has(key)) {
          status = 'exists';
          existingLabel = 'Mesmo cliente, documento, vencimento e valor';
        }
      }
    }
    return {
      line: raw.__line,
      status,
      errors,
      warnings,
      existingLabel,
      label: `${customer?.name || text(raw.customer_name)} ${fin.document_number || ''}`.trim(),
      src: { customerId: customer?.id ?? null, fin },
      display: {
        customer: customer?.name || upper(raw.customer_name) || (tax ? formatTaxId(tax) : ''),
        ...finDisplay(fin),
      },
    };
  });
  return { rows, ctx: {}, extraSummary: finSummary(rows) };
}

async function importRow(r, { track, batchId }) {
  const f = r.src.fin;
  const isPaid = f.status === 'PAID';
  const { rows } = await pool.query(
    `INSERT INTO public."accountsReceivable" (
       customer_id, description, value, amount_paid, due_date, payment_date, status,
       invoice_number, document_number, document_type_id, issue_date, payment_method_id,
       fine, interest, charges, notes, chart_account_id, bank_account_id,
       excel_import_batch_id, excel_import_paid
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,0,$15,$16,$17,$18,$19)
     RETURNING id`,
    [
      r.src.customerId, f.description, f.value, f.paid, f.due_date, f.payment_date, f.status,
      f.invoice_number, f.document_number, f.document_type_id, f.issue_date, f.payment_method_id,
      f.fine, f.interest, f.notes, f.chart_account_id, f.bank_account_id,
      batchId, isPaid,
    ],
  );
  await track('receivable', rows[0].id, r.label);
  return 'created';
}

export default {
  type: 'receivables',
  fileSlug: 'contas-a-receber',
  order: 8,
  phase: 2,
  title: 'Contas a Receber',
  one: 'título',
  many: 'títulos',
  screen: '/public/accountsReceivable/accountsReceivable.html',
  description: 'Títulos em aberto e histórico já recebido, por cliente (sem lançar no Caixa e sem gerar boleto)',
  updateHint: 'mesmo cliente, documento, vencimento e valor (são sempre pulados)',
  noUpdate: true,
  sheet: { name: 'Contas a Receber', aliases: ['Receber', 'ContasReceber', 'Titulos', 'Títulos'], columns, anyOf: ['due_date', 'value'] },
  help: [
    'Uma linha por título (parcela). O cliente precisa estar cadastrado (importe Clientes antes) e é achado pelo CNPJ/CPF, pelo Código ou pelo Nome.',
    'Em aberto: deixe Data Pagamento vazia. Já recebido (histórico): preencha Data Pagamento (Valor Pago vazio = valor cheio + multa + juros).',
    'Situação aceita Aberto, Pago, Parcial ou Cancelado. Vazio = decide pela Data Pagamento / Valor Pago.',
    'Nada é lançado no Caixa (comece o Caixa pelo saldo de abertura) e nenhum boleto é gerado no Asaas.',
    'Forma de Pagamento, Tipo de Documento, Conta Bancária e Plano de Contas são achados pelo nome (o plano também pelo código). Não achou = fica vazio, com aviso.',
    'Título igual já cadastrado (mesmo cliente, documento, vencimento e valor) é pulado.',
  ],
  preview: [{ key: 'customer', label: 'Cliente', w: 8 }, ...FIN_PREVIEW],
  example: {
    main: [
      { tax_id: '11.222.333/0001-81', customer_name: 'MERCADO BOM PREÇO LTDA', document_number: '1520/1', invoice_number: '1520', issue_date: '05/11/2026', due_date: '05/12/2026', value: '1.250,00', payment_method: 'BOLETO' },
      { tax_id: '11.222.333/0001-81', customer_name: 'MERCADO BOM PREÇO LTDA', document_number: '1520/2', invoice_number: '1520', issue_date: '05/11/2026', due_date: '05/01/2027', value: '1.250,00', payment_method: 'BOLETO' },
      { tax_id: '123.456.789-09', customer_name: 'JOÃO DA SILVA', document_number: '1490/1', invoice_number: '1490', issue_date: '10/09/2026', due_date: '10/10/2026', value: '380,00', payment_date: '12/10/2026', paid_value: '385,70', interest: '5,70', payment_method: 'PIX' },
    ],
  },
  prepare,
  importRow,
  removers: {
    receivable: financeRemover('accountsReceivable', ['accounts_receivable_id', 'account_receivable_id']),
  },
};
