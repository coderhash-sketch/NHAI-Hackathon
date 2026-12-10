import { useEffect, useState } from 'react';
import { Download, PlayCircle, AlertCircle } from 'lucide-react';
import { api, apiFetchBlob } from '../lib/api';
import { formatReviewStatus } from '../lib/format';
import type { AuthUser, EvaluationState, FindingItem, ProjectSummary } from '../lib/types';

interface ReportsEvalPageProps {
  project: ProjectSummary;
  findings: FindingItem[];
  user: AuthUser;
}

export function ReportsEvalPage({ project, findings, user }: ReportsEvalPageProps) {
  const [evalState, setEvalState] = useState<EvaluationState | null>(null);
  const [runningEval, setRunningEval] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const [includeNeedsHuman, setIncludeNeedsHuman] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const canRunEval = user.role === 'admin' || user.role === 'analyst';

  useEffect(() => {
    api
      .getEvaluation(project.id)
      .then(setEvalState)
      .catch(() => {});
  }, [project.id]);

  async function handleExport(format: 'pdf' | 'csv' | 'json') {
    setExporting(format);
    setError(null);
    try {
      const created = await api.createExport(project.id, {
        run_id: project.latest_run?.id,
        format,
        include_needs_human: includeNeedsHuman,
      });
      const blob = await apiFetchBlob(`/exports/${created.export_id}`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = created.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExporting(null);
    }
  }

  async function handleRunEvaluation() {
    setRunningEval(true);
    setError(null);
    try {
      const res = await api.runEvaluation(project.id);
      setEvalState({ status: 'measured', id: res.id, metrics: res.metrics });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Evaluation failed.');
    } finally {
      setRunningEval(false);
    }
  }

  const sevCounts = {
    critical: findings.filter((f) => f.severity === 'critical').length,
    major: findings.filter((f) => f.severity === 'major').length,
    minor: findings.filter((f) => f.severity === 'minor').length,
    advisory: findings.filter((f) => f.severity === 'advisory').length,
  };

  const statusCounts = {
    pending_review: findings.filter((f) => f.status === 'pending_review').length,
    accepted: findings.filter((f) => f.status === 'accepted').length,
    rejected: findings.filter((f) => f.status === 'rejected').length,
    needs_correction: findings.filter((f) => f.status === 'needs_correction').length,
    commented: findings.filter((f) => f.status === 'commented').length,
  };

  const metrics = evalState?.metrics;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 bg-[#101F32] border border-[#20334A] rounded-md p-5">
        <div>
          <h2 className="text-base font-bold text-[#EAF2F8]">Appraisal Reports &amp; Evaluation</h2>
          <p className="text-xs text-[#91A4B7] mt-0.5">
            Exports clearly separate machine-generated observations from officer-verified decisions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-1.5 text-xs text-[#C2D1DF]">
            <input
              type="checkbox"
              checked={includeNeedsHuman}
              onChange={(e) => setIncludeNeedsHuman(e.target.checked)}
              className="accent-[#16C7E8]"
            />
            Include Needs-Human Queue
          </label>
          {(['pdf', 'csv', 'json'] as const).map((fmt) => (
            <button
              key={fmt}
              type="button"
              disabled={!project.latest_run || exporting !== null}
              onClick={() => void handleExport(fmt)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#12243A] border border-[#24446B] text-[#EAF2F8] text-xs font-medium rounded hover:border-[#16C7E8] disabled:opacity-50 uppercase whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-[#16C7E8]" />
              {exporting === fmt ? `Exporting ${fmt}...` : `Export ${fmt}`}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-3 bg-[#EF4444]/10 border border-[#EF4444]/40 rounded text-xs text-[#FCA5A5]">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-[#101F32] border border-[#20334A] rounded-md p-4">
          <h3 className="text-xs font-semibold text-[#EAF2F8] mb-3">
            Machine-Generated Potential Discrepancies by Severity
          </h3>
          <div className="grid grid-cols-4 gap-2 text-center font-mono tabular-nums">
            <div className="p-2.5 bg-[#EF4444]/10 border border-[#EF4444]/35 rounded">
              <div className="text-[11px] text-[#FCA5A5]">Critical</div>
              <div className="text-lg font-bold text-[#EAF2F8]">{sevCounts.critical}</div>
            </div>
            <div className="p-2.5 bg-[#F59E0B]/10 border border-[#F59E0B]/35 rounded">
              <div className="text-[11px] text-[#FDBA74]">Major</div>
              <div className="text-lg font-bold text-[#EAF2F8]">{sevCounts.major}</div>
            </div>
            <div className="p-2.5 bg-[#FBBF24]/10 border border-[#FBBF24]/35 rounded">
              <div className="text-[11px] text-[#FDE68A]">Minor</div>
              <div className="text-lg font-bold text-[#EAF2F8]">{sevCounts.minor}</div>
            </div>
            <div className="p-2.5 bg-[#16C7E8]/10 border border-[#16C7E8]/35 rounded">
              <div className="text-[11px] text-[#67E8F9]">Advisory</div>
              <div className="text-lg font-bold text-[#EAF2F8]">{sevCounts.advisory}</div>
            </div>
          </div>
        </div>

        <div className="bg-[#101F32] border border-[#20334A] rounded-md p-4">
          <h3 className="text-xs font-semibold text-[#EAF2F8] mb-3">Officer Verification Breakdown</h3>
          <div className="grid grid-cols-5 gap-2 text-center font-mono tabular-nums text-xs">
            {(Object.entries(statusCounts) as Array<[string, number]>).map(([k, v]) => (
              <div key={k} className="p-2 bg-[#07111F] border border-[#162C46] rounded">
                <div className="text-[10px] text-[#91A4B7] truncate">{formatReviewStatus(k)}</div>
                <div className="text-base font-bold text-[#EAF2F8] mt-0.5">{v}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Blind Error-Injection & Extraction Accuracy Evaluation */}
      <div className="bg-[#101F32] border border-[#20334A] rounded-md p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#EAF2F8]">
              Blind Error-Injection &amp; Extraction Evaluation
            </h3>
            <p className="text-xs text-[#91A4B7] mt-0.5">
              Measures precision/recall against actual injected mutations (transposed digits, gaps, unit swaps, tampered totals, swapped TCS) on synthetic fixtures.
            </p>
          </div>
          {canRunEval && (
            <button
              type="button"
              disabled={runningEval}
              onClick={() => void handleRunEvaluation()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#14B8A6] text-[#07111F] text-xs font-semibold rounded hover:bg-[#2DD4BF] disabled:opacity-50 whitespace-nowrap"
            >
              <PlayCircle className="w-3.5 h-3.5" />
              {runningEval ? 'Running Benchmark...' : 'Run Evaluation Harness'}
            </button>
          )}
        </div>

        {!metrics ? (
          <div className="p-4 bg-[#07111F] border border-[#162C46] rounded text-xs text-[#91A4B7] flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-[#16C7E8] shrink-0" />
            <span>
              Evaluation metrics: <strong className="text-[#EAF2F8]">Not yet measured</strong>. Run the
              evaluation harness to compute reproducible precision, recall, extraction accuracy, and runtime.
            </span>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3 font-mono tabular-nums">
              <div className="p-3 bg-[#07111F] border border-[#162C46] rounded">
                <div className="text-[11px] text-[#91A4B7]">Overall Precision</div>
                <div className="text-lg font-bold text-[#16C7E8]">
                  {metrics.blind_injection.overall_precision !== null
                    ? `${(metrics.blind_injection.overall_precision * 100).toFixed(1)}%`
                    : 'Not measured'}
                </div>
              </div>
              <div className="p-3 bg-[#07111F] border border-[#162C46] rounded">
                <div className="text-[11px] text-[#91A4B7]">Overall Recall</div>
                <div className="text-lg font-bold text-[#14B8A6]">
                  {metrics.blind_injection.overall_recall !== null
                    ? `${(metrics.blind_injection.overall_recall * 100).toFixed(1)}%`
                    : 'Not measured'}
                </div>
              </div>
              <div className="p-3 bg-[#07111F] border border-[#162C46] rounded">
                <div className="text-[11px] text-[#91A4B7]">Extraction Value Acc.</div>
                <div className="text-lg font-bold text-[#EAF2F8]">
                  {(metrics.extraction_sample.value_accuracy * 100).toFixed(1)}%
                </div>
              </div>
              <div className="p-3 bg-[#07111F] border border-[#162C46] rounded">
                <div className="text-[11px] text-[#91A4B7]">Evidence Location Acc.</div>
                <div className="text-lg font-bold text-[#EAF2F8]">
                  {(metrics.evidence_location_accuracy * 100).toFixed(1)}%
                </div>
              </div>
              <div className="p-3 bg-[#07111F] border border-[#162C46] rounded">
                <div className="text-[11px] text-[#91A4B7]">Total Benchmark Runtime</div>
                <div className="text-lg font-bold text-[#EAF2F8]">
                  {metrics.total_benchmark_runtime_ms} ms
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
                <thead>
                  <tr className="bg-[#07111F] border-b border-[#162C46] text-[#91A4B7]">
                    <th className="py-2 px-3">Rule</th>
                    <th className="py-2 px-3 text-right">Samples</th>
                    <th className="py-2 px-3 text-right">TP</th>
                    <th className="py-2 px-3 text-right">FP</th>
                    <th className="py-2 px-3 text-right">TN</th>
                    <th className="py-2 px-3 text-right">FN</th>
                    <th className="py-2 px-3 text-right">Precision</th>
                    <th className="py-2 px-3 text-right">Recall</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#13263E] text-[#C2D1DF]">
                  {metrics.blind_injection.per_rule.map((r) => (
                    <tr key={r.rule_id} className="hover:bg-[#12243A]/60">
                      <td className="py-2 px-3 font-semibold text-[#16C7E8]">{r.rule_id}</td>
                      <td className="py-2 px-3 text-right">{r.sample_count}</td>
                      <td className="py-2 px-3 text-right">{r.tp}</td>
                      <td className="py-2 px-3 text-right">{r.fp}</td>
                      <td className="py-2 px-3 text-right">{r.tn}</td>
                      <td className="py-2 px-3 text-right">{r.fn}</td>
                      <td className="py-2 px-3 text-right text-[#EAF2F8]">
                        {r.precision !== null ? `${(r.precision * 100).toFixed(1)}%` : '—'}
                      </td>
                      <td className="py-2 px-3 text-right text-[#EAF2F8]">
                        {r.recall !== null ? `${(r.recall * 100).toFixed(1)}%` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="text-[11px] text-[#91A4B7]">
              Scope: {metrics.fixture_scope} · Manual real-sample review: {metrics.manual_real_sample_review}
            </div>
          </div>
        )}
      </div>

      <div className="bg-[#101F32] border border-[#20334A] rounded-md p-4 text-xs text-[#91A4B7] space-y-1.5">
        <h3 className="font-semibold text-[#EAF2F8]">Known Prototype Limitations</h3>
        <div>· Decision support only — no automated engineering certification or sign-off.</div>
        <div>· Scanned image-only PDFs without a text layer are flagged for manual verification (OCR is not run by default).</div>
        <div>· Drawing ingestion extracts embedded text only; geometric/CAD cross-section interpretation is excluded.</div>
        <div>· Width plausibility (R-B04) abstains unless explicit section-type width specifications appear in supplied documents.</div>
      </div>
    </div>
  );
}
