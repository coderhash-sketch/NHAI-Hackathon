import type { DatabaseSync } from 'node:sqlite';
import { AppError } from '../core/errors.ts';
import { formatSourceLocationRow } from '../ingestion/inventory.ts';
import { buildProjectGraph, getCascadeDetailsForEntities } from '../resolution/cascade.ts';

export interface FindingFilterQuery {
  run_id?: string;
  severity?: string;
  status?: string;
  rule_id?: string;
  document_id?: string;
  chainage_from?: number;
  chainage_to?: number;
  sort?: string;
}

const SEVERITY_ORDER: Record<string, number> = {
  critical: 0,
  major: 1,
  minor: 2,
  advisory: 3,
};

export function resolveActiveRunId(db: DatabaseSync, projectId: string, requestedRunId?: string): string | null {
  if (requestedRunId) return requestedRunId;
  const latest = db
    .prepare('SELECT id FROM processing_runs WHERE project_id = ? ORDER BY started_at DESC LIMIT 1')
    .get(projectId) as { id: string } | undefined;
  return latest?.id ?? null;
}

function parseCostRecord(r: Record<string, unknown>) {
  if (r.cost_record_json) {
    try {
      return JSON.parse(String(r.cost_record_json));
    } catch {
      // fall through
    }
  }
  if (r.cost_low !== null && r.cost_low !== undefined && r.cost_high !== null && r.cost_high !== undefined) {
    return {
      finding_id: r.id,
      boq_item_id: null,
      workbook_name: null,
      sheet_name: null,
      cell_references: [],
      quantity: null,
      rate: null,
      unit: null,
      formula: null,
      low: String(r.cost_low),
      high: String(r.cost_high),
      mapping_confidence: null,
      calculation_status: 'calculated',
      not_calculated_reason: null,
      cost_method: r.cost_method ?? null,
    };
  }
  return {
    finding_id: r.id,
    boq_item_id: null,
    workbook_name: null,
    sheet_name: null,
    cell_references: [],
    quantity: null,
    rate: null,
    unit: null,
    formula: null,
    low: null,
    high: null,
    mapping_confidence: null,
    calculation_status: 'not_calculated',
    not_calculated_reason: 'Insufficient quantity/rate mapping',
    cost_method: null,
  };
}

export function listProjectFindings(db: DatabaseSync, projectId: string, query: FindingFilterQuery) {
  const runId = resolveActiveRunId(db, projectId, query.run_id);
  if (!runId) {
    return { run_id: null, findings: [] };
  }

  const conditions: string[] = ['f.project_id = ?', 'f.run_id = ?'];
  const params: Array<string | number> = [projectId, runId];

  if (query.severity) {
    conditions.push('f.severity = ?');
    params.push(query.severity);
  }
  if (query.status) {
    conditions.push('f.status = ?');
    params.push(query.status);
  }
  if (query.rule_id) {
    conditions.push('f.rule_id = ?');
    params.push(query.rule_id);
  }
  if (query.chainage_from !== undefined && Number.isFinite(query.chainage_from)) {
    conditions.push('(f.chainage_end_m IS NULL OR f.chainage_end_m >= ?)');
    params.push(query.chainage_from);
  }
  if (query.chainage_to !== undefined && Number.isFinite(query.chainage_to)) {
    conditions.push('(f.chainage_start_m IS NULL OR f.chainage_start_m <= ?)');
    params.push(query.chainage_to);
  }

  const rows = db
    .prepare(`SELECT f.* FROM findings f WHERE ${conditions.join(' AND ')}`)
    .all(...params) as Array<Record<string, unknown>>;

  const locStmt = db.prepare(`
    SELECT sl.*, d.filename, d.document_type, d.mime_type
    FROM source_locations sl
    JOIN documents d ON d.id = sl.document_id
    WHERE sl.id = ?
  `);

  let mapped = rows.map((r) => {
    const locIds = JSON.parse(String(r.evidence_location_ids || '[]')) as string[];
    const evidenceLocations = locIds
      .map((lid) => locStmt.get(lid) as Record<string, unknown> | undefined)
      .filter(Boolean)
      .map((sl) => ({
        ...formatSourceLocationRow(sl!),
        document_filename: sl!.filename,
        document_type: sl!.document_type,
        mime_type: sl!.mime_type,
      }));

    return {
      id: r.id,
      project_id: r.project_id,
      run_id: r.run_id,
      rule_id: r.rule_id,
      rule_version: r.rule_version,
      title: r.title,
      description: r.description,
      outcome: r.outcome,
      severity: r.severity,
      chainage_start_m: r.chainage_start_m ?? null,
      chainage_end_m: r.chainage_end_m ?? null,
      compared_values: JSON.parse(String(r.compared_values || '{}')),
      evidence_location_ids: locIds,
      evidence_locations: evidenceLocations,
      cost_low: r.cost_low !== null && r.cost_low !== undefined ? Number(r.cost_low) : null,
      cost_high: r.cost_high !== null && r.cost_high !== undefined ? Number(r.cost_high) : null,
      cost_method: r.cost_method ?? null,
      cost_at_risk:
        r.cost_low !== null && r.cost_high !== null
          ? { low: Number(r.cost_low), high: Number(r.cost_high), method: r.cost_method }
          : null,
      cost_record: parseCostRecord(r),
      cascade_entity_ids: JSON.parse(String(r.cascade_entity_ids || '[]')),
      suggested_action: r.suggested_action,
      status: r.status,
      real_data_classification: r.real_data_classification ?? null,
      created_at: r.created_at,
      updated_at: r.updated_at,
    };
  });

  if (query.document_id) {
    mapped = mapped.filter((f) =>
      f.evidence_locations.some((el) => el.document_id === query.document_id)
    );
  }

  const sortBy = query.sort || 'severity';
  mapped.sort((a, b) => {
    if (sortBy === 'cost_at_risk') {
      const ca = a.cost_high ?? -1;
      const cb = b.cost_high ?? -1;
      if (cb !== ca) return cb - ca;
    } else if (sortBy === 'chainage') {
      const cha = Number(a.chainage_start_m ?? Number.MAX_SAFE_INTEGER);
      const chb = Number(b.chainage_start_m ?? Number.MAX_SAFE_INTEGER);
      if (cha !== chb) return cha - chb;
    }
    const sa = SEVERITY_ORDER[String(a.severity)] ?? 9;
    const sb = SEVERITY_ORDER[String(b.severity)] ?? 9;
    if (sa !== sb) return sa - sb;
    return (b.cost_high ?? -1) - (a.cost_high ?? -1);
  });

  return { run_id: runId, findings: mapped };
}

export function getFindingDetail(db: DatabaseSync, findingId: string) {
  const r = db.prepare('SELECT * FROM findings WHERE id = ?').get(findingId) as
    | Record<string, unknown>
    | undefined;
  if (!r) {
    throw new AppError(404, 'FINDING_NOT_FOUND', 'Finding not found.');
  }

  const locIds = JSON.parse(String(r.evidence_location_ids || '[]')) as string[];
  const locStmt = db.prepare(`
    SELECT sl.*, d.filename, d.document_type, d.mime_type, d.has_text_layer
    FROM source_locations sl
    JOIN documents d ON d.id = sl.document_id
    WHERE sl.id = ?
  `);

  const evidenceLocations = locIds
    .map((lid) => locStmt.get(lid) as Record<string, unknown> | undefined)
    .filter(Boolean)
    .map((sl) => ({
      ...formatSourceLocationRow(sl!),
      document_filename: sl!.filename,
      document_type: sl!.document_type,
      mime_type: sl!.mime_type,
      has_text_layer: sl!.has_text_layer === null ? null : Boolean(sl!.has_text_layer),
    }));

  const comparedValues = JSON.parse(String(r.compared_values || '{}')) as Record<string, unknown>;
  const cascadeIds = JSON.parse(String(r.cascade_entity_ids || '[]')) as string[];

  const entityStmt = db.prepare(`
    SELECT pe.id, pe.kind, pe.identifier, pe.display_start_chainage, pe.display_end_chainage,
           (SELECT d.filename FROM facts f JOIN documents d ON d.id = f.document_id WHERE f.entity_id = pe.id LIMIT 1) AS document_filename,
           (SELECT d.document_type FROM facts f JOIN documents d ON d.id = f.document_id WHERE f.entity_id = pe.id LIMIT 1) AS document_type
    FROM project_entities pe
    WHERE pe.id = ?
  `);
  const cascade = cascadeIds
    .map((cid) => entityStmt.get(cid) as Record<string, unknown> | undefined)
    .filter(Boolean);

  // Build interactive multi-tier dependency graph from stored seed entity IDs (or fallback to finding's linked location entities)
  let seedIds = Array.isArray(comparedValues.source_entity_ids)
    ? (comparedValues.source_entity_ids as string[])
    : [];
  if (seedIds.length === 0 && locIds.length > 0) {
    const placeholders = locIds.map(() => '?').join(', ');
    const linked = db
      .prepare(`SELECT DISTINCT entity_id FROM facts WHERE source_location_id IN (${placeholders}) AND entity_id IS NOT NULL`)
      .all(...locIds) as Array<{ entity_id: string }>;
    seedIds = linked.map((x) => x.entity_id);
  }

  const projectGraph = buildProjectGraph(db, String(r.project_id));
  const cascadeExpanded = getCascadeDetailsForEntities(db, projectGraph, seedIds);

  const reviews = db
    .prepare(`
      SELECT rv.id, rv.finding_id, rv.reviewer_user_id, u.display_name AS reviewer_name,
             rv.decision, rv.comment, rv.decision_reason, rv.edited_fields_json, rv.created_at
      FROM reviews rv
      JOIN users u ON u.id = rv.reviewer_user_id
      WHERE rv.finding_id = ?
      ORDER BY rv.created_at ASC
    `)
    .all(findingId) as Array<Record<string, unknown>>;

  const ruleRow = db
    .prepare('SELECT clause_reference, pack_version, content_hash, coverage_status, category FROM rules WHERE id = ? AND version = ?')
    .get(String(r.rule_id), Number(r.rule_version)) as
    | {
        clause_reference: string | null;
        pack_version: string;
        content_hash: string;
        coverage_status?: string;
        category?: string;
      }
    | undefined;

  return {
    id: r.id,
    project_id: r.project_id,
    run_id: r.run_id,
    rule_id: r.rule_id,
    rule_version: r.rule_version,
    clause_reference: ruleRow?.clause_reference ?? null,
    rule_pack_version: ruleRow?.pack_version ?? null,
    rule_coverage_status: ruleRow?.coverage_status ?? 'automated',
    rule_category: ruleRow?.category ?? null,
    title: r.title,
    description: r.description,
    outcome: r.outcome,
    severity: r.severity,
    chainage_start_m: r.chainage_start_m ?? null,
    chainage_end_m: r.chainage_end_m ?? null,
    compared_values: comparedValues,
    evidence_locations: evidenceLocations,
    cost_at_risk:
      r.cost_low !== null && r.cost_high !== null
        ? { low: Number(r.cost_low), high: Number(r.cost_high), method: r.cost_method }
        : null,
    cost_record: parseCostRecord(r),
    cascade,
    cascade_items: cascadeExpanded.cascadeItems,
    cascade_graph: cascadeExpanded.cascadeGraph,
    suggested_action: r.suggested_action,
    status: r.status,
    real_data_classification: r.real_data_classification ?? null,
    reviews: reviews.map((rv) => ({
      id: rv.id,
      finding_id: rv.finding_id,
      reviewer_user_id: rv.reviewer_user_id,
      reviewer_name: rv.reviewer_name,
      decision: rv.decision,
      comment: rv.comment,
      decision_reason: rv.decision_reason ?? null,
      edited_fields: rv.edited_fields_json ? JSON.parse(String(rv.edited_fields_json)) : null,
      created_at: rv.created_at,
    })),
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

export function listNeedsHumanQueue(db: DatabaseSync, projectId: string, requestedRunId?: string) {
  const runId = resolveActiveRunId(db, projectId, requestedRunId);
  const locStmt = db.prepare(`
    SELECT sl.*, d.filename, d.document_type, d.mime_type
    FROM source_locations sl
    JOIN documents d ON d.id = sl.document_id
    WHERE sl.id = ?
  `);

  const ruleItems = runId
    ? (
        db
          .prepare(`
            SELECT rr.*, r.title AS rule_title
            FROM rule_results rr
            LEFT JOIN rules r ON r.id = rr.rule_id
            WHERE rr.run_id = ? AND rr.outcome IN ('insufficient_evidence', 'manual_verification_required')
            ORDER BY rr.created_at ASC
          `)
          .all(runId) as Array<Record<string, unknown>>
      ).map((rr) => {
        const locIds = JSON.parse(String(rr.evidence_location_ids || '[]')) as string[];
        const locations = locIds
          .map((lid) => locStmt.get(lid) as Record<string, unknown> | undefined)
          .filter(Boolean)
          .map((sl) => ({
            ...formatSourceLocationRow(sl!),
            document_filename: sl!.filename,
            document_type: sl!.document_type,
          }));

        return {
          id: rr.id,
          item_type: 'rule_abstention',
          rule_id: rr.rule_id,
          title: rr.rule_title || rr.rule_id,
          outcome: rr.outcome,
          details: JSON.parse(String(rr.details_json || '{}')),
          evidence_locations: locations,
          created_at: rr.created_at,
        };
      })
    : [];

  const ambiguousEntities = (
    db
      .prepare(`
        SELECT pe.* FROM project_entities pe
        WHERE pe.project_id = ? AND pe.resolution_status IN ('ambiguous', 'unresolved')
      `)
      .all(projectId) as Array<Record<string, unknown>>
  ).map((pe) => {
    const links = db
      .prepare(`
        SELECT el.*, te.identifier AS target_identifier, te.display_start_chainage AS target_start,
               te.display_end_chainage AS target_end, te.kind AS target_kind
        FROM entity_links el
        JOIN project_entities te ON te.id = el.target_entity_id
        WHERE el.source_entity_id = ?
      `)
      .all(String(pe.id)) as Array<Record<string, unknown>>;

    return {
      id: pe.id,
      item_type: pe.resolution_status === 'ambiguous' ? 'ambiguous_entity' : 'unresolved_entity',
      kind: pe.kind,
      identifier: pe.identifier,
      display_start_chainage: pe.display_start_chainage,
      display_end_chainage: pe.display_end_chainage,
      match_confidence: Number(pe.match_confidence ?? '0.5'),
      resolution_status: pe.resolution_status,
      candidates: links.map((l) => ({
        link_id: l.id,
        target_entity_id: l.target_entity_id,
        target_identifier: l.target_identifier,
        target_start: l.target_start,
        target_end: l.target_end,
        match_confidence: Number(l.match_confidence),
        rationale: JSON.parse(String(l.rationale || '{}')),
      })),
    };
  });

  return {
    run_id: runId,
    rule_items: ruleItems,
    entity_items: ambiguousEntities,
  };
}

export function listProjectEntities(db: DatabaseSync, projectId: string) {
  const rows = db
    .prepare(`
      SELECT pe.id, pe.kind, pe.identifier, pe.start_chainage_m, pe.end_chainage_m,
             pe.display_start_chainage, pe.display_end_chainage, pe.resolution_status, pe.match_confidence,
             (SELECT d.filename FROM facts f JOIN documents d ON d.id = f.document_id WHERE f.entity_id = pe.id LIMIT 1) AS document_filename,
             (SELECT d.document_type FROM facts f JOIN documents d ON d.id = f.document_id WHERE f.entity_id = pe.id LIMIT 1) AS document_type
      FROM project_entities pe
      WHERE pe.project_id = ?
      ORDER BY COALESCE(pe.start_chainage_m, 99999999) ASC, pe.kind ASC
    `)
    .all(projectId) as Array<Record<string, unknown>>;

  return {
    entities: rows.map((r) => ({
      id: String(r.id),
      kind: String(r.kind),
      identifier: r.identifier ? String(r.identifier) : null,
      chainage_start_m:
        r.start_chainage_m !== null && r.start_chainage_m !== undefined
          ? Number(r.start_chainage_m)
          : null,
      chainage_end_m:
        r.end_chainage_m !== null && r.end_chainage_m !== undefined
          ? Number(r.end_chainage_m)
          : null,
      display_start_chainage: r.display_start_chainage ? String(r.display_start_chainage) : null,
      display_end_chainage: r.display_end_chainage ? String(r.display_end_chainage) : null,
      resolution_status: String(r.resolution_status),
      match_confidence: Number(r.match_confidence ?? 0.5),
      document_filename: r.document_filename ? String(r.document_filename) : null,
      document_type: r.document_type ? String(r.document_type) : null,
    })),
  };
}

export function listProjectRuleResults(
  db: DatabaseSync,
  projectId: string,
  requestedRunId?: string
) {
  const runId = resolveActiveRunId(db, projectId, requestedRunId);
  if (!runId) {
    return { run_id: null, rule_results: [] };
  }

  const rows = db
    .prepare(
      `
      SELECT rr.id, rr.run_id, rr.rule_id, rr.outcome, rr.details_json, rr.evidence_location_ids, rr.created_at
      FROM rule_results rr
      WHERE rr.run_id = ?
      ORDER BY rr.rule_id ASC, rr.created_at ASC
    `
    )
    .all(runId) as Array<Record<string, unknown>>;

  return {
    run_id: runId,
    rule_results: rows.map((rr) => ({
      id: String(rr.id),
      run_id: String(rr.run_id),
      rule_id: String(rr.rule_id),
      outcome: String(rr.outcome),
      details: JSON.parse(String(rr.details_json || '{}')) as Record<string, unknown>,
      evidence_location_ids: JSON.parse(String(rr.evidence_location_ids || '[]')) as string[],
      created_at: String(rr.created_at),
    })),
  };
}

