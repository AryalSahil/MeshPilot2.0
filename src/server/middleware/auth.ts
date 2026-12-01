import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebaseAdmin.ts';
import { logger } from '../lib/logger.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      ok: false,
      error: 'Authentication required. Please sign in with your Google account.',
    });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({
      ok: false,
      error: 'Authentication token is empty.',
    });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded.email_verified) {
      res.status(403).json({
        ok: false,
        error: 'Verified email address required to execute diagnostic scans.',
      });
      return;
    }
    req.user = decoded;
    next();
  } catch (error) {
    logger.warn('Firebase token verification failed', {
      path: req.path,
      reason: error instanceof Error ? error.message : 'Unknown error',
    });
    res.status(401).json({
      ok: false,
      error: 'Invalid or expired authentication session. Please sign in again.',
    });
  }
}
