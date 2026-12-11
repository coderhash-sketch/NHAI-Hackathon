import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { AppError } from '../../core/errors.ts';
import {
  submitFindingReview,
  updateFindingRealDataClassification,
  type RealDataFindingClassification,
  type ReviewDecision,
} from '../../services/review.ts';
import { requireAuth, requireProjectAccess, type AuthedRequest } from '../middleware/auth.ts';

export function createReviewsRouter(db: DatabaseSync): Router {
  const router = Router();
  const auth = requireAuth(db);

  router.post('/findings/:findingId/reviews', auth, (req: AuthedRequest, res, next) => {
    try {
      const finding = db
        .prepare('SELECT project_id FROM findings WHERE id = ?')
        .get(req.params.findingId) as { project_id: string } | undefined;
      if (!finding) {
        throw new AppError(404, 'FINDING_NOT_FOUND', 'Finding not found.');
      }
      requireProjectAccess(db, finding.project_id, req.user!, 'review_finding');

      const { decision, comment, decision_reason, edited_fields } = req.body as {
        decision?: ReviewDecision;
        comment?: string;
        decision_reason?: string;
        edited_fields?: Record<string, unknown>;
      };

      const result = submitFindingReview(db, {
        findingId: req.params.findingId,
        reviewerUserId: req.user!.id,
        decision: decision as ReviewDecision,
        comment: comment || '',
        decisionReason: decision_reason ?? null,
        editedFields: edited_fields ?? null,
      });

      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/findings/:findingId/classification', auth, (req: AuthedRequest, res, next) => {
    try {
      const finding = db
        .prepare('SELECT project_id FROM findings WHERE id = ?')
        .get(req.params.findingId) as { project_id: string } | undefined;
      if (!finding) {
        throw new AppError(404, 'FINDING_NOT_FOUND', 'Finding not found.');
      }
      requireProjectAccess(db, finding.project_id, req.user!, 'review_finding');

      const { classification, note } = (req.body || {}) as {
        classification?: RealDataFindingClassification;
        note?: string;
      };
      if (!classification) {
        throw new AppError(422, 'MISSING_CLASSIFICATION', 'classification is required.');
      }

      const result = updateFindingRealDataClassification(db, {
        findingId: req.params.findingId,
        actorUserId: req.user!.id,
        classification,
        note: note ?? null,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
