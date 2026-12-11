import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { loadRulePack } from '../rules/loader.ts';
import { executeRuleEngine } from '../rules/engine.ts';
import type { ValidationContext } from '../rules/validators/types.ts';
import { resolveSeverityWithConfidenceCap } from '../prioritisation/severity.ts';
import { computeIndicativeCostAtRisk } from '../prioritisation/cost_at_risk.ts';
import { evaluateBlindInjection } from '../evaluation/injection.ts';
import { getDb, resetDbInstanceForTesting } from '../db/client.ts';
import { DEMO_IDS, seedDatabase } from '../db/seed.ts';
import { generateSyntheticNh753bPackage } from '../../fixtures/synthetic/nh753b_generator.ts';
import { ingestUploadedFiles } from '../ingestion/inventory.ts';
import { runProjectPipeline } from '../services/pipeline.ts';
import { getFindingDetail, listProjectFindings } from '../services/findings.ts';
import { submitFindingReview } from '../services/review.ts';
import { generateExportArtifact } from '../services/report.ts';

function emptyCtx(): ValidationContext {
  return {
    project: { id: 'p1', start_chainage_m: 116670, end_chainage_m: 172900 },
    documents: [],
    entities: [],
    unattachedFacts: [],
    entityLinks: [],
  };
}

describe('Phase 5 & 6 — Deterministic rule engine (positive/negative/boundary/insufficient), severity cap, cost, cascade & pipeline', () => {
  const pack = loadRulePack('nh753b');
  let db: DatabaseSync;
  let tmpUpload: string;
  let tmpExport: string;

  beforeEach(() => {
    resetDbInstanceForTesting();
    db = getDb(':memory:');
    seedDatabase(db);
    tmpUpload = fs.mkdtempSync(path.join(os.tmpdir(), 'md-up-'));
    tmpExport = fs.mkdtempSync(path.join(os.tmpdir(), 'md-exp-'));
  });

  afterEach(() => {
    fs.rmSync(tmpUpload, { recursive: true, force: true });
    fs.rmSync(tmpExport, { recursive: true, force: true });
  });

  it('evaluates R-A01..R-A03 positive, negative, boundary, and insufficient-evidence cases', () => {
    // Insufficient evidence when no docs exist
    const ins = executeRuleEngine(emptyCtx(), pack.rules.filter((r) => r.id.startsWith('R-A')));
    expect(ins.every((o) => o.outcome === 'insufficient_evidence')).toBe(true);

    // Boundary (1m tolerance on R-A01 & R-A03, 0m on R-A02)
    const boundaryCtx = emptyCtx();
    boundaryCtx.documents.push({ id: 'd1', filename: 'tcs.pdf', document_type: 'tcs_schedule', has_text_layer: true, parse_status: 'parsed' });
    boundaryCtx.entities.push(
      {
        id: 'e1', kind: 'section', identifier: 'TCS-1', start_chainage_m: 116670, end_chainage_m: 150000,
        display_start_chainage: '116+670', display_end_chainage: '150+000', match_confidence: 0.95,
        resolution_status: 'resolved', document_id: 'd1', document_type: 'tcs_schedule', document_filename: 'tcs.pdf',
        facts: [{ id: 'f1', parameter: 'stated_length', raw_text: '33331', value_text: '33331', value_decimal: '33331', value_integer: 33331, unit: 'm', confidence: 0.95, source_location_id: 'l1', sheet_name: null, cell_address: null, page_number: 1, locator_text: 'p1', normalisation_metadata: {} }],
      },
      {
        id: 'e2', kind: 'section', identifier: 'TCS-2', start_chainage_m: 150000, end_chainage_m: 172900,
        display_start_chainage: '150+000', display_end_chainage: '172+900', match_confidence: 0.95,
        resolution_status: 'resolved', document_id: 'd1', document_type: 'tcs_schedule', document_filename: 'tcs.pdf',
        facts: [{ id: 'f2', parameter: 'stated_length', raw_text: '22900', value_text: '22900', value_decimal: '22900', value_integer: 22900, unit: 'm', confidence: 0.95, source_location_id: 'l2', sheet_name: null, cell_address: null, page_number: 1, locator_text: 'p1', normalisation_metadata: {} }],
      }
    );

    const bOut = executeRuleEngine(boundaryCtx, pack.rules.filter((r) => r.id.startsWith('R-A')));
    expect(bOut.find((r) => r.rule_id === 'R-A01')?.outcome).toBe('consistent');
    expect(bOut.find((r) => r.rule_id === 'R-A02')?.outcome).toBe('consistent');
    expect(bOut.find((r) => r.rule_id === 'R-A03')?.outcome).toBe('consistent');

    // Positive discrepancy: 2m difference on R-A01, gap on R-A02, span deficit on R-A03
    boundaryCtx.entities[0].facts[0].value_decimal = '33333';
    boundaryCtx.entities[1].start_chainage_m = 150010;
    const pOut = executeRuleEngine(boundaryCtx, pack.rules.filter((r) => r.id.startsWith('R-A')));
    expect(pOut.find((r) => r.rule_id === 'R-A01')?.outcome).toBe('potential_discrepancy');
    expect(pOut.find((r) => r.rule_id === 'R-A02')?.outcome).toBe('potential_discrepancy');
    expect(pOut.find((r) => r.rule_id === 'R-A03')?.outcome).toBe('potential_discrepancy');

    // Determinism check: running twice yields identical outputs
    const pOut2 = executeRuleEngine(boundaryCtx, pack.rules.filter((r) => r.id.startsWith('R-A')));
    expect(pOut).toEqual(pOut2);
  });

  it('abstains on R-B04 without supplied width specifications and flags discrepancies when supplied', () => {
    const ctx = emptyCtx();
    ctx.entities.push({
      id: 'e1', kind: 'service_road', identifier: 'TCS-8A', start_chainage_m: 126100, end_chainage_m: 127350,
      display_start_chainage: '126+100', display_end_chainage: '127+350', match_confidence: 0.95,
      resolution_status: 'resolved', document_id: 'd1', document_type: 'tcs_schedule', document_filename: 'tcs.pdf',
      facts: [{ id: 'w1', parameter: 'width', raw_text: '4.0 m', value_text: '4', value_decimal: '4', value_integer: null, unit: 'm', confidence: 0.95, source_location_id: 'l1', sheet_name: null, cell_address: null, page_number: 1, locator_text: 'p1', normalisation_metadata: {} }],
    });

    const rb04 = pack.rules.filter((r) => r.id === 'R-B04');
    // Without spec_width_min/max -> manual_verification_required
    expect(executeRuleEngine(ctx, rb04)[0].outcome).toBe('manual_verification_required');

    // With explicit spec 5.5 - 7.5 m -> potential_discrepancy
    ctx.unattachedFacts.push(
      { id: 's1', document_id: 'd2', document_type: 'report', parameter: 'spec_width_min', raw_text: '5.5', value_text: '5.5', value_decimal: '5.5', value_integer: null, unit: 'm', confidence: 0.96, source_location_id: 'ls1', normalisation_metadata: { section_type: 'service_road' } },
      { id: 's2', document_id: 'd2', document_type: 'report', parameter: 'spec_width_max', raw_text: '7.5', value_text: '7.5', value_decimal: '7.5', value_integer: null, unit: 'm', confidence: 0.96, source_location_id: 'ls1', normalisation_metadata: { section_type: 'service_road' } }
    );
    expect(executeRuleEngine(ctx, rb04)[0].outcome).toBe('potential_discrepancy');
  });

  it('caps severity on low confidence and omits cost-at-risk when BOQ mapping is absent', () => {
    const sev = resolveSeverityWithConfidenceCap('critical', 0.55);
    expect(sev.severity).toBe('minor');
    expect(sev.cappedByConfidence).toBe(true);

    const cost = computeIndicativeCostAtRisk(emptyCtx(), {
      title: 'Test',
      description: 'Test',
      chainage_start_m: 100,
      chainage_end_m: 200,
      compared_values: { source_a: {}, source_b: {} },
      evidence_location_ids: [],
      entity_ids: ['unmapped-entity'],
      min_confidence: 0.9,
      length_delta_m: 250,
      suggested_action: 'Verify',
    });
    expect(cost.cost_low).toBeNull();
    expect(cost.cost_high).toBeNull();
    expect(cost.cost_method).toBeNull();
  });

  it('runs blind injection harness with 100% precision and recall across expanded synthetic suite', () => {
    const metrics = evaluateBlindInjection(pack.rules);
    expect(metrics.suite_size).toBeGreaterThanOrEqual(24);
    expect(metrics.overall_precision).toBe(1);
    expect(metrics.overall_recall).toBe(1);
    expect(metrics.overall_f1).toBe(1);
    expect(metrics.overall_fpr).toBe(0);
    expect(metrics.precision_ci95).not.toBeNull();
  });

  it('executes full end-to-end synthetic NH-753B pipeline, human review, audit log, and PDF/CSV/JSON exports', async () => {
    const files = await generateSyntheticNh753bPackage({ cleanBaseline: false });
    await ingestUploadedFiles(db, {
      projectId: DEMO_IDS.projectId,
      actorUserId: DEMO_IDS.analystId,
      uploadDir: tmpUpload,
      files: files.map((f) => ({ ...f, size: f.buffer.length })),
    });

    const run = await runProjectPipeline(db, {
      projectId: DEMO_IDS.projectId,
      actorUserId: DEMO_IDS.analystId,
      uploadDir: tmpUpload,
    });
    expect(run?.status).toBe('completed');

    const { findings } = listProjectFindings(db, DEMO_IDS.projectId, {});
    expect(findings.length).toBeGreaterThanOrEqual(3);

    const slipFinding = findings.find((f) => f.rule_id === 'R-B02');
    expect(slipFinding).toBeDefined();
    expect(slipFinding!.evidence_locations.length).toBe(2);

    const detail = getFindingDetail(db, String(slipFinding!.id));
    expect(detail.reviews.length).toBe(0);

    // Reviewer accepts finding -> persists immutable Review + AuditEvent
    const revRes = submitFindingReview(db, {
      findingId: String(slipFinding!.id),
      reviewerUserId: DEMO_IDS.reviewerId,
      decision: 'accept',
      comment: 'Verified against synthetic TCS-13A schedule bounds.',
    });
    expect(revRes.finding.status).toBe('accepted');
    expect(revRes.finding.reviews.length).toBe(1);

    // Export PDF, CSV, JSON
    for (const fmt of ['pdf', 'csv', 'json'] as const) {
      const exp = await generateExportArtifact(db, {
        projectId: DEMO_IDS.projectId,
        actorUserId: DEMO_IDS.reviewerId,
        format: fmt,
        includeNeedsHuman: true,
        exportDir: tmpExport,
      });
      expect(exp.filename.endsWith(`.${fmt}`)).toBe(true);
    }
  });
});
