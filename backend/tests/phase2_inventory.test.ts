import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import type { DatabaseSync } from 'node:sqlite';
import { getDb, resetDbInstanceForTesting } from '../db/client.ts';
import { DEMO_IDS, seedDatabase } from '../db/seed.ts';
import { ingestUploadedFiles } from '../ingestion/inventory.ts';

function buildPdfBuffer(lines: string[]): Promise<Buffer> {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    for (const line of lines) {
      doc.fontSize(11).text(line);
    }
    doc.end();
  });
}

async function buildXlsxBuffer(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Abstract');
  ws.addRow(['Item Code', 'Description', 'Amount']);
  ws.addRow(['1.01', 'Clearing and Grubbing', 150000]);
  const arr = await wb.xlsx.writeBuffer();
  return Buffer.from(arr);
}

describe('Phase 2 — Inventory, classification, duplicate detection, and safe failures', () => {
  let db: DatabaseSync;
  let tmpUploadDir: string;

  beforeEach(() => {
    resetDbInstanceForTesting();
    db = getDb(':memory:');
    seedDatabase(db);
    tmpUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'margdrishti-uploads-'));
  });

  afterEach(() => {
    fs.rmSync(tmpUploadDir, { recursive: true, force: true });
  });

  it('classifies PDF and XLSX files, detects duplicate SHA-256, and rejects corrupt/unsupported files safely', async () => {
    const tcsPdf = await buildPdfBuffer([
      'TYPICAL CROSS SECTION SCHEDULE - NH-753B',
      'From 116+670 To 120+000 Length 3330 m TCS-1',
    ]);
    const xlsxBuf = await buildXlsxBuffer();
    const corruptBuf = Buffer.from('not-a-real-pdf-content', 'utf8');
    const unsupportedBuf = Buffer.from('hello world', 'utf8');

    const res1 = await ingestUploadedFiles(db, {
      projectId: DEMO_IDS.projectId,
      actorUserId: DEMO_IDS.analystId,
      uploadDir: tmpUploadDir,
      files: [
        { originalname: 'NH753B_TCS_Schedule.pdf', mimetype: 'application/pdf', buffer: tcsPdf, size: tcsPdf.length },
        { originalname: 'NH753B_Cost_Estimate.xlsx', mimetype: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: xlsxBuf, size: xlsxBuf.length },
        { originalname: 'broken.pdf', mimetype: 'application/pdf', buffer: corruptBuf, size: corruptBuf.length },
        { originalname: 'payload.exe', mimetype: 'application/x-msdownload', buffer: unsupportedBuf, size: unsupportedBuf.length },
      ],
    });

    expect(res1.results[0].error).toBeUndefined();
    expect(res1.results[0].status).toBe('uploaded');
    expect(res1.results[0].document?.document_type).toBe('tcs_schedule');
    expect(res1.results[0].document?.has_text_layer).toBe(true);
    expect(res1.results[0].document?.page_count).toBe(1);
    expect(res1.results[0].document).not.toHaveProperty('storage_key');

    expect(res1.results[1].status).toBe('uploaded');
    expect(res1.results[1].document?.document_type).toBe('workbook');
    expect(res1.results[1].document?.sheet_count).toBe(1);

    expect(res1.results[2].status).toBe('rejected');
    expect(res1.results[2].error?.code).toBe('DOCUMENT_CORRUPT');

    expect(res1.results[3].status).toBe('rejected');
    expect(res1.results[3].error?.code).toBe('UNSUPPORTED_FILE_TYPE');

    // Duplicate upload of identical TCS PDF warns cleanly without creating duplicate DB row
    const res2 = await ingestUploadedFiles(db, {
      projectId: DEMO_IDS.projectId,
      actorUserId: DEMO_IDS.analystId,
      uploadDir: tmpUploadDir,
      files: [
        { originalname: 'NH753B_TCS_Schedule_copy.pdf', mimetype: 'application/pdf', buffer: tcsPdf, size: tcsPdf.length },
      ],
    });

    expect(res2.results[0].status).toBe('duplicate_warning');
    expect(res2.results[0].warning).toContain('Duplicate SHA-256');
  });
});
