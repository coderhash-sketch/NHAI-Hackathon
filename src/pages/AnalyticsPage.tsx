import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowRight,
  BarChart3,
  FileCheck2,
  IndianRupee,
  Layers,
  ShieldCheck,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  buildChainageFindingsSeries,
  buildCostAtRiskSeries,
  buildDocumentProcessingSeries,
  buildEntityFindingsSeries,
  buildFindingsByRule,
  buildFindingsStatusSeries,
  buildSeverityDistribution,
  buildValidationPipelineSeries,
} from '../lib/analyticsData';
import { formatChainageDisplay, formatInr } from '../lib/format';
import type {
  DocumentItem,
  FindingItem,
  NeedsHumanResponse,
  ProjectEntityItem,
  ProjectRuleResultItem,
  ProjectSummary,
  RulePackResponse,
} from '../lib/types';

interface AnalyticsPageProps {
  project: ProjectSummary;
  findings: FindingItem[];
  documents?: DocumentItem[];
  entities?: ProjectEntityItem[];
  onNavigate: (tab: string, findingId?: string) => void;
}

const TOOLTIP_STYLE = {
  backgroundColor: '#07111F',
  border: '1px solid #20334A',
  borderRadius: '6px',
  fontSize: '11px',
  color: '#EAF2F8',
};

function EmptyChartBox({ message }: { message: string }) {
  return (
    <div className="h-60 flex items-center justify-center bg-[#07111F] border border-[#162C46] rounded text-xs text-[#91A4B7] px-4 text-center">
      {message}
    </div>
  );
}

export function AnalyticsPage({
  project,
  findings,
  documents = [],
  entities = [],
  onNavigate,
}: AnalyticsPageProps) {
  const [rulePack, setRulePack] = useState<RulePackResponse | null>(null);
  const [needsHuman, setNeedsHuman] = useState<NeedsHumanResponse | null>(null);
  const [ruleResults, setRuleResults] = useState<ProjectRuleResultItem[]>([]);

  useEffect(() => {
    api.listRules().then(setRulePack).catch(() => {});
  }, []);

  useEffect(() => {
    if (!project.id) return;
    api.getNeedsHuman(project.id).then(setNeedsHuman).catch(() => {});
    api
      .getProjectRuleResults(project.id, project.latest_run?.id)
      .then((res) => setRuleResults(res.rule_results || []))
      .catch(() => setRuleResults([]));
  }, [project.id, project.latest_run?.id]);

  const inferredBounds = useMemo(() => {
    const starts: number[] = [];
    const ends: number[] = [];
    for (const ent of entities) {
      if (ent.chainage_start_m !== null) starts.push(ent.chainage_start_m);
      if (ent.chainage_end_m !== null) ends.push(ent.chainage_end_m);
    }
    for (const f of findings) {
      if (f.chainage_start_m !== null) starts.push(f.chainage_start_m);
      if (f.chainage_end_m !== null) ends.push(f.chainage_end_m);
    }
    const minS = starts.length > 0 ? Math.min(...starts) : 0;
    const maxE = ends.length > 0 ? Math.max(...ends) : minS + 10000;
    const s = project.start_chainage_m ?? minS;
    const e = project.end_chainage_m ?? (maxE > s ? maxE : s + 10000);
    return { startM: s, endM: e > s ? e : s + 10000 };
  }, [project.start_chainage_m, project.end_chainage_m, entities, findings]);

  const startM = inferredBounds.startM;
  const endM = inferredBounds.endM;

  // Chart 01 — Severity Distribution
  const severityData = useMemo(() => buildSeverityDistribution(findings), [findings]);

  // Chart 02 — Findings by Validation Rule
  const ruleData = useMemo(
    () => buildFindingsByRule(findings, rulePack),
    [findings, rulePack]
  );

  // Chart 03 — Chainage-Wise Findings
  const chainageSeries = useMemo(
    () => buildChainageFindingsSeries(findings, startM, endM, 10),
    [findings, startM, endM]
  );

  // Chart 04 — Findings by Infrastructure Entity
  const entityData = useMemo(
    () => buildEntityFindingsSeries(findings, entities),
    [findings, entities]
  );

  // Chart 05 — Cost-at-Risk Distribution
  const costData = useMemo(() => buildCostAtRiskSeries(findings), [findings]);

  // Chart 06 — Validation Pipeline
  const pipelineData = useMemo(
    () => buildValidationPipelineSeries(project, documents, findings, needsHuman, rulePack),
    [project, documents, findings, needsHuman, rulePack]
  );

  // Chart 07 — Document Processing Analytics
  const documentSeries = useMemo(
    () => buildDocumentProcessingSeries(documents),
    [documents]
  );

  // Chart 08 — Findings Status
  const statusSeries = useMemo(() => buildFindingsStatusSeries(findings), [findings]);

  const ruleOutcomes = project.latest_run?.summary?.counts?.rule_outcomes || {};
  const rulesList = rulePack?.rules || [];

  return (
    <div className="space-y-6">
      <div className="bg-[#101F32] border border-[#20334A] rounded-md p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-[#EAF2F8] flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[#16C7E8]" />
            Highway Intelligence &amp; Validation Analytics
          </h2>
          <p className="text-xs text-[#91A4B7] mt-1">
            All eight charts below are driven directly by persisted DPR validation findings, document processing states, entity links, and officer reviews.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('worklist')}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#0B1525] border border-[#20334A] hover:border-[#16C7E8] text-[#EAF2F8] text-xs font-medium rounded whitespace-nowrap shrink-0"
          >
            Inspect Worklist ({findings.length})
          </button>
          <button
            type="button"
            onClick={() => onNavigate('twin')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#16C7E8] text-[#07111F] text-xs font-semibold rounded hover:bg-[#38D4F0] whitespace-nowrap shrink-0"
          >
            <Layers className="w-3.5 h-3.5" />
            Open 3D Spatial Twin
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Row 1: Chart 01 (Severity Donut) + Chart 02 (Findings by Validation Rule) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 bg-[#101F32] border border-[#20334A] rounded-md p-5 space-y-3">
          <div>
            <h3 className="text-xs font-semibold text-[#EAF2F8]">
              01. Severity Distribution
            </h3>
            <p className="text-[11px] text-[#91A4B7] mt-0.5">
              Persisted discrepancy breakdown across Critical, Major, Minor, and Advisory tiers
            </p>
          </div>
          {findings.length === 0 ? (
            <EmptyChartBox message="No discrepancies recorded yet for this project." />
          ) : (
            <div className="h-64 bg-[#07111F] border border-[#162C46] rounded p-2">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={severityData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={82}
                    paddingAngle={3}
                  >
                    {severityData.map((entry) => (
                      <Cell key={entry.key} fill={entry.color} stroke="#07111F" strokeWidth={2} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Legend wrapperStyle={{ fontSize: '11px', color: '#EAF2F8' }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="lg:col-span-7 bg-[#101F32] border border-[#20334A] rounded-md p-5 space-y-3">
          <div>
            <h3 className="text-xs font-semibold text-[#EAF2F8]">
              02. Findings by Validation Rule
            </h3>
            <p className="text-[11px] text-[#91A4B7] mt-0.5">
              Deterministic rule triggers ranked by active discrepancy count
            </p>
          </div>
          {ruleData.length === 0 ? (
            <EmptyChartBox message="Run deterministic validation to populate per-rule discrepancy counts." />
          ) : (
            <div className="h-64 bg-[#07111F] border border-[#162C46] rounded p-2">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={ruleData}
                  layout="vertical"
                  margin={{ top: 8, right: 20, left: 16, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#162C46" horizontal={false} />
                  <XAxis
                    type="number"
                    allowDecimals={false}
                    tick={{ fill: '#91A4B7', fontSize: 11 }}
                  />
                  <YAxis
                    type="category"
                    dataKey="ruleId"
                    width={92}
                    tick={{ fill: '#16C7E8', fontSize: 11 }}
                  />
                  <Tooltip
                    contentStyle={TOOLTIP_STYLE}
                    formatter={(val) => [`${val} findings`, 'Count']}
                  />
                  <Bar dataKey="count" radius={[0, 4, 4, 0]}>
                    {ruleData.map((entry) => (
                      <Cell key={entry.ruleId} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Row 2: Chart 03 (Chainage-Wise Findings Area/Line) + Chart 04 (Findings by Infrastructure Entity) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 bg-[#101F32] border border-[#20334A] rounded-md p-5 space-y-3">
          <div>
            <h3 className="text-xs font-semibold text-[#EAF2F8]">
              03. Chainage-Wise Findings Distribution
            </h3>
            <p className="text-[11px] text-[#91A4B7] mt-0.5">
              Spatial density across Ch. {formatChainageDisplay(startM)} to {formatChainageDisplay(endM)}
            </p>
          </div>
          {findings.length === 0 ? (
            <EmptyChartBox message="No chainage-indexed discrepancies recorded yet." />
          ) : (
            <div className="h-64 bg-[#07111F] border border-[#162C46] rounded p-2">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chainageSeries} margin={{ top: 10, right: 16, left: -12, bottom: 4 }}>
                  <defs>
                    <linearGradient id="gradTotal" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#16C7E8" stopOpacity={0.45} />
                      <stop offset="95%" stopColor="#16C7E8" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="gradCrit" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#EF4444" stopOpacity={0.45} />
                      <stop offset="95%" stopColor="#EF4444" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#162C46" />
                  <XAxis dataKey="label" tick={{ fill: '#91A4B7', fontSize: 10 }} />
                  <YAxis allowDecimals={false} tick={{ fill: '#91A4B7', fontSize: 11 }} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Area
                    type="monotone"
                    dataKey="total"
                    name="Total Findings"
                    stroke="#16C7E8"
                    strokeWidth={2}
                    fill="url(#gradTotal)"
                  />
                  <Area
                    type="monotone"
                    dataKey="critical"
                    name="Critical"
                    stroke="#EF4444"
                    strokeWidth={2}
                    fill="url(#gradCrit)"
                  />
                  <Area
                    type="monotone"
                    dataKey="major"
                    name="Major"
                    stroke="#F97316"
                    strokeWidth={1.8}
                    fillOpacity={0}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-[#101F32] border border-[#20334A] rounded-md p-5 space-y-3">
          <div>
            <h3 className="text-xs font-semibold text-[#EAF2F8]">
              04. Findings by Infrastructure Entity
            </h3>
            <p className="text-[11px] text-[#91A4B7] mt-0.5">
              Supported extracted highway entity classes linked to discrepancies
            </p>
          </div>
          {entityData.length === 0 ? (
            <EmptyChartBox message="No entity links resolved for this project yet." />
          ) : (
            <div className="h-64 bg-[#07111F] border border-[#162C46] rounded p-2">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={entityData} margin={{ top: 10, right: 12, left: -12, bottom: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#162C46" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: '#91A4B7', fontSize: 10 }}
                    interval={0}
                    angle={-18}
                    textAnchor="end"
                    height={46}
                  />
                  <YAxis allowDecimals={false} tick={{ fill: '#91A4B7', fontSize: 11 }} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="findingLinks" name="Finding Links" radius={[4, 4, 0, 0]}>
                    {entityData.map((entry) => (
                      <Cell key={entry.kind} fill={entry.color} />
                    ))}
                  </Bar>
                  <Bar
                    dataKey="resolvedEntities"
                    name="Extracted Entities"
                    fill="#334155"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Row 3: Chart 05 (Cost-at-Risk Distribution) + Chart 06 (Validation Pipeline) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 bg-[#101F32] border border-[#20334A] rounded-md p-5 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-[#EAF2F8] flex items-center gap-1.5">
                <IndianRupee className="w-3.5 h-3.5 text-[#14B8A6]" />
                05. Indicative Cost-at-Risk Exposure (₹ Lakhs)
              </h3>
              <p className="text-[11px] text-[#91A4B7] mt-0.5">
                Indicative BOQ/cost band by severity — unmapped findings omitted, not verified financial loss
              </p>
            </div>
            <div className="text-right font-mono tabular-nums text-[11px] text-[#EAF2F8]">
              {costData.mappedCount > 0
                ? `${formatInr(costData.totalLow)} – ${formatInr(costData.totalHigh)}`
                : 'No linked cost band'}
            </div>
          </div>

          {costData.mappedCount === 0 ? (
            <EmptyChartBox message="No workbook cost cells are linked to active findings." />
          ) : (
            <div className="h-60 bg-[#07111F] border border-[#162C46] rounded p-2">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={costData.bySeverity} margin={{ top: 10, right: 14, left: -8, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#162C46" vertical={false} />
                  <XAxis dataKey="name" tick={{ fill: '#91A4B7', fontSize: 11 }} />
                  <YAxis tick={{ fill: '#91A4B7', fontSize: 11 }} />
                  <Tooltip
                    contentStyle={TOOLTIP_STYLE}
                    formatter={(val) => [`₹ ${val} L`, '']}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="lowLakhs" name="Low Band (₹ L)" fill="#14B8A6" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="highLakhs" name="High Band (₹ L)" fill="#F97316" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="lg:col-span-6 bg-[#101F32] border border-[#20334A] rounded-md p-5 space-y-3">
          <div>
            <h3 className="text-xs font-semibold text-[#EAF2F8]">
              06. Validation Pipeline &amp; Five-State Outcomes
            </h3>
            <p className="text-[11px] text-[#91A4B7] mt-0.5">
              Processed documents, deterministic rules checked, consistent passes, discrepancies, and human abstentions
            </p>
          </div>
          <div className="h-60 bg-[#07111F] border border-[#162C46] rounded p-2">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={pipelineData} margin={{ top: 10, right: 14, left: -12, bottom: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#162C46" vertical={false} />
                <XAxis
                  dataKey="stage"
                  tick={{ fill: '#91A4B7', fontSize: 10 }}
                  interval={0}
                  angle={-14}
                  textAnchor="end"
                  height={42}
                />
                <YAxis allowDecimals={false} tick={{ fill: '#91A4B7', fontSize: 11 }} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="count" name="Count" radius={[4, 4, 0, 0]}>
                  {pipelineData.map((entry) => (
                    <Cell key={entry.stage} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Row 4: Chart 07 (Document Processing Analytics) + Chart 08 (Findings Review Status) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 bg-[#101F32] border border-[#20334A] rounded-md p-5 space-y-3">
          <div>
            <h3 className="text-xs font-semibold text-[#EAF2F8] flex items-center gap-1.5">
              <FileCheck2 className="w-3.5 h-3.5 text-[#16C7E8]" />
              07. Document Processing Analytics ({documents.length} DPR files)
            </h3>
            <p className="text-[11px] text-[#91A4B7] mt-0.5">
              Uploaded package inventory across parsing, classification, text-layer checks, and failures
            </p>
          </div>
          {documents.length === 0 ? (
            <EmptyChartBox message="No DPR documents uploaded in this project yet." />
          ) : (
            <div className="h-60 bg-[#07111F] border border-[#162C46] rounded p-2">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={documentSeries} margin={{ top: 10, right: 16, left: -12, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#162C46" vertical={false} />
                  <XAxis dataKey="stage" tick={{ fill: '#91A4B7', fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fill: '#91A4B7', fontSize: 11 }} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Bar dataKey="count" name="Documents" radius={[4, 4, 0, 0]}>
                    {documentSeries.map((entry) => (
                      <Cell key={entry.stage} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-[#101F32] border border-[#20334A] rounded-md p-5 space-y-3">
          <div>
            <h3 className="text-xs font-semibold text-[#EAF2F8]">
              08. Officer Review &amp; Findings Status
            </h3>
            <p className="text-[11px] text-[#91A4B7] mt-0.5">
              Human-in-the-loop disposition across pending, under review, accepted, and rejected decisions
            </p>
          </div>
          {findings.length === 0 ? (
            <EmptyChartBox message="No findings available to track officer review disposition." />
          ) : (
            <div className="h-60 bg-[#07111F] border border-[#162C46] rounded p-2">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={statusSeries}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={48}
                    outerRadius={76}
                    paddingAngle={3}
                  >
                    {statusSeries.map((entry) => (
                      <Cell key={entry.key} fill={entry.color} stroke="#07111F" strokeWidth={2} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Preserved Deterministic Rule Pack Validation Coverage Matrix */}
      <div className="bg-[#101F32] border border-[#20334A] rounded-md overflow-hidden">
        <div className="px-4 py-3 border-b border-[#162C46] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#14B8A6]" />
            <h3 className="text-xs font-semibold text-[#EAF2F8]">
              Deterministic Rule Pack Validation Coverage
            </h3>
          </div>
          <span className="text-[11px] font-mono text-[#91A4B7] tabular-nums">
            {Object.entries(ruleOutcomes)
              .map(([k, v]) => `${k}: ${v}`)
              .join(' · ') || 'Awaiting run outcomes'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#07111F] border-b border-[#162C46] text-[#91A4B7] font-medium">
                <th className="py-2.5 px-3">Rule ID</th>
                <th className="py-2.5 px-3">Check Title</th>
                <th className="py-2.5 px-3">Applies To</th>
                <th className="py-2.5 px-3">Latest Run Outcome</th>
                <th className="py-2.5 px-3 text-right">Discrepancies in Run</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#13263E]">
              {rulesList.map((rule) => {
                const count = findings.filter((f) => f.rule_id === rule.id).length;
                const rr = ruleResults.find((item) => item.rule_id === rule.id);
                const outcome = rr?.outcome;
                const outcomeColor =
                  outcome === 'potential_discrepancy'
                    ? 'text-[#F59E0B]'
                    : outcome === 'consistent'
                      ? 'text-[#14B8A6]'
                      : outcome === 'insufficient_evidence' || outcome === 'manual_verification_required'
                        ? 'text-[#FCD34D]'
                        : 'text-[#91A4B7]';
                return (
                  <tr key={rule.id} className="hover:bg-[#12243A]/60">
                    <td className="py-2.5 px-3 font-mono font-semibold text-[#16C7E8] whitespace-nowrap">
                      {rule.id}
                    </td>
                    <td className="py-2.5 px-3 text-[#EAF2F8]">{rule.title}</td>
                    <td className="py-2.5 px-3 font-mono text-[#91A4B7]">
                      {rule.applies_to.join(', ')}
                    </td>
                    <td className={`py-2.5 px-3 font-mono text-[11px] ${outcomeColor}`}>
                      {outcome ? outcome.replace(/_/g, ' ') : 'not run'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#EAF2F8]">
                      {count}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
