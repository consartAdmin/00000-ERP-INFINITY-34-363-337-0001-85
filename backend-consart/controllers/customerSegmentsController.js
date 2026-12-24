// ╔══════════════════════════════════════════════════════════════════════╗
// ║ customerSegmentsController.js — Controller de Segmentos de Cliente   ║
// ║ CONSART ERP | ESM                                                    ║
// ║ ✅ segment_code gerado automaticamente pelo service                  ║
// ╚══════════════════════════════════════════════════════════════════════╝

import {
  ensureTable,
  list,
  getById,
  create,
  update,
  remove
} from '../repositories/customerSegments/customerSegments.index.js';

// ======================================================================
// Bootstrap
// ======================================================================
export async function initCustomerSegmentsController() {
  try {
    await ensureTable();
    console.log('✅ customerSegmentsController: tabela customerSegments garantida.');
  } catch (err) {
    console.error('❌ initCustomerSegmentsController() failed:', err);
  }
}

// ======================================================================
// Helpers
// ======================================================================
function parsePagination(query = {}) {
  // A tela carrega a lista inteira (busca/ordem/paginação no navegador)
  const limit = Math.min(
    1000,
    Math.max(1, Number.isFinite(Number(query.limit)) ? Number(query.limit) : 20)
  );

  const offset = Math.max(
    0,
    Number.isFinite(Number(query.offset)) ? Number(query.offset) : 0
  );

  return { limit, offset };
}

function sendError(res, status, message, extra = {}) {
  return res.status(status).json({
    ok: false,
    error: message,
    ...extra
  });
}

// ======================================================================
// Handlers
// ======================================================================

export async function listCustomerSegments(req, res) {
  try {
    const { q = '', active } = req.query || {};
    const { limit, offset } = parsePagination(req.query);

    const result = await list({ q, active, limit, offset });

    return res.json({
      ok: true,
      data: result.rows,
      pagination: {
        total: result.total,
        limit: result.limit,
        offset: result.offset
      }
    });
  } catch (err) {
    console.error('❌ listCustomerSegments error:', err);
    return sendError(res, 500, 'Falha ao listar segmentos de cliente.');
  }
}

export async function getCustomerSegmentById(req, res) {
  try {
    const id = Number(req.params.id);

    if (!Number.isFinite(id) || id <= 0) {
      return sendError(res, 400, 'ID inválido para segmento de cliente.');
    }

    const row = await getById(id);

    if (!row) {
      return sendError(res, 404, 'Segmento de cliente não encontrado.');
    }

    return res.json({
      ok: true,
      data: row
    });
  } catch (err) {
    console.error('❌ getCustomerSegmentById error:', err);
    return sendError(res, 500, 'Falha ao buscar segmento de cliente.');
  }
}

export async function createCustomerSegment(req, res) {
  try {
    const { segment_name, description, is_active } = req.body || {};

    if (!segment_name) {
      return sendError(res, 400, 'segment_name é obrigatório.');
    }

    const created = await create({
      segment_name,
      description,
      is_active
    });

    return res.status(201).json({
      ok: true,
      message: 'Segmento de cliente criado com sucesso.',
      data: created
    });
  } catch (err) {
    console.error('❌ createCustomerSegment error:', err);

    if (err.code === '23505') {
      return sendError(res, 409, 'Já existe um segmento com este código.');
    }

    return sendError(res, 500, 'Falha ao criar segmento de cliente.', {
      detail: err?.message
    });
  }
}

export async function updateCustomerSegment(req, res) {
  try {
    const id = Number(req.params.id);

    if (!Number.isFinite(id) || id <= 0) {
      return sendError(res, 400, 'ID inválido para segmento de cliente.');
    }

    const { segment_name, description, is_active } = req.body || {};

    const updated = await update(id, {
      segment_name,
      description,
      is_active
    });

    if (!updated) {
      return sendError(res, 404, 'Segmento de cliente não encontrado para atualização.');
    }

    return res.json({
      ok: true,
      message: 'Segmento de cliente atualizado com sucesso.',
      data: updated
    });
  } catch (err) {
    console.error('❌ updateCustomerSegment error:', err);

    if (err.code === '23505') {
      return sendError(res, 409, 'Já existe um segmento com este código.');
    }

    return sendError(res, 500, 'Falha ao atualizar segmento de cliente.', {
      detail: err?.message
    });
  }
}

export async function removeCustomerSegment(req, res) {
  try {
    const id = Number(req.params.id);

    if (!Number.isFinite(id) || id <= 0) {
      return sendError(res, 400, 'ID inválido para segmento de cliente.');
    }

    const hard = String(req.query.hard || '').toLowerCase() === 'true';

    const info = await remove(id, { hard });

    return res.json({
      ok: true,
      message: hard
        ? 'Segmento de cliente removido definitivamente.'
        : 'Segmento de cliente desativado (soft delete).',
      meta: info
    });
  } catch (err) {
    // Em uso por clientes/subsegmentos → 409, a tela sugere inativar
    if (err?.code === 'SEGMENT_IN_USE' || err?.code === '23503') {
      return sendError(res, 409, err?.code === 'SEGMENT_IN_USE'
        ? err.message
        : 'Segmento em uso. Inative em vez de excluir.');
    }
    console.error('❌ removeCustomerSegment error:', err);
    return sendError(res, 500, 'Falha ao remover segmento de cliente.', {
      detail: err?.message
    });
  }
}

/* ──────────────────────────────────────────────────────────────
   exportCustomerSegments() — GET /api/customer-segments/export
   ?format=pdf|xlsx&q=&active=  (mesmos filtros da tela)
────────────────────────────────────────────────────────────── */
const SEGMENT_COLUMNS = [
  { key: 'segment_code', label: 'Código', w: 90, width: 14, align: 'center', format: (v) => v || '—' },
  { key: 'segment_name', label: 'Nome', width: 34, bold: true },
  { key: 'description', label: 'Descrição', width: 44, format: (v) => v || '—' },
  {
    key: 'is_active', label: 'Status', w: 80, width: 12, align: 'center',
    format: (v) => (v !== false ? 'Ativo' : 'Inativo'),
    value: (row) => (row.is_active !== false ? 'Ativo' : 'Inativo'),
    color: (row) => (row.is_active !== false ? '#166534' : '#991b1b'),
  },
];

export async function exportCustomerSegments(req, res) {
  try {
    const format = String(req.query.format || 'pdf').toLowerCase();
    if (!['pdf', 'xlsx'].includes(format)) return sendError(res, 400, 'format deve ser pdf ou xlsx.');

    const q = String(req.query.q || '').trim();
    const activeRaw = String(req.query.active ?? '').toLowerCase();
    const isActive = activeRaw === 'true' ? true : activeRaw === 'false' ? false : null;

    const result = await list({ q, active: isActive === null ? undefined : isActive, limit: 100000, offset: 0 });
    const rows = Array.isArray(result?.rows) ? result.rows : [];
    const active = rows.filter((r) => r.is_active !== false).length;

    const info = [
      ['Busca', q || 'Todos'],
      ['Situação', isActive === true ? 'Apenas ativos' : isActive === false ? 'Apenas inativos' : 'Ativos e inativos'],
    ];
    const today = new Date().toISOString().slice(0, 10);
    const title = 'Relatório de Segmentos de Cliente';
    const subtitle = 'Segmentos usados para classificar os clientes';

    if (format === 'xlsx') {
      const { buildSimpleListWorkbook } = await import('../generationPdf/generationSimpleListExcel.js');
      const buffer = await buildSimpleListWorkbook({ title, subtitle, sheetName: 'Segmentos', info, columns: SEGMENT_COLUMNS, rows });
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="segmentos-clientes-${today}.xlsx"`);
      return res.send(Buffer.from(buffer));
    }

    const { generateSimpleListPdf } = await import('../generationPdf/generationSimpleListPdf.js');
    const pdf = await generateSimpleListPdf({
      title,
      subtitle,
      info,
      kpis: [
        { label: 'Segmentos', value: String(rows.length), hint: 'Registros no relatório' },
        { label: 'Ativos', value: String(active), hint: 'Disponíveis no cadastro' },
        { label: 'Inativos', value: String(rows.length - active), hint: 'Fora de uso' },
      ],
      columns: SEGMENT_COLUMNS,
      rows,
      emptyText: 'Nenhum segmento encontrado com os filtros escolhidos.',
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="segmentos-clientes-${today}.pdf"`);
    return res.send(pdf);
  } catch (err) {
    console.error('❌ exportCustomerSegments error:', err);
    return sendError(res, 500, 'Falha ao exportar segmentos de cliente.', { detail: err?.message });
  }
}

export async function listCustomerSegmentsLegacy(req, res) {
  try {
    const { q = '', active } = req.query || {};
    const { limit, offset } = parsePagination(req.query);

    const result = await list({ q, active, limit, offset });

    return res.json({
      rows: result.rows,
      total: result.total,
      limit: result.limit,
      offset: result.offset
    });
  } catch (err) {
    console.error('❌ listCustomerSegmentsLegacy error:', err);
    return sendError(res, 500, 'Falha ao listar segmentos de cliente (legacy).');
  }
}

export default {
  initCustomerSegmentsController,
  listCustomerSegments,
  getCustomerSegmentById,
  createCustomerSegment,
  updateCustomerSegment,
  removeCustomerSegment,
  exportCustomerSegments,
  listCustomerSegmentsLegacy
};