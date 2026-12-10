import { randomUUID } from 'node:crypto';
import express from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { config } from '../core/config.ts';
import { errorHandler } from '../core/errors.ts';
import { createHealthRouter } from './routes/health.ts';
import { createAuthRouter } from './routes/auth.ts';
import { createProjectsRouter } from './routes/projects.ts';
import { createDocumentsRouter } from './routes/documents.ts';
import { createRunsRouter } from './routes/runs.ts';
import { createFindingsRouter } from './routes/findings.ts';
import { createReviewsRouter } from './routes/reviews.ts';
import { createExportsAndMetaRouter } from './routes/exports.ts';

export function mountApiApp(app: express.Express, db: DatabaseSync): void {
  app.set('trust proxy', 1);

  // Request correlation ID & safe JSON body limit
  app.use((req, _res, next) => {
    (req as express.Request & { requestId?: string }).requestId = randomUUID();
    next();
  });

  app.use(express.json({ limit: '2mb' }));

  // CORS restricted to configured origins when Origin header is present
  app.use('/api/v1', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && (config.corsOrigins.includes(origin) || config.appEnv === 'development')) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  const api = express.Router();
  api.use(createHealthRouter());
  api.use(createAuthRouter(db));
  api.use(createProjectsRouter(db));
  api.use(createDocumentsRouter(db));
  api.use(createRunsRouter(db));
  api.use(createFindingsRouter(db));
  api.use(createReviewsRouter(db));
  api.use(createExportsAndMetaRouter(db));

  app.use('/api/v1', api);

  // Explicit /api/v1 JSON 404 catch-all so unmatched API routes never fall through to SPA index.html
  app.use('/api/v1', (req, res) => {
    const requestId = (req as express.Request & { requestId?: string }).requestId || randomUUID();
    const message = `API endpoint not found: ${req.method} ${req.originalUrl}`;
    res.status(404).json({
      success: false,
      message,
      error: {
        code: 'ENDPOINT_NOT_FOUND',
        message,
        request_id: requestId,
        details: [],
      },
    });
  });

  app.use('/api/v1', errorHandler);
  app.use(errorHandler);
}
