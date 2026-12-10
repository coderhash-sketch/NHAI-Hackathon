export type RuleOutcome =
  | 'consistent'
  | 'potential_discrepancy'
  | 'not_applicable'
  | 'insufficient_evidence'
  | 'manual_verification_required';

export type SeverityLevel = 'critical' | 'major' | 'minor' | 'advisory';

export interface ValidatorFindingCandidate {
  title: string;
  description: string;
  severity_override?: SeverityLevel;
  chainage_start_m: number | null;
  chainage_end_m: number | null;
  compared_values: {
    source_a: Record<string, unknown>;
    source_b: Record<string, unknown>;
    delta?: Record<string, unknown>;
  };
  evidence_location_ids: string[];
  entity_ids: string[];
  min_confidence: number;
  length_delta_m?: number | null;
  direct_cost_delta_inr?: string | null;
  suggested_action: string;
}

export interface ValidatorOutput {
  rule_id: string;
  outcome: RuleOutcome;
  details: Record<string, unknown>;
  evidence_location_ids: string[];
  findings: ValidatorFindingCandidate[];
}

export interface ValidationContext {
  project: {
    id: string;
    start_chainage_m: number | null;
    end_chainage_m: number | null;
  };
  documents: Array<{
    id: string;
    filename: string;
    document_type: string;
    has_text_layer: boolean | null;
    parse_status: string;
  }>;
  entities: Array<{
    id: string;
    kind: string;
    identifier: string | null;
    start_chainage_m: number | null;
    end_chainage_m: number | null;
    display_start_chainage: string | null;
    display_end_chainage: string | null;
    match_confidence: number;
    resolution_status: string;
    document_id: string | null;
    document_type: string | null;
    document_filename: string | null;
    facts: Array<{
      id: string;
      parameter: string;
      raw_text: string;
      value_text: string | null;
      value_decimal: string | null;
      value_integer: number | null;
      unit: string | null;
      confidence: number;
      source_location_id: string;
      sheet_name: string | null;
      cell_address: string | null;
      page_number: number | null;
      locator_text: string | null;
      normalisation_metadata: Record<string, unknown>;
    }>;
  }>;
  unattachedFacts: Array<{
    id: string;
    document_id: string;
    document_type: string;
    parameter: string;
    raw_text: string;
    value_text: string | null;
    value_decimal: string | null;
    value_integer: number | null;
    unit: string | null;
    confidence: number;
    source_location_id: string;
    normalisation_metadata: Record<string, unknown>;
  }>;
  entityLinks: Array<{
    id: string;
    source_entity_id: string;
    target_entity_id: string;
    relation: string;
    match_confidence: number;
    rationale: Record<string, unknown>;
  }>;
}
