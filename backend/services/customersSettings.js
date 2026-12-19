// ╔════════════════════════════════════════════════════════════════════╗
// ║ customersSettings.js — Configurações de Clientes (por empresa)     ║
// ║ Tabela public."customersSettings": uma linha por empresa da tela   ║
// ║ (BH3 / CONSART). Guarda, para cada campo do cadastro:              ║
// ║   - se é obrigatório ao salvar (tela customersEdit)                ║
// ║   - se sai no PDF e no Excel da Listagem de Clientes               ║
// ║ O catálogo FIELDS abaixo é a fonte única (front lê pela API).      ║
// ╚════════════════════════════════════════════════════════════════════╝

import pool from '../config/db.js';

const TABLE = 'public."customersSettings"';

// required: true/false = padrão editável | 'locked' = sempre obrigatório | null = não se aplica
// pdf/excel: true/false = padrão | null = não sai no relatório
// inputs: ids dos campos na tela customersEdit (todos precisam estar preenchidos)
const yesNo = (v) => (v === true ? 'Sim' : v === false ? 'Não' : '');
const activeLabel = (v) => (v === true ? 'Ativo' : v === false ? 'Inativo' : '');
const pick = (...vals) => {
  for (const v of vals) if (v !== undefined && v !== null && String(v).trim() !== '') return v;
  return '';
};
const money = (v) => {
  if (v === undefined || v === null || v === '') return '';
  const n = Number(v);
  return Number.isFinite(n) ? n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '';
};
const join = (...parts) => parts.map((p) => String(p ?? '').trim()).filter(Boolean).join(', ');

export const FIELDS = Object.freeze([
  // ── Dados Gerais
  { key: 'customer_id', group: 'Dados Gerais', label: 'ID', required: null, pdf: true, excel: true, w: 6, width: 10, align: 'center', value: (r) => pick(r.customer_id, r.id) },
  { key: 'trade_name', group: 'Dados Gerais', label: 'Nome Fantasia', required: 'locked', inputs: ['trade_name'], pdf: true, excel: true, w: 20, width: 32, value: (r) => pick(r.trade_name) },
  { key: 'legal_name', group: 'Dados Gerais', label: 'Razão Social', required: 'locked', inputs: ['legal_name'], pdf: false, excel: true, w: 20, width: 36, value: (r) => pick(r.legal_name) },
  { key: 'customer_type', group: 'Dados Gerais', label: 'Tipo (Física/Jurídica)', reportLabel: 'Tipo', required: 'locked', inputs: ['person_type'], pdf: false, excel: false, w: 7, width: 12, align: 'center', value: (r) => (r.customer_type === 'F' ? 'Física' : r.customer_type === 'J' ? 'Jurídica' : '') },
  { key: 'tax_id', group: 'Dados Gerais', label: 'CNPJ/CPF', required: 'locked', inputs: ['tax_id'], pdf: true, excel: true, w: 12, width: 18, align: 'center', value: (r) => pick(r.tax_id) },
  { key: 'state_registration', group: 'Dados Gerais', label: 'I.E.', required: false, inputs: ['state_registration'], pdf: false, excel: false, w: 9, width: 16, value: (r) => pick(r.state_registration) },
  { key: 'municipal_registration', group: 'Dados Gerais', label: 'I.M.', required: false, inputs: ['municipal_registration'], pdf: false, excel: false, w: 9, width: 16, value: (r) => pick(r.municipal_registration) },
  { key: 'credit_limit', group: 'Dados Gerais', label: 'Limite de Crédito', required: false, inputs: ['credit_limit'], requiredPositive: true, pdf: false, excel: false, w: 9, width: 16, align: 'right', value: (r) => money(r.credit_limit) },
  { key: 'credit_used', group: 'Dados Gerais', label: 'Limite Gasto', required: null, pdf: false, excel: false, w: 9, width: 16, align: 'right', value: (r) => money(r.credit_used) },
  { key: 'credit_available', group: 'Dados Gerais', label: 'Limite Disponível', required: null, pdf: false, excel: false, w: 9, width: 16, align: 'right', value: (r) => money(r.credit_available) },
  { key: 'price_table', group: 'Dados Gerais', label: 'Tabela de Preços', required: true, inputs: ['price_table_id'], pdf: false, excel: false, w: 10, width: 18, value: (r) => pick(r.price_table_name) },

  // ── Contato
  { key: 'contact_name', group: 'Contato', label: 'Nome do Contato', required: false, inputs: ['contact_name'], pdf: false, excel: true, w: 12, width: 18, value: (r) => pick(r.contact_name) },
  { key: 'email', group: 'Contato', label: 'E-mail', required: false, inputs: ['email'], pdf: true, excel: true, w: 18, width: 28, value: (r) => pick(r.email) },
  { key: 'phone_number', group: 'Contato', label: 'Telefone Fixo', required: false, inputs: ['phone_number'], pdf: true, excel: true, w: 12, width: 16, value: (r) => pick(r.phone_number) },
  { key: 'mobile_number', group: 'Contato', label: 'Celular', required: false, inputs: ['mobile_number'], pdf: false, excel: true, w: 12, width: 16, value: (r) => pick(r.mobile_number) },

  // ── Endereço
  { key: 'postal_code', group: 'Endereço', label: 'CEP', required: false, inputs: ['postal_code'], pdf: false, excel: false, w: 8, width: 12, align: 'center', value: (r) => pick(r.postal_code) },
  { key: 'street_type', group: 'Endereço', label: 'Tipo Logradouro', required: false, inputs: ['street_type'], pdf: false, excel: false, w: 8, width: 14, value: (r) => pick(r.street_type) },
  { key: 'street_name', group: 'Endereço', label: 'Nome Logradouro', required: false, inputs: ['street_name'], pdf: false, excel: false, w: 16, width: 30, value: (r) => pick(r.street_name) },
  { key: 'street_number', group: 'Endereço', label: 'Número', required: false, inputs: ['street_number'], pdf: false, excel: false, w: 6, width: 10, align: 'center', value: (r) => pick(r.street_number) },
  { key: 'address_complement', group: 'Endereço', label: 'Complemento', required: false, inputs: ['address_complement'], pdf: false, excel: false, w: 10, width: 18, value: (r) => pick(r.address_complement) },
  { key: 'neighborhood', group: 'Endereço', label: 'Bairro', required: false, inputs: ['neighborhood'], pdf: false, excel: false, w: 10, width: 18, value: (r) => pick(r.neighborhood) },
  { key: 'city', group: 'Endereço', label: 'Cidade', required: false, inputs: ['city'], pdf: true, excel: true, w: 12, width: 18, value: (r) => pick(r.city) },
  { key: 'ibge_city_code', group: 'Endereço', label: 'Cód. IBGE', required: false, inputs: ['ibge_city_code'], pdf: false, excel: false, w: 7, width: 12, align: 'center', value: (r) => pick(r.ibge_city_code) },
  { key: 'state', group: 'Endereço', label: 'UF', required: false, inputs: ['state'], pdf: true, excel: true, w: 5, width: 6, align: 'center', value: (r) => pick(r.state) },

  // ── Financeiro
  { key: 'financial_contact_name', group: 'Financeiro', label: 'Contato financeiro', required: false, inputs: ['financial_contact_name'], pdf: false, excel: false, w: 12, width: 20, value: (r) => pick(r.financial_contact_name) },
  { key: 'financial_contact_email', group: 'Financeiro', label: 'E-mail do contato financeiro', required: false, inputs: ['financial_contact_email'], pdf: false, excel: false, w: 16, width: 28, value: (r) => pick(r.financial_contact_email) },
  { key: 'financial_contact_phone', group: 'Financeiro', label: 'Telefone do contato financeiro', required: false, inputs: ['financial_contact_phone'], pdf: false, excel: false, w: 12, width: 16, value: (r) => pick(r.financial_contact_phone) },
  { key: 'financial_contact_mobile', group: 'Financeiro', label: 'Celular / WhatsApp financeiro', required: false, inputs: ['financial_contact_mobile'], pdf: false, excel: false, w: 12, width: 16, value: (r) => pick(r.financial_contact_mobile) },
  { key: 'billing_email', group: 'Financeiro', label: 'E-mail para Cobranças', required: false, inputs: ['billing_email'], pdf: false, excel: false, w: 16, width: 28, value: (r) => pick(r.billing_email) },
  { key: 'invoice_email', group: 'Financeiro', label: 'E-mail para NF-e', required: false, inputs: ['invoice_email'], pdf: false, excel: false, w: 16, width: 28, value: (r) => pick(r.invoice_email) },
  { key: 'financial_contact_notes', group: 'Financeiro', label: 'Observações financeiras', required: false, inputs: ['financial_contact_notes'], pdf: false, excel: false, w: 18, width: 40, value: (r) => pick(r.financial_contact_notes) },
  { key: 'default_chart_account', group: 'Financeiro', label: 'Plano de Contas', required: false, inputs: ['default_chart_account_id'], focus: 'default_chart_account_label', pdf: null, excel: null },
  { key: 'default_cash_category', group: 'Financeiro', label: 'Categoria', required: false, inputs: ['default_cash_category_id'], pdf: null, excel: null },
  { key: 'default_cash_subcategory', group: 'Financeiro', label: 'Subcategoria', required: false, inputs: ['default_cash_subcategory_id'], pdf: null, excel: null },

  // ── Informações Complementares
  {
    key: 'delivery_address', group: 'Informações Complementares', label: 'Endereço de entrega (todos os campos)', reportLabel: 'Endereço de entrega', required: false,
    inputs: ['customer_ad_street_type', 'customer_ad_street_name', 'customer_ad_street_number', 'customer_ad_neighborhood', 'customer_ad_city', 'customer_ad_state'],
    pdf: false, excel: false, w: 22, width: 50,
    value: (r) => join(`${r.customer_ad_street_type ?? ''} ${r.customer_ad_street_name ?? ''}`.trim(), r.customer_ad_street_number, r.customer_ad_address_complement, r.customer_ad_neighborhood, r.customer_ad_city && r.customer_ad_state ? `${r.customer_ad_city}/${r.customer_ad_state}` : pick(r.customer_ad_city, r.customer_ad_state)),
  },
  { key: 'business_segment', group: 'Informações Complementares', label: 'Segmento', required: false, inputs: ['business_segment'], pdf: true, excel: true, w: 10, width: 18, value: (r) => pick(r.segment_name, r.business_segment) },
  { key: 'classification', group: 'Informações Complementares', label: 'Classificação', required: false, inputs: ['classification'], pdf: false, excel: true, w: 10, width: 16, value: (r) => pick(r.classification) },
  { key: 'seller', group: 'Informações Complementares', label: 'Vendedor', required: false, inputs: ['customer-seller-select'], pdf: true, excel: true, w: 12, width: 22, value: (r) => pick(r.seller_name, r.salesperson) },
  { key: 'status', group: 'Informações Complementares', label: 'Status', required: null, pdf: true, excel: false, w: 10, width: 18, value: (r) => pick(r.status_name_pt, r.status_internal_code) },
  { key: 'is_active', group: 'Informações Complementares', label: 'Situação (Ativo/Inativo)', reportLabel: 'Situação', required: null, pdf: true, excel: true, w: 10, width: 12, align: 'center', value: (r) => activeLabel(r.is_active), excelValue: (r) => yesNo(r.is_active) },
  { key: 'asaas_id', group: 'Informações Complementares', label: 'ASAAS ID', required: false, inputs: ['asaas_id'], pdf: false, excel: true, w: 12, width: 18, value: (r) => pick(r.asaas_id) },
]);

const BY_KEY = new Map(FIELDS.map((f) => [f.key, f]));

const defaultsFor = (prop) =>
  FIELDS.filter((f) => f[prop] === true || f[prop] === 'locked').map((f) => f.key);

// Normaliza uma lista vinda do front: só chaves válidas, na ordem do catálogo.
function cleanKeys(list, prop) {
  const set = new Set(Array.isArray(list) ? list.map(String) : []);
  return FIELDS
    .filter((f) => f[prop] !== null && f[prop] !== undefined && (set.has(f.key) || (prop === 'required' && f.required === 'locked')))
    .map((f) => f.key);
}

let ensured = null;
export function ensureCustomersSettingsTable() {
  if (!ensured) {
    ensured = pool.query(`
      CREATE TABLE IF NOT EXISTS ${TABLE} (
        company         TEXT PRIMARY KEY,
        required_fields JSONB,
        pdf_fields      JSONB,
        excel_fields    JSONB,
        updated_by      TEXT,
        updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
      )`).catch((err) => { ensured = null; throw err; });
  }
  return ensured;
}

function toApi(company, row) {
  const parse = (v) => (Array.isArray(v) ? v : null);
  return {
    company,
    required_fields: cleanKeys(parse(row?.required_fields) ?? defaultsFor('required'), 'required'),
    pdf_fields: cleanKeys(parse(row?.pdf_fields) ?? defaultsFor('pdf'), 'pdf'),
    excel_fields: cleanKeys(parse(row?.excel_fields) ?? defaultsFor('excel'), 'excel'),
    updated_by: row?.updated_by ?? null,
    updated_at: row?.updated_at ?? null,
  };
}

export async function getCustomersSettings(company) {
  await ensureCustomersSettingsTable();
  const { rows } = await pool.query(
    `SELECT required_fields, pdf_fields, excel_fields, updated_by, updated_at FROM ${TABLE} WHERE company = $1`,
    [company]
  );
  return toApi(company, rows[0]);
}

export async function saveCustomersSettings(company, body = {}, updatedBy = null) {
  await ensureCustomersSettingsTable();
  const required = cleanKeys(body.required_fields, 'required');
  const pdf = cleanKeys(body.pdf_fields, 'pdf');
  const excel = cleanKeys(body.excel_fields, 'excel');
  if (!pdf.length) throw Object.assign(new Error('Marque pelo menos um campo para o PDF.'), { status: 400 });
  if (!excel.length) throw Object.assign(new Error('Marque pelo menos um campo para o Excel.'), { status: 400 });

  const { rows } = await pool.query(
    `INSERT INTO ${TABLE} (company, required_fields, pdf_fields, excel_fields, updated_by, updated_at)
     VALUES ($1, $2::jsonb, $3::jsonb, $4::jsonb, $5, now())
     ON CONFLICT (company) DO UPDATE SET
       required_fields = EXCLUDED.required_fields,
       pdf_fields      = EXCLUDED.pdf_fields,
       excel_fields    = EXCLUDED.excel_fields,
       updated_by      = EXCLUDED.updated_by,
       updated_at      = now()
     RETURNING required_fields, pdf_fields, excel_fields, updated_by, updated_at`,
    [company, JSON.stringify(required), JSON.stringify(pdf), JSON.stringify(excel), updatedBy]
  );
  return toApi(company, rows[0]);
}

/** Catálogo para o front (sem as funções). */
export function fieldCatalog() {
  return FIELDS.map((f) => ({
    key: f.key,
    group: f.group,
    label: f.label,
    required: f.required,
    pdf: f.pdf,
    excel: f.excel,
    inputs: f.inputs || [],
    focus: f.focus || null,
    requiredPositive: !!f.requiredPositive,
  }));
}

/** Colunas do relatório (PDF ou Excel) na ordem do catálogo. */
export function exportColumns(keys, kind = 'pdf') {
  const prop = kind === 'excel' ? 'excel' : 'pdf';
  return cleanKeys(keys, prop).map((k) => {
    const f = BY_KEY.get(k);
    const value = (kind === 'excel' && f.excelValue) ? f.excelValue : f.value;
    return { key: f.key, label: f.reportLabel || f.label, w: f.w || 10, width: f.width || 16, align: f.align || 'left', value: (r) => String(value(r) ?? '') };
  });
}

/**
 * Completa as linhas do relatório com Tabela de Preços e posição de crédito
 * (só quando algum desses campos foi escolhido). Falha aqui não derruba o relatório.
 */
export async function enrichExportRows(rows, keys) {
  if (!Array.isArray(rows) || !rows.length) return rows;
  const want = new Set(keys);
  const ids = rows.map((r) => Number(r.customer_id)).filter(Number.isFinite);
  if (!ids.length) return rows;

  if (want.has('price_table')) {
    try {
      const { rows: pt } = await pool.query(
        `SELECT cpt.customer_id, p.name
           FROM public."customerPriceTables" cpt
           JOIN public.prices p ON p.price_id = cpt.price_id
          WHERE cpt.customer_id = ANY($1::int[])`,
        [ids]
      );
      const map = new Map(pt.map((x) => [Number(x.customer_id), x.name]));
      rows.forEach((r) => { r.price_table_name = map.get(Number(r.customer_id)) ?? null; });
    } catch (err) {
      console.warn('[customersSettings] tabela de preços no relatório:', err?.message || err);
    }
  }

  if (want.has('credit_limit') || want.has('credit_used') || want.has('credit_available')) {
    try {
      const { rows: cr } = await pool.query(
        `SELECT * FROM public."customersCreditPosition" WHERE customer_id = ANY($1::int[])`,
        [ids]
      );
      const map = new Map(cr.map((x) => [Number(x.customer_id), x]));
      rows.forEach((r) => {
        const c = map.get(Number(r.customer_id));
        r.credit_limit = c?.credit_limit ?? null;
        r.credit_used = c ? (c.amount_to_pay ?? c.credit_used ?? null) : null;
        r.credit_available = c?.credit_available ?? null;
      });
    } catch (err) {
      console.warn('[customersSettings] crédito no relatório:', err?.message || err);
    }
  }

  return rows;
}
