import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import {
  authenticateAdminLogin,
  confirmTotpEnrollment,
  generateTotpEnrollment,
  isAdminTotpEnabled,
  isPasscodeConfigured,
  requireAdminRole,
  resetAdminTotp,
  rotateAdminPasscode,
  type AdminAuthRequest,
} from './adminAuth.ts';
import {
  getApiUsageLogs,
  getPublicSystemStatus,
  getRuntimeState,
  persistRuntimeState,
  recordProcessedWebhookEvent,
  removeAdminDirectoryEntry,
  resolveAdminRoleRecord,
  ROOT_SUPER_ADMIN_EMAIL,
  setUserDisabledState,
  setUserSuspendedState,
  updateSystemSettingsRuntime,
  upsertAdminDirectoryEntry,
} from './runtimeStore.ts';
import {
  ADMIN_SESSION_COOKIE,
  appendLoginActivityLog,
  createServerSession,
  getAllAuthAccounts,
  getClientIp,
  getClientUserAgent,
  getEffectiveAccountStatus,
  revokeAllSessionsForUid,
  setAuthCookies,
  updateAccountStatus,
  upsertGoogleAccount,
} from '../auth/authService.ts';
import {
  getActiveGeekflareApiKey,
  getGeekflareConfigStatus,
  runWithScanTelemetryContext,
  setRuntimeGeekflareApiKey,
} from '../lib/geekflareClient.ts';
import { isGeminiConfigured } from '../services/geminiService.ts';
import { getReportEngineMetrics } from '../reports/reportJobManager.ts';
import { generateReportArtifact } from '../reports/reportGenerator.ts';
import { runDnsScan } from '../services/dnsService.ts';
import { runSiteStatusScan } from '../services/siteStatusService.ts';
import { runRedirectScan } from '../services/redirectService.ts';
import { runBrokenLinkScan } from '../services/brokenLinkService.ts';
import { runPortScan } from '../services/portScannerService.ts';
import { runTlsScan } from '../services/tlsService.ts';
import { runPingScan } from '../services/pingService.ts';
import { runLoadTimeScan } from '../services/loadTimeService.ts';
import { logger } from '../lib/logger.ts';
import type {
  AdminRole,
  CouponCodeRecord,
  NormalizedScanResult,
  PricingPlan,
  ReportFormat,
  ScanAdvancedOptions,
  ScanExecutionResponse,
  ScanToolId,
  SubscriptionStatus,
  SystemHealthSnapshot,
} from '../../shared/types.ts';

interface PendingServerInvite {
  email: string;
  displayName: string;
  role: AdminRole;
  assignedUserIds: string[];
  createdAt: string;
}

const pendingServerInvites = new Map<string, PendingServerInvite>();

const VALID_TOOLS = new Set<ScanToolId>([
  'dns',
  'status',
  'redirect',
  'brokenlink',
  'openport',
  'tls',
  'ping',
  'loadtime',
]);

async function probeGeekflareLive(): Promise<{
  reachable: boolean;
  message: string;
  latencyMs: number | null;
}> {
  const key = getActiveGeekflareApiKey();
  if (!key) {
    return {
      reachable: false,
      message: 'GEEKFLARE_API_KEY is not configured in server secrets or runtime key override.',
      latencyMs: null,
    };
  }
  const start = Date.now();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch('https://api.geekflare.com/dnsrecord', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': key,
      },
      body: JSON.stringify({ url: 'example.com' }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    const latencyMs = Date.now() - start;
    return {
      reachable: res.ok,
      message: res.ok
        ? `Live Geekflare API connection verified (${latencyMs} ms).`
        : `Geekflare returned HTTP ${res.status}. Verify API key validity and credit quota.`,
      latencyMs,
    };
  } catch (err) {
    return {
      reachable: false,
      message: err instanceof Error ? `Probe failed: ${err.message}` : 'Connection probe failed.',
      latencyMs: Date.now() - start,
    };
  }
}

export function createAdminAndPlatformRouter(): Router {
  const router = express.Router();

  // --- Public Platform Status (safe non-sensitive config for Maintenance Gate) ---
  router.get('/public/status', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      status: getPublicSystemStatus(),
    });
  });

  // --- Backend Coupon Validation (Authenticated customers) ---
  router.post('/coupons/validate', requireAuth, (req: AuthRequest, res: Response) => {
    const code = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
    const planId = typeof req.body?.planId === 'string' ? req.body.planId.trim() : '';
    const purchaseAmountInr = Number(req.body?.purchaseAmountInr ?? 0);

    if (!code) {
      res.status(400).json({ ok: false, error: 'Coupon code is required.' });
      return;
    }

    const coupon = Object.values(getRuntimeState().coupons).find(
      (c) => c.code.toUpperCase() === code
    );
    if (!coupon) {
      res.status(404).json({ ok: false, error: 'Coupon code not found.' });
      return;
    }
    if (!coupon.active) {
      res.status(400).json({ ok: false, error: 'Coupon code is currently inactive.' });
      return;
    }
    if (coupon.expiresAt && Date.parse(coupon.expiresAt) < Date.now()) {
      res.status(400).json({ ok: false, error: 'Coupon code has expired.' });
      return;
    }
    if (coupon.redemptionCount >= coupon.maxRedemptions) {
      res.status(400).json({ ok: false, error: 'Coupon redemption limit has been reached.' });
      return;
    }
    if (
      coupon.applicablePlanIds.length > 0 &&
      planId &&
      !coupon.applicablePlanIds.includes(planId)
    ) {
      res.status(400).json({ ok: false, error: 'Coupon is not valid for the selected plan.' });
      return;
    }
    if (Number.isFinite(purchaseAmountInr) && purchaseAmountInr < coupon.minPurchaseInr) {
      res.status(400).json({
        ok: false,
        error: `Minimum purchase of ₹${coupon.minPurchaseInr} required for this coupon.`,
      });
      return;
    }

    const discountAmountInr =
      coupon.discountType === 'percentage'
        ? Math.round((Math.max(0, purchaseAmountInr) * coupon.discountValue) / 100)
        : Math.min(Math.max(0, purchaseAmountInr), coupon.discountValue);

    res.json({
      ok: true,
      valid: true,
      coupon: {
        id: coupon.id,
        code: coupon.code,
        discountType: coupon.discountType,
        discountValue: coupon.discountValue,
      },
      discountAmountInr,
      finalAmountInr: Math.max(0, purchaseAmountInr - discountAmountInr),
    });
  });

  // --- Razorpay Webhook Verification (strict HMAC-SHA256 + idempotency) ---
  router.post('/webhooks/razorpay', (req: Request, res: Response) => {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
    if (!secret) {
      res.status(503).json({
        ok: false,
        error: 'RAZORPAY_WEBHOOK_SECRET is not configured on this server.',
      });
      return;
    }

    const signature = req.headers['x-razorpay-signature'];
    if (typeof signature !== 'string' || !signature.trim()) {
      res.status(401).json({ ok: false, error: 'Missing x-razorpay-signature header.' });
      return;
    }

    const rawBody =
      typeof (req as Request & { rawBody?: string }).rawBody === 'string'
        ? (req as Request & { rawBody?: string }).rawBody!
        : JSON.stringify(req.body ?? {});

    const expectedSig = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    const providedBuf = Buffer.from(signature.trim());
    const expectedBuf = Buffer.from(expectedSig);

    if (
      providedBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(providedBuf, expectedBuf)
    ) {
      logger.warn('Rejected Razorpay webhook with invalid HMAC signature');
      res.status(401).json({ ok: false, error: 'Invalid webhook signature.' });
      return;
    }

    const eventIdHeader = req.headers['x-razorpay-event-id'];
    const eventId =
      typeof eventIdHeader === 'string' && eventIdHeader.trim()
        ? eventIdHeader.trim()
        : crypto.createHash('sha256').update(rawBody).digest('hex');

    if (!recordProcessedWebhookEvent(eventId)) {
      res.json({ ok: true, idempotentDuplicate: true, eventId });
      return;
    }

    const eventType = typeof req.body?.event === 'string' ? req.body.event : 'unknown';
    logger.info('Verified Razorpay webhook event processed', { eventId, eventType });
    res.json({ ok: true, verified: true, eventId, eventType });
  });

  // --- Admin Auth & Session Routes ---
  router.get('/admin/auth/status', requireAuth, (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const user = req.user!;
      const email = (user.email || '').toLowerCase();
      const record = resolveAdminRoleRecord(user.uid, email);
      const pendingInvite = pendingServerInvites.get(email);

      const authorized = Boolean((record && record.status === 'active') || pendingInvite);
      const role = record?.role ?? pendingInvite?.role ?? null;

      res.json({
        ok: true,
        authorized,
        uid: user.uid,
        email,
        role,
        accountStatus: record?.status ?? (pendingInvite ? 'active' : 'unauthorized'),
        passcodeConfigured: isPasscodeConfigured(),
        isRootSuperAdmin: email === ROOT_SUPER_ADMIN_EMAIL,
        twoFactorEnabled: isAdminTotpEnabled(user.uid),
        twoFactorRequired: Boolean(getRuntimeState().settings.requireAdmin2FA),
        hasPendingInvite: Boolean(pendingInvite),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/admin/auth/session', requireAuth, (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const user = req.user!;
      const email = (user.email || '').toLowerCase();
      const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
      const setupPasscode =
        typeof req.body?.setupPasscode === 'string' ? req.body.setupPasscode : undefined;
      const totpCode = typeof req.body?.totpCode === 'string' ? req.body.totpCode : undefined;
      const rememberMe = Boolean(req.body?.rememberMe);
      const ip = getClientIp(req);
      const ua = getClientUserAgent(req);

      // If user has a verified pending invite created by Super Admin, promote into server directory
      const invite = pendingServerInvites.get(email);
      if (invite && !resolveAdminRoleRecord(user.uid, email)) {
        upsertAdminDirectoryEntry({
          uid: user.uid,
          email,
          displayName: invite.displayName || user.name || email.split('@')[0],
          role: invite.role,
          status: 'active',
          assignedUserIds: invite.assignedUserIds,
        });
        pendingServerInvites.delete(email);
      }

      const result = authenticateAdminLogin({
        uid: user.uid,
        email,
        passcode,
        setupPasscode,
        totpCode,
        rememberMe,
      });

      if (!result.ok) {
        appendLoginActivityLog({
          uid: user.uid,
          email,
          portal: 'admin',
          role: 'unknown',
          method: 'google',
          outcome: 'failure',
          reason: result.error,
          ip,
          userAgent: ua,
        });
        res.status(result.statusCode).json({
          ok: false,
          error: result.error,
          requiresTotp: result.requiresTotp ?? false,
          needsInitialSetup: result.needsInitialSetup ?? false,
        });
        return;
      }

      upsertGoogleAccount({
        uid: user.uid,
        email,
        displayName: user.name || email.split('@')[0],
        emailVerified: Boolean(user.email_verified),
      });

      const { cookieToken, csrfToken, maxAgeSeconds } = createServerSession({
        uid: user.uid,
        email,
        displayName: user.name || email.split('@')[0],
        portal: 'admin',
        role: result.role,
        provider: 'google',
        rememberMe,
        req,
      });

      setAuthCookies(req, res, {
        cookieName: ADMIN_SESSION_COOKIE,
        token: cookieToken,
        csrfToken,
        maxAgeSeconds,
      });

      appendLoginActivityLog({
        uid: user.uid,
        email,
        portal: 'admin',
        role: result.role,
        method: 'google',
        outcome: 'success',
        ip,
        userAgent: ua,
      });

      res.json({
        ok: true,
        authenticated: true,
        sessionToken: result.sessionToken,
        role: result.role,
        email,
        uid: user.uid,
        displayName: user.name || email.split('@')[0],
        passcodeConfigured: true,
        twoFactorRequired: Boolean(getRuntimeState().settings.requireAdmin2FA),
        twoFactorEnabled: result.twoFactorEnabled,
        expiresAt: result.expiresAt,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/admin/auth/2fa/enroll',
    requireAuth,
    requireAdminRole(['super_admin', 'admin', 'support_admin']),
    (req: AdminAuthRequest, res: Response, next: NextFunction) => {
      try {
        const uid = req.user!.uid;
        const email = req.user!.email || 'admin@meshpilot.io';
        const enrollment = generateTotpEnrollment(uid, email);
        res.json({
          ok: true,
          secretBase32: enrollment.secretBase32,
          otpAuthUri: enrollment.otpAuthUri,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/admin/auth/2fa/verify',
    requireAuth,
    requireAdminRole(['super_admin', 'admin', 'support_admin']),
    (req: AdminAuthRequest, res: Response, next: NextFunction) => {
      try {
        const code = typeof req.body?.code === 'string' ? req.body.code : '';
        const verified = confirmTotpEnrollment(req.user!.uid, code);
        if (!verified) {
          res.status(400).json({ ok: false, error: 'Invalid 6-digit authenticator code.' });
          return;
        }
        res.json({ ok: true, twoFactorEnabled: true });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/admin/auth/2fa/reset',
    requireAuth,
    requireAdminRole(['super_admin']),
    (req: AdminAuthRequest, res: Response, next: NextFunction) => {
      try {
        const targetUid = typeof req.body?.targetUid === 'string' ? req.body.targetUid.trim() : '';
        if (!targetUid) {
          res.status(400).json({ ok: false, error: 'targetUid is required.' });
          return;
        }
        resetAdminTotp(targetUid);
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/admin/auth/passcode/rotate',
    requireAuth,
    requireAdminRole(['super_admin']),
    (req: AdminAuthRequest, res: Response) => {
      const newPasscode = typeof req.body?.newPasscode === 'string' ? req.body.newPasscode : '';
      try {
        rotateAdminPasscode(newPasscode);
        res.json({ ok: true });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Unable to rotate passcode.',
        });
      }
    }
  );

  // --- Admin Directory & Invite Synchronization (Super Admin only) ---
  router.post(
    '/admin/directory/sync',
    requireAuth,
    requireAdminRole(['super_admin']),
    (req: AdminAuthRequest, res: Response) => {
      const action = typeof req.body?.action === 'string' ? req.body.action : 'upsert';
      const uid = typeof req.body?.uid === 'string' ? req.body.uid.trim() : '';
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const displayName =
        typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : 'Admin';
      const role = req.body?.role as AdminRole;
      const status = req.body?.status === 'suspended' ? 'suspended' : 'active';
      const assignedUserIds = Array.isArray(req.body?.assignedUserIds)
        ? req.body.assignedUserIds.filter((v: unknown): v is string => typeof v === 'string')
        : [];

      if (!uid) {
        res.status(400).json({ ok: false, error: 'Admin UID is required.' });
        return;
      }
      if (action === 'remove') {
        if (uid === req.user!.uid) {
          res.status(400).json({ ok: false, error: 'Cannot remove your own active admin record.' });
          return;
        }
        removeAdminDirectoryEntry(uid);
        res.json({ ok: true });
        return;
      }
      if (!email || !['super_admin', 'admin', 'support_admin'].includes(role)) {
        res.status(400).json({ ok: false, error: 'Valid email and RBAC role are required.' });
        return;
      }
      upsertAdminDirectoryEntry({
        uid,
        email,
        displayName,
        role,
        status,
        assignedUserIds: assignedUserIds.slice(0, 100),
      });
      res.json({ ok: true });
    }
  );

  router.post(
    '/admin/directory/invites',
    requireAuth,
    requireAdminRole(['super_admin']),
    (req: AdminAuthRequest, res: Response) => {
      const action = typeof req.body?.action === 'string' ? req.body.action : 'upsert';
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const displayName =
        typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : 'Administrator';
      const role = req.body?.role as AdminRole;
      const assignedUserIds = Array.isArray(req.body?.assignedUserIds)
        ? req.body.assignedUserIds.filter((v: unknown): v is string => typeof v === 'string')
        : [];

      if (!email) {
        res.status(400).json({ ok: false, error: 'Invite email is required.' });
        return;
      }
      if (action === 'revoke') {
        pendingServerInvites.delete(email);
        res.json({ ok: true });
        return;
      }
      if (!['super_admin', 'admin', 'support_admin'].includes(role)) {
        res.status(400).json({ ok: false, error: 'Invalid admin role.' });
        return;
      }
      pendingServerInvites.set(email, {
        email,
        displayName,
        role,
        assignedUserIds: assignedUserIds.slice(0, 100),
        createdAt: new Date().toISOString(),
      });
      res.json({ ok: true });
    }
  );

  // --- Super Admin API Management (Geekflare Key Config + Telemetry Logs) ---
  router.get(
    '/admin/api-config/status',
    requireAuth,
    requireAdminRole(['super_admin']),
    (_req: AdminAuthRequest, res: Response) => {
      const gf = getGeekflareConfigStatus();
      const logs = getApiUsageLogs(250);
      const totalCalls = logs.length;
      const failedCalls = logs.filter((l) => l.status === 'failed').length;
      const totalCreditsUsed = logs.reduce((acc, l) => acc + (l.creditsUsed || 0), 0);
      const avgLatencyMs =
        totalCalls > 0
          ? Math.round(logs.reduce((acc, l) => acc + (l.durationMs || 0), 0) / totalCalls)
          : 0;
      const latestWithBalance = logs.find((l) => typeof l.creditsRemaining === 'number');

      res.json({
        ok: true,
        geekflareConfigured: gf.configured,
        geekflareMaskedKey: gf.maskedKey,
        geekflareSource: gf.source,
        summary: {
          totalCalls,
          successfulCalls: totalCalls - failedCalls,
          failedCalls,
          totalCreditsUsed,
          avgLatencyMs,
          lastCreditsRemaining: latestWithBalance?.creditsRemaining ?? null,
        },
        logs,
      });
    }
  );

  router.post(
    '/admin/api-config/key',
    requireAuth,
    requireAdminRole(['super_admin']),
    (req: AdminAuthRequest, res: Response) => {
      const apiKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : null;
      const clearOverride = req.body?.clearOverride === true;
      try {
        setRuntimeGeekflareApiKey(clearOverride ? null : apiKey);
        const status = getGeekflareConfigStatus();
        logger.info('Super Admin updated runtime Geekflare API key configuration', {
          by: req.user?.email,
          source: status.source,
        });
        res.json({
          ok: true,
          geekflareConfigured: status.configured,
          geekflareMaskedKey: status.maskedKey,
          geekflareSource: status.source,
        });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Invalid API key format.',
        });
      }
    }
  );

  router.post(
    '/admin/api-config/test',
    requireAuth,
    requireAdminRole(['super_admin']),
    async (_req: AdminAuthRequest, res: Response) => {
      const probe = await probeGeekflareLive();
      res.json({
        ok: true,
        reachable: probe.reachable,
        message: probe.message,
        latencyMs: probe.latencyMs,
      });
    }
  );

  // --- User Suspension/Status Sync & Server Account Directory ---
  router.get(
    '/admin/users/directory',
    requireAuth,
    requireAdminRole(['super_admin', 'admin', 'support_admin']),
    (req: AdminAuthRequest, res: Response) => {
      const role = req.adminSession!.role;
      const callerRecord = resolveAdminRoleRecord(req.user!.uid, req.user!.email);
      const all = getAllAuthAccounts().map((acc) => ({
        uid: acc.uid,
        email: acc.email,
        displayName: acc.displayName,
        status: getEffectiveAccountStatus(acc.uid, acc),
        emailVerified: acc.emailVerified,
        createdAt: acc.createdAt,
        updatedAt: acc.updatedAt,
      }));
      if (role === 'admin') {
        const allowed = new Set(callerRecord?.assignedUserIds ?? []);
        res.json({ ok: true, users: all.filter((u) => allowed.has(u.uid)) });
        return;
      }
      res.json({ ok: true, users: all });
    }
  );

  router.post(
    '/admin/users/:uid/suspension',
    requireAuth,
    requireAdminRole(['super_admin', 'admin']),
    (req: AdminAuthRequest, res: Response) => {
      const targetUid = String(req.params.uid || '').trim();
      const explicitStatus = req.body?.status as 'active' | 'suspended' | 'disabled' | undefined;
      const suspended =
        explicitStatus !== undefined ? explicitStatus === 'suspended' : Boolean(req.body?.suspended);
      const disabled = explicitStatus === 'disabled';

      if (!targetUid) {
        res.status(400).json({ ok: false, error: 'Target user UID is required.' });
        return;
      }
      if (targetUid === req.user!.uid && (suspended || disabled)) {
        res.status(400).json({ ok: false, error: 'Administrators cannot suspend or disable themselves.' });
        return;
      }

      const role = req.adminSession!.role;
      if (role === 'admin') {
        const record = resolveAdminRoleRecord(req.user!.uid, req.user!.email);
        if (!record || !record.assignedUserIds.includes(targetUid)) {
          res.status(403).json({
            ok: false,
            error: 'Admins may only suspend or reactivate explicitly assigned users.',
          });
          return;
        }
      }

      const nextStatus = disabled ? 'disabled' : suspended ? 'suspended' : 'active';
      setUserSuspendedState(targetUid, suspended);
      setUserDisabledState(targetUid, disabled);
      updateAccountStatus(targetUid, nextStatus);
      if (nextStatus !== 'active') {
        revokeAllSessionsForUid(targetUid);
      }
      res.json({ ok: true, uid: targetUid, suspended, status: nextStatus });
    }
  );

  // --- Plans, Subscriptions, and Coupons Backend Sync ---
  router.post(
    '/admin/plans/sync',
    requireAuth,
    requireAdminRole(['super_admin']),
    (req: AdminAuthRequest, res: Response) => {
      const plans = Array.isArray(req.body?.plans) ? (req.body.plans as PricingPlan[]) : [];
      const state = getRuntimeState();
      const nextMap: Record<string, PricingPlan> = {};
      for (const p of plans) {
        if (p && typeof p.id === 'string') {
          nextMap[p.id] = p;
        }
      }
      state.plans = nextMap;
      persistRuntimeState();
      res.json({ ok: true, count: Object.keys(nextMap).length });
    }
  );

  router.post(
    '/admin/subscriptions/sync',
    requireAuth,
    requireAdminRole(['super_admin', 'admin']),
    (req: AdminAuthRequest, res: Response) => {
      const userId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
      const planId = typeof req.body?.planId === 'string' ? req.body.planId.trim() : '';
      const planName = typeof req.body?.planName === 'string' ? req.body.planName.trim() : '';
      const status = req.body?.status as SubscriptionStatus;
      const renewalDate = typeof req.body?.renewalDate === 'string' ? req.body.renewalDate : '';

      if (!userId || !planId || !status) {
        res.status(400).json({ ok: false, error: 'userId, planId, and status are required.' });
        return;
      }
      if (req.adminSession!.role === 'admin') {
        const record = resolveAdminRoleRecord(req.user!.uid, req.user!.email);
        if (!record || !record.assignedUserIds.includes(userId)) {
          res.status(403).json({
            ok: false,
            error: 'Admins may only manage subscriptions for assigned users.',
          });
          return;
        }
      }

      const state = getRuntimeState();
      state.userSubscriptions[userId] = { planId, planName, status, renewalDate };
      persistRuntimeState();
      res.json({ ok: true });
    }
  );

  router.post(
    '/admin/coupons/sync',
    requireAuth,
    requireAdminRole(['super_admin']),
    (req: AdminAuthRequest, res: Response) => {
      const coupons = Array.isArray(req.body?.coupons)
        ? (req.body.coupons as CouponCodeRecord[])
        : [];
      const state = getRuntimeState();
      const nextMap: Record<string, CouponCodeRecord> = {};
      for (const c of coupons) {
        if (c && typeof c.id === 'string') {
          nextMap[c.id] = c;
        }
      }
      state.coupons = nextMap;
      persistRuntimeState();
      res.json({ ok: true, count: Object.keys(nextMap).length });
    }
  );

  // --- Global Settings (Super Admin only) ---
  router.get(
    '/admin/settings',
    requireAuth,
    requireAdminRole(['super_admin']),
    (_req: AdminAuthRequest, res: Response) => {
      res.json({ ok: true, settings: getRuntimeState().settings });
    }
  );

  router.put(
    '/admin/settings',
    requireAuth,
    requireAdminRole(['super_admin']),
    (req: AdminAuthRequest, res: Response) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const updated = updateSystemSettingsRuntime(
        {
          ...(typeof body.platformName === 'string' ? { platformName: body.platformName.slice(0, 64) } : {}),
          ...(typeof body.supportEmail === 'string' ? { supportEmail: body.supportEmail.slice(0, 320) } : {}),
          ...(typeof body.brandTagline === 'string' ? { brandTagline: body.brandTagline.slice(0, 160) } : {}),
          ...(typeof body.registrationEnabled === 'boolean' ? { registrationEnabled: body.registrationEnabled } : {}),
          ...(typeof body.maintenanceMode === 'boolean' ? { maintenanceMode: body.maintenanceMode } : {}),
          ...(typeof body.maintenanceMessage === 'string' ? { maintenanceMessage: body.maintenanceMessage.slice(0, 500) } : {}),
          ...(typeof body.enforceEmailVerification === 'boolean' ? { enforceEmailVerification: body.enforceEmailVerification } : {}),
          ...(typeof body.requireAdmin2FA === 'boolean' ? { requireAdmin2FA: body.requireAdmin2FA } : {}),
          ...(typeof body.sessionTimeoutMinutes === 'number'
            ? { sessionTimeoutMinutes: Math.max(5, Math.min(1440, Math.round(body.sessionTimeoutMinutes))) }
            : {}),
          ...(typeof body.maxFailedLogins === 'number'
            ? { maxFailedLogins: Math.max(3, Math.min(20, Math.round(body.maxFailedLogins))) }
            : {}),
          ...(typeof body.defaultApiTimeoutMs === 'number'
            ? { defaultApiTimeoutMs: Math.max(5000, Math.min(120000, Math.round(body.defaultApiTimeoutMs))) }
            : {}),
          ...(typeof body.reportRetentionDays === 'number'
            ? { reportRetentionDays: Math.max(7, Math.min(3650, Math.round(body.reportRetentionDays))) }
            : {}),
          ...(Array.isArray(body.defaultReportFormats)
            ? {
                defaultReportFormats: body.defaultReportFormats.filter(
                  (f): f is ReportFormat => f === 'pdf' || f === 'csv' || f === 'json'
                ),
              }
            : {}),
          ...(typeof body.emailAlertsEnabled === 'boolean' ? { emailAlertsEnabled: body.emailAlertsEnabled } : {}),
          ...(typeof body.downtimeAlertsEnabled === 'boolean' ? { downtimeAlertsEnabled: body.downtimeAlertsEnabled } : {}),
          ...(typeof body.tlsExpiryWarningDays === 'number'
            ? { tlsExpiryWarningDays: Math.max(1, Math.min(180, Math.round(body.tlsExpiryWarningDays))) }
            : {}),
          ...(typeof body.dnsChangeAlertsEnabled === 'boolean' ? { dnsChangeAlertsEnabled: body.dnsChangeAlertsEnabled } : {}),
          ...(typeof body.brokenLinkAlertsEnabled === 'boolean' ? { brokenLinkAlertsEnabled: body.brokenLinkAlertsEnabled } : {}),
          ...(typeof body.scanFailureAlertsEnabled === 'boolean' ? { scanFailureAlertsEnabled: body.scanFailureAlertsEnabled } : {}),
          ...(typeof body.scheduledScanAlertsEnabled === 'boolean' ? { scheduledScanAlertsEnabled: body.scheduledScanAlertsEnabled } : {}),
        },
        req.user!.email || ROOT_SUPER_ADMIN_EMAIL
      );
      res.json({ ok: true, settings: updated });
    }
  );

  // --- System Health Snapshot ---
  router.get(
    '/admin/health',
    requireAuth,
    requireAdminRole(['super_admin', 'admin']),
    async (req: AdminAuthRequest, res: Response) => {
      const gf = getGeekflareConfigStatus();
      const mem = process.memoryUsage();
      const state = getRuntimeState();
      const reportStats = getReportEngineMetrics();

      let geekflareReachable: boolean | null = null;
      let geekflareReachabilityMessage: string | null = null;
      if (req.query.probe === 'true') {
        const probe = await probeGeekflareLive();
        geekflareReachable = probe.reachable;
        geekflareReachabilityMessage = probe.message;
      }

      const recentApiErrors = getApiUsageLogs(100)
        .filter((l) => l.status === 'failed')
        .slice(0, 15);

      const snapshot: SystemHealthSnapshot = {
        backendHealthy: true,
        uptimeSeconds: Math.round(process.uptime()),
        nodeVersion: process.version,
        memoryRssMb: Math.round(mem.rss / (1024 * 1024)),
        heapUsedMb: Math.round(mem.heapUsed / (1024 * 1024)),
        geekflareConfigured: gf.configured,
        geekflareMaskedKey: gf.maskedKey,
        geekflareSource: gf.source,
        geekflareReachable,
        geekflareReachabilityMessage,
        geminiConfigured: isGeminiConfigured(),
        razorpayConfigured: Boolean(process.env.RAZORPAY_KEY_ID?.trim()),
        razorpayWebhookConfigured: Boolean(process.env.RAZORPAY_WEBHOOK_SECRET?.trim()),
        reportEngine: {
          status: 'healthy',
          activeJobs: reportStats.activeJobs,
          completedJobsInMemory: reportStats.completedJobsInMemory,
          retentionDays: state.settings.reportRetentionDays,
        },
        maintenanceMode: Boolean(state.settings.maintenanceMode),
        registrationEnabled: Boolean(state.settings.registrationEnabled),
        recentApiErrors,
        serverTimestamp: new Date().toISOString(),
      };

      res.json({ ok: true, health: snapshot });
    }
  );

  // --- Authorized Scan Retry (never bypasses SSRF guard or openport authorization check) ---
  router.post(
    '/admin/scans/retry',
    requireAuth,
    requireAdminRole(['super_admin', 'admin']),
    async (req: AdminAuthRequest, res: Response, next: NextFunction) => {
      try {
        const tool = req.body?.tool as ScanToolId;
        const target = typeof req.body?.target === 'string' ? req.body.target.trim() : '';
        const ownerUserId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
        const authorizationConfirmed = req.body?.authorizationConfirmed === true;
        const options = (req.body?.options ?? {}) as ScanAdvancedOptions;

        if (!VALID_TOOLS.has(tool) || !target || !ownerUserId) {
          res.status(400).json({
            ok: false,
            error: 'Valid tool, target, and owning userId are required to retry a scan.',
          });
          return;
        }

        if (req.adminSession!.role === 'admin') {
          const record = resolveAdminRoleRecord(req.user!.uid, req.user!.email);
          if (!record || !record.assignedUserIds.includes(ownerUserId)) {
            res.status(403).json({
              ok: false,
              error: 'Admins may only retry scans belonging to assigned users.',
            });
            return;
          }
        }

        const executeRetry = (): Promise<ScanExecutionResponse> => {
          switch (tool) {
            case 'dns':
              return runDnsScan(target, options);
            case 'status':
              return runSiteStatusScan(target, options);
            case 'redirect':
              return runRedirectScan(target, options);
            case 'brokenlink':
              return runBrokenLinkScan(target, options);
            case 'openport':
              return runPortScan(target, authorizationConfirmed, options);
            case 'tls':
              return runTlsScan(target, options);
            case 'ping':
              return runPingScan(target, options);
            case 'loadtime':
              return runLoadTimeScan(target, options);
          }
        };

        const result = await runWithScanTelemetryContext(
          {
            userId: ownerUserId,
            userEmail: req.user!.email,
            tool,
            target,
          },
          executeRetry
        );

        res.json({ ok: true, result });
      } catch (err) {
        next(err);
      }
    }
  );

  // --- Admin Authorized Report Export Download ---
  router.post(
    '/admin/reports/download',
    requireAuth,
    requireAdminRole(['super_admin', 'admin']),
    async (req: AdminAuthRequest, res: Response, next: NextFunction) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const scanId = typeof body.scanId === 'string' ? body.scanId.trim() : '';
        const tool = body.tool as ScanToolId;
        const target = typeof body.target === 'string' ? body.target.trim() : '';
        const summary = typeof body.summary === 'string' ? body.summary : '';
        const durationMs = typeof body.durationMs === 'number' ? body.durationMs : 0;
        const scanTimestamp =
          typeof body.scanTimestamp === 'string' ? body.scanTimestamp : new Date().toISOString();
        const format = (typeof body.format === 'string' ? body.format.toLowerCase() : 'pdf') as ReportFormat;
        const normalized = body.normalized as NormalizedScanResult | undefined;
        const aiAnalysis = typeof body.aiAnalysis === 'string' ? body.aiAnalysis : undefined;

        if (!scanId || !VALID_TOOLS.has(tool) || !target || !normalized || normalized.kind !== tool) {
          res.status(400).json({ ok: false, error: 'Invalid report payload.' });
          return;
        }
        if (format !== 'pdf' && format !== 'csv' && format !== 'json') {
          res.status(400).json({ ok: false, error: 'Invalid report format.' });
          return;
        }

        const artifact = await generateReportArtifact(
          {
            scanId,
            tool,
            toolTitle: tool.toUpperCase(),
            target,
            summary,
            durationMs,
            scanTimestamp,
            normalized,
            aiAnalysis,
          },
          format
        );

        res.setHeader('Content-Type', artifact.mimeType);
        res.setHeader('Content-Disposition', `attachment; filename="${artifact.fileName}"`);
        res.setHeader('Content-Length', String(artifact.buffer.byteLength));
        res.send(artifact.buffer);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
