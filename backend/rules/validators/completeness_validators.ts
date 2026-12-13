import type { RuleDefinition } from '../loader.ts';
import type { ValidationContext, ValidatorFindingCandidate, ValidatorOutput } from './types.ts';

function normalizeRefTarget(rawTarget: string): {
  kind: 'document_type' | 'tcs_code' | 'named_ref';
  docType?: string;
  token: string;
} {
  const lower = rawTarget.toLowerCase().trim();
  if (/schedule[-\s]?a\b/.test(lower)) return { kind: 'document_type', docType: 'schedule_a', token: 'Schedule-A' };
  if (/schedule[-\s]?b\b/.test(lower)) return { kind: 'document_type', docType: 'schedule_b', token: 'Schedule-B' };
  if (/schedule[-\s]?c\b/.test(lower)) return { kind: 'document_type', docType: 'schedule_c', token: 'Schedule-C' };
  if (/schedule[-\s]?d\b/.test(lower)) return { kind: 'document_type', docType: 'schedule_d', token: 'Schedule-D' };
  if (/traffic\s+survey/.test(lower)) return { kind: 'document_type', docType: 'traffic_survey', token: 'Traffic Survey Report' };
  if (/pavement\s+design/.test(lower)) return { kind: 'document_type', docType: 'pavement_design', token: 'Pavement Design Report' };

  const tcsMatch = rawTarget.match(/\b(TCS[-\s]?\d+[A-Z]?)\b/i);
  if (tcsMatch) {
    return {
      kind: 'tcs_code',
      token: tcsMatch[1].toUpperCase().replace(/\s+/g, '-'),
    };
  }

  return { kind: 'named_ref', token: rawTarget.trim() };
}

export function validateRD01(ctx: ValidationContext, rule: RuleDefinition): ValidatorOutput {
  if (ctx.documents.length === 0) {
    return {
      rule_id: rule.id,
      outcome: 'insufficient_evidence',
      details: { reason: 'No DPR documents have been uploaded yet.' },
      evidence_location_ids: [],
      findings: [],
    };
  }

  const requiredTypes = Array.isArray(rule.inputs.required_types)
    ? (rule.inputs.required_types as string[])
    : ['tcs_schedule', 'schedule_b', 'workbook'];

  const recommendedTypes = Array.isArray(rule.inputs.recommended_types)
    ? (rule.inputs.recommended_types as string[])
    : ['report', 'schedule_a', 'schedule_c', 'schedule_d', 'tcs_drawing', 'traffic_survey', 'pavement_design'];

  const presentTypes = new Set(ctx.documents.map((d) => d.document_type));
  const hasEmbeddedTcs = ctx.entities.some(
    (e) =>
      (e.document_type === 'report' || e.document_type === 'supporting_technical') &&
      e.facts.some((f) => f.normalisation_metadata?.table_role === 'tcs_table' || f.parameter === 'tcs_number')
  );
  const hasEmbeddedCost = ctx.unattachedFacts.some(
    (f) => f.parameter === 'pdf_cost_item' || f.parameter === 'pdf_cost_subtotal'
  );

  const missingCore = requiredTypes.filter((t) => !presentTypes.has(t));
  const missingRecommended = recommendedTypes.filter((t) => !presentTypes.has(t));
  const failedDocs = ctx.documents.filter((d) => d.parse_status === 'failed');
  const unknownDocs = ctx.documents.filter((d) => d.document_type === 'unknown');

  if (missingCore.length === 0 && failedDocs.length === 0 && unknownDocs.length === 0) {
    return {
      rule_id: rule.id,
      outcome: 'consistent',
      details: {
        required_present: requiredTypes,
        recommended_missing: missingRecommended,
        document_count: ctx.documents.length,
      },
      evidence_location_ids: [],
      findings: [],
    };
  }

  const findings: ValidatorFindingCandidate[] = [];
  if (missingCore.length > 0) {
    const embeddedNotes: string[] = [];
    if (hasEmbeddedTcs && missingCore.includes('tcs_schedule')) {
      embeddedNotes.push('embedded TCS tables extracted from Main Report PDF');
    }
    if (hasEmbeddedCost && missingCore.includes('workbook')) {
      embeddedNotes.push('embedded Cost Summary tables extracted from Main Report PDF');
    }
    const embeddedClause =
      embeddedNotes.length > 0
        ? ` Note: ${embeddedNotes.join(' and ')} were validated directly, though standalone schedule/BOQ files were not uploaded separately.`
        : '';

    findings.push({
      title: `DPR Package Incomplete: Missing standalone ${missingCore.join(', ')}`,
      description: `Standalone core DPR validation input(s) missing from project inventory: ${missingCore.join(', ')}.${embeddedClause}`,
      severity_override: embeddedNotes.length > 0 && missingCore.length <= 2 ? 'minor' : 'major',
      chainage_start_m: ctx.project.start_chainage_m,
      chainage_end_m: ctx.project.end_chainage_m,
      compared_values: {
        source_a: {
          label: 'Required Standalone Package Types',
          required_types: requiredTypes,
        },
        source_b: {
          label: 'Uploaded Document Types',
          present_types: Array.from(presentTypes),
          missing_core: missingCore,
          embedded_report_coverage: embeddedNotes,
        },
      },
      evidence_location_ids: [],
      entity_ids: [],
      min_confidence: 0.99,
      suggested_action: `Upload the missing standalone DPR document(s) (${missingCore.join(', ')}) to enable cross-document schedule and detailed BOQ cell reconciliation.`,
    });
  }

  if (failedDocs.length > 0 || unknownDocs.length > 0) {
    findings.push({
      title: `DPR Inventory Requires Attention (${failedDocs.length} failed, ${unknownDocs.length} unclassified)`,
      description: `${failedDocs.length} document(s) failed parsing and ${unknownDocs.length} document(s) remain unclassified ('unknown').`,
      severity_override: 'minor',
      chainage_start_m: ctx.project.start_chainage_m,
      chainage_end_m: ctx.project.end_chainage_m,
      compared_values: {
        source_a: {
          label: 'Failed Documents',
          filenames: failedDocs.map((d) => d.filename),
        },
        source_b: {
          label: 'Unclassified Documents',
          filenames: unknownDocs.map((d) => d.filename),
        },
      },
      evidence_location_ids: [],
      entity_ids: [],
      min_confidence: 0.95,
      suggested_action: 'Manually confirm document classifications or trigger Reprocess on failed files.',
    });
  }

  return {
    rule_id: rule.id,
    outcome: 'potential_discrepancy',
    details: {
      missing_core: missingCore,
      recommended_missing: missingRecommended,
      failed_docs: failedDocs.map((d) => d.filename),
      unknown_docs: unknownDocs.map((d) => d.filename),
    },
    evidence_location_ids: [],
    findings,
  };
}

export function validateRD02(ctx: ValidationContext, rule: RuleDefinition): ValidatorOutput {
  if (ctx.documents.length === 0) {
    return {
      rule_id: rule.id,
      outcome: 'insufficient_evidence',
      details: { reason: 'No documents uploaded.' },
      evidence_location_ids: [],
      findings: [],
    };
  }

  const pointerFacts: Array<{
    fact_id: string;
    document_id: string;
    document_filename: string;
    source_location_id: string;
    raw_text: string;
    target_text: string;
    confidence: number;
  }> = [];

  for (const uf of ctx.unattachedFacts) {
    if (uf.parameter === 'cross_reference_pointer') {
      const doc = ctx.documents.find((d) => d.id === uf.document_id);
      pointerFacts.push({
        fact_id: uf.id,
        document_id: uf.document_id,
        document_filename: doc?.filename || uf.document_type,
        source_location_id: uf.source_location_id,
        raw_text: uf.raw_text,
        target_text: uf.value_text || uf.raw_text,
        confidence: uf.confidence,
      });
    }
  }

  for (const ent of ctx.entities) {
    for (const f of ent.facts) {
      if (f.parameter === 'cross_reference_pointer') {
        pointerFacts.push({
          fact_id: f.id,
          document_id: ent.document_id || '',
          document_filename: ent.document_filename || ent.document_type || 'DPR Document',
          source_location_id: f.source_location_id,
          raw_text: f.raw_text,
          target_text: f.value_text || f.raw_text,
          confidence: f.confidence,
        });
      }
    }
  }

  if (pointerFacts.length === 0) {
    return {
      rule_id: rule.id,
      outcome: 'not_applicable',
      details: { reason: 'No explicit inter-document cross-reference pointers were extracted.' },
      evidence_location_ids: [],
      findings: [],
    };
  }

  const presentTypes = new Set(ctx.documents.map((d) => d.document_type));
  const filenamesLower = ctx.documents.map((d) => d.filename.toLowerCase());
  const entityIdsUpper = new Set(
    ctx.entities
      .map((e) => (e.identifier ? e.identifier.toUpperCase() : ''))
      .filter(Boolean)
  );

  const findings: ValidatorFindingCandidate[] = [];
  const resolvedCountRef = { resolved: 0, unresolved: 0 };
  const evLocs: string[] = [];

  for (const pf of pointerFacts) {
    evLocs.push(pf.source_location_id);
    const norm = normalizeRefTarget(pf.target_text);
    let resolved = false;

    if (norm.kind === 'document_type' && norm.docType) {
      resolved = presentTypes.has(norm.docType) || filenamesLower.some((n) => n.includes(norm.docType!));
    } else if (norm.kind === 'tcs_code') {
      resolved = entityIdsUpper.has(norm.token);
    } else {
      const compact = norm.token.toLowerCase().replace(/[^a-z0-9]/g, '');
      resolved =
        filenamesLower.some((fn) => fn.replace(/[^a-z0-9]/g, '').includes(compact)) ||
        ctx.entities.some(
          (e) => e.identifier && e.identifier.toLowerCase().replace(/[^a-z0-9]/g, '') === compact
        );
    }

    if (resolved) {
      resolvedCountRef.resolved += 1;
    } else {
      resolvedCountRef.unresolved += 1;
      findings.push({
        title: `Unresolved Cross-Reference: "${pf.raw_text}" in ${pf.document_filename}`,
        description: `Document "${pf.document_filename}" references "${pf.target_text}", but no matching uploaded document, annexure, drawing, or TCS entity was found in the project inventory.`,
        severity_override: 'major',
        chainage_start_m: null,
        chainage_end_m: null,
        compared_values: {
          source_a: {
            document: pf.document_filename,
            pointer: pf.raw_text,
            normalized_target: norm.token,
          },
          source_b: {
            expected_target: norm.docType || norm.token,
            status: 'not_found_in_inventory',
          },
        },
        evidence_location_ids: [pf.source_location_id],
        entity_ids: [],
        min_confidence: pf.confidence,
        suggested_action: `Upload the referenced document/section (${norm.token}) or confirm whether the cross-reference identifier in "${pf.document_filename}" is misnumbered.`,
      });
    }
  }

  return {
    rule_id: rule.id,
    outcome: findings.length > 0 ? 'potential_discrepancy' : 'consistent',
    details: {
      pointers_checked: pointerFacts.length,
      resolved: resolvedCountRef.resolved,
      unresolved: resolvedCountRef.unresolved,
    },
    evidence_location_ids: Array.from(new Set(evLocs)),
    findings,
  };
}
