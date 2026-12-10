export type UserRole = 'admin' | 'analyst' | 'reviewer';

export interface AuthUser {
  id: string;
  email: string;
  display_name: string;
  role: UserRole;
  is_demo: boolean;
}

export interface ProjectSummary {
  id: string;
  name: string;
  project_code: string;
  highway_name: string | null;
  start_chainage_m: number | null;
  end_chainage_m: number | null;
  status: string;
  created_at: string;
  updated_at: string;
  latest_run: {
    id: string;
    status: string;
    rule_pack_version: string;
    rule_pack_hash: string;
    started_at: string;
    completed_at: string | null;
    summary: {
      stages?: Record<string, string>;
      counts?: {
        documents?: number;
        facts?: number;
        entities?: number;
        entity_links?: number;
        ambiguous_entities?: number;
        findings?: number;
        needs_human?: number;
        rule_outcomes?: Record<string, number>;
      };
      duration_ms?: number;
    };
    error_summary: string | null;
  } | null;
  counts: {
    documents: number;
    facts: number;
    potential_discrepancies: number;
    needs_human: number;
  };
}

export interface DocumentItem {
  id: string;
  project_id: string;
  filename: string;
  document_type: string;
  version_tag: string | null;
  sha256: string;
  sha256_suffix: string;
  mime_type: string;
  page_count: number | null;
  sheet_count: number | null;
  has_text_layer: boolean | null;
  parse_status: string;
  created_at: string;
}

export interface EvidenceLocation {
  id: string;
  document_id: string;
  document_filename: string;
  document_type: string;
  mime_type?: string;
  has_text_layer?: boolean | null;
  page_number: number | null;
  sheet_name: string | null;
  cell_address: string | null;
  bbox_x0: number | null;
  bbox_y0: number | null;
  bbox_x1: number | null;
  bbox_y1: number | null;
  locator_text: string | null;
}

export interface FindingItem {
  id: string;
  project_id: string;
  run_id: string;
  rule_id: string;
  rule_version: number;
  clause_reference?: string | null;
  rule_pack_version?: string | null;
  title: string;
  description: string;
  outcome: 'potential_discrepancy';
  severity: 'critical' | 'major' | 'minor' | 'advisory';
  chainage_start_m: number | null;
  chainage_end_m: number | null;
  compared_values: {
    source_a?: Record<string, unknown>;
    source_b?: Record<string, unknown>;
    delta?: Record<string, unknown>;
    min_confidence?: number;
    severity_capped_by_confidence?: boolean;
  };
  evidence_locations: EvidenceLocation[];
  cost_low?: number | null;
  cost_high?: number | null;
  cost_method?: string | null;
  cost_at_risk: {
    low: number;
    high: number;
    method: string;
  } | null;
  cascade_entity_ids?: string[];
  cascade?: Array<{
    id: string;
    kind: string;
    identifier: string | null;
    display_start_chainage: string | null;
    display_end_chainage: string | null;
    document_filename: string | null;
    document_type: string | null;
  }>;
  suggested_action: string;
  status: 'pending_review' | 'accepted' | 'rejected' | 'needs_correction' | 'commented';
  reviews?: Array<{
    id: string;
    finding_id: string;
    reviewer_user_id: string;
    reviewer_name: string;
    decision: 'accept' | 'reject' | 'edit' | 'comment';
    comment: string;
    edited_fields: Record<string, unknown> | null;
    created_at: string;
  }>;
  created_at: string;
  updated_at: string;
}

export interface NeedsHumanResponse {
  run_id: string | null;
  rule_items: Array<{
    id: string;
    item_type: 'rule_abstention';
    rule_id: string;
    title: string;
    outcome: 'insufficient_evidence' | 'manual_verification_required';
    details: Record<string, unknown>;
    evidence_locations: EvidenceLocation[];
    created_at: string;
  }>;
  entity_items: Array<{
    id: string;
    item_type: 'ambiguous_entity' | 'unresolved_entity';
    kind: string;
    identifier: string | null;
    display_start_chainage: string | null;
    display_end_chainage: string | null;
    match_confidence: number;
    resolution_status: string;
    candidates: Array<{
      link_id: string;
      target_entity_id: string;
      target_identifier: string | null;
      target_start: string | null;
      target_end: string | null;
      match_confidence: number;
      rationale: Record<string, unknown>;
    }>;
  }>;
}

export interface ProjectEntityItem {
  id: string;
  kind: string;
  identifier: string | null;
  chainage_start_m: number | null;
  chainage_end_m: number | null;
  display_start_chainage: string | null;
  display_end_chainage: string | null;
  resolution_status: string;
  match_confidence: number;
  document_filename: string | null;
  document_type: string | null;
}

export interface AuditEventItem {
  id: string;
  project_id: string;
  actor_user_id: string;
  actor_name: string;
  actor_role: string;
  event_type: string;
  object_type: string;
  object_id: string;
  payload: Record<string, unknown>;
  created_at: string;
}

export interface RulePackResponse {
  pack_id: string;
  pack_version: string;
  title: string;
  description: string;
  pack_hash: string;
  rules: Array<{
    id: string;
    version: number;
    title: string;
    description: string;
    applies_to: string[];
    tolerance: Record<string, unknown> | null;
    clause_reference: string | null;
    default_severity: string;
    approval_status: string;
    content_hash: string;
  }>;
}

export interface EvaluationState {
  status: 'not_measured' | 'measured';
  id?: string;
  created_at?: string;
  metrics: {
    measured_at: string;
    fixture_scope: string;
    blind_injection: {
      suite_size: number;
      runtime_ms: number;
      overall_precision: number | null;
      overall_recall: number | null;
      per_rule: Array<{
        rule_id: string;
        sample_count: number;
        tp: number;
        fp: number;
        tn: number;
        fn: number;
        precision: number | null;
        recall: number | null;
      }>;
    };
    extraction_sample: {
      labelled_fields_count: number;
      target_sample_note: string;
      value_accuracy: number;
      unit_accuracy: number;
      location_accuracy: number;
    };
    evidence_location_accuracy: number;
    total_benchmark_runtime_ms: number;
    manual_real_sample_review: string;
  } | null;
}
