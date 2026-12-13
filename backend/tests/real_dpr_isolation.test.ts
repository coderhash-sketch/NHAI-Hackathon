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
        doc.fontSize(10).text(line);
      }
    });

    doc.end();
  });
}

describe('Real Highway DPR Isolation, Inference & Report Assurance', () => {
  let db: DatabaseSync;
  let server: ReturnType<express.Express['listen']>;
  let baseUrl: string;
  let authToken: string;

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
      body: JSON.stringify({ role: 'admin' }),
    });
    expect(authRes.status).toBe(200);
    const authJson = (await authRes.json()) as { access_token: string };
    authToken = authJson.access_token;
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

  it('isolates an uploaded single-volume DPR PDF, infers corridor metadata, and detects genuine report discrepancies', async () => {
    const createRes = await fetch(`${baseUrl}/api/v1/projects`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        name: 'Uploaded DPR Review',
        project_code: 'DPR-AUTO',
      }),
    });
    expect(createRes.status).toBe(201);
    const createdProj = (await createRes.json()) as { id: string };

    const pdfBuf = await buildMultiPagePdfBuffer([
      {
        lines: [
          'DETAILED PROJECT REPORT — MAIN REPORT (VOLUME I)',
          'Consultancy Services for Upgradation to 4-lane with Paved Shoulder configuration of NH-44 North Corridor',
          'Executive Summary',
          'Total length of the project highway section is 24.500 km.',
          'The existing road is proposed for widening & strengthening to 2-lane without paved shoulder.',
        ],
      },
      {
        lines: [
          'Salient Features',
          'Project Length: 24.800 km',
          'Typical Cross Section Schedule',
          'Sl. No. Start Chainage End Chainage Length (m) TCS Type',
          '1 0+000 10+000 9500 TCS-1',
          '2 10+500 24+500 14000 TCS-2',
        ],
      },
      {
        lines: [
          'Abstract of Cost Estimate',
          'Bill No. Description Amount (Rs. in Crore)',
          'Bill No. 1 Site Clearance & Earthwork 40.00',
          'Bill No. 2 Flexible Pavement Works 50.00',
          'Bill No. 3 Cross Drainage Structures 30.00',
          'Total Civil Cost 118.00',
        ],
      },
    ]);

    const form = new FormData();
    form.append('version_tag', 'v1');
    form.append('files', new Blob([new Uint8Array(pdfBuf)], { type: 'application/pdf' }), 'NH44_Main_Report.pdf');

    const uploadRes = await fetch(`${baseUrl}/api/v1/projects/${createdProj.id}/documents`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
      body: form,
    });
    expect(uploadRes.status).toBe(201);

    const runRes = await fetch(`${baseUrl}/api/v1/projects/${createdProj.id}/runs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ rule_pack: 'nh753b' }),
    });
    expect(runRes.status).toBe(201);

    const projDetailRes = await fetch(`${baseUrl}/api/v1/projects/${createdProj.id}`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const projDetail = (await projDetailRes.json()) as {
      project_code: string;
      highway_name: string | null;
      start_chainage_m: number | null;
      end_chainage_m: number | null;
    };
    expect(projDetail.project_code).toBe('NH-44');
    expect(projDetail.start_chainage_m).toBe(0);
    expect(projDetail.end_chainage_m).toBe(24500);
    expect(projDetail.highway_name || '').not.toContain('753B');

    const findingsRes = await fetch(`${baseUrl}/api/v1/projects/${createdProj.id}/findings`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    expect(findingsRes.status).toBe(200);
    const findingsJson = (await findingsRes.json()) as {
      findings: Array<{
        rule_id: string;
        title: string;
        evidence_location_ids: string[];
        cost_at_risk: { low: number; high: number } | null;
      }>;
    };

    const ruleIds = new Set(findingsJson.findings.map((f) => f.rule_id));
    expect(ruleIds.has('R-A01')).toBe(true); // 0+000..10+000 stated 9500 vs 10000
    expect(ruleIds.has('R-A02')).toBe(true); // 10+000..10+500 gap
    expect(ruleIds.has('R-C02')).toBe(true); // 40+50+30 = 120 vs 118
    expect(ruleIds.has('R-F01')).toBe(true); // 24.500 km vs 24.800 km
    expect(ruleIds.has('R-F02')).toBe(true); // 4-lane header vs 2-lane proposal

    for (const f of findingsJson.findings) {
      if (f.rule_id !== 'R-D01') {
        expect(f.evidence_location_ids.length).toBeGreaterThan(0);
      }
      expect(f.title).not.toContain('NH-753B');
    }

    const ruleResultsRes = await fetch(`${baseUrl}/api/v1/projects/${createdProj.id}/rule-results`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    expect(ruleResultsRes.status).toBe(200);
    const rrJson = (await ruleResultsRes.json()) as {
      run_id: string | null;
      rule_results: Array<{ rule_id: string; outcome: string }>;
    };
    expect(rrJson.run_id).toBeTruthy();
    expect(rrJson.rule_results.some((r) => r.rule_id === 'R-F01' && r.outcome === 'potential_discrepancy')).toBe(true);
    expect(rrJson.rule_results.some((r) => r.rule_id === 'R-F02' && r.outcome === 'potential_discrepancy')).toBe(true);
  });

  it('produces zero false-positive discrepancies for a clean consistent DPR Main Report', async () => {
    const createRes = await fetch(`${baseUrl}/api/v1/projects`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        name: 'Clean Corridor Review',
        project_code: 'DPR-AUTO',
      }),
    });
    const createdProj = (await createRes.json()) as { id: string };

    const cleanPdf = await buildMultiPagePdfBuffer([
      {
        lines: [
          'DETAILED PROJECT REPORT — MAIN REPORT',
          'Development of 4-lane with Paved Shoulder Highway Section NH-27',
          'Project Length: 12.000 km',
          'Typical Cross Section Schedule',
          'Sl. No. Start Chainage End Chainage Length (m) TCS Type',
          '1 0+000 5+000 5000 TCS-1',
          '2 5+000 12+000 7000 TCS-2',
        ],
      },
      {
        lines: [
          'Abstract of Cost Estimate',
          'Bill No. Description Amount (Rs. in Crore)',
          'Bill No. 1 Earthwork 40.00',
          'Bill No. 2 Pavement 60.00',
          'Total Civil Cost 100.00',
        ],
      },
    ]);

    const form = new FormData();
    form.append('version_tag', 'v1');
    form.append('files', new Blob([new Uint8Array(cleanPdf)], { type: 'application/pdf' }), 'NH27_Clean_Report.pdf');

    await fetch(`${baseUrl}/api/v1/projects/${createdProj.id}/documents`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
      body: form,
    });

    const runRes = await fetch(`${baseUrl}/api/v1/projects/${createdProj.id}/runs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ rule_pack: 'nh753b' }),
    });
    expect(runRes.status).toBe(201);

    const findingsRes = await fetch(`${baseUrl}/api/v1/projects/${createdProj.id}/findings`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const findingsJson = (await findingsRes.json()) as { findings: Array<{ rule_id: string }> };
    const ruleIds = new Set(findingsJson.findings.map((f) => f.rule_id));

    expect(ruleIds.has('R-A01')).toBe(false);
    expect(ruleIds.has('R-A02')).toBe(false);
    expect(ruleIds.has('R-A03')).toBe(false);
    expect(ruleIds.has('R-C02')).toBe(false);
    expect(ruleIds.has('R-F01')).toBe(false);
    expect(ruleIds.has('R-F02')).toBe(false);
  });

  it('clears synthetic NH-753B fixtures via POST /clear-synthetic while preserving uploaded real documents', async () => {
    const synthRes = await fetch(`${baseUrl}/api/v1/projects/${DEMO_IDS.projectId}/synthetic-demo`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
    });
    expect(synthRes.status).toBe(201);

    const realPdf = await buildMultiPagePdfBuffer([
      {
        lines: [
          'DETAILED PROJECT REPORT — MAIN REPORT',
          'NH-66 Corridor Augmentation Project',
          'Project Length: 10.000 km',
          'Typical Cross Section Schedule',
          '1 0+000 10+000 9800 TCS-1',
        ],
      },
    ]);

    const form = new FormData();
    form.append('version_tag', 'v1');
    form.append('files', new Blob([new Uint8Array(realPdf)], { type: 'application/pdf' }), 'NH66_Main_Report.pdf');
    const upRes = await fetch(`${baseUrl}/api/v1/projects/${DEMO_IDS.projectId}/documents`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
      body: form,
    });
    expect(upRes.status).toBe(201);

    const clearRes = await fetch(`${baseUrl}/api/v1/projects/${DEMO_IDS.projectId}/clear-synthetic`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    expect(clearRes.status).toBe(200);
    const clearJson = (await clearRes.json()) as {
      removed_documents: number;
      remaining_documents: number;
    };
    expect(clearJson.removed_documents).toBe(4);
    expect(clearJson.remaining_documents).toBe(1);

    const docsRes = await fetch(`${baseUrl}/api/v1/projects/${DEMO_IDS.projectId}/documents`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const docsJson = (await docsRes.json()) as { documents: Array<{ filename: string }> };
    expect(docsJson.documents.map((d) => d.filename)).toEqual(['NH66_Main_Report.pdf']);
  });
});
