// ╔══════════════════════════════════════════════════════════════════════╗
// ║ documentNumbering.service.js — Próximo número + prefixo por módulo  ║
// ║ Tabela: public."documentNumbering" (criada sozinha no 1º uso)       ║
// ║                                                                      ║
// ║ Regra de ouro: nunca gerar nem aceitar um número que já existe.     ║
// ║ - serial: próximo > MAX(pk); grava com setval na sequence da PK.    ║
// ║ - text:   próximo > maior número já usado com o mesmo prefixo, e    ║
// ║           a geração confere de novo na hora (trava por módulo).     ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import {
  DOCUMENT_NUMBERING_MODULES,
  DOCUMENT_NUMBERING_KEYS,
  getModuleDef,
} from './documentNumbering.registry.js';

const TB = 'public."documentNumbering"';
const YEAR_TOKEN = '{ANO}';
const MAX_PREFIX = 15;
const MAX_DIGITS = 10;
const MAX_NUMBER = 999999999999;
const FORMATS_TTL_MS = 30_000;

let schemaReady = null;
let formatsCache = { at: 0, data: null };

// ──────────────────────────────────────────────────────────────────────
// Schema
// ──────────────────────────────────────────────────────────────────────
export function ensureDocumentNumberingSchema() {
  if (!schemaReady) {
    schemaReady = pool.query(`
      CREATE TABLE IF NOT EXISTS ${TB} (
        module_key   text PRIMARY KEY,
        enabled      boolean NOT NULL DEFAULT true,
        use_prefix   boolean NOT NULL DEFAULT false,
        prefix       text NOT NULL DEFAULT '',
        digits       integer NOT NULL DEFAULT 0,
        next_number  bigint NULL,
        seq_year     integer NULL,
        updated_at   timestamp without time zone NOT NULL DEFAULT now(),
        updated_by   text NULL
      );
    `).catch((err) => {
      schemaReady = null;
      throw err;
    });
  }
  return schemaReady;
}

// ──────────────────────────────────────────────────────────────────────
// Helpers de formato
// ──────────────────────────────────────────────────────────────────────
const currentYear = () => new Date().getFullYear();

function httpError(status, message, extra = {}) {
  const err = new Error(message);
  err.status = status;
  Object.assign(err, extra);
  return err;
}

export function resolvePrefix(prefix, usePrefix = true, year = currentYear()) {
  if (!usePrefix) return '';
  return String(prefix || '').split(YEAR_TOKEN).join(String(year));
}

export function formatNumber(n, { use_prefix = false, prefix = '', digits = 0 } = {}, year = currentYear()) {
  const num = String(Math.trunc(Number(n)));
  const d = Math.max(0, Math.min(MAX_DIGITS, Number(digits) || 0));
  return resolvePrefix(prefix, use_prefix, year) + (d ? num.padStart(d, '0') : num);
}

function normalizeInput(def, body = {}) {
  const usePrefix = body.use_prefix === true || body.use_prefix === 'true' || body.use_prefix === 1;
  const prefix = usePrefix ? String(body.prefix ?? '').replace(/\s+/g, ' ').trim() : '';
  const digits = Math.trunc(Number(body.digits ?? 0));
  const enabled = def.optional ? (body.enabled === true || body.enabled === 'true' || body.enabled === 1) : true;
  const nextRaw = String(body.next_number ?? '').replace(/\D/g, '');
  const next = nextRaw ? Number(nextRaw) : null;

  if (usePrefix && !prefix) throw httpError(400, 'Escreva o prefixo ou desmarque "Usar prefixo".');
  if (prefix.length > MAX_PREFIX) throw httpError(400, `O prefixo pode ter no máximo ${MAX_PREFIX} caracteres.`);
  if (!/^[A-Za-z0-9À-ÿ\-/._#]*$/.test(prefix.split(YEAR_TOKEN).join(''))) {
    throw httpError(400, 'Use no prefixo só letras, números e os sinais - / . _ # (sem espaço).');
  }
  if (def.kind === 'serial' && prefix.includes(YEAR_TOKEN)) {
    throw httpError(400, `{ANO} não pode ser usado em ${def.label}: o número não recomeça por ano.`);
  }
  if (/[0-9]$/.test(resolvePrefix(prefix, usePrefix)) && !digits) {
    throw httpError(400, 'Prefixo terminando em número precisa de um separador (ex.: - ou /) ou de dígitos fixos.');
  }
  if (!Number.isInteger(digits) || digits < 0 || digits > MAX_DIGITS) {
    throw httpError(400, `Dígitos deve ser de 0 a ${MAX_DIGITS}.`);
  }
  if (next !== null && (!Number.isSafeInteger(next) || next < 1 || next > MAX_NUMBER)) {
    throw httpError(400, 'Próximo número inválido.');
  }
  if (next !== null && digits && String(next).length > digits) {
    throw httpError(400, `O próximo número (${next}) tem mais dígitos que os ${digits} escolhidos.`);
  }
  return { enabled, use_prefix: usePrefix, prefix, digits, next_number: next };
}

// ──────────────────────────────────────────────────────────────────────
// Leitura do banco
// ──────────────────────────────────────────────────────────────────────
async function tableExists(db, def) {
  const { rows } = await db.query('SELECT to_regclass($1) AS t', [def.table]);
  return !!rows[0]?.t;
}

async function readConfig(db, key, { forUpdate = false } = {}) {
  const { rows } = await db.query(
    `SELECT module_key, enabled, use_prefix, prefix, digits, next_number, seq_year, updated_at, updated_by
       FROM ${TB} WHERE module_key = $1 ${forUpdate ? 'FOR UPDATE' : ''}`,
    [key],
  );
  if (!rows[0]) return null;
  const r = rows[0];
  return {
    ...r,
    digits: Number(r.digits) || 0,
    next_number: r.next_number == null ? null : Number(r.next_number),
    seq_year: r.seq_year == null ? null : Number(r.seq_year),
  };
}

/** Maior PK (serial) ou maior sequência já usada com o prefixo (text). */
async function lastUsed(db, def, resolvedPrefix = '') {
  if (!(await tableExists(db, def))) return 0;
  if (def.kind === 'serial') {
    const { rows } = await db.query(`SELECT COALESCE(MAX(${def.column}), 0)::bigint AS m FROM ${def.table}`);
    return Number(rows[0]?.m) || 0;
  }
  const { rows } = await db.query(
    `SELECT COALESCE(MAX(substr(${def.column}, $2::int + 1)::numeric), 0) AS m
       FROM ${def.table}
      WHERE ${def.column} IS NOT NULL
        AND left(${def.column}, $2::int) = $1
        AND substr(${def.column}, $2::int + 1) ~ '^[0-9]{1,15}$'`,
    [resolvedPrefix, resolvedPrefix.length],
  );
  return Number(rows[0]?.m) || 0;
}

async function serialSequence(db, def) {
  const { rows } = await db.query('SELECT pg_get_serial_sequence($1, $2) AS s', [def.table, def.column]);
  return rows[0]?.s || null;
}

async function serialNextValue(db, def) {
  const seq = await serialSequence(db, def);
  if (!seq) return null;
  const { rows } = await db.query(`SELECT last_value, is_called FROM ${seq}`);
  const r = rows[0];
  if (!r) return null;
  return r.is_called ? Number(r.last_value) + 1 : Number(r.last_value);
}

async function valueExists(db, def, value) {
  if (!(await tableExists(db, def))) return false;
  const { rowCount } = await db.query(`SELECT 1 FROM ${def.table} WHERE ${def.column} = $1 LIMIT 1`, [value]);
  return rowCount > 0;
}

function effectiveFormat(def, cfg) {
  if (cfg) return { use_prefix: !!cfg.use_prefix, prefix: cfg.prefix || '', digits: cfg.digits || 0 };
  if (def.legacy) return { ...def.legacy };
  return { use_prefix: false, prefix: '', digits: 0 };
}

function storedNextFor(cfg, fmt, year) {
  if (!cfg?.next_number) return 0;
  if (String(fmt.prefix || '').includes(YEAR_TOKEN) && fmt.use_prefix && cfg.seq_year !== year) return 0;
  return cfg.next_number;
}

// ──────────────────────────────────────────────────────────────────────
// Visão de um módulo (tela ⚙)
// ──────────────────────────────────────────────────────────────────────
async function describe(db, def) {
  const cfg = await readConfig(db, def.key);
  const fmt = effectiveFormat(def, cfg);
  const year = currentYear();
  const exists = await tableExists(db, def);
  const last = exists ? await lastUsed(db, def, def.kind === 'text' ? resolvePrefix(fmt.prefix, fmt.use_prefix, year) : '') : 0;

  let next;
  if (def.kind === 'serial') {
    const seqNext = exists ? await serialNextValue(db, def) : null;
    next = Math.max(seqNext || 1, last + 1);
  } else {
    next = Math.max(storedNextFor(cfg, fmt, year), last + 1);
  }

  const active = def.kind === 'serial' || !def.optional || !!cfg?.enabled;
  return {
    key: def.key,
    label: def.label,
    one: def.one,
    kind: def.kind,
    optional: !!def.optional,
    hint: def.hint || '',
    available: exists,
    configured: !!cfg,
    enabled: def.optional ? !!cfg?.enabled : true,
    active,
    use_prefix: fmt.use_prefix,
    prefix: fmt.prefix,
    digits: fmt.digits,
    last_used: last,
    last_used_label: last ? formatNumber(last, fmt, year) : '',
    min_next: last + 1,
    next_number: next,
    preview: active ? formatNumber(next, fmt, year) : '',
    updated_at: cfg?.updated_at || null,
    updated_by: cfg?.updated_by || null,
  };
}

export async function listDocumentNumbering() {
  await ensureDocumentNumberingSchema();
  const out = [];
  for (const key of DOCUMENT_NUMBERING_KEYS) {
    out.push(await describe(pool, DOCUMENT_NUMBERING_MODULES[key]));
  }
  return out;
}

export async function getDocumentNumbering(key) {
  const def = getModuleDef(key);
  if (!def) throw httpError(404, 'Módulo de numeração não encontrado.');
  await ensureDocumentNumberingSchema();
  return describe(pool, def);
}

/** Confere um número antes de salvar (aviso ao vivo no modal). */
export async function checkDocumentNumbering(key, body = {}) {
  const def = getModuleDef(key);
  if (!def) throw httpError(404, 'Módulo de numeração não encontrado.');
  await ensureDocumentNumberingSchema();
  const input = normalizeInput(def, { ...body, enabled: true });
  const year = currentYear();
  const resolved = def.kind === 'text' ? resolvePrefix(input.prefix, input.use_prefix, year) : '';
  const last = await lastUsed(pool, def, resolved);
  const next = input.next_number;
  let exists = false;
  if (next) {
    exists = def.kind === 'serial'
      ? (await pool.query(`SELECT 1 FROM ${def.table} WHERE ${def.column} = $1 LIMIT 1`, [next]).catch(() => ({ rowCount: 0 }))).rowCount > 0
      : await valueExists(pool, def, formatNumber(next, input, year));
  }
  return {
    ok: !!next && next > last && !exists,
    exists,
    last_used: last,
    last_used_label: last ? formatNumber(last, input, year) : '',
    min_next: last + 1,
    preview: next ? formatNumber(next, input, year) : '',
  };
}

// ──────────────────────────────────────────────────────────────────────
// Salvar (⚙)
// ──────────────────────────────────────────────────────────────────────
export async function saveDocumentNumbering(key, body = {}, user = null) {
  const def = getModuleDef(key);
  if (!def) throw httpError(404, 'Módulo de numeração não encontrado.');
  await ensureDocumentNumberingSchema();
  const input = normalizeInput(def, body);
  const year = currentYear();
  const userName = user?.name || user?.username || user?.email || (user?.user_id != null ? String(user.user_id) : null);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`documentNumbering:${def.key}`]);
    if (!(await tableExists(client, def))) throw httpError(400, `${def.label}: tabela ainda não existe neste banco.`);

    const resolved = def.kind === 'text' ? resolvePrefix(input.prefix, input.use_prefix, year) : '';
    const last = await lastUsed(client, def, resolved);
    let next = input.next_number;

    if (def.kind === 'serial') {
      if (!next) next = Math.max((await serialNextValue(client, def)) || 1, last + 1);
      if (next <= last) {
        throw httpError(409, `O ${def.one} ${next} já existe ou fica abaixo do último usado (${last}). O próximo precisa ser ${last + 1} ou maior.`, { code: 'NUMBER_IN_USE', min_next: last + 1, last_used: last });
      }
      const seq = await serialSequence(client, def);
      if (!seq) throw httpError(400, `${def.label}: a numeração deste banco não usa sequência, não dá para mudar o próximo número.`);
      await client.query('SELECT setval($1::regclass, $2::bigint, false)', [seq, next]);
    } else {
      if (!next) next = last + 1;
      const value = formatNumber(next, input, year);
      if (next <= last || await valueExists(client, def, value)) {
        throw httpError(409, `O número ${value} já existe ou fica abaixo do último usado (${last ? formatNumber(last, input, year) : 'nenhum'}). O próximo precisa ser ${last + 1} ou maior.`, { code: 'NUMBER_IN_USE', min_next: last + 1, last_used: last });
      }
    }

    await client.query(
      `INSERT INTO ${TB} (module_key, enabled, use_prefix, prefix, digits, next_number, seq_year, updated_at, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, now(), $8)
       ON CONFLICT (module_key) DO UPDATE SET
         enabled = EXCLUDED.enabled, use_prefix = EXCLUDED.use_prefix, prefix = EXCLUDED.prefix,
         digits = EXCLUDED.digits, next_number = EXCLUDED.next_number, seq_year = EXCLUDED.seq_year,
         updated_at = now(), updated_by = EXCLUDED.updated_by`,
      [def.key, input.enabled, input.use_prefix, input.prefix, input.digits, next, year, userName],
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  formatsCache = { at: 0, data: null };
  return getDocumentNumbering(def.key);
}

// ──────────────────────────────────────────────────────────────────────
// Geração (kind 'text')
// ──────────────────────────────────────────────────────────────────────
/**
 * Próximo número formatado do módulo, ou null quando a numeração automática
 * não está ligada (Contas a Receber/Pagar sem ⚙ salva). Passe o client da
 * transação do INSERT para a trava valer até o COMMIT.
 */
export async function nextDocumentNumber(key, { client = null } = {}) {
  const def = getModuleDef(key);
  if (!def || def.kind !== 'text') throw new Error(`documentNumbering: módulo inválido ${key}`);
  await ensureDocumentNumberingSchema();

  const own = !client;
  const db = client || await pool.connect();
  try {
    if (own) await db.query('BEGIN');
    await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`documentNumbering:${def.key}`]);
    const cfg = await readConfig(db, def.key, { forUpdate: true });
    if (def.optional && !cfg?.enabled) {
      if (own) await db.query('COMMIT');
      return null;
    }
    const fmt = effectiveFormat(def, cfg);
    const year = currentYear();
    const last = await lastUsed(db, def, resolvePrefix(fmt.prefix, fmt.use_prefix, year));
    let n = Math.max(storedNextFor(cfg, fmt, year), last + 1, 1);
    let value = formatNumber(n, fmt, year);
    // Segurança extra: pula qualquer número que já exista (ex.: digitado à mão)
    for (let i = 0; i < 1000 && await valueExists(db, def, value); i += 1) {
      n += 1;
      value = formatNumber(n, fmt, year);
    }
    if (cfg) {
      await db.query(
        `UPDATE ${TB} SET next_number = $2, seq_year = $3 WHERE module_key = $1`,
        [def.key, n + 1, year],
      );
    }
    if (own) await db.query('COMMIT');
    return value;
  } catch (err) {
    if (own) await db.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    if (own) db.release();
  }
}

// ──────────────────────────────────────────────────────────────────────
// Exibição (kind 'serial'): prefixo só na tela/PDF
// ──────────────────────────────────────────────────────────────────────
/** { BUDGETS: { use_prefix, prefix, digits }, ... } — só módulos serial com ⚙ salva. */
export async function getDisplayFormats({ refresh = false } = {}) {
  if (!refresh && formatsCache.data && Date.now() - formatsCache.at < FORMATS_TTL_MS) return formatsCache.data;
  const data = {};
  try {
    await ensureDocumentNumberingSchema();
    const { rows } = await pool.query(`SELECT module_key, use_prefix, prefix, digits FROM ${TB}`);
    for (const r of rows) {
      const def = getModuleDef(r.module_key);
      if (!def || def.kind !== 'serial') continue;
      data[def.key] = { use_prefix: !!r.use_prefix, prefix: r.prefix || '', digits: Number(r.digits) || 0 };
    }
  } catch (err) {
    console.error('[documentNumbering] formatos indisponíveis:', err?.message || err);
  }
  formatsCache = { at: Date.now(), data };
  return data;
}

export function formatSerialSync(formats, key, id) {
  if (id === null || id === undefined || id === '') return '';
  const fmt = formats?.[key];
  if (!fmt) return String(id);
  const n = Number(id);
  return Number.isFinite(n) ? formatNumber(n, fmt) : String(id);
}

/** Acrescenta display_number nas linhas (não mexe no id). */
export async function decorateDisplayNumber(rows, key, idField) {
  const list = Array.isArray(rows) ? rows : (rows ? [rows] : []);
  if (!list.length) return rows;
  const formats = await getDisplayFormats();
  for (const row of list) {
    if (row && typeof row === 'object' && row[idField] != null) {
      row.display_number = formatSerialSync(formats, key, row[idField]);
    }
  }
  return rows;
}

/** "ORC-001875" / "orc1875" / "001875" → "1875" para a busca por número. */
export async function stripDisplayPrefix(key, q) {
  const raw = String(q ?? '').trim();
  if (!raw) return raw;
  const fmt = (await getDisplayFormats())[key];
  let rest = raw;
  if (fmt?.use_prefix && fmt.prefix && rest.toLowerCase().startsWith(fmt.prefix.toLowerCase())) {
    rest = rest.slice(fmt.prefix.length).trim();
  }
  if (/^0*\d+$/.test(rest) && rest !== raw) return String(Number(rest));
  if (fmt?.digits && /^0+\d+$/.test(rest)) return String(Number(rest));
  return raw;
}

export default {
  ensureDocumentNumberingSchema,
  listDocumentNumbering,
  getDocumentNumbering,
  checkDocumentNumbering,
  saveDocumentNumbering,
  nextDocumentNumber,
  getDisplayFormats,
  formatSerialSync,
  decorateDisplayNumber,
  stripDisplayPrefix,
  formatNumber,
};
