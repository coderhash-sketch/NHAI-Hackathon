import { useEffect, useState } from 'react';
import { HelpCircle, CheckCircle2, Link2 } from 'lucide-react';
import { api } from '../lib/api';
import type { AuthUser, NeedsHumanResponse } from '../lib/types';

interface NeedsHumanPageProps {
  projectId: string;
  runId?: string | null;
  user: AuthUser;
  onRefresh: () => Promise<void>;
}

export function NeedsHumanPage({ projectId, runId, user, onRefresh }: NeedsHumanPageProps) {
  const [data, setData] = useState<NeedsHumanResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const canVerify = user.role === 'reviewer' || user.role === 'admin';

  async function load() {
    setLoading(true);
    try {
      const res = await api.getNeedsHuman(projectId);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load needs-human queue.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [projectId, runId]);

  async function handleVerifyRule(resultId: string) {
    const note = (notes[resultId] || '').trim();
    if (!note) {
      setError('Enter a verification note before recording manual verification.');
      return;
    }
    setBusyId(resultId);
    setError(null);
    try {
      await api.verifyRuleResult(resultId, {
        note,
        verified_status: 'manually_verified',
      });
      await load();
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleResolveLink(linkId: string, action: 'confirm' | 'reject') {
    setBusyId(linkId);
    setError(null);
    try {
      await api.resolveEntityLink(linkId, {
        action,
        note: notes[linkId] || `Officer ${action}ed candidate link`,
      });
      await load();
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Entity resolution update failed.');
    } finally {
      setBusyId(null);
    }
  }

  if (loading) {
    return <div className="h-64 bg-[#101F32] border border-[#20334A] rounded-md animate-pulse" />;
  }

  const ruleItems = data?.rule_items || [];
  const entityItems = data?.entity_items || [];

  return (
    <div className="space-y-6">
      <div className="bg-[#101F32] border border-[#20334A] rounded-md p-4">
        <h2 className="text-base font-bold text-[#EAF2F8]">Needs Human Attention Queue</h2>
        <p className="text-xs text-[#91A4B7] mt-0.5">
          Items below returned <span className="font-mono text-[#16C7E8]">insufficient_evidence</span>,{' '}
          <span className="font-mono text-[#16C7E8]">manual_verification_required</span>, or ambiguous entity matches.
          Automation abstained rather than guessing; these are kept separate from confirmed discrepancies.
        </p>
      </div>

      {error && (
        <div className="p-3 bg-[#EF4444]/10 border border-[#EF4444]/40 rounded text-xs text-[#FCA5A5]">
          {error}
        </div>
      )}

      <div className="bg-[#101F32] border border-[#20334A] rounded-md overflow-hidden">
        <div className="px-4 py-3 border-b border-[#162C46] flex items-center gap-2">
          <HelpCircle className="w-4 h-4 text-[#F59E0B]" />
          <h3 className="text-xs font-semibold text-[#EAF2F8]">
            Abstained Rule Checks ({ruleItems.length})
          </h3>
        </div>

        {ruleItems.length === 0 ? (
          <div className="p-6 text-xs text-[#91A4B7]">No abstained rule checks in the latest run.</div>
        ) : (
          <div className="divide-y divide-[#13263E]">
            {ruleItems.map((item) => {
              const verified = String(item.details?.manual_verification_status || '');
              return (
                <div key={item.id} className="p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-[#EAF2F8]">
                      <span className="font-mono text-[#16C7E8] mr-2">{item.rule_id}</span>
                      {item.title}
                    </div>
                    <span className="text-[11px] font-mono text-[#FCD34D] bg-[#F59E0B]/15 border border-[#F59E0B]/40 px-2 py-0.5 rounded">
                      {item.outcome}
                    </span>
                  </div>
                  <p className="text-xs text-[#C2D1DF]">
                    Reason: {String(item.details?.reason || 'Supporting evidence incomplete')}
                  </p>
                  {item.evidence_locations.length > 0 && (
                    <div className="text-[11px] font-mono text-[#91A4B7]">
                      Source locators:{' '}
                      {item.evidence_locations
                        .map((l) => l.locator_text || `${l.document_filename}:p${l.page_number}`)
                        .join(' | ')}
                    </div>
                  )}

                  {verified && (
                    <div className="text-xs text-[#14B8A6] flex items-center gap-1 font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Manually verified by officer
                    </div>
                  )}

                  {canVerify && (
                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={notes[item.id] || ''}
                        onChange={(e) => setNotes((p) => ({ ...p, [item.id]: e.target.value }))}
                        placeholder="Add manual verification note..."
                        className="flex-1 px-2.5 py-1.5 text-xs bg-[#07111F] border border-[#24446B] text-[#EAF2F8] placeholder:text-[#91A4B7]/60 rounded focus:outline-none focus:border-[#16C7E8]"
                      />
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => void handleVerifyRule(item.id)}
                        className="px-3 py-1.5 bg-[#16C7E8] text-[#07111F] text-xs font-semibold rounded hover:bg-[#38D4F0] disabled:opacity-50 whitespace-nowrap"
                      >
                        Mark Manually Verified
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="bg-[#101F32] border border-[#20334A] rounded-md overflow-hidden">
        <div className="px-4 py-3 border-b border-[#162C46] flex items-center gap-2">
          <Link2 className="w-4 h-4 text-[#16C7E8]" />
          <h3 className="text-xs font-semibold text-[#EAF2F8]">
            Ambiguous &amp; Unresolved Entity Matches ({entityItems.length})
          </h3>
        </div>

        {entityItems.length === 0 ? (
          <div className="p-6 text-xs text-[#91A4B7]">No ambiguous or unresolved entity matches.</div>
        ) : (
          <div className="divide-y divide-[#13263E]">
            {entityItems.map((ent) => (
              <div key={ent.id} className="p-4 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#EAF2F8]">
                    {ent.kind} {ent.identifier ? `· ${ent.identifier}` : ''} (
                    {ent.display_start_chainage || '?'} – {ent.display_end_chainage || '?'})
                  </span>
                  <span className="font-mono text-[#91A4B7]">
                    {ent.resolution_status} · conf {ent.match_confidence}
                  </span>
                </div>
                {ent.candidates.map((cand) => (
                  <div
                    key={cand.link_id}
                    className="p-2.5 bg-[#07111F] border border-[#162C46] rounded flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-medium text-[#EAF2F8]">
                        Candidate: {cand.target_identifier || 'Unlabelled'} ({cand.target_start}–
                        {cand.target_end})
                      </span>
                      <span className="text-[#91A4B7] font-mono ml-2">
                        conf {cand.match_confidence} · {String(cand.rationale?.status || '')}
                      </span>
                    </div>
                    {canVerify && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busyId === cand.link_id}
                          onClick={() => void handleResolveLink(cand.link_id, 'confirm')}
                          className="px-2.5 py-1 bg-[#14B8A6] text-[#07111F] text-[11px] font-semibold rounded hover:bg-[#2DD4BF]"
                        >
                          Confirm Match
                        </button>
                        <button
                          type="button"
                          disabled={busyId === cand.link_id}
                          onClick={() => void handleResolveLink(cand.link_id, 'reject')}
                          className="px-2.5 py-1 bg-[#12243A] border border-[#24446B] text-[#EAF2F8] text-[11px] rounded hover:border-[#EF4444]"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
