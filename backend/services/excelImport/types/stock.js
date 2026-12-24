// ╔══════════════════════════════════════════════════════════════════════╗
// ║ types/stock.js — Estoque inicial (implantação)                      ║
// ║ A planilha vira UM Inventário em aberto (rascunho) com os itens     ║
// ║ contados. O estoque só muda quando o Inventário é finalizado na     ║
// ║ tela Inventário (confere antes). Lote informado e inexistente é     ║
// ║ criado zerado (o Inventário dá a quantidade ao finalizar).          ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../../config/db.js';
import { norm, text, upper, digits, num, dateISO } from '../excelImport.engine.js';
import { safeRows } from './_common.js';
import { create as createInventory } from '../../../repositories/inventory/inventoryCreate.repository.js';
import { addItem } from '../../../repositories/inventory/inventoryItemsAdd.repository.js';

const columns = [
  { key: 'product_code', label: 'SKU', aliases: ['sku', 'codigo', 'cod', 'codigoproduto', 'codproduto', 'referencia'], example: '00004401', hint: 'ou EAN' },
  { key: 'ean', label: 'EAN', aliases: ['ean', 'gtin', 'codigodebarras', 'codbarras'] },
  { key: 'description', label: 'Descrição', aliases: ['descricao', 'produto', 'nome'], hint: 'só para conferência, não é gravada' },
  { key: 'qty', label: 'Quantidade', aliases: ['quantidade', 'qtd', 'qtde', 'estoque', 'saldo', 'contagem', 'quantidadecontada'], required: true, example: '120' },
  { key: 'unit', label: 'Unidade', aliases: ['unidade', 'um', 'und', 'un', 'unidademedida'], hint: 'vazio = unidade de Saída do produto', example: 'UN' },
  { key: 'lot', label: 'Lote', aliases: ['lote', 'numerolote', 'nlote'] },
  { key: 'expires_at', label: 'Validade', aliases: ['validade', 'vencimento', 'datavalidade', 'vencimentolote'], hint: 'dd/mm/aaaa (só com Lote)' },
  { key: 'location', label: 'Localização', aliases: ['localizacao', 'local', 'endereco', 'prateleira', 'posicao'], hint: 'texto da localização cadastrada no produto' },
  { key: 'notes', label: 'Observações', aliases: ['observacoes', 'observacao', 'obs'] },
];

async function prepare({ main }) {
  const [products, barcodes, lots, locations] = await Promise.all([
    safeRows('SELECT product_code, description, barcode, product_stock_id FROM public.products'),
    safeRows(`SELECT product_code, barcode, unit, COALESCE(standard, FALSE) AS standard
                FROM public."productsBarCode" WHERE is_active IS NOT FALSE`),
    safeRows(`SELECT lot_id, product_stock_id, UPPER(TRIM(lot_code)) AS lot_code, expires_at::date::text AS expires_at
                FROM public."productsStockLots" WHERE deleted_at IS NULL`),
    safeRows(`SELECT id, product_code, CONCAT_WS(' ', corredor, prateleira, bandeja, box, observacao) AS label, observacao
                FROM public."productsLocations" WHERE is_active IS NOT FALSE`),
  ]);
  // Inventário exige localização: produto sem nenhuma ganha "ESTOQUE" (ou a da planilha)
  const locsOf = new Map();
  for (const l of locations) {
    const k = String(l.product_code).toUpperCase();
    if (!locsOf.has(k)) locsOf.set(k, []);
    locsOf.get(k).push(l);
  }
  const newLocs = new Set();
  const byCode = new Map(products.map((p) => [String(p.product_code).toUpperCase(), p]));
  const codeByEan = new Map();
  for (const p of products) if (digits(p.barcode)) codeByEan.set(digits(p.barcode), p.product_code);
  const unitsOf = new Map();
  for (const b of barcodes) {
    if (digits(b.barcode)) codeByEan.set(digits(b.barcode), b.product_code);
    const k = String(b.product_code).toUpperCase();
    if (!unitsOf.has(k)) unitsOf.set(k, { units: new Set(), standard: null });
    const u = unitsOf.get(k);
    if (b.unit) u.units.add(upper(b.unit));
    if (b.standard && b.unit) u.standard = upper(b.unit);
  }
  const lotByKey = new Map(lots.map((l) => [`${l.product_stock_id}|${l.lot_code}`, l]));
  const seen = new Map();
  const newLots = new Set();

  const rows = main.rows.map((raw) => {
    const errors = [];
    const warnings = [];
    const code = upper(typeof raw.product_code === 'number' ? String(raw.product_code) : raw.product_code);
    const ean = digits(raw.ean);
    const product = (code && byCode.get(code)) || (ean && byCode.get(String(codeByEan.get(ean) || '').toUpperCase())) || null;
    if (!code && !ean) errors.push('Sem SKU/EAN');
    else if (!product) errors.push('Produto não cadastrado (importe Produtos antes)');

    const qty = num(raw.qty);
    if (qty === null) errors.push('Sem Quantidade');
    else if (qty < 0) errors.push('Quantidade negativa');
    else if (qty === 0) warnings.push('Quantidade zero: o produto fica zerado ao finalizar');

    const u = product ? unitsOf.get(String(product.product_code).toUpperCase()) : null;
    let unit = upper(raw.unit);
    if (product) {
      if (unit && u && !u.units.has(unit)) errors.push(`Unidade "${unit}" não cadastrada no produto (${[...u.units].join(', ') || 'sem unidades'})`);
      if (!unit) unit = u?.standard || (u?.units.size === 1 ? [...u.units][0] : '');
    }

    const lot = upper(raw.lot).slice(0, 60);
    const exp = dateISO(raw.expires_at);
    if (exp === undefined) errors.push('Validade inválida');
    if (exp && !lot) warnings.push('Validade sem Lote: ignorada');
    let lotRef = null;
    if (lot && product) {
      const hit = product.product_stock_id ? lotByKey.get(`${product.product_stock_id}|${lot}`) : null;
      if (hit) {
        lotRef = { id: hit.lot_id, code: lot };
        if (exp && hit.expires_at && hit.expires_at !== exp) warnings.push(`Lote ${lot} já existe com outra validade (fica a cadastrada)`);
      } else {
        lotRef = { id: null, code: lot, expires_at: exp || null };
        const k = `${product.product_code}|${lot}`;
        if (!newLots.has(k)) warnings.push(`Lote ${lot} será criado`);
        newLots.add(k);
      }
    }

    let locRef = null;
    if (product && !errors.length) {
      const list = locsOf.get(String(product.product_code).toUpperCase()) || [];
      const want = upper(raw.location).slice(0, 120);
      if (want) {
        const hit = list.find((l) => norm(l.label) === norm(want) || norm(l.observacao) === norm(want))
          || list.find((l) => norm(l.label).includes(norm(want)));
        if (hit) locRef = { id: hit.id };
        else locRef = { id: null, text: want };
      } else if (!list.length) {
        locRef = { id: null, text: 'ESTOQUE' };
      }
      if (locRef && !locRef.id) {
        const k = `${product.product_code}|${locRef.text}`;
        if (!newLocs.has(k)) warnings.push(`Localização "${locRef.text}" será criada no produto`);
        newLocs.add(k);
      }
    }

    let status = errors.length ? 'error' : 'new';
    if (status === 'new') {
      const key = `${product.product_code}|${unit}|${lot}|${norm(raw.location)}`;
      if (seen.has(key)) warnings.push(`Mesmo produto/unidade/lote da linha ${seen.get(key)}: as quantidades somam`);
      else seen.set(key, raw.__line);
    }

    return {
      line: raw.__line,
      status,
      errors,
      warnings,
      label: product?.description || text(raw.description),
      src: {
        code: product?.product_code, qty, unit, lot: lotRef, loc: locRef, notes: text(raw.notes),
      },
      display: {
        code: product?.product_code || code || ean,
        name: product?.description || upper(raw.description),
        qty: qty ?? '',
        unit,
        lot: [lot, exp ? exp.split('-').reverse().join('/') : ''].filter(Boolean).join(' · '),
        location: locRef?.text || upper(raw.location) || (product ? '(cadastrada)' : ''),
      },
    };
  });

  const ok = rows.filter((r) => r.status !== 'error');
  const extraSummary = [
    { text: `Gera 1 Inventário em aberto com ${ok.length} ite${ok.length === 1 ? 'm' : 'ns'}`, tone: 'primary' },
  ];
  if (newLots.size) extraSummary.push({ text: `Cria ${newLots.size} lote${newLots.size === 1 ? '' : 's'}`, tone: 'warning' });
  if (newLocs.size) extraSummary.push({ text: `Cria ${newLocs.size} localizaç${newLocs.size === 1 ? 'ão' : 'ões'}`, tone: 'warning' });
  return { rows, ctx: {}, extraSummary };
}

async function ensureStockId(client, code) {
  const { rows } = await client.query('SELECT product_stock_id FROM public.products WHERE product_code = $1', [code]);
  if (rows[0]?.product_stock_id) return rows[0].product_stock_id;
  const ins = await client.query('INSERT INTO public."productsStock"(stock_qty) VALUES (0) RETURNING product_stock_id');
  const id = ins.rows[0].product_stock_id;
  await client.query(
    'UPDATE public.products SET product_stock_id = $1, updated_at = NOW() WHERE product_code = $2 AND product_stock_id IS NULL',
    [id, code],
  );
  return id;
}

/** Cria os lotes que faltam e depois o Inventário (rastreado por último: desfaz primeiro). */
async function beforeRun(rows, { ctx, track, user, batchId, fileName }) {
  if (!rows.some((r) => r.status !== 'error')) return;
  const created = new Map();
  for (const r of rows) {
    const lot = r.src.lot;
    if (r.status === 'error' || !lot || lot.id) continue;
    const key = `${r.src.code}|${lot.code}`;
    if (created.has(key)) { lot.id = created.get(key); continue; }
    const stockId = await ensureStockId(pool, r.src.code);
    const hit = await pool.query(
      `SELECT lot_id FROM public."productsStockLots"
        WHERE product_stock_id = $1 AND UPPER(TRIM(lot_code)) = $2 AND deleted_at IS NULL LIMIT 1`,
      [stockId, lot.code],
    );
    if (hit.rows[0]) lot.id = hit.rows[0].lot_id;
    else {
      const ins = await pool.query(
        `INSERT INTO public."productsStockLots" (product_stock_id, lot_code, expires_at, qty_on_hand, qty_reserved, is_active)
         VALUES ($1, $2, $3, 0, 0, TRUE) RETURNING lot_id`,
        [stockId, lot.code, lot.expires_at],
      );
      lot.id = ins.rows[0].lot_id;
      await track('lot', lot.id, `Lote ${lot.code} (${r.src.code})`);
    }
    created.set(key, lot.id);
  }

  const locCreated = new Map();
  for (const r of rows) {
    const loc = r.src.loc;
    if (r.status === 'error' || !loc || loc.id) continue;
    const key = `${r.src.code}|${loc.text}`;
    if (!locCreated.has(key)) {
      const ins = await pool.query(
        `INSERT INTO public."productsLocations" (product_code, observacao, is_active, created_at, updated_at)
         VALUES ($1, $2, TRUE, NOW(), NOW()) RETURNING id`,
        [r.src.code, loc.text],
      );
      locCreated.set(key, ins.rows[0].id);
      await track('location', ins.rows[0].id, `Localização ${loc.text} (${r.src.code})`);
    }
    loc.id = locCreated.get(key);
  }

  const today = new Date().toISOString().slice(0, 10);
  const inv = await createInventory({
    code: `IMPLANTAÇÃO ${today.split('-').reverse().join('/')} · LOTE ${batchId}`,
    description: 'ESTOQUE INICIAL (IMPORTADO DO EXCEL)',
    type: 'GENERAL',
    status: 'OPEN',
    reference_date: today,
    notes: `Estoque inicial importado de ${fileName || 'planilha'} (implantação). Confira e finalize para lançar no estoque.`,
    created_by: user?.id ?? null,
  });
  ctx.inventoryId = inv.inventory_id ?? inv.id;
  ctx.inventoryCode = inv.code;
  await track('inventory', ctx.inventoryId, inv.code);
}

async function importRow(r, { ctx, user }) {
  const s = r.src;
  await addItem(ctx.inventoryId, {
    product_code: s.code,
    counted_qty: s.qty,
    unit: s.unit || undefined,
    lot_id: s.lot?.id || undefined,
    product_location_id: s.loc?.id || undefined,
    notes: s.notes || 'Estoque inicial (implantação)',
  }, { id: user?.id ?? null, name: user?.name ?? null });
  return 'created';
}

async function afterRun(_rows, { ctx }) {
  if (!ctx.inventoryId) return null;
  return {
    inventory_id: ctx.inventoryId,
    note: `Inventário "${ctx.inventoryCode}" criado em aberto. O estoque só muda quando você conferir e finalizar na tela Inventário.`,
  };
}

// Dentro da transação do desfazer: tabela que não existe abortaria tudo
async function hasTable(client, name) {
  const { rows } = await client.query('SELECT to_regclass($1) AS t', [`public."${name}"`]);
  return Boolean(rows[0]?.t);
}

async function removeInventory(client, id) {
  const { rows } = await client.query('SELECT status FROM public.inventories WHERE inventory_id = $1', [Number(id)]);
  if (!rows[0]) return;
  if (['FINALIZED', 'FINALIZADO'].includes(String(rows[0].status || '').toUpperCase())) {
    throw new Error('inventário já finalizado');
  }
  await client.query('DELETE FROM public."inventoryItems" WHERE inventory_id = $1', [Number(id)]);
  if (await hasTable(client, 'inventoryLogs')) {
    await client.query('DELETE FROM public."inventoryLogs" WHERE inventory_id = $1', [Number(id)]);
  }
  await client.query('DELETE FROM public.inventories WHERE inventory_id = $1', [Number(id)]);
}

async function removeLocation(client, id) {
  for (const [t, c] of [['inventoryItems', 'product_location_id'], ['productsStockLocations', 'product_location_id']]) {
    if (!(await hasTable(client, t))) continue;
    const used = await client.query(`SELECT 1 FROM public."${t}" WHERE ${c} = $1 LIMIT 1`, [Number(id)]);
    if (used.rows.length) throw new Error(`localização usada (${t})`);
  }
  await client.query('DELETE FROM public."productsLocations" WHERE id = $1', [Number(id)]);
}

async function removeLot(client, id) {
  const { rows } = await client.query('SELECT qty_on_hand FROM public."productsStockLots" WHERE lot_id = $1', [Number(id)]);
  if (!rows[0]) return;
  if (Number(rows[0].qty_on_hand || 0) !== 0) throw new Error('lote com saldo');
  const used = await client.query('SELECT 1 FROM public."inventoryItems" WHERE lot_id = $1 LIMIT 1', [Number(id)]);
  if (used.rows.length) throw new Error('lote usado em inventário');
  await client.query('DELETE FROM public."productsStockLots" WHERE lot_id = $1', [Number(id)]);
}

export default {
  type: 'stock',
  fileSlug: 'estoque-inicial',
  order: 7,
  phase: 2,
  title: 'Estoque inicial',
  one: 'item',
  many: 'itens',
  screen: '/public/inventory/inventory.html',
  description: 'Quantidade de cada produto (unidade, lote, validade, localização): vira um Inventário em aberto para conferir e finalizar',
  updateHint: '',
  noUpdate: true,
  sheet: { name: 'Estoque', aliases: ['Estoque Inicial', 'Saldo', 'Inventario', 'Inventário'], columns, anyOf: ['qty'] },
  help: [
    'Uma linha por produto (ou por produto + lote). O produto precisa estar cadastrado (importe Produtos antes) e é achado pelo SKU ou EAN.',
    'A importação cria UM Inventário em aberto com todos os itens. O estoque só muda quando você confere e finaliza na tela Inventário.',
    'Unidade vazia = unidade de Saída do produto. CX com fator 12 e Quantidade 10 = 120 unidades ao finalizar.',
    'Lote que não existe é criado (zerado) com a Validade informada. Linhas repetidas (mesmo produto, unidade, lote e localização) somam.',
    'Localização: texto da localização do produto. Se o produto não tiver nenhuma (ou a informada não existir), ela é criada (vazio = "ESTOQUE").',
    'Desfazer apaga o Inventário enquanto ele não for finalizado.',
  ],
  preview: [
    { key: 'code', label: 'SKU', w: 4 },
    { key: 'name', label: 'Produto', w: 9 },
    { key: 'qty', label: 'Qtd.', w: 3 },
    { key: 'unit', label: 'Unid.', w: 3 },
    { key: 'lot', label: 'Lote · Validade', w: 6 },
    { key: 'location', label: 'Localização', w: 5 },
  ],
  example: {
    main: [
      { product_code: '00004401', description: 'ÁGUA SANITÁRIA 2L', qty: 120, unit: 'UN' },
      { product_code: '00004401', description: 'ÁGUA SANITÁRIA 2L', qty: 10, unit: 'CX' },
      { product_code: '00004402', description: 'DETERGENTE NEUTRO 500ML', qty: 48, unit: 'UN', lot: 'L2611A', expires_at: '30/11/2027' },
    ],
  },
  prepare,
  beforeRun,
  importRow,
  afterRun,
  removers: { inventory: removeInventory, lot: removeLot, location: removeLocation },
};
