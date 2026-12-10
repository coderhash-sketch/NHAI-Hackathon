import Decimal from 'decimal.js';
import type { ValidationContext, ValidatorFindingCandidate } from '../rules/validators/types.ts';

export interface CostAtRiskEstimate {
  cost_low: string | null;
  cost_high: string | null;
  cost_method: string | null;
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
      return {
        cost_low: low.toFixed(2),
        cost_high: high.toFixed(2),
        cost_method: `Derived directly from linked workbook amount variance of INR ${delta.toFixed(2)} (±5% indicative sensitivity band).`,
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

      return {
        cost_low: low.toFixed(2),
        cost_high: high.toFixed(2),
        cost_method: `Linked BOQ item ${boqEnt.identifier || 'unlabelled'} (${amtFact.sheet_name}!${amtFact.cell_address}, INR ${boqAmt.toFixed(2)} across ${roadLenM.toFixed(0)} m -> INR ${perMetreRate.toFixed(2)}/m) × ${candidate.length_delta_m} m length delta (±10% indicative band).`,
      };
    }
  }

  // Strictly omit cost estimate when workbook mapping is unsupported
  return {
    cost_low: null,
    cost_high: null,
    cost_method: null,
  };
}
