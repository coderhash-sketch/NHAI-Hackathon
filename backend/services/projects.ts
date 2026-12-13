import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { AppError } from '../core/errors.ts';
import { assertPermission } from '../core/permissions.ts';
import type { UserRole } from '../core/security.ts';
import { nowIso, withTransaction } from '../db/client.ts';
import type { AuthenticatedUser } from '../api/middleware/auth.ts';
import { appendAuditEvent } from './audit.ts';

export interface ProjectSummary {
  id: string;
  name: string;
  project_code: string;
  highway_name: string | null;
  start_chainage_m: number | null;
  end_chainage_m: number | null;
  status: string;
  created_at: string;
  updated_at: string;
  latest_run: Record<string, unknown> | null;
  counts: {
    documents: number;
    facts: number;
    potential_discrepancies: number;
    needs_human: number;
  };
}

export function listAccessibleProjects(db: DatabaseSync, user: AuthenticatedUser): ProjectSummary[] {
  const rows =
    user.role === 'admin'
      ? (db.prepare('SELECT * FROM projects ORDER BY created_at DESC').all() as Array<Record<string, unknown>>)
      : (db
          .prepare(`
            SELECT p.* FROM projects p
            JOIN project_members pm ON pm.project_id = p.id
            WHERE pm.user_id = ?
            ORDER BY p.created_at DESC
          `)
          .all(user.id) as Array<Record<string, unknown>>);

  return rows.map((p) => enrichProjectSummary(db, p));
}

export function getProjectDetail(db: DatabaseSync, projectId: string): ProjectSummary {
  const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found.');
  }
  return enrichProjectSummary(db, row);
}

function enrichProjectSummary(db: DatabaseSync, p: Record<string, unknown>): ProjectSummary {
  const projectId = String(p.id);
  const latestRun = db
    .prepare(`
      SELECT id, status, rule_pack_version, rule_pack_hash, started_at, completed_at, summary_json, error_summary
      FROM processing_runs
      WHERE project_id = ?
      ORDER BY started_at DESC
      LIMIT 1
    `)
    .get(projectId) as Record<string, unknown> | undefined;

  const docCount = (
    db.prepare('SELECT COUNT(*) AS cnt FROM documents WHERE project_id = ?').get(projectId) as { cnt: number }
  ).cnt;

  const factCount = (
    db.prepare('SELECT COUNT(*) AS cnt FROM facts WHERE project_id = ?').get(projectId) as { cnt: number }
  ).cnt;

  let discrepancyCount = 0;
  let needsHumanCount = 0;

  if (latestRun) {
    discrepancyCount = (
      db
        .prepare('SELECT COUNT(*) AS cnt FROM findings WHERE project_id = ? AND run_id = ?')
        .get(projectId, String(latestRun.id)) as { cnt: number }
    ).cnt;

    needsHumanCount = (
      db
        .prepare(`
          SELECT COUNT(*) AS cnt FROM rule_results
          WHERE run_id = ? AND outcome IN ('insufficient_evidence', 'manual_verification_required')
        `)
        .get(String(latestRun.id)) as { cnt: number }
    ).cnt;

    const ambiguousEntities = (
      db
        .prepare(`
          SELECT COUNT(*) AS cnt FROM project_entities
          WHERE project_id = ? AND resolution_status = 'ambiguous'
        `)
        .get(projectId) as { cnt: number }
    ).cnt;
    needsHumanCount += ambiguousEntities;
  }

  return {
    id: projectId,
    name: String(p.name),
    project_code: String(p.project_code),
    highway_name: p.highway_name ? String(p.highway_name) : null,
    start_chainage_m: typeof p.start_chainage_m === 'number' ? p.start_chainage_m : null,
    end_chainage_m: typeof p.end_chainage_m === 'number' ? p.end_chainage_m : null,
    status: String(p.status),
    created_at: String(p.created_at),
    updated_at: String(p.updated_at),
    latest_run: latestRun
      ? {
          id: latestRun.id,
          status: latestRun.status,
          rule_pack_version: latestRun.rule_pack_version,
          rule_pack_hash: latestRun.rule_pack_hash,
          started_at: latestRun.started_at,
          completed_at: latestRun.completed_at,
          summary: JSON.parse(String(latestRun.summary_json || '{}')),
          error_summary: latestRun.error_summary ?? null,
        }
      : null,
    counts: {
      documents: docCount,
      facts: factCount,
      potential_discrepancies: discrepancyCount,
      needs_human: needsHumanCount,
    },
  };
}

export function createProject(
  db: DatabaseSync,
  user: AuthenticatedUser,
  input: {
    name: string;
    project_code: string;
    highway_name?: string | null;
    start_chainage_m?: number | null;
    end_chainage_m?: number | null;
  }
): ProjectSummary {
  assertPermission(user.role, 'create_project');

  if (!input.name?.trim() || !input.project_code?.trim()) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Project name and project_code are required.');
  }

  if (
    input.start_chainage_m != null &&
    input.end_chainage_m != null &&
    input.end_chainage_m <= input.start_chainage_m
  ) {
    throw new AppError(422, 'VALIDATION_ERROR', 'end_chainage_m must be greater than start_chainage_m.');
  }

  const projectId = randomUUID();
  const ts = nowIso();

  withTransaction(db, () => {
    db.prepare(`
      INSERT INTO projects (
        id, name, project_code, highway_name, start_chainage_m, end_chainage_m,
        status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'created', ?, ?)
    `).run(
      projectId,
      input.name.trim(),
      input.project_code.trim(),
      input.highway_name?.trim() || null,
      input.start_chainage_m ?? null,
      input.end_chainage_m ?? null,
      ts,
      ts
    );

    db.prepare(`
      INSERT INTO project_members (project_id, user_id, membership_role, created_at)
      VALUES (?, ?, ?, ?)
    `).run(projectId, user.id, user.role, ts);

    appendAuditEvent(db, {
      projectId,
      actorUserId: user.id,
      eventType: 'project.created',
      objectType: 'project',
      objectId: projectId,
      payload: { name: input.name.trim(), project_code: input.project_code.trim() },
    });
  });

  return getProjectDetail(db, projectId);
}

export function listProjectMembers(db: DatabaseSync, projectId: string) {
  return db
    .prepare(`
      SELECT pm.project_id, pm.user_id, pm.membership_role, pm.created_at,
             u.email, u.display_name, u.role AS global_role
      FROM project_members pm
      JOIN users u ON u.id = pm.user_id
      WHERE pm.project_id = ?
      ORDER BY pm.created_at ASC
    `)
    .all(projectId);
}

export function addOrUpdateProjectMember(
  db: DatabaseSync,
  projectId: string,
  actorUserId: string,
  email: string,
  membershipRole: UserRole
) {
  const userRow = db
    .prepare('SELECT id, email, display_name FROM users WHERE email = ?')
    .get(email.trim().toLowerCase()) as { id: string; email: string; display_name: string } | undefined;

  if (!userRow) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User with that email was not found.');
  }

  const ts = nowIso();
  withTransaction(db, () => {
    db.prepare(`
      INSERT INTO project_members (project_id, user_id, membership_role, created_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(project_id, user_id) DO UPDATE SET membership_role = excluded.membership_role
    `).run(projectId, userRow.id, membershipRole, ts);

    appendAuditEvent(db, {
      projectId,
      actorUserId,
      eventType: 'project.member_updated',
      objectType: 'user',
      objectId: userRow.id,
      payload: { email: userRow.email, membership_role: membershipRole },
    });
  });

  return listProjectMembers(db, projectId);
}

export function clearSyntheticDocumentsFromProject(
  db: DatabaseSync,
  projectId: string,
  actorUserId: string
): { removed_documents: number; remaining_documents: number } {
  const synthDocs = db
    .prepare(`SELECT id, filename FROM documents WHERE project_id = ? AND version_tag = 'synthetic-nh753b-v1'`)
    .all(projectId) as Array<{ id: string; filename: string }>;

  if (synthDocs.length === 0) {
    const rem = (
      db.prepare('SELECT COUNT(*) AS cnt FROM documents WHERE project_id = ?').get(projectId) as { cnt: number }
    ).cnt;
    return { removed_documents: 0, remaining_documents: rem };
  }

  const ts = nowIso();
  withTransaction(db, () => {
    const ids = synthDocs.map((d) => d.id);
    const placeholders = ids.map(() => '?').join(', ');

    db.prepare(`DELETE FROM facts WHERE project_id = ? AND document_id IN (${placeholders})`).run(projectId, ...ids);
    db.prepare(`DELETE FROM source_locations WHERE document_id IN (${placeholders})`).run(...ids);
    db.prepare(`DELETE FROM documents WHERE project_id = ? AND id IN (${placeholders})`).run(projectId, ...ids);
    db.prepare('DELETE FROM entity_links WHERE project_id = ?').run(projectId);
    db.prepare('DELETE FROM project_entities WHERE project_id = ?').run(projectId);

    const remaining = (
      db.prepare('SELECT COUNT(*) AS cnt FROM documents WHERE project_id = ?').get(projectId) as { cnt: number }
    ).cnt;

    if (remaining > 0) {
      // Reset hardcoded NH-753B corridor metadata if real documents remain so pipeline infers true corridor metadata
      db.prepare(`
        UPDATE projects
        SET highway_name = CASE WHEN project_code = 'NH-753B' THEN NULL ELSE highway_name END,
            start_chainage_m = CASE WHEN project_code = 'NH-753B' THEN NULL ELSE start_chainage_m END,
            end_chainage_m = CASE WHEN project_code = 'NH-753B' THEN NULL ELSE end_chainage_m END,
            updated_at = ?
        WHERE id = ?
      `).run(ts, projectId);
    }

    appendAuditEvent(db, {
      projectId,
      actorUserId,
      eventType: 'project.synthetic_cleared',
      objectType: 'project',
      objectId: projectId,
      payload: {
        removed_count: synthDocs.length,
        removed_filenames: synthDocs.map((d) => d.filename),
        remaining_documents: remaining,
      },
    });
  });

  const remainingAfter = (
    db.prepare('SELECT COUNT(*) AS cnt FROM documents WHERE project_id = ?').get(projectId) as { cnt: number }
  ).cnt;
  return { removed_documents: synthDocs.length, remaining_documents: remainingAfter };
}

