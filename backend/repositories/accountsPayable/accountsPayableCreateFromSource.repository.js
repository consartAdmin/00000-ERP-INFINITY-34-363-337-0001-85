// ╔════════════════════════════════════════════════════════════════════╗
// ║ accountsPayableCreateFromSource.repository.js — createFromSource   ║
// ║ Criação idempotente por origem (ex.: NF-e) + anexos em transação   ║
// ╚════════════════════════════════════════════════════════════════════╝

import { TB_FULL } from './accountsPayable.constants.js';
import { withTransaction, toNumber } from './accountsPayable.utils.js';
import { getBySource } from './accountsPayableQuery.repository.js';
import { listAttachments, addAttachments } from './accountsPayableAttachments.repository.js';
import pool from '../../config/db.js';

/** Assume a conta do app Financeiro (sem origem) para a parcela da Nota de Entrada. */
async function adoptAppPayable({ document_number, due_date, total_value, source_type, source_id }) {
  const { rows } = await pool.query(
    `UPDATE ${TB_FULL} ap
        SET source_type = $4, source_id = $5, updated_at = NOW()
      WHERE ap.id = (
        SELECT id FROM ${TB_FULL}
         WHERE document_number = $1
           AND source_type IS NULL AND source_id IS NULL
           AND due_date = $2::date
           AND ABS(total_value - $3::numeric) < 0.01
         ORDER BY id
         LIMIT 1
         FOR UPDATE SKIP LOCKED
      )
      RETURNING ap.*`,
    [String(document_number), due_date, toNumber(total_value, 0), source_type, source_id]
  );
  return rows[0] || null;
}

export async function createFromSource({
  supplier_id,
  invoice_number,
  issue_date,
  due_date,
  payment_method_id = null,
  description = null,
  category_id = null,
  subcategory_id = null,
  document_number = null,
  total_value = 0,
  amount_paid = 0,
  status = 'PENDING',
  notes = null,
  source_type,
  source_id,
  attachment_url = null,
  attachments = []
} = {}) {
  if (!source_type || source_id == null) {
    throw new Error('source_type and source_id are required');
  }

  const existing = await getBySource(source_type, source_id);
  if (existing) {
    const existingAttachments = await listAttachments(existing.id);
    return {
      created: false,
      payable: existing,
      attachments: existingAttachments
    };
  }

  // Conta criada antes pelo app Financeiro (leitura da DANFE): mesma chave,
  // vencimento e valor e sem origem. A Nota de Entrada assume essa conta em
  // vez de criar outra (evita lançar a mesma parcela duas vezes).
  if (source_type === 'INBOUND_INSTALLMENT' && /^\d{44}$/.test(String(document_number || ''))) {
    const adopted = await adoptAppPayable({
      document_number, due_date, total_value, source_type, source_id
    });
    if (adopted) {
      if (Array.isArray(attachments) && attachments.length) {
        await addAttachments(adopted.id, attachments).catch((err) =>
          console.warn('[accountsPayable] anexos da NF-e na conta do app ignorados:', err?.message || err));
      }
      return { created: false, adopted: true, payable: adopted, attachments: await listAttachments(adopted.id) };
    }
  }

  return withTransaction(async (client) => {
    const insertSql = `
      INSERT INTO ${TB_FULL} (
        supplier_id,
        invoice_number,
        issue_date,
        due_date,
        payment_date,
        payment_method_id,
        description,
        category_id,
        subcategory_id,
        document_number,
        total_value,
        amount_paid,
        status,
        notes,
        attachment_url,
        source_type,
        source_id,
        document_type_id,
        created_at,
        updated_at
      ) VALUES (
        $1, $2, $3, $4, NULL,
        $5, $6, $7, $8, $9,
        $10, $11, $12, $13, $14,
        $15, $16,
        (SELECT s.document_type_id FROM public.suppliers s WHERE s.supplier_id = $1::integer),
        NOW(), NOW()
      )
      RETURNING *
    `;

    const insertParams = [
      supplier_id,
      invoice_number || null,
      issue_date,
      due_date,
      payment_method_id,
      description,
      category_id,
      subcategory_id,
      document_number,
      toNumber(total_value, 0),
      toNumber(amount_paid, 0),
      status || 'PENDING',
      notes || null,
      attachment_url || null,
      source_type,
      source_id
    ];

    const inserted = await client.query(insertSql, insertParams);
    const payable = inserted.rows[0];

    const insertedAttachments = await addAttachments(
      payable.id,
      attachments,
      client
    );

    return {
      created: true,
      payable,
      attachments: insertedAttachments
    };
  });
}
