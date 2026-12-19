// ╔════════════════════════════════════════════════════════════════════╗
// ║ customersImport.repository.js — Importar clientes de planilha      ║
// ║ (implantação de cliente novo)                                      ║
// ║ - Lê XLSX/XLS/CSV (1ª aba), cabeçalhos em pt-BR flexíveis          ║
// ║ - analyze(): valida tudo sem gravar (pré-visualização)             ║
// ║ - importRows(): grava linha a linha (create/update do módulo)      ║
// ║ - Vendedor e Segmento pelo nome; código IBGE pela UF + cidade      ║
// ║ Liberado pela funcionalidade CUSTOMERS_EXCEL_IMPORT                ║
// ╚════════════════════════════════════════════════════════════════════╝

import XLSX from 'xlsx';
import pool from '../../config/db.js';
import { erpTable } from '../../utils/erpCompanyContext.js';
import { TB_SEG, TB_SELLERS } from './customers.constants.js';
import { create } from './customersCreate.repository.js';
import { updateById } from './customersUpdate.repository.js';
import { tb } from './customers.table.js';
import { createSellerForCustomer } from '../sellerForCustomer/sellerForCustomerCreate.repository.js';

export const MAX_IMPORT_ROWS = 5000;

/* ──────────────────────────────────────────────────────────
   Colunas da planilha → campos de customers
   (cabeçalho comparado sem acento, minúsculo e só letras/números)
────────────────────────────────────────────────────────── */

export const IMPORT_COLUMNS = Object.freeze([
  { key: 'customer_type', label: 'Tipo (F/J)', aliases: ['tipo', 'tipopessoa', 'pessoa', 'tipodepessoa', 'fj'], example: 'J' },
  { key: 'tax_id', label: 'CNPJ/CPF', aliases: ['cnpjcpf', 'cpfcnpj', 'cnpj', 'cpf', 'documento', 'doc'], example: '11.222.333/0001-81' },
  { key: 'trade_name', label: 'Nome Fantasia', aliases: ['nomefantasia', 'fantasia', 'nome', 'cliente', 'apelido', 'empresa', 'nomedaempresa'], example: 'MERCADO EXEMPLO', required: true },
  { key: 'legal_name', label: 'Razão Social', aliases: ['razaosocial', 'razao', 'nomecompleto'], example: 'MERCADO EXEMPLO LTDA' },
  { key: 'state_registration', label: 'Inscrição Estadual', aliases: ['inscricaoestadual', 'ie', 'insestadual'], example: '0012345670012' },
  { key: 'municipal_registration', label: 'Inscrição Municipal', aliases: ['inscricaomunicipal', 'im', 'insmunicipal'], example: '' },
  { key: 'email', label: 'E-mail', aliases: ['email', 'emailprincipal'], example: 'contato@exemplo.com.br' },
  { key: 'phone_number', label: 'Telefone', aliases: ['telefone', 'fone', 'tel', 'telefonefixo'], example: '(31) 3333-4444' },
  { key: 'mobile_number', label: 'Celular', aliases: ['celular', 'whatsapp', 'cel', 'telefonecelular'], example: '(31) 99999-8888' },
  { key: 'contact_name', label: 'Contato', aliases: ['contato', 'nomecontato', 'responsavel'], example: 'JOÃO' },
  { key: 'postal_code', label: 'CEP', aliases: ['cep'], example: '30140-071' },
  { key: 'street_type', label: 'Tipo Logradouro', aliases: ['tipologradouro', 'tipoendereco', 'tipodelogradouro'], example: 'RUA' },
  { key: 'street_name', label: 'Logradouro', aliases: ['logradouro', 'endereco', 'rua', 'avenida'], example: 'DOS GUAJAJARAS' },
  { key: 'street_number', label: 'Número', aliases: ['numero', 'num', 'nro', 'n'], example: '100' },
  { key: 'address_complement', label: 'Complemento', aliases: ['complemento', 'compl'], example: 'LOJA 2' },
  { key: 'neighborhood', label: 'Bairro', aliases: ['bairro'], example: 'CENTRO' },
  { key: 'city', label: 'Cidade', aliases: ['cidade', 'municipio'], example: 'BELO HORIZONTE' },
  { key: 'state', label: 'UF', aliases: ['uf', 'estado'], example: 'MG' },
  { key: 'ibge_city_code', label: 'Código IBGE', aliases: ['codigoibge', 'ibge', 'codibge', 'codigomunicipio'], example: '' },
  { key: 'segment_name', label: 'Segmento', aliases: ['segmento', 'ramo', 'ramodeatividade'], example: '' },
  { key: 'seller_name', label: 'Vendedor', aliases: ['vendedor', 'representante'], example: '' },
  { key: 'financial_contact_name', label: 'Contato Financeiro', aliases: ['contatofinanceiro', 'financeiro'], example: '' },
  { key: 'financial_contact_email', label: 'E-mail Financeiro', aliases: ['emailfinanceiro'], example: '' },
  { key: 'financial_contact_phone', label: 'Telefone Financeiro', aliases: ['telefonefinanceiro', 'fonefinanceiro'], example: '' },
  { key: 'billing_email', label: 'E-mail Cobrança', aliases: ['emailcobranca', 'emailboleto'], example: '' },
  { key: 'invoice_email', label: 'E-mail NF-e', aliases: ['emailnfe', 'emailnotafiscal', 'emailnf', 'emailxml'], example: '' },
  { key: 'financial_contact_notes', label: 'Observações', aliases: ['observacoes', 'observacao', 'obs'], example: '' },
  { key: 'is_active', label: 'Ativo (S/N)', aliases: ['ativo', 'situacao', 'ativosn'], example: 'S' },
]);

// Tamanho das colunas em public.customers (corta para não quebrar o INSERT)
const MAX_LEN = Object.freeze({
  trade_name: 255, legal_name: 255, email: 255, billing_email: 255, invoice_email: 255,
  financial_contact_email: 255, street_name: 255, address_complement: 255,
  contact_name: 150, financial_contact_name: 150,
  business_segment: 100, salesperson: 100, neighborhood: 100, city: 100,
  state_registration: 100, municipal_registration: 100,
  phone_number: 50, mobile_number: 50, financial_contact_phone: 50, street_type: 50,
  street_number: 20,
});

const norm = (v) => String(v ?? '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/[^a-z0-9]/g, '');

const ALIAS_TO_KEY = new Map();
for (const col of IMPORT_COLUMNS) {
  ALIAS_TO_KEY.set(norm(col.label), col.key);
  for (const a of col.aliases) ALIAS_TO_KEY.set(a, col.key);
}

const text = (v) => {
  if (v == null) return '';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(v);
  return String(v).replace(/\s+/g, ' ').trim();
};

const digits = (v) => text(v).replace(/\D+/g, '');

/** Excel costuma perder o zero à esquerda do CNPJ/CPF numérico. */
function fixTaxId(raw, type) {
  let d = digits(raw);
  if (!d) return '';
  if (d.length === 13 || (d.length === 12 && type === 'J')) d = d.padStart(14, '0');
  else if (d.length === 10 || d.length === 9) d = d.padStart(11, '0');
  return d;
}

function isValidCpf(c) {
  if (!/^\d{11}$/.test(c) || /^(\d)\1{10}$/.test(c)) return false;
  const calc = (len) => {
    let sum = 0;
    for (let i = 0; i < len; i += 1) sum += Number(c[i]) * (len + 1 - i);
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return calc(9) === Number(c[9]) && calc(10) === Number(c[10]);
}

function isValidCnpj(c) {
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

function parseActive(v) {
  const s = norm(v);
  if (!s) return true;
  return !['n', 'nao', 'inativo', 'false', '0', 'i'].includes(s);
}

function parseType(v, taxDigits) {
  const s = norm(v);
  if (['f', 'pf', 'fisica', 'pessoafisica', 'cpf'].includes(s)) return 'F';
  if (['j', 'pj', 'juridica', 'pessoajuridica', 'cnpj'].includes(s)) return 'J';
  if (taxDigits && taxDigits.length <= 11) return 'F';
  return 'J';
}

/* ──────────────────────────────────────────────────────────
   Leitura da planilha
────────────────────────────────────────────────────────── */

export function readSheet(buffer) {
  const wb = XLSX.read(buffer, { type: 'buffer', raw: false, cellDates: false });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) throw new Error('A planilha está vazia.');

  const matrix = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], {
    header: 1,
    defval: '',
    raw: true,
    blankrows: false,
  });

  // Cabeçalho = 1ª linha (entre as 10 primeiras) que reconhece o Nome/Razão Social
  let headerIdx = -1;
  let map = [];
  for (let i = 0; i < Math.min(matrix.length, 10); i += 1) {
    const m = (matrix[i] || []).map((h) => ALIAS_TO_KEY.get(norm(h)) || null);
    if (m.includes('trade_name') || m.includes('legal_name')) {
      headerIdx = i;
      map = m;
      break;
    }
  }

  if (headerIdx < 0) {
    throw new Error('Não achei o cabeçalho. A 1ª linha precisa ter a coluna "Nome Fantasia" ou "Razão Social" (baixe o modelo).');
  }

  const recognized = [...new Set(map.filter(Boolean))];
  const ignored = (matrix[headerIdx] || [])
    .map((h, i) => (map[i] ? null : text(h)))
    .filter(Boolean);

  const rows = [];
  for (let i = headerIdx + 1; i < matrix.length; i += 1) {
    const line = matrix[i] || [];
    if (!line.some((c) => text(c))) continue;
    const obj = { __line: i + 1 };
    map.forEach((key, col) => {
      if (key && obj[key] === undefined) obj[key] = line[col];
    });
    rows.push(obj);
  }

  if (rows.length > MAX_IMPORT_ROWS) {
    throw new Error(`A planilha tem ${rows.length} linhas. O limite por importação é ${MAX_IMPORT_ROWS}; divida em arquivos menores.`);
  }

  return { sheetName, rows, recognized, ignored };
}

/* ──────────────────────────────────────────────────────────
   Cadastros de apoio (empresa da request)
────────────────────────────────────────────────────────── */

async function loadLookups() {
  const safe = async (sql) => {
    try { return (await pool.query(sql)).rows; } catch (e) {
      console.warn('[customersImport] lookup falhou:', e?.message);
      return [];
    }
  };

  const [segments, sellers, ibge, existing] = await Promise.all([
    safe(`SELECT segment_id, segment_name FROM ${erpTable(TB_SEG)}`),
    safe(`SELECT id, name, nickname FROM ${erpTable(TB_SELLERS)} WHERE active IS DISTINCT FROM FALSE`),
    safe(`SELECT state, city, ibge_code FROM public."ibgeLocations"`),
    safe(`SELECT customer_id, trade_name, regexp_replace(COALESCE(tax_id, ''), '\\D+', '', 'g') AS doc FROM ${tb()}`),
  ]);

  const segmentByName = new Map(segments.map((s) => [norm(s.segment_name), Number(s.segment_id)]));
  const sellerByName = new Map();
  for (const s of sellers) {
    if (s.nickname) sellerByName.set(norm(s.nickname), Number(s.id));
    if (s.name) sellerByName.set(norm(s.name), Number(s.id));
  }
  const ibgeByCity = new Map(ibge.map((r) => [
    `${String(r.state).trim().toUpperCase()}|${norm(r.city)}`,
    { code: String(r.ibge_code), city: String(r.city).trim() },
  ]));
  const existingByDoc = new Map(existing.filter((r) => r.doc).map((r) => [r.doc, { id: Number(r.customer_id), name: r.trade_name }]));

  return { segmentByName, sellerByName, ibgeByCity, existingByDoc };
}

/* ──────────────────────────────────────────────────────────
   Validação de cada linha
────────────────────────────────────────────────────────── */

function buildRow(raw, lk, seenDocs) {
  const errors = [];
  const warnings = [];

  const rawDoc = digits(raw.tax_id);
  const type = parseType(raw.customer_type, rawDoc);
  const tax = fixTaxId(raw.tax_id, type);

  const payload = {};
  for (const col of IMPORT_COLUMNS) {
    if (['customer_type', 'tax_id', 'is_active', 'segment_name', 'seller_name', 'ibge_city_code'].includes(col.key)) continue;
    const v = text(raw[col.key]);
    if (v) payload[col.key] = v;
  }

  payload.customer_type = type;
  payload.is_active = parseActive(raw.is_active);
  if (payload.trade_name) payload.trade_name = payload.trade_name.toUpperCase();
  if (payload.legal_name) payload.legal_name = payload.legal_name.toUpperCase();
  if (!payload.trade_name && payload.legal_name) payload.trade_name = payload.legal_name;
  if (!payload.legal_name && payload.trade_name) payload.legal_name = payload.trade_name;
  if (payload.email) payload.email = payload.email.toLowerCase();
  if (payload.state) payload.state = payload.state.toUpperCase().slice(0, 2);
  if (payload.postal_code) payload.postal_code = digits(payload.postal_code).padStart(8, '0').slice(0, 8);

  if (!payload.trade_name) errors.push('Sem Nome Fantasia / Razão Social');

  if (tax) {
    payload.tax_id = tax;
    if (tax.length === 11 && !isValidCpf(tax)) errors.push('CPF inválido');
    else if (tax.length === 14 && !isValidCnpj(tax)) errors.push('CNPJ inválido');
    else if (tax.length !== 11 && tax.length !== 14) errors.push('CNPJ/CPF com quantidade de dígitos errada');
    if (tax.length === 11) payload.customer_type = 'F';
    if (tax.length === 14) payload.customer_type = 'J';
  } else {
    warnings.push('Sem CNPJ/CPF');
  }

  // IBGE: coluna da planilha ou UF + cidade do cadastro IBGE
  const ibgeRaw = digits(raw.ibge_city_code);
  if (ibgeRaw) {
    payload.ibge_city_code = ibgeRaw.slice(0, 7);
    payload.ibge_source = 'import';
  } else if (payload.city && payload.state) {
    const hit = lk.ibgeByCity.get(`${payload.state}|${norm(payload.city)}`);
    if (hit) {
      payload.ibge_city_code = hit.code;
      payload.city = hit.city; // grafia do cadastro IBGE (com acento)
      payload.ibge_source = 'import';
    } else {
      warnings.push('Cidade/UF sem código IBGE');
    }
  }

  // Segmento pelo nome (mantém o texto em business_segment)
  const segName = text(raw.segment_name);
  if (segName) {
    payload.business_segment = segName.toUpperCase();
    const sid = lk.segmentByName.get(norm(segName));
    if (sid) payload.segment_id = sid;
    else warnings.push(`Segmento "${segName}" não cadastrado`);
  }

  // Vendedor pelo nome / apelido
  let sellerId = null;
  const sellerName = text(raw.seller_name);
  if (sellerName) {
    payload.salesperson = sellerName.toUpperCase();
    sellerId = lk.sellerByName.get(norm(sellerName)) || null;
    if (!sellerId) warnings.push(`Vendedor "${sellerName}" não cadastrado`);
  }

  for (const [k, max] of Object.entries(MAX_LEN)) {
    if (typeof payload[k] === 'string' && payload[k].length > max) payload[k] = payload[k].slice(0, max);
  }

  let status = errors.length ? 'error' : 'new';
  let existingId = null;
  if (!errors.length && tax) {
    if (seenDocs.has(tax)) {
      status = 'error';
      errors.push(`CNPJ/CPF repetido na planilha (linha ${seenDocs.get(tax)})`);
    } else {
      seenDocs.set(tax, raw.__line);
      const ex = lk.existingByDoc.get(tax);
      if (ex) {
        status = 'exists';
        existingId = ex.id;
      }
    }
  }

  return {
    line: raw.__line,
    status,
    existingId,
    sellerId,
    errors,
    warnings,
    payload,
  };
}

const publicRow = (r) => ({
  line: r.line,
  status: r.status,
  existing_id: r.existingId,
  trade_name: r.payload.trade_name || '',
  legal_name: r.payload.legal_name || '',
  tax_id: r.payload.tax_id || '',
  customer_type: r.payload.customer_type,
  city: r.payload.city || '',
  state: r.payload.state || '',
  email: r.payload.email || '',
  phone: r.payload.phone_number || r.payload.mobile_number || '',
  errors: r.errors,
  warnings: r.warnings,
});

/* ──────────────────────────────────────────────────────────
   API
────────────────────────────────────────────────────────── */

async function prepare(buffer) {
  const sheet = readSheet(buffer);
  const lk = await loadLookups();
  const seen = new Map();
  const rows = sheet.rows.map((raw) => buildRow(raw, lk, seen));
  return { sheet, rows };
}

function summarize(rows) {
  return {
    total: rows.length,
    new: rows.filter((r) => r.status === 'new').length,
    exists: rows.filter((r) => r.status === 'exists').length,
    errors: rows.filter((r) => r.status === 'error').length,
    warnings: rows.filter((r) => r.warnings.length).length,
  };
}

/** Pré-visualização: valida sem gravar nada. */
export async function analyze(buffer) {
  const { sheet, rows } = await prepare(buffer);
  return {
    sheet: sheet.sheetName,
    recognized_columns: sheet.recognized.map((k) => IMPORT_COLUMNS.find((c) => c.key === k)?.label || k),
    ignored_columns: sheet.ignored,
    summary: summarize(rows),
    rows: rows.map(publicRow),
  };
}

/**
 * Grava: cria os novos; os que já existem (mesmo CNPJ/CPF) são pulados
 * ou atualizados (updateExisting). Linhas com erro nunca são gravadas.
 */
export async function importRows(buffer, { updateExisting = false } = {}) {
  const { rows } = await prepare(buffer);
  const result = { created: 0, updated: 0, skipped: 0, errors: 0, failed: [] };

  for (const r of rows) {
    if (r.status === 'error') { result.errors += 1; continue; }
    if (r.status === 'exists' && !updateExisting) { result.skipped += 1; continue; }

    try {
      let customerId;
      if (r.status === 'exists') {
        const { customer_type: _t, is_active: _a, ...upd } = r.payload;
        await updateById(r.existingId, upd);
        customerId = r.existingId;
        result.updated += 1;
      } else {
        const created = await create(r.payload);
        customerId = created?.customer_id;
        result.created += 1;
      }

      if (r.sellerId && customerId && r.status !== 'exists') {
        try {
          await createSellerForCustomer({ seller_id: r.sellerId, customer_id: customerId, active: true });
        } catch (e) {
          if (e?.code !== 'DUPLICATE_RELATION') console.warn('[customersImport] vendedor:', e?.message);
        }
      }
    } catch (e) {
      result.errors += 1;
      result.failed.push({ line: r.line, trade_name: r.payload.trade_name, error: e?.message || String(e) });
    }
  }

  return result;
}

/* ──────────────────────────────────────────────────────────
   Modelo (1 linha de exemplo) e Exemplo (5 clientes fictícios)
────────────────────────────────────────────────────────── */

function withCnpjDigits(base12) {
  const d = base12.split('').map(Number);
  const calc = (len, w) => {
    let sum = 0;
    for (let i = 0; i < len; i += 1) sum += d[i] * w[i];
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  d.push(calc(12, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]));
  d.push(calc(13, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]));
  return d.join('').replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
}

function withCpfDigits(base9) {
  const d = base9.split('').map(Number);
  const calc = (len) => {
    let sum = 0;
    for (let i = 0; i < len; i += 1) sum += d[i] * (len + 1 - i);
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  d.push(calc(9));
  d.push(calc(10));
  return d.join('').replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
}

// Clientes fictícios do arquivo de exemplo (chave = campo de IMPORT_COLUMNS)
const EXAMPLE_ROWS = [
  { customer_type: 'J', tax_id: withCnpjDigits('123456780001'), trade_name: 'MERCADO BOM PREÇO', legal_name: 'MERCADO BOM PRECO LTDA', state_registration: '0012345670012', email: 'contato@bompreco.com.br', phone_number: '(31) 3333-4444', mobile_number: '(31) 99999-1111', contact_name: 'JOÃO', postal_code: '30140-071', street_type: 'RUA', street_name: 'DOS GUAJAJARAS', street_number: '100', address_complement: 'LOJA 2', neighborhood: 'CENTRO', city: 'Belo Horizonte', state: 'MG', segment_name: 'SUPERMERCADO', seller_name: 'CARLOS', financial_contact_name: 'MARIA', financial_contact_email: 'financeiro@bompreco.com.br', financial_contact_phone: '(31) 3333-4445', billing_email: 'cobranca@bompreco.com.br', invoice_email: 'nfe@bompreco.com.br', financial_contact_notes: 'Cliente desde 2019', is_active: 'S' },
  { customer_type: 'J', tax_id: withCnpjDigits('234567890001'), trade_name: 'PADARIA PÃO QUENTE', legal_name: 'PADARIA PAO QUENTE EIRELI', state_registration: '0023456780034', email: 'padaria@paoquente.com.br', phone_number: '(31) 3222-5566', contact_name: 'ANA', postal_code: '32010-000', street_type: 'AVENIDA', street_name: 'JOÃO CÉSAR DE OLIVEIRA', street_number: '2500', neighborhood: 'ELDORADO', city: 'Contagem', state: 'MG', ibge_city_code: '3118601', segment_name: 'PADARIA', is_active: 'S' },
  { customer_type: 'J', tax_id: withCnpjDigits('345678900001'), trade_name: 'DISTRIBUIDORA SÃO JORGE', legal_name: 'SAO JORGE COMERCIO DE ALIMENTOS LTDA', email: 'compras@saojorge.com.br', phone_number: '(11) 3456-7890', mobile_number: '(11) 98888-2222', contact_name: 'PEDRO', postal_code: '01310-100', street_type: 'AVENIDA', street_name: 'PAULISTA', street_number: '1000', address_complement: 'SALA 12', neighborhood: 'BELA VISTA', city: 'São Paulo', state: 'SP', segment_name: 'ATACADO', is_active: 'S' },
  { customer_type: 'F', tax_id: withCpfDigits('123456789'), trade_name: 'JOSÉ DA SILVA', legal_name: 'JOSÉ DA SILVA', email: 'jose.silva@email.com', mobile_number: '(31) 97777-3333', postal_code: '30110-000', street_type: 'RUA', street_name: 'DA BAHIA', street_number: '50', address_complement: 'APTO 301', neighborhood: 'LOURDES', city: 'Belo Horizonte', state: 'MG', financial_contact_notes: 'Pessoa física', is_active: 'S' },
  { customer_type: 'J', tax_id: withCnpjDigits('456789010001'), trade_name: 'RESTAURANTE SABOR MINEIRO', legal_name: 'SABOR MINEIRO RESTAURANTE LTDA', state_registration: '0034567890056', municipal_registration: '12345', email: 'contato@sabormineiro.com.br', phone_number: '(31) 3555-6677', contact_name: 'LÚCIA', postal_code: '30130-010', street_type: 'RUA', street_name: 'DOS TIMBIRAS', street_number: '800', neighborhood: 'FUNCIONÁRIOS', city: 'Belo Horizonte', state: 'MG', segment_name: 'RESTAURANTE', financial_contact_notes: 'Inativo, fechou em 2025', is_active: 'N' },
];

function buildWorkbook(dataRows, firstHelpLine) {
  const header = IMPORT_COLUMNS.map((c) => c.label);
  const ws = XLSX.utils.aoa_to_sheet([header, ...dataRows]);
  ws['!cols'] = IMPORT_COLUMNS.map((c) => ({ wch: Math.max(14, c.label.length + 4) }));

  const help = XLSX.utils.aoa_to_sheet([
    ['Como preencher'],
    [firstHelpLine],
    ['• Obrigatório: Nome Fantasia ou Razão Social. As outras colunas podem ficar vazias ou ser removidas.'],
    ['• CNPJ/CPF com ou sem pontuação. Se já existir um cliente com o mesmo CNPJ/CPF, ele é pulado (ou atualizado, se marcar a opção).'],
    ['• Tipo: J (jurídica) ou F (física). Vazio: o sistema decide pelo CNPJ/CPF.'],
    ['• Código IBGE: se ficar vazio, o sistema procura pela Cidade + UF.'],
    ['• Vendedor e Segmento: use o nome igual ao cadastrado no sistema (se não existir, só gera aviso).'],
    ['• Ativo: S ou N (vazio = S).'],
    [`• Até ${MAX_IMPORT_ROWS} clientes por arquivo. Só a 1ª aba é lida.`],
  ]);
  help['!cols'] = [{ wch: 110 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Clientes');
  XLSX.utils.book_append_sheet(wb, help, 'Instruções');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

/** Modelo .xlsx com as colunas aceitas, uma linha de exemplo e instruções. */
export function buildTemplate() {
  return buildWorkbook(
    [IMPORT_COLUMNS.map((c) => c.example)],
    '• Uma linha por cliente. Apague a linha de exemplo.',
  );
}

/** Exemplo .xlsx com 5 clientes fictícios preenchidos (para testar). */
export function buildExample() {
  return buildWorkbook(
    EXAMPLE_ROWS.map((r) => IMPORT_COLUMNS.map((c) => r[c.key] ?? '')),
    '• Uma linha por cliente. Os clientes desta planilha são fictícios, só para teste.',
  );
}

export default { analyze, importRows, buildTemplate, buildExample, readSheet, IMPORT_COLUMNS, MAX_IMPORT_ROWS };
