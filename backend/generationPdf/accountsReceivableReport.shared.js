// ╔══════════════════════════════════════════════════════════════════════╗
// ║ accountsReceivableReport.shared.js                                  ║
// ║ Helpers comuns ao PDF e ao Excel de Contas a Receber                 ║
// ╚══════════════════════════════════════════════════════════════════════╝

export const REPORT_TITLE = 'Relatório de Contas a Receber';
export const REPORT_SUBTITLE = 'Títulos a receber de clientes';

export const STATUS_LABELS = Object.freeze({
    PENDING: 'Pendente',
    PAID: 'Recebido',
    RECEIVED: 'Recebido',
    OVERDUE: 'Vencido',
    PARTIAL: 'Parcial',
    CANCELLED: 'Cancelado',
    CANCELED: 'Cancelado',
});

export const OPEN_STATUSES = new Set(['PENDING', 'OVERDUE', 'PARTIAL']);

export const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
};

export const statusKey = (row) => String(row?.status ?? '').trim().toUpperCase();

export function statusLabel(value) {
    const key = String(value ?? '').trim().toUpperCase();
    return STATUS_LABELS[key] || String(value ?? '').trim() || '-';
}

/** Saldo em aberto: só títulos pendentes, vencidos ou parciais têm saldo. */
export function openBalance(row) {
    if (!OPEN_STATUSES.has(statusKey(row))) return 0;
    return Math.max(0, num(row.value) - num(row.paid_value));
}

export function summarize(rows = []) {
    const s = {
        count: rows.length,
        total: 0,
        paid: 0,
        open: 0,
        openCount: 0,
        overdue: 0,
        overdueCount: 0,
        customers: new Set(),
        byStatus: new Map(),
    };

    rows.forEach((r) => {
        const key = statusKey(r);
        const balance = openBalance(r);
        s.total += num(r.value);
        s.paid += num(r.paid_value);
        s.open += balance;
        if (balance > 0) s.openCount += 1;
        if (key === 'OVERDUE') { s.overdue += balance; s.overdueCount += 1; }
        const customer = r.customer_id ?? r.customer_name;
        if (customer != null && String(customer).trim()) s.customers.add(String(customer));
        const label = statusLabel(key);
        const cur = s.byStatus.get(label) || { label, key, value: 0, count: 0 };
        cur.value += num(r.value);
        cur.count += 1;
        s.byStatus.set(label, cur);
    });

    return { ...s, customers: s.customers.size, byStatus: [...s.byStatus.values()] };
}

function dateBR(value) {
    if (!value) return '';
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
    return m ? `${m[3]}/${m[2]}/${m[1]}` : String(value);
}

/** Filtros da tela em pares [rótulo, valor] (cabeçalho do PDF / Excel). */
export function filterPairs(filters = {}) {
    const isIssue = String(filters.dateType || '').toLowerCase() === 'issue_date';
    const from = filters.fromDate || (isIssue ? filters.fromIssueDate : filters.fromDueDate);
    const to = filters.toDate || (isIssue ? filters.toIssueDate : filters.toDueDate);

    let period = 'Todos os períodos';
    if (from && to) period = `${dateBR(from)} a ${dateBR(to)}`;
    else if (from) period = `A partir de ${dateBR(from)}`;
    else if (to) period = `Até ${dateBR(to)}`;

    const bank = String(filters.bankAccountId ?? '').trim().toUpperCase() === 'NONE'
        ? 'Sem banco'
        : (filters.bankAccountName || (filters.bankAccountId ? `#${filters.bankAccountId}` : 'Todas'));

    return [
        [isIssue ? 'Emissão' : 'Vencimento', period],
        ['Status', filters.status ? statusLabel(filters.status) : 'Todos'],
        ['Conta bancária', bank],
        ['Busca', String(filters.search ?? '').trim() || 'Todas'],
    ];
}
