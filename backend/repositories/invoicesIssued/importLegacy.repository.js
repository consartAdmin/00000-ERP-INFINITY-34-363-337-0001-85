// ╔══════════════════════════════════════════════════════════════════════╗
// ║ importLegacy.repository.js — CONSART ERP | Notas Fiscais Emitidas    ║
// ║ Importa NF-es emitidas pelo sistema antigo do cliente:               ║
// ║ ✅ pela chave de acesso (situação na SEFAZ via NF-e API Consart)     ║
// ║ ✅ pelo XML (completa cliente, valor e data; guarda o XML)           ║
// ║ source_type = 'IMPORTED'                                             ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { parseStringPromise } from 'xml2js';

import { request } from '../nfeApi/nfeApiClient.repository.js';
import {
  pool,
  TB_INVOICES,
  createAuditLog,
  resolveNfeStatus,
  normalizeUserId,
  rowToInvoice,
} from './_shared.js';
import { create } from './create.repository.js';
import { replaceImportedItems } from './importedItems.repository.js';

export const IMPORTED_SOURCE_TYPE = 'IMPORTED';
export const TB_IMPORTED_XML = 'public."invoicesIssuedImportedXml"';

const onlyDigits = (value) => String(value ?? '').replace(/\D/g, '');

/** CNPJs cujas notas podem ser importadas (padrão: a própria empresa, BH3 34.363.337/0001-85). */
export function allowedIssuerCnpjs() {
  const fromEnv = onlyDigits(process.env.LEGACY_NFE_ISSUER_CNPJS || '')
    ? String(process.env.LEGACY_NFE_ISSUER_CNPJS).split(/[,;\s]+/).map(onlyDigits).filter((c) => c.length === 14)
    : [];
  return fromEnv.length ? fromEnv : ['34363337000185'];
}

/** Extrai as chaves (44 dígitos) de um texto livre, sem repetir. */
export function extractAccessKeys(input) {
  const text = Array.isArray(input) ? input.join('\n') : String(input ?? '');
  const keys = [];
  const invalid = [];
  for (const token of text.split(/[\n,;\t]+/)) {
    const raw = token.trim();
    if (!raw) continue;
    const digits = onlyDigits(raw.replace(/NFe/gi, ''));
    // Aceita várias chaves na mesma linha (separadas por espaço) e chaves com espaços entre os blocos
    if (digits.length && digits.length % 44 === 0) {
      for (let i = 0; i < digits.length; i += 44) {
        const key = digits.slice(i, i + 44);
        if (!keys.includes(key)) keys.push(key);
      }
    } else {
      invalid.push(raw);
    }
  }
  return { keys, invalid };
}

/** Dígito verificador (módulo 11) da chave de acesso. */
export function isValidAccessKey(key) {
  if (!/^\d{44}$/.test(key)) return false;
  let weight = 2;
  let sum = 0;
  for (let i = 42; i >= 0; i -= 1) {
    sum += Number(key[i]) * weight;
    weight = weight === 9 ? 2 : weight + 1;
  }
  const rest = sum % 11;
  const dv = rest < 2 ? 0 : 11 - rest;
  return dv === Number(key[43]);
}

export function decodeAccessKey(key) {
  return {
    uf: key.slice(0, 2),
    issueMonth: `20${key.slice(2, 4)}-${key.slice(4, 6)}`,
    issuerCnpj: key.slice(6, 20),
    model: key.slice(20, 22),
    series: Number(key.slice(22, 25)),
    number: Number(key.slice(25, 34)),
  };
}

let xmlTableReady = null;

export function ensureImportedXmlTable() {
  xmlTableReady ??= pool
    .query(`
      CREATE TABLE IF NOT EXISTS ${TB_IMPORTED_XML} (
        nfe_key     VARCHAR(44) PRIMARY KEY,
        xml         TEXT        NOT NULL,
        file_name   TEXT,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `)
    .catch((err) => {
      xmlTableReady = null;
      throw err;
    });
  return xmlTableReady;
}

/** XML guardado na importação (ou null). Usado pelos downloads de XML/DANFE. */
export async function getImportedXml(accessKey) {
  const key = onlyDigits(accessKey);
  if (key.length !== 44) return null;
  await ensureImportedXmlTable();
  const { rows } = await pool.query(`SELECT xml FROM ${TB_IMPORTED_XML} WHERE nfe_key = $1`, [key]);
  return rows[0]?.xml ?? null;
}

async function findInvoiceByKey(key) {
  const { rows } = await pool.query(
    `SELECT * FROM ${TB_INVOICES} WHERE nfe_key = $1 ORDER BY invoice_id LIMIT 1`,
    [key],
  );
  return rows[0] ?? null;
}

const SITUATION_TO_STATUS = {
  authorized: 'AUTORIZADO',
  cancelled: 'CANCELADO',
  denied: 'DENEGADO',
};

const toDate = (iso) => (iso ? String(iso).slice(0, 10) : null);

/** Consulta a situação da chave na SEFAZ pela NF-e API Consart. */
export async function lookupSituation(key) {
  const res = await request('GET', `/v1/invoices/${key}/situation`);
  if (res.status >= 200 && res.status < 300 && res.data?.situation) return { ok: true, data: res.data };
  const message =
    res.data?.message || res.data?.error || (res.status === 404
      ? 'Empresa não cadastrada na NF-e API Consart ou consulta indisponível.'
      : `NF-e API respondeu ${res.status}.`);
  return { ok: false, status: res.status, error: message };
}

async function patchInvoice(invoice, patch, { userId, operation }) {
  const entries = Object.entries(patch).filter(([, v]) => v !== undefined);
  if (!entries.length) return invoice;
  const sets = entries.map(([col], i) => `${col} = $${i + 2}`);
  const { rows } = await pool.query(
    `UPDATE ${TB_INVOICES} SET ${sets.join(', ')}, updated_at = NOW() WHERE invoice_id = $1 RETURNING *`,
    [invoice.invoice_id, ...entries.map(([, v]) => v)],
  );
  await createAuditLog({
    tabela: 'invoicesIssued',
    register_id: invoice.invoice_id,
    operation,
    user_id: normalizeUserId(userId),
    before: rowToInvoice(invoice),
    after: rowToInvoice(rows[0]),
  });
  return rows[0];
}

async function statusPatch(code) {
  const status = await resolveNfeStatus(code);
  return { nfe_status: status?.code ?? code, nfe_status_id: status?.nfe_status_id ?? null };
}

/* =========================================================================
 * Importação por chave de acesso
 * ========================================================================= */

export async function importByKeys(input, { userId = null, lookup = lookupSituation } = {}) {
  const { keys, invalid } = extractAccessKeys(input);
  const allowed = allowedIssuerCnpjs();
  const results = invalid.map((raw) => ({ key: raw, result: 'error', message: 'Chave deve ter 44 dígitos.' }));

  for (const key of keys) {
    const info = decodeAccessKey(key);
    try {
      if (!isValidAccessKey(key)) throw new Error('Dígito verificador inválido. Confira a chave.');
      if (info.model !== '55') throw new Error(`Chave de modelo ${info.model}; só NF-e (modelo 55).`);
      if (!allowed.includes(info.issuerCnpj)) throw new Error(`Nota emitida por outro CNPJ (${info.issuerCnpj}).`);

      const existing = await findInvoiceByKey(key);
      if (existing && existing.source_type !== IMPORTED_SOURCE_TYPE) {
        results.push({ key, number: info.number, result: 'skipped', message: 'Já está na lista (emitida por este sistema).', invoice_id: existing.invoice_id });
        continue;
      }

      const found = await lookup(key);
      if (!found.ok) throw new Error(found.error);
      const sit = found.data;
      const code = SITUATION_TO_STATUS[sit.situation];
      if (!code) {
        throw new Error(sit.situation === 'not_found'
          ? 'SEFAZ não encontrou esta nota.'
          : `SEFAZ: ${sit.statusCode || ''} ${sit.reason || 'situação desconhecida'}`.trim());
      }

      const fields = {
        nfe_number: info.number,
        nfe_protocol: sit.protocolNumber || null,
        nfe_environment: sit.environment === 'homologation' ? 'homologacao' : 'producao',
        cancelled_at: sit.cancelledAt || null,
        cancellation_reason: code === 'CANCELADO' ? 'Cancelada no sistema anterior (consulta SEFAZ)' : null,
      };

      if (existing) {
        const patch = { ...fields, ...(await statusPatch(code)) };
        if (!existing.issued_at && sit.authorizedAt) {
          patch.issued_at = sit.authorizedAt;
          patch.issued_date = toDate(sit.authorizedAt);
        }
        await patchInvoice(existing, patch, { userId, operation: 'IMPORT_KEY_REFRESH' });
        results.push({ key, number: info.number, result: 'updated', status: code, invoice_id: existing.invoice_id });
        continue;
      }

      const out = await create({
        ...fields,
        source_type: IMPORTED_SOURCE_TYPE,
        nfe_key: key,
        nfe_status: code,
        issued_at: sit.authorizedAt || null,
        issued_date: toDate(sit.authorizedAt),
        total_amount: 0,
      }, { userId });
      results.push({ key, number: info.number, result: 'imported', status: code, invoice_id: out?.invoice?.invoice_id ?? null });
    } catch (err) {
      results.push({ key, number: info.number, result: 'error', message: String(err?.message || err) });
    }
  }

  return summarize(results);
}

/* =========================================================================
 * Importação por XML (nfeProc ou NFe)
 * ========================================================================= */

const first = (v) => (Array.isArray(v) ? v[0] : v);
const textOf = (v) => {
  const x = first(v);
  if (x == null) return null;
  if (typeof x === 'object') return x._ != null ? String(x._).trim() : null;
  return String(x).trim();
};

async function parseXmlDoc(xml) {
  try {
    return await parseStringPromise(xml, { explicitArray: false, tagNameProcessors: [(n) => n.replace(/^.*:/, '')] });
  } catch {
    throw new Error('Arquivo não é um XML válido.');
  }
}

/** Tipo do documento: nfe, event (procEventoNFe), void (inutilização) ou unknown. */
export function detectXmlKind(doc) {
  if (doc?.nfeProc || doc?.NFe) return 'nfe';
  if (doc?.procEventoNFe || doc?.evento) return 'event';
  if (doc?.ProcInutNFe || doc?.procInutNFe || doc?.inutNFe) return 'void';
  return 'unknown';
}

/** Evento de NF-e (procEventoNFe): cancelamento 110111, CC-e 110110... */
export function parseNfeEvent(doc) {
  const proc = doc.procEventoNFe ?? null;
  const inf = (proc ? proc.evento : doc.evento)?.infEvento ?? {};
  const ret = proc?.retEvento?.infEvento ?? null;
  const det = inf.detEvento ?? {};
  return {
    key: onlyDigits(textOf(inf.chNFe)),
    issuerCnpj: onlyDigits(textOf(inf.CNPJ)),
    type: textOf(inf.tpEvento),
    description: textOf(det.descEvento),
    reason: textOf(det.xJust),
    eventAt: textOf(inf.dhEvento),
    registeredAt: ret ? textOf(ret.dhRegEvento) : null,
    statusCode: ret ? textOf(ret.cStat) : null,
    protocol: ret ? textOf(ret.nProt) : null,
  };
}

export async function parseNfeXml(xml) {
  const doc = typeof xml === 'string' ? await parseXmlDoc(xml) : xml;
  const proc = doc.nfeProc ?? null;
  const nfe = proc ? proc.NFe : doc.NFe;
  const inf = nfe?.infNFe;
  if (!inf) throw new Error('XML não é de NF-e (sem infNFe).');

  const key = onlyDigits(inf.$?.Id);
  const ide = inf.ide ?? {};
  const emit = inf.emit ?? {};
  const dest = inf.dest ?? {};
  const tot = inf.total?.ICMSTot ?? {};
  const infProt = proc?.protNFe?.infProt ?? null;

  return {
    key,
    model: textOf(ide.mod),
    number: Number(textOf(ide.nNF) || 0) || null,
    issuedAt: textOf(ide.dhEmi) || textOf(ide.dEmi),
    environment: textOf(ide.tpAmb) === '2' ? 'homologacao' : 'producao',
    issuerCnpj: onlyDigits(textOf(emit.CNPJ)),
    customerName: textOf(dest.xNome),
    customerTaxId: onlyDigits(textOf(dest.CNPJ) || textOf(dest.CPF)) || null,
    customerEmail: textOf(dest.email),
    total: Number(textOf(tot.vNF) || 0),
    protocol: infProt ? textOf(infProt.nProt) : null,
    protocolStatus: infProt ? textOf(infProt.cStat) : null,
    authorizedAt: infProt ? textOf(infProt.dhRecbto) : null,
  };
}

/** Itens (det/prod) de uma NF-e em XML: código, EAN, descrição, unidade, qtd, preço e desconto. */
export async function parseNfeItems(xml) {
  const doc = typeof xml === 'string' ? await parseXmlDoc(xml) : xml;
  const proc = doc.nfeProc ?? null;
  const inf = (proc ? proc.NFe : doc.NFe)?.infNFe;
  if (!inf) return [];
  const dets = Array.isArray(inf.det) ? inf.det : inf.det ? [inf.det] : [];
  const num = (v) => {
    const n = Number(textOf(v) || 0);
    return Number.isFinite(n) ? n : 0;
  };
  const ean = (v) => {
    const digits = onlyDigits(textOf(v));
    return digits.length >= 8 ? digits : null;
  };
  return dets.map((det, index) => {
    const prod = det?.prod ?? {};
    return {
      itemNumber: Number(det?.$?.nItem) || index + 1,
      code: textOf(prod.cProd) || null,
      barcode: ean(prod.cEAN) || ean(prod.cEANTrib),
      description: textOf(prod.xProd) || null,
      unit: textOf(prod.uCom) || null,
      quantity: num(prod.qCom),
      unitPrice: num(prod.vUnCom),
      total: num(prod.vProd),
      discount: num(prod.vDesc),
    };
  });
}

/**
 * files: [{ originalname, buffer }]. Cria a nota se não existir; se já existe (importada pela chave),
 * completa cliente, valor e data. Guarda o XML para os downloads.
 */
export async function importByXmlFiles(files, { userId = null } = {}) {
  await ensureImportedXmlTable();
  const allowed = allowedIssuerCnpjs();
  const results = [];

  // Lê e classifica tudo primeiro: notas antes dos eventos, para o cancelamento achar a nota
  const docs = [];
  for (const file of files || []) {
    const name = file?.originalname || 'arquivo.xml';
    try {
      const xml = file.buffer.toString('utf8').replace(/^\uFEFF/, '');
      const doc = await parseXmlDoc(xml);
      docs.push({ name, xml, doc, kind: detectXmlKind(doc) });
    } catch (err) {
      results.push({ file: name, result: 'error', message: String(err?.message || err) });
    }
  }
  const order = { nfe: 0, event: 1, void: 2, unknown: 3 };
  docs.sort((a, b) => order[a.kind] - order[b.kind]);

  for (const { name, xml, doc, kind } of docs) {
    try {
      if (kind === 'void') {
        results.push({ file: name, result: 'skipped', message: 'Inutilização de numeração (não é nota), ignorada.' });
        continue;
      }
      if (kind === 'unknown') throw new Error('XML não é de NF-e nem de evento de NF-e.');
      if (kind === 'event') {
        results.push({ file: name, ...(await applyEvent(parseNfeEvent(doc), { allowed, userId })) });
        continue;
      }

      const nf = await parseNfeXml(doc);
      if (nf.key.length !== 44) throw new Error('XML sem chave de acesso.');
      if (nf.model && nf.model !== '55') throw new Error(`Modelo ${nf.model}; só NF-e (modelo 55).`);
      if (!allowed.includes(nf.issuerCnpj)) throw new Error(`Nota emitida por outro CNPJ (${nf.issuerCnpj || '?'}).`);

      const existing = await findInvoiceByKey(nf.key);
      if (existing && existing.source_type !== IMPORTED_SOURCE_TYPE) {
        results.push({ file: name, key: nf.key, number: nf.number, result: 'skipped', message: 'Já está na lista (emitida por este sistema).', invoice_id: existing.invoice_id });
        continue;
      }

      await pool.query(
        `INSERT INTO ${TB_IMPORTED_XML} (nfe_key, xml, file_name) VALUES ($1, $2, $3)
         ON CONFLICT (nfe_key) DO UPDATE SET xml = EXCLUDED.xml, file_name = EXCLUDED.file_name, updated_at = NOW()`,
        [nf.key, xml, name],
      );

      const issuedAt = nf.authorizedAt || nf.issuedAt || null;
      const details = {
        nfe_number: nf.number,
        customer_name: nf.customerName,
        customer_tax_id: nf.customerTaxId,
        customer_email: nf.customerEmail,
        total_amount: Number.isFinite(nf.total) ? Number(nf.total.toFixed(2)) : 0,
        nfe_environment: nf.environment,
      };

      if (existing) {
        const patch = { ...details };
        if (!existing.nfe_protocol && nf.protocol) patch.nfe_protocol = nf.protocol;
        if (!existing.issued_at && issuedAt) {
          patch.issued_at = issuedAt;
          patch.issued_date = toDate(issuedAt);
        }
        await patchInvoice(existing, patch, { userId, operation: 'IMPORT_XML_COMPLETE' });
        await syncItemsQuietly(existing.invoice_id, xml);
        results.push({ file: name, key: nf.key, number: nf.number, result: 'updated', invoice_id: existing.invoice_id });
        continue;
      }

      // O protocolo do XML diz se foi autorizada; cancelamentos vêm nos XMLs de evento (110111)
      const code = ['100', '150'].includes(nf.protocolStatus) ? 'AUTORIZADO'
        : ['110', '205', '301', '302', '303'].includes(nf.protocolStatus) ? 'DENEGADO'
          : 'PENDENTE';
      const out = await create({
        ...details,
        source_type: IMPORTED_SOURCE_TYPE,
        nfe_key: nf.key,
        nfe_status: code,
        nfe_protocol: nf.protocol,
        issued_at: issuedAt,
        issued_date: toDate(issuedAt),
      }, { userId });
      await syncItemsQuietly(out?.invoice?.invoice_id, xml);
      results.push({ file: name, key: nf.key, number: nf.number, result: 'imported', status: code, invoice_id: out?.invoice?.invoice_id ?? null });
    } catch (err) {
      results.push({ file: name, result: 'error', message: String(err?.message || err) });
    }
  }

  return summarize(results);
}

// Itens da nota para o Relatório de Vendas; falha aqui não impede a importação
// (o relatório refaz a leitura dos XMLs que ficaram sem itens).
async function syncItemsQuietly(invoiceId, xml) {
  if (!invoiceId) return;
  try {
    await replaceImportedItems(invoiceId, await parseNfeItems(xml));
  } catch (err) {
    console.error('[IMPORT LEGACY NFE][ITENS]', { invoiceId, error: err?.message || err });
  }
}

const EVENT_OK = ['135', '136', '155'];

async function applyEvent(ev, { allowed, userId }) {
  const base = { key: ev.key, number: ev.key ? decodeAccessKey(ev.key).number : null };
  if (ev.key.length !== 44) return { ...base, result: 'error', message: 'Evento sem chave da NF-e.' };
  if (!allowed.includes(ev.issuerCnpj || ev.key.slice(6, 20))) {
    return { ...base, result: 'error', message: 'Evento de nota de outro CNPJ.' };
  }
  if (ev.type !== '110111') {
    return { ...base, result: 'skipped', message: `Evento ${ev.description || ev.type} (só cancelamento altera a nota).` };
  }
  if (ev.statusCode && !EVENT_OK.includes(ev.statusCode)) {
    return { ...base, result: 'skipped', message: `Cancelamento não homologado (SEFAZ ${ev.statusCode}).` };
  }
  const invoice = await findInvoiceByKey(ev.key);
  if (!invoice) {
    return { ...base, result: 'error', message: 'Cancelamento de nota que não está na lista. Envie também o XML da nota.' };
  }
  if (invoice.source_type !== IMPORTED_SOURCE_TYPE) {
    return { ...base, result: 'skipped', message: 'Nota emitida por este sistema; cancelamento não alterado.' };
  }
  const cancelledAt = ev.registeredAt || ev.eventAt || null;
  await patchInvoice(invoice, {
    ...(await statusPatch('CANCELADO')),
    cancelled_at: cancelledAt,
    cancellation_reason: ev.reason || 'Cancelada no sistema anterior',
  }, { userId, operation: 'IMPORT_XML_CANCEL' });
  return { ...base, result: 'updated', status: 'CANCELADO', message: 'Cancelamento aplicado.', invoice_id: invoice.invoice_id };
}

function summarize(results) {
  const count = (r) => results.filter((x) => x.result === r).length;
  return {
    ok: true,
    imported: count('imported'),
    updated: count('updated'),
    skipped: count('skipped'),
    errors: count('error'),
    results,
  };
}

export default {
  importByKeys,
  importByXmlFiles,
  getImportedXml,
  extractAccessKeys,
  isValidAccessKey,
  parseNfeXml,
};
