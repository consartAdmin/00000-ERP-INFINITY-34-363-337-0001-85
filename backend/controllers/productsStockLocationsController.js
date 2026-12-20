// ╔══════════════════════════════════════════════════════════════════════╗
// ║ productsStockLocationsController.js — Estoque por Localização        ║
// ║ API: /api/products-stock-locations (funcionalidade STOCK_BY_LOCATION)║
// ║  GET /status            → { on, feature, locations, installed }      ║
// ║  GET /                  → lista (q, store, corredor, kind, paginação)║
// ║  GET /filters           → locais e corredores com saldo              ║
// ║  GET /export?format=    → pdf | xlsx com os mesmos filtros           ║
// ║  GET /product/:code     → saldo do produto por local (ordem de saída)║
// ║  GET /product/:code/destinations → localizações do produto (destino) ║
// ║  GET /product/:code/at-location?barcode=LOC- → saldo naquele local   ║
// ║  GET /location/:barcode → endereço da etiqueta LOC-                  ║
// ║  POST /transfer         → transfere (um item ou em lote) + kardex    ║
// ║ Desligada → 403 STOCK_BY_LOCATION_DISABLED (exceto /status).         ║
// ╚══════════════════════════════════════════════════════════════════════╝

import jwt from 'jsonwebtoken';

import { prepareStockByLocation } from '../services/stockByLocationSetting.js';
import {
  getProductBalanceAtBarcode,
  listProductDestinations,
  resolveLocationBarcode,
  transferStockLocations,
} from '../repositories/productsStockLocations/productsStockLocationsTransfer.repository.js';
import {
  countMismatches,
  getProductStockLocations,
  listFilterOptions,
  listStockLocations,
} from '../repositories/productsStockLocations/productsStockLocationsQuery.repository.js';

function sendError(res, err, fallback) {
  console.error('[productsStockLocations]', err);
  return res.status(err?.statusCode || 500).json({ ok: false, code: err?.code, error: err?.message || fallback });
}

async function requireOn(res) {
  const status = await prepareStockByLocation();
  if (status.on) return status;
  res.status(403).json({
    ok: false,
    code: 'STOCK_BY_LOCATION_DISABLED',
    error: status.locations
      ? 'Saldo por localização desligado. Ligue a funcionalidade STOCK_BY_LOCATION em Funcionalidades.'
      : 'Localização de produtos (PRODUCT_LOCATIONS) está desligada.',
    status,
  });
  return null;
}

function filtersFrom(query = {}) {
  return {
    q: query.q || '',
    storeId: query.store ?? '',
    corredor: query.corredor || '',
    kind: query.kind || '',
    orderBy: query.orderBy || 'product',
    orderDir: query.orderDir || 'asc',
  };
}

export async function status(req, res) {
  try {
    return res.json({ ok: true, ...(await prepareStockByLocation()) });
  } catch (err) {
    return sendError(res, err, 'Erro ao ler a funcionalidade.');
  }
}

export async function list(req, res) {
  try {
    if (!(await requireOn(res))) return undefined;
    const filters = filtersFrom(req.query);
    const data = await listStockLocations({
      ...filters,
      limit: req.query.limit,
      offset: req.query.offset,
    });
    const mismatches = await countMismatches();
    return res.json({ ok: true, ...data, mismatches });
  } catch (err) {
    return sendError(res, err, 'Erro ao listar o saldo por localização.');
  }
}

export async function filters(req, res) {
  try {
    if (!(await requireOn(res))) return undefined;
    return res.json({ ok: true, ...(await listFilterOptions()) });
  } catch (err) {
    return sendError(res, err, 'Erro ao carregar os filtros.');
  }
}

export async function byProduct(req, res) {
  try {
    if (!(await requireOn(res))) return undefined;
    const data = await getProductStockLocations(req.params.code);
    if (!data) return res.status(404).json({ ok: false, error: 'Produto não encontrado.' });
    return res.json({ ok: true, ...data });
  } catch (err) {
    return sendError(res, err, 'Erro ao carregar o saldo do produto.');
  }
}

const fmtQty = (v) => Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 });
const fmtDate = (v) => {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('pt-BR', { timeZone: 'UTC' });
};
const KIND_LABEL = { primary: 'Principal', other: 'Outro local', none: 'Sem local' };

const EXPORT_COLUMNS = [
  { key: 'product_code', label: 'Código', w: 60, width: 12, align: 'center' },
  { key: 'product_description', label: 'Produto', width: 40, bold: true },
  { key: 'grade_name', label: 'Grade', w: 50, width: 10, align: 'center', format: (v) => v || '—', value: (r) => r.grade_name || '—' },
  { key: 'lot_code', label: 'Lote', w: 70, width: 14, align: 'center', format: (v) => v || '—', value: (r) => r.lot_code || '—' },
  { key: 'expires_at', label: 'Validade', w: 60, width: 12, align: 'center', format: (v) => fmtDate(v), value: (r) => fmtDate(r.expires_at) },
  { key: 'location_label', label: 'Localização', width: 45 },
  { key: 'location_kind', label: 'Tipo', w: 60, width: 12, align: 'center', format: (v) => KIND_LABEL[v] || '', value: (r) => KIND_LABEL[r.location_kind] || '' },
  { key: 'qty_on_hand', label: 'Quantidade', w: 60, width: 12, align: 'right', format: (v) => fmtQty(v), value: (r) => Number(r.qty_on_hand || 0) },
];

export async function exportList(req, res) {
  try {
    if (!(await requireOn(res))) return undefined;
    const format = String(req.query.format || 'pdf').toLowerCase();
    if (!['pdf', 'xlsx'].includes(format)) {
      return res.status(400).json({ ok: false, error: 'format deve ser pdf ou xlsx.' });
    }
    const f = filtersFrom(req.query);
    const data = await listStockLocations({ ...f, all: true });
    const info = [
      ['Busca', f.q || 'Todos'],
      ['Local', f.storeId === 'none' ? 'Sem local' : (req.query.storeName || 'Todos')],
      ['Corredor', f.corredor || 'Todos'],
      ['Tipo', KIND_LABEL[f.kind] || 'Todos'],
    ];
    const today = new Date().toISOString().slice(0, 10);
    const title = 'Estoque por Localização';
    const subtitle = 'Saldo de cada produto/lote em cada local';

    if (format === 'xlsx') {
      const { buildSimpleListWorkbook } = await import('../generationPdf/generationSimpleListExcel.js');
      const buffer = await buildSimpleListWorkbook({
        title, subtitle, sheetName: 'Estoque por Localização', info, columns: EXPORT_COLUMNS, rows: data.rows,
      });
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="estoque-por-localizacao-${today}.xlsx"`);
      return res.send(Buffer.from(buffer));
    }

    const { generateSimpleListPdf } = await import('../generationPdf/generationSimpleListPdf.js');
    const pdf = await generateSimpleListPdf({
      title,
      subtitle,
      info,
      layout: 'landscape',
      kpis: [
        { label: 'Produtos', value: String(data.totals.products), hint: 'Com saldo nos filtros' },
        { label: 'Locais com saldo', value: String(data.totals.locations), hint: 'Localizações cadastradas' },
        { label: 'Sem local', value: String(data.totals.withoutLocation), hint: 'Saldos sem localização' },
        { label: 'Quantidade', value: fmtQty(data.totals.qty), hint: 'Soma dos saldos' },
      ],
      columns: EXPORT_COLUMNS,
      rows: data.rows,
      emptyText: 'Nenhum saldo encontrado com os filtros escolhidos.',
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="estoque-por-localizacao-${today}.pdf"`);
    return res.send(pdf);
  } catch (err) {
    return sendError(res, err, 'Erro ao exportar o saldo por localização.');
  }
}

/* ───────────── Fase 2: transferência entre localizações ───────────── */

/** Usuário do token (Bearer) — não há middleware global de auth. */
function userFromRequest(req) {
  const auth = String(req.headers?.authorization || '');
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (token && process.env.JWT_SECRET) {
    try {
      const p = jwt.verify(token, process.env.JWT_SECRET);
      return { id: p?.id ?? null, name: p?.name || null };
    } catch { /* token inválido/expirado: segue sem usuário */ }
  }
  return { id: null, name: String(req.body?.user_name || '').trim() || null };
}

export async function destinations(req, res) {
  try {
    if (!(await requireOn(res))) return undefined;
    return res.json({ ok: true, rows: await listProductDestinations(req.params.code) });
  } catch (err) {
    return sendError(res, err, 'Erro ao carregar as localizações do produto.');
  }
}

export async function atLocation(req, res) {
  try {
    if (!(await requireOn(res))) return undefined;
    const barcode = String(req.query.barcode || '').trim();
    if (!barcode) return res.status(400).json({ ok: false, error: 'Informe a etiqueta da localização.' });
    return res.json({ ok: true, ...(await getProductBalanceAtBarcode(req.params.code, barcode)) });
  } catch (err) {
    return sendError(res, err, 'Erro ao ler o saldo no local.');
  }
}

export async function locationByBarcode(req, res) {
  try {
    if (!(await requireOn(res))) return undefined;
    const loc = await resolveLocationBarcode(req.params.barcode);
    if (!loc) return res.status(404).json({ ok: false, code: 'LOCATION_NOT_FOUND', error: 'Etiqueta de localização não encontrada.' });
    const label = [loc.local, loc.corredor && `Corredor ${loc.corredor}`, loc.prateleira && `Prat. ${loc.prateleira}`,
      loc.bandeja && `Band. ${loc.bandeja}`, loc.box && `Box ${loc.box}`].filter(Boolean).join(' / ');
    return res.json({ ok: true, location: { ...loc, label } });
  } catch (err) {
    return sendError(res, err, 'Erro ao ler a etiqueta.');
  }
}

export async function transfer(req, res) {
  try {
    if (!(await requireOn(res))) return undefined;
    const body = req.body || {};
    const user = userFromRequest(req);
    const result = await transferStockLocations({
      items: Array.isArray(body.items) ? body.items : [],
      to: body.to || {},
      reason: body.reason || '',
      userName: user.name,
      userId: user.id,
      origin: ['web', 'coletor', 'app'].includes(body.origin) ? body.origin : 'web',
    });
    return res.json(result);
  } catch (err) {
    return sendError(res, err, 'Erro ao transferir.');
  }
}
