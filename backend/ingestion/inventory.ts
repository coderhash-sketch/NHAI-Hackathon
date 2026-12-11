import crypto, { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import ExcelJS from 'exceljs';
import { config } from '../core/config.ts';
import { AppError } from '../core/errors.ts';
import { resolveConfinedPath } from '../core/security.ts';
import { nowIso, withTransaction } from '../db/client.ts';
import { appendAuditEvent } from '../services/audit.ts';
import { classifyDocumentWithConfidence, type DocumentType } from './classify.ts';
import { parseAndPersistDrawingText } from './drawing_text.ts';
import {
  buildWorkbookFromTabularBuffer,
  extractDocxTextLines,
  extractReadableStringsFromBinary,
  extractRtfTextLines,
  isOle2CompoundBinary,
  parseAndPersistPptxDocument,
  parseAndPersistTabularWorkbookFile,
  parseAndPersistTextBasedDocument,
  type SupportedIngestionKind,
} from './multi_format_parser.ts';
import { openPdfDocument } from './pdf_loader.ts';
import { parseAndPersistPdfDocument } from './pdf_parser.ts';
import { extractPptxMetadata } from './pptx_parser.ts';

export const ALLOWED_DOCUMENT_TYPES: readonly DocumentType[] = [
  'report',
  'traffic_survey',
  'pavement_design',
  'schedule_a',
  'schedule_b',
  'schedule_c',
  'schedule_d',
  'tcs_schedule',
  'tcs_drawing',
  'workbook',
  'presentation',
  'supporting_technical',
  'unknown',
];

export interface UploadedFileInput {
  originalname: string;
  mimetype: string;
  buffer: Buffer;
  size: number;
}

export interface InventoryItemResult {
  status: 'uploaded' | 'duplicate_warning' | 'rejected';
  filename: string;
  document?: Record<string, unknown>;
  warning?: string;
  error?: { code: string; message: string };
}

interface PdfProbeResult {
  pageCount: number;
  hasTextLayer: boolean;
  sampleText: string;
}

async function probePdf(buffer: Buffer): Promise<PdfProbeResult> {
  if (buffer.length < 8 || !buffer.subarray(0, 1024).includes('%PDF-')) {
    throw new Error('Invalid PDF header');
  }
  const doc = await openPdfDocument(buffer);
  try {
    const pageCount = doc.numPages;
    let totalChars = 0;
    const sampleParts: string[] = [];
    let sampleLen = 0;
    const probePages = Math.min(pageCount, 10);
    for (let p = 1; p <= probePages; p++) {
      const page = await doc.getPage(p);
      const textContent = await page.getTextContent();
      const pageText = textContent.items
        .map((it) => ('str' in it ? String(it.str) : ''))
        .join(' ');
      totalChars += pageText.trim().length;
      if (sampleLen < 2500 && pageText.trim().length > 0) {
        sampleParts.push(pageText);
        sampleLen += pageText.length + 1;
      }
      if (totalChars > 20 && sampleLen >= 2500) {
        break;
      }
    }
    return {
      pageCount,
      hasTextLayer: totalChars > 20,
      sampleText: sampleParts.join(' ').slice(0, 3000),
    };
  } finally {
    const maybeDoc = doc as unknown as { destroy?: () => Promise<void>; cleanup?: () => Promise<void> };
    if (typeof maybeDoc.destroy === 'function') {
      await maybeDoc.destroy();
    } else if (typeof maybeDoc.cleanup === 'function') {
      await maybeDoc.cleanup();
    }
  }
}

async function probeXlsx(buffer: Buffer): Promise<{ sheetCount: number; sheetNames: string[] }> {
  if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    throw new Error('Invalid XLSX/XLSM archive header');
  }
  const WorkbookCtor = ExcelJS.Workbook;
  const wb = new WorkbookCtor();
  await wb.xlsx.load(buffer as unknown as Parameters<typeof wb.xlsx.load>[0]);
  const sheetNames = wb.worksheets.map((ws) => ws.name);
  if (sheetNames.length === 0) {
    throw new Error('Workbook contains no worksheets');
  }
  return {
    sheetCount: sheetNames.length,
    sheetNames,
  };
}

function detectExtension(filename: string, mimeType: string): SupportedIngestionKind | null {
  const lower = filename.toLowerCase();
  const mime = (mimeType || '').toLowerCase();

  if (lower.endsWith('.pdf') || mime === 'application/pdf' || mime === 'application/x-pdf') {
    return 'pdf';
  }
  if (
    lower.endsWith('.xlsx') ||
    mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ) {
    return 'xlsx';
  }
  if (
    lower.endsWith('.xlsm') ||
    mime === 'application/vnd.ms-excel.sheet.macroenabled.12'
  ) {
    return 'xlsm';
  }
  if (lower.endsWith('.csv') || lower.endsWith('.tsv') || mime === 'text/csv' || mime === 'text/tab-separated-values') {
    return 'csv';
  }
  if (lower.endsWith('.xls') || mime === 'application/vnd.ms-excel') {
    return 'xls';
  }
  if (
    lower.endsWith('.pptx') ||
    lower.endsWith('.pptm') ||
    mime === 'application/vnd.openxmlformats-officedocument.presentationml.presentation' ||
    mime === 'application/vnd.ms-powerpoint.presentation.macroenabled.12'
  ) {
    return 'pptx';
  }
  if (lower.endsWith('.ppt') || mime === 'application/vnd.ms-powerpoint') {
    return 'ppt';
  }
  if (
    lower.endsWith('.docx') ||
    lower.endsWith('.docm') ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    mime === 'application/vnd.ms-word.document.macroenabled.12'
  ) {
    return 'docx';
  }
  if (lower.endsWith('.doc') || mime === 'application/msword') {
    return 'doc';
  }
  if (lower.endsWith('.rtf') || mime === 'application/rtf' || mime === 'text/rtf') {
    return 'rtf';
  }
  if (lower.endsWith('.txt') || lower.endsWith('.md') || mime === 'text/plain' || mime === 'text/markdown') {
    return 'txt';
  }
  return null;
}

function resolveNormalizedMime(kind: SupportedIngestionKind, filename: string): string {
  const lower = filename.toLowerCase();
  switch (kind) {
    case 'pdf':
      return 'application/pdf';
    case 'xlsx':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    case 'xlsm':
      return 'application/vnd.ms-excel.sheet.macroEnabled.12';
    case 'xls':
      return 'application/vnd.ms-excel';
    case 'csv':
      return lower.endsWith('.tsv') ? 'text/tab-separated-values' : 'text/csv';
    case 'pptx':
      return lower.endsWith('.pptm')
        ? 'application/vnd.ms-powerpoint.presentation.macroEnabled.12'
        : 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    case 'ppt':
      return 'application/vnd.ms-powerpoint';
    case 'docx':
      return lower.endsWith('.docm')
        ? 'application/vnd.ms-word.document.macroEnabled.12'
        : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'doc':
      return 'application/msword';
    case 'rtf':
      return 'application/rtf';
    case 'txt':
      return lower.endsWith('.md') ? 'text/markdown' : 'text/plain';
  }
}

export async function ingestUploadedFiles(
  db: DatabaseSync,
  params: {
    projectId: string;
    actorUserId: string;
    files: UploadedFileInput[];
    versionTag?: string | null;
    uploadDir?: string;
  }
): Promise<{
  results: InventoryItemResult[];
  warnings: string[];
}> {
  const uploadRoot = params.uploadDir || config.uploadDir;
  fs.mkdirSync(uploadRoot, { recursive: true });

  const results: InventoryItemResult[] = [];

  for (const file of params.files) {
    const t0 = Date.now();
    if (!file.buffer || file.size === 0) {
      results.push({
        status: 'rejected',
        filename: file.originalname,
        error: { code: 'EMPTY_FILE', message: 'Uploaded file is empty.' },
      });
      continue;
    }

    if (file.size > config.maxUploadBytes) {
      results.push({
        status: 'rejected',
        filename: file.originalname,
        error: { code: 'UPLOAD_TOO_LARGE', message: 'File exceeds maximum upload limit.' },
      });
      continue;
    }

    const kind = detectExtension(file.originalname, file.mimetype);
    if (!kind) {
      results.push({
        status: 'rejected',
        filename: file.originalname,
        error: {
          code: 'UNSUPPORTED_FILE_TYPE',
          message:
            'Unsupported file format. Supported: PDF, Excel (.xlsx/.xlsm/.xls), CSV/TSV, PowerPoint (.pptx/.pptm/.ppt), Word (.docx/.docm/.doc), RTF, and TXT/MD.',
        },
      });
      continue;
    }

    const sha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');

    const existing = db
      .prepare('SELECT * FROM documents WHERE project_id = ? AND sha256 = ?')
      .get(params.projectId, sha256) as Record<string, unknown> | undefined;

    if (existing) {
      results.push({
        status: 'duplicate_warning',
        filename: file.originalname,
        document: formatDocumentRow(existing),
        warning: `Duplicate SHA-256 hash matches already-inventoried file "${existing.filename}" (${sha256.slice(0, 12)}).`,
      });
      continue;
    }

    let pageCount: number | null = null;
    let sheetCount: number | null = null;
    let hasTextLayer: boolean | null = null;
    let sampleText = '';
    let sheetNames: string[] = [];
    let slideTitles: string[] = [];
    let parseStatus: 'queued' | 'partial' | 'failed' | 'requires_manual_review' = 'queued';
    let errorDetails: string | null = null;

    try {
      if (kind === 'pdf') {
        const probe = await probePdf(file.buffer);
        pageCount = probe.pageCount;
        hasTextLayer = probe.hasTextLayer;
        sampleText = probe.sampleText;
        parseStatus = probe.hasTextLayer ? 'queued' : 'partial';
        if (!probe.hasTextLayer) {
          errorDetails = 'PDF lacks an embedded text layer; OCR is disabled by default and manual review is recommended.';
        }
      } else if (kind === 'xlsx' || kind === 'xlsm') {
        const probe = await probeXlsx(file.buffer);
        sheetCount = probe.sheetCount;
        sheetNames = probe.sheetNames;
        parseStatus = 'queued';
      } else if (kind === 'csv' || kind === 'xls') {
        const built = await buildWorkbookFromTabularBuffer(file.buffer, kind, file.originalname);
        if (built.isBinaryLegacyXls) {
          const legacyLines = extractReadableStringsFromBinary(file.buffer);
          sheetCount = 1;
          sampleText = legacyLines.slice(0, 60).join(' ').slice(0, 3000);
          hasTextLayer = legacyLines.length > 0;
          parseStatus = 'partial';
          errorDetails =
            'Legacy binary .xls file inventoried via text-run extraction; convert to .xlsx or .csv for full cell and formula validation.';
        } else {
          sheetNames = built.workbook.worksheets.map((ws) => ws.name);
          sheetCount = Math.max(1, sheetNames.length);
          const firstSheet = built.workbook.worksheets[0];
          const sampleRows: string[] = [];
          firstSheet?.eachRow({ includeEmpty: false }, (row, rowNum) => {
            if (rowNum <= 15) {
              sampleRows.push(row.values ? (Array.isArray(row.values) ? row.values.slice(1).join(' ') : '') : '');
            }
          });
          sampleText = sampleRows.join(' ').slice(0, 2500);
          parseStatus = 'queued';
        }
      } else if (kind === 'pptx') {
        const pptxMeta = extractPptxMetadata(file.buffer);
        pageCount = pptxMeta.slideCount;
        slideTitles = pptxMeta.slideTitles.map((s) => s.title);
        sampleText = pptxMeta.slideLines
          .flatMap((s) => s.lines)
          .slice(0, 80)
          .join(' ')
          .slice(0, 3000);
        hasTextLayer = sampleText.length > 0;
        parseStatus = 'queued';
      } else if (kind === 'ppt') {
        if (file.buffer.length >= 4 && file.buffer[0] === 0x50 && file.buffer[1] === 0x4b) {
          const pptxMeta = extractPptxMetadata(file.buffer);
          pageCount = pptxMeta.slideCount;
          slideTitles = pptxMeta.slideTitles.map((s) => s.title);
          sampleText = pptxMeta.slideLines
            .flatMap((s) => s.lines)
            .slice(0, 80)
            .join(' ')
            .slice(0, 3000);
          hasTextLayer = sampleText.length > 0;
          parseStatus = 'queued';
        } else if (isOle2CompoundBinary(file.buffer)) {
          const legacyLines = extractReadableStringsFromBinary(file.buffer);
          pageCount = Math.max(1, Math.ceil(legacyLines.length / 25));
          hasTextLayer = legacyLines.length > 0;
          sampleText = legacyLines.slice(0, 60).join(' ').slice(0, 3000);
          parseStatus = 'partial';
          errorDetails =
            'Legacy binary .ppt deck parsed via text-run extraction; convert to .pptx or .pdf for slide-level provenance.';
        } else {
          throw new Error('Invalid PowerPoint .ppt file header');
        }
      } else if (kind === 'docx') {
        const lines = extractDocxTextLines(file.buffer);
        pageCount = Math.max(1, Math.ceil(lines.length / 42));
        hasTextLayer = lines.length > 0;
        sampleText = lines.slice(0, 60).join(' ').slice(0, 3000);
        parseStatus = lines.length > 0 ? 'queued' : 'partial';
      } else if (kind === 'doc') {
        if (file.buffer.length >= 4 && file.buffer[0] === 0x50 && file.buffer[1] === 0x4b) {
          const lines = extractDocxTextLines(file.buffer);
          pageCount = Math.max(1, Math.ceil(lines.length / 42));
          hasTextLayer = lines.length > 0;
          sampleText = lines.slice(0, 60).join(' ').slice(0, 3000);
          parseStatus = lines.length > 0 ? 'queued' : 'partial';
        } else if (file.buffer.subarray(0, 16).toString('ascii').startsWith('{\\rtf')) {
          const lines = extractRtfTextLines(file.buffer);
          pageCount = Math.max(1, Math.ceil(lines.length / 42));
          hasTextLayer = lines.length > 0;
          sampleText = lines.slice(0, 60).join(' ').slice(0, 3000);
          parseStatus = lines.length > 0 ? 'queued' : 'partial';
        } else if (isOle2CompoundBinary(file.buffer)) {
          const lines = extractReadableStringsFromBinary(file.buffer);
          pageCount = Math.max(1, Math.ceil(lines.length / 42));
          hasTextLayer = lines.length > 0;
          sampleText = lines.slice(0, 60).join(' ').slice(0, 3000);
          parseStatus = 'partial';
          errorDetails =
            'Legacy binary .doc file parsed via text-run extraction; convert to .docx or .pdf for full structural provenance.';
        } else {
          throw new Error('Invalid Word .doc file header');
        }
      } else if (kind === 'rtf') {
        if (!file.buffer.subarray(0, 32).toString('ascii').includes('{\\rtf')) {
          throw new Error('Invalid RTF header');
        }
        const lines = extractRtfTextLines(file.buffer);
        pageCount = Math.max(1, Math.ceil(lines.length / 42));
        hasTextLayer = lines.length > 0;
        sampleText = lines.slice(0, 60).join(' ').slice(0, 3000);
        parseStatus = lines.length > 0 ? 'queued' : 'partial';
      } else if (kind === 'txt') {
        const lines = file.buffer
          .toString('utf8')
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        pageCount = Math.max(1, Math.ceil(lines.length / 42));
        hasTextLayer = lines.length > 0;
        sampleText = lines.slice(0, 60).join(' ').slice(0, 3000);
        parseStatus = lines.length > 0 ? 'queued' : 'partial';
      }
    } catch (err) {
      results.push({
        status: 'rejected',
        filename: file.originalname,
        error: {
          code: 'DOCUMENT_CORRUPT',
          message: `File could not be verified as a valid ${kind.toUpperCase()} document (${err instanceof Error ? err.message : 'parse error'}).`,
        },
      });
      continue;
    }

    const classification = classifyDocumentWithConfidence({
      filename: file.originalname,
      mimeType: file.mimetype,
      sampleText,
      sheetNames,
      slideTitles,
    });

    const docType: DocumentType = classification.documentType;
    if (classification.manualClassificationRequired && parseStatus === 'queued') {
      // Keep parseStatus 'queued' so pipeline still attempts extraction, while flagging manual_classification_required = 1
      errorDetails =
        errorDetails ||
        `Low classification confidence (${Math.round(classification.confidence * 100)}%); confirm document type manually.`;
    }

    const probeDurationMs = Date.now() - t0;
    const docId = crypto.randomUUID();
    const rawExt = path.extname(file.originalname).toLowerCase();
    const safeExt = /^\.[a-z0-9]{2,6}$/.test(rawExt) ? rawExt : `.${kind}`;
    const storageKey = `${params.projectId}_${docId}${safeExt}`;
    const targetPath = resolveConfinedPath(uploadRoot, storageKey);
    fs.writeFileSync(targetPath, file.buffer);

    const normalizedMime = resolveNormalizedMime(kind, file.originalname);

    const ts = nowIso();
    withTransaction(db, () => {
      db.prepare(`
        INSERT INTO documents (
          id, project_id, filename, storage_key, document_type, version_tag, sha256,
          mime_type, file_size_bytes, page_count, sheet_count, has_text_layer,
          classification_confidence, manual_classification_required, processing_duration_ms,
          error_details, parse_status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        docId,
        params.projectId,
        path.basename(file.originalname),
        storageKey,
        docType,
        params.versionTag || null,
        sha256,
        normalizedMime,
        file.size,
        pageCount,
        sheetCount,
        hasTextLayer === null ? null : hasTextLayer ? 1 : 0,
        String(classification.confidence),
        classification.manualClassificationRequired ? 1 : 0,
        probeDurationMs,
        errorDetails,
        parseStatus,
        ts
      );

      db.prepare(`UPDATE projects SET status = 'ingesting', updated_at = ? WHERE id = ? AND status = 'created'`).run(
        ts,
        params.projectId
      );

      appendAuditEvent(db, {
        projectId: params.projectId,
        actorUserId: params.actorUserId,
        eventType: 'document.uploaded',
        objectType: 'document',
        objectId: docId,
        payload: {
          filename: path.basename(file.originalname),
          document_type: docType,
          classification_confidence: classification.confidence,
          manual_classification_required: classification.manualClassificationRequired,
          file_size_bytes: file.size,
          sha256_prefix: sha256.slice(0, 12),
        },
      });
    });

    const inserted = db.prepare('SELECT * FROM documents WHERE id = ?').get(docId) as Record<
      string,
      unknown
    >;
    results.push({
      status: 'uploaded',
      filename: file.originalname,
      document: formatDocumentRow(inserted),
    });
  }

  const warnings = computePackageWarnings(db, params.projectId);
  return { results, warnings };
}

export function updateDocumentClassification(
  db: DatabaseSync,
  params: {
    documentId: string;
    actorUserId: string;
    documentType: string;
    versionTag?: string | null;
  }
) {
  if (!ALLOWED_DOCUMENT_TYPES.includes(params.documentType as DocumentType)) {
    throw new AppError(400, 'INVALID_DOCUMENT_TYPE', `Unsupported document_type "${params.documentType}".`);
  }

  const existing = getAuthorizedDocumentRecord(db, params.documentId);
  const projectId = String(existing.project_id);
  const previousType = String(existing.document_type);
  const ts = nowIso();

  withTransaction(db, () => {
    if (params.versionTag !== undefined) {
      db.prepare(`
        UPDATE documents
        SET document_type = ?, version_tag = ?, classification_confidence = '1.00', manual_classification_required = 0
        WHERE id = ?
      `).run(params.documentType, params.versionTag, params.documentId);
    } else {
      db.prepare(`
        UPDATE documents
        SET document_type = ?, classification_confidence = '1.00', manual_classification_required = 0
        WHERE id = ?
      `).run(params.documentType, params.documentId);
    }

    appendAuditEvent(db, {
      projectId,
      actorUserId: params.actorUserId,
      eventType: 'document.classification_updated',
      objectType: 'document',
      objectId: params.documentId,
      payload: {
        previous_type: previousType,
        new_type: params.documentType,
        version_tag: params.versionTag !== undefined ? params.versionTag : existing.version_tag ?? null,
        updated_at: ts,
      },
    });
  });

  const updated = getAuthorizedDocumentRecord(db, params.documentId);
  return formatDocumentRow(updated);
}

export async function parseStoredDocumentFacts(
  db: DatabaseSync,
  params: {
    projectId: string;
    documentId: string;
    filename: string;
    documentType: string;
    mimeType: string;
    filePath: string;
  }
): Promise<{ factCount: number; parseStatus: 'parsed' | 'partial'; durationMs: number; note?: string | null }> {
  const lower = params.filename.toLowerCase();
  const mime = params.mimeType.toLowerCase();

  if (
    lower.endsWith('.xlsx') ||
    lower.endsWith('.xlsm') ||
    lower.endsWith('.xls') ||
    lower.endsWith('.csv') ||
    lower.endsWith('.tsv') ||
    mime.includes('spreadsheetml') ||
    mime === 'application/vnd.ms-excel' ||
    mime === 'application/vnd.ms-excel.sheet.macroenabled.12' ||
    mime === 'text/csv' ||
    mime === 'text/tab-separated-values'
  ) {
    return parseAndPersistTabularWorkbookFile(db, {
      projectId: params.projectId,
      documentId: params.documentId,
      filePath: params.filePath,
      filename: params.filename,
      mimeType: params.mimeType,
    });
  }

  if (
    lower.endsWith('.pptx') ||
    lower.endsWith('.pptm') ||
    mime.includes('presentationml') ||
    mime === 'application/vnd.ms-powerpoint.presentation.macroenabled.12'
  ) {
    return parseAndPersistPptxDocument(db, {
      projectId: params.projectId,
      documentId: params.documentId,
      documentType: params.documentType,
      filePath: params.filePath,
    });
  }

  if (lower.endsWith('.ppt') || mime === 'application/vnd.ms-powerpoint') {
    const header = fs.readFileSync(params.filePath).subarray(0, 4);
    if (header.length >= 2 && header[0] === 0x50 && header[1] === 0x4b) {
      return parseAndPersistPptxDocument(db, {
        projectId: params.projectId,
        documentId: params.documentId,
        documentType: params.documentType,
        filePath: params.filePath,
      });
    }
    return parseAndPersistTextBasedDocument(db, {
      projectId: params.projectId,
      documentId: params.documentId,
      documentType: params.documentType,
      filePath: params.filePath,
      mimeType: params.mimeType,
      filename: params.filename,
    });
  }

  if (
    lower.endsWith('.docx') ||
    lower.endsWith('.docm') ||
    lower.endsWith('.doc') ||
    lower.endsWith('.rtf') ||
    lower.endsWith('.txt') ||
    lower.endsWith('.md') ||
    mime.includes('wordprocessingml') ||
    mime === 'application/vnd.ms-word.document.macroenabled.12' ||
    mime === 'application/msword' ||
    mime === 'application/rtf' ||
    mime === 'text/rtf' ||
    mime.startsWith('text/plain') ||
    mime === 'text/markdown'
  ) {
    return parseAndPersistTextBasedDocument(db, {
      projectId: params.projectId,
      documentId: params.documentId,
      documentType: params.documentType,
      filePath: params.filePath,
      mimeType: params.mimeType,
      filename: params.filename,
    });
  }

  if (params.documentType === 'tcs_drawing' && (mime === 'application/pdf' || lower.endsWith('.pdf'))) {
    const t0 = Date.now();
    const out = await parseAndPersistDrawingText(db, {
      projectId: params.projectId,
      documentId: params.documentId,
      filePath: params.filePath,
    });
    return {
      factCount: out.factCount,
      parseStatus: out.parseStatus,
      durationMs: Date.now() - t0,
    };
  }

  if (mime === 'application/pdf' || lower.endsWith('.pdf')) {
    return parseAndPersistPdfDocument(db, {
      projectId: params.projectId,
      documentId: params.documentId,
      documentType: params.documentType,
      filePath: params.filePath,
    });
  }

  throw new AppError(400, 'UNSUPPORTED_REPROCESS_MIME', `Cannot parse mime type ${params.mimeType}`);
}

export async function reprocessSingleDocument(
  db: DatabaseSync,
  params: {
    documentId: string;
    actorUserId: string;
    uploadDir?: string;
  }
) {
  const doc = getAuthorizedDocumentRecord(db, params.documentId);
  const projectId = String(doc.project_id);
  const uploadRoot = params.uploadDir || config.uploadDir;
  const filePath = resolveConfinedPath(uploadRoot, String(doc.storage_key));

  if (!fs.existsSync(filePath)) {
    throw new AppError(404, 'SOURCE_FILE_MISSING', 'Stored source file could not be found for reprocessing.');
  }

  db.prepare(`UPDATE documents SET parse_status = 'parsing', error_details = NULL WHERE id = ?`).run(
    params.documentId
  );

  try {
    db.prepare('DELETE FROM facts WHERE document_id = ?').run(params.documentId);
    db.prepare('DELETE FROM source_locations WHERE document_id = ?').run(params.documentId);

    const mime = String(doc.mime_type);
    const docType = String(doc.document_type);
    await parseStoredDocumentFacts(db, {
      projectId,
      documentId: params.documentId,
      filename: String(doc.filename),
      documentType: docType,
      mimeType: mime,
      filePath,
    });

    appendAuditEvent(db, {
      projectId,
      actorUserId: params.actorUserId,
      eventType: 'document.reprocessed',
      objectType: 'document',
      objectId: params.documentId,
      payload: { filename: doc.filename, document_type: docType },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Reprocess failed';
    db.prepare(`UPDATE documents SET parse_status = 'failed', error_details = ? WHERE id = ?`).run(
      msg,
      params.documentId
    );
    throw err;
  }

  return formatDocumentRow(getAuthorizedDocumentRecord(db, params.documentId));
}

export function listProjectDocuments(db: DatabaseSync, projectId: string) {
  const rows = db
    .prepare('SELECT * FROM documents WHERE project_id = ? ORDER BY created_at DESC')
    .all(projectId) as Array<Record<string, unknown>>;

  return {
    documents: rows.map(formatDocumentRow),
    warnings: computePackageWarnings(db, projectId),
  };
}

export function computePackageWarnings(db: DatabaseSync, projectId: string): string[] {
  const docs = db
    .prepare(
      'SELECT document_type, has_text_layer, filename, manual_classification_required FROM documents WHERE project_id = ?'
    )
    .all(projectId) as Array<{
    document_type: string;
    has_text_layer: number | null;
    filename: string;
    manual_classification_required: number;
  }>;

  if (docs.length === 0) return [];

  const types = new Set(docs.map((d) => d.document_type));
  const warnings: string[] = [];
  if (!types.has('tcs_schedule')) {
    warnings.push('No TCS Schedule document detected yet; R-A and R-B checks may report insufficient evidence.');
  }
  if (!types.has('schedule_b')) {
    warnings.push('No Schedule B document detected yet; cross-schedule reconciliation (R-B01..R-B03) will abstain.');
  }
  if (!types.has('workbook')) {
    warnings.push('No Cost Estimate Workbook (.xlsx/.xlsm/.xls/.csv) detected yet; R-C checks and indicative cost-at-risk will be omitted.');
  }
  for (const d of docs) {
    if (d.has_text_layer === 0) {
      warnings.push(`"${d.filename}" appears to lack an embedded text layer; manual verification may be required.`);
    }
    if (d.manual_classification_required === 1 || d.document_type === 'unknown') {
      warnings.push(`"${d.filename}" requires manual document type confirmation.`);
    }
  }
  return warnings;
}

export function getAuthorizedDocumentRecord(db: DatabaseSync, documentId: string) {
  const row = db.prepare('SELECT * FROM documents WHERE id = ?').get(documentId) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
  }
  return row;
}

export function getSourceLocationRecord(db: DatabaseSync, documentId: string, locationId: string) {
  const row = db
    .prepare('SELECT * FROM source_locations WHERE id = ? AND document_id = ?')
    .get(locationId, documentId) as Record<string, unknown> | undefined;
  if (!row) {
    throw new AppError(404, 'LOCATION_NOT_FOUND', 'Source location not found.');
  }
  return formatSourceLocationRow(row);
}

export function formatSourceLocationRow(row: Record<string, unknown>) {
  return {
    id: row.id,
    document_id: row.document_id,
    page_number: row.page_number ?? null,
    sheet_name: row.sheet_name ?? null,
    cell_address: row.cell_address ?? null,
    bbox_x0: row.bbox_x0 !== null && row.bbox_x0 !== undefined ? Number(row.bbox_x0) : null,
    bbox_y0: row.bbox_y0 !== null && row.bbox_y0 !== undefined ? Number(row.bbox_y0) : null,
    bbox_x1: row.bbox_x1 !== null && row.bbox_x1 !== undefined ? Number(row.bbox_x1) : null,
    bbox_y1: row.bbox_y1 !== null && row.bbox_y1 !== undefined ? Number(row.bbox_y1) : null,
    table_id: row.table_id ?? null,
    row_index: row.row_index !== null && row.row_index !== undefined ? Number(row.row_index) : null,
    col_index: row.col_index !== null && row.col_index !== undefined ? Number(row.col_index) : null,
    formula_text: row.formula_text ?? null,
    number_format: row.number_format ?? null,
    merged_range: row.merged_range ?? null,
    locator_text: row.locator_text ?? null,
    created_at: row.created_at,
  };
}

export function formatDocumentRow(row: Record<string, unknown>) {
  // Never expose local filesystem paths or storage_key directly as a filesystem path
  return {
    id: row.id,
    project_id: row.project_id,
    filename: row.filename,
    document_type: row.document_type,
    version_tag: row.version_tag ?? null,
    sha256: row.sha256,
    sha256_suffix: String(row.sha256 || '').slice(-12),
    mime_type: row.mime_type,
    file_size_bytes:
      row.file_size_bytes !== null && row.file_size_bytes !== undefined
        ? Number(row.file_size_bytes)
        : null,
    page_count: row.page_count ?? null,
    sheet_count: row.sheet_count ?? null,
    has_text_layer: row.has_text_layer === null ? null : Boolean(row.has_text_layer),
    classification_confidence:
      row.classification_confidence !== null && row.classification_confidence !== undefined
        ? Number(row.classification_confidence)
        : null,
    manual_classification_required: Boolean(row.manual_classification_required),
    processing_duration_ms:
      row.processing_duration_ms !== null && row.processing_duration_ms !== undefined
        ? Number(row.processing_duration_ms)
        : null,
    error_details: row.error_details ?? null,
    parse_status: row.parse_status,
    created_at: row.created_at,
  };
}
