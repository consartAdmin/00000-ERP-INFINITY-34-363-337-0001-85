// ╔══════════════════════════════════════════════════════════════════════╗
// ║ nfeOperationTypesReport.shared.js — dados comuns PDF/Excel           ║
// ║ Relatório de Operações Fiscais da NF-e                               ║
// ╚══════════════════════════════════════════════════════════════════════╝

export const REPORT_TITLE = 'Relatório de Operações Fiscais';

export const yesNo = (value) => (value ? 'Sim' : 'Não');

export function summarize(rows = []) {
    const active = rows.filter((r) => r.active !== false).length;
    return {
        total: rows.length,
        active,
        inactive: rows.length - active,
        receivable: rows.filter((r) => r.generates_receivable).length,
        stock: rows.filter((r) => r.moves_stock).length,
        missingCfop: rows.filter((r) => r.active !== false && !r.cfop_internal && !r.cfop_interstate).length,
    };
}

/** [[rótulo, valor]] dos filtros da tela (já em texto). */
export function filterPairs(filters = {}) {
    return [
        ['Busca', filters.query || 'Todas'],
        ['Gera receber', filters.receivable || 'Todos'],
        ['Mov. estoque', filters.stock || 'Todos'],
        ['Status', filters.status || 'Todas'],
    ];
}
