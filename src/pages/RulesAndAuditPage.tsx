import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { formatTimestamp } from '../lib/format';
import type { AuditEventItem, RulePackResponse } from '../lib/types';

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

  return (
    <div className="space-y-4">
      <div className="bg-[#101F32] border border-[#20334A] rounded-md p-4">
        <h2 className="text-base font-bold text-[#EAF2F8]">{pack?.title || 'Rule Pack'}</h2>
        <div className="text-xs text-[#91A4B7] font-mono mt-1">
          Pack: <span className="text-[#16C7E8]">{pack?.pack_id}</span> · Version {pack?.pack_version} · SHA-256:{' '}
          {pack?.pack_hash.slice(0, 16)}
        </div>
      </div>

      <div className="bg-[#101F32] border border-[#20334A] rounded-md overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#07111F] border-b border-[#162C46] text-[#91A4B7] font-medium">
                <th className="py-2.5 px-3">Rule ID</th>
                <th className="py-2.5 px-3">Version</th>
                <th className="py-2.5 px-3">Title &amp; Check Logic</th>
                <th className="py-2.5 px-3">Applies To</th>
                <th className="py-2.5 px-3">Default Severity</th>
                <th className="py-2.5 px-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#13263E]">
              {(pack?.rules || []).map((r) => (
                <tr key={`${r.id}-${r.version}`} className="hover:bg-[#12243A]/60">
                  <td className="py-2.5 px-3 font-mono font-semibold text-[#16C7E8] whitespace-nowrap">
                    {r.id}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[#91A4B7]">v{r.version}</td>
                  <td className="py-2.5 px-3">
                    <div className="font-medium text-[#EAF2F8]">{r.title}</div>
                    <div className="text-[#91A4B7] mt-0.5">{r.description}</div>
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
            Chronological append-only ledger of uploads, pipeline runs, and reviewing officer decisions.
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
