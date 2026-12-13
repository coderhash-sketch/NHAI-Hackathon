import { useEffect, useState } from 'react';
import { Download, PlayCircle, AlertCircle, History, FileSpreadsheet, FileText } from 'lucide-react';
import { api, apiFetchBlob } from '../lib/api';
import {
  formatChainageDisplay,
  formatDocType,
  formatFileSize,
  formatRealDataClassification,
  formatReviewStatus,
  formatTimestamp,
} from '../lib/format';
import type {
  AuthUser,
  DocumentItem,
  EvaluationHistoryItem,
  EvaluationState,
  FindingItem,
  ProjectSummary,
} from '../lib/types';

interface ReportsEvalPageProps {
  project: ProjectSummary;
  documents?: DocumentItem[];
  findings: FindingItem[];
  user: AuthUser;
}

export function ReportsEvalPage({
  project,
  documents = [],
  findings,
  user,
}: ReportsEvalPageProps) {
  const [evalState, setEvalState] = useState<EvaluationState | null>(null);
  const [history, setHistory] = useState<EvaluationHistoryItem[]>([]);
  const [runningEval, setRunningEval] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const [includeNeedsHuman, setIncludeNeedsHuman] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const canRunEval = user.role === 'admin' || user.role === 'analyst';

  async function loadEvalData() {
    try {
      const [latest, hist] = await Promise.all([
        api.getEvaluation(project.id),
        api.getEvaluationHistory(project.id),
      ]);
      setEvalState(latest);
      setHistory(hist.history || []);
    } catch {
      // ignore initial empty load errors
    }
  }

  useEffect(() => {
    void loadEvalData();
  }, [project.id, project.latest_run?.id]);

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

  async function handleEvalExport(format: 'pdf' | 'csv') {
    setExporting(`eval_${format}`);
    setError(null);
    try {
      const created = await api.exportEvaluationReport(project.id, format);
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
      setError(err instanceof Error ? err.message : 'Evaluation export failed.');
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
      const hist = await api.getEvaluationHistory(project.id);
      setHistory(hist.history || []);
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
    further_verification_requested: findings.filter(
      (f) => f.status === 'further_verification_requested'
    ).length,
    resolved: findings.filter((f) => f.status === 'resolved').length,
    commented: findings.filter((f) => f.status === 'commented').length,
  };

  const metrics = evalState?.metrics;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 bg-[#101F32] border border-[#20334A] rounded-md p-5">
        <div>
          <h2 className="text-base font-bold text-[#EAF2F8]">
            Appraisal Reports, Validation Accuracy &amp; Testing Centre
          </h2>
          <p className="text-xs text-[#91A4B7] mt-0.5">
            Exports clearly separate machine-generated observations from officer-verified decisions and real-data classifications.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-xs text-[#C2D1DF] mr-1">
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
              {exporting === fmt ? `Exporting ${fmt}...` : `Assurance ${fmt}`}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-3 bg-[#EF4444]/10 border border-[#EF4444]/40 rounded text-xs text-[#FCA5A5]">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 bg-[#101F32] border border-[#20334A] rounded-md p-4">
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

        <div className="lg:col-span-7 bg-[#101F32] border border-[#20334A] rounded-md p-4">
          <h3 className="text-xs font-semibold text-[#EAF2F8] mb-3">
            Officer Verification &amp; Disposition Breakdown
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-2 text-center font-mono tabular-nums text-xs">
            {(Object.entries(statusCounts) as Array<[string, number]>).map(([k, v]) => (
              <div key={k} className="p-2 bg-[#07111F] border border-[#162C46] rounded">
                <div className="text-[10px] text-[#91A4B7] truncate" title={formatReviewStatus(k)}>
                  {formatReviewStatus(k)}
                </div>
                <div className="text-base font-bold text-[#EAF2F8] mt-0.5">{v}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Active DPR Package & Generated Documents Summary */}
      <div className="bg-[#101F32] border border-[#20334A] rounded-md overflow-hidden">
        <div className="px-4 py-3 border-b border-[#162C46] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-[#EAF2F8]">
              Generated DPR Package &amp; Document Report Summary — {project.name} ({project.project_code})
            </h3>
            <p className="text-[11px] text-[#91A4B7] mt-0.5 font-mono">
              Corridor: {project.highway_name || '—'} · Ch. {formatChainageDisplay(project.start_chainage_m)}–
              {formatChainageDisplay(project.end_chainage_m)} · {documents.length} doc(s) · {project.counts.facts} extracted fact(s) ·{' '}
              {findings.length} finding(s) · {project.counts.needs_human} needs-human item(s)
            </p>
          </div>
          <span className="text-[11px] font-mono text-[#14B8A6]">
            {project.latest_run ? `Run ${project.latest_run.status}` : 'Awaiting run'}
          </span>
        </div>

        {documents.length === 0 ? (
          <div className="p-4 text-xs text-[#91A4B7]">
            No DPR documents uploaded for this project yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#07111F] border-b border-[#162C46] text-[#91A4B7]">
                  <th className="py-2 px-3">Uploaded Document</th>
                  <th className="py-2 px-3">Class</th>
                  <th className="py-2 px-3 text-right">Pages / Sheets</th>
                  <th className="py-2 px-3 text-right">Size</th>
                  <th className="py-2 px-3">Parse Status</th>
                  <th className="py-2 px-3">SHA-256</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#13263E]">
                {documents.map((doc) => (
                  <tr key={doc.id} className="hover:bg-[#12243A]/60">
                    <td className="py-2 px-3 text-[#EAF2F8] font-medium flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-[#16C7E8] shrink-0" />
                      <span className="truncate max-w-[280px]" title={doc.filename}>
                        {doc.filename}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-[#C2D1DF]">{formatDocType(doc.document_type)}</td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-[#EAF2F8]">
                      {doc.page_count !== null
                        ? `${doc.page_count} pp`
                        : doc.sheet_count !== null
                          ? `${doc.sheet_count} sh`
                          : '—'}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-[#91A4B7]">
                      {formatFileSize(doc.file_size_bytes)}
                    </td>
                    <td className="py-2 px-3 font-mono text-[#14B8A6]">{doc.parse_status}</td>
                    <td className="py-2 px-3 font-mono text-[#91A4B7]">sha:{doc.sha256_suffix}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Blind Error-Injection & Extraction Accuracy Evaluation */}
      <div className="bg-[#101F32] border border-[#20334A] rounded-md p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#EAF2F8]">
              Blind Error-Injection &amp; Extraction Benchmark
            </h3>
            <p className="text-xs text-[#91A4B7] mt-0.5">
              Evaluates precision, recall, F1, false-positive rate, Wilson 95% confidence intervals, and 108-field hand-labelled extraction accuracy on synthetic fixtures.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {metrics && (
              <>
                <button
                  type="button"
                  disabled={exporting !== null}
                  onClick={() => void handleEvalExport('pdf')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#07111F] border border-[#24446B] text-[#EAF2F8] text-xs font-medium rounded hover:border-[#16C7E8] disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5 text-[#16C7E8]" />
                  {exporting === 'eval_pdf' ? 'Exporting...' : 'Eval PDF'}
                </button>
                <button
                  type="button"
                  disabled={exporting !== null}
                  onClick={() => void handleEvalExport('csv')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#07111F] border border-[#24446B] text-[#EAF2F8] text-xs font-medium rounded hover:border-[#14B8A6] disabled:opacity-50"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-[#14B8A6]" />
                  {exporting === 'eval_csv' ? 'Exporting...' : 'Eval CSV'}
                </button>
              </>
            )}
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
        </div>

        {!metrics ? (
          <div className="p-4 bg-[#07111F] border border-[#162C46] rounded text-xs text-[#91A4B7] flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-[#16C7E8] shrink-0" />
            <span>
              Evaluation metrics: <strong className="text-[#EAF2F8]">Not yet measured</strong>. Run the
              evaluation harness to compute reproducible precision, recall, F1, Wilson 95% CIs, and 108-field extraction accuracy.
            </span>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Top Benchmark KPI Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 font-mono tabular-nums">
              <div className="p-3 bg-[#07111F] border border-[#162C46] rounded">
                <div className="text-[11px] text-[#91A4B7]">Precision</div>
                <div className="text-lg font-bold text-[#16C7E8]">
                  {metrics.blind_injection.overall_precision !== null
                    ? `${(metrics.blind_injection.overall_precision * 100).toFixed(1)}%`
                    : 'Not measured'}
                </div>
                {metrics.blind_injection.precision_ci95 && (
                  <div className="text-[10px] text-[#91A4B7]">
                    CI95: {(metrics.blind_injection.precision_ci95.low * 100).toFixed(1)}–
                    {(metrics.blind_injection.precision_ci95.high * 100).toFixed(1)}%
                  </div>
                )}
              </div>

              <div className="p-3 bg-[#07111F] border border-[#162C46] rounded">
                <div className="text-[11px] text-[#91A4B7]">Recall</div>
                <div className="text-lg font-bold text-[#14B8A6]">
                  {metrics.blind_injection.overall_recall !== null
                    ? `${(metrics.blind_injection.overall_recall * 100).toFixed(1)}%`
                    : 'Not measured'}
                </div>
                {metrics.blind_injection.recall_ci95 && (
                  <div className="text-[10px] text-[#91A4B7]">
                    CI95: {(metrics.blind_injection.recall_ci95.low * 100).toFixed(1)}–
                    {(metrics.blind_injection.recall_ci95.high * 100).toFixed(1)}%
                  </div>
                )}
              </div>

              <div className="p-3 bg-[#07111F] border border-[#162C46] rounded">
                <div className="text-[11px] text-[#91A4B7]">F1 Score</div>
                <div className="text-lg font-bold text-[#EAF2F8]">
                  {metrics.blind_injection.overall_f1 !== null &&
                  metrics.blind_injection.overall_f1 !== undefined
                    ? `${(metrics.blind_injection.overall_f1 * 100).toFixed(1)}%`
                    : '—'}
                </div>
                <div className="text-[10px] text-[#91A4B7]">
                  Suite: {metrics.blind_injection.suite_size} cases
                </div>
              </div>

              <div className="p-3 bg-[#07111F] border border-[#162C46] rounded">
                <div className="text-[11px] text-[#91A4B7]">False Positive Rate</div>
                <div className="text-lg font-bold text-[#EAF2F8]">
                  {metrics.blind_injection.overall_fpr !== null &&
                  metrics.blind_injection.overall_fpr !== undefined
                    ? `${(metrics.blind_injection.overall_fpr * 100).toFixed(1)}%`
                    : '—'}
                </div>
                <div className="text-[10px] text-[#91A4B7]">
                  FP: {metrics.blind_injection.confusion_matrix?.fp ?? 0}
                </div>
              </div>

              <div className="p-3 bg-[#07111F] border border-[#162C46] rounded">
                <div className="text-[11px] text-[#91A4B7]">Extraction Value</div>
                <div className="text-lg font-bold text-[#EAF2F8]">
                  {(metrics.extraction_sample.value_accuracy * 100).toFixed(1)}%
                </div>
                <div className="text-[10px] text-[#91A4B7]">
                  {metrics.extraction_sample.labelled_fields_count} fields · Unit:{' '}
                  {(metrics.extraction_sample.unit_accuracy * 100).toFixed(0)}%
                </div>
              </div>

              <div className="p-3 bg-[#07111F] border border-[#162C46] rounded">
                <div className="text-[11px] text-[#91A4B7]">Location Accuracy</div>
                <div className="text-lg font-bold text-[#14B8A6]">
                  {(metrics.evidence_location_accuracy * 100).toFixed(1)}%
                </div>
                <div className="text-[10px] text-[#91A4B7]">Page / Cell citation</div>
              </div>

              <div className="p-3 bg-[#07111F] border border-[#162C46] rounded">
                <div className="text-[11px] text-[#91A4B7]">Doc Success / Time</div>
                <div className="text-lg font-bold text-[#EAF2F8]">
                  {metrics.document_processing?.success_rate !== null &&
                  metrics.document_processing?.success_rate !== undefined
                    ? `${(metrics.document_processing.success_rate * 100).toFixed(0)}%`
                    : '—'}
                </div>
                <div className="text-[10px] text-[#91A4B7]">
                  Bench: {metrics.total_benchmark_runtime_ms} ms
                </div>
              </div>
            </div>

            {/* Confusion Matrix & Real-Data Classification Summary */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {metrics.blind_injection.confusion_matrix && (
                <div className="p-4 bg-[#07111F] border border-[#162C46] rounded space-y-2">
                  <div className="text-xs font-semibold text-[#EAF2F8]">
                    Blind Error-Injection Confusion Matrix ({metrics.blind_injection.suite_size} cases,{' '}
                    {metrics.blind_injection.mutation_types_tested?.length ?? 10} mutation types)
                  </div>
                  <div className="grid grid-cols-4 gap-2 text-center font-mono text-xs">
                    <div className="p-2 bg-[#14B8A6]/15 border border-[#14B8A6]/40 rounded">
                      <div className="text-[10px] text-[#91A4B7]">True Pos (TP)</div>
                      <div className="text-base font-bold text-[#14B8A6]">
                        {metrics.blind_injection.confusion_matrix.tp}
                      </div>
                    </div>
                    <div className="p-2 bg-[#EF4444]/10 border border-[#EF4444]/35 rounded">
                      <div className="text-[10px] text-[#91A4B7]">False Pos (FP)</div>
                      <div className="text-base font-bold text-[#FCA5A5]">
                        {metrics.blind_injection.confusion_matrix.fp}
                      </div>
                    </div>
                    <div className="p-2 bg-[#16C7E8]/10 border border-[#16C7E8]/35 rounded">
                      <div className="text-[10px] text-[#91A4B7]">True Neg (TN)</div>
                      <div className="text-base font-bold text-[#16C7E8]">
                        {metrics.blind_injection.confusion_matrix.tn}
                      </div>
                    </div>
                    <div className="p-2 bg-[#F59E0B]/10 border border-[#F59E0B]/35 rounded">
                      <div className="text-[10px] text-[#91A4B7]">False Neg (FN)</div>
                      <div className="text-base font-bold text-[#FCD34D]">
                        {metrics.blind_injection.confusion_matrix.fn}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {metrics.real_data_classification_summary && (
                <div className="p-4 bg-[#07111F] border border-[#162C46] rounded space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#EAF2F8]">
                      Real-Data Human Classification Tally
                    </span>
                    <span className="text-[11px] font-mono text-[#16C7E8]">
                      Classified: {metrics.real_data_classification_summary.classified_total}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 text-center font-mono text-[11px]">
                    {Object.entries(metrics.real_data_classification_summary.counts).map(
                      ([cls, cnt]) => (
                        <div key={cls} className="p-1.5 bg-[#101F32] border border-[#20334A] rounded">
                          <div
                            className="text-[9px] text-[#91A4B7] truncate"
                            title={formatRealDataClassification(cls)}
                          >
                            {formatRealDataClassification(cls)}
                          </div>
                          <div className="text-sm font-bold text-[#EAF2F8]">{cnt}</div>
                        </div>
                      )
                    )}
                  </div>
                  <div className="text-[11px] text-[#91A4B7]">
                    {metrics.real_data_classification_summary.status_note}
                  </div>
                </div>
              )}
            </div>

            {/* Per-Document Extraction Breakdown */}
            {metrics.extraction_sample.per_document &&
              metrics.extraction_sample.per_document.length > 0 && (
                <div className="overflow-x-auto">
                  <div className="text-xs font-semibold text-[#EAF2F8] mb-2">
                    Hand-Labelled Extraction Accuracy by Document Type ({metrics.extraction_sample.labelled_fields_count} fields)
                  </div>
                  <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
                    <thead>
                      <tr className="bg-[#07111F] border-b border-[#162C46] text-[#91A4B7]">
                        <th className="py-2 px-3">Fixture Document</th>
                        <th className="py-2 px-3">Class</th>
                        <th className="py-2 px-3 text-right">Fields</th>
                        <th className="py-2 px-3 text-right">Value Acc.</th>
                        <th className="py-2 px-3 text-right">Unit Acc.</th>
                        <th className="py-2 px-3 text-right">Location Acc.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#13263E] text-[#C2D1DF]">
                      {metrics.extraction_sample.per_document.map((d) => (
                        <tr key={d.document_name} className="hover:bg-[#12243A]/60">
                          <td className="py-2 px-3 text-[#EAF2F8]">{d.document_name}</td>
                          <td className="py-2 px-3 text-[#14B8A6]">{d.document_type}</td>
                          <td className="py-2 px-3 text-right">{d.field_count}</td>
                          <td className="py-2 px-3 text-right">{(d.value_accuracy * 100).toFixed(1)}%</td>
                          <td className="py-2 px-3 text-right">{(d.unit_accuracy * 100).toFixed(1)}%</td>
                          <td className="py-2 px-3 text-right">{(d.location_accuracy * 100).toFixed(1)}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

            {/* Rule-wise Evaluation Table */}
            <div className="overflow-x-auto">
              <div className="text-xs font-semibold text-[#EAF2F8] mb-2">
                Rule-Wise Accuracy &amp; Confidence Intervals
              </div>
              <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
                <thead>
                  <tr className="bg-[#07111F] border-b border-[#162C46] text-[#91A4B7]">
                    <th className="py-2 px-3">Rule</th>
                    <th className="py-2 px-3">Status</th>
                    <th className="py-2 px-3 text-right">Samples</th>
                    <th className="py-2 px-3 text-right">TP</th>
                    <th className="py-2 px-3 text-right">FP</th>
                    <th className="py-2 px-3 text-right">TN</th>
                    <th className="py-2 px-3 text-right">FN</th>
                    <th className="py-2 px-3 text-right">Precision</th>
                    <th className="py-2 px-3 text-right">Recall</th>
                    <th className="py-2 px-3 text-right">F1</th>
                    <th className="py-2 px-3 text-right">FPR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#13263E] text-[#C2D1DF]">
                  {metrics.blind_injection.per_rule.map((r) => (
                    <tr key={r.rule_id} className="hover:bg-[#12243A]/60">
                      <td className="py-2 px-3 font-semibold text-[#16C7E8]">{r.rule_id}</td>
                      <td className="py-2 px-3">
                        <span
                          className={
                            r.status_label === 'Insufficient Test Data'
                              ? 'text-[#FCD34D]'
                              : 'text-[#14B8A6]'
                          }
                        >
                          {r.status_label || (r.sample_count >= 2 ? 'Measured' : 'Insufficient Test Data')}
                        </span>
                      </td>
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
                      <td className="py-2 px-3 text-right text-[#EAF2F8]">
                        {r.f1_score !== null && r.f1_score !== undefined
                          ? `${(r.f1_score * 100).toFixed(1)}%`
                          : '—'}
                      </td>
                      <td className="py-2 px-3 text-right text-[#91A4B7]">
                        {r.false_positive_rate !== null && r.false_positive_rate !== undefined
                          ? `${(r.false_positive_rate * 100).toFixed(1)}%`
                          : '—'}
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

      {/* Evaluation Regression History */}
      {history.length > 0 && (
        <div className="bg-[#101F32] border border-[#20334A] rounded-md overflow-hidden">
          <div className="px-4 py-3 border-b border-[#162C46] flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#EAF2F8]">
              <History className="w-4 h-4 text-[#16C7E8]" />
              Evaluation Benchmark History ({history.length} runs)
            </div>
            <span className="text-[11px] font-mono text-[#91A4B7]">Regression tracking</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
              <thead>
                <tr className="bg-[#07111F] border-b border-[#162C46] text-[#91A4B7]">
                  <th className="py-2 px-3">Executed (UTC)</th>
                  <th className="py-2 px-3">Actor</th>
                  <th className="py-2 px-3 text-right">Suite</th>
                  <th className="py-2 px-3 text-right">Precision</th>
                  <th className="py-2 px-3 text-right">Recall</th>
                  <th className="py-2 px-3 text-right">F1</th>
                  <th className="py-2 px-3 text-right">Ext. Value</th>
                  <th className="py-2 px-3 text-right">Runtime</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#13263E] text-[#C2D1DF]">
                {history.map((h) => (
                  <tr key={h.id} className="hover:bg-[#12243A]/60">
                    <td className="py-2 px-3 text-[#91A4B7]">{formatTimestamp(h.created_at)}</td>
                    <td className="py-2 px-3 text-[#EAF2F8]">{h.actor_name || 'System'}</td>
                    <td className="py-2 px-3 text-right">{h.suite_size ?? '—'}</td>
                    <td className="py-2 px-3 text-right text-[#16C7E8]">
                      {h.overall_precision !== null ? `${(h.overall_precision * 100).toFixed(1)}%` : '—'}
                    </td>
                    <td className="py-2 px-3 text-right text-[#14B8A6]">
                      {h.overall_recall !== null ? `${(h.overall_recall * 100).toFixed(1)}%` : '—'}
                    </td>
                    <td className="py-2 px-3 text-right">
                      {h.overall_f1 !== null ? `${(h.overall_f1 * 100).toFixed(1)}%` : '—'}
                    </td>
                    <td className="py-2 px-3 text-right">
                      {h.value_accuracy !== null ? `${(h.value_accuracy * 100).toFixed(1)}%` : '—'}
                    </td>
                    <td className="py-2 px-3 text-right">{h.runtime_ms ?? '—'} ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="bg-[#101F32] border border-[#20334A] rounded-md p-4 text-xs text-[#91A4B7] space-y-1.5">
        <h3 className="font-semibold text-[#EAF2F8]">Known Prototype Limitations &amp; Scope</h3>
        <div>· Decision support only — no automated engineering certification or IRC/MoRTH sign-off.</div>
        <div>· Scanned image-only PDFs without a text layer are flagged for manual verification (OCR is not run by default).</div>
        <div>· Drawing &amp; PPTX ingestion extracts embedded text/slide metadata only; CAD geometry interpretation is excluded.</div>
        <div>· Width plausibility (R-B04) and technical thresholds (R-E01) abstain unless explicit threshold specifications appear in supplied documents.</div>
      </div>
    </div>
  );
}
