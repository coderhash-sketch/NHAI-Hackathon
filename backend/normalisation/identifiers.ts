export function canonicalizeTcsIdentifier(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, '');
  const m = cleaned.match(/^(?:TCS|TYPE)[-_/]?0*(\d+)([A-Z]*)$/);
  if (!m) {
    return cleaned || null;
  }
  return `TCS-${Number(m[1])}${m[2]}`;
}

export function canonicalizeBoqCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, ' ');
  return cleaned || null;
}

export function normalizeDescriptionForMatch(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
