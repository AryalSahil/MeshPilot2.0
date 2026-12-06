import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  AdminAccountStatus,
  AdminInviteRecord,
  AdminRole,
  AnnouncementRecord,
  ApiUsageLogEntry,
  AuditLogRecord,
  BlogPostRecord,
  ChangelogEntryRecord,
  CmsPermissionKey,
  ContactSubmission,
  CouponCodeRecord,
  CouponRedemptionRecord,
  FaqItemRecord,
  GuideArticleRecord,
  InvoiceRecord,
  JobApplicationRecord,
  JobListingRecord,
  LegalDocumentRecord,
  LegalDocumentSlug,
  MaintenanceServiceKey,
  MaintenanceServiceState,
  MaintenanceServiceStatuses,
  MonitoredWebsiteRecord,
  NewsletterSubscriberRecord,
  NotificationLogRecord,
  PartnerAccountRecord,
  PartnerApplicationRecord,
  PaymentOrderRecord,
  PaymentTransactionRecord,
  PricingPlan,
  PublicSystemStatus,
  SecurityReportRecord,
  SubscriptionAssignmentHistoryEntry,
  SubscriptionStatusHistoryEntry,
  SupportTicketRecord,
  SupportTicketReplyRecord,
  SystemSettingsConfig,
  UploadedFileMetadata,
  UsagePeriodRecord,
  UserSubscriptionRecord,
} from '../../shared/types.ts';
import {
  DEFAULT_PRICING_PLANS,
  normalizeSubscriptionSource,
  normalizeSubscriptionStatus,
  resolvePlanDefaults,
} from '../../shared/subscriptionPlans.ts';
import {
  ALL_CMS_PERMISSIONS,
  DEFAULT_BLOG_POSTS,
  DEFAULT_CHANGELOG_ENTRIES,
  DEFAULT_FAQ_ITEMS,
  DEFAULT_GUIDE_ARTICLES,
  DEFAULT_LEGAL_DOCUMENTS,
  STANDARD_ADMIN_DEFAULT_CMS_PERMISSIONS,
  SUPPORT_ADMIN_DEFAULT_CMS_PERMISSIONS,
} from '../../shared/cmsDefaults.ts';

export const ROOT_SUPER_ADMIN_EMAIL = 'sahil265064@gmail.com';

const STATE_FILE_PATH = process.env.VERCEL
  ? path.join(os.tmpdir(), '.meshpilot-admin-state.json')
  : path.resolve(process.cwd(), '.meshpilot-admin-state.json');

const ALL_CMS_KEYS = ALL_CMS_PERMISSIONS.map((p) => p.key);
const VALID_CMS_KEY_SET = new Set<CmsPermissionKey>(ALL_CMS_KEYS);

export function sanitizeCmsPermissions(raw: unknown): CmsPermissionKey[] {
  if (!Array.isArray(raw)) return [];
  const out: CmsPermissionKey[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && VALID_CMS_KEY_SET.has(item as CmsPermissionKey)) {
      if (!out.includes(item as CmsPermissionKey)) {
        out.push(item as CmsPermissionKey);
      }
    }
  }
  return out;
}

export function resolveEffectiveCmsPermissions(
  role: AdminRole,
  explicitPermissions?: CmsPermissionKey[]
): CmsPermissionKey[] {
  if (role === 'super_admin') {
    return [...ALL_CMS_KEYS];
  }
  if (role === 'support_admin') {
    return [...SUPPORT_ADMIN_DEFAULT_CMS_PERMISSIONS];
  }
  const cleaned = sanitizeCmsPermissions(explicitPermissions);
  return cleaned.length > 0 ? cleaned : [...STANDARD_ADMIN_DEFAULT_CMS_PERMISSIONS];
}

export interface AdminDirectoryEntry {
  uid: string;
  email: string;
  displayName: string;
  role: AdminRole;
  status: AdminAccountStatus;
  assignedUserIds: string[];
  cmsPermissions?: CmsPermissionKey[];
}

export interface TotpEnrollmentEntry {
  secretBase32: string;
  enabled: boolean;
  verifiedAt?: string;
}

export interface CmsRuntimeState {
  blogPosts: BlogPostRecord[];
  jobListings: JobListingRecord[];
  jobApplications: JobApplicationRecord[];
  partnerApplications: PartnerApplicationRecord[];
  partners: PartnerAccountRecord[];
  securityReports: SecurityReportRecord[];
  faqs: FaqItemRecord[];
  guides: GuideArticleRecord[];
  changelogEntries: ChangelogEntryRecord[];
  legalDocuments: Record<LegalDocumentSlug, LegalDocumentRecord>;
  newsletterSubscribers: NewsletterSubscriberRecord[];
  uploadedFiles: Record<string, UploadedFileMetadata>;
}

export interface PersistedRuntimeState {
  settings: SystemSettingsConfig;
  passcodeHash: string | null; // format: saltHex:derivedKeyHex
  totpSecrets: Record<string, TotpEnrollmentEntry>;
  adminDirectory: Record<string, AdminDirectoryEntry>;
  suspendedUserIds: string[];
  disabledUserIds: string[];
  userSubscriptions: Record<string, UserSubscriptionRecord>;
  plans: Record<string, PricingPlan>;
  coupons: Record<string, CouponCodeRecord>;
  apiUsageLogs: ApiUsageLogEntry[];
  processedWebhookEventIds: string[];
  usageRecords: Record<string, UsagePeriodRecord>;
  monitoredWebsites: Record<string, MonitoredWebsiteRecord[]>;
  paymentOrders: Record<string, PaymentOrderRecord>;
  paymentTransactions: PaymentTransactionRecord[];
  invoices: Record<string, InvoiceRecord>;
  assignmentHistory: SubscriptionAssignmentHistoryEntry[];
  statusHistory: SubscriptionStatusHistoryEntry[];
  adminAuditLogs: AuditLogRecord[];
  adminInvites: AdminInviteRecord[];
  contactSubmissions: ContactSubmission[];
  supportTickets: SupportTicketRecord[];
  ticketReplies: Record<string, SupportTicketReplyRecord[]>;
  announcements: AnnouncementRecord[];
  notificationLogs: NotificationLogRecord[];
  couponRedemptions: CouponRedemptionRecord[];
  customerMetadata: Record<string, { internalNotes?: string; assignedAdminId?: string; updatedAt?: string }>;
  cms: CmsRuntimeState;
}

export const DEFAULT_SYSTEM_SETTINGS: SystemSettingsConfig = {
  id: 'global',
  platformName: 'MeshPilot',
  supportEmail: 'support@meshpilot.io',
  brandTagline: 'Monitor. Secure. Optimize.',
  registrationEnabled: true,
  maintenanceMode: false,
  maintenanceHeading: '',
  maintenanceMessage:
    'MeshPilot is currently undergoing scheduled maintenance. We are improving our infrastructure and services to deliver a faster, more reliable experience.',
  maintenanceReason: '',
  maintenanceStartAt: '',
  maintenanceEndAt: '',
  maintenanceLatestUpdate: '',
  maintenanceProgressPercent: null,
  maintenanceRetryLater: true,
  maintenanceSupportUrl: '/contact',
  maintenanceServiceStatuses: {},
  maintenanceUpdatedAt: '',
  enforceEmailVerification: true,
  requireAdmin2FA: false,
  sessionTimeoutMinutes: 120,
  maxFailedLogins: 5,
  defaultApiTimeoutMs: 30_000,
  reportRetentionDays: 90,
  defaultReportFormats: ['pdf', 'csv', 'json'],
  emailAlertsEnabled: true,
  downtimeAlertsEnabled: true,
  tlsExpiryWarningDays: 14,
  dnsChangeAlertsEnabled: true,
  brokenLinkAlertsEnabled: true,
  scanFailureAlertsEnabled: true,
  scheduledScanAlertsEnabled: true,
};

function buildDefaultPlansMap(): Record<string, PricingPlan> {
  const map: Record<string, PricingPlan> = {};
  for (const p of DEFAULT_PRICING_PLANS) {
    map[p.id] = resolvePlanDefaults(p);
  }
  return map;
}

function normalizeLegacySubscriptionMap(
  raw: Record<string, Partial<UserSubscriptionRecord>>
): Record<string, UserSubscriptionRecord> {
  const out: Record<string, UserSubscriptionRecord> = {};
  const nowIso = new Date().toISOString();
  for (const [uid, entry] of Object.entries(raw)) {
    if (!entry || typeof entry !== 'object') continue;
    const planId = typeof entry.planId === 'string' && entry.planId ? entry.planId : 'plan_free';
    const expiryDate =
      typeof entry.expiryDate === 'string' && entry.expiryDate
        ? entry.expiryDate
        : typeof entry.renewalDate === 'string' && entry.renewalDate
        ? entry.renewalDate
        : '';
    out[uid] = {
      id: typeof entry.id === 'string' && entry.id ? entry.id : `sub_${uid}`,
      userId: typeof entry.userId === 'string' && entry.userId ? entry.userId : uid,
      userEmail: typeof entry.userEmail === 'string' ? entry.userEmail : '',
      planId,
      planName: typeof entry.planName === 'string' && entry.planName ? entry.planName : 'Free',
      billingCycle:
        entry.billingCycle === 'monthly' || entry.billingCycle === 'annual' || entry.billingCycle === 'manual'
          ? entry.billingCycle
          : 'manual',
      status: normalizeSubscriptionStatus(entry.status, planId),
      source: normalizeSubscriptionSource(entry.source, planId),
      startDate: typeof entry.startDate === 'string' && entry.startDate ? entry.startDate : nowIso,
      expiryDate,
      renewalDate: typeof entry.renewalDate === 'string' && entry.renewalDate ? entry.renewalDate : expiryDate,
      autoRenew: Boolean(entry.autoRenew),
      ...(entry.assignedByAdminUid ? { assignedByAdminUid: entry.assignedByAdminUid } : {}),
      ...(entry.assignedByAdminEmail ? { assignedByAdminEmail: entry.assignedByAdminEmail } : {}),
      ...(entry.assignmentDate ? { assignmentDate: entry.assignmentDate } : {}),
      ...(entry.assignmentReason ? { assignmentReason: entry.assignmentReason } : {}),
      ...(entry.adminNotes ? { adminNotes: entry.adminNotes } : {}),
      ...(entry.notes ? { notes: entry.notes } : {}),
      ...(entry.lastPaymentId ? { lastPaymentId: entry.lastPaymentId } : {}),
      ...(entry.lastOrderId ? { lastOrderId: entry.lastOrderId } : {}),
      ...(entry.updatedByEmail ? { updatedByEmail: entry.updatedByEmail } : {}),
      createdAt: entry.createdAt ?? nowIso,
      updatedAt: entry.updatedAt ?? nowIso,
    };
  }
  return out;
}

function normalizePlansMap(raw: Record<string, PricingPlan> | undefined): Record<string, PricingPlan> {
  if (!raw || typeof raw !== 'object' || Object.keys(raw).length === 0) {
    return buildDefaultPlansMap();
  }
  const out: Record<string, PricingPlan> = {};
  for (const [id, p] of Object.entries(raw)) {
    if (p && typeof p === 'object') {
      out[id] = resolvePlanDefaults({ ...p, id: p.id || id });
    }
  }
  return Object.keys(out).length > 0 ? out : buildDefaultPlansMap();
}

function createDefaultCmsState(): CmsRuntimeState {
  return {
    blogPosts: DEFAULT_BLOG_POSTS.map((p) => ({ ...p, tags: [...p.tags] })),
    jobListings: [],
    jobApplications: [],
    partnerApplications: [],
    partners: [],
    securityReports: [],
    faqs: DEFAULT_FAQ_ITEMS.map((f) => ({ ...f })),
    guides: DEFAULT_GUIDE_ARTICLES.map((g) => ({
      ...g,
      sections: g.sections.map((s) => ({ ...s, steps: s.steps ? [...s.steps] : undefined })),
      relatedBlogSlugs: [...g.relatedBlogSlugs],
    })),
    changelogEntries: DEFAULT_CHANGELOG_ENTRIES.map((c) => ({ ...c, items: [...c.items] })),
    legalDocuments: {
      privacy: { ...DEFAULT_LEGAL_DOCUMENTS.privacy, sections: DEFAULT_LEGAL_DOCUMENTS.privacy.sections.map((s) => ({ ...s })) },
      terms: { ...DEFAULT_LEGAL_DOCUMENTS.terms, sections: DEFAULT_LEGAL_DOCUMENTS.terms.sections.map((s) => ({ ...s })) },
      cookies: { ...DEFAULT_LEGAL_DOCUMENTS.cookies, sections: DEFAULT_LEGAL_DOCUMENTS.cookies.sections.map((s) => ({ ...s })) },
      'acceptable-use': {
        ...DEFAULT_LEGAL_DOCUMENTS['acceptable-use'],
        sections: DEFAULT_LEGAL_DOCUMENTS['acceptable-use'].sections.map((s) => ({ ...s })),
      },
      'data-processing': {
        ...DEFAULT_LEGAL_DOCUMENTS['data-processing'],
        sections: DEFAULT_LEGAL_DOCUMENTS['data-processing'].sections.map((s) => ({ ...s })),
      },
    },
    newsletterSubscribers: [],
    uploadedFiles: {},
  };
}

function normalizeCmsState(raw: Partial<CmsRuntimeState> | undefined): CmsRuntimeState {
  const base = createDefaultCmsState();
  if (!raw || typeof raw !== 'object') {
    return base;
  }
  return {
    blogPosts: Array.isArray(raw.blogPosts) && raw.blogPosts.length > 0 ? raw.blogPosts : base.blogPosts,
    jobListings: Array.isArray(raw.jobListings) ? raw.jobListings : [],
    jobApplications: Array.isArray(raw.jobApplications) ? raw.jobApplications : [],
    partnerApplications: Array.isArray(raw.partnerApplications) ? raw.partnerApplications : [],
    partners: Array.isArray(raw.partners) ? raw.partners : [],
    securityReports: Array.isArray(raw.securityReports) ? raw.securityReports : [],
    faqs: Array.isArray(raw.faqs) && raw.faqs.length > 0 ? raw.faqs : base.faqs,
    guides: Array.isArray(raw.guides) && raw.guides.length > 0 ? raw.guides : base.guides,
    changelogEntries:
      Array.isArray(raw.changelogEntries) && raw.changelogEntries.length > 0
        ? raw.changelogEntries
        : base.changelogEntries,
    legalDocuments: {
      privacy: raw.legalDocuments?.privacy ?? base.legalDocuments.privacy,
      terms: raw.legalDocuments?.terms ?? base.legalDocuments.terms,
      cookies: raw.legalDocuments?.cookies ?? base.legalDocuments.cookies,
      'acceptable-use': raw.legalDocuments?.['acceptable-use'] ?? base.legalDocuments['acceptable-use'],
      'data-processing': raw.legalDocuments?.['data-processing'] ?? base.legalDocuments['data-processing'],
    },
    newsletterSubscribers: Array.isArray(raw.newsletterSubscribers) ? raw.newsletterSubscribers : [],
    uploadedFiles:
      raw.uploadedFiles && typeof raw.uploadedFiles === 'object' ? raw.uploadedFiles : {},
  };
}

function createInitialState(): PersistedRuntimeState {
  return {
    settings: { ...DEFAULT_SYSTEM_SETTINGS },
    passcodeHash: null,
    totpSecrets: {},
    adminDirectory: {},
    suspendedUserIds: [],
    disabledUserIds: [],
    userSubscriptions: {},
    plans: buildDefaultPlansMap(),
    coupons: {},
    apiUsageLogs: [],
    processedWebhookEventIds: [],
    usageRecords: {},
    monitoredWebsites: {},
    paymentOrders: {},
    paymentTransactions: [],
    invoices: {},
    assignmentHistory: [],
    statusHistory: [],
    adminAuditLogs: [],
    adminInvites: [],
    contactSubmissions: [],
    supportTickets: [],
    ticketReplies: {},
    announcements: [],
    notificationLogs: [],
    couponRedemptions: [],
    customerMetadata: {},
    cms: createDefaultCmsState(),
  };
}

function loadStateFromDisk(): PersistedRuntimeState {
  const fallback = createInitialState();
  try {
    if (!fs.existsSync(STATE_FILE_PATH)) {
      return fallback;
    }
    const raw = fs.readFileSync(STATE_FILE_PATH, 'utf8');
    if (!raw.trim()) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedRuntimeState>;
    return {
      settings: { ...DEFAULT_SYSTEM_SETTINGS, ...(parsed.settings ?? {}) },
      passcodeHash: typeof parsed.passcodeHash === 'string' ? parsed.passcodeHash : null,
      totpSecrets:
        parsed.totpSecrets && typeof parsed.totpSecrets === 'object' ? parsed.totpSecrets : {},
      adminDirectory:
        parsed.adminDirectory && typeof parsed.adminDirectory === 'object'
          ? parsed.adminDirectory
          : {},
      suspendedUserIds: Array.isArray(parsed.suspendedUserIds) ? parsed.suspendedUserIds : [],
      disabledUserIds: Array.isArray(parsed.disabledUserIds) ? parsed.disabledUserIds : [],
      userSubscriptions:
        parsed.userSubscriptions && typeof parsed.userSubscriptions === 'object'
          ? normalizeLegacySubscriptionMap(parsed.userSubscriptions as Record<string, Partial<UserSubscriptionRecord>>)
          : {},
      plans: normalizePlansMap(parsed.plans),
      coupons: parsed.coupons && typeof parsed.coupons === 'object' ? parsed.coupons : {},
      apiUsageLogs: Array.isArray(parsed.apiUsageLogs) ? parsed.apiUsageLogs.slice(0, 500) : [],
      processedWebhookEventIds: Array.isArray(parsed.processedWebhookEventIds)
        ? parsed.processedWebhookEventIds.slice(-1000)
        : [],
      usageRecords:
        parsed.usageRecords && typeof parsed.usageRecords === 'object' ? parsed.usageRecords : {},
      monitoredWebsites:
        parsed.monitoredWebsites && typeof parsed.monitoredWebsites === 'object'
          ? parsed.monitoredWebsites
          : {},
      paymentOrders:
        parsed.paymentOrders && typeof parsed.paymentOrders === 'object' ? parsed.paymentOrders : {},
      paymentTransactions: Array.isArray(parsed.paymentTransactions)
        ? parsed.paymentTransactions.slice(0, 1000)
        : [],
      invoices: parsed.invoices && typeof parsed.invoices === 'object' ? parsed.invoices : {},
      assignmentHistory: Array.isArray(parsed.assignmentHistory)
        ? parsed.assignmentHistory.slice(0, 1000)
        : [],
      statusHistory: Array.isArray(parsed.statusHistory)
        ? parsed.statusHistory.slice(0, 1000)
        : [],
      adminAuditLogs: Array.isArray(parsed.adminAuditLogs)
        ? parsed.adminAuditLogs.slice(0, 1000)
        : [],
      adminInvites: Array.isArray(parsed.adminInvites)
        ? parsed.adminInvites.slice(0, 200)
        : [],
      contactSubmissions: Array.isArray(parsed.contactSubmissions)
        ? parsed.contactSubmissions.slice(0, 500)
        : [],
      supportTickets: Array.isArray(parsed.supportTickets)
        ? parsed.supportTickets.slice(0, 500)
        : [],
      ticketReplies:
        parsed.ticketReplies && typeof parsed.ticketReplies === 'object'
          ? parsed.ticketReplies
          : {},
      announcements: Array.isArray(parsed.announcements)
        ? parsed.announcements.slice(0, 200)
        : [],
      notificationLogs: Array.isArray(parsed.notificationLogs)
        ? parsed.notificationLogs.slice(0, 500)
        : [],
      couponRedemptions: Array.isArray(parsed.couponRedemptions)
        ? parsed.couponRedemptions.slice(0, 500)
        : [],
      customerMetadata:
        parsed.customerMetadata && typeof parsed.customerMetadata === 'object'
          ? parsed.customerMetadata
          : {},
      cms: normalizeCmsState(parsed.cms),
    };
  } catch {
    return fallback;
  }
}

let runtimeState: PersistedRuntimeState = loadStateFromDisk();

export function persistRuntimeState(): void {
  const tmpPath = `${STATE_FILE_PATH}.tmp`;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(runtimeState, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
    fs.renameSync(tmpPath, STATE_FILE_PATH);
  } catch {
    // Best-effort atomic persistence; state remains active in memory
  }
}

export function getRuntimeState(): PersistedRuntimeState {
  return runtimeState;
}

const VALID_MAINTENANCE_SERVICE_KEYS: ReadonlySet<MaintenanceServiceKey> = new Set([
  'platform',
  'dashboard',
  'auth',
  'monitoring',
  'tools',
  'reports',
]);

const VALID_MAINTENANCE_SERVICE_STATES: ReadonlySet<MaintenanceServiceState> = new Set([
  'operational',
  'degraded',
  'maintenance',
  'outage',
]);

export function sanitizeMaintenanceSupportUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim().slice(0, 300);
  if (!trimmed) return undefined;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  if (/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function sanitizeMaintenanceServiceStatuses(raw: unknown): MaintenanceServiceStatuses {
  const clean: MaintenanceServiceStatuses = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return clean;
  }
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!VALID_MAINTENANCE_SERVICE_KEYS.has(key as MaintenanceServiceKey)) continue;
    if (typeof val === 'string' && VALID_MAINTENANCE_SERVICE_STATES.has(val as MaintenanceServiceState)) {
      clean[key as MaintenanceServiceKey] = val as MaintenanceServiceState;
    }
  }
  return clean;
}

function cleanOptionalText(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function getPublicSystemStatus(): PublicSystemStatus {
  const s = runtimeState.settings;
  const progress =
    typeof s.maintenanceProgressPercent === 'number' &&
    Number.isFinite(s.maintenanceProgressPercent)
      ? Math.max(0, Math.min(100, Math.round(s.maintenanceProgressPercent)))
      : null;
  const heading = cleanOptionalText(s.maintenanceHeading);
  const reason = cleanOptionalText(s.maintenanceReason);
  const startAt = cleanOptionalText(s.maintenanceStartAt);
  const endAt = cleanOptionalText(s.maintenanceEndAt);
  const latestUpdate = cleanOptionalText(s.maintenanceLatestUpdate);
  const updatedAt = cleanOptionalText(s.maintenanceUpdatedAt);
  const supportUrl = sanitizeMaintenanceSupportUrl(s.maintenanceSupportUrl);
  const serviceStatuses = sanitizeMaintenanceServiceStatuses(s.maintenanceServiceStatuses);

  return {
    maintenanceMode: Boolean(s.maintenanceMode),
    ...(heading ? { maintenanceHeading: heading } : {}),
    maintenanceMessage: s.maintenanceMessage,
    ...(reason ? { maintenanceReason: reason } : {}),
    ...(startAt ? { maintenanceStartAt: startAt } : {}),
    ...(endAt ? { maintenanceEndAt: endAt } : {}),
    ...(latestUpdate ? { maintenanceLatestUpdate: latestUpdate } : {}),
    maintenanceProgressPercent: progress,
    maintenanceRetryLater: typeof s.maintenanceRetryLater === 'boolean' ? s.maintenanceRetryLater : true,
    ...(supportUrl ? { maintenanceSupportUrl: supportUrl } : {}),
    maintenanceServiceStatuses: serviceStatuses,
    ...(updatedAt ? { maintenanceUpdatedAt: updatedAt } : {}),
    registrationEnabled: Boolean(s.registrationEnabled),
    platformName: s.platformName,
    brandTagline: s.brandTagline,
  };
}

export function updateSystemSettingsRuntime(
  patch: Partial<SystemSettingsConfig>,
  updatedByEmail: string
): SystemSettingsConfig {
  const nowIso = new Date().toISOString();
  const touchedMaintenance = Object.keys(patch).some((k) => k.startsWith('maintenance'));
  runtimeState.settings = {
    ...runtimeState.settings,
    ...patch,
    id: 'global',
    ...(touchedMaintenance ? { maintenanceUpdatedAt: nowIso } : {}),
    updatedByEmail,
    updatedAt: nowIso,
  };
  persistRuntimeState();
  return runtimeState.settings;
}

export function appendApiUsageLog(entry: ApiUsageLogEntry): void {
  runtimeState.apiUsageLogs.unshift(entry);
  if (runtimeState.apiUsageLogs.length > 500) {
    runtimeState.apiUsageLogs = runtimeState.apiUsageLogs.slice(0, 500);
  }
  persistRuntimeState();
}

export function getApiUsageLogs(limitCount = 200): ApiUsageLogEntry[] {
  return runtimeState.apiUsageLogs.slice(0, Math.max(1, Math.min(500, limitCount)));
}

export function isUserSuspended(uid: string): boolean {
  return runtimeState.suspendedUserIds.includes(uid);
}

export function isUserDisabled(uid: string): boolean {
  return runtimeState.disabledUserIds.includes(uid);
}

export function getUserOperationalStatus(uid: string): AdminAccountStatus {
  if (runtimeState.disabledUserIds.includes(uid)) return 'disabled';
  if (runtimeState.suspendedUserIds.includes(uid)) return 'suspended';
  return 'active';
}

export function setUserSuspendedState(uid: string, suspended: boolean): void {
  const set = new Set(runtimeState.suspendedUserIds);
  if (suspended) {
    set.add(uid);
  } else {
    set.delete(uid);
  }
  runtimeState.suspendedUserIds = Array.from(set);
  persistRuntimeState();
}

export function setUserDisabledState(uid: string, disabled: boolean): void {
  const set = new Set(runtimeState.disabledUserIds);
  if (disabled) {
    set.add(uid);
  } else {
    set.delete(uid);
  }
  runtimeState.disabledUserIds = Array.from(set);
  persistRuntimeState();
}

export function upsertAdminDirectoryEntry(entry: AdminDirectoryEntry): void {
  runtimeState.adminDirectory[entry.uid] = {
    ...entry,
    email: entry.email.toLowerCase(),
  };
  persistRuntimeState();
}

export function removeAdminDirectoryEntry(uid: string): void {
  delete runtimeState.adminDirectory[uid];
  persistRuntimeState();
}

export function resolveAdminRoleRecord(uid: string, email?: string | null): AdminDirectoryEntry | null {
  const normalizedEmail = (email || '').trim().toLowerCase();
  if (normalizedEmail === ROOT_SUPER_ADMIN_EMAIL) {
    const existing = runtimeState.adminDirectory[uid];
    return {
      uid,
      email: normalizedEmail,
      displayName: existing?.displayName || 'Root Super Admin',
      role: 'super_admin',
      status: 'active',
      assignedUserIds: existing?.assignedUserIds || [],
      cmsPermissions: resolveEffectiveCmsPermissions('super_admin'),
    };
  }
  const byUid = runtimeState.adminDirectory[uid];
  if (byUid && (!normalizedEmail || byUid.email.toLowerCase() === normalizedEmail)) {
    return byUid;
  }
  if (normalizedEmail) {
    const byEmail = Object.values(runtimeState.adminDirectory).find(
      (entry) => entry.email.toLowerCase() === normalizedEmail
    );
    if (byEmail) return byEmail;
  }
  return null;
}

export function recordProcessedWebhookEvent(eventId: string): boolean {
  if (runtimeState.processedWebhookEventIds.includes(eventId)) {
    return false;
  }
  runtimeState.processedWebhookEventIds.push(eventId);
  if (runtimeState.processedWebhookEventIds.length > 1000) {
    runtimeState.processedWebhookEventIds = runtimeState.processedWebhookEventIds.slice(-1000);
  }
  persistRuntimeState();
  return true;
}
