import Decimal from 'decimal.js';
import type { RuleDefinition } from '../loader.ts';
import type { ValidationContext, ValidatorFindingCandidate, ValidatorOutput } from './types.ts';

function getFact(entity: ValidationContext['entities'][number], param: string) {
  return entity.facts.find((f) => f.parameter === param);
}

function validateCrossScheduleKind(
  ctx: ValidationContext,
  rule: RuleDefinition,
  targetKind: 'service_road' | 'slip_road',
  label: string
): ValidatorOutput {
  const tol = Number(rule.tolerance?.metres ?? 1);
  const hasScheduleB = ctx.documents.some((d) => d.document_type === 'schedule_b');
  const hasTcs = ctx.documents.some((d) => d.document_type === 'tcs_schedule');

  if (!hasScheduleB || !hasTcs) {
    return {
      rule_id: rule.id,
      outcome: 'insufficient_evidence',
      details: {
        reason: 'Both Schedule B and TCS Schedule documents are required for cross-schedule comparison.',
        has_schedule_b: hasScheduleB,
        has_tcs_schedule: hasTcs,
      },
      evidence_location_ids: [],
      findings: [],
    };
  }

  const sbRows = ctx.entities.filter(
    (e) => e.document_type === 'schedule_b' && e.kind === targetKind
  );
  const tcsRows = ctx.entities.filter(
    (e) => e.document_type === 'tcs_schedule' && e.kind === targetKind
  );

  if (sbRows.length === 0 && tcsRows.length === 0) {
    return {
      rule_id: rule.id,
      outcome: 'not_applicable',
      details: { reason: `No ${label} rows found in either Schedule B or TCS Schedule.` },
      evidence_location_ids: [],
      findings: [],
    };
  }

  if (sbRows.length === 0 || tcsRows.length === 0) {
    return {
      rule_id: rule.id,
      outcome: 'insufficient_evidence',
      details: {
        reason: `${label} rows exist in only one schedule (Schedule B: ${sbRows.length}, TCS Schedule: ${tcsRows.length}).`,
      },
      evidence_location_ids: [...sbRows, ...tcsRows]
        .map((e) => e.facts[0]?.source_location_id)
        .filter(Boolean) as string[],
      findings: [],
    };
  }

  const findings: ValidatorFindingCandidate[] = [];
  const ambiguousLocs: string[] = [];
  const verifiedLocs: string[] = [];

  for (const sb of sbRows) {
    if (sb.resolution_status === 'ambiguous') {
      if (sb.facts[0]?.source_location_id) ambiguousLocs.push(sb.facts[0].source_location_id);
      continue;
    }

    const link = ctx.entityLinks.find(
      (l) =>
        l.source_entity_id === sb.id &&
        l.relation === 'same_as' &&
        l.rationale.status !== 'ambiguous_candidate'
    );

    if (!link) {
      if (sb.facts[0]?.source_location_id) ambiguousLocs.push(sb.facts[0].source_location_id);
      continue;
    }

    const tcs = ctx.entities.find((e) => e.id === link.target_entity_id);
    if (!tcs) continue;

    const sbLoc = sb.facts[0]?.source_location_id;
    const tcsLoc = tcs.facts[0]?.source_location_id;
    const locs = [sbLoc, tcsLoc].filter(Boolean) as string[];
    verifiedLocs.push(...locs);

    const sbLen = getFact(sb, 'stated_length')?.value_decimal;
    const tcsLen = getFact(tcs, 'stated_length')?.value_decimal;

    const startDiff =
      sb.start_chainage_m !== null && tcs.start_chainage_m !== null
        ? Math.abs(sb.start_chainage_m - tcs.start_chainage_m)
        : 0;
    const endDiff =
      sb.end_chainage_m !== null && tcs.end_chainage_m !== null
        ? Math.abs(sb.end_chainage_m - tcs.end_chainage_m)
        : 0;
    const lenDiff =
      sbLen && tcsLen ? Math.abs(Number(sbLen) - Number(tcsLen)) : 0;

    const tcsMismatch =
      Boolean(sb.identifier && tcs.identifier && sb.identifier !== tcs.identifier);

    if (startDiff > tol || endDiff > tol || lenDiff > tol || tcsMismatch) {
      const minConf = Math.min(sb.match_confidence, tcs.match_confidence, link.match_confidence);
      const maxLenDelta = Math.max(startDiff, endDiff, lenDiff);
      findings.push({
        title: `${label} chainage and TCS reference differ (${sb.display_start_chainage || '?'}–${sb.display_end_chainage || '?'})`,
        description: `The extracted ${label.toLowerCase()} records differ between Schedule B and the TCS Schedule; officer verification is required.`,
        chainage_start_m: sb.start_chainage_m ?? tcs.start_chainage_m,
        chainage_end_m: sb.end_chainage_m ?? tcs.end_chainage_m,
        compared_values: {
          source_a: {
            document: sb.document_filename,
            from_chainage_m: sb.start_chainage_m,
            to_chainage_m: sb.end_chainage_m,
            stated_length_m: sbLen ? Number(sbLen) : null,
            tcs_number: sb.identifier,
          },
          source_b: {
            document: tcs.document_filename,
            from_chainage_m: tcs.start_chainage_m,
            to_chainage_m: tcs.end_chainage_m,
            length_m: tcsLen ? Number(tcsLen) : null,
            tcs_number: tcs.identifier,
          },
          delta: {
            start_diff_m: startDiff,
            end_diff_m: endDiff,
            length_diff_m: lenDiff,
            tcs_reference_differs: tcsMismatch,
          },
        },
        evidence_location_ids: locs,
        entity_ids: [sb.id, tcs.id],
        min_confidence: minConf,
        length_delta_m: maxLenDelta > 0 ? maxLenDelta : null,
        suggested_action:
          'Verify the applicable chainage bounds and TCS section reference against the approved Schedule B and TCS drawings.',
      });
    }
  }

  if (findings.length > 0) {
    return {
      rule_id: rule.id,
      outcome: 'potential_discrepancy',
      details: { checked_pairs: sbRows.length, discrepancies: findings.length, ambiguous_skipped: ambiguousLocs.length },
      evidence_location_ids: findings.flatMap((f) => f.evidence_location_ids),
      findings,
    };
  }

  if (ambiguousLocs.length > 0) {
    return {
      rule_id: rule.id,
      outcome: 'manual_verification_required',
      details: {
        reason: `${ambiguousLocs.length} ${label.toLowerCase()} record(s) have ambiguous or unlinked entity matches requiring human confirmation.`,
      },
      evidence_location_ids: ambiguousLocs,
      findings: [],
    };
  }

  return {
    rule_id: rule.id,
    outcome: 'consistent',
    details: { verified_pairs: sbRows.length },
    evidence_location_ids: verifiedLocs.slice(0, 6),
    findings: [],
  };
}

export function validateRB01(ctx: ValidationContext, rule: RuleDefinition): ValidatorOutput {
  return validateCrossScheduleKind(ctx, rule, 'service_road', 'Service-road');
}

export function validateRB02(ctx: ValidationContext, rule: RuleDefinition): ValidatorOutput {
  return validateCrossScheduleKind(ctx, rule, 'slip_road', 'Slip-road');
}

export function validateRB03(ctx: ValidationContext, rule: RuleDefinition): ValidatorOutput {
  const tol = Number(rule.tolerance?.metres ?? 1);
  const sbEntities = ctx.entities.filter((e) => e.document_type === 'schedule_b');
  const sbTotals = ctx.unattachedFacts.filter(
    (f) => f.document_type === 'schedule_b' && f.parameter === 'table_total_length'
  );

  if (sbEntities.length === 0 && sbTotals.length === 0) {
    return {
      rule_id: rule.id,
      outcome: 'insufficient_evidence',
      details: { reason: 'No Schedule B rows or summary totals were extracted.' },
      evidence_location_ids: [],
      findings: [],
    };
  }

  const findings: ValidatorFindingCandidate[] = [];
  const checkedLocs: string[] = [];
  let checksPerformed = 0;

  // 1) Row-level LHS + RHS vs stated_length
  for (const ent of sbEntities) {
    const lhs = getFact(ent, 'lhs_length');
    const rhs = getFact(ent, 'rhs_length');
    const stated = getFact(ent, 'stated_length');
    if (lhs?.value_decimal && rhs?.value_decimal && stated?.value_decimal) {
      checksPerformed += 1;
      checkedLocs.push(stated.source_location_id);
      const sum = new Decimal(lhs.value_decimal).plus(rhs.value_decimal);
      const st = new Decimal(stated.value_decimal);
      const diff = sum.minus(st).abs();
      if (diff.gt(tol)) {
        findings.push({
          title: `Schedule B row LHS + RHS (${sum.toFixed()} m) differs from stated length (${st.toFixed()} m)`,
          description: `Within Schedule B (${ent.display_start_chainage || ''}–${ent.display_end_chainage || ''}), LHS (${lhs.value_decimal} m) + RHS (${rhs.value_decimal} m) = ${sum.toFixed()} m, while stated row total is ${st.toFixed()} m.`,
          chainage_start_m: ent.start_chainage_m,
          chainage_end_m: ent.end_chainage_m,
          compared_values: {
            source_a: { lhs_length_m: Number(lhs.value_decimal), rhs_length_m: Number(rhs.value_decimal), sum_m: sum.toNumber() },
            source_b: { stated_length_m: st.toNumber() },
            delta: { difference_m: diff.toNumber() },
          },
          evidence_location_ids: [stated.source_location_id],
          entity_ids: [ent.id],
          min_confidence: Math.min(lhs.confidence, rhs.confidence, stated.confidence),
          length_delta_m: diff.toNumber(),
          suggested_action: 'Verify LHS, RHS, and row total lengths in Schedule B.',
        });
      }
    }
  }

  // 2) Section-kind summary total vs sum of row stated_lengths
  for (const totFact of sbTotals) {
    const targetKind = String(totFact.normalisation_metadata?.section_kind || 'service_road');
    const matchingRows = sbEntities.filter((e) => e.kind === targetKind && getFact(e, 'stated_length')?.value_decimal);
    if (matchingRows.length === 0 || !totFact.value_decimal) continue;

    checksPerformed += 1;
    checkedLocs.push(totFact.source_location_id);

    const rowSum = matchingRows.reduce(
      (acc, r) => acc.plus(getFact(r, 'stated_length')!.value_decimal!),
      new Decimal(0)
    );
    const statedTotal = new Decimal(totFact.value_decimal);
    const diff = rowSum.minus(statedTotal).abs();

    if (diff.gt(tol)) {
      const rowLocs = matchingRows.map((r) => getFact(r, 'stated_length')!.source_location_id);
      findings.push({
        title: `Schedule B ${targetKind.replace('_', ' ')} row sum (${rowSum.toFixed()} m) differs from stated table total (${statedTotal.toFixed()} m)`,
        description: `The sum of individual ${targetKind.replace('_', ' ')} rows in Schedule B (${rowSum.toFixed()} m across ${matchingRows.length} rows) differs from the stated summary total (${statedTotal.toFixed()} m) by ${diff.toFixed()} m.`,
        chainage_start_m: null,
        chainage_end_m: null,
        compared_values: {
          source_a: { row_count: matchingRows.length, computed_row_sum_m: rowSum.toNumber() },
          source_b: { stated_table_total_m: statedTotal.toNumber(), raw_text: totFact.raw_text },
          delta: { difference_m: diff.toNumber() },
        },
        evidence_location_ids: [totFact.source_location_id, ...rowLocs.slice(0, 2)],
        entity_ids: matchingRows.map((r) => r.id),
        min_confidence: Math.min(totFact.confidence, ...matchingRows.map((r) => r.match_confidence)),
        length_delta_m: diff.toNumber(),
        suggested_action: 'Reconcile the Schedule B itemised rows with the summary table total.',
      });
    }
  }

  if (checksPerformed === 0) {
    return {
      rule_id: rule.id,
      outcome: 'insufficient_evidence',
      details: { reason: 'No LHS/RHS breakdowns or table total rows were found in Schedule B.' },
      evidence_location_ids: [],
      findings: [],
    };
  }

  if (findings.length > 0) {
    return {
      rule_id: rule.id,
      outcome: 'potential_discrepancy',
      details: { checks_performed: checksPerformed, discrepancies: findings.length },
      evidence_location_ids: findings.flatMap((f) => f.evidence_location_ids),
      findings,
    };
  }

  return {
    rule_id: rule.id,
    outcome: 'consistent',
    details: { checks_performed: checksPerformed },
    evidence_location_ids: checkedLocs.slice(0, 5),
    findings: [],
  };
}

export function validateRB04(ctx: ValidationContext, rule: RuleDefinition): ValidatorOutput {
  const tol = Number(rule.tolerance?.metres ?? 0.05);
  const widthRows = ctx.entities.filter((e) => getFact(e, 'width')?.value_decimal);
  if (widthRows.length === 0) {
    return {
      rule_id: rule.id,
      outcome: 'insufficient_evidence',
      details: { reason: 'No carriageway width values were extracted from supplied documents.' },
      evidence_location_ids: [],
      findings: [],
    };
  }

  // Only check against explicit width specifications extracted from supplied documents (never guess thresholds!)
  const specMinFacts = ctx.unattachedFacts.filter((f) => f.parameter === 'spec_width_min');
  const specMaxFacts = ctx.unattachedFacts.filter((f) => f.parameter === 'spec_width_max');

  if (specMinFacts.length === 0 || specMaxFacts.length === 0) {
    return {
      rule_id: rule.id,
      outcome: 'manual_verification_required',
      details: {
        reason: 'Width values were extracted, but no explicit section-type width specification was found in the supplied documents. Automation abstains rather than assuming engineering thresholds.',
        width_rows_count: widthRows.length,
      },
      evidence_location_ids: widthRows.map((w) => getFact(w, 'width')!.source_location_id).slice(0, 6),
      findings: [],
    };
  }

  const findings: ValidatorFindingCandidate[] = [];
  const checkedLocs: string[] = [];
  let matchedSpecCount = 0;

  for (const ent of widthRows) {
    const wFact = getFact(ent, 'width')!;
    const wVal = Number(wFact.value_decimal);
    const matchingMin = specMinFacts.find(
      (s) => String(s.normalisation_metadata?.section_type) === ent.kind
    );
    const matchingMax = specMaxFacts.find(
      (s) => String(s.normalisation_metadata?.section_type) === ent.kind
    );
    if (!matchingMin?.value_decimal || !matchingMax?.value_decimal) continue;

    matchedSpecCount += 1;
    checkedLocs.push(wFact.source_location_id);
    const minW = Number(matchingMin.value_decimal);
    const maxW = Number(matchingMax.value_decimal);

    if (wVal < minW - tol || wVal > maxW + tol) {
      findings.push({
        title: `Extracted width (${wVal} m) outside supplied specification (${minW}–${maxW} m) for ${ent.kind}`,
        description: `Row ${ent.identifier || ent.display_start_chainage || ''} states carriageway width ${wVal} m, outside the supplied reference range ${minW}–${maxW} m.`,
        chainage_start_m: ent.start_chainage_m,
        chainage_end_m: ent.end_chainage_m,
        compared_values: {
          source_a: { width_m: wVal, section_type: ent.kind, raw_text: wFact.raw_text },
          source_b: { spec_min_m: minW, spec_max_m: maxW, section_type: ent.kind },
        },
        evidence_location_ids: [wFact.source_location_id, matchingMin.source_location_id],
        entity_ids: [ent.id],
        min_confidence: Math.min(wFact.confidence, matchingMin.confidence),
        suggested_action: 'Verify carriageway width against the approved project cross-section standards.',
      });
    }
  }

  if (matchedSpecCount === 0) {
    return {
      rule_id: rule.id,
      outcome: 'manual_verification_required',
      details: { reason: 'Extracted width values do not match any supplied section-type specification.' },
      evidence_location_ids: widthRows.map((w) => getFact(w, 'width')!.source_location_id).slice(0, 4),
      findings: [],
    };
  }

  if (findings.length > 0) {
    return {
      rule_id: rule.id,
      outcome: 'potential_discrepancy',
      details: { checked: matchedSpecCount, discrepancies: findings.length },
      evidence_location_ids: findings.flatMap((f) => f.evidence_location_ids),
      findings,
    };
  }

  return {
    rule_id: rule.id,
    outcome: 'consistent',
    details: { checked: matchedSpecCount },
    evidence_location_ids: checkedLocs.slice(0, 5),
    findings: [],
  };
}
