import type { RuleDefinition } from '../loader.ts';
import type { ValidationContext, ValidatorFindingCandidate, ValidatorOutput } from './types.ts';

function getFact(entity: ValidationContext['entities'][number], param: string) {
  return entity.facts.find((f) => f.parameter === param);
}

export function validateRA01(ctx: ValidationContext, rule: RuleDefinition): ValidatorOutput {
  const tol = Number(rule.tolerance?.metres ?? 1);
  const tcsDocs = ctx.documents.filter((d) => d.document_type === 'tcs_schedule');
  if (tcsDocs.length === 0) {
    return {
      rule_id: rule.id,
      outcome: 'insufficient_evidence',
      details: { reason: 'No TCS Schedule document is present in this project.' },
      evidence_location_ids: [],
      findings: [],
    };
  }

  const tcsEntities = ctx.entities.filter((e) => e.document_type === 'tcs_schedule');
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
      const minConf = Math.min(
        lenFact.confidence,
        fromFact?.confidence ?? 1,
        toFact?.confidence ?? 1
      );
      findings.push({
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
      });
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
  const mainline = ctx.entities
    .filter(
      (e) =>
        e.document_type === 'tcs_schedule' &&
        e.kind === 'section' &&
        e.start_chainage_m !== null &&
        e.end_chainage_m !== null
    )
    .sort((a, b) => a.start_chainage_m! - b.start_chainage_m! || a.end_chainage_m! - b.end_chainage_m!);

  if (mainline.length < 2) {
    return {
      rule_id: rule.id,
      outcome: 'insufficient_evidence',
      details: { reason: 'At least two TCS mainline rows are required to verify chainage continuity.', row_count: mainline.length },
      evidence_location_ids: [],
      findings: [],
    };
  }

  const findings: ValidatorFindingCandidate[] = [];
  for (let i = 1; i < mainline.length; i++) {
    const prev = mainline[i - 1];
    const curr = mainline[i];
    const gap = curr.start_chainage_m! - prev.end_chainage_m!;
    if (Math.abs(gap) > tol) {
      const prevLoc = prev.facts[0]?.source_location_id;
      const currLoc = curr.facts[0]?.source_location_id;
      const locs = [prevLoc, currLoc].filter(Boolean) as string[];
      const isGap = gap > 0;
      const minConf = Math.min(prev.match_confidence, curr.match_confidence);

      findings.push({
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
      });
    }
  }

  if (findings.length > 0) {
    return {
      rule_id: rule.id,
      outcome: 'potential_discrepancy',
      details: { checked_transitions: mainline.length - 1, discontinuities: findings.length },
      evidence_location_ids: findings.flatMap((f) => f.evidence_location_ids),
      findings,
    };
  }

  return {
    rule_id: rule.id,
    outcome: 'consistent',
    details: { checked_rows: mainline.length, transitions_verified: mainline.length - 1 },
    evidence_location_ids: mainline.slice(0, 3).map((m) => m.facts[0]?.source_location_id).filter(Boolean) as string[],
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

  const mainline = ctx.entities
    .filter(
      (e) =>
        e.document_type === 'tcs_schedule' &&
        e.kind === 'section' &&
        e.start_chainage_m !== null &&
        e.end_chainage_m !== null
    )
    .sort((a, b) => a.start_chainage_m! - b.start_chainage_m!);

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
