import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../core/config.ts';

let dbInstance: DatabaseSync | null = null;

function hasColumn(db: DatabaseSync, table: string, column: string): boolean {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return cols.some((c) => c.name === column);
}

function getTableSql(db: DatabaseSync, table: string): string {
  const row = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?`)
    .get(table) as { sql?: string } | undefined;
  return row?.sql || '';
}

function migrateExistingDatabase(db: DatabaseSync): void {
  // 1. Add missing lightweight columns safely
  if (!hasColumn(db, 'documents', 'file_size_bytes')) {
    db.exec('ALTER TABLE documents ADD COLUMN file_size_bytes INTEGER;');
  }
  if (!hasColumn(db, 'documents', 'classification_confidence')) {
    db.exec('ALTER TABLE documents ADD COLUMN classification_confidence TEXT;');
  }
  if (!hasColumn(db, 'documents', 'manual_classification_required')) {
    db.exec('ALTER TABLE documents ADD COLUMN manual_classification_required INTEGER NOT NULL DEFAULT 0;');
  }
  if (!hasColumn(db, 'documents', 'processing_duration_ms')) {
    db.exec('ALTER TABLE documents ADD COLUMN processing_duration_ms INTEGER;');
  }
  if (!hasColumn(db, 'documents', 'error_details')) {
    db.exec('ALTER TABLE documents ADD COLUMN error_details TEXT;');
  }

  for (const [col, def] of [
    ['table_id', 'TEXT'],
    ['row_index', 'INTEGER'],
    ['col_index', 'INTEGER'],
    ['formula_text', 'TEXT'],
    ['number_format', 'TEXT'],
    ['merged_range', 'TEXT'],
  ] as const) {
    if (!hasColumn(db, 'source_locations', col)) {
      db.exec(`ALTER TABLE source_locations ADD COLUMN ${col} ${def};`);
    }
  }

  if (!hasColumn(db, 'rules', 'coverage_status')) {
    db.exec(`ALTER TABLE rules ADD COLUMN coverage_status TEXT NOT NULL DEFAULT 'automated';`);
  }
  if (!hasColumn(db, 'rules', 'category')) {
    db.exec(`ALTER TABLE rules ADD COLUMN category TEXT;`);
  }

  if (!hasColumn(db, 'processing_runs', 'diagnostics_json')) {
    db.exec(`ALTER TABLE processing_runs ADD COLUMN diagnostics_json TEXT;`);
  }

  if (!hasColumn(db, 'findings', 'cost_record_json')) {
    db.exec(`ALTER TABLE findings ADD COLUMN cost_record_json TEXT;`);
  }
  if (!hasColumn(db, 'findings', 'real_data_classification')) {
    db.exec(`ALTER TABLE findings ADD COLUMN real_data_classification TEXT;`);
  }

  if (!hasColumn(db, 'reviews', 'decision_reason')) {
    db.exec(`ALTER TABLE reviews ADD COLUMN decision_reason TEXT;`);
  }

  if (!hasColumn(db, 'exports', 'report_kind')) {
    db.exec(`ALTER TABLE exports ADD COLUMN report_kind TEXT NOT NULL DEFAULT 'appraisal';`);
  }

  // 2. If CHECK constraints on pre-existing DB tables are narrower than schema.sql, rebuild cleanly preserving rows
  const docSql = getTableSql(db, 'documents');
  const needsTableRebuild =
    (docSql && !docSql.includes('traffic_survey')) ||
    (getTableSql(db, 'findings') && !getTableSql(db, 'findings').includes('further_verification_requested')) ||
    (getTableSql(db, 'reviews') && !getTableSql(db, 'reviews').includes('request_verification')) ||
    (getTableSql(db, 'entity_links') && !getTableSql(db, 'entity_links').includes('potentially_affected_by')) ||
    (getTableSql(db, 'project_entities') && !getTableSql(db, 'project_entities').includes('dpr_reference')) ||
    (getTableSql(db, 'facts') && !getTableSql(db, 'facts').includes('pptx_xml')) ||
    (getTableSql(db, 'exports') && getTableSql(db, 'exports').includes('run_id TEXT NOT NULL'));

  if (!needsTableRebuild) return;

  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('BEGIN IMMEDIATE;');
  try {
    // Drop triggers temporarily if rebuilding reviews
    db.exec('DROP TRIGGER IF EXISTS prevent_reviews_update;');
    db.exec('DROP TRIGGER IF EXISTS prevent_reviews_delete;');

    if (docSql && !docSql.includes('traffic_survey')) {
      db.exec(`
        CREATE TABLE documents_new (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          filename TEXT NOT NULL,
          storage_key TEXT NOT NULL UNIQUE,
          document_type TEXT NOT NULL CHECK (
            document_type IN (
              'report', 'traffic_survey', 'pavement_design',
              'schedule_a', 'schedule_b', 'schedule_c', 'schedule_d',
              'tcs_schedule', 'tcs_drawing', 'workbook', 'presentation',
              'supporting_technical', 'unknown'
            )
          ),
          version_tag TEXT,
          sha256 TEXT NOT NULL,
          mime_type TEXT NOT NULL,
          file_size_bytes INTEGER,
          page_count INTEGER,
          sheet_count INTEGER,
          has_text_layer INTEGER CHECK (has_text_layer IN (0, 1) OR has_text_layer IS NULL),
          classification_confidence TEXT,
          manual_classification_required INTEGER NOT NULL DEFAULT 0 CHECK (manual_classification_required IN (0, 1)),
          processing_duration_ms INTEGER,
          error_details TEXT,
          parse_status TEXT NOT NULL CHECK (
            parse_status IN ('queued', 'parsing', 'parsed', 'partial', 'failed', 'requires_manual_review')
          ),
          created_at TEXT NOT NULL,
          UNIQUE (project_id, sha256)
        );
        INSERT INTO documents_new (
          id, project_id, filename, storage_key, document_type, version_tag, sha256, mime_type,
          file_size_bytes, page_count, sheet_count, has_text_layer, classification_confidence,
          manual_classification_required, processing_duration_ms, error_details, parse_status, created_at
        )
        SELECT id, project_id, filename, storage_key, document_type, version_tag, sha256, mime_type,
          file_size_bytes, page_count, sheet_count, has_text_layer, classification_confidence,
          COALESCE(manual_classification_required, 0), processing_duration_ms, error_details, parse_status, created_at
        FROM documents;
        DROP TABLE documents;
        ALTER TABLE documents_new RENAME TO documents;
        CREATE INDEX IF NOT EXISTS idx_documents_project ON documents(project_id);
      `);
    }

    const peSql = getTableSql(db, 'project_entities');
    if (peSql && !peSql.includes('dpr_reference')) {
      db.exec(`
        CREATE TABLE project_entities_new (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          kind TEXT NOT NULL CHECK (
            kind IN (
              'section', 'structure', 'service_road', 'slip_road', 'bridge',
              'culvert', 'underpass', 'retaining_wall', 'junction', 'toll_plaza',
              'boq_item', 'dpr_reference', 'workbook_sheet', 'measurement_item', 'cost_summary'
            )
          ),
          identifier TEXT,
          start_chainage_m INTEGER,
          end_chainage_m INTEGER,
          display_start_chainage TEXT,
          display_end_chainage TEXT,
          match_confidence TEXT,
          resolution_status TEXT NOT NULL CHECK (resolution_status IN ('resolved', 'ambiguous', 'unresolved')),
          created_at TEXT NOT NULL
        );
        INSERT INTO project_entities_new SELECT * FROM project_entities;
        DROP TABLE project_entities;
        ALTER TABLE project_entities_new RENAME TO project_entities;
        CREATE INDEX IF NOT EXISTS idx_entities_project ON project_entities(project_id);
      `);
    }

    const factsSql = getTableSql(db, 'facts');
    if (factsSql && !factsSql.includes('pptx_xml')) {
      db.exec(`
        CREATE TABLE facts_new (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
          source_location_id TEXT NOT NULL REFERENCES source_locations(id) ON DELETE CASCADE,
          entity_id TEXT REFERENCES project_entities(id) ON DELETE SET NULL,
          parameter TEXT NOT NULL,
          raw_text TEXT NOT NULL,
          value_text TEXT,
          value_decimal TEXT,
          value_integer INTEGER,
          unit TEXT,
          extraction_method TEXT NOT NULL CHECK (
            extraction_method IN ('pdf_text', 'workbook_cell', 'drawing_text', 'pptx_xml', 'llm_fallback')
          ),
          confidence TEXT NOT NULL,
          normalisation_metadata TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        INSERT INTO facts_new SELECT * FROM facts;
        DROP TABLE facts;
        ALTER TABLE facts_new RENAME TO facts;
        CREATE INDEX IF NOT EXISTS idx_facts_project ON facts(project_id);
        CREATE INDEX IF NOT EXISTS idx_facts_entity ON facts(entity_id);
      `);
    }

    const elSql = getTableSql(db, 'entity_links');
    if (elSql && !elSql.includes('potentially_affected_by')) {
      db.exec(`
        CREATE TABLE entity_links_new (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          source_entity_id TEXT NOT NULL REFERENCES project_entities(id) ON DELETE CASCADE,
          target_entity_id TEXT NOT NULL REFERENCES project_entities(id) ON DELETE CASCADE,
          relation TEXT NOT NULL CHECK (
            relation IN (
              'same_as', 'depends_on', 'measured_by', 'represented_in',
              'references', 'quantifies', 'describes', 'derived_from', 'potentially_affected_by'
            )
          ),
          match_confidence TEXT NOT NULL,
          rationale TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        INSERT INTO entity_links_new SELECT * FROM entity_links;
        DROP TABLE entity_links;
        ALTER TABLE entity_links_new RENAME TO entity_links;
      `);
    }

    const fSql = getTableSql(db, 'findings');
    if (fSql && !fSql.includes('further_verification_requested')) {
      db.exec(`
        CREATE TABLE findings_new (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          run_id TEXT NOT NULL REFERENCES processing_runs(id) ON DELETE CASCADE,
          rule_id TEXT NOT NULL,
          rule_version INTEGER NOT NULL,
          title TEXT NOT NULL,
          description TEXT NOT NULL,
          outcome TEXT NOT NULL CHECK (outcome = 'potential_discrepancy'),
          severity TEXT NOT NULL CHECK (severity IN ('critical', 'major', 'minor', 'advisory')),
          chainage_start_m INTEGER,
          chainage_end_m INTEGER,
          compared_values TEXT NOT NULL,
          evidence_location_ids TEXT NOT NULL,
          cost_low TEXT,
          cost_high TEXT,
          cost_method TEXT,
          cost_record_json TEXT,
          cascade_entity_ids TEXT NOT NULL,
          suggested_action TEXT NOT NULL,
          status TEXT NOT NULL CHECK (
            status IN (
              'pending_review', 'accepted', 'rejected', 'needs_correction',
              'commented', 'further_verification_requested', 'resolved'
            )
          ),
          real_data_classification TEXT CHECK (
            real_data_classification IN (
              'confirmed_discrepancy', 'ambiguous', 'false_positive', 'consistent', 'unable_to_verify'
            ) OR real_data_classification IS NULL
          ),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        INSERT INTO findings_new (
          id, project_id, run_id, rule_id, rule_version, title, description, outcome,
          severity, chainage_start_m, chainage_end_m, compared_values, evidence_location_ids,
          cost_low, cost_high, cost_method, cost_record_json, cascade_entity_ids,
          suggested_action, status, real_data_classification, created_at, updated_at
        )
        SELECT id, project_id, run_id, rule_id, rule_version, title, description, outcome,
          severity, chainage_start_m, chainage_end_m, compared_values, evidence_location_ids,
          cost_low, cost_high, cost_method, cost_record_json, cascade_entity_ids,
          suggested_action, status, real_data_classification, created_at, updated_at
        FROM findings;
        DROP TABLE findings;
        ALTER TABLE findings_new RENAME TO findings;
        CREATE INDEX IF NOT EXISTS idx_findings_project_run ON findings(project_id, run_id);
      `);
    }

    const rSql = getTableSql(db, 'reviews');
    if (rSql && !rSql.includes('request_verification')) {
      db.exec(`
        CREATE TABLE reviews_new (
          id TEXT PRIMARY KEY,
          finding_id TEXT NOT NULL REFERENCES findings(id) ON DELETE CASCADE,
          reviewer_user_id TEXT NOT NULL REFERENCES users(id),
          decision TEXT NOT NULL CHECK (
            decision IN ('accept', 'reject', 'edit', 'comment', 'request_verification', 'resolve')
          ),
          comment TEXT NOT NULL,
          decision_reason TEXT,
          edited_fields_json TEXT,
          created_at TEXT NOT NULL
        );
        INSERT INTO reviews_new (
          id, finding_id, reviewer_user_id, decision, comment, decision_reason, edited_fields_json, created_at
        )
        SELECT id, finding_id, reviewer_user_id, decision, comment, decision_reason, edited_fields_json, created_at
        FROM reviews;
        DROP TABLE reviews;
        ALTER TABLE reviews_new RENAME TO reviews;
      `);
    }

    const expSql = getTableSql(db, 'exports');
    if (expSql && expSql.includes('run_id TEXT NOT NULL')) {
      db.exec(`
        CREATE TABLE exports_new (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          run_id TEXT REFERENCES processing_runs(id) ON DELETE CASCADE,
          created_by_user_id TEXT NOT NULL REFERENCES users(id),
          format TEXT NOT NULL CHECK (format IN ('pdf', 'csv', 'json')),
          report_kind TEXT NOT NULL DEFAULT 'appraisal' CHECK (report_kind IN ('appraisal', 'evaluation')),
          include_needs_human INTEGER NOT NULL DEFAULT 1,
          storage_key TEXT NOT NULL UNIQUE,
          filename TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        INSERT INTO exports_new (
          id, project_id, run_id, created_by_user_id, format, report_kind, include_needs_human, storage_key, filename, created_at
        )
        SELECT id, project_id, run_id, created_by_user_id, format, COALESCE(report_kind, 'appraisal'), include_needs_human, storage_key, filename, created_at
        FROM exports;
        DROP TABLE exports;
        ALTER TABLE exports_new RENAME TO exports;
      `);
    }

    db.exec(`
      CREATE TRIGGER IF NOT EXISTS prevent_reviews_update
      BEFORE UPDATE ON reviews
      BEGIN
        SELECT RAISE(ABORT, 'Reviews are append-only and cannot be modified');
      END;
      CREATE TRIGGER IF NOT EXISTS prevent_reviews_delete
      BEFORE DELETE ON reviews
      BEGIN
        SELECT RAISE(ABORT, 'Reviews are append-only and cannot be deleted');
      END;
    `);
    db.exec('COMMIT;');
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // ignore
    }
    throw err;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}

export function getDb(overridePath?: string): DatabaseSync {
  if (dbInstance && !overridePath) {
    return dbInstance;
  }

  const targetPath = overridePath || config.databasePath;
  if (targetPath !== ':memory:') {
    const dir = path.dirname(targetPath);
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(targetPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (targetPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }

  const schemaPath = path.resolve(process.cwd(), 'backend', 'db', 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  db.exec(schemaSql);
  migrateExistingDatabase(db);

  if (!overridePath) {
    dbInstance = db;
  }
  return db;
}

export function resetDbInstanceForTesting(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

export function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // ignore rollback errors
    }
    throw err;
  }
}

export function nowIso(): string {
  return new Date().toISOString();
}
