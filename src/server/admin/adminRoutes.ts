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
  resolveEffectiveCmsPermissions,
  ROOT_SUPER_ADMIN_EMAIL,
  sanitizeCmsPermissions,
  sanitizeMaintenanceServiceStatuses,
  sanitizeMaintenanceSupportUrl,
  setUserDisabledState,
  setUserSuspendedState,
  updateSystemSettingsRuntime,
  upsertAdminDirectoryEntry,
} from './runtimeStore.ts';
import { checkPublicCmsRateLimit, isHoneypotTriggered } from '../cms/cmsService.ts';
import { CONTACT_INQUIRY_CATEGORIES } from '../../shared/cmsDefaults.ts';
import {
  ADMIN_SESSION_COOKIE,
  appendLoginActivityLog,
  createServerSession,
  deleteCookieReportAdmin,
  deleteCookieScanAdmin,
  getAllAuthAccounts,
  getAllCookieReportsAdmin,
  getAllCookieScansAdmin,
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
import {
  SubscriptionPolicyError,
  appendServerAuditLog,
  assignSubscriptionByAdmin,
  ensureUserSubscription,
  processVerifiedRazorpayWebhookEvent,
  recordAdminPaymentRefundOnServer,
  upsertServerPlan,
} from '../subscriptions/subscriptionService.ts';
import { resolvePlanDefaults } from '../../shared/subscriptionPlans.ts';
import type {
  AdminInviteRecord,
  AdminRole,
  AdminUserRecord,
  AnnouncementRecord,
  ApiUsageSummary,
  ContactInquiryCategory,
  ContactSubmission,
  CouponCodeRecord,
  NormalizedScanResult,
  PricingPlan,
  ReportFormat,
  ScanAdvancedOptions,
  ScanExecutionResponse,
  ScanToolId,
  SubscriptionStatus,
  SupportTicketRecord,
  SupportTicketReplyRecord,
  SystemHealthSnapshot,
  TicketPriority,
  TicketStatus,
} from '../../shared/types.ts';

const VALID_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_TICKET_CATEGORIES = new Set<SupportTicketRecord['category']>([
  'Technical',
  'Billing',
  'Security',
  'API',
  'Account',
]);
const VALID_TICKET_PRIORITIES = new Set<TicketPriority>(['Low', 'Medium', 'High', 'Urgent']);
const VALID_TICKET_STATUSES = new Set<TicketStatus>([
  'Open',
  'In Progress',
  'Waiting for Customer',
  'Resolved',
  'Closed',
]);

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
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.json({
      ok: true,
      status: getPublicSystemStatus(),
    });
  });

  // --- Public Contact Inquiry Submission ---
  const validContactCategories = new Set<ContactInquiryCategory>(CONTACT_INQUIRY_CATEGORIES);
  router.post('/public/contact', (req: Request, res: Response) => {
    const rate = checkPublicCmsRateLimit(req, 'public_contact', 10, 15 * 60 * 1000);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      res.status(429).json({
        ok: false,
        error: `Too many requests. Please wait ${rate.retryAfterSeconds} seconds before trying again.`,
      });
      return;
    }
    if (isHoneypotTriggered(req.body)) {
      res.status(400).json({ ok: false, error: 'Submission validation failed.' });
      return;
    }

    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 120) : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 320) : '';
    const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim().slice(0, 200) : '';
    const message = typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 4000) : '';
    const rawCategory = typeof req.body?.category === 'string' ? req.body.category.trim() : '';
    const category = validContactCategories.has(rawCategory as ContactInquiryCategory)
      ? (rawCategory as ContactInquiryCategory)
      : undefined;

    if (!name || !VALID_EMAIL_RE.test(email) || !subject || !message) {
      res.status(400).json({
        ok: false,
        error: 'Valid name, email address, subject, and message are required.',
      });
      return;
    }

    const state = getRuntimeState();
    const entry: ContactSubmission = {
      id: `cnt_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      name,
      email,
      ...(category ? { category } : {}),
      subject,
      message,
      status: 'new',
      createdAt: new Date().toISOString(),
    };
    state.contactSubmissions.unshift(entry);
    if (state.contactSubmissions.length > 500) {
      state.contactSubmissions = state.contactSubmissions.slice(0, 500);
    }
    persistRuntimeState();
    res.status(201).json({ ok: true, id: entry.id, submission: entry });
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
    const outcome = processVerifiedRazorpayWebhookEvent((req.body ?? {}) as Record<string, unknown>);
    logger.info('Verified Razorpay webhook event processed', {
      eventId,
      eventType,
      handled: outcome.handled,
      action: outcome.action,
    });
    res.json({ ok: true, verified: true, eventId, eventType, ...outcome });
  });

  // --- Admin Auth & Session Routes ---
  router.get('/admin/auth/status', requireAuth, (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const user = req.user!;
      const email = (user.email || '').toLowerCase();
      const record = resolveAdminRoleRecord(user.uid, email);
      const pendingInvite = getRuntimeState().adminInvites.find(
        (i) => i.email.toLowerCase() === email && i.status === 'pending'
      );

      const authorized = Boolean((record && record.status === 'active') || pendingInvite);
      const role = record?.role ?? pendingInvite?.role ?? null;
      const cmsPermissions = role
        ? resolveEffectiveCmsPermissions(role, record?.cmsPermissions ?? pendingInvite?.cmsPermissions)
        : [];

      res.json({
        ok: true,
        authorized,
        uid: user.uid,
        email,
        role,
        cmsPermissions,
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
      const state = getRuntimeState();
      const invite = state.adminInvites.find(
        (i) => i.email.toLowerCase() === email && i.status === 'pending'
      );
      if (invite && !resolveAdminRoleRecord(user.uid, email)) {
        upsertAdminDirectoryEntry({
          uid: user.uid,
          email,
          displayName: invite.displayName || user.name || email.split('@')[0],
          role: invite.role,
          status: 'active',
          assignedUserIds: invite.assignedUserIds,
          ...(invite.cmsPermissions ? { cmsPermissions: invite.cmsPermissions } : {}),
        });
        invite.status = 'claimed';
        invite.updatedAt = new Date().toISOString();
        persistRuntimeState();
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

      const activeAdminRec = resolveAdminRoleRecord(user.uid, email);
      res.json({
        ok: true,
        authenticated: true,
        sessionToken: result.sessionToken,
        role: result.role,
        cmsPermissions: resolveEffectiveCmsPermissions(result.role, activeAdminRec?.cmsPermissions),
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
      const cmsPermissions = sanitizeCmsPermissions(req.body?.cmsPermissions);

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
        cmsPermissions: resolveEffectiveCmsPermissions(role, cmsPermissions),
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
      const inviteId = typeof req.body?.id === 'string' ? req.body.id.trim() : '';
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const displayName =
        typeof req.body?.displayName === 'string' ? req.body.displayName.trim().slice(0, 120) : 'Administrator';
      const role = req.body?.role as AdminRole;
      const assignedUserIds = Array.isArray(req.body?.assignedUserIds)
        ? req.body.assignedUserIds.filter((v: unknown): v is string => typeof v === 'string')
        : [];
      const cmsPermissions = sanitizeCmsPermissions(req.body?.cmsPermissions);
      const state = getRuntimeState();
      const nowIso = new Date().toISOString();

      if (action === 'revoke') {
        const target = state.adminInvites.find(
          (i) => (inviteId && i.id === inviteId) || (email && i.email.toLowerCase() === email)
        );
        if (!target) {
          res.status(404).json({ ok: false, error: 'Admin invite not found.' });
          return;
        }
        target.status = 'revoked';
        target.updatedAt = nowIso;
        appendServerAuditLog({
          actorUid: req.user!.uid,
          actorEmail: req.user!.email || ROOT_SUPER_ADMIN_EMAIL,
          actorRole: 'super_admin',
          action: 'admin_invite.revoked',
          targetType: 'adminInvite',
          targetId: target.id,
          summary: `Revoked administrator invitation for ${target.email}.`,
        });
        persistRuntimeState();
        res.json({ ok: true, invite: target });
        return;
      }

      if (!email || !VALID_EMAIL_RE.test(email)) {
        res.status(400).json({ ok: false, error: 'Valid invite email is required.' });
        return;
      }
      if (!['super_admin', 'admin', 'support_admin'].includes(role)) {
        res.status(400).json({ ok: false, error: 'Invalid admin role.' });
        return;
      }

      const effectivePerms = resolveEffectiveCmsPermissions(role, cmsPermissions);
      const existing = state.adminInvites.find(
        (i) => i.email.toLowerCase() === email && i.status === 'pending'
      );
      if (existing) {
        existing.displayName = displayName || existing.displayName;
        existing.role = role;
        existing.assignedUserIds = assignedUserIds.slice(0, 100);
        existing.cmsPermissions = effectivePerms;
        existing.updatedAt = nowIso;
        persistRuntimeState();
        res.json({ ok: true, invite: existing });
        return;
      }

      const record: AdminInviteRecord = {
        id: inviteId || `inv_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
        email,
        displayName,
        role,
        assignedUserIds: assignedUserIds.slice(0, 100),
        cmsPermissions: effectivePerms,
        status: 'pending',
        invitedByUid: req.user!.uid,
        invitedByEmail: req.user!.email || ROOT_SUPER_ADMIN_EMAIL,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      state.adminInvites.unshift(record);
      if (state.adminInvites.length > 200) {
        state.adminInvites = state.adminInvites.slice(0, 200);
      }
      appendServerAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: 'super_admin',
        action: 'admin_invite.created',
        targetType: 'adminInvite',
        targetId: record.id,
        summary: `Invited ${email} as ${role}.`,
      });
      persistRuntimeState();
      res.json({ ok: true, invite: record });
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
      const state = getRuntimeState();
      const all = getAllAuthAccounts().map((acc) => {
        const meta = state.customerMetadata[acc.uid];
        return {
          uid: acc.uid,
          email: acc.email,
          displayName: acc.displayName,
          status: getEffectiveAccountStatus(acc.uid, acc),
          emailVerified: acc.emailVerified,
          ...(meta?.internalNotes ? { internalNotes: meta.internalNotes } : {}),
          ...(meta?.assignedAdminId ? { assignedAdminId: meta.assignedAdminId } : {}),
          createdAt: acc.createdAt,
          updatedAt: acc.updatedAt,
        };
      });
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
          nextMap[p.id] = resolvePlanDefaults(p);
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
      const userEmail = typeof req.body?.userEmail === 'string' ? req.body.userEmail.trim() : undefined;
      const planId = typeof req.body?.planId === 'string' ? req.body.planId.trim() : '';
      const status = req.body?.status as SubscriptionStatus;
      const renewalDate = typeof req.body?.renewalDate === 'string' ? req.body.renewalDate : undefined;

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

      if (typeof req.body?.plan === 'object' && req.body.plan) {
        upsertServerPlan(req.body.plan as PricingPlan);
      }

      const result = assignSubscriptionByAdmin({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email || 'admin@meshpilot.io',
        actorRole: req.adminSession!.role as 'super_admin' | 'admin',
        targetUserId: userId,
        targetUserEmail: userEmail,
        actionType: 'assign',
        planId,
        billingCycle:
          req.body?.billingCycle === 'monthly' || req.body?.billingCycle === 'annual'
            ? req.body.billingCycle
            : 'manual',
        startDate: typeof req.body?.startDate === 'string' ? req.body.startDate : undefined,
        expiryDate: renewalDate,
        status,
        autoRenew: typeof req.body?.autoRenew === 'boolean' ? req.body.autoRenew : false,
        reason:
          typeof req.body?.reason === 'string' && req.body.reason.trim()
            ? req.body.reason.trim()
            : 'Synced via Admin Console',
        adminNotes: typeof req.body?.notes === 'string' ? req.body.notes : undefined,
      });

      res.json({ ok: true, subscription: result.subscription });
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

      let maintenanceStartAtPatch: { maintenanceStartAt?: string } = {};
      if (typeof body.maintenanceStartAt === 'string') {
        const raw = body.maintenanceStartAt.trim().slice(0, 64);
        if (raw && Number.isNaN(Date.parse(raw))) {
          res.status(400).json({ ok: false, error: 'Invalid maintenance start date/time.' });
          return;
        }
        maintenanceStartAtPatch = {
          maintenanceStartAt: raw ? new Date(Date.parse(raw)).toISOString() : '',
        };
      }

      let maintenanceEndAtPatch: { maintenanceEndAt?: string } = {};
      if (typeof body.maintenanceEndAt === 'string') {
        const raw = body.maintenanceEndAt.trim().slice(0, 64);
        if (raw && Number.isNaN(Date.parse(raw))) {
          res.status(400).json({ ok: false, error: 'Invalid expected completion date/time.' });
          return;
        }
        maintenanceEndAtPatch = {
          maintenanceEndAt: raw ? new Date(Date.parse(raw)).toISOString() : '',
        };
      }

      let maintenanceSupportUrlPatch: { maintenanceSupportUrl?: string } = {};
      if (typeof body.maintenanceSupportUrl === 'string') {
        const raw = body.maintenanceSupportUrl.trim();
        if (!raw) {
          maintenanceSupportUrlPatch = { maintenanceSupportUrl: '' };
        } else {
          const sanitized = sanitizeMaintenanceSupportUrl(raw);
          if (!sanitized) {
            res.status(400).json({
              ok: false,
              error: 'Maintenance support link must be an internal path (/contact), mailto:, or http(s):// URL.',
            });
            return;
          }
          maintenanceSupportUrlPatch = { maintenanceSupportUrl: sanitized };
        }
      }

      let maintenanceProgressPatch: { maintenanceProgressPercent?: number | null } = {};
      if (body.maintenanceProgressPercent === null || body.maintenanceProgressPercent === '') {
        maintenanceProgressPatch = { maintenanceProgressPercent: null };
      } else if (
        typeof body.maintenanceProgressPercent === 'number' &&
        Number.isFinite(body.maintenanceProgressPercent)
      ) {
        maintenanceProgressPatch = {
          maintenanceProgressPercent: Math.max(
            0,
            Math.min(100, Math.round(body.maintenanceProgressPercent))
          ),
        };
      }

      const updated = updateSystemSettingsRuntime(
        {
          ...(typeof body.platformName === 'string' ? { platformName: body.platformName.slice(0, 64) } : {}),
          ...(typeof body.supportEmail === 'string' ? { supportEmail: body.supportEmail.slice(0, 320) } : {}),
          ...(typeof body.brandTagline === 'string' ? { brandTagline: body.brandTagline.slice(0, 160) } : {}),
          ...(typeof body.registrationEnabled === 'boolean' ? { registrationEnabled: body.registrationEnabled } : {}),
          ...(typeof body.maintenanceMode === 'boolean' ? { maintenanceMode: body.maintenanceMode } : {}),
          ...(typeof body.maintenanceHeading === 'string'
            ? { maintenanceHeading: body.maintenanceHeading.trim().slice(0, 160) }
            : {}),
          ...(typeof body.maintenanceMessage === 'string' ? { maintenanceMessage: body.maintenanceMessage.slice(0, 500) } : {}),
          ...(typeof body.maintenanceReason === 'string'
            ? { maintenanceReason: body.maintenanceReason.trim().slice(0, 500) }
            : {}),
          ...maintenanceStartAtPatch,
          ...maintenanceEndAtPatch,
          ...(typeof body.maintenanceLatestUpdate === 'string'
            ? { maintenanceLatestUpdate: body.maintenanceLatestUpdate.trim().slice(0, 1000) }
            : {}),
          ...maintenanceProgressPatch,
          ...(typeof body.maintenanceRetryLater === 'boolean'
            ? { maintenanceRetryLater: body.maintenanceRetryLater }
            : {}),
          ...maintenanceSupportUrlPatch,
          ...(body.maintenanceServiceStatuses && typeof body.maintenanceServiceStatuses === 'object'
            ? {
                maintenanceServiceStatuses: sanitizeMaintenanceServiceStatuses(
                  body.maintenanceServiceStatuses
                ),
              }
            : {}),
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

  // --- Consolidated Role-Scoped Admin Workspace Overview ---
  router.get(
    '/admin/workspace/overview',
    requireAuth,
    requireAdminRole(['super_admin', 'admin', 'support_admin']),
    (req: AdminAuthRequest, res: Response) => {
      const role = req.adminSession!.role;
      const callerRecord = resolveAdminRoleRecord(req.user!.uid, req.user!.email);
      const allowedSet = new Set(callerRecord?.assignedUserIds ?? []);
      const state = getRuntimeState();

      // Build admin directory entries (including root super admin if not yet inserted)
      const adminMap = new Map<string, AdminUserRecord>();
      for (const entry of Object.values(state.adminDirectory)) {
        adminMap.set(entry.uid, {
          uid: entry.uid,
          email: entry.email,
          displayName: entry.displayName,
          role: entry.role,
          status: entry.status,
          assignedUserIds: entry.assignedUserIds ?? [],
          cmsPermissions: resolveEffectiveCmsPermissions(entry.role, entry.cmsPermissions),
          twoFactorEnabled: isAdminTotpEnabled(entry.uid),
          createdAt: '',
          updatedAt: '',
        });
      }
      if ((req.user!.email || '').toLowerCase() === ROOT_SUPER_ADMIN_EMAIL && !adminMap.has(req.user!.uid)) {
        adminMap.set(req.user!.uid, {
          uid: req.user!.uid,
          email: ROOT_SUPER_ADMIN_EMAIL,
          displayName: req.user!.name || 'Root Super Admin',
          role: 'super_admin',
          status: 'active',
          assignedUserIds: callerRecord?.assignedUserIds ?? [],
          cmsPermissions: resolveEffectiveCmsPermissions('super_admin'),
          twoFactorEnabled: isAdminTotpEnabled(req.user!.uid),
          createdAt: '',
          updatedAt: '',
        });
      }
      const admins = Array.from(adminMap.values());

      // Compute per-user API usage summaries from server telemetry + usage records
      const usageByUser = new Map<string, ApiUsageSummary>();
      for (const uRec of Object.values(state.usageRecords)) {
        const existing = usageByUser.get(uRec.userId);
        if (!existing) {
          usageByUser.set(uRec.userId, {
            userId: uRec.userId,
            totalScans: uRec.totalScans,
            totalCreditsUsed: uRec.totalScans,
            lastTool: 'dns',
            updatedAt: uRec.updatedAt,
          });
        } else {
          existing.totalScans += uRec.totalScans;
          existing.totalCreditsUsed += uRec.totalScans;
        }
      }
      for (const log of state.apiUsageLogs) {
        const current = usageByUser.get(log.userId) ?? {
          userId: log.userId,
          totalScans: 0,
          totalCreditsUsed: 0,
          lastTool: log.tool,
          updatedAt: log.createdAt,
        };
        if (current.lastCreditsRemaining === undefined && typeof log.creditsRemaining === 'number') {
          current.lastCreditsRemaining = log.creditsRemaining;
          current.lastTool = log.tool;
          current.updatedAt = log.createdAt;
        }
        usageByUser.set(log.userId, current);
      }

      const allScans = getAllCookieScansAdmin();
      const allReports = getAllCookieReportsAdmin();
      const allWebsites = Object.values(state.monitoredWebsites).flat();
      const allApiUsageSummaries = Array.from(usageByUser.values());

      const scans =
        role === 'super_admin'
          ? allScans
          : role === 'admin'
          ? allScans.filter((s) => allowedSet.has(s.userId))
          : [];
      const reports =
        role === 'super_admin'
          ? allReports
          : role === 'admin'
          ? allReports.filter((r) => allowedSet.has(r.userId))
          : [];
      const websites =
        role === 'super_admin'
          ? allWebsites
          : role === 'admin'
          ? allWebsites.filter((w) => allowedSet.has(w.userId))
          : [];
      const notificationLogs =
        role === 'super_admin'
          ? state.notificationLogs
          : role === 'admin'
          ? state.notificationLogs.filter((n) => allowedSet.has(n.userId))
          : [];
      const apiUsageSummaries =
        role === 'super_admin'
          ? allApiUsageSummaries
          : role === 'admin'
          ? allApiUsageSummaries.filter((u) => allowedSet.has(u.userId))
          : [];

      res.json({
        ok: true,
        admins,
        invites: role === 'super_admin' ? state.adminInvites : [],
        scans,
        reports,
        websites,
        notificationLogs,
        apiUsageSummaries,
        coupons: role === 'super_admin' ? Object.values(state.coupons) : [],
        couponRedemptions: role === 'super_admin' ? state.couponRedemptions : [],
        tickets: state.supportTickets,
        inquiries: state.contactSubmissions,
        announcements: state.announcements,
        auditLogs: role === 'super_admin' ? state.adminAuditLogs : [],
      });
    }
  );

  // --- Admin Audit Log Append ---
  router.post(
    '/admin/audit-logs',
    requireAuth,
    requireAdminRole(['super_admin', 'admin', 'support_admin']),
    (req: AdminAuthRequest, res: Response) => {
      const action = typeof req.body?.action === 'string' ? req.body.action.trim().slice(0, 120) : '';
      const targetType =
        typeof req.body?.targetType === 'string' ? req.body.targetType.trim().slice(0, 80) : '';
      const targetId =
        typeof req.body?.targetId === 'string' ? req.body.targetId.trim().slice(0, 120) : '';
      const summary =
        typeof req.body?.summary === 'string' ? req.body.summary.trim().slice(0, 500) : '';
      const metadata =
        req.body?.metadata && typeof req.body.metadata === 'object'
          ? (req.body.metadata as Record<string, unknown>)
          : undefined;

      if (!action || !targetType || !summary) {
        res.status(400).json({ ok: false, error: 'action, targetType, and summary are required.' });
        return;
      }

      appendServerAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email || 'admin@meshpilot.io',
        actorRole: req.adminSession!.role,
        action,
        targetType,
        targetId: targetId || 'global',
        summary,
        metadata,
      });
      persistRuntimeState();
      res.json({ ok: true });
    }
  );

  // --- Admin Customer Profile Notes / Admin Assignment ---
  router.patch(
    '/admin/users/:uid/profile',
    requireAuth,
    requireAdminRole(['super_admin', 'admin']),
    (req: AdminAuthRequest, res: Response) => {
      const targetUid = String(req.params.uid || '').trim();
      if (!targetUid) {
        res.status(400).json({ ok: false, error: 'User UID is required.' });
        return;
      }
      if (req.adminSession!.role === 'admin') {
        const caller = resolveAdminRoleRecord(req.user!.uid, req.user!.email);
        if (!caller || !caller.assignedUserIds.includes(targetUid)) {
          res.status(403).json({
            ok: false,
            error: 'Admins may only update notes for assigned customers.',
          });
          return;
        }
      }

      const state = getRuntimeState();
      const current = state.customerMetadata[targetUid] ?? {};
      if (typeof req.body?.internalNotes === 'string') {
        current.internalNotes = req.body.internalNotes.slice(0, 2000);
      }
      if (req.adminSession!.role === 'super_admin' && typeof req.body?.assignedAdminId === 'string') {
        current.assignedAdminId = req.body.assignedAdminId.trim().slice(0, 128);
      }
      current.updatedAt = new Date().toISOString();
      state.customerMetadata[targetUid] = current;
      persistRuntimeState();
      res.json({ ok: true, metadata: current });
    }
  );

  // --- Admin Payment Refund Recording (Super Admin only) ---
  router.post(
    '/admin/payments/:txId/refund',
    requireAuth,
    requireAdminRole(['super_admin']),
    (req: AdminAuthRequest, res: Response, next: NextFunction) => {
      try {
        const txId = String(req.params.txId || '').trim();
        const refundAmountInr = Number(req.body?.refundAmountInr ?? 0);
        const refundReason = typeof req.body?.refundReason === 'string' ? req.body.refundReason : '';
        const result = recordAdminPaymentRefundOnServer({
          txId,
          refundAmountInr,
          refundReason,
          actorUid: req.user!.uid,
          actorEmail: req.user!.email || ROOT_SUPER_ADMIN_EMAIL,
          actorRole: 'super_admin',
        });
        res.json({ ok: true, ...result });
      } catch (err) {
        if (err instanceof SubscriptionPolicyError) {
          res.status(err.statusCode).json({ ok: false, code: err.code, error: err.message });
          return;
        }
        next(err);
      }
    }
  );

  // --- Admin Scan & Report Deletion (Super Admin only) ---
  router.delete(
    '/admin/scans/:scanId',
    requireAuth,
    requireAdminRole(['super_admin']),
    (req: AdminAuthRequest, res: Response) => {
      const scanId = String(req.params.scanId || '').trim();
      if (!scanId) {
        res.status(400).json({ ok: false, error: 'scanId is required.' });
        return;
      }
      const deleted = deleteCookieScanAdmin(scanId);
      if (deleted) {
        appendServerAuditLog({
          actorUid: req.user!.uid,
          actorEmail: req.user!.email || ROOT_SUPER_ADMIN_EMAIL,
          actorRole: 'super_admin',
          action: 'scan.deleted',
          targetType: 'scan',
          targetId: scanId,
          summary: `Deleted scan record ${scanId}.`,
        });
        persistRuntimeState();
      }
      res.json({ ok: true, deleted });
    }
  );

  router.delete(
    '/admin/reports/:reportId',
    requireAuth,
    requireAdminRole(['super_admin']),
    (req: AdminAuthRequest, res: Response) => {
      const reportId = String(req.params.reportId || '').trim();
      if (!reportId) {
        res.status(400).json({ ok: false, error: 'reportId is required.' });
        return;
      }
      const deleted = deleteCookieReportAdmin(reportId);
      if (deleted) {
        appendServerAuditLog({
          actorUid: req.user!.uid,
          actorEmail: req.user!.email || ROOT_SUPER_ADMIN_EMAIL,
          actorRole: 'super_admin',
          action: 'report.deleted',
          targetType: 'report',
          targetId: reportId,
          summary: `Deleted report artifact ${reportId}.`,
        });
        persistRuntimeState();
      }
      res.json({ ok: true, deleted });
    }
  );

  // --- Admin Monitored Website Status / Schedule Patch ---
  router.patch(
    '/admin/websites/:siteId',
    requireAuth,
    requireAdminRole(['super_admin', 'admin']),
    (req: AdminAuthRequest, res: Response) => {
      const siteId = String(req.params.siteId || '').trim();
      const state = getRuntimeState();
      let foundSite: (typeof state.monitoredWebsites)[string][number] | null = null;
      for (const list of Object.values(state.monitoredWebsites)) {
        const match = list.find((s) => s.id === siteId);
        if (match) {
          foundSite = match;
          break;
        }
      }
      if (!foundSite) {
        res.status(404).json({ ok: false, error: 'Monitored website not found.' });
        return;
      }
      if (req.adminSession!.role === 'admin') {
        const caller = resolveAdminRoleRecord(req.user!.uid, req.user!.email);
        if (!caller || !caller.assignedUserIds.includes(foundSite.userId)) {
          res.status(403).json({
            ok: false,
            error: 'Admins may only update monitored websites for assigned users.',
          });
          return;
        }
      }

      const nextStatus = req.body?.status;
      if (nextStatus === 'active' || nextStatus === 'paused' || nextStatus === 'suspended') {
        foundSite.status = nextStatus;
      }
      const nextFreq = req.body?.scheduleFrequency;
      if (
        nextFreq === 'manual' ||
        nextFreq === 'hourly' ||
        nextFreq === 'daily' ||
        nextFreq === 'weekly'
      ) {
        foundSite.scheduleFrequency = nextFreq;
      }
      foundSite.updatedAt = new Date().toISOString();

      appendServerAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email || 'admin@meshpilot.io',
        actorRole: req.adminSession!.role,
        action: 'website.updated',
        targetType: 'monitoredWebsite',
        targetId: foundSite.id,
        summary: `Updated monitored website ${foundSite.domain} (status: ${foundSite.status}, schedule: ${foundSite.scheduleFrequency}).`,
      });
      persistRuntimeState();
      res.json({ ok: true, website: foundSite });
    }
  );

  // --- Admin Coupon CRUD (Super Admin only) ---
  router.post(
    '/admin/coupons',
    requireAuth,
    requireAdminRole(['super_admin']),
    (req: AdminAuthRequest, res: Response) => {
      const body = (req.body ?? {}) as Partial<CouponCodeRecord>;
      const code = typeof body.code === 'string' ? body.code.trim().toUpperCase().slice(0, 40) : '';
      const discountType = body.discountType === 'fixed' ? 'fixed' : 'percentage';
      const discountValue = Number(body.discountValue ?? 0);
      const minPurchaseInr = Math.max(0, Number(body.minPurchaseInr ?? 0) || 0);
      const maxRedemptions = Math.max(1, Math.round(Number(body.maxRedemptions ?? 100) || 100));
      const expiresAt = typeof body.expiresAt === 'string' ? body.expiresAt.trim() : '';

      if (!code || !Number.isFinite(discountValue) || discountValue <= 0) {
        res.status(400).json({ ok: false, error: 'Valid coupon code and positive discount value are required.' });
        return;
      }
      if (discountType === 'percentage' && discountValue > 90) {
        res.status(400).json({ ok: false, error: 'Percentage discount cannot exceed 90%.' });
        return;
      }

      const state = getRuntimeState();
      const id =
        typeof body.id === 'string' && body.id.trim()
          ? body.id.trim()
          : `cpn_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const existing = state.coupons[id];
      const nowIso = new Date().toISOString();
      const record: CouponCodeRecord = {
        id,
        code,
        discountType,
        discountValue,
        minPurchaseInr,
        maxRedemptions,
        redemptionCount: existing?.redemptionCount ?? Number(body.redemptionCount ?? 0) ?? 0,
        applicablePlanIds: Array.isArray(body.applicablePlanIds)
          ? body.applicablePlanIds.filter((v): v is string => typeof v === 'string')
          : [],
        expiresAt,
        active: typeof body.active === 'boolean' ? body.active : existing?.active ?? true,
        createdByUid: existing?.createdByUid ?? req.user!.uid,
        createdAt: existing?.createdAt ?? nowIso,
        updatedAt: nowIso,
      };
      state.coupons[id] = record;
      appendServerAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: 'super_admin',
        action: existing ? 'coupon.updated' : 'coupon.created',
        targetType: 'coupon',
        targetId: record.id,
        summary: `${existing ? 'Updated' : 'Created'} coupon ${record.code} (active: ${record.active}).`,
      });
      persistRuntimeState();
      res.json({ ok: true, coupon: record });
    }
  );

  router.delete(
    '/admin/coupons/:couponId',
    requireAuth,
    requireAdminRole(['super_admin']),
    (req: AdminAuthRequest, res: Response) => {
      const couponId = String(req.params.couponId || '').trim();
      const state = getRuntimeState();
      const existing = state.coupons[couponId];
      if (!existing) {
        res.status(404).json({ ok: false, error: 'Coupon not found.' });
        return;
      }
      delete state.coupons[couponId];
      appendServerAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: 'super_admin',
        action: 'coupon.deleted',
        targetType: 'coupon',
        targetId: couponId,
        summary: `Deleted coupon ${existing.code}.`,
      });
      persistRuntimeState();
      res.json({ ok: true });
    }
  );

  // --- Admin Announcements CRUD ---
  router.post(
    '/admin/announcements',
    requireAuth,
    requireAdminRole(['super_admin', 'admin', 'support_admin']),
    (req: AdminAuthRequest, res: Response) => {
      const body = (req.body ?? {}) as Partial<AnnouncementRecord>;
      const title = typeof body.title === 'string' ? body.title.trim().slice(0, 160) : '';
      const message = typeof body.message === 'string' ? body.message.trim().slice(0, 2000) : '';
      const severity =
        body.severity === 'warning' || body.severity === 'critical' ? body.severity : 'info';
      const targetType =
        body.targetType === 'plans' || body.targetType === 'users' ? body.targetType : 'all';
      const status =
        body.status === 'draft' ||
        body.status === 'scheduled' ||
        body.status === 'published' ||
        body.status === 'expired'
          ? body.status
          : 'published';

      if (!title || !message) {
        res.status(400).json({ ok: false, error: 'Announcement title and message are required.' });
        return;
      }

      const state = getRuntimeState();
      const id =
        typeof body.id === 'string' && body.id.trim()
          ? body.id.trim()
          : `ann_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const existingIdx = state.announcements.findIndex((a) => a.id === id);
      const existing = existingIdx >= 0 ? state.announcements[existingIdx] : undefined;
      const nowIso = new Date().toISOString();

      const record: AnnouncementRecord = {
        id,
        title,
        message,
        severity,
        targetType,
        targetPlanIds: Array.isArray(body.targetPlanIds)
          ? body.targetPlanIds.filter((v): v is string => typeof v === 'string')
          : [],
        targetUserIds: Array.isArray(body.targetUserIds)
          ? body.targetUserIds.filter((v): v is string => typeof v === 'string')
          : [],
        ...(typeof body.scheduledAt === 'string' && body.scheduledAt
          ? { scheduledAt: body.scheduledAt }
          : {}),
        ...(typeof body.expiresAt === 'string' && body.expiresAt ? { expiresAt: body.expiresAt } : {}),
        status,
        createdByUid: existing?.createdByUid ?? req.user!.uid,
        createdByEmail: existing?.createdByEmail ?? (req.user!.email || 'admin@meshpilot.io'),
        createdAt: existing?.createdAt ?? nowIso,
        updatedAt: nowIso,
      };

      if (existingIdx >= 0) {
        state.announcements[existingIdx] = record;
      } else {
        state.announcements.unshift(record);
        if (state.announcements.length > 200) {
          state.announcements = state.announcements.slice(0, 200);
        }
      }

      appendServerAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email || 'admin@meshpilot.io',
        actorRole: req.adminSession!.role,
        action: existing ? 'announcement.updated' : 'announcement.created',
        targetType: 'announcement',
        targetId: record.id,
        summary: `${existing ? 'Updated' : 'Published'} announcement "${record.title}" (${record.status}).`,
      });
      persistRuntimeState();
      res.json({ ok: true, announcement: record });
    }
  );

  router.delete(
    '/admin/announcements/:id',
    requireAuth,
    requireAdminRole(['super_admin', 'admin', 'support_admin']),
    (req: AdminAuthRequest, res: Response) => {
      const id = String(req.params.id || '').trim();
      const state = getRuntimeState();
      const existing = state.announcements.find((a) => a.id === id);
      if (!existing) {
        res.status(404).json({ ok: false, error: 'Announcement not found.' });
        return;
      }
      state.announcements = state.announcements.filter((a) => a.id !== id);
      appendServerAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email || 'admin@meshpilot.io',
        actorRole: req.adminSession!.role,
        action: 'announcement.deleted',
        targetType: 'announcement',
        targetId: id,
        summary: `Deleted announcement "${existing.title}".`,
      });
      persistRuntimeState();
      res.json({ ok: true });
    }
  );

  // --- Admin Contact Inquiry Status Update ---
  router.patch(
    '/admin/contact/:id',
    requireAuth,
    requireAdminRole(['super_admin', 'admin', 'support_admin']),
    (req: AdminAuthRequest, res: Response) => {
      const id = String(req.params.id || '').trim();
      const nextStatus = req.body?.status === 'reviewed' ? 'reviewed' : req.body?.status === 'new' ? 'new' : null;
      if (!nextStatus) {
        res.status(400).json({ ok: false, error: 'Valid inquiry status ("new" | "reviewed") is required.' });
        return;
      }
      const state = getRuntimeState();
      const item = state.contactSubmissions.find((c) => c.id === id);
      if (!item) {
        res.status(404).json({ ok: false, error: 'Contact submission not found.' });
        return;
      }
      item.status = nextStatus;
      appendServerAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email || 'admin@meshpilot.io',
        actorRole: req.adminSession!.role,
        action: 'contact_inquiry.updated',
        targetType: 'contactSubmission',
        targetId: item.id,
        summary: `Marked contact inquiry "${item.subject}" as ${nextStatus}.`,
      });
      persistRuntimeState();
      res.json({ ok: true, submission: item });
    }
  );

  // --- Admin Support Tickets & Replies ---
  router.patch(
    '/admin/tickets/:ticketId',
    requireAuth,
    requireAdminRole(['super_admin', 'admin', 'support_admin']),
    (req: AdminAuthRequest, res: Response) => {
      const ticketId = String(req.params.ticketId || '').trim();
      const state = getRuntimeState();
      const ticket = state.supportTickets.find((t) => t.id === ticketId);
      if (!ticket) {
        res.status(404).json({ ok: false, error: 'Support ticket not found.' });
        return;
      }

      if (typeof req.body?.status === 'string' && VALID_TICKET_STATUSES.has(req.body.status as TicketStatus)) {
        ticket.status = req.body.status as TicketStatus;
      }
      if (
        typeof req.body?.priority === 'string' &&
        VALID_TICKET_PRIORITIES.has(req.body.priority as TicketPriority)
      ) {
        ticket.priority = req.body.priority as TicketPriority;
      }
      if (typeof req.body?.assignedAdminUid === 'string') {
        ticket.assignedAdminUid = req.body.assignedAdminUid.trim() || undefined;
      }
      if (typeof req.body?.assignedAdminEmail === 'string') {
        ticket.assignedAdminEmail = req.body.assignedAdminEmail.trim() || undefined;
      }
      if (typeof req.body?.internalNotes === 'string') {
        ticket.internalNotes = req.body.internalNotes.slice(0, 2000);
      }
      ticket.updatedAt = new Date().toISOString();

      appendServerAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email || 'admin@meshpilot.io',
        actorRole: req.adminSession!.role,
        action: 'ticket.updated',
        targetType: 'supportTicket',
        targetId: ticket.id,
        summary: `Updated ticket "${ticket.subject}" (status: ${ticket.status}, priority: ${ticket.priority}).`,
      });
      persistRuntimeState();
      res.json({ ok: true, ticket });
    }
  );

  router.get(
    '/admin/tickets/:ticketId/replies',
    requireAuth,
    requireAdminRole(['super_admin', 'admin', 'support_admin']),
    (req: AdminAuthRequest, res: Response) => {
      const ticketId = String(req.params.ticketId || '').trim();
      const state = getRuntimeState();
      const ticket = state.supportTickets.find((t) => t.id === ticketId);
      if (!ticket) {
        res.status(404).json({ ok: false, error: 'Support ticket not found.' });
        return;
      }
      res.json({ ok: true, replies: state.ticketReplies[ticketId] ?? [] });
    }
  );

  router.post(
    '/admin/tickets/:ticketId/replies',
    requireAuth,
    requireAdminRole(['super_admin', 'admin', 'support_admin']),
    (req: AdminAuthRequest, res: Response) => {
      const ticketId = String(req.params.ticketId || '').trim();
      const message = typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 4000) : '';
      const isInternal = req.body?.isInternal === true;
      const nextStatus = req.body?.nextStatus;

      if (!message) {
        res.status(400).json({ ok: false, error: 'Reply message is required.' });
        return;
      }

      const state = getRuntimeState();
      const ticket = state.supportTickets.find((t) => t.id === ticketId);
      if (!ticket) {
        res.status(404).json({ ok: false, error: 'Support ticket not found.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const reply: SupportTicketReplyRecord = {
        id: `rep_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
        ticketId,
        authorUid: req.user!.uid,
        authorEmail: req.user!.email || 'admin@meshpilot.io',
        authorName: req.user!.name || req.user!.email || 'Administrator',
        authorRole: req.adminSession!.role,
        message,
        isInternal,
        createdAt: nowIso,
      };
      if (!state.ticketReplies[ticketId]) {
        state.ticketReplies[ticketId] = [];
      }
      state.ticketReplies[ticketId].push(reply);
      ticket.lastReplyAt = nowIso;
      ticket.updatedAt = nowIso;
      if (typeof nextStatus === 'string' && VALID_TICKET_STATUSES.has(nextStatus as TicketStatus)) {
        ticket.status = nextStatus as TicketStatus;
      }

      appendServerAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email || 'admin@meshpilot.io',
        actorRole: req.adminSession!.role,
        action: isInternal ? 'ticket.internal_note' : 'ticket.replied',
        targetType: 'supportTicket',
        targetId: ticketId,
        summary: `${isInternal ? 'Added internal note' : 'Sent reply'} on ticket "${ticket.subject}".`,
      });
      persistRuntimeState();
      res.status(201).json({ ok: true, reply, ticket });
    }
  );

  // --- Authenticated Customer Support Tickets & Published Announcements ---
  router.get('/user/tickets', requireAuth, (req: AuthRequest, res: Response) => {
    const uid = req.user!.uid;
    const tickets = getRuntimeState().supportTickets.filter((t) => t.userId === uid);
    res.json({ ok: true, tickets });
  });

  router.post('/user/tickets', requireAuth, (req: AuthRequest, res: Response) => {
    const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim().slice(0, 200) : '';
    const category = VALID_TICKET_CATEGORIES.has(req.body?.category)
      ? (req.body.category as SupportTicketRecord['category'])
      : 'Technical';
    const priority = VALID_TICKET_PRIORITIES.has(req.body?.priority)
      ? (req.body.priority as TicketPriority)
      : 'Medium';
    const description =
      typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 4000) : '';

    if (!subject || !description) {
      res.status(400).json({ ok: false, error: 'Ticket subject and description are required.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const state = getRuntimeState();
    const ticket: SupportTicketRecord = {
      id: `tkt_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      userId: req.user!.uid,
      userEmail: (req.user!.email || '').toLowerCase(),
      userName: req.user!.name || req.user!.email || 'Customer',
      subject,
      category,
      description,
      status: 'Open',
      priority,
      lastReplyAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    state.supportTickets.unshift(ticket);
    if (state.supportTickets.length > 500) {
      state.supportTickets = state.supportTickets.slice(0, 500);
    }
    persistRuntimeState();
    res.status(201).json({ ok: true, id: ticket.id, ticket });
  });

  router.patch('/user/tickets/:ticketId', requireAuth, (req: AuthRequest, res: Response) => {
    const ticketId = String(req.params.ticketId || '').trim();
    const state = getRuntimeState();
    const ticket = state.supportTickets.find((t) => t.id === ticketId);
    if (!ticket) {
      res.status(404).json({ ok: false, error: 'Support ticket not found.' });
      return;
    }
    if (ticket.userId !== req.user!.uid) {
      res.status(403).json({ ok: false, error: 'Access denied to this support ticket.' });
      return;
    }
    const nextStatus = req.body?.status;
    if (nextStatus !== 'Open' && nextStatus !== 'Closed') {
      res.status(400).json({ ok: false, error: 'Customers may only set ticket status to Open or Closed.' });
      return;
    }
    ticket.status = nextStatus;
    ticket.updatedAt = new Date().toISOString();
    persistRuntimeState();
    res.json({ ok: true, ticket });
  });

  router.get('/user/tickets/:ticketId/replies', requireAuth, (req: AuthRequest, res: Response) => {
    const ticketId = String(req.params.ticketId || '').trim();
    const state = getRuntimeState();
    const ticket = state.supportTickets.find((t) => t.id === ticketId);
    if (!ticket) {
      res.status(404).json({ ok: false, error: 'Support ticket not found.' });
      return;
    }
    if (ticket.userId !== req.user!.uid) {
      res.status(403).json({ ok: false, error: 'Access denied to this support ticket.' });
      return;
    }
    const replies = (state.ticketReplies[ticketId] ?? []).filter((r) => !r.isInternal);
    res.json({ ok: true, replies });
  });

  router.post('/user/tickets/:ticketId/replies', requireAuth, (req: AuthRequest, res: Response) => {
    const ticketId = String(req.params.ticketId || '').trim();
    const message = typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 4000) : '';
    if (!message) {
      res.status(400).json({ ok: false, error: 'Reply message is required.' });
      return;
    }
    const state = getRuntimeState();
    const ticket = state.supportTickets.find((t) => t.id === ticketId);
    if (!ticket) {
      res.status(404).json({ ok: false, error: 'Support ticket not found.' });
      return;
    }
    if (ticket.userId !== req.user!.uid) {
      res.status(403).json({ ok: false, error: 'Access denied to this support ticket.' });
      return;
    }
    const nowIso = new Date().toISOString();
    const reply: SupportTicketReplyRecord = {
      id: `rep_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      ticketId,
      authorUid: req.user!.uid,
      authorEmail: (req.user!.email || '').toLowerCase(),
      authorName: req.user!.name || req.user!.email || 'Customer',
      authorRole: 'customer',
      message,
      isInternal: false,
      createdAt: nowIso,
    };
    if (!state.ticketReplies[ticketId]) {
      state.ticketReplies[ticketId] = [];
    }
    state.ticketReplies[ticketId].push(reply);
    ticket.lastReplyAt = nowIso;
    ticket.updatedAt = nowIso;
    if (ticket.status === 'Closed' || ticket.status === 'Waiting for Customer') {
      ticket.status = 'Open';
    }
    persistRuntimeState();
    res.status(201).json({ ok: true, reply, ticket });
  });

  router.get('/user/announcements', requireAuth, (req: AuthRequest, res: Response) => {
    const uid = req.user!.uid;
    const sub = ensureUserSubscription(uid, req.user?.email || '');
    const nowMs = Date.now();
    const visible = getRuntimeState().announcements.filter((a) => {
      if (a.status !== 'published') return false;
      if (a.expiresAt && Date.parse(a.expiresAt) < nowMs) return false;
      if (a.targetType === 'all') return true;
      if (a.targetType === 'plans') {
        return a.targetPlanIds.length === 0 || a.targetPlanIds.includes(sub.planId);
      }
      if (a.targetType === 'users') {
        return a.targetUserIds.includes(uid);
      }
      return false;
    });
    res.json({ ok: true, announcements: visible });
  });

  return router;
}
