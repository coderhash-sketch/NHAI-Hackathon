import { lazy, Suspense, useState } from 'react';
import {
  Upload,
  Play,
  ArrowRight,
  Sparkles,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Compass,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatChainageDisplay, formatTimestamp } from '../lib/format';
import type { AuthUser, FindingItem, ProjectEntityItem, ProjectSummary } from '../lib/types';
import { ChainageStrip } from '../components/chainage/ChainageStrip';
import { LoadingFallback } from '../components/3d/LoadingFallback';
import { InfrastructureGallery } from '../components/media/InfrastructureGallery';

const LazyCorridorTwinCanvas = lazy(() =>
  import('../components/3d/CorridorTwinCanvas').then((m) => ({ default: m.CorridorTwinCanvas }))
);

interface OverviewPageProps {
  project: ProjectSummary;
  findings: FindingItem[];
  entities?: ProjectEntityItem[];
  user: AuthUser;
  loading: boolean;
  onRefresh: (overrideProjectId?: string) => Promise<void>;
  onNavigate: (tab: string, findingId?: string) => void;
}

const PIPELINE_STEPS = [
  { key: 'inventory', label: '01. Inventory' },
  { key: 'parse', label: '02. Parse' },
  { key: 'normalise', label: '03. Normalise' },
  { key: 'resolve', label: '04. Resolve' },
  { key: 'validate', label: '05. Validate' },
  { key: 'rank', label: '06. Rank & Link' },
];

export function OverviewPage({
  project,
  findings,
  entities = [],
  user,
  loading,
  onRefresh,
  onNavigate,
}: OverviewPageProps) {
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const canProcess = user.role === 'admin' || user.role === 'analyst';
  const latestRun = project.latest_run;

  const sevCounts = {
    critical: findings.filter((f) => f.severity === 'critical').length,
    major: findings.filter((f) => f.severity === 'major').length,
    minor: findings.filter((f) => f.severity === 'minor').length,
    advisory: findings.filter((f) => f.severity === 'advisory').length,
  };

  async function handleRunValidation() {
    setBusy(true);
    setActionError(null);
    try {
      await api.startRun(project.id);
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Validation run failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleLoadSyntheticDemo() {
    setBusy(true);
    setActionError(null);
    try {
      await api.loadSyntheticDemo(project.id);
      await onRefresh();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Failed to load synthetic NH-753B package.'
      );
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-[360px] bg-[#101F32] border border-[#20334A] rounded-md animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-24 bg-[#101F32] border border-[#20334A] rounded-md animate-pulse"
            />
          ))}
        </div>
      </div>
    );
  }

  const startStr = formatChainageDisplay(project.start_chainage_m);
  const endStr = formatChainageDisplay(project.end_chainage_m);

  const chainageCandidatesStart: number[] = [];
  const chainageCandidatesEnd: number[] = [];
  for (const ent of entities) {
    if (ent.chainage_start_m !== null) chainageCandidatesStart.push(ent.chainage_start_m);
    if (ent.chainage_end_m !== null) chainageCandidatesEnd.push(ent.chainage_end_m);
  }
  for (const f of findings) {
    if (f.chainage_start_m !== null) chainageCandidatesStart.push(f.chainage_start_m);
    if (f.chainage_end_m !== null) chainageCandidatesEnd.push(f.chainage_end_m);
  }
  const fallbackStartM = chainageCandidatesStart.length > 0 ? Math.min(...chainageCandidatesStart) : 0;
  const fallbackEndM = chainageCandidatesEnd.length > 0 ? Math.max(...chainageCandidatesEnd) : fallbackStartM + 10000;
  const twinStartM = project.start_chainage_m ?? fallbackStartM;
  const twinEndM = project.end_chainage_m ?? (fallbackEndM > twinStartM ? fallbackEndM : twinStartM + 10000);

  return (
    <div className="space-y-6">
      {/* Phase 3 Top Cinematic 3D Infrastructure Command Header */}
      <section className="relative bg-[#101F32] border border-[#20334A] rounded-md overflow-hidden">
        <div className="relative h-[380px] w-full bg-[#07111F]">
          <Suspense fallback={<LoadingFallback compact title="Loading 3D Corridor Command Scene..." />}>
            <LazyCorridorTwinCanvas
              startM={twinStartM}
              endM={twinEndM}
              findings={findings}
              entities={entities}
              layers={{
                carriageway: true,
                structures: true,
                interchanges: true,
                entities: true,
                discrepancies: true,
              }}
              selectedFindingId={null}
              activeChainageM={null}
              cameraPosition={[42, 22, 50]}
              minDistance={16}
              maxDistance={135}
              autoRotate={false}
              compactFallback={true}
              className="w-full h-full"
              onSelectFinding={(f) => onNavigate('finding', f.id)}
              onSelectChainage={() => {}}
            />
          </Suspense>

          {/* Left Scrim for crisp typography contrast */}
          <div
            className="absolute inset-y-0 left-0 w-full lg:w-[58%] bg-gradient-to-r from-[#07111F]/95 via-[#07111F]/70 to-transparent pointer-events-none z-10"
            aria-hidden="true"
          />

          {/* Cinematic Project Telemetry Banner */}
          <div className="absolute inset-0 z-20 p-6 flex flex-col justify-between pointer-events-none">
            <div className="max-w-xl space-y-2.5 pointer-events-auto">
              <div className="text-xs font-mono text-[#16C7E8] tracking-wide">
                PRAGATI · Infrastructure Command Centre
              </div>
              <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-[#EAF2F8]">
                {project.project_code} DPR ASSURANCE
              </h1>
              <div className="text-xs text-[#C2D1DF] space-y-1">
                <div>
                  <span className="text-[#91A4B7]">Project corridor: </span>
                  <span className="text-[#EAF2F8] font-medium">
                    {project.highway_name || 'Corridor scope pending extraction'}
                  </span>
                </div>
                <div className="font-mono tabular-nums">
                  <span className="text-[#91A4B7]">Chainage: </span>
                  <span className="text-[#16C7E8]">
                    {startStr} to {endStr}
                  </span>
                  {project.start_chainage_m !== null && project.end_chainage_m !== null && (
                    <span className="text-[#91A4B7]">
                      {' '}
                      ({(project.end_chainage_m - project.start_chainage_m).toLocaleString('en-IN')} m)
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pointer-events-auto">
              <div className="flex flex-wrap items-center gap-2">
                {project.counts.documents === 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleLoadSyntheticDemo()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#14B8A6] text-[#07111F] text-xs font-semibold rounded hover:bg-[#2DD4BF] disabled:opacity-50 whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {busy ? 'Generating & Running...' : 'Load Synthetic NH-753B Package'}
                  </button>
                )}
                {canProcess && (
                  <>
                    <button
                      type="button"
                      onClick={() => onNavigate('upload')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#101F32]/95 border border-[#20334A] text-[#EAF2F8] text-xs font-medium rounded hover:border-[#16C7E8] whitespace-nowrap"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Upload Package
                    </button>
                    <button
                      type="button"
                      disabled={busy || project.counts.documents === 0}
                      onClick={() => void handleRunValidation()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#16C7E8] text-[#07111F] text-xs font-semibold rounded hover:bg-[#38D4F0] disabled:opacity-50 whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5" />
                      {busy ? 'Validating...' : 'Run Validation'}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => onNavigate('worklist')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#101F32]/95 border border-[#20334A] text-[#EAF2F8] text-xs font-medium rounded hover:border-[#16C7E8] whitespace-nowrap"
                >
                  Open Findings
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('twin')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#101F32]/95 border border-[#20334A] text-[#16C7E8] text-xs font-medium rounded hover:border-[#16C7E8] whitespace-nowrap"
                >
                  <Compass className="w-3.5 h-3.5" />
                  Digital Twin
                </button>
              </div>

              <span className="text-[11px] font-mono text-[#91A4B7] bg-[#07111F]/90 border border-[#20334A] px-2.5 py-1 rounded">
                Illustrative Corridor Model · Click beacons to inspect evidence
              </span>
            </div>
          </div>
        </div>
      </section>

      {actionError && (
        <div className="p-3 bg-[#EF4444]/10 border border-[#EF4444]/40 rounded-md text-xs text-[#FCA5A5] flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {latestRun?.error_summary && (
        <div className="p-3 bg-[#F59E0B]/10 border border-[#F59E0B]/40 rounded-md text-xs text-[#FCD34D] flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>Run limitations: {latestRun.error_summary}</span>
        </div>
      )}

      {/* Preserved 4 Functional KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#101F32] border border-[#20334A] rounded-md p-4">
          <div className="text-xs text-[#91A4B7]">Documents Inventoried</div>
          <div className="text-2xl font-bold text-[#EAF2F8] font-mono tabular-nums mt-1">
            {project.counts.documents}
          </div>
          <div className="text-[11px] text-[#91A4B7] mt-1">PDF schedules, drawings &amp; workbooks</div>
        </div>

        <div className="bg-[#101F32] border border-[#20334A] rounded-md p-4">
          <div className="text-xs text-[#91A4B7]">Source-Grounded Facts</div>
          <div className="text-2xl font-bold text-[#16C7E8] font-mono tabular-nums mt-1">
            {project.counts.facts}
          </div>
          <div className="text-[11px] text-[#91A4B7] mt-1">Retaining page/cell locators</div>
        </div>

        <div className="bg-[#101F32] border border-[#20334A] rounded-md p-4">
          <div className="text-xs text-[#91A4B7]">Potential Discrepancies</div>
          <div className="text-2xl font-bold text-[#F59E0B] font-mono tabular-nums mt-1">
            {project.counts.potential_discrepancies}
          </div>
          <div className="text-[11px] text-[#91A4B7] mt-1">
            {findings.filter((f) => f.cost_at_risk !== null).length > 0
              ? `${findings.filter((f) => f.cost_at_risk !== null).length} linked to traceable BOQ cost`
              : 'Pending officer verification'}
          </div>
        </div>

        <div className="bg-[#101F32] border border-[#20334A] rounded-md p-4">
          <div className="text-xs text-[#91A4B7]">Needs Human Attention</div>
          <div className="text-2xl font-bold text-[#14B8A6] font-mono tabular-nums mt-1">
            {project.counts.needs_human}
          </div>
          <div className="text-[11px] text-[#91A4B7] mt-1">Abstentions &amp; ambiguous entity links</div>
        </div>
      </div>

      {project.counts.documents === 0 ? (
        <div className="bg-[#101F32] border border-[#20334A] rounded-md p-8 text-center">
          <h3 className="text-sm font-semibold text-[#EAF2F8]">No DPR Package Uploaded Yet</h3>
          <p className="text-xs text-[#91A4B7] max-w-lg mx-auto mt-2">
            Upload your DPR PDF schedules, drawings, and Excel cost workbooks on the Upload &amp; Inventory screen,
            or load the synthetic NH-753B test package to run the full deterministic pipeline end to end.
          </p>
        </div>
      ) : (
        <>
          {/* Horizontal Engineering Workflow + Severity Distribution */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-8 bg-[#101F32] border border-[#20334A] rounded-md p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div>
                  <h3 className="text-xs font-semibold text-[#EAF2F8]">
                    Deterministic Engineering Assurance Workflow
                  </h3>
                  <p className="text-[11px] text-[#91A4B7] mt-0.5">
                    Sequential pipeline stages from ingestion through deterministic rule verification
                  </p>
                </div>
                {latestRun ? (
                  <span className="text-[11px] font-mono text-[#91A4B7] tabular-nums">
                    Run {latestRun.id.slice(0, 8)} · Pack v{latestRun.rule_pack_version} ·{' '}
                    {formatTimestamp(latestRun.completed_at || latestRun.started_at)}
                  </span>
                ) : (
                  <span className="text-[11px] text-[#91A4B7]">Awaiting validation run</span>
                )}
              </div>

              <div className="relative flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
                {PIPELINE_STEPS.map((st, idx) => {
                  const state =
                    latestRun?.summary?.stages?.[st.key] ||
                    (st.key === 'inventory' ? 'completed' : 'pending');
                  const done = state === 'completed';
                  const partial = state === 'partial';
                  return (
                    <div key={st.key} className="flex-1 flex items-center gap-2">
                      <div
                        className={`flex-1 p-3 rounded border text-xs ${
                          done
                            ? 'bg-[#14B8A6]/10 border-[#14B8A6]/45 text-[#EAF2F8]'
                            : partial
                              ? 'bg-[#F59E0B]/10 border-[#F59E0B]/45 text-[#FCD34D]'
                              : 'bg-[#07111F] border-[#20334A] text-[#91A4B7]'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 font-medium">
                          {done ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#14B8A6] shrink-0" />
                          ) : (
                            <Clock className="w-3.5 h-3.5 text-[#91A4B7] shrink-0" />
                          )}
                          <span className="truncate">{st.label}</span>
                        </div>
                        <div className="text-[10px] mt-1 font-mono text-[#91A4B7]">{state}</div>
                      </div>
                      {idx < PIPELINE_STEPS.length - 1 && (
                        <div
                          className="hidden sm:block w-3 h-px bg-[#20334A] shrink-0"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-4 bg-[#101F32] border border-[#20334A] rounded-md p-5">
              <h3 className="text-xs font-semibold text-[#EAF2F8] mb-3">Severity Distribution</h3>
              <div className="space-y-2 text-xs">
                <div className="flex justify-between py-1.5 border-b border-[#20334A]">
                  <span className="text-[#FCA5A5] font-medium">Critical</span>
                  <span className="font-mono tabular-nums font-semibold text-[#EAF2F8]">
                    {sevCounts.critical}
                  </span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-[#20334A]">
                  <span className="text-[#FDBA74] font-medium">Major</span>
                  <span className="font-mono tabular-nums font-semibold text-[#EAF2F8]">
                    {sevCounts.major}
                  </span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-[#20334A]">
                  <span className="text-[#FDE68A] font-medium">Minor</span>
                  <span className="font-mono tabular-nums font-semibold text-[#EAF2F8]">
                    {sevCounts.minor}
                  </span>
                </div>
                <div className="flex justify-between py-1.5">
                  <span className="text-[#67E8F9] font-medium">Advisory</span>
                  <span className="font-mono tabular-nums font-semibold text-[#EAF2F8]">
                    {sevCounts.advisory}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <ChainageStrip
            startM={project.start_chainage_m ?? twinStartM}
            endM={project.end_chainage_m ?? twinEndM}
            findings={findings}
            onSelectFinding={(id) => onNavigate('finding', id)}
          />
        </>
      )}

      {/* Indian Infrastructure Visual Media Showcase */}
      <InfrastructureGallery projectCode={project.project_code} />
    </div>
  );
}
