import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { config } from '../../core/config.ts';
import { AppError } from '../../core/errors.ts';
import { generateSyntheticNh753bPackage } from '../../../fixtures/synthetic/nh753b_generator.ts';
import { ingestUploadedFiles } from '../../ingestion/inventory.ts';
import { getRunDetail, PIPELINE_STAGES, runProjectPipeline } from '../../services/pipeline.ts';
import { requireAuth, requireProjectAccess, type AuthedRequest } from '../middleware/auth.ts';

export function createRunsRouter(db: DatabaseSync): Router {
  const router = Router();
  const auth = requireAuth(db);

  router.post('/projects/:projectId/runs', auth, async (req: AuthedRequest, res, next) => {
    try {
      requireProjectAccess(db, req.params.projectId, req.user!, 'start_processing');
      const { rule_pack, force_reparse } = (req.body || {}) as {
        rule_pack?: string;
        force_reparse?: boolean;
      };

      const run = await runProjectPipeline(db, {
        projectId: req.params.projectId,
        actorUserId: req.user!.id,
        rulePackName: rule_pack || 'nh753b',
        forceReparse: Boolean(force_reparse),
      });

      res.status(201).json({
        run_id: run?.id,
        status: run?.status,
        stages: [...PIPELINE_STAGES],
        run,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/projects/:projectId/synthetic-demo', auth, async (req: AuthedRequest, res, next) => {
    try {
      if (!config.demoMode) {
        throw new AppError(403, 'DEMO_DISABLED', 'Synthetic demo loader is disabled.');
      }
      requireProjectAccess(db, req.params.projectId, req.user!, 'view_project');

      const files = await generateSyntheticNh753bPackage({ cleanBaseline: false });
      const uploadOutcome = await ingestUploadedFiles(db, {
        projectId: req.params.projectId,
        actorUserId: req.user!.id,
        files: files.map((f) => ({
          originalname: f.originalname,
          mimetype: f.mimetype,
          buffer: f.buffer,
          size: f.buffer.length,
        })),
        versionTag: 'synthetic-nh753b-v1',
      });

      const run = await runProjectPipeline(db, {
        projectId: req.params.projectId,
        actorUserId: req.user!.id,
        rulePackName: 'nh753b',
      });

      res.status(201).json({
        ingestion: uploadOutcome,
        run,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/runs/:runId', auth, (req: AuthedRequest, res, next) => {
    try {
      const run = getRunDetail(db, req.params.runId);
      if (!run) {
        throw new AppError(404, 'RUN_NOT_FOUND', 'Processing run not found.');
      }
      requireProjectAccess(db, String(run.project_id), req.user!, 'view_project');
      res.json(run);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
