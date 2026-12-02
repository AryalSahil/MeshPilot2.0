import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebaseAdmin.ts';
import { logger } from '../lib/logger.ts';
import {
  findAccountByUid,
  getEffectiveAccountStatus,
  resolveSessionFromCookie,
  type ServerSessionRecord,
} from '../auth/authService.ts';
import { getRuntimeState } from '../admin/runtimeStore.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  cookieSession?: ServerSessionRecord;
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;

  if (authHeader && authHeader.startsWith('Bearer ')) {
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
      if (!decoded.email_verified && getRuntimeState().settings.enforceEmailVerification) {
        res.status(403).json({
          ok: false,
          error: 'Verification required.',
        });
        return;
      }

      const acc = findAccountByUid(decoded.uid);
      const status = getEffectiveAccountStatus(decoded.uid, acc);
      if (status === 'suspended') {
        res.status(403).json({ ok: false, error: 'Account suspended.' });
        return;
      }
      if (status === 'disabled') {
        res.status(403).json({ ok: false, error: 'Account disabled.' });
        return;
      }

      req.user = decoded;
      next();
      return;
    } catch (error) {
      logger.warn('Firebase token verification failed', {
        path: req.path,
        reason: error instanceof Error ? error.message : 'Unknown error',
      });
      res.status(401).json({
        ok: false,
        error: 'Session expired.',
      });
      return;
    }
  }

  // Fallback to signed HTTP-only cookie session (admin cookie on admin routes, or user cookie)
  const isAdminPath = req.path.startsWith('/admin');
  const resolved = isAdminPath
    ? resolveSessionFromCookie(req, 'admin') || resolveSessionFromCookie(req, 'user')
    : resolveSessionFromCookie(req, 'user') || resolveSessionFromCookie(req, 'admin');

  if (!resolved) {
    res.status(401).json({
      ok: false,
      error: 'Authentication required. Please sign in to continue.',
    });
    return;
  }

  if (resolved.expired || !resolved.session) {
    res.status(401).json({
      ok: false,
      error: 'Session expired.',
    });
    return;
  }

  const sess = resolved.session;
  const acc = findAccountByUid(sess.uid);
  const status = getEffectiveAccountStatus(sess.uid, acc);
  if (status === 'suspended') {
    res.status(403).json({ ok: false, error: 'Account suspended.' });
    return;
  }
  if (status === 'disabled') {
    res.status(403).json({ ok: false, error: 'Account disabled.' });
    return;
  }

  if (acc && !acc.emailVerified && getRuntimeState().settings.enforceEmailVerification) {
    res.status(403).json({ ok: false, error: 'Verification required.' });
    return;
  }

  req.cookieSession = sess;
  req.user = {
    uid: sess.uid,
    email: sess.email,
    email_verified: acc ? acc.emailVerified : true,
    name: sess.displayName,
  } as unknown as DecodedIdToken;
  next();
}
