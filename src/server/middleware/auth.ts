import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { verifyFirebaseIdToken } from '../lib/firebaseAdmin.ts';
import { logger } from '../lib/logger.ts';
import {
  findAccountByUid,
  getEffectiveAccountStatus,
  resolveSessionFromCookie,
  type ServerSessionRecord,
} from '../auth/authService.ts';
import { verifyAdminSessionToken } from '../admin/adminAuth.ts';
import { getRuntimeState, resolveAdminRoleRecord } from '../admin/runtimeStore.ts';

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
      const decoded = await verifyFirebaseIdToken(token);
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
      const requestId = (req as Request & { requestId?: string }).requestId;
      logger.warn('Firebase token verification failed', {
        requestId,
        path: req.path,
        errorType: error instanceof Error ? error.name : typeof error,
        reason: error instanceof Error ? error.message : 'Unknown error',
      });
      res.status(401).json({
        ok: false,
        error: 'Session expired. Please sign in again.',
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
    // Allow HMAC-verified X-Admin-Session header on admin endpoints (useful for cross-origin deployments)
    const adminSessionHeader = req.headers['x-admin-session'];
    const rawHeaderToken = typeof adminSessionHeader === 'string' ? adminSessionHeader.trim() : '';
    if (isAdminPath && rawHeaderToken) {
      const verified = verifyAdminSessionToken(rawHeaderToken);
      if (verified) {
        const record = resolveAdminRoleRecord(verified.uid, verified.email);
        const acc = findAccountByUid(verified.uid);
        const status =
          record && record.status !== 'active'
            ? record.status
            : getEffectiveAccountStatus(verified.uid, acc);
        if (status === 'suspended') {
          res.status(403).json({ ok: false, error: 'Account suspended.' });
          return;
        }
        if (status === 'disabled') {
          res.status(403).json({ ok: false, error: 'Account disabled.' });
          return;
        }
        if (!record) {
          res.status(403).json({
            ok: false,
            error: 'You do not have permission to access the admin panel.',
          });
          return;
        }
        req.user = {
          uid: verified.uid,
          email: verified.email,
          email_verified: true,
          name: record.displayName || verified.email.split('@')[0],
        } as unknown as DecodedIdToken;
        next();
        return;
      }
    }

    res.status(401).json({
      ok: false,
      error: 'Authentication required. Please sign in to continue.',
    });
    return;
  }

  if (resolved.expired || !resolved.session) {
    res.status(401).json({
      ok: false,
      error: 'Session expired. Please sign in again.',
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
