// ╔════════════════════════════════════════════════════════════════════╗
// ║ nfePayables.service.js — Contas a pagar pela DANFE (app Financeiro) ║
// ║                                                                    ║
// ║ O app lê a chave de acesso (código de barras da DANFE) e:          ║
// ║  - lookup(chave): acha a NF-e na Gestão DF-e (nfeInbox), baixa o   ║
// ║    XML se faltar, devolve emitente, parcelas (cobr/dup), o         ║
// ║    fornecedor do cadastro pelo CNPJ e as contas que já existem     ║
// ║  - requestXml(chave): dá ciência na NF-e e tenta baixar o XML      ║
// ║  - createFromKey(...): uma conta a pagar por parcela (cadastra o   ║
// ║    fornecedor pela nota se não existir)                            ║
// ║                                                                    ║
// ║ As contas ficam com document_number = chave (igual à Nota de       ║
// ║ Entrada); a Nota de Entrada reaproveita essas contas em vez de     ║
// ║ criar outras (accountsPayableCreateFromSource.repository.js).      ║
// ╚════════════════════════════════════════════════════════════════════╝

import { parseStringPromise } from 'xml2js';
import pool from '../../config/db.js';
import { TB as TB_NFE_INBOX } from '../../repositories/nfeInbox/nfeInbox.constants.js';
import nfeInboxApi from '../../repositories/nfeInbox/nfeInbox.index.js';
import tecnoSpeedDfeApi from '../../repositories/tecnoSpeedDFe/tecnoSpeedDFe.index.js';
import { create as createSupplier } from '../../repositories/suppliers/suppliers.index.js';
import { create as createPayable } from '../../repositories/accountsPayable/accountsPayable.index.js';

const onlyDigits = (v) => String(v ?? '').replace(/\D/g, '');
const first = (v) => (Array.isArray(v) ? v[0] : v);
const txt = (v) => {
  const f = first(v);
  if (f == null) return '';
  return typeof f === 'object' ? String(f._ ?? '').trim() : String(f).trim();
};
const num = (v) => {
  const n = Number(String(txt(v) || '0').replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
};
const dateOnly = (v) => {
  if (!v) return null;
  if (v instanceof Date) {
    const p = (n) => String(n).padStart(2, '0');
    return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())}`;
  }
  return String(v).slice(0, 10);
};

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

/** Chave de NF-e: 44 dígitos, modelo 55, DV módulo 11. */
export function isValidNfeKey(value) {
  const d = onlyDigits(value);
  if (d.length !== 44 || d.slice(20, 22) !== '55') return false;
  let sum = 0;
  let w = 2;
  for (let i = 42; i >= 0; i--) {
    sum += Number(d[i]) * w;
    w = w === 9 ? 2 : w + 1;
  }
  const r = sum % 11;
  return (r < 2 ? 0 : 11 - r) === Number(d[43]);
}

function findInfNFe(parsed) {
  const root = parsed?.nfeProc || parsed?.NFe ? parsed : null;
  const nfe = first(root?.nfeProc?.[0]?.NFe ?? root?.nfeProc?.NFe ?? root?.NFe ?? parsed?.nfeProc?.NFe);
  const inf = first(nfe?.infNFe);
  if (inf) return inf;
  // fallback: procura infNFe em qualquer nível
  const stack = [parsed];
  while (stack.length) {
    const cur = stack.pop();
    if (!cur || typeof cur !== 'object') continue;
    if (cur.infNFe) return first(cur.infNFe);
    for (const v of Object.values(cur)) stack.push(v);
  }
  return null;
}

/** Emitente, total e parcelas do XML completo. */
export async function parseNfeXml(xml) {
  const parsed = await parseStringPromise(xml, { explicitArray: true, trim: true });
  const inf = findInfNFe(parsed);
  if (!inf) return null;
  const ide = first(inf.ide) || {};
  const emit = first(inf.emit) || {};
  const end = first(emit.enderEmit) || {};
  const tot = first(first(inf.total)?.ICMSTot) || {};
  const issue = dateOnly(txt(ide.dhEmi) || txt(ide.dEmi));
  const total = num(tot.vNF);

  const installments = [];
  const dups = first(inf.cobr)?.dup || [];
  dups.forEach((d, i) => {
    installments.push({
      code: txt(d.nDup) || String(i + 1).padStart(3, '0'),
      due_date: dateOnly(txt(d.dVenc)) || issue,
      value: num(d.vDup),
    });
  });
  // sem duplicata: uma parcela com o valor da nota no dia da emissão
  if (!installments.length && total > 0) {
    installments.push({ code: '001', due_date: issue, value: total });
  }

  return {
    number: String(Number(txt(ide.nNF)) || txt(ide.nNF)),
    series: txt(ide.serie),
    issue_date: issue,
    total,
    emitter: {
      cnpj: onlyDigits(txt(emit.CNPJ) || txt(emit.CPF)),
      name: txt(emit.xNome),
      trade_name: txt(emit.xFant),
      state_registration: txt(emit.IE),
      phone: onlyDigits(txt(end.fone)),
      street: txt(end.xLgr),
      number: txt(end.nro),
      complement: txt(end.xCpl),
      district: txt(end.xBairro),
      city: txt(end.xMun),
      state: txt(end.UF),
      postal_code: onlyDigits(txt(end.CEP)),
    },
    installments,
  };
}

async function getInboxRow(key) {
  const { rows } = await pool.query(
    `SELECT id, chave_nfe, cnpj_empresa, numero, serie, emitente_cnpj, emitente_razao,
            data_emissao, valor_total, xml_completo, manifestacao
       FROM ${TB_NFE_INBOX} WHERE chave_nfe = $1 LIMIT 1`,
    [key]
  );
  return rows[0] || null;
}

/** Baixa o XML completo (se a SEFAZ já liberou) e grava na Gestão DF-e. */
async function tryDownloadXml(row) {
  try {
    const xml = await tecnoSpeedDfeApi.downloadXmlByKey(row.chave_nfe, row.cnpj_empresa);
    if (!xml) return null;
    const saved = await nfeInboxApi.saveXmlCompletoById(row.id, xml);
    return saved?.xml_completo || xml;
  } catch (err) {
    console.warn('[nfePayables] XML ainda não disponível:', row.chave_nfe, err?.message || err);
    return null;
  }
}

async function findSupplierByCnpj(cnpj) {
  if (!cnpj) return null;
  const { rows } = await pool.query(
    `SELECT supplier_id, name, trade_name, tax_id, cash_category_id, cash_subcategory_id
       FROM public.suppliers
      WHERE regexp_replace(COALESCE(tax_id, ''), '\\D', '', 'g') = $1
      ORDER BY (is_active IS NOT FALSE) DESC, supplier_id
      LIMIT 1`,
    [cnpj]
  );
  return rows[0] || null;
}

/** Contas a pagar que já existem para a nota (chave no documento ou NF do fornecedor). */
async function findExistingPayables(key, supplierId, number) {
  const { rows } = await pool.query(
    `SELECT ap.id, to_char(ap.due_date, 'YYYY-MM-DD') AS due_date, ap.total_value, ap.status,
            ap.source_type
       FROM public."accountsPayable" ap
      WHERE ap.document_number = $1
         OR ($2::int IS NOT NULL AND ap.supplier_id = $2::int
             AND NULLIF($3::text, '') IS NOT NULL
             AND regexp_replace(COALESCE(ap.invoice_number, ''), '^0+', '') = $3::text)
      ORDER BY ap.due_date, ap.id`,
    [key, supplierId || null, String(number || '').replace(/^0+/, '')]
  );
  return rows.map((r) => ({
    id: r.id,
    due_date: r.due_date,
    total_value: Number(r.total_value || 0),
    status: r.status,
    origin: r.source_type === 'INBOUND_INSTALLMENT' ? 'Nota de Entrada' : 'Contas a Pagar',
  }));
}

async function findInboundId(key) {
  try {
    const { rows } = await pool.query(
      `SELECT inbound_id FROM public."inboundInvoices" WHERE access_key = $1 ORDER BY inbound_id DESC LIMIT 1`,
      [key]
    );
    return rows[0]?.inbound_id || 0;
  } catch {
    return 0; // tabela/coluna ausente em bancos antigos
  }
}

async function buildLookup(key) {
  const row = await getInboxRow(key);
  if (!row) {
    throw httpError(404,
      'NF-e não encontrada na Gestão DF-e. Sincronize a Gestão DF-e (ou importe o XML) e leia de novo.');
  }

  let xml = row.xml_completo && String(row.xml_completo).length > 100 ? row.xml_completo : null;
  if (!xml) xml = await tryDownloadXml(row);
  const parsed = xml ? await parseNfeXml(xml).catch(() => null) : null;

  const emitterCnpj = parsed?.emitter?.cnpj || onlyDigits(row.emitente_cnpj) || key.slice(6, 20);
  const supplier = await findSupplierByCnpj(emitterCnpj);
  const number = parsed?.number || String(Number(row.numero) || row.numero || Number(key.slice(25, 34)));
  const existing = await findExistingPayables(key, supplier?.supplier_id, number);

  return {
    row,
    parsed,
    data: {
      key,
      number,
      series: parsed?.series || String(row.serie || ''),
      issue_date: parsed?.issue_date || dateOnly(row.data_emissao),
      emitter_cnpj: emitterCnpj,
      emitter_name: parsed?.emitter?.name || row.emitente_razao || '',
      total: parsed?.total || Number(row.valor_total || 0),
      has_xml: !!parsed,
      supplier: supplier || null,
      installments: parsed?.installments || [],
      existing_payables: existing,
      inbound_id: await findInboundId(key),
    },
  };
}

export async function lookup(key) {
  const k = onlyDigits(key);
  if (!isValidNfeKey(k)) throw httpError(400, 'Chave de acesso inválida.');
  return (await buildLookup(k)).data;
}

/** Ciência da operação (libera o XML) + nova tentativa de baixar. */
export async function requestXml(key) {
  const k = onlyDigits(key);
  if (!isValidNfeKey(k)) throw httpError(400, 'Chave de acesso inválida.');
  const row = await getInboxRow(k);
  if (!row) throw httpError(404, 'NF-e não encontrada na Gestão DF-e.');

  const op = String(row.manifestacao?.operacao || '').toUpperCase();
  if (!op) {
    await tecnoSpeedDfeApi.manifestarNfe({ chave: row.chave_nfe, cpfCnpj: row.cnpj_empresa, operacao: 'CIENCIA' });
    await nfeInboxApi.upsertFromParsedNfe({
      chave_nfe: row.chave_nfe,
      cnpj_empresa: row.cnpj_empresa,
      manifestacao: { operacao: 'CIENCIA' },
      manifestado_em: new Date(),
    });
  }
  const xml = await tryDownloadXml(row);
  return { manifested: !op, has_xml: !!xml };
}

async function ensureSupplierFromNfe(parsed, emitterCnpj, emitterName) {
  const found = await findSupplierByCnpj(emitterCnpj);
  if (found) return { supplier: found, created: false };
  const e = parsed?.emitter || {};
  const cnpj = emitterCnpj;
  const taxId = cnpj.length === 14
    ? `${cnpj.slice(0, 2)}.${cnpj.slice(2, 5)}.${cnpj.slice(5, 8)}/${cnpj.slice(8, 12)}-${cnpj.slice(12)}`
    : cnpj;
  const result = await createSupplier({
    name: e.name || emitterName || `Fornecedor ${taxId}`,
    trade_name: e.trade_name || null,
    tax_id: taxId,
    state_registration: e.state_registration || null,
    phone: e.phone || null,
    address_street: e.street || null,
    address_number: e.number || null,
    address_complement: e.complement || null,
    address_district: e.district || null,
    city: e.city || null,
    state: e.state || null,
    postal_code: e.postal_code || null,
    observations: 'Cadastrado pelo app Financeiro a partir da NF-e.',
  });
  if (!result?.ok) throw httpError(result?.status || 500, result?.error || 'Não foi possível cadastrar o fornecedor.');
  const created = await findSupplierByCnpj(cnpj);
  return { supplier: created || { supplier_id: result.data?.supplier_id, name: result.data?.name }, created: true };
}

/**
 * Cria uma conta a pagar por parcela escolhida.
 * body: { key, installments: [{code, due_date, value}], category_id?, subcategory_id? }
 */
export async function createFromKey(body = {}) {
  const k = onlyDigits(body.key);
  if (!isValidNfeKey(k)) throw httpError(400, 'Chave de acesso inválida.');
  const { parsed, data } = await buildLookup(k);

  if (data.existing_payables.length) {
    throw httpError(409, `Esta nota já tem ${data.existing_payables.length} conta(s) a pagar.`);
  }

  // só parcelas que existem na nota (código + vencimento + valor vêm do XML)
  const wanted = Array.isArray(body.installments) ? body.installments : [];
  const byCode = new Map(data.installments.map((i) => [String(i.code), i]));
  const parts = wanted
    .map((w) => byCode.get(String(w?.code)))
    .filter(Boolean);
  if (!parts.length) throw httpError(400, 'Escolha ao menos uma parcela da nota.');

  const { supplier, created: supplierCreated } =
    await ensureSupplierFromNfe(parsed, data.emitter_cnpj, data.emitter_name);
  const categoryId = Number(body.category_id) > 0 ? Number(body.category_id)
    : (Number(supplier.cash_category_id) > 0 ? Number(supplier.cash_category_id) : null);
  const subcategoryId = Number(body.subcategory_id) > 0 ? Number(body.subcategory_id)
    : (categoryId === Number(supplier.cash_category_id) && Number(supplier.cash_subcategory_id) > 0
      ? Number(supplier.cash_subcategory_id) : null);

  const ids = [];
  for (const p of parts) {
    const row = await createPayable({
      supplier_id: supplier.supplier_id,
      invoice_number: data.number,
      issue_date: data.issue_date || dateOnly(new Date()),
      due_date: p.due_date,
      description: `NF ${data.number} - Parcela ${p.code}`,
      category_id: categoryId,
      subcategory_id: subcategoryId,
      document_number: k,
      total_value: p.value,
      amount_paid: 0,
      status: 'PENDING',
      notes: 'Criado pelo app Financeiro (leitura da DANFE).',
    });
    ids.push(row.id);
  }

  return {
    created: ids.length,
    ids,
    supplier_id: supplier.supplier_id,
    supplier_created: supplierCreated,
  };
}

export default { lookup, requestXml, createFromKey, parseNfeXml, isValidNfeKey };
