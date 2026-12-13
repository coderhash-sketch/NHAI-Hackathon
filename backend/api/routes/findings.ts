import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { AppError } from '../../core/errors.ts';
import {
  getFindingDetail,
  listNeedsHumanQueue,
  listProjectEntities,
  listProjectFindings,
  listProjectRuleResults,
} from '../../services/findings.ts';
import { resolveAmbiguousEntityLink, verifyNeedsHumanRuleResult } from '../../services/review.ts';
import { requireAuth, requireProjectAccess, type AuthedRequest } from '../middleware/auth.ts';

export function createFindingsRouter(db: DatabaseSync): Router {
  const router = Router();
  const auth = requireAuth(db);

  router.get('/projects/:projectId/findings', auth, (req: AuthedRequest, res, next) => {
    try {
      requireProjectAccess(db, req.params.projectId, req.user!, 'view_findings');
      const data = listProjectFindings(db, req.params.projectId, {
        run_id: typeof req.query.run_id === 'string' ? req.query.run_id : undefined,
        severity: typeof req.query.severity === 'string' ? req.query.severity : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        rule_id: typeof req.query.rule_id === 'string' ? req.query.rule_id : undefined,
        document_id: typeof req.query.document_id === 'string' ? req.query.document_id : undefined,
        chainage_from: req.query.chainage_from ? Number(req.query.chainage_from) : undefined,
        chainage_to: req.query.chainage_to ? Number(req.query.chainage_to) : undefined,
        sort: typeof req.query.sort === 'string' ? req.query.sort : undefined,
      });
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/findings/:findingId', auth, (req: AuthedRequest, res, next) => {
    try {
      const detail = getFindingDetail(db, req.params.findingId);
      requireProjectAccess(db, String(detail.project_id), req.user!, 'view_findings');
      res.json(detail);
    } catch (err) {
      next(err);
    }
  });

  router.get('/projects/:projectId/entities', auth, (req: AuthedRequest, res, next) => {
    try {
      requireProjectAccess(db, req.params.projectId, req.user!, 'view_findings');
      res.json(listProjectEntities(db, req.params.projectId));
    } catch (err) {
      next(err);
    }
  });

  router.get('/projects/:projectId/needs-human', auth, (req: AuthedRequest, res, next) => {
    try {
      requireProjectAccess(db, req.params.projectId, req.user!, 'view_findings');
      const queue = listNeedsHumanQueue(
        db,
        req.params.projectId,
        typeof req.query.run_id === 'string' ? req.query.run_id : undefined
      );
      res.json(queue);
    } catch (err) {
      next(err);
    }
  });

  router.get('/projects/:projectId/rule-results', auth, (req: AuthedRequest, res, next) => {
    try {
      requireProjectAccess(db, req.params.projectId, req.user!, 'view_findings');
      const results = listProjectRuleResults(
        db,
        req.params.projectId,
        typeof req.query.run_id === 'string' ? req.query.run_id : undefined
      );
      res.json(results);
    } catch (err) {
      next(err);
    }
  });

  router.post('/rule-results/:resultId/verify', auth, (req: AuthedRequest, res, next) => {
    try {
      const row = db
        .prepare('SELECT pr.project_id FROM rule_results rr JOIN processing_runs pr ON pr.id = rr.run_id WHERE rr.id = ?')
        .get(req.params.resultId) as { project_id: string } | undefined;
      if (!row) throw new AppError(404, 'RULE_RESULT_NOT_FOUND', 'Rule result not found.');
      requireProjectAccess(db, row.project_id, req.user!, 'verify_needs_human');

      const { note, verified_status } = req.body as {
        note?: string;
        verified_status?: 'manually_verified' | 'flagged_for_follow_up';
      };

      const updated = verifyNeedsHumanRuleResult(db, {
        resultId: req.params.resultId,
        reviewerUserId: req.user!.id,
        note: note || '',
        verifiedStatus: verified_status === 'flagged_for_follow_up' ? 'flagged_for_follow_up' : 'manually_verified',
      });
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  router.post('/entity-links/:linkId/resolve', auth, (req: AuthedRequest, res, next) => {
    try {
      const link = db
        .prepare('SELECT project_id FROM entity_links WHERE id = ?')
        .get(req.params.linkId) as { project_id: string } | undefined;
      if (!link) throw new AppError(404, 'ENTITY_LINK_NOT_FOUND', 'Entity link not found.');
      requireProjectAccess(db, link.project_id, req.user!, 'resolve_entity_link');

      const { action, note } = req.body as { action?: 'confirm' | 'reject'; note?: string };
      if (action !== 'confirm' && action !== 'reject') {
        throw new AppError(422, 'VALIDATION_ERROR', 'Action must be confirm or reject.');
      }

      const resolved = resolveAmbiguousEntityLink(db, {
        linkId: req.params.linkId,
        reviewerUserId: req.user!.id,
        action,
        note: note || `Entity link ${action}ed by officer`,
      });
      res.json(resolved);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
