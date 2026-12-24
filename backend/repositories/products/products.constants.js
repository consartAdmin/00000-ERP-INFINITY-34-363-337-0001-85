// ╔══════════════════════════════════════════════════════════════════════╗
// ║ products.constants.js — tabelas, limites e colunas de ordenação      ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { PRODUCTS_SCHEMA } from './products.catalog.js';

export const TABLE_STOCK = 'public."productsStock"';
export const TABLE_PRICES = 'public."productsPrices"';
export const TABLE_IMAGES = 'public."productsImages"';
export const TABLE_BARCODES = 'public."productsBarCode"';
export const TABLE_LOCATIONS = 'public."productsLocations"';
export const TABLE_LOTS = 'public."productsStockLots"';
export const TABLE_INBOUND_ITEMS = 'public."inboundInvoiceItems"';
export const TABLE_FISCAL_V2 = 'public."productsFiscalV2"';

export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 500;
const configuredRetailPriceId = Number(process.env.PRICE_TABLE_VAREJO_ID || 1);
export const VAREJO_PRICE_ID = Number.isInteger(configuredRetailPriceId) && configuredRetailPriceId > 0
    ? configuredRetailPriceId
    : 1;

export const SORT_COLUMNS = new Set(PRODUCTS_SCHEMA.selectColumns);

// Ordenações que não são coluna direta de products (chave -> SQL fixo).
export const SORT_EXPRESSIONS = Object.freeze({
    group: '(SELECT LOWER(g.name) FROM public."productsGroups" g WHERE g.product_group_id = p.product_group_id)',
    subgroup: '(SELECT LOWER(sg.name) FROM public."productsSubgroups" sg WHERE sg.product_subgroup_id = p.product_subgroup_id)',
    family: '(SELECT LOWER(fa.name) FROM public."productsFamilies" fa WHERE fa.product_family_id = p.product_family_id)',
    linked: '(p.product_group_id IS NULL)', // asc = com grupo primeiro
});
