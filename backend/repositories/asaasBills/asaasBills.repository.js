// ╔══════════════════════════════════════════════════════════════════════╗
// ║ asaasBills.repository.js — Boletos pagos no Asaas (Pague Contas/DDA) ║
// ║                                                                      ║
// ║ Tabelas:                                                             ║
// ║  public."asaasBillPayments"  um registro por boleto pago no Asaas    ║
// ║     match_status: AUTO (baixado sozinho) | LINKED (vinculado à mão)  ║
// ║                   SUGGESTED (1 título provável) | MULTIPLE | NONE    ║
// ║                   IGNORED | PENDING (ainda não pago)                 ║
// ║  public."asaasBillSettings"  conta bancária padrão + webhook (id 1)  ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';

export const TB_BILLS = 'public."asaasBillPayments"';
export const TB_SETTINGS = 'public."asaasBillSettings"';

export const OPEN_STATUSES = ['SUGGESTED', 'MULTIPLE', 'NONE'];
export const DONE_STATUSES = ['AUTO', 'LINKED'];

const q = (text, params = []) => pool.query(text, params);

let ensured = null;

export function ensureAsaasBillsTables() {
  ensured ??= (async () => {
    await q(`
      CREATE TABLE IF NOT EXISTS ${TB_BILLS} (
        id                  serial PRIMARY KEY,
        asaas_bill_id       text NOT NULL UNIQUE,
        bill_status         varchar(30),
        value               numeric(14,2) NOT NULL DEFAULT 0,
        discount            numeric(14,2) NOT NULL DEFAULT 0,
        interest            numeric(14,2) NOT NULL DEFAULT 0,
        fine                numeric(14,2) NOT NULL DEFAULT 0,
        fee                 numeric(14,2) NOT NULL DEFAULT 0,
        identification_field text,
        barcode44           varchar(44),
        due_date            date,
        schedule_date       date,
        payment_date        date,
        company_name        text,
        description         text,
        receipt_url         text,
        raw                 jsonb,
        match_status        varchar(20) NOT NULL DEFAULT 'PENDING',
        candidate_ids       integer[] NOT NULL DEFAULT '{}',
        accounts_payable_id integer,
        cash_movement_id    integer,
        match_note          text,
        linked_at           timestamp without time zone,
        linked_by           text,
        created_at          timestamp without time zone NOT NULL DEFAULT now(),
        updated_at          timestamp without time zone NOT NULL DEFAULT now()
      )
    `);
    await q(`CREATE INDEX IF NOT EXISTS idx_asaas_bill_payments_status ON ${TB_BILLS}(match_status)`);
    await q(`CREATE INDEX IF NOT EXISTS idx_asaas_bill_payments_barcode ON ${TB_BILLS}(barcode44)`);
    await q(`
      CREATE TABLE IF NOT EXISTS ${TB_SETTINGS} (
        id              integer PRIMARY KEY DEFAULT 1,
        bank_account_id integer,
        category_id     integer,
        subcategory_id  integer,
        auto_pay        boolean NOT NULL DEFAULT true,
        webhook_id      text,
        webhook_url     text,
        webhook_email   text,
        webhook_token   text,
        last_sync_at    timestamp without time zone,
        updated_at      timestamp without time zone NOT NULL DEFAULT now(),
        CONSTRAINT asaas_bill_settings_single CHECK (id = 1)
      )
    `);
    // aviso cadastrado à mão no painel do Asaas (chave sem permissão de criar webhook)
    await q(`ALTER TABLE ${TB_SETTINGS} ADD COLUMN IF NOT EXISTS webhook_manual boolean NOT NULL DEFAULT false`);
    await q(`ALTER TABLE ${TB_SETTINGS} ADD COLUMN IF NOT EXISTS last_webhook_at timestamp without time zone`);
    await q(`ALTER TABLE ${TB_SETTINGS} ADD COLUMN IF NOT EXISTS last_webhook_rejected_at timestamp without time zone`);
    await q(`INSERT INTO ${TB_SETTINGS} (id) VALUES (1) ON CONFLICT (id) DO NOTHING`);
  })().catch((err) => {
    ensured = null;
    throw err;
  });
  return ensured;
}

/* --------------------------------------------------------------------- */
/* Configuração                                                          */
/* --------------------------------------------------------------------- */
export async function getSettings() {
  await ensureAsaasBillsTables();
  const { rows } = await q(`
    SELECT st.*, ba.name AS bank_account_name
      FROM ${TB_SETTINGS} st
      LEFT JOIN "bankAccounts" ba ON ba.id = st.bank_account_id
     WHERE st.id = 1
  `);
  const row = rows[0] || {};
  // conta padrão: a conta bancária com "ASAAS" no nome
  if (!row.bank_account_id) {
    const ba = await q(
      `SELECT id, name FROM "bankAccounts" WHERE name ILIKE '%asaas%' ORDER BY is_active DESC, id LIMIT 1`
    ).catch(() => ({ rows: [] }));
    if (ba.rows[0]) {
      row.bank_account_id = Number(ba.rows[0].id);
      row.bank_account_name = ba.rows[0].name;
    }
  }
  return row;
}

export async function updateSettings(patch = {}) {
  await ensureAsaasBillsTables();
  const allowed = [
    'bank_account_id', 'category_id', 'subcategory_id', 'auto_pay',
    'webhook_id', 'webhook_url', 'webhook_email', 'webhook_token', 'last_sync_at',
    'webhook_manual', 'last_webhook_at', 'last_webhook_rejected_at',
  ];
  const sets = [];
  const params = [];
  for (const key of allowed) {
    if (!Object.prototype.hasOwnProperty.call(patch, key)) continue;
    params.push(patch[key] === '' ? null : patch[key]);
    sets.push(`${key} = $${params.length}`);
  }
  if (sets.length) {
    await q(`UPDATE ${TB_SETTINGS} SET ${sets.join(', ')}, updated_at = now() WHERE id = 1`, params);
  }
  return getSettings();
}

/* --------------------------------------------------------------------- */
/* Boletos                                                               */
/* --------------------------------------------------------------------- */
export async function upsertBill(b) {
  await ensureAsaasBillsTables();
  const { rows } = await q(
    `
    INSERT INTO ${TB_BILLS} (
      asaas_bill_id, bill_status, value, discount, interest, fine, fee,
      identification_field, barcode44, due_date, schedule_date, payment_date,
      company_name, description, receipt_url, raw
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb)
    ON CONFLICT (asaas_bill_id) DO UPDATE SET
      bill_status          = EXCLUDED.bill_status,
      value                = EXCLUDED.value,
      discount             = EXCLUDED.discount,
      interest             = EXCLUDED.interest,
      fine                 = EXCLUDED.fine,
      fee                  = EXCLUDED.fee,
      identification_field = COALESCE(EXCLUDED.identification_field, ${TB_BILLS}.identification_field),
      barcode44            = COALESCE(EXCLUDED.barcode44, ${TB_BILLS}.barcode44),
      due_date             = COALESCE(EXCLUDED.due_date, ${TB_BILLS}.due_date),
      schedule_date        = EXCLUDED.schedule_date,
      payment_date         = COALESCE(EXCLUDED.payment_date, ${TB_BILLS}.payment_date),
      company_name         = COALESCE(EXCLUDED.company_name, ${TB_BILLS}.company_name),
      description          = COALESCE(EXCLUDED.description, ${TB_BILLS}.description),
      receipt_url          = COALESCE(EXCLUDED.receipt_url, ${TB_BILLS}.receipt_url),
      raw                  = EXCLUDED.raw,
      updated_at           = now()
    RETURNING *
    `,
    [
      b.asaas_bill_id, b.bill_status, b.value, b.discount, b.interest, b.fine, b.fee,
      b.identification_field, b.barcode44, b.due_date, b.schedule_date, b.payment_date,
      b.company_name, b.description, b.receipt_url, JSON.stringify(b.raw ?? null),
    ]
  );
  return rows[0];
}

export async function getBill(id) {
  await ensureAsaasBillsTables();
  const { rows } = await q(`SELECT * FROM ${TB_BILLS} WHERE id = $1`, [id]);
  return rows[0] || null;
}

export async function setMatch(id, fields = {}) {
  const allowed = [
    'match_status', 'candidate_ids', 'accounts_payable_id', 'cash_movement_id',
    'match_note', 'linked_at', 'linked_by',
  ];
  const sets = [];
  const params = [];
  for (const key of allowed) {
    if (!Object.prototype.hasOwnProperty.call(fields, key)) continue;
    params.push(fields[key]);
    sets.push(`${key} = $${params.length}`);
  }
  if (!sets.length) return getBill(id);
  params.push(id);
  const { rows } = await q(
    `UPDATE ${TB_BILLS} SET ${sets.join(', ')}, updated_at = now() WHERE id = $${params.length} RETURNING *`,
    params
  );
  return rows[0] || null;
}

/** Lista da tela "Pagamentos Asaas a conciliar" */
export async function listBills({ status = 'OPEN', search = '', from = null, to = null, limit = 200, offset = 0 } = {}) {
  await ensureAsaasBillsTables();
  const where = [];
  const params = [];

  if (status === 'OPEN') {
    params.push(OPEN_STATUSES);
    where.push(`b.match_status = ANY($${params.length})`);
  } else if (status === 'DONE') {
    params.push(DONE_STATUSES);
    where.push(`b.match_status = ANY($${params.length})`);
  } else if (status === 'IGNORED') {
    where.push(`b.match_status = 'IGNORED'`);
  } else {
    where.push(`b.match_status <> 'PENDING'`);
  }

  if (from) {
    params.push(from);
    where.push(`b.payment_date >= $${params.length}::date`);
  }
  if (to) {
    params.push(to);
    where.push(`b.payment_date <= $${params.length}::date`);
  }

  const term = String(search || '').trim();
  if (term) {
    params.push(`%${term}%`);
    const p = `$${params.length}`;
    const digits = term.replace(/\D+/g, '');
    let extra = '';
    if (digits.length >= 4) {
      params.push(`%${digits}%`);
      extra = ` OR b.identification_field LIKE $${params.length} OR b.barcode44 LIKE $${params.length}`;
    }
    where.push(`(b.company_name ILIKE ${p} OR b.description ILIKE ${p} OR CAST(b.value AS text) ILIKE ${p}${extra})`);
  }

  params.push(Math.min(Math.max(Number(limit) || 200, 1), 1000));
  params.push(Math.max(Number(offset) || 0, 0));

  const { rows } = await q(
    `
    SELECT b.*,
           to_char(b.payment_date, 'YYYY-MM-DD') AS payment_date,
           to_char(b.due_date, 'YYYY-MM-DD')     AS due_date,
           ap.invoice_number AS ap_invoice_number,
           s.name            AS ap_supplier_name,
           COALESCE((
             SELECT json_agg(json_build_object(
                      'id', c.id,
                      'invoice_number', c.invoice_number,
                      'due_date', c.due_date,
                      'balance', GREATEST(COALESCE(c.total_value,0) - COALESCE(c.amount_paid,0), 0),
                      'supplier_name', cs.name
                    ) ORDER BY c.due_date, c.id)
               FROM public."accountsPayable" c
               LEFT JOIN public.suppliers cs ON cs.supplier_id = c.supplier_id
              WHERE c.id = ANY(b.candidate_ids)
           ), '[]'::json) AS candidates
      FROM ${TB_BILLS} b
      LEFT JOIN public."accountsPayable" ap ON ap.id = b.accounts_payable_id
      LEFT JOIN public.suppliers s ON s.supplier_id = ap.supplier_id
     WHERE ${where.join(' AND ')}
     ORDER BY b.payment_date DESC NULLS LAST, b.id DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}
    `,
    params
  );
  return rows;
}

export async function summary() {
  await ensureAsaasBillsTables();
  const { rows } = await q(`
    SELECT
      COUNT(*) FILTER (WHERE match_status = ANY($1))                         AS open_count,
      COALESCE(SUM(value) FILTER (WHERE match_status = ANY($1)), 0)          AS open_total,
      COUNT(*) FILTER (WHERE match_status = 'AUTO'
                         AND payment_date >= date_trunc('month', CURRENT_DATE)) AS auto_month
      FROM ${TB_BILLS}
  `, [OPEN_STATUSES]);
  return rows[0];
}

export default {
  ensureAsaasBillsTables,
  getSettings,
  updateSettings,
  upsertBill,
  getBill,
  setMatch,
  listBills,
  summary,
};
