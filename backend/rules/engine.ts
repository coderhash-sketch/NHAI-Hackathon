import type { RuleDefinition } from './loader.ts';
import type { ValidationContext, ValidatorOutput } from './validators/types.ts';
import { validateRA01, validateRA02, validateRA03 } from './validators/tcs_validators.ts';
import { validateRB01, validateRB02, validateRB03, validateRB04 } from './validators/schedule_b_validators.ts';
import { validateRC01, validateRC02, validateRC03 } from './validators/workbook_validators.ts';
import { validateRD01, validateRD02 } from './validators/completeness_validators.ts';
import { validateManualReferenceRule, validateRE01 } from './validators/technical_validators.ts';
import { validateRF01, validateRF02, validateRF03 } from './validators/report_validators.ts';

type ValidatorFn = (ctx: ValidationContext, rule: RuleDefinition) => ValidatorOutput;

const VALIDATOR_REGISTRY: Record<string, ValidatorFn> = {
  'R-A01': validateRA01,
  'R-A02': validateRA02,
  'R-A03': validateRA03,
  'R-B01': validateRB01,
  'R-B02': validateRB02,
  'R-B03': validateRB03,
  'R-B04': validateRB04,
  'R-C01': validateRC01,
  'R-C02': validateRC02,
  'R-C03': validateRC03,
  'R-D01': validateRD01,
  'R-D02': validateRD02,
  'R-E01': validateRE01,
  'R-E02': validateManualReferenceRule,
  'R-E03': validateManualReferenceRule,
  'R-F01': validateRF01,
  'R-F02': validateRF02,
  'R-F03': validateRF03,
};

export function executeRuleEngine(ctx: ValidationContext, rules: RuleDefinition[]): ValidatorOutput[] {
  const outputs: ValidatorOutput[] = [];
  for (const rule of rules) {
    if (rule.approval_status === 'deprecated') continue;
    const fn = VALIDATOR_REGISTRY[rule.id];
    if (!fn) {
      outputs.push({
        rule_id: rule.id,
        outcome: 'manual_verification_required',
        details: { reason: `No deterministic validator registered for rule ${rule.id}.` },
        evidence_location_ids: [],
        findings: [],
      });
      continue;
    }
    outputs.push(fn(ctx, rule));
  }
  return outputs;
}
