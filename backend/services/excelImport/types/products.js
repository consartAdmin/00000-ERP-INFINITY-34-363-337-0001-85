// ╔══════════════════════════════════════════════════════════════════════╗
// ║ types/products.js — Importar produtos                               ║
// ║ Aba "Produtos" (obrigatória): dados gerais, grupo/subgrupo/família, ║
// ║ fabricante, fornecedor + código no fornecedor, U.M Saída e Entrada  ║
// ║ NF-e (com fator e EAN), custo, preço, NCM/CEST/Classificação Fiscal ║
// ║ Aba "Unidades" (opcional): mais unidades e códigos de barras.       ║
// ║ Chave: SKU (product_code); sem SKU, pelo EAN.                       ║
// ║ Grupo, Subgrupo, Família, Fabricante e Unidade que não existirem    ║
// ║ são criados pelo nome (entram no lote e saem no Desfazer).          ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../../config/db.js';
import {
  norm, text, upper, digits, num, bool, fixTaxId, ean13, isValidGtin, clip,
} from '../excelImport.engine.js';
import { safeRows } from './_common.js';
import { create as createProduct } from '../../../repositories/products/productsCreate.repository.js';
import { updateByCode } from '../../../repositories/products/productsUpdate.repository.js';
import { upsertForUnit } from '../../../repositories/productsBarCode/productsBarCodeUpsert.repository.js';
import { ensureProductsBarCodeMarks } from '../../../repositories/productsBarCode/productsBarCodeMarks.repository.js';
import { upsertCurrent as upsertFiscal } from '../../../repositories/productsFiscalV2/productsFiscalV2Upsert.repository.js';
import productsPricesManager from '../../../repositories/productsPrices/productsPrices.manager.js';

const C = {
  sku: { key: 'product_code', label: 'SKU', aliases: ['sku', 'codigo', 'cod', 'codigoproduto', 'codproduto', 'referencia', 'ref'], example: '' , hint: 'vazio = o sistema gera' },
  ean: { key: 'ean', label: 'EAN', aliases: ['ean', 'gtin', 'codigodebarras', 'codbarras', 'barcode', 'eansaida'], example: '7891234567895', hint: 'código de barras da U.M Saída' },
};

const columns = [
  C.sku,
  { key: 'description', label: 'Descrição', aliases: ['descricao', 'produto', 'nome', 'nomeproduto', 'descricaoproduto'], required: true, example: 'ÁGUA SANITÁRIA 2L' },
  C.ean,
  { key: 'group', label: 'Grupo', aliases: ['grupo', 'categoria'], example: 'LIMPEZA' },
  { key: 'subgroup', label: 'Subgrupo', aliases: ['subgrupo', 'subcategoria'], example: 'ALVEJANTES' },
  { key: 'family', label: 'Família', aliases: ['familia'], example: '' },
  { key: 'manufacturer', label: 'Fabricante', aliases: ['fabricante', 'marca'], example: 'YPÊ' },
  { key: 'manufacturer_ref', label: 'Ref. Fabricante', aliases: ['reffabricante', 'referenciafabricante', 'codigofabricante'] },
  { key: 'supplier', label: 'Fornecedor', aliases: ['fornecedor', 'cnpjfornecedor', 'fornecedorcnpj'], hint: 'CNPJ ou nome do fornecedor já cadastrado' },
  { key: 'supplier_code', label: 'Cód. no Fornecedor', aliases: ['codnofornecedor', 'codigonofornecedor', 'codigofornecedor', 'cprod', 'codfornecedor'], hint: 'cProd da NF-e do fornecedor (vínculo da Nota de Entrada)' },
  { key: 'unit_out', label: 'U.M Saída', aliases: ['umsaida', 'unidade', 'unidadesaida', 'um', 'und', 'unidadevenda'], example: 'UN', hint: 'vazio = UN' },
  { key: 'unit_in', label: 'U.M Entrada NF-e', aliases: ['umentradanfe', 'umentrada', 'unidadeentrada', 'unidadecompra', 'umcompra'], example: 'CX', hint: 'unidade em que o fornecedor fatura' },
  { key: 'factor_in', label: 'Fator Entrada', aliases: ['fatorentrada', 'fator', 'qtdembalagem', 'quantidadenacaixa', 'qtdcaixa'], example: '6', hint: 'quantas U.M Saída vêm na U.M Entrada' },
  { key: 'ean_in', label: 'EAN Entrada', aliases: ['eanentrada', 'dun', 'dun14', 'eancaixa'], hint: 'código de barras da caixa (vazio = o sistema gera)' },
  { key: 'cost_price', label: 'Custo', aliases: ['custo', 'precocusto', 'precodecusto', 'valorcusto', 'custounitario'], example: '3,10' },
  { key: 'sale_price', label: 'Preço de Venda', aliases: ['precodevenda', 'precovenda', 'preco', 'venda', 'valorvenda'], example: '5,99' },
  { key: 'price_table', label: 'Tabela de Preço', aliases: ['tabeladepreco', 'tabelapreco', 'tabela'], hint: 'vazio = 1ª tabela ativa' },
  { key: 'ncm', label: 'NCM', aliases: ['ncm', 'codigoncm'], example: '2828.90.11' },
  { key: 'cest', label: 'CEST', aliases: ['cest'] },
  { key: 'fiscal_class', label: 'Classificação Fiscal', aliases: ['classificacaofiscal', 'classificacao', 'perfilfiscal', 'tributacao'], hint: 'nome da Classificação Fiscal cadastrada (vazio = procura pelo NCM)' },
  { key: 'weight_kg', label: 'Peso (kg)', aliases: ['peso', 'pesokg', 'pesobruto', 'pesoliquido'] },
  { key: 'is_active', label: 'Ativo (S/N)', aliases: ['ativo', 'situacao', 'ativosn'], example: 'S' },
  { key: 'is_promotional', label: 'Promocional (S/N)', aliases: ['promocional', 'promocao'] },
];

const unitColumns = [
  C.sku,
  { key: 'ean_product', label: 'EAN do Produto', aliases: ['eandoproduto', 'eanproduto'], hint: 'se não tiver SKU' },
  { key: 'unit', label: 'U.M', aliases: ['um', 'unidade', 'und'], required: true, example: 'FD' },
  { key: 'factor', label: 'Fator', aliases: ['fator', 'quantidade', 'qtd'], example: '12' },
  { key: 'barcode', label: 'Código de Barras', aliases: ['codigodebarras', 'ean', 'gtin', 'dun', 'barcode'], hint: 'vazio = o sistema gera' },
  { key: 'is_out', label: 'Saída (S/N)', aliases: ['saida', 'saidasn', 'padrao'] },
  { key: 'is_in', label: 'Entrada NF-e (S/N)', aliases: ['entradanfe', 'entrada', 'entradasn'] },
  { key: 'weight_kg', label: 'Peso (kg)', aliases: ['peso', 'pesokg'] },
  { key: 'width_cm', label: 'Largura (cm)', aliases: ['largura', 'larguracm'] },
  { key: 'height_cm', label: 'Altura (cm)', aliases: ['altura', 'alturacm'] },
  { key: 'length_cm', label: 'Comprimento (cm)', aliases: ['comprimento', 'comprimentocm', 'profundidade'] },
];

/* ──────────────────────────────────────────────────────────
   Cadastros de apoio
────────────────────────────────────────────────────────── */

async function loadLookups() {
  const [groups, subgroups, families, manufacturers, suppliers, units, products, barcodes, fiscal, prices] = await Promise.all([
    safeRows('SELECT product_group_id AS id, name FROM public."productsGroups"'),
    safeRows('SELECT product_subgroup_id AS id, name, group_id FROM public."productsSubgroups"'),
    safeRows('SELECT product_family_id AS id, name, subgroup_id FROM public."productsFamilies"'),
    safeRows('SELECT manufacturer_id AS id, trade_name AS name FROM public.manufacturers'),
    safeRows(`SELECT supplier_id AS id, name, trade_name, regexp_replace(COALESCE(tax_id, ''), '\\D+', '', 'g') AS doc FROM public."suppliers"`),
    safeRows('SELECT unit_id AS id, unit, fator FROM public.units'),
    safeRows('SELECT product_id, product_code, description, barcode FROM public.products'),
    safeRows('SELECT product_code, barcode FROM public."productsBarCode" WHERE is_active IS TRUE'),
    safeRows(`SELECT fiscal_classification_id AS id, classification_name AS name,
                     regexp_replace(COALESCE(ncm_code, ''), '\\D+', '', 'g') AS ncm,
                     regexp_replace(COALESCE(cest_code, ''), '\\D+', '', 'g') AS cest
                FROM public."fiscalClassificationV2" WHERE is_active IS NOT FALSE ORDER BY fiscal_classification_id`),
    safeRows('SELECT price_id AS id, name FROM public."prices" WHERE active IS NOT FALSE ORDER BY price_id'),
  ]);

  const byName = (list) => new Map(list.map((r) => [norm(r.name), r]));
  const supplierByDoc = new Map(suppliers.filter((s) => s.doc).map((s) => [s.doc, s]));
  const supplierByName = new Map();
  for (const s of suppliers) {
    if (s.trade_name) supplierByName.set(norm(s.trade_name), s);
    if (s.name) supplierByName.set(norm(s.name), s);
  }
  const productByCode = new Map(products.map((p) => [String(p.product_code).trim().toUpperCase(), p]));
  const codeByBarcode = new Map();
  for (const p of products) if (digits(p.barcode)) codeByBarcode.set(digits(p.barcode), p.product_code);
  for (const b of barcodes) if (digits(b.barcode)) codeByBarcode.set(digits(b.barcode), b.product_code);

  const fiscalByName = byName(fiscal);
  const fiscalByNcm = new Map();
  for (const f of fiscal) {
    if (!f.ncm) continue;
    if (!fiscalByNcm.has(f.ncm)) fiscalByNcm.set(f.ncm, []);
    fiscalByNcm.get(f.ncm).push(f);
  }

  return {
    groupByName: byName(groups),
    subgroups,
    families,
    manufacturerByName: byName(manufacturers),
    supplierByDoc,
    supplierByName,
    units,
    productByCode,
    codeByBarcode,
    fiscalByName,
    fiscalByNcm,
    prices,
    priceByName: byName(prices),
  };
}

function findUnit(lk, sigla, factor) {
  const s = upper(sigla).replace(/\.$/, '');
  const f = factor && factor > 0 ? factor : null;
  const same = lk.units.find((u) => upper(u.unit) === s);
  if (same && (!f || Number(same.fator || 1) === f)) return { id: same.id, unit: same.unit, fator: Number(same.fator || 1) };
  if (f && f !== 1) {
    const withF = [`${s}${f}`, `${s} ${f}`, `${s}C${f}`, `${s}/${f}`].map((v) => v.replace('.', ','));
    const hit = lk.units.find((u) => withF.includes(upper(u.unit)) && Number(u.fator || 1) === f);
    if (hit) return { id: hit.id, unit: hit.unit, fator: f };
    return { id: null, unit: `${s}${String(f).replace('.', ',')}`.slice(0, 50), fator: f, create: true, description: `${s} C/ ${String(f).replace('.', ',')}` };
  }
  if (same) return { id: same.id, unit: same.unit, fator: Number(same.fator || 1) };
  return { id: null, unit: s.slice(0, 50), fator: f || 1, create: true, description: s };
}

/* ──────────────────────────────────────────────────────────
   Validação
────────────────────────────────────────────────────────── */

function buildRow(raw, lk, seen) {
  const errors = [];
  const warnings = [];
  const notes = [];

  const description = upper(raw.description);
  if (!description) errors.push('Sem Descrição');

  let code = upper(raw.product_code);
  if (typeof raw.product_code === 'number') code = String(raw.product_code);
  const ean = digits(raw.ean);
  if (text(raw.ean) && !ean) errors.push('EAN inválido');
  if (ean && !isValidGtin(ean)) warnings.push(`EAN ${ean} com dígito verificador errado (gravado assim mesmo)`);

  // Grupo → Subgrupo → Família
  const groupName = upper(raw.group);
  const subName = upper(raw.subgroup);
  const famName = upper(raw.family);
  const group = groupName ? lk.groupByName.get(norm(groupName)) : null;
  if (groupName && !group) notes.push(`Grupo "${groupName}" será criado`);
  if (subName && !groupName) errors.push('Subgrupo sem Grupo');
  if (famName && !subName) errors.push('Família sem Subgrupo');
  const sub = subName && group ? lk.subgroups.find((s) => norm(s.name) === norm(subName) && Number(s.group_id) === Number(group.id)) : null;
  if (subName && groupName && !sub) notes.push(`Subgrupo "${subName}" será criado`);
  const fam = famName && sub ? lk.families.find((f) => norm(f.name) === norm(famName) && Number(f.subgroup_id) === Number(sub.id)) : null;
  if (famName && subName && !fam) notes.push(`Família "${famName}" será criada`);

  const manName = upper(raw.manufacturer);
  if (manName && !lk.manufacturerByName.get(norm(manName))) notes.push(`Fabricante "${manName}" será criado`);

  // Fornecedor pelo CNPJ ou nome
  let supplier = null;
  const supRaw = text(raw.supplier);
  if (supRaw) {
    const doc = fixTaxId(supRaw, 'j');
    supplier = (doc.length >= 11 ? lk.supplierByDoc.get(doc) : null) || lk.supplierByName.get(norm(supRaw)) || null;
    if (!supplier) warnings.push(`Fornecedor "${supRaw}" não cadastrado (importe Fornecedores antes)`);
  }
  const supplierCode = text(raw.supplier_code);
  if (supplierCode && !supplier) warnings.push('Cód. no Fornecedor sem fornecedor: vínculo não criado');

  // Unidades
  const unitOut = findUnit(lk, text(raw.unit_out) || 'UN', 1);
  if (unitOut.create) notes.push(`Unidade "${unitOut.unit}" será criada`);
  let unitIn = null;
  const factorIn = num(raw.factor_in);
  if (text(raw.unit_in)) {
    if (factorIn !== null && factorIn <= 0) errors.push('Fator Entrada precisa ser maior que zero');
    unitIn = findUnit(lk, raw.unit_in, factorIn || 1);
    if (unitIn.create) notes.push(`Unidade "${unitIn.unit}" (fator ${String(unitIn.fator).replace('.', ',')}) será criada`);
    if (unitIn.unit === unitOut.unit) unitIn = null; // mesma unidade: só marca Entrada na de Saída
  }
  const eanIn = digits(raw.ean_in);

  // Preço
  const cost = num(raw.cost_price);
  const sale = num(raw.sale_price);
  if (text(raw.cost_price) && cost === null) errors.push('Custo inválido');
  if (text(raw.sale_price) && sale === null) errors.push('Preço de Venda inválido');
  let priceTable = null;
  if (sale !== null) {
    const tName = text(raw.price_table);
    priceTable = tName ? lk.priceByName.get(norm(tName)) : lk.prices[0];
    if (tName && !priceTable) notes.push(`Tabela de preço "${upper(tName)}" será criada`);
    if (!tName && !priceTable) notes.push('Tabela de preço "PADRÃO" será criada');
  }

  // Fiscal: Classificação pelo nome ou pelo NCM (+ CEST)
  const ncm = digits(raw.ncm);
  const cest = digits(raw.cest);
  let fiscal = null;
  if (ncm && ncm.length !== 8) errors.push(`NCM com ${ncm.length} dígitos (precisa de 8)`);
  const fcName = text(raw.fiscal_class);
  if (fcName) {
    fiscal = lk.fiscalByName.get(norm(fcName)) || null;
    if (!fiscal) warnings.push(`Classificação Fiscal "${fcName}" não cadastrada: produto fica sem fiscal`);
  } else if (ncm && ncm.length === 8) {
    const list = lk.fiscalByNcm.get(ncm) || [];
    fiscal = (cest && list.find((f) => f.cest === cest)) || list[0] || null;
    if (!fiscal) warnings.push(`NCM ${ncm} sem Classificação Fiscal cadastrada: produto fica sem fiscal`);
    else if (list.length > 1 && !(cest && list.find((f) => f.cest === cest))) warnings.push(`${list.length} Classificações com o NCM ${ncm}: usada "${fiscal.name}"`);
  }

  // Já existe? pelo SKU, senão pelo EAN
  let status = errors.length ? 'error' : 'new';
  let existing = null;
  if (!errors.length) {
    const key = code ? `C:${code}` : (ean ? `E:${ean}` : null);
    if (key && seen.has(key)) {
      status = 'error';
      errors.push(`${code ? 'SKU' : 'EAN'} repetido na planilha (linha ${seen.get(key)})`);
    } else if (key) {
      seen.set(key, raw.__line);
      if (code && lk.productByCode.has(code)) existing = lk.productByCode.get(code);
      else if (ean && lk.codeByBarcode.has(ean)) {
        existing = lk.productByCode.get(String(lk.codeByBarcode.get(ean)).toUpperCase()) || { product_code: lk.codeByBarcode.get(ean) };
        if (code && existing.product_code !== code) {
          status = 'error';
          errors.push(`EAN ${ean} já é do produto ${existing.product_code}`);
          existing = null;
        }
      }
      if (existing) status = 'exists';
    }
  }

  const data = clip({
    product_code: code,
    description,
    manufacturer_ref: text(raw.manufacturer_ref),
  }, { product_code: 50, manufacturer_ref: 100 });

  return {
    line: raw.__line,
    status,
    errors,
    warnings: [...warnings, ...notes],
    existingId: existing?.product_code || null,
    existingLabel: existing?.description || null,
    label: description,
    src: {
      data, ean, groupName, subName, famName, manName, supplier, supplierCode,
      unitOut, unitIn, eanIn, cost, sale, priceTable, priceTableName: upper(raw.price_table), fiscal,
      weight: num(raw.weight_kg),
      isActive: bool(raw.is_active, true),
      isPromo: bool(raw.is_promotional, false),
      extraUnits: [],
    },
    display: {
      name: description,
      code: existing?.product_code || code || '(automático)',
      group: [groupName, subName, famName].filter(Boolean).join(' / '),
      units: unitIn ? `${unitOut.unit} / ${unitIn.unit}` : unitOut.unit,
      ncm: ncm ? ncm.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1.$2.$3') : '',
      cost: cost !== null ? cost : '',
      price: sale !== null ? sale : '',
    },
  };
}

function attachUnits(rows, unitSheet, lk) {
  const out = [];
  if (!unitSheet) return out;
  const byCode = new Map();
  const byEan = new Map();
  for (const r of rows) {
    if (r.src.data.product_code) byCode.set(r.src.data.product_code, r);
    if (r.existingId) byCode.set(String(r.existingId).toUpperCase(), r);
    if (r.src.ean) byEan.set(r.src.ean, r);
  }
  for (const raw of unitSheet.rows) {
    const code = upper(raw.product_code);
    const ean = digits(raw.ean_product);
    const target = (code && byCode.get(code)) || (ean && byEan.get(ean)) || null;
    const errors = [];
    const unitName = text(raw.unit);
    const factor = num(raw.factor) || 1;
    if (!unitName) errors.push('Sem U.M');
    if (!target) {
      const existingCode = (code && lk.productByCode.has(code) && code) || (ean && lk.codeByBarcode.get(ean)) || null;
      if (existingCode) {
        out.push({ line: raw.__line, sheet: unitSheet.sheetName, status: errors.length ? 'error' : 'new', errors, warnings: [], label: `${existingCode} ${unitName}`, unitOnly: true, productCode: existingCode, unit: { raw, u: findUnit(lk, unitName, factor) }, display: { name: `Unidade ${upper(unitName)} do produto ${existingCode}`, code: existingCode, units: upper(unitName) } });
      } else {
        out.push({ line: raw.__line, sheet: unitSheet.sheetName, status: 'error', errors: ['Produto não achado (SKU/EAN não está na aba Produtos nem cadastrado)'], warnings: [], display: { name: `Unidade ${upper(unitName)}`, code: code || ean } });
      }
      continue;
    }
    if (errors.length) {
      target.warnings.push(`Aba Unidades linha ${raw.__line}: ${errors.join(', ')}`);
      continue;
    }
    target.src.extraUnits.push({ raw, u: findUnit(lk, unitName, factor) });
  }
  return out;
}

async function prepare({ main, extras }) {
  await ensureProductsBarCodeMarks().catch(() => {});
  const lk = await loadLookups();
  const seen = new Map();
  const rows = main.rows.map((raw) => buildRow(raw, lk, seen));
  const unitRows = attachUnits(rows, extras.units, lk);
  const extraSummary = [];
  const count = (re) => new Set(rows.flatMap((r) => r.warnings.filter((w) => re.test(w)))).size;
  const g = count(/^Grupo ".*" será criado/);
  const s = count(/^Subgrupo ".*" será criado/);
  const f = count(/^Família ".*" será criada/);
  const m = count(/^Fabricante ".*" será criado/);
  const u = count(/^Unidade ".*" .*será criada/);
  const parts = [
    g && `${g} grupo${g > 1 ? 's' : ''}`, s && `${s} subgrupo${s > 1 ? 's' : ''}`, f && `${f} família${f > 1 ? 's' : ''}`,
    m && `${m} fabricante${m > 1 ? 's' : ''}`, u && `${u} unidade${u > 1 ? 's' : ''}`,
  ].filter(Boolean);
  if (parts.length) extraSummary.push({ tone: 'primary', text: `Cria ${parts.join(', ')}` });
  const extraUnits = rows.reduce((acc, r) => acc + r.src.extraUnits.length, 0) + unitRows.length;
  if (extras.units) extraSummary.push({ tone: 'primary', text: `Aba Unidades: ${extraUnits} unidade${extraUnits === 1 ? '' : 's'}` });
  return { rows: [...rows, ...unitRows], extraSummary, ctx: { lk } };
}

/* ──────────────────────────────────────────────────────────
   Gravação
────────────────────────────────────────────────────────── */

async function ensureNamed(ctx, track, kind, name, parentId = null) {
  const lk = ctx.lk;
  const n = norm(name);
  if (kind === 'group') {
    const hit = lk.groupByName.get(n);
    if (hit) return hit.id;
    const { rows } = await pool.query('INSERT INTO public."productsGroups" (name, is_active) VALUES ($1, TRUE) RETURNING product_group_id AS id', [name]);
    lk.groupByName.set(n, { id: rows[0].id, name });
    await track('productGroup', rows[0].id, `Grupo ${name}`);
    return rows[0].id;
  }
  if (kind === 'subgroup') {
    const hit = lk.subgroups.find((s) => norm(s.name) === n && Number(s.group_id) === Number(parentId));
    if (hit) return hit.id;
    const { rows } = await pool.query('INSERT INTO public."productsSubgroups" (name, group_id, is_active) VALUES ($1, $2, TRUE) RETURNING product_subgroup_id AS id', [name, parentId]);
    lk.subgroups.push({ id: rows[0].id, name, group_id: parentId });
    await track('productSubgroup', rows[0].id, `Subgrupo ${name}`);
    return rows[0].id;
  }
  if (kind === 'family') {
    const hit = lk.families.find((f) => norm(f.name) === n && Number(f.subgroup_id) === Number(parentId));
    if (hit) return hit.id;
    const { rows } = await pool.query('INSERT INTO public."productsFamilies" (name, subgroup_id, is_active) VALUES ($1, $2, TRUE) RETURNING product_family_id AS id', [name, parentId]);
    lk.families.push({ id: rows[0].id, name, subgroup_id: parentId });
    await track('productFamily', rows[0].id, `Família ${name}`);
    return rows[0].id;
  }
  if (kind === 'manufacturer') {
    const hit = lk.manufacturerByName.get(n);
    if (hit) return hit.id;
    const { rows } = await pool.query(`INSERT INTO public.manufacturers (trade_name, corporate_name, country, active) VALUES ($1, $1, 'BRAZIL', TRUE) RETURNING manufacturer_id AS id`, [name]);
    lk.manufacturerByName.set(n, { id: rows[0].id, name });
    await track('manufacturer', rows[0].id, `Fabricante ${name}`);
    return rows[0].id;
  }
  if (kind === 'price') {
    const hit = n ? lk.priceByName.get(n) : lk.prices[0];
    if (hit) return hit.id;
    const label = name || 'PADRÃO';
    const { rows } = await pool.query('INSERT INTO public."prices" (name, active) VALUES ($1, TRUE) RETURNING price_id AS id', [label]);
    const rec = { id: rows[0].id, name: label };
    lk.prices.push(rec);
    lk.priceByName.set(norm(label), rec);
    await track('priceTable', rows[0].id, `Tabela ${label}`);
    return rows[0].id;
  }
  return null;
}

async function ensureUnit(ctx, track, u) {
  if (u.id) return u.id;
  const lk = ctx.lk;
  const again = lk.units.find((x) => upper(x.unit) === upper(u.unit));
  if (again) { u.id = again.id; return again.id; }
  const { rows } = await pool.query(
    `INSERT INTO public.units (unit, description, fator, is_active) VALUES ($1, $2, $3, TRUE)
     ON CONFLICT (unit) DO UPDATE SET updated_at = NOW() RETURNING unit_id AS id, (xmax = 0) AS inserted`,
    [u.unit, u.description || u.unit, u.fator || 1],
  );
  lk.units.push({ id: rows[0].id, unit: u.unit, fator: u.fator || 1 });
  if (rows[0].inserted) await track('unit', rows[0].id, `Unidade ${u.unit}`);
  u.id = rows[0].id;
  return u.id;
}

function autoBarcode(code, unitId, fator) {
  const sku = digits(code).padStart(6, '0').slice(-6);
  const unit = String(unitId).padStart(2, '0').slice(-2);
  const f = String(Math.round((Number(fator) || 1) * 10)).padStart(3, '0').slice(-3);
  return ean13(`2${sku}${unit}${f}`);
}

async function saveUnit(productCode, u, { barcode, standard, inbound, dims = {} }) {
  const code = digits(barcode) || autoBarcode(productCode, u.id, u.fator);
  await upsertForUnit(pool, {
    product_code: productCode,
    product_unit_id: u.id,
    unit_id: u.id,
    unit: u.unit,
    fator: u.fator || 1,
    description: u.description || null,
    barcode: code,
    is_active: true,
    ...(standard ? { standard: true } : {}),
    ...(inbound ? { inbound_standard: true } : {}),
    ...dims,
  });
}

async function importRow(r, { ctx, track }) {
  const s = r.src;
  if (r.unitOnly) {
    const unitId = await ensureUnit(ctx, track, r.unit.u);
    if (!unitId) throw new Error('Unidade não resolvida');
    const raw = r.unit.raw;
    await saveUnit(r.productCode, r.unit.u, {
      barcode: raw.barcode, standard: bool(raw.is_out, false), inbound: bool(raw.is_in, false),
      dims: { weight_kg: num(raw.weight_kg), width_cm: num(raw.width_cm), height_cm: num(raw.height_cm), length_cm: num(raw.length_cm) },
    });
    return 'created';
  }

  const payload = { description: s.data.description, is_active: s.isActive, is_promotional: s.isPromo };
  if (s.data.manufacturer_ref) payload.manufacturer_ref = s.data.manufacturer_ref;
  if (s.cost !== null) payload.cost_price = s.cost;
  if (s.ean) payload.barcode = s.ean;
  if (s.groupName) payload.product_group_id = await ensureNamed(ctx, track, 'group', s.groupName);
  if (s.subName) payload.product_subgroup_id = await ensureNamed(ctx, track, 'subgroup', s.subName, payload.product_group_id);
  if (s.famName) payload.product_family_id = await ensureNamed(ctx, track, 'family', s.famName, payload.product_subgroup_id);
  if (s.manName) payload.manufacturer_id = await ensureNamed(ctx, track, 'manufacturer', s.manName);
  if (s.supplier) payload.supplier_id = s.supplier.id;
  // Unidades novas antes do produto (no Desfazer saem depois dele)
  await ensureUnit(ctx, track, s.unitOut);
  if (s.unitIn) await ensureUnit(ctx, track, s.unitIn);
  for (const ex of s.extraUnits) await ensureUnit(ctx, track, ex.u);

  let productCode;
  let action;
  if (r.status === 'exists') {
    productCode = r.existingId;
    await updateByCode(productCode, payload, { costContext: { source: 'MANUAL', user_name: 'Importação Excel' } });
    action = 'updated';
  } else {
    if (s.data.product_code) payload.product_code = s.data.product_code;
    const created = await createProduct(payload);
    productCode = created?.product_code;
    if (!productCode) throw new Error('Produto criado sem SKU (confira o gerador de código)');
    await track('product', productCode, `${productCode} ${s.data.description}`);
    action = 'created';
  }

  try {
    await saveDetails(productCode, s, { ctx, track });
  } catch (e) {
    // Produto novo pela metade: tira para a linha poder ser importada de novo
    if (action === 'created') {
      const client = await pool.connect();
      try { await removeProductRows(client, productCode); } catch { /* fica no lote para o Desfazer */ } finally { client.release(); }
    }
    throw e;
  }
  return action;
}

async function saveDetails(productCode, s, { ctx, track }) {

  // Unidades: Saída (+ Entrada NF-e) e as da aba Unidades
  await saveUnit(productCode, s.unitOut, {
    barcode: s.ean, standard: true, inbound: !s.unitIn, dims: s.weight !== null ? { weight_kg: s.weight } : {},
  });
  if (s.unitIn) {
    await saveUnit(productCode, s.unitIn, { barcode: s.eanIn, inbound: true });
  }
  for (const ex of s.extraUnits) {
    const raw = ex.raw;
    await saveUnit(productCode, ex.u, {
      barcode: raw.barcode, standard: bool(raw.is_out, false), inbound: bool(raw.is_in, false),
      dims: { weight_kg: num(raw.weight_kg), width_cm: num(raw.width_cm), height_cm: num(raw.height_cm), length_cm: num(raw.length_cm) },
    });
  }

  // Fiscal (Classificação Fiscal V2)
  if (s.fiscal) {
    await upsertFiscal({
      product_code: productCode,
      fiscal_classification_id: s.fiscal.id,
      source_system: 'excelImport',
      source_reference: `excelImport:${productCode}`,
    });
  }

  // Preço de venda
  if (s.sale !== null) {
    const priceId = await ensureNamed(ctx, track, 'price', s.priceTableName);
    const item = { price_id: priceId, sale_price: s.sale };
    if (s.cost && s.cost > 0 && s.sale > 0) {
      item.markup_percent = Number((((s.sale / s.cost) - 1) * 100).toFixed(2));
      item.gross_profit_pct = Number((((s.sale - s.cost) / s.sale) * 100).toFixed(2));
    }
    const res = await productsPricesManager.upsertProductPrices(productCode, [item]);
    if (res && res.ok === false) throw new Error(`Preço: ${res.error || 'não gravado'}`);
  }

  // Vínculo com o fornecedor (cProd da NF-e → produto)
  if (s.supplier && s.supplierCode) {
    await pool.query(
      `INSERT INTO public."productsLmRef" (supplier_id, nf_product_code, product_code, description, is_active)
       SELECT $1::int, $2::varchar, $3::varchar, $4::text, TRUE
        WHERE NOT EXISTS (SELECT 1 FROM public."productsLmRef" WHERE supplier_id = $1::int AND nf_product_code = $2::varchar)`,
      [s.supplier.id, s.supplierCode, productCode, s.data.description],
    );
  }
}

/** Apaga o cadastro de apoio só se nada mais usa (senão fica e conta como mantido). */
export async function removeIfUnused(client, table, pk, id, refs = []) {
  for (const [refTable, col] of refs) {
    const { rows } = await client.query(`SELECT 1 FROM ${refTable} WHERE ${col} = $1 LIMIT 1`, [Number(id)]);
    if (rows.length) throw new Error('ainda em uso');
  }
  await client.query(`DELETE FROM ${table} WHERE ${pk} = $1`, [Number(id)]);
}

// Tabelas do próprio cadastro (apagadas junto); qualquer outra com product_code
// e linha do produto = produto já usado (venda, estoque, inventário…) → fica.
const OWN_TABLES = new Set(['products', 'productsBarCode', 'productsPrices', 'productsFiscalV2', 'productsLmRef', 'productsCostHistory', 'productsUnits']);
let usageTables = null;

async function productInUse(client, code) {
  if (!usageTables) {
    const { rows } = await client.query(
      `SELECT c.table_name FROM information_schema.columns c
         JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
        WHERE c.table_schema = 'public' AND c.column_name = 'product_code'`,
    );
    usageTables = rows.map((r) => r.table_name).filter((t) => !OWN_TABLES.has(t));
  }
  for (const t of usageTables) {
    const { rows } = await client.query(`SELECT 1 FROM public."${t.replace(/"/g, '')}" WHERE product_code::text = $1 LIMIT 1`, [code]);
    if (rows.length) return t;
  }
  return null;
}

async function removeProduct(client, code) {
  const usedIn = await productInUse(client, code);
  if (usedIn) throw new Error(`já usado (${usedIn})`);
  await removeProductRows(client, code);
}

async function removeProductRows(client, code) {
  await client.query('DELETE FROM public."productsBarCode" WHERE product_code = $1', [code]);
  await client.query('DELETE FROM public."productsPrices" WHERE product_code = $1', [code]);
  await client.query('DELETE FROM public."productsFiscalV2" WHERE product_code = $1', [code]);
  await client.query('DELETE FROM public."productsLmRef" WHERE product_code = $1', [code]);
  await client.query('DELETE FROM public.products WHERE product_code = $1', [code]);
}

export default {
  type: 'products',
  fileSlug: 'produtos',
  order: 4,
  title: 'Produtos',
  one: 'produto',
  many: 'produtos',
  screen: '/public/products/products.html',
  description: 'Dados gerais, grupo/subgrupo/família, fabricante, unidades Saída e Entrada NF-e com fator e EAN, custo, preço, NCM/Classificação Fiscal, fornecedor + código no fornecedor',
  updateHint: 'mesmo SKU ou EAN',
  sheet: { name: 'Produtos', columns, anyOf: ['description'] },
  extraSheets: [{ key: 'units', name: 'Unidades', columns: unitColumns, anyOf: ['unit'] }],
  help: [
    'Obrigatório: Descrição. SKU vazio = o sistema gera o código. Produto já cadastrado é achado pelo SKU (ou pelo EAN, se não tiver SKU).',
    'Grupo, Subgrupo, Família, Fabricante, Unidade e Tabela de Preço que não existirem são criados pelo nome.',
    'U.M Saída (vazio = UN) recebe o EAN. U.M Entrada NF-e + Fator Entrada = como o fornecedor fatura (ex.: CX e 12). Sem EAN, o sistema gera um código interno.',
    'Fiscal: informe a Classificação Fiscal pelo nome ou só o NCM (+ CEST); o sistema usa a Classificação cadastrada com esse NCM.',
    'Fornecedor (CNPJ ou nome já cadastrado) + Cód. no Fornecedor criam o vínculo usado na Nota de Entrada.',
    'Preço de Venda vai para a Tabela de Preço informada (vazio = 1ª tabela ativa). Markup e lucro são calculados pelo Custo.',
    'Aba Unidades (opcional): outras unidades/códigos de barras, uma linha por unidade, ligada ao produto pelo SKU ou EAN.',
  ],
  preview: [
    { key: 'name', label: 'Produto', w: 8 },
    { key: 'code', label: 'SKU', w: 4 },
    { key: 'group', label: 'Grupo / Subgrupo', w: 7 },
    { key: 'units', label: 'U.M Saída / Entrada', w: 5 },
    { key: 'ncm', label: 'NCM', w: 4 },
    { key: 'cost', label: 'Custo', w: 4, money: true },
    { key: 'price', label: 'Preço', w: 4, money: true },
  ],
  example: {
    main: [
      { product_code: '', description: 'ÁGUA SANITÁRIA 2L', ean: ean13('789100000001'), group: 'LIMPEZA', subgroup: 'ALVEJANTES', manufacturer: 'YPÊ', unit_out: 'UN', unit_in: 'CX', factor_in: 6, cost_price: '3,10', sale_price: '5,99', ncm: '2828.90.11', is_active: 'S' },
      { product_code: '', description: 'DETERGENTE NEUTRO 500ML', ean: ean13('789100000002'), group: 'LIMPEZA', subgroup: 'DETERGENTES', manufacturer: 'YPÊ', unit_out: 'UN', unit_in: 'CX', factor_in: 24, cost_price: '1,85', sale_price: '3,49', ncm: '3402.20.00', is_active: 'S' },
      { product_code: '', description: 'PAPEL TOALHA INTERFOLHA 1000 FL', ean: ean13('789100000003'), group: 'DESCARTÁVEIS', subgroup: 'PAPEL', unit_out: 'FD', cost_price: '38,70', sale_price: '59,90', ncm: '4818.20.00', is_active: 'S' },
      { product_code: '', description: 'LUVA NITRÍLICA AZUL M', group: 'EPI', subgroup: 'LUVAS', family: 'NITRÍLICA', manufacturer: '3M', unit_out: 'CX', cost_price: '24,30', sale_price: '39,90', ncm: '4015.19.00', is_promotional: 'S', is_active: 'S' },
    ],
    units: [
      { ean_product: ean13('789100000001'), unit: 'FD', factor: 12, is_out: 'N', is_in: 'N', weight_kg: '25' },
    ],
  },
  prepare,
  importRow,
  removers: {
    product: removeProduct,
    productFamily: (c, id) => removeIfUnused(c, 'public."productsFamilies"', 'product_family_id', id, [['public.products', 'product_family_id']]),
    productSubgroup: (c, id) => removeIfUnused(c, 'public."productsSubgroups"', 'product_subgroup_id', id, [['public.products', 'product_subgroup_id'], ['public."productsFamilies"', 'subgroup_id']]),
    productGroup: (c, id) => removeIfUnused(c, 'public."productsGroups"', 'product_group_id', id, [['public.products', 'product_group_id'], ['public."productsSubgroups"', 'group_id']]),
    manufacturer: (c, id) => removeIfUnused(c, 'public.manufacturers', 'manufacturer_id', id, [['public.products', 'manufacturer_id']]),
    unit: (c, id) => removeIfUnused(c, 'public.units', 'unit_id', id, [['public."productsBarCode"', 'unit_id']]),
    priceTable: (c, id) => removeIfUnused(c, 'public."prices"', 'price_id', id, [['public."productsPrices"', 'price_id']]),
  },
};
