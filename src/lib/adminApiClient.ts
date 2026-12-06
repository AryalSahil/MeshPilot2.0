import { auth } from './firebase.ts';
import {
  buildApiUrl,
  getAdminSessionToken,
  setAdminSessionToken,
} from './apiBase.ts';
import { getCsrfTokenFromCookie } from './authApiClient.ts';
import type {
  AccountStatus,
  AdminInviteRecord,
  AdminRole,
  AdminSessionInfo,
  AdminUserRecord,
  AnnouncementRecord,
  ApiUsageLogEntry,
  ApiUsageSummary,
  AuditLogRecord,
  CmsPermissionKey,
  ContactSubmission,
  CouponCodeRecord,
  CouponRedemptionRecord,
  InvoiceRecord,
  MonitoredWebsiteRecord,
  NormalizedScanResult,
  NotificationLogRecord,
  PaymentTransactionRecord,
  PremiumBadgeInfo,
  PricingPlan,
  PublicSystemStatus,
  ReportFormat,
  ReportRecord,
  ScanAdvancedOptions,
  ScanExecutionResponse,
  ScanRecord,
  ScanToolId,
  SubscriptionAssignmentHistoryEntry,
  SubscriptionStatus,
  SubscriptionStatusHistoryEntry,
  SupportTicketRecord,
  SupportTicketReplyRecord,
  SystemHealthSnapshot,
  SystemSettingsConfig,
  TicketPriority,
  TicketStatus,
  UsagePeriodRecord,
  UserSubscriptionRecord,
} from '../shared/types.ts';

export { getAdminSessionToken, setAdminSessionToken };

async function getOptionalFirebaseToken(): Promise<string | null> {
  const user = auth.currentUser;
  if (!user) return null;
  try {
    return await user.getIdToken();
  } catch {
    return null;
  }
}

async function adminApiFetch<T>(
  urlPath: string,
  init?: RequestInit & { skipAdminHeader?: boolean }
): Promise<T> {
  const fbToken = await getOptionalFirebaseToken();
  const csrf = getCsrfTokenFromCookie();
  const currentAdminToken = getAdminSessionToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'MeshPilot',
    ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
    ...(fbToken ? { Authorization: `Bearer ${fbToken}` } : {}),
    ...(init?.headers as Record<string, string> | undefined),
  };

  if (!init?.skipAdminHeader && currentAdminToken) {
    headers['X-Admin-Session'] = currentAdminToken;
  }

  let response: Response;
  try {
    response = await fetch(buildApiUrl(urlPath), {
      ...init,
      credentials: 'include',
      headers,
    });
  } catch {
    const netErr = new Error(
      'Unable to connect to the authentication server. Please try again.'
    ) as Error & { statusCode?: number };
    netErr.statusCode = 0;
    throw netErr;
  }

  const rawText = await response.text();
  let parsed: Record<string, unknown> = {};
  let jsonParsed = false;
  if (rawText.trim()) {
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
      jsonParsed = true;
    } catch {
      jsonParsed = false;
    }
  }

  if (!response.ok) {
    let message: string;
    if (jsonParsed && typeof parsed.error === 'string' && parsed.error) {
      message = parsed.error;
    } else if (response.status === 404) {
      message =
        'Admin API route not found (404). Verify backend deployment routing or VITE_API_BASE_URL configuration.';
    } else if (response.status === 502 || response.status === 503 || response.status === 504) {
      message = 'Unable to connect to the authentication server. Please try again.';
    } else {
      message = `Admin API request failed (${response.status}).`;
    }

    const err = new Error(message) as Error & {
      statusCode?: number;
      requiresTotp?: boolean;
      needsInitialSetup?: boolean;
    };
    err.statusCode = response.status;
    err.requiresTotp = Boolean(parsed.requiresTotp);
    err.needsInitialSetup = Boolean(parsed.needsInitialSetup);
    throw err;
  }

  return parsed as T;
}

const DEFAULT_PUBLIC_STATUS: PublicSystemStatus = {
  maintenanceMode: false,
  maintenanceMessage: '',
  maintenanceProgressPercent: null,
  maintenanceRetryLater: true,
  maintenanceServiceStatuses: {},
  registrationEnabled: true,
  platformName: 'MeshPilot',
  brandTagline: 'Monitor. Secure. Optimize.',
};

export async function probePublicSystemStatus(): Promise<{
  ok: boolean;
  status: PublicSystemStatus;
}> {
  try {
    const res = await fetch(buildApiUrl('/api/public/status'), {
      credentials: 'include',
      cache: 'no-store',
    });
    const data = (await res.json()) as { ok?: boolean; status?: PublicSystemStatus };
    if (!res.ok || !data.status) {
      return { ok: false, status: DEFAULT_PUBLIC_STATUS };
    }
    return { ok: true, status: data.status };
  } catch {
    return { ok: false, status: DEFAULT_PUBLIC_STATUS };
  }
}

export async function fetchPublicSystemStatus(): Promise<PublicSystemStatus> {
  const result = await probePublicSystemStatus();
  return result.status;
}

export async function validateCouponCodeOnServer(params: {
  code: string;
  planId: string;
  purchaseAmountInr: number;
}): Promise<{
  valid: boolean;
  discountAmountInr: number;
  finalAmountInr: number;
  coupon: { id: string; code: string; discountType: 'percentage' | 'fixed'; discountValue: number };
}> {
  return adminApiFetch('/api/coupons/validate', {
    method: 'POST',
    skipAdminHeader: true,
    body: JSON.stringify(params),
  });
}

export interface AdminAuthStatusResponse {
  ok: boolean;
  authorized: boolean;
  uid: string;
  email: string;
  role: AdminRole | null;
  cmsPermissions?: CmsPermissionKey[];
  accountStatus: string;
  passcodeConfigured: boolean;
  isRootSuperAdmin: boolean;
  twoFactorEnabled: boolean;
  twoFactorRequired: boolean;
  hasPendingInvite: boolean;
}

export async function fetchAdminAuthStatus(): Promise<AdminAuthStatusResponse> {
  return adminApiFetch<AdminAuthStatusResponse>('/api/admin/auth/status', {
    method: 'GET',
    skipAdminHeader: true,
  });
}

export async function createAdminSession(params: {
  passcode: string;
  setupPasscode?: string;
  totpCode?: string;
  rememberMe?: boolean;
}): Promise<AdminSessionInfo> {
  const res = await adminApiFetch<AdminSessionInfo>('/api/admin/auth/session', {
    method: 'POST',
    skipAdminHeader: true,
    body: JSON.stringify(params),
  });
  if (res.sessionToken) {
    setAdminSessionToken(res.sessionToken);
  }
  return res;
}

export async function enrollAdminTotp(): Promise<{ secretBase32: string; otpAuthUri: string }> {
  return adminApiFetch('/api/admin/auth/2fa/enroll', { method: 'POST', body: '{}' });
}

export async function verifyAdminTotp(code: string): Promise<{ ok: boolean; twoFactorEnabled: boolean }> {
  return adminApiFetch('/api/admin/auth/2fa/verify', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });
}

export async function resetTargetAdminTotp(targetUid: string): Promise<void> {
  await adminApiFetch('/api/admin/auth/2fa/reset', {
    method: 'POST',
    body: JSON.stringify({ targetUid }),
  });
}

export async function rotateAdminPasscode(newPasscode: string): Promise<void> {
  await adminApiFetch('/api/admin/auth/passcode/rotate', {
    method: 'POST',
    body: JSON.stringify({ newPasscode }),
  });
}

export async function syncAdminDirectoryOnServer(payload: {
  action?: 'upsert' | 'remove';
  uid: string;
  email?: string;
  displayName?: string;
  role?: AdminRole;
  status?: AccountStatus;
  assignedUserIds?: string[];
  cmsPermissions?: CmsPermissionKey[];
}): Promise<void> {
  await adminApiFetch('/api/admin/directory/sync', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function syncAdminInviteOnServer(payload: {
  action?: 'upsert' | 'revoke';
  id?: string;
  email: string;
  displayName?: string;
  role?: AdminRole;
  assignedUserIds?: string[];
  cmsPermissions?: CmsPermissionKey[];
}): Promise<{ ok?: boolean; invite?: AdminInviteRecord }> {
  return adminApiFetch('/api/admin/directory/invites', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export interface AdminApiConfigStatusResponse {
  ok: boolean;
  geekflareConfigured: boolean;
  geekflareMaskedKey: string | null;
  geekflareSource: 'env' | 'runtime_override' | 'unconfigured';
  summary: {
    totalCalls: number;
    successfulCalls: number;
    failedCalls: number;
    totalCreditsUsed: number;
    avgLatencyMs: number;
    lastCreditsRemaining: number | null;
  };
  logs: ApiUsageLogEntry[];
}

export async function fetchAdminApiConfigStatus(): Promise<AdminApiConfigStatusResponse> {
  return adminApiFetch('/api/admin/api-config/status', { method: 'GET' });
}

export async function updateGeekflareRuntimeKey(
  apiKey: string | null,
  clearOverride = false
): Promise<{
  geekflareConfigured: boolean;
  geekflareMaskedKey: string | null;
  geekflareSource: 'env' | 'runtime_override' | 'unconfigured';
}> {
  return adminApiFetch('/api/admin/api-config/key', {
    method: 'POST',
    body: JSON.stringify({ apiKey, clearOverride }),
  });
}

export async function testGeekflareLiveConnection(): Promise<{
  reachable: boolean;
  message: string;
  latencyMs: number | null;
}> {
  return adminApiFetch('/api/admin/api-config/test', {
    method: 'POST',
    body: '{}',
  });
}

export async function syncUserSuspensionOnServer(
  uid: string,
  statusOrSuspended: boolean | 'active' | 'suspended' | 'disabled'
): Promise<void> {
  const status =
    typeof statusOrSuspended === 'string'
      ? statusOrSuspended
      : statusOrSuspended
      ? 'suspended'
      : 'active';
  await adminApiFetch(`/api/admin/users/${encodeURIComponent(uid)}/suspension`, {
    method: 'POST',
    body: JSON.stringify({ status, suspended: status !== 'active' }),
  });
}

export async function syncPlansOnServer(plans: PricingPlan[]): Promise<void> {
  await adminApiFetch('/api/admin/plans/sync', {
    method: 'POST',
    body: JSON.stringify({ plans }),
  });
}

export async function syncSubscriptionOnServer(params: {
  userId: string;
  planId: string;
  planName: string;
  status: SubscriptionStatus;
  renewalDate: string;
}): Promise<void> {
  await adminApiFetch('/api/admin/subscriptions/sync', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function syncCouponsOnServer(coupons: CouponCodeRecord[]): Promise<void> {
  await adminApiFetch('/api/admin/coupons/sync', {
    method: 'POST',
    body: JSON.stringify({ coupons }),
  });
}

export async function fetchGlobalSettingsFromServer(): Promise<SystemSettingsConfig> {
  const res = await adminApiFetch<{ ok: boolean; settings: SystemSettingsConfig }>(
    '/api/admin/settings',
    { method: 'GET' }
  );
  return res.settings;
}

export async function saveGlobalSettingsToServer(
  settings: Partial<SystemSettingsConfig>
): Promise<SystemSettingsConfig> {
  const res = await adminApiFetch<{ ok: boolean; settings: SystemSettingsConfig }>(
    '/api/admin/settings',
    {
      method: 'PUT',
      body: JSON.stringify(settings),
    }
  );
  return res.settings;
}

export async function fetchSystemHealthSnapshot(probe = false): Promise<SystemHealthSnapshot> {
  const res = await adminApiFetch<{ ok: boolean; health: SystemHealthSnapshot }>(
    `/api/admin/health${probe ? '?probe=true' : ''}`,
    { method: 'GET' }
  );
  return res.health;
}

export async function retryScanOnServer(params: {
  tool: ScanToolId;
  target: string;
  userId: string;
  authorizationConfirmed?: boolean;
  options?: ScanAdvancedOptions;
}): Promise<ScanExecutionResponse> {
  const res = await adminApiFetch<{ ok: boolean; result: ScanExecutionResponse }>(
    '/api/admin/scans/retry',
    {
      method: 'POST',
      body: JSON.stringify(params),
    }
  );
  return res.result;
}

export async function downloadAdminReportFromServer(params: {
  scanId: string;
  tool: ScanToolId;
  target: string;
  summary: string;
  durationMs: number;
  scanTimestamp: string;
  normalized: NormalizedScanResult;
  aiAnalysis?: string;
  format: ReportFormat;
  fileNameHint: string;
}): Promise<void> {
  const fbToken = await getOptionalFirebaseToken();
  const csrf = getCsrfTokenFromCookie();
  const currentAdminToken = getAdminSessionToken();
  const response = await fetch(buildApiUrl('/api/admin/reports/download'), {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'MeshPilot',
      ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
      ...(fbToken ? { Authorization: `Bearer ${fbToken}` } : {}),
      ...(currentAdminToken ? { 'X-Admin-Session': currentAdminToken } : {}),
    },
    body: JSON.stringify(params),
  });
  if (!response.ok) {
    let errMsg = `Download failed (${response.status})`;
    try {
      const json = (await response.json()) as { error?: string };
      if (json.error) errMsg = json.error;
    } catch {
      // ignore
    }
    throw new Error(errMsg);
  }
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = params.fileNameHint;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}

export interface EnrichedAdminSubscription extends UserSubscriptionRecord {
  accountStatus: AccountStatus;
  badge: PremiumBadgeInfo | null;
  usage: UsagePeriodRecord;
}

export interface AdminSubscriptionOverviewResponse {
  ok: boolean;
  metrics: {
    totalSubscriptions: number;
    freeSubscriptions: number;
    activePaidSubscriptions: number;
    expiredSubscriptions: number;
    cancelledSubscriptions: number;
    pendingOrFailedCount: number;
    suspendedSubscriptions: number;
    manuallyAssignedCount: number;
    verifiedPaymentRevenueInr: number;
  };
  plans: PricingPlan[];
  subscriptions: EnrichedAdminSubscription[];
  payments: PaymentTransactionRecord[];
  invoices: InvoiceRecord[];
  assignmentHistory: SubscriptionAssignmentHistoryEntry[];
  statusHistory: SubscriptionStatusHistoryEntry[];
}

export async function fetchAdminSubscriptionsOverview(): Promise<AdminSubscriptionOverviewResponse> {
  return adminApiFetch('/api/admin/subscriptions/overview', { method: 'GET' });
}

export async function assignSubscriptionAdmin(params: {
  userId: string;
  userEmail?: string;
  actionType: SubscriptionAssignmentHistoryEntry['actionType'];
  planId: string;
  billingCycle?: 'monthly' | 'annual' | 'manual';
  startDate?: string;
  expiryDate?: string;
  extendDays?: number;
  status?: SubscriptionStatus;
  autoRenew?: boolean;
  reason: string;
  adminNotes?: string;
}): Promise<{
  ok: boolean;
  subscription: UserSubscriptionRecord;
  badge: PremiumBadgeInfo | null;
  assignmentEntry: SubscriptionAssignmentHistoryEntry;
}> {
  return adminApiFetch('/api/admin/subscriptions/assign', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function fetchAdminPlansApi(): Promise<PricingPlan[]> {
  const res = await adminApiFetch<{ ok: boolean; plans: PricingPlan[] }>('/api/admin/plans', {
    method: 'GET',
  });
  return res.plans;
}

export async function saveAdminPlanApi(plan: PricingPlan, isNew = false): Promise<PricingPlan> {
  const url = isNew ? '/api/admin/plans' : `/api/admin/plans/${encodeURIComponent(plan.id)}`;
  const res = await adminApiFetch<{ ok: boolean; plan: PricingPlan }>(url, {
    method: isNew ? 'POST' : 'PUT',
    body: JSON.stringify(plan),
  });
  return res.plan;
}

export async function deleteAdminPlanApi(planId: string): Promise<void> {
  await adminApiFetch<{ ok: boolean }>(`/api/admin/plans/${encodeURIComponent(planId)}`, {
    method: 'DELETE',
  });
}

export interface AdminWorkspaceOverviewResponse {
  ok: boolean;
  admins: AdminUserRecord[];
  invites: AdminInviteRecord[];
  scans: ScanRecord[];
  reports: ReportRecord[];
  websites: MonitoredWebsiteRecord[];
  notificationLogs: NotificationLogRecord[];
  apiUsageSummaries: ApiUsageSummary[];
  coupons: CouponCodeRecord[];
  couponRedemptions: CouponRedemptionRecord[];
  tickets: SupportTicketRecord[];
  inquiries: ContactSubmission[];
  announcements: AnnouncementRecord[];
  auditLogs: AuditLogRecord[];
}

export async function fetchAdminWorkspaceOverview(): Promise<AdminWorkspaceOverviewResponse> {
  return adminApiFetch<AdminWorkspaceOverviewResponse>('/api/admin/workspace/overview', {
    method: 'GET',
  });
}

export async function appendAuditLogApi(entry: {
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  await adminApiFetch<{ ok: boolean }>('/api/admin/audit-logs', {
    method: 'POST',
    body: JSON.stringify(entry),
  });
}

export async function updateCustomerProfileAdminApi(
  uid: string,
  patch: { internalNotes?: string; assignedAdminId?: string }
): Promise<void> {
  await adminApiFetch<{ ok: boolean }>(`/api/admin/users/${encodeURIComponent(uid)}/profile`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export async function recordAdminRefundApi(params: {
  txId: string;
  refundAmountInr: number;
  refundReason: string;
}): Promise<{ ok: boolean; payment: PaymentTransactionRecord; invoice?: InvoiceRecord }> {
  return adminApiFetch(`/api/admin/payments/${encodeURIComponent(params.txId)}/refund`, {
    method: 'POST',
    body: JSON.stringify({
      refundAmountInr: params.refundAmountInr,
      refundReason: params.refundReason,
    }),
  });
}

export async function deleteAdminScanApi(scanId: string): Promise<void> {
  await adminApiFetch<{ ok: boolean }>(`/api/admin/scans/${encodeURIComponent(scanId)}`, {
    method: 'DELETE',
  });
}

export async function deleteAdminReportApi(reportId: string): Promise<void> {
  await adminApiFetch<{ ok: boolean }>(`/api/admin/reports/${encodeURIComponent(reportId)}`, {
    method: 'DELETE',
  });
}

export async function updateAdminWebsiteApi(
  siteId: string,
  patch: {
    status?: MonitoredWebsiteRecord['status'];
    scheduleFrequency?: MonitoredWebsiteRecord['scheduleFrequency'];
  }
): Promise<MonitoredWebsiteRecord> {
  const res = await adminApiFetch<{ ok: boolean; website: MonitoredWebsiteRecord }>(
    `/api/admin/websites/${encodeURIComponent(siteId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }
  );
  return res.website;
}

export async function saveAdminCouponApi(coupon: Partial<CouponCodeRecord>): Promise<CouponCodeRecord> {
  const res = await adminApiFetch<{ ok: boolean; coupon: CouponCodeRecord }>('/api/admin/coupons', {
    method: 'POST',
    body: JSON.stringify(coupon),
  });
  return res.coupon;
}

export async function deleteAdminCouponApi(couponId: string): Promise<void> {
  await adminApiFetch<{ ok: boolean }>(`/api/admin/coupons/${encodeURIComponent(couponId)}`, {
    method: 'DELETE',
  });
}

export async function saveAdminAnnouncementApi(
  announcement: Partial<AnnouncementRecord>
): Promise<AnnouncementRecord> {
  const res = await adminApiFetch<{ ok: boolean; announcement: AnnouncementRecord }>(
    '/api/admin/announcements',
    {
      method: 'POST',
      body: JSON.stringify(announcement),
    }
  );
  return res.announcement;
}

export async function deleteAdminAnnouncementApi(announcementId: string): Promise<void> {
  await adminApiFetch<{ ok: boolean }>(
    `/api/admin/announcements/${encodeURIComponent(announcementId)}`,
    { method: 'DELETE' }
  );
}

export async function updateAdminContactStatusApi(
  id: string,
  status: ContactSubmission['status']
): Promise<ContactSubmission> {
  const res = await adminApiFetch<{ ok: boolean; submission: ContactSubmission }>(
    `/api/admin/contact/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }
  );
  return res.submission;
}

export async function updateAdminTicketApi(
  ticketId: string,
  patch: {
    status?: TicketStatus;
    priority?: TicketPriority;
    assignedAdminUid?: string;
    assignedAdminEmail?: string;
    internalNotes?: string;
  }
): Promise<SupportTicketRecord> {
  const res = await adminApiFetch<{ ok: boolean; ticket: SupportTicketRecord }>(
    `/api/admin/tickets/${encodeURIComponent(ticketId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }
  );
  return res.ticket;
}

export async function fetchAdminTicketRepliesApi(
  ticketId: string
): Promise<SupportTicketReplyRecord[]> {
  const res = await adminApiFetch<{ ok: boolean; replies: SupportTicketReplyRecord[] }>(
    `/api/admin/tickets/${encodeURIComponent(ticketId)}/replies`,
    { method: 'GET' }
  );
  return res.replies;
}

export async function addAdminTicketReplyApi(
  ticketId: string,
  params: { message: string; isInternal?: boolean; nextStatus?: TicketStatus }
): Promise<{ reply: SupportTicketReplyRecord; ticket: SupportTicketRecord }> {
  return adminApiFetch(`/api/admin/tickets/${encodeURIComponent(ticketId)}/replies`, {
    method: 'POST',
    body: JSON.stringify(params),
  });
}


