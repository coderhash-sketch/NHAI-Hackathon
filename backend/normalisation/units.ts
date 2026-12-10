import Decimal from 'decimal.js';

export interface NormalizedUnitValue {
  canonicalValue: string;
  canonicalUnit: string;
  conversionFactor: string;
  originalUnit: string;
}

export function normalizeLengthUnit(valueDecimal: string, rawUnit: string | null | undefined): NormalizedUnitValue {
  const unit = (rawUnit || 'm').trim().toLowerCase();
  const d = new Decimal(valueDecimal);

  if (unit === 'km' || unit === 'kms' || unit === 'kilometre' || unit === 'kilometres') {
    return {
      canonicalValue: d.mul(1000).toFixed(),
      canonicalUnit: 'm',
      conversionFactor: '1000',
      originalUnit: rawUnit || 'km',
    };
  }
  if (unit === 'mm' || unit === 'millimetre' || unit === 'millimetres') {
    return {
      canonicalValue: d.div(1000).toFixed(),
      canonicalUnit: 'm',
      conversionFactor: '0.001',
      originalUnit: rawUnit || 'mm',
    };
  }
  if (unit === 'cm') {
    return {
      canonicalValue: d.div(100).toFixed(),
      canonicalUnit: 'm',
      conversionFactor: '0.01',
      originalUnit: rawUnit || 'cm',
    };
  }

  return {
    canonicalValue: d.toFixed(),
    canonicalUnit: 'm',
    conversionFactor: '1',
    originalUnit: rawUnit || 'm',
  };
}

export function normalizeGenericUnit(rawUnit: string | null | undefined): string {
  const u = (rawUnit || '').trim().toLowerCase();
  if (!u) return '';
  if (['m', 'mtr', 'mtrs', 'meter', 'meters', 'metre', 'metres', 'rm', 'rmt'].includes(u)) return 'm';
  if (['km', 'kms', 'kilometer', 'kilometre'].includes(u)) return 'km';
  if (['sqm', 'sq.m', 'm2', 'sq.m.'].includes(u)) return 'sqm';
  if (['cum', 'cu.m', 'm3', 'cu.m.'].includes(u)) return 'cum';
  if (['mt', 'tonne', 'tonnes', 't'].includes(u)) return 'MT';
  if (['nos', 'no', 'no.', 'each', 'unit'].includes(u)) return 'Nos';
  if (['inr', 'rs', 'rs.', '₹'].includes(u)) return 'INR';
  return rawUnit!.trim();
}
