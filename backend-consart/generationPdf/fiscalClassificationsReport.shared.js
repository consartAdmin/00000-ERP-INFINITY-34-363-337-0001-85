// ╔══════════════════════════════════════════════════════════════════════╗
// ║ fiscalClassificationsReport.shared.js                               ║
// ║ Helpers comuns ao PDF e ao Excel de Classificações Fiscais           ║
// ╚══════════════════════════════════════════════════════════════════════╝

const onlyDigits = (value) => String(value ?? '').replace(/\D/g, '');

/** 39269090 → "3926.90.90" */
export function formatNcm(value) {
    const d = onlyDigits(value);
    return d.length === 8 ? `${d.slice(0, 4)}.${d.slice(4, 6)}.${d.slice(6)}` : String(value ?? '').trim();
}

/** 1000500 → "10.005.00" */
export function formatCest(value) {
    const d = onlyDigits(value);
    return d.length === 7 ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5)}` : String(value ?? '').trim();
}

export const isActive = (row) => row.is_active !== false;
export const hasIbsCbs = (row) => !!(row.ibscbs_cst || row.ibscbs_classification);

export function summarize(rows = []) {
    const active = rows.filter(isActive).length;
    return {
        total: rows.length,
        active,
        inactive: rows.length - active,
        activeMissingIbs: rows.filter((r) => isActive(r) && !hasIbsCbs(r)).length,
        withCest: rows.filter((r) => String(r.cest_code ?? '').trim()).length,
        profiles: new Set(rows.map((r) => r.fiscal_profile_id).filter((id) => id != null)).size,
    };
}

const STATUS_LABELS = { true: 'Ativas', false: 'Inativas', all: 'Todas' };

/** Linha de filtros do cabeçalho, no formato "Rótulo: valor". */
export function filterLine(filters = {}) {
    const text = (v, fallback) => String(v ?? '').trim() || fallback;
    return [
        `Busca: ${text(filters.query, 'Todas')}`,
        `NCM: ${text(filters.ncm, 'Todos')}`,
        `CEST: ${text(filters.cest, 'Todos')}`,
        `Perfil fiscal: ${text(filters.profileName, 'Todos')}`,
        `Status: ${STATUS_LABELS[String(filters.active ?? 'all')] || 'Todas'}`,
    ];
}
