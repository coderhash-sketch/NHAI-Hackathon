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

export type DocumentClassType =
  | 'report'
  | 'tcs_schedule'
  | 'tcs_drawing'
  | 'schedule_a'
  | 'schedule_b'
  | 'schedule_c'
  | 'schedule_d'
  | 'traffic_survey'
  | 'pavement_design'
  | 'workbook'
  | 'presentation'
  | 'supporting_technical'
  | 'unknown';

export interface DocumentItem {
  id: string;
  project_id: string;
  filename: string;
  document_type: string;
  version_tag: string | null;
  sha256: string;
  sha256_suffix: string;
  mime_type: string;
  file_size_bytes: number | null;
  page_count: number | null;
  sheet_count: number | null;
  has_text_layer: boolean | null;
  classification_confidence: number | null;
  manual_classification_required: boolean;
  parse_status: string;
  processing_duration_ms: number | null;
  error_details: string | null;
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

export interface CostAtRiskRecord {
  finding_id: string;
  boq_item_id: string | null;
  workbook_name: string | null;
  sheet_name: string | null;
  cell_references: string[];
  quantity: string | number | null;
  rate: string | number | null;
  unit: string | null;
  formula: string | null;
  low: string | number | null;
  high: string | number | null;
  mapping_confidence: number | null;
  calculation_status: 'calculated' | 'not_calculated';
  not_calculated_reason: string | null;
  cost_method?: string | null;
}

export interface CascadeItem {
  id: string;
  kind: string;
  identifier: string | null;
  display_start_chainage: string | null;
  display_end_chainage: string | null;
  document_filename: string | null;
  document_type: string | null;
  dependency_tier: 'direct' | 'indirect';
  relation?: string;
  match_confidence?: number;
}

export interface CascadeGraphNode {
  id: string;
  kind: string;
  label: string;
  document_filename: string | null;
  document_type: string | null;
  chainage: string | null;
  tier: 'source' | 'direct' | 'indirect';
}

export interface CascadeGraphEdge {
  id: string;
  source: string;
  target: string;
  relation: string;
  confidence: number;
}

export type FindingStatus =
  | 'pending_review'
  | 'accepted'
  | 'rejected'
  | 'needs_correction'
  | 'commented'
  | 'further_verification_requested'
  | 'resolved';

export type ReviewDecisionType =
  | 'accept'
  | 'reject'
  | 'edit'
  | 'comment'
  | 'request_verification'
  | 'resolve';

export type RealDataClassification =
  | 'confirmed_discrepancy'
  | 'ambiguous'
  | 'false_positive'
  | 'consistent'
  | 'unable_to_verify';

export interface FindingItem {
  id: string;
  project_id: string;
  run_id: string;
  rule_id: string;
  rule_version: number;
  clause_reference?: string | null;
  rule_pack_version?: string | null;
  rule_coverage_status?: 'automated' | 'partial' | 'manual' | 'unsupported';
  rule_category?: string | null;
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
    source_entity_ids?: string[];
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
  cost_record?: CostAtRiskRecord;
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
  cascade_items?: CascadeItem[];
  cascade_graph?: {
    nodes: CascadeGraphNode[];
    edges: CascadeGraphEdge[];
  };
  suggested_action: string;
  status: FindingStatus;
  real_data_classification?: RealDataClassification | null;
  reviews?: Array<{
    id: string;
    finding_id: string;
    reviewer_user_id: string;
    reviewer_name: string;
    decision: ReviewDecisionType;
    comment: string;
    decision_reason?: string | null;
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

export type RuleCoverageStatus = 'automated' | 'partial' | 'manual' | 'unsupported';

export interface RulePackResponse {
  pack_id: string;
  pack_version: string;
  title: string;
  description: string;
  pack_hash: string;
  rules: Array<{
    id: string;
    version: number;
    category?: string;
    coverage_status?: RuleCoverageStatus;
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

export interface ProjectRuleResultItem {
  id: string;
  run_id: string;
  rule_id: string;
  outcome:
    | 'consistent'
    | 'potential_discrepancy'
    | 'not_applicable'
    | 'insufficient_evidence'
    | 'manual_verification_required';
  details: Record<string, unknown>;
  evidence_location_ids: string[];
  created_at: string;
}

export interface ProjectRuleResultsResponse {
  run_id: string | null;
  rule_results: ProjectRuleResultItem[];
}

export interface CompletenessSlot {
  document_type: string;
  label: string;
  requirement_level: 'core' | 'recommended' | 'optional';
  status: 'present' | 'missing' | 'partial' | 'duplicate';
  document_count: number;
  documents: Array<{
    id: string;
    filename: string;
    parse_status: string;
    version_tag: string | null;
    classification_confidence: number | null;
  }>;
  note: string;
}

export interface ProjectCompletenessReport {
  project_id: string;
  readiness_pct: number;
  core_present_count: number;
  core_total_count: number;
  total_documents: number;
  unclassified_documents: Array<{
    id: string;
    filename: string;
    document_type: string;
    classification_confidence: number | null;
  }>;
  slots: CompletenessSlot[];
  disclaimer: string;
}

export interface VersionComparisonResult {
  project_id: string;
  baseline_version: string;
  target_version: string;
  available_versions: string[];
  document_changes: {
    added: Array<{ filename: string; document_type: string; sha256_suffix: string }>;
    removed: Array<{ filename: string; document_type: string; sha256_suffix: string }>;
    modified: Array<{ filename: string; document_type: string; baseline_sha: string; target_sha: string }>;
    unchanged_count: number;
  };
  chainage_and_tcs_changes: Array<{
    key: string;
    kind: string;
    baseline_value: string | null;
    target_value: string | null;
    change_type: 'added' | 'removed' | 'modified';
  }>;
  boq_changes: Array<{
    item_code: string;
    parameter: string;
    baseline_value: string | null;
    target_value: string | null;
    delta: string | null;
    change_type: 'added' | 'removed' | 'modified';
  }>;
  notice: string;
}

export interface ProjectDiagnosticsReport {
  project_id: string;
  total_documents: number;
  parsed_count: number;
  partial_count: number;
  failed_count: number;
  queued_count: number;
  document_success_rate: number | null;
  total_facts: number;
  total_processing_duration_ms: number;
  latest_run_id: string | null;
  latest_run_status: string | null;
  latest_run_diagnostics: Record<string, unknown> | null;
  documents: Array<{
    id: string;
    filename: string;
    document_type: string;
    parse_status: string;
    has_text_layer: boolean | null;
    file_size_bytes: number | null;
    processing_duration_ms: number | null;
    classification_confidence: number | null;
    manual_classification_required: boolean;
    fact_count: number;
    error_details: string | null;
  }>;
}

export interface ConfidenceInterval {
  low: number;
  high: number;
}

export interface EvaluationState {
  status: 'not_measured' | 'measured';
  id?: string;
  fixture_set?: string;
  created_at?: string;
  metrics: {
    measured_at: string;
    rule_pack_version?: string;
    rule_pack_hash?: string;
    fixture_scope: string;
    blind_injection: {
      suite_size: number;
      mutation_types_tested?: string[];
      runtime_ms: number;
      confusion_matrix?: { tp: number; fp: number; tn: number; fn: number };
      overall_precision: number | null;
      overall_recall: number | null;
      overall_f1?: number | null;
      overall_fpr?: number | null;
      precision_ci95?: ConfidenceInterval | null;
      recall_ci95?: ConfidenceInterval | null;
      fpr_ci95?: ConfidenceInterval | null;
      failed_cases?: Array<{
        case_id: string;
        rule_id: string;
        mutation_type: string;
        expected: boolean;
        actual_outcome: string;
      }>;
      per_rule: Array<{
        rule_id: string;
        sample_count: number;
        status_label?: 'Measured' | 'Insufficient Test Data';
        tp: number;
        fp: number;
        tn: number;
        fn: number;
        precision: number | null;
        recall: number | null;
        f1_score?: number | null;
        false_positive_rate?: number | null;
        precision_ci95?: ConfidenceInterval | null;
        recall_ci95?: ConfidenceInterval | null;
      }>;
    };
    extraction_sample: {
      labelled_fields_count: number;
      target_sample_note: string;
      value_accuracy: number;
      unit_accuracy: number;
      location_accuracy: number;
      per_document?: Array<{
        document_name: string;
        document_type: string;
        field_count: number;
        value_accuracy: number;
        unit_accuracy: number;
        location_accuracy: number;
      }>;
    };
    evidence_location_accuracy: number;
    document_processing?: {
      total_documents: number;
      parsed_count: number;
      partial_count: number;
      failed_count: number;
      success_rate: number | null;
      total_processing_duration_ms: number;
    };
    real_data_classification_summary?: {
      classified_total: number;
      counts: Record<string, number>;
      status_note: string;
    };
    total_benchmark_runtime_ms: number;
    manual_real_sample_review: string;
  } | null;
}

export interface EvaluationHistoryItem {
  id: string;
  fixture_set: string;
  created_at: string;
  actor_name: string | null;
  suite_size: number | null;
  overall_precision: number | null;
  overall_recall: number | null;
  overall_f1: number | null;
  overall_fpr: number | null;
  labelled_fields_count: number | null;
  value_accuracy: number | null;
  location_accuracy: number | null;
  runtime_ms: number | null;
}
