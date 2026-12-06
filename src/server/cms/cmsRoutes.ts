import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import { requireAuth } from '../middleware/auth.ts';
import { requireAdminRole, type AdminAuthRequest } from '../admin/adminAuth.ts';
import {
  getRuntimeState,
  persistRuntimeState,
  ROOT_SUPER_ADMIN_EMAIL,
} from '../admin/runtimeStore.ts';
import { appendServerAuditLog } from '../subscriptions/subscriptionService.ts';
import {
  BLOG_CATEGORIES,
  FAQ_TOPICS,
  PARTNER_CATEGORIES,
  SECURITY_REPORT_CATEGORIES,
} from '../../shared/cmsDefaults.ts';
import type {
  BlogCategory,
  BlogPostRecord,
  BlogPostStatus,
  ChangelogCategory,
  ChangelogEntryRecord,
  CmsPermissionKey,
  FaqItemRecord,
  FaqTopic,
  GuideArticleRecord,
  GuideDiagramKey,
  JobApplicationRecord,
  JobApplicationStatus,
  JobListingRecord,
  JobListingStatus,
  LegalDocumentRecord,
  LegalDocumentSlug,
  NewsletterSubscriberRecord,
  PartnerAccountRecord,
  PartnerApplicationRecord,
  PartnerApplicationStatus,
  PartnerCategory,
  ScanToolId,
  SecurityReportCategory,
  SecurityReportRecord,
  SecurityReportSeverity,
  SecurityReportStatus,
} from '../../shared/types.ts';
import {
  checkPublicCmsRateLimit,
  computePublicPlatformHealthStatus,
  getAdminAllowedCmsSections,
  hasCmsPermission,
  isBlogPostPubliclyVisible,
  isHoneypotTriggered,
  readUploadedFileBuffer,
  saveUploadedFile,
  slugifyText,
} from './cmsService.ts';

const VALID_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_BLOG_CATEGORIES = new Set<BlogCategory>(BLOG_CATEGORIES);
const VALID_FAQ_TOPICS = new Set<FaqTopic>(FAQ_TOPICS);
const VALID_PARTNER_CATEGORIES = new Set<PartnerCategory>(PARTNER_CATEGORIES);
const VALID_SECURITY_CATEGORIES = new Set<SecurityReportCategory>(SECURITY_REPORT_CATEGORIES);
const VALID_LEGAL_SLUGS = new Set<LegalDocumentSlug>([
  'privacy',
  'terms',
  'cookies',
  'acceptable-use',
  'data-processing',
]);
const VALID_TOOL_IDS = new Set<ScanToolId>([
  'dns',
  'status',
  'redirect',
  'brokenlink',
  'openport',
  'tls',
  'ping',
  'loadtime',
]);
const VALID_GUIDE_DIAGRAMS = new Set<GuideDiagramKey>([
  'dns-records',
  'dns-propagation',
  'http-status',
  'redirects',
  'broken-links',
  'open-ports',
  'tls-handshake',
  'network-ping',
  'load-waterfall',
  'security-hygiene',
]);
const VALID_CHANGELOG_CATEGORIES = new Set<ChangelogCategory>([
  'Feature',
  'Improvement',
  'Security Fix',
  'Platform Update',
]);

function isValidHttpUrl(val: string): boolean {
  if (!val) return false;
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function generatePartnerReferralCode(businessName: string): string {
  const prefix = businessName
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4)
    .padEnd(2, 'X');
  return `MP-${prefix}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

function requireCmsSection(section: CmsPermissionKey) {
  return (req: AdminAuthRequest, res: Response, next: NextFunction): void => {
    const role = req.adminSession?.role;
    const uid = req.user?.uid;
    const email = req.user?.email;
    if (!role || !uid) {
      res.status(401).json({ ok: false, error: 'Administrator session is required.' });
      return;
    }
    if (!hasCmsPermission(role, uid, email, section)) {
      res.status(403).json({
        ok: false,
        error: `Your administrator role does not have permission to manage the "${section}" CMS section.`,
      });
      return;
    }
    next();
  };
}

export function createCmsRouter(): Router {
  const router = express.Router();

  const uploadJsonParser = express.json({
    limit: '8mb',
    verify: (req, _res, buf) => {
      (req as Request & { rawBody?: string }).rawBody = buf.toString('utf8');
    },
  });

  const parseUploadBody = (req: Request, res: Response, next: NextFunction): void => {
    const ctxReq = req as Request & { _body?: boolean };
    if (ctxReq._body || req.readableEnded) {
      next();
      return;
    }
    uploadJsonParser(req, res, next);
  };

  // ==========================================
  // PUBLIC CMS & COMPANY ROUTES
  // ==========================================

  router.get('/cms/blog', (req: Request, res: Response) => {
    const state = getRuntimeState();
    const nowMs = Date.now();
    const categoryQuery =
      typeof req.query.category === 'string' ? req.query.category.trim().toLowerCase() : '';
    const searchQuery =
      typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const page = Math.max(1, Math.round(Number(req.query.page ?? 1) || 1));
    const limit = Math.max(1, Math.min(50, Math.round(Number(req.query.limit ?? 12) || 12)));

    const published = state.cms.blogPosts
      .filter((p) => isBlogPostPubliclyVisible(p, nowMs))
      .sort((a, b) => {
        const aTime = Date.parse(a.publishedAt || a.scheduledAt || a.createdAt) || 0;
        const bTime = Date.parse(b.publishedAt || b.scheduledAt || b.createdAt) || 0;
        return bTime - aTime;
      });

    const featured = published.find((p) => p.featured) ?? published[0] ?? null;

    const filtered = published.filter((post) => {
      if (categoryQuery) {
        const catSlug = slugifyText(post.category);
        if (post.category.toLowerCase() !== categoryQuery && catSlug !== categoryQuery) {
          return false;
        }
      }
      if (searchQuery) {
        const haystack = [post.title, post.excerpt, post.category, ...post.tags]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(searchQuery)) return false;
      }
      return true;
    });

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const items = filtered.slice((safePage - 1) * limit, safePage * limit);

    res.json({
      ok: true,
      items,
      featured,
      total,
      page: safePage,
      totalPages,
      categories: BLOG_CATEGORIES,
    });
  });

  router.get('/cms/blog/:slug', (req: Request, res: Response) => {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const state = getRuntimeState();
    const nowMs = Date.now();
    const published = state.cms.blogPosts.filter((p) => isBlogPostPubliclyVisible(p, nowMs));
    const post = published.find((p) => p.slug.toLowerCase() === slug);
    if (!post) {
      res.status(404).json({ ok: false, error: 'Article not found.' });
      return;
    }
    const related = published
      .filter((p) => p.id !== post.id && (p.category === post.category || p.tags.some((t) => post.tags.includes(t))))
      .slice(0, 3);
    res.json({ ok: true, post, related });
  });

  router.get('/cms/careers', (_req: Request, res: Response) => {
    const state = getRuntimeState();
    const jobs = state.cms.jobListings.filter((j) => j.status === 'published');
    res.json({ ok: true, jobs });
  });

  router.post('/cms/careers/apply', parseUploadBody, (req: Request, res: Response) => {
    const rate = checkPublicCmsRateLimit(req, 'careers_apply', 8, 15 * 60 * 1000);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      res.status(429).json({
        ok: false,
        error: `Too many submissions. Please wait ${rate.retryAfterSeconds} seconds and try again.`,
      });
      return;
    }

    if (isHoneypotTriggered(req.body)) {
      res.status(400).json({ ok: false, error: 'Submission validation failed.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 120) : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 320) : '';
    const roleTitle = typeof body.roleTitle === 'string' ? body.roleTitle.trim().slice(0, 140) : '';
    const jobId = typeof body.jobId === 'string' ? body.jobId.trim().slice(0, 100) : undefined;
    const portfolioUrl = typeof body.portfolioUrl === 'string' ? body.portfolioUrl.trim().slice(0, 500) : '';
    const introduction = typeof body.introduction === 'string' ? body.introduction.trim().slice(0, 4000) : '';
    const resumeFile = body.resumeFile as
      | { fileName?: string; mimeType?: string; contentBase64?: string }
      | undefined;

    if (!name || !VALID_EMAIL_RE.test(email) || !roleTitle || !introduction) {
      res.status(400).json({
        ok: false,
        error: 'Name, valid email address, position or area of interest, and introduction are required.',
      });
      return;
    }
    if (portfolioUrl && !isValidHttpUrl(portfolioUrl)) {
      res.status(400).json({ ok: false, error: 'LinkedIn / portfolio URL must start with http:// or https://.' });
      return;
    }
    if (!resumeFile || typeof resumeFile.fileName !== 'string' || typeof resumeFile.contentBase64 !== 'string') {
      res.status(400).json({ ok: false, error: 'Please upload a valid resume (.pdf, .doc, or .docx).' });
      return;
    }

    const saved = saveUploadedFile(
      {
        fileName: resumeFile.fileName,
        mimeType: resumeFile.mimeType || '',
        contentBase64: resumeFile.contentBase64,
      },
      'resume'
    );
    if (!saved.ok) {
      res.status(400).json({ ok: false, error: saved.error });
      return;
    }

    const nowIso = new Date().toISOString();
    const record: JobApplicationRecord = {
      id: `jobapp_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      name,
      email,
      roleTitle,
      ...(jobId ? { jobId } : {}),
      ...(portfolioUrl ? { portfolioUrl } : {}),
      introduction,
      resumeFileId: saved.meta.id,
      resumeFileName: saved.meta.originalName,
      resumeMimeType: saved.meta.mimeType,
      resumeSizeBytes: saved.meta.sizeBytes,
      status: 'New',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const state = getRuntimeState();
    state.cms.jobApplications.unshift(record);
    if (state.cms.jobApplications.length > 500) {
      state.cms.jobApplications = state.cms.jobApplications.slice(0, 500);
    }
    persistRuntimeState();
    res.status(201).json({
      ok: true,
      id: record.id,
      message: 'Application received. Our team reviews candidate submissions as openings arise.',
    });
  });

  router.post('/cms/partners/apply', (req: Request, res: Response) => {
    const rate = checkPublicCmsRateLimit(req, 'partners_apply', 8, 15 * 60 * 1000);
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

    const body = (req.body ?? {}) as Record<string, unknown>;
    const fullName = typeof body.fullName === 'string' ? body.fullName.trim().slice(0, 120) : '';
    const businessName = typeof body.businessName === 'string' ? body.businessName.trim().slice(0, 160) : '';
    const workEmail =
      typeof body.workEmail === 'string' ? body.workEmail.trim().toLowerCase().slice(0, 320) : '';
    const websiteUrl = typeof body.websiteUrl === 'string' ? body.websiteUrl.trim().slice(0, 320) : '';
    const country = typeof body.country === 'string' ? body.country.trim().slice(0, 100) : '';
    const partnershipType = body.partnershipType as PartnerCategory;
    const estimatedCustomers =
      typeof body.estimatedCustomers === 'string' ? body.estimatedCustomers.trim().slice(0, 100) : '';
    const shortDescription =
      typeof body.shortDescription === 'string' ? body.shortDescription.trim().slice(0, 3000) : '';
    const additionalInfo =
      typeof body.additionalInfo === 'string' ? body.additionalInfo.trim().slice(0, 2000) : '';

    if (
      !fullName ||
      !businessName ||
      !VALID_EMAIL_RE.test(workEmail) ||
      !isValidHttpUrl(websiteUrl) ||
      !country ||
      !VALID_PARTNER_CATEGORIES.has(partnershipType) ||
      !estimatedCustomers ||
      !shortDescription
    ) {
      res.status(400).json({
        ok: false,
        error: 'All required partner application fields and a valid http(s) website URL are required.',
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const record: PartnerApplicationRecord = {
      id: `ptnapp_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      fullName,
      businessName,
      workEmail,
      websiteUrl,
      country,
      partnershipType,
      estimatedCustomers,
      shortDescription,
      ...(additionalInfo ? { additionalInfo } : {}),
      status: 'New',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const state = getRuntimeState();
    state.cms.partnerApplications.unshift(record);
    if (state.cms.partnerApplications.length > 500) {
      state.cms.partnerApplications = state.cms.partnerApplications.slice(0, 500);
    }
    persistRuntimeState();
    res.status(201).json({
      ok: true,
      id: record.id,
      message: 'Partner application submitted for team review.',
    });
  });

  router.post('/cms/security/report', parseUploadBody, (req: Request, res: Response) => {
    const rate = checkPublicCmsRateLimit(req, 'security_report', 8, 15 * 60 * 1000);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      res.status(429).json({
        ok: false,
        error: `Rate limit reached. Please wait ${rate.retryAfterSeconds} seconds before submitting another report.`,
      });
      return;
    }
    if (isHoneypotTriggered(req.body)) {
      res.status(400).json({ ok: false, error: 'Submission validation failed.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const reporterName =
      typeof body.reporterName === 'string' ? body.reporterName.trim().slice(0, 120) : undefined;
    const reporterEmail =
      typeof body.reporterEmail === 'string' ? body.reporterEmail.trim().toLowerCase().slice(0, 320) : '';
    const category = body.category as SecurityReportCategory;
    const affectedUrlOrComponent =
      typeof body.affectedUrlOrComponent === 'string'
        ? body.affectedUrlOrComponent.trim().slice(0, 300)
        : '';
    const description =
      typeof body.description === 'string' ? body.description.trim().slice(0, 5000) : '';
    const stepsToReproduce =
      typeof body.stepsToReproduce === 'string' ? body.stepsToReproduce.trim().slice(0, 5000) : '';

    if (
      !VALID_EMAIL_RE.test(reporterEmail) ||
      !VALID_SECURITY_CATEGORIES.has(category) ||
      !affectedUrlOrComponent ||
      !description ||
      !stepsToReproduce
    ) {
      res.status(400).json({
        ok: false,
        error: 'Valid email, category, affected component/URL, description, and reproduction steps are required.',
      });
      return;
    }

    let attachmentMeta:
      | { id: string; originalName: string; mimeType: string; sizeBytes: number }
      | undefined;
    const attachmentFile = body.attachmentFile as
      | { fileName?: string; mimeType?: string; contentBase64?: string }
      | undefined;
    if (attachmentFile && attachmentFile.fileName && attachmentFile.contentBase64) {
      const saved = saveUploadedFile(
        {
          fileName: attachmentFile.fileName,
          mimeType: attachmentFile.mimeType || '',
          contentBase64: attachmentFile.contentBase64,
        },
        'security_attachment'
      );
      if (!saved.ok) {
        res.status(400).json({ ok: false, error: saved.error });
        return;
      }
      attachmentMeta = saved.meta;
    }

    const nowIso = new Date().toISOString();
    const report: SecurityReportRecord = {
      id: `sec_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      ...(reporterName ? { reporterName } : {}),
      reporterEmail,
      category,
      affectedUrlOrComponent,
      description,
      stepsToReproduce,
      ...(attachmentMeta
        ? {
            attachmentFileId: attachmentMeta.id,
            attachmentFileName: attachmentMeta.originalName,
            attachmentMimeType: attachmentMeta.mimeType,
            attachmentSizeBytes: attachmentMeta.sizeBytes,
          }
        : {}),
      status: 'New',
      severity: 'Unassigned',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const state = getRuntimeState();
    state.cms.securityReports.unshift(report);
    if (state.cms.securityReports.length > 500) {
      state.cms.securityReports = state.cms.securityReports.slice(0, 500);
    }
    persistRuntimeState();
    res.status(201).json({
      ok: true,
      id: report.id,
      message: 'Responsible disclosure report recorded for security review.',
    });
  });

  router.get('/cms/guides', (_req: Request, res: Response) => {
    const items = getRuntimeState()
      .cms.guides.filter((g) => g.published)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    res.json({ ok: true, items });
  });

  router.get('/cms/guides/:slug', (req: Request, res: Response) => {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const state = getRuntimeState();
    const published = state.cms.guides.filter((g) => g.published);
    const guide = published.find((g) => g.slug.toLowerCase() === slug);
    if (!guide) {
      res.status(404).json({ ok: false, error: 'Guide not found.' });
      return;
    }
    const nowMs = Date.now();
    const relatedPosts = state.cms.blogPosts
      .filter((p) => isBlogPostPubliclyVisible(p, nowMs) && guide.relatedBlogSlugs.includes(p.slug))
      .slice(0, 3);
    res.json({ ok: true, guide, relatedPosts });
  });

  router.get('/cms/faqs', (_req: Request, res: Response) => {
    const items = getRuntimeState()
      .cms.faqs.filter((f) => f.published)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    res.json({ ok: true, items, topics: FAQ_TOPICS });
  });

  router.get('/cms/changelog', (_req: Request, res: Response) => {
    const items = getRuntimeState()
      .cms.changelogEntries.filter((c) => c.published)
      .sort((a, b) => Date.parse(b.releaseDate) - Date.parse(a.releaseDate));
    res.json({ ok: true, items });
  });

  router.get('/cms/legal/:slug', (req: Request, res: Response) => {
    const slug = String(req.params.slug || '').trim().toLowerCase() as LegalDocumentSlug;
    if (!VALID_LEGAL_SLUGS.has(slug)) {
      res.status(404).json({ ok: false, error: 'Legal document not found.' });
      return;
    }
    const doc = getRuntimeState().cms.legalDocuments[slug];
    if (!doc) {
      res.status(404).json({ ok: false, error: 'Legal document not found.' });
      return;
    }
    res.json({ ok: true, document: doc });
  });

  router.get('/cms/status', (_req: Request, res: Response) => {
    res.json({ ok: true, status: computePublicPlatformHealthStatus() });
  });

  router.post('/cms/newsletter/subscribe', (req: Request, res: Response) => {
    const rate = checkPublicCmsRateLimit(req, 'newsletter_sub', 10, 15 * 60 * 1000);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      res.status(429).json({ ok: false, error: 'Too many requests. Please try again later.' });
      return;
    }
    if (isHoneypotTriggered(req.body)) {
      res.status(400).json({ ok: false, error: 'Validation failed.' });
      return;
    }

    const email =
      typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 320) : '';
    const source =
      typeof req.body?.source === 'string' ? req.body.source.trim().slice(0, 60) : 'blog';
    if (!VALID_EMAIL_RE.test(email)) {
      res.status(400).json({ ok: false, error: 'Please enter a valid email address.' });
      return;
    }

    const state = getRuntimeState();
    const nowIso = new Date().toISOString();
    const existing = state.cms.newsletterSubscribers.find((n) => n.email === email);
    if (existing) {
      existing.status = 'subscribed';
      existing.source = source || existing.source;
      existing.updatedAt = nowIso;
      persistRuntimeState();
      res.json({ ok: true, subscribed: true, message: 'Subscription confirmed.' });
      return;
    }

    const record: NewsletterSubscriberRecord = {
      id: `nws_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      email,
      status: 'subscribed',
      source: source || 'blog',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    state.cms.newsletterSubscribers.unshift(record);
    persistRuntimeState();
    res.status(201).json({ ok: true, subscribed: true, message: 'Subscribed to MeshPilot product updates.' });
  });

  // Public CMS cover image delivery ONLY (never serves resumes or security attachments)
  router.get('/cms/media/:fileId', (req: Request, res: Response) => {
    const fileId = String(req.params.fileId || '').trim();
    const loaded = readUploadedFileBuffer(fileId);
    if (!loaded || loaded.meta.category !== 'cms_media') {
      res.status(404).json({ ok: false, error: 'Media asset not found.' });
      return;
    }
    res.setHeader('Content-Type', loaded.meta.mimeType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(loaded.buffer);
  });

  // ==========================================
  // ADMIN CMS MANAGEMENT & RBAC ROUTES
  // ==========================================

  router.get(
    '/admin/cms/overview',
    requireAuth,
    requireAdminRole(['super_admin', 'admin', 'support_admin']),
    (req: AdminAuthRequest, res: Response) => {
      const role = req.adminSession!.role;
      const allowedSections = getAdminAllowedCmsSections(role, req.user!.uid, req.user!.email);
      const allowed = new Set<CmsPermissionKey>(allowedSections);
      const state = getRuntimeState();

      res.json({
        ok: true,
        allowedSections,
        blogPosts: allowed.has('blog') ? state.cms.blogPosts : [],
        guides: allowed.has('guides') ? state.cms.guides : [],
        faqs: allowed.has('help') ? state.cms.faqs : [],
        changelogEntries: allowed.has('changelog') ? state.cms.changelogEntries : [],
        legalDocuments: allowed.has('legal') ? state.cms.legalDocuments : {},
        jobListings: allowed.has('careers') ? state.cms.jobListings : [],
        jobApplications: allowed.has('careers') ? state.cms.jobApplications : [],
        partnerApplications: allowed.has('partners') ? state.cms.partnerApplications : [],
        partners: allowed.has('partners') ? state.cms.partners : [],
        securityReports: allowed.has('security') ? state.cms.securityReports : [],
        contactSubmissions: allowed.has('contact') ? state.contactSubmissions : [],
        newsletterSubscribers: allowed.has('newsletter') ? state.cms.newsletterSubscribers : [],
      });
    }
  );

  // --- Blog CRUD ---
  router.post(
    '/admin/cms/blog',
    requireAuth,
    requireAdminRole(['super_admin', 'admin', 'support_admin']),
    requireCmsSection('blog'),
    (req: AdminAuthRequest, res: Response) => {
      const body = (req.body ?? {}) as Partial<BlogPostRecord>;
      const title = typeof body.title === 'string' ? body.title.trim().slice(0, 180) : '';
      const rawSlug = typeof body.slug === 'string' && body.slug.trim() ? body.slug : title;
      const slug = slugifyText(rawSlug);
      const excerpt = typeof body.excerpt === 'string' ? body.excerpt.trim().slice(0, 500) : '';
      const content = typeof body.content === 'string' ? body.content.trim().slice(0, 50000) : '';
      const category = VALID_BLOG_CATEGORIES.has(body.category as BlogCategory)
        ? (body.category as BlogCategory)
        : 'Website Security';
      const status: BlogPostStatus =
        body.status === 'draft' || body.status === 'scheduled' || body.status === 'published'
          ? body.status
          : 'draft';
      const authorName =
        typeof body.authorName === 'string' && body.authorName.trim()
          ? body.authorName.trim().slice(0, 100)
          : 'MeshPilot Editorial Team';
      const tags = Array.isArray(body.tags)
        ? body.tags.filter((t): t is string => typeof t === 'string' && Boolean(t.trim())).slice(0, 10)
        : [];
      const readMinutes = Math.max(1, Math.min(60, Math.round(Number(body.readMinutes ?? 5) || 5)));

      if (!title || !slug || !excerpt || !content) {
        res.status(400).json({ ok: false, error: 'Title, slug, excerpt, and article content are required.' });
        return;
      }

      const state = getRuntimeState();
      const id =
        typeof body.id === 'string' && body.id.trim()
          ? body.id.trim()
          : `blog_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const existingIdx = state.cms.blogPosts.findIndex((p) => p.id === id);
      const existing = existingIdx >= 0 ? state.cms.blogPosts[existingIdx] : undefined;

      const duplicateSlug = state.cms.blogPosts.find(
        (p) => p.slug.toLowerCase() === slug.toLowerCase() && p.id !== id
      );
      if (duplicateSlug) {
        res.status(409).json({ ok: false, error: 'Another blog post already uses that URL slug.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const record: BlogPostRecord = {
        id,
        title,
        slug,
        excerpt,
        content,
        category,
        tags,
        ...(typeof body.coverImageUrl === 'string' && body.coverImageUrl.trim()
          ? { coverImageUrl: body.coverImageUrl.trim().slice(0, 400) }
          : {}),
        authorName,
        status,
        featured: Boolean(body.featured),
        readMinutes,
        publishedAt:
          status === 'published'
            ? (typeof body.publishedAt === 'string' && body.publishedAt.trim()
                ? body.publishedAt
                : existing?.publishedAt || nowIso)
            : body.publishedAt || existing?.publishedAt,
        ...(status === 'scheduled' && typeof body.scheduledAt === 'string' && body.scheduledAt
          ? { scheduledAt: body.scheduledAt }
          : {}),
        ...(typeof body.seoTitle === 'string' && body.seoTitle.trim()
          ? { seoTitle: body.seoTitle.trim().slice(0, 160) }
          : {}),
        ...(typeof body.seoDescription === 'string' && body.seoDescription.trim()
          ? { seoDescription: body.seoDescription.trim().slice(0, 320) }
          : {}),
        createdAt: existing?.createdAt ?? nowIso,
        updatedAt: nowIso,
      };

      if (record.featured) {
        state.cms.blogPosts = state.cms.blogPosts.map((p) =>
          p.id === record.id ? p : { ...p, featured: false }
        );
      }

      if (existingIdx >= 0) {
        state.cms.blogPosts[existingIdx] = record;
      } else {
        state.cms.blogPosts.unshift(record);
      }

      appendServerAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession!.role,
        action: existing ? 'cms.blog.updated' : 'cms.blog.created',
        targetType: 'blogPost',
        targetId: record.id,
        summary: `${existing ? 'Updated' : 'Created'} blog post "${record.title}" (${record.status}).`,
      });
      persistRuntimeState();
      res.json({ ok: true, post: record });
    }
  );

  router.delete(
    '/admin/cms/blog/:id',
    requireAuth,
    requireAdminRole(['super_admin', 'admin', 'support_admin']),
    requireCmsSection('blog'),
    (req: AdminAuthRequest, res: Response) => {
      const id = String(req.params.id || '').trim();
      const state = getRuntimeState();
      const existing = state.cms.blogPosts.find((p) => p.id === id);
      if (!existing) {
        res.status(404).json({ ok: false, error: 'Blog post not found.' });
        return;
      }
      state.cms.blogPosts = state.cms.blogPosts.filter((p) => p.id !== id);
      appendServerAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession!.role,
        action: 'cms.blog.deleted',
        targetType: 'blogPost',
        targetId: id,
        summary: `Deleted blog post "${existing.title}".`,
      });
      persistRuntimeState();
      res.json({ ok: true });
    }
  );

  // --- Careers Jobs & Applications ---
  router.post(
    '/admin/cms/careers/jobs',
    requireAuth,
    requireAdminRole(['super_admin', 'admin', 'support_admin']),
    requireCmsSection('careers'),
    (req: AdminAuthRequest, res: Response) => {
      const body = (req.body ?? {}) as Partial<JobListingRecord>;
      const title = typeof body.title === 'string' ? body.title.trim().slice(0, 140) : '';
      const department = typeof body.department === 'string' ? body.department.trim().slice(0, 100) : '';
      const locationType =
        body.locationType === 'Hybrid' || body.locationType === 'On-Site' ? body.locationType : 'Remote';
      const employmentType =
        body.employmentType === 'Part-Time' || body.employmentType === 'Contract'
          ? body.employmentType
          : 'Full-Time';
      const summary = typeof body.summary === 'string' ? body.summary.trim().slice(0, 2000) : '';
      const status: JobListingStatus =
        body.status === 'published' || body.status === 'closed' ? body.status : 'draft';
      const responsibilities = Array.isArray(body.responsibilities)
        ? body.responsibilities.filter((r): r is string => typeof r === 'string' && Boolean(r.trim())).slice(0, 20)
        : [];
      const requirements = Array.isArray(body.requirements)
        ? body.requirements.filter((r): r is string => typeof r === 'string' && Boolean(r.trim())).slice(0, 20)
        : [];

      if (!title || !department || !summary) {
        res.status(400).json({ ok: false, error: 'Role title, department, and summary are required.' });
        return;
      }

      const state = getRuntimeState();
      const id =
        typeof body.id === 'string' && body.id.trim()
          ? body.id.trim()
          : `job_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const existingIdx = state.cms.jobListings.findIndex((j) => j.id === id);
      const existing = existingIdx >= 0 ? state.cms.jobListings[existingIdx] : undefined;
      const nowIso = new Date().toISOString();

      const record: JobListingRecord = {
        id,
        title,
        department,
        locationType,
        employmentType,
        summary,
        responsibilities,
        requirements,
        status,
        publishedAt: status === 'published' ? existing?.publishedAt || nowIso : existing?.publishedAt,
        createdAt: existing?.createdAt ?? nowIso,
        updatedAt: nowIso,
      };
      if (existingIdx >= 0) {
        state.cms.jobListings[existingIdx] = record;
      } else {
        state.cms.jobListings.unshift(record);
      }

      appendServerAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession!.role,
        action: existing ? 'cms.job.updated' : 'cms.job.created',
        targetType: 'jobListing',
        targetId: record.id,
        summary: `${existing ? 'Updated' : 'Created'} job listing "${record.title}" (${record.status}).`,
      });
      persistRuntimeState();
      res.json({ ok: true, job: record });
    }
  );

  router.delete(
    '/admin/cms/careers/jobs/:id',
    requireAuth,
    requireAdminRole(['super_admin', 'admin', 'support_admin']),
    requireCmsSection('careers'),
    (req: AdminAuthRequest, res: Response) => {
      const id = String(req.params.id || '').trim();
      const state = getRuntimeState();
      const existing = state.cms.jobListings.find((j) => j.id === id);
      if (!existing) {
        res.status(404).json({ ok: false, error: 'Job listing not found.' });
        return;
      }
      state.cms.jobListings = state.cms.jobListings.filter((j) => j.id !== id);
      appendServerAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession!.role,
        action: 'cms.job.deleted',
        targetType: 'jobListing',
        targetId: id,
        summary: `Deleted job listing "${existing.title}".`,
      });
      persistRuntimeState();
      res.json({ ok: true });
    }
  );

  router.patch(
    '/admin/cms/careers/applications/:id',
    requireAuth,
    requireAdminRole(['super_admin', 'admin', 'support_admin']),
    requireCmsSection('careers'),
    (req: AdminAuthRequest, res: Response) => {
      const id = String(req.params.id || '').trim();
      const state = getRuntimeState();
      const app = state.cms.jobApplications.find((a) => a.id === id);
      if (!app) {
        res.status(404).json({ ok: false, error: 'Job application not found.' });
        return;
      }
      const nextStatus = req.body?.status as JobApplicationStatus | undefined;
      if (
        nextStatus === 'New' ||
        nextStatus === 'In Review' ||
        nextStatus === 'Shortlisted' ||
        nextStatus === 'Rejected' ||
        nextStatus === 'Archived'
      ) {
        app.status = nextStatus;
      }
      if (typeof req.body?.adminNotes === 'string') {
        app.adminNotes = req.body.adminNotes.slice(0, 2000);
      }
      app.updatedAt = new Date().toISOString();

      appendServerAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession!.role,
        action: 'cms.job_application.updated',
        targetType: 'jobApplication',
        targetId: app.id,
        summary: `Updated job application for ${app.name} (${app.status}).`,
      });
      persistRuntimeState();
      res.json({ ok: true, application: app });
    }
  );

  // --- Partners Applications & Accounts ---
  router.patch(
    '/admin/cms/partners/applications/:id',
    requireAuth,
    requireAdminRole(['super_admin', 'admin', 'support_admin']),
    requireCmsSection('partners'),
    (req: AdminAuthRequest, res: Response) => {
      const id = String(req.params.id || '').trim();
      const state = getRuntimeState();
      const application = state.cms.partnerApplications.find((a) => a.id === id);
      if (!application) {
        res.status(404).json({ ok: false, error: 'Partner application not found.' });
        return;
      }

      const nextStatus = req.body?.status as PartnerApplicationStatus | undefined;
      if (
        nextStatus === 'New' ||
        nextStatus === 'In Review' ||
        nextStatus === 'Approved' ||
        nextStatus === 'Rejected'
      ) {
        application.status = nextStatus;
      }
      if (typeof req.body?.adminNotes === 'string') {
        application.adminNotes = req.body.adminNotes.slice(0, 2000);
      }
      const nowIso = new Date().toISOString();
      application.updatedAt = nowIso;

      let partnerAccount: PartnerAccountRecord | undefined;
      if (application.status === 'Approved') {
        const existingPartner = state.cms.partners.find(
          (p) =>
            p.applicationId === application.id ||
            p.workEmail.toLowerCase() === application.workEmail.toLowerCase()
        );
        if (existingPartner) {
          existingPartner.status = 'Active';
          existingPartner.updatedAt = nowIso;
          partnerAccount = existingPartner;
        } else {
          partnerAccount = {
            id: `ptn_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
            applicationId: application.id,
            fullName: application.fullName,
            businessName: application.businessName,
            workEmail: application.workEmail,
            websiteUrl: application.websiteUrl,
            country: application.country,
            partnershipType: application.partnershipType,
            referralCode: generatePartnerReferralCode(application.businessName),
            status: 'Active',
            commissionNote:
              typeof req.body?.commissionNote === 'string'
                ? req.body.commissionNote.trim().slice(0, 300)
                : 'Configured individually per signed partnership terms.',
            approvedAt: nowIso,
            updatedAt: nowIso,
          };
          state.cms.partners.unshift(partnerAccount);
        }
      }

      appendServerAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession!.role,
        action: 'cms.partner_application.updated',
        targetType: 'partnerApplication',
        targetId: application.id,
        summary: `Updated partner application for ${application.businessName} (${application.status}).`,
      });
      persistRuntimeState();
      res.json({ ok: true, application, partner: partnerAccount });
    }
  );

  router.post(
    '/admin/cms/partners',
    requireAuth,
    requireAdminRole(['super_admin', 'admin', 'support_admin']),
    requireCmsSection('partners'),
    (req: AdminAuthRequest, res: Response) => {
      const body = (req.body ?? {}) as Partial<PartnerAccountRecord>;
      const fullName = typeof body.fullName === 'string' ? body.fullName.trim().slice(0, 120) : '';
      const businessName =
        typeof body.businessName === 'string' ? body.businessName.trim().slice(0, 160) : '';
      const workEmail =
        typeof body.workEmail === 'string' ? body.workEmail.trim().toLowerCase().slice(0, 320) : '';
      const websiteUrl = typeof body.websiteUrl === 'string' ? body.websiteUrl.trim().slice(0, 320) : '';
      const country = typeof body.country === 'string' ? body.country.trim().slice(0, 100) : '';
      const partnershipType = VALID_PARTNER_CATEGORIES.has(body.partnershipType as PartnerCategory)
        ? (body.partnershipType as PartnerCategory)
        : 'Agency Partner';
      const status =
        body.status === 'Paused' || body.status === 'Revoked' ? body.status : 'Active';

      if (!fullName || !businessName || !VALID_EMAIL_RE.test(workEmail)) {
        res.status(400).json({ ok: false, error: 'Partner name, business name, and valid email are required.' });
        return;
      }

      const state = getRuntimeState();
      const id =
        typeof body.id === 'string' && body.id.trim()
          ? body.id.trim()
          : `ptn_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const existingIdx = state.cms.partners.findIndex((p) => p.id === id);
      const existing = existingIdx >= 0 ? state.cms.partners[existingIdx] : undefined;
      const nowIso = new Date().toISOString();

      const record: PartnerAccountRecord = {
        id,
        ...(existing?.applicationId ? { applicationId: existing.applicationId } : {}),
        fullName,
        businessName,
        workEmail,
        websiteUrl: websiteUrl || existing?.websiteUrl || 'https://example.com',
        country: country || existing?.country || 'Unspecified',
        partnershipType,
        referralCode:
          typeof body.referralCode === 'string' && body.referralCode.trim()
            ? body.referralCode.trim().toUpperCase().slice(0, 32)
            : existing?.referralCode || generatePartnerReferralCode(businessName),
        status,
        ...(typeof body.commissionNote === 'string'
          ? { commissionNote: body.commissionNote.trim().slice(0, 300) }
          : {}),
        ...(typeof body.adminNotes === 'string' ? { adminNotes: body.adminNotes.slice(0, 2000) } : {}),
        approvedAt: existing?.approvedAt ?? nowIso,
        updatedAt: nowIso,
      };
      if (existingIdx >= 0) {
        state.cms.partners[existingIdx] = record;
      } else {
        state.cms.partners.unshift(record);
      }

      appendServerAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession!.role,
        action: existing ? 'cms.partner.updated' : 'cms.partner.created',
        targetType: 'partnerAccount',
        targetId: record.id,
        summary: `${existing ? 'Updated' : 'Created'} partner record ${record.businessName} (${record.status}).`,
      });
      persistRuntimeState();
      res.json({ ok: true, partner: record });
    }
  );

  // --- Security Disclosures ---
  router.patch(
    '/admin/cms/security/reports/:id',
    requireAuth,
    requireAdminRole(['super_admin', 'admin', 'support_admin']),
    requireCmsSection('security'),
    (req: AdminAuthRequest, res: Response) => {
      const id = String(req.params.id || '').trim();
      const state = getRuntimeState();
      const report = state.cms.securityReports.find((r) => r.id === id);
      if (!report) {
        res.status(404).json({ ok: false, error: 'Security report not found.' });
        return;
      }
      const nextStatus = req.body?.status as SecurityReportStatus | undefined;
      if (
        nextStatus === 'New' ||
        nextStatus === 'Triaging' ||
        nextStatus === 'Validated' ||
        nextStatus === 'Resolved' ||
        nextStatus === 'Informational'
      ) {
        report.status = nextStatus;
      }
      const nextSeverity = req.body?.severity as SecurityReportSeverity | undefined;
      if (
        nextSeverity === 'Low' ||
        nextSeverity === 'Medium' ||
        nextSeverity === 'High' ||
        nextSeverity === 'Critical' ||
        nextSeverity === 'Unassigned'
      ) {
        report.severity = nextSeverity;
      }
      if (typeof req.body?.adminNotes === 'string') {
        report.adminNotes = req.body.adminNotes.slice(0, 4000);
      }
      report.updatedAt = new Date().toISOString();

      appendServerAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession!.role,
        action: 'cms.security_report.updated',
        targetType: 'securityReport',
        targetId: report.id,
        summary: `Updated security disclosure ${report.id} (${report.status}, ${report.severity}).`,
      });
      persistRuntimeState();
      res.json({ ok: true, report });
    }
  );

  // --- FAQs CRUD ---
  router.post(
    '/admin/cms/faqs',
    requireAuth,
    requireAdminRole(['super_admin', 'admin', 'support_admin']),
    requireCmsSection('help'),
    (req: AdminAuthRequest, res: Response) => {
      const body = (req.body ?? {}) as Partial<FaqItemRecord>;
      const topic = VALID_FAQ_TOPICS.has(body.topic as FaqTopic)
        ? (body.topic as FaqTopic)
        : 'Getting Started';
      const question = typeof body.question === 'string' ? body.question.trim().slice(0, 300) : '';
      const answer = typeof body.answer === 'string' ? body.answer.trim().slice(0, 4000) : '';
      const sortOrder = Math.max(1, Math.min(999, Math.round(Number(body.sortOrder ?? 10) || 10)));
      const published = typeof body.published === 'boolean' ? body.published : true;

      if (!question || !answer) {
        res.status(400).json({ ok: false, error: 'Question and answer are required.' });
        return;
      }

      const state = getRuntimeState();
      const id =
        typeof body.id === 'string' && body.id.trim()
          ? body.id.trim()
          : `faq_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const existingIdx = state.cms.faqs.findIndex((f) => f.id === id);
      const existing = existingIdx >= 0 ? state.cms.faqs[existingIdx] : undefined;
      const nowIso = new Date().toISOString();

      const record: FaqItemRecord = {
        id,
        topic,
        question,
        answer,
        sortOrder,
        published,
        createdAt: existing?.createdAt ?? nowIso,
        updatedAt: nowIso,
      };
      if (existingIdx >= 0) {
        state.cms.faqs[existingIdx] = record;
      } else {
        state.cms.faqs.push(record);
      }

      appendServerAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession!.role,
        action: existing ? 'cms.faq.updated' : 'cms.faq.created',
        targetType: 'faqItem',
        targetId: record.id,
        summary: `${existing ? 'Updated' : 'Created'} FAQ "${record.question.slice(0, 60)}".`,
      });
      persistRuntimeState();
      res.json({ ok: true, faq: record });
    }
  );

  router.delete(
    '/admin/cms/faqs/:id',
    requireAuth,
    requireAdminRole(['super_admin', 'admin', 'support_admin']),
    requireCmsSection('help'),
    (req: AdminAuthRequest, res: Response) => {
      const id = String(req.params.id || '').trim();
      const state = getRuntimeState();
      const existing = state.cms.faqs.find((f) => f.id === id);
      if (!existing) {
        res.status(404).json({ ok: false, error: 'FAQ not found.' });
        return;
      }
      state.cms.faqs = state.cms.faqs.filter((f) => f.id !== id);
      appendServerAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession!.role,
        action: 'cms.faq.deleted',
        targetType: 'faqItem',
        targetId: id,
        summary: `Deleted FAQ "${existing.question.slice(0, 60)}".`,
      });
      persistRuntimeState();
      res.json({ ok: true });
    }
  );

  // --- Guides CRUD ---
  router.post(
    '/admin/cms/guides',
    requireAuth,
    requireAdminRole(['super_admin', 'admin', 'support_admin']),
    requireCmsSection('guides'),
    (req: AdminAuthRequest, res: Response) => {
      const body = (req.body ?? {}) as Partial<GuideArticleRecord>;
      const title = typeof body.title === 'string' ? body.title.trim().slice(0, 180) : '';
      const rawSlug = typeof body.slug === 'string' && body.slug.trim() ? body.slug : title;
      const slug = slugifyText(rawSlug);
      const category = typeof body.category === 'string' ? body.category.trim().slice(0, 80) : 'Diagnostics';
      const summary = typeof body.summary === 'string' ? body.summary.trim().slice(0, 500) : '';
      const diagramKey = VALID_GUIDE_DIAGRAMS.has(body.diagramKey as GuideDiagramKey)
        ? (body.diagramKey as GuideDiagramKey)
        : 'dns-records';
      const relatedToolId = VALID_TOOL_IDS.has(body.relatedToolId as ScanToolId)
        ? (body.relatedToolId as ScanToolId)
        : undefined;
      const published = typeof body.published === 'boolean' ? body.published : true;
      const sortOrder = Math.max(1, Math.min(999, Math.round(Number(body.sortOrder ?? 10) || 10)));
      const sections = Array.isArray(body.sections)
        ? body.sections
            .filter(
              (s) =>
                s &&
                typeof s.heading === 'string' &&
                s.heading.trim() &&
                typeof s.body === 'string' &&
                s.body.trim()
            )
            .map((s) => ({
              heading: s.heading.trim().slice(0, 160),
              body: s.body.trim().slice(0, 6000),
              ...(Array.isArray(s.steps)
                ? {
                    steps: s.steps
                      .filter((st): st is string => typeof st === 'string' && Boolean(st.trim()))
                      .slice(0, 15),
                  }
                : {}),
            }))
        : [];
      const relatedBlogSlugs = Array.isArray(body.relatedBlogSlugs)
        ? body.relatedBlogSlugs.filter((s): s is string => typeof s === 'string' && Boolean(s.trim())).slice(0, 5)
        : [];

      if (!title || !slug || !summary || sections.length === 0) {
        res.status(400).json({ ok: false, error: 'Title, slug, summary, and at least one guide section are required.' });
        return;
      }

      const state = getRuntimeState();
      const id =
        typeof body.id === 'string' && body.id.trim()
          ? body.id.trim()
          : `guide_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const existingIdx = state.cms.guides.findIndex((g) => g.id === id);
      const existing = existingIdx >= 0 ? state.cms.guides[existingIdx] : undefined;
      const duplicateSlug = state.cms.guides.find(
        (g) => g.slug.toLowerCase() === slug.toLowerCase() && g.id !== id
      );
      if (duplicateSlug) {
        res.status(409).json({ ok: false, error: 'Another guide already uses that slug.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const record: GuideArticleRecord = {
        id,
        title,
        slug,
        category,
        summary,
        sections,
        diagramKey,
        ...(relatedToolId ? { relatedToolId } : {}),
        relatedBlogSlugs,
        published,
        sortOrder,
        createdAt: existing?.createdAt ?? nowIso,
        updatedAt: nowIso,
      };
      if (existingIdx >= 0) {
        state.cms.guides[existingIdx] = record;
      } else {
        state.cms.guides.push(record);
      }

      appendServerAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession!.role,
        action: existing ? 'cms.guide.updated' : 'cms.guide.created',
        targetType: 'guideArticle',
        targetId: record.id,
        summary: `${existing ? 'Updated' : 'Created'} guide "${record.title}".`,
      });
      persistRuntimeState();
      res.json({ ok: true, guide: record });
    }
  );

  router.delete(
    '/admin/cms/guides/:id',
    requireAuth,
    requireAdminRole(['super_admin', 'admin', 'support_admin']),
    requireCmsSection('guides'),
    (req: AdminAuthRequest, res: Response) => {
      const id = String(req.params.id || '').trim();
      const state = getRuntimeState();
      const existing = state.cms.guides.find((g) => g.id === id);
      if (!existing) {
        res.status(404).json({ ok: false, error: 'Guide not found.' });
        return;
      }
      state.cms.guides = state.cms.guides.filter((g) => g.id !== id);
      appendServerAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession!.role,
        action: 'cms.guide.deleted',
        targetType: 'guideArticle',
        targetId: id,
        summary: `Deleted guide "${existing.title}".`,
      });
      persistRuntimeState();
      res.json({ ok: true });
    }
  );

  // --- Changelog CRUD ---
  router.post(
    '/admin/cms/changelog',
    requireAuth,
    requireAdminRole(['super_admin', 'admin', 'support_admin']),
    requireCmsSection('changelog'),
    (req: AdminAuthRequest, res: Response) => {
      const body = (req.body ?? {}) as Partial<ChangelogEntryRecord>;
      const version = typeof body.version === 'string' ? body.version.trim().slice(0, 40) : '';
      const title = typeof body.title === 'string' ? body.title.trim().slice(0, 180) : '';
      const category = VALID_CHANGELOG_CATEGORIES.has(body.category as ChangelogCategory)
        ? (body.category as ChangelogCategory)
        : 'Feature';
      const releaseDate =
        typeof body.releaseDate === 'string' && body.releaseDate.trim()
          ? body.releaseDate.trim().slice(0, 30)
          : new Date().toISOString().slice(0, 10);
      const summary = typeof body.summary === 'string' ? body.summary.trim().slice(0, 1500) : '';
      const items = Array.isArray(body.items)
        ? body.items.filter((i): i is string => typeof i === 'string' && Boolean(i.trim())).slice(0, 20)
        : [];
      const published = typeof body.published === 'boolean' ? body.published : true;

      if (!version || !title || !summary) {
        res.status(400).json({ ok: false, error: 'Version, title, and summary are required.' });
        return;
      }

      const state = getRuntimeState();
      const id =
        typeof body.id === 'string' && body.id.trim()
          ? body.id.trim()
          : `chg_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const existingIdx = state.cms.changelogEntries.findIndex((c) => c.id === id);
      const existing = existingIdx >= 0 ? state.cms.changelogEntries[existingIdx] : undefined;
      const nowIso = new Date().toISOString();

      const record: ChangelogEntryRecord = {
        id,
        version,
        title,
        category,
        releaseDate,
        summary,
        items,
        published,
        createdAt: existing?.createdAt ?? nowIso,
        updatedAt: nowIso,
      };
      if (existingIdx >= 0) {
        state.cms.changelogEntries[existingIdx] = record;
      } else {
        state.cms.changelogEntries.unshift(record);
      }

      appendServerAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession!.role,
        action: existing ? 'cms.changelog.updated' : 'cms.changelog.created',
        targetType: 'changelogEntry',
        targetId: record.id,
        summary: `${existing ? 'Updated' : 'Created'} changelog entry ${record.version} "${record.title}".`,
      });
      persistRuntimeState();
      res.json({ ok: true, entry: record });
    }
  );

  router.delete(
    '/admin/cms/changelog/:id',
    requireAuth,
    requireAdminRole(['super_admin', 'admin', 'support_admin']),
    requireCmsSection('changelog'),
    (req: AdminAuthRequest, res: Response) => {
      const id = String(req.params.id || '').trim();
      const state = getRuntimeState();
      const existing = state.cms.changelogEntries.find((c) => c.id === id);
      if (!existing) {
        res.status(404).json({ ok: false, error: 'Changelog entry not found.' });
        return;
      }
      state.cms.changelogEntries = state.cms.changelogEntries.filter((c) => c.id !== id);
      appendServerAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession!.role,
        action: 'cms.changelog.deleted',
        targetType: 'changelogEntry',
        targetId: id,
        summary: `Deleted changelog entry ${existing.version}.`,
      });
      persistRuntimeState();
      res.json({ ok: true });
    }
  );

  // --- Legal Pages Update ---
  router.put(
    '/admin/cms/legal/:slug',
    requireAuth,
    requireAdminRole(['super_admin', 'admin', 'support_admin']),
    requireCmsSection('legal'),
    (req: AdminAuthRequest, res: Response) => {
      const slug = String(req.params.slug || '').trim().toLowerCase() as LegalDocumentSlug;
      if (!VALID_LEGAL_SLUGS.has(slug)) {
        res.status(404).json({ ok: false, error: 'Invalid legal document slug.' });
        return;
      }

      const body = (req.body ?? {}) as Partial<LegalDocumentRecord>;
      const title = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : '';
      const subtitle = typeof body.subtitle === 'string' ? body.subtitle.trim().slice(0, 400) : '';
      const draftNotice =
        typeof body.draftNotice === 'string' ? body.draftNotice.trim().slice(0, 160) : '';
      const lastUpdated =
        typeof body.lastUpdated === 'string' && body.lastUpdated.trim()
          ? body.lastUpdated.trim().slice(0, 40)
          : new Date().toISOString().slice(0, 10);
      const sections = Array.isArray(body.sections)
        ? body.sections
            .filter(
              (s) =>
                s &&
                typeof s.heading === 'string' &&
                s.heading.trim() &&
                typeof s.body === 'string' &&
                s.body.trim()
            )
            .map((s) => ({
              heading: s.heading.trim().slice(0, 160),
              body: s.body.trim().slice(0, 8000),
            }))
        : [];

      if (!title || !subtitle || sections.length === 0) {
        res.status(400).json({ ok: false, error: 'Title, subtitle, and at least one policy section are required.' });
        return;
      }

      const state = getRuntimeState();
      const updated: LegalDocumentRecord = {
        slug,
        title,
        subtitle,
        draftNotice: draftNotice || 'Draft Policy · Pending Formal Legal Review',
        lastUpdated,
        sections,
        updatedByEmail: req.user!.email || ROOT_SUPER_ADMIN_EMAIL,
      };
      state.cms.legalDocuments[slug] = updated;

      appendServerAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession!.role,
        action: 'cms.legal.updated',
        targetType: 'legalDocument',
        targetId: slug,
        summary: `Updated legal document "${updated.title}".`,
      });
      persistRuntimeState();
      res.json({ ok: true, document: updated });
    }
  );

  // --- Newsletter Delete ---
  router.delete(
    '/admin/cms/newsletter/:id',
    requireAuth,
    requireAdminRole(['super_admin', 'admin', 'support_admin']),
    requireCmsSection('newsletter'),
    (req: AdminAuthRequest, res: Response) => {
      const id = String(req.params.id || '').trim();
      const state = getRuntimeState();
      const existing = state.cms.newsletterSubscribers.find((n) => n.id === id);
      if (!existing) {
        res.status(404).json({ ok: false, error: 'Subscriber not found.' });
        return;
      }
      state.cms.newsletterSubscribers = state.cms.newsletterSubscribers.filter((n) => n.id !== id);
      appendServerAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession!.role,
        action: 'cms.newsletter.removed',
        targetType: 'newsletterSubscriber',
        targetId: id,
        summary: `Removed newsletter subscriber ${existing.email}.`,
      });
      persistRuntimeState();
      res.json({ ok: true });
    }
  );

  // --- Admin CMS Cover Image Upload ---
  router.post(
    '/admin/cms/media',
    parseUploadBody,
    requireAuth,
    requireAdminRole(['super_admin', 'admin', 'support_admin']),
    requireCmsSection('blog'),
    (req: AdminAuthRequest, res: Response) => {
      const body = (req.body ?? {}) as { fileName?: string; mimeType?: string; contentBase64?: string };
      if (!body.fileName || !body.contentBase64) {
        res.status(400).json({ ok: false, error: 'Image fileName and contentBase64 are required.' });
        return;
      }
      const saved = saveUploadedFile(
        {
          fileName: body.fileName,
          mimeType: body.mimeType || '',
          contentBase64: body.contentBase64,
        },
        'cms_media'
      );
      if (!saved.ok) {
        res.status(400).json({ ok: false, error: saved.error });
        return;
      }
      appendServerAuditLog({
        actorUid: req.user!.uid,
        actorEmail: req.user!.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession!.role,
        action: 'cms.media.uploaded',
        targetType: 'uploadedFile',
        targetId: saved.meta.id,
        summary: `Uploaded CMS media asset ${saved.meta.originalName}.`,
      });
      res.status(201).json({
        ok: true,
        file: saved.meta,
        url: `/api/cms/media/${encodeURIComponent(saved.meta.id)}`,
      });
    }
  );

  // --- Authorized Admin File Download (Resumes & Security Attachments) ---
  router.get(
    '/admin/cms/files/:fileId',
    requireAuth,
    requireAdminRole(['super_admin', 'admin', 'support_admin']),
    (req: AdminAuthRequest, res: Response) => {
      const fileId = String(req.params.fileId || '').trim();
      const loaded = readUploadedFileBuffer(fileId);
      if (!loaded) {
        res.status(404).json({ ok: false, error: 'Requested file not found.' });
        return;
      }
      const { meta, buffer } = loaded;
      const role = req.adminSession!.role;
      const uid = req.user!.uid;
      const email = req.user!.email;

      if (meta.category === 'resume' && !hasCmsPermission(role, uid, email, 'careers')) {
        res.status(403).json({ ok: false, error: 'Careers CMS permission required to download resumes.' });
        return;
      }
      if (meta.category === 'security_attachment' && !hasCmsPermission(role, uid, email, 'security')) {
        res.status(403).json({
          ok: false,
          error: 'Security Disclosures CMS permission required to download attachments.',
        });
        return;
      }

      res.setHeader('Content-Type', meta.mimeType);
      res.setHeader('Content-Disposition', `attachment; filename="${meta.originalName}"`);
      res.setHeader('Content-Length', String(buffer.byteLength));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(buffer);
    }
  );

  return router;
}
