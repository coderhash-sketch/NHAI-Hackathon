import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import zlib from 'node:zlib';
import express from 'express';
import ExcelJS from 'exceljs';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { config } from '../core/config.ts';
import { resolveConfinedPath } from '../core/security.ts';
import { getDb, resetDbInstanceForTesting } from '../db/client.ts';
import { seedDatabase } from '../db/seed.ts';
import { mountApiApp } from '../api/mount.ts';

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildMinimalZip(entries: Array<{ name: string; content: string }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, 'utf8');
    const raw = Buffer.from(e.content, 'utf8');
    const compressed = zlib.deflateRawSync(raw);
    const crc = crc32(raw);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    localParts.push(local, compressed);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);

    centralParts.push(central);
    offset += local.length + compressed.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

function buildOle2MockBuffer(asciiText: string): Buffer {
  const header = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  const pad = Buffer.alloc(64, 0);
  const payload = Buffer.from(`${asciiText}\r\n`, 'utf8');
  return Buffer.concat([header, pad, payload]);
}

describe('Multi-Format Office, CSV, PPT, and Folder Batch Ingestion + Pipeline Verification', () => {
  let db: DatabaseSync;
  let server: ReturnType<express.Express['listen']>;
  let baseUrl: string;
  let authToken: string;
  let projectId: string;

  beforeEach(async () => {
    resetDbInstanceForTesting();
    db = getDb(':memory:');
    seedDatabase(db);

    const app = express();
    mountApiApp(app, db);

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    const authRes = await fetch(`${baseUrl}/api/v1/auth/demo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'analyst' }),
    });
    const authJson = (await authRes.json()) as { access_token: string };
    authToken = authJson.access_token;

    const projRes = await fetch(`${baseUrl}/api/v1/projects`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        name: 'NH-66 Multi-Format DPR Test',
        project_code: 'NH66-MULTI',
        highway_name: 'NH-66 Test Corridor',
        start_chainage_m: 10000,
        end_chainage_m: 15000,
      }),
    });
    const projJson = (await projRes.json()) as { id: string };
    projectId = projJson.id;
  });

  afterEach(async () => {
    const rows = db.prepare('SELECT storage_key FROM documents').all() as Array<{ storage_key: string }>;
    for (const r of rows) {
      try {
        const p = resolveConfinedPath(config.uploadDir, r.storage_key);
        if (fs.existsSync(p)) fs.unlinkSync(p);
      } catch {
        // ignore cleanup errors
      }
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('ingests CSV, HTML-backed XLS, XLSM, DOCX, PPTX, legacy binary PPT/DOC, RTF, and TXT, runs validation pipeline, and serves sheet & text previews', async () => {
    // 1. CSV BOQ with arithmetic discrepancy (10 * 500 = 5000, stated 6200)
    const csvContent = [
      'Item No,Description,Unit,Quantity,Rate,Amount',
      '2.01,Granular Sub Base (GSB),cum,10,500,6200',
    ].join('\n');

    // 2. HTML-table backed .xls Abstract estimate
    const xlsHtml = `<html><body><table>
      <tr><th>Item No</th><th>Description</th><th>Unit</th><th>Qty</th><th>Rate</th><th>Amount</th></tr>
      <tr><td>2.01</td><td>Granular Sub Base</td><td>cum</td><td>12</td><td>500</td><td>6000</td></tr>
    </table></body></html>`;

    // 3. Macro-enabled .xlsm workbook
    const wbXlsm = new ExcelJS.Workbook();
    const wsXlsm = wbXlsm.addWorksheet('Recap');
    wsXlsm.addRow(['Component', 'Code', 'Amount']);
    wsXlsm.addRow(['Total Civil Cost', 'TOTAL', 6200]);
    const xlsmBuf = Buffer.from(await wbXlsm.xlsx.writeBuffer());

    // 4. .docx TCS Schedule with chainage TCS rows
    const docxBuf = buildMinimalZip([
      {
        name: 'word/document.xml',
        content:
          '<w:document><w:body>' +
          '<w:p><w:r><w:t>TYPICAL CROSS SECTION SCHEDULE - NH-66</w:t></w:r></w:p>' +
          '<w:p><w:r><w:t>10+000 12+500 2500 m TCS-1 Width 7.0 m</w:t></w:r></w:p>' +
          '<w:p><w:r><w:t>12+500 15+000 2500 m TCS-2 Width 10.0 m</w:t></w:r></w:p>' +
          '</w:body></w:document>',
      },
    ]);

    // 5. .rtf Schedule B with length mismatch (2650 m vs 2500 m)
    const rtfContent =
      '{\\rtf1\\ansi SCHEDULE - B : DEVELOPMENT OF HIGHWAY\\par ' +
      '10+000 12+500 2500 m TCS-1 Service Road Width 5.5 m\\par ' +
      '12+500 15+000 2650 m TCS-2\\par Total Length 5150 m\\par}';

    // 6. .pptx Presentation deck with alignment chainage text
    const pptxBuf = buildMinimalZip([
      { name: 'ppt/presentation.xml', content: '<p:presentation/>' },
      {
        name: 'ppt/slides/slide1.xml',
        content:
          '<p:sld><a:p><a:t>PATSC Presentation - NH-66</a:t></a:p>' +
          '<a:p><a:t>10+000 15+000 5000 m Design Speed 100 kmph</a:t></a:p></p:sld>',
      },
    ]);

    // 7. Legacy OLE2 binary .ppt & .doc + plain .txt
    const legacyPptBuf = buildOle2MockBuffer('NH-66 PATSC Briefing Slide 10+000 15+000');
    const legacyDocBuf = buildOle2MockBuffer('Schedule A Site Handover 10+000 to 15+000 Length 5000 m');
    const txtContent = 'DETAILED PROJECT REPORT MAIN REPORT\n10+000 15+000 5000 m\nDesign Speed 100 kmph\n';

    const fd = new FormData();
    fd.append('files', new Blob([csvContent], { type: 'text/csv' }), 'BOQ_Estimate.csv');
    fd.append('files', new Blob([xlsHtml], { type: 'application/vnd.ms-excel' }), 'Abstract_Estimate.xls');
    fd.append(
      'files',
      new Blob([new Uint8Array(xlsmBuf)], { type: 'application/vnd.ms-excel.sheet.macroEnabled.12' }),
      'Recap_Summary.xlsm'
    );
    fd.append(
      'files',
      new Blob([new Uint8Array(docxBuf)], {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
      'NH66_TCS_Schedule.docx'
    );
    fd.append('files', new Blob([rtfContent], { type: 'application/rtf' }), 'NH66_Schedule_B.rtf');
    fd.append(
      'files',
      new Blob([new Uint8Array(pptxBuf)], {
        type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      }),
      'PATSC_Deck.pptx'
    );
    fd.append('files', new Blob([new Uint8Array(legacyPptBuf)], { type: 'application/vnd.ms-powerpoint' }), 'Legacy_Deck.ppt');
    fd.append('files', new Blob([new Uint8Array(legacyDocBuf)], { type: 'application/msword' }), 'Schedule_A_Legacy.doc');
    fd.append('files', new Blob([txtContent], { type: 'text/plain' }), 'DPR_Main_Report.txt');

    const uploadRes = await fetch(`${baseUrl}/api/v1/projects/${projectId}/documents`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
      body: fd,
    });
    expect(uploadRes.status).toBe(201);
    const uploadJson = (await uploadRes.json()) as {
      success: boolean;
      results: Array<{ status: string; filename: string; document?: { id: string; document_type: string; parse_status: string } }>;
    };
    expect(uploadJson.success).toBe(true);
    expect(uploadJson.results).toHaveLength(9);
    expect(uploadJson.results.every((r) => r.status === 'uploaded')).toBe(true);

    const byName = new Map(uploadJson.results.map((r) => [r.filename, r.document!]));
    expect(byName.get('BOQ_Estimate.csv')?.document_type).toBe('workbook');
    expect(byName.get('Abstract_Estimate.xls')?.document_type).toBe('workbook');
    expect(byName.get('Recap_Summary.xlsm')?.document_type).toBe('workbook');
    expect(byName.get('NH66_TCS_Schedule.docx')?.document_type).toBe('tcs_schedule');
    expect(byName.get('NH66_Schedule_B.rtf')?.document_type).toBe('schedule_b');
    expect(byName.get('PATSC_Deck.pptx')?.document_type).toBe('presentation');
    expect(byName.get('Legacy_Deck.ppt')?.document_type).toBe('presentation');
    expect(byName.get('Legacy_Deck.ppt')?.parse_status).toBe('partial');

    // Run full 6-stage pipeline over all 9 multi-format documents
    const runRes = await fetch(`${baseUrl}/api/v1/projects/${projectId}/runs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ rule_pack: 'nh753b', rule_pack_version: '1.1.0' }),
    });
    expect(runRes.status).toBe(201);
    const runJson = (await runRes.json()) as {
      run: { summary: { counts: { documents: number; facts: number; findings: number } } };
    };
    expect(runJson.run.summary.counts.documents).toBe(9);
    expect(runJson.run.summary.counts.facts).toBeGreaterThanOrEqual(10);
    expect(runJson.run.summary.counts.findings).toBeGreaterThanOrEqual(2);

    // Check CSV ?preview=sheet and DOCX/PPTX ?preview=text endpoints
    const csvDocId = byName.get('BOQ_Estimate.csv')!.id;
    const sheetPreviewRes = await fetch(`${baseUrl}/api/v1/documents/${csvDocId}/source?preview=sheet`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    expect(sheetPreviewRes.status).toBe(200);
    const sheetJson = (await sheetPreviewRes.json()) as { rows: Array<{ cells: Array<{ value: string }> }> };
    expect(sheetJson.rows.length).toBeGreaterThanOrEqual(2);
    expect(sheetJson.rows[1].cells[1].value).toContain('Granular Sub Base');

    const docxDocId = byName.get('NH66_TCS_Schedule.docx')!.id;
    const docxPreviewRes = await fetch(`${baseUrl}/api/v1/documents/${docxDocId}/source?preview=text`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    expect(docxPreviewRes.status).toBe(200);
    const docxTextJson = (await docxPreviewRes.json()) as { lines: Array<{ page_number: number; text: string }> };
    expect(docxTextJson.lines.some((l) => l.text.includes('TCS-1'))).toBe(true);

    const pptxDocId = byName.get('PATSC_Deck.pptx')!.id;
    const pptxPreviewRes = await fetch(`${baseUrl}/api/v1/documents/${pptxDocId}/source?preview=text`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    expect(pptxPreviewRes.status).toBe(200);
    const pptxTextJson = (await pptxPreviewRes.json()) as { lines: Array<{ page_number: number; text: string }> };
    expect(pptxTextJson.lines.some((l) => l.text.includes('PATSC Presentation'))).toBe(true);
  });
});
