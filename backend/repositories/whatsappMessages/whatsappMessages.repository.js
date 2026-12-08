// ╔══════════════════════════════════════════════════════════════════════╗
// ║ whatsappMessages.repository.js — histórico de mensagens do WhatsApp  ║
// ║ Tabela: public."whatsappMessages" (criada sob demanda)               ║
// ║ Estrutura descrita em docs/modules/whatsapp/README.md                ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';

let ensured = null;

export function ensureTable() {
  if (!ensured) {
    ensured = pool.query(`
      CREATE TABLE IF NOT EXISTS public."whatsappMessages" (
        whatsapp_message_id BIGSERIAL PRIMARY KEY,
        direction           VARCHAR(10)  NOT NULL DEFAULT 'out',
        wa_message_id       VARCHAR(128),
        phone_number_id     VARCHAR(64),
        to_phone            VARCHAR(20),
        from_phone          VARCHAR(20),
        message_type        VARCHAR(20)  NOT NULL,
        template_name       VARCHAR(100),
        body                TEXT,
        media_filename      VARCHAR(255),
        status              VARCHAR(20)  NOT NULL DEFAULT 'pending',
        error_message       TEXT,
        customer_id         INTEGER,
        budget_id           INTEGER,
        user_id             INTEGER,
        created_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
        updated_at          TIMESTAMPTZ  NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS "whatsappMessages_budget_idx"
        ON public."whatsappMessages" (budget_id);
      CREATE INDEX IF NOT EXISTS "whatsappMessages_customer_idx"
        ON public."whatsappMessages" (customer_id, created_at DESC);
      CREATE UNIQUE INDEX IF NOT EXISTS "whatsappMessages_wa_message_id_uq"
        ON public."whatsappMessages" (wa_message_id)
        WHERE wa_message_id IS NOT NULL;
    `).catch((error) => {
      ensured = null;
      throw error;
    });
  }
  return ensured;
}

export async function insertMessage(msg) {
  await ensureTable();
  const { rows } = await pool.query(
    `
      INSERT INTO public."whatsappMessages" (
        direction, wa_message_id, phone_number_id, to_phone, from_phone,
        message_type, template_name, body, media_filename, status,
        error_message, customer_id, budget_id, user_id
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
      RETURNING whatsapp_message_id
    `,
    [
      msg.direction || 'out',
      msg.wa_message_id || null,
      msg.phone_number_id || null,
      msg.to_phone || null,
      msg.from_phone || null,
      msg.message_type,
      msg.template_name || null,
      msg.body || null,
      msg.media_filename || null,
      msg.status || 'pending',
      msg.error_message || null,
      msg.customer_id || null,
      msg.budget_id || null,
      msg.user_id || null,
    ],
  );
  return rows[0]?.whatsapp_message_id || null;
}

export async function listByBudget(budgetId, limit = 20) {
  await ensureTable();
  const { rows } = await pool.query(
    `
      SELECT whatsapp_message_id, to_phone, message_type, template_name,
             status, error_message, user_id, created_at
      FROM public."whatsappMessages"
      WHERE budget_id = $1
      ORDER BY created_at DESC
      LIMIT $2
    `,
    [budgetId, limit],
  );
  return rows;
}

export default { ensureTable, insertMessage, listByBudget };
