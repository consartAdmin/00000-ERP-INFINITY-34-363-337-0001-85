import * as api from '../repositories/nfeOperationTypes/nfeOperationTypes.index.js';

function status(result) {
    if (result?.ok) return 200;
    if (result?.error === 'NOT_FOUND') return 404;
    return 400;
}

export async function search(req, res) {
    try { return res.json(await api.search(req.query)); }
    catch (error) { return res.status(500).json({ ok: false, error: error.code || 'NFE_OPERATION_TYPES_SEARCH_FAILED', message: error.message }); }
}
export async function getById(req, res) {
    try { const result = await api.getById(req.params.operationTypeId); return res.status(status(result)).json(result); }
    catch (error) { return res.status(500).json({ ok: false, error: error.code || 'NFE_OPERATION_TYPE_GET_FAILED', message: error.message }); }
}
export async function create(req, res) {
    try { const result = await api.create(req.body); return res.status(result.ok ? 201 : 400).json(result); }
    catch (error) { return res.status(500).json({ ok: false, error: error.code || 'NFE_OPERATION_TYPE_CREATE_FAILED', message: error.message }); }
}
export async function update(req, res) {
    try { const result = await api.update(req.params.operationTypeId, req.body); return res.status(status(result)).json(result); }
    catch (error) { return res.status(500).json({ ok: false, error: error.code || 'NFE_OPERATION_TYPE_UPDATE_FAILED', message: error.message }); }
}

export async function remove(req, res) {
    try {
        const result = await api.remove(req.params.operationTypeId);
        const httpStatus = result.ok ? 200 : result.error === 'NOT_FOUND' ? 404 : result.error === 'OPERATION_TYPE_IN_USE' ? 409 : 400;
        return res.status(httpStatus).json(result);
    } catch (error) {
        return res.status(500).json({ ok: false, error: error.code || 'NFE_OPERATION_TYPE_DELETE_FAILED', message: error.message });
    }
}

/**
 * POST /api/nfe-operation-types/export
 * Body: { format: 'pdf' | 'xlsx', ids: number[], filters: { query, receivable, stock, status } }
 * A tela filtra/ordena a lista; envia os IDs na ordem exibida e os rótulos dos filtros.
 */
export async function exportReport(req, res) {
    try {
        const format = String(req.body?.format || '').toLowerCase();
        if (!['pdf', 'xlsx'].includes(format)) {
            return res.status(400).json({ ok: false, error: 'INVALID_FORMAT', message: 'Formato inválido (pdf ou xlsx).' });
        }
        const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter((id) => Number.isInteger(id) && id > 0);
        const src = req.body?.filters || {};
        const label = (value, max = 60) => String(value ?? '').slice(0, max);
        const filters = { query: label(src.query, 120), receivable: label(src.receivable), stock: label(src.stock), status: label(src.status) };

        const { rows: all } = await api.search({ limit: 500, offset: 0 });
        const byId = new Map(all.map((row) => [Number(row.operation_type_id), row]));
        const rows = ids.map((id) => byId.get(id)).filter(Boolean);
        const stamp = new Date().toISOString().slice(0, 10);

        if (format === 'pdf') {
            const { generateNfeOperationTypesPdf } = await import('../generationPdf/generationNfeOperationTypesPdf.js');
            const pdf = await generateNfeOperationTypesPdf({ rows, filters });
            res.setHeader('Content-Type', 'application/pdf');
            res.setHeader('Content-Disposition', `attachment; filename="operacoes-fiscais-${stamp}.pdf"`);
            res.setHeader('Content-Length', pdf.length);
            return res.end(pdf);
        }

        const { generateNfeOperationTypesExcel } = await import('../generationExcel/generationNfeOperationTypesExcel.js');
        const xlsx = await generateNfeOperationTypesExcel({ rows, filters });
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="operacoes-fiscais-${stamp}.xlsx"`);
        res.setHeader('Content-Length', xlsx.length);
        return res.end(xlsx);
    } catch (error) {
        console.error('[nfeOperationTypes] export ERR:', error);
        if (!res.headersSent) return res.status(500).json({ ok: false, error: 'NFE_OPERATION_TYPES_EXPORT_FAILED', message: error.message });
        return undefined;
    }
}

export default { search, getById, create, update, remove, exportReport };
