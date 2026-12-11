import type { RuleDefinition } from '../rules/loader.ts';
import type { ValidationContext } from '../rules/validators/types.ts';
import { executeRuleEngine } from '../rules/engine.ts';

export type MutationType =
  | 'transposed_digits'
  | 'off_by_one_chainage'
  | 'changed_unit'
  | 'wrong_length'
  | 'deleted_or_duplicated_row'
  | 'tampered_total'
  | 'swapped_tcs_number'
  | 'wrong_boq_rate'
  | 'qty_rate_mismatch'
  | 'missing_cross_reference';

export interface InjectedTestCase {
  case_id: string;
  mutation_type: MutationType;
  target_rule_id: string;
  expect_discrepancy: boolean;
  ctx: ValidationContext;
}

export interface ConfidenceInterval {
  low: number;
  high: number;
}

export function wilsonInterval95(successes: number, trials: number): ConfidenceInterval | null {
  if (trials <= 0) return null;
  const z = 1.959963984540054;
  const p = successes / trials;
  const denom = 1 + (z * z) / trials;
  const center = p + (z * z) / (2 * trials);
  const half = z * Math.sqrt((p * (1 - p) + (z * z) / (4 * trials)) / trials);
  return {
    low: Number(Math.max(0, (center - half) / denom).toFixed(4)),
    high: Number(Math.min(1, (center + half) / denom).toFixed(4)),
  };
}

function buildCleanSyntheticContext(): ValidationContext {
  return {
    project: { id: 'eval-proj', start_chainage_m: 116670, end_chainage_m: 172900 },
    documents: [
      { id: 'd-tcs', filename: 'tcs.pdf', document_type: 'tcs_schedule', has_text_layer: true, parse_status: 'parsed' },
      { id: 'd-sb', filename: 'sb.pdf', document_type: 'schedule_b', has_text_layer: true, parse_status: 'parsed' },
      { id: 'd-wb', filename: 'wb.xlsx', document_type: 'workbook', has_text_layer: null, parse_status: 'parsed' },
      { id: 'd-sc', filename: 'schedule_c.pdf', document_type: 'schedule_c', has_text_layer: true, parse_status: 'parsed' },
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
          { id: 'f3w', parameter: 'width', raw_text: '7.0 m', value_text: '7.0', value_decimal: '7.0', value_integer: null, unit: 'm', confidence: 0.96, source_location_id: 'l1', sheet_name: null, cell_address: null, page_number: 1, locator_text: 'p1', normalisation_metadata: {} },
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
      { id: 'ut2', document_id: 'd-sb', document_type: 'schedule_b', parameter: 'cross_reference_pointer', raw_text: 'Refer Schedule-C', value_text: 'Schedule-C', value_decimal: null, value_integer: null, unit: null, confidence: 0.94, source_location_id: 'l-ref', normalisation_metadata: {} },
      { id: 'ut3', document_id: 'd-tcs', document_type: 'tcs_schedule', parameter: 'spec_width_min', raw_text: '6.5', value_text: '6.5', value_decimal: '6.5', value_integer: null, unit: 'm', confidence: 0.96, source_location_id: 'l-sw1', normalisation_metadata: { section_type: 'section' } },
      { id: 'ut4', document_id: 'd-tcs', document_type: 'tcs_schedule', parameter: 'spec_width_max', raw_text: '10.5', value_text: '10.5', value_decimal: '10.5', value_integer: null, unit: 'm', confidence: 0.96, source_location_id: 'l-sw2', normalisation_metadata: { section_type: 'section' } },
      { id: 'ut5', document_id: 'd-tcs', document_type: 'tcs_schedule', parameter: 'subgrade_cbr_pct', raw_text: 'CBR 8%', value_text: '8', value_decimal: '8', value_integer: null, unit: '%', confidence: 0.95, source_location_id: 'l-cbr', normalisation_metadata: {} },
      { id: 'ut6', document_id: 'd-tcs', document_type: 'tcs_schedule', parameter: 'spec_cbr_min', raw_text: 'CBR Min 5%', value_text: '5', value_decimal: '5', value_integer: null, unit: '%', confidence: 0.95, source_location_id: 'l-cbrs', normalisation_metadata: {} },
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
  for (const ruleId of [
    'R-A01',
    'R-A02',
    'R-A03',
    'R-B01',
    'R-B02',
    'R-B03',
    'R-B04',
    'R-C01',
    'R-C02',
    'R-C03',
    'R-D01',
    'R-D02',
    'R-E01',
  ]) {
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

  // 2. Wrong length -> R-A01
  {
    const ctx = buildCleanSyntheticContext();
    const lenFact = ctx.entities[1].facts.find((f) => f.parameter === 'stated_length')!;
    lenFact.value_decimal = '28450';
    lenFact.value_integer = 28450;
    cases.push({ case_id: 'inj_wrong_len_ra01', mutation_type: 'wrong_length', target_rule_id: 'R-A01', expect_discrepancy: true, ctx });
  }

  // 3. Off-by-one / chainage gap -> R-A02
  {
    const ctx = buildCleanSyntheticContext();
    ctx.entities[1].start_chainage_m = 145025;
    ctx.entities[1].display_start_chainage = '145+025';
    cases.push({ case_id: 'inj_gap_ra02', mutation_type: 'off_by_one_chainage', target_rule_id: 'R-A02', expect_discrepancy: true, ctx });
  }

  // 4. Deleted row / coverage shortfall -> R-A03
  {
    const ctx = buildCleanSyntheticContext();
    ctx.entities.splice(1, 1);
    cases.push({ case_id: 'inj_deleted_ra03', mutation_type: 'deleted_or_duplicated_row', target_rule_id: 'R-A03', expect_discrepancy: true, ctx });
  }

  // 5. Changed unit / length mismatch -> R-B01
  {
    const ctx = buildCleanSyntheticContext();
    const f = ctx.entities.find((e) => e.id === 'sb-sr1')!.facts.find((x) => x.parameter === 'stated_length')!;
    f.value_decimal = '12500';
    f.value_integer = 12500;
    cases.push({ case_id: 'inj_unit_rb01', mutation_type: 'changed_unit', target_rule_id: 'R-B01', expect_discrepancy: true, ctx });
  }

  // 6. Swapped TCS number -> R-B02
  {
    const ctx = buildCleanSyntheticContext();
    ctx.entities.find((e) => e.id === 'sb-sl1')!.identifier = 'TCS-13';
    cases.push({ case_id: 'inj_swapped_rb02', mutation_type: 'swapped_tcs_number', target_rule_id: 'R-B02', expect_discrepancy: true, ctx });
  }

  // 7. Tampered Schedule B summary total -> R-B03
  {
    const ctx = buildCleanSyntheticContext();
    ctx.unattachedFacts[0].value_decimal = '1410';
    ctx.unattachedFacts[0].value_integer = 1410;
    cases.push({ case_id: 'inj_total_rb03', mutation_type: 'tampered_total', target_rule_id: 'R-B03', expect_discrepancy: true, ctx });
  }

  // 8. Width outside supplied spec -> R-B04
  {
    const ctx = buildCleanSyntheticContext();
    const wf = ctx.entities[0].facts.find((f) => f.parameter === 'width')!;
    wf.value_decimal = '4.5';
    cases.push({ case_id: 'inj_width_rb04', mutation_type: 'wrong_length', target_rule_id: 'R-B04', expect_discrepancy: true, ctx });
  }

  // 9. Tampered Abstract vs Measurement total -> R-C01
  {
    const ctx = buildCleanSyntheticContext();
    const mFact = ctx.entities.find((e) => e.id === 'boq-meas-1')!.facts[0];
    mFact.value_decimal = '142000';
    cases.push({ case_id: 'inj_total_rc01', mutation_type: 'tampered_total', target_rule_id: 'R-C01', expect_discrepancy: true, ctx });
  }

  // 10. Wrong BOQ rate / Qty x Rate mismatch -> R-C02
  {
    const ctx = buildCleanSyntheticContext();
    const rFact = ctx.entities.find((e) => e.id === 'boq-abs-1')!.facts.find((f) => f.parameter === 'boq_rate')!;
    rFact.value_decimal = '1625';
    cases.push({ case_id: 'inj_rate_rc02', mutation_type: 'wrong_boq_rate', target_rule_id: 'R-C02', expect_discrepancy: true, ctx });
  }

  // 11. Qty x Rate mismatch on amount -> R-C02
  {
    const ctx = buildCleanSyntheticContext();
    const aFact = ctx.entities.find((e) => e.id === 'boq-abs-1')!.facts.find((f) => f.parameter === 'abstract_amount')!;
    aFact.value_decimal = '155000';
    cases.push({ case_id: 'inj_qty_rate_rc02', mutation_type: 'qty_rate_mismatch', target_rule_id: 'R-C02', expect_discrepancy: true, ctx });
  }

  // 12. Duplicated BOQ item -> R-C03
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

  // 13. Missing required package document -> R-D01
  {
    const ctx = buildCleanSyntheticContext();
    ctx.documents = ctx.documents.filter((d) => d.document_type !== 'workbook');
    cases.push({ case_id: 'inj_missing_doc_rd01', mutation_type: 'deleted_or_duplicated_row', target_rule_id: 'R-D01', expect_discrepancy: true, ctx });
  }

  // 14. Missing cross-reference target -> R-D02
  {
    const ctx = buildCleanSyntheticContext();
    ctx.documents = ctx.documents.filter((d) => d.document_type !== 'schedule_c');
    cases.push({ case_id: 'inj_missing_ref_rd02', mutation_type: 'missing_cross_reference', target_rule_id: 'R-D02', expect_discrepancy: true, ctx });
  }

  // 15. Subgrade CBR below supplied spec threshold -> R-E01
  {
    const ctx = buildCleanSyntheticContext();
    const cbr = ctx.unattachedFacts.find((f) => f.parameter === 'subgrade_cbr_pct')!;
    cbr.value_decimal = '3.5';
    cases.push({ case_id: 'inj_cbr_re01', mutation_type: 'wrong_length', target_rule_id: 'R-E01', expect_discrepancy: true, ctx });
  }

  return cases;
}

export function evaluateBlindInjection(rules: RuleDefinition[]) {
  const suite = buildBlindInjectionSuite();
  const perRule = new Map<string, { tp: number; fp: number; tn: number; fn: number }>();
  const failedCases: Array<{
    case_id: string;
    rule_id: string;
    mutation_type: MutationType;
    expected: boolean;
    actual_outcome: string;
  }> = [];

  const t0 = Date.now();
  for (const tc of suite) {
    const targetRule = rules.filter((r) => r.id === tc.target_rule_id);
    const out = executeRuleEngine(tc.ctx, targetRule)[0];
    const predictedPositive = out?.outcome === 'potential_discrepancy';

    const stats = perRule.get(tc.target_rule_id) || { tp: 0, fp: 0, tn: 0, fn: 0 };
    if (tc.expect_discrepancy && predictedPositive) stats.tp += 1;
    else if (tc.expect_discrepancy && !predictedPositive) {
      stats.fn += 1;
      failedCases.push({
        case_id: tc.case_id,
        rule_id: tc.target_rule_id,
        mutation_type: tc.mutation_type,
        expected: tc.expect_discrepancy,
        actual_outcome: out?.outcome || 'none',
      });
    } else if (!tc.expect_discrepancy && predictedPositive) {
      stats.fp += 1;
      failedCases.push({
        case_id: tc.case_id,
        rule_id: tc.target_rule_id,
        mutation_type: tc.mutation_type,
        expected: tc.expect_discrepancy,
        actual_outcome: out?.outcome || 'none',
      });
    } else stats.tn += 1;
    perRule.set(tc.target_rule_id, stats);
  }
  const runtimeMs = Date.now() - t0;

  // Include all pack rules so non-tested manual/unsupported rules transparently show "Insufficient Test Data"
  for (const r of rules) {
    if (!perRule.has(r.id)) {
      perRule.set(r.id, { tp: 0, fp: 0, tn: 0, fn: 0 });
    }
  }

  const perRuleMetrics = Array.from(perRule.entries()).map(([rule_id, s]) => {
    const sampleCount = s.tp + s.fp + s.tn + s.fn;
    const sufficient = sampleCount >= 2;
    const precision = sufficient && s.tp + s.fp > 0 ? Number((s.tp / (s.tp + s.fp)).toFixed(4)) : null;
    const recall = sufficient && s.tp + s.fn > 0 ? Number((s.tp / (s.tp + s.fn)).toFixed(4)) : null;
    const f1 =
      precision !== null && recall !== null && precision + recall > 0
        ? Number(((2 * precision * recall) / (precision + recall)).toFixed(4))
        : null;
    const fpr = sufficient && s.fp + s.tn > 0 ? Number((s.fp / (s.fp + s.tn)).toFixed(4)) : null;

    return {
      rule_id,
      sample_count: sampleCount,
      status_label: sufficient ? 'Measured' : 'Insufficient Test Data',
      tp: s.tp,
      fp: s.fp,
      tn: s.tn,
      fn: s.fn,
      precision,
      recall,
      f1_score: f1,
      false_positive_rate: fpr,
      precision_ci95: sufficient ? wilsonInterval95(s.tp, s.tp + s.fp) : null,
      recall_ci95: sufficient ? wilsonInterval95(s.tp, s.tp + s.fn) : null,
    };
  });

  const totals = perRuleMetrics.reduce(
    (acc, r) => ({ tp: acc.tp + r.tp, fp: acc.fp + r.fp, tn: acc.tn + r.tn, fn: acc.fn + r.fn }),
    { tp: 0, fp: 0, tn: 0, fn: 0 }
  );

  const overallPrecision =
    totals.tp + totals.fp > 0 ? Number((totals.tp / (totals.tp + totals.fp)).toFixed(4)) : null;
  const overallRecall =
    totals.tp + totals.fn > 0 ? Number((totals.tp / (totals.tp + totals.fn)).toFixed(4)) : null;
  const overallF1 =
    overallPrecision !== null && overallRecall !== null && overallPrecision + overallRecall > 0
      ? Number(((2 * overallPrecision * overallRecall) / (overallPrecision + overallRecall)).toFixed(4))
      : null;
  const overallFpr =
    totals.fp + totals.tn > 0 ? Number((totals.fp / (totals.fp + totals.tn)).toFixed(4)) : null;

  return {
    suite_size: suite.length,
    mutation_types_tested: Array.from(new Set(suite.map((c) => c.mutation_type))),
    runtime_ms: runtimeMs,
    confusion_matrix: totals,
    overall_precision: overallPrecision,
    overall_recall: overallRecall,
    overall_f1: overallF1,
    overall_fpr: overallFpr,
    precision_ci95: wilsonInterval95(totals.tp, totals.tp + totals.fp),
    recall_ci95: wilsonInterval95(totals.tp, totals.tp + totals.fn),
    fpr_ci95: wilsonInterval95(totals.fp, totals.fp + totals.tn),
    failed_cases: failedCases,
    per_rule: perRuleMetrics,
  };
}
