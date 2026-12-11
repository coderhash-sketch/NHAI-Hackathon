PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  project_code TEXT NOT NULL,
  highway_name TEXT,
  start_chainage_m INTEGER,
  end_chainage_m INTEGER,
  status TEXT NOT NULL CHECK (status IN ('created', 'ingesting', 'processing', 'ready', 'failed')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'analyst', 'reviewer')),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
);

CREATE TABLE IF NOT EXISTS project_members (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  membership_role TEXT NOT NULL CHECK (membership_role IN ('admin', 'analyst', 'reviewer')),
  created_at TEXT NOT NULL,
  UNIQUE (project_id, user_id)
);

CREATE TABLE IF NOT EXISTS documents (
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

CREATE TABLE IF NOT EXISTS source_locations (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  page_number INTEGER,
  sheet_name TEXT,
  cell_address TEXT,
  bbox_x0 TEXT,
  bbox_y0 TEXT,
  bbox_x1 TEXT,
  bbox_y1 TEXT,
  table_id TEXT,
  row_index INTEGER,
  col_index INTEGER,
  formula_text TEXT,
  number_format TEXT,
  merged_range TEXT,
  locator_text TEXT,
  created_at TEXT NOT NULL,
  CHECK (
    page_number IS NOT NULL
    OR (sheet_name IS NOT NULL AND cell_address IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS project_entities (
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

CREATE TABLE IF NOT EXISTS facts (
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

CREATE TABLE IF NOT EXISTS entity_links (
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

CREATE TABLE IF NOT EXISTS rules (
  id TEXT NOT NULL,
  version INTEGER NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  applies_to TEXT NOT NULL,
  inputs TEXT NOT NULL,
  tolerance TEXT,
  clause_reference TEXT,
  default_severity TEXT NOT NULL CHECK (default_severity IN ('critical', 'major', 'minor', 'advisory')),
  approval_status TEXT NOT NULL CHECK (approval_status IN ('draft', 'approved', 'deprecated')),
  coverage_status TEXT NOT NULL DEFAULT 'automated' CHECK (coverage_status IN ('automated', 'partial', 'manual', 'unsupported')),
  category TEXT,
  pack_version TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  PRIMARY KEY (id, version)
);

CREATE TABLE IF NOT EXISTS processing_runs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'completed', 'partial', 'failed')),
  rule_pack_version TEXT NOT NULL,
  rule_pack_hash TEXT NOT NULL,
  started_at TEXT NOT NULL,
  completed_at TEXT,
  summary_json TEXT NOT NULL,
  diagnostics_json TEXT,
  error_summary TEXT
);

CREATE TABLE IF NOT EXISTS rule_results (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES processing_runs(id) ON DELETE CASCADE,
  rule_id TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (
    outcome IN (
      'consistent',
      'potential_discrepancy',
      'not_applicable',
      'insufficient_evidence',
      'manual_verification_required'
    )
  ),
  details_json TEXT NOT NULL,
  evidence_location_ids TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS findings (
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

CREATE TABLE IF NOT EXISTS reviews (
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

CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  actor_user_id TEXT NOT NULL REFERENCES users(id),
  event_type TEXT NOT NULL,
  object_type TEXT NOT NULL,
  object_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS exports (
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

CREATE TABLE IF NOT EXISTS evaluation_runs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  actor_user_id TEXT NOT NULL REFERENCES users(id),
  fixture_set TEXT NOT NULL,
  metrics_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- Enforce append-only guarantees for reviews and audit_events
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

CREATE TRIGGER IF NOT EXISTS prevent_audit_events_update
BEFORE UPDATE ON audit_events
BEGIN
  SELECT RAISE(ABORT, 'Audit events are append-only and cannot be modified');
END;

CREATE TRIGGER IF NOT EXISTS prevent_audit_events_delete
BEFORE DELETE ON audit_events
BEGIN
  SELECT RAISE(ABORT, 'Audit events are append-only and cannot be deleted');
END;

CREATE INDEX IF NOT EXISTS idx_documents_project ON documents(project_id);
CREATE INDEX IF NOT EXISTS idx_locations_doc ON source_locations(document_id);
CREATE INDEX IF NOT EXISTS idx_facts_project ON facts(project_id);
CREATE INDEX IF NOT EXISTS idx_facts_entity ON facts(entity_id);
CREATE INDEX IF NOT EXISTS idx_entities_project ON project_entities(project_id);
CREATE INDEX IF NOT EXISTS idx_findings_project_run ON findings(project_id, run_id);
CREATE INDEX IF NOT EXISTS idx_rule_results_run ON rule_results(run_id);
CREATE INDEX IF NOT EXISTS idx_audit_project ON audit_events(project_id, created_at);
