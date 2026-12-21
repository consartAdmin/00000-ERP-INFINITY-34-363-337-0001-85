// ╔══════════════════════════════════════════════════════════════════════╗
// ║ types/_common.js — colunas e buscas usadas por vários cadastros     ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../../config/db.js';
import {
  norm, text, upper, digits, fixTaxId, taxIdError, formatTaxId,
} from '../excelImport.engine.js';

export const COL = Object.freeze({
  taxId: { key: 'tax_id', label: 'CNPJ/CPF', aliases: ['cnpjcpf', 'cpfcnpj', 'cnpj', 'cpf', 'documento', 'doc'] },
  ie: { key: 'state_registration', label: 'Inscrição Estadual', aliases: ['inscricaoestadual', 'ie', 'insestadual'] },
  im: { key: 'municipal_registration', label: 'Inscrição Municipal', aliases: ['inscricaomunicipal', 'im'] },
  email: { key: 'email', label: 'E-mail', aliases: ['email', 'emailprincipal'] },
  phone: { key: 'phone', label: 'Telefone', aliases: ['telefone', 'fone', 'tel', 'telefonefixo'] },
  mobile: { key: 'mobile', label: 'Celular', aliases: ['celular', 'whatsapp', 'cel'] },
  contact: { key: 'contact_name', label: 'Contato', aliases: ['contato', 'nomecontato', 'responsavel'] },
  cep: { key: 'postal_code', label: 'CEP', aliases: ['cep'] },
  streetType: { key: 'street_type', label: 'Tipo Logradouro', aliases: ['tipologradouro', 'tipodelogradouro'] },
  street: { key: 'street_name', label: 'Logradouro', aliases: ['logradouro', 'endereco', 'rua'] },
  number: { key: 'street_number', label: 'Número', aliases: ['numero', 'num', 'nro', 'n'] },
  complement: { key: 'address_complement', label: 'Complemento', aliases: ['complemento', 'compl'] },
  district: { key: 'neighborhood', label: 'Bairro', aliases: ['bairro'] },
  city: { key: 'city', label: 'Cidade', aliases: ['cidade', 'municipio'] },
  uf: { key: 'state', label: 'UF', aliases: ['uf', 'estado'] },
  ibge: { key: 'ibge_city_code', label: 'Código IBGE', aliases: ['codigoibge', 'ibge', 'codibge', 'codigomunicipio'] },
  notes: { key: 'notes', label: 'Observações', aliases: ['observacoes', 'observacao', 'obs'] },
  active: { key: 'is_active', label: 'Ativo (S/N)', aliases: ['ativo', 'situacao', 'ativosn'] },
});

export async function safeRows(sql, params = []) {
  try {
    return (await pool.query(sql, params)).rows;
  } catch (e) {
    console.warn('[excelImport] consulta falhou:', e?.message);
    return [];
  }
}

let ibgeCache = null;
let ibgeAt = 0;
export async function ibgeByCity() {
  if (ibgeCache && Date.now() - ibgeAt < 10 * 60 * 1000) return ibgeCache;
  const rows = await safeRows('SELECT state, city, ibge_code FROM public."ibgeLocations"');
  ibgeCache = new Map(rows.map((r) => [
    `${String(r.state).trim().toUpperCase()}|${norm(r.city)}`,
    { code: String(r.ibge_code), city: String(r.city).trim() },
  ]));
  ibgeAt = Date.now();
  return ibgeCache;
}

/**
 * Normaliza endereço + IBGE (pela coluna ou por UF + cidade).
 * Devolve { addr, ibge, warnings }.
 */
export function readAddress(raw, ibgeMap) {
  const warnings = [];
  const addr = {
    postal_code: digits(raw.postal_code) ? digits(raw.postal_code).padStart(8, '0').slice(0, 8) : '',
    street_type: upper(raw.street_type),
    street_name: upper(raw.street_name),
    street_number: text(raw.street_number),
    address_complement: upper(raw.address_complement),
    neighborhood: upper(raw.neighborhood),
    city: text(raw.city),
    state: upper(raw.state).slice(0, 2),
  };
  let ibge = digits(raw.ibge_city_code).slice(0, 7);
  if (!ibge && addr.city && addr.state) {
    const hit = ibgeMap?.get(`${addr.state}|${norm(addr.city)}`);
    if (hit) {
      ibge = hit.code;
      addr.city = hit.city;
    } else {
      warnings.push('Cidade/UF sem código IBGE');
    }
  }
  if (addr.city) addr.city = addr.city.toUpperCase();
  return { addr, ibge, warnings };
}

/** CNPJ/CPF da linha: { tax, errors[], warnings[] }. */
export function readTaxId(raw, { required = false } = {}) {
  const tax = fixTaxId(raw.tax_id);
  const errors = [];
  const warnings = [];
  if (!tax) {
    if (required) errors.push('Sem CNPJ/CPF');
    else if (text(raw.tax_id) === '') warnings.push('Sem CNPJ/CPF');
  } else {
    const err = taxIdError(tax);
    if (err) errors.push(err);
  }
  return { tax, errors, warnings };
}

/** Marca repetidos na planilha e acha existentes pelo documento. */
export function matchByDoc(row, tax, seen, existingByDoc) {
  if (!tax || row.status === 'error') return;
  if (seen.has(tax)) {
    row.status = 'error';
    row.errors.push(`CNPJ/CPF repetido na planilha (linha ${seen.get(tax)})`);
    return;
  }
  seen.set(tax, row.line);
  const ex = existingByDoc.get(tax);
  if (ex) {
    row.status = 'exists';
    row.existingId = ex.id;
    row.existingLabel = ex.name;
  }
}

export const docLabel = formatTaxId;

/** Só os campos preenchidos (para atualizar sem apagar o que já existe). */
export function onlyFilled(obj) {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== '' && v !== null && v !== undefined));
}
