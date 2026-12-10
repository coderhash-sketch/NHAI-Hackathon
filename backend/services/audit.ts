import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { nowIso } from '../db/client.ts';

export function appendAuditEvent(
  db: DatabaseSync,
  params: {
    projectId: string;
    actorUserId: string;
    eventType: string;
    objectType: string;
    objectId: string;
    payload?: Record<string, unknown>;
  }
): string {
  const id = randomUUID();
  db.prepare(`
    INSERT INTO audit_events (
      id, project_id, actor_user_id, event_type, object_type, object_id, payload_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    params.projectId,
    params.actorUserId,
    params.eventType,
    params.objectType,
    params.objectId,
    JSON.stringify(params.payload ?? {}),
    nowIso()
  );
  return id;
}

export function listProjectAuditEvents(db: DatabaseSync, projectId: string, limit = 200) {
  const rows = db
    .prepare(`
      SELECT a.id, a.project_id, a.actor_user_id, u.display_name AS actor_name, u.role AS actor_role,
             a.event_type, a.object_type, a.object_id, a.payload_json, a.created_at
      FROM audit_events a
      JOIN users u ON u.id = a.actor_user_id
      WHERE a.project_id = ?
      ORDER BY a.created_at DESC
      LIMIT ?
    `)
    .all(projectId, limit) as Array<{
    id: string;
    project_id: string;
    actor_user_id: string;
    actor_name: string;
    actor_role: string;
    event_type: string;
    object_type: string;
    object_id: string;
    payload_json: string;
    created_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    project_id: r.project_id,
    actor_user_id: r.actor_user_id,
    actor_name: r.actor_name,
    actor_role: r.actor_role,
    event_type: r.event_type,
    object_type: r.object_type,
    object_id: r.object_id,
    payload: JSON.parse(r.payload_json),
    created_at: r.created_at,
  }));
}
