import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { INFRASTRUCTURE_WORLDS } from '../components/3d/worlds/worldTypes';
import { buildRoadRibbonGeometry } from '../components/3d/worlds/roadGeometry';
import {
  advanceLaneTraffic,
  buildVehicleFleet,
  type LanePathSpec,
} from '../components/3d/TrafficSystem';
import { LIGHTING_PRESET_CONFIGS } from '../components/3d/SceneLighting';
import { INFRASTRUCTURE_MEDIA_MANIFEST } from './mediaManifest';
import {
  buildChainageFindingsSeries,
  buildCostAtRiskSeries,
  buildDocumentProcessingSeries,
  buildEntityFindingsSeries,
  buildFindingsByRule,
  buildFindingsStatusSeries,
  buildSeverityDistribution,
  buildValidationPipelineSeries,
} from './analyticsData';
import type { DocumentItem, FindingItem, ProjectEntityItem, ProjectSummary } from './types';
import {
  DEFAULT_DPR_DRIVE_FOLDER_ID,
  DEFAULT_DPR_DRIVE_FOLDER_URL,
  extractDriveFolderId,
  listAccessibleDriveFolders,
  listDriveFolderRecursive,
} from './googleDrive';

describe('Phase 3 Verification — 3D Worlds, Traffic & Lighting', () => {
  it('exposes all 6 distinct infrastructure worlds with backed local imagery and 4 view presets', () => {
    expect(INFRASTRUCTURE_WORLDS).toHaveLength(6);
    const ids = new Set(INFRASTRUCTURE_WORLDS.map((w) => w.id));
    expect(ids.size).toBe(6);

    for (const world of INFRASTRUCTURE_WORLDS) {
      expect(world.views.overview.position).toHaveLength(3);
      expect(world.views.top.position).toHaveLength(3);
      expect(world.views.ground.position).toHaveLength(3);
      expect(world.views.aerial.position).toHaveLength(3);
      expect(LIGHTING_PRESET_CONFIGS[world.defaultLighting]).toBeDefined();

      const diskPath = path.resolve(process.cwd(), world.imageSrc.replace(/^\//, ''));
      expect(fs.existsSync(diskPath)).toBe(true);
    }
  });

  it('verifies all bundled media manifest images exist on disk', () => {
    for (const item of INFRASTRUCTURE_MEDIA_MANIFEST) {
      if (item.src) {
        const diskPath = path.resolve(process.cwd(), item.src.replace(/^\//, ''));
        expect(fs.existsSync(diskPath)).toBe(true);
      }
    }
  });

  it('builds finite flat road ribbon geometries without NaNs', () => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-40, 0, -40),
      new THREE.Vector3(0, 6, 0),
      new THREE.Vector3(40, 2, 40),
    ]);
    const geo = buildRoadRibbonGeometry(curve, 10, 0.5, 40, false);
    const pos = geo.getAttribute('position');
    const norm = geo.getAttribute('normal');
    expect(pos.count).toBeGreaterThan(100);
    for (let i = 0; i < pos.count; i++) {
      expect(Number.isFinite(pos.getX(i))).toBe(true);
      expect(Number.isFinite(pos.getY(i))).toBe(true);
      expect(Number.isFinite(pos.getZ(i))).toBe(true);
      expect(Number.isFinite(norm.getY(i))).toBe(true);
    }
    geo.dispose();
  });

  it('maintains collision-avoidance spacing in TrafficSystem across curved lanes', () => {
    const laneSpec: LanePathSpec = {
      id: 'test-loop',
      points: [
        [0, 0, -50],
        [40, 0, 0],
        [0, 0, 50],
        [-40, 0, 0],
      ],
      closed: true,
      lateralOffset: 2.5,
      speedRange: [10, 18],
      allowedKinds: ['sedan', 'truck', 'sports'],
    };
    const curve = new THREE.CatmullRomCurve3(
      laneSpec.points.map((p) => new THREE.Vector3(...p)),
      true
    );
    const runtime = {
      curve,
      lengthMeters: curve.getLength(),
      closed: true,
      lateralOffset: 2.5,
    };

    const lowFleet = buildVehicleFleet([laneSpec], [runtime], 'low');
    const highFleet = buildVehicleFleet([laneSpec], [runtime], 'high');
    expect(highFleet.length).toBeGreaterThan(lowFleet.length);

    // Force tailgating and confirm headway limiter slows follower down
    highFleet[0].t = 0.25;
    highFleet[0].baseSpeedMps = 8;
    highFleet[0].currentSpeedMps = 8;
    highFleet[1].t = 0.242; // right behind vehicle 0 (~2.2m apart)
    highFleet[1].baseSpeedMps = 22;
    highFleet[1].currentSpeedMps = 22;

    advanceLaneTraffic(highFleet, [runtime], 0.05, 1, 3.2);
    expect(highFleet[1].currentSpeedMps).toBeLessThan(8.1);
  });
});

describe('Phase 3 Verification — 8 Backend-Driven Analytics Aggregations', () => {
  const sampleProject: ProjectSummary = {
    id: 'p1',
    name: 'NH-753B Test',
    project_code: 'NH-753B',
    highway_name: 'NH-753B',
    start_chainage_m: 116670,
    end_chainage_m: 172900,
    status: 'active',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    latest_run: {
      id: 'run1',
      status: 'completed',
      rule_pack_version: '1.0',
      rule_pack_hash: 'abc',
      started_at: '2026-01-01T00:00:00Z',
      completed_at: '2026-01-01T00:01:00Z',
      summary: {
        counts: {
          rule_outcomes: {
            consistent: 4,
            potential_discrepancy: 3,
            insufficient_evidence: 1,
            manual_verification_required: 2,
          },
        },
      },
      error_summary: null,
    },
    counts: {
      documents: 3,
      facts: 24,
      potential_discrepancies: 3,
      needs_human: 3,
    },
  };

  const sampleFindings: FindingItem[] = [
    {
      id: 'f1',
      project_id: 'p1',
      run_id: 'run1',
      rule_id: 'R-CH-01',
      rule_version: 1,
      title: 'Chainage Span Mismatch',
      description: 'Desc 1',
      outcome: 'potential_discrepancy',
      severity: 'critical',
      chainage_start_m: 120000,
      chainage_end_m: 122000,
      compared_values: {},
      evidence_locations: [],
      cost_at_risk: { low: 500000, high: 900000, method: 'boq' },
      cascade: [
        {
          id: 'e1',
          kind: 'bridge',
          identifier: 'MJB-1',
          display_start_chainage: '120+000',
          display_end_chainage: null,
          document_filename: 'doc1.pdf',
          document_type: 'dpr_report',
        },
      ],
      suggested_action: 'Verify',
      status: 'pending_review',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
    {
      id: 'f2',
      project_id: 'p1',
      run_id: 'run1',
      rule_id: 'R-BOQ-02',
      rule_version: 1,
      title: 'Culvert Count Variance',
      description: 'Desc 2',
      outcome: 'potential_discrepancy',
      severity: 'major',
      chainage_start_m: 145000,
      chainage_end_m: 145500,
      compared_values: {},
      evidence_locations: [],
      cost_at_risk: null,
      cascade: [
        {
          id: 'e2',
          kind: 'culvert',
          identifier: 'BC-14',
          display_start_chainage: '145+000',
          display_end_chainage: null,
          document_filename: 'doc2.xlsx',
          document_type: 'boq_workbook',
        },
      ],
      suggested_action: 'Reconcile',
      status: 'accepted',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
    {
      id: 'f3',
      project_id: 'p1',
      run_id: 'run1',
      rule_id: 'R-CH-01',
      rule_version: 1,
      title: 'Minor Label Variance',
      description: 'Desc 3',
      outcome: 'potential_discrepancy',
      severity: 'minor',
      chainage_start_m: 165000,
      chainage_end_m: null,
      compared_values: {},
      evidence_locations: [],
      cost_at_risk: { low: 100000, high: 200000, method: 'boq' },
      suggested_action: 'Inspect',
      status: 'needs_correction',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
  ];

  const sampleDocs: DocumentItem[] = [
    {
      id: 'd1',
      project_id: 'p1',
      filename: 'dpr.pdf',
      document_type: 'dpr_report',
      version_tag: 'v1',
      sha256: 'abc',
      sha256_suffix: 'abc',
      mime_type: 'application/pdf',
      file_size_bytes: 120000,
      page_count: 10,
      sheet_count: null,
      has_text_layer: true,
      classification_confidence: 0.95,
      manual_classification_required: false,
      parse_status: 'parsed',
      processing_duration_ms: 42,
      error_details: null,
      created_at: '2026-01-01T00:00:00Z',
    },
    {
      id: 'd2',
      project_id: 'p1',
      filename: 'scan.pdf',
      document_type: 'unknown',
      version_tag: null,
      sha256: 'def',
      sha256_suffix: 'def',
      mime_type: 'application/pdf',
      file_size_bytes: 85000,
      page_count: 4,
      sheet_count: null,
      has_text_layer: false,
      classification_confidence: 0.35,
      manual_classification_required: true,
      parse_status: 'partial',
      processing_duration_ms: 18,
      error_details: 'No text layer detected',
      created_at: '2026-01-01T00:00:00Z',
    },
  ];

  const sampleEntities: ProjectEntityItem[] = [
    {
      id: 'e1',
      kind: 'bridge',
      identifier: 'MJB-1',
      chainage_start_m: 120000,
      chainage_end_m: 122000,
      display_start_chainage: '120+000',
      display_end_chainage: '122+000',
      resolution_status: 'resolved',
      match_confidence: 0.95,
      document_filename: 'dpr.pdf',
      document_type: 'dpr_report',
    },
  ];

  it('computes accurate metrics for all 8 analytics charts without fabricating unmapped data', () => {
    const sev = buildSeverityDistribution(sampleFindings);
    expect(sev.find((s) => s.key === 'critical')?.value).toBe(1);
    expect(sev.find((s) => s.key === 'major')?.value).toBe(1);
    expect(sev.find((s) => s.key === 'minor')?.value).toBe(1);
    expect(sev.find((s) => s.key === 'advisory')?.value).toBe(0);

    const rules = buildFindingsByRule(sampleFindings);
    expect(rules[0]).toMatchObject({ ruleId: 'R-CH-01', count: 2 });

    const chainage = buildChainageFindingsSeries(sampleFindings, 116670, 172900, 10);
    expect(chainage).toHaveLength(10);
    expect(chainage.reduce((s, b) => s + b.total, 0)).toBe(3);

    const entities = buildEntityFindingsSeries(sampleFindings, sampleEntities);
    expect(entities.find((e) => e.kind === 'bridge')?.findingLinks).toBe(1);
    expect(entities.find((e) => e.kind === 'culvert')?.findingLinks).toBe(1);

    const cost = buildCostAtRiskSeries(sampleFindings);
    expect(cost.mappedCount).toBe(2);
    expect(cost.unmappedCount).toBe(1);
    expect(cost.totalLow).toBe(600000);
    expect(cost.totalHigh).toBe(1100000);

    const pipeline = buildValidationPipelineSeries(sampleProject, sampleDocs, sampleFindings);
    expect(pipeline.find((p) => p.stage === 'Discrepancies')?.count).toBe(3);
    expect(pipeline.find((p) => p.stage === 'Consistent')?.count).toBe(4);

    const docs = buildDocumentProcessingSeries(sampleDocs);
    expect(docs.find((d) => d.stage === 'Uploaded')?.count).toBe(2);
    expect(docs.find((d) => d.stage === 'Needs Attention')?.count).toBe(1);

    const statuses = buildFindingsStatusSeries(sampleFindings);
    expect(statuses.find((s) => s.key === 'pending_review')?.value).toBe(1);
    expect(statuses.find((s) => s.key === 'accepted')?.value).toBe(1);
    expect(statuses.find((s) => s.key === 'under_review')?.value).toBe(1);
  });
});

describe('Google Drive DPR Dataset Discovery', () => {
  it('extracts folder IDs cleanly from shared Drive URLs and raw IDs', () => {
    expect(extractDriveFolderId(DEFAULT_DPR_DRIVE_FOLDER_URL)).toBe(DEFAULT_DPR_DRIVE_FOLDER_ID);
    expect(
      extractDriveFolderId('https://drive.google.com/drive/u/1/folders/1AbCDefGhIjKlMnOpQrStUvWxYz?usp=sharing')
    ).toBe('1AbCDefGhIjKlMnOpQrStUvWxYz');
    expect(extractDriveFolderId('1zXd0nnfboLNdb2g6JhrJgfYNMSkzqnF')).toBe('1zXd0nnfboLNdb2g6JhrJgfYNMSkzqnF');
    expect(extractDriveFolderId('')).toBeNull();
  });

  it('recursively discovers supported PDF/XLSX/PPTX and Google Sheets exports while flagging unsupported formats', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes(DEFAULT_DPR_DRIVE_FOLDER_ID)) {
        return new Response(
          JSON.stringify({
            files: [
              { id: 'sub1', name: 'Schedules', mimeType: 'application/vnd.google-apps.folder' },
              { id: 'f1', name: 'DPR_Main.pdf', mimeType: 'application/pdf', size: '102400' },
              { id: 'f2', name: 'Alignment.dwg', mimeType: 'application/acad', size: '4096' },
              { id: 'f4', name: 'Abstract.csv', mimeType: 'text/csv', size: '2048' },
              {
                id: 'f5',
                name: 'TCS_Schedule.docx',
                mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                size: '8192',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          files: [
            {
              id: 'f3',
              name: 'BOQ_Estimate',
              mimeType: 'application/vnd.google-apps.spreadsheet',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    try {
      const res = await listDriveFolderRecursive('test-token', DEFAULT_DPR_DRIVE_FOLDER_ID);
      expect(res.foldersScanned).toBe(2);
      expect(res.files).toHaveLength(5);
      expect(res.files.find((f) => f.id === 'f1')?.supported).toBe(true);
      expect(res.files.find((f) => f.id === 'f2')?.supported).toBe(false);
      expect(res.files.find((f) => f.id === 'f4')?.supported).toBe(true);
      expect(res.files.find((f) => f.id === 'f5')?.supported).toBe(true);
      const sheet = res.files.find((f) => f.id === 'f3');
      expect(sheet?.supported).toBe(true);
      expect(sheet?.targetFilename).toBe('BOQ_Estimate.xlsx');
      expect(sheet?.folderPath).toBe('/Schedules');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('lists accessible shared Drive folders for browser-side folder selection', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          files: [
            {
              id: 'folder-nh753b',
              name: 'NH-753B DPR Dataset',
              shared: true,
              owners: [{ emailAddress: 'nhai@example.org' }],
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    try {
      const folders = await listAccessibleDriveFolders('test-token', { mode: 'shared' });
      expect(folders).toHaveLength(1);
      expect(folders[0]).toMatchObject({
        id: 'folder-nh753b',
        name: 'NH-753B DPR Dataset',
        ownerLabel: 'nhai@example.org',
        shared: true,
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
