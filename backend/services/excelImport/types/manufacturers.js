// ╔══════════════════════════════════════════════════════════════════════╗
// ║ types/manufacturers.js — Importar fabricantes (public.manufacturers)║
// ║ Chave: CNPJ/CPF; sem documento, pelo Nome.                          ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { norm, text, upper, bool, withCnpjDigits, clip } from '../excelImport.engine.js';
import {
  COL, safeRows, ibgeByCity, readAddress, readTaxId, matchByDoc, docLabel, onlyFilled,
} from './_common.js';
import { create } from '../../../repositories/manufacturers/manufacturersCreate.repository.js';
import { removeIfUnused } from './products.js';
import { update } from '../../../repositories/manufacturers/manufacturersUpdate.repository.js';

const columns = [
  { key: 'trade_name', label: 'Nome', aliases: ['nome', 'fabricante', 'marca', 'nomefantasia', 'fantasia'], required: true, example: '3M DO BRASIL' },
  { key: 'corporate_name', label: 'Razão Social', aliases: ['razaosocial', 'razao'], example: '3M DO BRASIL LTDA' },
  COL.taxId,
  COL.ie,
  COL.im,
  COL.email,
  COL.phone,
  COL.mobile,
  { key: 'website', label: 'Site', aliases: ['site', 'website'] },
  COL.cep,
  COL.street,
  COL.number,
  COL.complement,
  COL.district,
  COL.city,
  COL.uf,
  { key: 'notes', label: 'Observações', aliases: ['observacoes', 'observacao', 'obs'] },
  { ...COL.active, example: 'S' },
];

async function prepare({ main }) {
  const [ibge, existing] = await Promise.all([
    ibgeByCity(),
    safeRows(`SELECT manufacturer_id, trade_name, regexp_replace(COALESCE(tax_id, ''), '\\D+', '', 'g') AS doc FROM public.manufacturers`),
  ]);
  const existingByDoc = new Map(existing.filter((r) => r.doc).map((r) => [r.doc, { id: r.manufacturer_id, name: r.trade_name }]));
  const existingByName = new Map(existing.map((r) => [norm(r.trade_name), { id: r.manufacturer_id, name: r.trade_name }]));
  const seen = new Map();
  const seenNames = new Map();

  const rows = main.rows.map((raw) => {
    const { tax, errors, warnings } = readTaxId(raw);
    warnings.splice(0, warnings.length); // fabricante sem CNPJ é comum: sem aviso
    const { addr } = readAddress(raw, ibge);
    let name = upper(raw.trade_name) || upper(raw.corporate_name);
    if (!name) errors.push('Sem Nome');
    const data = clip({
      trade_name: name,
      corporate_name: upper(raw.corporate_name) || name,
      tax_id: tax,
      state_registration: upper(raw.state_registration),
      municipal_registration: text(raw.municipal_registration),
      email: text(raw.email).toLowerCase(),
      phone: text(raw.phone),
      mobile: text(raw.mobile),
      website: text(raw.website),
      street: addr.street_name,
      number: addr.street_number,
      complement: addr.address_complement,
      neighborhood: addr.neighborhood,
      city: addr.city,
      state: addr.state,
      zipcode: addr.postal_code,
      notes: text(raw.notes),
    }, { trade_name: 150 });
    data.active = bool(raw.is_active, true);

    const row = {
      line: raw.__line,
      status: errors.length ? 'error' : 'new',
      errors,
      warnings,
      data,
      label: name,
      display: { name, doc: docLabel(tax), place: [addr.city, addr.state].filter(Boolean).join('/') },
    };
    if (tax) matchByDoc(row, tax, seen, existingByDoc);
    if (row.status === 'new' && name) {
      const k = norm(name);
      if (seenNames.has(k)) {
        row.status = 'error';
        row.errors.push(`Nome repetido na planilha (linha ${seenNames.get(k)})`);
      } else {
        seenNames.set(k, row.line);
        const ex = existingByName.get(k);
        if (ex) { row.status = 'exists'; row.existingId = ex.id; row.existingLabel = ex.name; }
      }
    }
    return row;
  });
  return { rows };
}

async function importRow(r, { track }) {
  if (r.status === 'exists') {
    const out = await update(r.existingId, onlyFilled(r.data));
    if (out && out.ok === false) throw new Error(out.error || 'Falha ao atualizar');
    return 'updated';
  }
  const payload = onlyFilled(r.data);
  payload.active = r.data.active;
  const out = await create(payload);
  if (!out?.ok) throw new Error(out?.error || 'Falha ao cadastrar');
  await track('manufacturer', out.data?.manufacturer_id ?? out.data?.id, r.label);
  return 'created';
}

export default {
  type: 'manufacturers',
  fileSlug: 'fabricantes',
  order: 3,
  title: 'Fabricantes',
  one: 'fabricante',
  many: 'fabricantes',
  screen: '/public/manufacturers/manufacturers.html',
  description: 'Nome/marca, razão social, CNPJ, contatos e endereço (usados no Fabricante do produto)',
  updateHint: 'mesmo CNPJ ou mesmo Nome',
  sheet: { name: 'Fabricantes', columns, anyOf: ['trade_name', 'corporate_name'] },
  help: [
    'Obrigatório: Nome (ou Razão Social). O fabricante já cadastrado é achado pelo CNPJ ou, sem CNPJ, pelo Nome.',
    'Na importação de Produtos, a coluna Fabricante usa este Nome (o que não existir é criado lá também).',
  ],
  preview: [
    { key: 'name', label: 'Fabricante', w: 10 },
    { key: 'doc', label: 'CNPJ/CPF', w: 6 },
    { key: 'place', label: 'Cidade/UF', w: 6 },
  ],
  example: {
    main: [
      { trade_name: '3M', corporate_name: '3M DO BRASIL LTDA', tax_id: withCnpjDigits('450594600001'), city: 'Sumaré', state: 'SP', website: 'www.3m.com.br', is_active: 'S' },
      { trade_name: 'YPÊ', corporate_name: 'QUIMICA AMPARO LTDA', city: 'Amparo', state: 'SP', is_active: 'S' },
      { trade_name: 'BOMBRIL', corporate_name: 'BOMBRIL S.A.', is_active: 'S' },
    ],
  },
  prepare,
  importRow,
  removers: {
    manufacturer: (client, id) => removeIfUnused(client, 'public.manufacturers', 'manufacturer_id', id, [['public.products', 'manufacturer_id']]),
  },
};
