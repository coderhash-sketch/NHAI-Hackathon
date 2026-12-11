import type { RuleDefinition } from '../loader.ts';
import type { ValidationContext, ValidatorFindingCandidate, ValidatorOutput } from './types.ts';

export function validateRE01(ctx: ValidationContext, rule: RuleDefinition): ValidatorOutput {
  const allFacts = [
    ...ctx.unattachedFacts.map((f) => ({
      id: f.id,
      parameter: f.parameter,
      value_text: f.value_text,
      value_decimal: f.value_decimal,
      unit: f.unit,
      confidence: f.confidence,
      source_location_id: f.source_location_id,
      normalisation_metadata: f.normalisation_metadata,
      document_id: f.document_id,
      entity_id: null as string | null,
    })),
    ...ctx.entities.flatMap((e) =>
      e.facts.map((f) => ({
        id: f.id,
        parameter: f.parameter,
        value_text: f.value_text,
        value_decimal: f.value_decimal,
        unit: f.unit,
        confidence: f.confidence,
        source_location_id: f.source_location_id,
        normalisation_metadata: f.normalisation_metadata,
        document_id: e.document_id || '',
        entity_id: e.id,
      }))
    ),
  ];

  const ircCitations = allFacts.filter((f) => f.parameter === 'irc_code_reference');
  const cbrValues = allFacts.filter((f) => f.parameter === 'subgrade_cbr_pct' && f.value_decimal !== null);
  const msaValues = allFacts.filter((f) => f.parameter === 'design_traffic_msa' && f.value_decimal !== null);
  const cbrMinSpecs = allFacts.filter((f) => f.parameter === 'spec_cbr_min' && f.value_decimal !== null);
  const msaMinSpecs = allFacts.filter((f) => f.parameter === 'spec_msa_min' && f.value_decimal !== null);

  if (ircCitations.length === 0 && cbrValues.length === 0 && msaValues.length === 0) {
    return {
      rule_id: rule.id,
      outcome: 'manual_verification_required',
      details: {
        reason:
          'No verified IRC/MoRTH clause citation with explicit edition and numerical threshold was extracted; manual technical review required.',
        missing_inputs: ['irc_code_reference_with_edition', 'explicit_clause_threshold'],
      },
      evidence_location_ids: [],
      findings: [],
    };
  }

  const evidenceIds = new Set<string>();
  const findings: ValidatorFindingCandidate[] = [];
  let checkedCount = 0;

  // Check Subgrade CBR ONLY if explicit supplied minimum CBR spec (spec_cbr_min) + IRC edition exist
  if (cbrValues.length > 0 && cbrMinSpecs.length > 0) {
    const spec = cbrMinSpecs[0];
    const minCbr = Number(spec.value_decimal);
    for (const val of cbrValues) {
      const measured = Number(val.value_decimal);
      if (!Number.isFinite(measured) || !Number.isFinite(minCbr)) continue;
      checkedCount += 1;
      evidenceIds.add(val.source_location_id);
      evidenceIds.add(spec.source_location_id);
      if (measured < minCbr) {
        findings.push({
          title: `Subgrade CBR (${measured}%) below supplied minimum specification (${minCbr}%)`,
          description: `Extracted subgrade CBR ${measured}% is lower than the explicitly supplied design threshold ${minCbr}% (${spec.value_text}).`,
          severity_override: 'major',
          chainage_start_m: null,
          chainage_end_m: null,
          compared_values: {
            source_a: { parameter: 'subgrade_cbr_pct', value: measured, unit: '%' },
            source_b: { parameter: 'spec_cbr_min', value: minCbr, unit: '%' },
          },
          evidence_location_ids: [val.source_location_id, spec.source_location_id],
          entity_ids: val.entity_id ? [val.entity_id] : [],
          min_confidence: Math.min(val.confidence, spec.confidence),
          suggested_action: 'Verify subgrade stabilization / capping layer crust design against the governing IRC:37 edition.',
        });
      }
    }
  }

  // Check Design Traffic MSA ONLY if explicit supplied minimum MSA spec (spec_msa_min) exists
  if (msaValues.length > 0 && msaMinSpecs.length > 0) {
    const spec = msaMinSpecs[0];
    const minMsa = Number(spec.value_decimal);
    for (const val of msaValues) {
      const measured = Number(val.value_decimal);
      if (!Number.isFinite(measured) || !Number.isFinite(minMsa)) continue;
      checkedCount += 1;
      evidenceIds.add(val.source_location_id);
      evidenceIds.add(spec.source_location_id);
      if (measured < minMsa) {
        findings.push({
          title: `Design Traffic (${measured} MSA) below supplied threshold (${minMsa} MSA)`,
          description: `Extracted design traffic ${measured} MSA is below the explicitly supplied threshold ${minMsa} MSA.`,
          severity_override: 'major',
          chainage_start_m: null,
          chainage_end_m: null,
          compared_values: {
            source_a: { parameter: 'design_traffic_msa', value: measured, unit: 'MSA' },
            source_b: { parameter: 'spec_msa_min', value: minMsa, unit: 'MSA' },
          },
          evidence_location_ids: [val.source_location_id, spec.source_location_id],
          entity_ids: val.entity_id ? [val.entity_id] : [],
          min_confidence: Math.min(val.confidence, spec.confidence),
          suggested_action: 'Reconcile axle-load traffic projection with pavement design crust MSA.',
        });
      }
    }
  }

  if (checkedCount === 0) {
    for (const c of ircCitations) evidenceIds.add(c.source_location_id);
    for (const c of cbrValues) evidenceIds.add(c.source_location_id);
    for (const m of msaValues) evidenceIds.add(m.source_location_id);
    return {
      rule_id: rule.id,
      outcome: 'manual_verification_required',
      details: {
        reason:
          'IRC/pavement/traffic indicators extracted, but explicit threshold specification (spec_cbr_min / spec_msa_min) and edition confirmation were not supplied. Abstaining instead of inventing IRC thresholds.',
        extracted_irc_citations: ircCitations.map((c) => c.value_text),
        extracted_cbr: cbrValues.map((c) => c.value_decimal),
        extracted_msa: msaValues.map((m) => m.value_decimal),
      },
      evidence_location_ids: Array.from(evidenceIds),
      findings: [],
    };
  }

  return {
    rule_id: rule.id,
    outcome: findings.length > 0 ? 'potential_discrepancy' : 'consistent',
    details: {
      checked_parameters: checkedCount,
      irc_citations: ircCitations.map((c) => c.value_text),
    },
    evidence_location_ids: Array.from(evidenceIds),
    findings,
  };
}

export function validateManualReferenceRule(ctx: ValidationContext, rule: RuleDefinition): ValidatorOutput {
  if (rule.coverage_status === 'unsupported') {
    return {
      rule_id: rule.id,
      outcome: 'not_applicable',
      details: {
        coverage_status: rule.coverage_status,
        reason: rule.description,
      },
      evidence_location_ids: [],
      findings: [],
    };
  }
  return {
    rule_id: rule.id,
    outcome: ctx.documents.length === 0 ? 'insufficient_evidence' : 'manual_verification_required',
    details: {
      coverage_status: rule.coverage_status,
      reason: rule.description,
    },
    evidence_location_ids: [],
    findings: [],
  };
}
