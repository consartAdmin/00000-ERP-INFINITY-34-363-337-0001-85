// ╔════════════════════════════════════════════════════════════════════╗
// ║ customerStatusTypesController.js — Customer Status Types (ERP)    ║
// ║ Regras de negócio + HTTP handlers                                 ║
// ╚════════════════════════════════════════════════════════════════════╝

import * as customerStatusTypesApi from '../repositories/customerStatusTypes/customerStatusTypes.index.js';

const parseBoolOrNull = (v) => {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v === 'boolean') return v;
  if (v === 'true' || v === '1') return true;
  if (v === 'false' || v === '0') return false;
  return null;
};

const parseIntOrNull = (v) => {
  const n = Number(v);
  return Number.isInteger(n) ? n : null;
};

async function ensureTable(req, res, next) {
  try {
    const result = await customerStatusTypesApi.ensureTable();
    res.json(result);
  } catch (err) {
    next(err);
  }
}

async function create(req, res, next) {
  try {
    const payload = req.body || {};
    const row = await customerStatusTypesApi.create(payload);
    res.status(201).json(row);
  } catch (err) {
    next(err);
  }
}

async function updateById(req, res, next) {
  try {
    const { id } = req.params;
    const payload = req.body || {};
    const row = await customerStatusTypesApi.updateById(id, payload);
    if (!row) {
      return res.status(404).json({ error: 'Status type not found' });
    }
    res.json(row);
  } catch (err) {
    next(err);
  }
}

async function getById(req, res, next) {
  try {
    const { id } = req.params;
    const row = await customerStatusTypesApi.getById(id);
    if (!row) {
      return res.status(404).json({ error: 'Status type not found' });
    }
    res.json(row);
  } catch (err) {
    next(err);
  }
}

async function removeById(req, res, next) {
  try {
    const { id } = req.params;
    const hard = parseBoolOrNull(req.query.hard) === true;
    const result = await customerStatusTypesApi.removeById(id, { hard });
    if (!result.ok) {
      return res.status(404).json({ error: 'Status type not found' });
    }
    res.json(result);
  } catch (err) {
    // Em uso por clientes (FK em customerStatus) → 409, a tela sugere inativar
    if (err?.code === '23503') {
      return res.status(409).json({ error: 'Status em uso por clientes. Inative em vez de excluir.' });
    }
    next(err);
  }
}

async function list(req, res, next) {
  try {
    const { q, is_active, limit, offset, orderBy, order } = req.query;

    const filters = {
      q: q || undefined,
      is_active: parseBoolOrNull(is_active) ?? undefined,
      limit: parseIntOrNull(limit) ?? undefined,
      offset: parseIntOrNull(offset) ?? undefined,
      orderBy: orderBy || undefined,
      order: order || undefined,
    };

    const result = await customerStatusTypesApi.list(filters);
    res.json(result);
  } catch (err) {
    next(err);
  }
}

async function search(req, res, next) {
  try {
    const { q, is_active, limit, offset } = req.query;

    const filters = {
      q: q || undefined,
      is_active: parseBoolOrNull(is_active) ?? true,
      limit: parseIntOrNull(limit) ?? undefined,
      offset: parseIntOrNull(offset) ?? undefined,
    };

    const result = await customerStatusTypesApi.search(filters);
    res.json(result);
  } catch (err) {
    next(err);
  }
}

/* ──────────────────────────────────────────────────────────────
   exportList() — GET /api/customer-status-types/export
   ?format=pdf|xlsx&q=&is_active=  (mesmos filtros da tela)
────────────────────────────────────────────────────────────── */
const TYPE_COLUMNS = [
  { key: 'id', label: 'ID', w: 50, width: 8, align: 'center' },
  { key: 'name_pt', label: 'Nome', width: 34, bold: true },
  { key: 'internal_code', label: 'Código', width: 28, format: (v) => v || '—' },
  { key: 'color_hex', label: 'Cor', w: 80, width: 12, align: 'center', format: (v) => (v ? String(v).toUpperCase() : '—') },
  { key: 'sort_order', label: 'Ordem', w: 60, width: 10, align: 'center', format: (v) => String(v ?? 0) },
  {
    key: 'is_active', label: 'Status', w: 80, width: 12, align: 'center',
    format: (v) => (v !== false ? 'Ativo' : 'Inativo'),
    value: (row) => (row.is_active !== false ? 'Ativo' : 'Inativo'),
    color: (row) => (row.is_active !== false ? '#166534' : '#991b1b'),
  },
];

async function exportList(req, res, next) {
  try {
    const format = String(req.query.format || 'pdf').toLowerCase();
    if (!['pdf', 'xlsx'].includes(format)) return res.status(400).json({ error: 'format deve ser pdf ou xlsx.' });

    const q = String(req.query.q || '').trim();
    const isActive = parseBoolOrNull(req.query.is_active);

    const result = await customerStatusTypesApi.list({
      q: q || undefined,
      is_active: isActive ?? undefined,
      limit: 100000,
      offset: 0,
      orderBy: 'sort_order',
      order: 'asc',
    });
    const rows = Array.isArray(result?.rows) ? result.rows : [];
    const active = rows.filter((r) => r.is_active !== false).length;

    const info = [
      ['Busca', q || 'Todos'],
      ['Situação', isActive === true ? 'Apenas ativos' : isActive === false ? 'Apenas inativos' : 'Ativos e inativos'],
    ];
    const today = new Date().toISOString().slice(0, 10);
    const title = 'Relatório de Status de Clientes';
    const subtitle = 'Tipos de status usados para classificar os clientes';

    if (format === 'xlsx') {
      const { buildSimpleListWorkbook } = await import('../generationPdf/generationSimpleListExcel.js');
      const buffer = await buildSimpleListWorkbook({ title, subtitle, sheetName: 'Status', info, columns: TYPE_COLUMNS, rows });
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="status-clientes-${today}.xlsx"`);
      return res.send(Buffer.from(buffer));
    }

    const { generateSimpleListPdf } = await import('../generationPdf/generationSimpleListPdf.js');
    const pdf = await generateSimpleListPdf({
      title,
      subtitle,
      info,
      kpis: [
        { label: 'Status', value: String(rows.length), hint: 'Registros no relatório' },
        { label: 'Ativos', value: String(active), hint: 'Disponíveis no cadastro' },
        { label: 'Inativos', value: String(rows.length - active), hint: 'Fora de uso' },
      ],
      columns: TYPE_COLUMNS,
      rows,
      emptyText: 'Nenhum status encontrado com os filtros escolhidos.',
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="status-clientes-${today}.pdf"`);
    return res.send(pdf);
  } catch (err) {
    next(err);
  }
}

export default {
  exportList,
  ensureTable,
  create,
  updateById,
  getById,
  removeById,
  list,
  search,
};
