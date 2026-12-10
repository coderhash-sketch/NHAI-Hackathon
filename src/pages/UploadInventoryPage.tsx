import { useRef, useState } from 'react';
import { Upload, AlertTriangle, Play, FileText, Sparkles } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { formatDocType, formatTimestamp } from '../lib/format';
import type { AuthUser, DocumentItem, ProjectSummary } from '../lib/types';

interface UploadInventoryPageProps {
  project: ProjectSummary;
  documents: DocumentItem[];
  warnings: string[];
  user: AuthUser;
  onRefresh: () => Promise<void>;
  onNavigate: (tab: string) => void;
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
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [running, setRunning] = useState(false);
  const [uploadReport, setUploadReport] = useState<
    Array<{ status: string; filename: string; warning?: string; error?: { message: string } }>
  >([]);
  const [error, setError] = useState<string | null>(null);

  const canUpload = user.role === 'admin' || user.role === 'analyst';

  async function handleFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    if (!project?.id) {
      setError('No active project selected. Please select or create a project before uploading.');
      return;
    }

    const files = Array.from(fileList);
    if (inputRef.current) {
      inputRef.current.value = '';
    }

    setUploading(true);
    setError(null);
    setUploadReport([]);
    try {
      const res = await api.uploadDocuments(project.id, files);
      setUploadReport(Array.isArray(res.results) ? res.results : []);
      await onRefresh();
    } catch (err) {
      if (err instanceof ApiError && err.data && typeof err.data === 'object') {
        const payload = err.data as {
          results?: Array<{ status: string; filename: string; warning?: string; error?: { message: string } }>;
        };
        if (Array.isArray(payload.results)) {
          setUploadReport(payload.results);
        }
      }
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  }

  async function handleStartProcessing() {
    setRunning(true);
    setError(null);
    try {
      await api.startRun(project.id);
      await onRefresh();
      onNavigate('worklist');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Processing failed.');
    } finally {
      setRunning(false);
    }
  }

  async function handleLoadSynthetic() {
    setRunning(true);
    setError(null);
    try {
      await api.loadSyntheticDemo(project.id);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load synthetic fixtures.');
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 bg-[#101F32] border border-[#20334A] rounded-md p-5">
        <div>
          <h2 className="text-base font-bold text-[#EAF2F8]">
            DPR Package Ingestion &amp; Document Inventory
          </h2>
          <p className="text-xs text-[#91A4B7] mt-0.5">
            Supported formats: PDF (text-layer preferred), XLSX workbooks, and PPTX (inventoried only). Max 50 MB per file.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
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

      {!canUpload && (
        <div className="p-3 bg-[#101F32] border border-[#20334A] rounded text-xs text-[#91A4B7]">
          Your current role (<span className="font-mono text-[#16C7E8]">{user.role}</span>) has read-only access to the package inventory. Switch to Analyst or Admin to upload or start processing.
        </div>
      )}

      {canUpload && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void handleFiles(e.dataTransfer.files);
          }}
          className={`border-2 border-dashed rounded-md p-7 text-center transition-colors ${
            dragging
              ? 'border-[#16C7E8] bg-[#12243A]'
              : 'border-[#24446B] bg-[#101F32] hover:border-[#16C7E8]/60'
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            multiple
            accept=".pdf,.xlsx,.pptx"
            className="hidden"
            onChange={(e) => void handleFiles(e.target.files)}
          />
          <Upload className="w-6 h-6 text-[#16C7E8] mx-auto mb-2" />
          <div className="text-xs font-medium text-[#EAF2F8]">
            {uploading
              ? 'Uploading and verifying file hashes...'
              : 'Drag and drop DPR files here, or select from disk'}
          </div>
          <button
            type="button"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
            className="mt-3 px-4 py-2 bg-[#16C7E8] text-[#07111F] text-xs font-semibold rounded hover:bg-[#38D4F0] disabled:opacity-50"
          >
            Select PDF / XLSX / PPTX Files
          </button>
        </div>
      )}

      {error && (
        <div className="p-3 bg-[#EF4444]/10 border border-[#EF4444]/40 rounded text-xs text-[#FCA5A5]">
          {error}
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
            Stored outside web root via opaque storage keys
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
                  <th className="py-2.5 px-3">Detected Class</th>
                  <th className="py-2.5 px-3">SHA-256 Suffix</th>
                  <th className="py-2.5 px-3 text-right">Pages / Sheets</th>
                  <th className="py-2.5 px-3">Text Layer</th>
                  <th className="py-2.5 px-3">Parse Status</th>
                  <th className="py-2.5 px-3">Uploaded</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#13263E]">
                {documents.map((doc) => (
                  <tr key={doc.id} className="hover:bg-[#12243A]/70">
                    <td className="py-2.5 px-3 font-medium text-[#EAF2F8] flex items-center gap-2">
                      <FileText className="w-3.5 h-3.5 text-[#16C7E8] shrink-0" />
                      <span className="truncate max-w-[260px]" title={doc.filename}>
                        {doc.filename}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-[#C2D1DF]">{formatDocType(doc.document_type)}</td>
                    <td className="py-2.5 px-3 font-mono text-[#91A4B7]">{doc.sha256_suffix}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#EAF2F8]">
                      {doc.page_count !== null
                        ? `${doc.page_count} pp`
                        : doc.sheet_count !== null
                          ? `${doc.sheet_count} sh`
                          : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-[#C2D1DF]">
                      {doc.has_text_layer === null
                        ? 'N/A'
                        : doc.has_text_layer
                          ? 'Text layer'
                          : 'Image only'}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[#14B8A6]">{doc.parse_status}</td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-[#91A4B7]">
                      {formatTimestamp(doc.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
