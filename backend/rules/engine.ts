import type { RuleDefinition } from './loader.ts';
import type { ValidationContext, ValidatorOutput } from './validators/types.ts';
import { validateRA01, validateRA02, validateRA03 } from './validators/tcs_validators.ts';
import { validateRB01, validateRB02, validateRB03, validateRB04 } from './validators/schedule_b_validators.ts';
import { validateRC01, validateRC02, validateRC03 } from './validators/workbook_validators.ts';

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
