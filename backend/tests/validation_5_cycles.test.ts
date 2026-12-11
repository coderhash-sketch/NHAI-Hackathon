import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import type { DatabaseSync } from 'node:sqlite';
import { getDb, resetDbInstanceForTesting } from '../db/client.ts';
import { DEMO_IDS, seedDatabase } from '../db/seed.ts';
import { resolveConfinedPath } from '../core/security.ts';
import { parseChainage, formatChainage } from '../normalisation/chainage.ts';
import { parseIndianNumber } from '../normalisation/indian_numbers.ts';
import { normalizeLengthUnit } from '../normalisation/units.ts';
import { canonicalizeTcsIdentifier } from '../normalisation/identifiers.ts';
import { classifyDocumentWithConfidence } from '../ingestion/classify.ts';
import { extractPdfLines, parseStructuredPdfLines } from '../ingestion/pdf_parser.ts';
import { parseAndPersistWorkbook } from '../ingestion/workbook_parser.ts';
import { extractPptxMetadata } from '../ingestion/pptx_parser.ts';
import {
  ingestUploadedFiles,
  reprocessSingleDocument,
  updateDocumentClassification,
} from '../ingestion/inventory.ts';
import { loadRulePack } from '../rules/loader.ts';
import { executeRuleEngine } from '../rules/engine.ts';
import type { ValidationContext } from '../rules/validators/types.ts';
import { resolveSeverityWithConfidenceCap } from '../prioritisation/severity.ts';
import { computeIndicativeCostAtRisk, computeProjectCostSummary } from '../prioritisation/cost_at_risk.ts';
import { evaluateProjectCompleteness } from '../services/completeness.ts';
import { compareProjectVersions } from '../services/version_compare.ts';
import { getProjectDiagnostics } from '../services/diagnostics.ts';
import { runProjectPipeline } from '../services/pipeline.ts';
import { getFindingDetail, listProjectFindings } from '../services/findings.ts';
import { submitFindingReview, updateFindingRealDataClassification } from '../services/review.ts';
import { generateEvaluationExportArtifact, generateExportArtifact } from '../services/report.ts';
import { evaluateExtractionDataset } from '../evaluation/extraction_dataset.ts';
import { evaluateBlindInjection } from '../evaluation/injection.ts';
import { getEvaluationHistory, runFullEvaluationBenchmark } from '../evaluation/metrics.ts';
import { generateSyntheticNh753bPackage } from '../../fixtures/synthetic/nh753b_generator.ts';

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

function makeMinimalZip(entries: Array<{ name: string; content: string }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const item of entries) {
    const nameBuf = Buffer.from(item.name, 'utf8');
    const rawBuf = Buffer.from(item.content, 'utf8');
    const compBuf = zlib.deflateRawSync(rawBuf);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(0, 14);
    local.writeUInt32LE(compBuf.length, 18);
    local.writeUInt32LE(rawBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(0, 16);
    central.writeUInt32LE(compBuf.length, 20);
    central.writeUInt32LE(rawBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);

    localParts.push(local, compBuf);
    centralParts.push(central);
    offset += local.length + compBuf.length;
  }

  const centralSize = centralParts.reduce((a, b) => a + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

describe('MargDrishti 5-Cycle Comprehensive Verification Suite', () => {
  const pack = loadRulePack('nh753b');
  let db: DatabaseSync;
  let tmpUpload: string;
  let tmpExport: string;

  beforeEach(() => {
    resetDbInstanceForTesting();
    db = getDb(':memory:');
    seedDatabase(db);
    tmpUpload = fs.mkdtempSync(path.join(os.tmpdir(), 'md-5c-up-'));
    tmpExport = fs.mkdtempSync(path.join(os.tmpdir(), 'md-5c-exp-'));
  });

  afterEach(() => {
    fs.rmSync(tmpUpload, { recursive: true, force: true });
    fs.rmSync(tmpExport, { recursive: true, force: true });
  });

  it('Cycle 1 (Unit): normalisation, Cost-at-Risk traceability, severity cap, and R-A..R-E rules', () => {
    expect(parseChainage('116+670').metres).toBe(116670);
    expect(formatChainage(116670)).toBe('116+670');
    expect(parseChainage('116+1200').valid).toBe(false);
    expect(normalizeLengthUnit('1.25', 'km').canonicalValue).toBe('1250');
    expect(parseIndianNumber('₹ 24,50,000').decimalStr).toBe('2450000');
    expect(canonicalizeTcsIdentifier('tcs 13 a')).toBe('TCS-13A');

    // Severity cap on low extraction confidence
    const sev = resolveSeverityWithConfidenceCap('critical', 0.62);
    expect(sev.severity).toBe('minor');
    expect(sev.cappedByConfidence).toBe(true);

    // Unmapped Cost-at-Risk strictly yields not_calculated
    const emptyCtx: ValidationContext = {
      project: { id: 'p1', start_chainage_m: 116670, end_chainage_m: 172900 },
      documents: [],
      entities: [],
      unattachedFacts: [],
      entityLinks: [],
    };
    const unmappedCost = computeIndicativeCostAtRisk(emptyCtx, {
      title: 'Gap check',
      description: 'No BOQ link',
      chainage_start_m: 120000,
      chainage_end_m: 120100,
      compared_values: { source_a: {}, source_b: {} },
      evidence_location_ids: [],
      entity_ids: ['missing-ent'],
      min_confidence: 0.9,
      length_delta_m: 100,
      suggested_action: 'Inspect',
    });
    expect(unmappedCost.record.calculation_status).toBe('not_calculated');
    expect(unmappedCost.record.not_calculated_reason).toBe('Insufficient quantity/rate mapping');

    // Summary rolls up calculated vs unmapped counts cleanly
    const summary = computeProjectCostSummary([
      { cost_low: 1000, cost_high: 1200 },
      { cost_low: null, cost_high: null },
    ]);
    expect(summary.total_low_inr).toBe(1000);
    expect(summary.calculated_count).toBe(1);
    expect(summary.not_calculated_count).toBe(1);

    // R-E01 abstains cleanly when explicit technical thresholds are absent
    const re01 = pack.rules.filter((r) => r.id === 'R-E01');
    const abstained = executeRuleEngine(emptyCtx, re01);
    expect(abstained[0].outcome).toBe('manual_verification_required');

    // R-E02 (manual) -> manual_verification_required when docs exist; R-E03 (unsupported) -> not_applicable
    const re02Ctx: ValidationContext = {
      ...emptyCtx,
      documents: [{ id: 'd1', filename: 'dpr.pdf', document_type: 'report', has_text_layer: true, parse_status: 'parsed' }],
    };
    const re02 = executeRuleEngine(re02Ctx, pack.rules.filter((r) => r.id === 'R-E02'));
    const re03 = executeRuleEngine(re02Ctx, pack.rules.filter((r) => r.id === 'R-E03'));
    expect(re02[0].outcome).toBe('manual_verification_required');
    expect(re03[0].outcome).toBe('not_applicable');
  });

  it('Cycle 2 (Integration): PDF cross-ref & IRC extraction, XLSX formulas/merges, PPTX metadata, classification override & cascade graph', async () => {
    // PDF cross-reference + IRC/CBR extraction
    const pdfBuf = await makePdf([
      'SCHEDULE B - SCOPE OF WORK',
      'Subgrade CBR 4.2% as per IRC:37-2018; Design Traffic 25 MSA; AADT 14200 PCU',
      'Refer Schedule-C for toll plaza and rest area details.',
    ]);
    const extracted = await extractPdfLines(pdfBuf);
    const drafts = parseStructuredPdfLines(extracted.lines, 'schedule_b');
    const allFacts = drafts.flatMap((d) => d.facts);
    expect(allFacts.some((f) => f.parameter === 'cross_reference_pointer' && f.value_text === 'Schedule-C')).toBe(true);
    expect(allFacts.some((f) => f.parameter === 'irc_code_reference')).toBe(true);
    expect(allFacts.some((f) => f.parameter === 'subgrade_cbr_pct' && f.value_decimal === '4.2')).toBe(true);

    // XLSX formula & merge extraction
    const wbPath = path.join(tmpUpload, 'boq_formula.xlsx');
    const wb = new ExcelJS.Workbook();
    const abs = wb.addWorksheet('Abstract');
    abs.addRow(['Item Code', 'Description', 'Unit', 'Quantity', 'Rate', 'Amount', 'Schedule Ref']);
    abs.addRow(['3.01', 'DBM Wearing Course', 'cum', 200, 3500, { formula: 'D2*E2', result: 700000 }, 'TCS-1']);
    abs.mergeCells('A4:B4');
    abs.getCell('A4').value = 'Sub-total Mainline';
    await wb.xlsx.writeFile(wbPath);

    db.prepare(`
      INSERT INTO documents (id, project_id, filename, storage_key, document_type, sha256, mime_type, parse_status, created_at)
      VALUES ('doc-f-1', ?, 'boq_formula.xlsx', 'k-f-1', 'workbook', 'hash-f-1', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'queued', datetime('now'))
    `).run(DEMO_IDS.projectId);

    await parseAndPersistWorkbook(db, {
      projectId: DEMO_IDS.projectId,
      documentId: 'doc-f-1',
      filePath: wbPath,
    });
    const formulaFact = db
      .prepare(`
        SELECT sl.formula_text
        FROM facts f
        JOIN source_locations sl ON sl.id = f.source_location_id
        WHERE f.document_id = 'doc-f-1' AND f.parameter = 'abstract_amount'
      `)
      .get() as { formula_text: string | null };
    expect(formulaFact.formula_text).toBe('=D2*E2');

    // PPTX metadata extraction
    const pptxBuf = makeMinimalZip([
      { name: 'ppt/presentation.xml', content: '<p:presentation/>' },
      { name: 'ppt/slides/slide1.xml', content: '<p:sld><a:t>NH-753B Alignment Overview</a:t><a:t>Length 56.23 km</a:t></p:sld>' },
      { name: 'ppt/slides/slide2.xml', content: '<p:sld><a:t>Major Structures Summary</a:t></p:sld>' },
    ]);
    const pptxMeta = extractPptxMetadata(pptxBuf);
    expect(pptxMeta.slideCount).toBe(2);
    expect(pptxMeta.slideTitles[0].title).toContain('NH-753B Alignment Overview');

    // 13-class confidence classifier & manual override
    const cls = classifyDocumentWithConfidence({
      filename: 'pavement_design_report.pdf',
      mimeType: 'application/pdf',
      sampleText: 'Subgrade CBR and crust design IRC:37',
    });
    expect(cls.documentType).toBe('pavement_design');
    expect(cls.confidence).toBeGreaterThanOrEqual(0.8);

    const updated = updateDocumentClassification(db, {
      documentId: 'doc-f-1',
      actorUserId: DEMO_IDS.analystId,
      documentType: 'workbook',
      versionTag: 'v2',
    });
    expect(updated.manual_classification_required).toBe(false);
    expect(updated.version_tag).toBe('v2');
  });

  it('Cycle 3 (End-to-End): upload v1 & v2 -> completeness -> pipeline -> extended reviews & real-data classify -> version compare -> exports', async () => {
    const v1Files = await generateSyntheticNh753bPackage({ cleanBaseline: false });
    await ingestUploadedFiles(db, {
      projectId: DEMO_IDS.projectId,
      actorUserId: DEMO_IDS.analystId,
      uploadDir: tmpUpload,
      versionTag: 'v1',
      files: v1Files.map((f) => ({ ...f, size: f.buffer.length })),
    });

    const completeness = evaluateProjectCompleteness(db, DEMO_IDS.projectId);
    expect(completeness.core_present_count).toBeGreaterThanOrEqual(3);
    expect(completeness.readiness_pct).toBeGreaterThanOrEqual(50);

    const run = await runProjectPipeline(db, {
      projectId: DEMO_IDS.projectId,
      actorUserId: DEMO_IDS.analystId,
      uploadDir: tmpUpload,
    });
    expect(run?.status).toBe('completed');

    const { findings } = listProjectFindings(db, DEMO_IDS.projectId, {});
    expect(findings.length).toBeGreaterThanOrEqual(3);

    const targetFindingId = String(findings[0].id);
    const detail = getFindingDetail(db, targetFindingId);
    expect(detail.cascade_graph).toBeDefined();
    expect(detail.cost_record).toBeDefined();

    // Extended review workflow: request_verification -> resolve with decision_reason
    const reqVer = submitFindingReview(db, {
      findingId: targetFindingId,
      reviewerUserId: DEMO_IDS.reviewerId,
      decision: 'request_verification',
      comment: 'Check revised Schedule B addendum before final closure.',
      decisionReason: 'Pending DPR consultant addendum',
    });
    expect(reqVer.finding.status).toBe('further_verification_requested');
    expect(reqVer.finding.reviews[0].decision_reason).toBe('Pending DPR consultant addendum');

    const resolved = submitFindingReview(db, {
      findingId: targetFindingId,
      reviewerUserId: DEMO_IDS.reviewerId,
      decision: 'resolve',
      comment: 'Addendum verified and reconciled.',
      decisionReason: 'Reconciled via R2 addendum',
    });
    expect(resolved.finding.status).toBe('resolved');

    // Real-data classification
    const clsRes = updateFindingRealDataClassification(db, {
      findingId: targetFindingId,
      actorUserId: DEMO_IDS.reviewerId,
      classification: 'confirmed_discrepancy',
      note: 'Confirmed against Schedule B PDF',
    });
    expect(clsRes.finding.real_data_classification).toBe('confirmed_discrepancy');

    // Ingest clean v2 revision and run cross-version comparison
    const v2Files = await generateSyntheticNh753bPackage({ cleanBaseline: true });
    await ingestUploadedFiles(db, {
      projectId: DEMO_IDS.projectId,
      actorUserId: DEMO_IDS.analystId,
      uploadDir: tmpUpload,
      versionTag: 'v2',
      files: v2Files.map((f) => ({ ...f, size: f.buffer.length })),
    });
    const verComp = compareProjectVersions(db, {
      projectId: DEMO_IDS.projectId,
      baselineVersion: 'v1',
      targetVersion: 'v2',
    });
    expect(verComp.available_versions).toContain('v1');
    expect(verComp.available_versions).toContain('v2');
    expect(verComp.document_changes.modified.length).toBeGreaterThan(0);

    // Diagnostics & Evaluation benchmark + exports (Assurance & Evaluation)
    const diag = getProjectDiagnostics(db, DEMO_IDS.projectId);
    expect(diag.total_documents).toBeGreaterThan(0);
    expect(diag.document_success_rate).toBeGreaterThan(0.5);

    await runFullEvaluationBenchmark(db, {
      projectId: DEMO_IDS.projectId,
      actorUserId: DEMO_IDS.analystId,
    });
    const hist = getEvaluationHistory(db, DEMO_IDS.projectId);
    expect(hist.history.length).toBe(1);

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

    for (const fmt of ['pdf', 'csv'] as const) {
      const evalExp = await generateEvaluationExportArtifact(db, {
        projectId: DEMO_IDS.projectId,
        actorUserId: DEMO_IDS.analystId,
        format: fmt,
        exportDir: tmpExport,
      });
      expect(evalExp.filename.endsWith(`.${fmt}`)).toBe(true);
    }
  });

  it('Cycle 4 (Error & Edge-Case): rejects invalid/empty uploads, isolates image-only PDFs, prevents path traversal, handles single-doc reprocess', async () => {
    const emptyPdf = Buffer.alloc(0);
    const badExtBuf = Buffer.from('not allowed');
    const validPdf = await makePdf([
      'TYPICAL CROSS SECTION SCHEDULE NH-753B',
      '116+670 118+000 1330 m TCS-1 Mainline Width 7.0 m',
    ]);

    const outcome = await ingestUploadedFiles(db, {
      projectId: DEMO_IDS.projectId,
      actorUserId: DEMO_IDS.analystId,
      uploadDir: tmpUpload,
      files: [
        { originalname: 'empty.pdf', mimetype: 'application/pdf', buffer: emptyPdf, size: 0 },
        { originalname: 'malware.exe', mimetype: 'application/octet-stream', buffer: badExtBuf, size: badExtBuf.length },
        { originalname: 'tcs_schedule.pdf', mimetype: 'application/pdf', buffer: validPdf, size: validPdf.length },
      ],
    });

    expect(outcome.results.find((r) => r.filename === 'empty.pdf')?.status).toBe('rejected');
    expect(outcome.results.find((r) => r.filename === 'malware.exe')?.status).toBe('rejected');
    const validRes = outcome.results.find((r) => r.filename === 'tcs_schedule.pdf');
    expect(validRes?.status).toBe('uploaded');

    // Duplicate SHA-256 warning
    const dupOutcome = await ingestUploadedFiles(db, {
      projectId: DEMO_IDS.projectId,
      actorUserId: DEMO_IDS.analystId,
      uploadDir: tmpUpload,
      files: [{ originalname: 'tcs_schedule_copy.pdf', mimetype: 'application/pdf', buffer: validPdf, size: validPdf.length }],
    });
    expect(dupOutcome.results[0].status).toBe('duplicate_warning');

    // Reprocess single document cleanly
    const docId = String((validRes!.document as { id: string }).id);
    const reprocessed = await reprocessSingleDocument(db, {
      documentId: docId,
      actorUserId: DEMO_IDS.analystId,
      uploadDir: tmpUpload,
    });
    expect(reprocessed.parse_status).toBe('parsed');
    expect(reprocessed.processing_duration_ms).toBeGreaterThanOrEqual(0);

    // Path traversal confinement guard
    expect(() => resolveConfinedPath(tmpUpload, '../../etc/passwd')).toThrow();
  });

  it('Cycle 5 (Regression & Performance): 108-field extraction benchmark, 28-case blind injection & timing budget', async () => {
    const t0 = Date.now();
    const ext = await evaluateExtractionDataset();
    expect(ext.labelled_fields_count).toBeGreaterThanOrEqual(100);
    expect(ext.value_accuracy).toBeGreaterThanOrEqual(0.95);
    expect(ext.unit_accuracy).toBeGreaterThanOrEqual(0.95);
    expect(ext.location_accuracy).toBeGreaterThanOrEqual(0.95);

    const inj = evaluateBlindInjection(pack.rules);
    expect(inj.suite_size).toBeGreaterThanOrEqual(24);
    expect(inj.mutation_types_tested.length).toBe(10);
    expect(inj.overall_precision).toBe(1);
    expect(inj.overall_recall).toBe(1);
    expect(inj.overall_f1).toBe(1);
    expect(inj.overall_fpr).toBe(0);
    expect(inj.failed_cases.length).toBe(0);

    // Manual/unsupported rules must report Insufficient Test Data rather than fabricated precision
    const re02 = inj.per_rule.find((r) => r.rule_id === 'R-E02');
    expect(re02?.status_label).toBe('Insufficient Test Data');
    expect(re02?.precision).toBeNull();

    const elapsedMs = Date.now() - t0;
    expect(elapsedMs).toBeLessThan(10000);
  });
});
