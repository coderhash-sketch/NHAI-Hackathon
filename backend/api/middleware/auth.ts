import type { DatabaseSync } from 'node:sqlite';
import type { Request, Response, NextFunction } from 'express';
import { AppError } from '../../core/errors.ts';
import { verifySessionToken, type UserRole } from '../../core/security.ts';
import { assertPermission, type PermissionAction } from '../../core/permissions.ts';

export interface AuthenticatedUser {
  id: string;
  email: string;
  display_name: string;
  role: UserRole;
  is_demo: boolean;
}

export interface AuthedRequest extends Request {
  user?: AuthenticatedUser;
  requestId?: string;
}

export function requireAuth(db: DatabaseSync) {
  return (req: AuthedRequest, _res: Response, next: NextFunction): void => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      next(new AppError(401, 'UNAUTHENTICATED', 'Authentication token is required.'));
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    const payload = verifySessionToken(token);
    if (!payload) {
      next(new AppError(401, 'INVALID_TOKEN', 'Session token is invalid or expired.'));
      return;
    }

    const row = db
      .prepare('SELECT id, email, display_name, role, is_active FROM users WHERE id = ?')
      .get(payload.sub) as
      | { id: string; email: string; display_name: string; role: UserRole; is_active: number }
      | undefined;

    if (!row || row.is_active !== 1) {
      next(new AppError(401, 'USER_INACTIVE', 'User account is missing or inactive.'));
      return;
    }

    req.user = {
      id: row.id,
      email: row.email,
      display_name: row.display_name,
      role: row.role,
      is_demo: payload.is_demo,
    };
    next();
  };
}

export function requireProjectAccess(
  db: DatabaseSync,
  projectId: string,
  user: AuthenticatedUser,
  action: PermissionAction
): UserRole {
  const project = db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId) as
    | { id: string }
    | undefined;
  if (!project) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found.');
  }

  let effectiveRole: UserRole = user.role;
  if (user.role !== 'admin') {
    const member = db
      .prepare('SELECT membership_role FROM project_members WHERE project_id = ? AND user_id = ?')
      .get(projectId, user.id) as { membership_role: UserRole } | undefined;

    if (!member) {
      throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found or access denied.');
    }
    effectiveRole = member.membership_role;
  }

  assertPermission(effectiveRole, action);
  return effectiveRole;
}
