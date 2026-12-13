import Decimal from 'decimal.js';
import type { RuleDefinition } from '../loader.ts';
import { normalizeDescriptionForMatch } from '../../normalisation/identifiers.ts';
import type { ValidationContext, ValidatorFindingCandidate, ValidatorOutput } from './types.ts';

function getFact(entity: ValidationContext['entities'][number], param: string) {
  return entity.facts.find((f) => f.parameter === param);
}

function tokenSimilarity(a: string, b: string): number {
  const tokA = new Set(normalizeDescriptionForMatch(a).split(' ').filter(Boolean));
  const tokB = new Set(normalizeDescriptionForMatch(b).split(' ').filter(Boolean));
  if (tokA.size === 0 || tokB.size === 0) return 0;
  let inter = 0;
  for (const t of tokA) if (tokB.has(t)) inter += 1;
  return (2 * inter) / (tokA.size + tokB.size);
}

export function validateRC01(ctx: ValidationContext, rule: RuleDefinition): ValidatorOutput {
  const tolInr = Number(rule.tolerance?.currency_inr ?? 1.0);
  const relPct = Number(rule.tolerance?.relative_pct ?? 0.001);

  const boqEntities = ctx.entities.filter((e) => e.kind === 'boq_item');
  const abstractItems = boqEntities.filter((e) => getFact(e, 'abstract_amount'));
  const measurementItems = boqEntities.filter((e) => getFact(e, 'measurement_sum'));

  if (abstractItems.length === 0 || measurementItems.length === 0) {
    return {
      rule_id: rule.id,
      outcome: 'insufficient_evidence',
      details: {
        reason: 'Both Abstract and Measurement workbook structures with mapped amounts are required.',
        abstract_items: abstractItems.length,
        measurement_items: measurementItems.length,
      },
      evidence_location_ids: [],
      findings: [],
    };
  }

  const measByCode = new Map<string, ValidationContext['entities']>();
  for (const m of measurementItems) {
    const code = m.identifier;
    if (!code) continue;
    const arr = measByCode.get(code) || [];
    arr.push(m);
    measByCode.set(code, arr);
  }

  const findings: ValidatorFindingCandidate[] = [];
  const checkedLocs: string[] = [];
  let pairedCount = 0;

  for (const abs of abstractItems) {
    if (!abs.identifier) continue;
    const matches = measByCode.get(abs.identifier);
    if (!matches || matches.length === 0) continue;

    pairedCount += 1;
    const absAmtFact = getFact(abs, 'abstract_amount')!;
    const absAmt = new Decimal(absAmtFact.value_decimal!);
    const measSum = matches.reduce(
      (acc, m) => acc.plus(getFact(m, 'measurement_sum')!.value_decimal!),
      new Decimal(0)
    );
    const measLocs = matches.map((m) => getFact(m, 'measurement_sum')!.source_location_id);
    checkedLocs.push(absAmtFact.source_location_id, ...measLocs);

    const diff = absAmt.minus(measSum).abs();
    const allowed = Decimal.max(tolInr, absAmt.abs().mul(relPct));

    if (diff.gt(allowed)) {
      const desc = getFact(abs, 'boq_description')?.value_text || abs.identifier;
      const minConf = Math.min(
        absAmtFact.confidence,
        ...matches.map((m) => getFact(m, 'measurement_sum')!.confidence)
      );
      findings.push({
        title: `BOQ item ${abs.identifier} Abstract total (₹${absAmt.toFixed(2)}) differs from Measurement sum (₹${measSum.toFixed(2)})`,
        description: `For item ${abs.identifier} (${desc}), the Abstract amount (${absAmtFact.sheet_name}!${absAmtFact.cell_address}) differs from the Measurement sheet sum by ₹${diff.toFixed(2)}.`,
        chainage_start_m: null,
        chainage_end_m: null,
        compared_values: {
          source_a: {
            sheet: absAmtFact.sheet_name,
            cell: absAmtFact.cell_address,
            item_code: abs.identifier,
            abstract_amount_inr: absAmt.toNumber(),
          },
          source_b: {
            sheet: getFact(matches[0], 'measurement_sum')!.sheet_name,
            cells: matches.map((m) => getFact(m, 'measurement_sum')!.cell_address),
            measurement_sum_inr: measSum.toNumber(),
          },
          delta: { difference_inr: diff.toNumber() },
        },
        evidence_location_ids: [absAmtFact.source_location_id, ...measLocs],
        entity_ids: [abs.id, ...matches.map((m) => m.id)],
        min_confidence: minConf,
        direct_cost_delta_inr: diff.toFixed(2),
        suggested_action:
          'Verify the Abstract quantity/amount transfer against the supporting Measurement sheet entries.',
      });
    }
  }

  if (pairedCount === 0) {
    return {
      rule_id: rule.id,
      outcome: 'manual_verification_required',
      details: { reason: 'Abstract and Measurement sheets were detected, but item codes could not be reliably paired.' },
      evidence_location_ids: [],
      findings: [],
    };
  }

  if (findings.length > 0) {
    return {
      rule_id: rule.id,
      outcome: 'potential_discrepancy',
      details: { paired_items: pairedCount, discrepancies: findings.length },
      evidence_location_ids: findings.flatMap((f) => f.evidence_location_ids),
      findings,
    };
  }

  return {
    rule_id: rule.id,
    outcome: 'consistent',
    details: { paired_items: pairedCount },
    evidence_location_ids: checkedLocs.slice(0, 6),
    findings: [],
  };
}

export function validateRC02(ctx: ValidationContext, rule: RuleDefinition): ValidatorOutput {
  const tolInr = Number(rule.tolerance?.currency_inr ?? 1.0);
  const boqEntities = ctx.entities.filter((e) => e.kind === 'boq_item');
  const recapComponents = ctx.unattachedFacts.filter((f) => f.parameter === 'recap_component');
  const recapTotals = ctx.unattachedFacts.filter((f) => f.parameter === 'recap_total');
  const pdfCostFacts = ctx.unattachedFacts.filter(
    (f) =>
      f.parameter === 'pdf_cost_item' ||
      f.parameter === 'pdf_cost_subtotal' ||
      f.parameter === 'pdf_cost_addon'
  );

  if (boqEntities.length === 0 && recapTotals.length === 0 && pdfCostFacts.length === 0) {
    return {
      rule_id: rule.id,
      outcome: 'insufficient_evidence',
      details: { reason: 'No workbook BOQ, Recap rows, or PDF cost summary tables were extracted.' },
      evidence_location_ids: [],
      findings: [],
    };
  }

  const findings: ValidatorFindingCandidate[] = [];
  const checkedLocs: string[] = [];
  let checks = 0;

  for (const ent of boqEntities) {
    const qty = getFact(ent, 'abstract_qty') || getFact(ent, 'boq_quantity') || getFact(ent, 'measurement_qty');
    const rate = getFact(ent, 'boq_rate');
    const amt = getFact(ent, 'abstract_amount') || getFact(ent, 'boq_amount') || getFact(ent, 'measurement_sum');

    if (qty?.value_decimal && rate?.value_decimal && amt?.value_decimal) {
      checks += 1;
      checkedLocs.push(amt.source_location_id);

      const expected = new Decimal(qty.value_decimal).mul(rate.value_decimal);
      const stated = new Decimal(amt.value_decimal);
      const diff = expected.minus(stated).abs();

      if (diff.gt(tolInr)) {
        const desc = getFact(ent, 'boq_description')?.value_text || ent.identifier || 'BOQ row';
        findings.push({
          title: `BOQ item ${ent.identifier || ''} quantity × rate (₹${expected.toFixed(2)}) differs from amount (₹${stated.toFixed(2)})`,
          description: `In ${amt.sheet_name}!${amt.cell_address} (${desc}), ${qty.value_decimal} × ${rate.value_decimal} equals ₹${expected.toFixed(2)}, whereas the stated amount is ₹${stated.toFixed(2)}.`,
          chainage_start_m: null,
          chainage_end_m: null,
          compared_values: {
            source_a: {
              sheet: qty.sheet_name,
              qty_cell: qty.cell_address,
              rate_cell: rate.cell_address,
              quantity: Number(qty.value_decimal),
              rate_inr: Number(rate.value_decimal),
              computed_amount_inr: Number(expected.toFixed(2)),
            },
            source_b: {
              sheet: amt.sheet_name,
              amount_cell: amt.cell_address,
              stated_amount_inr: stated.toNumber(),
            },
            delta: { difference_inr: Number(diff.toFixed(2)) },
          },
          evidence_location_ids: [amt.source_location_id, qty.source_location_id, rate.source_location_id],
          entity_ids: [ent.id],
          min_confidence: Math.min(qty.confidence, rate.confidence, amt.confidence),
          direct_cost_delta_inr: diff.toFixed(2),
          suggested_action: 'Verify the cell formula and rounded rate/quantity values in the cost workbook.',
        });
      }
    }
  }

  // Recap component summation check
  if (recapComponents.length > 0 && recapTotals.length > 0) {
    checks += 1;
    const totalFact = recapTotals[recapTotals.length - 1];
    const compSum = recapComponents.reduce(
      (acc, f) => acc.plus(f.value_decimal || '0'),
      new Decimal(0)
    );
    const statedTotal = new Decimal(totalFact.value_decimal || '0');
    const diff = compSum.minus(statedTotal).abs();
    checkedLocs.push(totalFact.source_location_id);

    if (diff.gt(tolInr)) {
      findings.push({
        title: `Recap sheet component sum (₹${compSum.toFixed(2)}) differs from stated Recap total (₹${statedTotal.toFixed(2)})`,
        description: `The sum of ${recapComponents.length} Recap cost components (₹${compSum.toFixed(2)}) differs from the stated Recap total (₹${statedTotal.toFixed(2)}) by ₹${diff.toFixed(2)}.`,
        chainage_start_m: null,
        chainage_end_m: null,
        compared_values: {
          source_a: { component_count: recapComponents.length, computed_sum_inr: compSum.toNumber() },
          source_b: { stated_recap_total_inr: statedTotal.toNumber(), raw_text: totalFact.raw_text },
          delta: { difference_inr: Number(diff.toFixed(2)) },
        },
        evidence_location_ids: [totalFact.source_location_id, ...recapComponents.slice(0, 2).map((c) => c.source_location_id)],
        entity_ids: [],
        min_confidence: Math.min(totalFact.confidence, ...recapComponents.map((c) => c.confidence)),
        direct_cost_delta_inr: diff.toFixed(2),
        suggested_action: 'Verify Recap sheet summation formulas and percentage add-ons (contingencies/GST/centages).',
      });
    }
  }

  // Embedded PDF Cost Summary tables (Bill items -> Civil Cost -> GST -> Centages -> Capital Cost)
  if (pdfCostFacts.length > 0) {
    const byCostTable = new Map<string, typeof pdfCostFacts>();
    for (const f of pdfCostFacts) {
      const tid = String(f.normalisation_metadata?.table_id || 'default');
      const key = `${f.document_id}::${tid}`;
      const arr = byCostTable.get(key) || [];
      arr.push(f);
      byCostTable.set(key, arr);
    }

    const seenPdfCostSig = new Map<string, ValidatorFindingCandidate>();
    const unitMultiplier = (u: string | null) => (u === 'Lakhs' ? 100_000 : 10_000_000);

    const recordPdfCostMismatch = (
      sig: string,
      title: string,
      description: string,
      computed: Decimal,
      stated: Decimal,
      unit: string,
      evidenceLocs: string[],
      minConf: number,
      meta: { source_a: Record<string, unknown>; source_b: Record<string, unknown> }
    ) => {
      const diffUnit = computed.minus(stated).abs();
      const diffInr = diffUnit.mul(unitMultiplier(unit));
      const existing = seenPdfCostSig.get(sig);
      if (existing) {
        for (const loc of evidenceLocs) {
          if (!existing.evidence_location_ids.includes(loc)) existing.evidence_location_ids.push(loc);
        }
        return;
      }
      const severity = diffInr.gt(10_000_000) ? 'critical' : diffInr.gt(500_000) ? 'major' : 'minor';
      const cand: ValidatorFindingCandidate = {
        title,
        description,
        severity_override: severity,
        chainage_start_m: ctx.project.start_chainage_m,
        chainage_end_m: ctx.project.end_chainage_m,
        compared_values: {
          ...meta,
          delta: {
            [`difference_${unit.toLowerCase()}`]: Number(computed.minus(stated).toFixed(2)),
            difference_inr: Number(diffInr.toFixed(2)),
          },
        },
        evidence_location_ids: evidenceLocs,
        entity_ids: [],
        min_confidence: minConf,
        direct_cost_delta_inr: diffInr.toFixed(2),
        suggested_action:
          'Verify whether bill item rounding or unstated decimal precision accounts for the difference against the summary subtotal.',
      };
      seenPdfCostSig.set(sig, cand);
      findings.push(cand);
    };

    for (const [, tableFacts] of byCostTable) {
      const docName = ctx.documents.find((d) => d.id === tableFacts[0].document_id)?.filename || 'DPR PDF';
      const billItems = tableFacts.filter((f) => f.parameter === 'pdf_cost_item' && f.value_decimal);
      const subtotals = tableFacts.filter((f) => f.parameter === 'pdf_cost_subtotal' && f.value_decimal);
      const addons = tableFacts.filter((f) => f.parameter === 'pdf_cost_addon' && f.value_decimal);
      const tableUnit = subtotals[0]?.unit || billItems[0]?.unit || 'Cr';
      const tolUnit = new Decimal('0.005');

      const civilSub = subtotals.find((s) => s.normalisation_metadata?.cost_stage === 'civil_cost');
      if (billItems.length >= 2 && civilSub) {
        checks += 1;
        checkedLocs.push(civilSub.source_location_id);
        // Deduplicate by bill_code within same table just in case
        const uniqueBills = new Map<string, (typeof billItems)[number]>();
        for (const b of billItems) {
          const code = String(b.normalisation_metadata?.bill_code || b.value_text || b.id);
          if (!uniqueBills.has(code)) uniqueBills.set(code, b);
        }
        const billsList = Array.from(uniqueBills.values());
        const billSum = billsList.reduce((acc, b) => acc.plus(b.value_decimal!), new Decimal(0));
        const statedCivil = new Decimal(civilSub.value_decimal!);
        const diff = billSum.minus(statedCivil).abs();
        if (diff.gt(tolUnit)) {
          recordPdfCostMismatch(
            `civil:${billSum.toFixed(2)}:${statedCivil.toFixed(2)}`,
            `Cost summary Bill items sum (${billSum.toFixed(2)} ${tableUnit}) differs from stated Civil Cost (${statedCivil.toFixed(2)} ${tableUnit})`,
            `In ${docName}, summing ${billsList.length} Bill rows yields ${billSum.toFixed(2)} ${tableUnit}, whereas the stated "${civilSub.raw_text}" is ${statedCivil.toFixed(2)} ${tableUnit} (variance of ${diff.toFixed(2)} ${tableUnit}).`,
            billSum,
            statedCivil,
            tableUnit,
            [civilSub.source_location_id, ...billsList.slice(0, 4).map((b) => b.source_location_id)],
            Math.min(civilSub.confidence, ...billsList.map((b) => b.confidence)),
            {
              source_a: {
                document: docName,
                bill_count: billsList.length,
                computed_bill_sum: billSum.toNumber(),
                unit: tableUnit,
              },
              source_b: {
                document: docName,
                stated_civil_cost: statedCivil.toNumber(),
                raw_text: civilSub.raw_text,
                unit: tableUnit,
              },
            }
          );
        }
      }

      const gstSub = subtotals.find((s) => s.normalisation_metadata?.cost_stage === 'gst_subtotal');
      const gstAddon = addons.find((a) => /gst/i.test(a.raw_text));
      if (civilSub && gstAddon && gstSub) {
        checks += 1;
        checkedLocs.push(gstSub.source_location_id);
        const computedGstSub = new Decimal(civilSub.value_decimal!).plus(gstAddon.value_decimal!);
        const statedGstSub = new Decimal(gstSub.value_decimal!);
        if (computedGstSub.minus(statedGstSub).abs().gt(tolUnit)) {
          recordPdfCostMismatch(
            `gst:${computedGstSub.toFixed(2)}:${statedGstSub.toFixed(2)}`,
            `Civil Cost + GST (${computedGstSub.toFixed(2)} ${tableUnit}) differs from stated GST Subtotal (${statedGstSub.toFixed(2)} ${tableUnit})`,
            `In ${docName}, Civil Cost (${civilSub.value_decimal}) + GST (${gstAddon.value_decimal}) = ${computedGstSub.toFixed(2)} ${tableUnit}, while "${gstSub.raw_text}" states ${statedGstSub.toFixed(2)} ${tableUnit}.`,
            computedGstSub,
            statedGstSub,
            tableUnit,
            [civilSub.source_location_id, gstAddon.source_location_id, gstSub.source_location_id],
            Math.min(civilSub.confidence, gstAddon.confidence, gstSub.confidence),
            {
              source_a: { document: docName, computed_civil_plus_gst: computedGstSub.toNumber(), unit: tableUnit },
              source_b: { document: docName, stated_gst_subtotal: statedGstSub.toNumber(), raw_text: gstSub.raw_text, unit: tableUnit },
            }
          );
        }
      }

      const centSub = subtotals.find((s) => s.normalisation_metadata?.cost_stage === 'centages_total');
      const nonGstCentages = addons.filter(
        (a) => a.normalisation_metadata?.cost_stage === 'centages_or_gst_addon' && !/gst/i.test(a.raw_text)
      );
      if (gstSub && centSub && nonGstCentages.length >= 2) {
        checks += 1;
        checkedLocs.push(centSub.source_location_id);
        const computedCent = nonGstCentages.reduce(
          (acc, a) => acc.plus(a.value_decimal!),
          new Decimal(gstSub.value_decimal!)
        );
        const statedCent = new Decimal(centSub.value_decimal!);
        if (computedCent.minus(statedCent).abs().gt(tolUnit)) {
          recordPdfCostMismatch(
            `cent:${computedCent.toFixed(2)}:${statedCent.toFixed(2)}`,
            `GST Subtotal + Centages (${computedCent.toFixed(2)} ${tableUnit}) differs from stated Total with Centages (${statedCent.toFixed(2)} ${tableUnit})`,
            `In ${docName}, adding ${nonGstCentages.length} centage items to ${gstSub.value_decimal} yields ${computedCent.toFixed(2)} ${tableUnit}, vs stated ${statedCent.toFixed(2)} ${tableUnit}.`,
            computedCent,
            statedCent,
            tableUnit,
            [centSub.source_location_id, gstSub.source_location_id, ...nonGstCentages.slice(0, 3).map((a) => a.source_location_id)],
            Math.min(centSub.confidence, gstSub.confidence),
            {
              source_a: { document: docName, computed_with_centages: computedCent.toNumber(), unit: tableUnit },
              source_b: { document: docName, stated_centages_total: statedCent.toNumber(), raw_text: centSub.raw_text, unit: tableUnit },
            }
          );
        }
      }

      const capSub = subtotals.find((s) => s.normalisation_metadata?.cost_stage === 'capital_cost');
      const postAddons = addons.filter((a) => a.normalisation_metadata?.cost_stage === 'post_centages_addon');
      if (centSub && capSub && postAddons.length >= 1) {
        checks += 1;
        checkedLocs.push(capSub.source_location_id);
        const computedCap = postAddons.reduce(
          (acc, a) => acc.plus(a.value_decimal!),
          new Decimal(centSub.value_decimal!)
        );
        const statedCap = new Decimal(capSub.value_decimal!);
        if (computedCap.minus(statedCap).abs().gt(tolUnit)) {
          recordPdfCostMismatch(
            `cap:${computedCap.toFixed(2)}:${statedCap.toFixed(2)}`,
            `Centages Total + LA/Utility add-ons (${computedCap.toFixed(2)} ${tableUnit}) differs from stated Capital Cost (${statedCap.toFixed(2)} ${tableUnit})`,
            `In ${docName}, Total including Centages (${centSub.value_decimal}) plus ${postAddons.length} post-centages items equals ${computedCap.toFixed(2)} ${tableUnit}, whereas "${capSub.raw_text}" states ${statedCap.toFixed(2)} ${tableUnit}.`,
            computedCap,
            statedCap,
            tableUnit,
            [capSub.source_location_id, centSub.source_location_id, ...postAddons.map((a) => a.source_location_id)],
            Math.min(capSub.confidence, centSub.confidence),
            {
              source_a: { document: docName, computed_capital_cost: computedCap.toNumber(), unit: tableUnit },
              source_b: { document: docName, stated_capital_cost: statedCap.toNumber(), raw_text: capSub.raw_text, unit: tableUnit },
            }
          );
        }
      }
    }
  }

  if (checks === 0) {
    return {
      rule_id: rule.id,
      outcome: 'insufficient_evidence',
      details: { reason: 'No complete quantity × rate × amount rows, Recap totals, or PDF cost summary subtotals were extracted.' },
      evidence_location_ids: [],
      findings: [],
    };
  }

  if (findings.length > 0) {
    return {
      rule_id: rule.id,
      outcome: 'potential_discrepancy',
      details: { checks_performed: checks, discrepancies: findings.length },
      evidence_location_ids: findings.flatMap((f) => f.evidence_location_ids),
      findings,
    };
  }

  return {
    rule_id: rule.id,
    outcome: 'consistent',
    details: { checks_performed: checks },
    evidence_location_ids: checkedLocs.slice(0, 6),
    findings: [],
  };
}

export function validateRC03(ctx: ValidationContext, rule: RuleDefinition): ValidatorOutput {
  const simThresh = Number(rule.tolerance?.similarity_threshold ?? 0.92);
  const boqEntities = ctx.entities.filter((e) => e.kind === 'boq_item');

  if (boqEntities.length < 2) {
    return {
      rule_id: rule.id,
      outcome: 'insufficient_evidence',
      details: { reason: 'At least two BOQ rows are required to check for duplicates.' },
      evidence_location_ids: [],
      findings: [],
    };
  }

  // Group by sheet_name so we only flag duplicates within the same sheet
  const bySheet = new Map<string, ValidationContext['entities']>();
  for (const ent of boqEntities) {
    const sheet = ent.facts[0]?.sheet_name || 'default';
    const arr = bySheet.get(sheet) || [];
    arr.push(ent);
    bySheet.set(sheet, arr);
  }

  const findings: ValidatorFindingCandidate[] = [];
  for (const [sheetName, items] of bySheet) {
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i];
        const b = items[j];
        const descA = getFact(a, 'boq_description');
        const descB = getFact(b, 'boq_description');
        if (!descA?.value_text || !descB?.value_text) continue;

        const sameCode = Boolean(a.identifier && b.identifier && a.identifier === b.identifier);
        const descSim = tokenSimilarity(descA.value_text, descB.value_text);

        if (sameCode || descSim >= simThresh) {
          const amtA = getFact(a, 'abstract_amount') || getFact(a, 'boq_amount');
          const amtB = getFact(b, 'abstract_amount') || getFact(b, 'boq_amount');
          const dupCost = amtB?.value_decimal || amtA?.value_decimal || null;
          findings.push({
            title: `Potential duplicate BOQ line item in sheet "${sheetName}" (${a.identifier || 'unlabelled'} / ${b.identifier || 'unlabelled'})`,
            description: `Two BOQ entries in "${sheetName}" share ${sameCode ? 'the same item code' : `a ${(descSim * 100).toFixed(0)}% description match`}; officer verification is required to rule out double counting.`,
            chainage_start_m: null,
            chainage_end_m: null,
            compared_values: {
              source_a: {
                sheet: sheetName,
                cell: descA.cell_address,
                item_code: a.identifier,
                description: descA.value_text,
                amount_inr: amtA?.value_decimal ? Number(amtA.value_decimal) : null,
              },
              source_b: {
                sheet: sheetName,
                cell: descB.cell_address,
                item_code: b.identifier,
                description: descB.value_text,
                amount_inr: amtB?.value_decimal ? Number(amtB.value_decimal) : null,
              },
              delta: { similarity: Number(descSim.toFixed(3)), identical_code: sameCode },
            },
            evidence_location_ids: [descA.source_location_id, descB.source_location_id],
            entity_ids: [a.id, b.id],
            min_confidence: Math.min(descA.confidence, descB.confidence),
            direct_cost_delta_inr: dupCost,
            suggested_action:
              'Confirm whether both entries represent distinct physical locations/phases or a duplicated BOQ line item.',
          });
        }
      }
    }
  }

  if (findings.length > 0) {
    return {
      rule_id: rule.id,
      outcome: 'potential_discrepancy',
      details: { checked_items: boqEntities.length, duplicate_pairs: findings.length },
      evidence_location_ids: findings.flatMap((f) => f.evidence_location_ids),
      findings,
    };
  }

  return {
    rule_id: rule.id,
    outcome: 'consistent',
    details: { checked_items: boqEntities.length },
    evidence_location_ids: boqEntities.slice(0, 4).map((b) => b.facts[0]?.source_location_id).filter(Boolean) as string[],
    findings: [],
  };
}
