import { useEffect, useState } from 'react';
import { ShieldCheck, KeyRound, ArrowRight, ArrowLeft } from 'lucide-react';
import { api, setAuthToken } from '../lib/api';
import { CORRIDOR_POSTER_SRC } from '../lib/mediaManifest';
import type { AuthUser, UserRole } from '../lib/types';

interface LoginPageProps {
  onAuthenticated: (user: AuthUser) => void;
  onBackToLanding?: () => void;
}

export function LoginPage({ onAuthenticated, onBackToLanding }: LoginPageProps) {
  const [demoMode, setDemoMode] = useState(true);
  const [adminClaimed, setAdminClaimed] = useState(true);
  const [loadingStatus, setLoadingStatus] = useState(true);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [claimPassword, setClaimPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .authStatus()
      .then((s) => {
        setDemoMode(s.demo_mode);
        setAdminClaimed(s.admin_claimed);
      })
      .catch(() => {})
      .finally(() => setLoadingStatus(false));
  }, []);

  async function handleDemoEnter(role: UserRole) {
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.enterDemo(role);
      setAuthToken(res.access_token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start demo session.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.login(email, password);
      setAuthToken(res.access_token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAdminClaim(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.setupAdmin(claimPassword);
      setAuthToken(res.access_token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to claim admin password.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#07111F] text-[#EAF2F8] flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-4xl space-y-4">
        {onBackToLanding && (
          <button
            type="button"
            onClick={onBackToLanding}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#91A4B7] hover:text-[#16C7E8] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Return to 3D Corridor Overview
          </button>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 bg-[#101F32] border border-[#20334A] rounded-md overflow-hidden">
          <div className="relative bg-[#07111F] p-8 flex flex-col justify-between overflow-hidden border-b md:border-b-0 md:border-r border-[#20334A]">
            <img
              src={CORRIDOR_POSTER_SRC}
              alt="Highway corridor intelligence backdrop"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-15 pointer-events-none"
            />
            <div className="relative z-10">
              <div className="flex items-center gap-2 text-[#14B8A6] text-xs font-medium mb-4">
                <ShieldCheck className="w-4 h-4" />
                PRAGATI Platform · DPR Assurance Workspace
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-[#EAF2F8] mb-3">
                MargDrishti Command Centre
              </h1>
              <p className="text-sm text-[#91A4B7] leading-relaxed mb-6">
                Chainage-indexed Detailed Project Report evidence and deterministic validation engine.
                Transforms DPR schedules and cost workbooks into traceable facts for officer verification.
              </p>
              <div className="space-y-2.5 border-t border-[#162C46] pt-5 text-xs text-[#C2D1DF]">
                <div>· Deterministic YAML rule packs (R-A01..R-C03)</div>
                <div>· Five-state outcome model with explicit abstention</div>
                <div>· Page, bounding-box, and workbook cell provenance</div>
                <div>· Append-only review decisions and audit ledger</div>
              </div>
            </div>
            <div className="relative z-10 text-[11px] text-[#91A4B7] mt-8 pt-4 border-t border-[#162C46]">
              Decision support only. Machine-generated observations require reviewing officer confirmation.
            </div>
          </div>

          <div className="p-8 flex flex-col justify-center space-y-6">
            {error && (
              <div className="p-3 bg-[#EF4444]/10 border border-[#EF4444]/40 rounded text-xs text-[#FCA5A5]">
                {error}
              </div>
            )}

            {demoMode && (
              <div className="space-y-3">
                <h2 className="text-sm font-semibold text-[#EAF2F8]">
                  Enter NH-753B Prototype Workspace
                </h2>
                <p className="text-xs text-[#91A4B7]">
                  Select a role to evaluate role-based permissions and project isolation:
                </p>
                <div className="grid grid-cols-1 gap-2">
                  <button
                    type="button"
                    disabled={submitting || loadingStatus}
                    onClick={() => void handleDemoEnter('reviewer')}
                    className="flex items-center justify-between px-4 py-2.5 bg-[#16C7E8] text-[#07111F] text-xs font-semibold rounded hover:bg-[#38D4F0] disabled:opacity-50 whitespace-nowrap"
                  >
                    <span>Reviewing Officer (Accept / Reject / Comment)</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                  </button>
                  <button
                    type="button"
                    disabled={submitting || loadingStatus}
                    onClick={() => void handleDemoEnter('analyst')}
                    className="flex items-center justify-between px-4 py-2.5 bg-[#12243A] border border-[#24446B] text-[#EAF2F8] text-xs font-medium rounded hover:border-[#16C7E8] disabled:opacity-50 whitespace-nowrap"
                  >
                    <span>Project Analyst (Upload / Run / Export)</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                  </button>
                  <button
                    type="button"
                    disabled={submitting || loadingStatus}
                    onClick={() => void handleDemoEnter('admin')}
                    className="flex items-center justify-between px-4 py-2.5 bg-[#12243A] border border-[#24446B] text-[#EAF2F8] text-xs font-medium rounded hover:border-[#16C7E8] disabled:opacity-50 whitespace-nowrap"
                  >
                    <span>Administrator (Full Access &amp; Memberships)</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                  </button>
                </div>
              </div>
            )}

            {!adminClaimed ? (
              <form onSubmit={handleAdminClaim} className="space-y-3 pt-4 border-t border-[#162C46]">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#EAF2F8]">
                  <KeyRound className="w-3.5 h-3.5 text-[#14B8A6]" />
                  Initial Administrator Setup
                </div>
                <p className="text-xs text-[#91A4B7]">
                  Claim the local administrator password for <span className="font-mono text-[#EAF2F8]">admin@margdrishti.nhai.local</span>.
                </p>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={claimPassword}
                  onChange={(e) => setClaimPassword(e.target.value)}
                  placeholder="Set admin password (min 8 chars)"
                  className="w-full px-3 py-2 text-xs bg-[#07111F] border border-[#24446B] rounded text-[#EAF2F8] placeholder-[#91A4B7] focus:outline-none focus:border-[#16C7E8]"
                />
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2 px-4 bg-[#14B8A6] text-[#07111F] text-xs font-semibold rounded hover:bg-[#2DD4BF] disabled:opacity-50"
                >
                  Claim Admin Password
                </button>
              </form>
            ) : (
              <form onSubmit={handleLogin} className="space-y-3 pt-4 border-t border-[#162C46]">
                <h3 className="text-xs font-semibold text-[#EAF2F8]">Account Sign-In</h3>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="officer@margdrishti.nhai.local"
                  className="w-full px-3 py-2 text-xs bg-[#07111F] border border-[#24446B] rounded text-[#EAF2F8] placeholder-[#91A4B7] focus:outline-none focus:border-[#16C7E8]"
                />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  className="w-full px-3 py-2 text-xs bg-[#07111F] border border-[#24446B] rounded text-[#EAF2F8] placeholder-[#91A4B7] focus:outline-none focus:border-[#16C7E8]"
                />
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2 px-4 bg-[#12243A] border border-[#24446B] text-[#EAF2F8] text-xs font-medium rounded hover:border-[#16C7E8] disabled:opacity-50"
                >
                  Sign In
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
