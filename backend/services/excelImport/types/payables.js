// ╔══════════════════════════════════════════════════════════════════════╗
// ║ types/payables.js — Importar Contas a Pagar do sistema antigo       ║
// ║ Títulos em aberto + histórico já pago. Fornecedor pelo CNPJ/CPF,    ║
// ║ código ou nome (precisa estar cadastrado). Nada vai para o Caixa    ║
// ║ (a saída do Caixa só nasce no Pagar da tela, não na importação).    ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../../config/db.js';
import { norm, text, upper, digits, fixTaxId, formatTaxId } from '../excelImport.engine.js';
import { safeRows } from './_common.js';
import {
  FIN_COLUMNS, FIN_PREVIEW, ensureFinanceImportColumns, financeLookups, readFinance,
  finKey, finDisplay, finSummary, financeRemover,
} from './_finance.js';

const columns = [
  { key: 'tax_id', label: 'CNPJ/CPF Fornecedor', aliases: ['cnpjcpffornecedor', 'cnpjcpf', 'cpfcnpj', 'cnpj', 'cpf', 'documentofornecedor'], example: '33.444.555/0001-81', hint: 'ou Código / Nome do fornecedor' },
  { key: 'supplier_code', label: 'Código Fornecedor', aliases: ['codigofornecedor', 'codfornecedor', 'idfornecedor', 'fornecedorid'] },
  { key: 'supplier_name', label: 'Fornecedor', aliases: ['fornecedor', 'nomefornecedor', 'razaosocial', 'nome', 'credor', 'favorecido'], example: 'EMBALAGENS MINAS EIRELI' },
  ...FIN_COLUMNS,
  { key: 'digitable_line', label: 'Linha Digitável', aliases: ['linhadigitavel', 'codigodebarras', 'codbarras', 'boleto'], hint: 'do boleto (só dígitos)' },
];

async function prepare({ main }) {
  await ensureFinanceImportColumns();
  const [suppliers, existing, lk, apCols] = await Promise.all([
    safeRows(`SELECT supplier_id AS id, name, regexp_replace(COALESCE(tax_id, ''), '\\D+', '', 'g') AS doc FROM public."suppliers"`),
    safeRows(`SELECT supplier_id, document_number, due_date::date::text AS due_date, total_value FROM public."accountsPayable"`),
    financeLookups(),
    safeRows(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'accountsPayable'`),
  ]);
  const cols = new Set(apCols.map((c) => c.column_name));
  const byDoc = new Map(suppliers.filter((s) => s.doc).map((s) => [s.doc, s]));
  const byId = new Map(suppliers.map((s) => [String(s.id), s]));
  const byName = new Map();
  for (const s of suppliers) {
    const k = norm(s.name);
    if (k) byName.set(k, byName.has(k) && byName.get(k).id !== s.id ? 'AMBIGUOUS' : s);
  }
  const existingKeys = new Set(existing.map((e) => finKey(e.supplier_id, {
    document_number: e.document_number, due_date: e.due_date, value: Number(e.total_value),
  })));
  const seen = new Map();

  const rows = main.rows.map((raw) => {
    const errors = [];
    const tax = fixTaxId(raw.tax_id);
    const code = digits(raw.supplier_code);
    let supplier = (tax && byDoc.get(tax)) || (code && byId.get(code)) || null;
    if (!supplier && text(raw.supplier_name)) {
      const hit = byName.get(norm(raw.supplier_name));
      if (hit === 'AMBIGUOUS') errors.push(`Mais de um fornecedor com o nome "${text(raw.supplier_name)}": informe o CNPJ/CPF`);
      else supplier = hit || null;
    }
    if (!supplier && !errors.length) {
      errors.push(tax || code || text(raw.supplier_name)
        ? 'Fornecedor não cadastrado (importe Fornecedores antes)'
        : 'Sem fornecedor (CNPJ/CPF, Código ou Nome)');
    }

    const { fin, errors: fe, warnings } = readFinance(raw, lk, { kind: 'payable' });
    errors.push(...fe);
    if (!fin.description) {
      fin.description = [fin.invoice_number ? `NF ${fin.invoice_number}` : '', fin.document_number ? `TÍTULO ${fin.document_number}` : '']
        .filter(Boolean).join(' · ') || 'IMPORTADO DO SISTEMA ANTIGO';
    }
    const line = digits(raw.digitable_line);
    if (line && (line.length < 44 || line.length > 48)) warnings.push('Linha Digitável com tamanho estranho: fica vazia');
    fin.digitable_line = line.length >= 44 && line.length <= 48 ? line : null;

    let status = errors.length ? 'error' : 'new';
    let existingLabel = null;
    if (status === 'new') {
      const key = finKey(supplier.id, fin);
      if (seen.has(key)) {
        status = 'error';
        errors.push(`Título repetido na planilha (linha ${seen.get(key)})`);
      } else {
        seen.set(key, raw.__line);
        if (existingKeys.has(key)) {
          status = 'exists';
          existingLabel = 'Mesmo fornecedor, documento, vencimento e valor';
        }
      }
    }
    return {
      line: raw.__line,
      status,
      errors,
      warnings,
      existingLabel,
      label: `${supplier?.name || text(raw.supplier_name)} ${fin.document_number || ''}`.trim(),
      src: { supplierId: supplier?.id ?? null, fin },
      display: {
        supplier: supplier?.name || upper(raw.supplier_name) || (tax ? formatTaxId(tax) : ''),
        ...finDisplay(fin),
      },
    };
  });
  return {
    rows,
    ctx: { hasDocType: cols.has('document_type_id'), hasLine: cols.has('digitable_line') },
    extraSummary: finSummary(rows),
  };
}

async function importRow(r, { ctx, track, batchId }) {
  const f = r.src.fin;
  const notes = [f.notes, f.fine || f.interest ? `Multa ${f.fine.toFixed(2)} · Juros ${f.interest.toFixed(2)} (sistema antigo)` : '']
    .filter(Boolean).join('\n') || null;
  const fields = [
    ['supplier_id', r.src.supplierId], ['invoice_number', f.invoice_number], ['issue_date', f.issue_date],
    ['due_date', f.due_date], ['payment_date', f.payment_date], ['payment_method_id', f.payment_method_id],
    ['description', f.description], ['document_number', f.document_number], ['total_value', f.value],
    ['amount_paid', f.paid], ['status', f.status], ['notes', notes], ['chart_account_id', f.chart_account_id],
    ['excel_import_batch_id', batchId], ['excel_import_paid', f.status === 'PAID'],
  ];
  if (ctx.hasLine) fields.push(['digitable_line', f.digitable_line]);
  const params = fields.map(([, v]) => v);
  const names = fields.map(([k]) => k);
  const ph = fields.map((_, i) => `$${i + 1}`);
  if (ctx.hasDocType) {
    // sem tipo informado, usa o padrão do fornecedor (como no cadastro manual)
    params.push(f.document_type_id);
    names.push('document_type_id');
    ph.push(`COALESCE($${params.length}::integer, (SELECT s.document_type_id FROM public.suppliers s WHERE s.supplier_id = $1::integer))`);
  }
  const { rows } = await pool.query(
    `INSERT INTO public."accountsPayable" (${names.join(', ')}, created_at, updated_at)
     VALUES (${ph.join(', ')}, NOW(), NOW()) RETURNING id`,
    params,
  );
  await track('payable', rows[0].id, r.label);
  return 'created';
}

export default {
  type: 'payables',
  fileSlug: 'contas-a-pagar',
  order: 9,
  phase: 2,
  title: 'Contas a Pagar',
  one: 'título',
  many: 'títulos',
  screen: '/public/accountsPayable/accountsPayable.html',
  description: 'Títulos em aberto e histórico já pago, por fornecedor (sem lançar no Caixa)',
  updateHint: 'mesmo fornecedor, documento, vencimento e valor (são sempre pulados)',
  noUpdate: true,
  sheet: { name: 'Contas a Pagar', aliases: ['Pagar', 'ContasPagar', 'Titulos', 'Títulos'], columns, anyOf: ['due_date', 'value'] },
  help: [
    'Uma linha por título (parcela). O fornecedor precisa estar cadastrado (importe Fornecedores antes) e é achado pelo CNPJ/CPF, pelo Código ou pelo Nome.',
    'Em aberto: deixe Data Pagamento vazia. Já pago (histórico): preencha Data Pagamento (Valor Pago vazio = valor cheio + multa + juros).',
    'Situação aceita Aberto, Pago, Parcial ou Cancelado. Vazio = decide pela Data Pagamento / Valor Pago.',
    'Nada é lançado no Caixa (comece o Caixa pelo saldo de abertura).',
    'Tipo de Documento vazio = o padrão do fornecedor. Forma de Pagamento, Plano de Contas e Tipo de Documento são achados pelo nome (o plano também pelo código).',
    'Título igual já cadastrado (mesmo fornecedor, documento, vencimento e valor) é pulado.',
  ],
  preview: [{ key: 'supplier', label: 'Fornecedor', w: 8 }, ...FIN_PREVIEW],
  example: {
    main: [
      { tax_id: '33.444.555/0001-81', supplier_name: 'EMBALAGENS MINAS EIRELI', document_number: '88201/1', invoice_number: '88201', issue_date: '01/12/2026', due_date: '31/12/2026', value: '2.430,00', payment_method: 'BOLETO', chart_account: 'FORNECEDORES' },
      { tax_id: '22.333.444/0001-81', supplier_name: 'QUIMICA BRASIL INDUSTRIA LTDA', document_number: '5521/3', invoice_number: '5521', issue_date: '15/08/2026', due_date: '15/11/2026', value: '980,50', payment_date: '14/11/2026', payment_method: 'BOLETO' },
      { supplier_name: 'EMBALAGENS MINAS EIRELI', document_number: 'ALUGUEL-12', description: 'ALUGUEL GALPÃO DEZ/2026', due_date: '10/12/2026', value: '4.500,00', payment_date: '10/12/2026', payment_method: 'PIX' },
    ],
  },
  prepare,
  importRow,
  removers: {
    payable: financeRemover('accountsPayable', ['accounts_payable_id', 'account_payable_id']),
  },
};
