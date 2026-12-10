export interface ParsedChainage {
  metres: number;
  display: string;
  format: 'plus' | 'km_decimal' | 'plain_metres';
  valid: boolean;
  reason?: string;
}

export function formatChainage(metres: number): string {
  if (!Number.isFinite(metres) || !Number.isInteger(metres) || metres < 0) {
    throw new Error(`Invalid chainage metres: ${metres}`);
  }
  const km = Math.floor(metres / 1000);
  const rem = metres % 1000;
  return `${km}+${String(rem).padStart(3, '0')}`;
}

export function parseChainage(raw: string): ParsedChainage {
  const cleaned = raw
    .trim()
    .replace(/^(?:ch\.?|chainage|km\.?)\s*/i, '')
    .replace(/\s+/g, '');

  if (!cleaned) {
    return { metres: 0, display: raw, format: 'plus', valid: false, reason: 'Empty chainage string' };
  }

  // Format 1: 116+670 or 116+670.00
  const plusMatch = cleaned.match(/^(\d+)\+(\d{1,3})(?:\.(\d+))?$/);
  if (plusMatch) {
    const km = Number(plusMatch[1]);
    const mPart = plusMatch[2];
    if (mPart.length > 3 || Number(mPart) >= 1000) {
      return {
        metres: 0,
        display: raw,
        format: 'plus',
        valid: false,
        reason: 'Metre component after + must be < 1000',
      };
    }
    const paddedM = mPart.length === 3 ? Number(mPart) : Number(mPart.padEnd(3, '0'));
    const dec = plusMatch[3] ? Math.round(Number(`0.${plusMatch[3]}`)) : 0;
    const total = km * 1000 + paddedM + dec;
    if (total < 0 || !Number.isFinite(total)) {
      return { metres: 0, display: raw, format: 'plus', valid: false, reason: 'Non-finite chainage' };
    }
    return {
      metres: total,
      display: formatChainage(total),
      format: 'plus',
      valid: true,
    };
  }

  // Format 2: 116.670 (explicit km decimal with 3 decimal digits)
  const kmMatch = cleaned.match(/^(\d+)\.(\d{3})km?$/i);
  if (kmMatch) {
    const total = Number(kmMatch[1]) * 1000 + Number(kmMatch[2]);
    return {
      metres: total,
      display: formatChainage(total),
      format: 'km_decimal',
      valid: true,
    };
  }

  // Format 3: explicit metres like 116670m
  const metreMatch = cleaned.match(/^(\d{4,7})m$/i);
  if (metreMatch) {
    const total = Number(metreMatch[1]);
    return {
      metres: total,
      display: formatChainage(total),
      format: 'plain_metres',
      valid: true,
    };
  }

  return {
    metres: 0,
    display: raw,
    format: 'plus',
    valid: false,
    reason: `Unrecognized chainage format: ${raw}`,
  };
}
