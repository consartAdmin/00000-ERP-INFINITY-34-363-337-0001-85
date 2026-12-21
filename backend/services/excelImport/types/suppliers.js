// ╔══════════════════════════════════════════════════════════════════════╗
// ║ types/suppliers.js — Importar fornecedores (public.suppliers)       ║
// ║ Chave: CNPJ/CPF. Usa create/update do módulo de fornecedores.       ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { text, upper, bool, withCnpjDigits, clip } from '../excelImport.engine.js';
import {
  COL, safeRows, ibgeByCity, readAddress, readTaxId, matchByDoc, docLabel, onlyFilled,
} from './_common.js';
import { create } from '../../../repositories/suppliers/suppliersCreate.repository.js';
import { removeIfUnused } from './products.js';
import { update } from '../../../repositories/suppliers/suppliersUpdate.repository.js';
import { ensureSupplierExtraColumns, SUPPLIER_TYPES } from '../../../repositories/suppliers/suppliers.extra.js';

const columns = [
  COL.taxId,
  { key: 'name', label: 'Razão Social', aliases: ['razaosocial', 'razao', 'nome', 'fornecedor', 'nomecompleto'], required: true, example: 'FORNECEDOR EXEMPLO LTDA', hint: 'ou Nome Fantasia' },
  { key: 'trade_name', label: 'Nome Fantasia', aliases: ['nomefantasia', 'fantasia', 'apelido'], example: 'FORNECEDOR EXEMPLO' },
  { ...COL.ie, example: '0012345670012' },
  COL.im,
  { ...COL.email, example: 'vendas@fornecedor.com.br' },
  { ...COL.phone, example: '(31) 3333-4444' },
  COL.mobile,
  { key: 'website', label: 'Site', aliases: ['site', 'website'] },
  { ...COL.cep, example: '30140-071' },
  { ...COL.streetType, example: 'RUA' },
  { ...COL.street, example: 'DOS GUAJAJARAS' },
  { ...COL.number, example: '100' },
  COL.complement,
  { ...COL.district, example: 'CENTRO' },
  { ...COL.city, example: 'Belo Horizonte' },
  { ...COL.uf, example: 'MG' },
  COL.ibge,
  { key: 'sales_rep', label: 'Representante', aliases: ['representante', 'vendedor', 'contato', 'contatocomercial'] },
  { key: 'sales_rep_email', label: 'E-mail Representante', aliases: ['emailrepresentante', 'emailvendedor'] },
  { key: 'finance_email', label: 'E-mail Financeiro', aliases: ['emailfinanceiro', 'emailcobranca'] },
  { key: 'finance_contact', label: 'Contato Financeiro', aliases: ['contatofinanceiro'] },
  { key: 'finance_phone', label: 'Telefone Financeiro', aliases: ['telefonefinanceiro', 'fonefinanceiro'] },
  { key: 'payment_terms', label: 'Condição de Pagamento', aliases: ['condicaodepagamento', 'condicaopagamento', 'prazo', 'prazopagamento'], example: '30/60/90' },
  { key: 'supplier_types', label: 'Tipo de Fornecedor', aliases: ['tipodefornecedor', 'tipofornecedor', 'tipo'], hint: `${SUPPLIER_TYPES.join(', ')} (separe por vírgula)`, example: 'DISTRIBUIDOR' },
  { key: 'segment', label: 'Segmento', aliases: ['segmento', 'ramo'] },
  { key: 'bank_name', label: 'Banco', aliases: ['banco'] },
  { key: 'bank_agency', label: 'Agência', aliases: ['agencia'] },
  { key: 'bank_account', label: 'Conta', aliases: ['conta', 'contacorrente'] },
  { key: 'pix_key', label: 'Chave PIX', aliases: ['chavepix', 'pix'] },
  { key: 'observations', label: 'Observações', aliases: ['observacoes', 'observacao', 'obs'] },
  { ...COL.active, example: 'S' },
];

const MAX = {
  name: 200, trade_name: 200, state_registration: 30, municipal_registration: 30, phone: 20, mobile: 20,
  email: 100, website: 200, address_street_type: 30, address_street: 200, address_number: 30,
  address_complement: 120, address_district: 120, city: 100, postal_code: 10, sales_rep: 100,
  sales_rep_email: 100, finance_email: 100, finance_contact: 100, finance_phone: 20, payment_terms: 60,
  segment: 80, bank_name: 80, bank_agency: 20, bank_account: 30, pix_key: 120, supplier_types: 200,
};

async function prepare({ main }) {
  await ensureSupplierExtraColumns();
  const [ibge, existing] = await Promise.all([
    ibgeByCity(),
    safeRows(`SELECT supplier_id, name, regexp_replace(COALESCE(tax_id, ''), '\\D+', '', 'g') AS doc FROM public."suppliers"`),
  ]);
  const existingByDoc = new Map(existing.filter((r) => r.doc).map((r) => [r.doc, { id: r.supplier_id, name: r.name }]));
  const seen = new Map();

  const rows = main.rows.map((raw) => {
    const { tax, errors, warnings } = readTaxId(raw);
    const { addr, ibge: ibgeCode, warnings: w2 } = readAddress(raw, ibge);
    warnings.push(...w2);

    let name = upper(raw.name);
    const trade = upper(raw.trade_name);
    if (!name) name = trade;
    if (!name) errors.push('Sem Razão Social / Nome Fantasia');

    const types = text(raw.supplier_types)
      ? text(raw.supplier_types).split(/[,;/]/).map((s) => s.trim().toUpperCase()).filter(Boolean)
      : [];
    const badType = types.find((t) => !SUPPLIER_TYPES.includes(t));
    if (badType) warnings.push(`Tipo "${badType}" não existe (fica de fora)`);

    const data = clip({
      name,
      trade_name: trade || name,
      tax_id: tax || '',
      person_type: tax ? (tax.length === 11 ? 'PF' : 'PJ') : '',
      state_registration: upper(raw.state_registration),
      municipal_registration: text(raw.municipal_registration),
      email: text(raw.email).toLowerCase(),
      phone: text(raw.phone),
      mobile: text(raw.mobile),
      website: text(raw.website),
      address_street_type: addr.street_type,
      address_street: addr.street_name,
      address_number: addr.street_number,
      address_complement: addr.address_complement,
      address_district: addr.neighborhood,
      city: addr.city,
      state: addr.state,
      postal_code: addr.postal_code,
      ibge_city_code: ibgeCode,
      sales_rep: upper(raw.sales_rep),
      sales_rep_email: text(raw.sales_rep_email).toLowerCase(),
      finance_email: text(raw.finance_email).toLowerCase(),
      finance_contact: upper(raw.finance_contact),
      finance_phone: text(raw.finance_phone),
      payment_terms: text(raw.payment_terms),
      supplier_types: types.filter((t) => SUPPLIER_TYPES.includes(t)).join(','),
      segment: upper(raw.segment),
      bank_name: upper(raw.bank_name),
      bank_agency: text(raw.bank_agency),
      bank_account: text(raw.bank_account),
      pix_key: text(raw.pix_key),
      observations: text(raw.observations),
    }, MAX);
    data.is_active = bool(raw.is_active, true);

    const row = {
      line: raw.__line,
      status: errors.length ? 'error' : 'new',
      errors,
      warnings,
      data,
      label: name,
      display: { name, doc: docLabel(tax), place: [addr.city, addr.state].filter(Boolean).join('/'), contact: data.email || data.phone || '' },
    };
    matchByDoc(row, tax, seen, existingByDoc);
    return row;
  });
  return { rows };
}

async function importRow(r, { track }) {
  if (r.status === 'exists') {
    const out = await update(r.existingId, onlyFilled(r.data));
    if (!out?.ok) throw new Error(out?.error || 'Falha ao atualizar');
    return 'updated';
  }
  const payload = onlyFilled(r.data);
  payload.is_active = r.data.is_active;
  const out = await create(payload);
  if (!out?.ok) throw new Error(out?.error || 'Falha ao cadastrar');
  await track('supplier', out.data?.supplier_id ?? out.data?.id, r.label);
  return 'created';
}

export default {
  type: 'suppliers',
  fileSlug: 'fornecedores',
  order: 2,
  title: 'Fornecedores',
  one: 'fornecedor',
  many: 'fornecedores',
  screen: '/public/suppliers/suppliers.html',
  description: 'CNPJ, IE, endereço, contatos, condição de pagamento, banco e PIX',
  updateHint: 'mesmo CNPJ/CPF',
  sheet: { name: 'Fornecedores', columns, anyOf: ['name', 'trade_name'] },
  help: [
    'Obrigatório: Razão Social ou Nome Fantasia. CNPJ/CPF com ou sem pontuação (se faltar o zero da frente, o sistema completa).',
    'Se já existir um fornecedor com o mesmo CNPJ/CPF, ele é pulado (ou atualizado, se marcar a opção). Na atualização, colunas vazias não apagam o que já existe.',
    'Código IBGE: se ficar vazio, o sistema procura pela Cidade + UF.',
    'Ativo: S ou N (vazio = S).',
  ],
  preview: [
    { key: 'name', label: 'Fornecedor', w: 10 },
    { key: 'doc', label: 'CNPJ/CPF', w: 6 },
    { key: 'place', label: 'Cidade/UF', w: 6 },
    { key: 'contact', label: 'Contato', w: 7 },
  ],
  example: {
    main: [
      { tax_id: withCnpjDigits('112223330001'), name: 'DISTRIBUIDORA LIMPA TUDO LTDA', trade_name: 'LIMPA TUDO', state_registration: '0012345670012', email: 'vendas@limpatudo.com.br', phone: '(31) 3333-4444', postal_code: '30140-071', street_type: 'RUA', street_name: 'DOS GUAJAJARAS', street_number: '100', neighborhood: 'CENTRO', city: 'Belo Horizonte', state: 'MG', sales_rep: 'MARCOS', payment_terms: '30/60', supplier_types: 'DISTRIBUIDOR', pix_key: 'financeiro@limpatudo.com.br', is_active: 'S' },
      { tax_id: withCnpjDigits('223334440001'), name: 'QUIMICA BRASIL INDUSTRIA LTDA', trade_name: 'QUÍMICA BRASIL', email: 'comercial@quimicabrasil.com.br', phone: '(11) 4000-1234', postal_code: '09010-000', street_type: 'AVENIDA', street_name: 'INDUSTRIAL', street_number: '2000', neighborhood: 'JARDIM', city: 'Santo André', state: 'SP', supplier_types: 'FABRICANTE', payment_terms: '28 DDL', is_active: 'S' },
      { tax_id: withCnpjDigits('334445550001'), name: 'EMBALAGENS MINAS EIRELI', email: 'contato@embminas.com.br', city: 'Contagem', state: 'MG', supplier_types: 'FABRICANTE, DISTRIBUIDOR', observations: 'Entrega às terças', is_active: 'S' },
    ],
  },
  prepare,
  importRow,
  removers: {
    supplier: (client, id) => removeIfUnused(client, 'public."suppliers"', 'supplier_id', id, [['public.products', 'supplier_id'], ['public."productsLmRef"', 'supplier_id']]),
  },
};
