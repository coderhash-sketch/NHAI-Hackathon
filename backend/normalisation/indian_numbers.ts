import Decimal from 'decimal.js';

export interface ParsedIndianNumber {
  valid: boolean;
  decimalStr: string | null;
  multiplierApplied: string | null;
  rawCleaned: string;
}

export function parseIndianNumber(raw: string | number): ParsedIndianNumber {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      return { valid: false, decimalStr: null, multiplierApplied: null, rawCleaned: String(raw) };
    }
    return {
      valid: true,
      decimalStr: new Decimal(raw).toFixed(),
      multiplierApplied: null,
      rawCleaned: String(raw),
    };
  }

  const trimmed = raw
    .trim()
    .replace(/[₹]/g, '')
    .replace(/^(?:Rs\.?|INR)\s*/i, '')
    .trim();

  if (!trimmed) {
    return { valid: false, decimalStr: null, multiplierApplied: null, rawCleaned: trimmed };
  }

  let multiplier = new Decimal(1);
  let multiplierTag: string | null = null;
  let numBody = trimmed;

  const croreMatch = numBody.match(/^([-+]?[\d,]+(?:\.\d+)?)\s*(?:cr|crore|crores)$/i);
  const lakhMatch = numBody.match(/^([-+]?[\d,]+(?:\.\d+)?)\s*(?:lac|lakh|lakhs)$/i);

  if (croreMatch) {
    numBody = croreMatch[1];
    multiplier = new Decimal(10_000_000);
    multiplierTag = 'crore_1e7';
  } else if (lakhMatch) {
    numBody = lakhMatch[1];
    multiplier = new Decimal(100_000);
    multiplierTag = 'lakh_1e5';
  }

  // Strip commas cleanly (handles both Indian 12,34,567.89 and standard 1,234,567.89)
  const noCommas = numBody.replace(/,/g, '');
  if (!/^[-+]?\d+(?:\.\d+)?$/.test(noCommas)) {
    return { valid: false, decimalStr: null, multiplierApplied: null, rawCleaned: trimmed };
  }

  try {
    const val = new Decimal(noCommas).mul(multiplier);
    return {
      valid: true,
      decimalStr: val.toFixed(),
      multiplierApplied: multiplierTag,
      rawCleaned: noCommas,
    };
  } catch {
    return { valid: false, decimalStr: null, multiplierApplied: null, rawCleaned: trimmed };
  }
}
