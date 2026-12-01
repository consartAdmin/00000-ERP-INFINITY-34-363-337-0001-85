// ╔════════════════════════════════════════════════════════════════════╗
// ║ marketingWhatsappContacts.repository.js — contatos do WhatsApp     ║
// ║ Tabela public."marketingWhatsappContacts": um registro por número  ║
// ║ (wa_id) com o card do CRM criado na primeira mensagem.             ║
// ╚════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';

export const TB_WA = 'public."marketingWhatsappContacts"';

let ready = null;

async function createTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${TB_WA} (
      wa_id            VARCHAR(30)   PRIMARY KEY,
      profile_name     VARCHAR(200),
      phone_number_id  VARCHAR(40),
      first_message    TEXT,
      first_message_at TIMESTAMPTZ,
      last_message_at  TIMESTAMPTZ,
      messages_count   INTEGER       NOT NULL DEFAULT 0,
      ad_id            VARCHAR(40),
      ad_headline      VARCHAR(300),
      ad_source_url    TEXT,
      ctwa_clid        VARCHAR(200),
      deal_id          BIGINT,
      crm_error        TEXT,
      created_at       TIMESTAMPTZ   NOT NULL DEFAULT now()
    );
  `);
}

export function ensureWhatsappTable() {
  if (!ready) {
    ready = createTable().catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}

/**
 * Registra a mensagem do número. Retorna { isNew, contact }:
 * isNew = true só na primeira mensagem daquele número (quem cria o card).
 */
export async function touchContact(c) {
  await ensureWhatsappTable();
  const { rows } = await pool.query(
    `INSERT INTO ${TB_WA}
       (wa_id, profile_name, phone_number_id, first_message, first_message_at, last_message_at,
        messages_count, ad_id, ad_headline, ad_source_url, ctwa_clid)
     VALUES ($1,$2,$3,$4,$5,$5,1,$6,$7,$8,$9)
     ON CONFLICT (wa_id) DO UPDATE SET
       profile_name    = COALESCE(EXCLUDED.profile_name, ${TB_WA}.profile_name),
       last_message_at = GREATEST(${TB_WA}.last_message_at, EXCLUDED.last_message_at),
       messages_count  = ${TB_WA}.messages_count + 1,
       -- guarda o anúncio se ele só vier numa mensagem posterior
       ad_id           = COALESCE(${TB_WA}.ad_id, EXCLUDED.ad_id),
       ad_headline     = COALESCE(${TB_WA}.ad_headline, EXCLUDED.ad_headline),
       ad_source_url   = COALESCE(${TB_WA}.ad_source_url, EXCLUDED.ad_source_url),
       ctwa_clid       = COALESCE(${TB_WA}.ctwa_clid, EXCLUDED.ctwa_clid)
     RETURNING *, (xmax = 0) AS is_new`,
    [c.wa_id, c.profile_name, c.phone_number_id, c.first_message, c.message_at,
      c.ad_id, c.ad_headline, c.ad_source_url, c.ctwa_clid],
  );
  return { isNew: Boolean(rows[0]?.is_new), contact: rows[0] };
}

export async function setContactDeal(waId, dealId, crmError = null) {
  await pool.query(
    `UPDATE ${TB_WA} SET deal_id = $2, crm_error = $3 WHERE wa_id = $1`,
    [waId, dealId, crmError],
  );
}

/** Card já criado para o mesmo telefone por um lead de formulário do Meta. */
export async function dealFromMetaLeadByPhone(phoneKey) {
  if (!phoneKey) return null;
  try {
    const { rows } = await pool.query(
      `SELECT deal_id FROM public."marketingMetaLeads"
        WHERE deal_id IS NOT NULL
          AND RIGHT(regexp_replace(COALESCE(phone, ''), '\\D', '', 'g'), 11) = $1
        ORDER BY imported_at DESC LIMIT 1`,
      [phoneKey],
    );
    return rows[0]?.deal_id ?? null;
  } catch {
    return null; // tabela ainda não existe
  }
}
