import type { RuleDefinition } from '../loader.ts';
import type { ValidationContext, ValidatorFindingCandidate, ValidatorOutput } from './types.ts';

function getFact(entity: ValidationContext['entities'][number], param: string) {
  return entity.facts.find((f) => f.parameter === param);
}

function isEmbeddedReportTcsEntity(entity: ValidationContext['entities'][number]): boolean {
  if (entity.document_type === 'tcs_schedule') return true;
  if (entity.document_type !== 'report' && entity.document_type !== 'supporting_technical') {
    return false;
  }
  return (
    Boolean(getFact(entity, 'tcs_number')) ||
    entity.facts.some((f) => f.normalisation_metadata?.table_role === 'tcs_table')
  );
}

function getEntityTableGroupKey(entity: ValidationContext['entities'][number]): string {
  const tid = entity.facts[0]?.normalisation_metadata?.table_id;
  return `${entity.document_id || 'doc'}::${typeof tid === 'string' && tid ? tid : 'default'}`;
}

export function validateRA01(ctx: ValidationContext, rule: RuleDefinition): ValidatorOutput {
  const tol = Number(rule.tolerance?.metres ?? 1);
  const tcsDocs = ctx.documents.filter((d) => d.document_type === 'tcs_schedule');
  const embeddedTcsEntities = ctx.entities.filter(
    (e) => e.document_type !== 'tcs_schedule' && isEmbeddedReportTcsEntity(e)
  );

  if (tcsDocs.length === 0 && embeddedTcsEntities.length === 0) {
    return {
      rule_id: rule.id,
      outcome: 'insufficient_evidence',
      details: { reason: 'No TCS Schedule document or embedded report TCS table is present in this project.' },
      evidence_location_ids: [],
      findings: [],
    };
  }

  const tcsEntities =
    tcsDocs.length > 0
      ? ctx.entities.filter((e) => e.document_type === 'tcs_schedule')
      : embeddedTcsEntities;
  const unresolvedRows = tcsEntities.filter((e) => e.resolution_status === 'unresolved');
  const candidates = tcsEntities.filter(
    (e) => e.start_chainage_m !== null && e.end_chainage_m !== null && getFact(e, 'stated_length')
  );

  if (candidates.length === 0) {
    return {
      rule_id: rule.id,
      outcome: unresolvedRows.length > 0 ? 'manual_verification_required' : 'insufficient_evidence',
      details: {
        reason:
          unresolvedRows.length > 0
            ? 'TCS Schedule rows contain malformed chainage strings requiring manual verification.'
            : 'No TCS Schedule rows with both chainage bounds and stated length were extracted.',
      },
      evidence_location_ids: unresolvedRows.flatMap((u) => u.facts.map((f) => f.source_location_id)),
      findings: [],
    };
  }

  const findings: ValidatorFindingCandidate[] = [];
  const seenSig = new Map<string, ValidatorFindingCandidate>();
  const checkedLocs: string[] = [];

  for (const ent of candidates) {
    const lenFact = getFact(ent, 'stated_length')!;
    const fromFact = getFact(ent, 'from_chainage');
    const toFact = getFact(ent, 'to_chainage');
    const locId = lenFact.source_location_id;
    checkedLocs.push(locId);

    const computed = ent.end_chainage_m! - ent.start_chainage_m!;
    const stated = Number(lenFact.value_decimal ?? lenFact.value_integer ?? NaN);
    if (!Number.isFinite(stated)) continue;

    const diff = Math.abs(stated - computed);
    if (diff > tol) {
      const sig = `${ent.start_chainage_m}:${ent.end_chainage_m}:${stated}`;
      const existing = seenSig.get(sig);
      if (existing) {
        if (!existing.evidence_location_ids.includes(locId)) {
          existing.evidence_location_ids.push(locId);
        }
        continue;
      }

      const minConf = Math.min(
        lenFact.confidence,
        fromFact?.confidence ?? 1,
        toFact?.confidence ?? 1
      );
      const cand: ValidatorFindingCandidate = {
        title: `TCS row stated length (${stated} m) differs from chainage span (${computed} m)`,
        description: `For ${ent.identifier || ent.kind} (${ent.display_start_chainage} to ${ent.display_end_chainage}), the stated length (${stated} m) differs from To minus From (${computed} m) by ${diff} m; officer verification is required.`,
        chainage_start_m: ent.start_chainage_m,
        chainage_end_m: ent.end_chainage_m,
        compared_values: {
          source_a: {
            document: ent.document_filename,
            from_chainage: ent.display_start_chainage,
            to_chainage: ent.display_end_chainage,
            computed_length_m: computed,
          },
          source_b: {
            document: ent.document_filename,
            stated_length_m: stated,
            raw_text: lenFact.raw_text,
          },
          delta: { difference_m: Number((stated - computed).toFixed(2)), tolerance_m: tol },
        },
        evidence_location_ids: [locId],
        entity_ids: [ent.id],
        min_confidence: minConf,
        length_delta_m: diff,
        suggested_action:
          'Verify whether the chainage bounds or the stated row length in the TCS Schedule contains a transcription/arithmetic discrepancy.',
      };
      seenSig.set(sig, cand);
      findings.push(cand);
    }
  }

  if (findings.length > 0) {
    return {
      rule_id: rule.id,
      outcome: 'potential_discrepancy',
      details: { checked_rows: candidates.length, discrepancy_count: findings.length },
      evidence_location_ids: findings.flatMap((f) => f.evidence_location_ids),
      findings,
    };
  }

  if (unresolvedRows.length > 0) {
    return {
      rule_id: rule.id,
      outcome: 'manual_verification_required',
      details: {
        checked_rows: candidates.length,
        unresolved_rows: unresolvedRows.length,
        reason: 'Some TCS Schedule rows could not be cleanly parsed and require manual inspection.',
      },
      evidence_location_ids: unresolvedRows.flatMap((u) => u.facts.map((f) => f.source_location_id)),
      findings: [],
    };
  }

  return {
    rule_id: rule.id,
    outcome: 'consistent',
    details: { checked_rows: candidates.length },
    evidence_location_ids: checkedLocs.slice(0, 5),
    findings: [],
  };
}

export function validateRA02(ctx: ValidationContext, rule: RuleDefinition): ValidatorOutput {
  const tol = Number(rule.tolerance?.metres ?? 0);
  const hasDedicatedTcs = ctx.documents.some((d) => d.document_type === 'tcs_schedule');
  const mainlineAll = ctx.entities
    .filter(
      (e) =>
        (hasDedicatedTcs ? e.document_type === 'tcs_schedule' : isEmbeddedReportTcsEntity(e)) &&
        e.kind === 'section' &&
        e.start_chainage_m !== null &&
        e.end_chainage_m !== null
    );

  // Group rows by (document_id, table_id) so multiple summary/chapter TCS tables in a single report don't collide
  const byTable = new Map<string, ValidationContext['entities']>();
  for (const ent of mainlineAll) {
    const key = hasDedicatedTcs ? ent.document_id || 'tcs' : getEntityTableGroupKey(ent);
    const arr = byTable.get(key) || [];
    arr.push(ent);
    byTable.set(key, arr);
  }

  const validTables = Array.from(byTable.values())
    .map((rows) =>
      [...rows].sort(
        (a, b) => a.start_chainage_m! - b.start_chainage_m! || a.end_chainage_m! - b.end_chainage_m!
      )
    )
    .filter((rows) => rows.length >= 2);

  if (validTables.length === 0) {
    return {
      rule_id: rule.id,
      outcome: 'insufficient_evidence',
      details: { reason: 'At least two TCS mainline rows are required to verify chainage continuity.', row_count: mainlineAll.length },
      evidence_location_ids: [],
      findings: [],
    };
  }

  const findings: ValidatorFindingCandidate[] = [];
  const seenGapSig = new Map<string, ValidatorFindingCandidate>();
  let totalTransitions = 0;

  for (const mainline of validTables) {
    for (let i = 1; i < mainline.length; i++) {
      totalTransitions += 1;
      const prev = mainline[i - 1];
      const curr = mainline[i];
      const gap = curr.start_chainage_m! - prev.end_chainage_m!;
      if (Math.abs(gap) > tol) {
        const prevLoc = prev.facts[0]?.source_location_id;
        const currLoc = curr.facts[0]?.source_location_id;
        const locs = [prevLoc, currLoc].filter(Boolean) as string[];
        const sig = `${prev.end_chainage_m}:${curr.start_chainage_m}`;
        const existing = seenGapSig.get(sig);
        if (existing) {
          for (const l of locs) {
            if (!existing.evidence_location_ids.includes(l)) existing.evidence_location_ids.push(l);
          }
          continue;
        }

        const isGap = gap > 0;
        const minConf = Math.min(prev.match_confidence, curr.match_confidence);

        const cand: ValidatorFindingCandidate = {
          title: isGap
            ? `TCS mainline chainage gap of ${gap} m detected between ${prev.display_end_chainage} and ${curr.display_start_chainage}`
            : `TCS mainline chainage overlap of ${Math.abs(gap)} m detected between ${prev.display_end_chainage} and ${curr.display_start_chainage}`,
          description: `Consecutive mainline TCS rows do not abut cleanly: preceding row ends at ${prev.display_end_chainage} while following row starts at ${curr.display_start_chainage} (${isGap ? 'gap' : 'overlap'} of ${Math.abs(gap)} m).`,
          chainage_start_m: Math.min(prev.end_chainage_m!, curr.start_chainage_m!),
          chainage_end_m: Math.max(prev.end_chainage_m!, curr.start_chainage_m!),
          compared_values: {
            source_a: {
              tcs_number: prev.identifier,
              from_chainage: prev.display_start_chainage,
              to_chainage: prev.display_end_chainage,
            },
            source_b: {
              tcs_number: curr.identifier,
              from_chainage: curr.display_start_chainage,
              to_chainage: curr.display_end_chainage,
            },
            delta: { discontinuity_m: gap, type: isGap ? 'gap' : 'overlap' },
          },
          evidence_location_ids: locs,
          entity_ids: [prev.id, curr.id],
          min_confidence: minConf,
          length_delta_m: Math.abs(gap),
          suggested_action:
            'Verify whether an intermediate TCS segment was omitted, duplicated, or mis-indexed between these consecutive rows.',
        };
        seenGapSig.set(sig, cand);
        findings.push(cand);
      }
    }
  }

  if (findings.length > 0) {
    return {
      rule_id: rule.id,
      outcome: 'potential_discrepancy',
      details: { checked_transitions: totalTransitions, discontinuities: findings.length },
      evidence_location_ids: findings.flatMap((f) => f.evidence_location_ids),
      findings,
    };
  }

  return {
    rule_id: rule.id,
    outcome: 'consistent',
    details: { checked_rows: mainlineAll.length, transitions_verified: totalTransitions },
    evidence_location_ids: validTables[0].slice(0, 3).map((m) => m.facts[0]?.source_location_id).filter(Boolean) as string[],
    findings: [],
  };
}

export function validateRA03(ctx: ValidationContext, rule: RuleDefinition): ValidatorOutput {
  const tol = Number(rule.tolerance?.metres ?? 1);
  if (ctx.project.start_chainage_m === null || ctx.project.end_chainage_m === null) {
    return {
      rule_id: rule.id,
      outcome: 'insufficient_evidence',
      details: { reason: 'Project start_chainage_m and end_chainage_m are not configured.' },
      evidence_location_ids: [],
      findings: [],
    };
  }

  const hasDedicatedTcs = ctx.documents.some((d) => d.document_type === 'tcs_schedule');
  const candidateRows = ctx.entities.filter(
    (e) =>
      (hasDedicatedTcs ? e.document_type === 'tcs_schedule' : isEmbeddedReportTcsEntity(e)) &&
      e.kind === 'section' &&
      e.start_chainage_m !== null &&
      e.end_chainage_m !== null
  );

  let mainline = [...candidateRows].sort((a, b) => a.start_chainage_m! - b.start_chainage_m!);
  if (!hasDedicatedTcs && candidateRows.length > 0) {
    // Select the richest embedded TCS table group in the report to avoid blending repeated tables
    const byTable = new Map<string, ValidationContext['entities']>();
    for (const ent of candidateRows) {
      const k = getEntityTableGroupKey(ent);
      const arr = byTable.get(k) || [];
      arr.push(ent);
      byTable.set(k, arr);
    }
    const sortedGroups = Array.from(byTable.values()).sort((a, b) => b.length - a.length);
    mainline = [...sortedGroups[0]].sort((a, b) => a.start_chainage_m! - b.start_chainage_m!);
  }

  if (mainline.length === 0) {
    return {
      rule_id: rule.id,
      outcome: 'insufficient_evidence',
      details: { reason: 'No TCS mainline rows were extracted to compare against project span.' },
      evidence_location_ids: [],
      findings: [],
    };
  }

  // Merge intervals to calculate true non-overlapping linear coverage
  const intervals = mainline.map((m) => [m.start_chainage_m!, m.end_chainage_m!] as [number, number]);
  const merged: Array<[number, number]> = [];
  for (const [s, e] of intervals) {
    if (e <= s) continue;
    const last = merged[merged.length - 1];
    if (last && s <= last[1]) {
      last[1] = Math.max(last[1], e);
    } else {
      merged.push([s, e]);
    }
  }

  const coveredM = merged.reduce((acc, [s, e]) => acc + (e - s), 0);
  const expectedSpanM = ctx.project.end_chainage_m - ctx.project.start_chainage_m;
  const firstStart = merged[0]?.[0] ?? null;
  const lastEnd = merged[merged.length - 1]?.[1] ?? null;
  const deltaM = Math.abs(coveredM - expectedSpanM);

  const boundaryMismatch =
    firstStart === null ||
    lastEnd === null ||
    Math.abs(firstStart - ctx.project.start_chainage_m) > tol ||
    Math.abs(lastEnd - ctx.project.end_chainage_m) > tol;

  if (deltaM > tol || boundaryMismatch) {
    const locs = [
      mainline[0]?.facts[0]?.source_location_id,
      mainline[mainline.length - 1]?.facts[0]?.source_location_id,
    ].filter(Boolean) as string[];
    const minConf = Math.min(...mainline.map((m) => m.match_confidence));

    return {
      rule_id: rule.id,
      outcome: 'potential_discrepancy',
      details: {
        expected_span_m: expectedSpanM,
        covered_m: coveredM,
        delta_m: coveredM - expectedSpanM,
      },
      evidence_location_ids: locs,
      findings: [
        {
          title: `TCS mainline coverage (${coveredM} m) differs from project span (${expectedSpanM} m)`,
          description: `Merged TCS mainline coverage is ${coveredM} m (${mainline[0].display_start_chainage} to ${mainline[mainline.length - 1].display_end_chainage}) compared with the project span of ${expectedSpanM} m.`,
          chainage_start_m: ctx.project.start_chainage_m,
          chainage_end_m: ctx.project.end_chainage_m,
          compared_values: {
            source_a: {
              source: 'Project Corridor Scope',
              start_chainage_m: ctx.project.start_chainage_m,
              end_chainage_m: ctx.project.end_chainage_m,
              expected_span_m: expectedSpanM,
            },
            source_b: {
              source: mainline[0].document_filename,
              tcs_first_start_m: firstStart,
              tcs_last_end_m: lastEnd,
              covered_length_m: coveredM,
              row_count: mainline.length,
            },
            delta: { span_difference_m: coveredM - expectedSpanM, tolerance_m: tol },
          },
          evidence_location_ids: locs,
          entity_ids: [mainline[0].id, mainline[mainline.length - 1].id],
          min_confidence: minConf,
          length_delta_m: deltaM,
          suggested_action:
            'Reconcile TCS mainline start/end boundaries and intermediate coverage against the sanctioned project corridor length.',
        },
      ],
    };
  }

  return {
    rule_id: rule.id,
    outcome: 'consistent',
    details: { expected_span_m: expectedSpanM, covered_m: coveredM, row_count: mainline.length },
    evidence_location_ids: [mainline[0]?.facts[0]?.source_location_id].filter(Boolean) as string[],
    findings: [],
  };
}
