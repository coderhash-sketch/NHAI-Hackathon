import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { config } from './backend/core/config.ts';
import { getDb } from './backend/db/client.ts';
import { seedDatabase } from './backend/db/seed.ts';
import { mountApiApp } from './backend/api/mount.ts';

async function startServer() {
  const db = getDb();
  seedDatabase(db);

  const app = express();
  mountApiApp(app, db);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(config.port, '0.0.0.0', () => {
    console.log(`MargDrishti server listening on http://0.0.0.0:${config.port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start MargDrishti server:', err);
  process.exit(1);
});
