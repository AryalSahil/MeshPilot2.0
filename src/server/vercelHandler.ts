import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type express from 'express';

let cachedApp: express.Express | null = null;

async function getApp(): Promise<express.Express> {
  if (cachedApp) return cachedApp;
  const { createApiApp } = await import('./app.ts');
  cachedApp = createApiApp();
  return cachedApp;
}

function resolveEffectiveUrl(req: IncomingMessage): string {
  const rawUrl = typeof req.url === 'string' && req.url.trim() ? req.url : '/';
  const [pathname, search = ''] = rawUrl.split('?');
  if (pathname !== '/api/index' && pathname !== '/api') {
    return rawUrl;
  }

  const candidateHeaders = [
    req.headers['x-forwarded-uri'],
    req.headers['x-vercel-original-url'],
    req.headers['x-invoke-path'],
    req.headers['x-matched-path'],
  ];
  for (const h of candidateHeaders) {
    const val = Array.isArray(h) ? h[0] : h;
    if (typeof val === 'string') {
      const clean = val.trim();
      if (
        (clean.startsWith('/api/') && clean !== '/api/index') ||
        clean === '/sitemap.xml' ||
        clean === '/robots.txt'
      ) {
        return search && !clean.includes('?') ? `${clean}?${search}` : clean;
      }
    }
  }
  return rawUrl;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const rawHeaderId = req.headers['x-request-id'];
  const headerId = Array.isArray(rawHeaderId) ? rawHeaderId[0] : rawHeaderId;
  const requestId =
    typeof headerId === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(headerId.trim())
      ? headerId.trim()
      : crypto.randomUUID();

  if (!req.headers['x-request-id']) {
    req.headers['x-request-id'] = requestId;
  }

  const normalizedUrl = resolveEffectiveUrl(req);
  if (normalizedUrl !== req.url) {
    req.url = normalizedUrl;
  }

  try {
    const app = await getApp();
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const finish = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };

      const emitter = res as unknown as {
        once?: (event: string, cb: (...args: unknown[]) => void) => void;
      };
      if (typeof emitter.once === 'function') {
        emitter.once('finish', finish);
        emitter.once('close', finish);
        emitter.once('error', (err) => {
          if (!settled) {
            settled = true;
            reject(err);
          }
        });
      }

      app(req as unknown as express.Request, res as unknown as express.Response, (err?: unknown) => {
        if (err && !res.headersSent) {
          if (!settled) {
            settled = true;
            reject(err);
          }
        } else if (!res.headersSent) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('X-Request-Id', requestId);
          res.end(JSON.stringify({ ok: false, error: 'API endpoint not found.', requestId }));
          finish();
        } else {
          finish();
        }
      });
    });
  } catch (err) {
    const errorObj = err instanceof Error ? err : new Error(String(err));
    console.error(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        level: 'error',
        service: 'mesh-pilot',
        message: 'Serverless request dispatch failed',
        meta: {
          requestId,
          failedStage: cachedApp ? 'SERVERLESS_DISPATCH' : 'SERVERLESS_APP_INIT',
          method: req.method,
          endpoint: req.url?.split('?')[0],
          errorName: errorObj.name,
          errorMessage: errorObj.message,
          stack: errorObj.stack,
        },
      })
    );

    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('X-Request-Id', requestId);
      res.end(
        JSON.stringify({
          ok: false,
          error: 'An unexpected server error occurred. Please try again.',
          requestId,
        })
      );
    }
  }
}
