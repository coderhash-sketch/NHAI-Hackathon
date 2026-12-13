import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, ArrowUpDown, Filter, RotateCcw } from 'lucide-react';
import { buildFindingsByRule, buildSeverityDistribution, formatEntityKindLabel } from '../lib/analyticsData';
import { formatChainageSpan, formatCostRange, formatReviewStatus } from '../lib/format';
import type { DocumentItem, FindingItem, ProjectEntityItem, ProjectSummary } from '../lib/types';
import { SeverityTag } from '../components/shared/SeverityTag';
import { ChainageStrip } from '../components/chainage/ChainageStrip';

interface WorklistPageProps {
  project: ProjectSummary;
  documents: DocumentItem[];
  findings: FindingItem[];
  entities?: ProjectEntityItem[];
  loading: boolean;
  onSelectFinding: (findingId: string) => void;
  onNavigate: (tab: string) => void;
}

const TOOLTIP_STYLE = {
  backgroundColor: '#07111F',
  border: '1px solid #20334A',
  borderRadius: '6px',
  fontSize: '11px',
  color: '#EAF2F8',
};

export function WorklistPage({
  project,
  documents,
  findings,
  entities = [],
  loading,
  onSelectFinding,
  onNavigate,
}: WorklistPageProps) {
  const [severityFilter, setSeverityFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [ruleFilter, setRuleFilter] = useState<string>('');
  const [docFilter, setDocFilter] = useState<string>('');
  const [entityFilter, setEntityFilter] = useState<string>('');
  const [chainageMin, setChainageMin] = useState<string>('');
  const [chainageMax, setChainageMax] = useState<string>('');
  const [sortBy, setSortBy] = useState<'severity' | 'cost_at_risk' | 'chainage'>('severity');

  useEffect(() => {
    setSeverityFilter('');
    setStatusFilter('');
    setRuleFilter('');
    setDocFilter('');
    setEntityFilter('');
    setChainageMin('');
    setChainageMax('');
  }, [project.id]);

  const uniqueRules = useMemo(
    () => Array.from(new Set(findings.map((f) => f.rule_id))).sort(),
    [findings]
  );

  const uniqueEntityKinds = useMemo(() => {
    const kinds = new Set<string>();
    for (const e of entities) kinds.add(e.kind);
    for (const f of findings) {
      f.cascade?.forEach((c) => kinds.add(c.kind));
    }
    return Array.from(kinds).sort();
  }, [entities, findings]);

  const kpiCounts = useMemo(
    () => ({
      total: findings.length,
      critical: findings.filter((f) => f.severity === 'critical').length,
      major: findings.filter((f) => f.severity === 'major').length,
      minor: findings.filter((f) => f.severity === 'minor').length,
      advisory: findings.filter((f) => f.severity === 'advisory').length,
      awaitingReview: findings.filter((f) => f.status === 'pending_review').length,
    }),
    [findings]
  );

  const severityChartData = useMemo(() => buildSeverityDistribution(findings), [findings]);
  const ruleChartData = useMemo(() => buildFindingsByRule(findings), [findings]);

  const filtered = useMemo(() => {
    const sevRank: Record<string, number> = { critical: 0, major: 1, minor: 2, advisory: 3 };
    const minM = chainageMin.trim() ? Number(chainageMin) : null;
    const maxM = chainageMax.trim() ? Number(chainageMax) : null;

    return findings
      .filter((f) => {
        if (severityFilter && f.severity !== severityFilter) return false;
        if (statusFilter && f.status !== statusFilter) return false;
        if (ruleFilter && f.rule_id !== ruleFilter) return false;
        if (docFilter && !f.evidence_locations.some((l) => l.document_id === docFilter)) {
          return false;
        }
        if (entityFilter && !f.cascade?.some((c) => c.kind === entityFilter)) {
          return false;
        }
        if (minM !== null && !Number.isNaN(minM)) {
          const endVal = f.chainage_end_m ?? f.chainage_start_m;
          if (endVal === null || endVal < minM) return false;
        }
        if (maxM !== null && !Number.isNaN(maxM)) {
          if (f.chainage_start_m === null || f.chainage_start_m > maxM) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'cost_at_risk') {
          const ca = a.cost_at_risk?.high ?? -1;
          const cb = b.cost_at_risk?.high ?? -1;
          if (cb !== ca) return cb - ca;
        } else if (sortBy === 'chainage') {
          const cha = a.chainage_start_m ?? Number.MAX_SAFE_INTEGER;
          const chb = b.chainage_start_m ?? Number.MAX_SAFE_INTEGER;
          if (cha !== chb) return cha - chb;
        }
        const sa = sevRank[a.severity] ?? 9;
        const sb = sevRank[b.severity] ?? 9;
        if (sa !== sb) return sa - sb;
        return (b.cost_at_risk?.high ?? -1) - (a.cost_at_risk?.high ?? -1);
      });
  }, [
    findings,
    severityFilter,
    statusFilter,
    ruleFilter,
    docFilter,
    entityFilter,
    chainageMin,
    chainageMax,
    sortBy,
  ]);

  function resetAllFilters() {
    setSeverityFilter('');
    setStatusFilter('');
    setRuleFilter('');
    setDocFilter('');
    setEntityFilter('');
    setChainageMin('');
    setChainageMax('');
  }

  const hasActiveFilters = Boolean(
    severityFilter ||
      statusFilter ||
      ruleFilter ||
      docFilter ||
      entityFilter ||
      chainageMin ||
      chainageMax
  );

  if (loading) {
    return <div className="h-64 bg-[#101F32] border border-[#20334A] rounded-md animate-pulse" />;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#101F32] border border-[#20334A] rounded-md p-4">
        <div>
          <h2 className="text-base font-bold text-[#EAF2F8]">
            Findings Worklist ({filtered.length} of {findings.length})
          </h2>
          <p className="text-xs text-[#91A4B7] mt-0.5">
            Only deterministic <span className="font-mono text-[#16C7E8]">potential_discrepancy</span> observations appear here. Click chart segments or filters below to focus.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('needs_human')}
          className="text-xs font-medium text-[#14B8A6] hover:text-[#2DD4BF] whitespace-nowrap"
        >
          View Needs Human Attention ({project.counts.needs_human}) →
        </button>
      </div>

      {/* Top KPI Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Total Findings', val: kpiCounts.total, color: '#EAF2F8', filter: '' },
          { label: 'Critical', val: kpiCounts.critical, color: '#EF4444', filter: 'critical' },
          { label: 'Major', val: kpiCounts.major, color: '#F97316', filter: 'major' },
          { label: 'Minor', val: kpiCounts.minor, color: '#FBBF24', filter: 'minor' },
          { label: 'Advisory', val: kpiCounts.advisory, color: '#16C7E8', filter: 'advisory' },
          {
            label: 'Awaiting Review',
            val: kpiCounts.awaitingReview,
            color: '#14B8A6',
            filter: 'pending_status',
          },
        ].map((kpi) => (
          <button
            key={kpi.label}
            type="button"
            onClick={() => {
              if (kpi.filter === '') {
                setSeverityFilter('');
                setStatusFilter('');
              } else if (kpi.filter === 'pending_status') {
                setStatusFilter((s) => (s === 'pending_review' ? '' : 'pending_review'));
              } else {
                setSeverityFilter((s) => (s === kpi.filter ? '' : kpi.filter));
              }
            }}
            className="text-left bg-[#101F32] border border-[#20334A] hover:border-[#16C7E8] rounded-md p-3 transition-colors"
          >
            <div className="text-[11px] text-[#91A4B7]">{kpi.label}</div>
            <div
              className="text-xl font-bold font-mono tabular-nums mt-1"
              style={{ color: kpi.color }}
            >
              {kpi.val}
            </div>
          </button>
        ))}
      </div>

      {/* Interactive Recharts Summary Strip (Click to Filter Table) */}
      {findings.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 bg-[#101F32] border border-[#20334A] rounded-md p-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-[#EAF2F8]">
                Click Severity Slice to Filter
              </span>
              {severityFilter && (
                <span className="text-[11px] font-mono text-[#16C7E8]">
                  Active: {severityFilter}
                </span>
              )}
            </div>
            <div className="h-44 bg-[#07111F] border border-[#162C46] rounded p-1">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={severityChartData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={38}
                    outerRadius={62}
                    paddingAngle={3}
                    onClick={(_, index: number) => {
                      const slice = severityChartData[index];
                      if (!slice) return;
                      setSeverityFilter((prev) => (prev === slice.key ? '' : slice.key));
                    }}
                  >
                    {severityChartData.map((entry) => (
                      <Cell
                        key={entry.key}
                        fill={entry.color}
                        stroke="#07111F"
                        strokeWidth={2}
                        style={{ cursor: 'pointer' }}
                      />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="lg:col-span-7 bg-[#101F32] border border-[#20334A] rounded-md p-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-[#EAF2F8]">
                Click Rule Bar to Filter Worklist
              </span>
              {ruleFilter && (
                <span className="text-[11px] font-mono text-[#16C7E8]">
                  Active: {ruleFilter}
                </span>
              )}
            </div>
            <div className="h-44 bg-[#07111F] border border-[#162C46] rounded p-1">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={ruleChartData} margin={{ top: 8, right: 12, left: -14, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#162C46" vertical={false} />
                  <XAxis dataKey="ruleId" tick={{ fill: '#91A4B7', fontSize: 10 }} />
                  <YAxis allowDecimals={false} tick={{ fill: '#91A4B7', fontSize: 10 }} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Bar
                    dataKey="count"
                    name="Findings"
                    radius={[4, 4, 0, 0]}
                    onClick={(_, index: number) => {
                      const bar = ruleChartData[index];
                      if (!bar) return;
                      setRuleFilter((prev) => (prev === bar.ruleId ? '' : bar.ruleId));
                    }}
                  >
                    {ruleChartData.map((entry) => (
                      <Cell
                        key={entry.ruleId}
                        fill={entry.color}
                        style={{ cursor: 'pointer' }}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {project.latest_run?.status === 'partial' && (
        <div className="p-3 bg-[#F59E0B]/10 border border-[#F59E0B]/40 rounded text-xs text-[#FCD34D] flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            Latest run completed with partial package coverage (
            {project.latest_run.error_summary || 'check Needs Human queue'}).
          </span>
        </div>
      )}

      <ChainageStrip
        startM={project.start_chainage_m}
        endM={project.end_chainage_m}
        findings={filtered}
        onSelectFinding={onSelectFinding}
      />

      {/* Full Multi-Attribute Filter Bar */}
      <div className="bg-[#101F32] border border-[#20334A] rounded-md p-3 flex flex-wrap items-center gap-2.5">
        <div className="flex items-center gap-1.5 text-xs font-medium text-[#91A4B7]">
          <Filter className="w-3.5 h-3.5 text-[#16C7E8]" />
          Filters:
        </div>
        <select
          value={severityFilter}
          onChange={(e) => setSeverityFilter(e.target.value)}
          className="text-xs border border-[#24446B] rounded px-2 py-1.5 bg-[#07111F] text-[#EAF2F8]"
        >
          <option value="">All severities</option>
          <option value="critical">Critical</option>
          <option value="major">Major</option>
          <option value="minor">Minor</option>
          <option value="advisory">Advisory</option>
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="text-xs border border-[#24446B] rounded px-2 py-1.5 bg-[#07111F] text-[#EAF2F8]"
        >
          <option value="">All statuses</option>
          <option value="pending_review">Pending Review</option>
          <option value="accepted">Accepted</option>
          <option value="rejected">Rejected</option>
          <option value="needs_correction">Needs Correction</option>
          <option value="further_verification_requested">Further Verification</option>
          <option value="resolved">Resolved</option>
          <option value="commented">Commented</option>
        </select>

        <select
          value={ruleFilter}
          onChange={(e) => setRuleFilter(e.target.value)}
          className="text-xs border border-[#24446B] rounded px-2 py-1.5 bg-[#07111F] text-[#EAF2F8]"
        >
          <option value="">All rules</option>
          {uniqueRules.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>

        <select
          value={entityFilter}
          onChange={(e) => setEntityFilter(e.target.value)}
          className="text-xs border border-[#24446B] rounded px-2 py-1.5 bg-[#07111F] text-[#EAF2F8]"
        >
          <option value="">All entity classes</option>
          {uniqueEntityKinds.map((k) => (
            <option key={k} value={k}>
              {formatEntityKindLabel(k)}
            </option>
          ))}
        </select>

        <select
          value={docFilter}
          onChange={(e) => setDocFilter(e.target.value)}
          className="text-xs border border-[#24446B] rounded px-2 py-1.5 bg-[#07111F] text-[#EAF2F8] max-w-[180px]"
        >
          <option value="">All documents</option>
          {documents.map((d) => (
            <option key={d.id} value={d.id}>
              {d.filename}
            </option>
          ))}
        </select>

        <div className="flex items-center gap-1">
          <input
            type="number"
            value={chainageMin}
            onChange={(e) => setChainageMin(e.target.value)}
            placeholder="Ch. min (m)"
            className="w-24 text-xs font-mono border border-[#24446B] rounded px-2 py-1.5 bg-[#07111F] text-[#EAF2F8] placeholder:text-[#91A4B7]/60"
          />
          <span className="text-xs text-[#91A4B7]">–</span>
          <input
            type="number"
            value={chainageMax}
            onChange={(e) => setChainageMax(e.target.value)}
            placeholder="Ch. max (m)"
            className="w-24 text-xs font-mono border border-[#24446B] rounded px-2 py-1.5 bg-[#07111F] text-[#EAF2F8] placeholder:text-[#91A4B7]/60"
          />
        </div>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={resetAllFilters}
            className="inline-flex items-center gap-1 px-2 py-1.5 text-xs bg-[#07111F] border border-[#24446B] text-[#16C7E8] rounded hover:border-[#16C7E8]"
          >
            <RotateCcw className="w-3 h-3" />
            Reset
          </button>
        )}

        <div className="ml-auto flex items-center gap-1.5">
          <ArrowUpDown className="w-3.5 h-3.5 text-[#91A4B7]" />
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'severity' | 'cost_at_risk' | 'chainage')}
            className="text-xs border border-[#24446B] rounded px-2 py-1.5 bg-[#07111F] text-[#EAF2F8]"
          >
            <option value="severity">Sort: Severity</option>
            <option value="cost_at_risk">Sort: Indicative Exposure</option>
            <option value="chainage">Sort: Chainage</option>
          </select>
        </div>
      </div>

      <div className="bg-[#101F32] border border-[#20334A] rounded-md overflow-hidden">
        {findings.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#91A4B7]">
            No potential discrepancies were produced for this run. This does not certify the DPR as error-free; verify abstained checks under Needs Human Attention.
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#91A4B7]">
            No findings match the active filters.{' '}
            <button
              type="button"
              onClick={resetAllFilters}
              className="text-[#16C7E8] font-medium hover:underline"
            >
              Clear filters
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#07111F] border-b border-[#162C46] text-[#91A4B7] font-medium">
                  <th className="py-2.5 px-3">Rule</th>
                  <th className="py-2.5 px-3">Title &amp; Observation</th>
                  <th className="py-2.5 px-3">Severity</th>
                  <th className="py-2.5 px-3">Chainage</th>
                  <th className="py-2.5 px-3">Source Pair</th>
                  <th className="py-2.5 px-3 text-right">Indicative Exposure</th>
                  <th className="py-2.5 px-3">Officer Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#13263E]">
                {filtered.map((f) => {
                  const sourceNames = Array.from(
                    new Set(f.evidence_locations.map((e) => e.document_filename))
                  );
                  return (
                    <tr
                      key={f.id}
                      onClick={() => onSelectFinding(f.id)}
                      className="hover:bg-[#12243A] cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 px-3 font-mono font-semibold text-[#16C7E8] whitespace-nowrap">
                        {f.rule_id}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-[#EAF2F8]">{f.title}</div>
                        <div className="text-[11px] text-[#91A4B7] font-mono mt-0.5">
                          ID {f.id.slice(0, 8)}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <SeverityTag severity={f.severity} />
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-[#EAF2F8] whitespace-nowrap">
                        {formatChainageSpan(f.chainage_start_m, f.chainage_end_m)}
                      </td>
                      <td className="py-2.5 px-3 text-[#91A4B7] max-w-[210px] truncate">
                        {sourceNames.join(' vs ') || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#EAF2F8] whitespace-nowrap">
                        {formatCostRange(f.cost_at_risk)}
                      </td>
                      <td className="py-2.5 px-3 text-[#14B8A6] font-medium whitespace-nowrap">
                        {formatReviewStatus(f.status)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
