// ╔══════════════════════════════════════════════════════════════════════╗
// ║ implantacaoScripts.repository.js — Implantação > Scripts do banco   ║
// ║ (Consart ERP) Monta o .sql para preparar o banco de um cliente novo ║
// ║ a partir de um banco do ERP (menu, Funcionalidades, cadastros       ║
// ║ padrão, estoque dos produtos, trava dos jobs). Roda mais de 1 vez.  ║
// ║ Tabelas próprias (banco consart): implantacaoScripts (histórico) e  ║
// ║ implantacaoScriptModels (modelos salvos), criadas no 1º uso.        ║
// ║ Nunca leva dados de movimento (clientes, produtos, vendas) nem      ║
// ║ usuários/senhas: só configuração.                                   ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pg from 'pg';
import pool from '../../config/db.js';

const { Pool } = pg;

const T_MENU = 'public."moduleSystem"';
const T_HIST = 'public."implantacaoScripts"';
const T_MODELS = 'public."implantacaoScriptModels"';

// Cadastros padrão que podem ir no script (só configuração).
// on = já vem marcado. Tabela que não existe neste banco não aparece.
export const STANDARD_TABLES = Object.freeze([
  { key: 'accessProfiles', title: 'Perfis de acesso', on: true },
  { key: 'paymentMethods', title: 'Formas de pagamento', on: true },
  { key: 'paymentForms', title: 'Meios de pagamento (NF-e)', on: true },
  { key: 'cashDocumentTypes', title: 'Tipos de documento', on: true },
  { key: 'chartOfAccounts', title: 'Plano de contas', on: true },
  { key: 'cashCategories', title: 'Categorias do caixa', on: true },
  { key: 'cashSubcategories', title: 'Subcategorias do caixa', on: true },
  { key: 'debtsTypes', title: 'Tipos de compromissos financeiros', on: true },
  { key: 'banks', title: 'Bancos', on: true },
  { key: 'customerStatusTypes', title: 'Status de clientes', on: true },
  { key: 'customerSegments', title: 'Segmentos de cliente', on: true },
  { key: 'customerSubSegments', title: 'Subsegmentos de cliente', on: true },
  { key: 'crmDealsStages', title: 'Etapas do CRM', on: true },
  { key: 'crmLossReasons', title: 'Motivos de perda do CRM', on: true },
  { key: 'crmLeadSources', title: 'Origens de lead do CRM', on: true },
  { key: 'ordersKanbanColumns', title: 'Colunas do Kanban de pedidos', on: true },
  { key: 'units', title: 'Unidades de medida', on: true },
  { key: 'grades', title: 'Grades', on: false },
  { key: 'taxRegimes', title: 'Regimes tributários', on: true },
  { key: 'productsFiscalOrigins', title: 'Origens fiscais do produto', on: true },
  { key: 'nfeOperationTypes', title: 'Tipos de operação NF-e', on: true },
  { key: 'fiscalProfile', title: 'Perfil fiscal', on: false },
  { key: 'fiscalClassification', title: 'Classificação fiscal', on: false },
  { key: 'ibgeLocations', title: 'UFs e cidades IBGE', on: true },
  { key: 'labelParameters', title: 'Parâmetros de etiquetas', on: true },
  { key: 'labelPrintModels', title: 'Modelos de etiqueta de localização', on: false },
  { key: 'labelPrintConfig', title: 'Parâmetros etiqueta localização', on: false },
  { key: 'budgetSettings', title: 'Parâmetros globais do orçamento', on: false },
  { key: 'employeesDepartments', title: 'Departamentos (R.H)', on: false },
  { key: 'employeesPositions', title: 'Cargos (R.H)', on: false },
]);

const qi = (name) => `"${String(name).replace(/"/g, '""')}"`;
const tbl = (name) => `public.${qi(name)}`;

/** Literal SQL de um valor JS (texto, número, booleano, data, JSON). */
function lit(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  if (typeof v === 'bigint') return String(v);
  if (v instanceof Date) return `'${v.toISOString()}'`;
  if (typeof v === 'object') return `'${JSON.stringify(v).replace(/'/g, "''")}'`;
  return `'${String(v).replace(/'/g, "''")}'`;
}

/** Literal JSONB (sempre com ::jsonb, inclusive dentro de INSERT ... SELECT). */
function litJson(v) {
  if (v === null || v === undefined) return 'NULL';
  return `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;
}

let ensured = false;
export async function ensureTables() {
  if (ensured) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${T_HIST} (
      id              BIGSERIAL PRIMARY KEY,
      client_name     VARCHAR(150) NOT NULL,
      model_name      VARCHAR(100) NULL,
      source_db       VARCHAR(100) NULL,
      selection       JSONB        NOT NULL DEFAULT '{}'::jsonb,
      summary         JSONB        NOT NULL DEFAULT '{}'::jsonb,
      lines           INTEGER      NOT NULL DEFAULT 0,
      created_by_id   BIGINT       NULL,
      created_by_name VARCHAR(150) NULL,
      created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
    );
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${T_MODELS} (
      id         BIGSERIAL PRIMARY KEY,
      name       VARCHAR(100) NOT NULL,
      selection  JSONB        NOT NULL DEFAULT '{}'::jsonb,
      updated_by VARCHAR(150) NULL,
      updated_at TIMESTAMPTZ  NOT NULL DEFAULT now()
    );
  `);
  await pool.query(`ALTER TABLE ${T_HIST} ADD COLUMN IF NOT EXISTS source_db VARCHAR(100) NULL;`);
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_implantacaoScriptModels_name ON ${T_MODELS} (lower(name));`);
  ensured = true;
}


/* ───────────────────────── Banco de origem (ERP) ───────────────────────── */
// O menu, as Funcionalidades e os cadastros padrão vêm de um banco do ERP
// Infinity no mesmo servidor PostgreSQL (mesmo usuário/senha deste banco).
// IMPLANTACAO_SOURCE_DBS = lista separada por vírgula; o 1º é o padrão.
export function sourceDbs() {
  const raw = String(process.env.IMPLANTACAO_SOURCE_DBS || 'erp-infinity-00000,erp-demo');
  const list = raw.split(',').map((s) => s.trim()).filter((s) => /^[A-Za-z0-9_-]{1,63}$/.test(s));
  return [...new Set(list)];
}

const sourcePools = new Map();
function sourcePool(name) {
  const list = sourceDbs();
  const db = name && list.includes(String(name)) ? String(name) : list[0];
  if (!db) { const e = new Error('Nenhum banco de origem configurado (IMPLANTACAO_SOURCE_DBS).'); e.status = 400; throw e; }
  if (!sourcePools.has(db)) {
    const p = new Pool({ ...pool.options, database: db, max: 3 });
    p.on('error', (err) => console.error('[implantacaoScripts] banco de origem', db, err?.message));
    sourcePools.set(db, p);
  }
  return { name: db, src: sourcePools.get(db) };
}

async function tableExists(name, run) {
  const { rows } = await run.query('SELECT to_regclass($1) AS t', [tbl(name)]);
  return Boolean(rows[0]?.t);
}

/* ───────────────────────── Leitura do banco atual ───────────────────────── */

export async function getMenu(src) {
  if (!(await tableExists('moduleSystem', src))) return [];
  const { rows } = await src.query(`
    SELECT id, name, path, menu_type, parent_id, sort_order, is_active, feature
      FROM ${T_MENU}
     ORDER BY parent_id NULLS FIRST, sort_order, id`);
  return rows.map((r) => ({
    id: Number(r.id),
    name: r.name,
    path: r.path,
    menu_type: r.menu_type,
    parent_id: r.parent_id == null ? null : Number(r.parent_id),
    sort_order: Number(r.sort_order || 0),
    is_active: r.is_active !== false,
    feature: r.feature || null,
  }));
}

export async function getFeatures(src) {
  if (!(await tableExists('appFeatures', src))) return [];
  const { rows: feats } = await src.query(`
    SELECT f.feature_id, f.feature_code, f.feature_name, f.description, f.value_type,
           f.default_value, f.is_active,
           a.scope_id AS global_scope_id, a.is_enabled AS global_enabled,
           a.custom_value AS global_custom_value, o.option_code AS global_option
      FROM public."appFeatures" f
      LEFT JOIN LATERAL (
        SELECT * FROM public."appFeatureAssignments" x
         WHERE x.feature_id = f.feature_id AND x.scope_type = 'GLOBAL'
         ORDER BY (x.scope_id = 1) DESC, x.feature_assignment_id
         LIMIT 1
      ) a ON true
      LEFT JOIN public."appFeatureOptions" o ON o.feature_option_id = a.feature_option_id
     ORDER BY f.feature_code`);
  const { rows: opts } = await src.query(`
    SELECT feature_id, option_code, option_name, description, option_config, sort_order, is_active
      FROM public."appFeatureOptions"
     ORDER BY feature_id, sort_order, option_code`);
  const byFeature = new Map();
  for (const o of opts) {
    const k = Number(o.feature_id);
    if (!byFeature.has(k)) byFeature.set(k, []);
    byFeature.get(k).push(o);
  }
  return feats.map((f) => ({
    feature_id: Number(f.feature_id),
    feature_code: f.feature_code,
    feature_name: f.feature_name,
    description: f.description,
    value_type: f.value_type,
    default_value: f.default_value,
    is_active: f.is_active !== false,
    current_option: f.global_option || f.default_value?.optionCode || null,
    has_global: f.global_scope_id != null,
    global_enabled: f.global_enabled !== false,
    global_custom_value: f.global_custom_value ?? null,
    global_scope_id: f.global_scope_id == null ? 1 : Number(f.global_scope_id),
    options: (byFeature.get(Number(f.feature_id)) || []).map((o) => ({
      option_code: o.option_code,
      option_name: o.option_name,
      description: o.description,
      option_config: o.option_config,
      sort_order: Number(o.sort_order || 0),
      is_active: o.is_active !== false,
    })),
  }));
}

export async function getStandardTables(src) {
  const out = [];
  for (const t of STANDARD_TABLES) {
    if (!(await tableExists(t.key, src))) continue;
    const { rows } = await src.query(`SELECT COUNT(*)::int AS n FROM ${tbl(t.key)}`);
    out.push({ ...t, count: rows[0]?.n ?? 0 });
  }
  return out;
}

export async function getMenuJobs(src) {
  if (!(await tableExists('oneTimeJobs', src))) return [];
  const { rows } = await src.query(
    `SELECT job_key FROM public."oneTimeJobs" WHERE job_key ILIKE 'menu%' ORDER BY job_key`,
  );
  return rows.map((r) => r.job_key);
}

export async function getSource(sourceDb) {
  const { name, src } = sourcePool(sourceDb);
  const [menu, features, tables, jobs] = await Promise.all([
    getMenu(src), getFeatures(src), getStandardTables(src), getMenuJobs(src),
  ]);
  return { source_db: name, source_dbs: sourceDbs(), menu, features, tables, jobs };
}

/* ───────────────────────── Montagem do script ───────────────────────── */

/** Colunas da tabela (sem geradas), com identidade e sequência da PK. */
async function columnsOf(src, table) {
  const { rows } = await src.query(`
    SELECT column_name, is_identity, identity_generation, is_generated, column_default
      FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1
     ORDER BY ordinal_position`, [table]);
  return rows.filter((c) => c.is_generated !== 'ALWAYS');
}

async function primaryKeyOf(src, table) {
  const { rows } = await src.query(`
    SELECT a.attname AS col
      FROM pg_index i
      JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
     WHERE i.indrelid = to_regclass($1) AND i.indisprimary`, [tbl(table)]);
  return rows.map((r) => r.col);
}

/** Linhas da tabela como literais SQL prontos (o Postgres converte o texto). */
async function dumpRows(src, table, cols, where = '', params = []) {
  const select = cols.map((c) => `quote_nullable(${qi(c.column_name)}::text) AS ${qi(c.column_name)}`).join(', ');
  const pk = await primaryKeyOf(src, table);
  const order = pk.length ? ` ORDER BY ${pk.map(qi).join(', ')}` : '';
  const { rows } = await src.query(`SELECT ${select} FROM ${tbl(table)} ${where}${order}`, params);
  return rows;
}

function insertLines(table, cols, rows, conflict = 'ON CONFLICT DO NOTHING') {
  if (!rows.length) return [];
  const names = cols.map((c) => qi(c.column_name));
  const overriding = cols.some((c) => c.is_identity === 'YES' && c.identity_generation === 'ALWAYS')
    ? ' OVERRIDING SYSTEM VALUE' : '';
  const out = [];
  const CHUNK = 200;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const part = rows.slice(i, i + CHUNK)
      .map((r) => `  (${cols.map((c) => r[c.column_name]).join(', ')})`);
    out.push(`INSERT INTO ${tbl(table)} (${names.join(', ')})${overriding} VALUES\n${part.join(',\n')}\n${conflict};`);
  }
  return out;
}

/** Acerta a sequência das colunas serial/identity depois de inserir com id fixo. */
function sequenceLines(table, cols) {
  return cols
    .filter((c) => c.is_identity === 'YES' || /nextval\(/i.test(c.column_default || ''))
    .map((c) => `SELECT setval(pg_get_serial_sequence('${tbl(table).replace(/'/g, "''")}', '${c.column_name.replace(/'/g, "''")}'), `
      + `GREATEST((SELECT COALESCE(MAX(${qi(c.column_name)}), 0) FROM ${tbl(table)}), 1));`);
}

/** Ids marcados + todos os pais deles (marcar o filho leva o grupo). */
function withAncestors(menu, ids) {
  const byId = new Map(menu.map((m) => [m.id, m]));
  const out = new Set();
  for (const raw of ids || []) {
    let cur = byId.get(Number(raw));
    while (cur && !out.has(cur.id)) {
      out.add(cur.id);
      cur = cur.parent_id == null ? null : byId.get(cur.parent_id);
    }
  }
  return out;
}

function depthOf(menu, id) {
  const byId = new Map(menu.map((m) => [m.id, m]));
  let d = 0;
  let cur = byId.get(id);
  while (cur && cur.parent_id != null && d < 20) { d += 1; cur = byId.get(cur.parent_id); }
  return d;
}

async function menuSection(src, sel, summary) {
  const L = [];
  const menu = await getMenu(src);
  const ids = withAncestors(menu, sel.ids);
  if (!ids.size) return L;
  const chosen = menu.filter((m) => ids.has(m.id))
    .sort((a, b) => depthOf(menu, a.id) - depthOf(menu, b.id) || a.id - b.id);
  const cols = (await columnsOf(src, 'moduleSystem'))
    .filter((c) => !['created_at', 'updated_at', 'company'].includes(c.column_name));
  const rows = await dumpRows(src, 'moduleSystem', cols, 'WHERE id = ANY($1::bigint[])', [[...ids]]);
  const byId = new Map(rows.map((r) => [String(r.id).replace(/'/g, ''), r]));
  const ordered = chosen.map((m) => byId.get(String(m.id))).filter(Boolean);
  const idList = chosen.map((m) => m.id).join(',');

  L.push(`-- ═══ 1. MENU (${chosen.length} itens da Criação de Módulos) ═══`);
  L.push('-- Os itens vão com o mesmo id do banco de origem (a árvore e os acessos dependem dele).');
  if (sel.resetMenu) {
    L.push('-- Limpar o menu do banco novo antes (marcado na tela): apaga o menu e os acessos aos menus.');
    L.push(`DELETE FROM public."userModules";`);
    L.push(`DELETE FROM ${T_MENU};`);
  } else {
    L.push('-- Para se o banco novo já tem itens diferentes com os mesmos ids (ex.: o sistema já subiu e');
    L.push('-- criou o menu sozinho). Nesse caso gere de novo marcando "Limpar o menu do banco novo antes".');
    L.push('DO $$');
    L.push('DECLARE n integer;');
    L.push('BEGIN');
    L.push(`  SELECT COUNT(*) INTO n FROM ${T_MENU} m JOIN (VALUES`);
    L.push(ordered.map((r) => `    (${r.id}::bigint, ${r.path}::text, ${r.name}::text)`).join(',\n'));
    L.push('  ) AS s(id, path, name) ON s.id = m.id');
    L.push("   WHERE m.path IS DISTINCT FROM s.path OR (s.path IN ('#', '') AND m.name IS DISTINCT FROM s.name);");
    L.push('  IF n > 0 THEN');
    L.push(`    RAISE EXCEPTION 'O menu do banco novo já tem % item(ns) diferentes com os mesmos ids. Gere o script com "Limpar o menu do banco novo antes".', n;`);
    L.push('  END IF;');
    L.push('END $$;');
  }
  L.push(...insertLines('moduleSystem', cols, ordered, 'ON CONFLICT (id) DO NOTHING'));
  L.push(...sequenceLines('moduleSystem', cols));
  if (sel.grantAllUsers) {
    L.push('');
    L.push('-- Acesso aos menus para todos os usuários que já existem no banco novo.');
    L.push('DO $$');
    L.push('BEGIN');
    L.push(`  IF to_regclass('public."users"') IS NOT NULL AND to_regclass('public."userModules"') IS NOT NULL THEN`);
    L.push('    INSERT INTO public."userModules" (usuario_id, modulo_id, pode_acessar)');
    L.push(`    SELECT u.user_id, m.id, true FROM public."users" u JOIN ${T_MENU} m ON m.id IN (${idList})`);
    L.push('    ON CONFLICT (usuario_id, modulo_id) DO UPDATE SET pode_acessar = true, updated_at = now();');
    L.push('  END IF;');
    L.push('END $$;');
  }
  summary.menu = chosen.length;
  return L;
}

async function featuresSection(src, sel, summary) {
  const L = [];
  const wanted = new Map((sel.items || []).map((i) => [String(i.code || '').toUpperCase(), i]));
  if (!wanted.size) return L;
  const all = (await getFeatures(src)).filter((f) => wanted.has(f.feature_code));
  if (!all.length) return L;
  L.push(`-- ═══ 2. FUNCIONALIDADES (${all.length}) ═══`);
  L.push('-- Funcionalidade + todas as opções; a escolha da tela vira a atribuição GLOBAL.');
  for (const f of all) {
    const choice = wanted.get(f.feature_code);
    const code = lit(f.feature_code);
    L.push('');
    L.push(`-- ${f.feature_code} · ${String(f.feature_name || '').replace(/\n/g, ' ')}`);
    L.push(`INSERT INTO public."appFeatures" (feature_code, feature_name, description, value_type, default_value, is_active)`);
    L.push(`VALUES (${code}, ${lit(f.feature_name)}, ${lit(f.description)}, ${lit(f.value_type)}, ${litJson(f.default_value)}, ${lit(f.is_active)})`);
    L.push('ON CONFLICT (feature_code) DO NOTHING;');
    for (const o of f.options) {
      L.push(`INSERT INTO public."appFeatureOptions" (feature_id, option_code, option_name, description, option_config, sort_order, is_active)`);
      L.push(`SELECT f.feature_id, ${lit(o.option_code)}, ${lit(o.option_name)}, ${lit(o.description)}, ${litJson(o.option_config)}, ${o.sort_order}, ${lit(o.is_active)}`);
      L.push(`  FROM public."appFeatures" f WHERE f.feature_code = ${code}`);
      L.push('ON CONFLICT (feature_id, option_code) DO NOTHING;');
    }
    const opt = choice.option === undefined ? f.current_option : choice.option;
    const upsert = 'ON CONFLICT (scope_type, scope_id, feature_id) DO UPDATE SET feature_option_id = EXCLUDED.feature_option_id, '
      + 'custom_value = EXCLUDED.custom_value, is_enabled = EXCLUDED.is_enabled, updated_at = now();';
    if (opt && f.options.some((o) => o.option_code === opt)) {
      L.push(`INSERT INTO public."appFeatureAssignments" (feature_id, feature_option_id, scope_type, scope_id, is_enabled)`);
      L.push(`SELECT f.feature_id, o.feature_option_id, 'GLOBAL', ${f.global_scope_id}, true`);
      L.push(`  FROM public."appFeatures" f JOIN public."appFeatureOptions" o ON o.feature_id = f.feature_id AND o.option_code = ${lit(opt)}`);
      L.push(` WHERE f.feature_code = ${code}`);
      L.push(upsert);
    } else if (f.has_global && f.global_custom_value != null) {
      L.push(`INSERT INTO public."appFeatureAssignments" (feature_id, feature_option_id, scope_type, scope_id, custom_value, is_enabled)`);
      L.push(`SELECT f.feature_id, NULL, 'GLOBAL', ${f.global_scope_id}, ${litJson(f.global_custom_value)}, ${lit(f.global_enabled)}`);
      L.push(`  FROM public."appFeatures" f WHERE f.feature_code = ${code}`);
      L.push(upsert);
    }
  }
  summary.features = all.length;
  return L;
}

async function tablesSection(src, keys, summary) {
  const L = [];
  const allowed = new Map(STANDARD_TABLES.map((t) => [t.key, t]));
  const list = (keys || []).filter((k) => allowed.has(k));
  if (!list.length) return L;
  L.push(`-- ═══ 3. CADASTROS PADRÃO (${list.length} tabelas) ═══`);
  L.push('-- Mesmos ids do banco de origem; o que já existir no banco novo fica como está.');
  summary.tables = {};
  for (const key of list) {
    if (!(await tableExists(key, src))) continue;
    const cols = await columnsOf(src, key);
    const rows = await dumpRows(src, key, cols);
    L.push('');
    L.push(`-- ${allowed.get(key).title} (${key}): ${rows.length} registro(s)`);
    L.push(...insertLines(key, cols, rows));
    L.push(...sequenceLines(key, cols));
    summary.tables[key] = rows.length;
  }
  return L;
}

/**
 * Estoque dos produtos: cria o registro em productsStock (saldo 0) para todo
 * produto do banco onde o script roda que ainda não tem, e recria o registro
 * que o produto aponta e não existe. Não mexe em saldo que já existe.
 * Não depende do banco de origem: vale para os produtos já importados no
 * banco do cliente (rode de novo depois de importar produtos).
 */
function stockSection(summary) {
  summary.stock = true;
  return [
    '-- ═══ 4. ESTOQUE DOS PRODUTOS ═══',
    '-- Cria o registro de estoque (saldo 0) de todo produto que ainda não tem e recria o',
    '-- registro que o produto aponta e não existe. Saldo que já existe não é alterado.',
    '-- Vale para os produtos que já estão no banco novo: rode de novo depois de importar produtos.',
    'DO $$',
    'DECLARE',
    '  r record;',
    '  new_id integer;',
    '  n_new integer := 0;',
    '  n_fix integer := 0;',
    'BEGIN',
    `  IF to_regclass('public."products"') IS NULL OR to_regclass('public."productsStock"') IS NULL THEN`,
    `    RAISE NOTICE 'Estoque: tabelas products/productsStock não existem neste banco, nada feito.';`,
    '    RETURN;',
    '  END IF;',
    '',
    '  INSERT INTO public."productsStock" (product_stock_id, stock_qty)',
    '  SELECT DISTINCT p.product_stock_id, 0',
    '    FROM public."products" p',
    '    LEFT JOIN public."productsStock" s ON s.product_stock_id = p.product_stock_id',
    '   WHERE p.product_stock_id IS NOT NULL AND s.product_stock_id IS NULL;',
    '  GET DIAGNOSTICS n_fix = ROW_COUNT;',
    '',
    `  PERFORM setval(pg_get_serial_sequence('public."productsStock"', 'product_stock_id'),`,
    '    GREATEST((SELECT COALESCE(MAX(product_stock_id), 0) FROM public."productsStock"), 1));',
    '',
    '  FOR r IN SELECT product_id FROM public."products" WHERE product_stock_id IS NULL ORDER BY product_id LOOP',
    '    INSERT INTO public."productsStock" (stock_qty) VALUES (0) RETURNING product_stock_id INTO new_id;',
    '    UPDATE public."products" SET product_stock_id = new_id, updated_at = now() WHERE product_id = r.product_id;',
    '    n_new := n_new + 1;',
    '  END LOOP;',
    '',
    `  RAISE NOTICE 'Estoque: % produto(s) ganharam registro de estoque, % registro(s) recriados.', n_new, n_fix;`,
    'END $$;',
  ];
}

async function jobsSection(src, summary) {
  const jobs = await getMenuJobs(src);
  const L = [];
  if (!jobs.length) return L;
  L.push(`-- ═══ 5. TRAVA DOS JOBS DE BOOT (${jobs.length}) ═══`);
  L.push('-- Marca os jobs que mexem no menu como já rodados, para o sistema não criar itens');
  L.push('-- repetidos na primeira subida (o menu já veio pronto neste script).');
  L.push(`CREATE TABLE IF NOT EXISTS public."oneTimeJobs" (
  job_key text PRIMARY KEY,
  ran_at timestamp without time zone NOT NULL DEFAULT now(),
  result jsonb NULL
);`);
  L.push(`INSERT INTO public."oneTimeJobs" (job_key, result) VALUES\n${jobs.map((j) => `  (${lit(j)}, '{"via":"script de implantação"}')`).join(',\n')}\nON CONFLICT (job_key) DO NOTHING;`);
  summary.jobs = jobs.length;
  return L;
}

const slug = (s) => String(s || 'cliente').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'cliente';

/**
 * Gera o script e grava no histórico.
 * selection = { menu:{enabled, ids[], resetMenu, grantAllUsers},
 *               features:{enabled, items:[{code, option}]}, tables:[keys], stock, lockJobs }
 */
export async function generateScript({ clientName, modelName, sourceDb, selection = {}, user = {} }) {
  await ensureTables();
  const { name: dbName, src } = sourcePool(sourceDb);
  const name = String(clientName || '').trim();
  if (!name) { const e = new Error('Informe o nome do cliente.'); e.status = 400; throw e; }

  const summary = {};
  const parts = [];
  if (selection.menu?.enabled) parts.push(await menuSection(src, selection.menu, summary));
  if (selection.features?.enabled) parts.push(await featuresSection(src, selection.features, summary));
  if (Array.isArray(selection.tables) && selection.tables.length) parts.push(await tablesSection(src, selection.tables, summary));
  if (selection.stock) parts.push(stockSection(summary));
  if (selection.lockJobs) parts.push(await jobsSection(src, summary));
  const body = parts.filter((p) => p.length);
  if (!body.length) { const e = new Error('Nada marcado para o script.'); e.status = 400; throw e; }

  const now = new Date();
  const when = now.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  const head = [
    `-- Script de implantação · ${name.replace(/\n/g, ' ')}`,
    `-- Gerado em ${when} por ${String(user.name || '—').replace(/\n/g, ' ')} · origem: banco ${dbName}`,
    '-- Rode no banco NOVO do cliente (pgAdmin ou psql), de preferência antes da primeira subida do sistema.',
    '-- Pode rodar mais de uma vez: o que já existir não é duplicado. Tudo numa transação.',
    '',
    'BEGIN;',
    '',
  ];
  const sql = [...head, ...body.map((p) => p.join('\n')).join('\n\n').split('\n'), '', 'COMMIT;', ''].join('\n');
  const lines = sql.split('\n').length;
  const stamp = now.toISOString().slice(0, 10).replace(/-/g, '');
  const filename = `implantacao-${slug(name)}-${stamp}.sql`;

  const { rows } = await pool.query(
    `INSERT INTO ${T_HIST} (client_name, model_name, source_db, selection, summary, lines, created_by_id, created_by_name)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id, created_at`,
    [name.slice(0, 150), modelName ? String(modelName).slice(0, 100) : null, dbName,
      JSON.stringify(selection), JSON.stringify(summary), lines,
      Number.isFinite(Number(user.id)) ? Number(user.id) : null, user.name ? String(user.name).slice(0, 150) : null],
  );
  return { id: Number(rows[0].id), filename, sql, lines, summary };
}

/* ───────────────────────── Histórico e modelos ───────────────────────── */

export async function listHistory(limit = 50) {
  await ensureTables();
  const { rows } = await pool.query(
    `SELECT id, client_name, model_name, source_db, selection, summary, lines, created_by_name, created_at
       FROM ${T_HIST} ORDER BY created_at DESC, id DESC LIMIT $1`,
    [Math.min(Math.max(Number(limit) || 50, 1), 200)],
  );
  return rows.map((r) => ({ ...r, id: Number(r.id) }));
}

export async function listModels() {
  await ensureTables();
  const { rows } = await pool.query(
    `SELECT id, name, selection, updated_by, updated_at FROM ${T_MODELS} ORDER BY lower(name)`,
  );
  return rows.map((r) => ({ ...r, id: Number(r.id) }));
}

export async function saveModel({ name, selection, user = {} }) {
  await ensureTables();
  const n = String(name || '').trim().slice(0, 100);
  if (!n) { const e = new Error('Informe o nome do modelo.'); e.status = 400; throw e; }
  const { rows } = await pool.query(
    `INSERT INTO ${T_MODELS} (name, selection, updated_by)
     VALUES ($1, $2, $3)
     ON CONFLICT ((lower(name))) DO UPDATE SET selection = EXCLUDED.selection,
       updated_by = EXCLUDED.updated_by, updated_at = now()
     RETURNING id`,
    [n, JSON.stringify(selection || {}), user.name ? String(user.name).slice(0, 150) : null],
  );
  return { id: Number(rows[0].id) };
}

export async function deleteModel(id) {
  await ensureTables();
  const { rowCount } = await pool.query(`DELETE FROM ${T_MODELS} WHERE id = $1`, [Number(id)]);
  return { deleted: rowCount };
}
