// ╔══════════════════════════════════════════════════════════════════════╗
// ║ whatsappAccountsController.js — painel de contas de WhatsApp         ║
// ║ Business por CNPJ (empresas clientes da Consart ERP).                ║
// ║                                                                      ║
// ║ Admin (painel):                                                      ║
// ║   GET    /api/whatsapp/accounts            lista (?q=, ?active=)     ║
// ║   GET    /api/whatsapp/accounts/:id        uma conta                 ║
// ║   POST   /api/whatsapp/accounts            cria                      ║
// ║   PUT    /api/whatsapp/accounts/:id        edita (token vazio=mantém)║
// ║   DELETE /api/whatsapp/accounts/:id        exclui                    ║
// ║   POST   /api/whatsapp/accounts/:id/test   confere o número na Meta  ║
// ║   GET    /api/whatsapp/accounts/customer-lookup?cnpj=  dados do      ║
// ║          cliente Consart com esse CNPJ, para preencher o formulário  ║
// ║                                                                      ║
// ║ API para o resto do ERP:                                             ║
// ║   GET /api/whatsapp/accounts/by-cnpj/:cnpj                           ║
// ║     - usuário logado: dados da conta, sem o token                    ║
// ║     - header X-WhatsApp-Accounts-Key = WHATSAPP_ACCOUNTS_API_KEY:    ║
// ║       devolve também access_token (cópias 00001/00002 enviando)      ║
// ╚══════════════════════════════════════════════════════════════════════╝

import crypto from 'node:crypto';
import pool from '../config/db.js';
import repo from '../repositories/whatsappAccounts/whatsappAccounts.repository.js';
import {
  cnpjDigits,
  isValidCnpjOrCpf,
  sanitizeAccountInput,
  toPublicAccount,
  decryptToken,
} from '../repositories/whatsappAccounts/whatsappAccounts.helpers.js';
import { checkPhoneNumber, getWhatsAppConfig } from '../services/whatsapp/whatsappCloudClient.js';
import { clearWhatsAppAccountCache } from '../services/whatsapp/whatsappAccountResolver.js';

function userId(req) {
  const id = Number(req.user?.user_id ?? req.user?.id);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function parseId(req) {
  const id = Number(req.params.id);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function isUniqueViolation(error) {
  return error?.code === '23505';
}

/** Chave de serviço (cópias de cliente). Comparação em tempo constante. */
export function hasServiceKey(req, env = process.env) {
  const expected = String(env.WHATSAPP_ACCOUNTS_API_KEY || '').trim();
  const given = String(req.get?.('x-whatsapp-accounts-key') || '').trim();
  if (!expected || !given) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function listAccounts(req, res) {
  const active = req.query.active === 'true' ? true : req.query.active === 'false' ? false : null;
  const { rows, total } = await repo.list({
    q: req.query.q, active, limit: req.query.limit, offset: req.query.offset,
  });
  res.json({ ok: true, total, items: rows.map(toPublicAccount) });
}

export async function getAccount(req, res) {
  const id = parseId(req);
  const row = id && await repo.findById(id);
  if (!row) return res.status(404).json({ ok: false, error: 'Conta não encontrada.' });
  res.json({ ok: true, account: toPublicAccount(row) });
}

export async function createAccount(req, res) {
  const { data, errors } = sanitizeAccountInput(req.body || {});
  if (errors.length) return res.status(400).json({ ok: false, error: errors.join(' ') });
  try {
    const row = await repo.create(data, userId(req));
    clearWhatsAppAccountCache();
    res.status(201).json({ ok: true, account: toPublicAccount(row) });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return res.status(409).json({ ok: false, error: 'Já existe uma conta para esse CNPJ.' });
    }
    throw error;
  }
}

export async function updateAccount(req, res) {
  const id = parseId(req);
  if (!id || !await repo.findById(id)) return res.status(404).json({ ok: false, error: 'Conta não encontrada.' });
  const { data, errors } = sanitizeAccountInput(req.body || {}, { partial: true });
  if (errors.length) return res.status(400).json({ ok: false, error: errors.join(' ') });
  if (req.body?.clear_token === true) data.access_token = null;
  try {
    const row = await repo.update(id, data, userId(req));
    clearWhatsAppAccountCache();
    res.json({ ok: true, account: toPublicAccount(row) });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return res.status(409).json({ ok: false, error: 'Já existe uma conta para esse CNPJ.' });
    }
    throw error;
  }
}

export async function deleteAccount(req, res) {
  const id = parseId(req);
  const ok = id && await repo.remove(id);
  if (!ok) return res.status(404).json({ ok: false, error: 'Conta não encontrada.' });
  clearWhatsAppAccountCache();
  res.json({ ok: true });
}

export async function testAccount(req, res) {
  const id = parseId(req);
  const row = id && await repo.findById(id);
  if (!row) return res.status(404).json({ ok: false, error: 'Conta não encontrada.' });
  if (!row.phone_number_id || !row.access_token) {
    return res.status(400).json({ ok: false, error: 'Preencha o Phone Number ID e o token antes de testar.' });
  }
  try {
    const config = {
      ...getWhatsAppConfig(),
      token: decryptToken(row.access_token),
      phoneNumberId: row.phone_number_id,
      configured: true,
    };
    const phone = await checkPhoneNumber({ config });
    const message = `${phone.display_phone_number || ''} ${phone.verified_name ? `(${phone.verified_name})` : ''}`.trim();
    await repo.saveCheck(id, true, message);
    // Guarda o número que a Meta devolveu, se ainda não tinha
    if (!row.display_phone && phone.display_phone_number) {
      await repo.update(id, { display_phone: phone.display_phone_number }, userId(req));
    }
    res.json({ ok: true, phone, message: `Número confirmado na Meta: ${message}` });
  } catch (error) {
    const message = error?.message || String(error);
    await repo.saveCheck(id, false, message).catch(() => {});
    res.status(502).json({ ok: false, error: message });
  }
}

/** Dados do cliente Consart (customersConsart) com esse CNPJ, para o formulário. */
export async function customerLookup(req, res) {
  const cnpj = cnpjDigits(req.query.cnpj);
  if (!isValidCnpjOrCpf(cnpj)) return res.status(400).json({ ok: false, error: 'CNPJ inválido.' });
  try {
    const { rows } = await pool.query(
      `SELECT customer_id, trade_name, legal_name, mobile_number, phone_number
         FROM public."customersConsart"
        WHERE regexp_replace(COALESCE(tax_id, ''), '\\D', '', 'g') = $1
        ORDER BY is_active DESC NULLS LAST, customer_id ASC
        LIMIT 1`,
      [cnpj],
    );
    if (!rows[0]) return res.status(404).json({ ok: false, error: 'Nenhum cliente Consart com esse CNPJ.' });
    res.json({ ok: true, customer: rows[0] });
  } catch (error) {
    console.error('[whatsappAccounts.customerLookup]', error?.message || error);
    res.status(404).json({ ok: false, error: 'Não foi possível buscar o cliente.' });
  }
}

/** API para o ERP: conta pelo CNPJ. Token só com a chave de serviço. */
export async function getByCnpj(req, res) {
  const cnpj = cnpjDigits(req.params.cnpj);
  if (!isValidCnpjOrCpf(cnpj)) return res.status(400).json({ ok: false, error: 'CNPJ inválido.' });
  const row = await repo.findByCnpj(cnpj);
  if (!row) return res.status(404).json({ ok: false, error: 'Nenhuma conta de WhatsApp para esse CNPJ.' });

  const account = toPublicAccount(row);
  if (req.whatsappService) {
    account.access_token = decryptToken(row.access_token) || null;
  }
  res.json({ ok: true, account });
}

export default {
  listAccounts, getAccount, createAccount, updateAccount, deleteAccount,
  testAccount, customerLookup, getByCnpj, hasServiceKey,
};
