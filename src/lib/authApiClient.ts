import type {
  AdminSessionInfo,
  AuthSessionUser,
  CustomerProfileRecord,
  LoginActivityLogEntry,
  ReportRecord,
  ScanRecord,
} from '../shared/types.ts';

export function getCsrfTokenFromCookie(): string {
  if (typeof document === 'undefined') return '';
  const pairs = document.cookie.split(';');
  for (const part of pairs) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    if (key === 'meshpilot_csrf') {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return part.slice(idx + 1).trim();
      }
    }
  }
  return '';
}

async function authFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const csrf = getCsrfTokenFromCookie();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'MeshPilot',
    ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
    ...(init?.headers as Record<string, string> | undefined),
  };

  const response = await fetch(url, {
    ...init,
    credentials: 'include',
    headers,
  });

  const rawText = await response.text();
  let parsed: Record<string, unknown> = {};
  if (rawText.trim()) {
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      parsed = { error: `Request failed with status ${response.status}` };
    }
  }

  if (!response.ok) {
    const err = new Error(
      (typeof parsed.error === 'string' && parsed.error) ||
        `Authentication request failed (${response.status})`
    ) as Error & {
      statusCode?: number;
      requiresTotp?: boolean;
      needsInitialSetup?: boolean;
      requiresVerification?: boolean;
    };
    err.statusCode = response.status;
    err.requiresTotp = Boolean(parsed.requiresTotp);
    err.needsInitialSetup = Boolean(parsed.needsInitialSetup);
    err.requiresVerification = Boolean(parsed.requiresVerification);
    throw err;
  }

  return parsed as T;
}

export interface BackendSessionSnapshot {
  ok: boolean;
  user: AuthSessionUser | null;
  adminSession: AdminSessionInfo | null;
  sessionExpired: boolean;
  emailDeliveryConfigured: boolean;
}

export async function fetchBackendSessionStatus(): Promise<BackendSessionSnapshot> {
  return authFetch<BackendSessionSnapshot>('/api/auth/session', { method: 'GET' });
}

export async function registerWithEmail(params: {
  displayName: string;
  email: string;
  password: string;
  confirmPassword: string;
  rememberMe: boolean;
}): Promise<{
  ok: boolean;
  requiresVerification: boolean;
  message?: string;
  user?: AuthSessionUser;
}> {
  return authFetch('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function loginWithEmail(params: {
  email: string;
  password: string;
  rememberMe: boolean;
}): Promise<{ ok: boolean; user: AuthSessionUser }> {
  return authFetch('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function syncGoogleSessionWithBackend(
  firebaseIdToken: string,
  rememberMe = false
): Promise<{ ok: boolean; user: AuthSessionUser }> {
  return authFetch('/api/auth/session/google', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${firebaseIdToken}`,
    },
    body: JSON.stringify({ rememberMe }),
  });
}

export async function logoutUserSession(): Promise<void> {
  await authFetch('/api/auth/logout', { method: 'POST', body: '{}' }).catch(() => {});
}

export async function verifyEmailToken(
  token: string
): Promise<{ ok: boolean; email?: string; message: string }> {
  return authFetch('/api/auth/verify-email', {
    method: 'POST',
    body: JSON.stringify({ token }),
  });
}

export async function resendVerificationEmail(
  email: string
): Promise<{ ok: boolean; emailDeliveryConfigured: boolean; message: string }> {
  return authFetch('/api/auth/resend-verification', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export async function requestUserPasswordReset(
  email: string
): Promise<{ ok: boolean; emailDeliveryConfigured: boolean; message: string }> {
  return authFetch('/api/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export async function resetUserPassword(params: {
  token: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<{ ok: boolean; message: string }> {
  return authFetch('/api/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function loginAdminWithEmail(params: {
  email: string;
  password: string;
  setupPasscode?: string;
  totpCode?: string;
  rememberMe: boolean;
}): Promise<AdminSessionInfo> {
  return authFetch<AdminSessionInfo>('/api/admin/auth/login', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function logoutAdminSession(): Promise<void> {
  await authFetch('/api/admin/auth/logout', { method: 'POST', body: '{}' }).catch(() => {});
}

export async function requestAdminPasswordReset(
  email: string
): Promise<{ ok: boolean; emailDeliveryConfigured: boolean; message: string }> {
  return authFetch('/api/admin/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export async function resetAdminPassword(params: {
  token: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<{ ok: boolean; message: string }> {
  return authFetch('/api/admin/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function fetchCookieWorkspace(): Promise<{
  scans: ScanRecord[];
  reports: ReportRecord[];
}> {
  return authFetch('/api/user/workspace', { method: 'GET' });
}

export async function saveCookieScan(scan: ScanRecord): Promise<void> {
  await authFetch('/api/user/scans', {
    method: 'POST',
    body: JSON.stringify({ scan }),
  });
}

export async function deleteCookieScan(scanId: string): Promise<void> {
  await authFetch(`/api/user/scans/${encodeURIComponent(scanId)}`, {
    method: 'DELETE',
  });
}

export async function saveCookieReport(report: ReportRecord): Promise<void> {
  await authFetch('/api/user/reports', {
    method: 'POST',
    body: JSON.stringify({ report }),
  });
}

export async function deleteCookieReport(reportId: string): Promise<void> {
  await authFetch(`/api/user/reports/${encodeURIComponent(reportId)}`, {
    method: 'DELETE',
  });
}

export async function fetchAdminLoginActivityLogs(
  adminSessionToken?: string
): Promise<LoginActivityLogEntry[]> {
  const res = await authFetch<{ ok: boolean; logs: LoginActivityLogEntry[] }>(
    '/api/admin/auth/login-logs',
    {
      method: 'GET',
      headers: adminSessionToken ? { 'X-Admin-Session': adminSessionToken } : undefined,
    }
  );
  return res.logs ?? [];
}

export async function fetchAdminServerUserDirectory(
  adminSessionToken?: string
): Promise<CustomerProfileRecord[]> {
  const res = await authFetch<{ ok: boolean; users: CustomerProfileRecord[] }>(
    '/api/admin/users/directory',
    {
      method: 'GET',
      headers: adminSessionToken ? { 'X-Admin-Session': adminSessionToken } : undefined,
    }
  );
  return res.users ?? [];
}
