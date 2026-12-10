import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import PDFDocument from 'pdfkit';
import { config } from '../core/config.ts';
import { AppError } from '../core/errors.ts';
import { resolveConfinedPath } from '../core/security.ts';
import { nowIso, withTransaction } from '../db/client.ts';
import { appendAuditEvent } from './audit.ts';
import { listNeedsHumanQueue, listProjectFindings, resolveActiveRunId } from './findings.ts';
import { getProjectDetail } from './projects.ts';
import { getRunDetail } from './pipeline.ts';

function csvEscape(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export async function generateExportArtifact(
  db: DatabaseSync,
  params: {
    projectId: string;
    actorUserId: string;
    runId?: string;
    format: 'pdf' | 'csv' | 'json';
    includeNeedsHuman: boolean;
    exportDir?: string;
  }
) {
  const runId = resolveActiveRunId(db, params.projectId, params.runId);
  if (!runId) {
    throw new AppError(409, 'NO_PROCESSING_RUN', 'Run the validation pipeline before exporting a report.');
  }

  const project = getProjectDetail(db, params.projectId);
  const run = getRunDetail(db, runId);
  const { findings } = listProjectFindings(db, params.projectId, { run_id: runId, sort: 'severity' });
  const needsHuman = params.includeNeedsHuman ? listNeedsHumanQueue(db, params.projectId, runId) : null;
  const latestEval = db
    .prepare('SELECT metrics_json, created_at FROM evaluation_runs WHERE project_id = ? ORDER BY created_at DESC LIMIT 1')
    .get(params.projectId) as { metrics_json: string; created_at: string } | undefined;

  const exportDir = params.exportDir || config.exportDir;
  fs.mkdirSync(exportDir, { recursive: true });

  const exportId = randomUUID();
  const storageKey = `${params.projectId}_${exportId}.${params.format}`;
  const targetPath = resolveConfinedPath(exportDir, storageKey);
  const filename = `${project.project_code}_assurance_report_${runId.slice(0, 8)}.${params.format}`;

  const severityCounts = { critical: 0, major: 0, minor: 0, advisory: 0 };
  const statusCounts = { pending_review: 0, accepted: 0, rejected: 0, needs_correction: 0, commented: 0 };
  for (const f of findings) {
    severityCounts[f.severity as keyof typeof severityCounts] =
      (severityCounts[f.severity as keyof typeof severityCounts] || 0) + 1;
    statusCounts[f.status as keyof typeof statusCounts] =
      (statusCounts[f.status as keyof typeof statusCounts] || 0) + 1;
  }

  if (params.format === 'json') {
    const payload = {
      generated_at: nowIso(),
      disclaimer:
        'Machine-generated potential discrepancies require reviewing officer verification. This report is decision support, not automated engineering certification.',
      project: {
        id: project.id,
        name: project.name,
        project_code: project.project_code,
        highway_name: project.highway_name,
        start_chainage_m: project.start_chainage_m,
        end_chainage_m: project.end_chainage_m,
      },
      processing_run: run,
      summary: {
        severity_counts: severityCounts,
        status_counts: statusCounts,
      },
      findings,
      needs_human: needsHuman,
      evaluation: latestEval ? JSON.parse(latestEval.metrics_json) : 'Not yet measured',
    };
    fs.writeFileSync(targetPath, JSON.stringify(payload, null, 2), 'utf8');
  } else if (params.format === 'csv') {
    const headers = [
      'finding_id',
      'rule_id',
      'severity',
      'review_status',
      'origin_label',
      'title',
      'chainage_start_m',
      'chainage_end_m',
      'cost_low_inr',
      'cost_high_inr',
      'evidence_locators',
      'suggested_action',
    ];
    const lines = [headers.join(',')];
    for (const f of findings) {
      const originLabel =
        f.status === 'pending_review'
          ? 'Machine-generated (Pending officer review)'
          : `Officer-reviewed (${String(f.status)})`;
      const locStr = f.evidence_locations
        .map((l) =>
          l.sheet_name
            ? `${l.document_filename}:${l.sheet_name}!${l.cell_address}`
            : `${l.document_filename}:p${l.page_number}`
        )
        .join(' | ');
      lines.push(
        [
          f.id,
          f.rule_id,
          f.severity,
          f.status,
          originLabel,
          f.title,
          f.chainage_start_m,
          f.chainage_end_m,
          f.cost_low,
          f.cost_high,
          locStr,
          f.suggested_action,
        ]
          .map(csvEscape)
          .join(',')
      );
    }
    fs.writeFileSync(targetPath, lines.join('\n'), 'utf8');
  } else {
    // PDF appraisal report via PDFKit
    await new Promise<void>((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 42 });
      const stream = fs.createWriteStream(targetPath);
      doc.pipe(stream);

      doc.fontSize(16).fillColor('#0F172A').text('MargDrishti — DPR Assurance Appraisal Report');
      doc.moveDown(0.3);
      doc
        .fontSize(10)
        .fillColor('#475569')
        .text(`Project: ${project.name} (${project.project_code}) | Run ID: ${runId}`);
      doc.text(
        `Rule Pack: v${run?.rule_pack_version ?? '1.0.0'} | Hash: ${String(run?.rule_pack_hash ?? '').slice(0, 16)}`
      );
      doc.text(`Generated: ${nowIso()}`);
      doc.moveDown(0.6);

      doc
        .fontSize(9)
        .fillColor('#92400E')
        .text(
          'IMPORTANT NOTICE: Machine-generated observations are "potential discrepancies" requiring human reviewing officer verification. Officer-verified statuses are explicitly distinguished below.'
        );
      doc.moveDown(0.8);

      doc.fontSize(12).fillColor('#0F172A').text('1. Summary Counts');
      doc
        .fontSize(10)
        .fillColor('#1E293B')
        .text(
          `By Severity — Critical: ${severityCounts.critical} | Major: ${severityCounts.major} | Minor: ${severityCounts.minor} | Advisory: ${severityCounts.advisory}`
        );
      doc.text(
        `By Officer Review Status — Pending Review: ${statusCounts.pending_review} | Accepted: ${statusCounts.accepted} | Rejected: ${statusCounts.rejected} | Needs Correction: ${statusCounts.needs_correction} | Commented: ${statusCounts.commented}`
      );
      doc.moveDown(0.8);

      doc.fontSize(12).fillColor('#0F172A').text('2. Potential Discrepancies & Review Decisions');
      doc.moveDown(0.4);

      if (findings.length === 0) {
        doc
          .fontSize(10)
          .fillColor('#334155')
          .text('No potential discrepancies were produced by the deterministic rule pack for this run.');
      } else {
        findings.forEach((f, idx) => {
          const isOfficerVerified = f.status !== 'pending_review';
          const badge = isOfficerVerified
            ? `OFFICER REVIEWED: ${String(f.status).toUpperCase()}`
            : 'MACHINE-GENERATED (PENDING OFFICER REVIEW)';

          doc
            .fontSize(10.5)
            .fillColor('#0F172A')
            .text(`${idx + 1}. [${f.rule_id}] [${String(f.severity).toUpperCase()}] ${f.title}`);
          doc.fontSize(8.5).fillColor('#0369A1').text(`   Status: ${badge}`);
          doc.fontSize(9).fillColor('#334155').text(`   ${f.description}`);
          if (f.cost_low !== null && f.cost_high !== null) {
            doc
              .fontSize(8.5)
              .fillColor('#334155')
              .text(`   Indicative Cost-at-Risk: INR ${f.cost_low} – ${f.cost_high} (${f.cost_method})`);
          } else {
            doc.fontSize(8.5).fillColor('#64748B').text('   Indicative Cost-at-Risk: Omitted (no mapped workbook rate)');
          }
          const locDesc = f.evidence_locations
            .map((l) =>
              l.sheet_name
                ? `${l.document_filename} (${l.sheet_name}!${l.cell_address})`
                : `${l.document_filename} (Page ${l.page_number})`
            )
            .join('; ');
          doc.fontSize(8.5).fillColor('#475569').text(`   Evidence: ${locDesc || 'See locator metadata'}`);
          doc.moveDown(0.5);
        });
      }

      if (needsHuman) {
        doc.moveDown(0.6);
        doc.fontSize(12).fillColor('#0F172A').text('3. Needs Human Attention Queue');
        doc
          .fontSize(9.5)
          .fillColor('#334155')
          .text(
            `Rule abstentions: ${needsHuman.rule_items.length} | Entity ambiguities/unresolved: ${needsHuman.entity_items.length}`
          );
      }

      doc.end();
      stream.on('finish', resolve);
      stream.on('error', reject);
    });
  }

  const ts = nowIso();
  withTransaction(db, () => {
    db.prepare(`
      INSERT INTO exports (id, project_id, run_id, created_by_user_id, format, include_needs_human, storage_key, filename, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      exportId,
      params.projectId,
      runId,
      params.actorUserId,
      params.format,
      params.includeNeedsHuman ? 1 : 0,
      storageKey,
      filename,
      ts
    );

    appendAuditEvent(db, {
      projectId: params.projectId,
      actorUserId: params.actorUserId,
      eventType: 'report.exported',
      objectType: 'export',
      objectId: exportId,
      payload: { format: params.format, run_id: runId, include_needs_human: params.includeNeedsHuman },
    });
  });

  return {
    export_id: exportId,
    filename,
    format: params.format,
    created_at: ts,
  };
}

export function getExportRecord(db: DatabaseSync, exportId: string) {
  const row = db.prepare('SELECT * FROM exports WHERE id = ?').get(exportId) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    throw new AppError(404, 'EXPORT_NOT_FOUND', 'Export artifact not found.');
  }
  return row;
}
