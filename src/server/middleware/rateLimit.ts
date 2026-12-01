import type { NextFunction, Response } from 'express';
import type { AuthRequest } from './auth.ts';

interface RateBucket {
  timestamps: number[];
}

export const RATE_LIMIT_CONFIG = {
  standardPerMinute: 20,
  portScanPerMinute: 5,
  windowMs: 60_000,
};

const buckets = new Map<string, RateBucket>();

function pruneAndCheck(key: string, limit: number, windowMs: number): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - windowMs;
  const bucket = buckets.get(key) ?? { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);

  if (bucket.timestamps.length >= limit) {
    const oldest = bucket.timestamps[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    buckets.set(key, bucket);
    return { allowed: false, retryAfterSec };
  }

  bucket.timestamps.push(now);
  buckets.set(key, bucket);
  return { allowed: true, retryAfterSec: 0 };
}

export function createRateLimiter(kind: 'standard' | 'openport' | 'ai') {
  const limit =
    kind === 'openport'
      ? RATE_LIMIT_CONFIG.portScanPerMinute
      : kind === 'ai'
      ? 15
      : RATE_LIMIT_CONFIG.standardPerMinute;

  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    const actor = req.user?.uid ?? req.ip ?? 'anonymous';
    const key = `${kind}:${actor}`;
    const result = pruneAndCheck(key, limit, RATE_LIMIT_CONFIG.windowMs);

    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSec));
      res.status(429).json({
        ok: false,
        error: `Rate limit exceeded (${limit} requests/min for ${kind}). Retry in ${result.retryAfterSec}s.`,
      });
      return;
    }
    next();
  };
}
