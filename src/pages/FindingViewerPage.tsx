import { lazy, Suspense, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  X,
  Flag,
  MessageSquare,
  GitBranch,
  AlertCircle,
  Compass,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatChainageSpan, formatCostRange, formatReviewStatus, formatTimestamp } from '../lib/format';
import type { AuthUser, EvidenceLocation, FindingItem } from '../lib/types';
import { SeverityTag } from '../components/shared/SeverityTag';
import { PdfEvidenceCanvas } from '../components/evidence/PdfEvidenceCanvas';
import { WorkbookEvidenceGrid } from '../components/evidence/WorkbookEvidenceGrid';
import { LoadingFallback } from '../components/3d/LoadingFallback';

const LazyFinding3DInspector = lazy(() =>
  import('../components/3d/Finding3DInspector').then((m) => ({ default: m.Finding3DInspector }))
);

interface FindingViewerPageProps {
  findingId: string;
  user: AuthUser;
  onBack: () => void;
  onOpenTwin?: () => void;
  onUpdated: () => Promise<void>;
}

function renderEvidencePanel(label: string, loc: EvidenceLocation | undefined) {
  if (!loc) {
    return (
      <div className="bg-[#101F32] border border-[#20334A] rounded-md p-6 flex items-center justify-center text-xs text-[#91A4B7] min-h-[340px]">
        No secondary source locator attached to this check.
      </div>
    );
  }
  if (loc.sheet_name) {
    return <WorkbookEvidenceGrid label={label} location={loc} />;
  }
  return <PdfEvidenceCanvas label={label} location={loc} />;
}

export function FindingViewerPage({
  findingId,
  user,
  onBack,
  onOpenTwin,
  onUpdated,
}: FindingViewerPageProps) {
  const [finding, setFinding] = useState<FindingItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [show3DInspector, setShow3DInspector] = useState(true);

  const [comment, setComment] = useState('');
  const [pendingDecision, setPendingDecision] = useState<'accept' | 'reject' | 'edit' | 'comment' | null>(null);
  const [editSeverity, setEditSeverity] = useState<string>('major');
  const [submitting, setSubmitting] = useState(false);
  const [saveBanner, setSaveBanner] = useState<string | null>(null);

  const canReview = user.role === 'reviewer' || user.role === 'admin';

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const detail = await api.getFinding(findingId);
      setFinding(detail);
      setEditSeverity(detail.severity);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load finding.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [findingId]);

  async function confirmReviewAction() {
    if (!finding || !pendingDecision) return;
    if (!comment.trim()) {
      setError('A reviewer comment is required to record an audit-trail decision.');
      return;
    }
    setSubmitting(true);
    setError(null);
    setSaveBanner(null);
    try {
      const res = await api.submitReview(finding.id, {
        decision: pendingDecision,
        comment: comment.trim(),
        edited_fields: pendingDecision === 'edit' ? { severity: editSeverity } : undefined,
      });
      setFinding(res.finding);
      setComment('');
      setPendingDecision(null);
      setSaveBanner('Review decision appended to immutable audit log.');
      await onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save review decision.');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return <div className="h-96 bg-[#101F32] border border-[#20334A] rounded-md animate-pulse" />;
  }

  if (!finding) {
    return (
      <div className="bg-[#101F32] border border-[#EF4444]/40 rounded-md p-6 text-xs text-[#FCA5A5]">
        {error || 'Finding could not be loaded.'}
      </div>
    );
  }

  const locA = finding.evidence_locations[0];
  const locB = finding.evidence_locations[1];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4 bg-[#101F32] border border-[#20334A] rounded-md px-4 py-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#EAF2F8] hover:text-[#16C7E8] whitespace-nowrap"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Worklist
        </button>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setShow3DInspector((v) => !v)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#0B1525] border border-[#20334A] text-[#16C7E8] text-xs font-medium rounded hover:border-[#16C7E8] whitespace-nowrap"
          >
            <Compass className="w-3.5 h-3.5" />
            {show3DInspector ? 'Hide 3D Entity Inspector' : 'Inspect Entity in 3D'}
            {show3DInspector ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
          <div className="text-xs font-mono text-[#91A4B7]">
            Finding {finding.id.slice(0, 8)} · Rule <span className="text-[#16C7E8]">{finding.rule_id}</span> v{finding.rule_version} · Status:{' '}
            <span className="font-semibold text-[#14B8A6]">{formatReviewStatus(finding.status)}</span>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-[#EF4444]/10 border border-[#EF4444]/40 rounded text-xs text-[#FCA5A5]">
          {error}
        </div>
      )}
      {saveBanner && (
        <div className="p-3 bg-[#14B8A6]/15 border border-[#14B8A6]/40 rounded text-xs text-[#5EEAD4]">
          {saveBanner}
        </div>
      )}

      {/* Phase 6: Embedded 3D Infrastructure Entity & Section Highlight Inspector */}
      {show3DInspector && (
        <Suspense fallback={<LoadingFallback compact title="Loading 3D Finding Inspector..." />}>
          <LazyFinding3DInspector finding={finding} onOpenTwin={onOpenTwin} />
        </Suspense>
      )}

      {/* 3-Column Evidence Workstation: Left Summary + Center Source A + Right Source B */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        <div className="xl:col-span-4 bg-[#101F32] border border-[#20334A] rounded-md p-4 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <SeverityTag severity={finding.severity} />
              <span className="text-[11px] font-mono text-[#16C7E8]">
                {formatChainageSpan(finding.chainage_start_m, finding.chainage_end_m)}
              </span>
            </div>

            <h2 className="text-sm font-bold text-[#EAF2F8] leading-snug">{finding.title}</h2>

            <div className="text-xs text-[#C2D1DF] leading-relaxed">{finding.description}</div>

            {finding.compared_values?.severity_capped_by_confidence && (
              <div className="p-2.5 bg-[#F59E0B]/10 border border-[#F59E0B]/40 rounded text-[11px] text-[#FCD34D] flex items-start gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                <span>
                  Severity capped to Minor because minimum extraction confidence is{' '}
                  <span className="font-mono">{finding.compared_values.min_confidence}</span>.
                </span>
              </div>
            )}

            <div className="pt-2 border-t border-[#20334A] space-y-1.5 text-xs">
              <div>
                <span className="text-[#91A4B7]">Origin: </span>
                <span className="font-medium text-[#EAF2F8]">
                  {finding.status === 'pending_review'
                    ? 'Machine-generated candidate observation'
                    : `Officer-reviewed (${formatReviewStatus(finding.status)})`}
                </span>
              </div>
              {finding.clause_reference && (
                <div>
                  <span className="text-[#91A4B7]">Reference: </span>
                  <span className="text-[#EAF2F8]">{finding.clause_reference}</span>
                </div>
              )}
              <div>
                <span className="text-[#91A4B7]">Suggested Action: </span>
                <span className="text-[#C2D1DF]">{finding.suggested_action}</span>
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-[#20334A] space-y-3">
            <div className="text-xs font-semibold text-[#EAF2F8]">Officer Review Action</div>
            {!canReview ? (
              <div className="text-[11px] text-[#91A4B7]">
                Role <span className="font-mono text-[#16C7E8]">{user.role}</span> cannot submit review decisions. Switch to Reviewing Officer or Admin.
              </div>
            ) : (
              <>
                <textarea
                  rows={3}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Enter verification note, drawing reference, or rationale (required)..."
                  className="w-full px-2.5 py-2 text-xs bg-[#07111F] border border-[#20334A] text-[#EAF2F8] placeholder:text-[#91A4B7]/60 rounded focus:outline-none focus:border-[#16C7E8]"
                />
                {pendingDecision === 'edit' && (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-[#91A4B7]">Updated severity:</span>
                    <select
                      value={editSeverity}
                      onChange={(e) => setEditSeverity(e.target.value)}
                      className="bg-[#07111F] border border-[#20334A] text-[#EAF2F8] rounded px-2 py-1 text-xs"
                    >
                      <option value="critical">Critical</option>
                      <option value="major">Major</option>
                      <option value="minor">Minor</option>
                      <option value="advisory">Advisory</option>
                    </select>
                  </div>
                )}

                {pendingDecision ? (
                  <div className="p-2.5 bg-[#07111F] border border-[#20334A] rounded space-y-2">
                    <div className="text-[11px] font-medium text-[#EAF2F8]">
                      Confirm append-only decision:{' '}
                      <span className="font-mono uppercase text-[#16C7E8]">{pendingDecision}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void confirmReviewAction()}
                        className="px-3 py-1.5 bg-[#16C7E8] text-[#07111F] text-xs font-semibold rounded hover:bg-[#38D4F0] disabled:opacity-50"
                      >
                        {submitting ? 'Saving...' : 'Confirm & Append Audit'}
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => setPendingDecision(null)}
                        className="px-3 py-1.5 bg-[#0B1525] border border-[#20334A] text-[#EAF2F8] text-xs rounded hover:border-[#16C7E8]"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPendingDecision('accept')}
                      className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 bg-[#14B8A6] text-[#07111F] text-xs font-semibold rounded hover:bg-[#2DD4BF] whitespace-nowrap"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Accept
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDecision('reject')}
                      className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 bg-[#0B1525] border border-[#20334A] text-[#EAF2F8] text-xs font-medium rounded hover:border-[#EF4444] whitespace-nowrap"
                    >
                      <X className="w-3.5 h-3.5 text-[#EF4444]" />
                      Reject
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDecision('edit')}
                      className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 bg-[#0B1525] border border-[#20334A] text-[#EAF2F8] text-xs font-medium rounded hover:border-[#F59E0B] whitespace-nowrap"
                    >
                      <Flag className="w-3.5 h-3.5 text-[#F59E0B]" />
                      Flag Correction
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDecision('comment')}
                      className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 bg-[#0B1525] border border-[#20334A] text-[#EAF2F8] text-xs font-medium rounded hover:border-[#16C7E8] whitespace-nowrap"
                    >
                      <MessageSquare className="w-3.5 h-3.5 text-[#16C7E8]" />
                      Comment
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        <div className="xl:col-span-4">{renderEvidencePanel('Source A', locA)}</div>
        <div className="xl:col-span-4">{renderEvidencePanel('Source B', locB)}</div>
      </div>

      {/* Lower Panel: Compared Values, Cost-at-Risk Methodology, Impact Cascade, Review History */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-[#101F32] border border-[#20334A] rounded-md p-4">
          <h3 className="text-xs font-semibold text-[#EAF2F8] mb-2">Compared Values (Source A vs B)</h3>
          <div className="space-y-2 text-xs font-mono">
            <div className="p-2 bg-[#07111F] border border-[#20334A] rounded">
              <div className="text-[10px] text-[#16C7E8] mb-1">SOURCE A</div>
              <pre className="whitespace-pre-wrap break-all text-[11px] text-[#EAF2F8]">
                {JSON.stringify(finding.compared_values?.source_a ?? {}, null, 2)}
              </pre>
            </div>
            <div className="p-2 bg-[#07111F] border border-[#20334A] rounded">
              <div className="text-[10px] text-[#14B8A6] mb-1">SOURCE B</div>
              <pre className="whitespace-pre-wrap break-all text-[11px] text-[#EAF2F8]">
                {JSON.stringify(finding.compared_values?.source_b ?? {}, null, 2)}
              </pre>
            </div>
            {finding.compared_values?.delta && (
              <div className="p-2 bg-[#F59E0B]/10 border border-[#F59E0B]/40 rounded">
                <div className="text-[10px] text-[#FCD34D] mb-1">COMPUTED DELTA</div>
                <pre className="whitespace-pre-wrap break-all text-[11px] text-[#EAF2F8]">
                  {JSON.stringify(finding.compared_values.delta, null, 2)}
                </pre>
              </div>
            )}
          </div>
        </div>

        <div className="bg-[#101F32] border border-[#20334A] rounded-md p-4 space-y-4">
          <div>
            <h3 className="text-xs font-semibold text-[#EAF2F8] mb-1.5">Indicative Cost-at-Risk</h3>
            <div className="text-base font-bold font-mono tabular-nums text-[#EAF2F8]">
              {formatCostRange(finding.cost_at_risk)}
            </div>
            <p className="text-xs text-[#91A4B7] mt-1">
              {finding.cost_at_risk?.method ||
                'No defensible workbook quantity/rate link exists for this observation; cost figure is intentionally omitted.'}
            </p>
          </div>

          <div className="pt-3 border-t border-[#20334A]">
            <h3 className="text-xs font-semibold text-[#EAF2F8] mb-2 flex items-center gap-1.5">
              <GitBranch className="w-3.5 h-3.5 text-[#14B8A6]" />
              Impact Cascade ({finding.cascade?.length ?? 0} linked records)
            </h3>
            {!finding.cascade || finding.cascade.length === 0 ? (
              <p className="text-xs text-[#91A4B7]">
                No additional downstream schedules, drawings, or BOQ items are linked to these entities.
              </p>
            ) : (
              <ul className="space-y-1.5 text-xs">
                {finding.cascade.map((c) => (
                  <li key={c.id} className="p-2 bg-[#07111F] border border-[#20334A] rounded">
                    <div className="font-medium text-[#EAF2F8]">
                      {c.kind} {c.identifier ? `· ${c.identifier}` : ''}
                    </div>
                    <div className="text-[11px] text-[#91A4B7] font-mono">
                      {c.document_filename || c.document_type || 'Linked record'}{' '}
                      {c.display_start_chainage ? `· ${c.display_start_chainage}–${c.display_end_chainage}` : ''}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="bg-[#101F32] border border-[#20334A] rounded-md p-4">
          <h3 className="text-xs font-semibold text-[#EAF2F8] mb-2">
            Append-Only Review History ({finding.reviews?.length ?? 0})
          </h3>
          {!finding.reviews || finding.reviews.length === 0 ? (
            <p className="text-xs text-[#91A4B7]">No officer decisions recorded yet.</p>
          ) : (
            <div className="space-y-2.5">
              {finding.reviews.map((rv) => (
                <div key={rv.id} className="p-2.5 bg-[#07111F] border border-[#20334A] rounded text-xs">
                  <div className="flex items-center justify-between font-medium text-[#EAF2F8]">
                    <span>
                      {rv.reviewer_name} ·{' '}
                      <span className="font-mono uppercase text-[#16C7E8]">{rv.decision}</span>
                    </span>
                    <span className="text-[10px] font-mono text-[#91A4B7]">
                      {formatTimestamp(rv.created_at)}
                    </span>
                  </div>
                  <p className="text-[#C2D1DF] mt-1">{rv.comment}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
