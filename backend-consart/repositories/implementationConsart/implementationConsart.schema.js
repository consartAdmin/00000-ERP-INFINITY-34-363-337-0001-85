// ╔══════════════════════════════════════════════════════════════════════╗
// ║ implementationConsart.schema.js — Implantação de Clientes (DDL)      ║
// ║ • implementationProjectsConsart : uma implantação por cliente        ║
// ║ • implementationItemsConsart    : checklist (um módulo por linha)    ║
// ║ • implementationDocsConsart     : documentos (padrão do módulo,      ║
// ║                                   do cliente e anexos de demandas)   ║
// ║ • implementationDemandsConsart  : demandas (pedidos dos clientes)    ║
// ║ Cliente = public."customersConsart". Criadas no primeiro uso.        ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';

export const TB_PROJECTS = 'public."implementationProjectsConsart"';
export const TB_ITEMS = 'public."implementationItemsConsart"';
export const TB_DOCS = 'public."implementationDocsConsart"';
export const TB_DEMANDS = 'public."implementationDemandsConsart"';
export const TB_CUSTOMERS = 'public."customersConsart"';
export const TB_CONTRACTS = 'public."contractsConsart"';

let ready = null;

export function ensureImplementationTables() {
  if (!ready) {
    ready = pool.query(`
      CREATE TABLE IF NOT EXISTS ${TB_PROJECTS} (
        project_id        SERIAL PRIMARY KEY,
        customer_id       BIGINT NOT NULL,
        contract_id       BIGINT,
        contract_label    VARCHAR(200),
        template_code     VARCHAR(30) NOT NULL DEFAULT 'COMPLETO',
        start_date        DATE,
        due_date          DATE,
        responsible_id    INTEGER,
        responsible_name  VARCHAR(150),
        status            VARCHAR(20) NOT NULL DEFAULT 'NAO_INICIADA',
        notes             TEXT,
        completed_at      TIMESTAMP,
        is_active         BOOLEAN NOT NULL DEFAULT TRUE,
        created_by        INTEGER,
        updated_by        INTEGER,
        created_at        TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at        TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_impl_projects_customer ON ${TB_PROJECTS} (customer_id);

      CREATE TABLE IF NOT EXISTS ${TB_ITEMS} (
        item_id           SERIAL PRIMARY KEY,
        project_id        INTEGER NOT NULL REFERENCES ${TB_PROJECTS} (project_id) ON DELETE CASCADE,
        module_key        VARCHAR(60),
        module_name       VARCHAR(200) NOT NULL,
        area              VARCHAR(120) NOT NULL,
        area_order        INTEGER NOT NULL DEFAULT 99,
        sort_order        INTEGER NOT NULL DEFAULT 0,
        status            VARCHAR(20) NOT NULL DEFAULT 'NAO_INICIADO',
        responsible_id    INTEGER,
        responsible_name  VARCHAR(150),
        completed_at      DATE,
        training_status   VARCHAR(20),
        training_date     DATE,
        notes             TEXT,
        updated_by        INTEGER,
        created_at        TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at        TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_impl_items_project ON ${TB_ITEMS} (project_id);
      -- Edição por implantação: is_customized = nome/área/ordem do cliente (o catálogo não sobrescreve);
      -- is_removed = item do catálogo retirado desta implantação (não volta na sincronização).
      ALTER TABLE ${TB_ITEMS} ADD COLUMN IF NOT EXISTS is_customized BOOLEAN NOT NULL DEFAULT false;
      ALTER TABLE ${TB_ITEMS} ADD COLUMN IF NOT EXISTS is_removed BOOLEAN NOT NULL DEFAULT false;

      CREATE TABLE IF NOT EXISTS ${TB_DEMANDS} (
        demand_id         SERIAL PRIMARY KEY,
        customer_id       BIGINT NOT NULL,
        project_id        INTEGER REFERENCES ${TB_PROJECTS} (project_id) ON DELETE SET NULL,
        module_name       VARCHAR(200),
        demand_type       VARCHAR(20) NOT NULL DEFAULT 'MELHORIA',
        priority          VARCHAR(10) NOT NULL DEFAULT 'MEDIA',
        requested_by      VARCHAR(150),
        channel           VARCHAR(20),
        title             VARCHAR(200) NOT NULL,
        description       TEXT,
        status            VARCHAR(25) NOT NULL DEFAULT 'ABERTA',
        responsible_id    INTEGER,
        responsible_name  VARCHAR(150),
        due_date          DATE,
        billing           VARCHAR(20) NOT NULL DEFAULT 'INCLUSO',
        notify_customer   BOOLEAN NOT NULL DEFAULT FALSE,
        resolved_at       TIMESTAMP,
        is_active         BOOLEAN NOT NULL DEFAULT TRUE,
        created_by        INTEGER,
        updated_by        INTEGER,
        created_at        TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at        TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_impl_demands_customer ON ${TB_DEMANDS} (customer_id);

      CREATE TABLE IF NOT EXISTS ${TB_DOCS} (
        doc_id            SERIAL PRIMARY KEY,
        scope             VARCHAR(10) NOT NULL,           -- MODULE | CUSTOMER | DEMAND
        module_key        VARCHAR(60),
        project_id        INTEGER REFERENCES ${TB_PROJECTS} (project_id) ON DELETE CASCADE,
        item_id           INTEGER REFERENCES ${TB_ITEMS} (item_id) ON DELETE CASCADE,
        demand_id         INTEGER REFERENCES ${TB_DEMANDS} (demand_id) ON DELETE CASCADE,
        title             VARCHAR(200) NOT NULL,
        doc_type          VARCHAR(60),
        status            VARCHAR(15) NOT NULL DEFAULT 'RECEBIDO', -- PADRAO | RECEBIDO | PENDENTE
        object_path       VARCHAR(500),
        original_name     VARCHAR(255),
        mime_type         VARCHAR(120),
        size_bytes        BIGINT,
        uploaded_by       INTEGER,
        uploaded_by_name  VARCHAR(150),
        created_at        TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at        TIMESTAMP NOT NULL DEFAULT NOW(),
        deleted_at        TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_impl_docs_item ON ${TB_DOCS} (item_id);
      CREATE INDEX IF NOT EXISTS idx_impl_docs_module ON ${TB_DOCS} (module_key);
      CREATE INDEX IF NOT EXISTS idx_impl_docs_demand ON ${TB_DOCS} (demand_id);
    `).catch((error) => {
      ready = null;
      throw error;
    });
  }
  return ready;
}
