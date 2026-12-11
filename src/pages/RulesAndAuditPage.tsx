import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { formatTimestamp } from '../lib/format';
import type { AuditEventItem, RuleCoverageStatus, RulePackResponse } from '../lib/types';

function coverageBadge(status: RuleCoverageStatus | undefined) {
  const s = status || 'automated';
  if (s === 'automated') {
    return 'bg-[#14B8A6]/15 border-[#14B8A6]/40 text-[#14B8A6]';
  }
  if (s === 'partial') {
    return 'bg-[#16C7E8]/15 border-[#16C7E8]/40 text-[#16C7E8]';
  }
  if (s === 'manual') {
    return 'bg-[#F59E0B]/15 border-[#F59E0B]/40 text-[#FCD34D]';
  }
  return 'bg-[#64748B]/20 border-[#64748B]/40 text-[#CBD5E1]';
}

export function RulesPage() {
  const [pack, setPack] = useState<RulePackResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .listRules()
      .then(setPack)
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <div className="h-64 bg-[#101F32] border border-[#20334A] rounded-md animate-pulse" />;
  }

  const rules = pack?.rules || [];
  const counts = {
    automated: rules.filter((r) => (r.coverage_status || 'automated') === 'automated').length,
    partial: rules.filter((r) => r.coverage_status === 'partial').length,
    manual: rules.filter((r) => r.coverage_status === 'manual').length,
    unsupported: rules.filter((r) => r.coverage_status === 'unsupported').length,
  };

  return (
    <div className="space-y-4">
      <div className="bg-[#101F32] border border-[#20334A] rounded-md p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-[#EAF2F8]">{pack?.title || 'Rule Pack & Coverage Matrix'}</h2>
          <div className="text-xs text-[#91A4B7] font-mono mt-1">
            Pack: <span className="text-[#16C7E8]">{pack?.pack_id}</span> · Version {pack?.pack_version} · SHA-256:{' '}
            {pack?.pack_hash.slice(0, 16)}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
          <span className="px-2.5 py-1 rounded border bg-[#14B8A6]/15 border-[#14B8A6]/40 text-[#14B8A6]">
            Automated: {counts.automated}
          </span>
          <span className="px-2.5 py-1 rounded border bg-[#16C7E8]/15 border-[#16C7E8]/40 text-[#16C7E8]">
            Partial: {counts.partial}
          </span>
          <span className="px-2.5 py-1 rounded border bg-[#F59E0B]/15 border-[#F59E0B]/40 text-[#FCD34D]">
            Manual: {counts.manual}
          </span>
          <span className="px-2.5 py-1 rounded border bg-[#64748B]/20 border-[#64748B]/40 text-[#CBD5E1]">
            Unsupported: {counts.unsupported}
          </span>
        </div>
      </div>

      <div className="bg-[#101F32] border border-[#20334A] rounded-md overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#07111F] border-b border-[#162C46] text-[#91A4B7] font-medium">
                <th className="py-2.5 px-3">Rule ID</th>
                <th className="py-2.5 px-3">Category</th>
                <th className="py-2.5 px-3">Coverage</th>
                <th className="py-2.5 px-3">Title &amp; Check Logic</th>
                <th className="py-2.5 px-3">Clause Reference</th>
                <th className="py-2.5 px-3">Applies To</th>
                <th className="py-2.5 px-3">Severity</th>
                <th className="py-2.5 px-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#13263E]">
              {rules.map((r) => (
                <tr key={`${r.id}-${r.version}`} className="hover:bg-[#12243A]/60">
                  <td className="py-2.5 px-3 font-mono font-semibold text-[#16C7E8] whitespace-nowrap">
                    {r.id} <span className="text-[10px] text-[#91A4B7]">v{r.version}</span>
                  </td>
                  <td className="py-2.5 px-3 text-[#C2D1DF] whitespace-nowrap">
                    {r.category || 'Core'}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <span
                      className={`inline-block px-2 py-0.5 rounded border font-mono text-[10px] uppercase ${coverageBadge(r.coverage_status)}`}
                    >
                      {r.coverage_status || 'automated'}
                    </span>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="font-medium text-[#EAF2F8]">{r.title}</div>
                    <div className="text-[#91A4B7] mt-0.5">{r.description}</div>
                  </td>
                  <td className="py-2.5 px-3 text-[#C2D1DF] max-w-[200px]">
                    {r.clause_reference || '—'}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[#C2D1DF]">{r.applies_to.join(', ')}</td>
                  <td className="py-2.5 px-3 capitalize text-[#EAF2F8]">{r.default_severity}</td>
                  <td className="py-2.5 px-3 font-mono text-[#14B8A6]">{r.approval_status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="p-3 bg-[#0B1525] border border-[#20334A] rounded text-[11px] text-[#91A4B7]">
        Coverage Transparency: Rules marked <span className="font-mono text-[#FCD34D]">manual</span> or{' '}
        <span className="font-mono text-[#CBD5E1]">unsupported</span> are explicitly escalated to Needs Human Attention rather than silently skipped or approximated with unverified standards.
      </div>
    </div>
  );
}

export function AuditLogPage({ projectId }: { projectId: string }) {
  const [events, setEvents] = useState<AuditEventItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .listAuditEvents(projectId)
      .then((res) => setEvents(res.audit_events))
      .finally(() => setLoading(false));
  }, [projectId]);

  if (loading) {
    return <div className="h-64 bg-[#101F32] border border-[#20334A] rounded-md animate-pulse" />;
  }

  return (
    <div className="bg-[#101F32] border border-[#20334A] rounded-md overflow-hidden">
      <div className="px-4 py-3 border-b border-[#162C46] flex items-center justify-between">
        <div>
          <h2 className="text-sm font-bold text-[#EAF2F8]">Immutable Audit Log</h2>
          <p className="text-xs text-[#91A4B7]">
            Chronological append-only ledger of uploads, reclassifications, pipeline runs, and reviewing officer decisions.
          </p>
        </div>
        <span className="text-xs font-mono tabular-nums text-[#16C7E8]">{events.length} events</span>
      </div>

      {events.length === 0 ? (
        <div className="p-8 text-center text-xs text-[#91A4B7]">No audit events recorded yet.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#07111F] border-b border-[#162C46] text-[#91A4B7] font-medium">
                <th className="py-2.5 px-3">Timestamp (UTC)</th>
                <th className="py-2.5 px-3">Actor</th>
                <th className="py-2.5 px-3">Event</th>
                <th className="py-2.5 px-3">Object</th>
                <th className="py-2.5 px-3">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#13263E]">
              {events.map((ev) => (
                <tr key={ev.id} className="hover:bg-[#12243A]/60">
                  <td className="py-2.5 px-3 font-mono tabular-nums text-[#91A4B7] whitespace-nowrap">
                    {formatTimestamp(ev.created_at)}
                  </td>
                  <td className="py-2.5 px-3 text-[#EAF2F8] whitespace-nowrap">
                    {ev.actor_name} <span className="text-[#91A4B7]">({ev.actor_role})</span>
                  </td>
                  <td className="py-2.5 px-3 font-mono font-medium text-[#16C7E8] whitespace-nowrap">
                    {ev.event_type}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[#14B8A6] whitespace-nowrap">
                    {ev.object_type}:{ev.object_id.slice(0, 8)}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[11px] text-[#C2D1DF] max-w-md truncate">
                    {JSON.stringify(ev.payload)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
