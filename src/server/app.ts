import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { requireAuth, type AuthRequest } from './middleware/auth.ts';
import { createRateLimiter, RATE_LIMIT_CONFIG } from './middleware/rateLimit.ts';
import {
  DEFAULT_TIMEOUT_MS,
  GeekflareApiError,
  getActiveGeekflareApiKey,
  getGeekflareConfigStatus,
  runWithScanTelemetryContext,
} from './lib/geekflareClient.ts';
import { logger } from './lib/logger.ts';
import { TargetValidationError } from './security/ssrfGuard.ts';
import { runDnsScan } from './services/dnsService.ts';
import { runSiteStatusScan } from './services/siteStatusService.ts';
import { runRedirectScan } from './services/redirectService.ts';
import { runBrokenLinkScan } from './services/brokenLinkService.ts';
import { runPortScan } from './services/portScannerService.ts';
import { runTlsScan } from './services/tlsService.ts';
import { runPingScan } from './services/pingService.ts';
import { runLoadTimeScan } from './services/loadTimeService.ts';
import {
  analyzeScanWithGemini,
  isGeminiConfigured,
  quickTriageWithGemini,
} from './services/geminiService.ts';
import {
  deleteOwnedReportJob,
  enqueueReportJob,
  getOwnedReportJobDownload,
  getOwnedReportJobStatus,
} from './reports/reportJobManager.ts';
import { createAdminAndPlatformRouter } from './admin/adminRoutes.ts';
import { createAuthRouter } from './auth/authRoutes.ts';
import { createCmsRouter } from './cms/cmsRoutes.ts';
import { buildRobotsTxt, buildSitemapXml } from './cms/cmsService.ts';
import { createSubscriptionRouter } from './subscriptions/subscriptionRoutes.ts';
import {
  assertAiAnalysisAccess,
  assertAndConsumeReportQuota,
  commitScanReservation,
  releaseScanReservation,
  reserveScanQuota,
  SubscriptionPolicyError,
  type ScanQuotaReservation,
} from './subscriptions/subscriptionService.ts';
import {
  findAccountByUid,
  getConfiguredAllowedOrigins,
  getEffectiveAccountStatus,
  verifyCsrfMiddleware,
} from './auth/authService.ts';
import {
  getRuntimeState,
  resolveAdminRoleRecord,
} from './admin/runtimeStore.ts';
import type {
  NormalizedScanResult,
  ReportFormat,
  ScanToolId,
  SystemSettingsStatus,
} from '../shared/types.ts';

export interface RequestWithContext extends Request {
  requestId?: string;
  rawBody?: string;
  _body?: boolean;
}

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

const VALID_REPORT_FORMATS = new Set<ReportFormat>(['pdf', 'csv', 'json']);

const TOOL_TITLES: Record<ScanToolId, string> = {
  dns: 'DNS Records',
  status: 'Site Status',
  redirect: 'Redirect Check',
  brokenlink: 'Broken Link Check',
  openport: 'Open Port Scanner',
  tls: 'TLS Scan',
  ping: 'Ping',
  loadtime: 'Load Time',
};

function firstHeaderValue(val: string | string[] | undefined): string {
  const raw = Array.isArray(val) ? val[0] : val;
  return typeof raw === 'string' ? raw.split(',')[0].trim() : '';
}

function enforcePlatformPolicy(tool?: ScanToolId) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    const state = getRuntimeState();
    const uid = req.user?.uid;
    const email = req.user?.email;

    if (uid) {
      const status = getEffectiveAccountStatus(uid, findAccountByUid(uid));
      if (status === 'suspended') {
        res.status(403).json({
          ok: false,
          code: 'ACCOUNT_SUSPENDED',
          error: 'Account suspended.',
        });
        return;
      }
      if (status === 'disabled') {
        res.status(403).json({
          ok: false,
          code: 'ACCOUNT_DISABLED',
          error: 'Account disabled.',
        });
        return;
      }
    }

    if (state.settings.maintenanceMode) {
      const isAdminCaller = uid ? Boolean(resolveAdminRoleRecord(uid, email)) : false;
      if (!isAdminCaller) {
        res.status(503).json({
          ok: false,
          maintenanceMode: true,
          error:
            state.settings.maintenanceMessage ||
            'MeshPilot is currently undergoing scheduled maintenance.',
        });
        return;
      }
    }

    if (tool && uid) {
      try {
        const reservation = reserveScanQuota(uid, email, tool);
        (res.locals as { scanReservation?: ScanQuotaReservation }).scanReservation = reservation;
        res.on('close', () => {
          releaseScanReservation(reservation);
        });
      } catch (err) {
        if (err instanceof SubscriptionPolicyError) {
          res.status(err.statusCode).json({
            ok: false,
            code: err.code,
            error: err.message,
          });
          return;
        }
        next(err);
        return;
      }
    }

    next();
  };
}

function resolveRequestHostOrigin(req: Request): string | null {
  const host = firstHeaderValue(req.headers['x-forwarded-host']) || firstHeaderValue(req.headers.host);
  if (!host) return null;
  const proto = (
    firstHeaderValue(req.headers['x-forwarded-proto']) ||
    req.protocol ||
    'https'
  ).toLowerCase();
  return `${proto}://${host}`;
}

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);

  // Assign a correlation requestId to every incoming request for trace debugging
  app.use((req: Request, res: Response, next: NextFunction) => {
    const incomingId = firstHeaderValue(req.headers['x-request-id']);
    const requestId =
      incomingId && /^[a-zA-Z0-9_-]{8,64}$/.test(incomingId) ? incomingId : crypto.randomUUID();
    (req as RequestWithContext).requestId = requestId;
    res.setHeader('X-Request-Id', requestId);
    next();
  });

  // Baseline security headers (omit X-Frame-Options for AI Studio iframe compatibility)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    next();
  });

  // Strict CORS policy supporting same-origin and explicitly configured frontend origins
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    if (originHeader) {
      const sameOrigin = resolveRequestHostOrigin(req);
      const allowedOrigins = getConfiguredAllowedOrigins();
      const isAllowed = originHeader === sameOrigin || allowedOrigins.has(originHeader);

      if (!isAllowed) {
        if (req.method === 'OPTIONS') {
          res.status(403).json({
            ok: false,
            error: 'Origin not permitted by CORS policy.',
          });
          return;
        }
        next();
        return;
      }

      res.setHeader('Access-Control-Allow-Origin', originHeader);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-CSRF-Token, X-Admin-Session, X-Requested-With, X-Request-Id'
      );
      res.setHeader('Access-Control-Expose-Headers', 'X-Request-Id');

      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    } else if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    next();
  });

  // Normalize bodies pre-parsed by serverless platforms (e.g. Vercel) before express.json runs.
  // Some serverless runtimes define req.body as a getter-only property; Object.defineProperty prevents TypeError.
  const assignWritableBody = (req: Request, value: unknown): void => {
    const descriptor = Object.getOwnPropertyDescriptor(req, 'body');
    if (descriptor && (typeof descriptor.get === 'function' || descriptor.writable === false)) {
      Object.defineProperty(req, 'body', {
        value,
        writable: true,
        configurable: true,
        enumerable: true,
      });
      return;
    }
    try {
      (req as Request & { body: unknown }).body = value;
    } catch {
      Object.defineProperty(req, 'body', {
        value,
        writable: true,
        configurable: true,
        enumerable: true,
      });
    }
  };

  app.use((req: Request, res: Response, next: NextFunction) => {
    const ctxReq = req as RequestWithContext;
    if (req.body !== undefined) {
      if (Buffer.isBuffer(req.body) || typeof req.body === 'string') {
        const rawText = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : req.body;
        ctxReq.rawBody = rawText;
        if (!rawText.trim()) {
          assignWritableBody(req, {});
          ctxReq._body = true;
          next();
          return;
        }
        try {
          assignWritableBody(req, JSON.parse(rawText));
        } catch {
          res.status(400).json({
            ok: false,
            error: 'Invalid JSON request body.',
            requestId: ctxReq.requestId,
          });
          return;
        }
      } else {
        assignWritableBody(req, req.body);
      }
      ctxReq._body = true;
    } else if (req.readableEnded) {
      assignWritableBody(req, {});
      ctxReq._body = true;
    }
    next();
  });

  const jsonBodyParser = express.json({
    limit: '2mb',
    verify: (req, _res, buf) => {
      (req as RequestWithContext).rawBody = buf.toString('utf8');
    },
  });

  const UPLOAD_ROUTE_PATHS = new Set([
    '/api/cms/careers/apply',
    '/api/cms/security/report',
    '/api/admin/cms/media',
  ]);

  app.use((req: Request, res: Response, next: NextFunction) => {
    const ctxReq = req as RequestWithContext;
    if (ctxReq._body || req.readableEnded || UPLOAD_ROUTE_PATHS.has(req.path)) {
      next();
      return;
    }
    jsonBodyParser(req, res, next);
  });

  // Dynamic SEO endpoints (served cleanly in both Express local/dev and Vercel rewrites)
  const resolveSeoOrigin = (req: Request): string => {
    const configured = process.env.APP_URL?.trim();
    if (configured && /^https?:\/\//i.test(configured)) {
      return configured.replace(/\/+$/, '');
    }
    return resolveRequestHostOrigin(req) || 'https://meshpilot.vercel.app';
  };

  app.get('/sitemap.xml', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(buildSitemapXml(resolveSeoOrigin(req)));
  });

  app.get('/robots.txt', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(buildRobotsTxt(resolveSeoOrigin(req)));
  });

  // Public health endpoint
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'MeshPilot Core',
      timestamp: new Date().toISOString(),
    });
  });

  // CSRF protection for cookie-authenticated state-changing requests
  app.use('/api', verifyCsrfMiddleware);

  // Authentication, Sessions, Recovery, Verification & Cookie Workspace APIs
  app.use('/api', createAuthRouter());

  // Subscription, Entitlement, Checkout, Invoice, Monitoring & Plan Management APIs
  app.use('/api', createSubscriptionRouter());

  // Public CMS, Company, Learning Centre, & Admin Content Management APIs
  app.use('/api', createCmsRouter());

  // Admin RBAC, Platform Status, Coupons, Razorpay Webhook, Health & Config APIs
  app.use('/api', createAdminAndPlatformRouter());

  // Authenticated system configuration & API status endpoint
  app.get('/api/settings/status', requireAuth, async (req: AuthRequest, res: Response) => {
    const gf = getGeekflareConfigStatus();
    let geekflareEndpointReachable: boolean | null = null;
    let geekflareReachabilityMessage: string | null = null;

    if (req.query.probe === 'true') {
      const activeKey = getActiveGeekflareApiKey();
      if (!activeKey) {
        geekflareEndpointReachable = false;
        geekflareReachabilityMessage = 'GEEKFLARE_API_KEY is not configured in server secrets.';
      } else {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 8000);
          const probeRes = await fetch('https://api.geekflare.com/dnsrecord', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-api-key': activeKey,
            },
            body: JSON.stringify({ url: 'example.com' }),
            signal: controller.signal,
          });
          clearTimeout(timer);
          geekflareEndpointReachable = probeRes.ok;
          geekflareReachabilityMessage = probeRes.ok
            ? 'Live Geekflare API connection verified.'
            : `Geekflare returned HTTP ${probeRes.status}. Check API key or credit balance.`;
        } catch (err) {
          geekflareEndpointReachable = false;
          geekflareReachabilityMessage =
            err instanceof Error ? `Connection probe failed: ${err.message}` : 'Connection probe failed.';
        }
      }
    }

    const payload: SystemSettingsStatus = {
      backendHealthy: true,
      geekflareConfigured: gf.configured,
      geekflareMaskedKey: gf.maskedKey,
      geekflareEndpointReachable,
      geekflareReachabilityMessage,
      geminiConfigured: isGeminiConfigured(),
      rateLimits: {
        standardPerMinute: RATE_LIMIT_CONFIG.standardPerMinute,
        portScanPerMinute: RATE_LIMIT_CONFIG.portScanPerMinute,
        requestTimeoutMs: getRuntimeState().settings.defaultApiTimeoutMs || DEFAULT_TIMEOUT_MS,
      },
      securityControls: {
        ssrfProtection: true,
        privateIpBlocking: true,
        firebaseTokenVerification: true,
        portScanAuthorizationGate: true,
      },
      serverTimestamp: new Date().toISOString(),
    };

    res.json(payload);
  });

  const standardLimiter = createRateLimiter('standard');
  const openportLimiter = createRateLimiter('openport');
  const aiLimiter = createRateLimiter('ai');

  // 8 Independent Diagnostic Scan Routes (policy + atomic quota reservation + telemetry wrapped)
  app.post(
    '/api/scan/dns',
    requireAuth,
    enforcePlatformPolicy('dns'),
    standardLimiter,
    async (req: AuthRequest, res: Response, next: NextFunction) => {
      const reservation = (res.locals as { scanReservation?: ScanQuotaReservation }).scanReservation;
      try {
        const result = await runWithScanTelemetryContext(
          {
            userId: req.user!.uid,
            userEmail: req.user?.email,
            tool: 'dns',
            target: String(req.body?.target || ''),
          },
          () => runDnsScan(req.body?.target, req.body?.options)
        );
        if (reservation) commitScanReservation(reservation);
        res.json(result);
      } catch (err) {
        if (reservation) releaseScanReservation(reservation);
        next(err);
      }
    }
  );

  app.post(
    '/api/scan/status',
    requireAuth,
    enforcePlatformPolicy('status'),
    standardLimiter,
    async (req: AuthRequest, res: Response, next: NextFunction) => {
      const reservation = (res.locals as { scanReservation?: ScanQuotaReservation }).scanReservation;
      try {
        const result = await runWithScanTelemetryContext(
          {
            userId: req.user!.uid,
            userEmail: req.user?.email,
            tool: 'status',
            target: String(req.body?.target || ''),
          },
          () => runSiteStatusScan(req.body?.target, req.body?.options)
        );
        if (reservation) commitScanReservation(reservation);
        res.json(result);
      } catch (err) {
        if (reservation) releaseScanReservation(reservation);
        next(err);
      }
    }
  );

  app.post(
    '/api/scan/redirect',
    requireAuth,
    enforcePlatformPolicy('redirect'),
    standardLimiter,
    async (req: AuthRequest, res: Response, next: NextFunction) => {
      const reservation = (res.locals as { scanReservation?: ScanQuotaReservation }).scanReservation;
      try {
        const result = await runWithScanTelemetryContext(
          {
            userId: req.user!.uid,
            userEmail: req.user?.email,
            tool: 'redirect',
            target: String(req.body?.target || ''),
          },
          () => runRedirectScan(req.body?.target, req.body?.options)
        );
        if (reservation) commitScanReservation(reservation);
        res.json(result);
      } catch (err) {
        if (reservation) releaseScanReservation(reservation);
        next(err);
      }
    }
  );

  app.post(
    '/api/scan/brokenlink',
    requireAuth,
    enforcePlatformPolicy('brokenlink'),
    standardLimiter,
    async (req: AuthRequest, res: Response, next: NextFunction) => {
      const reservation = (res.locals as { scanReservation?: ScanQuotaReservation }).scanReservation;
      try {
        const result = await runWithScanTelemetryContext(
          {
            userId: req.user!.uid,
            userEmail: req.user?.email,
            tool: 'brokenlink',
            target: String(req.body?.target || ''),
          },
          () => runBrokenLinkScan(req.body?.target, req.body?.options)
        );
        if (reservation) commitScanReservation(reservation);
        res.json(result);
      } catch (err) {
        if (reservation) releaseScanReservation(reservation);
        next(err);
      }
    }
  );

  app.post(
    '/api/scan/openport',
    requireAuth,
    enforcePlatformPolicy('openport'),
    openportLimiter,
    async (req: AuthRequest, res: Response, next: NextFunction) => {
      const reservation = (res.locals as { scanReservation?: ScanQuotaReservation }).scanReservation;
      try {
        const result = await runWithScanTelemetryContext(
          {
            userId: req.user!.uid,
            userEmail: req.user?.email,
            tool: 'openport',
            target: String(req.body?.target || ''),
          },
          () => runPortScan(req.body?.target, req.body?.authorizationConfirmed, req.body?.options)
        );
        if (reservation) commitScanReservation(reservation);
        res.json(result);
      } catch (err) {
        if (reservation) releaseScanReservation(reservation);
        next(err);
      }
    }
  );

  app.post(
    '/api/scan/tls',
    requireAuth,
    enforcePlatformPolicy('tls'),
    standardLimiter,
    async (req: AuthRequest, res: Response, next: NextFunction) => {
      const reservation = (res.locals as { scanReservation?: ScanQuotaReservation }).scanReservation;
      try {
        const result = await runWithScanTelemetryContext(
          {
            userId: req.user!.uid,
            userEmail: req.user?.email,
            tool: 'tls',
            target: String(req.body?.target || ''),
          },
          () => runTlsScan(req.body?.target, req.body?.options)
        );
        if (reservation) commitScanReservation(reservation);
        res.json(result);
      } catch (err) {
        if (reservation) releaseScanReservation(reservation);
        next(err);
      }
    }
  );

  app.post(
    '/api/scan/ping',
    requireAuth,
    enforcePlatformPolicy('ping'),
    standardLimiter,
    async (req: AuthRequest, res: Response, next: NextFunction) => {
      const reservation = (res.locals as { scanReservation?: ScanQuotaReservation }).scanReservation;
      try {
        const result = await runWithScanTelemetryContext(
          {
            userId: req.user!.uid,
            userEmail: req.user?.email,
            tool: 'ping',
            target: String(req.body?.target || ''),
          },
          () => runPingScan(req.body?.target, req.body?.options)
        );
        if (reservation) commitScanReservation(reservation);
        res.json(result);
      } catch (err) {
        if (reservation) releaseScanReservation(reservation);
        next(err);
      }
    }
  );

  app.post(
    '/api/scan/loadtime',
    requireAuth,
    enforcePlatformPolicy('loadtime'),
    standardLimiter,
    async (req: AuthRequest, res: Response, next: NextFunction) => {
      const reservation = (res.locals as { scanReservation?: ScanQuotaReservation }).scanReservation;
      try {
        const result = await runWithScanTelemetryContext(
          {
            userId: req.user!.uid,
            userEmail: req.user?.email,
            tool: 'loadtime',
            target: String(req.body?.target || ''),
          },
          () => runLoadTimeScan(req.body?.target, req.body?.options)
        );
        if (reservation) commitScanReservation(reservation);
        res.json(result);
      } catch (err) {
        if (reservation) releaseScanReservation(reservation);
        next(err);
      }
    }
  );

  // Server-side Background Report Generation Routes
  app.post(
    '/api/reports/jobs',
    requireAuth,
    enforcePlatformPolicy(),
    standardLimiter,
    (req: AuthRequest, res: Response) => {
      const uid = req.user?.uid;
      if (!uid) {
        res.status(401).json({ ok: false, error: 'Authentication required.' });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const scanId = typeof body.scanId === 'string' ? body.scanId.trim() : '';
      const tool = body.tool as ScanToolId;
      const target = typeof body.target === 'string' ? body.target.trim() : '';
      const summary = typeof body.summary === 'string' ? body.summary : '';
      const durationMs = typeof body.durationMs === 'number' && Number.isFinite(body.durationMs) ? body.durationMs : 0;
      const scanTimestamp =
        typeof body.scanTimestamp === 'string' && body.scanTimestamp ? body.scanTimestamp : new Date().toISOString();
      const format = (typeof body.format === 'string' ? body.format.toLowerCase() : 'pdf') as ReportFormat;
      const normalized = body.normalized as NormalizedScanResult | undefined;
      const aiAnalysis = typeof body.aiAnalysis === 'string' ? body.aiAnalysis : undefined;

      if (
        !scanId ||
        !VALID_TOOLS.has(tool) ||
        !target ||
        !VALID_REPORT_FORMATS.has(format) ||
        !normalized ||
        typeof normalized !== 'object' ||
        normalized.kind !== tool
      ) {
        res.status(400).json({
          ok: false,
          error: 'Invalid report job payload. Valid scanId, tool, target, format, and normalized telemetry are required.',
        });
        return;
      }

      try {
        assertAndConsumeReportQuota(uid, req.user?.email, format);
      } catch (err) {
        if (err instanceof SubscriptionPolicyError) {
          res.status(err.statusCode).json({ ok: false, code: err.code, error: err.message });
          return;
        }
        throw err;
      }

      const jobStatus = enqueueReportJob(
        uid,
        {
          scanId,
          tool,
          toolTitle: TOOL_TITLES[tool],
          target,
          summary,
          durationMs,
          scanTimestamp,
          normalized,
          aiAnalysis,
        },
        format
      );

      res.status(202).json({ ok: true, job: jobStatus });
    }
  );

  app.get('/api/reports/jobs/:jobId', requireAuth, (req: AuthRequest, res: Response) => {
    const uid = req.user?.uid;
    const jobId = String(req.params.jobId || '');
    if (!uid) {
      res.status(401).json({ ok: false, error: 'Authentication required.' });
      return;
    }
    const status = getOwnedReportJobStatus(uid, jobId);
    if (!status) {
      res.status(404).json({ ok: false, error: 'Report job not found or expired.' });
      return;
    }
    res.json({ ok: true, job: status });
  });

  app.get('/api/reports/jobs/:jobId/download', requireAuth, (req: AuthRequest, res: Response) => {
    const uid = req.user?.uid;
    const jobId = String(req.params.jobId || '');
    if (!uid) {
      res.status(401).json({ ok: false, error: 'Authentication required.' });
      return;
    }
    const file = getOwnedReportJobDownload(uid, jobId);
    if (!file) {
      res.status(404).json({ ok: false, error: 'Report artifact not ready, not found, or expired.' });
      return;
    }
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`);
    res.setHeader('Content-Length', String(file.buffer.byteLength));
    res.send(file.buffer);
  });

  app.delete('/api/reports/jobs/:jobId', requireAuth, (req: AuthRequest, res: Response) => {
    const uid = req.user?.uid;
    const jobId = String(req.params.jobId || '');
    if (!uid) {
      res.status(401).json({ ok: false, error: 'Authentication required.' });
      return;
    }
    const deleted = deleteOwnedReportJob(uid, jobId);
    if (!deleted) {
      res.status(404).json({ ok: false, error: 'Report job not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // Server-side Gemini Intelligence Routes (Subscription-gated)
  app.post(
    '/api/ai/analyze',
    requireAuth,
    enforcePlatformPolicy(),
    aiLimiter,
    async (req: AuthRequest, res: Response, next: NextFunction) => {
      try {
        assertAiAnalysisAccess(req.user!.uid, req.user?.email);
        const { tool, target, normalized, summary } = req.body ?? {};
        if (!VALID_TOOLS.has(tool) || typeof target !== 'string' || !normalized || typeof summary !== 'string') {
          res.status(400).json({ ok: false, error: 'Invalid scan payload for AI analysis.' });
          return;
        }
        const analysis = await analyzeScanWithGemini({ tool, target, normalized, summary });
        res.json({ ok: true, analysis });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/ai/triage',
    requireAuth,
    enforcePlatformPolicy(),
    aiLimiter,
    async (req: AuthRequest, res: Response, next: NextFunction) => {
      try {
        assertAiAnalysisAccess(req.user!.uid, req.user?.email);
        const { tool, target, summary, findingsCount } = req.body ?? {};
        if (!VALID_TOOLS.has(tool) || typeof target !== 'string' || typeof summary !== 'string') {
          res.status(400).json({ ok: false, error: 'Invalid scan payload for triage.' });
          return;
        }
        const triage = await quickTriageWithGemini({
          tool,
          target,
          summary,
          findingsCount: typeof findingsCount === 'number' ? findingsCount : 0,
        });
        res.json({ ok: true, triage });
      } catch (err) {
        next(err);
      }
    }
  );

  // Unknown API route handler
  app.all('/api/*', (req: Request, res: Response) => {
    const requestId = (req as RequestWithContext).requestId;
    res.status(404).json({ ok: false, error: 'API endpoint not found.', requestId });
  });

  // Centralized secure error handler (never exposes raw stack traces or credentials)
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const requestId = (req as RequestWithContext).requestId || 'unknown';
    const endpoint = req.originalUrl || req.path;

    if (err instanceof SubscriptionPolicyError) {
      res.status(err.statusCode).json({
        ok: false,
        code: err.code,
        error: err.message,
        requestId,
      });
      return;
    }
    if (err instanceof TargetValidationError) {
      res.status(err.statusCode).json({ ok: false, error: err.message, requestId });
      return;
    }
    if (err instanceof GeekflareApiError) {
      res.status(err.statusCode).json({
        ok: false,
        error: err.message,
        upstreamStatus: err.upstreamStatus,
        requestId,
      });
      return;
    }

    const errMeta = err as { type?: string; status?: number; statusCode?: number };
    if (
      (err instanceof SyntaxError && errMeta.type === 'entity.parse.failed') ||
      errMeta.status === 400 ||
      errMeta.statusCode === 400
    ) {
      logger.warn('Malformed request payload', {
        requestId,
        method: req.method,
        endpoint,
        errorType: 'InvalidJsonBody',
      });
      res.status(400).json({
        ok: false,
        error: 'Invalid JSON request body.',
        requestId,
      });
      return;
    }

    if (errMeta.type === 'entity.too.large' || errMeta.status === 413 || errMeta.statusCode === 413) {
      logger.warn('Request payload exceeded limit', {
        requestId,
        method: req.method,
        endpoint,
        errorType: 'PayloadTooLarge',
      });
      res.status(413).json({
        ok: false,
        error: 'Request payload is too large.',
        requestId,
      });
      return;
    }

    logger.error('Unhandled backend error', {
      requestId,
      method: req.method,
      endpoint,
      errorType: err instanceof Error ? err.name : typeof err,
      errorMessage: err instanceof Error ? err.message : String(err),
      stack: err instanceof Error ? err.stack : undefined,
    });

    if (res.headersSent) {
      return;
    }

    res.status(500).json({
      ok: false,
      error: 'An unexpected server error occurred. Please try again.',
      requestId,
    });
  });

  return app;
}
