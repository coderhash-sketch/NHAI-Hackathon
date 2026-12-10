import { Shield, LogOut, Monitor, Lock } from 'lucide-react';
import { detectSoftwareWebGL, prefersReducedMotion } from '../lib/threeUtils';
import type { AuthUser } from '../lib/types';

interface SettingsPageProps {
  user: AuthUser;
  onSignOut: () => void;
  onReturnLanding: () => void;
}

const ROLE_MATRIX: Array<{ capability: string; admin: boolean; analyst: boolean; reviewer: boolean }> = [
  { capability: 'View Projects & Findings', admin: true, analyst: true, reviewer: true },
  { capability: 'Upload DPR Documents & Run Pipeline', admin: true, analyst: true, reviewer: false },
  { capability: 'Run Blind Evaluation Benchmark', admin: true, analyst: true, reviewer: false },
  { capability: 'Accept / Reject / Comment Findings', admin: true, analyst: false, reviewer: true },
  { capability: 'Resolve Ambiguous Entities & Needs-Human', admin: true, analyst: false, reviewer: true },
  { capability: 'Export Appraisal Reports (PDF/CSV/JSON)', admin: true, analyst: true, reviewer: true },
  { capability: 'Manage Project Memberships', admin: true, analyst: false, reviewer: false },
];

export function SettingsPage({ user, onSignOut, onReturnLanding }: SettingsPageProps) {
  const isSoftwareGl = detectSoftwareWebGL();
  const reducedMotion = prefersReducedMotion();

  return (
    <div className="space-y-6">
      <div className="bg-[#101F32] border border-[#20334A] rounded-md p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-[#EAF2F8]">Workspace Session &amp; Platform Settings</h2>
          <p className="text-xs text-[#91A4B7] mt-0.5">
            Active officer identity, server-enforced RBAC policy matrix, and 3D viewport runtime capabilities.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onReturnLanding}
            className="px-3.5 py-2 bg-[#12243A] border border-[#24446B] text-[#EAF2F8] text-xs font-medium rounded hover:border-[#16C7E8] whitespace-nowrap"
          >
            View 3D Landing Vista
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#EF4444]/15 border border-[#EF4444]/40 text-[#FCA5A5] text-xs font-medium rounded hover:bg-[#EF4444]/25 whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            Switch Role / Sign Out
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-[#101F32] border border-[#20334A] rounded-md p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#EAF2F8]">
            <Shield className="w-4 h-4 text-[#14B8A6]" />
            Active Officer Identity
          </div>
          <div className="space-y-2 text-xs pt-2 border-t border-[#162C46]">
            <div className="flex justify-between">
              <span className="text-[#91A4B7]">Display Name</span>
              <span className="font-medium text-[#EAF2F8]">{user.display_name}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#91A4B7]">Email Identifier</span>
              <span className="font-mono text-[#EAF2F8]">{user.email}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#91A4B7]">Assigned Role</span>
              <span className="font-mono text-[#16C7E8] uppercase">{user.role}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#91A4B7]">Session Mode</span>
              <span className="font-mono text-[#EAF2F8]">
                {user.is_demo ? 'Prototype Demo Workspace' : 'Authenticated Local Account'}
              </span>
            </div>
          </div>
        </div>

        <div className="bg-[#101F32] border border-[#20334A] rounded-md p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#EAF2F8]">
            <Monitor className="w-4 h-4 text-[#16C7E8]" />
            3D WebGL &amp; Accessibility Runtime
          </div>
          <div className="space-y-2 text-xs pt-2 border-t border-[#162C46]">
            <div className="flex justify-between">
              <span className="text-[#91A4B7]">WebGL Pipeline Mode</span>
              <span className="font-mono text-[#EAF2F8]">
                {isSoftwareGl ? 'Software / Safe Rasterizer (1x DPR)' : 'Hardware Accelerated (ACES PBR)'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#91A4B7]">Reduced Motion Preference</span>
              <span className="font-mono text-[#EAF2F8]">
                {reducedMotion ? 'Enabled (Static Safe)' : 'Standard Smooth Damping'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#91A4B7]">Engineering Validation Engine</span>
              <span className="font-mono text-[#14B8A6]">Deterministic YAML Rules Only (LLM Off)</span>
            </div>
          </div>
        </div>
      </div>

      {/* Server-Enforced RBAC Matrix */}
      <div className="bg-[#101F32] border border-[#20334A] rounded-md overflow-hidden">
        <div className="px-4 py-3 border-b border-[#162C46] flex items-center gap-2">
          <Lock className="w-4 h-4 text-[#14B8A6]" />
          <h3 className="text-xs font-semibold text-[#EAF2F8]">
            Role-Based Access Control (RBAC) Enforcement Matrix
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#07111F] border-b border-[#162C46] text-[#91A4B7]">
                <th className="py-2.5 px-4">Workspace Action</th>
                <th className="py-2.5 px-4 text-center">Admin</th>
                <th className="py-2.5 px-4 text-center">Analyst</th>
                <th className="py-2.5 px-4 text-center">Reviewer</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#13263E] font-mono">
              {ROLE_MATRIX.map((row) => (
                <tr key={row.capability} className="hover:bg-[#12243A]/60">
                  <td className="py-2.5 px-4 font-sans text-[#EAF2F8]">{row.capability}</td>
                  <td className="py-2.5 px-4 text-center text-[#14B8A6]">
                    {row.admin ? 'Permitted' : '—'}
                  </td>
                  <td className="py-2.5 px-4 text-center text-[#16C7E8]">
                    {row.analyst ? 'Permitted' : '—'}
                  </td>
                  <td className="py-2.5 px-4 text-center text-[#EAF2F8]">
                    {row.reviewer ? 'Permitted' : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
