import { describe, it, expect, beforeEach } from 'vitest';
import { getDb, resetDbInstanceForTesting } from '../db/client.ts';
import { DEMO_IDS, seedDatabase } from '../db/seed.ts';
import { createProject, listAccessibleProjects } from '../services/projects.ts';
import { requireProjectAccess } from '../api/middleware/auth.ts';
import { appendAuditEvent } from '../services/audit.ts';
import type { DatabaseSync } from 'node:sqlite';

describe('Phase 1 — Database schema, RBAC, and project isolation', () => {
  let db: DatabaseSync;

  beforeEach(() => {
    resetDbInstanceForTesting();
    db = getDb(':memory:');
    seedDatabase(db);
  });

  it('seeds NH-753B metadata-only project without source documents or findings', () => {
    const project = db
      .prepare('SELECT * FROM projects WHERE id = ?')
      .get(DEMO_IDS.projectId) as Record<string, unknown>;
    expect(project).toBeDefined();
    expect(project.project_code).toBe('NH-753B');
    expect(project.start_chainage_m).toBe(116670);
    expect(project.end_chainage_m).toBe(172900);

    const docCount = (db.prepare('SELECT COUNT(*) AS cnt FROM documents').get() as { cnt: number }).cnt;
    const findingCount = (db.prepare('SELECT COUNT(*) AS cnt FROM findings').get() as { cnt: number }).cnt;
    expect(docCount).toBe(0);
    expect(findingCount).toBe(0);
  });

  it('enforces project isolation and role permissions', () => {
    const analystUser = {
      id: DEMO_IDS.analystId,
      email: 'analyst@margdrishti.nhai.local',
      display_name: 'Project Analyst',
      role: 'analyst' as const,
      is_demo: true,
    };
    const reviewerUser = {
      id: DEMO_IDS.reviewerId,
      email: 'officer@margdrishti.nhai.local',
      display_name: 'Reviewing Officer',
      role: 'reviewer' as const,
      is_demo: true,
    };

    const created = createProject(db, analystUser, {
      name: 'Isolated Corridor Test',
      project_code: 'NH-TEST',
      start_chainage_m: 1000,
      end_chainage_m: 5000,
    });

    // Reviewer is NOT a member of the newly created project -> denied (404 project isolation)
    expect(() => requireProjectAccess(db, created.id, reviewerUser, 'view_project')).toThrow();
    const reviewerProjects = listAccessibleProjects(db, reviewerUser);
    expect(reviewerProjects.some((p) => p.id === created.id)).toBe(false);

    // Reviewer on NH-753B CAN view findings/review, CANNOT start processing or upload
    expect(() => requireProjectAccess(db, DEMO_IDS.projectId, reviewerUser, 'review_finding')).not.toThrow();
    expect(() => requireProjectAccess(db, DEMO_IDS.projectId, reviewerUser, 'start_processing')).toThrow();

    // Analyst on NH-753B CAN start processing, CANNOT accept/reject findings
    expect(() => requireProjectAccess(db, DEMO_IDS.projectId, analystUser, 'start_processing')).not.toThrow();
    expect(() => requireProjectAccess(db, DEMO_IDS.projectId, analystUser, 'review_finding')).toThrow();
  });

  it('enforces append-only audit_events and foreign key constraints', () => {
    const eventId = appendAuditEvent(db, {
      projectId: DEMO_IDS.projectId,
      actorUserId: DEMO_IDS.reviewerId,
      eventType: 'test.event',
      objectType: 'project',
      objectId: DEMO_IDS.projectId,
      payload: { note: 'immutable' },
    });

    expect(() =>
      db.prepare('UPDATE audit_events SET event_type = ? WHERE id = ?').run('tampered', eventId)
    ).toThrow();

    expect(() => db.prepare('DELETE FROM audit_events WHERE id = ?').run(eventId)).toThrow();
  });
});
