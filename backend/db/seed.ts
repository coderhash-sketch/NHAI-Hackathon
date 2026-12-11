import fs from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { config } from '../core/config.ts';
import { hashPassword } from '../core/security.ts';
import { loadRulePack } from '../rules/loader.ts';
import { nowIso, withTransaction } from './client.ts';

export const DEMO_IDS = {
  projectId: '11111111-1111-4111-8111-11111111753b',
  adminId: '00000000-0000-4000-8000-000000000001',
  analystId: '00000000-0000-4000-8000-000000000002',
  reviewerId: '00000000-0000-4000-8000-000000000003',
};

export function seedDatabase(db: DatabaseSync): void {
  fs.mkdirSync(config.uploadDir, { recursive: true });
  fs.mkdirSync(config.exportDir, { recursive: true });

  const ts = nowIso();
  const pack = loadRulePack('nh753b');

  withTransaction(db, () => {
    const upsertRule = db.prepare(`
      INSERT INTO rules (
        id, version, title, description, applies_to, inputs, tolerance,
        clause_reference, default_severity, approval_status, coverage_status, category, pack_version, content_hash
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id, version) DO UPDATE SET
        title = excluded.title,
        description = excluded.description,
        applies_to = excluded.applies_to,
        inputs = excluded.inputs,
        tolerance = excluded.tolerance,
        clause_reference = excluded.clause_reference,
        default_severity = excluded.default_severity,
        approval_status = excluded.approval_status,
        coverage_status = excluded.coverage_status,
        category = excluded.category,
        pack_version = excluded.pack_version,
        content_hash = excluded.content_hash
    `);

    for (const r of pack.rules) {
      upsertRule.run(
        r.id,
        r.version,
        r.title,
        r.description,
        JSON.stringify(r.applies_to),
        JSON.stringify(r.inputs),
        r.tolerance ? JSON.stringify(r.tolerance) : null,
        r.clause_reference,
        r.default_severity,
        r.approval_status,
        r.coverage_status,
        r.category,
        r.pack_version,
        r.content_hash
      );
    }

    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    const adminHash = envPasscode ? hashPassword(envPasscode) : '';

    const upsertUser = db.prepare(`
      INSERT OR IGNORE INTO users (id, email, display_name, password_hash, role, is_active)
      VALUES (?, ?, ?, ?, ?, 1)
    `);

    upsertUser.run(DEMO_IDS.adminId, 'admin@margdrishti.nhai.local', 'DPR Administrator', adminHash, 'admin');
    upsertUser.run(DEMO_IDS.analystId, 'analyst@margdrishti.nhai.local', 'Project Analyst', '', 'analyst');
    upsertUser.run(DEMO_IDS.reviewerId, 'officer@margdrishti.nhai.local', 'Reviewing Officer', '', 'reviewer');

    db.prepare(`
      INSERT OR IGNORE INTO projects (
        id, name, project_code, highway_name, start_chainage_m, end_chainage_m,
        status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'created', ?, ?)
    `).run(
      DEMO_IDS.projectId,
      'NH-753B DPR Review',
      'NH-753B',
      'GJ/MH Border – Sagbara – Dediapada – Netrang',
      116670,
      172900,
      ts,
      ts
    );

    const addMember = db.prepare(`
      INSERT OR IGNORE INTO project_members (project_id, user_id, membership_role, created_at)
      VALUES (?, ?, ?, ?)
    `);
    addMember.run(DEMO_IDS.projectId, DEMO_IDS.adminId, 'admin', ts);
    addMember.run(DEMO_IDS.projectId, DEMO_IDS.analystId, 'analyst', ts);
    addMember.run(DEMO_IDS.projectId, DEMO_IDS.reviewerId, 'reviewer', ts);
  });
}
