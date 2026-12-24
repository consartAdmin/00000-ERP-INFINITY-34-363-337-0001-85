// ╔══════════════════════════════════════════════════════════════════════╗
// ║ cashDocumentTypesController.js — Tipos de Documento do Caixa       ║
// ║ CONSART ERP | Controllers HTTP                                      ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import {
    createCashDocumentType,
    ensureCashDocumentTypesTable,
    getCashDocumentTypeById,
    hardDeleteCashDocumentType,
    listCashDocumentTypes,
    removeCashDocumentType,
    seedCashDocumentTypes,
    setCashDocumentTypeActive,
    toggleCashDocumentTypeActive,
    updateCashDocumentType,
} from '../repositories/cashDocumentTypes/cashDocumentTypes.index.js';

function sendError(res, error, fallbackMessage) {
    const status = Number(error?.statusCode) || 500;

    if (status >= 500) {
        console.error('[cashDocumentTypesController]', error);
    }

    return res.status(status).json({
        ok: false,
        error: error?.message || fallbackMessage,
    });
}

export async function list(req, res) {
    try {
        const rows = await listCashDocumentTypes({
            search: req.query.search,
            activeOnly: req.query.activeOnly ?? req.query.active,
            includeInactive: req.query.includeInactive,
        });

        return res.json({ ok: true, data: rows, total: rows.length });
    } catch (error) {
        return sendError(res, error, 'Erro ao listar tipos de documento.');
    }
}

export async function getById(req, res) {
    try {
        const row = await getCashDocumentTypeById(req.params.id);

        if (!row) {
            return res.status(404).json({
                ok: false,
                error: 'Tipo de documento não encontrado.',
            });
        }

        return res.json({ ok: true, data: row });
    } catch (error) {
        return sendError(res, error, 'Erro ao consultar tipo de documento.');
    }
}

export async function create(req, res) {
    try {
        const row = await createCashDocumentType(req.body);
        return res.status(201).json({ ok: true, data: row });
    } catch (error) {
        return sendError(res, error, 'Erro ao criar tipo de documento.');
    }
}

export async function update(req, res) {
    try {
        const row = await updateCashDocumentType(req.params.id, req.body);

        if (!row) {
            return res.status(404).json({
                ok: false,
                error: 'Tipo de documento não encontrado.',
            });
        }

        return res.json({ ok: true, data: row });
    } catch (error) {
        return sendError(res, error, 'Erro ao atualizar tipo de documento.');
    }
}

export async function remove(req, res) {
    try {
        const hard = String(req.query.hard || '').toLowerCase() === 'true';
        const row = hard
            ? await hardDeleteCashDocumentType(req.params.id)
            : await removeCashDocumentType(req.params.id);

        if (!row) {
            return res.status(404).json({
                ok: false,
                error: 'Tipo de documento não encontrado.',
            });
        }

        return res.json({
            ok: true,
            message: hard
                ? 'Tipo de documento excluído.'
                : 'Tipo de documento desativado com sucesso.',
            data: row,
        });
    } catch (error) {
        return sendError(res, error, 'Erro ao excluir tipo de documento.');
    }
}

export async function setActive(req, res) {
    try {
        if (typeof req.body?.is_active !== 'boolean') {
            return res.status(400).json({
                ok: false,
                error: 'Informe is_active como true ou false.',
            });
        }

        const row = await setCashDocumentTypeActive(
            req.params.id,
            req.body.is_active
        );

        if (!row) {
            return res.status(404).json({
                ok: false,
                error: 'Tipo de documento não encontrado.',
            });
        }

        return res.json({ ok: true, data: row });
    } catch (error) {
        return sendError(res, error, 'Erro ao alterar situação do tipo de documento.');
    }
}

export async function toggleActive(req, res) {
    try {
        const row = await toggleCashDocumentTypeActive(req.params.id);

        if (!row) {
            return res.status(404).json({
                ok: false,
                error: 'Tipo de documento não encontrado.',
            });
        }

        return res.json({ ok: true, data: row });
    } catch (error) {
        return sendError(res, error, 'Erro ao alternar situação do tipo de documento.');
    }
}

export async function setup(req, res) {
    try {
        await ensureCashDocumentTypesTable();
        const rows = await seedCashDocumentTypes();

        return res.json({
            ok: true,
            message: 'Tabela e tipos iniciais preparados com sucesso.',
            data: rows,
        });
    } catch (error) {
        return sendError(res, error, 'Erro ao preparar tipos de documento.');
    }
}

/* ──────────────────────────────────────────────────────────────
   exportDocTypes() — GET /api/cash-document-types/export
   ?format=pdf|xlsx&q=&active=  (mesmos filtros da tela)
────────────────────────────────────────────────────────────── */
const fmtDateTime = (v) => {
    const d = v ? new Date(v) : null;
    if (!d || Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString('pt-BR', {
        timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit',
        year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
};

const DOC_TYPE_COLUMNS = [
    { key: 'id', label: 'Código', w: 70, width: 10, align: 'center' },
    { key: 'name', label: 'Nome', width: 40, bold: true },
    {
        key: 'updated_at', label: 'Atualizado em', w: 120, width: 20, align: 'center',
        format: (v) => fmtDateTime(v),
        value: (row) => fmtDateTime(row.updated_at || row.created_at),
    },
    {
        key: 'is_active', label: 'Status', w: 80, width: 12, align: 'center',
        format: (v) => (v !== false ? 'Ativo' : 'Inativo'),
        value: (row) => (row.is_active !== false ? 'Ativo' : 'Inativo'),
        color: (row) => (row.is_active !== false ? '#166534' : '#991b1b'),
    },
];

export async function exportDocTypes(req, res) {
    try {
        const format = String(req.query.format || 'pdf').toLowerCase();
        if (!['pdf', 'xlsx'].includes(format)) {
            return res.status(400).json({ ok: false, error: 'format deve ser pdf ou xlsx.' });
        }

        const q = String(req.query.q || '').trim();
        const activeRaw = String(req.query.active ?? '').toLowerCase();
        const isActive = activeRaw === 'true' ? true : activeRaw === 'false' ? false : null;

        const all = await listCashDocumentTypes({ includeInactive: isActive !== true });
        const query = q.toLocaleLowerCase('pt-BR');
        const rows = all
            .filter((r) => (isActive === false ? r.is_active === false : true))
            .filter((r) => !query
                || String(r.name || '').toLocaleLowerCase('pt-BR').includes(query)
                || String(r.id) === query)
            .sort((a, b) => String(a.name).localeCompare(String(b.name), 'pt-BR'));
        const active = rows.filter((r) => r.is_active !== false).length;

        const info = [
            ['Busca', q || 'Todos'],
            ['Situação', isActive === true ? 'Apenas ativos' : isActive === false ? 'Apenas inativos' : 'Ativos e inativos'],
        ];
        const today = new Date().toISOString().slice(0, 10);
        const title = 'Relatório de Tipos de Documento';
        const subtitle = 'Contas a Pagar, Receber e Caixa';

        if (format === 'xlsx') {
            const { buildSimpleListWorkbook } = await import('../generationPdf/generationSimpleListExcel.js');
            const buffer = await buildSimpleListWorkbook({ title, subtitle, sheetName: 'Tipos de Documento', info, columns: DOC_TYPE_COLUMNS, rows });
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', `attachment; filename="tipos-documento-${today}.xlsx"`);
            return res.send(Buffer.from(buffer));
        }

        const { generateSimpleListPdf } = await import('../generationPdf/generationSimpleListPdf.js');
        const pdf = await generateSimpleListPdf({
            title,
            subtitle,
            info,
            kpis: [
                { label: 'Tipos', value: String(rows.length), hint: 'Registros no relatório' },
                { label: 'Ativos', value: String(active), hint: 'Disponíveis para escolher' },
                { label: 'Inativos', value: String(rows.length - active), hint: 'Fora de uso' },
            ],
            columns: DOC_TYPE_COLUMNS,
            rows,
            emptyText: 'Nenhum tipo de documento encontrado com os filtros escolhidos.',
        });
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="tipos-documento-${today}.pdf"`);
        return res.send(pdf);
    } catch (error) {
        return sendError(res, error, 'Erro ao exportar tipos de documento.');
    }
}
