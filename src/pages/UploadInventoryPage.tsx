import { useEffect, useRef, useState } from 'react';
import {
  Upload,
  AlertTriangle,
  Play,
  FileText,
  Sparkles,
  RefreshCw,
  CheckCircle2,
  GitCompare,
  Activity,
  FolderCheck,
  FolderOpen,
  FolderPlus,
  Trash2,
  Download,
  Loader2,
} from 'lucide-react';
import { api, apiFetchBlob, ApiError } from '../lib/api';
import { formatDocType, formatFileSize, formatTimestamp } from '../lib/format';
import type {
  AuthUser,
  DocumentItem,
  ProjectCompletenessReport,
  ProjectDiagnosticsReport,
  ProjectSummary,
  VersionComparisonResult,
} from '../lib/types';

interface UploadInventoryPageProps {
  project: ProjectSummary;
  documents: DocumentItem[];
  warnings: string[];
  user: AuthUser;
  onRefresh: (overrideProjectId?: string) => Promise<void>;
  onNavigate: (tab: string) => void;
}

const DOC_TYPE_OPTIONS = [
  'report',
  'tcs_schedule',
  'tcs_drawing',
  'schedule_a',
  'schedule_b',
  'schedule_c',
  'schedule_d',
  'traffic_survey',
  'pavement_design',
  'workbook',
  'presentation',
  'supporting_technical',
  'unknown',
];

const ACCEPTED_FILE_EXTENSIONS =
  '.pdf,.xlsx,.xlsm,.xls,.csv,.tsv,.pptx,.pptm,.ppt,.docx,.docm,.doc,.rtf,.txt,.md';

const IGNORED_OS_FILES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);

interface WebkitFileEntry {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (cb: (file: File) => void, err?: () => void) => void;
  createReader?: () => {
    readEntries: (cb: (entries: WebkitFileEntry[]) => void, err?: () => void) => void;
  };
}

async function collectDroppedFiles(dataTransfer: DataTransfer): Promise<File[]> {
  const collected: File[] = [];
  const items = Array.from(dataTransfer.items || []);

  async function walkEntry(entry: WebkitFileEntry): Promise<void> {
    if (entry.isFile && entry.file) {
      await new Promise<void>((resolve) => {
        entry.file!(
          (file) => {
            if (!IGNORED_OS_FILES.has(file.name.toLowerCase()) && !file.name.startsWith('~$')) {
              collected.push(file);
            }
            resolve();
          },
          () => resolve()
        );
      });
      return;
    }
    if (entry.isDirectory && entry.createReader) {
      const reader = entry.createReader();
      while (true) {
        const batch = await new Promise<WebkitFileEntry[]>((resolve) => {
          reader.readEntries(
            (entries) => resolve(entries),
            () => resolve([])
          );
        });
        if (batch.length === 0) break;
        for (const child of batch) {
          await walkEntry(child);
        }
      }
    }
  }

  const entries = items
    .map((it) =>
      typeof (it as unknown as { webkitGetAsEntry?: () => WebkitFileEntry | null }).webkitGetAsEntry === 'function'
        ? (it as unknown as { webkitGetAsEntry: () => WebkitFileEntry | null }).webkitGetAsEntry()
        : null
    )
    .filter((e): e is WebkitFileEntry => e !== null);

  if (entries.length > 0) {
    for (const entry of entries) {
      await walkEntry(entry);
    }
    return collected;
  }

  return Array.from(dataTransfer.files || []).filter(
    (f) => !IGNORED_OS_FILES.has(f.name.toLowerCase()) && !f.name.startsWith('~$')
  );
}

type SubTab = 'inventory' | 'completeness' | 'versions' | 'diagnostics';

function isSyntheticFixtureFiles(files: File[]): boolean {
  return files.length > 0 && files.every((f) => f.name.toUpperCase().startsWith('NH753B_'));
}

function deriveProjectMetaFromFiles(files: File[], customTitle?: string): {
  name: string;
  project_code: string;
} {
  const joinedNames = files.map((f) => f.name).join(' ');
  const hwyMatch = joinedNames.match(/\b(NH|SH|MDR|NE|EW|NS)[-\s]?(\d+[A-Z]?)\b/i);
  const projectCode = hwyMatch ? `${hwyMatch[1].toUpperCase()}-${hwyMatch[2].toUpperCase()}` : 'DPR-AUTO';

  const trimmedTitle = customTitle?.trim();
  if (trimmedTitle) {
    return { name: trimmedTitle, project_code: projectCode };
  }

  const primary =
    files.find((f) => /\.(pdf|docx?|pptx?)$/i.test(f.name))?.name ||
    files[0]?.name ||
    'Uploaded DPR';
  const base = primary
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    name: base ? `DPR Review — ${base.slice(0, 56)}` : 'Uploaded DPR Review',
    project_code: projectCode,
  };
}

export function UploadInventoryPage({
  project,
  documents,
  warnings,
  user,
  onRefresh,
  onNavigate,
}: UploadInventoryPageProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const [activeSubTab, setActiveSubTab] = useState<SubTab>('inventory');
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  const [autoRunPipeline, setAutoRunPipeline] = useState(true);
  const [running, setRunning] = useState(false);
  const [versionTag, setVersionTag] = useState('v1');
  const [busyDocId, setBusyDocId] = useState<string | null>(null);

  const hasSyntheticFixtures = documents.some((d) => d.version_tag === 'synthetic-nh753b-v1');
  const [uploadTargetMode, setUploadTargetMode] = useState<'new_project' | 'current_project'>(
    hasSyntheticFixtures || project.project_code === 'NH-753B' ? 'new_project' : 'current_project'
  );
  const [newProjectTitle, setNewProjectTitle] = useState('');

  const [uploadReport, setUploadReport] = useState<
    Array<{ status: string; filename: string; warning?: string; error?: { message: string } }>
  >([]);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const [completeness, setCompleteness] = useState<ProjectCompletenessReport | null>(null);
  const [diagnostics, setDiagnostics] = useState<ProjectDiagnosticsReport | null>(null);
  const [versionComp, setVersionComp] = useState<VersionComparisonResult | null>(null);
  const [baselineVer, setBaselineVer] = useState('');
  const [targetVer, setTargetVer] = useState('');
  const [pipelineStage, setPipelineStage] = useState<
    null | 'workspace' | 'uploading' | 'rules' | 'syncing' | 'done'
  >(null);
  const [lastCompletedSummary, setLastCompletedSummary] = useState<{
    projectId: string;
    fileCount: number;
    runId?: string;
    findingsCount?: number;
    needsHumanCount?: number;
  } | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const canUpload = user.role === 'admin' || user.role === 'analyst';

  useEffect(() => {
    setUploadTargetMode(
      hasSyntheticFixtures || project.project_code === 'NH-753B' ? 'new_project' : 'current_project'
    );
  }, [project.id, project.project_code, hasSyntheticFixtures]);

  useEffect(() => {
    const el = folderInputRef.current;
    if (el) {
      el.setAttribute('webkitdirectory', '');
      el.setAttribute('directory', '');
    }
  }, [canUpload, activeSubTab]);

  async function loadPanels(projectIdOverride?: string) {
    const pid = projectIdOverride || project?.id;
    if (!pid) return;
    const isSwitchingProject = Boolean(projectIdOverride && projectIdOverride !== project?.id);
    const reqBase = isSwitchingProject ? undefined : baselineVer || undefined;
    const reqTarget = isSwitchingProject ? undefined : targetVer || undefined;
    try {
      const [comp, diag, vcomp] = await Promise.all([
        api.getCompleteness(pid),
        api.getDiagnostics(pid),
        api.compareVersions(pid, reqBase, reqTarget),
      ]);
      setCompleteness(comp);
      setDiagnostics(diag);
      setVersionComp(vcomp);
      if (isSwitchingProject || !baselineVer) setBaselineVer(vcomp.baseline_version || '');
      if (isSwitchingProject || !targetVer) setTargetVer(vcomp.target_version || '');
    } catch {
      // Panels gracefully reflect error on explicit refresh
    }
  }

  useEffect(() => {
    void loadPanels();
  }, [project.id, project.latest_run?.id, project.updated_at, documents.length]);

  async function handleCompareVersions(base: string, target: string) {
    setBaselineVer(base);
    setTargetVer(target);
    try {
      const res = await api.compareVersions(project.id, base, target);
      setVersionComp(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to compare versions.');
    }
  }

  async function resolveTargetProjectIdForUpload(files: File[]): Promise<string> {
    if (uploadTargetMode === 'new_project' && !isSyntheticFixtureFiles(files)) {
      const meta = deriveProjectMetaFromFiles(files, newProjectTitle);
      setUploadProgress(`Creating isolated DPR project "${meta.name}"...`);
      const created = await api.createProject({
        name: meta.name,
        project_code: meta.project_code,
      });
      setNewProjectTitle('');
      return created.id;
    }
    return project.id;
  }

  async function handleFileArray(rawFiles: File[]) {
    const files = rawFiles.filter(
      (f) => f.size > 0 && !IGNORED_OS_FILES.has(f.name.toLowerCase()) && !f.name.startsWith('~$')
    );
    if (files.length === 0) {
      setError('No readable document files found in the selection.');
      return;
    }
    if (!project?.id && uploadTargetMode === 'current_project') {
      setError('No active project selected. Please select or create a project before uploading.');
      return;
    }

    if (inputRef.current) inputRef.current.value = '';
    if (folderInputRef.current) folderInputRef.current.value = '';

    setUploading(true);
    setError(null);
    setBanner(null);
    setUploadReport([]);
    setLastCompletedSummary(null);
    setPipelineStage('workspace');

    const allResults: Array<{
      status: string;
      filename: string;
      warning?: string;
      error?: { message: string };
    }> = [];

    const CHUNK_SIZE = 10;
    const totalBatches = Math.ceil(files.length / CHUNK_SIZE);

    try {
      const targetProjectId = await resolveTargetProjectIdForUpload(files);
      setPipelineStage('uploading');

      for (let i = 0; i < files.length; i += CHUNK_SIZE) {
        const chunk = files.slice(i, i + CHUNK_SIZE);
        const batchIdx = Math.floor(i / CHUNK_SIZE) + 1;
        setUploadProgress(
          `Uploading & classifying batch ${batchIdx} of ${totalBatches} (${Math.min(
            i + chunk.length,
            files.length
          )} / ${files.length} files)...`
        );
        try {
          const res = await api.uploadDocuments(targetProjectId, chunk, versionTag);
          if (Array.isArray(res.results)) {
            allResults.push(...res.results);
          }
        } catch (err) {
          if (err instanceof ApiError && err.data && typeof err.data === 'object') {
            const payload = err.data as {
              results?: Array<{ status: string; filename: string; warning?: string; error?: { message: string } }>;
            };
            if (Array.isArray(payload.results)) {
              allResults.push(...payload.results);
              continue;
            }
          }
          throw err;
        }
      }

      setUploadReport(allResults);
      const uploadedCount = allResults.filter((r) => r.status === 'uploaded').length;
      const dupCount = allResults.filter((r) => r.status === 'duplicate_warning').length;
      const rejectedCount = allResults.filter((r) => r.status === 'rejected').length;

      setPipelineStage('syncing');
      await onRefresh(targetProjectId);
      await loadPanels(targetProjectId);

      if (autoRunPipeline && uploadedCount + dupCount > 0) {
        setUploadProgress('Parsing documents, resolving entities & running deterministic rules...');
        setPipelineStage('rules');
        setRunning(true);
        try {
          const runRes = await api.startRun(targetProjectId);
          setPipelineStage('syncing');
          setUploadProgress('Synchronizing Worklist, Analytics, Needs Human, Rules & Reports...');
          await onRefresh(targetProjectId);
          await loadPanels(targetProjectId);
          setPipelineStage('done');
          const counts = runRes.run?.summary?.counts;
          setLastCompletedSummary({
            projectId: targetProjectId,
            fileCount: uploadedCount + dupCount,
            runId: runRes.run_id,
            findingsCount: counts?.findings ?? 0,
            needsHumanCount: counts?.needs_human ?? 0,
          });
          setBanner(
            `Pipeline completed for ${uploadedCount + dupCount} file(s): ${counts?.findings ?? 0} discrepancy finding(s) and ${counts?.needs_human ?? 0} human-review item(s) updated across all workspace sections.`
          );
          return;
        } finally {
          setRunning(false);
        }
      }

      setPipelineStage(null);
      setBanner(
        `Scanned ${files.length} file(s): ${uploadedCount} inventoried${
          dupCount ? `, ${dupCount} duplicate(s)` : ''
        }${rejectedCount ? `, ${rejectedCount} skipped/rejected` : ''}.`
      );
    } catch (err) {
      setPipelineStage(null);
      if (allResults.length > 0) {
        setUploadReport(allResults);
      }
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploadProgress(null);
      setUploading(false);
    }
  }

  async function handleFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    await handleFileArray(Array.from(fileList));
  }

  async function handleOverrideClassification(doc: DocumentItem, newType: string) {
    setBusyDocId(doc.id);
    setError(null);
    setBanner(null);
    try {
      await api.updateDocumentClassification(doc.id, { document_type: newType });
      setBanner(`Updated classification for ${doc.filename} to ${formatDocType(newType)}.`);
      await onRefresh();
      await loadPanels();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update classification.');
    } finally {
      setBusyDocId(null);
    }
  }

  async function handleReprocessDocument(doc: DocumentItem) {
    setBusyDocId(doc.id);
    setError(null);
    setBanner(null);
    try {
      const res = await api.reprocessDocument(doc.id);
      setBanner(
        `Reprocessed ${doc.filename}: status ${res.document.parse_status} in ${res.document.processing_duration_ms ?? 0} ms.`
      );
      await onRefresh();
      await loadPanels();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reprocess failed.');
    } finally {
      setBusyDocId(null);
    }
  }

  async function handleStartProcessing() {
    setRunning(true);
    setError(null);
    setPipelineStage('rules');
    try {
      const runRes = await api.startRun(project.id);
      setPipelineStage('syncing');
      await onRefresh(project.id);
      await loadPanels(project.id);
      setPipelineStage('done');
      const counts = runRes.run?.summary?.counts;
      setLastCompletedSummary({
        projectId: project.id,
        fileCount: documents.length,
        runId: runRes.run_id,
        findingsCount: counts?.findings ?? 0,
        needsHumanCount: counts?.needs_human ?? 0,
      });
      setBanner(
        `Pipeline completed: ${counts?.findings ?? 0} discrepancy finding(s) and ${counts?.needs_human ?? 0} human-review item(s) updated across all workspace sections.`
      );
    } catch (err) {
      setPipelineStage(null);
      setError(err instanceof Error ? err.message : 'Processing failed.');
    } finally {
      setRunning(false);
    }
  }

  async function handleQuickDownloadPdf() {
    const pid = lastCompletedSummary?.projectId || project.id;
    const rid = lastCompletedSummary?.runId || project.latest_run?.id;
    if (!pid) return;
    setDownloadingPdf(true);
    setError(null);
    try {
      const created = await api.createExport(pid, {
        run_id: rid,
        format: 'pdf',
        include_needs_human: true,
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
      setError(err instanceof Error ? err.message : 'Unable to generate PDF report.');
    } finally {
      setDownloadingPdf(false);
    }
  }

  async function handleLoadSynthetic() {
    setRunning(true);
    setError(null);
    try {
      await api.loadSyntheticDemo(project.id);
      await onRefresh(project.id);
      await loadPanels();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load synthetic fixtures.');
    } finally {
      setRunning(false);
    }
  }

  async function handleClearSynthetic() {
    setRunning(true);
    setError(null);
    setBanner(null);
    try {
      const res = await api.clearSyntheticDocuments(project.id);
      setBanner(`Cleared ${res.removed_documents} synthetic NH-753B fixture document(s) from this project.`);
      await onRefresh(project.id);
      await loadPanels();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear synthetic fixtures.');
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 bg-[#101F32] border border-[#20334A] rounded-md p-5">
        <div>
          <h2 className="text-base font-bold text-[#EAF2F8]">
            DPR Package Ingestion, Completeness &amp; Diagnostics
          </h2>
          <p className="text-xs text-[#91A4B7] mt-0.5">
            Supported formats: PDF, Excel (.xlsx/.xlsm/.xls), CSV/TSV, PowerPoint (.pptx/.pptm/.ppt), Word (.docx/.docm/.doc), RTF, and TXT/MD — upload individual files or an entire local folder (max 50 MB/file).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canUpload && hasSyntheticFixtures && (
            <button
              type="button"
              disabled={running}
              onClick={() => void handleClearSynthetic()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#12243A] border border-[#EF4444]/40 text-[#FCA5A5] text-xs font-medium rounded hover:border-[#EF4444] disabled:opacity-50 whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear Synthetic Fixtures
            </button>
          )}
          <button
            type="button"
            disabled={running}
            onClick={() => void handleLoadSynthetic()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#12243A] border border-[#24446B] text-[#EAF2F8] text-xs font-medium rounded hover:border-[#14B8A6] disabled:opacity-50 whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#14B8A6]" />
            Load Synthetic NH-753B Package
          </button>
          {canUpload && (
            <button
              type="button"
              disabled={running || documents.length === 0}
              onClick={() => void handleStartProcessing()}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#16C7E8] text-[#07111F] text-xs font-semibold rounded hover:bg-[#38D4F0] disabled:opacity-50 whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              {running ? 'Running Pipeline...' : 'Start Processing'}
            </button>
          )}
        </div>
      </div>

      {/* Sub-navigation bar */}
      <div className="flex flex-wrap items-center gap-2 bg-[#0B1525] border border-[#20334A] rounded-md p-2">
        {[
          { id: 'inventory' as const, label: `Document Inventory (${documents.length})`, icon: FileText },
          {
            id: 'completeness' as const,
            label: `Package Completeness (${completeness?.readiness_pct ?? 0}%)`,
            icon: FolderCheck,
          },
          { id: 'versions' as const, label: 'Version Comparison', icon: GitCompare },
          { id: 'diagnostics' as const, label: 'Processing Diagnostics', icon: Activity },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSubTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#16C7E8] text-[#07111F] font-semibold'
                  : 'text-[#C2D1DF] hover:bg-[#101F32]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {error && (
        <div className="p-3 bg-[#EF4444]/10 border border-[#EF4444]/40 rounded text-xs text-[#FCA5A5]">
          {error}
        </div>
      )}
      {banner && (
        <div className="p-3 bg-[#14B8A6]/15 border border-[#14B8A6]/40 rounded text-xs text-[#5EEAD4]">
          {banner}
        </div>
      )}

      {activeSubTab === 'inventory' && (
        <>
          {!canUpload && (
            <div className="p-3 bg-[#101F32] border border-[#20334A] rounded text-xs text-[#91A4B7]">
              Your current role (<span className="font-mono text-[#16C7E8]">{user.role}</span>) has read-only access to the package inventory. Switch to Analyst or Admin to upload or reclassify documents.
            </div>
          )}

          {canUpload && (
            <div className="space-y-3">
              {/* Project Isolation Selector */}
              <div className="bg-[#0B1525] border border-[#20334A] rounded-md p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <FolderPlus className="w-4 h-4 text-[#16C7E8] shrink-0 mt-0.5" />
                  <div className="text-xs">
                    <div className="font-semibold text-[#EAF2F8]">
                      Target Workspace for Uploaded DPR
                    </div>
                    <div className="text-[11px] text-[#91A4B7] mt-0.5">
                      {hasSyntheticFixtures || project.project_code === 'NH-753B'
                        ? 'Current project contains NH-753B synthetic demo fixtures. Creating a new isolated project prevents NH-753B findings from mixing with your uploaded highway DPR.'
                        : `Upload into a brand-new corridor project or append revisions into "${project.name}".`}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setUploadTargetMode('new_project')}
                    className={`px-3 py-1.5 rounded border font-medium whitespace-nowrap ${
                      uploadTargetMode === 'new_project'
                        ? 'bg-[#14B8A6]/15 border-[#14B8A6] text-[#14B8A6]'
                        : 'bg-[#101F32] border-[#20334A] text-[#91A4B7] hover:text-[#EAF2F8]'
                    }`}
                  >
                    New Isolated Project (Recommended)
                  </button>
                  <button
                    type="button"
                    onClick={() => setUploadTargetMode('current_project')}
                    className={`px-3 py-1.5 rounded border font-medium whitespace-nowrap ${
                      uploadTargetMode === 'current_project'
                        ? 'bg-[#16C7E8]/15 border-[#16C7E8] text-[#16C7E8]'
                        : 'bg-[#101F32] border-[#20334A] text-[#91A4B7] hover:text-[#EAF2F8]'
                    }`}
                  >
                    Append to {project.project_code}
                  </button>
                  {uploadTargetMode === 'new_project' && (
                    <input
                      type="text"
                      value={newProjectTitle}
                      onChange={(e) => setNewProjectTitle(e.target.value)}
                      placeholder="Optional project title (auto-detected if blank)"
                      className="w-64 px-2.5 py-1.5 bg-[#07111F] border border-[#24446B] rounded text-xs text-[#EAF2F8] placeholder:text-[#91A4B7]/60"
                    />
                  )}
                </div>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  void (async () => {
                    const files = await collectDroppedFiles(e.dataTransfer);
                    await handleFileArray(files);
                  })();
                }}
                className={`border-2 border-dashed rounded-md p-6 text-center transition-colors ${
                  dragging
                    ? 'border-[#16C7E8] bg-[#12243A]'
                    : 'border-[#24446B] bg-[#101F32] hover:border-[#16C7E8]/60'
                }`}
              >
                <input
                  ref={inputRef}
                  type="file"
                  multiple
                  accept={ACCEPTED_FILE_EXTENSIONS}
                  className="hidden"
                  onChange={(e) => void handleFiles(e.target.files)}
                />
                <input
                  ref={folderInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => void handleFiles(e.target.files)}
                />
                <Upload className="w-6 h-6 text-[#16C7E8] mx-auto mb-2" />
                <div className="text-xs font-medium text-[#EAF2F8]">
                  {uploading
                    ? uploadProgress || 'Uploading, hashing, and classifying DPR artifacts...'
                    : 'Upload Local DPR Folder or Files — Scans & Runs Complete Validation Pipeline'}
                </div>
                <div className="text-[11px] text-[#91A4B7] mt-1">
                  Drag and drop a folder or files here, or use the buttons below · PDF · Excel (.xlsx/.xlsm/.xls) · CSV/TSV · PowerPoint (.pptx/.pptm/.ppt) · Word (.docx/.doc/.rtf) · TXT/MD
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-center gap-2.5">
                  <label className="inline-flex items-center gap-1.5 text-xs text-[#91A4B7]">
                    <span>Revision tag:</span>
                    <input
                      type="text"
                      value={versionTag}
                      onChange={(e) => setVersionTag(e.target.value)}
                      placeholder="v1"
                      className="w-20 px-2 py-1.5 bg-[#07111F] border border-[#24446B] rounded text-xs font-mono text-[#EAF2F8]"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={uploading || running}
                    onClick={() => inputRef.current?.click()}
                    className="px-4 py-1.5 bg-[#16C7E8] text-[#07111F] text-xs font-semibold rounded hover:bg-[#38D4F0] disabled:opacity-50"
                  >
                    Select Files
                  </button>
                  <button
                    type="button"
                    disabled={uploading || running}
                    onClick={() => folderInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-[#12243A] border border-[#24446B] text-[#EAF2F8] text-xs font-semibold rounded hover:border-[#16C7E8] disabled:opacity-50"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-[#16C7E8]" />
                    Select Local Folder
                  </button>
                </div>
                <label className="mt-3 inline-flex items-center justify-center gap-2 text-xs text-[#C2D1DF] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autoRunPipeline}
                    onChange={(e) => setAutoRunPipeline(e.target.checked)}
                    className="rounded border-[#24446B] bg-[#07111F] text-[#16C7E8] focus:ring-0"
                  />
                  <span>
                    Auto-run complete 6-stage technical validation pipeline immediately after scanning &amp; uploading
                  </span>
                </label>
              </div>
            </div>
          )}

          {pipelineStage && (
            <div className="bg-[#0B1525] border border-[#16C7E8]/40 rounded-md p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 font-semibold text-[#EAF2F8]">
                  {pipelineStage === 'done' ? (
                    <CheckCircle2 className="w-4 h-4 text-[#14B8A6]" />
                  ) : (
                    <Loader2 className="w-4 h-4 text-[#16C7E8] animate-spin" />
                  )}
                  <span>
                    {pipelineStage === 'done'
                      ? 'Complete Validation Pipeline Finished — All Sections Synchronized'
                      : uploadProgress || 'Executing DPR Ingestion & Deterministic Validation Pipeline...'}
                  </span>
                </div>
                {lastCompletedSummary && pipelineStage === 'done' && (
                  <button
                    type="button"
                    disabled={downloadingPdf}
                    onClick={() => void handleQuickDownloadPdf()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#14B8A6] text-[#07111F] font-semibold rounded hover:bg-[#2DD4BF] disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {downloadingPdf ? 'Preparing PDF...' : 'Download Full PDF Report'}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px] font-mono">
                {[
                  { key: 'workspace', label: '01. Workspace' },
                  { key: 'uploading', label: '02. Upload & Hash' },
                  { key: 'rules', label: '03. Parse & Rules' },
                  { key: 'syncing', label: '04. Sync Sections' },
                  { key: 'done', label: '05. Reports Ready' },
                ].map((step, idx) => {
                  const order = ['workspace', 'uploading', 'rules', 'syncing', 'done'];
                  const currentIdx = order.indexOf(pipelineStage);
                  const completed = currentIdx > idx || pipelineStage === 'done';
                  const active = currentIdx === idx && pipelineStage !== 'done';
                  return (
                    <div
                      key={step.key}
                      className={`px-2.5 py-1.5 rounded border ${
                        completed
                          ? 'bg-[#14B8A6]/15 border-[#14B8A6]/50 text-[#14B8A6]'
                          : active
                            ? 'bg-[#16C7E8]/15 border-[#16C7E8] text-[#16C7E8]'
                            : 'bg-[#07111F] border-[#162C46] text-[#91A4B7]'
                      }`}
                    >
                      {step.label}
                    </div>
                  );
                })}
              </div>

              {pipelineStage === 'done' && (
                <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                  <span className="text-[#91A4B7] mr-1">Jump to updated sections:</span>
                  {[
                    { id: 'worklist', label: 'Worklist Findings' },
                    { id: 'reports', label: 'Reports & Eval' },
                    { id: 'analytics', label: 'Analytics' },
                    { id: 'needs_human', label: 'Needs Human' },
                    { id: 'rules', label: 'Rules & Coverage' },
                    { id: 'projects', label: 'Projects' },
                    { id: 'audit', label: 'Audit Log' },
                  ].map((dest) => (
                    <button
                      key={dest.id}
                      type="button"
                      onClick={() => onNavigate(dest.id)}
                      className="px-2.5 py-1 bg-[#101F32] border border-[#24446B] text-[#EAF2F8] rounded hover:border-[#16C7E8] text-[11px] font-medium"
                    >
                      {dest.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {uploadReport.length > 0 && (
            <div className="bg-[#101F32] border border-[#20334A] rounded-md p-4 space-y-2">
              <div className="text-xs font-semibold text-[#EAF2F8]">Latest Upload Results</div>
              {uploadReport.map((item, idx) => (
                <div
                  key={idx}
                  className="text-xs flex items-center justify-between py-1.5 border-b border-[#162C46] last:border-0"
                >
                  <span className="font-mono text-[#EAF2F8]">{item.filename}</span>
                  {item.status === 'uploaded' && (
                    <span className="text-[#14B8A6] font-medium">Inventoried</span>
                  )}
                  {item.status === 'duplicate_warning' && (
                    <span className="text-[#FCD34D]">{item.warning}</span>
                  )}
                  {item.status === 'rejected' && (
                    <span className="text-[#FCA5A5]">{item.error?.message}</span>
                  )}
                </div>
              ))}
            </div>
          )}

          {warnings.length > 0 && (
            <div className="bg-[#F59E0B]/10 border border-[#F59E0B]/40 rounded-md p-3 space-y-1">
              {warnings.map((w, i) => (
                <div key={i} className="flex items-start gap-2 text-xs text-[#FCD34D]">
                  <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}

          <div className="bg-[#101F32] border border-[#20334A] rounded-md overflow-hidden">
            <div className="px-4 py-3 border-b border-[#162C46] flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-[#EAF2F8]">
                Inventoried Documents ({documents.length})
              </h3>
              <span className="text-[11px] text-[#91A4B7]">
                SHA-256 deduplicated · Low-confidence documents can be manually reclassified
              </span>
            </div>

            {documents.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#91A4B7]">
                No files inventoried for this project yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#07111F] border-b border-[#162C46] text-[#91A4B7] font-medium">
                      <th className="py-2.5 px-3">Filename</th>
                      <th className="py-2.5 px-3">Document Class &amp; Override</th>
                      <th className="py-2.5 px-3">Version</th>
                      <th className="py-2.5 px-3 text-right">Size</th>
                      <th className="py-2.5 px-3 text-right">Pages / Sheets</th>
                      <th className="py-2.5 px-3">Text / Status</th>
                      <th className="py-2.5 px-3 text-right">Duration</th>
                      <th className="py-2.5 px-3">Uploaded</th>
                      {canUpload && <th className="py-2.5 px-3 text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#13263E]">
                    {documents.map((doc) => (
                      <tr key={doc.id} className="hover:bg-[#12243A]/70">
                        <td className="py-2.5 px-3 font-medium text-[#EAF2F8]">
                          <div className="flex items-center gap-2">
                            <FileText className="w-3.5 h-3.5 text-[#16C7E8] shrink-0" />
                            <span className="truncate max-w-[220px]" title={doc.filename}>
                              {doc.filename}
                            </span>
                          </div>
                          <div className="text-[10px] font-mono text-[#91A4B7] pl-5">
                            sha:{doc.sha256_suffix}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          {canUpload ? (
                            <select
                              value={doc.document_type}
                              disabled={busyDocId === doc.id}
                              onChange={(e) => void handleOverrideClassification(doc, e.target.value)}
                              className="text-xs bg-[#07111F] border border-[#24446B] text-[#EAF2F8] rounded px-2 py-1"
                            >
                              {DOC_TYPE_OPTIONS.map((opt) => (
                                <option key={opt} value={opt}>
                                  {formatDocType(opt)}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="text-[#C2D1DF]">{formatDocType(doc.document_type)}</span>
                          )}
                          <div className="text-[10px] font-mono mt-0.5 flex items-center gap-1.5">
                            <span
                              className={
                                doc.manual_classification_required
                                  ? 'text-[#FCD34D]'
                                  : 'text-[#14B8A6]'
                              }
                            >
                              conf:{' '}
                              {doc.classification_confidence !== null
                                ? `${Math.round(doc.classification_confidence * 100)}%`
                                : '—'}
                            </span>
                            {doc.manual_classification_required && (
                              <span className="text-[#FCD34D]">· verify class</span>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[#91A4B7]">
                          {doc.version_tag || 'v1'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#C2D1DF]">
                          {formatFileSize(doc.file_size_bytes)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#EAF2F8]">
                          {doc.page_count !== null
                            ? `${doc.page_count} pp`
                            : doc.sheet_count !== null
                              ? `${doc.sheet_count} sh`
                              : '—'}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-mono text-[#14B8A6]">{doc.parse_status}</div>
                          <div className="text-[10px] text-[#91A4B7]">
                            {doc.has_text_layer === null
                              ? 'Structured / ZIP'
                              : doc.has_text_layer
                                ? 'Text layer present'
                                : 'Image-only (manual review)'}
                          </div>
                          {doc.error_details && (
                            <div className="text-[10px] text-[#FCA5A5] max-w-[190px] truncate" title={doc.error_details}>
                              {doc.error_details}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#91A4B7]">
                          {doc.processing_duration_ms !== null ? `${doc.processing_duration_ms} ms` : '—'}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-[#91A4B7] whitespace-nowrap">
                          {formatTimestamp(doc.created_at)}
                        </td>
                        {canUpload && (
                          <td className="py-2.5 px-3 text-right">
                            <button
                              type="button"
                              disabled={busyDocId === doc.id}
                              onClick={() => void handleReprocessDocument(doc)}
                              className="inline-flex items-center gap-1 px-2 py-1 bg-[#07111F] border border-[#24446B] rounded text-[11px] text-[#16C7E8] hover:border-[#16C7E8] disabled:opacity-50"
                              title="Reprocess single document"
                            >
                              <RefreshCw className={`w-3 h-3 ${busyDocId === doc.id ? 'animate-spin' : ''}`} />
                              Reprocess
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {activeSubTab === 'completeness' && completeness && (
        <div className="space-y-4">
          <div className="bg-[#101F32] border border-[#20334A] rounded-md p-4 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-bold text-[#EAF2F8]">
                DPR Package Completeness &amp; Readiness ({completeness.readiness_pct}%)
              </h3>
              <p className="text-xs text-[#91A4B7] mt-0.5">
                Core slots present: {completeness.core_present_count} / {completeness.core_total_count} ·{' '}
                Total inventoried documents: {completeness.total_documents}
              </p>
            </div>
            <div className="w-48 h-2.5 bg-[#07111F] border border-[#20334A] rounded overflow-hidden">
              <div
                className="h-full bg-[#14B8A6] transition-all"
                style={{ width: `${completeness.readiness_pct}%` }}
              />
            </div>
          </div>

          {completeness.unclassified_documents.length > 0 && (
            <div className="p-3 bg-[#F59E0B]/10 border border-[#F59E0B]/40 rounded text-xs text-[#FCD34D]">
              {completeness.unclassified_documents.length} document(s) are unclassified or flagged for manual class verification. Reclassify them in Document Inventory before running full validation.
            </div>
          )}

          <div className="bg-[#101F32] border border-[#20334A] rounded-md overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#07111F] border-b border-[#162C46] text-[#91A4B7]">
                  <th className="py-2.5 px-3">DPR Component</th>
                  <th className="py-2.5 px-3">Priority</th>
                  <th className="py-2.5 px-3">Slot Status</th>
                  <th className="py-2.5 px-3">Matched File(s)</th>
                  <th className="py-2.5 px-3">Assurance Scope Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#13263E]">
                {completeness.slots.map((slot) => {
                  const statusColor =
                    slot.status === 'present'
                      ? 'text-[#14B8A6]'
                      : slot.status === 'duplicate'
                        ? 'text-[#16C7E8]'
                        : slot.status === 'partial'
                          ? 'text-[#FCD34D]'
                          : 'text-[#FCA5A5]';
                  return (
                    <tr key={slot.document_type} className="hover:bg-[#12243A]/60">
                      <td className="py-2.5 px-3 font-medium text-[#EAF2F8]">{slot.label}</td>
                      <td className="py-2.5 px-3 font-mono uppercase text-[11px] text-[#91A4B7]">
                        {slot.requirement_level}
                      </td>
                      <td className={`py-2.5 px-3 font-mono font-semibold uppercase ${statusColor}`}>
                        {slot.status} ({slot.document_count})
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[#C2D1DF]">
                        {slot.documents.length > 0
                          ? slot.documents.map((d) => d.filename).join(', ')
                          : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-[#91A4B7]">{slot.note}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="text-[11px] text-[#91A4B7] bg-[#0B1525] border border-[#20334A] rounded p-3">
            {completeness.disclaimer}
          </div>
        </div>
      )}

      {activeSubTab === 'versions' && versionComp && (
        <div className="space-y-4">
          <div className="bg-[#101F32] border border-[#20334A] rounded-md p-4 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-bold text-[#EAF2F8]">DPR Submission Version Comparison</h3>
              <p className="text-xs text-[#91A4B7] mt-0.5">{versionComp.notice}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-[#91A4B7]">Baseline:</span>
              <select
                value={versionComp.baseline_version}
                onChange={(e) => void handleCompareVersions(e.target.value, versionComp.target_version)}
                className="bg-[#07111F] border border-[#24446B] text-[#EAF2F8] rounded px-2 py-1 font-mono"
              >
                {versionComp.available_versions.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
              <span className="text-[#91A4B7]">Target:</span>
              <select
                value={versionComp.target_version}
                onChange={(e) => void handleCompareVersions(versionComp.baseline_version, e.target.value)}
                className="bg-[#07111F] border border-[#24446B] text-[#EAF2F8] rounded px-2 py-1 font-mono"
              >
                {versionComp.available_versions.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 font-mono tabular-nums">
            <div className="p-3 bg-[#101F32] border border-[#20334A] rounded">
              <div className="text-[11px] text-[#91A4B7]">Added Docs</div>
              <div className="text-lg font-bold text-[#14B8A6]">
                {versionComp.document_changes.added.length}
              </div>
            </div>
            <div className="p-3 bg-[#101F32] border border-[#20334A] rounded">
              <div className="text-[11px] text-[#91A4B7]">Removed Docs</div>
              <div className="text-lg font-bold text-[#FCA5A5]">
                {versionComp.document_changes.removed.length}
              </div>
            </div>
            <div className="p-3 bg-[#101F32] border border-[#20334A] rounded">
              <div className="text-[11px] text-[#91A4B7]">Modified Content (SHA)</div>
              <div className="text-lg font-bold text-[#FCD34D]">
                {versionComp.document_changes.modified.length}
              </div>
            </div>
            <div className="p-3 bg-[#101F32] border border-[#20334A] rounded">
              <div className="text-[11px] text-[#91A4B7]">Unchanged</div>
              <div className="text-lg font-bold text-[#EAF2F8]">
                {versionComp.document_changes.unchanged_count}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-[#101F32] border border-[#20334A] rounded-md p-4">
              <h4 className="text-xs font-semibold text-[#EAF2F8] mb-2">
                Chainage &amp; TCS Deltas ({versionComp.chainage_and_tcs_changes.length})
              </h4>
              {versionComp.chainage_and_tcs_changes.length === 0 ? (
                <div className="text-xs text-[#91A4B7]">No chainage or TCS differences between selected revisions.</div>
              ) : (
                <div className="space-y-1.5 text-xs font-mono max-h-72 overflow-auto">
                  {versionComp.chainage_and_tcs_changes.map((c, idx) => (
                    <div key={idx} className="p-2 bg-[#07111F] border border-[#162C46] rounded">
                      <div className="text-[#16C7E8]">
                        [{c.change_type.toUpperCase()}] {c.key}
                      </div>
                      <div className="text-[#91A4B7] mt-0.5">
                        Base: {c.baseline_value || '—'} → Target: {c.target_value || '—'}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-[#101F32] border border-[#20334A] rounded-md p-4">
              <h4 className="text-xs font-semibold text-[#EAF2F8] mb-2">
                BOQ Quantity / Rate / Amount Deltas ({versionComp.boq_changes.length})
              </h4>
              {versionComp.boq_changes.length === 0 ? (
                <div className="text-xs text-[#91A4B7]">No BOQ item deltas between selected revisions.</div>
              ) : (
                <div className="space-y-1.5 text-xs font-mono max-h-72 overflow-auto">
                  {versionComp.boq_changes.map((b, idx) => (
                    <div key={idx} className="p-2 bg-[#07111F] border border-[#162C46] rounded">
                      <div className="text-[#14B8A6]">
                        [{b.change_type.toUpperCase()}] Item {b.item_code} · {b.parameter}
                      </div>
                      <div className="text-[#91A4B7] mt-0.5">
                        {b.baseline_value ?? '—'} → {b.target_value ?? '—'}
                        {b.delta ? ` (Δ ${b.delta})` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {activeSubTab === 'diagnostics' && diagnostics && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 font-mono tabular-nums">
            <div className="p-3 bg-[#101F32] border border-[#20334A] rounded">
              <div className="text-[11px] text-[#91A4B7]">Success Rate</div>
              <div className="text-lg font-bold text-[#14B8A6]">
                {diagnostics.document_success_rate !== null
                  ? `${(diagnostics.document_success_rate * 100).toFixed(1)}%`
                  : '—'}
              </div>
            </div>
            <div className="p-3 bg-[#101F32] border border-[#20334A] rounded">
              <div className="text-[11px] text-[#91A4B7]">Parsed / Partial</div>
              <div className="text-lg font-bold text-[#EAF2F8]">
                {diagnostics.parsed_count} / {diagnostics.partial_count}
              </div>
            </div>
            <div className="p-3 bg-[#101F32] border border-[#20334A] rounded">
              <div className="text-[11px] text-[#91A4B7]">Failed Docs</div>
              <div className="text-lg font-bold text-[#FCA5A5]">{diagnostics.failed_count}</div>
            </div>
            <div className="p-3 bg-[#101F32] border border-[#20334A] rounded">
              <div className="text-[11px] text-[#91A4B7]">Extracted Facts</div>
              <div className="text-lg font-bold text-[#16C7E8]">{diagnostics.total_facts}</div>
            </div>
            <div className="p-3 bg-[#101F32] border border-[#20334A] rounded">
              <div className="text-[11px] text-[#91A4B7]">Total Parse Time</div>
              <div className="text-lg font-bold text-[#EAF2F8]">
                {diagnostics.total_processing_duration_ms} ms
              </div>
            </div>
          </div>

          <div className="bg-[#101F32] border border-[#20334A] rounded-md overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[#162C46] text-xs font-semibold text-[#EAF2F8] flex items-center justify-between">
              <span>Per-Document Extraction Diagnostics</span>
              {diagnostics.latest_run_id && (
                <span className="font-mono text-[11px] text-[#91A4B7]">
                  Latest Run {diagnostics.latest_run_id.slice(0, 8)} ({diagnostics.latest_run_status})
                </span>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs font-mono">
                <thead>
                  <tr className="bg-[#07111F] border-b border-[#162C46] text-[#91A4B7]">
                    <th className="py-2 px-3">Document</th>
                    <th className="py-2 px-3">Parse Status</th>
                    <th className="py-2 px-3 text-right">Facts</th>
                    <th className="py-2 px-3 text-right">Duration</th>
                    <th className="py-2 px-3">Error / Limitation Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#13263E]">
                  {diagnostics.documents.map((d) => (
                    <tr key={d.id} className="hover:bg-[#12243A]/60">
                      <td className="py-2 px-3 text-[#EAF2F8]">{d.filename}</td>
                      <td className="py-2 px-3 text-[#14B8A6]">{d.parse_status}</td>
                      <td className="py-2 px-3 text-right text-[#16C7E8]">{d.fact_count}</td>
                      <td className="py-2 px-3 text-right text-[#C2D1DF]">
                        {d.processing_duration_ms !== null ? `${d.processing_duration_ms} ms` : '—'}
                      </td>
                      <td className="py-2 px-3 text-[#FCA5A5]">
                        {d.error_details ? (
                          d.error_details
                        ) : (
                          <span className="text-[#91A4B7] inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3 text-[#14B8A6]" /> Clean
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
