// ╔════════════════════════════════════════════════════════════════════╗
// ║ accountsReceivableAsaasSync.repository.js — Sync do Asaas          ║
// ║ upsertFromAsaasPayment (conta + ponte + caixa) / syncFromAsaas     ║
// ╚════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import * as asaasApi from '../asaas/asaas.index.js';
import { TB, TB_BRIDGE, TB_CUSTOMERS, TB_BANK_ACCOUNTS } from './accountsReceivable.constants.js';
import { ASAAS_BANK_ACCOUNT_ID_SQL } from './accountsReceivable.sql.js';
import { mapStatusFromAsaas } from './accountsReceivable.mappers.js';
import { syncReceivableCashMovement } from './accountsReceivableCashMovement.repository.js';

// -------------------------------------------------------------------
// Cliente do Asaas (cus_...) -> cliente do ERP: asaas_id, depois CPF/CNPJ
// ou e-mail (grava o asaas_id quando encontra). Retorna { customerId, name }.
// -------------------------------------------------------------------
async function resolveLocalCustomer(asaas_customer_id, initialName = null) {
  let asaas_customer_name = initialName || null;

  // tenta mapear cliente ASAAS -> ERP
  let localCustomerId = null;

  if (asaas_customer_id) {
    try {
      // 1) tenta pelo asaas_id salvo no cadastro do cliente
      const qByAsaasId = `
        SELECT customer_id, trade_name
        FROM ${TB_CUSTOMERS}
        WHERE asaas_id = $1
        LIMIT 1;
      `;
      const { rows: byAsaasId } = await pool.query(qByAsaasId, [asaas_customer_id]);

      if (byAsaasId[0]) {
        localCustomerId = byAsaasId[0].customer_id;
        if (!asaas_customer_name) asaas_customer_name = byAsaasId[0].trade_name;
      }

      // 2) fallback: busca o cliente no Asaas e tenta localizar no ERP por CPF/CNPJ ou e-mail
      if (!localCustomerId) {
        let asaasCustomer = null;

        try {
          asaasCustomer = await asaasApi.getCustomer(asaas_customer_id);
        } catch (err) {
          console.warn(
            '[AR][upsertFromAsaasPayment] não foi possível consultar customer no Asaas:',
            err?.message || err
          );
        }

        const cpfCnpj = String(
          asaasCustomer?.cpfCnpj ||
          asaasCustomer?.cpf_cnpj ||
          ''
        ).replace(/\D+/g, '');

        const email = String(asaasCustomer?.email || '').trim().toLowerCase();

        if (!asaas_customer_name) {
          asaas_customer_name =
            asaasCustomer?.name ||
            asaasCustomer?.tradeName ||
            asaasCustomer?.company ||
            null;
        }

        if (cpfCnpj) {
          const qByDoc = `
            SELECT customer_id, trade_name
            FROM ${TB_CUSTOMERS}
            WHERE regexp_replace(COALESCE(tax_id, ''), '\\D', '', 'g') = $1
            LIMIT 1;
          `;
          const { rows: byDoc } = await pool.query(qByDoc, [cpfCnpj]);

          if (byDoc[0]) {
            localCustomerId = byDoc[0].customer_id;
            if (!asaas_customer_name) asaas_customer_name = byDoc[0].trade_name;

            // opcional: já grava o vínculo do asaas_id no cadastro do cliente
            await pool.query(
              `
              UPDATE ${TB_CUSTOMERS}
              SET asaas_id = COALESCE(asaas_id, $1)
              WHERE customer_id = $2
              `,
              [asaas_customer_id, localCustomerId]
            );
          }
        }

        if (!localCustomerId && email) {
          const qByEmail = `
            SELECT customer_id, trade_name
            FROM ${TB_CUSTOMERS}
            WHERE LOWER(COALESCE(email, '')) = $1
            LIMIT 1;
          `;
          const { rows: byEmail } = await pool.query(qByEmail, [email]);

          if (byEmail[0]) {
            localCustomerId = byEmail[0].customer_id;
            if (!asaas_customer_name) asaas_customer_name = byEmail[0].trade_name;

            // opcional: já grava o vínculo do asaas_id no cadastro do cliente
            await pool.query(
              `
              UPDATE ${TB_CUSTOMERS}
              SET asaas_id = COALESCE(asaas_id, $1)
              WHERE customer_id = $2
              `,
              [asaas_customer_id, localCustomerId]
            );
          }
        }
      }
    } catch (e) {
      console.error('[AR][upsertFromAsaasPayment] erro ao mapear cliente:', e?.message || e);
    }
  }

  return { customerId: localCustomerId, name: asaas_customer_name };
}

// -------------------------------------------------------------------
// Conta a receber já existente, ainda sem cobrança do Asaas, que é a
// mesma desta cobrança: mesma referência (document_number) ou mesmo
// Nº da fatura (ex.: 5777/001, tirado de "NF-e 5777 - Parcela 001") do
// mesmo cliente. Assim a cobrança é vinculada em vez de virar outra conta.
// -------------------------------------------------------------------
async function findUnlinkedReceivable({ externalReference, fiscalInvoiceNumber, customerId }) {
  if (!externalReference && !fiscalInvoiceNumber) return null;

  const { rows } = await pool.query(
    `
      SELECT ar.id
      FROM ${TB} ar
      WHERE NOT EXISTS (
              SELECT 1 FROM ${TB_BRIDGE} b WHERE b.accounts_receivable_id = ar.id
            )
        AND COALESCE(ar.status, '') NOT IN ('CANCELLED', 'PAID')
        AND (
              ($1::text IS NOT NULL AND ar.document_number = $1::text)
              OR (
                $2::text IS NOT NULL
                AND ar.invoice_number = $2::text
                AND ($3::bigint IS NULL OR ar.customer_id = $3::bigint)
              )
            )
      ORDER BY CASE WHEN ar.document_number = $1::text THEN 0 ELSE 1 END, ar.id
      LIMIT 1
    `,
    [externalReference || null, fiscalInvoiceNumber || null, customerId || null],
  );

  return rows[0]?.id || null;
}

// Nº da fatura é único: se já for de outra conta (ex.: segundo boleto da
// mesma parcela, criado à mão), usa 5777/001-2, 5777/001-3...
async function freeInvoiceNumber(invoiceNumber) {
  if (!invoiceNumber) return null;

  for (let attempt = 1; attempt <= 50; attempt += 1) {
    const candidate = attempt === 1 ? invoiceNumber : `${invoiceNumber}-${attempt}`;
    const { rows } = await pool.query(
      `SELECT 1 FROM ${TB} WHERE invoice_number = $1 LIMIT 1`,
      [candidate],
    );
    if (!rows.length) return candidate;
  }

  return null;
}

// -------------------------------------------------------------------
// UPSERT de um payment do Asaas -> tabela local + ponte
// -------------------------------------------------------------------
async function upsertFromAsaasPayment(payment, { targetAccountId = null } = {}) {
  const {
    id: asaas_payment_id,
    customer: asaas_customer_id,
    customerName,
    clientName,
    name,
    status: asaas_status,
    description,
    billingDate,
    dueDate,
    paymentDate,
    value,
    netValue,
  } = payment;

  const mapped = await resolveLocalCustomer(asaas_customer_id, customerName || clientName || name || null);
  const localCustomerId = mapped.customerId;
  const asaas_customer_name = mapped.name;

  // 1) Procura na ponte se já existe esse payment
  const qBridge = `
    SELECT accounts_receivable_id
    FROM ${TB_BRIDGE}
    WHERE asaas_payment_id = $1
  `;
  const { rows: bridgeRows } = await pool.query(qBridge, [asaas_payment_id]);
  let arId = bridgeRows[0]?.accounts_receivable_id || null;

  // Título pago por um PIX vinculado (PIX no lugar do boleto): o boleto
  // cancelado não pode reabrir nem mudar o título. Só guarda o raw.
  if (arId) {
    const { rows: linkRows } = await pool.query(
      `SELECT to_jsonb(ar)->>'pix_link_source' AS pix_link_source FROM ${TB} ar WHERE ar.id = $1`,
      [arId],
    );
    const pixLink = String(linkRows[0]?.pix_link_source || '');
    if (pixLink && !pixLink.startsWith('MERGED:')) {
      await pool.query(
        `UPDATE ${TB_BRIDGE} SET last_status = $2, raw = $3, updated_at = now() WHERE asaas_payment_id = $1`,
        [asaas_payment_id, asaas_status || null, JSON.stringify(payment)],
      );
      return { arId, linkedExisting: false };
    }
  }

  const mappedStatus = mapStatusFromAsaas(asaas_status);
  const desc = description || `Asaas ${asaas_payment_id}`;
  const val = Number(value || 0);
  const paid = ['RECEIVED', 'CONFIRMED'].includes(asaas_status)
    ? Number(netValue || value || 0)
    : 0;
  const due = dueDate || billingDate || null;
  const payDt = paymentDate || null;

  // Cobranças criadas após uma NF-e usam a descrição padronizada:
  // "NF-e 8866 - Parcela 002". O número fiscal é propriedade do ERP;
  // payment.invoiceNumber é apenas o identificador interno do Asaas.
  const fiscalDescriptionMatch = String(description || '').match(
    /NF-e\s+([0-9]+)\s*-\s*Parcela\s+([0-9]+)/i
  );
  const fiscalInvoiceNumber = fiscalDescriptionMatch
    ? `${fiscalDescriptionMatch[1]}/${String(
      Number(fiscalDescriptionMatch[2]) || 1
    ).padStart(3, '0')}`
    : null;
  const externalReference = String(
    payment?.externalReference || ''
  ).trim() || null;

  // Conta existente sem cobrança: a escolhida na tela (vínculo manual) ou a
  // que bate pela referência / Nº da fatura. Vincula em vez de criar outra.
  let linkedExisting = false;
  if (!arId) {
    arId = targetAccountId || await findUnlinkedReceivable({
      externalReference,
      fiscalInvoiceNumber,
      customerId: localCustomerId,
    });
    linkedExisting = Boolean(arId);
  }

  if (!arId) {
    const insertInvoiceNumber = await freeInvoiceNumber(fiscalInvoiceNumber);
    // bank_account_id: cobrança do Asaas recebe a conta bancária Asaas ativa
    const sqlInsert = `
      INSERT INTO ${TB} (
        customer_id,
        description,
        value,
        amount_paid,
        due_date,
        payment_date,
        status,
        invoice_number,
        document_number,
        issue_date,
        bank_account_id
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, ${ASAAS_BANK_ACCOUNT_ID_SQL})
      RETURNING id;
    `;
    const paramsInsert = [
      localCustomerId,
      desc,
      val,
      paid,
      due,
      payDt,
      mappedStatus,
      insertInvoiceNumber,
      externalReference,
      billingDate || null,
    ];
    const { rows: newRows } = await pool.query(sqlInsert, paramsInsert);
    arId = newRows[0].id;
  } else {
    // bank_account_id: só preenche quando estiver vazio (nunca sobrescreve)
    const sqlUpdate = `
      UPDATE ${TB}
      SET
        customer_id  = COALESCE($1, customer_id),
        description  = $2,
        value        = $3,
        amount_paid  = $4,
        due_date     = $5,
        payment_date = $6,
        status       = $7,
        invoice_number = COALESCE(
          NULLIF(TRIM(invoice_number), ''),
          $8
        ),
        document_number = COALESCE(
          NULLIF(TRIM(document_number), ''),
          $9
        ),
        issue_date = COALESCE(issue_date, $10::date),
        bank_account_id = COALESCE(bank_account_id, ${ASAAS_BANK_ACCOUNT_ID_SQL}),
        collection_provider = 'ASAAS',
        updated_at   = now()
      WHERE id = $11;
    `;
    const paramsUpdate = [
      localCustomerId,
      desc,
      val,
      paid,
      due,
      payDt,
      mappedStatus,
      fiscalInvoiceNumber,
      externalReference,
      billingDate || null,
      arId,
    ];
    await pool.query(sqlUpdate, paramsUpdate);
  }

  // Upsert na ponte (raw completo)
  const raw = JSON.stringify(payment);
  const sqlBridgeUpsert = `
    INSERT INTO ${TB_BRIDGE} (
      accounts_receivable_id,
      asaas_payment_id,
      asaas_customer_id,
      asaas_customer_name,
      last_status,
      raw
    ) VALUES ($1,$2,$3,$4,$5,$6)
    ON CONFLICT (asaas_payment_id)
    DO UPDATE SET
      accounts_receivable_id = EXCLUDED.accounts_receivable_id,
      asaas_customer_id      = EXCLUDED.asaas_customer_id,
      asaas_customer_name    = EXCLUDED.asaas_customer_name,
      last_status            = EXCLUDED.last_status,
      raw                    = EXCLUDED.raw,
      updated_at             = now();
  `;
  const paramsBridge = [
    arId,
    asaas_payment_id,
    asaas_customer_id || null,
    asaas_customer_name || null,
    asaas_status || null,
    raw,
  ];
  await pool.query(sqlBridgeUpsert, paramsBridge);

  // ENTRADA no caixa (após a ponte, para identificar a conta como Asaas).
  // Falha aqui não interrompe o sync: sem vínculo criado, o próximo sync
  // tenta de novo (recebimentos a partir de AR_CASH_MOVEMENT_START_DATE).
  try {
    await syncReceivableCashMovement(pool, arId);
  } catch (err) {
    console.error('[AR][upsertFromAsaasPayment] erro ao gerar movimentação de caixa:', {
      accountId: arId,
      asaasPaymentId: asaas_payment_id,
      error: err?.message || err,
    });
  }

  return { arId, linkedExisting };
}

// -------------------------------------------------------------------
// Motivo da falha em linguagem de negócio (a tela mostra este texto).
// O erro técnico vai só para o log (errorDetail).
// -------------------------------------------------------------------
function technicalError(err) {
  return err?.response?.data?.errors?.[0]?.description || err?.message || String(err);
}

export function friendlySyncError(err) {
  const asaasMessage = err?.response?.data?.errors?.[0]?.description;
  const httpStatus = Number(err?.response?.status || 0);
  const constraint = String(err?.constraint || err?.message || '');

  // Erros do banco (Postgres)
  switch (err?.code) {
    case '23505':
      if (/invoice_number/i.test(constraint)) {
        return 'Fatura duplicada: já existe uma conta a receber com este número de fatura.';
      }
      if (/asaas_payment_id/i.test(constraint)) {
        return 'Cobrança duplicada: esta cobrança do Asaas já está em outra conta a receber.';
      }
      return 'Registro duplicado: esta cobrança já existe no ERP.';
    case '23502':
      return /customer/i.test(String(err?.column || err?.message || ''))
        ? 'Cliente não encontrado no ERP para esta cobrança.'
        : 'Faltam dados obrigatórios para criar a conta a receber.';
    case '23503':
      return 'Cadastro relacionado não encontrado no ERP (cliente ou conta bancária).';
    case '23514':
      return 'Dados da cobrança não aceitos pelo ERP (valor, data ou situação inválidos).';
    default:
      break;
  }

  // Erros do Asaas
  if (err?.code === 'ECONNABORTED' || /timeout/i.test(String(err?.message || ''))) {
    return 'O Asaas demorou para responder. Sincronize novamente.';
  }
  if (['ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED'].includes(err?.code)) {
    return 'Sem conexão com o Asaas no momento. Sincronize novamente.';
  }
  if (httpStatus === 404) return 'Cobrança não encontrada no Asaas.';
  if (httpStatus === 401 || httpStatus === 403) return 'Acesso ao Asaas recusado. Confira a chave da integração.';
  if (asaasMessage) return `Asaas: ${asaasMessage}`;

  return 'Não foi possível sincronizar esta cobrança.';
}

// -------------------------------------------------------------------
// SYNC FROM ASAAS
// Só atualiza contas já vinculadas ao Asaas (ponte) que ainda estão
// em aberto no ERP: Pendente ou Vencido. Pagas/canceladas não mudam
// mais, então não são consultadas. Os filtros da tela são ignorados de
// propósito: uma conta vencida fora do período também precisa atualizar.
// -------------------------------------------------------------------
const OPEN_STATUSES = ['PENDING', 'OVERDUE'];

// Cobranças em aberto (Pendente/Vencido) criadas direto no Asaas (tela
// Cobranças Asaas ou site do Asaas) entram como novas contas a receber.
// Renato escolheu importar todas as em aberto (2026-12-14). Para limitar por
// data de criação, defina ASAAS_AR_IMPORT_FROM=AAAA-MM-DD no serviço.
const IMPORT_FROM = String(process.env.ASAAS_AR_IMPORT_FROM || '').trim();
const IMPORT_PAGE_SIZE = 100;
const IMPORT_MAX_PAGES = 50;

/** Cobranças em aberto no Asaas que ainda não têm conta a receber no ERP. */
async function findAsaasChargesToImport() {
  const dateFilter = /^\d{4}-\d{2}-\d{2}$/.test(IMPORT_FROM)
    ? { tipoData: 'dateCreated', dataInicio: IMPORT_FROM }
    : {};

  const payments = [];
  for (const status of OPEN_STATUSES) {
    for (let page = 0; page < IMPORT_MAX_PAGES; page += 1) {
      const result = await asaasApi.listCharges({
        ...dateFilter,
        status,
        limit: IMPORT_PAGE_SIZE,
        offset: page * IMPORT_PAGE_SIZE,
        sort: 'dueDate',
        order: 'asc',
      });
      const data = Array.isArray(result?.data) ? result.data : [];
      payments.push(...data);
      if (!result?.hasMore || !data.length) break;
    }
  }

  const candidates = payments.filter((p) => p?.id && !p.deleted);
  if (!candidates.length) return [];

  const { rows } = await pool.query(
    `SELECT asaas_payment_id FROM ${TB_BRIDGE} WHERE asaas_payment_id = ANY($1::text[])`,
    [candidates.map((p) => p.id)],
  );
  const linked = new Set(rows.map((r) => r.asaas_payment_id));
  return candidates.filter((p) => !linked.has(p.id));
}

async function accountLabelOf(accountsReceivableId) {
  const { rows } = await pool.query(
    `SELECT ar.invoice_number,
            COALESCE(NULLIF(TRIM(c.trade_name), ''), c.legal_name) AS name
       FROM ${TB} ar
       LEFT JOIN ${TB_CUSTOMERS} c ON c.customer_id = ar.customer_id
      WHERE ar.id = $1`,
    [accountsReceivableId],
  );
  return { invoiceNumber: rows[0]?.invoice_number || null, customerName: rows[0]?.name || null };
}

/** Nome do cliente pelo ID do Asaas (cadastro do ERP; senão, o Asaas). Nunca lança. */
async function asaasCustomerNameOf(asaasCustomerId) {
  if (!asaasCustomerId) return null;
  try {
    const { rows } = await pool.query(
      `SELECT COALESCE(NULLIF(TRIM(trade_name), ''), legal_name) AS name
         FROM ${TB_CUSTOMERS} WHERE asaas_id = $1 LIMIT 1`,
      [asaasCustomerId],
    );
    if (rows[0]?.name) return rows[0].name;
    const customer = await asaasApi.getCustomer(asaasCustomerId);
    return customer?.name || customer?.company || null;
  } catch {
    return null;
  }
}

/** onProgress (opcional) recebe { type: 'start', total } e { type: 'item', index, total, item }. */
export async function syncFromAsaas({ onProgress } = {}) {
  let toImport = [];
  let importError = null;
  try {
    toImport = await findAsaasChargesToImport();
  } catch (err) {
    importError = err?.response?.data?.errors?.[0]?.description || err?.message || String(err);
    console.error('[AR][syncFromAsaas] falha ao listar cobranças novas no Asaas:', importError);
  }

  const { rows } = await pool.query(
    `
      SELECT
        ar.id AS accounts_receivable_id,
        b.asaas_payment_id,
        ar.status,
        ar.invoice_number,
        ar.due_date,
        ar.value,
        b.asaas_customer_name
      FROM ${TB} ar
      JOIN ${TB_BRIDGE} b ON b.accounts_receivable_id = ar.id
      WHERE ar.status = ANY($1::text[])
        AND NULLIF(TRIM(b.asaas_payment_id), '') IS NOT NULL
      ORDER BY ar.due_date ASC NULLS LAST, ar.id ASC
    `,
    [OPEN_STATUSES],
  );

  let synced = 0;
  let imported = 0;
  const failed = [];
  const items = [];
  const total = toImport.length + rows.length;
  const report = (event) => {
    try {
      onProgress?.(event);
    } catch {
      // progresso é só informativo: nunca interrompe o sync
    }
  };

  report({ type: 'start', total });

  // 1) Cobranças novas do Asaas → novas contas a receber
  for (const [position, payment] of toImport.entries()) {
    // Mesmo se falhar, a linha mostra a cobrança (descrição, cliente, valor)
    const item = {
      accountsReceivableId: null,
      asaasPaymentId: payment.id,
      invoiceNumber: null,
      description: payment.description || null,
      customerName: await asaasCustomerNameOf(payment.customer),
      dueDate: payment.dueDate,
      value: Number(payment.value || 0),
      statusBefore: null,
      imported: true,
    };

    try {
      const { arId, linkedExisting } = await upsertFromAsaasPayment(payment);
      const account = await accountLabelOf(arId);
      items.push({
        ...item,
        ok: true,
        accountsReceivableId: arId,
        invoiceNumber: account.invoiceNumber,
        customerName: account.customerName || item.customerName,
        linkedExisting,
        statusAfter: mapStatusFromAsaas(payment.status),
      });
      imported += 1;
      synced += 1;
    } catch (err) {
      const error = friendlySyncError(err);
      const errorDetail = technicalError(err);
      failed.push({ ...item, error, errorDetail });
      items.push({ ...item, ok: false, statusAfter: null, error });
    }

    report({ type: 'item', index: position + 1, total, item: items[items.length - 1] });
  }

  // 2) Contas já vinculadas e em aberto → atualiza o status
  for (const [rowPosition, row] of rows.entries()) {
    const position = toImport.length + rowPosition;
    const item = {
      accountsReceivableId: row.accounts_receivable_id,
      asaasPaymentId: row.asaas_payment_id,
      invoiceNumber: row.invoice_number || null,
      customerName: row.asaas_customer_name || null,
      dueDate: row.due_date,
      value: Number(row.value || 0),
      statusBefore: row.status,
    };

    try {
      const payment = await asaasApi.getPayment(row.asaas_payment_id);

      // Cobrança excluída no Asaas continua com o status antigo no payload.
      const effective = payment?.deleted ? { ...payment, status: 'CANCELLED' } : payment;
      await upsertFromAsaasPayment(effective);

      items.push({
        ...item,
        ok: true,
        statusAfter: mapStatusFromAsaas(effective.status),
        dueDate: effective.dueDate || item.dueDate,
        value: Number(effective.value ?? item.value),
      });
      synced += 1;
    } catch (err) {
      const error = friendlySyncError(err);
      const errorDetail = technicalError(err);
      failed.push({ ...item, error, errorDetail });
      items.push({ ...item, ok: false, statusAfter: row.status, error });
    }

    report({ type: 'item', index: position + 1, total, item: items[items.length - 1] });
  }

  if (failed.length) {
    console.error('[AR][syncFromAsaas] falhas ao sincronizar:', failed);
  }

  return { ok: failed.length === 0 && !importError, total, synced, imported, importError, failed, items };
}

// -------------------------------------------------------------------
// VÍNCULO MANUAL: cobrança do Asaas (sem conta no ERP) -> conta existente
// -------------------------------------------------------------------

async function assertPaymentNotLinked(paymentId) {
  const { rows } = await pool.query(
    `SELECT accounts_receivable_id FROM ${TB_BRIDGE} WHERE asaas_payment_id = $1`,
    [paymentId],
  );
  if (rows[0]) {
    const error = new Error(`Esta cobrança já está vinculada à conta #${rows[0].accounts_receivable_id}.`);
    error.status = 409;
    throw error;
  }
}

/** Cobrança do Asaas + contas em aberto que podem recebê-la (mesmo cliente, sem cobrança). */
export async function listAsaasLinkCandidates(paymentId) {
  const id = String(paymentId || '').trim();
  if (!id) {
    const error = new Error('Informe a cobrança do Asaas.');
    error.status = 400;
    throw error;
  }

  await assertPaymentNotLinked(id);
  const payment = await asaasApi.getPayment(id);
  const { customerId, name } = await resolveLocalCustomer(payment?.customer || null, null);

  const fiscalMatch = String(payment?.description || '').match(/NF-e\s+([0-9]+)\s*-\s*Parcela\s+([0-9]+)/i);
  const fiscalInvoiceNumber = fiscalMatch
    ? `${fiscalMatch[1]}/${String(Number(fiscalMatch[2]) || 1).padStart(3, '0')}`
    : null;
  const externalReference = String(payment?.externalReference || '').trim() || null;
  const value = Number(payment?.value || 0);

  // Sem cliente identificado: só contas com a mesma referência, fatura ou valor
  const { rows } = await pool.query(
    `
      SELECT
        ar.id,
        ar.invoice_number,
        ar.description,
        ar.due_date,
        ar.value,
        ar.status,
        ba.name AS bank_name,
        COALESCE(NULLIF(TRIM(c.trade_name), ''), c.legal_name) AS customer_name,
        CASE
          WHEN $2::text IS NOT NULL AND ar.document_number = $2::text THEN 'REFERENCE'
          WHEN $3::text IS NOT NULL AND ar.invoice_number = $3::text THEN 'INVOICE'
          WHEN ROUND(ar.value::numeric, 2) = ROUND($4::numeric, 2) THEN 'VALUE'
          ELSE NULL
        END AS match
      FROM ${TB} ar
      LEFT JOIN ${TB_CUSTOMERS} c ON c.customer_id = ar.customer_id
      LEFT JOIN ${TB_BANK_ACCOUNTS} ba ON ba.id = ar.bank_account_id
      WHERE NOT EXISTS (SELECT 1 FROM ${TB_BRIDGE} b WHERE b.accounts_receivable_id = ar.id)
        AND ar.status IN ('PENDING', 'OVERDUE')
        AND (
          ($1::bigint IS NOT NULL AND ar.customer_id = $1::bigint)
          OR ($1::bigint IS NULL AND (
                ($2::text IS NOT NULL AND ar.document_number = $2::text)
             OR ($3::text IS NOT NULL AND ar.invoice_number = $3::text)
             OR ROUND(ar.value::numeric, 2) = ROUND($4::numeric, 2)
          ))
        )
      ORDER BY
        CASE
          WHEN $2::text IS NOT NULL AND ar.document_number = $2::text THEN 0
          WHEN $3::text IS NOT NULL AND ar.invoice_number = $3::text THEN 1
          WHEN ROUND(ar.value::numeric, 2) = ROUND($4::numeric, 2) THEN 2
          ELSE 3
        END,
        ar.due_date ASC NULLS LAST,
        ar.id ASC
      LIMIT 50
    `,
    [customerId || null, externalReference, fiscalInvoiceNumber, value],
  );

  return {
    payment: {
      id: payment?.id || id,
      description: payment?.description || null,
      value,
      dueDate: payment?.dueDate || null,
      billingType: payment?.billingType || null,
      status: payment?.status || null,
      customerName: name || null,
      customerId: customerId || null,
    },
    candidates: rows.map((row) => ({
      id: row.id,
      invoiceNumber: row.invoice_number,
      description: row.description,
      dueDate: row.due_date,
      value: Number(row.value || 0),
      status: row.status,
      bankName: row.bank_name,
      customerName: row.customer_name,
      match: row.match,
    })),
  };
}

/** Liga a cobrança do Asaas à conta escolhida. Nenhuma conta nova é criada. */
export async function linkAsaasPaymentToReceivable({ paymentId, accountsReceivableId }) {
  const id = String(paymentId || '').trim();
  const arId = Number(accountsReceivableId);

  if (!id || !Number.isSafeInteger(arId) || arId <= 0) {
    const error = new Error('Informe a cobrança do Asaas e a conta a receber.');
    error.status = 400;
    throw error;
  }

  await assertPaymentNotLinked(id);

  const { rows } = await pool.query(
    `
      SELECT ar.id,
             EXISTS (SELECT 1 FROM ${TB_BRIDGE} b WHERE b.accounts_receivable_id = ar.id) AS has_charge
      FROM ${TB} ar
      WHERE ar.id = $1
    `,
    [arId],
  );

  if (!rows[0]) {
    const error = new Error(`Conta a receber #${arId} não encontrada.`);
    error.status = 404;
    throw error;
  }
  if (rows[0].has_charge) {
    const error = new Error(`A conta #${arId} já tem uma cobrança do Asaas vinculada.`);
    error.status = 409;
    throw error;
  }

  const payment = await asaasApi.getPayment(id);
  const effective = payment?.deleted ? { ...payment, status: 'CANCELLED' } : payment;
  const result = await upsertFromAsaasPayment(effective, { targetAccountId: arId });

  return {
    accountsReceivableId: result.arId,
    asaasPaymentId: id,
    status: mapStatusFromAsaas(effective?.status),
  };
}
