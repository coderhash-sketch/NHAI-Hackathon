import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { nowIso } from '../db/client.ts';
import { loadRulePack } from '../rules/loader.ts';
import { appendAuditEvent } from '../services/audit.ts';
import { getProjectDiagnostics } from '../services/diagnostics.ts';
import { evaluateExtractionDataset } from './extraction_dataset.ts';
import { evaluateBlindInjection } from './injection.ts';

export async function runFullEvaluationBenchmark(
  db: DatabaseSync,
  params: { projectId: string; actorUserId: string }
) {
  const t0 = Date.now();
  const pack = loadRulePack('nh753b');
  const injectionMetrics = evaluateBlindInjection(pack.rules);
  const extractionMetrics = await evaluateExtractionDataset();
  const projectDiagnostics = getProjectDiagnostics(db, params.projectId);

  // Tally real-data human-classified findings on this project (never fabricated)
  const realClassRows = db
    .prepare(`
      SELECT COALESCE(real_data_classification, 'unclassified') AS cls, COUNT(*) AS cnt
      FROM findings
      WHERE project_id = ?
      GROUP BY COALESCE(real_data_classification, 'unclassified')
    `)
    .all(params.projectId) as Array<{ cls: string; cnt: number }>;

  const realClassificationCounts: Record<string, number> = {
    confirmed_discrepancy: 0,
    ambiguous: 0,
    false_positive: 0,
    consistent: 0,
    unable_to_verify: 0,
    unclassified: 0,
  };
  for (const row of realClassRows) {
    realClassificationCounts[row.cls] = Number(row.cnt || 0);
  }
  const classifiedTotal =
    realClassificationCounts.confirmed_discrepancy +
    realClassificationCounts.ambiguous +
    realClassificationCounts.false_positive +
    realClassificationCounts.consistent +
    realClassificationCounts.unable_to_verify;

  const totalRuntimeMs = Date.now() - t0;
  const metrics = {
    measured_at: nowIso(),
    rule_pack_version: pack.pack_version,
    rule_pack_hash: pack.pack_hash,
    fixture_scope: 'Synthetic NH-753B Benchmark & Blind Error-Injection Suite (non-official test fixtures)',
    blind_injection: injectionMetrics,
    extraction_sample: extractionMetrics,
    evidence_location_accuracy: extractionMetrics.location_accuracy,
    document_processing: {
      total_documents: projectDiagnostics.total_documents,
      parsed_count: projectDiagnostics.parsed_count,
      partial_count: projectDiagnostics.partial_count,
      failed_count: projectDiagnostics.failed_count,
      success_rate: projectDiagnostics.document_success_rate,
      total_processing_duration_ms: projectDiagnostics.total_processing_duration_ms,
      latest_run_diagnostics: projectDiagnostics.latest_run_diagnostics,
    },
    real_data_classification_summary: {
      classified_total: classifiedTotal,
      counts: realClassificationCounts,
      status_note:
        classifiedTotal > 0
          ? `${classifiedTotal} finding(s) classified by human reviewers on active project data.`
          : 'No real-data findings have been classified by human reviewers yet.',
    },
    total_benchmark_runtime_ms: totalRuntimeMs,
    manual_real_sample_review:
      classifiedTotal > 0
        ? `${classifiedTotal} classified project finding(s) recorded`
        : 'Not yet measured (official NHAI sample files are excluded from repository)',
  };

  const evalId = randomUUID();
  db.prepare(`
    INSERT INTO evaluation_runs (id, project_id, actor_user_id, fixture_set, metrics_json, created_at)
    VALUES (?, ?, ?, 'nh753b_synthetic_v2', ?, ?)
  `).run(evalId, params.projectId, params.actorUserId, JSON.stringify(metrics), nowIso());

  appendAuditEvent(db, {
    projectId: params.projectId,
    actorUserId: params.actorUserId,
    eventType: 'evaluation.executed',
    objectType: 'evaluation_run',
    objectId: evalId,
    payload: {
      suite_size: injectionMetrics.suite_size,
      labelled_fields: extractionMetrics.labelled_fields_count,
      overall_precision: injectionMetrics.overall_precision,
      overall_recall: injectionMetrics.overall_recall,
      overall_f1: injectionMetrics.overall_f1,
    },
  });

  return { id: evalId, metrics };
}

export function getLatestEvaluation(db: DatabaseSync, projectId: string) {
  const row = db
    .prepare('SELECT id, fixture_set, metrics_json, created_at FROM evaluation_runs WHERE project_id = ? ORDER BY created_at DESC LIMIT 1')
    .get(projectId) as
    | { id: string; fixture_set: string; metrics_json: string; created_at: string }
    | undefined;

  if (!row) {
    return {
      status: 'not_measured',
      metrics: null,
    };
  }

  return {
    status: 'measured',
    id: row.id,
    fixture_set: row.fixture_set,
    created_at: row.created_at,
    metrics: JSON.parse(row.metrics_json),
  };
}

export function getEvaluationHistory(db: DatabaseSync, projectId: string) {
  const rows = db
    .prepare(`
      SELECT er.id, er.fixture_set, er.metrics_json, er.created_at, u.display_name AS actor_name
      FROM evaluation_runs er
      LEFT JOIN users u ON u.id = er.actor_user_id
      WHERE er.project_id = ?
      ORDER BY er.created_at DESC
      LIMIT 25
    `)
    .all(projectId) as Array<{
    id: string;
    fixture_set: string;
    metrics_json: string;
    created_at: string;
    actor_name: string | null;
  }>;

  return {
    history: rows.map((r) => {
      const m = JSON.parse(r.metrics_json) as Record<string, any>;
      return {
        id: r.id,
        fixture_set: r.fixture_set,
        created_at: r.created_at,
        actor_name: r.actor_name,
        suite_size: m.blind_injection?.suite_size ?? null,
        overall_precision: m.blind_injection?.overall_precision ?? null,
        overall_recall: m.blind_injection?.overall_recall ?? null,
        overall_f1: m.blind_injection?.overall_f1 ?? null,
        overall_fpr: m.blind_injection?.overall_fpr ?? null,
        labelled_fields_count: m.extraction_sample?.labelled_fields_count ?? null,
        value_accuracy: m.extraction_sample?.value_accuracy ?? null,
        location_accuracy: m.extraction_sample?.location_accuracy ?? null,
        runtime_ms: m.total_benchmark_runtime_ms ?? null,
      };
    }),
  };
}
