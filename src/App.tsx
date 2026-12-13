import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  FolderKanban,
  LayoutDashboard,
  Upload,
  Compass,
  Box,
  ListChecks,
  HelpCircle,
  BookOpen,
  BarChart3,
  FileBarChart2,
  History,
  Settings,
  LogOut,
  Plus,
  Globe,
} from 'lucide-react';
import { api, setAuthToken } from './lib/api';
import { formatChainageDisplay } from './lib/format';
import { prefersReducedMotion } from './lib/threeUtils';
import type {
  AuthUser,
  DocumentItem,
  FindingItem,
  ProjectEntityItem,
  ProjectSummary,
} from './lib/types';
import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';
import { OverviewPage } from './pages/OverviewPage';
import { UploadInventoryPage } from './pages/UploadInventoryPage';
import { DigitalTwinPage } from './pages/DigitalTwinPage';
import { WorklistPage } from './pages/WorklistPage';
import { FindingViewerPage } from './pages/FindingViewerPage';
import { NeedsHumanPage } from './pages/NeedsHumanPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { ReportsEvalPage } from './pages/ReportsEvalPage';
import { AuditLogPage, RulesPage } from './pages/RulesAndAuditPage';
import { SettingsPage } from './pages/SettingsPage';

type NavTab =
  | 'overview'
  | 'projects'
  | 'upload'
  | 'twin'
  | 'explorer'
  | 'worklist'
  | 'finding'
  | 'needs_human'
  | 'rules'
  | 'analytics'
  | 'reports'
  | 'audit'
  | 'settings';

export default function App() {
  const [showLanding, setShowLanding] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [manualSignOut, setManualSignOut] = useState(false);
  const [authBootstrapping, setAuthBootstrapping] = useState(true);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [activeProject, setActiveProject] = useState<ProjectSummary | null>(null);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [docWarnings, setDocWarnings] = useState<string[]>([]);
  const [findings, setFindings] = useState<FindingItem[]>([]);
  const [entities, setEntities] = useState<ProjectEntityItem[]>([]);
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(null);
  const [tab, setTab] = useState<NavTab>('overview');
  const [loadingProject, setLoadingProject] = useState(false);

  // Create project form state
  const [showNewProject, setShowNewProject] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newHighway, setNewHighway] = useState('');
  const [newStartM, setNewStartM] = useState('');
  const [newEndM, setNewEndM] = useState('');
  const [projectError, setProjectError] = useState<string | null>(null);

  const reducedMotion = prefersReducedMotion();

  const selectedProjectIdRef = useRef<string>('');
  selectedProjectIdRef.current = selectedProjectId;

  const loadProjectData = useCallback(async (projectId: string) => {
    if (!projectId) return;
    setLoadingProject(true);
    try {
      const [proj, docsRes, findingsRes, entitiesRes] = await Promise.all([
        api.getProject(projectId),
        api.listDocuments(projectId),
        api.listFindings(projectId, {}),
        api.listEntities(projectId),
      ]);
      setActiveProject(proj);
      setDocuments(docsRes.documents);
      setDocWarnings(docsRes.warnings);
      setFindings(findingsRes.findings);
      setEntities(entitiesRes.entities);
    } finally {
      setLoadingProject(false);
    }
  }, []);

  const refreshAll = useCallback(
    async (overrideProjectId?: string) => {
      const res = await api.listProjects();
      setProjects(res.projects);
      const preferredId = overrideProjectId ?? selectedProjectIdRef.current;
      const targetId =
        preferredId && res.projects.some((p) => p.id === preferredId)
          ? preferredId
          : res.projects[0]?.id || '';
      if (targetId) {
        selectedProjectIdRef.current = targetId;
        setSelectedProjectId(targetId);
        await loadProjectData(targetId);
      }
    },
    [loadProjectData]
  );

  const ensureOpenSession = useCallback(async () => {
    setAuthBootstrapping(true);
    try {
      const status = await api.authStatus();
      if (status.demo_mode) {
        const res = await api.enterDemo('admin');
        setAuthToken(res.access_token);
        setUser(res.user);
      }
    } catch {
      // Fallback to manual login view if backend unreachable or demo_mode disabled
    } finally {
      setAuthBootstrapping(false);
    }
  }, []);

  useEffect(() => {
    if (user || manualSignOut) {
      setAuthBootstrapping(false);
      return;
    }
    void ensureOpenSession();
  }, [user, manualSignOut, ensureOpenSession]);

  useEffect(() => {
    if (!user) return;
    void refreshAll();
  }, [user, refreshAll]);

  async function handleCreateProject(e: React.FormEvent) {
    e.preventDefault();
    setProjectError(null);
    try {
      const created = await api.createProject({
        name: newName,
        project_code: newCode,
        highway_name: newHighway || undefined,
        start_chainage_m: newStartM ? Number(newStartM) : undefined,
        end_chainage_m: newEndM ? Number(newEndM) : undefined,
      });
      setShowNewProject(false);
      setNewName('');
      setNewCode('');
      setNewHighway('');
      setNewStartM('');
      setNewEndM('');
      setSelectedProjectId(created.id);
      setTab('overview');
      await refreshAll(created.id);
    } catch (err) {
      setProjectError(err instanceof Error ? err.message : 'Unable to create project.');
    }
  }

  function handleLogout() {
    setManualSignOut(true);
    setAuthToken(null);
    setUser(null);
    setProjects([]);
    setActiveProject(null);
    setSelectedProjectId('');
    setTab('overview');
  }

  function enterWorkspace(initialTab: NavTab) {
    setManualSignOut(false);
    setTab(initialTab);
    setShowLanding(false);
    if (!user) {
      void ensureOpenSession();
    }
  }

  if (showLanding) {
    return (
      <LandingPage
        onOpenWorkspace={() => enterWorkspace('overview')}
        onOpenUpload={() => enterWorkspace('upload')}
      />
    );
  }

  if (!user) {
    if (authBootstrapping && !manualSignOut) {
      return (
        <div className="min-h-screen bg-[#07111F] text-[#EAF2F8] flex items-center justify-center p-6 text-xs font-mono text-[#16C7E8]">
          Initializing MargDrishti DPR Workspace...
        </div>
      );
    }
    return (
      <LoginPage
        onAuthenticated={(u) => {
          setManualSignOut(false);
          setUser(u);
          setTab('overview');
        }}
        onBackToLanding={() => setShowLanding(true)}
      />
    );
  }

  const navItems: Array<{
    id: NavTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'projects', label: 'Projects', icon: FolderKanban },
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'upload', label: 'Upload & Inventory', icon: Upload },
    { id: 'twin', label: 'Digital Twin', icon: Compass },
    { id: 'explorer', label: '3D Explorer', icon: Box },
    { id: 'worklist', label: 'Worklist', icon: ListChecks },
    { id: 'needs_human', label: 'Needs Human', icon: HelpCircle },
    { id: 'analytics', label: 'Analytics', icon: BarChart3 },
    { id: 'reports', label: 'Reports & Eval', icon: FileBarChart2 },
    { id: 'rules', label: 'Rules & Coverage', icon: BookOpen },
    { id: 'audit', label: 'Audit Log', icon: History },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <div className="min-h-screen flex bg-[#07111F] text-[#EAF2F8]">
      {/* Sidebar (#0B1525) */}
      <aside className="w-60 bg-[#0B1525] text-[#EAF2F8] flex flex-col justify-between shrink-0 border-r border-[#20334A]">
        <div>
          <div className="px-5 py-4 border-b border-[#20334A]">
            <div className="text-base font-bold tracking-tight text-[#EAF2F8]">MargDrishti</div>
            <div className="text-[11px] font-mono text-[#16C7E8] mt-0.5">
              PRAGATI · 3D DPR Intelligence
            </div>
          </div>

          <nav className="p-3 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive =
                tab === item.id || (item.id === 'worklist' && tab === 'finding');
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-[#101F32] text-[#16C7E8] border border-[#20334A]'
                      : 'text-[#91A4B7] hover:bg-[#101F32]/70 hover:text-[#EAF2F8] border border-transparent'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                  {item.id === 'worklist' &&
                    activeProject &&
                    activeProject.counts.potential_discrepancies > 0 && (
                      <span className="ml-auto font-mono tabular-nums text-[11px] text-[#F59E0B]">
                        {activeProject.counts.potential_discrepancies}
                      </span>
                    )}
                  {item.id === 'needs_human' &&
                    activeProject &&
                    activeProject.counts.needs_human > 0 && (
                      <span className="ml-auto font-mono tabular-nums text-[11px] text-[#14B8A6]">
                        {activeProject.counts.needs_human}
                      </span>
                    )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-[#20334A] space-y-2.5">
          <div className="text-xs">
            <div className="font-medium text-[#EAF2F8] truncate">{user.display_name}</div>
            <div className="text-[11px] text-[#14B8A6] font-mono truncate">
              {user.role} {user.is_demo ? '· demo' : ''}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowLanding(true)}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-[#07111F] hover:border-[#16C7E8] border border-[#20334A] text-[#91A4B7] hover:text-[#EAF2F8] text-xs rounded whitespace-nowrap"
          >
            <Globe className="w-3.5 h-3.5" />
            3D Highway Vista
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-[#101F32] hover:border-[#16C7E8] border border-[#20334A] text-[#EAF2F8] text-xs rounded whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            Switch Role / Sign Out
          </button>
        </div>
      </aside>

      {/* Main Workstation Viewport */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Command Bar */}
        <header className="bg-[#0B1525] border-b border-[#20334A] px-6 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3 text-xs min-w-0">
            <select
              value={selectedProjectId}
              onChange={(e) => {
                const pid = e.target.value;
                setSelectedProjectId(pid);
                void loadProjectData(pid);
              }}
              className="font-semibold text-[#EAF2F8] border border-[#20334A] rounded px-2.5 py-1.5 bg-[#07111F] text-xs focus:outline-none focus:border-[#16C7E8]"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.project_code})
                </option>
              ))}
            </select>

            {activeProject && (
              <div className="hidden md:flex items-center gap-2 text-[#91A4B7] font-mono tabular-nums">
                <span className="text-[#16C7E8]">
                  Ch. {formatChainageDisplay(activeProject.start_chainage_m)}–
                  {formatChainageDisplay(activeProject.end_chainage_m)}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Run:{' '}
                  {activeProject.latest_run
                    ? `${activeProject.latest_run.status} (v${activeProject.latest_run.rule_pack_version})`
                    : 'Not run'}
                </span>
              </div>
            )}
          </div>

          <div className="text-xs text-[#91A4B7] whitespace-nowrap shrink-0">
            Decision Support · Officer Verification Required
          </div>
        </header>

        <main className="flex-1 p-6 max-w-[1440px] w-full mx-auto">
          <motion.div
            key={tab}
            initial={reducedMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: reducedMotion ? 0 : 0.16, ease: 'easeOut' }}
          >
              {tab === 'projects' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between bg-[#101F32] border border-[#20334A] rounded-md p-4">
                    <div>
                      <h2 className="text-base font-bold text-[#EAF2F8]">Accessible Projects</h2>
                      <p className="text-xs text-[#91A4B7] mt-0.5">
                        Select a corridor DPR package to inspect its 3D Digital Twin and evidence workbench.
                      </p>
                    </div>
                    {(user.role === 'admin' || user.role === 'analyst') && (
                      <button
                        type="button"
                        onClick={() => setShowNewProject((v) => !v)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#16C7E8] text-[#07111F] text-xs font-semibold rounded hover:bg-[#38D4F0] whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        New Project
                      </button>
                    )}
                  </div>

                  {showNewProject && (
                    <form
                      onSubmit={handleCreateProject}
                      className="bg-[#101F32] border border-[#20334A] rounded-md p-4 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs"
                    >
                      {projectError && (
                        <div className="md:col-span-3 text-[#FCA5A5] bg-[#EF4444]/10 border border-[#EF4444]/40 p-2 rounded">
                          {projectError}
                        </div>
                      )}
                      <input
                        required
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        placeholder="Project Name (e.g. NH-48 DPR Review)"
                        className="px-3 py-2 bg-[#07111F] border border-[#20334A] text-[#EAF2F8] placeholder:text-[#91A4B7]/60 rounded"
                      />
                      <input
                        required
                        value={newCode}
                        onChange={(e) => setNewCode(e.target.value)}
                        placeholder="Project Code (e.g. NH-48)"
                        className="px-3 py-2 bg-[#07111F] border border-[#20334A] text-[#EAF2F8] placeholder:text-[#91A4B7]/60 rounded"
                      />
                      <input
                        value={newHighway}
                        onChange={(e) => setNewHighway(e.target.value)}
                        placeholder="Corridor / Stretch Name"
                        className="px-3 py-2 bg-[#07111F] border border-[#20334A] text-[#EAF2F8] placeholder:text-[#91A4B7]/60 rounded"
                      />
                      <input
                        type="number"
                        value={newStartM}
                        onChange={(e) => setNewStartM(e.target.value)}
                        placeholder="Start Chainage (m, e.g. 116670)"
                        className="px-3 py-2 bg-[#07111F] border border-[#20334A] text-[#EAF2F8] placeholder:text-[#91A4B7]/60 rounded font-mono"
                      />
                      <input
                        type="number"
                        value={newEndM}
                        onChange={(e) => setNewEndM(e.target.value)}
                        placeholder="End Chainage (m, e.g. 172900)"
                        className="px-3 py-2 bg-[#07111F] border border-[#20334A] text-[#EAF2F8] placeholder:text-[#91A4B7]/60 rounded font-mono"
                      />
                      <button
                        type="submit"
                        className="px-4 py-2 bg-[#14B8A6] text-[#07111F] font-semibold rounded hover:bg-[#2DD4BF]"
                      >
                        Create Project
                      </button>
                    </form>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {projects.map((p) => (
                      <div
                        key={p.id}
                        onClick={() => {
                          setSelectedProjectId(p.id);
                          void loadProjectData(p.id);
                          setTab('overview');
                        }}
                        className={`bg-[#101F32] border rounded-md p-4 cursor-pointer transition-colors ${
                          p.id === selectedProjectId
                            ? 'border-[#16C7E8]'
                            : 'border-[#20334A] hover:border-[#16C7E8]/60'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-bold text-[#EAF2F8]">{p.name}</span>
                          <span className="text-xs font-mono text-[#16C7E8]">{p.project_code}</span>
                        </div>
                        <div className="text-xs text-[#91A4B7] mt-1">{p.highway_name || '—'}</div>
                        <div className="mt-3 pt-2 border-t border-[#20334A] flex items-center gap-4 text-xs font-mono tabular-nums text-[#C2D1DF]">
                          <span>{p.counts.documents} docs</span>
                          <span>{p.counts.facts} facts</span>
                          <span className="text-[#F59E0B]">
                            {p.counts.potential_discrepancies} findings
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {tab === 'overview' && activeProject && (
                <OverviewPage
                  project={activeProject}
                  findings={findings}
                  entities={entities}
                  user={user}
                  loading={loadingProject}
                  onRefresh={refreshAll}
                  onNavigate={(nextTab, fid) => {
                    if (fid) {
                      setSelectedFindingId(fid);
                      setTab('finding');
                    } else {
                      setTab(nextTab as NavTab);
                    }
                  }}
                />
              )}

              {tab === 'upload' && activeProject && (
                <UploadInventoryPage
                  project={activeProject}
                  documents={documents}
                  warnings={docWarnings}
                  user={user}
                  onRefresh={refreshAll}
                  onNavigate={(nextTab) => setTab(nextTab as NavTab)}
                />
              )}

              {tab === 'twin' && activeProject && (
                <DigitalTwinPage
                  project={activeProject}
                  findings={findings}
                  entities={entities}
                  initialMode="twin"
                  onInspectFinding={(fid) => {
                    setSelectedFindingId(fid);
                    setTab('finding');
                  }}
                />
              )}

              {tab === 'explorer' && activeProject && (
                <DigitalTwinPage
                  project={activeProject}
                  findings={findings}
                  entities={entities}
                  initialMode="library"
                  onInspectFinding={(fid) => {
                    setSelectedFindingId(fid);
                    setTab('finding');
                  }}
                />
              )}

              {tab === 'worklist' && activeProject && (
                <WorklistPage
                  project={activeProject}
                  documents={documents}
                  findings={findings}
                  entities={entities}
                  loading={loadingProject}
                  onSelectFinding={(fid) => {
                    setSelectedFindingId(fid);
                    setTab('finding');
                  }}
                  onNavigate={(nextTab) => setTab(nextTab as NavTab)}
                />
              )}

              {tab === 'finding' && selectedFindingId && (
                <FindingViewerPage
                  findingId={selectedFindingId}
                  user={user}
                  onBack={() => setTab('worklist')}
                  onOpenTwin={() => setTab('twin')}
                  onUpdated={refreshAll}
                />
              )}

              {tab === 'needs_human' && activeProject && (
                <NeedsHumanPage
                  projectId={activeProject.id}
                  runId={activeProject.latest_run?.id}
                  user={user}
                  onRefresh={refreshAll}
                />
              )}

              {tab === 'rules' && (
                <RulesPage
                  projectId={activeProject?.id}
                  runId={activeProject?.latest_run?.id}
                />
              )}

              {tab === 'analytics' && activeProject && (
                <AnalyticsPage
                  project={activeProject}
                  findings={findings}
                  documents={documents}
                  entities={entities}
                  onNavigate={(nextTab, fid) => {
                    if (fid) {
                      setSelectedFindingId(fid);
                      setTab('finding');
                    } else {
                      setTab(nextTab as NavTab);
                    }
                  }}
                />
              )}

              {tab === 'reports' && activeProject && (
                <ReportsEvalPage
                  project={activeProject}
                  documents={documents}
                  findings={findings}
                  user={user}
                />
              )}

              {tab === 'audit' && activeProject && (
                <AuditLogPage
                  projectId={activeProject.id}
                  refreshKey={`${activeProject.latest_run?.id || ''}:${activeProject.updated_at}:${documents.length}:${findings.length}`}
                />
              )}

              {tab === 'settings' && (
                <SettingsPage
                  user={user}
                  onSignOut={handleLogout}
                  onReturnLanding={() => setShowLanding(true)}
                />
              )}
            </motion.div>
        </main>
      </div>
    </div>
  );
}
