import { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut, AlertCircle, FileText } from 'lucide-react';
import { api, apiFetchBlob } from '../../lib/api';
import type { EvidenceLocation } from '../../lib/types';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc;

interface PdfEvidenceCanvasProps {
  label: string;
  location: EvidenceLocation;
}

interface TextPreviewPayload {
  filename: string;
  total_pages: number;
  note: string | null;
  lines: Array<{ page_number: number; text: string }>;
}

export function PdfEvidenceCanvas({ label, location }: PdfEvidenceCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [textPreview, setTextPreview] = useState<TextPreviewPayload | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(location.page_number || 1);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [scale, setScale] = useState<number>(1.15);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [viewportDims, setViewportDims] = useState<{ width: number; height: number } | null>(null);

  const isPdfFile = location.document_filename.toLowerCase().endsWith('.pdf');

  useEffect(() => {
    setCurrentPage(location.page_number || 1);
  }, [location.id, location.page_number]);

  useEffect(() => {
    let cancelled = false;
    let loadedDoc: pdfjsLib.PDFDocumentProxy | null = null;

    async function loadSource() {
      setLoading(true);
      setError(null);
      setPdfDoc(null);
      setTextPreview(null);

      try {
        if (!isPdfFile) {
          const preview = await api.getTextPreview(location.document_id);
          if (cancelled) return;
          setTextPreview(preview);
          setTotalPages(Math.max(1, preview.total_pages));
          return;
        }

        const blob = await apiFetchBlob(`/documents/${location.document_id}/source`);
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const task = pdfjsLib.getDocument({ data: bytes });
        loadedDoc = await task.promise;
        if (cancelled) {
          await loadedDoc.cleanup();
          return;
        }
        setPdfDoc(loadedDoc);
        setTotalPages(loadedDoc.numPages);
      } catch (err) {
        if (!cancelled) {
          try {
            const fallback = await api.getTextPreview(location.document_id);
            if (!cancelled) {
              setTextPreview(fallback);
              setTotalPages(Math.max(1, fallback.total_pages));
              return;
            }
          } catch {
            // keep original error if text preview also fails
          }
          setError(err instanceof Error ? err.message : 'Unable to load source document.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadSource();
    return () => {
      cancelled = true;
      if (loadedDoc) {
        void loadedDoc.cleanup();
      }
    };
  }, [location.document_id, isPdfFile]);

  useEffect(() => {
    if (!pdfDoc || !canvasRef.current) return;
    let cancelled = false;

    async function renderPage() {
      const pageNum = Math.min(Math.max(1, currentPage), pdfDoc!.numPages);
      const page = await pdfDoc!.getPage(pageNum);
      if (cancelled || !canvasRef.current) return;

      const viewport = page.getViewport({ scale });
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;
      setViewportDims({ width: viewport.width, height: viewport.height });

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    }

    void renderPage();
    return () => {
      cancelled = true;
    };
  }, [pdfDoc, currentPage, scale]);

  const hasBbox =
    !textPreview &&
    location.bbox_x0 !== null &&
    location.bbox_y0 !== null &&
    location.bbox_x1 !== null &&
    location.bbox_y1 !== null &&
    currentPage === (location.page_number || 1);

  const pageLines = textPreview
    ? textPreview.lines.filter((l) => l.page_number === currentPage)
    : [];

  const locatorNeedle = (location.locator_text || '').replace(/^Page \d+:\s*|^Slide \d+:\s*/i, '').trim().toLowerCase();

  return (
    <div className="flex flex-col bg-[#101F32] border border-[#20334A] rounded-md overflow-hidden h-full">
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-[#162C46] bg-[#07111F]">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-[#EAF2F8] truncate">
            <span className="text-[#16C7E8]">{label}</span> · {location.document_filename}
          </div>
          <div className="text-[11px] text-[#91A4B7] font-mono tabular-nums truncate">
            {textPreview ? 'Section / Slide' : 'Page'} {location.page_number ?? '—'}{' '}
            {location.locator_text ? `· ${location.locator_text}` : ''}
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            disabled={currentPage <= 1}
            className="p-1 text-[#EAF2F8] hover:border-[#16C7E8] disabled:opacity-40 rounded border border-[#24446B] bg-[#12243A]"
            aria-label="Previous page"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <span className="text-[11px] font-mono tabular-nums px-1.5 text-[#EAF2F8] whitespace-nowrap">
            {currentPage}/{totalPages}
          </span>
          <button
            type="button"
            onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
            disabled={currentPage >= totalPages}
            className="p-1 text-[#EAF2F8] hover:border-[#16C7E8] disabled:opacity-40 rounded border border-[#24446B] bg-[#12243A]"
            aria-label="Next page"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          {!textPreview && (
            <>
              <button
                type="button"
                onClick={() => setScale((s) => Math.max(0.7, Number((s - 0.15).toFixed(2))))}
                className="p-1 text-[#EAF2F8] hover:border-[#16C7E8] rounded border border-[#24446B] bg-[#12243A] ml-1"
                aria-label="Zoom out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setScale((s) => Math.min(2.0, Number((s + 0.15).toFixed(2))))}
                className="p-1 text-[#EAF2F8] hover:border-[#16C7E8] rounded border border-[#24446B] bg-[#12243A]"
                aria-label="Zoom in"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {!hasBbox && !textPreview && (
        <div className="px-3 py-1.5 bg-[#F59E0B]/10 border-b border-[#F59E0B]/30 text-[11px] text-[#FCD34D] flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>
            Evidence is not visually anchored on this page; rely on textual locator:{' '}
            <span className="font-mono">{location.locator_text || `Page ${location.page_number ?? '?'}`}</span>
          </span>
        </div>
      )}

      {textPreview?.note && (
        <div className="px-3 py-1.5 bg-[#16C7E8]/10 border-b border-[#16C7E8]/30 text-[11px] text-[#7DD3FC] flex items-center gap-1.5">
          <FileText className="w-3.5 h-3.5 shrink-0" />
          <span>{textPreview.note}</span>
        </div>
      )}

      <div className="flex-1 overflow-auto bg-[#07111F] p-3 flex justify-center items-start min-h-[340px] max-h-[520px]">
        {loading && (
          <div className="w-full h-64 bg-[#12243A] animate-pulse rounded flex items-center justify-center text-xs text-[#91A4B7]">
            Rendering source document...
          </div>
        )}
        {error && (
          <div className="p-4 bg-[#EF4444]/10 border border-[#EF4444]/40 rounded text-xs text-[#FCA5A5] max-w-md">
            Source page unavailable: {error}
          </div>
        )}
        {!loading && !error && textPreview && (
          <div className="w-full space-y-1.5 font-mono text-xs text-[#EAF2F8]">
            {pageLines.length === 0 ? (
              <div className="p-4 text-[#91A4B7] text-center">No extracted lines on section {currentPage}.</div>
            ) : (
              pageLines.map((line, idx) => {
                const isMatch =
                  currentPage === (location.page_number || 1) &&
                  locatorNeedle.length >= 4 &&
                  (line.text.toLowerCase().includes(locatorNeedle) ||
                    locatorNeedle.includes(line.text.toLowerCase().slice(0, 24)));
                return (
                  <div
                    key={idx}
                    className={`px-2.5 py-1.5 rounded border leading-relaxed ${
                      isMatch
                        ? 'bg-[#16C7E8]/20 border-[#16C7E8] text-[#EAF2F8]'
                        : 'bg-[#0B1525] border-[#162C46] text-[#C2D1DF]'
                    }`}
                  >
                    {line.text}
                  </div>
                );
              })
            )}
          </div>
        )}
        {!loading && !error && !textPreview && (
          <div
            className="relative inline-block shadow-lg bg-white border border-[#24446B]"
            style={
              viewportDims
                ? { width: `${viewportDims.width}px`, height: `${viewportDims.height}px` }
                : undefined
            }
          >
            <canvas ref={canvasRef} className="block" />
            {hasBbox && (
              <div
                title={location.locator_text || 'Extracted evidence region'}
                className="absolute pointer-events-none border-2 border-[#16C7E8] bg-[#16C7E8]/20 rounded-xs"
                style={{
                  left: `${Math.max(0, location.bbox_x0! * scale - 3)}px`,
                  top: `${Math.max(0, location.bbox_y0! * scale - 2)}px`,
                  width: `${Math.max(18, (location.bbox_x1! - location.bbox_x0!) * scale + 6)}px`,
                  height: `${Math.max(12, (location.bbox_y1! - location.bbox_y0!) * scale + 4)}px`,
                }}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
