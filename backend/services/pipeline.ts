import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { config } from '../core/config.ts';
import { resolveConfinedPath } from '../core/security.ts';
import { nowIso, withTransaction } from '../db/client.ts';
import { parseStoredDocumentFacts } from '../ingestion/inventory.ts';
import { computeIndicativeCostAtRisk } from '../prioritisation/cost_at_risk.ts';
import { resolveSeverityWithConfidenceCap } from '../prioritisation/severity.ts';
import { buildProjectGraph, getCascadeDetailsForEntities } from '../resolution/cascade.ts';
import { resolveProjectEntities } from '../resolution/entity_resolver.ts';
import { executeRuleEngine } from '../rules/engine.ts';
import { loadRulePack } from '../rules/loader.ts';
import type { ValidationContext } from '../rules/validators/types.ts';
import { appendAuditEvent } from './audit.ts';

export const PIPELINE_STAGES = [
  'inventory',
  'parse',
  'normalise',
  'resolve',
  'validate',
  'rank',
] as const;

export function buildValidationContext(db: DatabaseSync, projectId: string): ValidationContext {
  const project = db
    .prepare('SELECT id, start_chainage_m, end_chainage_m FROM projects WHERE id = ?')
    .get(projectId) as { id: string; start_chainage_m: number | null; end_chainage_m: number | null };

  const documents = db
    .prepare('SELECT id, filename, document_type, has_text_layer, parse_status FROM documents WHERE project_id = ?')
    .all(projectId) as Array<{
    id: string;
    filename: string;
    document_type: string;
    has_text_layer: number | null;
    parse_status: string;
  }>;

  const entitiesRows = db
    .prepare(`
      SELECT id, kind, identifier, start_chainage_m, end_chainage_m,
             display_start_chainage, display_end_chainage, match_confidence, resolution_status
      FROM project_entities
      WHERE project_id = ?
    `)
    .all(projectId) as Array<{
    id: string;
    kind: string;
    identifier: string | null;
    start_chainage_m: number | null;
    end_chainage_m: number | null;
    display_start_chainage: string | null;
    display_end_chainage: string | null;
    match_confidence: string | null;
    resolution_status: string;
  }>;

  const factsRows = db
    .prepare(`
      SELECT f.id, f.document_id, d.document_type, d.filename AS document_filename,
             f.source_location_id, f.entity_id, f.parameter, f.raw_text, f.value_text,
             f.value_decimal, f.value_integer, f.unit, f.confidence, f.normalisation_metadata,
             sl.sheet_name, sl.cell_address, sl.page_number, sl.locator_text
      FROM facts f
      JOIN documents d ON d.id = f.document_id
      JOIN source_locations sl ON sl.id = f.source_location_id
      WHERE f.project_id = ?
    `)
    .all(projectId) as Array<{
    id: string;
    document_id: string;
    document_type: string;
    document_filename: string;
    source_location_id: string;
    entity_id: string | null;
    parameter: string;
    raw_text: string;
    value_text: string | null;
    value_decimal: string | null;
    value_integer: number | null;
    unit: string | null;
    confidence: string;
    normalisation_metadata: string;
    sheet_name: string | null;
    cell_address: string | null;
    page_number: number | null;
    locator_text: string | null;
  }>;

  const factsByEntity = new Map<string, typeof factsRows>();
  const unattachedFacts: ValidationContext['unattachedFacts'] = [];

  for (const fr of factsRows) {
    if (fr.entity_id) {
      const arr = factsByEntity.get(fr.entity_id) || [];
      arr.push(fr);
      factsByEntity.set(fr.entity_id, arr);
    } else {
      unattachedFacts.push({
        id: fr.id,
        document_id: fr.document_id,
        document_type: fr.document_type,
        parameter: fr.parameter,
        raw_text: fr.raw_text,
        value_text: fr.value_text,
        value_decimal: fr.value_decimal,
        value_integer: fr.value_integer,
        unit: fr.unit,
        confidence: Number(fr.confidence),
        source_location_id: fr.source_location_id,
        normalisation_metadata: JSON.parse(fr.normalisation_metadata || '{}'),
      });
    }
  }

  const entities: ValidationContext['entities'] = entitiesRows.map((e) => {
    const entFacts = factsByEntity.get(e.id) || [];
    const firstFact = entFacts[0];
    return {
      id: e.id,
      kind: e.kind,
      identifier: e.identifier,
      start_chainage_m: e.start_chainage_m,
      end_chainage_m: e.end_chainage_m,
      display_start_chainage: e.display_start_chainage,
      display_end_chainage: e.display_end_chainage,
      match_confidence: Number(e.match_confidence ?? '0.8'),
      resolution_status: e.resolution_status,
      document_id: firstFact?.document_id ?? null,
      document_type: firstFact?.document_type ?? null,
      document_filename: firstFact?.document_filename ?? null,
      facts: entFacts.map((fr) => ({
        id: fr.id,
        parameter: fr.parameter,
        raw_text: fr.raw_text,
        value_text: fr.value_text,
        value_decimal: fr.value_decimal,
        value_integer: fr.value_integer,
        unit: fr.unit,
        confidence: Number(fr.confidence),
        source_location_id: fr.source_location_id,
        sheet_name: fr.sheet_name,
        cell_address: fr.cell_address,
        page_number: fr.page_number,
        locator_text: fr.locator_text,
        normalisation_metadata: JSON.parse(fr.normalisation_metadata || '{}'),
      })),
    };
  });

  const linkRows = db
    .prepare('SELECT id, source_entity_id, target_entity_id, relation, match_confidence, rationale FROM entity_links WHERE project_id = ?')
    .all(projectId) as Array<{
    id: string;
    source_entity_id: string;
    target_entity_id: string;
    relation: string;
    match_confidence: string;
    rationale: string;
  }>;

  return {
    project,
    documents: documents.map((d) => ({
      id: d.id,
      filename: d.filename,
      document_type: d.document_type,
      has_text_layer: d.has_text_layer === null ? null : Boolean(d.has_text_layer),
      parse_status: d.parse_status,
    })),
    entities,
    unattachedFacts,
    entityLinks: linkRows.map((l) => ({
      id: l.id,
      source_entity_id: l.source_entity_id,
      target_entity_id: l.target_entity_id,
      relation: l.relation,
      match_confidence: Number(l.match_confidence),
      rationale: JSON.parse(l.rationale || '{}'),
    })),
  };
}

function inferAndSyncProjectMetadataFromDocuments(db: DatabaseSync, projectId: string): void {
  const proj = db
    .prepare('SELECT id, name, project_code, highway_name, start_chainage_m, end_chainage_m FROM projects WHERE id = ?')
    .get(projectId) as
    | {
        id: string;
        name: string;
        project_code: string;
        highway_name: string | null;
        start_chainage_m: number | null;
        end_chainage_m: number | null;
      }
    | undefined;
  if (!proj) return;

  const updates: string[] = [];
  const params: Array<string | number> = [];

  // Infer highway_name & project_code from corridor_title_hint if missing
  if (!proj.highway_name || proj.project_code === 'DPR-AUTO') {
    const hintRow = db
      .prepare(`
        SELECT value_text, normalisation_metadata
        FROM facts
        WHERE project_id = ? AND parameter = 'corridor_title_hint'
        ORDER BY created_at ASC
        LIMIT 1
      `)
      .get(projectId) as { value_text: string | null; normalisation_metadata: string } | undefined;

    if (hintRow?.value_text) {
      if (!proj.highway_name) {
        updates.push('highway_name = ?');
        params.push(hintRow.value_text);
      }
      if (proj.project_code === 'DPR-AUTO') {
        const meta = JSON.parse(hintRow.normalisation_metadata || '{}') as { highway_code?: string | null };
        if (meta.highway_code) {
          updates.push('project_code = ?');
          params.push(meta.highway_code);
        } else {
          const tokens = hintRow.value_text
            .replace(/[^A-Za-z0-9\s-]/g, ' ')
            .trim()
            .split(/\s+/)
            .filter(Boolean);
          const candidate3 = tokens.slice(0, 3).join('-').toUpperCase();
          const shortCode =
            candidate3.length <= 28
              ? candidate3
              : tokens.slice(0, 2).join('-').toUpperCase().slice(0, 28);
          if (shortCode.length >= 3) {
            updates.push('project_code = ?');
            params.push(shortCode);
          }
        }
      }
      if (proj.name.startsWith('DPR Review') || proj.name === 'Uploaded DPR Review') {
        updates.push('name = ?');
        params.push(`${hintRow.value_text} DPR Review`);
      }
    }
  }

  // Infer chainage bounds from resolved TCS / section entities when unset
  if (proj.start_chainage_m === null || proj.end_chainage_m === null) {
    const tcsBounds = db
      .prepare(`
        SELECT MIN(pe.start_chainage_m) AS min_s, MAX(pe.end_chainage_m) AS max_e, COUNT(*) AS cnt
        FROM project_entities pe
        WHERE pe.project_id = ?
          AND pe.kind = 'section'
          AND pe.start_chainage_m IS NOT NULL
          AND pe.end_chainage_m IS NOT NULL
          AND pe.end_chainage_m > pe.start_chainage_m
          AND EXISTS (
            SELECT 1 FROM facts f
            WHERE f.entity_id = pe.id AND (f.parameter = 'tcs_number' OR f.normalisation_metadata LIKE '%"tcs_table"%')
          )
      `)
      .get(projectId) as { min_s: number | null; max_e: number | null; cnt: number } | undefined;

    const statedLenRow = db
      .prepare(`
        SELECT value_integer
        FROM facts
        WHERE project_id = ? AND parameter = 'project_length_stated' AND value_integer IS NOT NULL
        ORDER BY created_at ASC
        LIMIT 1
      `)
      .get(projectId) as { value_integer: number } | undefined;

    let inferredStart: number | null = null;
    let inferredEnd: number | null = null;

    if (tcsBounds && tcsBounds.cnt > 0 && tcsBounds.min_s !== null && tcsBounds.max_e !== null && tcsBounds.max_e > tcsBounds.min_s) {
      inferredStart = tcsBounds.min_s;
      inferredEnd = tcsBounds.max_e;
    } else if (statedLenRow?.value_integer && statedLenRow.value_integer > 100) {
      inferredStart = 0;
      inferredEnd = statedLenRow.value_integer;
    } else {
      const anyBounds = db
        .prepare(`
          SELECT MIN(start_chainage_m) AS min_s, MAX(end_chainage_m) AS max_e
          FROM project_entities
          WHERE project_id = ?
            AND start_chainage_m IS NOT NULL
            AND end_chainage_m IS NOT NULL
            AND end_chainage_m > start_chainage_m
            AND end_chainage_m <= 1000000
        `)
        .get(projectId) as { min_s: number | null; max_e: number | null } | undefined;
      if (anyBounds && anyBounds.min_s !== null && anyBounds.max_e !== null && anyBounds.max_e > anyBounds.min_s) {
        inferredStart = anyBounds.min_s;
        inferredEnd = anyBounds.max_e;
      }
    }

    if (inferredStart !== null && inferredEnd !== null && inferredEnd > inferredStart) {
      if (proj.start_chainage_m === null) {
        updates.push('start_chainage_m = ?');
        params.push(inferredStart);
      }
      if (proj.end_chainage_m === null) {
        updates.push('end_chainage_m = ?');
        params.push(inferredEnd);
      }
    }
  }

  if (updates.length > 0) {
    updates.push('updated_at = ?');
    params.push(nowIso(), projectId);
    db.prepare(`UPDATE projects SET ${updates.join(', ')} WHERE id = ?`).run(...params);
  }
}

export async function runProjectPipeline(
  db: DatabaseSync,
  params: {
    projectId: string;
    actorUserId: string;
    rulePackName?: string;
    uploadDir?: string;
    forceReparse?: boolean;
  }
) {
  const pack = loadRulePack(params.rulePackName || 'nh753b');
  const runId = randomUUID();
  const startedAt = nowIso();
  const uploadRoot = params.uploadDir || config.uploadDir;

  const initialSummary = {
    stages: {
      inventory: 'completed',
      parse: 'running',
      normalise: 'pending',
      resolve: 'pending',
      validate: 'pending',
      rank: 'pending',
    },
    counts: {},
    duration_ms: 0,
  };

  withTransaction(db, () => {
    db.prepare(`
      INSERT INTO processing_runs (
        id, project_id, status, rule_pack_version, rule_pack_hash, started_at, completed_at, summary_json, diagnostics_json, error_summary
      ) VALUES (?, ?, 'running', ?, ?, ?, NULL, ?, NULL, NULL)
    `).run(runId, params.projectId, pack.pack_version, pack.pack_hash, startedAt, JSON.stringify(initialSummary));

    db.prepare(`UPDATE projects SET status = 'processing', updated_at = ? WHERE id = ?`).run(
      startedAt,
      params.projectId
    );

    appendAuditEvent(db, {
      projectId: params.projectId,
      actorUserId: params.actorUserId,
      eventType: 'run.started',
      objectType: 'processing_run',
      objectId: runId,
      payload: { rule_pack: pack.pack_id, rule_pack_version: pack.pack_version, rule_pack_hash: pack.pack_hash },
    });
  });

  const t0 = Date.now();
  const stageErrors: string[] = [];
  const docDiagnostics: Array<{
    document_id: string;
    filename: string;
    document_type: string;
    status: string;
    duration_ms: number;
    fact_count: number;
    note?: string | null;
  }> = [];

  try {
    const tParse0 = Date.now();
    const docs = db
      .prepare('SELECT id, filename, storage_key, document_type, mime_type, parse_status, version_tag FROM documents WHERE project_id = ?')
      .all(params.projectId) as Array<{
      id: string;
      filename: string;
      storage_key: string;
      document_type: string;
      mime_type: string;
      parse_status: string;
      version_tag: string | null;
    }>;

    for (const doc of docs) {
      const existingFacts = (
        db.prepare('SELECT COUNT(*) AS cnt FROM facts WHERE document_id = ?').get(doc.id) as { cnt: number }
      ).cnt;
      const isLegacyReportPdf =
        !doc.version_tag?.includes('synthetic') &&
        doc.mime_type === 'application/pdf' &&
        (doc.document_type === 'report' || doc.document_type === 'supporting_technical') &&
        (
          db
            .prepare(`SELECT COUNT(*) AS cnt FROM facts WHERE document_id = ? AND normalisation_metadata LIKE '%"table_role"%'`)
            .get(doc.id) as { cnt: number }
        ).cnt === 0;

      if (!params.forceReparse && !isLegacyReportPdf && doc.parse_status === 'parsed' && existingFacts > 0) {
        docDiagnostics.push({
          document_id: doc.id,
          filename: doc.filename,
          document_type: doc.document_type,
          status: 'cached_parsed',
          duration_ms: 0,
          fact_count: existingFacts,
        });
        continue;
      }

      const filePath = resolveConfinedPath(uploadRoot, doc.storage_key);
      const tDoc0 = Date.now();
      try {
        db.prepare('DELETE FROM facts WHERE document_id = ?').run(doc.id);
        db.prepare('DELETE FROM source_locations WHERE document_id = ?').run(doc.id);

        const out = await parseStoredDocumentFacts(db, {
          projectId: params.projectId,
          documentId: doc.id,
          filename: doc.filename,
          documentType: doc.document_type,
          mimeType: doc.mime_type,
          filePath,
        });
        docDiagnostics.push({
          document_id: doc.id,
          filename: doc.filename,
          document_type: doc.document_type,
          status: out.parseStatus,
          duration_ms: out.durationMs,
          fact_count: out.factCount,
          note: out.note ?? undefined,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'unknown error';
        db.prepare(
          `UPDATE documents SET parse_status = 'failed', processing_duration_ms = ?, error_details = ? WHERE id = ?`
        ).run(Date.now() - tDoc0, msg, doc.id);
        stageErrors.push(`Failed parsing "${doc.filename}": ${msg}`);
        docDiagnostics.push({
          document_id: doc.id,
          filename: doc.filename,
          document_type: doc.document_type,
          status: 'failed',
          duration_ms: Date.now() - tDoc0,
          fact_count: 0,
          note: msg,
        });
      }
    }
    const parseMs = Date.now() - tParse0;

    // Stage 3 & 4: Normalise & Resolve entities
    const tRes0 = Date.now();
    const resolution = resolveProjectEntities(db, params.projectId);
    inferAndSyncProjectMetadataFromDocuments(db, params.projectId);
    const resolveMs = Date.now() - tRes0;

    // Stage 5: Validate deterministically
    const tVal0 = Date.now();
    const ctx = buildValidationContext(db, params.projectId);
    const ruleOutputs = executeRuleEngine(ctx, pack.rules);
    const graph = buildProjectGraph(db, params.projectId);
    const validateMs = Date.now() - tVal0;

    // Stage 6: Persist RuleResults + Findings with Severity, Cost-at-Risk, and Impact Cascade
    const tRank0 = Date.now();
    const tsDone = nowIso();
    let totalFindings = 0;
    let needsHumanCount = resolution.ambiguousCount;
    const outcomeCounts: Record<string, number> = {
      consistent: 0,
      potential_discrepancy: 0,
      not_applicable: 0,
      insufficient_evidence: 0,
      manual_verification_required: 0,
    };

    const refreshedDocs = db
      .prepare('SELECT id, parse_status FROM documents WHERE project_id = ?')
      .all(params.projectId) as Array<{ id: string; parse_status: string }>;

    withTransaction(db, () => {
      const insertRuleResult = db.prepare(`
        INSERT INTO rule_results (id, run_id, rule_id, outcome, details_json, evidence_location_ids, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);

      const insertFinding = db.prepare(`
        INSERT INTO findings (
          id, project_id, run_id, rule_id, rule_version, title, description, outcome,
          severity, chainage_start_m, chainage_end_m, compared_values, evidence_location_ids,
          cost_low, cost_high, cost_method, cost_record_json, cascade_entity_ids, suggested_action, status,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'potential_discrepancy', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_review', ?, ?)
      `);

      const ruleById = new Map(pack.rules.map((r) => [r.id, r]));

      for (const out of ruleOutputs) {
        outcomeCounts[out.outcome] = (outcomeCounts[out.outcome] || 0) + 1;
        if (out.outcome === 'insufficient_evidence' || out.outcome === 'manual_verification_required') {
          needsHumanCount += 1;
        }

        insertRuleResult.run(
          randomUUID(),
          runId,
          out.rule_id,
          out.outcome,
          JSON.stringify(out.details),
          JSON.stringify(Array.from(new Set(out.evidence_location_ids))),
          tsDone
        );

        if (out.outcome !== 'potential_discrepancy') continue;

        const ruleDef = ruleById.get(out.rule_id)!;
        for (const cand of out.findings) {
          const findingId = randomUUID();
          const { severity, cappedByConfidence } = resolveSeverityWithConfidenceCap(
            ruleDef.default_severity,
            cand.min_confidence,
            cand.severity_override
          );
          const cost = computeIndicativeCostAtRisk(ctx, cand);
          const costRecord = { ...cost.record, finding_id: findingId };
          const cascade = getCascadeDetailsForEntities(db, graph, cand.entity_ids);

          const comparedPayload = {
            ...cand.compared_values,
            source_entity_ids: cand.entity_ids,
            min_confidence: Number(cand.min_confidence.toFixed(3)),
            severity_capped_by_confidence: cappedByConfidence,
          };

          insertFinding.run(
            findingId,
            params.projectId,
            runId,
            out.rule_id,
            ruleDef.version,
            cand.title,
            cand.description,
            severity,
            cand.chainage_start_m,
            cand.chainage_end_m,
            JSON.stringify(comparedPayload),
            JSON.stringify(Array.from(new Set(cand.evidence_location_ids))),
            cost.cost_low,
            cost.cost_high,
            cost.cost_method,
            JSON.stringify(costRecord),
            JSON.stringify(cascade.cascadeEntityIds),
            cand.suggested_action,
            tsDone,
            tsDone
          );
          totalFindings += 1;
        }
      }

      const rankMs = Date.now() - tRank0;
      const finalRunStatus =
        stageErrors.length > 0 || refreshedDocs.some((d) => d.parse_status === 'partial' || d.parse_status === 'failed')
          ? 'partial'
          : 'completed';
      const durationMs = Date.now() - t0;

      const parsedOk = refreshedDocs.filter((d) => d.parse_status === 'parsed' || d.parse_status === 'partial').length;
      const successRate = refreshedDocs.length > 0 ? Number((parsedOk / refreshedDocs.length).toFixed(4)) : null;

      const summary = {
        stages: {
          inventory: 'completed',
          parse: stageErrors.length > 0 ? 'partial' : 'completed',
          normalise: 'completed',
          resolve: 'completed',
          validate: 'completed',
          rank: 'completed',
        },
        counts: {
          documents: docs.length,
          facts: ctx.entities.reduce((a, e) => a + e.facts.length, 0) + ctx.unattachedFacts.length,
          entities: resolution.entities.length,
          entity_links: resolution.linkCount,
          ambiguous_entities: resolution.ambiguousCount,
          findings: totalFindings,
          needs_human: needsHumanCount,
          rule_outcomes: outcomeCounts,
        },
        duration_ms: durationMs,
      };

      const diagnostics = {
        stage_timings_ms: {
          parse: parseMs,
          resolve: resolveMs,
          validate: validateMs,
          rank: rankMs,
          total: durationMs,
        },
        document_success_rate: successRate,
        documents: docDiagnostics,
      };

      db.prepare(`
        UPDATE processing_runs
        SET status = ?, completed_at = ?, summary_json = ?, diagnostics_json = ?, error_summary = ?
        WHERE id = ?
      `).run(
        finalRunStatus,
        tsDone,
        JSON.stringify(summary),
        JSON.stringify(diagnostics),
        stageErrors.length > 0 ? stageErrors.join('; ') : null,
        runId
      );

      db.prepare(`UPDATE projects SET status = 'ready', updated_at = ? WHERE id = ?`).run(
        tsDone,
        params.projectId
      );

      appendAuditEvent(db, {
        projectId: params.projectId,
        actorUserId: params.actorUserId,
        eventType: 'run.completed',
        objectType: 'processing_run',
        objectId: runId,
        payload: {
          status: finalRunStatus,
          findings: totalFindings,
          needs_human: needsHumanCount,
          duration_ms: durationMs,
        },
      });
    });

    return getRunDetail(db, runId);
  } catch (err) {
    const tsFail = nowIso();
    const message = err instanceof Error ? err.message : 'Pipeline execution error';
    db.prepare(`
      UPDATE processing_runs SET status = 'failed', completed_at = ?, error_summary = ? WHERE id = ?
    `).run(tsFail, message, runId);
    db.prepare(`UPDATE projects SET status = 'failed', updated_at = ? WHERE id = ?`).run(
      tsFail,
      params.projectId
    );
    throw err;
  }
}

export function getRunDetail(db: DatabaseSync, runId: string) {
  const row = db.prepare('SELECT * FROM processing_runs WHERE id = ?').get(runId) as
    | Record<string, unknown>
    | undefined;
  if (!row) return null;
  return {
    id: row.id,
    project_id: row.project_id,
    status: row.status,
    rule_pack_version: row.rule_pack_version,
    rule_pack_hash: row.rule_pack_hash,
    started_at: row.started_at,
    completed_at: row.completed_at,
    summary: JSON.parse(String(row.summary_json || '{}')),
    diagnostics: row.diagnostics_json ? JSON.parse(String(row.diagnostics_json)) : null,
    error_summary: row.error_summary ?? null,
  };
}
