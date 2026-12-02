import { auth } from './firebase.ts';
import {
  buildApiUrl,
  getAdminSessionToken,
  setAdminSessionToken,
} from './apiBase.ts';
import { getCsrfTokenFromCookie } from './authApiClient.ts';
import type {
  AccountStatus,
  AdminRole,
  AdminSessionInfo,
  ApiUsageLogEntry,
  CouponCodeRecord,
  NormalizedScanResult,
  PricingPlan,
  PublicSystemStatus,
  ReportFormat,
  ScanAdvancedOptions,
  ScanExecutionResponse,
  ScanToolId,
  SubscriptionStatus,
  SystemHealthSnapshot,
  SystemSettingsConfig,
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

export async function fetchPublicSystemStatus(): Promise<PublicSystemStatus> {
  try {
    const res = await fetch(buildApiUrl('/api/public/status'), { credentials: 'include' });
    const data = (await res.json()) as { ok?: boolean; status?: PublicSystemStatus };
    if (!res.ok || !data.status) {
      return {
        maintenanceMode: false,
        maintenanceMessage: '',
        registrationEnabled: true,
        platformName: 'MeshPilot',
        brandTagline: 'Monitor. Secure. Optimize.',
      };
    }
    return data.status;
  } catch {
    return {
      maintenanceMode: false,
      maintenanceMessage: '',
      registrationEnabled: true,
      platformName: 'MeshPilot',
      brandTagline: 'Monitor. Secure. Optimize.',
    };
  }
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
}): Promise<void> {
  await adminApiFetch('/api/admin/directory/sync', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function syncAdminInviteOnServer(payload: {
  action?: 'upsert' | 'revoke';
  email: string;
  displayName?: string;
  role?: AdminRole;
  assignedUserIds?: string[];
}): Promise<void> {
  await adminApiFetch('/api/admin/directory/invites', {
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
