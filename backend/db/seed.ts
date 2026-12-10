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
    // Sync YAML rules into rules table (immutable per version; insert or ignore existing version)
    const insertRule = db.prepare(`
      INSERT OR IGNORE INTO rules (
        id, version, title, description, applies_to, inputs, tolerance,
        clause_reference, default_severity, approval_status, pack_version, content_hash
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const r of pack.rules) {
      insertRule.run(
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
        r.pack_version,
        r.content_hash
      );
    }

    // Seed metadata-only accounts (unclaimed password_hash = '' until admin claims or uses DEMO_MODE)
    // If ADMIN_PASSCODE is configured in env, bind it dynamically without storing literals in code.
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    const adminHash = envPasscode ? hashPassword(envPasscode) : '';

    const upsertUser = db.prepare(`
      INSERT OR IGNORE INTO users (id, email, display_name, password_hash, role, is_active)
      VALUES (?, ?, ?, ?, ?, 1)
    `);

    upsertUser.run(DEMO_IDS.adminId, 'admin@margdrishti.nhai.local', 'DPR Administrator', adminHash, 'admin');
    upsertUser.run(DEMO_IDS.analystId, 'analyst@margdrishti.nhai.local', 'Project Analyst', '', 'analyst');
    upsertUser.run(DEMO_IDS.reviewerId, 'officer@margdrishti.nhai.local', 'Reviewing Officer', '', 'reviewer');

    // Seed NH-753B project metadata ONLY — zero source document contents or fabricated findings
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
