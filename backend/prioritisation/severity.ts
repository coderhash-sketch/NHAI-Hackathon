import type { SeverityLevel } from '../rules/validators/types.ts';

export function resolveSeverityWithConfidenceCap(
  defaultSeverity: SeverityLevel,
  minConfidence: number,
  overrideSeverity?: SeverityLevel
): { severity: SeverityLevel; cappedByConfidence: boolean } {
  const base = overrideSeverity || defaultSeverity;
  if (minConfidence < 0.7 && (base === 'critical' || base === 'major')) {
    return {
      severity: 'minor',
      cappedByConfidence: true,
    };
  }
  return {
    severity: base,
    cappedByConfidence: false,
  };
}
