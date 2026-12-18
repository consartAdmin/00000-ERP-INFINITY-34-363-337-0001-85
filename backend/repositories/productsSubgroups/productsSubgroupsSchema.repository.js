// ╔════════════════════════════════════════════════════════════════════╗
// ║ productsSubgroupsSchema.repository.js — ensure tabela              ║
// ║ + índice + trigger                                                 ║
// ╚════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import { TB, ALIAS, COLS } from './productsSubgroups.constants.js';

// ──────────────────────────────────────────────────────────────────────────────
/** Garante a existência da tabela */
// ──────────────────────────────────────────────────────────────────────────────
export async function ensureProductsSubgroupsTable() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.${TB} (
        ${COLS.id} SERIAL PRIMARY KEY,
        ${COLS.name} VARCHAR(100) NOT NULL,
        ${COLS.group_id} INTEGER,
        ${COLS.created_at} TIMESTAMP DEFAULT NOW(),
        ${COLS.updated_at} TIMESTAMP DEFAULT NOW(),
        ${COLS.is_active}  BOOLEAN   DEFAULT TRUE,
        CONSTRAINT ${ALIAS}_group_name_key UNIQUE (${COLS.group_id}, ${COLS.name})
      );
    `);

    // Migração: nome do subgrupo passa a ser único por grupo (group_id + name),
    // não mais global. Remove o UNIQUE antigo só em "name" e cria o composto.
    await client.query(`
      DO $$
      DECLARE c record;
      BEGIN
        FOR c IN
          SELECT con.conname
            FROM pg_constraint con
           WHERE con.conrelid = 'public.${TB}'::regclass
             AND con.contype = 'u'
             AND con.conkey = ARRAY[(
               SELECT attnum FROM pg_attribute
                WHERE attrelid = 'public.${TB}'::regclass AND attname = '${COLS.name}'
             )]::smallint[]
        LOOP
          EXECUTE format('ALTER TABLE public.${TB} DROP CONSTRAINT %I', c.conname);
        END LOOP;

        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
           WHERE conrelid = 'public.${TB}'::regclass
             AND conname = '${ALIAS}_group_name_key'
        ) THEN
          ALTER TABLE public.${TB}
            ADD CONSTRAINT ${ALIAS}_group_name_key UNIQUE (${COLS.group_id}, ${COLS.name});
        END IF;
      END$$;
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_${ALIAS}_group_id ON public.${TB} (${COLS.group_id});
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_${ALIAS}_name_ci
        ON public.${TB} (LOWER(${COLS.name}));
    `);

    await client.query(`
      CREATE OR REPLACE FUNCTION trg_set_timestamp()
      RETURNS TRIGGER AS $$
      BEGIN
        NEW.${COLS.updated_at} = NOW();
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
    `);

    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_trigger WHERE tgname = 'set_timestamp_${ALIAS}'
        ) THEN
          CREATE TRIGGER set_timestamp_${ALIAS}
          BEFORE UPDATE ON public.${TB}
          FOR EACH ROW
          EXECUTE PROCEDURE trg_set_timestamp();
        END IF;
      END$$;
    `);

    await client.query('COMMIT');
    return { ok: true };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
