import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { AppError } from '../../core/errors.ts';
import type { UserRole } from '../../core/security.ts';
import { listProjectAuditEvents } from '../../services/audit.ts';
import {
  addOrUpdateProjectMember,
  clearSyntheticDocumentsFromProject,
  createProject,
  getProjectDetail,
  listAccessibleProjects,
  listProjectMembers,
} from '../../services/projects.ts';
import { requireAuth, requireProjectAccess, type AuthedRequest } from '../middleware/auth.ts';

export function createProjectsRouter(db: DatabaseSync): Router {
  const router = Router();
  const auth = requireAuth(db);

  router.get('/projects', auth, (req: AuthedRequest, res, next) => {
    try {
      const projects = listAccessibleProjects(db, req.user!);
      res.json({ projects });
    } catch (err) {
      next(err);
    }
  });

  router.post('/projects', auth, (req: AuthedRequest, res, next) => {
    try {
      const created = createProject(db, req.user!, req.body || {});
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  });

  router.get('/projects/:projectId', auth, (req: AuthedRequest, res, next) => {
    try {
      requireProjectAccess(db, req.params.projectId, req.user!, 'view_project');
      const project = getProjectDetail(db, req.params.projectId);
      res.json(project);
    } catch (err) {
      next(err);
    }
  });

  router.post('/projects/:projectId/clear-synthetic', auth, (req: AuthedRequest, res, next) => {
    try {
      requireProjectAccess(db, req.params.projectId, req.user!, 'upload_document');
      const result = clearSyntheticDocumentsFromProject(db, req.params.projectId, req.user!.id);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/projects/:projectId/members', auth, (req: AuthedRequest, res, next) => {
    try {
      requireProjectAccess(db, req.params.projectId, req.user!, 'manage_members');
      res.json({ members: listProjectMembers(db, req.params.projectId) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/projects/:projectId/members', auth, (req: AuthedRequest, res, next) => {
    try {
      requireProjectAccess(db, req.params.projectId, req.user!, 'manage_members');
      const { email, membership_role } = req.body as { email?: string; membership_role?: UserRole };
      if (!email || !membership_role || !['admin', 'analyst', 'reviewer'].includes(membership_role)) {
        throw new AppError(422, 'VALIDATION_ERROR', 'Valid email and membership_role are required.');
      }
      const members = addOrUpdateProjectMember(
        db,
        req.params.projectId,
        req.user!.id,
        email,
        membership_role
      );
      res.status(201).json({ members });
    } catch (err) {
      next(err);
    }
  });

  router.get('/projects/:projectId/audit-events', auth, (req: AuthedRequest, res, next) => {
    try {
      requireProjectAccess(db, req.params.projectId, req.user!, 'view_audit_log');
      const events = listProjectAuditEvents(db, req.params.projectId);
      res.json({ audit_events: events });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
