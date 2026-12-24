// ╔══════════════════════════════════════════════════════════════════════╗
// ║ services/excelImport/excelImport.registry.js                        ║
// ║ Cadastros que podem ser importados do Excel na implantação.         ║
// ║ Clientes tem fluxo próprio (/api/customers/import, empresa BH3 x    ║
// ║ Consart) e aparece só como atalho na tela Implantação.              ║
// ╚══════════════════════════════════════════════════════════════════════╝

import suppliers from './types/suppliers.js';
import manufacturers from './types/manufacturers.js';
import products from './types/products.js';
import prices from './types/prices.js';
import transporters from './types/transporters.js';
import stock from './types/stock.js';
import receivables from './types/receivables.js';
import payables from './types/payables.js';

const TYPES = [suppliers, manufacturers, products, prices, transporters, stock, receivables, payables];
const BY_TYPE = new Map(TYPES.map((t) => [t.type, t]));

/** Atalhos da tela Implantação para importações com tela própria. */
export const EXTERNAL_IMPORTS = Object.freeze([
  {
    type: 'customers',
    order: 1,
    title: 'Clientes',
    description: 'Clientes, endereço, IE, vendedor e segmento pelo nome',
    screen: '/public/customersList/customersList.html',
    template: '/api/customers/import/template',
    example: '/api/customers/import/example',
    phase: 1,
  },
]);

export function getImportType(type, { allowLegacy = false } = {}) {
  const def = BY_TYPE.get(String(type || '').trim());
  if (def) return def;
  if (allowLegacy) return null;
  const e = new Error(`Importação "${type}" não existe.`);
  e.status = 404;
  throw e;
}

export function listImportTypes() {
  const own = TYPES.map((t) => ({
    type: t.type,
    order: t.order,
    title: t.title,
    one: t.one,
    many: t.many,
    description: t.description,
    screen: t.screen,
    template: `/api/excel-import/${t.type}/template`,
    example: `/api/excel-import/${t.type}/example`,
    update_hint: t.updateHint,
    preview: t.preview,
    sheets: [t.sheet.name, ...(t.extraSheets || []).map((s) => s.name)],
    phase: t.phase || 1,
    no_update: t.noUpdate === true,
    link: t.resultLink || null,
  }));
  return [...EXTERNAL_IMPORTS, ...own].sort((a, b) => a.order - b.order);
}
