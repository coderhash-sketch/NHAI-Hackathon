import Decimal from 'decimal.js';
import type { ValidationContext, ValidatorFindingCandidate } from '../rules/validators/types.ts';

export interface CostAtRiskRecord {
  finding_id: string | null;
  boq_item_id: string | null;
  workbook_name: string | null;
  sheet_name: string | null;
  cell_references: string[];
  quantity: string | null;
  rate: string | null;
  unit: string | null;
  formula: string | null;
  low: string | null;
  high: string | null;
  mapping_confidence: number | null;
  calculation_status: 'calculated' | 'not_calculated';
  not_calculated_reason: string | null;
  cost_method: string | null;
}

export interface CostAtRiskEstimate {
  cost_low: string | null;
  cost_high: string | null;
  cost_method: string | null;
  record: CostAtRiskRecord;
}

export function computeIndicativeCostAtRisk(
  ctx: ValidationContext,
  candidate: ValidatorFindingCandidate
): CostAtRiskEstimate {
  // Case 1: Direct workbook amount discrepancy (R-C01, R-C02, R-C03)
  if (candidate.direct_cost_delta_inr) {
    const delta = new Decimal(candidate.direct_cost_delta_inr).abs();
    if (delta.gt(0)) {
      const low = delta.mul('0.95').toDecimalPlaces(2);
      const high = delta.mul('1.05').toDecimalPlaces(2);
      const boqEnt = ctx.entities.find(
        (e) => candidate.entity_ids.includes(e.id) && e.kind === 'boq_item'
      );
      const qtyFact = boqEnt?.facts.find(
        (f) => f.parameter === 'abstract_qty' || f.parameter === 'boq_quantity'
      );
      const rateFact = boqEnt?.facts.find((f) => f.parameter === 'boq_rate');
      const amtFact = boqEnt?.facts.find(
        (f) => f.parameter === 'abstract_amount' || f.parameter === 'boq_amount'
      );
      const cellRefs = [qtyFact?.cell_address, rateFact?.cell_address, amtFact?.cell_address].filter(
        (x): x is string => Boolean(x)
      );
      const formulaParts: string[] = [];
      if (qtyFact?.value_decimal && rateFact?.value_decimal) {
        formulaParts.push(`|${qtyFact.value_decimal} × ${rateFact.value_decimal} - stated|`);
      }
      formulaParts.push(`INR ${delta.toFixed(2)} × [0.95, 1.05]`);
      const method = `Derived directly from linked workbook amount variance of INR ${delta.toFixed(2)} (±5% indicative sensitivity band).`;

      return {
        cost_low: low.toFixed(2),
        cost_high: high.toFixed(2),
        cost_method: method,
        record: {
          finding_id: null,
          boq_item_id: boqEnt?.identifier ?? null,
          workbook_name: boqEnt?.document_filename ?? null,
          sheet_name: amtFact?.sheet_name ?? qtyFact?.sheet_name ?? null,
          cell_references: cellRefs,
          quantity: qtyFact?.value_decimal ?? null,
          rate: rateFact?.value_decimal ?? null,
          unit: qtyFact?.unit ?? null,
          formula: formulaParts.join(' -> '),
          low: low.toFixed(2),
          high: high.toFixed(2),
          mapping_confidence: boqEnt?.match_confidence ?? candidate.min_confidence,
          calculation_status: 'calculated',
          not_calculated_reason: null,
          cost_method: method,
        },
      };
    }
  }

  // Case 2: Length discrepancy linked via EntityLink ('measured_by') to a BOQ item with valid amount
  if (candidate.length_delta_m && candidate.length_delta_m > 0 && candidate.entity_ids.length > 0) {
    const linkedBoqEdges = ctx.entityLinks.filter(
      (l) =>
        l.relation === 'measured_by' &&
        (candidate.entity_ids.includes(l.source_entity_id) ||
          candidate.entity_ids.includes(l.target_entity_id))
    );

    for (const edge of linkedBoqEdges) {
      const boqId = candidate.entity_ids.includes(edge.source_entity_id)
        ? edge.target_entity_id
        : edge.source_entity_id;
      const roadId = candidate.entity_ids.includes(edge.source_entity_id)
        ? edge.source_entity_id
        : edge.target_entity_id;

      const boqEnt = ctx.entities.find((e) => e.id === boqId && e.kind === 'boq_item');
      const roadEnt = ctx.entities.find((e) => e.id === roadId);
      if (!boqEnt || !roadEnt) continue;

      const amtFact =
        boqEnt.facts.find((f) => f.parameter === 'abstract_amount') ||
        boqEnt.facts.find((f) => f.parameter === 'boq_amount');
      const qtyFact =
        boqEnt.facts.find((f) => f.parameter === 'abstract_qty') ||
        boqEnt.facts.find((f) => f.parameter === 'boq_quantity');
      const rateFact = boqEnt.facts.find((f) => f.parameter === 'boq_rate');
      const lenFact = roadEnt.facts.find((f) => f.parameter === 'stated_length');

      const roadLenM =
        lenFact?.value_decimal
          ? new Decimal(lenFact.value_decimal)
          : roadEnt.start_chainage_m !== null && roadEnt.end_chainage_m !== null
            ? new Decimal(roadEnt.end_chainage_m - roadEnt.start_chainage_m)
            : null;

      if (!amtFact?.value_decimal || !roadLenM || roadLenM.lte(0)) continue;

      const boqAmt = new Decimal(amtFact.value_decimal);
      const perMetreRate = boqAmt.div(roadLenM);
      const baseExposure = perMetreRate.mul(candidate.length_delta_m);
      const low = baseExposure.mul('0.90').toDecimalPlaces(2);
      const high = baseExposure.mul('1.10').toDecimalPlaces(2);

      const cellRefs = [qtyFact?.cell_address, rateFact?.cell_address, amtFact.cell_address].filter(
        (x): x is string => Boolean(x)
      );
      const formula = `(INR ${boqAmt.toFixed(2)} / ${roadLenM.toFixed(0)} m) × ${candidate.length_delta_m} m × [0.90, 1.10]`;
      const method = `Linked BOQ item ${boqEnt.identifier || 'unlabelled'} (${amtFact.sheet_name}!${amtFact.cell_address}, INR ${boqAmt.toFixed(2)} across ${roadLenM.toFixed(0)} m -> INR ${perMetreRate.toFixed(2)}/m) × ${candidate.length_delta_m} m length delta (±10% indicative band).`;

      return {
        cost_low: low.toFixed(2),
        cost_high: high.toFixed(2),
        cost_method: method,
        record: {
          finding_id: null,
          boq_item_id: boqEnt.identifier ?? null,
          workbook_name: boqEnt.document_filename ?? null,
          sheet_name: amtFact.sheet_name ?? null,
          cell_references: cellRefs,
          quantity: qtyFact?.value_decimal ?? null,
          rate: rateFact?.value_decimal ?? perMetreRate.toFixed(2),
          unit: qtyFact?.unit ?? 'm',
          formula,
          low: low.toFixed(2),
          high: high.toFixed(2),
          mapping_confidence: edge.match_confidence,
          calculation_status: 'calculated',
          not_calculated_reason: null,
          cost_method: method,
        },
      };
    }
  }

  // Strictly omit cost estimate when workbook mapping is unsupported
  return {
    cost_low: null,
    cost_high: null,
    cost_method: null,
    record: {
      finding_id: null,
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
    },
  };
}

export function computeProjectCostSummary(
  findings: Array<{ cost_low: number | null; cost_high: number | null }>
) {
  let totalLow = new Decimal(0);
  let totalHigh = new Decimal(0);
  let calculatedCount = 0;
  let notCalculatedCount = 0;

  for (const f of findings) {
    if (f.cost_low !== null && f.cost_high !== null) {
      totalLow = totalLow.plus(f.cost_low);
      totalHigh = totalHigh.plus(f.cost_high);
      calculatedCount += 1;
    } else {
      notCalculatedCount += 1;
    }
  }

  return {
    total_low_inr: calculatedCount > 0 ? totalLow.toDecimalPlaces(2).toNumber() : null,
    total_high_inr: calculatedCount > 0 ? totalHigh.toDecimalPlaces(2).toNumber() : null,
    calculated_count: calculatedCount,
    not_calculated_count: notCalculatedCount,
  };
}
