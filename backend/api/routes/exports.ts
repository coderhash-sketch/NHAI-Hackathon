import fs from 'node:fs';
import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { config } from '../../core/config.ts';
import { AppError } from '../../core/errors.ts';
import { resolveConfinedPath } from '../../core/security.ts';
import {
  generateEvaluationExportArtifact,
  generateExportArtifact,
  getExportRecord,
} from '../../services/report.ts';
import { loadRulePack } from '../../rules/loader.ts';
import {
  getEvaluationHistory,
  getLatestEvaluation,
  runFullEvaluationBenchmark,
} from '../../evaluation/metrics.ts';
import { requireAuth, requireProjectAccess, type AuthedRequest } from '../middleware/auth.ts';

export function createExportsAndMetaRouter(db: DatabaseSync): Router {
  const router = Router();
  const auth = requireAuth(db);

  router.post('/projects/:projectId/exports', auth, async (req: AuthedRequest, res, next) => {
    try {
      requireProjectAccess(db, req.params.projectId, req.user!, 'export_report');
      const { run_id, format, include_needs_human } = (req.body || {}) as {
        run_id?: string;
        format?: 'pdf' | 'csv' | 'json';
        include_needs_human?: boolean;
      };

      const fmt = format === 'csv' || format === 'json' || format === 'pdf' ? format : 'pdf';
      const created = await generateExportArtifact(db, {
        projectId: req.params.projectId,
        actorUserId: req.user!.id,
        runId: run_id,
        format: fmt,
        includeNeedsHuman: include_needs_human !== false,
      });
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  });

  router.get('/exports/:exportId', auth, (req: AuthedRequest, res, next) => {
    try {
      const rec = getExportRecord(db, req.params.exportId);
      requireProjectAccess(db, String(rec.project_id), req.user!, 'export_report');

      const filePath = resolveConfinedPath(config.exportDir, String(rec.storage_key));
      if (!fs.existsSync(filePath)) {
        throw new AppError(404, 'EXPORT_FILE_MISSING', 'Export file could not be located.');
      }

      const fmt = String(rec.format);
      const mime =
        fmt === 'pdf'
          ? 'application/pdf'
          : fmt === 'csv'
            ? 'text/csv; charset=utf-8'
            : 'application/json; charset=utf-8';

      res.setHeader('Content-Type', mime);
      res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(String(rec.filename))}"`);
      fs.createReadStream(filePath).pipe(res);
    } catch (err) {
      next(err);
    }
  });

  router.get('/rules', auth, (_req: AuthedRequest, res, next) => {
    try {
      const pack = loadRulePack('nh753b');
      res.json(pack);
    } catch (err) {
      next(err);
    }
  });

  router.post('/projects/:projectId/evaluation/run', auth, async (req: AuthedRequest, res, next) => {
    try {
      requireProjectAccess(db, req.params.projectId, req.user!, 'run_evaluation');
      const result = await runFullEvaluationBenchmark(db, {
        projectId: req.params.projectId,
        actorUserId: req.user!.id,
      });
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/projects/:projectId/evaluation', auth, (req: AuthedRequest, res, next) => {
    try {
      requireProjectAccess(db, req.params.projectId, req.user!, 'view_project');
      const data = getLatestEvaluation(db, req.params.projectId);
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/projects/:projectId/evaluation/history', auth, (req: AuthedRequest, res, next) => {
    try {
      requireProjectAccess(db, req.params.projectId, req.user!, 'view_project');
      res.json(getEvaluationHistory(db, req.params.projectId));
    } catch (err) {
      next(err);
    }
  });

  router.post('/projects/:projectId/evaluation/export', auth, async (req: AuthedRequest, res, next) => {
    try {
      requireProjectAccess(db, req.params.projectId, req.user!, 'export_report');
      const { format } = (req.body || {}) as { format?: 'pdf' | 'csv' };
      const fmt = format === 'csv' ? 'csv' : 'pdf';
      const created = await generateEvaluationExportArtifact(db, {
        projectId: req.params.projectId,
        actorUserId: req.user!.id,
        format: fmt,
      });
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
