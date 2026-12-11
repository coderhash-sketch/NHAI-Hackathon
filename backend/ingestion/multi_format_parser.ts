import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import zlib from 'node:zlib';
import type { DatabaseSync } from 'node:sqlite';
import ExcelJS from 'exceljs';
import { nowIso, withTransaction } from '../db/client.ts';
import { parseStructuredPdfLines, type PdfLine } from './pdf_parser.ts';
import { extractPptxMetadata, readPptxFileMetadata } from './pptx_parser.ts';
import { parseAndPersistWorkbook } from './workbook_parser.ts';

export type SupportedIngestionKind =
  | 'pdf'
  | 'xlsx'
  | 'xlsm'
  | 'xls'
  | 'csv'
  | 'pptx'
  | 'ppt'
  | 'docx'
  | 'doc'
  | 'rtf'
  | 'txt';

interface ZipEntry {
  name: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

function parseZipEntries(buf: Buffer): ZipEntry[] {
  const minOffset = Math.max(0, buf.length - 65557);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Missing ZIP archive directory');
  }
  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const centralDirSize = buf.readUInt32LE(eocdOffset + 12);
  const centralDirOffset = buf.readUInt32LE(eocdOffset + 16);
  if (totalEntries > 3000 || centralDirOffset + centralDirSize > buf.length) {
    throw new Error('Corrupt or oversized ZIP archive');
  }
  const entries: ZipEntry[] = [];
  let ptr = centralDirOffset;
  for (let i = 0; i < totalEntries && ptr + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(ptr) !== 0x02014b50) break;
    const compressionMethod = buf.readUInt16LE(ptr + 10);
    const compressedSize = buf.readUInt32LE(ptr + 20);
    const uncompressedSize = buf.readUInt32LE(ptr + 24);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const localHeaderOffset = buf.readUInt32LE(ptr + 42);
    const name = buf.subarray(ptr + 46, ptr + 46 + nameLen).toString('utf8');
    entries.push({ name, compressionMethod, compressedSize, uncompressedSize, localHeaderOffset });
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function readZipEntryUtf8(buf: Buffer, entry: ZipEntry): string {
  if (entry.uncompressedSize > 15 * 1024 * 1024) {
    throw new Error(`Archive entry ${entry.name} exceeds safety limit`);
  }
  const off = entry.localHeaderOffset;
  if (off + 30 > buf.length || buf.readUInt32LE(off) !== 0x04034b50) {
    throw new Error(`Invalid local header for ${entry.name}`);
  }
  const nameLen = buf.readUInt16LE(off + 26);
  const extraLen = buf.readUInt16LE(off + 28);
  const dataStart = off + 30 + nameLen + extraLen;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > buf.length) {
    throw new Error(`Truncated archive entry ${entry.name}`);
  }
  const slice = buf.subarray(dataStart, dataEnd);
  if (entry.compressionMethod === 0) return slice.toString('utf8');
  if (entry.compressionMethod === 8) {
    return zlib.inflateRawSync(slice, { maxOutputLength: 15 * 1024 * 1024 }).toString('utf8');
  }
  return '';
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)));
}

export function isOle2CompoundBinary(buf: Buffer): boolean {
  return (
    buf.length >= 8 &&
    buf[0] === 0xd0 &&
    buf[1] === 0xcf &&
    buf[2] === 0x11 &&
    buf[3] === 0xe0 &&
    buf[4] === 0xa1 &&
    buf[5] === 0xb1 &&
    buf[6] === 0x1a &&
    buf[7] === 0xe1
  );
}

/**
 * Deterministic RFC-4180 CSV / TSV parser supporting quoted fields & embedded newlines.
 */
export function parseDelimitedRows(text: string, delimiter = ','): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  row.push(cell.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);
  return rows;
}

function parseHtmlTablesToRows(html: string): string[][] {
  const rows: string[][] = [];
  const trMatches = html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi);
  for (const tr of trMatches) {
    const cells: string[] = [];
    const tdMatches = tr[1].matchAll(/<(?:td|th)\b[^>]*>([\s\S]*?)<\/(?:td|th)>/gi);
    for (const td of tdMatches) {
      const stripped = decodeXmlEntities(td[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
      cells.push(stripped);
    }
    if (cells.some((c) => c.length > 0)) {
      rows.push(cells);
    }
  }
  return rows;
}

function parseSpreadsheetXmlToSheets(xml: string): Array<{ name: string; rows: string[][] }> {
  const sheets: Array<{ name: string; rows: string[][] }> = [];
  const wsMatches = xml.matchAll(/<Worksheet\b[^>]*ss:Name="([^"]*)"[^>]*>([\s\S]*?)<\/Worksheet>/gi);
  for (const ws of wsMatches) {
    const name = decodeXmlEntities(ws[1]) || `Sheet${sheets.length + 1}`;
    const rows: string[][] = [];
    const rMatches = ws[2].matchAll(/<Row\b[^>]*>([\s\S]*?)<\/Row>/gi);
    for (const r of rMatches) {
      const cells: string[] = [];
      const cMatches = r[1].matchAll(/<Cell\b[^>]*>([\s\S]*?)<\/Cell>/gi);
      for (const c of cMatches) {
        const d = c[1].match(/<Data\b[^>]*>([\s\S]*?)<\/Data>/i);
        cells.push(d ? decodeXmlEntities(d[1].replace(/\s+/g, ' ').trim()) : '');
      }
      if (cells.some((x) => x.length > 0)) rows.push(cells);
    }
    if (rows.length > 0) sheets.push({ name, rows });
  }
  return sheets;
}

export async function buildWorkbookFromTabularBuffer(
  buffer: Buffer,
  kind: 'csv' | 'xls',
  filename: string
): Promise<{
  workbook: ExcelJS.Workbook;
  isBinaryLegacyXls: boolean;
}> {
  if (kind === 'xls' && isOle2CompoundBinary(buffer)) {
    const wb = new ExcelJS.Workbook();
    return { workbook: wb, isBinaryLegacyXls: true };
  }

  const text = buffer.toString('utf8');
  const wb = new ExcelJS.Workbook();

  if (kind === 'xls') {
    const trimmed = text.trimStart().toLowerCase();
    if (trimmed.includes('<worksheet') && trimmed.includes('<row')) {
      const parsed = parseSpreadsheetXmlToSheets(text);
      for (const s of parsed) {
        const ws = wb.addWorksheet(s.name.slice(0, 31) || 'Sheet1');
        for (const r of s.rows) ws.addRow(r);
      }
      if (wb.worksheets.length > 0) {
        return { workbook: wb, isBinaryLegacyXls: false };
      }
    }
    if (trimmed.includes('<table') || trimmed.includes('<html')) {
      const rows = parseHtmlTablesToRows(text);
      const ws = wb.addWorksheet('Sheet1');
      for (const r of rows) ws.addRow(r);
      return { workbook: wb, isBinaryLegacyXls: false };
    }
  }

  const delimiter =
    filename.toLowerCase().endsWith('.tsv') || (!text.includes(',') && text.includes('\t'))
      ? '\t'
      : ',';
  const rows = parseDelimitedRows(text, delimiter);
  const baseTitle = filename.replace(/\.[^.]+$/, '').slice(0, 28) || 'Sheet1';
  const ws = wb.addWorksheet(kind === 'csv' ? 'CSV' : baseTitle);
  for (const r of rows) {
    ws.addRow(
      r.map((val) => {
        if (/^-?\d+(?:\.\d+)?$/.test(val) && val.length <= 15) {
          const num = Number(val);
          if (Number.isFinite(num)) return num;
        }
        return val;
      })
    );
  }
  return { workbook: wb, isBinaryLegacyXls: false };
}

/**
 * Extract readable UTF-16LE and ASCII text lines from legacy OLE2 binary files (.doc/.ppt/.xls)
 * when plain-text or XML equivalents are unavailable.
 */
export function extractReadableStringsFromBinary(buffer: Buffer): string[] {
  const lines: string[] = [];
  const seen = new Set<string>();

  const pushLine = (raw: string) => {
    const clean = raw.replace(/\s+/g, ' ').trim();
    if (clean.length < 4) return;
    if (/^[\x20-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]+$/.test(clean)) return;
    if (
      clean.includes('Root Entry') ||
      clean.includes('WordDocument') ||
      clean.includes('SummaryInformation') ||
      clean.includes('Microsoft Office') ||
      clean.includes('Times New Roman') ||
      clean.includes('Calibri')
    ) {
      return;
    }
    if (!seen.has(clean)) {
      seen.add(clean);
      lines.push(clean);
    }
  };

  // 1. Scan UTF-16LE runs (common in MS Word/PowerPoint/Excel BIFF8 records)
  let u16 = '';
  for (let i = 0; i + 1 < buffer.length; i += 2) {
    const code = buffer.readUInt16LE(i);
    if ((code >= 32 && code <= 126) || code === 9) {
      u16 += String.fromCharCode(code);
    } else if (code === 13 || code === 10) {
      if (u16.length >= 4) pushLine(u16);
      u16 = '';
    } else {
      if (u16.length >= 4) pushLine(u16);
      u16 = '';
    }
  }
  if (u16.length >= 4) pushLine(u16);

  // 2. Scan ASCII runs
  let asc = '';
  for (let i = 0; i < buffer.length; i++) {
    const b = buffer[i];
    if ((b >= 32 && b <= 126) || b === 9) {
      asc += String.fromCharCode(b);
    } else {
      if (asc.length >= 6) pushLine(asc);
      asc = '';
    }
  }
  if (asc.length >= 6) pushLine(asc);

  return lines.slice(0, 1500);
}

export function extractDocxTextLines(buffer: Buffer): string[] {
  if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    throw new Error('Invalid DOCX archive header');
  }
  const entries = parseZipEntries(buffer);
  const docEntry = entries.find((e) => e.name === 'word/document.xml');
  if (!docEntry) {
    throw new Error('Archive does not contain word/document.xml');
  }

  const xmlParts = [readZipEntryUtf8(buffer, docEntry)];
  for (const extra of entries) {
    if (/^word\/(header|footer)\d+\.xml$/i.test(extra.name)) {
      try {
        xmlParts.push(readZipEntryUtf8(buffer, extra));
      } catch {
        // ignore optional header/footer parse failure
      }
    }
  }

  const lines: string[] = [];
  for (const xml of xmlParts) {
    // Parse table rows first as tab/double-space joined columns, then standalone paragraphs
    const pMatches = xml.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g);
    for (const p of pMatches) {
      const texts = Array.from(p[1].matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)).map((m) =>
        decodeXmlEntities(m[1])
      );
      const joined = texts.join('').replace(/\s+/g, ' ').trim();
      if (joined) lines.push(joined);
    }
  }

  return lines;
}

export function extractRtfTextLines(buffer: Buffer): string[] {
  const raw = buffer.toString('latin1');
  const stripped = raw
    .replace(/\{\\\*\\[^}]+\}/g, ' ')
    .replace(/\\par\b|\\line\b/g, '\n')
    .replace(/\\tab\b/g, '  ')
    .replace(/\\'([0-9a-fA-F]{2})/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\[a-zA-Z]+-?\d*\s?/g, '')
    .replace(/[{}]/g, '');

  return stripped
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

export function toLogicalPdfLines(rawLines: string[], linesPerPage = 42): PdfLine[] {
  return rawLines.map((text, idx) => {
    const pageNumber = Math.floor(idx / linesPerPage) + 1;
    const rowInPage = idx % linesPerPage;
    const y0 = 40 + rowInPage * 16;
    return {
      pageNumber,
      pageWidth: 595,
      pageHeight: 842,
      text,
      bbox: {
        x0: 40,
        y0,
        x1: Math.min(555, 40 + text.length * 5.2),
        y1: y0 + 12,
      },
    };
  });
}

export function extractTextLinesForAnyDocument(params: {
  filePath: string;
  mimeType: string;
  filename: string;
}): {
  lines: PdfLine[];
  isPartialLegacy: boolean;
  note: string | null;
} {
  const buffer = fs.readFileSync(params.filePath);
  const lower = params.filename.toLowerCase();

  if (lower.endsWith('.docx') || lower.endsWith('.docm') || params.mimeType.includes('wordprocessingml')) {
    const raw = extractDocxTextLines(buffer);
    return { lines: toLogicalPdfLines(raw), isPartialLegacy: false, note: null };
  }

  if (lower.endsWith('.rtf') || buffer.subarray(0, 16).toString('ascii').startsWith('{\\rtf')) {
    const raw = extractRtfTextLines(buffer);
    return { lines: toLogicalPdfLines(raw), isPartialLegacy: false, note: null };
  }

  if (lower.endsWith('.txt') || lower.endsWith('.md') || params.mimeType.startsWith('text/plain')) {
    const raw = buffer
      .toString('utf8')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    return { lines: toLogicalPdfLines(raw), isPartialLegacy: false, note: null };
  }

  if (lower.endsWith('.doc') || lower.endsWith('.ppt') || lower.endsWith('.xls') || isOle2CompoundBinary(buffer)) {
    const raw = extractReadableStringsFromBinary(buffer);
    return {
      lines: toLogicalPdfLines(raw),
      isPartialLegacy: true,
      note: 'Legacy binary Office format parsed via text-run extraction; upload .pdf/.xlsx/.docx/.pptx for full layout provenance.',
    };
  }

  const raw = buffer
    .toString('utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return { lines: toLogicalPdfLines(raw), isPartialLegacy: false, note: null };
}

export async function parseAndPersistTextBasedDocument(
  db: DatabaseSync,
  params: {
    projectId: string;
    documentId: string;
    documentType: string;
    filePath: string;
    mimeType: string;
    filename: string;
  }
): Promise<{ factCount: number; parseStatus: 'parsed' | 'partial'; durationMs: number; note: string | null }> {
  const t0 = Date.now();
  const extracted = extractTextLinesForAnyDocument({
    filePath: params.filePath,
    mimeType: params.mimeType,
    filename: params.filename,
  });

  const drafts = parseStructuredPdfLines(extracted.lines, params.documentType);
  const ts = nowIso();
  let factCount = 0;

  withTransaction(db, () => {
    const insertLoc = db.prepare(`
      INSERT INTO source_locations (
        id, document_id, page_number, sheet_name, cell_address,
        bbox_x0, bbox_y0, bbox_x1, bbox_y1, table_id, row_index, col_index, locator_text, created_at
      ) VALUES (?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insertFact = db.prepare(`
      INSERT INTO facts (
        id, project_id, document_id, source_location_id, entity_id,
        parameter, raw_text, value_text, value_decimal, value_integer,
        unit, extraction_method, confidence, normalisation_metadata, created_at
      ) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const draft of drafts) {
      const locId = randomUUID();
      insertLoc.run(
        locId,
        params.documentId,
        draft.location.page_number,
        String(draft.location.bbox_x0),
        String(draft.location.bbox_y0),
        String(draft.location.bbox_x1),
        String(draft.location.bbox_y1),
        draft.location.table_id ?? null,
        draft.location.row_index ?? null,
        draft.location.col_index ?? null,
        draft.location.locator_text,
        ts
      );

      for (const f of draft.facts) {
        insertFact.run(
          randomUUID(),
          params.projectId,
          params.documentId,
          locId,
          f.parameter,
          f.raw_text,
          f.value_text,
          f.value_decimal,
          f.value_integer,
          f.unit,
          f.extraction_method,
          f.confidence,
          JSON.stringify({ ...f.normalisation_metadata, source_format: params.filename.split('.').pop()?.toLowerCase() }),
          ts
        );
        factCount += 1;
      }
    }

    const durationMs = Date.now() - t0;
    const parseStatus: 'parsed' | 'partial' =
      extracted.isPartialLegacy || factCount === 0 ? 'partial' : 'parsed';
    const note =
      extracted.note ||
      (factCount === 0
        ? 'Text extracted, but no structured chainage, TCS, Schedule B, or technical parameters matched deterministic patterns.'
        : null);

    db.prepare(
      `UPDATE documents SET page_count = COALESCE(page_count, ?), has_text_layer = 1, parse_status = ?, processing_duration_ms = ?, error_details = ? WHERE id = ?`
    ).run(
      Math.max(1, Math.ceil(extracted.lines.length / 42)),
      parseStatus,
      durationMs,
      note,
      params.documentId
    );
  });

  const finalStatus: 'parsed' | 'partial' =
    extracted.isPartialLegacy || factCount === 0 ? 'partial' : 'parsed';
  return {
    factCount,
    parseStatus: finalStatus,
    durationMs: Date.now() - t0,
    note: extracted.note,
  };
}

export async function parseAndPersistTabularWorkbookFile(
  db: DatabaseSync,
  params: {
    projectId: string;
    documentId: string;
    filePath: string;
    filename: string;
    mimeType: string;
  }
): Promise<{ factCount: number; parseStatus: 'parsed' | 'partial'; durationMs: number; note: string | null }> {
  const lower = params.filename.toLowerCase();
  const isCsv =
    lower.endsWith('.csv') ||
    lower.endsWith('.tsv') ||
    params.mimeType === 'text/csv' ||
    params.mimeType === 'text/tab-separated-values';
  const isXls =
    !isCsv &&
    (lower.endsWith('.xls') || params.mimeType === 'application/vnd.ms-excel');

  if (!isCsv && !isXls) {
    const out = await parseAndPersistWorkbook(db, {
      projectId: params.projectId,
      documentId: params.documentId,
      filePath: params.filePath,
    });
    return { ...out, note: null };
  }

  const buffer = fs.readFileSync(params.filePath);
  const built = await buildWorkbookFromTabularBuffer(buffer, isCsv ? 'csv' : 'xls', params.filename);

  if (built.isBinaryLegacyXls) {
    return parseAndPersistTextBasedDocument(db, {
      projectId: params.projectId,
      documentId: params.documentId,
      documentType: 'workbook',
      filePath: params.filePath,
      mimeType: params.mimeType,
      filename: params.filename,
    });
  }

  const out = await parseAndPersistWorkbook(db, {
    projectId: params.projectId,
    documentId: params.documentId,
    filePath: params.filePath,
    workbookOverride: built.workbook,
    note: isXls ? 'Legacy .xls HTML/XML table parsed via deterministic workbook mapper.' : null,
  });
  return {
    ...out,
    note: isXls ? 'Legacy .xls HTML/XML table parsed via deterministic workbook mapper.' : null,
  };
}

export async function parseAndPersistPptxDocument(
  db: DatabaseSync,
  params: {
    projectId: string;
    documentId: string;
    documentType: string;
    filePath: string;
  }
): Promise<{ factCount: number; parseStatus: 'partial'; durationMs: number; note: string }> {
  const t0 = Date.now();
  const meta = readPptxFileMetadata(params.filePath);

  const slidePdfLines: PdfLine[] = [];
  for (const s of meta.slideLines) {
    s.lines.forEach((text, rowIdx) => {
      const y0 = 40 + rowIdx * 16;
      slidePdfLines.push({
        pageNumber: s.slideNumber,
        pageWidth: 720,
        pageHeight: 540,
        text,
        bbox: {
          x0: 40,
          y0,
          x1: Math.min(680, 40 + text.length * 5.2),
          y1: y0 + 12,
        },
      });
    });
  }
  const technicalDrafts = parseStructuredPdfLines(slidePdfLines, params.documentType);

  const ts = nowIso();
  let factCount = 0;

  withTransaction(db, () => {
    const insertLoc = db.prepare(`
      INSERT INTO source_locations (
        id, document_id, page_number, sheet_name, cell_address,
        bbox_x0, bbox_y0, bbox_x1, bbox_y1, locator_text, created_at
      ) VALUES (?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?)
    `);
    const insertFact = db.prepare(`
      INSERT INTO facts (
        id, project_id, document_id, source_location_id, entity_id,
        parameter, raw_text, value_text, value_decimal, value_integer,
        unit, extraction_method, confidence, normalisation_metadata, created_at
      ) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const slide of meta.slideTitles) {
      const locId = randomUUID();
      insertLoc.run(
        locId,
        params.documentId,
        slide.slideNumber,
        null,
        null,
        null,
        null,
        `Slide ${slide.slideNumber}: ${slide.title}`,
        ts
      );
      insertFact.run(
        randomUUID(),
        params.projectId,
        params.documentId,
        locId,
        'presentation_slide_summary',
        slide.snippet || slide.title,
        slide.title,
        null,
        slide.slideNumber,
        null,
        'pptx_xml',
        '0.90',
        JSON.stringify({ slide_number: slide.slideNumber, snippet: slide.snippet }),
        ts
      );
      factCount += 1;
    }

    for (const draft of technicalDrafts) {
      const locId = randomUUID();
      insertLoc.run(
        locId,
        params.documentId,
        draft.location.page_number,
        String(draft.location.bbox_x0),
        String(draft.location.bbox_y0),
        String(draft.location.bbox_x1),
        String(draft.location.bbox_y1),
        draft.location.locator_text,
        ts
      );
      for (const f of draft.facts) {
        insertFact.run(
          randomUUID(),
          params.projectId,
          params.documentId,
          locId,
          f.parameter,
          f.raw_text,
          f.value_text,
          f.value_decimal,
          f.value_integer,
          f.unit,
          'pptx_xml',
          f.confidence,
          JSON.stringify({ ...f.normalisation_metadata, source_format: 'pptx' }),
          ts
        );
        factCount += 1;
      }
    }

    const dur = Date.now() - t0;
    db.prepare(
      `UPDATE documents SET page_count = ?, has_text_layer = 1, parse_status = 'partial', processing_duration_ms = ?, error_details = ? WHERE id = ?`
    ).run(meta.slideCount, dur, meta.note, params.documentId);
  });

  return {
    factCount,
    parseStatus: 'partial',
    durationMs: Date.now() - t0,
    note: meta.note,
  };
}

export function extractPreviewLinesForDocument(params: {
  filePath: string;
  mimeType: string;
  filename: string;
}): {
  total_pages: number;
  note: string | null;
  lines: Array<{ page_number: number; text: string }>;
} {
  const lower = params.filename.toLowerCase();
  if (
    lower.endsWith('.pptx') ||
    lower.endsWith('.pptm') ||
    params.mimeType === 'application/vnd.openxmlformats-officedocument.presentationml.presentation' ||
    params.mimeType === 'application/vnd.ms-powerpoint.presentation.macroEnabled.12'
  ) {
    const buffer = fs.readFileSync(params.filePath);
    if (buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b) {
      const meta = extractPptxMetadata(buffer);
      const lines: Array<{ page_number: number; text: string }> = [];
      for (const s of meta.slideLines) {
        for (const text of s.lines) {
          lines.push({ page_number: s.slideNumber, text });
        }
      }
      return {
        total_pages: Math.max(1, meta.slideCount),
        note: meta.note,
        lines,
      };
    }
  }

  const extracted = extractTextLinesForAnyDocument(params);
  const totalPages = extracted.lines.reduce((max, l) => Math.max(max, l.pageNumber), 1);
  return {
    total_pages: totalPages,
    note: extracted.note,
    lines: extracted.lines.map((l) => ({ page_number: l.pageNumber, text: l.text })),
  };
}
