import { describe, it, expect, beforeEach } from 'vitest';
import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import type { DatabaseSync } from 'node:sqlite';
import { formatChainage, parseChainage } from '../normalisation/chainage.ts';
import { parseIndianNumber } from '../normalisation/indian_numbers.ts';
import { canonicalizeTcsIdentifier } from '../normalisation/identifiers.ts';
import { extractPdfLines, parseStructuredPdfLines } from '../ingestion/pdf_parser.ts';
import { parseAndPersistWorkbook } from '../ingestion/workbook_parser.ts';
import { getDb, resetDbInstanceForTesting } from '../db/client.ts';
import { DEMO_IDS, seedDatabase } from '../db/seed.ts';
import { resolveProjectEntities } from '../resolution/entity_resolver.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function makePdf(lines: string[]): Promise<Buffer> {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    for (const line of lines) doc.fontSize(11).text(line);
    doc.end();
  });
}

describe('Phase 3 & 4 — Extraction provenance, chainage normalisation, and entity resolution', () => {
  let db: DatabaseSync;

  beforeEach(() => {
    resetDbInstanceForTesting();
    db = getDb(':memory:');
    seedDatabase(db);
  });

  it('normalises chainages (116+670 <-> 116670), Indian numbers, and TCS identifiers', () => {
    const p = parseChainage('116+670');
    expect(p.valid).toBe(true);
    expect(p.metres).toBe(116670);
    expect(p.display).toBe('116+670');
    expect(formatChainage(116670)).toBe('116+670');

    expect(parseChainage('0+000').metres).toBe(0);
    expect(parseChainage('116+1200').valid).toBe(false);
    expect(parseChainage('invalid').valid).toBe(false);
    expect(parseChainage('').valid).toBe(false);

    expect(parseIndianNumber('₹ 12,34,567.50').decimalStr).toBe('1234567.5');
    expect(parseIndianNumber('4.50 Lakhs').decimalStr).toBe('450000');

    expect(canonicalizeTcsIdentifier('tcs 08 a')).toBe('TCS-8A');
    expect(canonicalizeTcsIdentifier('TCS-13A')).toBe('TCS-13A');
  });

  it('extracts PDF table rows with page and bounding-box provenance and flags malformed chainage', async () => {
    const pdfBuf = await makePdf([
      'TCS SCHEDULE',
      '116+670 118+000 1330 m TCS-1 Mainline',
      '148+1200 149+560 1060 m TCS-13A Slip Road',
    ]);

    const { hasTextLayer, lines } = await extractPdfLines(pdfBuf);
    expect(hasTextLayer).toBe(true);
    const drafts = parseStructuredPdfLines(lines, 'tcs_schedule');
    expect(drafts.length).toBe(2);

    expect(drafts[0].location.page_number).toBe(1);
    expect(drafts[0].location.bbox_x1).toBeGreaterThan(drafts[0].location.bbox_x0);
    expect(drafts[0].facts.find((f) => f.parameter === 'from_chainage')?.value_integer).toBe(116670);
    expect(drafts[0].facts.find((f) => f.parameter === 'tcs_number')?.value_text).toBe('TCS-1');

    // Malformed chainage 148+1200 must be represented with low confidence, never silently guessed
    expect(drafts[1].facts[0].parameter).toBe('malformed_chainage_row');
    expect(Number(drafts[1].facts[0].confidence)).toBeLessThan(0.5);
  });

  it('extracts XLSX workbook cells with sheet/cell provenance and does not auto-merge ambiguous entity matches', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'margdrishti-wb-'));
    const wbPath = path.join(tmpDir, 'boq.xlsx');
    const wb = new ExcelJS.Workbook();
    const abs = wb.addWorksheet('Abstract');
    abs.addRow(['Item Code', 'Description', 'Unit', 'Quantity', 'Rate', 'Amount', 'Schedule Ref']);
    abs.addRow(['2.01', 'Slip Road Flexible Pavement', 'sqm', 5300, 1250, 6625000, 'TCS-13A']);
    await wb.xlsx.writeFile(wbPath);

    const docId = 'doc-wb-1';
    db.prepare(`
      INSERT INTO documents (id, project_id, filename, storage_key, document_type, sha256, mime_type, parse_status, created_at)
      VALUES (?, ?, 'boq.xlsx', 'k1', 'workbook', 'hash1', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'queued', datetime('now'))
    `).run(docId, DEMO_IDS.projectId);

    const res = await parseAndPersistWorkbook(db, {
      projectId: DEMO_IDS.projectId,
      documentId: docId,
      filePath: wbPath,
    });
    expect(res.factCount).toBeGreaterThanOrEqual(5);

    const amtFact = db
      .prepare(`
        SELECT f.value_decimal, sl.sheet_name, sl.cell_address
        FROM facts f
        JOIN source_locations sl ON sl.id = f.source_location_id
        WHERE f.document_id = ? AND f.parameter = 'abstract_amount'
      `)
      .get(docId) as { value_decimal: string; sheet_name: string; cell_address: string };
    expect(amtFact.value_decimal).toBe('6625000');
    expect(amtFact.sheet_name).toBe('Abstract');
    expect(amtFact.cell_address).toBe('F2');

    // Test ambiguous entity resolution guard: two near-identical TCS rows for one Schedule B slip road
    db.prepare(`
      INSERT INTO documents (id, project_id, filename, storage_key, document_type, sha256, mime_type, parse_status, created_at)
      VALUES ('doc-sb', ?, 'sb.pdf', 'k2', 'schedule_b', 'hash2', 'application/pdf', 'parsed', datetime('now')),
             ('doc-tcs', ?, 'tcs.pdf', 'k3', 'tcs_schedule', 'hash3', 'application/pdf', 'parsed', datetime('now'))
    `).run(DEMO_IDS.projectId, DEMO_IDS.projectId);

    db.prepare(`
      INSERT INTO source_locations (id, document_id, page_number, locator_text, created_at)
      VALUES ('loc-sb', 'doc-sb', 1, 'SB row', datetime('now')),
             ('loc-t1', 'doc-tcs', 1, 'TCS row 1', datetime('now')),
             ('loc-t2', 'doc-tcs', 1, 'TCS row 2', datetime('now'))
    `).run();

    const insFact = db.prepare(`
      INSERT INTO facts (id, project_id, document_id, source_location_id, parameter, raw_text, value_text, value_integer, extraction_method, confidence, normalisation_metadata, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pdf_text', '0.95', ?, datetime('now'))
    `);
    // Schedule B slip road 148+500..149+560
    insFact.run('f1', DEMO_IDS.projectId, 'doc-sb', 'loc-sb', 'from_chainage', '148+500', '148+500', 148500, '{"row_seq":1,"section_kind":"slip_road"}');
    insFact.run('f2', DEMO_IDS.projectId, 'doc-sb', 'loc-sb', 'to_chainage', '149+560', '149+560', 149560, '{"row_seq":1,"section_kind":"slip_road"}');
    insFact.run('f3', DEMO_IDS.projectId, 'doc-sb', 'loc-sb', 'section_type', 'Slip Road', 'slip_road', null, '{"row_seq":1,"section_kind":"slip_road"}');

    // Two identical-overlap slip_road candidates in TCS Schedule
    insFact.run('f4', DEMO_IDS.projectId, 'doc-tcs', 'loc-t1', 'from_chainage', '148+500', '148+500', 148500, '{"row_seq":1,"section_kind":"slip_road"}');
    insFact.run('f5', DEMO_IDS.projectId, 'doc-tcs', 'loc-t1', 'to_chainage', '149+560', '149+560', 149560, '{"row_seq":1,"section_kind":"slip_road"}');
    insFact.run('f6', DEMO_IDS.projectId, 'doc-tcs', 'loc-t1', 'tcs_number', 'TCS-13A', 'TCS-13A', null, '{"row_seq":1,"section_kind":"slip_road"}');
    insFact.run('f7', DEMO_IDS.projectId, 'doc-tcs', 'loc-t1', 'section_type', 'Slip Road', 'slip_road', null, '{"row_seq":1,"section_kind":"slip_road"}');

    insFact.run('f8', DEMO_IDS.projectId, 'doc-tcs', 'loc-t2', 'from_chainage', '148+500', '148+500', 148500, '{"row_seq":2,"section_kind":"slip_road"}');
    insFact.run('f9', DEMO_IDS.projectId, 'doc-tcs', 'loc-t2', 'to_chainage', '149+560', '149+560', 149560, '{"row_seq":2,"section_kind":"slip_road"}');
    insFact.run('f10', DEMO_IDS.projectId, 'doc-tcs', 'loc-t2', 'tcs_number', 'TCS-13B', 'TCS-13B', null, '{"row_seq":2,"section_kind":"slip_road"}');
    insFact.run('f11', DEMO_IDS.projectId, 'doc-tcs', 'loc-t2', 'section_type', 'Slip Road', 'slip_road', null, '{"row_seq":2,"section_kind":"slip_road"}');

    const resolved = resolveProjectEntities(db, DEMO_IDS.projectId);
    expect(resolved.ambiguousCount).toBe(1);
    const sbEntity = resolved.entities.find((e) => e.document_id === 'doc-sb');
    expect(sbEntity?.resolution_status).toBe('ambiguous');

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});
