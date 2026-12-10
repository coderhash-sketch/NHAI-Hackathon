import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { AppError } from '../core/errors.ts';
import { nowIso, withTransaction } from '../db/client.ts';
import { appendAuditEvent } from './audit.ts';
import { getFindingDetail } from './findings.ts';

export type ReviewDecision = 'accept' | 'reject' | 'edit' | 'comment';

export function submitFindingReview(
  db: DatabaseSync,
  params: {
    findingId: string;
    reviewerUserId: string;
    decision: ReviewDecision;
    comment: string;
    editedFields?: Record<string, unknown> | null;
  }
) {
  const finding = db
    .prepare('SELECT id, project_id, status, severity FROM findings WHERE id = ?')
    .get(params.findingId) as
    | { id: string; project_id: string; status: string; severity: string }
    | undefined;

  if (!finding) {
    throw new AppError(404, 'FINDING_NOT_FOUND', 'Finding not found.');
  }

  if (!['accept', 'reject', 'edit', 'comment'].includes(params.decision)) {
    throw new AppError(422, 'INVALID_DECISION', 'Decision must be accept, reject, edit, or comment.');
  }

  if (!params.comment || !params.comment.trim()) {
    throw new AppError(422, 'COMMENT_REQUIRED', 'A reviewer comment is required for auditability.');
  }

  let nextStatus = finding.status;
  if (params.decision === 'accept') nextStatus = 'accepted';
  else if (params.decision === 'reject') nextStatus = 'rejected';
  else if (params.decision === 'edit') nextStatus = 'needs_correction';
  else if (params.decision === 'comment' && finding.status === 'pending_review') {
    nextStatus = 'commented';
  }

  const nextSeverity =
    params.decision === 'edit' &&
    params.editedFields?.severity &&
    ['critical', 'major', 'minor', 'advisory'].includes(String(params.editedFields.severity))
      ? String(params.editedFields.severity)
      : finding.severity;

  const reviewId = randomUUID();
  const ts = nowIso();

  withTransaction(db, () => {
    db.prepare(`
      INSERT INTO reviews (id, finding_id, reviewer_user_id, decision, comment, edited_fields_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      reviewId,
      params.findingId,
      params.reviewerUserId,
      params.decision,
      params.comment.trim(),
      params.editedFields ? JSON.stringify(params.editedFields) : null,
      ts
    );

    db.prepare(`
      UPDATE findings SET status = ?, severity = ?, updated_at = ? WHERE id = ?
    `).run(nextStatus, nextSeverity, ts, params.findingId);

    appendAuditEvent(db, {
      projectId: finding.project_id,
      actorUserId: params.reviewerUserId,
      eventType: `finding.${params.decision}`,
      objectType: 'finding',
      objectId: params.findingId,
      payload: {
        review_id: reviewId,
        previous_status: finding.status,
        new_status: nextStatus,
        comment: params.comment.trim(),
        edited_fields: params.editedFields ?? null,
      },
    });
  });

  return {
    review_id: reviewId,
    finding: getFindingDetail(db, params.findingId),
  };
}

export function verifyNeedsHumanRuleResult(
  db: DatabaseSync,
  params: {
    resultId: string;
    reviewerUserId: string;
    note: string;
    verifiedStatus: 'manually_verified' | 'flagged_for_follow_up';
  }
) {
  const row = db
    .prepare(`
      SELECT rr.*, pr.project_id
      FROM rule_results rr
      JOIN processing_runs pr ON pr.id = rr.run_id
      WHERE rr.id = ?
    `)
    .get(params.resultId) as
    | { id: string; project_id: string; rule_id: string; outcome: string; details_json: string }
    | undefined;

  if (!row) {
    throw new AppError(404, 'RULE_RESULT_NOT_FOUND', 'Rule result not found.');
  }

  if (!params.note?.trim()) {
    throw new AppError(422, 'NOTE_REQUIRED', 'A manual verification note is required.');
  }

  const details = JSON.parse(row.details_json || '{}') as Record<string, unknown>;
  const existingNotes = Array.isArray(details.manual_notes) ? details.manual_notes : [];
  existingNotes.push({
    reviewer_user_id: params.reviewerUserId,
    verified_status: params.verifiedStatus,
    note: params.note.trim(),
    timestamp: nowIso(),
  });
  details.manual_notes = existingNotes;
  details.manual_verification_status = params.verifiedStatus;

  withTransaction(db, () => {
    db.prepare('UPDATE rule_results SET details_json = ? WHERE id = ?').run(
      JSON.stringify(details),
      params.resultId
    );

    appendAuditEvent(db, {
      projectId: row.project_id,
      actorUserId: params.reviewerUserId,
      eventType: 'needs_human.verified',
      objectType: 'rule_result',
      objectId: params.resultId,
      payload: {
        rule_id: row.rule_id,
        verified_status: params.verifiedStatus,
        note: params.note.trim(),
      },
    });
  });

  return { id: row.id, details };
}

export function resolveAmbiguousEntityLink(
  db: DatabaseSync,
  params: {
    linkId: string;
    reviewerUserId: string;
    action: 'confirm' | 'reject';
    note: string;
  }
) {
  const link = db
    .prepare('SELECT * FROM entity_links WHERE id = ?')
    .get(params.linkId) as
    | { id: string; project_id: string; source_entity_id: string; target_entity_id: string; rationale: string }
    | undefined;

  if (!link) {
    throw new AppError(404, 'ENTITY_LINK_NOT_FOUND', 'Entity link not found.');
  }

  const rationale = JSON.parse(link.rationale || '{}') as Record<string, unknown>;
  const ts = nowIso();

  withTransaction(db, () => {
    if (params.action === 'confirm') {
      rationale.status = 'human_confirmed';
      rationale.resolved_by = params.reviewerUserId;
      rationale.note = params.note.trim();
      db.prepare('UPDATE entity_links SET rationale = ? WHERE id = ?').run(
        JSON.stringify(rationale),
        link.id
      );
      db.prepare(`UPDATE project_entities SET resolution_status = 'resolved' WHERE id = ?`).run(
        link.source_entity_id
      );
    } else {
      rationale.status = 'human_rejected';
      rationale.resolved_by = params.reviewerUserId;
      rationale.note = params.note.trim();
      db.prepare('UPDATE entity_links SET rationale = ? WHERE id = ?').run(
        JSON.stringify(rationale),
        link.id
      );
    }

    appendAuditEvent(db, {
      projectId: link.project_id,
      actorUserId: params.reviewerUserId,
      eventType: `entity_link.${params.action}`,
      objectType: 'entity_link',
      objectId: link.id,
      payload: {
        source_entity_id: link.source_entity_id,
        target_entity_id: link.target_entity_id,
        note: params.note.trim(),
      },
    });
  });

  return { id: link.id, rationale };
}
