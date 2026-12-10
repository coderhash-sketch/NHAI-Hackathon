import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import ExcelJS from 'exceljs';
import { config } from '../core/config.ts';
import { AppError } from '../core/errors.ts';
import { resolveConfinedPath } from '../core/security.ts';
import { nowIso, withTransaction } from '../db/client.ts';
import { appendAuditEvent } from '../services/audit.ts';
import { classifyDocument, type DocumentType } from './classify.ts';
import { openPdfDocument } from './pdf_loader.ts';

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
    throw new Error('Invalid XLSX archive header');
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

function detectExtension(filename: string, mimeType: string): 'pdf' | 'xlsx' | 'pptx' | null {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.pdf') || mimeType === 'application/pdf' || mimeType === 'application/x-pdf') {
    return 'pdf';
  }
  if (
    lower.endsWith('.xlsx') ||
    mimeType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ) {
    return 'xlsx';
  }
  if (
    lower.endsWith('.pptx') ||
    mimeType === 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ) {
    return 'pptx';
  }
  return null;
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
          message: 'Only PDF, XLSX, and PPTX files are supported.',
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
    let parseStatus: 'queued' | 'partial' | 'failed' = 'queued';

    try {
      if (kind === 'pdf') {
        const probe = await probePdf(file.buffer);
        pageCount = probe.pageCount;
        hasTextLayer = probe.hasTextLayer;
        sampleText = probe.sampleText;
        parseStatus = probe.hasTextLayer ? 'queued' : 'partial';
      } else if (kind === 'xlsx') {
        const probe = await probeXlsx(file.buffer);
        sheetCount = probe.sheetCount;
        sheetNames = probe.sheetNames;
        parseStatus = 'queued';
      } else if (kind === 'pptx') {
        if (file.buffer.length < 4 || file.buffer[0] !== 0x50 || file.buffer[1] !== 0x4b) {
          throw new Error('Invalid PPTX archive header');
        }
        parseStatus = 'partial';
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

    const docType: DocumentType = classifyDocument({
      filename: file.originalname,
      mimeType: file.mimetype,
      sampleText,
      sheetNames,
    });

    const docId = crypto.randomUUID();
    const ext = `.${kind}`;
    const storageKey = `${params.projectId}_${docId}${ext}`;
    const targetPath = resolveConfinedPath(uploadRoot, storageKey);
    fs.writeFileSync(targetPath, file.buffer);

    const normalizedMime =
      kind === 'pdf'
        ? 'application/pdf'
        : kind === 'xlsx'
          ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          : 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

    const ts = nowIso();
    withTransaction(db, () => {
      db.prepare(`
        INSERT INTO documents (
          id, project_id, filename, storage_key, document_type, version_tag, sha256,
          mime_type, page_count, sheet_count, has_text_layer, parse_status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        docId,
        params.projectId,
        path.basename(file.originalname),
        storageKey,
        docType,
        params.versionTag || null,
        sha256,
        normalizedMime,
        pageCount,
        sheetCount,
        hasTextLayer === null ? null : hasTextLayer ? 1 : 0,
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
    .prepare('SELECT document_type, has_text_layer, filename FROM documents WHERE project_id = ?')
    .all(projectId) as Array<{ document_type: string; has_text_layer: number | null; filename: string }>;

  if (docs.length === 0) return [];

  const types = new Set(docs.map((d) => d.document_type));
  const warnings: string[] = [];
  if (!types.has('tcs_schedule')) {
    warnings.push('No TCS Schedule PDF detected yet; R-A and R-B checks may report insufficient evidence.');
  }
  if (!types.has('schedule_b')) {
    warnings.push('No Schedule B PDF detected yet; cross-schedule reconciliation (R-B01..R-B03) will abstain.');
  }
  if (!types.has('workbook')) {
    warnings.push('No Cost Estimate Workbook (.xlsx) detected yet; R-C checks and indicative cost-at-risk will be omitted.');
  }
  for (const d of docs) {
    if (d.has_text_layer === 0) {
      warnings.push(`"${d.filename}" appears to lack an embedded text layer; manual verification may be required.`);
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
    page_count: row.page_count ?? null,
    sheet_count: row.sheet_count ?? null,
    has_text_layer: row.has_text_layer === null ? null : Boolean(row.has_text_layer),
    parse_status: row.parse_status,
    created_at: row.created_at,
  };
}
