import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApiApp } from './src/server/app.ts';
import { logger } from './src/server/lib/logger.ts';

export { createApiApp };

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);

async function startServer() {
  const app = createApiApp();

  // Mount Vite middleware in development or static dist in production
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    logger.info(`MeshPilot server listening on http://0.0.0.0:${PORT}`);
  });
}

if (!process.env.VERCEL && process.env.MESHPILOT_NO_LISTEN !== '1') {
  startServer().catch((err) => {
    logger.error('Fatal server startup failure', {
      error: err instanceof Error ? err.message : String(err),
    });
    process.exit(1);
  });
}
