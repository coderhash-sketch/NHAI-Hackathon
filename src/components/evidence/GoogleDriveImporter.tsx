import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CloudDownload,
  FolderOpen,
  Lock,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  LogOut,
} from 'lucide-react';
import { api } from '../../lib/api';
import { formatFileSize } from '../../lib/format';
import {
  clearDriveAccessToken,
  getDriveAccessToken,
  googleDriveSignIn,
  googleDriveSignOut,
  initDriveAuth,
} from '../../lib/googleDriveAuth';
import {
  DriveAuthExpiredError,
  downloadDriveFileAsBrowserFile,
  extractDriveFolderId,
  listAccessibleDriveFolders,
  listDriveFolderRecursive,
  type DriveDiscoveredFile,
  type DriveFolderEntry,
} from '../../lib/googleDrive';

interface GoogleDriveImporterProps {
  projectId: string;
  versionTag: string;
  canUpload: boolean;
  resolveTargetProjectId?: (files: File[]) => Promise<string>;
  onImported: (
    results: Array<{ status: string; filename: string; warning?: string; error?: { message: string } }>,
    targetProjectId: string
  ) => Promise<void>;
  onImportAndProcess?: (
    results: Array<{ status: string; filename: string; warning?: string; error?: { message: string } }>,
    targetProjectId: string
  ) => Promise<void>;
}

export function GoogleDriveImporter({
  projectId,
  versionTag,
  canUpload,
  resolveTargetProjectId,
  onImported,
  onImportAndProcess,
}: GoogleDriveImporterProps) {
  const [driveUrl, setDriveUrl] = useState('');
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scanSummary, setScanSummary] = useState<{
    foldersScanned: number;
    truncated: boolean;
  } | null>(null);
  const [files, setFiles] = useState<DriveDiscoveredFile[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [folders, setFolders] = useState<DriveFolderEntry[]>([]);
  const [foldersLoadedOnce, setFoldersLoadedOnce] = useState(false);
  const [loadingFolders, setLoadingFolders] = useState(false);
  const [folderMode, setFolderMode] = useState<'shared' | 'all'>('shared');
  const [folderSearch, setFolderSearch] = useState('');

  useEffect(() => {
    const existing = getDriveAccessToken();
    if (existing) {
      setNeedsAuth(false);
    }
    const unsub = initDriveAuth(
      (user) => {
        setGoogleUser(user);
        setNeedsAuth(false);
      },
      () => {
        setGoogleUser(null);
        setNeedsAuth(true);
      }
    );
    return () => unsub();
  }, []);

  async function loadDriveFolders(
    modeOverride?: 'shared' | 'all',
    searchOverride?: string,
    tokenOverride?: string
  ) {
    const token = tokenOverride || getDriveAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    const mode = modeOverride ?? folderMode;
    const search = searchOverride ?? folderSearch;
    setFolderMode(mode);
    setLoadingFolders(true);
    try {
      let list = await listAccessibleDriveFolders(token, { mode, search });
      if (list.length === 0 && mode === 'shared' && !search) {
        list = await listAccessibleDriveFolders(token, { mode: 'all', search: '' });
        setFolderMode('all');
      }
      setFolders(list);
      setFoldersLoadedOnce(true);
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        clearDriveAccessToken();
        setNeedsAuth(true);
      }
      setError(err instanceof Error ? err.message : 'Unable to list Drive folders.');
    } finally {
      setLoadingFolders(false);
    }
  }

  async function runScan(tokenOverride?: string, urlOverride?: string) {
    const token = tokenOverride || getDriveAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }

    const folderId = extractDriveFolderId(urlOverride ?? driveUrl);
    if (!folderId) {
      setError('Paste a complete Google Drive folder URL or ID, or click "Browse Shared Folders" below.');
      return;
    }

    setScanning(true);
    setError(null);
    setProgressText('Scanning Google Drive folder recursively...');
    try {
      const res = await listDriveFolderRecursive(token, folderId);
      setFiles(res.files);
      setScanSummary({ foldersScanned: res.foldersScanned, truncated: res.truncated });
      setSelectedIds(new Set(res.files.filter((f) => f.supported).map((f) => f.id)));
      setFolders([]);
      setFoldersLoadedOnce(false);
      setProgressText(null);
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        clearDriveAccessToken();
        setNeedsAuth(true);
      }
      setFiles([]);
      setSelectedIds(new Set());
      setScanSummary(null);
      setProgressText(null);
      setError(err instanceof Error ? err.message : 'Unable to list Google Drive folder.');
      // Automatically surface accessible Shared With Me folders when a link returns 404
      if (!(err instanceof DriveAuthExpiredError)) {
        void loadDriveFolders('shared', '', token);
      }
    } finally {
      setScanning(false);
    }
  }

  async function handleGoogleLogin() {
    setSigningIn(true);
    setError(null);
    try {
      const res = await googleDriveSignIn();
      setGoogleUser(res.user);
      setNeedsAuth(false);
      if (driveUrl.trim()) {
        await runScan(res.accessToken);
      } else {
        await loadDriveFolders('shared', '', res.accessToken);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in was cancelled or failed.');
    } finally {
      setSigningIn(false);
    }
  }

  async function handleGoogleLogout() {
    await googleDriveSignOut();
    setGoogleUser(null);
    setNeedsAuth(true);
    setFiles([]);
    setFolders([]);
    setFoldersLoadedOnce(false);
    setSelectedIds(new Set());
    setScanSummary(null);
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAllSupported() {
    const supported = files.filter((f) => f.supported);
    if (selectedIds.size === supported.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(supported.map((f) => f.id)));
    }
  }

  async function handleImportSelected(runAfterImport: boolean) {
    const token = getDriveAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    const chosen = files.filter((f) => f.supported && selectedIds.has(f.id));
    if (chosen.length === 0) {
      setError('Select at least one supported file (PDF, Excel, CSV, PowerPoint, Word, RTF, or TXT) to import.');
      return;
    }

    setImporting(true);
    setError(null);
    const aggregatedResults: Array<{
      status: string;
      filename: string;
      warning?: string;
      error?: { message: string };
    }> = [];

    try {
      const downloadedFiles: File[] = [];
      for (let i = 0; i < chosen.length; i++) {
        const item = chosen[i];
        setProgressText(`Downloading from Drive (${i + 1}/${chosen.length}): ${item.name}`);
        const fileObj = await downloadDriveFileAsBrowserFile(token, item);
        downloadedFiles.push(fileObj);
      }

      const targetProjectId = resolveTargetProjectId
        ? await resolveTargetProjectId(downloadedFiles)
        : projectId;

      // Upload in batches of 5 so large DPR folders never exceed multipart count limits
      const batchSize = 5;
      for (let idx = 0; idx < downloadedFiles.length; idx += batchSize) {
        const batch = downloadedFiles.slice(idx, idx + batchSize);
        const end = Math.min(idx + batchSize, downloadedFiles.length);
        setProgressText(`Ingesting & classifying files ${idx + 1}–${end} of ${downloadedFiles.length}...`);
        const res = await api.uploadDocuments(targetProjectId, batch, versionTag);
        if (Array.isArray(res.results)) {
          aggregatedResults.push(...res.results);
        }
      }

      if (runAfterImport && onImportAndProcess) {
        setProgressText('Running deterministic DPR extraction & validation pipeline...');
        await onImportAndProcess(aggregatedResults, targetProjectId);
      } else {
        await onImported(aggregatedResults, targetProjectId);
      }
      setProgressText(null);
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        clearDriveAccessToken();
        setNeedsAuth(true);
      }
      setProgressText(null);
      setError(err instanceof Error ? err.message : 'Google Drive import failed.');
    } finally {
      setImporting(false);
    }
  }

  const supportedFiles = files.filter((f) => f.supported);
  const skippedFiles = files.filter((f) => !f.supported);

  return (
    <div className="bg-[#101F32] border border-[#20334A] rounded-md p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <CloudDownload className="w-4 h-4 text-[#16C7E8]" />
            <h3 className="text-xs font-bold text-[#EAF2F8]">
              Shared Google Drive DPR Dataset Import
            </h3>
          </div>
          <p className="text-[11px] text-[#91A4B7] mt-1">
            Connect Google Drive to list and ingest the shared DPR package directly into this project&apos;s inventory.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {needsAuth ? (
            <button
              type="button"
              disabled={signingIn || !canUpload}
              onClick={() => void handleGoogleLogin()}
              className="gsi-material-button"
              title={!canUpload ? 'Switch to Analyst or Admin to import files' : 'Sign in with Google'}
            >
              <div className="gsi-material-button-state" />
              <div className="gsi-material-button-content-wrapper">
                <div className="gsi-material-button-icon">
                  <svg
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 48 48"
                    style={{ display: 'block' }}
                  >
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                    <path fill="none" d="M0 0h48v48H0z" />
                  </svg>
                </div>
                <span className="gsi-material-button-contents">
                  {signingIn ? 'Connecting...' : 'Sign in with Google'}
                </span>
              </div>
            </button>
          ) : (
            <div className="flex items-center gap-2 text-xs">
              <span className="px-2.5 py-1 bg-[#07111F] border border-[#20334A] rounded font-mono text-[#14B8A6]">
                {googleUser?.email || 'Drive Connected'}
              </span>
              <button
                type="button"
                onClick={() => void handleGoogleLogout()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#07111F] border border-[#24446B] rounded text-[#91A4B7] hover:text-[#EAF2F8] hover:border-[#16C7E8]"
              >
                <LogOut className="w-3 h-3" />
                Disconnect
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Folder Link Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex-1 min-w-[260px] flex items-center gap-2 bg-[#07111F] border border-[#20334A] rounded px-2.5 py-1.5">
          <FolderOpen className="w-3.5 h-3.5 text-[#16C7E8] shrink-0" />
          <input
            type="text"
            value={driveUrl}
            onChange={(e) => setDriveUrl(e.target.value)}
            placeholder="Optional: paste full Google Drive folder URL or ID, or browse folders below"
            aria-label="Google Drive folder URL"
            className="w-full bg-transparent text-xs font-mono text-[#EAF2F8] focus:outline-none"
          />
        </div>
        {!needsAuth && (
          <>
            <button
              type="button"
              disabled={scanning || importing}
              onClick={() => void runScan()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#12243A] border border-[#24446B] rounded text-xs font-medium text-[#EAF2F8] hover:border-[#16C7E8] disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#16C7E8] ${scanning ? 'animate-spin' : ''}`} />
              {scanning ? 'Scanning...' : 'Scan Drive Folder'}
            </button>
            <button
              type="button"
              disabled={loadingFolders || importing}
              onClick={() => void loadDriveFolders('shared', '')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#07111F] border border-[#24446B] rounded text-xs font-medium text-[#14B8A6] hover:border-[#14B8A6] disabled:opacity-50"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              {loadingFolders ? 'Loading Folders...' : 'Browse Shared Folders'}
            </button>
          </>
        )}
      </div>

      {!needsAuth && (folders.length > 0 || foldersLoadedOnce) && (
        <div className="border border-[#20334A] rounded bg-[#07111F] p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-[#EAF2F8]">Select a Folder from Your Google Drive:</span>
              <button
                type="button"
                onClick={() => void loadDriveFolders('shared', folderSearch)}
                className={`px-2 py-0.5 rounded text-[11px] ${
                  folderMode === 'shared'
                    ? 'bg-[#16C7E8] text-[#07111F] font-semibold'
                    : 'bg-[#101F32] text-[#91A4B7]'
                }`}
              >
                Shared with me
              </button>
              <button
                type="button"
                onClick={() => void loadDriveFolders('all', folderSearch)}
                className={`px-2 py-0.5 rounded text-[11px] ${
                  folderMode === 'all'
                    ? 'bg-[#16C7E8] text-[#07111F] font-semibold'
                    : 'bg-[#101F32] text-[#91A4B7]'
                }`}
              >
                All Drive Folders
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={folderSearch}
                onChange={(e) => setFolderSearch(e.target.value)}
                placeholder="Search folder name..."
                className="px-2 py-1 bg-[#101F32] border border-[#24446B] rounded text-[11px] text-[#EAF2F8] w-44"
              />
              <button
                type="button"
                onClick={() => void loadDriveFolders('all', folderSearch)}
                className="px-2 py-1 bg-[#12243A] border border-[#24446B] rounded text-[11px] text-[#16C7E8]"
              >
                Find
              </button>
            </div>
          </div>
          {folders.length === 0 ? (
            <div className="p-3 bg-[#101F32] border border-[#20334A] rounded text-xs text-[#91A4B7]">
              No matching folders found in <span className="font-mono text-[#EAF2F8]">{folderMode === 'shared' ? 'Shared with me' : 'My Drive'}</span>. Try switching tabs above, searching by folder name, or using the Local Folder uploader at the top of this page.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 max-h-44 overflow-y-auto">
              {folders.map((folder) => {
                const folderUrl = `https://drive.google.com/drive/folders/${folder.id}`;
                return (
                  <button
                    key={folder.id}
                    type="button"
                    onClick={() => {
                      setDriveUrl(folderUrl);
                      void runScan(undefined, folderUrl);
                    }}
                    className="text-left px-2.5 py-2 bg-[#101F32] border border-[#20334A] hover:border-[#16C7E8] rounded flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[#EAF2F8] truncate">{folder.name}</div>
                      <div className="text-[10px] font-mono text-[#91A4B7] truncate">
                        {folder.ownerLabel || folder.id}
                      </div>
                    </div>
                    <span className="text-[11px] font-mono text-[#16C7E8] shrink-0">Open →</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {progressText && (
        <div className="p-2.5 bg-[#16C7E8]/10 border border-[#16C7E8]/40 rounded text-xs font-mono text-[#7CE7FA]">
          {progressText}
        </div>
      )}

      {error && (
        <div className="p-2.5 bg-[#EF4444]/10 border border-[#EF4444]/40 rounded text-xs text-[#FCA5A5] flex items-start gap-2">
          <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {files.length > 0 && (
        <div className="border border-[#20334A] rounded bg-[#07111F] overflow-hidden">
          <div className="px-3 py-2 border-b border-[#162C46] flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={toggleSelectAllSupported}
                className="text-[#16C7E8] hover:underline font-medium"
              >
                {selectedIds.size === supportedFiles.length ? 'Deselect All' : 'Select All Supported'}
              </button>
              <span className="text-[#91A4B7] font-mono">
                {supportedFiles.length} supported · {skippedFiles.length} unsupported ·{' '}
                {scanSummary?.foldersScanned ?? 1} folder(s) scanned
                {scanSummary?.truncated ? ' (capped at 250 items)' : ''}
              </span>
            </div>

            {canUpload && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={importing || selectedIds.size === 0}
                  onClick={() => void handleImportSelected(false)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#12243A] border border-[#24446B] text-[#EAF2F8] text-xs font-medium rounded hover:border-[#14B8A6] disabled:opacity-50"
                >
                  <CloudDownload className="w-3.5 h-3.5 text-[#14B8A6]" />
                  {importing ? 'Working...' : `Import Only (${selectedIds.size})`}
                </button>
                {onImportAndProcess && (
                  <button
                    type="button"
                    disabled={importing || selectedIds.size === 0}
                    onClick={() => void handleImportSelected(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#16C7E8] text-[#07111F] text-xs font-semibold rounded hover:bg-[#38D4F0] disabled:opacity-50"
                  >
                    <CloudDownload className="w-3.5 h-3.5" />
                    {importing ? 'Importing & Processing...' : `Import & Run Validation (${selectedIds.size})`}
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="max-h-60 overflow-y-auto divide-y divide-[#13263E]">
            {files.map((f) => {
              const checked = selectedIds.has(f.id);
              return (
                <label
                  key={f.id}
                  className={`flex items-center justify-between gap-3 px-3 py-2 text-xs ${
                    f.supported ? 'hover:bg-[#101F32] cursor-pointer' : 'opacity-60'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      disabled={!f.supported || importing}
                      checked={checked}
                      onChange={() => toggleSelect(f.id)}
                      className="accent-[#16C7E8]"
                    />
                    <div className="min-w-0">
                      <div className="font-mono text-[#EAF2F8] truncate">
                        {f.targetFilename}
                        {f.exportMimeType && (
                          <span className="ml-2 text-[10px] text-[#16C7E8]">(Google export)</span>
                        )}
                      </div>
                      <div className="text-[10px] font-mono text-[#91A4B7] truncate">
                        {f.folderPath}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 font-mono text-[11px]">
                    <span className="text-[#91A4B7]">
                      {f.sizeBytes !== null ? formatFileSize(f.sizeBytes) : 'Workspace doc'}
                    </span>
                    {f.supported ? (
                      <span className="inline-flex items-center gap-1 text-[#14B8A6]">
                        <CheckCircle2 className="w-3 h-3" /> Ready
                      </span>
                    ) : (
                      <span className="text-[#FCD34D]" title={f.skipReason || ''}>
                        {f.skipReason}
                      </span>
                    )}
                  </div>
                </label>
              );
            })}
          </div>
        </div>
      )}

      {/* Privacy & Private Repo Notice */}
      <div className="flex items-start gap-2 p-2.5 bg-[#0B1525] border border-[#20334A] rounded text-[11px] text-[#91A4B7]">
        <Lock className="w-3.5 h-3.5 text-[#14B8A6] mt-0.5 shrink-0" />
        <span>
          <strong className="text-[#EAF2F8]">Private Dataset &amp; Repository Policy:</strong> Imported DPR artifacts and database files are stored inside gitignored{' '}
          <code className="text-[#16C7E8]">storage/</code> and <code className="text-[#16C7E8]">data/</code> folders so proprietary documents are never committed to Git. Keep the GitHub repository set to <strong className="text-[#EAF2F8]">Private</strong> when pushing code.
        </span>
      </div>
    </div>
  );
}
