import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Request } from 'express';
import { getActiveGeekflareApiKey } from '../lib/geekflareClient.ts';
import { isGeminiConfigured } from '../services/geminiService.ts';
import { getReportEngineMetrics } from '../reports/reportJobManager.ts';
import {
  getRuntimeState,
  persistRuntimeState,
  resolveAdminRoleRecord,
  resolveEffectiveCmsPermissions,
} from '../admin/runtimeStore.ts';
import { getClientIp } from '../auth/authService.ts';
import { BLOG_CATEGORIES } from '../../shared/cmsDefaults.ts';
import type {
  AdminRole,
  BlogPostRecord,
  CmsPermissionKey,
  PublicPlatformHealthStatus,
  UploadedFileMetadata,
} from '../../shared/types.ts';

const PUBLIC_FORM_IP_HITS = new Map<string, number[]>();

export function getUploadsRootDir(): string {
  const custom = process.env.MESHPILOT_UPLOADS_DIR?.trim();
  if (custom) {
    return path.resolve(custom);
  }
  return process.env.VERCEL
    ? path.join(os.tmpdir(), '.meshpilot-uploads')
    : path.resolve(process.cwd(), '.meshpilot-uploads');
}

export function slugifyText(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 96);
}

export function checkPublicCmsRateLimit(
  req: Request,
  bucketKey: string,
  maxRequests = 10,
  windowMs = 15 * 60 * 1000
): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
  const ip = getClientIp(req);
  const key = `${bucketKey}:${ip}`;
  const now = Date.now();
  const cutoff = now - windowMs;
  const recent = (PUBLIC_FORM_IP_HITS.get(key) ?? []).filter((ts) => ts > cutoff);
  if (recent.length >= maxRequests) {
    const retryAfterSeconds = Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000));
    PUBLIC_FORM_IP_HITS.set(key, recent);
    return { allowed: false, retryAfterSeconds };
  }
  recent.push(now);
  PUBLIC_FORM_IP_HITS.set(key, recent);
  return { allowed: true };
}

export function isHoneypotTriggered(body: unknown): boolean {
  if (!body || typeof body !== 'object') return false;
  const obj = body as Record<string, unknown>;
  const trap = obj.website_hp ?? obj.hpField ?? obj._gotcha;
  return typeof trap === 'string' && trap.trim().length > 0;
}

export function hasCmsPermission(
  role: AdminRole,
  uid: string,
  email: string | null | undefined,
  permission: CmsPermissionKey
): boolean {
  const record = resolveAdminRoleRecord(uid, email);
  const effective = resolveEffectiveCmsPermissions(role, record?.cmsPermissions);
  return effective.includes(permission);
}

export function getAdminAllowedCmsSections(
  role: AdminRole,
  uid: string,
  email: string | null | undefined
): CmsPermissionKey[] {
  const record = resolveAdminRoleRecord(uid, email);
  return resolveEffectiveCmsPermissions(role, record?.cmsPermissions);
}

export function isBlogPostPubliclyVisible(post: BlogPostRecord, nowMs = Date.now()): boolean {
  if (post.status === 'published') return true;
  if (post.status === 'scheduled' && post.scheduledAt) {
    const ms = Date.parse(post.scheduledAt);
    return Number.isFinite(ms) && ms <= nowMs;
  }
  return false;
}

export interface IncomingBase64FilePayload {
  fileName: string;
  mimeType: string;
  contentBase64: string;
}

const RESUME_EXTENSIONS = new Set(['.pdf', '.doc', '.docx']);
const SECURITY_EXTENSIONS = new Set(['.pdf', '.txt', '.log', '.json', '.png', '.jpg', '.jpeg', '.webp']);
const MEDIA_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

function detectMagicType(buf: Buffer): string {
  if (buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-') {
    return 'pdf';
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0xd0 &&
    buf[1] === 0xcf &&
    buf[2] === 0x11 &&
    buf[3] === 0xe0 &&
    buf[4] === 0xa1 &&
    buf[5] === 0xb1 &&
    buf[6] === 0x1a &&
    buf[7] === 0xe1
  ) {
    return 'doc';
  }
  if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
    return 'zip';
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'jpeg';
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return 'other';
}

function isMostlyUtf8Text(buf: Buffer): boolean {
  const sample = buf.subarray(0, Math.min(buf.length, 4096));
  for (let i = 0; i < sample.length; i += 1) {
    const b = sample[i];
    if (b === 0) return false; // reject null-byte binaries masquerading as .txt/.json/.log
  }
  return true;
}

function sanitizeSafeExtension(ext: string): string {
  const cleaned = ext.toLowerCase().replace(/[^.a-z0-9]/g, '');
  return cleaned.startsWith('.') ? cleaned : `.${cleaned}`;
}

export function saveUploadedFile(
  payload: IncomingBase64FilePayload,
  category: UploadedFileMetadata['category']
): { ok: true; meta: UploadedFileMetadata } | { ok: false; error: string } {
  const rawName = typeof payload.fileName === 'string' ? path.basename(payload.fileName.trim()) : '';
  const rawBase64 = typeof payload.contentBase64 === 'string' ? payload.contentBase64.trim() : '';
  if (!rawName || !rawBase64) {
    return { ok: false, error: 'Uploaded file name and content are required.' };
  }

  const ext = sanitizeSafeExtension(path.extname(rawName));
  const maxBytes = category === 'cms_media' ? 3 * 1024 * 1024 : 5 * 1024 * 1024;
  const maxMbLabel = category === 'cms_media' ? '3 MB' : '5 MB';

  if (category === 'resume' && !RESUME_EXTENSIONS.has(ext)) {
    return { ok: false, error: 'Resumes must be .pdf, .doc, or .docx files.' };
  }
  if (category === 'security_attachment' && !SECURITY_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      error: 'Attachments must be .pdf, .txt, .log, .json, .png, .jpg, .jpeg, or .webp files.',
    };
  }
  if (category === 'cms_media' && !MEDIA_EXTENSIONS.has(ext)) {
    return { ok: false, error: 'Images must be .png, .jpg, .jpeg, or .webp files.' };
  }

  const normalizedB64 = rawBase64.includes(',') ? rawBase64.split(',').pop() || '' : rawBase64;
  if (!/^[A-Za-z0-9+/=\s]+$/.test(normalizedB64)) {
    return { ok: false, error: 'Uploaded file encoding is invalid.' };
  }

  const buffer = Buffer.from(normalizedB64, 'base64');
  if (buffer.byteLength === 0) {
    return { ok: false, error: 'Uploaded file is empty.' };
  }
  if (buffer.byteLength > maxBytes) {
    return { ok: false, error: `Uploaded file exceeds the ${maxMbLabel} limit.` };
  }

  const magic = detectMagicType(buffer);
  let verifiedMime = 'application/octet-stream';
  if (ext === '.pdf') {
    if (magic !== 'pdf') return { ok: false, error: 'File contents do not match PDF signature.' };
    verifiedMime = 'application/pdf';
  } else if (ext === '.doc') {
    if (magic !== 'doc') return { ok: false, error: 'File contents do not match DOC signature.' };
    verifiedMime = 'application/msword';
  } else if (ext === '.docx') {
    if (magic !== 'zip') return { ok: false, error: 'File contents do not match DOCX archive signature.' };
    verifiedMime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  } else if (ext === '.png') {
    if (magic !== 'png') return { ok: false, error: 'File contents do not match PNG signature.' };
    verifiedMime = 'image/png';
  } else if (ext === '.jpg' || ext === '.jpeg') {
    if (magic !== 'jpeg') return { ok: false, error: 'File contents do not match JPEG signature.' };
    verifiedMime = 'image/jpeg';
  } else if (ext === '.webp') {
    if (magic !== 'webp') return { ok: false, error: 'File contents do not match WEBP signature.' };
    verifiedMime = 'image/webp';
  } else if (ext === '.txt' || ext === '.log' || ext === '.json') {
    if (!isMostlyUtf8Text(buffer)) {
      return { ok: false, error: 'Text attachments cannot contain binary bytes.' };
    }
    if (ext === '.json') {
      try {
        JSON.parse(buffer.toString('utf8'));
      } catch {
        return { ok: false, error: 'JSON attachment does not contain valid JSON.' };
      }
      verifiedMime = 'application/json';
    } else {
      verifiedMime = 'text/plain; charset=utf-8';
    }
  }

  const root = getUploadsRootDir();
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const fileId = `fil_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
  const storageKey = `${fileId}${ext}`;
  const targetPath = path.resolve(root, storageKey);
  if (!targetPath.startsWith(root + path.sep)) {
    return { ok: false, error: 'Invalid upload storage path.' };
  }

  fs.writeFileSync(targetPath, buffer, { mode: 0o600 });

  const meta: UploadedFileMetadata = {
    id: fileId,
    storageKey,
    originalName: rawName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120),
    mimeType: verifiedMime,
    sizeBytes: buffer.byteLength,
    category,
    createdAt: new Date().toISOString(),
  };

  const state = getRuntimeState();
  state.cms.uploadedFiles[fileId] = meta;
  persistRuntimeState();
  return { ok: true, meta };
}

export function readUploadedFileBuffer(
  fileId: string
): { meta: UploadedFileMetadata; buffer: Buffer } | null {
  const state = getRuntimeState();
  const meta = state.cms.uploadedFiles[fileId];
  if (!meta) return null;
  const root = getUploadsRootDir();
  const targetPath = path.resolve(root, path.basename(meta.storageKey));
  if (!targetPath.startsWith(root + path.sep)) return null;
  if (!fs.existsSync(targetPath)) return null;
  try {
    const buffer = fs.readFileSync(targetPath);
    return { meta, buffer };
  } catch {
    return null;
  }
}

export function computePublicPlatformHealthStatus(): PublicPlatformHealthStatus {
  const state = getRuntimeState();
  const gfConfigured = Boolean(getActiveGeekflareApiKey());
  const razorpayConfigured = Boolean(process.env.RAZORPAY_KEY_ID?.trim());
  const emailConfigured = Boolean(process.env.RESEND_API_KEY?.trim());
  const geminiConfigured = isGeminiConfigured();
  const reportStats = getReportEngineMetrics();
  const maintenanceMode = Boolean(state.settings.maintenanceMode);

  const components: PublicPlatformHealthStatus['components'] = [
    {
      id: 'api-core',
      name: 'API Gateway & Authentication',
      state: maintenanceMode ? 'Maintenance' : 'Operational',
      detail: maintenanceMode
        ? 'Platform maintenance mode is active.'
        : 'Server sessions, RBAC enforcement, and profile APIs are responding normally.',
    },
    {
      id: 'diagnostic-engine',
      name: '8-Tool Diagnostic Engine',
      state: maintenanceMode ? 'Maintenance' : gfConfigured ? 'Operational' : 'Configuration Required',
      detail: maintenanceMode
        ? 'Live user scans are paused during scheduled maintenance.'
        : gfConfigured
        ? 'Geekflare diagnostic integration key is loaded and ready for authenticated scans.'
        : 'Upstream Geekflare API key is not currently configured on this runtime.',
    },
    {
      id: 'report-engine',
      name: 'Report Export Engine (PDF / CSV / JSON)',
      state: maintenanceMode ? 'Maintenance' : 'Operational',
      detail: `Server worker ready (${reportStats.activeJobs} active job(s), ${state.settings.reportRetentionDays}-day retention setting).`,
    },
    {
      id: 'billing-gateway',
      name: 'Billing & Subscription Entitlements',
      state: razorpayConfigured ? 'Operational' : 'Configuration Required',
      detail: razorpayConfigured
        ? 'Razorpay checkout verification and entitlement engine are configured.'
        : 'Razorpay credentials are not currently configured on this deployment.',
    },
    {
      id: 'ai-posture-assistant',
      name: 'Server-Side AI Analysis Integration',
      state: geminiConfigured ? 'Operational' : 'Configuration Required',
      detail: geminiConfigured
        ? 'Server-side AI summary service is configured.'
        : 'Optional AI summary API key is not configured on this runtime.',
    },
    {
      id: 'transactional-email',
      name: 'Transactional Email Delivery',
      state: emailConfigured ? 'Operational' : 'Configuration Required',
      detail: emailConfigured
        ? 'Transactional email provider is configured for verification and password recovery.'
        : 'RESEND_API_KEY is not configured; verification & password recovery links require configuration.',
    },
  ];

  const hasConfigRequired = components.some((c) => c.state === 'Configuration Required');
  const overallState: PublicPlatformHealthStatus['overallState'] = maintenanceMode
    ? 'Maintenance Mode'
    : hasConfigRequired
    ? 'Partial Configuration'
    : 'Operational';

  return {
    overallState,
    checkedAt: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    maintenanceMode,
    maintenanceMessage: state.settings.maintenanceMessage,
    registrationEnabled: Boolean(state.settings.registrationEnabled),
    components,
  };
}

function escapeXml(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildSitemapXml(origin: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const state = getRuntimeState();
  const nowDate = new Date().toISOString().slice(0, 10);

  const staticPaths: Array<{ path: string; priority: string; changefreq: string }> = [
    { path: '/', priority: '1.0', changefreq: 'weekly' },
    { path: '/features', priority: '0.9', changefreq: 'weekly' },
    { path: '/solutions', priority: '0.9', changefreq: 'weekly' },
    { path: '/pricing', priority: '0.9', changefreq: 'weekly' },
    { path: '/documentation', priority: '0.8', changefreq: 'weekly' },
    { path: '/resources', priority: '0.8', changefreq: 'weekly' },
    { path: '/guides', priority: '0.8', changefreq: 'weekly' },
    { path: '/blog', priority: '0.8', changefreq: 'daily' },
    { path: '/help', priority: '0.8', changefreq: 'weekly' },
    { path: '/changelog', priority: '0.7', changefreq: 'weekly' },
    { path: '/status', priority: '0.7', changefreq: 'always' },
    { path: '/about', priority: '0.7', changefreq: 'monthly' },
    { path: '/careers', priority: '0.6', changefreq: 'weekly' },
    { path: '/partners', priority: '0.7', changefreq: 'monthly' },
    { path: '/security', priority: '0.8', changefreq: 'monthly' },
    { path: '/security/report', priority: '0.6', changefreq: 'monthly' },
    { path: '/contact', priority: '0.7', changefreq: 'monthly' },
    { path: '/privacy', priority: '0.4', changefreq: 'monthly' },
    { path: '/terms', priority: '0.4', changefreq: 'monthly' },
    { path: '/cookies', priority: '0.4', changefreq: 'monthly' },
    { path: '/acceptable-use', priority: '0.4', changefreq: 'monthly' },
    { path: '/data-processing', priority: '0.4', changefreq: 'monthly' },
  ];

  const urlNodes: string[] = staticPaths.map(
    (entry) => `  <url>
    <loc>${escapeXml(`${cleanOrigin}${entry.path}`)}</loc>
    <lastmod>${nowDate}</lastmod>
    <changefreq>${entry.changefreq}</changefreq>
    <priority>${entry.priority}</priority>
  </url>`
  );

  for (const cat of BLOG_CATEGORIES) {
    urlNodes.push(`  <url>
    <loc>${escapeXml(`${cleanOrigin}/blog/category/${encodeURIComponent(slugifyText(cat))}`)}</loc>
    <lastmod>${nowDate}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.6</priority>
  </url>`);
  }

  for (const post of state.cms.blogPosts) {
    if (!isBlogPostPubliclyVisible(post)) continue;
    const modDate = (post.updatedAt || post.publishedAt || nowDate).slice(0, 10);
    urlNodes.push(`  <url>
    <loc>${escapeXml(`${cleanOrigin}/blog/${encodeURIComponent(post.slug)}`)}</loc>
    <lastmod>${escapeXml(modDate)}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.7</priority>
  </url>`);
  }

  for (const guide of state.cms.guides) {
    if (!guide.published) continue;
    const modDate = (guide.updatedAt || nowDate).slice(0, 10);
    urlNodes.push(`  <url>
    <loc>${escapeXml(`${cleanOrigin}/guides/${encodeURIComponent(guide.slug)}`)}</loc>
    <lastmod>${escapeXml(modDate)}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.7</priority>
  </url>`);
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urlNodes.join('\n')}
</urlset>
`;
}

export function buildRobotsTxt(origin: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return `User-agent: *
Allow: /
Disallow: /dashboard
Disallow: /admin/
Disallow: /api/

Sitemap: ${cleanOrigin}/sitemap.xml
`;
}
