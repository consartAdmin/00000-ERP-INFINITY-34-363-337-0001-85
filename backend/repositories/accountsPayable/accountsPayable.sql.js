// ╔════════════════════════════════════════════════════════════════════╗
// ║ accountsPayable.sql.js — Ordenação segura (ORDER BY)               ║
// ╚════════════════════════════════════════════════════════════════════╝

export function parseOrder(orderBy) {
  if (!orderBy) return 'ORDER BY ap.due_date ASC, ap.id DESC';

  const allowedCols = new Set([
    'id',
    'issue_date',
    'due_date',
    'payment_date',
    'status',
    'total_value',
    'amount_paid',
    'balance',
    'created_at',
    'updated_at',
    'invoice_number',
    'document_number',
    'supplier_id',
    'supplier_name',
    'payable_group'
  ]);

  const [colRaw, dirRaw] = String(orderBy).trim().split(/\s+/);
  const col = allowedCols.has(colRaw) ? colRaw : 'due_date';
  const dir = /^(asc|desc)$/i.test(dirRaw || '') ? dirRaw.toUpperCase() : 'ASC';

  // Situação ordena pelo status efetivo (Pendente vencido = Vencido)
  const orderCol = col === 'status' ? 'effective_status' : col;
  return `ORDER BY ap.${orderCol} ${dir}, ap.id DESC`;
}

/**
 * Status mostrado na lista: título Pendente com vencimento antes de hoje
 * aparece como Vencido (mesma regra do Contas a Receber). O status gravado
 * no banco não muda, então pagar ou trocar o vencimento volta ao normal.
 */
export function effectiveStatusSql(alias = 'ap') {
  return `
    CASE
      WHEN UPPER(COALESCE(${alias}.status, 'PENDING')) = 'PENDING'
        AND ${alias}.due_date < CURRENT_DATE
      THEN 'OVERDUE'
      ELSE UPPER(COALESCE(${alias}.status, 'PENDING'))
    END
  `;
}
