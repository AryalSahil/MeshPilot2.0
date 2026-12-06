import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import { verifyFirebaseIdToken } from '../lib/firebaseAdmin.ts';
import { logger } from '../lib/logger.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import {
  authenticateAdminLogin,
  isAdminTotpEnabled,
  isPasscodeConfigured,
  requireAdminRole,
  type AdminAuthRequest,
} from '../admin/adminAuth.ts';
import {
  getRuntimeState,
  resolveAdminRoleRecord,
  resolveEffectiveCmsPermissions,
  ROOT_SUPER_ADMIN_EMAIL,
} from '../admin/runtimeStore.ts';
import {
  ADMIN_SESSION_COOKIE,
  appendLoginActivityLog,
  changeUserAccountPassword,
  checkAuthLockout,
  clearAuthCookies,
  clearAuthFailures,
  consumePasswordResetToken,
  createPasswordAccount,
  createPasswordResetRequest,
  createServerSession,
  deleteCookieUserReport,
  deleteCookieUserScan,
  ensureAccountRecordForIdentity,
  findAccountByEmail,
  findAccountByUid,
  getClientIp,
  getClientUserAgent,
  getCookieUserWorkspace,
  getEffectiveAccountStatus,
  getLoginActivityLogs,
  hashPassword,
  issueNewVerificationToken,
  isValidEmailFormat,
  normalizeEmail,
  persistAuthState,
  recordAuthFailure,
  resolveSessionFromCookie,
  revokeAllSessionsForUid,
  revokeSessionById,
  saveCookieUserReport,
  saveCookieUserScan,
  sendTransactionalAuthEmail,
  setAuthCookies,
  toAuthSessionUser,
  toAuthSessionUserFromAccount,
  toUserProfileDetails,
  updateUserProfileAccount,
  upsertGoogleAccount,
  USER_SESSION_COOKIE,
  validatePasswordStrength,
  verifyEmailByToken,
  verifyPassword,
} from './authService.ts';
import {
  ensureUserSubscription,
  resolveEntitlementSnapshot,
} from '../subscriptions/subscriptionService.ts';
import type { AdminSessionInfo, ReportRecord, ScanRecord } from '../../shared/types.ts';

// Dedicated sliding-window IP rate limiter for authentication & recovery routes
const authIpHits = new Map<string, number[]>();

function authRateLimit(maxRequests = 30, windowMs = 15 * 60 * 1000) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = getClientIp(req);
    const now = Date.now();
    const cutoff = now - windowMs;
    const prev = (authIpHits.get(ip) ?? []).filter((ts) => ts > cutoff);
    if (prev.length >= maxRequests) {
      const retryAfter = Math.max(1, Math.ceil((prev[0] + windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      res.status(429).json({
        ok: false,
        error: `Too many authentication requests. Please wait ${retryAfter}s and try again.`,
      });
      return;
    }
    prev.push(now);
    authIpHits.set(ip, prev);
    next();
  };
}

function firstHeader(val: string | string[] | undefined): string {
  const raw = Array.isArray(val) ? val[0] : val;
  return typeof raw === 'string' ? raw.split(',')[0].trim() : '';
}

function getAppOrigin(req: Request): string {
  const configured = process.env.APP_URL?.trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, '');
  }
  const proto = (firstHeader(req.headers['x-forwarded-proto']) || req.protocol || 'http').toLowerCase();
  const host = firstHeader(req.headers['x-forwarded-host']) || firstHeader(req.headers.host) || 'localhost:3000';
  return `${proto}://${host}`;
}

type AuthTraceStage =
  | 'AUTH_REQUEST_RECEIVED'
  | 'AUTH_INPUT_VALIDATED'
  | 'AUTH_DATABASE_CONNECTED'
  | 'AUTH_ACCOUNT_LOOKUP_COMPLETED'
  | 'AUTH_PASSWORD_VERIFICATION_COMPLETED'
  | 'AUTH_SESSION_CREATED'
  | 'AUTH_RESPONSE_SENT';

function createAuthStageTracer(req: Request, portal: 'user' | 'admin', method: string) {
  const requestId = (req as Request & { requestId?: string }).requestId || 'unknown';
  let currentStage: AuthTraceStage = 'AUTH_REQUEST_RECEIVED';

  const logStage = (stage: AuthTraceStage, extra?: Record<string, unknown>) => {
    currentStage = stage;
    logger.info(stage, {
      requestId,
      portal,
      method,
      endpoint: req.originalUrl || req.path,
      stage,
      stageTimestamp: new Date().toISOString(),
      ...(extra ?? {}),
    });
  };

  const logFailure = (err: unknown) => {
    logger.error('Auth route failed at stage', {
      requestId,
      portal,
      method,
      endpoint: req.originalUrl || req.path,
      failedStage: currentStage,
      errorName: err instanceof Error ? err.name : typeof err,
      errorMessage: err instanceof Error ? err.message : String(err),
      stack: err instanceof Error ? err.stack : undefined,
      failureTimestamp: new Date().toISOString(),
    });
  };

  return { requestId, logStage, logFailure };
}

function safeRoute<TReq extends Request = Request>(
  handler: (req: TReq, res: Response, next: NextFunction) => unknown | Promise<unknown>
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    try {
      const result = handler(req as TReq, res, next);
      if (result && typeof (result as Promise<unknown>).catch === 'function') {
        (result as Promise<unknown>).catch(next);
      }
    } catch (err) {
      next(err);
    }
  };
}

export function createAuthRouter(): Router {
  const router = express.Router();
  const strictLimiter = authRateLimit(30, 15 * 60 * 1000);

  // --- Current Session Inspection (User + Admin Cookies, Safe Public Check) ---
  router.get('/auth/session', safeRoute((req: Request, res: Response) => {
    const userRes = resolveSessionFromCookie(req, 'user');
    const adminRes = resolveSessionFromCookie(req, 'admin');
    let sessionExpired = false;

    if (userRes?.expired) {
      clearAuthCookies(req, res, [USER_SESSION_COOKIE]);
      sessionExpired = true;
    }
    if (adminRes?.expired) {
      clearAuthCookies(req, res, [ADMIN_SESSION_COOKIE]);
      sessionExpired = true;
    }

    let user: ReturnType<typeof toAuthSessionUser> | null = null;
    if (userRes && !userRes.expired && userRes.session) {
      const acc = findAccountByUid(userRes.session.uid);
      const status = getEffectiveAccountStatus(userRes.session.uid, acc);
      if (status === 'active') {
        ensureUserSubscription(userRes.session.uid, userRes.session.email);
        user = toAuthSessionUser(userRes.session, acc);
      } else {
        revokeSessionById(userRes.session.sid);
        clearAuthCookies(req, res, [USER_SESSION_COOKIE]);
      }
    }

    let adminSession: AdminSessionInfo | null = null;
    if (adminRes && !adminRes.expired && adminRes.session) {
      const adm = adminRes.session;
      const record = resolveAdminRoleRecord(adm.uid, adm.email);
      const acc = findAccountByUid(adm.uid);
      const status = record && record.status !== 'active' ? record.status : getEffectiveAccountStatus(adm.uid, acc);
      if (record && status === 'active') {
        adminSession = {
          authenticated: true,
          role: record.role,
          cmsPermissions: resolveEffectiveCmsPermissions(record.role, record.cmsPermissions),
          email: adm.email,
          uid: adm.uid,
          displayName: record.displayName || adm.displayName,
          passcodeConfigured: isPasscodeConfigured(),
          twoFactorRequired: Boolean(getRuntimeState().settings.requireAdmin2FA),
          twoFactorEnabled: isAdminTotpEnabled(adm.uid),
          expiresAt: adm.expiresAt,
        };
      } else {
        revokeSessionById(adm.sid);
        clearAuthCookies(req, res, [ADMIN_SESSION_COOKIE]);
      }
    }

    res.json({
      ok: true,
      user,
      adminSession,
      sessionExpired,
      emailDeliveryConfigured: Boolean(process.env.RESEND_API_KEY?.trim()),
    });
  }));

  // --- Customer Registration (Public customer role ONLY; admins cannot register publicly) ---
  router.post('/auth/register', strictLimiter, safeRoute(async (req: Request, res: Response, next: NextFunction) => {
    const trace = createAuthStageTracer(req, 'user', 'register');
    try {
      trace.logStage('AUTH_REQUEST_RECEIVED');

      const settings = getRuntimeState().settings;
      if (settings.maintenanceMode) {
        res.status(503).json({
          ok: false,
          maintenanceMode: true,
          error:
            settings.maintenanceMessage ||
            'MeshPilot is currently undergoing scheduled maintenance. Please try again shortly.',
          requestId: trace.requestId,
        });
        return;
      }
      if (!settings.registrationEnabled) {
        res.status(403).json({
          ok: false,
          error: 'New workspace registrations are currently paused by the administrator.',
          requestId: trace.requestId,
        });
        return;
      }

      const displayName = typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : '';
      const email = typeof req.body?.email === 'string' ? normalizeEmail(req.body.email) : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const confirmPassword = typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';
      const rememberMe = Boolean(req.body?.rememberMe);

      if (!displayName || displayName.length < 2 || displayName.length > 128) {
        res.status(400).json({ ok: false, error: 'Please provide your name (2-128 characters).', requestId: trace.requestId });
        return;
      }
      if (!isValidEmailFormat(email)) {
        res.status(400).json({ ok: false, error: 'Please enter a valid email address.', requestId: trace.requestId });
        return;
      }
      if (password !== confirmPassword) {
        res.status(400).json({ ok: false, error: 'Password confirmation does not match.', requestId: trace.requestId });
        return;
      }
      const strengthErr = validatePasswordStrength(password);
      if (strengthErr) {
        res.status(400).json({ ok: false, error: strengthErr, requestId: trace.requestId });
        return;
      }
      trace.logStage('AUTH_INPUT_VALIDATED');

      trace.logStage('AUTH_DATABASE_CONNECTED', { store: 'authState+runtimeStore' });
      const existing = findAccountByEmail(email);
      trace.logStage('AUTH_ACCOUNT_LOOKUP_COMPLETED', { found: Boolean(existing) });
      if (existing) {
        res.status(409).json({
          ok: false,
          error: 'An account with this email already exists. Please sign in instead.',
          requestId: trace.requestId,
        });
        return;
      }

      const emailProviderConfigured = Boolean(process.env.RESEND_API_KEY?.trim());
      const requireVerification = Boolean(settings.enforceEmailVerification && emailProviderConfigured);

      const { account, rawVerificationToken } = createPasswordAccount({
        email,
        displayName,
        password,
        requireEmailVerification: requireVerification,
      });
      ensureUserSubscription(account.uid, account.email);
      trace.logStage('AUTH_PASSWORD_VERIFICATION_COMPLETED', { mode: 'password_hash_created' });

      if (requireVerification && rawVerificationToken) {
        const verifyUrl = `${getAppOrigin(req)}/login?verifyToken=${encodeURIComponent(rawVerificationToken)}`;
        await sendTransactionalAuthEmail({
          to: email,
          subject: 'Verify your MeshPilot account',
          text: `Welcome to MeshPilot.\n\nVerify your email address by opening:\n${verifyUrl}\n\nThis link expires in 24 hours.`,
          html: `<p>Welcome to <strong>MeshPilot</strong>.</p><p>Verify your email address to activate your workspace:</p><p><a href="${verifyUrl}">Verify MeshPilot Email</a></p><p>This link expires in 24 hours.</p>`,
        });

        appendLoginActivityLog({
          uid: account.uid,
          email,
          portal: 'user',
          role: 'user',
          method: 'email_verify',
          outcome: 'success',
          reason: 'Account created; verification email dispatched.',
          ip: getClientIp(req),
          userAgent: getClientUserAgent(req),
        });

        trace.logStage('AUTH_RESPONSE_SENT', { outcome: 'verification_required' });
        res.status(201).json({
          ok: true,
          requiresVerification: true,
          message: 'Verification required. Please check your email inbox to verify your account before signing in.',
        });
        return;
      }

      const { session, cookieToken, csrfToken, maxAgeSeconds } = createServerSession({
        uid: account.uid,
        email: account.email,
        displayName: account.displayName,
        portal: 'user',
        role: 'user',
        provider: 'password',
        rememberMe,
        req,
      });
      trace.logStage('AUTH_SESSION_CREATED', { uid: account.uid });

      setAuthCookies(req, res, {
        cookieName: USER_SESSION_COOKIE,
        token: cookieToken,
        csrfToken,
        maxAgeSeconds,
      });

      appendLoginActivityLog({
        uid: account.uid,
        email,
        portal: 'user',
        role: 'user',
        method: 'password',
        outcome: 'success',
        reason: 'Customer registered and signed in.',
        ip: getClientIp(req),
        userAgent: getClientUserAgent(req),
      });

      trace.logStage('AUTH_RESPONSE_SENT', { outcome: 'authenticated' });
      res.status(201).json({
        ok: true,
        requiresVerification: false,
        user: toAuthSessionUser(session, account),
      });
    } catch (err) {
      trace.logFailure(err);
      next(err);
    }
  }));

  // --- Customer Email + Password Login ---
  router.post('/auth/login', strictLimiter, safeRoute((req: Request, res: Response, next: NextFunction) => {
    const trace = createAuthStageTracer(req, 'user', 'password_login');
    try {
      trace.logStage('AUTH_REQUEST_RECEIVED');

      const email = typeof req.body?.email === 'string' ? normalizeEmail(req.body.email) : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const rememberMe = Boolean(req.body?.rememberMe);
      const ip = getClientIp(req);
      const ua = getClientUserAgent(req);

      if (!isValidEmailFormat(email) || !password) {
        res.status(400).json({ ok: false, error: 'Email address and password are required.', requestId: trace.requestId });
        return;
      }
      trace.logStage('AUTH_INPUT_VALIDATED');

      const lockout = checkAuthLockout('user', email);
      if (lockout) {
        appendLoginActivityLog({
          email,
          portal: 'user',
          role: 'user',
          method: 'password',
          outcome: 'failure',
          reason: 'Brute-force lockout triggered.',
          ip,
          userAgent: ua,
        });
        res.status(429).json({ ok: false, error: lockout, requestId: trace.requestId });
        return;
      }

      const runtimeState = getRuntimeState();
      trace.logStage('AUTH_DATABASE_CONNECTED', { store: 'authState+runtimeStore' });

      const account = findAccountByEmail(email);
      trace.logStage('AUTH_ACCOUNT_LOOKUP_COMPLETED', { found: Boolean(account) });

      const passwordMatches = Boolean(
        account && account.passwordHash && verifyPassword(password, account.passwordHash)
      );
      trace.logStage('AUTH_PASSWORD_VERIFICATION_COMPLETED', { verified: passwordMatches });

      if (!account || !passwordMatches) {
        recordAuthFailure('user', email);
        appendLoginActivityLog({
          uid: account?.uid,
          email,
          portal: 'user',
          role: 'user',
          method: 'password',
          outcome: 'failure',
          reason: 'Invalid email or password.',
          ip,
          userAgent: ua,
        });
        res.status(401).json({ ok: false, error: 'Invalid email or password.', requestId: trace.requestId });
        return;
      }

      const status = getEffectiveAccountStatus(account.uid, account);
      if (status === 'suspended') {
        appendLoginActivityLog({
          uid: account.uid,
          email,
          portal: 'user',
          role: 'user',
          method: 'password',
          outcome: 'failure',
          reason: 'Account suspended.',
          ip,
          userAgent: ua,
        });
        res.status(403).json({ ok: false, error: 'Account suspended.', requestId: trace.requestId });
        return;
      }
      if (status === 'disabled') {
        appendLoginActivityLog({
          uid: account.uid,
          email,
          portal: 'user',
          role: 'user',
          method: 'password',
          outcome: 'failure',
          reason: 'Account disabled.',
          ip,
          userAgent: ua,
        });
        res.status(403).json({ ok: false, error: 'Account disabled.', requestId: trace.requestId });
        return;
      }

      if (!account.emailVerified && runtimeState.settings.enforceEmailVerification) {
        appendLoginActivityLog({
          uid: account.uid,
          email,
          portal: 'user',
          role: 'user',
          method: 'password',
          outcome: 'failure',
          reason: 'Verification required.',
          ip,
          userAgent: ua,
        });
        res.status(403).json({
          ok: false,
          requiresVerification: true,
          error: 'Verification required. Please verify your email address before signing in.',
          requestId: trace.requestId,
        });
        return;
      }

      if (runtimeState.settings.maintenanceMode && !resolveAdminRoleRecord(account.uid, account.email)) {
        res.status(503).json({
          ok: false,
          maintenanceMode: true,
          error:
            runtimeState.settings.maintenanceMessage ||
            'MeshPilot is currently undergoing scheduled maintenance. Please try again later.',
          requestId: trace.requestId,
        });
        return;
      }

      clearAuthFailures('user', email);
      account.lastLoginAt = new Date().toISOString();
      account.updatedAt = account.lastLoginAt;
      persistAuthState();
      ensureUserSubscription(account.uid, account.email);

      const { session, cookieToken, csrfToken, maxAgeSeconds } = createServerSession({
        uid: account.uid,
        email: account.email,
        displayName: account.displayName,
        portal: 'user',
        role: 'user',
        provider: 'password',
        rememberMe,
        req,
      });
      trace.logStage('AUTH_SESSION_CREATED', { uid: account.uid });

      setAuthCookies(req, res, {
        cookieName: USER_SESSION_COOKIE,
        token: cookieToken,
        csrfToken,
        maxAgeSeconds,
      });

      appendLoginActivityLog({
        uid: account.uid,
        email: account.email,
        portal: 'user',
        role: 'user',
        method: 'password',
        outcome: 'success',
        ip,
        userAgent: ua,
      });

      trace.logStage('AUTH_RESPONSE_SENT', { outcome: 'authenticated' });
      res.json({
        ok: true,
        user: toAuthSessionUser(session, account),
      });
    } catch (err) {
      trace.logFailure(err);
      next(err);
    }
  }));

  // --- Customer Google Sign-In Session Bridge ---
  router.post('/auth/session/google', strictLimiter, safeRoute(async (req: Request, res: Response, next: NextFunction) => {
    const trace = createAuthStageTracer(req, 'user', 'google_session');
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : '';
    const rememberMe = Boolean(req.body?.rememberMe);
    const ip = getClientIp(req);
    const ua = getClientUserAgent(req);
    const requestId = trace.requestId;

    trace.logStage('AUTH_REQUEST_RECEIVED');

    if (!token) {
      res.status(401).json({ ok: false, error: 'Firebase ID token is required.', requestId });
      return;
    }
    trace.logStage('AUTH_INPUT_VALIDATED');

    let decoded;
    try {
      decoded = await verifyFirebaseIdToken(token);
    } catch (err) {
      const code = typeof (err as { code?: unknown })?.code === 'string' ? (err as { code: string }).code : '';
      logger.warn('Google sign-in token verification rejected', {
        requestId,
        endpoint: req.originalUrl,
        errorCode: code || 'unknown',
        errorType: err instanceof Error ? err.name : typeof err,
      });
      if (code === 'auth/user-disabled') {
        res.status(403).json({ ok: false, error: 'Account disabled.', requestId });
        return;
      }
      if (code === 'auth/network-request-failed') {
        res.status(503).json({
          ok: false,
          error: 'Authentication provider is temporarily unreachable. Please try again.',
          requestId,
        });
        return;
      }
      if (code.startsWith('auth/')) {
        res.status(401).json({ ok: false, error: 'Authentication failed. Please sign in again.', requestId });
        return;
      }
      trace.logFailure(err);
      res.status(401).json({ ok: false, error: 'Authentication failed. Please sign in again.', requestId });
      return;
    }
    trace.logStage('AUTH_PASSWORD_VERIFICATION_COMPLETED', { mode: 'firebase_id_token' });

    try {
      const email = normalizeEmail(decoded.email || '');
      if (!email) {
        res.status(400).json({ ok: false, error: 'Google account email is unavailable.', requestId });
        return;
      }
      if (!decoded.email_verified && getRuntimeState().settings.enforceEmailVerification) {
        res.status(403).json({ ok: false, error: 'Verification required.', requestId });
        return;
      }

      trace.logStage('AUTH_DATABASE_CONNECTED', { store: 'authState+runtimeStore' });
      const existing = findAccountByUid(decoded.uid) || findAccountByEmail(email);
      trace.logStage('AUTH_ACCOUNT_LOOKUP_COMPLETED', { found: Boolean(existing) });
      const status = getEffectiveAccountStatus(decoded.uid, existing);
      if (status === 'suspended') {
        appendLoginActivityLog({
          uid: decoded.uid,
          email,
          portal: 'user',
          role: 'user',
          method: 'google',
          outcome: 'failure',
          reason: 'Account suspended.',
          ip,
          userAgent: ua,
        });
        res.status(403).json({ ok: false, error: 'Account suspended.', requestId });
        return;
      }
      if (status === 'disabled') {
        appendLoginActivityLog({
          uid: decoded.uid,
          email,
          portal: 'user',
          role: 'user',
          method: 'google',
          outcome: 'failure',
          reason: 'Account disabled.',
          ip,
          userAgent: ua,
        });
        res.status(403).json({ ok: false, error: 'Account disabled.', requestId });
        return;
      }

      const account = upsertGoogleAccount({
        uid: decoded.uid,
        email,
        displayName: decoded.name || email.split('@')[0],
        emailVerified: Boolean(decoded.email_verified),
        photoURL: typeof decoded.picture === 'string' ? decoded.picture : undefined,
      });
      ensureUserSubscription(account.uid, account.email);

      const { session, cookieToken, csrfToken, maxAgeSeconds } = createServerSession({
        uid: account.uid,
        email: account.email,
        displayName: account.displayName,
        portal: 'user',
        role: 'user',
        provider: 'google',
        rememberMe,
        req,
      });
      trace.logStage('AUTH_SESSION_CREATED', { uid: account.uid });

      setAuthCookies(req, res, {
        cookieName: USER_SESSION_COOKIE,
        token: cookieToken,
        csrfToken,
        maxAgeSeconds,
      });

      appendLoginActivityLog({
        uid: account.uid,
        email: account.email,
        portal: 'user',
        role: 'user',
        method: 'google',
        outcome: 'success',
        ip,
        userAgent: ua,
      });

      trace.logStage('AUTH_RESPONSE_SENT', { outcome: 'authenticated' });
      res.json({ ok: true, user: toAuthSessionUser(session, account) });
    } catch (err) {
      trace.logFailure(err);
      next(err);
    }
  }));

  // --- Email Verification ---
  router.post('/auth/verify-email', strictLimiter, safeRoute((req: Request, res: Response) => {
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    const result = verifyEmailByToken(token);
    if (!result.ok) {
      res.status(400).json({ ok: false, error: result.error });
      return;
    }
    appendLoginActivityLog({
      email: result.email || 'unknown',
      portal: 'user',
      role: 'user',
      method: 'email_verify',
      outcome: 'success',
      ip: getClientIp(req),
      userAgent: getClientUserAgent(req),
    });
    res.json({ ok: true, email: result.email, message: 'Email verified successfully. You may now sign in.' });
  }));

  router.post('/auth/resend-verification', strictLimiter, safeRoute(async (req: Request, res: Response) => {
    const email = typeof req.body?.email === 'string' ? normalizeEmail(req.body.email) : '';
    if (isValidEmailFormat(email)) {
      const issued = issueNewVerificationToken(email);
      if (issued && !issued.account.emailVerified) {
        const verifyUrl = `${getAppOrigin(req)}/login?verifyToken=${encodeURIComponent(issued.rawToken)}`;
        await sendTransactionalAuthEmail({
          to: issued.account.email,
          subject: 'Verify your MeshPilot account',
          text: `Verify your MeshPilot email address: ${verifyUrl}`,
          html: `<p>Verify your MeshPilot email address:</p><p><a href="${verifyUrl}">Verify Email</a></p>`,
        });
      }
    }
    res.json({
      ok: true,
      emailDeliveryConfigured: Boolean(process.env.RESEND_API_KEY?.trim()),
      message: 'If an unverified account matches that email, a fresh verification link has been sent.',
    });
  }));

  // --- Customer Logout (Invalidates Server Session + Clears Cookies) ---
  router.post('/auth/logout', safeRoute((req: Request, res: Response) => {
    const resolved = resolveSessionFromCookie(req, 'user');
    if (resolved?.session) {
      revokeSessionById(resolved.session.sid);
      appendLoginActivityLog({
        uid: resolved.session.uid,
        email: resolved.session.email,
        portal: 'user',
        role: resolved.session.role,
        method: 'logout',
        outcome: 'success',
        ip: getClientIp(req),
        userAgent: getClientUserAgent(req),
      });
    }
    clearAuthCookies(req, res, [USER_SESSION_COOKIE]);
    res.json({ ok: true });
  }));

  // --- Logout From All Active Sessions (Server-wide Token & Cookie Revocation) ---
  router.post('/auth/logout-all', requireAuth, safeRoute<AuthRequest>((req: AuthRequest, res: Response) => {
    const uid = req.user!.uid;
    const email = req.user?.email || '';
    const adminRec = resolveAdminRoleRecord(uid, email);
    revokeAllSessionsForUid(uid);
    appendLoginActivityLog({
      uid,
      email: email || 'unknown',
      portal: 'user',
      role: adminRec?.role || 'user',
      method: 'logout',
      outcome: 'success',
      reason: 'Signed out from all active sessions.',
      ip: getClientIp(req),
      userAgent: getClientUserAgent(req),
    });
    clearAuthCookies(req, res, [USER_SESSION_COOKIE, ADMIN_SESSION_COOKIE]);
    res.json({ ok: true, message: 'All active sessions have been signed out.' });
  }));

  // --- Customer Password Recovery (/forgot-password) ---
  router.post('/auth/forgot-password', strictLimiter, safeRoute(async (req: Request, res: Response) => {
    const email = typeof req.body?.email === 'string' ? normalizeEmail(req.body.email) : '';
    if (!isValidEmailFormat(email)) {
      res.status(400).json({ ok: false, error: 'Please enter a valid email address.' });
      return;
    }

    const reqResult = createPasswordResetRequest({ email, portal: 'user' });
    let delivered = false;
    const configured = Boolean(process.env.RESEND_API_KEY?.trim());

    if (reqResult.matched && reqResult.rawToken && reqResult.email) {
      const resetUrl = `${getAppOrigin(req)}/forgot-password?token=${encodeURIComponent(reqResult.rawToken)}`;
      const sendRes = await sendTransactionalAuthEmail({
        to: reqResult.email,
        subject: 'MeshPilot Password Recovery',
        text: `Reset your MeshPilot password using this single-use link (expires in 15 minutes):\n${resetUrl}`,
        html: `<p>Reset your <strong>MeshPilot</strong> password using this single-use link (valid for 15 minutes):</p><p><a href="${resetUrl}">Reset MeshPilot Password</a></p>`,
      });
      delivered = sendRes.delivered;

      appendLoginActivityLog({
        uid: reqResult.uid,
        email: reqResult.email,
        portal: 'user',
        role: 'user',
        method: 'password_reset',
        outcome: 'success',
        reason: delivered ? 'Recovery email dispatched.' : 'Recovery token issued.',
        ip: getClientIp(req),
        userAgent: getClientUserAgent(req),
      });
    }

    res.json({
      ok: true,
      emailDeliveryConfigured: configured,
      message:
        'If an account matches that email address, password recovery instructions have been issued.',
    });
  }));

  router.post('/auth/reset-password', strictLimiter, safeRoute((req: Request, res: Response) => {
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    const confirmPassword =
      typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';

    const result = consumePasswordResetToken({
      rawToken: token,
      newPassword,
      confirmPassword,
      portal: 'user',
    });

    if (!result.ok) {
      res.status(result.statusCode).json({ ok: false, error: result.error });
      return;
    }

    clearAuthCookies(req, res, [USER_SESSION_COOKIE]);
    appendLoginActivityLog({
      uid: result.uid,
      email: result.email || 'unknown',
      portal: 'user',
      role: 'user',
      method: 'password_reset',
      outcome: 'success',
      reason: 'Password updated and existing user sessions invalidated.',
      ip: getClientIp(req),
      userAgent: getClientUserAgent(req),
    });

    res.json({
      ok: true,
      message: 'Password updated and all active sessions invalidated. You may now sign in.',
    });
  }));

  // --- Dedicated Admin Email + Password + 2FA Login (/admin/login) ---
  router.post('/admin/auth/login', strictLimiter, safeRoute((req: Request, res: Response, next: NextFunction) => {
    const trace = createAuthStageTracer(req, 'admin', 'admin_login');
    try {
      trace.logStage('AUTH_REQUEST_RECEIVED');

      const email = typeof req.body?.email === 'string' ? normalizeEmail(req.body.email) : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const setupPasscode =
        typeof req.body?.setupPasscode === 'string' ? req.body.setupPasscode : undefined;
      const totpCode = typeof req.body?.totpCode === 'string' ? req.body.totpCode : undefined;
      const rememberMe = Boolean(req.body?.rememberMe);
      const ip = getClientIp(req);
      const ua = getClientUserAgent(req);

      if (!isValidEmailFormat(email) || (!password && !setupPasscode)) {
        res.status(400).json({ ok: false, error: 'Administrator email and password are required.', requestId: trace.requestId });
        return;
      }
      trace.logStage('AUTH_INPUT_VALIDATED');

      const lockout = checkAuthLockout('admin', email);
      if (lockout) {
        appendLoginActivityLog({
          email,
          portal: 'admin',
          role: 'unknown',
          method: 'password',
          outcome: 'failure',
          reason: 'Brute-force lockout triggered.',
          ip,
          userAgent: ua,
        });
        res.status(429).json({ ok: false, error: lockout, requestId: trace.requestId });
        return;
      }

      const runtimeState = getRuntimeState();
      trace.logStage('AUTH_DATABASE_CONNECTED', { store: 'authState+runtimeStore' });

      const existingAccount = findAccountByEmail(email);
      const lookupUid = existingAccount?.uid || `adm_${crypto.createHash('sha256').update(email).digest('hex').slice(0, 16)}`;
      const adminRecord = resolveAdminRoleRecord(lookupUid, email);
      trace.logStage('AUTH_ACCOUNT_LOOKUP_COMPLETED', {
        accountFound: Boolean(existingAccount),
        adminRoleResolved: Boolean(adminRecord),
      });

      if (!adminRecord) {
        recordAuthFailure('admin', email);
        appendLoginActivityLog({
          uid: existingAccount?.uid,
          email,
          portal: 'admin',
          role: existingAccount ? 'user' : 'unknown',
          method: 'password',
          outcome: 'failure',
          reason: 'Unauthorized administrator access.',
          ip,
          userAgent: ua,
        });
        res.status(403).json({
          ok: false,
          error: 'You do not have permission to access the admin panel.',
          requestId: trace.requestId,
        });
        return;
      }

      const resolvedUid = adminRecord.uid || lookupUid;
      const status =
        adminRecord.status !== 'active'
          ? adminRecord.status
          : getEffectiveAccountStatus(resolvedUid, existingAccount);

      if (status === 'suspended') {
        appendLoginActivityLog({
          uid: resolvedUid,
          email,
          portal: 'admin',
          role: adminRecord.role,
          method: 'password',
          outcome: 'failure',
          reason: 'Account suspended.',
          ip,
          userAgent: ua,
        });
        res.status(403).json({ ok: false, error: 'Account suspended.', requestId: trace.requestId });
        return;
      }
      if (status === 'disabled') {
        appendLoginActivityLog({
          uid: resolvedUid,
          email,
          portal: 'admin',
          role: adminRecord.role,
          method: 'password',
          outcome: 'failure',
          reason: 'Account disabled.',
          ip,
          userAgent: ua,
        });
        res.status(403).json({ ok: false, error: 'Account disabled.', requestId: trace.requestId });
        return;
      }

      if (
        existingAccount &&
        !existingAccount.emailVerified &&
        runtimeState.settings.enforceEmailVerification
      ) {
        appendLoginActivityLog({
          uid: resolvedUid,
          email,
          portal: 'admin',
          role: adminRecord.role,
          method: 'password',
          outcome: 'failure',
          reason: 'Verification required.',
          ip,
          userAgent: ua,
        });
        res.status(403).json({ ok: false, error: 'Verification required.', requestId: trace.requestId });
        return;
      }

      const authResult = authenticateAdminLogin({
        uid: resolvedUid,
        email,
        passcode: password,
        setupPasscode,
        totpCode,
        rememberMe,
      });
      trace.logStage('AUTH_PASSWORD_VERIFICATION_COMPLETED', { verified: authResult.ok });

      if (!authResult.ok) {
        appendLoginActivityLog({
          uid: resolvedUid,
          email,
          portal: 'admin',
          role: adminRecord.role,
          method: 'password',
          outcome: 'failure',
          reason: authResult.error,
          ip,
          userAgent: ua,
        });
        res.status(authResult.statusCode).json({
          ok: false,
          error: authResult.error,
          requiresTotp: authResult.requiresTotp ?? false,
          needsInitialSetup: authResult.needsInitialSetup ?? false,
          requestId: trace.requestId,
        });
        return;
      }

      // Ensure non-duplicate admin credential record exists if first-run password setup succeeded
      if (!existingAccount && (setupPasscode || password)) {
        const now = new Date().toISOString();
        const targetPassword = (setupPasscode || password).trim();
        // Only create credential entry for verified root setup or after valid credential check
        upsertGoogleAccount({
          uid: resolvedUid,
          email,
          displayName: adminRecord.displayName || (email === ROOT_SUPER_ADMIN_EMAIL ? 'Root Super Admin' : 'Administrator'),
          emailVerified: true,
        });
        const created = findAccountByUid(resolvedUid);
        if (created && !created.passwordHash && setupPasscode) {
          created.passwordHash = hashPassword(targetPassword);
          created.provider = 'password';
          created.passwordUpdatedAt = now;
          persistAuthState();
        }
      }

      const { cookieToken, csrfToken, maxAgeSeconds } = createServerSession({
        uid: resolvedUid,
        email,
        displayName: adminRecord.displayName || existingAccount?.displayName || 'Administrator',
        portal: 'admin',
        role: authResult.role,
        provider: 'password',
        rememberMe,
        req,
      });
      trace.logStage('AUTH_SESSION_CREATED', { uid: resolvedUid, role: authResult.role });

      setAuthCookies(req, res, {
        cookieName: ADMIN_SESSION_COOKIE,
        token: cookieToken,
        csrfToken,
        maxAgeSeconds,
      });

      appendLoginActivityLog({
        uid: resolvedUid,
        email,
        portal: 'admin',
        role: authResult.role,
        method: 'password',
        outcome: 'success',
        ip,
        userAgent: ua,
      });

      trace.logStage('AUTH_RESPONSE_SENT', { outcome: 'authenticated', role: authResult.role });
      res.json({
        ok: true,
        authenticated: true,
        sessionToken: authResult.sessionToken,
        role: authResult.role,
        cmsPermissions: resolveEffectiveCmsPermissions(authResult.role, adminRecord.cmsPermissions),
        email,
        uid: resolvedUid,
        displayName: adminRecord.displayName,
        passcodeConfigured: true,
        twoFactorRequired: Boolean(runtimeState.settings.requireAdmin2FA),
        twoFactorEnabled: authResult.twoFactorEnabled,
        expiresAt: authResult.expiresAt,
      });
    } catch (err) {
      trace.logFailure(err);
      next(err);
    }
  }));

  // --- Admin Logout (Invalidates Server Admin Session + Clears Admin Cookie) ---
  router.post('/admin/auth/logout', safeRoute((req: Request, res: Response) => {
    const resolved = resolveSessionFromCookie(req, 'admin');
    if (resolved?.session) {
      revokeSessionById(resolved.session.sid);
      appendLoginActivityLog({
        uid: resolved.session.uid,
        email: resolved.session.email,
        portal: 'admin',
        role: resolved.session.role,
        method: 'logout',
        outcome: 'success',
        ip: getClientIp(req),
        userAgent: getClientUserAgent(req),
      });
    }
    clearAuthCookies(req, res, [ADMIN_SESSION_COOKIE]);
    res.json({ ok: true });
  }));

  // --- Admin Password Recovery (/admin/forgot-password) ---
  router.post('/admin/auth/forgot-password', strictLimiter, safeRoute(async (req: Request, res: Response) => {
    const email = typeof req.body?.email === 'string' ? normalizeEmail(req.body.email) : '';
    if (!isValidEmailFormat(email)) {
      res.status(400).json({ ok: false, error: 'Please enter a valid administrator email address.' });
      return;
    }

    const reqResult = createPasswordResetRequest({ email, portal: 'admin' });
    const configured = Boolean(process.env.RESEND_API_KEY?.trim());

    if (reqResult.matched && reqResult.rawToken && reqResult.email) {
      const resetUrl = `${getAppOrigin(req)}/admin/forgot-password?token=${encodeURIComponent(reqResult.rawToken)}`;
      await sendTransactionalAuthEmail({
        to: reqResult.email,
        subject: 'MeshPilot Administrator Password Recovery',
        text: `Reset your MeshPilot Administrator password using this single-use link (expires in 15 minutes):\n${resetUrl}`,
        html: `<p>Reset your <strong>MeshPilot Administrator</strong> password using this single-use link (valid for 15 minutes):</p><p><a href="${resetUrl}">Reset Administrator Password</a></p>`,
      });

      appendLoginActivityLog({
        uid: reqResult.uid,
        email: reqResult.email,
        portal: 'admin',
        role: 'unknown',
        method: 'password_reset',
        outcome: 'success',
        reason: 'Admin password recovery requested.',
        ip: getClientIp(req),
        userAgent: getClientUserAgent(req),
      });
    }

    res.json({
      ok: true,
      emailDeliveryConfigured: configured,
      message:
        'If an active administrator account matches that email, recovery instructions have been issued.',
    });
  }));

  router.post('/admin/auth/reset-password', strictLimiter, safeRoute((req: Request, res: Response) => {
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    const confirmPassword =
      typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';

    const result = consumePasswordResetToken({
      rawToken: token,
      newPassword,
      confirmPassword,
      portal: 'admin',
    });

    if (!result.ok) {
      res.status(result.statusCode).json({ ok: false, error: result.error });
      return;
    }

    clearAuthCookies(req, res, [ADMIN_SESSION_COOKIE]);
    appendLoginActivityLog({
      uid: result.uid,
      email: result.email || 'unknown',
      portal: 'admin',
      role: 'unknown',
      method: 'password_reset',
      outcome: 'success',
      reason: 'Administrator password updated and sessions invalidated.',
      ip: getClientIp(req),
      userAgent: getClientUserAgent(req),
    });

    res.json({
      ok: true,
      message: 'Administrator password updated and active sessions invalidated.',
    });
  }));

  // --- Login Activity Logs (User self + Admin RBAC) ---
  router.get('/auth/login-logs', requireAuth, safeRoute<AuthRequest>((req: AuthRequest, res: Response) => {
    res.json({ ok: true, logs: getLoginActivityLogs(50, req.user!.uid) });
  }));

  router.get(
    '/admin/auth/login-logs',
    requireAuth,
    requireAdminRole(['super_admin', 'admin']),
    safeRoute<AdminAuthRequest>((req: AdminAuthRequest, res: Response) => {
      const logs = getLoginActivityLogs(250);
      if (req.adminSession!.role === 'admin') {
        const record = resolveAdminRoleRecord(req.user!.uid, req.user!.email);
        const allowed = new Set([...(record?.assignedUserIds ?? []), req.user!.uid]);
        res.json({
          ok: true,
          logs: logs.filter((l) => (l.uid ? allowed.has(l.uid) : false)),
        });
        return;
      }
      res.json({ ok: true, logs });
    })
  );

  // --- User Profile Management & Password Update (Strictly Rejects Privilege Escalation) ---
  router.get('/user/profile', requireAuth, safeRoute<AuthRequest>((req: AuthRequest, res: Response) => {
    const uid = req.user!.uid;
    const email = req.user?.email || '';
    const acc = ensureAccountRecordForIdentity({
      uid,
      email,
      displayName: req.user?.name,
      emailVerified: Boolean(req.user?.email_verified),
      provider: req.cookieSession ? req.cookieSession.provider : 'google',
    });
    const adminRec = resolveAdminRoleRecord(uid, email);
    const role = adminRec && adminRec.status === 'active' ? adminRec.role : 'user';
    const entitlement = resolveEntitlementSnapshot(uid, email);
    res.json({
      ok: true,
      profile: toUserProfileDetails(acc, role),
      user: toAuthSessionUserFromAccount(acc, role),
      entitlement,
    });
  }));

  router.patch('/user/profile', requireAuth, safeRoute<AuthRequest>((req: AuthRequest, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const forbiddenFields = [
      'uid',
      'role',
      'planId',
      'plan',
      'planName',
      'status',
      'accountStatus',
      'subscriptionStatus',
      'badge',
      'paymentStatus',
      'assignedAdminId',
      'internalNotes',
      'source',
      'expiryDate',
      'renewalDate',
      'isPremium',
      'emailVerified',
      'passwordHash',
    ];
    for (const field of forbiddenFields) {
      if (field in body) {
        res.status(403).json({
          ok: false,
          code: 'PRIVILEGE_ESCALATION_BLOCKED',
          error: `Field "${field}" cannot be modified by user profile updates.`,
        });
        return;
      }
    }
    if ('email' in body) {
      const reqEmail = typeof body.email === 'string' ? normalizeEmail(body.email) : '';
      const selfEmail = normalizeEmail(req.user?.email || '');
      if (reqEmail !== selfEmail) {
        res.status(403).json({
          ok: false,
          code: 'PRIVILEGE_ESCALATION_BLOCKED',
          error: 'Email address cannot be modified directly via profile settings.',
        });
        return;
      }
    }

    const result = updateUserProfileAccount({
      uid: req.user!.uid,
      email: req.user?.email || '',
      displayName: req.user?.name,
      emailVerified: Boolean(req.user?.email_verified),
      provider: req.cookieSession ? req.cookieSession.provider : 'google',
      patch: {
        ...(body.displayName !== undefined ? { displayName: String(body.displayName) } : {}),
        ...(body.photoURL !== undefined ? { photoURL: String(body.photoURL ?? '') } : {}),
        ...(body.phone !== undefined ? { phone: String(body.phone ?? '') } : {}),
        ...(body.companyName !== undefined ? { companyName: String(body.companyName ?? '') } : {}),
        ...(body.jobTitle !== undefined ? { jobTitle: String(body.jobTitle ?? '') } : {}),
        ...(body.country !== undefined ? { country: String(body.country ?? '') } : {}),
        ...(body.timezone !== undefined ? { timezone: String(body.timezone ?? '') } : {}),
      },
    });

    if (!result.ok) {
      res.status(result.statusCode).json({ ok: false, error: result.error });
      return;
    }

    const adminRec = resolveAdminRoleRecord(req.user!.uid, req.user?.email);
    const role = adminRec && adminRec.status === 'active' ? adminRec.role : 'user';
    res.json({
      ok: true,
      profile: toUserProfileDetails(result.account, role),
      user: toAuthSessionUserFromAccount(result.account, role),
    });
  }));

  router.post(
    '/user/change-password',
    strictLimiter,
    requireAuth,
    safeRoute<AuthRequest>((req: AuthRequest, res: Response) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
      const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
      const confirmPassword = typeof body.confirmPassword === 'string' ? body.confirmPassword : '';

      const result = changeUserAccountPassword({
        uid: req.user!.uid,
        email: req.user?.email || '',
        currentPassword,
        newPassword,
        confirmPassword,
        req,
      });

      if (!result.ok) {
        res.status(result.statusCode).json({ ok: false, error: result.error });
        return;
      }

      if (req.cookieSession) {
        setAuthCookies(req, res, {
          cookieName: USER_SESSION_COOKIE,
          token: result.cookieToken,
          csrfToken: result.csrfToken,
          maxAgeSeconds: result.maxAgeSeconds,
        });
      }

      appendLoginActivityLog({
        uid: result.account.uid,
        email: result.account.email,
        portal: 'user',
        role: 'user',
        method: 'password_reset',
        outcome: 'success',
        reason: 'Password updated from profile settings; prior sessions revoked.',
        ip: getClientIp(req),
        userAgent: getClientUserAgent(req),
      });

      const adminRec = resolveAdminRoleRecord(req.user!.uid, req.user?.email);
      const role = adminRec && adminRec.status === 'active' ? adminRec.role : 'user';
      res.json({
        ok: true,
        message: 'Password updated successfully. Other active sessions have been signed out.',
        profile: toUserProfileDetails(result.account, role),
        user: toAuthSessionUserFromAccount(result.account, role),
      });
    })
  );

  // --- Cookie-User Workspace Persistence Endpoints (when Firebase client auth is not used) ---
  router.get('/user/workspace', requireAuth, safeRoute<AuthRequest>((req: AuthRequest, res: Response) => {
    const ws = getCookieUserWorkspace(req.user!.uid);
    const entitlement = resolveEntitlementSnapshot(req.user!.uid, req.user?.email || '');
    const nowMs = Date.now();
    const scanCutoffMs = nowMs - Math.max(1, entitlement.features.scanHistoryDays) * 24 * 60 * 60 * 1000;
    const reportRetention = entitlement.features.reportRetentionDays;
    const reportCutoffMs =
      reportRetention > 0 ? nowMs - reportRetention * 24 * 60 * 60 * 1000 : Number.POSITIVE_INFINITY;

    const retainedScans = ws.scans.filter((s) => {
      const ms = typeof s.createdAt === 'string' ? Date.parse(s.createdAt) : Number(s.createdAt) || 0;
      return !ms || ms >= scanCutoffMs;
    });
    const retainedReports =
      entitlement.features.reportsCenterEnabled && reportRetention > 0
        ? ws.reports.filter((r) => {
            const ms = typeof r.createdAt === 'string' ? Date.parse(r.createdAt) : Number(r.createdAt) || 0;
            return !ms || ms >= reportCutoffMs;
          })
        : [];

    res.json({
      ok: true,
      scans: retainedScans,
      reports: retainedReports,
      retention: {
        scanHistoryDays: entitlement.features.scanHistoryDays,
        reportRetentionDays: reportRetention,
        hiddenScansCount: Math.max(0, ws.scans.length - retainedScans.length),
      },
    });
  }));

  router.post('/user/scans', requireAuth, safeRoute<AuthRequest>((req: AuthRequest, res: Response) => {
    const scan = req.body?.scan as ScanRecord | undefined;
    if (!scan || typeof scan.id !== 'string' || !scan.tool || !scan.target) {
      res.status(400).json({ ok: false, error: 'Valid scan payload is required.' });
      return;
    }
    saveCookieUserScan(req.user!.uid, {
      ...scan,
      userId: req.user!.uid,
      createdAt: scan.createdAt || new Date().toISOString(),
    });
    res.json({ ok: true });
  }));

  router.delete('/user/scans/:scanId', requireAuth, safeRoute<AuthRequest>((req: AuthRequest, res: Response) => {
    deleteCookieUserScan(req.user!.uid, String(req.params.scanId || ''));
    res.json({ ok: true });
  }));

  router.post('/user/reports', requireAuth, safeRoute<AuthRequest>((req: AuthRequest, res: Response) => {
    const entitlement = resolveEntitlementSnapshot(req.user!.uid, req.user?.email || '');
    if (!entitlement.features.reportsCenterEnabled) {
      res.status(403).json({
        ok: false,
        code: 'REPORTS_LOCKED',
        error: `Report archiving is not permitted on the "${entitlement.plan.name}" plan.`,
      });
      return;
    }
    const report = req.body?.report as ReportRecord | undefined;
    if (!report || typeof report.id !== 'string' || !report.tool || !report.target) {
      res.status(400).json({ ok: false, error: 'Valid report payload is required.' });
      return;
    }
    saveCookieUserReport(req.user!.uid, {
      ...report,
      userId: req.user!.uid,
      createdAt: report.createdAt || new Date().toISOString(),
    });
    res.json({ ok: true });
  }));

  router.delete('/user/reports/:reportId', requireAuth, safeRoute<AuthRequest>((req: AuthRequest, res: Response) => {
    deleteCookieUserReport(req.user!.uid, String(req.params.reportId || ''));
    res.json({ ok: true });
  }));

  return router;
}
