import type { UserRole } from './security.ts';
import { AppError } from './errors.ts';

export type PermissionAction =
  | 'view_project'
  | 'create_project'
  | 'upload_document'
  | 'start_processing'
  | 'view_findings'
  | 'review_finding'
  | 'verify_needs_human'
  | 'resolve_entity_link'
  | 'manage_members'
  | 'export_report'
  | 'view_audit_log'
  | 'run_evaluation';

// Enforces schema.md Section 5 Permission Matrix
const ROLE_PERMISSIONS: Record<UserRole, ReadonlySet<PermissionAction>> = {
  admin: new Set<PermissionAction>([
    'view_project',
    'create_project',
    'upload_document',
    'start_processing',
    'view_findings',
    'review_finding',
    'verify_needs_human',
    'resolve_entity_link',
    'manage_members',
    'export_report',
    'view_audit_log',
    'run_evaluation',
  ]),
  analyst: new Set<PermissionAction>([
    'view_project',
    'create_project',
    'upload_document',
    'start_processing',
    'view_findings',
    'export_report',
    'view_audit_log',
    'run_evaluation',
  ]),
  reviewer: new Set<PermissionAction>([
    'view_project',
    'view_findings',
    'review_finding',
    'verify_needs_human',
    'resolve_entity_link',
    'export_report',
    'view_audit_log',
  ]),
};

export function hasPermission(role: UserRole, action: PermissionAction): boolean {
  return ROLE_PERMISSIONS[role]?.has(action) ?? false;
}

export function assertPermission(role: UserRole, action: PermissionAction): void {
  if (!hasPermission(role, action)) {
    throw new AppError(
      403,
      'FORBIDDEN',
      `Role '${role}' is not permitted to perform '${action}'.`
    );
  }
}
