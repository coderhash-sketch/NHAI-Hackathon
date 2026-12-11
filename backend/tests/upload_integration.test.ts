import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import express from 'express';
import PDFDocument from 'pdfkit';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { config } from '../core/config.ts';
import { resolveConfinedPath } from '../core/security.ts';
import { getDb, resetDbInstanceForTesting } from '../db/client.ts';
import { DEMO_IDS, seedDatabase } from '../db/seed.ts';
import { mountApiApp } from '../api/mount.ts';

function buildMultiPagePdfBuffer(pages: Array<{ lines: string[] }>): Promise<Buffer> {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));

    pages.forEach((p, idx) => {
      if (idx > 0) doc.addPage();
      for (const line of p.lines) {
        doc.fontSize(11).text(line);
      }
    });

    doc.end();
  });
}

describe('HTTP Upload & Complete PDF Pipeline Integration', () => {
  let db: DatabaseSync;
  let server: ReturnType<express.Express['listen']>;
  let baseUrl: string;
  let authToken: string;
  let testProjectId: string;

  beforeEach(async () => {
    resetDbInstanceForTesting();
    db = getDb(':memory:');
    seedDatabase(db);

    const app = express();
    mountApiApp(app, db);
    // Simulate Vite / production SPA catch-all mounted after API routes
    app.get('*', (_req, res) => {
      res.status(200).type('text/html').send('<!doctype html><html lang="en"><body>SPA</body></html>');
    });

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    // Authenticate as demo analyst
    const authRes = await fetch(`${baseUrl}/api/v1/auth/demo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'analyst' }),
    });
    expect(authRes.status).toBe(200);
    const authJson = (await authRes.json()) as { access_token: string };
    authToken = authJson.access_token;

    // Create a clean isolated project for upload tests
    const projRes = await fetch(`${baseUrl}/api/v1/projects`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        name: 'NH-48 Upload Test Corridor',
        project_code: 'NH48-TEST',
        highway_name: 'NH-48 Test Section',
        start_chainage_m: 10000,
        end_chainage_m: 18000,
      }),
    });
    expect(projRes.status).toBe(201);
    const projJson = (await projRes.json()) as { id: string };
    testProjectId = projJson.id;
  });

  afterEach(async () => {
    // Clean up any files written to config.uploadDir during tests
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

  it('never falls through /api/v1 routes to SPA HTML and serves non-API routes normally', async () => {
    const apiMissing = await fetch(`${baseUrl}/api/v1/projects/${testProjectId}/unknown-route`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    expect(apiMissing.status).toBe(404);
    expect(apiMissing.headers.get('content-type')).toContain('application/json');
    const apiJson = (await apiMissing.json()) as { success: boolean; error: { code: string } };
    expect(apiJson.success).toBe(false);
    expect(apiJson.error.code).toBe('ENDPOINT_NOT_FOUND');

    const spaRoute = await fetch(`${baseUrl}/upload-inventory`);
    expect(spaRoute.status).toBe(200);
    expect(spaRoute.headers.get('content-type')).toContain('text/html');
  });

  it('uploads small & multi-page PDFs (including scanned cover pages), rejects invalid files with JSON errors, handles image-only PDFs, and runs full fact/source extraction', async () => {
    // 1. Small valid PDF (via multipart "files")
    const smallTcsPdf = await buildMultiPagePdfBuffer([
      {
        lines: [
          'TYPICAL CROSS SECTION SCHEDULE - NH-48 TEST',
          '10+000 12+500 2500 m TCS-1 Width 7.0 m',
          '12+500 15+000 2500 m TCS-2 Width 10.0 m',
        ],
      },
    ]);
    const fdSmall = new FormData();
    fdSmall.append('files', new Blob([new Uint8Array(smallTcsPdf)], { type: 'application/pdf' }), 'NH48_TCS_Schedule.pdf');

    const resSmall = await fetch(`${baseUrl}/api/v1/projects/${testProjectId}/documents`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
      body: fdSmall,
    });
    expect(resSmall.status).toBe(201);
    expect(resSmall.headers.get('content-type')).toContain('application/json');
    const jsonSmall = (await resSmall.json()) as {
      success: boolean;
      document_id: string;
      filename: string;
      status: string;
      message: string;
      results: Array<{ status: string; document?: { id: string; page_count: number; has_text_layer: boolean } }>;
    };
    expect(jsonSmall.success).toBe(true);
    expect(jsonSmall.status).toBe('uploaded');
    expect(jsonSmall.filename).toBe('NH48_TCS_Schedule.pdf');
    expect(jsonSmall.document_id).toBeTruthy();
    expect(jsonSmall.results[0].document?.has_text_layer).toBe(true);

    // 2. Larger multi-page PDF with 4 blank/scanned cover pages before Schedule B table on pages 5-6 (via "file" field)
    const largeSchedBPdf = await buildMultiPagePdfBuffer([
      { lines: [] },
      { lines: [] },
      { lines: [] },
      { lines: [] },
      {
        lines: [
          'SCHEDULE - B : DEVELOPMENT OF HIGHWAY',
          '10+000 12+500 2500 m TCS-1 Service Road Width 5.5 m',
        ],
      },
      {
        lines: [
          '12+500 15+000 2650 m TCS-2',
          'Total Length 5150 m',
        ],
      },
    ]);
    const fdLarge = new FormData();
    fdLarge.append('file', new Blob([new Uint8Array(largeSchedBPdf)], { type: 'application/pdf' }), 'NH48_Schedule_B.pdf');

    const resLarge = await fetch(`${baseUrl}/api/v1/projects/${testProjectId}/documents`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
      body: fdLarge,
    });
    expect(resLarge.status).toBe(201);
    const jsonLarge = (await resLarge.json()) as {
      success: boolean;
      document_id: string;
      results: Array<{ document?: { page_count: number; has_text_layer: boolean; document_type: string } }>;
    };
    expect(jsonLarge.success).toBe(true);
    expect(jsonLarge.results[0].document?.page_count).toBe(6);
    expect(jsonLarge.results[0].document?.has_text_layer).toBe(true);
    expect(jsonLarge.results[0].document?.document_type).toBe('schedule_b');

    // 3. Invalid non-document executable file returns structured JSON error (415)
    const fdInvalid = new FormData();
    fdInvalid.append('files', new Blob(['MZ binary payload'], { type: 'application/x-msdownload' }), 'installer.exe');
    const resInvalid = await fetch(`${baseUrl}/api/v1/projects/${testProjectId}/documents`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
      body: fdInvalid,
    });
    expect(resInvalid.status).toBe(415);
    expect(resInvalid.headers.get('content-type')).toContain('application/json');
    const jsonInvalid = (await resInvalid.json()) as {
      success: boolean;
      error: { code: string; message: string };
    };
    expect(jsonInvalid.success).toBe(false);
    expect(jsonInvalid.error.code).toBe('UNSUPPORTED_FILE_TYPE');

    // 4. Unexpected multipart field name returns structured 400 JSON
    const fdWrongField = new FormData();
    fdWrongField.append('wrong_field', new Blob([new Uint8Array(smallTcsPdf)], { type: 'application/pdf' }), 'x.pdf');
    const resWrongField = await fetch(`${baseUrl}/api/v1/projects/${testProjectId}/documents`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
      body: fdWrongField,
    });
    expect(resWrongField.status).toBe(400);
    expect(resWrongField.headers.get('content-type')).toContain('application/json');
    const jsonWrongField = (await resWrongField.json()) as { success: boolean; error: { code: string } };
    expect(jsonWrongField.success).toBe(false);
    expect(jsonWrongField.error.code).toBe('UNEXPECTED_FILE_FIELD');

    // 5. Image-only / no-text-layer PDF uploads cleanly with partial status & warning
    const imageOnlyPdf = await buildMultiPagePdfBuffer([{ lines: [] }]);
    const fdImageOnly = new FormData();
    fdImageOnly.append('files', new Blob([new Uint8Array(imageOnlyPdf)], { type: 'application/pdf' }), 'Scanned_Drawing.pdf');
    const resImageOnly = await fetch(`${baseUrl}/api/v1/projects/${testProjectId}/documents`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
      body: fdImageOnly,
    });
    expect(resImageOnly.status).toBe(201);
    const jsonImageOnly = (await resImageOnly.json()) as {
      results: Array<{ document?: { has_text_layer: boolean; parse_status: string } }>;
      warnings: string[];
    };
    expect(jsonImageOnly.results[0].document?.has_text_layer).toBe(false);
    expect(jsonImageOnly.results[0].document?.parse_status).toBe('partial');
    expect(jsonImageOnly.warnings.some((w) => w.includes('lack an embedded text layer'))).toBe(true);

    // 6. Multiple PDFs in a single multipart request
    const pdfA = await buildMultiPagePdfBuffer([{ lines: ['DETAILED PROJECT REPORT VOLUME 1 15+000 16+000 1000 m'] }]);
    const pdfB = await buildMultiPagePdfBuffer([{ lines: ['SCHEDULE - A SITE 16+000 17+000 1000 m'] }]);
    const fdMulti = new FormData();
    fdMulti.append('files', new Blob([new Uint8Array(pdfA)], { type: 'application/pdf' }), 'DPR_Report_Vol1.pdf');
    fdMulti.append('files', new Blob([new Uint8Array(pdfB)], { type: 'application/pdf' }), 'Schedule_A.pdf');
    const resMulti = await fetch(`${baseUrl}/api/v1/projects/${testProjectId}/documents`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
      body: fdMulti,
    });
    expect(resMulti.status).toBe(201);
    const jsonMulti = (await resMulti.json()) as { results: Array<{ status: string }> };
    expect(jsonMulti.results).toHaveLength(2);
    expect(jsonMulti.results.every((r) => r.status === 'uploaded')).toBe(true);

    // 7. Verify document inventory & run full processing pipeline
    const invRes = await fetch(`${baseUrl}/api/v1/projects/${testProjectId}/documents`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    expect(invRes.status).toBe(200);
    const invJson = (await invRes.json()) as { documents: Array<{ id: string; filename: string }> };
    expect(invJson.documents).toHaveLength(5);

    const runRes = await fetch(`${baseUrl}/api/v1/projects/${testProjectId}/runs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ rule_pack: 'nh753b', rule_pack_version: '1.0.0' }),
    });
    expect(runRes.status).toBe(201);
    const runJson = (await runRes.json()) as {
      run_id: string;
      run: { summary: { counts: { facts: number; findings: number } } };
    };
    expect(runJson.run.summary.counts.facts).toBeGreaterThan(0);
    expect(runJson.run.summary.counts.findings).toBeGreaterThan(0);

    // Verify source page references and stored PDF source streaming
    const findingsRes = await fetch(`${baseUrl}/api/v1/projects/${testProjectId}/findings`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    expect(findingsRes.status).toBe(200);
    const findingsJson = (await findingsRes.json()) as {
      findings: Array<{ id: string; evidence_locations: Array<{ document_id: string; page_number: number | null }> }>;
    };
    expect(findingsJson.findings.length).toBeGreaterThan(0);
    const firstEv = findingsJson.findings[0].evidence_locations[0];
    expect(firstEv.page_number).toBeGreaterThanOrEqual(1);

    const sourceRes = await fetch(`${baseUrl}/api/v1/documents/${jsonSmall.document_id}/source`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    expect(sourceRes.status).toBe(200);
    expect(sourceRes.headers.get('content-type')).toContain('application/pdf');
    const sourceBytes = Buffer.from(await sourceRes.arrayBuffer());
    expect(sourceBytes.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });

  it('preserves synthetic NH-753B package upload and processing regression', async () => {
    const synthRes = await fetch(`${baseUrl}/api/v1/projects/${DEMO_IDS.projectId}/synthetic-demo`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    expect(synthRes.status).toBe(201);
    const synthJson = (await synthRes.json()) as {
      ingestion: { results: Array<{ status: string }> };
      run: { status: string; summary: { counts: { findings: number; facts: number } } };
    };
    expect(synthJson.ingestion.results.length).toBeGreaterThanOrEqual(4);
    expect(synthJson.run.summary.counts.facts).toBeGreaterThan(0);
    expect(synthJson.run.summary.counts.findings).toBeGreaterThan(0);
  });
});
