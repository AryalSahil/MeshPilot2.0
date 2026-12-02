import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  AdminAccountStatus,
  AdminRole,
  ApiUsageLogEntry,
  CouponCodeRecord,
  PricingPlan,
  PublicSystemStatus,
  SubscriptionStatus,
  SystemSettingsConfig,
} from '../../shared/types.ts';

export const ROOT_SUPER_ADMIN_EMAIL = 'sahil265064@gmail.com';

const STATE_FILE_PATH = process.env.VERCEL
  ? path.join(os.tmpdir(), '.meshpilot-admin-state.json')
  : path.resolve(process.cwd(), '.meshpilot-admin-state.json');

export interface AdminDirectoryEntry {
  uid: string;
  email: string;
  displayName: string;
  role: AdminRole;
  status: AdminAccountStatus;
  assignedUserIds: string[];
}

export interface TotpEnrollmentEntry {
  secretBase32: string;
  enabled: boolean;
  verifiedAt?: string;
}

export interface PersistedRuntimeState {
  settings: SystemSettingsConfig;
  passcodeHash: string | null; // format: saltHex:derivedKeyHex
  totpSecrets: Record<string, TotpEnrollmentEntry>;
  adminDirectory: Record<string, AdminDirectoryEntry>;
  suspendedUserIds: string[];
  disabledUserIds: string[];
  userSubscriptions: Record<
    string,
    {
      planId: string;
      planName: string;
      status: SubscriptionStatus;
      renewalDate: string;
    }
  >;
  plans: Record<string, PricingPlan>;
  coupons: Record<string, CouponCodeRecord>;
  apiUsageLogs: ApiUsageLogEntry[];
  processedWebhookEventIds: string[];
}

export const DEFAULT_SYSTEM_SETTINGS: SystemSettingsConfig = {
  id: 'global',
  platformName: 'MeshPilot',
  supportEmail: 'support@meshpilot.io',
  brandTagline: 'Monitor. Secure. Optimize.',
  registrationEnabled: true,
  maintenanceMode: false,
  maintenanceMessage:
    'MeshPilot is currently undergoing scheduled platform maintenance. Operational diagnostics will resume shortly.',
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

function createInitialState(): PersistedRuntimeState {
  return {
    settings: { ...DEFAULT_SYSTEM_SETTINGS },
    passcodeHash: null,
    totpSecrets: {},
    adminDirectory: {},
    suspendedUserIds: [],
    disabledUserIds: [],
    userSubscriptions: {},
    plans: {},
    coupons: {},
    apiUsageLogs: [],
    processedWebhookEventIds: [],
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
          ? parsed.userSubscriptions
          : {},
      plans: parsed.plans && typeof parsed.plans === 'object' ? parsed.plans : {},
      coupons: parsed.coupons && typeof parsed.coupons === 'object' ? parsed.coupons : {},
      apiUsageLogs: Array.isArray(parsed.apiUsageLogs) ? parsed.apiUsageLogs.slice(0, 500) : [],
      processedWebhookEventIds: Array.isArray(parsed.processedWebhookEventIds)
        ? parsed.processedWebhookEventIds.slice(-1000)
        : [],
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

export function getPublicSystemStatus(): PublicSystemStatus {
  const s = runtimeState.settings;
  return {
    maintenanceMode: Boolean(s.maintenanceMode),
    maintenanceMessage: s.maintenanceMessage,
    registrationEnabled: Boolean(s.registrationEnabled),
    platformName: s.platformName,
    brandTagline: s.brandTagline,
  };
}

export function updateSystemSettingsRuntime(
  patch: Partial<SystemSettingsConfig>,
  updatedByEmail: string
): SystemSettingsConfig {
  runtimeState.settings = {
    ...runtimeState.settings,
    ...patch,
    id: 'global',
    updatedByEmail,
    updatedAt: new Date().toISOString(),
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
