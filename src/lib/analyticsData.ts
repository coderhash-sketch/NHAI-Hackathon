import { formatChainageDisplay } from './format';
import type {
  DocumentItem,
  FindingItem,
  NeedsHumanResponse,
  ProjectEntityItem,
  ProjectSummary,
  RulePackResponse,
} from './types';

export const SEVERITY_COLORS: Record<FindingItem['severity'], string> = {
  critical: '#EF4444',
  major: '#F97316',
  minor: '#FBBF24',
  advisory: '#16C7E8',
};

export const CHART_PALETTE = [
  '#16C7E8',
  '#14B8A6',
  '#F97316',
  '#8B5CF6',
  '#F43F5E',
  '#EAB308',
  '#38BDF8',
  '#10B981',
];

export interface SeveritySlice {
  key: FindingItem['severity'];
  name: string;
  value: number;
  color: string;
}

export function buildSeverityDistribution(findings: FindingItem[]): SeveritySlice[] {
  return [
    {
      key: 'critical',
      name: 'Critical',
      value: findings.filter((f) => f.severity === 'critical').length,
      color: SEVERITY_COLORS.critical,
    },
    {
      key: 'major',
      name: 'Major',
      value: findings.filter((f) => f.severity === 'major').length,
      color: SEVERITY_COLORS.major,
    },
    {
      key: 'minor',
      name: 'Minor',
      value: findings.filter((f) => f.severity === 'minor').length,
      color: SEVERITY_COLORS.minor,
    },
    {
      key: 'advisory',
      name: 'Advisory',
      value: findings.filter((f) => f.severity === 'advisory').length,
      color: SEVERITY_COLORS.advisory,
    },
  ];
}

export interface RuleFindingDatum {
  ruleId: string;
  title: string;
  count: number;
  critical: number;
  major: number;
  color: string;
}

export function buildFindingsByRule(
  findings: FindingItem[],
  rulePack?: RulePackResponse | null
): RuleFindingDatum[] {
  const titleMap = new Map<string, string>();
  for (const r of rulePack?.rules || []) {
    titleMap.set(r.id, r.title);
  }

  const grouped = new Map<string, { count: number; critical: number; major: number }>();
  for (const f of findings) {
    const cur = grouped.get(f.rule_id) || { count: 0, critical: 0, major: 0 };
    cur.count += 1;
    if (f.severity === 'critical') cur.critical += 1;
    if (f.severity === 'major') cur.major += 1;
    grouped.set(f.rule_id, cur);
  }

  return Array.from(grouped.entries())
    .sort((a, b) => b[1].count - a[1].count)
    .map(([ruleId, stats], idx) => ({
      ruleId,
      title: titleMap.get(ruleId) || ruleId,
      count: stats.count,
      critical: stats.critical,
      major: stats.major,
      color: CHART_PALETTE[idx % CHART_PALETTE.length],
    }));
}

export interface ChainageBinDatum {
  index: number;
  label: string;
  rangeLabel: string;
  total: number;
  critical: number;
  major: number;
  minorAdvisory: number;
}

export function buildChainageFindingsSeries(
  findings: FindingItem[],
  startM: number,
  endM: number,
  binCount = 10
): ChainageBinDatum[] {
  const safeSpan = Math.max(100, endM - startM);
  const step = safeSpan / binCount;

  return Array.from({ length: binCount }, (_, idx) => {
    const bStart = Math.round(startM + idx * step);
    const bEnd = Math.round(startM + (idx + 1) * step);
    const matched = findings.filter((f) => {
      if (f.chainage_start_m === null) return false;
      const fEnd = f.chainage_end_m ?? f.chainage_start_m;
      return f.chainage_start_m <= bEnd && fEnd >= bStart;
    });

    return {
      index: idx,
      label: formatChainageDisplay(bStart),
      rangeLabel: `${formatChainageDisplay(bStart)} – ${formatChainageDisplay(bEnd)}`,
      total: matched.length,
      critical: matched.filter((f) => f.severity === 'critical').length,
      major: matched.filter((f) => f.severity === 'major').length,
      minorAdvisory: matched.filter((f) => f.severity === 'minor' || f.severity === 'advisory')
        .length,
    };
  });
}

export interface EntityFindingDatum {
  kind: string;
  label: string;
  findingLinks: number;
  resolvedEntities: number;
  color: string;
}

export function formatEntityKindLabel(kind: string): string {
  return kind
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function buildEntityFindingsSeries(
  findings: FindingItem[],
  entities: ProjectEntityItem[] = []
): EntityFindingDatum[] {
  const map = new Map<string, { findingLinks: number; resolvedEntities: number }>();

  for (const e of entities) {
    const cur = map.get(e.kind) || { findingLinks: 0, resolvedEntities: 0 };
    cur.resolvedEntities += 1;
    map.set(e.kind, cur);
  }

  for (const f of findings) {
    if (f.cascade && f.cascade.length > 0) {
      const seenKinds = new Set<string>();
      for (const c of f.cascade) {
        if (!seenKinds.has(c.kind)) {
          seenKinds.add(c.kind);
          const cur = map.get(c.kind) || { findingLinks: 0, resolvedEntities: 0 };
          cur.findingLinks += 1;
          map.set(c.kind, cur);
        }
      }
    } else {
      const cur = map.get('boq_workbook_item') || { findingLinks: 0, resolvedEntities: 0 };
      cur.findingLinks += 1;
      map.set('boq_workbook_item', cur);
    }
  }

  return Array.from(map.entries())
    .sort((a, b) => b[1].findingLinks - a[1].findingLinks || b[1].resolvedEntities - a[1].resolvedEntities)
    .map(([kind, stats], idx) => ({
      kind,
      label: formatEntityKindLabel(kind),
      findingLinks: stats.findingLinks,
      resolvedEntities: stats.resolvedEntities,
      color: CHART_PALETTE[idx % CHART_PALETTE.length],
    }));
}

export interface CostRiskDatum {
  name: string;
  lowLakhs: number;
  highLakhs: number;
  count: number;
  color: string;
}

export function buildCostAtRiskSeries(findings: FindingItem[]): {
  bySeverity: CostRiskDatum[];
  totalLow: number;
  totalHigh: number;
  mappedCount: number;
  unmappedCount: number;
} {
  let totalLow = 0;
  let totalHigh = 0;
  let mappedCount = 0;
  let unmappedCount = 0;

  const buckets: Record<FindingItem['severity'], { low: number; high: number; count: number }> = {
    critical: { low: 0, high: 0, count: 0 },
    major: { low: 0, high: 0, count: 0 },
    minor: { low: 0, high: 0, count: 0 },
    advisory: { low: 0, high: 0, count: 0 },
  };

  for (const f of findings) {
    if (f.cost_at_risk) {
      totalLow += f.cost_at_risk.low;
      totalHigh += f.cost_at_risk.high;
      mappedCount += 1;
      buckets[f.severity].low += f.cost_at_risk.low;
      buckets[f.severity].high += f.cost_at_risk.high;
      buckets[f.severity].count += 1;
    } else {
      unmappedCount += 1;
    }
  }

  const bySeverity: CostRiskDatum[] = (['critical', 'major', 'minor', 'advisory'] as const).map(
    (sev) => ({
      name: sev.charAt(0).toUpperCase() + sev.slice(1),
      lowLakhs: Number((buckets[sev].low / 100000).toFixed(2)),
      highLakhs: Number((buckets[sev].high / 100000).toFixed(2)),
      count: buckets[sev].count,
      color: SEVERITY_COLORS[sev],
    })
  );

  return { bySeverity, totalLow, totalHigh, mappedCount, unmappedCount };
}

export interface PipelineMetricDatum {
  stage: string;
  count: number;
  color: string;
}

export function buildValidationPipelineSeries(
  project: ProjectSummary,
  documents: DocumentItem[],
  findings: FindingItem[],
  needsHuman?: NeedsHumanResponse | null,
  rulePack?: RulePackResponse | null
): PipelineMetricDatum[] {
  const outcomes = project.latest_run?.summary?.counts?.rule_outcomes || {};
  const processedDocs = documents.filter((d) =>
    ['parsed', 'classified', 'partial'].includes(d.parse_status)
  ).length;
  const executedRules =
    Object.values(outcomes).reduce((acc, v) => acc + v, 0) ||
    (project.latest_run ? rulePack?.rules.length ?? 0 : 0);

  const insufficientEvidence =
    outcomes.insufficient_evidence ??
    needsHuman?.rule_items.filter((r) => r.outcome === 'insufficient_evidence').length ??
    0;
  const manualVerify =
    outcomes.manual_verification_required ??
    needsHuman?.rule_items.filter((r) => r.outcome === 'manual_verification_required').length ??
    project.counts.needs_human;

  return [
    { stage: 'Processed Docs', count: processedDocs || project.counts.documents, color: '#16C7E8' },
    { stage: 'Rules Checked', count: executedRules, color: '#38BDF8' },
    { stage: 'Consistent', count: outcomes.consistent ?? 0, color: '#10B981' },
    { stage: 'Discrepancies', count: findings.length, color: '#EF4444' },
    { stage: 'Insuff. Evidence', count: insufficientEvidence, color: '#F59E0B' },
    { stage: 'Manual Verify', count: manualVerify, color: '#8B5CF6' },
  ];
}

export interface DocumentAnalyticsDatum {
  stage: string;
  count: number;
  color: string;
}

export function buildDocumentProcessingSeries(documents: DocumentItem[]): DocumentAnalyticsDatum[] {
  const uploaded = documents.length;
  const parsed = documents.filter((d) =>
    ['parsed', 'classified', 'partial'].includes(d.parse_status)
  ).length;
  const classified = documents.filter(
    (d) => d.document_type && d.document_type !== 'unknown'
  ).length;
  const attention = documents.filter(
    (d) =>
      d.parse_status === 'partial' ||
      d.has_text_layer === false ||
      d.document_type === 'unknown'
  ).length;
  const failed = documents.filter((d) =>
    ['failed', 'error'].includes(d.parse_status)
  ).length;

  return [
    { stage: 'Uploaded', count: uploaded, color: '#38BDF8' },
    { stage: 'Parsed', count: parsed, color: '#16C7E8' },
    { stage: 'Classified', count: classified, color: '#14B8A6' },
    { stage: 'Needs Attention', count: attention, color: '#F59E0B' },
    { stage: 'Failed', count: failed, color: '#EF4444' },
  ];
}

export interface StatusDatum {
  key: string;
  name: string;
  value: number;
  color: string;
}

export function buildFindingsStatusSeries(findings: FindingItem[]): StatusDatum[] {
  return [
    {
      key: 'pending_review',
      name: 'Open / Pending',
      value: findings.filter((f) => f.status === 'pending_review').length,
      color: '#F59E0B',
    },
    {
      key: 'under_review',
      name: 'Correction / Verification Req.',
      value: findings.filter(
        (f) =>
          f.status === 'needs_correction' ||
          f.status === 'commented' ||
          f.status === 'further_verification_requested'
      ).length,
      color: '#16C7E8',
    },
    {
      key: 'accepted',
      name: 'Accepted / Resolved',
      value: findings.filter((f) => f.status === 'accepted' || f.status === 'resolved').length,
      color: '#10B981',
    },
    {
      key: 'rejected',
      name: 'Rejected',
      value: findings.filter((f) => f.status === 'rejected').length,
      color: '#94A3B8',
    },
  ];
}
