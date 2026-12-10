export function formatChainageDisplay(metres: number | null | undefined): string {
  if (metres === null || metres === undefined || !Number.isFinite(metres)) return '—';
  const km = Math.floor(metres / 1000);
  const rem = Math.abs(Math.round(metres % 1000));
  return `${km}+${String(rem).padStart(3, '0')}`;
}

export function formatChainageSpan(
  startM: number | null | undefined,
  endM: number | null | undefined
): string {
  if (startM === null || startM === undefined) return 'Corridor / Non-linear';
  if (endM === null || endM === undefined) return formatChainageDisplay(startM);
  return `${formatChainageDisplay(startM)} – ${formatChainageDisplay(endM)}`;
}

export function formatInr(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return '—';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatCostRange(
  cost: { low: number; high: number } | null | undefined
): string {
  if (!cost) return 'Omitted (unmapped)';
  return `${formatInr(cost.low)} – ${formatInr(cost.high)}`;
}

export function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

export function formatDocType(docType: string): string {
  const labels: Record<string, string> = {
    tcs_schedule: 'TCS Schedule',
    tcs_drawing: 'TCS Drawing',
    schedule_a: 'Schedule A',
    schedule_b: 'Schedule B',
    schedule_c: 'Schedule C',
    schedule_d: 'Schedule D',
    workbook: 'Cost Workbook',
    report: 'DPR Report',
    presentation: 'Presentation',
    unknown: 'Unclassified',
  };
  return labels[docType] || docType;
}

export function formatReviewStatus(status: string): string {
  const labels: Record<string, string> = {
    pending_review: 'Pending Review',
    accepted: 'Accepted',
    rejected: 'Rejected',
    needs_correction: 'Needs Correction',
    commented: 'Commented',
  };
  return labels[status] || status;
}
