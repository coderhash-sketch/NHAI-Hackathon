import type { DatabaseSync } from 'node:sqlite';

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

export function getProjectDiagnostics(db: DatabaseSync, projectId: string): ProjectDiagnosticsReport {
  const docs = db
    .prepare(`
      SELECT d.id, d.filename, d.document_type, d.parse_status, d.has_text_layer,
             d.file_size_bytes, d.processing_duration_ms, d.classification_confidence,
             d.manual_classification_required, d.error_details,
             (SELECT COUNT(*) FROM facts f WHERE f.document_id = d.id) AS fact_count
      FROM documents d
      WHERE d.project_id = ?
      ORDER BY d.created_at DESC
    `)
    .all(projectId) as Array<{
    id: string;
    filename: string;
    document_type: string;
    parse_status: string;
    has_text_layer: number | null;
    file_size_bytes: number | null;
    processing_duration_ms: number | null;
    classification_confidence: string | null;
    manual_classification_required: number;
    error_details: string | null;
    fact_count: number;
  }>;

  const latestRun = db
    .prepare(`
      SELECT id, status, diagnostics_json, summary_json
      FROM processing_runs
      WHERE project_id = ?
      ORDER BY started_at DESC
      LIMIT 1
    `)
    .get(projectId) as
    | { id: string; status: string; diagnostics_json: string | null; summary_json: string }
    | undefined;

  const parsedCount = docs.filter((d) => d.parse_status === 'parsed').length;
  const partialCount = docs.filter((d) => d.parse_status === 'partial' || d.parse_status === 'requires_manual_review').length;
  const failedCount = docs.filter((d) => d.parse_status === 'failed').length;
  const queuedCount = docs.filter((d) => d.parse_status === 'queued' || d.parse_status === 'parsing').length;

  const processed = docs.filter((d) => d.parse_status !== 'queued' && d.parse_status !== 'parsing').length;
  const successRate = processed > 0 ? Number(((parsedCount + partialCount) / processed).toFixed(4)) : null;

  let latestDiagnostics: Record<string, unknown> | null = null;
  if (latestRun?.diagnostics_json) {
    try {
      latestDiagnostics = JSON.parse(latestRun.diagnostics_json);
    } catch {
      latestDiagnostics = null;
    }
  } else if (latestRun?.summary_json) {
    try {
      latestDiagnostics = JSON.parse(latestRun.summary_json);
    } catch {
      latestDiagnostics = null;
    }
  }

  return {
    project_id: projectId,
    total_documents: docs.length,
    parsed_count: parsedCount,
    partial_count: partialCount,
    failed_count: failedCount,
    queued_count: queuedCount,
    document_success_rate: successRate,
    total_facts: docs.reduce((acc, d) => acc + Number(d.fact_count || 0), 0),
    total_processing_duration_ms: docs.reduce((acc, d) => acc + Number(d.processing_duration_ms || 0), 0),
    latest_run_id: latestRun?.id ?? null,
    latest_run_status: latestRun?.status ?? null,
    latest_run_diagnostics: latestDiagnostics,
    documents: docs.map((d) => ({
      id: d.id,
      filename: d.filename,
      document_type: d.document_type,
      parse_status: d.parse_status,
      has_text_layer: d.has_text_layer === null ? null : Boolean(d.has_text_layer),
      file_size_bytes: d.file_size_bytes !== null ? Number(d.file_size_bytes) : null,
      processing_duration_ms: d.processing_duration_ms !== null ? Number(d.processing_duration_ms) : null,
      classification_confidence: d.classification_confidence ? Number(d.classification_confidence) : null,
      manual_classification_required: Boolean(d.manual_classification_required),
      fact_count: Number(d.fact_count || 0),
      error_details: d.error_details ?? null,
    })),
  };
}
