// ╔══════════════════════════════════════════════════════════════════════╗
// ║ types/prices.js — Importar tabelas de preços (productsPrices)       ║
// ║ Uma linha por produto × tabela. Produto pelo SKU ou EAN (precisa    ║
// ║ estar cadastrado). Tabela pelo nome (criada se não existir).        ║
// ║ Grava pelo productsPrices.manager (respeita PRODUCT_PRICE_MODE).    ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../../config/db.js';
import { norm, text, upper, digits, num } from '../excelImport.engine.js';
import { safeRows } from './_common.js';
import { removeIfUnused } from './products.js';
import productsPricesManager from '../../../repositories/productsPrices/productsPrices.manager.js';

const columns = [
  { key: 'product_code', label: 'SKU', aliases: ['sku', 'codigo', 'cod', 'codigoproduto', 'codproduto'], example: '00004401', hint: 'ou EAN' },
  { key: 'ean', label: 'EAN', aliases: ['ean', 'gtin', 'codigodebarras', 'codbarras'] },
  { key: 'description', label: 'Descrição', aliases: ['descricao', 'produto', 'nome'], hint: 'só para conferência, não é gravada' },
  { key: 'price_table', label: 'Tabela de Preço', aliases: ['tabeladepreco', 'tabelapreco', 'tabela'], example: 'VAREJO', hint: 'vazio = 1ª tabela ativa' },
  { key: 'sale_price', label: 'Preço de Venda', aliases: ['precodevenda', 'precovenda', 'preco', 'venda', 'valor'], required: true, example: '5,99' },
  { key: 'markup_percent', label: 'Markup %', aliases: ['markup', 'markuppercent', 'margem'], hint: 'vazio = calculado pelo custo do produto' },
];

async function prepare({ main }) {
  const [products, barcodes, prices, current] = await Promise.all([
    safeRows('SELECT product_code, description, barcode, cost_price FROM public.products'),
    safeRows('SELECT product_code, barcode FROM public."productsBarCode" WHERE is_active IS TRUE'),
    safeRows('SELECT price_id AS id, name FROM public."prices" WHERE active IS NOT FALSE ORDER BY price_id'),
    safeRows('SELECT product_code, price_id, sale_price FROM public."productsPrices"'),
  ]);
  const byCode = new Map(products.map((p) => [String(p.product_code).toUpperCase(), p]));
  const codeByEan = new Map();
  for (const p of products) if (digits(p.barcode)) codeByEan.set(digits(p.barcode), p.product_code);
  for (const b of barcodes) if (digits(b.barcode)) codeByEan.set(digits(b.barcode), b.product_code);
  const priceByName = new Map(prices.map((p) => [norm(p.name), p]));
  const currentMap = new Map(current.map((c) => [`${String(c.product_code).toUpperCase()}|${c.price_id}`, c]));
  const seen = new Map();
  const newTables = new Set();

  const rows = main.rows.map((raw) => {
    const errors = [];
    const warnings = [];
    const code = upper(typeof raw.product_code === 'number' ? String(raw.product_code) : raw.product_code);
    const ean = digits(raw.ean);
    const product = (code && byCode.get(code)) || (ean && byCode.get(String(codeByEan.get(ean) || '').toUpperCase())) || null;
    if (!code && !ean) errors.push('Sem SKU/EAN');
    else if (!product) errors.push('Produto não cadastrado (importe Produtos antes)');

    const sale = num(raw.sale_price);
    if (sale === null || sale < 0) errors.push('Preço de Venda inválido');
    const tName = upper(raw.price_table);
    let table = tName ? priceByName.get(norm(tName)) : prices[0];
    if (!table) {
      const label = tName || 'PADRÃO';
      table = { id: null, name: label };
      if (!newTables.has(label)) warnings.push(`Tabela "${label}" será criada`);
      newTables.add(label);
    }
    const cost = Number(product?.cost_price || 0);
    let markup = num(raw.markup_percent);
    if (markup === null && cost > 0 && sale) markup = Number((((sale / cost) - 1) * 100).toFixed(2));
    if (product && sale !== null && cost > 0 && sale < cost) warnings.push('Preço abaixo do custo');

    let status = errors.length ? 'error' : 'new';
    let existingLabel = null;
    if (!errors.length) {
      const key = `${product.product_code}|${table.name}`;
      if (seen.has(key)) {
        status = 'error';
        errors.push(`Produto + tabela repetidos na planilha (linha ${seen.get(key)})`);
      } else {
        seen.set(key, raw.__line);
        const cur = table.id ? currentMap.get(`${String(product.product_code).toUpperCase()}|${table.id}`) : null;
        if (cur) {
          status = 'exists';
          existingLabel = `Hoje R$ ${Number(cur.sale_price || 0).toFixed(2).replace('.', ',')}`;
        }
      }
    }

    return {
      line: raw.__line,
      status,
      errors,
      warnings,
      existingId: product?.product_code || null,
      existingLabel,
      label: product?.description || text(raw.description),
      src: { code: product?.product_code, table, sale, cost, markup },
      display: {
        code: product?.product_code || code || ean,
        name: product?.description || upper(raw.description),
        table: table.name,
        price: sale ?? '',
        markup: markup ?? '',
      },
    };
  });
  return { rows, ctx: { priceByName, prices } };
}

async function importRow(r, { ctx, track }) {
  const s = r.src;
  if (!s.table.id) {
    const hit = ctx.priceByName.get(norm(s.table.name));
    if (hit?.id) s.table.id = hit.id;
    else {
      const { rows } = await pool.query('INSERT INTO public."prices" (name, active) VALUES ($1, TRUE) RETURNING price_id AS id', [s.table.name]);
      s.table.id = rows[0].id;
      ctx.priceByName.set(norm(s.table.name), { id: s.table.id, name: s.table.name });
      await track('priceTable', s.table.id, `Tabela ${s.table.name}`);
    }
  }
  const item = { price_id: s.table.id, sale_price: s.sale };
  if (s.markup !== null && s.markup !== undefined) item.markup_percent = s.markup;
  if (s.cost > 0 && s.sale > 0) item.gross_profit_pct = Number((((s.sale - s.cost) / s.sale) * 100).toFixed(2));
  const res = await productsPricesManager.upsertProductPrices(s.code, [item]);
  if (res && res.ok === false) throw new Error(res.error || 'Preço não gravado');
  if (r.status !== 'exists') await track('productPrice', `${s.code}|${s.table.id}`, `${s.code} ${s.table.name}`);
  return r.status === 'exists' ? 'updated' : 'created';
}

export default {
  type: 'prices',
  fileSlug: 'precos',
  order: 5,
  title: 'Tabelas de preços',
  one: 'preço',
  many: 'preços',
  screen: '/public/prices/prices.html',
  description: 'Preço de venda de cada produto em cada tabela (cria a tabela pelo nome)',
  updateHint: 'produto que já tem preço nessa tabela',
  sheet: { name: 'Precos', aliases: ['Preços', 'Tabela de Preços', 'Tabelas'], columns, anyOf: ['sale_price'] },
  help: [
    'Uma linha por produto em cada tabela. O produto precisa estar cadastrado (importe Produtos antes) e é achado pelo SKU ou EAN.',
    'Tabela de Preço pelo nome: se não existir, é criada. Vazio = 1ª tabela ativa.',
    'Markup vazio = calculado pelo custo do produto. Se o sistema estiver em "preço único", só a tabela 1 é aceita.',
  ],
  preview: [
    { key: 'code', label: 'SKU', w: 4 },
    { key: 'name', label: 'Produto', w: 10 },
    { key: 'table', label: 'Tabela', w: 5 },
    { key: 'price', label: 'Preço', w: 4, money: true },
    { key: 'markup', label: 'Markup %', w: 3, pct: true },
  ],
  example: {
    main: [
      { product_code: '00004401', description: 'ÁGUA SANITÁRIA 2L', price_table: 'VAREJO', sale_price: '5,99' },
      { product_code: '00004401', description: 'ÁGUA SANITÁRIA 2L', price_table: 'ATACADO', sale_price: '5,29' },
      { product_code: '00004402', description: 'DETERGENTE NEUTRO 500ML', price_table: 'VAREJO', sale_price: '3,49' },
      { product_code: '00004402', description: 'DETERGENTE NEUTRO 500ML', price_table: 'ATACADO', sale_price: '2,99' },
    ],
  },
  prepare,
  importRow,
  removers: {
    productPrice: (c, key) => {
      const [code, priceId] = String(key).split('|');
      return c.query('DELETE FROM public."productsPrices" WHERE product_code = $1 AND price_id = $2', [code, Number(priceId)]);
    },
    priceTable: (c, id) => removeIfUnused(c, 'public."prices"', 'price_id', id, [['public."productsPrices"', 'price_id']]),
  },
};
