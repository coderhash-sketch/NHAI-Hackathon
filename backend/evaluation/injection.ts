import type { RuleDefinition } from '../rules/loader.ts';
import type { ValidationContext } from '../rules/validators/types.ts';
import { executeRuleEngine } from '../rules/engine.ts';

export type MutationType =
  | 'transposed_digits'
  | 'off_by_one_chainage'
  | 'changed_unit'
  | 'deleted_or_duplicated_row'
  | 'tampered_total'
  | 'swapped_tcs_number';

export interface InjectedTestCase {
  case_id: string;
  mutation_type: MutationType;
  target_rule_id: string;
  expect_discrepancy: boolean;
  ctx: ValidationContext;
}

function buildCleanSyntheticContext(): ValidationContext {
  return {
    project: { id: 'eval-proj', start_chainage_m: 116670, end_chainage_m: 172900 },
    documents: [
      { id: 'd-tcs', filename: 'tcs.pdf', document_type: 'tcs_schedule', has_text_layer: true, parse_status: 'parsed' },
      { id: 'd-sb', filename: 'sb.pdf', document_type: 'schedule_b', has_text_layer: true, parse_status: 'parsed' },
      { id: 'd-wb', filename: 'wb.xlsx', document_type: 'workbook', has_text_layer: null, parse_status: 'parsed' },
    ],
    entities: [
      {
        id: 'tcs-m1',
        kind: 'section',
        identifier: 'TCS-1',
        start_chainage_m: 116670,
        end_chainage_m: 145000,
        display_start_chainage: '116+670',
        display_end_chainage: '145+000',
        match_confidence: 0.96,
        resolution_status: 'resolved',
        document_id: 'd-tcs',
        document_type: 'tcs_schedule',
        document_filename: 'tcs.pdf',
        facts: [
          { id: 'f1', parameter: 'from_chainage', raw_text: '116+670', value_text: '116+670', value_decimal: '116670', value_integer: 116670, unit: 'm', confidence: 0.96, source_location_id: 'l1', sheet_name: null, cell_address: null, page_number: 1, locator_text: 'p1', normalisation_metadata: {} },
          { id: 'f2', parameter: 'to_chainage', raw_text: '145+000', value_text: '145+000', value_decimal: '145000', value_integer: 145000, unit: 'm', confidence: 0.96, source_location_id: 'l1', sheet_name: null, cell_address: null, page_number: 1, locator_text: 'p1', normalisation_metadata: {} },
          { id: 'f3', parameter: 'stated_length', raw_text: '28330 m', value_text: '28330', value_decimal: '28330', value_integer: 28330, unit: 'm', confidence: 0.96, source_location_id: 'l1', sheet_name: null, cell_address: null, page_number: 1, locator_text: 'p1', normalisation_metadata: {} },
        ],
      },
      {
        id: 'tcs-m2',
        kind: 'section',
        identifier: 'TCS-2',
        start_chainage_m: 145000,
        end_chainage_m: 172900,
        display_start_chainage: '145+000',
        display_end_chainage: '172+900',
        match_confidence: 0.96,
        resolution_status: 'resolved',
        document_id: 'd-tcs',
        document_type: 'tcs_schedule',
        document_filename: 'tcs.pdf',
        facts: [
          { id: 'f4', parameter: 'from_chainage', raw_text: '145+000', value_text: '145+000', value_decimal: '145000', value_integer: 145000, unit: 'm', confidence: 0.96, source_location_id: 'l2', sheet_name: null, cell_address: null, page_number: 1, locator_text: 'p1', normalisation_metadata: {} },
          { id: 'f5', parameter: 'to_chainage', raw_text: '172+900', value_text: '172+900', value_decimal: '172900', value_integer: 172900, unit: 'm', confidence: 0.96, source_location_id: 'l2', sheet_name: null, cell_address: null, page_number: 1, locator_text: 'p1', normalisation_metadata: {} },
          { id: 'f6', parameter: 'stated_length', raw_text: '27900 m', value_text: '27900', value_decimal: '27900', value_integer: 27900, unit: 'm', confidence: 0.96, source_location_id: 'l2', sheet_name: null, cell_address: null, page_number: 1, locator_text: 'p1', normalisation_metadata: {} },
        ],
      },
      {
        id: 'tcs-sr1',
        kind: 'service_road',
        identifier: 'TCS-8A',
        start_chainage_m: 126100,
        end_chainage_m: 127350,
        display_start_chainage: '126+100',
        display_end_chainage: '127+350',
        match_confidence: 0.96,
        resolution_status: 'resolved',
        document_id: 'd-tcs',
        document_type: 'tcs_schedule',
        document_filename: 'tcs.pdf',
        facts: [
          { id: 'f7', parameter: 'stated_length', raw_text: '1250 m', value_text: '1250', value_decimal: '1250', value_integer: 1250, unit: 'm', confidence: 0.96, source_location_id: 'l3', sheet_name: null, cell_address: null, page_number: 2, locator_text: 'p2', normalisation_metadata: {} },
        ],
      },
      {
        id: 'sb-sr1',
        kind: 'service_road',
        identifier: 'TCS-8A',
        start_chainage_m: 126100,
        end_chainage_m: 127350,
        display_start_chainage: '126+100',
        display_end_chainage: '127+350',
        match_confidence: 0.96,
        resolution_status: 'resolved',
        document_id: 'd-sb',
        document_type: 'schedule_b',
        document_filename: 'sb.pdf',
        facts: [
          { id: 'f8', parameter: 'lhs_length', raw_text: '625', value_text: '625', value_decimal: '625', value_integer: 625, unit: 'm', confidence: 0.96, source_location_id: 'l4', sheet_name: null, cell_address: null, page_number: 1, locator_text: 'p1', normalisation_metadata: {} },
          { id: 'f9', parameter: 'rhs_length', raw_text: '625', value_text: '625', value_decimal: '625', value_integer: 625, unit: 'm', confidence: 0.96, source_location_id: 'l4', sheet_name: null, cell_address: null, page_number: 1, locator_text: 'p1', normalisation_metadata: {} },
          { id: 'f10', parameter: 'stated_length', raw_text: '1250', value_text: '1250', value_decimal: '1250', value_integer: 1250, unit: 'm', confidence: 0.96, source_location_id: 'l4', sheet_name: null, cell_address: null, page_number: 1, locator_text: 'p1', normalisation_metadata: {} },
        ],
      },
      {
        id: 'tcs-sl1',
        kind: 'slip_road',
        identifier: 'TCS-13A',
        start_chainage_m: 148500,
        end_chainage_m: 149560,
        display_start_chainage: '148+500',
        display_end_chainage: '149+560',
        match_confidence: 0.96,
        resolution_status: 'resolved',
        document_id: 'd-tcs',
        document_type: 'tcs_schedule',
        document_filename: 'tcs.pdf',
        facts: [
          { id: 'f11', parameter: 'stated_length', raw_text: '1060 m', value_text: '1060', value_decimal: '1060', value_integer: 1060, unit: 'm', confidence: 0.96, source_location_id: 'l5', sheet_name: null, cell_address: null, page_number: 2, locator_text: 'p2', normalisation_metadata: {} },
        ],
      },
      {
        id: 'sb-sl1',
        kind: 'slip_road',
        identifier: 'TCS-13A',
        start_chainage_m: 148500,
        end_chainage_m: 149560,
        display_start_chainage: '148+500',
        display_end_chainage: '149+560',
        match_confidence: 0.96,
        resolution_status: 'resolved',
        document_id: 'd-sb',
        document_type: 'schedule_b',
        document_filename: 'sb.pdf',
        facts: [
          { id: 'f12', parameter: 'stated_length', raw_text: '1060 m', value_text: '1060', value_decimal: '1060', value_integer: 1060, unit: 'm', confidence: 0.96, source_location_id: 'l6', sheet_name: null, cell_address: null, page_number: 2, locator_text: 'p2', normalisation_metadata: {} },
        ],
      },
      {
        id: 'boq-abs-1',
        kind: 'boq_item',
        identifier: '1.01',
        start_chainage_m: null,
        end_chainage_m: null,
        display_start_chainage: null,
        display_end_chainage: null,
        match_confidence: 0.98,
        resolution_status: 'resolved',
        document_id: 'd-wb',
        document_type: 'workbook',
        document_filename: 'wb.xlsx',
        facts: [
          { id: 'b1', parameter: 'boq_description', raw_text: 'Sub-Base Layer', value_text: 'Sub-Base Layer', value_decimal: null, value_integer: null, unit: null, confidence: 0.98, source_location_id: 'lb1', sheet_name: 'Abstract', cell_address: 'B2', page_number: null, locator_text: 'Abstract!B2', normalisation_metadata: {} },
          { id: 'b2', parameter: 'abstract_qty', raw_text: '100', value_text: '100', value_decimal: '100', value_integer: null, unit: 'cum', confidence: 0.98, source_location_id: 'lb2', sheet_name: 'Abstract', cell_address: 'D2', page_number: null, locator_text: 'Abstract!D2', normalisation_metadata: {} },
          { id: 'b3', parameter: 'boq_rate', raw_text: '1500', value_text: '1500', value_decimal: '1500', value_integer: null, unit: 'INR', confidence: 0.98, source_location_id: 'lb3', sheet_name: 'Abstract', cell_address: 'E2', page_number: null, locator_text: 'Abstract!E2', normalisation_metadata: {} },
          { id: 'b4', parameter: 'abstract_amount', raw_text: '150000', value_text: '150000', value_decimal: '150000', value_integer: null, unit: 'INR', confidence: 0.98, source_location_id: 'lb4', sheet_name: 'Abstract', cell_address: 'F2', page_number: null, locator_text: 'Abstract!F2', normalisation_metadata: {} },
        ],
      },
      {
        id: 'boq-meas-1',
        kind: 'boq_item',
        identifier: '1.01',
        start_chainage_m: null,
        end_chainage_m: null,
        display_start_chainage: null,
        display_end_chainage: null,
        match_confidence: 0.98,
        resolution_status: 'resolved',
        document_id: 'd-wb',
        document_type: 'workbook',
        document_filename: 'wb.xlsx',
        facts: [
          { id: 'b5', parameter: 'measurement_sum', raw_text: '150000', value_text: '150000', value_decimal: '150000', value_integer: null, unit: 'INR', confidence: 0.98, source_location_id: 'lb5', sheet_name: 'Measurement', cell_address: 'F2', page_number: null, locator_text: 'Measurement!F2', normalisation_metadata: {} },
        ],
      },
    ],
    unattachedFacts: [
      { id: 'ut1', document_id: 'd-sb', document_type: 'schedule_b', parameter: 'table_total_length', raw_text: '1250 m', value_text: '1250', value_decimal: '1250', value_integer: 1250, unit: 'm', confidence: 0.95, source_location_id: 'l-tot', normalisation_metadata: { section_kind: 'service_road' } },
    ],
    entityLinks: [
      { id: 'el1', source_entity_id: 'sb-sr1', target_entity_id: 'tcs-sr1', relation: 'same_as', match_confidence: 0.96, rationale: { status: 'matched' } },
      { id: 'el2', source_entity_id: 'sb-sl1', target_entity_id: 'tcs-sl1', relation: 'same_as', match_confidence: 0.96, rationale: { status: 'matched' } },
    ],
  };
}

export function buildBlindInjectionSuite(): InjectedTestCase[] {
  const cases: InjectedTestCase[] = [];

  // Negative controls (clean baseline -> expect zero discrepancies on each target rule)
  for (const ruleId of ['R-A01', 'R-A02', 'R-A03', 'R-B01', 'R-B02', 'R-B03', 'R-C01', 'R-C02', 'R-C03']) {
    cases.push({
      case_id: `clean_${ruleId}`,
      mutation_type: 'transposed_digits',
      target_rule_id: ruleId,
      expect_discrepancy: false,
      ctx: buildCleanSyntheticContext(),
    });
  }

  // 1. Transposed digits -> R-A01
  {
    const ctx = buildCleanSyntheticContext();
    const lenFact = ctx.entities[0].facts.find((f) => f.parameter === 'stated_length')!;
    lenFact.value_decimal = '28303';
    lenFact.value_integer = 28303;
    cases.push({ case_id: 'inj_transposed_ra01', mutation_type: 'transposed_digits', target_rule_id: 'R-A01', expect_discrepancy: true, ctx });
  }

  // 2. Off-by-one / chainage gap -> R-A02
  {
    const ctx = buildCleanSyntheticContext();
    ctx.entities[1].start_chainage_m = 145025;
    ctx.entities[1].display_start_chainage = '145+025';
    cases.push({ case_id: 'inj_gap_ra02', mutation_type: 'off_by_one_chainage', target_rule_id: 'R-A02', expect_discrepancy: true, ctx });
  }

  // 3. Deleted row / coverage shortfall -> R-A03
  {
    const ctx = buildCleanSyntheticContext();
    ctx.entities.splice(1, 1);
    cases.push({ case_id: 'inj_deleted_ra03', mutation_type: 'deleted_or_duplicated_row', target_rule_id: 'R-A03', expect_discrepancy: true, ctx });
  }

  // 4. Changed unit / length mismatch -> R-B01
  {
    const ctx = buildCleanSyntheticContext();
    const f = ctx.entities.find((e) => e.id === 'sb-sr1')!.facts.find((x) => x.parameter === 'stated_length')!;
    f.value_decimal = '12500';
    f.value_integer = 12500;
    cases.push({ case_id: 'inj_unit_rb01', mutation_type: 'changed_unit', target_rule_id: 'R-B01', expect_discrepancy: true, ctx });
  }

  // 5. Swapped TCS number -> R-B02
  {
    const ctx = buildCleanSyntheticContext();
    ctx.entities.find((e) => e.id === 'sb-sl1')!.identifier = 'TCS-13';
    cases.push({ case_id: 'inj_swapped_rb02', mutation_type: 'swapped_tcs_number', target_rule_id: 'R-B02', expect_discrepancy: true, ctx });
  }

  // 6. Tampered Schedule B summary total -> R-B03
  {
    const ctx = buildCleanSyntheticContext();
    ctx.unattachedFacts[0].value_decimal = '1410';
    ctx.unattachedFacts[0].value_integer = 1410;
    cases.push({ case_id: 'inj_total_rb03', mutation_type: 'tampered_total', target_rule_id: 'R-B03', expect_discrepancy: true, ctx });
  }

  // 7. Tampered Abstract vs Measurement total -> R-C01
  {
    const ctx = buildCleanSyntheticContext();
    const mFact = ctx.entities.find((e) => e.id === 'boq-meas-1')!.facts[0];
    mFact.value_decimal = '142000';
    cases.push({ case_id: 'inj_total_rc01', mutation_type: 'tampered_total', target_rule_id: 'R-C01', expect_discrepancy: true, ctx });
  }

  // 8. Transposed BOQ amount (qty * rate != amount) -> R-C02
  {
    const ctx = buildCleanSyntheticContext();
    const aFact = ctx.entities.find((e) => e.id === 'boq-abs-1')!.facts.find((f) => f.parameter === 'abstract_amount')!;
    aFact.value_decimal = '155000';
    cases.push({ case_id: 'inj_transposed_rc02', mutation_type: 'transposed_digits', target_rule_id: 'R-C02', expect_discrepancy: true, ctx });
  }

  // 9. Duplicated BOQ item -> R-C03
  {
    const ctx = buildCleanSyntheticContext();
    const orig = ctx.entities.find((e) => e.id === 'boq-abs-1')!;
    ctx.entities.push({
      ...orig,
      id: 'boq-abs-dup',
      facts: orig.facts.map((f) => ({ ...f, id: `${f.id}-dup`, cell_address: 'B9' })),
    });
    cases.push({ case_id: 'inj_dup_rc03', mutation_type: 'deleted_or_duplicated_row', target_rule_id: 'R-C03', expect_discrepancy: true, ctx });
  }

  return cases;
}

export function evaluateBlindInjection(rules: RuleDefinition[]) {
  const suite = buildBlindInjectionSuite();
  const perRule = new Map<string, { tp: number; fp: number; tn: number; fn: number }>();

  const t0 = Date.now();
  for (const tc of suite) {
    const targetRule = rules.filter((r) => r.id === tc.target_rule_id);
    const out = executeRuleEngine(tc.ctx, targetRule)[0];
    const predictedPositive = out?.outcome === 'potential_discrepancy';

    const stats = perRule.get(tc.target_rule_id) || { tp: 0, fp: 0, tn: 0, fn: 0 };
    if (tc.expect_discrepancy && predictedPositive) stats.tp += 1;
    else if (tc.expect_discrepancy && !predictedPositive) stats.fn += 1;
    else if (!tc.expect_discrepancy && predictedPositive) stats.fp += 1;
    else stats.tn += 1;
    perRule.set(tc.target_rule_id, stats);
  }
  const runtimeMs = Date.now() - t0;

  const perRuleMetrics = Array.from(perRule.entries()).map(([rule_id, s]) => {
    const precision = s.tp + s.fp > 0 ? Number((s.tp / (s.tp + s.fp)).toFixed(4)) : null;
    const recall = s.tp + s.fn > 0 ? Number((s.tp / (s.tp + s.fn)).toFixed(4)) : null;
    return {
      rule_id,
      sample_count: s.tp + s.fp + s.tn + s.fn,
      tp: s.tp,
      fp: s.fp,
      tn: s.tn,
      fn: s.fn,
      precision,
      recall,
    };
  });

  const totals = perRuleMetrics.reduce(
    (acc, r) => ({ tp: acc.tp + r.tp, fp: acc.fp + r.fp, tn: acc.tn + r.tn, fn: acc.fn + r.fn }),
    { tp: 0, fp: 0, tn: 0, fn: 0 }
  );

  return {
    suite_size: suite.length,
    runtime_ms: runtimeMs,
    overall_precision: totals.tp + totals.fp > 0 ? Number((totals.tp / (totals.tp + totals.fp)).toFixed(4)) : null,
    overall_recall: totals.tp + totals.fn > 0 ? Number((totals.tp / (totals.tp + totals.fn)).toFixed(4)) : null,
    per_rule: perRuleMetrics,
  };
}
