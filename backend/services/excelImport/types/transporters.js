// ╔══════════════════════════════════════════════════════════════════════╗
// ║ types/transporters.js — Importar transportadoras                    ║
// ║ (public.transporters). Chave: CNPJ/CPF.                             ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { text, upper, bool, digits, withCnpjDigits } from '../excelImport.engine.js';
import {
  COL, safeRows, ibgeByCity, readAddress, readTaxId, matchByDoc, docLabel,
} from './_common.js';
import { create } from '../../../repositories/transporters/transportersCreate.repository.js';
import { update } from '../../../repositories/transporters/transportersUpdate.repository.js';
import { getById } from '../../../repositories/transporters/transportersGetById.repository.js';

const columns = [
  COL.taxId,
  { key: 'legal_name', label: 'Razão Social', aliases: ['razaosocial', 'razao', 'nome', 'transportadora'], required: true, example: 'TRANSPORTES EXEMPLO LTDA', hint: 'ou Nome Fantasia' },
  { key: 'trade_name', label: 'Nome Fantasia', aliases: ['nomefantasia', 'fantasia'], example: 'TRANSEXEMPLO' },
  { ...COL.ie, example: '0012345670012' },
  COL.im,
  { key: 'rntrc', label: 'RNTRC', aliases: ['rntrc', 'antt'] },
  COL.contact,
  { ...COL.phone, key: 'phone_number' },
  { ...COL.mobile, key: 'mobile_number' },
  COL.cep, COL.streetType, COL.street, COL.number, COL.complement, COL.district, COL.city, COL.uf, COL.ibge,
  COL.notes,
  { ...COL.active, example: 'S' },
];

async function prepare({ main }) {
  const [ibge, existing] = await Promise.all([
    ibgeByCity(),
    safeRows(`SELECT transporter_id, legal_name, regexp_replace(COALESCE(NULLIF(tax_id, ''), cpf, ''), '\\D+', '', 'g') AS doc FROM public.transporters`),
  ]);
  const existingByDoc = new Map(existing.filter((r) => r.doc).map((r) => [r.doc, { id: r.transporter_id, name: r.legal_name }]));
  const seen = new Map();

  const rows = main.rows.map((raw) => {
    const { tax, errors, warnings } = readTaxId(raw);
    const { addr, ibge: ibgeCode, warnings: w2 } = readAddress(raw, ibge);
    warnings.push(...w2);
    const legal = upper(raw.legal_name) || upper(raw.trade_name);
    if (!legal) errors.push('Sem Razão Social / Nome Fantasia');
    const data = {
      legal_name: legal,
      trade_name: upper(raw.trade_name) || legal,
      tax_id: tax.length === 14 ? tax : '',
      cpf: tax.length === 11 ? tax : '',
      state_registration: upper(raw.state_registration),
      municipal_registration: text(raw.municipal_registration),
      rntrc: text(raw.rntrc),
      contact_name: upper(raw.contact_name),
      phone_number: digits(raw.phone_number),
      mobile_number: digits(raw.mobile_number),
      ...addr,
      ibge_location_id: ibgeCode,
      notes: text(raw.notes),
      is_active: bool(raw.is_active, true),
    };
    const row = {
      line: raw.__line,
      status: errors.length ? 'error' : 'new',
      errors,
      warnings,
      data,
      label: legal,
      display: { name: legal, doc: docLabel(tax), place: [addr.city, addr.state].filter(Boolean).join('/') },
    };
    matchByDoc(row, tax, seen, existingByDoc);
    return row;
  });
  return { rows };
}

async function importRow(r, { track }) {
  if (r.status === 'exists') {
    const current = await getById(r.existingId);
    const merged = { ...current };
    for (const [k, v] of Object.entries(r.data)) if (v !== '' && v !== null && v !== undefined) merged[k] = v;
    if (merged.tax_id && merged.cpf) merged[r.data.cpf ? 'tax_id' : 'cpf'] = null;
    await update(r.existingId, merged);
    return 'updated';
  }
  const payload = Object.fromEntries(Object.entries(r.data).map(([k, v]) => [k, v === '' ? null : v]));
  const out = await create(payload);
  await track('transporter', out?.transporter_id ?? out?.id, r.label);
  return 'created';
}

export default {
  type: 'transporters',
  fileSlug: 'transportadoras',
  order: 6,
  title: 'Transportadoras',
  one: 'transportadora',
  many: 'transportadoras',
  screen: '/public/transporters/transporters.html',
  description: 'CNPJ/CPF, IE, RNTRC, contato e endereço',
  updateHint: 'mesmo CNPJ/CPF',
  sheet: { name: 'Transportadoras', columns, anyOf: ['legal_name', 'trade_name'] },
  help: [
    'Obrigatório: Razão Social ou Nome Fantasia. CNPJ (14 dígitos) ou CPF (11 dígitos) na mesma coluna.',
    'Se já existir uma transportadora com o mesmo documento, ela é pulada (ou atualizada, se marcar a opção).',
  ],
  preview: [
    { key: 'name', label: 'Transportadora', w: 10 },
    { key: 'doc', label: 'CNPJ/CPF', w: 6 },
    { key: 'place', label: 'Cidade/UF', w: 6 },
  ],
  example: {
    main: [
      { tax_id: withCnpjDigits('556667770001'), legal_name: 'RODOVIARIO MINEIRO LTDA', trade_name: 'RODOMINAS', state_registration: '0011223340055', rntrc: '12345678', contact_name: 'PAULO', phone_number: '(31) 3444-5566', postal_code: '31270-000', street_type: 'AVENIDA', street_name: 'ANTÔNIO CARLOS', street_number: '5000', neighborhood: 'PAMPULHA', city: 'Belo Horizonte', state: 'MG', is_active: 'S' },
      { tax_id: withCnpjDigits('667778880001'), legal_name: 'EXPRESSO SUL CARGAS LTDA', trade_name: 'EXPRESSO SUL', city: 'Curitiba', state: 'PR', is_active: 'S' },
    ],
  },
  prepare,
  importRow,
  removers: {
    transporter: (client, id) => client.query('DELETE FROM public.transporters WHERE transporter_id = $1', [Number(id)]),
  },
};
