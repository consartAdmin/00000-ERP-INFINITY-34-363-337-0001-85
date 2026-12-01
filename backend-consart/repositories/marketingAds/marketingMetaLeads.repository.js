// ╔════════════════════════════════════════════════════════════════════╗
// ║ marketingMetaLeads.repository.js — leads de formulário do Meta     ║
// ║ Tabela public."marketingMetaLeads": um registro por lead (id do    ║
// ║ Meta) com o card do CRM criado para ele. Evita importar duas vezes.║
// ╚════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';

export const TB_LEADS = 'public."marketingMetaLeads"';

let ready = null;

async function createTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${TB_LEADS} (
      leadgen_id     VARCHAR(40)   PRIMARY KEY,
      page_id        VARCHAR(40),
      form_id        VARCHAR(40),
      form_name      VARCHAR(200),
      ad_id          VARCHAR(40),
      ad_name        VARCHAR(200),
      campaign_id    VARCHAR(40),
      campaign_name  VARCHAR(200),
      lead_created_at TIMESTAMPTZ,
      full_name      VARCHAR(200),
      email          VARCHAR(200),
      phone          VARCHAR(60),
      field_data     JSONB         NOT NULL DEFAULT '[]'::jsonb,
      deal_id        BIGINT,
      crm_error      TEXT,
      imported_at    TIMESTAMPTZ   NOT NULL DEFAULT now()
    );
  `);
}

export function ensureLeadsTable() {
  if (!ready) {
    ready = createTable().catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}

/** Ids (do Meta) já importados dentre os informados. */
export async function existingLeadIds(ids = []) {
  await ensureLeadsTable();
  if (!ids.length) return new Set();
  const { rows } = await pool.query(
    `SELECT leadgen_id FROM ${TB_LEADS} WHERE leadgen_id = ANY($1::varchar[])`,
    [ids],
  );
  return new Set(rows.map((r) => r.leadgen_id));
}

/** Registra o lead; devolve false se outro processo já gravou o mesmo id. */
export async function insertLead(lead) {
  await ensureLeadsTable();
  const { rowCount } = await pool.query(
    `INSERT INTO ${TB_LEADS}
       (leadgen_id, page_id, form_id, form_name, ad_id, ad_name, campaign_id, campaign_name,
        lead_created_at, full_name, email, phone, field_data)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb)
     ON CONFLICT (leadgen_id) DO NOTHING`,
    [
      lead.leadgen_id, lead.page_id, lead.form_id, lead.form_name, lead.ad_id, lead.ad_name,
      lead.campaign_id, lead.campaign_name, lead.lead_created_at, lead.full_name, lead.email,
      lead.phone, JSON.stringify(lead.field_data || []),
    ],
  );
  return rowCount > 0;
}

export async function setLeadDeal(leadgenId, dealId, crmError = null) {
  await pool.query(
    `UPDATE ${TB_LEADS} SET deal_id = $2, crm_error = $3 WHERE leadgen_id = $1`,
    [leadgenId, dealId, crmError],
  );
}

/** Leads cujo card ainda não foi criado (erro numa sincronização anterior). */
export async function leadsWithoutDeal(limit = 100) {
  await ensureLeadsTable();
  const { rows } = await pool.query(
    `SELECT * FROM ${TB_LEADS} WHERE deal_id IS NULL ORDER BY lead_created_at ASC NULLS LAST LIMIT $1`,
    [limit],
  );
  return rows;
}
