import type { RuleDefinition } from '../loader.ts';
import type { ValidationContext, ValidatorFindingCandidate, ValidatorOutput } from './types.ts';

function getDocFilename(ctx: ValidationContext, documentId: string): string {
  return ctx.documents.find((d) => d.id === documentId)?.filename || 'DPR Report';
}

function normalizeLaneClass(raw: string): { key: string; label: string; capacityRank: number } {
  const lower = raw.toLowerCase().replace(/\s+/g, ' ').trim();
  if (/8[-\s]?lane/.test(lower)) return { key: '8_lane', label: '8-Lane', capacityRank: 6 };
  if (/6[-\s]?lane/.test(lower)) return { key: '6_lane', label: '6-Lane', capacityRank: 5 };
  if (/4[-\s]?lane/.test(lower)) return { key: '4_lane', label: '4-Lane', capacityRank: 4 };
  if (/2[-\s]?lane.*paved\s+shoulder/.test(lower)) {
    return { key: '2_lane_paved_shoulder', label: '2-Lane with Paved Shoulder', capacityRank: 3 };
  }
  if (/2[-\s]?lane/.test(lower)) return { key: '2_lane', label: '2-Lane', capacityRank: 2 };
  if (/intermediate\s+lane/.test(lower)) {
    return { key: 'intermediate_lane', label: 'Intermediate Lane (5.5 m)', capacityRank: 1 };
  }
  if (/single\s+lane/.test(lower)) return { key: 'single_lane', label: 'Single Lane', capacityRank: 0 };
  return { key: lower, label: raw, capacityRank: 1 };
}

export function validateRF01(ctx: ValidationContext, rule: RuleDefinition): ValidatorOutput {
  const tolM = Number(rule.tolerance?.metres ?? 10);
  const lengthFacts = ctx.unattachedFacts
    .filter((f) => f.parameter === 'project_length_stated' && f.value_decimal !== null)
    .map((f) => ({
      fact: f,
      metres: Number(f.value_decimal),
      page: Number(f.normalisation_metadata?.page_number ?? 0) || null,
      filename: getDocFilename(ctx, f.document_id),
    }))
    .filter((x) => Number.isFinite(x.metres) && x.metres > 100);

  if (lengthFacts.length === 0) {
    return {
      rule_id: rule.id,
      outcome: 'not_applicable',
      details: { reason: 'No narrative project length statements were extracted from uploaded DPR documents.' },
      evidence_location_ids: [],
      findings: [],
    };
  }

  const findings: ValidatorFindingCandidate[] = [];
  const checkedLocs = lengthFacts.map((l) => l.fact.source_location_id);

  // Deduplicate by value (keeping earliest occurrence per distinct rounded length)
  const byDistinctMetres = new Map<number, typeof lengthFacts>();
  for (const lf of lengthFacts) {
    const rounded = Math.round(lf.metres);
    const bucket = byDistinctMetres.get(rounded) || [];
    bucket.push(lf);
    byDistinctMetres.set(rounded, bucket);
  }

  const sortedUnique = Array.from(byDistinctMetres.entries()).sort((a, b) => a[0] - b[0]);
  if (sortedUnique.length >= 2) {
    const minGroup = sortedUnique[0][1];
    const maxGroup = sortedUnique[sortedUnique.length - 1][1];
    const minVal = sortedUnique[0][0];
    const maxVal = sortedUnique[sortedUnique.length - 1][0];
    const diff = maxVal - minVal;

    if (diff > tolM) {
      const a = minGroup[0];
      const b = maxGroup[0];
      findings.push({
        title: `Inconsistent stated project corridor length: ${(minVal / 1000).toFixed(3)} km vs ${(maxVal / 1000).toFixed(3)} km (${diff} m delta)`,
        description: `The DPR states conflicting total project lengths across sections: "${a.fact.raw_text}" (${a.filename}) versus "${b.fact.raw_text}" (${b.filename}), a ${diff} m discrepancy.`,
        severity_override: diff >= 50 ? 'major' : 'minor',
        chainage_start_m: ctx.project.start_chainage_m,
        chainage_end_m: ctx.project.end_chainage_m,
        compared_values: {
          source_a: {
            document: a.filename,
            stated_length_m: minVal,
            stated_length_km: Number((minVal / 1000).toFixed(3)),
            raw_text: a.fact.raw_text,
            occurrences: minGroup.length,
          },
          source_b: {
            document: b.filename,
            stated_length_m: maxVal,
            stated_length_km: Number((maxVal / 1000).toFixed(3)),
            raw_text: b.fact.raw_text,
            occurrences: maxGroup.length,
          },
          delta: { difference_m: diff, tolerance_m: tolM },
        },
        evidence_location_ids: [
          ...minGroup.slice(0, 2).map((x) => x.fact.source_location_id),
          ...maxGroup.slice(0, 2).map((x) => x.fact.source_location_id),
        ],
        entity_ids: [],
        min_confidence: Math.min(a.fact.confidence, b.fact.confidence),
        length_delta_m: diff,
        suggested_action:
          'Confirm the authoritative design project road length (including/excluding approaches or realignment deltas) and harmonize all DPR chapters and executive summary tables.',
      });
    }
  }

  // Also check against configured project corridor span if no internal conflict already captured it
  if (
    findings.length === 0 &&
    ctx.project.start_chainage_m !== null &&
    ctx.project.end_chainage_m !== null
  ) {
    const projectSpan = ctx.project.end_chainage_m - ctx.project.start_chainage_m;
    const primary = lengthFacts[0];
    const spanDiff = Math.abs(primary.metres - projectSpan);
    if (spanDiff > tolM && projectSpan > 0) {
      findings.push({
        title: `Stated DPR length (${(primary.metres / 1000).toFixed(3)} km) differs from corridor chainage span (${(projectSpan / 1000).toFixed(3)} km)`,
        description: `The DPR statement "${primary.fact.raw_text}" (${primary.metres} m) differs from the project chainage span (${projectSpan} m) by ${spanDiff.toFixed(0)} m.`,
        severity_override: spanDiff >= 100 ? 'major' : 'minor',
        chainage_start_m: ctx.project.start_chainage_m,
        chainage_end_m: ctx.project.end_chainage_m,
        compared_values: {
          source_a: {
            document: primary.filename,
            stated_length_m: primary.metres,
            raw_text: primary.fact.raw_text,
          },
          source_b: {
            source: 'Project Chainage Bounds',
            start_chainage_m: ctx.project.start_chainage_m,
            end_chainage_m: ctx.project.end_chainage_m,
            span_m: projectSpan,
          },
          delta: { difference_m: Number(spanDiff.toFixed(2)), tolerance_m: tolM },
        },
        evidence_location_ids: [primary.fact.source_location_id],
        entity_ids: [],
        min_confidence: primary.fact.confidence,
        length_delta_m: spanDiff,
        suggested_action:
          'Verify whether bypasses, re-alignments, or end-chainage rounding explain the variance between stated project length and chainage bounds.',
      });
    }
  }

  if (findings.length > 0) {
    return {
      rule_id: rule.id,
      outcome: 'potential_discrepancy',
      details: { statements_checked: lengthFacts.length, discrepancies: findings.length },
      evidence_location_ids: findings.flatMap((f) => f.evidence_location_ids),
      findings,
    };
  }

  return {
    rule_id: rule.id,
    outcome: 'consistent',
    details: { statements_checked: lengthFacts.length },
    evidence_location_ids: checkedLocs.slice(0, 4),
    findings: [],
  };
}

export function validateRF02(ctx: ValidationContext, rule: RuleDefinition): ValidatorOutput {
  const claims = ctx.unattachedFacts
    .filter((f) => f.parameter === 'lane_config_claim' && f.value_text)
    .map((f) => ({
      fact: f,
      context: String(f.normalisation_metadata?.context || 'proposal_body'),
      norm: normalizeLaneClass(f.value_text || ''),
      filename: getDocFilename(ctx, f.document_id),
    }));

  const headers = claims.filter((c) => c.context === 'title_header');
  const proposals = claims.filter((c) => c.context === 'proposal_body');

  if (headers.length === 0 || proposals.length === 0) {
    return {
      rule_id: rule.id,
      outcome: 'not_applicable',
      details: {
        reason: 'Both title/mandate lane configuration and design proposal lane statements are required.',
        header_claims: headers.length,
        proposal_claims: proposals.length,
      },
      evidence_location_ids: [],
      findings: [],
    };
  }

  const headerPrimary = headers[0];
  const contrastingProposals = proposals.filter((p) => p.norm.key !== headerPrimary.norm.key);

  if (contrastingProposals.length > 0) {
    const propPrimary = contrastingProposals[0];
    const isDowngrade = propPrimary.norm.capacityRank < headerPrimary.norm.capacityRank;
    return {
      rule_id: rule.id,
      outcome: 'potential_discrepancy',
      details: {
        title_config: headerPrimary.norm.label,
        proposal_config: propPrimary.norm.label,
        header_claims: headers.length,
        proposal_claims: proposals.length,
      },
      evidence_location_ids: [
        headerPrimary.fact.source_location_id,
        ...contrastingProposals.slice(0, 3).map((p) => p.fact.source_location_id),
      ],
      findings: [
        {
          title: `DPR scope mismatch: mandate specifies "${headerPrimary.norm.label}" while design proposes "${propPrimary.norm.label}"`,
          description: `Project title/mandate headers (${headerPrimary.filename}) specify ${headerPrimary.norm.label}, whereas design proposal chapters prescribe ${propPrimary.norm.label} ("${propPrimary.fact.raw_text.slice(0, 140)}").`,
          severity_override: isDowngrade ? 'critical' : 'major',
          chainage_start_m: ctx.project.start_chainage_m,
          chainage_end_m: ctx.project.end_chainage_m,
          compared_values: {
            source_a: {
              document: headerPrimary.filename,
              context: 'Title / Consultancy Scope Header',
              lane_configuration: headerPrimary.norm.label,
              raw_text: headerPrimary.fact.raw_text,
              occurrences: headers.length,
            },
            source_b: {
              document: propPrimary.filename,
              context: 'Design Widening Proposal',
              lane_configuration: propPrimary.norm.label,
              raw_text: propPrimary.fact.raw_text,
              occurrences: contrastingProposals.length,
            },
          },
          evidence_location_ids: [
            headerPrimary.fact.source_location_id,
            ...contrastingProposals.slice(0, 2).map((p) => p.fact.source_location_id),
          ],
          entity_ids: [],
          min_confidence: Math.min(headerPrimary.fact.confidence, propPrimary.fact.confidence),
          suggested_action:
            'Confirm competent authority approval for the carriageway cross-section standard (or update the DPR mandate/TCS drawings so title scope and design proposal align).',
        },
      ],
    };
  }

  return {
    rule_id: rule.id,
    outcome: 'consistent',
    details: { lane_configuration: headerPrimary.norm.label, claims_checked: claims.length },
    evidence_location_ids: [headerPrimary.fact.source_location_id, proposals[0].fact.source_location_id],
    findings: [],
  };
}

export function validateRF03(ctx: ValidationContext, rule: RuleDefinition): ValidatorOutput {
  const summaries = ctx.unattachedFacts
    .filter(
      (f) =>
        f.parameter === 'summary_structure_count' &&
        f.value_integer !== null &&
        (f.normalisation_metadata?.scope === 'existing_inventory' ||
          f.normalisation_metadata?.scope === 'proposed_total')
    )
    .map((f) => ({
      fact: f,
      docId: f.document_id,
      filename: getDocFilename(ctx, f.document_id),
      kind: String(f.normalisation_metadata?.structure_kind || f.value_text || ''),
      scope: String(f.normalisation_metadata?.scope || ''),
      count: f.value_integer!,
    }));

  if (summaries.length === 0) {
    return {
      rule_id: rule.id,
      outcome: 'not_applicable',
      details: { reason: 'No narrative total structure counts were extracted.' },
      evidence_location_ids: [],
      findings: [],
    };
  }

  const findings: ValidatorFindingCandidate[] = [];
  const checkedLocs: string[] = [];
  let checksPerformed = 0;

  // 1. Check whether identical (docId, scope, structure_kind) summary statements disagree across chapters
  const byDocScopeKind = new Map<string, typeof summaries>();
  for (const s of summaries) {
    const key = `${s.docId}::${s.scope}::${s.kind}`;
    const arr = byDocScopeKind.get(key) || [];
    arr.push(s);
    byDocScopeKind.set(key, arr);
  }

  for (const [, grp] of byDocScopeKind) {
    const uniqueCounts = Array.from(new Set(grp.map((g) => g.count)));
    if (uniqueCounts.length >= 2) {
      checksPerformed += 1;
      const first = grp[0];
      const divergent = grp.find((g) => g.count !== first.count)!;
      findings.push({
        title: `Conflicting ${first.kind.replace('_', ' ')} summary counts in ${first.filename}: ${first.count} vs ${divergent.count}`,
        description: `Two narrative statements in "${first.filename}" report different totals for ${first.kind.replace('_', ' ')} (${first.scope.replace('_', ' ')}): "${first.fact.raw_text}" (${first.count}) vs "${divergent.fact.raw_text}" (${divergent.count}).`,
        severity_override: 'major',
        chainage_start_m: null,
        chainage_end_m: null,
        compared_values: {
          source_a: { document: first.filename, count: first.count, raw_text: first.fact.raw_text },
          source_b: { document: divergent.filename, count: divergent.count, raw_text: divergent.fact.raw_text },
          delta: { count_difference: Math.abs(first.count - divergent.count) },
        },
        evidence_location_ids: [first.fact.source_location_id, divergent.fact.source_location_id],
        entity_ids: [],
        min_confidence: Math.min(first.fact.confidence, divergent.fact.confidence),
        suggested_action: 'Reconcile the narrative structure inventory count across DPR chapters against the detailed CD structure schedule.',
      });
    }
  }

  // 2. Compare summary counts against detailed table structure entities when available
  for (const s of summaries) {
    const entityKind = s.kind.includes('bridge') ? 'bridge' : s.kind === 'culvert' ? 'culvert' : null;
    if (!entityKind) continue;

    const matchingEntities = ctx.entities.filter(
      (e) =>
        e.document_id === s.docId &&
        e.kind === entityKind &&
        (e.start_chainage_m !== null || e.identifier !== null)
    );
    if (matchingEntities.length === 0) continue;

    // Deduplicate by 25m chainage bucket or identifier so summary + chapter copies don't double-count
    const uniqueKeys = new Set<string>();
    for (const ent of matchingEntities) {
      if (ent.start_chainage_m !== null) {
        uniqueKeys.add(`ch:${Math.round(ent.start_chainage_m / 25)}`);
      } else if (ent.identifier) {
        uniqueKeys.add(`id:${ent.identifier}`);
      }
    }
    const detailedCount = uniqueKeys.size;
    if (detailedCount === 0) continue;

    checksPerformed += 1;
    checkedLocs.push(s.fact.source_location_id);
    // Only flag if narrative says fewer than detailed unique locations OR far more than detailed when structure_table had multiple entries
    const hasStructureTable = matchingEntities.some(
      (e) => e.facts.some((f) => f.normalisation_metadata?.table_role === 'structure_table')
    );
    if (hasStructureTable && detailedCount !== s.count) {
      findings.push({
        title: `Narrative ${s.kind.replace('_', ' ')} count (${s.count}) differs from detailed schedule (${detailedCount} unique entries)`,
        description: `In "${s.filename}", "${s.fact.raw_text}" states ${s.count} ${s.kind.replace('_', ' ')}(s), while ${detailedCount} unique ${entityKind} location(s) were extracted in the structure table.`,
        severity_override: 'minor',
        chainage_start_m: null,
        chainage_end_m: null,
        compared_values: {
          source_a: { document: s.filename, narrative_count: s.count, raw_text: s.fact.raw_text },
          source_b: { document: s.filename, detailed_table_unique_count: detailedCount },
          delta: { count_difference: Math.abs(s.count - detailedCount) },
        },
        evidence_location_ids: [
          s.fact.source_location_id,
          ...matchingEntities.slice(0, 3).map((e) => e.facts[0]?.source_location_id).filter(Boolean) as string[],
        ],
        entity_ids: matchingEntities.slice(0, 5).map((e) => e.id),
        min_confidence: s.fact.confidence,
        suggested_action:
          'Verify whether retained, reconstructed, or causeway entries explain the difference between the narrative count and detailed structure schedule.',
      });
      break;
    }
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

  if (checksPerformed === 0) {
    return {
      rule_id: rule.id,
      outcome: 'not_applicable',
      details: { reason: 'Summary structure counts found, but no conflicting or comparable detailed structure schedules were available.' },
      evidence_location_ids: [],
      findings: [],
    };
  }

  return {
    rule_id: rule.id,
    outcome: 'consistent',
    details: { checks_performed: checksPerformed },
    evidence_location_ids: checkedLocs.slice(0, 4),
    findings: [],
  };
}
