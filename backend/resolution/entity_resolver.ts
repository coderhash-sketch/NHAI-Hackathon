import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { nowIso, withTransaction } from '../db/client.ts';
import { formatChainage } from '../normalisation/chainage.ts';
import { canonicalizeTcsIdentifier } from '../normalisation/identifiers.ts';

interface FactRow {
  id: string;
  project_id: string;
  document_id: string;
  document_type: string;
  source_location_id: string;
  parameter: string;
  raw_text: string;
  value_text: string | null;
  value_decimal: string | null;
  value_integer: number | null;
  unit: string | null;
  confidence: string;
  normalisation_metadata: string;
}

export interface ResolvedEntityRecord {
  id: string;
  kind: string;
  identifier: string | null;
  start_chainage_m: number | null;
  end_chainage_m: number | null;
  display_start_chainage: string | null;
  display_end_chainage: string | null;
  document_id: string;
  document_type: string;
  resolution_status: 'resolved' | 'ambiguous' | 'unresolved';
  match_confidence: string;
  schedule_ref: string | null;
  sheet_role?: string | null;
}

const ALLOWED_ENTITY_KINDS = new Set([
  'section',
  'structure',
  'service_road',
  'slip_road',
  'bridge',
  'culvert',
  'underpass',
  'retaining_wall',
  'junction',
  'toll_plaza',
  'boq_item',
  'dpr_reference',
  'workbook_sheet',
  'measurement_item',
  'cost_summary',
]);

function intervalOverlapRatio(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  const overlapStart = Math.max(aStart, bStart);
  const overlapEnd = Math.min(aEnd, bEnd);
  if (overlapEnd <= overlapStart) return 0;
  const unionStart = Math.min(aStart, bStart);
  const unionEnd = Math.max(aEnd, bEnd);
  const unionLen = unionEnd - unionStart;
  return unionLen > 0 ? (overlapEnd - overlapStart) / unionLen : 0;
}

function tcsSimilarity(a: string | null, b: string | null): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const numA = a.match(/\d+/)?.[0];
  const numB = b.match(/\d+/)?.[0];
  if (numA && numB && numA === numB) return 0.65;
  return 0;
}

export function resolveProjectEntities(db: DatabaseSync, projectId: string): {
  entities: ResolvedEntityRecord[];
  ambiguousCount: number;
  linkCount: number;
} {
  const factRows = db
    .prepare(`
      SELECT f.id, f.project_id, f.document_id, d.document_type, f.source_location_id,
             f.parameter, f.raw_text, f.value_text, f.value_decimal, f.value_integer,
             f.unit, f.confidence, f.normalisation_metadata
      FROM facts f
      JOIN documents d ON d.id = f.document_id
      WHERE f.project_id = ?
      ORDER BY f.created_at ASC
    `)
    .all(projectId) as unknown as FactRow[];

  const groups = new Map<string, FactRow[]>();
  for (const f of factRows) {
    const meta = JSON.parse(f.normalisation_metadata || '{}') as Record<string, unknown>;
    const key = meta.row_group
      ? `${f.document_id}::${String(meta.row_group)}`
      : meta.row_seq !== undefined
        ? `${f.document_id}::seq:${String(meta.row_seq)}`
        : `${f.document_id}::loc:${f.source_location_id}`;
    const arr = groups.get(key) || [];
    arr.push(f);
    groups.set(key, arr);
  }

  const ts = nowIso();
  const createdEntities: ResolvedEntityRecord[] = [];
  let linkCount = 0;
  let ambiguousCount = 0;

  withTransaction(db, () => {
    db.prepare('UPDATE facts SET entity_id = NULL WHERE project_id = ?').run(projectId);
    db.prepare('DELETE FROM entity_links WHERE project_id = ?').run(projectId);
    db.prepare('DELETE FROM project_entities WHERE project_id = ?').run(projectId);

    const insertEntity = db.prepare(`
      INSERT INTO project_entities (
        id, project_id, kind, identifier, start_chainage_m, end_chainage_m,
        display_start_chainage, display_end_chainage, match_confidence, resolution_status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const updateFactEntity = db.prepare('UPDATE facts SET entity_id = ? WHERE id = ?');

    for (const [, grpFacts] of groups) {
      const sample = grpFacts[0];
      const meta = JSON.parse(sample.normalisation_metadata || '{}') as Record<string, unknown>;
      const docType = sample.document_type;

      const byParam = new Map<string, FactRow>();
      for (const gf of grpFacts) {
        byParam.set(gf.parameter, gf);
      }

      if (byParam.has('malformed_chainage_row')) {
        const entityId = randomUUID();
        insertEntity.run(entityId, projectId, 'section', null, null, null, null, null, '0.35', 'unresolved', ts);
        for (const gf of grpFacts) updateFactEntity.run(entityId, gf.id);
        createdEntities.push({
          id: entityId,
          kind: 'section',
          identifier: null,
          start_chainage_m: null,
          end_chainage_m: null,
          display_start_chainage: null,
          display_end_chainage: null,
          document_id: sample.document_id,
          document_type: docType,
          resolution_status: 'unresolved',
          match_confidence: '0.35',
          schedule_ref: null,
        });
        continue;
      }

      // Recap / cost summary items
      if (docType === 'workbook' && (byParam.has('recap_total') || byParam.has('recap_component'))) {
        const entityId = randomUUID();
        const recapFact = byParam.get('recap_total') || byParam.get('recap_component')!;
        const label = recapFact.value_text || 'Recap Summary';
        insertEntity.run(entityId, projectId, 'cost_summary', label, null, null, null, null, '0.96', 'resolved', ts);
        for (const gf of grpFacts) updateFactEntity.run(entityId, gf.id);
        createdEntities.push({
          id: entityId,
          kind: 'cost_summary',
          identifier: label,
          start_chainage_m: null,
          end_chainage_m: null,
          display_start_chainage: null,
          display_end_chainage: null,
          document_id: sample.document_id,
          document_type: docType,
          resolution_status: 'resolved',
          match_confidence: '0.96',
          schedule_ref: null,
          sheet_role: 'recap',
        });
        continue;
      }

      const isBoq =
        docType === 'workbook' &&
        (byParam.has('boq_item_code') ||
          byParam.has('boq_description') ||
          byParam.has('abstract_amount') ||
          byParam.has('measurement_sum'));

      if (isBoq) {
        const entityId = randomUUID();
        const code = byParam.get('boq_item_code')?.value_text || (meta.item_code ? String(meta.item_code) : null);
        const scheduleRef = meta.schedule_ref
          ? canonicalizeTcsIdentifier(String(meta.schedule_ref)) || String(meta.schedule_ref)
          : null;
        const sheetRole = meta.sheet_role ? String(meta.sheet_role) : null;
        insertEntity.run(entityId, projectId, 'boq_item', code, null, null, null, null, '0.96', 'resolved', ts);
        for (const gf of grpFacts) updateFactEntity.run(entityId, gf.id);
        createdEntities.push({
          id: entityId,
          kind: 'boq_item',
          identifier: code,
          start_chainage_m: null,
          end_chainage_m: null,
          display_start_chainage: null,
          display_end_chainage: null,
          document_id: sample.document_id,
          document_type: docType,
          resolution_status: 'resolved',
          match_confidence: '0.96',
          schedule_ref: scheduleRef,
          sheet_role: sheetRole,
        });
        continue;
      }

      // Cross-reference / IRC citation reference entities
      if (byParam.has('cross_reference_pointer') || byParam.has('irc_code_reference')) {
        const refFact = byParam.get('cross_reference_pointer') || byParam.get('irc_code_reference')!;
        const entityId = randomUUID();
        const refId = refFact.value_text || refFact.raw_text;
        insertEntity.run(entityId, projectId, 'dpr_reference', refId, null, null, null, null, refFact.confidence, 'resolved', ts);
        for (const gf of grpFacts) updateFactEntity.run(entityId, gf.id);
        createdEntities.push({
          id: entityId,
          kind: 'dpr_reference',
          identifier: refId,
          start_chainage_m: null,
          end_chainage_m: null,
          display_start_chainage: null,
          display_end_chainage: null,
          document_id: sample.document_id,
          document_type: docType,
          resolution_status: 'resolved',
          match_confidence: refFact.confidence,
          schedule_ref: null,
        });
        continue;
      }

      const fromFact = byParam.get('from_chainage');
      const toFact = byParam.get('to_chainage');
      const tcsFact = byParam.get('tcs_number') || byParam.get('drawing_tcs_tag') || byParam.get('structure_identifier');
      const secTypeFact = byParam.get('section_type');

      if (!fromFact && !toFact && !tcsFact) {
        continue;
      }

      const startM = fromFact?.value_integer ?? null;
      const endM = toFact?.value_integer ?? null;
      const displayStart = startM !== null ? formatChainage(startM) : null;
      const displayEnd = endM !== null ? formatChainage(endM) : null;
      const rawKind = secTypeFact?.value_text || (meta.section_kind ? String(meta.section_kind) : 'section');
      const kind = ALLOWED_ENTITY_KINDS.has(rawKind) ? rawKind : 'section';
      const identifier = tcsFact?.value_text || null;
      const entityId = randomUUID();

      insertEntity.run(
        entityId,
        projectId,
        kind,
        identifier,
        startM,
        endM,
        displayStart,
        displayEnd,
        sample.confidence,
        'resolved',
        ts
      );
      for (const gf of grpFacts) updateFactEntity.run(entityId, gf.id);

      createdEntities.push({
        id: entityId,
        kind,
        identifier,
        start_chainage_m: startM,
        end_chainage_m: endM,
        display_start_chainage: displayStart,
        display_end_chainage: displayEnd,
        document_id: sample.document_id,
        document_type: docType,
        resolution_status: 'resolved',
        match_confidence: sample.confidence,
        schedule_ref: null,
      });
    }

    const insertLink = db.prepare(`
      INSERT INTO entity_links (
        id, project_id, source_entity_id, target_entity_id, relation, match_confidence, rationale, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const markAmbiguous = db.prepare(
      `UPDATE project_entities SET resolution_status = 'ambiguous', match_confidence = ? WHERE id = ?`
    );

    const schedBEntities = createdEntities.filter(
      (e) => e.document_type === 'schedule_b' && (e.kind === 'service_road' || e.kind === 'slip_road')
    );
    const tcsEntities = createdEntities.filter((e) => e.document_type === 'tcs_schedule');

    // 1. Schedule B <-> TCS Schedule ('same_as')
    for (const sb of schedBEntities) {
      if (sb.start_chainage_m === null || sb.end_chainage_m === null) continue;

      const scored = tcsEntities
        .filter((t) => t.start_chainage_m !== null && t.end_chainage_m !== null)
        .map((t) => {
          const kindMatch = sb.kind === t.kind ? 0.3 : 0.0;
          const overlap = intervalOverlapRatio(
            sb.start_chainage_m!,
            sb.end_chainage_m!,
            t.start_chainage_m!,
            t.end_chainage_m!
          );
          const proximity =
            overlap > 0
              ? overlap * 0.5
              : Math.abs(sb.start_chainage_m! - t.start_chainage_m!) <= 500 ||
                  Math.abs(sb.end_chainage_m! - t.end_chainage_m!) <= 500
                ? 0.25
                : 0;
          const tcsScore = tcsSimilarity(sb.identifier, t.identifier) * 0.25;
          const total = Math.min(0.99, Number((kindMatch + proximity + tcsScore).toFixed(3)));
          return { candidate: t, score: total, kindMatch, overlap, tcsScore };
        })
        .filter((s) => s.score >= 0.45)
        .sort((a, b) => b.score - a.score);

      if (scored.length === 0) continue;

      const top = scored[0];
      const runnerUp = scored[1];
      const isAmbiguous = Boolean(runnerUp && top.score - runnerUp.score < 0.12);

      if (isAmbiguous) {
        ambiguousCount += 1;
        sb.resolution_status = 'ambiguous';
        markAmbiguous.run(String(top.score), sb.id);
        for (const cand of scored.slice(0, 2)) {
          insertLink.run(
            randomUUID(),
            projectId,
            sb.id,
            cand.candidate.id,
            'same_as',
            String(cand.score),
            JSON.stringify({
              status: 'ambiguous_candidate',
              kind_match: cand.kindMatch > 0,
              overlap_ratio: Number(cand.overlap.toFixed(3)),
              tcs_score: cand.tcsScore,
              note: 'Multiple candidates scored within ambiguity margin; requires human confirmation.',
            }),
            ts
          );
          linkCount += 1;
        }
      } else {
        insertLink.run(
          randomUUID(),
          projectId,
          sb.id,
          top.candidate.id,
          'same_as',
          String(top.score),
          JSON.stringify({
            status: 'matched',
            kind_match: top.kindMatch > 0,
            overlap_ratio: Number(top.overlap.toFixed(3)),
            tcs_score: top.tcsScore,
          }),
          ts
        );
        linkCount += 1;
      }
    }

    // 2. Link BOQ items to TCS/Schedule B entities ('measured_by')
    const boqEntities = createdEntities.filter((e) => e.kind === 'boq_item');
    const roadEntities = createdEntities.filter(
      (e) => e.kind !== 'boq_item' && e.kind !== 'cost_summary' && e.kind !== 'dpr_reference'
    );
    for (const boq of boqEntities) {
      if (!boq.schedule_ref) continue;
      for (const road of roadEntities) {
        const refUpper = boq.schedule_ref.toUpperCase();
        const matchesId = road.identifier && refUpper.includes(road.identifier.toUpperCase());
        const matchesKind =
          (refUpper.includes('SERVICE') && road.kind === 'service_road') ||
          (refUpper.includes('SLIP') && road.kind === 'slip_road');
        if (matchesId || matchesKind) {
          insertLink.run(
            randomUUID(),
            projectId,
            road.id,
            boq.id,
            'measured_by',
            matchesId ? '0.92' : '0.78',
            JSON.stringify({
              matched_on: matchesId ? 'tcs_identifier' : 'section_kind',
              schedule_ref: boq.schedule_ref,
            }),
            ts
          );
          linkCount += 1;
        }
      }
    }

    // 3. Link Abstract BOQ items <-> Measurement BOQ items ('quantifies') & Cost Summary Recap ('derived_from')
    const abstractBoqs = boqEntities.filter((b) => b.sheet_role === 'abstract' && b.identifier);
    const measurementBoqs = boqEntities.filter((b) => b.sheet_role === 'measurement' && b.identifier);
    const recapEntities = createdEntities.filter((e) => e.kind === 'cost_summary');

    for (const absBoq of abstractBoqs) {
      for (const measBoq of measurementBoqs) {
        if (absBoq.identifier === measBoq.identifier) {
          insertLink.run(
            randomUUID(),
            projectId,
            measBoq.id,
            absBoq.id,
            'quantifies',
            '0.95',
            JSON.stringify({ matched_on: 'boq_item_code', item_code: absBoq.identifier }),
            ts
          );
          linkCount += 1;
        }
      }
      for (const recap of recapEntities) {
        if (recap.document_id === absBoq.document_id) {
          insertLink.run(
            randomUUID(),
            projectId,
            recap.id,
            absBoq.id,
            'derived_from',
            '0.90',
            JSON.stringify({ matched_on: 'workbook_recap_aggregation' }),
            ts
          );
          linkCount += 1;
        }
      }
    }

    // 4. Link Drawings to TCS Schedule entities ('represented_in')
    const drawingEntities = createdEntities.filter((e) => e.document_type === 'tcs_drawing' && e.identifier);
    for (const drg of drawingEntities) {
      for (const tcs of tcsEntities) {
        if (tcs.identifier && tcs.identifier === drg.identifier) {
          insertLink.run(
            randomUUID(),
            projectId,
            tcs.id,
            drg.id,
            'represented_in',
            '0.90',
            JSON.stringify({ matched_on: 'tcs_identifier', identifier: drg.identifier }),
            ts
          );
          linkCount += 1;
        }
      }
    }

    // 5. Link DPR cross-references to matching entities ('references')
    const refEntities = createdEntities.filter((e) => e.kind === 'dpr_reference' && e.identifier);
    for (const ref of refEntities) {
      const refUpper = ref.identifier!.toUpperCase();
      for (const target of roadEntities) {
        if (target.identifier && refUpper.includes(target.identifier.toUpperCase())) {
          insertLink.run(
            randomUUID(),
            projectId,
            ref.id,
            target.id,
            'references',
            '0.88',
            JSON.stringify({ matched_on: 'cross_reference_identifier', ref: ref.identifier }),
            ts
          );
          linkCount += 1;
        }
      }
    }
  });

  return { entities: createdEntities, ambiguousCount, linkCount };
}
