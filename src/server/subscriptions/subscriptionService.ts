import crypto from 'node:crypto';
import type {
  AccountStatus,
  AuditLogRecord,
  EntitlementSnapshot,
  InvoiceRecord,
  MonitoredWebsiteRecord,
  PaymentOrderRecord,
  PaymentTransactionRecord,
  PricingPlan,
  ReportFormat,
  ScanToolId,
  SubscriptionAssignmentHistoryEntry,
  SubscriptionStatus,
  SubscriptionStatusHistoryEntry,
  UsagePeriodRecord,
  UserSubscriptionRecord,
} from '../../shared/types.ts';
import {
  ALL_SCAN_TOOLS,
  DEFAULT_PRICING_PLANS,
  TOOL_ID_TO_NAME,
  getAllowedToolIdsForPlan,
  getPremiumBadgeInfo,
  normalizeSubscriptionSource,
  normalizeSubscriptionStatus,
  resolvePlanDefaults,
} from '../../shared/subscriptionPlans.ts';
import {
  getRuntimeState,
  getUserOperationalStatus,
  persistRuntimeState,
  resolveAdminRoleRecord,
} from '../admin/runtimeStore.ts';
import { logger } from '../lib/logger.ts';

export class SubscriptionPolicyError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode = 403, code = 'SUBSCRIPTION_POLICY_ERROR') {
    super(message);
    this.name = 'SubscriptionPolicyError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface ScanQuotaReservation {
  uid: string;
  tool: ScanToolId;
  periodKey: string;
  released: boolean;
  committed: boolean;
}

// In-memory concurrency guard preventing race conditions past scan limits
const inFlightTotalByUserPeriod = new Map<string, number>();
const inFlightToolByUserPeriod = new Map<string, number>();

export function getCurrentBillingPeriodKey(date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function emptyPerToolScans(): Record<ScanToolId, number> {
  return {
    dns: 0,
    status: 0,
    redirect: 0,
    brokenlink: 0,
    openport: 0,
    tls: 0,
    ping: 0,
    loadtime: 0,
  };
}

export function getOrCreateUsageRecord(uid: string, periodKey = getCurrentBillingPeriodKey()): UsagePeriodRecord {
  const state = getRuntimeState();
  const key = `${uid}:${periodKey}`;
  const existing = state.usageRecords[key];
  if (existing) {
    return {
      ...existing,
      perToolScans: { ...emptyPerToolScans(), ...(existing.perToolScans ?? {}) },
    };
  }
  const created: UsagePeriodRecord = {
    id: key,
    userId: uid,
    periodKey,
    totalScans: 0,
    perToolScans: emptyPerToolScans(),
    reportsGenerated: 0,
    apiRequests: 0,
    updatedAt: new Date().toISOString(),
  };
  state.usageRecords[key] = created;
  return created;
}

export function getAllServerPlans(): PricingPlan[] {
  const state = getRuntimeState();
  const values = Object.values(state.plans);
  if (values.length === 0) {
    for (const def of DEFAULT_PRICING_PLANS) {
      state.plans[def.id] = resolvePlanDefaults(def);
    }
    persistRuntimeState();
  }
  return Object.values(state.plans)
    .map((p) => resolvePlanDefaults(p))
    .sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99));
}

export function getActiveServerPlans(): PricingPlan[] {
  return getAllServerPlans().filter(
    (p) => p.active !== false && p.status !== 'disabled' && p.status !== 'archived'
  );
}

export function getServerPlanById(planId: string): PricingPlan | null {
  const state = getRuntimeState();
  const found = state.plans[planId];
  if (found) return resolvePlanDefaults(found);
  const def = DEFAULT_PRICING_PLANS.find((p) => p.id === planId);
  return def ? resolvePlanDefaults(def) : null;
}

export function upsertServerPlan(input: Partial<PricingPlan> & { id: string }): PricingPlan {
  const state = getRuntimeState();
  const existing = state.plans[input.id];
  const merged = resolvePlanDefaults({
    ...(existing ?? {}),
    ...input,
    id: input.id.trim(),
    active:
      input.status !== undefined
        ? input.status === 'active'
        : input.active !== undefined
        ? Boolean(input.active)
        : existing?.active ?? true,
    updatedAt: new Date().toISOString(),
  });
  state.plans[merged.id] = merged;
  persistRuntimeState();
  return merged;
}

export function deleteServerPlan(planId: string): boolean {
  if (planId === 'plan_free') {
    throw new SubscriptionPolicyError('The default Free plan cannot be deleted.', 400, 'PROTECTED_PLAN');
  }
  const state = getRuntimeState();
  if (!state.plans[planId]) return false;
  delete state.plans[planId];
  persistRuntimeState();
  return true;
}

export function appendStatusHistory(entry: Omit<SubscriptionStatusHistoryEntry, 'id' | 'createdAt'>): void {
  const state = getRuntimeState();
  state.statusHistory.unshift({
    id: `sth_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    ...entry,
    createdAt: new Date().toISOString(),
  });
  if (state.statusHistory.length > 1000) {
    state.statusHistory = state.statusHistory.slice(0, 1000);
  }
}

export function appendAssignmentHistory(
  entry: Omit<SubscriptionAssignmentHistoryEntry, 'id' | 'createdAt'>
): void {
  const state = getRuntimeState();
  state.assignmentHistory.unshift({
    id: `asg_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    ...entry,
    createdAt: new Date().toISOString(),
  });
  if (state.assignmentHistory.length > 1000) {
    state.assignmentHistory = state.assignmentHistory.slice(0, 1000);
  }
}

export function appendServerAuditLog(entry: Omit<AuditLogRecord, 'id' | 'createdAt'>): void {
  const state = getRuntimeState();
  state.adminAuditLogs.unshift({
    id: `audit_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    ...entry,
    createdAt: new Date().toISOString(),
  });
  if (state.adminAuditLogs.length > 1000) {
    state.adminAuditLogs = state.adminAuditLogs.slice(0, 1000);
  }
}

/**
 * Migrates subscription, usage, monitoring, payment, invoice, support ticket, and history
 * records from a legacy/alias UID (e.g. local password `usr_*` account) to a canonical UID
 * (e.g. Firebase Google UID) when accounts for the same verified email merge.
 */
export function migrateUserBillingAndSubscriptionRecords(
  fromUid: string,
  toUid: string,
  userEmail = ''
): boolean {
  const cleanFrom = fromUid.trim();
  const cleanTo = toUid.trim();
  if (!cleanFrom || !cleanTo || cleanFrom === cleanTo) return false;

  const state = getRuntimeState();
  const cleanEmail = userEmail.trim().toLowerCase();
  let mutated = false;

  const oldSub = state.userSubscriptions[cleanFrom];
  const newSub = state.userSubscriptions[cleanTo];
  if (oldSub) {
    const oldIsNonDefault = oldSub.planId !== 'plan_free' || oldSub.source !== 'free_default';
    const newIsDefault = !newSub || (newSub.planId === 'plan_free' && newSub.source === 'free_default');
    if (oldIsNonDefault && newIsDefault) {
      state.userSubscriptions[cleanTo] = {
        ...oldSub,
        id: `sub_${cleanTo}`,
        userId: cleanTo,
        userEmail: cleanEmail || oldSub.userEmail,
        updatedAt: new Date().toISOString(),
      };
      mutated = true;
    } else if (newSub && !newSub.userEmail && (cleanEmail || oldSub.userEmail)) {
      newSub.userEmail = cleanEmail || oldSub.userEmail;
      mutated = true;
    }
    delete state.userSubscriptions[cleanFrom];
    mutated = true;
  }

  for (const [key, usage] of Object.entries(state.usageRecords)) {
    if (usage.userId !== cleanFrom && !key.startsWith(`${cleanFrom}:`)) continue;
    const targetKey = `${cleanTo}:${usage.periodKey}`;
    const existingUsage = state.usageRecords[targetKey];
    if (!existingUsage) {
      state.usageRecords[targetKey] = {
        ...usage,
        id: targetKey,
        userId: cleanTo,
      };
    } else {
      const mergedTools = emptyPerToolScans();
      for (const tool of ALL_SCAN_TOOLS) {
        mergedTools[tool] = (existingUsage.perToolScans?.[tool] ?? 0) + (usage.perToolScans?.[tool] ?? 0);
      }
      state.usageRecords[targetKey] = {
        ...existingUsage,
        totalScans: existingUsage.totalScans + usage.totalScans,
        reportsGenerated: existingUsage.reportsGenerated + usage.reportsGenerated,
        apiRequests: existingUsage.apiRequests + usage.apiRequests,
        perToolScans: mergedTools,
        updatedAt: new Date().toISOString(),
      };
    }
    delete state.usageRecords[key];
    mutated = true;
  }

  const oldSites = state.monitoredWebsites[cleanFrom];
  if (oldSites && oldSites.length > 0) {
    const currentSites = state.monitoredWebsites[cleanTo] ?? [];
    const seenDomains = new Set(currentSites.map((s) => s.domain.toLowerCase()));
    const merged = [...currentSites];
    for (const s of oldSites) {
      if (!seenDomains.has(s.domain.toLowerCase())) {
        merged.push({ ...s, userId: cleanTo, userEmail: cleanEmail || s.userEmail });
      }
    }
    state.monitoredWebsites[cleanTo] = merged;
    delete state.monitoredWebsites[cleanFrom];
    mutated = true;
  }

  for (const order of Object.values(state.paymentOrders)) {
    if (order.userId === cleanFrom) {
      order.userId = cleanTo;
      if (cleanEmail) order.userEmail = cleanEmail;
      mutated = true;
    }
  }
  for (const tx of state.paymentTransactions) {
    if (tx.userId === cleanFrom) {
      tx.userId = cleanTo;
      if (cleanEmail) tx.userEmail = cleanEmail;
      mutated = true;
    }
  }
  for (const inv of Object.values(state.invoices)) {
    if (inv.userId === cleanFrom) {
      inv.userId = cleanTo;
      if (cleanEmail) inv.userEmail = cleanEmail;
      mutated = true;
    }
  }
  for (const entry of state.assignmentHistory) {
    if (entry.userId === cleanFrom) {
      entry.userId = cleanTo;
      if (cleanEmail) entry.userEmail = cleanEmail;
      mutated = true;
    }
  }
  for (const entry of state.statusHistory) {
    if (entry.userId === cleanFrom) {
      entry.userId = cleanTo;
      if (cleanEmail) entry.userEmail = cleanEmail;
      mutated = true;
    }
  }
  for (const ticket of state.supportTickets) {
    if (ticket.userId === cleanFrom) {
      ticket.userId = cleanTo;
      if (cleanEmail) ticket.userEmail = cleanEmail;
      mutated = true;
    }
  }
  if (state.customerMetadata[cleanFrom]) {
    if (!state.customerMetadata[cleanTo]) {
      state.customerMetadata[cleanTo] = state.customerMetadata[cleanFrom];
    }
    delete state.customerMetadata[cleanFrom];
    mutated = true;
  }
  if (state.suspendedUserIds.includes(cleanFrom)) {
    state.suspendedUserIds = Array.from(
      new Set([...state.suspendedUserIds.filter((id) => id !== cleanFrom), cleanTo])
    );
    mutated = true;
  }
  if (state.disabledUserIds.includes(cleanFrom)) {
    state.disabledUserIds = Array.from(
      new Set([...state.disabledUserIds.filter((id) => id !== cleanFrom), cleanTo])
    );
    mutated = true;
  }

  if (mutated) {
    persistRuntimeState();
  }
  return mutated;
}

/**
 * Ensures every user has a subscription record (defaulting strictly to Free),
 * adopts any email-matched subscription created under an alias UID,
 * and automatically marks active subscriptions as expired once past expiryDate.
 */
export function ensureUserSubscription(uid: string, userEmail = ''): UserSubscriptionRecord {
  const state = getRuntimeState();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const cleanEmail = userEmail.trim().toLowerCase();

  let sub = state.userSubscriptions[uid];

  // Reconcile if another record for the exact same normalized email holds an active/admin-assigned plan
  if (cleanEmail) {
    const emailMatchEntry = Object.entries(state.userSubscriptions).find(
      ([otherUid, rec]) =>
        otherUid !== uid &&
        rec.userEmail.trim().toLowerCase() === cleanEmail &&
        (!sub ||
          (sub.planId === 'plan_free' &&
            sub.source === 'free_default' &&
            (rec.planId !== 'plan_free' || rec.source !== 'free_default')))
    );
    if (emailMatchEntry) {
      migrateUserBillingAndSubscriptionRecords(emailMatchEntry[0], uid, cleanEmail);
      sub = state.userSubscriptions[uid];
    }
  }

  if (!sub) {
    const freePlan = getServerPlanById('plan_free') ?? resolvePlanDefaults(DEFAULT_PRICING_PLANS[0]);
    sub = {
      id: `sub_${uid}`,
      userId: uid,
      userEmail: cleanEmail,
      planId: freePlan.id,
      planName: freePlan.name,
      billingCycle: 'manual',
      status: 'free',
      source: 'free_default',
      startDate: nowIso,
      expiryDate: '',
      renewalDate: '',
      autoRenew: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    state.userSubscriptions[uid] = sub;
    appendStatusHistory({
      userId: uid,
      userEmail: cleanEmail,
      fromStatus: null,
      toStatus: 'free',
      planId: freePlan.id,
      planName: freePlan.name,
      source: 'free_default',
      actorType: 'system',
      reason: 'Default Free plan provisioned on account creation.',
    });
    persistRuntimeState();
    return sub;
  }

  let mutated = false;
  if (cleanEmail && sub.userEmail !== cleanEmail) {
    sub.userEmail = cleanEmail;
    mutated = true;
  }

  sub.status = normalizeSubscriptionStatus(sub.status, sub.planId);
  sub.source = normalizeSubscriptionSource(sub.source, sub.planId);
  if (!sub.expiryDate && sub.renewalDate) {
    sub.expiryDate = sub.renewalDate;
    mutated = true;
  }
  if (!sub.renewalDate && sub.expiryDate) {
    sub.renewalDate = sub.expiryDate;
    mutated = true;
  }

  // Automatic real-time expiry check on every server request
  const expiryRaw = sub.expiryDate || sub.renewalDate;
  if (sub.status === 'active' && expiryRaw) {
    const expMs = Date.parse(expiryRaw);
    if (Number.isFinite(expMs) && expMs <= nowMs) {
      const prevStatus = sub.status;
      sub.status = 'expired';
      sub.autoRenew = false;
      sub.updatedAt = nowIso;
      appendStatusHistory({
        userId: uid,
        userEmail: sub.userEmail || cleanEmail,
        fromStatus: prevStatus,
        toStatus: 'expired',
        planId: sub.planId,
        planName: sub.planName,
        source: sub.source ?? 'free_default',
        actorType: 'system',
        reason: `Subscription expired automatically at ${expiryRaw}.`,
      });
      mutated = true;
    }
  }

  if (mutated) {
    persistRuntimeState();
  }
  return sub;
}

export function getRazorpayPublicConfig(): { configured: boolean; keyId: string | null } {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim() || null;
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim() || null;
  return {
    configured: Boolean(keyId && keySecret),
    keyId,
  };
}

export function resolveEntitlementSnapshot(uid: string, userEmail = ''): EntitlementSnapshot {
  const sub = ensureUserSubscription(uid, userEmail);
  const state = getRuntimeState();
  const accountStatus: AccountStatus = getUserOperationalStatus(uid);
  const rawPlan =
    getServerPlanById(sub.planId) ??
    getServerPlanById('plan_free') ??
    resolvePlanDefaults(DEFAULT_PRICING_PLANS[0]);
  const plan = resolvePlanDefaults(rawPlan);
  const usage = getOrCreateUsageRecord(uid);
  const badge = getPremiumBadgeInfo({
    subscription: sub,
    plan,
    accountStatus,
  });

  const isStatusOperational =
    accountStatus === 'active' && (sub.status === 'active' || sub.status === 'free');
  const isPremiumActive = Boolean(badge);

  const expiryRaw = sub.expiryDate || sub.renewalDate;
  let daysRemaining: number | null = null;
  if (expiryRaw && Number.isFinite(Date.parse(expiryRaw))) {
    const diffMs = Date.parse(expiryRaw) - Date.now();
    daysRemaining = Math.max(0, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));
  }

  const toolsAllowed = isStatusOperational ? getAllowedToolIdsForPlan(plan) : [];
  const perToolLimits: Record<ScanToolId, number> = {
    dns: plan.perToolScanLimits?.dns ?? plan.monthlyScanLimit,
    status: plan.perToolScanLimits?.status ?? plan.monthlyScanLimit,
    redirect: plan.perToolScanLimits?.redirect ?? plan.monthlyScanLimit,
    brokenlink: plan.perToolScanLimits?.brokenlink ?? plan.monthlyScanLimit,
    openport: plan.perToolScanLimits?.openport ?? plan.monthlyScanLimit,
    tls: plan.perToolScanLimits?.tls ?? plan.monthlyScanLimit,
    ping: plan.perToolScanLimits?.ping ?? plan.monthlyScanLimit,
    loadtime: plan.perToolScanLimits?.loadtime ?? plan.monthlyScanLimit,
  };

  const monitoredSites = state.monitoredWebsites[uid] ?? [];
  const rz = getRazorpayPublicConfig();

  const recentPayments = state.paymentTransactions
    .filter((p) => p.userId === uid)
    .slice(0, 50);
  const invoices = Object.values(state.invoices)
    .filter((inv) => inv.userId === uid)
    .sort((a, b) => Date.parse(b.issuedAt) - Date.parse(a.issuedAt));
  const statusHistory = state.statusHistory.filter((s) => s.userId === uid).slice(0, 50);
  const assignmentHistory = state.assignmentHistory.filter((a) => a.userId === uid).slice(0, 50);

  return {
    subscription: sub,
    plan,
    badge,
    accountStatus,
    isPremiumActive,
    daysRemaining,
    usage,
    monitoredWebsitesCount: monitoredSites.length,
    toolsAllowed,
    features: {
      advancedAnalysisEnabled: isStatusOperational && Boolean(plan.advancedAnalysisEnabled),
      historicalComparisonEnabled: isStatusOperational && Boolean(plan.historicalComparisonEnabled),
      reportsCenterEnabled: isStatusOperational && Boolean(plan.reportsCenterEnabled),
      monitoringEnabled: isStatusOperational && Boolean(plan.monitoringEnabled),
      apiAccessEnabled: isStatusOperational && Boolean(plan.apiAccessEnabled),
      allowedReportFormats: isStatusOperational ? plan.allowedReportFormats ?? [] : [],
      scanHistoryDays: plan.scanHistoryDays,
      reportRetentionDays: plan.reportRetentionDays ?? plan.scanHistoryDays,
      reportGenerationLimit: plan.reportGenerationLimit ?? 0,
      monthlyScanLimit: plan.monthlyScanLimit,
      monitoredWebsitesLimit: plan.monitoredWebsitesLimit,
      perToolScanLimits: perToolLimits,
      apiRequestLimit: plan.apiRequestLimit ?? 0,
      teamMembersLimit: plan.teamMembersLimit ?? 1,
    },
    razorpayConfigured: rz.configured,
    razorpayKeyId: rz.keyId,
    recentPayments,
    invoices,
    statusHistory,
    assignmentHistory,
  };
}

function assertAccountAndSubscriptionActive(uid: string, email = ''): {
  sub: UserSubscriptionRecord;
  plan: PricingPlan;
} {
  const accountStatus = getUserOperationalStatus(uid);
  if (accountStatus === 'suspended') {
    throw new SubscriptionPolicyError('Account suspended.', 403, 'ACCOUNT_SUSPENDED');
  }
  if (accountStatus === 'disabled') {
    throw new SubscriptionPolicyError('Account disabled.', 403, 'ACCOUNT_DISABLED');
  }

  const sub = ensureUserSubscription(uid, email);
  if (sub.status === 'suspended') {
    throw new SubscriptionPolicyError(
      'Your subscription is suspended. Contact an administrator.',
      403,
      'SUBSCRIPTION_SUSPENDED'
    );
  }
  if (sub.status === 'expired') {
    throw new SubscriptionPolicyError(
      'Your subscription has expired. Renew or upgrade your plan to regain access.',
      403,
      'SUBSCRIPTION_EXPIRED'
    );
  }
  if (sub.status === 'cancelled') {
    throw new SubscriptionPolicyError(
      'Your subscription is cancelled. Reactivate or select a plan to continue.',
      403,
      'SUBSCRIPTION_CANCELLED'
    );
  }
  if (sub.status === 'pending_payment' || sub.status === 'payment_failed') {
    throw new SubscriptionPolicyError(
      `Subscription is ${sub.status.replace('_', ' ')}. Complete payment verification or switch back to Free plan.`,
      403,
      'PAYMENT_REQUIRED'
    );
  }

  const plan = getServerPlanById(sub.planId);
  if (!plan || plan.active === false || plan.status === 'disabled' || plan.status === 'archived') {
    throw new SubscriptionPolicyError(
      'Your assigned plan is currently inactive. Contact support or switch plans.',
      403,
      'PLAN_INACTIVE'
    );
  }

  return { sub, plan };
}

export function reserveScanQuota(
  uid: string,
  email: string | undefined,
  tool: ScanToolId
): ScanQuotaReservation {
  const { plan } = assertAccountAndSubscriptionActive(uid, email || '');
  const allowedTools = getAllowedToolIdsForPlan(plan);
  const toolTitle = TOOL_ID_TO_NAME[tool];

  if (!allowedTools.includes(tool)) {
    throw new SubscriptionPolicyError(
      `Your active "${plan.name}" plan does not include ${toolTitle}. Upgrade to unlock this scanner.`,
      403,
      'TOOL_LOCKED'
    );
  }

  const periodKey = getCurrentBillingPeriodKey();
  const usage = getOrCreateUsageRecord(uid, periodKey);

  const userPeriodKey = `${uid}:${periodKey}`;
  const toolPeriodKey = `${uid}:${periodKey}:${tool}`;

  const inFlightTotal = inFlightTotalByUserPeriod.get(userPeriodKey) ?? 0;
  const inFlightTool = inFlightToolByUserPeriod.get(toolPeriodKey) ?? 0;

  if (usage.totalScans + inFlightTotal >= plan.monthlyScanLimit) {
    throw new SubscriptionPolicyError(
      `Monthly scan limit reached (${usage.totalScans}/${plan.monthlyScanLimit} on ${plan.name} plan). Upgrade to run additional scans.`,
      403,
      'MONTHLY_SCAN_LIMIT_REACHED'
    );
  }

  const perToolLimit = plan.perToolScanLimits?.[tool];
  if (typeof perToolLimit === 'number') {
    if (perToolLimit <= 0) {
      throw new SubscriptionPolicyError(
        `${toolTitle} is restricted on the "${plan.name}" plan. Upgrade to unlock.`,
        403,
        'TOOL_LIMIT_ZERO'
      );
    }
    const usedForTool = usage.perToolScans[tool] ?? 0;
    if (usedForTool + inFlightTool >= perToolLimit) {
      throw new SubscriptionPolicyError(
        `Monthly ${toolTitle} limit reached (${usedForTool}/${perToolLimit} on ${plan.name} plan).`,
        403,
        'TOOL_SCAN_LIMIT_REACHED'
      );
    }
  }

  inFlightTotalByUserPeriod.set(userPeriodKey, inFlightTotal + 1);
  inFlightToolByUserPeriod.set(toolPeriodKey, inFlightTool + 1);

  return {
    uid,
    tool,
    periodKey,
    released: false,
    committed: false,
  };
}

export function commitScanReservation(reservation: ScanQuotaReservation): void {
  if (reservation.committed || reservation.released) return;
  reservation.committed = true;

  const userPeriodKey = `${reservation.uid}:${reservation.periodKey}`;
  const toolPeriodKey = `${reservation.uid}:${reservation.periodKey}:${reservation.tool}`;

  const totalInFlight = inFlightTotalByUserPeriod.get(userPeriodKey) ?? 0;
  if (totalInFlight <= 1) inFlightTotalByUserPeriod.delete(userPeriodKey);
  else inFlightTotalByUserPeriod.set(userPeriodKey, totalInFlight - 1);

  const toolInFlight = inFlightToolByUserPeriod.get(toolPeriodKey) ?? 0;
  if (toolInFlight <= 1) inFlightToolByUserPeriod.delete(toolPeriodKey);
  else inFlightToolByUserPeriod.set(toolPeriodKey, toolInFlight - 1);

  const usage = getOrCreateUsageRecord(reservation.uid, reservation.periodKey);
  usage.totalScans += 1;
  usage.perToolScans[reservation.tool] = (usage.perToolScans[reservation.tool] ?? 0) + 1;
  usage.updatedAt = new Date().toISOString();
  getRuntimeState().usageRecords[usage.id] = usage;
  persistRuntimeState();
}

export function releaseScanReservation(reservation: ScanQuotaReservation): void {
  if (reservation.committed || reservation.released) return;
  reservation.released = true;

  const userPeriodKey = `${reservation.uid}:${reservation.periodKey}`;
  const toolPeriodKey = `${reservation.uid}:${reservation.periodKey}:${reservation.tool}`;

  const totalInFlight = inFlightTotalByUserPeriod.get(userPeriodKey) ?? 0;
  if (totalInFlight <= 1) inFlightTotalByUserPeriod.delete(userPeriodKey);
  else inFlightTotalByUserPeriod.set(userPeriodKey, totalInFlight - 1);

  const toolInFlight = inFlightToolByUserPeriod.get(toolPeriodKey) ?? 0;
  if (toolInFlight <= 1) inFlightToolByUserPeriod.delete(toolPeriodKey);
  else inFlightToolByUserPeriod.set(toolPeriodKey, toolInFlight - 1);
}

export function assertAndConsumeReportQuota(
  uid: string,
  email: string | undefined,
  format: ReportFormat
): UsagePeriodRecord {
  const { plan } = assertAccountAndSubscriptionActive(uid, email || '');
  if (!plan.reportsCenterEnabled) {
    throw new SubscriptionPolicyError(
      `Report exports are not included in the "${plan.name}" plan. Upgrade to Starter or higher.`,
      403,
      'REPORTS_LOCKED'
    );
  }
  const allowedFormats = plan.allowedReportFormats ?? [];
  if (!allowedFormats.includes(format)) {
    throw new SubscriptionPolicyError(
      `${format.toUpperCase()} report export is not permitted on the "${plan.name}" plan.`,
      403,
      'REPORT_FORMAT_LOCKED'
    );
  }
  const limit = plan.reportGenerationLimit ?? 0;
  const usage = getOrCreateUsageRecord(uid);
  if (usage.reportsGenerated >= limit) {
    throw new SubscriptionPolicyError(
      `Monthly report generation limit reached (${usage.reportsGenerated}/${limit} on ${plan.name} plan).`,
      403,
      'REPORT_LIMIT_REACHED'
    );
  }
  usage.reportsGenerated += 1;
  usage.updatedAt = new Date().toISOString();
  getRuntimeState().usageRecords[usage.id] = usage;
  persistRuntimeState();
  return usage;
}

export function assertAiAnalysisAccess(uid: string, email?: string): PricingPlan {
  const { plan } = assertAccountAndSubscriptionActive(uid, email || '');
  if (!plan.advancedAnalysisEnabled) {
    throw new SubscriptionPolicyError(
      `AI security posture analysis requires a Pro, Business, or Agency subscription (current: ${plan.name}).`,
      403,
      'AI_ANALYSIS_LOCKED'
    );
  }
  return plan;
}

export function assertHistoricalComparisonAccess(uid: string, email?: string): PricingPlan {
  const { plan } = assertAccountAndSubscriptionActive(uid, email || '');
  if (!plan.historicalComparisonEnabled) {
    throw new SubscriptionPolicyError(
      `Historical scan comparison is not available on the "${plan.name}" plan. Upgrade to unlock comparison analytics.`,
      403,
      'COMPARISON_LOCKED'
    );
  }
  return plan;
}

export function listMonitoredWebsitesForUser(uid: string): MonitoredWebsiteRecord[] {
  const list = getRuntimeState().monitoredWebsites[uid] ?? [];
  return [...list];
}

export function addMonitoredWebsiteForUser(params: {
  uid: string;
  userEmail?: string;
  domain: string;
  label: string;
  scheduleFrequency: MonitoredWebsiteRecord['scheduleFrequency'];
  associatedTools?: ScanToolId[];
}): MonitoredWebsiteRecord {
  const { plan } = assertAccountAndSubscriptionActive(params.uid, params.userEmail || '');
  if (!plan.monitoringEnabled || plan.monitoredWebsitesLimit <= 0) {
    throw new SubscriptionPolicyError(
      `Website monitoring is not included in the "${plan.name}" plan. Upgrade to add monitored targets.`,
      403,
      'MONITORING_LOCKED'
    );
  }

  const state = getRuntimeState();
  const current = state.monitoredWebsites[params.uid] ?? [];
  if (current.length >= plan.monitoredWebsitesLimit) {
    throw new SubscriptionPolicyError(
      `Monitored websites limit reached (${current.length}/${plan.monitoredWebsitesLimit} on ${plan.name} plan).`,
      403,
      'MONITORING_LIMIT_REACHED'
    );
  }

  const cleanDomain = params.domain
    .trim()
    .replace(/^https?:\/\//i, '')
    .split('/')[0]
    .toLowerCase()
    .slice(0, 255);
  if (!cleanDomain || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(cleanDomain)) {
    throw new SubscriptionPolicyError('Enter a valid domain name (e.g. example.com).', 400, 'INVALID_DOMAIN');
  }

  if (current.some((w) => w.domain === cleanDomain)) {
    throw new SubscriptionPolicyError(
      `${cleanDomain} is already registered in your monitored websites list.`,
      409,
      'DUPLICATE_DOMAIN'
    );
  }

  const allowed = new Set(getAllowedToolIdsForPlan(plan));
  const requestedTools = (params.associatedTools ?? ['status', 'tls', 'dns']).filter((t) =>
    ALL_SCAN_TOOLS.includes(t) && allowed.has(t)
  );

  const nowIso = new Date().toISOString();
  const record: MonitoredWebsiteRecord = {
    id: `site_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    userId: params.uid,
    userEmail: params.userEmail,
    domain: cleanDomain,
    label: (params.label || cleanDomain).trim().slice(0, 120),
    status: 'active',
    scheduleFrequency: params.scheduleFrequency,
    associatedTools: requestedTools.length > 0 ? requestedTools : (['status'] as ScanToolId[]),
    lastHealthStatus: 'unknown',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  state.monitoredWebsites[params.uid] = [record, ...current];
  persistRuntimeState();
  return record;
}

export function removeMonitoredWebsiteForUser(uid: string, siteId: string): boolean {
  const state = getRuntimeState();
  const current = state.monitoredWebsites[uid] ?? [];
  const next = current.filter((w) => w.id !== siteId);
  if (next.length === current.length) return false;
  state.monitoredWebsites[uid] = next;
  persistRuntimeState();
  return true;
}

// --- Admin Subscription Assignment & Lifecycle Operations (NEVER fakes payments) ---

export function assignSubscriptionByAdmin(params: {
  actorUid: string;
  actorEmail: string;
  actorRole: 'super_admin' | 'admin';
  targetUserId: string;
  targetUserEmail?: string;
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
}): { subscription: UserSubscriptionRecord; assignment: SubscriptionAssignmentHistoryEntry } {
  if (params.actorRole === 'admin') {
    const adminRec = resolveAdminRoleRecord(params.actorUid, params.actorEmail);
    if (!adminRec || !adminRec.assignedUserIds.includes(params.targetUserId)) {
      throw new SubscriptionPolicyError(
        'Admins may only assign or manage subscriptions for their assigned users.',
        403,
        'ADMIN_SCOPE_DENIED'
      );
    }
  }

  const plan = getServerPlanById(params.planId);
  if (!plan) {
    throw new SubscriptionPolicyError(`Plan "${params.planId}" does not exist.`, 400, 'INVALID_PLAN');
  }

  const reason = params.reason.trim();
  if (!reason) {
    throw new SubscriptionPolicyError('Assignment reason is required.', 400, 'REASON_REQUIRED');
  }

  const existing = ensureUserSubscription(params.targetUserId, params.targetUserEmail || '');
  const prevPlanId = existing.planId;
  const prevPlanName = existing.planName;
  const prevStatus = existing.status;

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const durationDays =
    params.billingCycle === 'annual' ? 365 : plan.planDurationDays || 30;

  let nextStartDate = existing.startDate || nowIso;
  if (params.startDate && Number.isFinite(Date.parse(params.startDate))) {
    nextStartDate = new Date(Date.parse(params.startDate)).toISOString();
  } else if (
    params.actionType === 'assign' ||
    params.actionType === 'upgrade' ||
    params.actionType === 'downgrade' ||
    params.actionType === 'reactivate'
  ) {
    nextStartDate = nowIso;
  }

  let nextExpiryDate = existing.expiryDate || existing.renewalDate || '';
  if (params.actionType === 'extend') {
    const extraDays = Math.max(1, Math.min(3650, Math.round(params.extendDays || durationDays)));
    const baseMs =
      nextExpiryDate && Number.isFinite(Date.parse(nextExpiryDate)) && Date.parse(nextExpiryDate) > nowMs
        ? Date.parse(nextExpiryDate)
        : nowMs;
    nextExpiryDate = new Date(baseMs + extraDays * 24 * 60 * 60 * 1000).toISOString();
  } else if (params.expiryDate && Number.isFinite(Date.parse(params.expiryDate))) {
    nextExpiryDate = new Date(Date.parse(params.expiryDate)).toISOString();
  } else if (plan.id === 'plan_free' && params.actionType === 'downgrade') {
    nextExpiryDate = '';
  } else if (
    params.actionType === 'assign' ||
    params.actionType === 'upgrade' ||
    params.actionType === 'downgrade' ||
    params.actionType === 'reactivate'
  ) {
    const startMs = Date.parse(nextStartDate) || nowMs;
    nextExpiryDate = new Date(startMs + durationDays * 24 * 60 * 60 * 1000).toISOString();
  }

  let nextStatus: SubscriptionStatus;
  if (params.status) {
    nextStatus = normalizeSubscriptionStatus(params.status, plan.id);
  } else if (params.actionType === 'suspend') {
    nextStatus = 'suspended';
  } else if (params.actionType === 'cancel') {
    nextStatus = 'cancelled';
  } else if (plan.id === 'plan_free') {
    nextStatus = 'free';
  } else {
    nextStatus = 'active';
  }

  // If custom expiry date is already in the past while setting active, normalize immediately
  if (nextStatus === 'active' && nextExpiryDate && Date.parse(nextExpiryDate) <= nowMs) {
    nextStatus = 'expired';
  }

  const nextSource =
    plan.id === 'plan_free' && nextStatus === 'free' ? 'free_default' : 'admin_assigned';

  const state = getRuntimeState();
  const cleanTargetEmail = (params.targetUserEmail || existing.userEmail || '').trim().toLowerCase();

  // Remove any stale alias subscription record sharing the same normalized email under a different UID
  if (cleanTargetEmail) {
    for (const [otherUid, rec] of Object.entries(state.userSubscriptions)) {
      if (otherUid !== params.targetUserId && rec.userEmail.trim().toLowerCase() === cleanTargetEmail) {
        delete state.userSubscriptions[otherUid];
      }
    }
  }

  const updated: UserSubscriptionRecord = {
    ...existing,
    userId: params.targetUserId,
    userEmail: cleanTargetEmail,
    planId: plan.id,
    planName: plan.name,
    billingCycle: params.billingCycle || existing.billingCycle || 'manual',
    status: nextStatus,
    source: nextSource,
    startDate: nextStartDate,
    expiryDate: nextExpiryDate,
    renewalDate: nextExpiryDate,
    autoRenew:
      typeof params.autoRenew === 'boolean'
        ? params.autoRenew
        : nextStatus === 'cancelled' || nextStatus === 'suspended'
        ? false
        : existing.autoRenew,
    assignedByAdminUid: params.actorUid,
    assignedByAdminEmail: params.actorEmail,
    assignmentDate: nowIso,
    assignmentReason: reason.slice(0, 500),
    adminNotes: params.adminNotes !== undefined ? params.adminNotes.trim().slice(0, 1000) : existing.adminNotes,
    notes: params.adminNotes !== undefined ? params.adminNotes.trim().slice(0, 1000) : existing.notes,
    updatedByEmail: params.actorEmail,
    updatedAt: nowIso,
  };

  state.userSubscriptions[params.targetUserId] = updated;

  const assignmentEntry: SubscriptionAssignmentHistoryEntry = {
    id: `asg_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    userId: params.targetUserId,
    userEmail: updated.userEmail,
    previousPlanId: prevPlanId,
    previousPlanName: prevPlanName,
    newPlanId: plan.id,
    newPlanName: plan.name,
    previousStatus: prevStatus,
    newStatus: nextStatus,
    actionType: params.actionType,
    startDate: nextStartDate,
    expiryDate: nextExpiryDate,
    assignedByAdminUid: params.actorUid,
    assignedByAdminEmail: params.actorEmail,
    reason: reason.slice(0, 500),
    adminNotes: params.adminNotes?.trim().slice(0, 1000),
    createdAt: nowIso,
  };
  state.assignmentHistory.unshift(assignmentEntry);
  if (state.assignmentHistory.length > 1000) {
    state.assignmentHistory = state.assignmentHistory.slice(0, 1000);
  }

  appendStatusHistory({
    userId: params.targetUserId,
    userEmail: updated.userEmail,
    fromStatus: prevStatus,
    toStatus: nextStatus,
    planId: plan.id,
    planName: plan.name,
    source: nextSource,
    actorType: 'admin',
    actorEmail: params.actorEmail,
    reason: `${params.actionType}: ${reason}`,
  });

  appendServerAuditLog({
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    actorRole: params.actorRole,
    action: `subscription.${params.actionType}`,
    targetType: 'subscription',
    targetId: updated.id,
    summary: `${params.actionType.toUpperCase()} ${updated.userEmail || params.targetUserId} -> ${plan.name} (${nextStatus}) by ${params.actorEmail}. Reason: ${reason}`,
    metadata: {
      targetUserId: params.targetUserId,
      previousPlanId: prevPlanId,
      newPlanId: plan.id,
      previousStatus: prevStatus,
      newStatus: nextStatus,
      expiryDate: nextExpiryDate,
    },
  });

  persistRuntimeState();
  return { subscription: updated, assignment: assignmentEntry };
}

// --- Real Razorpay Orders, HMAC Verification, Invoices & Webhooks ---

function getRazorpayCredentials(): { keyId: string; keySecret: string } {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim();
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
  if (!keyId || !keySecret) {
    throw new SubscriptionPolicyError(
      'Live Razorpay checkout is not configured on the server (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET missing). Ask a Super Admin to configure payment credentials or assign a plan.',
      503,
      'RAZORPAY_UNCONFIGURED'
    );
  }
  return { keyId, keySecret };
}

function calculateCouponDiscount(
  couponCode: string | undefined,
  planId: string,
  baseAmountInr: number
): { couponId?: string; cleanCode?: string; discountInr: number } {
  const code = (couponCode || '').trim().toUpperCase();
  if (!code) return { discountInr: 0 };

  const state = getRuntimeState();
  const coupon = Object.values(state.coupons).find((c) => c.code.toUpperCase() === code);
  if (!coupon) {
    throw new SubscriptionPolicyError('Coupon code not found.', 400, 'INVALID_COUPON');
  }
  if (!coupon.active) {
    throw new SubscriptionPolicyError('Coupon code is currently inactive.', 400, 'INVALID_COUPON');
  }
  if (coupon.expiresAt && Date.parse(coupon.expiresAt) < Date.now()) {
    throw new SubscriptionPolicyError('Coupon code has expired.', 400, 'INVALID_COUPON');
  }
  if (coupon.redemptionCount >= coupon.maxRedemptions) {
    throw new SubscriptionPolicyError('Coupon redemption limit reached.', 400, 'INVALID_COUPON');
  }
  if (coupon.applicablePlanIds.length > 0 && !coupon.applicablePlanIds.includes(planId)) {
    throw new SubscriptionPolicyError('Coupon is not valid for this plan.', 400, 'INVALID_COUPON');
  }
  if (baseAmountInr < coupon.minPurchaseInr) {
    throw new SubscriptionPolicyError(
      `Minimum purchase of ₹${coupon.minPurchaseInr} required for this coupon.`,
      400,
      'INVALID_COUPON'
    );
  }

  const discountInr =
    coupon.discountType === 'percentage'
      ? Math.round((baseAmountInr * coupon.discountValue) / 100)
      : Math.min(baseAmountInr, coupon.discountValue);

  return {
    couponId: coupon.id,
    cleanCode: coupon.code,
    discountInr: Math.max(0, Math.min(baseAmountInr - 1, discountInr)),
  };
}

export async function createRazorpayOrderForUser(params: {
  uid: string;
  userEmail: string;
  planId: string;
  billingCycle: 'monthly' | 'annual';
  couponCode?: string;
}): Promise<{
  order: PaymentOrderRecord;
  razorpayKeyId: string;
  amountPaise: number;
}> {
  const { keyId, keySecret } = getRazorpayCredentials();

  const accountStatus = getUserOperationalStatus(params.uid);
  if (accountStatus !== 'active') {
    throw new SubscriptionPolicyError('Account is not active.', 403, 'ACCOUNT_RESTRICTED');
  }

  const plan = getServerPlanById(params.planId);
  if (!plan || !plan.active || plan.status === 'disabled' || plan.status === 'archived') {
    throw new SubscriptionPolicyError('Selected subscription plan is not available.', 400, 'INVALID_PLAN');
  }

  const baseAmountInr =
    params.billingCycle === 'annual' ? plan.annualPriceInr * 12 : plan.monthlyPriceInr;
  if (baseAmountInr <= 0 || plan.id === 'plan_free') {
    throw new SubscriptionPolicyError(
      'Paid checkout is only applicable to paid subscription plans.',
      400,
      'FREE_PLAN_NO_CHECKOUT'
    );
  }

  const { cleanCode, discountInr } = calculateCouponDiscount(
    params.couponCode,
    plan.id,
    baseAmountInr
  );
  const finalAmountInr = Math.max(1, baseAmountInr - discountInr);
  const amountPaise = Math.round(finalAmountInr * 100);
  const receipt = `mp_${params.uid.slice(0, 10)}_${Date.now()}`.slice(0, 40);

  const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;
  const rzRes = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: authHeader,
    },
    body: JSON.stringify({
      amount: amountPaise,
      currency: 'INR',
      receipt,
      notes: {
        userId: params.uid,
        userEmail: params.userEmail,
        planId: plan.id,
        planName: plan.name,
        billingCycle: params.billingCycle,
        couponCode: cleanCode || '',
      },
    }),
  });

  const rzBody = (await rzRes.json().catch(() => ({}))) as {
    id?: string;
    error?: { description?: string };
  };

  if (!rzRes.ok || !rzBody.id) {
    logger.warn('Razorpay order creation failed', { status: rzRes.status });
    throw new SubscriptionPolicyError(
      rzBody.error?.description || 'Failed to create Razorpay checkout order.',
      502,
      'RAZORPAY_ORDER_FAILED'
    );
  }

  const nowIso = new Date().toISOString();
  const orderRecord: PaymentOrderRecord = {
    id: rzBody.id,
    orderId: rzBody.id,
    userId: params.uid,
    userEmail: params.userEmail.trim().toLowerCase(),
    planId: plan.id,
    planName: plan.name,
    billingCycle: params.billingCycle,
    baseAmountInr,
    discountInr,
    finalAmountInr,
    currency: 'INR',
    ...(cleanCode ? { couponCode: cleanCode } : {}),
    status: 'created',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const state = getRuntimeState();
  state.paymentOrders[orderRecord.orderId] = orderRecord;

  // Transition non-active free/failed subscriptions cleanly to pending_payment while checkout is awaiting capture
  const currentSub = ensureUserSubscription(params.uid, params.userEmail);
  const hasActivePaid =
    currentSub.status === 'active' &&
    currentSub.planId !== 'plan_free' &&
    (!currentSub.expiryDate || Date.parse(currentSub.expiryDate) > Date.now());
  if (!hasActivePaid && currentSub.status !== 'suspended') {
    const prevStatus = currentSub.status;
    currentSub.status = 'pending_payment';
    currentSub.lastOrderId = orderRecord.orderId;
    currentSub.updatedAt = nowIso;
    appendStatusHistory({
      userId: params.uid,
      userEmail: currentSub.userEmail,
      fromStatus: prevStatus,
      toStatus: 'pending_payment',
      planId: plan.id,
      planName: plan.name,
      source: 'payment',
      actorType: 'user',
      actorEmail: params.userEmail,
      reason: `Initiated Razorpay checkout order ${orderRecord.orderId}.`,
    });
  }

  persistRuntimeState();
  return { order: orderRecord, razorpayKeyId: keyId, amountPaise };
}

function activatePaidOrderForUser(params: {
  order: PaymentOrderRecord;
  paymentId: string;
  paymentMethod: string;
  webhookVerified: boolean;
  actorType: 'payment';
}): {
  subscription: UserSubscriptionRecord;
  payment: PaymentTransactionRecord;
  invoice: InvoiceRecord;
} {
  const state = getRuntimeState();
  const plan = getServerPlanById(params.order.planId) ?? resolvePlanDefaults(DEFAULT_PRICING_PLANS[1]);
  const existingSub = ensureUserSubscription(params.order.userId, params.order.userEmail);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const durationDays =
    params.order.billingCycle === 'annual' ? 365 : plan.planDurationDays || 30;
  const startMs =
    existingSub.status === 'active' &&
    existingSub.planId === plan.id &&
    existingSub.expiryDate &&
    Date.parse(existingSub.expiryDate) > nowMs
      ? Date.parse(existingSub.expiryDate)
      : nowMs;
  const expiryIso = new Date(startMs + durationDays * 24 * 60 * 60 * 1000).toISOString();
  const startIso = existingSub.status === 'active' && existingSub.planId === plan.id ? existingSub.startDate : nowIso;

  const prevStatus = existingSub.status;
  const updatedSub: UserSubscriptionRecord = {
    ...existingSub,
    userId: params.order.userId,
    userEmail: params.order.userEmail,
    planId: plan.id,
    planName: plan.name,
    billingCycle: params.order.billingCycle,
    status: 'active',
    source: 'payment',
    startDate: startIso,
    expiryDate: expiryIso,
    renewalDate: expiryIso,
    autoRenew: true,
    lastPaymentId: params.paymentId,
    lastOrderId: params.order.orderId,
    updatedByEmail: params.order.userEmail,
    updatedAt: nowIso,
  };
  state.userSubscriptions[params.order.userId] = updatedSub;

  if (params.order.couponCode) {
    const coupon = Object.values(state.coupons).find(
      (c) => c.code.toUpperCase() === params.order.couponCode!.toUpperCase()
    );
    if (coupon && params.order.status !== 'paid') {
      coupon.redemptionCount = (coupon.redemptionCount || 0) + 1;
      coupon.updatedAt = nowIso;
      state.couponRedemptions.unshift({
        id: `red_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
        couponId: coupon.id,
        code: coupon.code,
        userId: params.order.userId,
        userEmail: params.order.userEmail,
        planId: plan.id,
        discountAppliedInr: params.order.discountInr,
        transactionId: params.paymentId,
        createdAt: nowIso,
      });
      if (state.couponRedemptions.length > 500) {
        state.couponRedemptions = state.couponRedemptions.slice(0, 500);
      }
    }
  }

  params.order.status = 'paid';
  params.order.razorpayPaymentId = params.paymentId;
  params.order.updatedAt = nowIso;

  const existingInvoice = Object.values(state.invoices).find((i) => i.paymentId === params.paymentId);
  const invoiceNumber =
    existingInvoice?.invoiceNumber ||
    `INV-${new Date(nowMs).getUTCFullYear()}${String(new Date(nowMs).getUTCMonth() + 1).padStart(
      2,
      '0'
    )}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  const invoice: InvoiceRecord = existingInvoice ?? {
    id: `inv_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    invoiceNumber,
    userId: params.order.userId,
    userEmail: params.order.userEmail,
    orderId: params.order.orderId,
    paymentId: params.paymentId,
    planId: plan.id,
    planName: plan.name,
    billingCycle: params.order.billingCycle,
    subtotalInr: params.order.baseAmountInr,
    discountInr: params.order.discountInr,
    totalInr: params.order.finalAmountInr,
    currency: 'INR',
    ...(params.order.couponCode ? { couponCode: params.order.couponCode } : {}),
    paymentMethod: params.paymentMethod || 'razorpay',
    status: 'paid',
    issuedAt: nowIso,
    periodStart: startIso,
    periodEnd: expiryIso,
  };
  state.invoices[invoice.id] = invoice;

  const existingTx = state.paymentTransactions.find((p) => p.transactionId === params.paymentId);
  const payment: PaymentTransactionRecord = existingTx ?? {
    id: `pay_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    userId: params.order.userId,
    userEmail: params.order.userEmail,
    subscriptionId: updatedSub.id,
    planId: plan.id,
    planName: plan.name,
    gateway: 'razorpay',
    transactionId: params.paymentId,
    orderId: params.order.orderId,
    amountInr: params.order.finalAmountInr,
    currency: 'INR',
    paymentMethod: params.paymentMethod || 'razorpay',
    status: 'captured',
    invoiceNumber: invoice.invoiceNumber,
    webhookVerified: params.webhookVerified,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  if (!existingTx) {
    state.paymentTransactions.unshift(payment);
    if (state.paymentTransactions.length > 1000) {
      state.paymentTransactions = state.paymentTransactions.slice(0, 1000);
    }
  } else if (params.webhookVerified && !existingTx.webhookVerified) {
    existingTx.webhookVerified = true;
    existingTx.updatedAt = nowIso;
  }

  appendStatusHistory({
    userId: params.order.userId,
    userEmail: params.order.userEmail,
    fromStatus: prevStatus,
    toStatus: 'active',
    planId: plan.id,
    planName: plan.name,
    source: 'payment',
    actorType: params.actorType,
    actorEmail: params.order.userEmail,
    reason: `Verified Razorpay payment ${params.paymentId} (Order ${params.order.orderId}).`,
  });

  persistRuntimeState();
  return { subscription: updatedSub, payment, invoice };
}

export async function verifyRazorpayCheckoutPayment(params: {
  uid: string;
  userEmail: string;
  orderId: string;
  paymentId: string;
  signature: string;
}): Promise<{
  subscription: UserSubscriptionRecord;
  payment: PaymentTransactionRecord;
  invoice: InvoiceRecord;
}> {
  const { keyId, keySecret } = getRazorpayCredentials();

  const orderId = params.orderId.trim();
  const paymentId = params.paymentId.trim();
  const signature = params.signature.trim();

  if (!orderId || !paymentId || !signature) {
    throw new SubscriptionPolicyError(
      'razorpay_order_id, razorpay_payment_id, and razorpay_signature are required.',
      400,
      'INVALID_VERIFICATION_PAYLOAD'
    );
  }

  const state = getRuntimeState();
  const order = state.paymentOrders[orderId];
  if (!order) {
    throw new SubscriptionPolicyError('Checkout order was not found.', 404, 'ORDER_NOT_FOUND');
  }
  if (order.userId !== params.uid) {
    throw new SubscriptionPolicyError(
      'Order does not belong to the authenticated account.',
      403,
      'ORDER_OWNERSHIP_MISMATCH'
    );
  }

  // Prevent replaying a previously used Razorpay payment ID across different orders
  const replayTx = state.paymentTransactions.find((p) => p.transactionId === paymentId);
  if (replayTx && replayTx.orderId && replayTx.orderId !== orderId) {
    throw new SubscriptionPolicyError(
      'This payment ID has already been redeemed for another order.',
      409,
      'PAYMENT_REPLAY_REJECTED'
    );
  }

  const expectedSig = crypto
    .createHmac('sha256', keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');

  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    throw new SubscriptionPolicyError('Invalid Razorpay payment signature.', 400, 'INVALID_SIGNATURE');
  }

  // Idempotent return if already verified and paid
  if (order.status === 'paid' && order.razorpayPaymentId === paymentId) {
    const existingSub = ensureUserSubscription(params.uid, params.userEmail);
    const existingInv = Object.values(state.invoices).find((i) => i.paymentId === paymentId)!;
    const existingTx = state.paymentTransactions.find((p) => p.transactionId === paymentId)!;
    if (existingInv && existingTx) {
      return { subscription: existingSub, payment: existingTx, invoice: existingInv };
    }
  }

  // Verify payment details directly with Razorpay REST API (amount, currency, order_id, status)
  const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;
  const rzRes = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
    method: 'GET',
    headers: { Authorization: authHeader },
  });

  if (!rzRes.ok) {
    throw new SubscriptionPolicyError(
      'Unable to verify payment status with Razorpay gateway.',
      502,
      'RAZORPAY_VERIFY_FAILED'
    );
  }

  const rzPayment = (await rzRes.json().catch(() => ({}))) as {
    id?: string;
    order_id?: string;
    amount?: number;
    currency?: string;
    status?: string;
    method?: string;
  };

  if (
    rzPayment.id !== paymentId ||
    rzPayment.order_id !== orderId ||
    rzPayment.currency !== 'INR' ||
    rzPayment.amount !== Math.round(order.finalAmountInr * 100) ||
    (rzPayment.status !== 'captured' && rzPayment.status !== 'authorized')
  ) {
    throw new SubscriptionPolicyError(
      'Razorpay payment details did not match expected order amount, currency, or captured status.',
      400,
      'PAYMENT_MISMATCH'
    );
  }

  return activatePaidOrderForUser({
    order,
    paymentId,
    paymentMethod: rzPayment.method || 'razorpay',
    webhookVerified: false,
    actorType: 'payment',
  });
}

export function processVerifiedRazorpayWebhookEvent(payload: Record<string, unknown>): {
  handled: boolean;
  action: string;
} {
  const eventType = typeof payload.event === 'string' ? payload.event : '';
  const paymentEntity = (
    (payload.payload as Record<string, unknown> | undefined)?.payment as
      | Record<string, unknown>
      | undefined
  )?.entity as Record<string, unknown> | undefined;

  if (!paymentEntity) {
    return { handled: false, action: 'no_payment_entity' };
  }

  const state = getRuntimeState();
  const orderId = typeof paymentEntity.order_id === 'string' ? paymentEntity.order_id : '';
  const paymentId = typeof paymentEntity.id === 'string' ? paymentEntity.id : '';
  const amountPaise = typeof paymentEntity.amount === 'number' ? paymentEntity.amount : 0;
  const method = typeof paymentEntity.method === 'string' ? paymentEntity.method : 'razorpay';
  const notes =
    paymentEntity.notes && typeof paymentEntity.notes === 'object'
      ? (paymentEntity.notes as Record<string, unknown>)
      : {};

  let order = orderId ? state.paymentOrders[orderId] : undefined;
  if (!order && typeof notes.userId === 'string' && typeof notes.planId === 'string') {
    const plan = getServerPlanById(String(notes.planId));
    if (plan) {
      const billingCycle = notes.billingCycle === 'annual' ? 'annual' : 'monthly';
      const nowIso = new Date().toISOString();
      const amountInr = Math.max(0, Math.round(amountPaise / 100));
      order = {
        id: orderId || `ord_wh_${Date.now()}`,
        orderId: orderId || `ord_wh_${Date.now()}`,
        userId: String(notes.userId),
        userEmail: typeof notes.userEmail === 'string' ? notes.userEmail.toLowerCase() : '',
        planId: plan.id,
        planName: plan.name,
        billingCycle,
        baseAmountInr: amountInr,
        discountInr: 0,
        finalAmountInr: amountInr,
        currency: 'INR',
        status: 'created',
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      state.paymentOrders[order.orderId] = order;
    }
  }

  if (!order) {
    return { handled: false, action: 'order_not_matched' };
  }

  if (eventType === 'payment.captured') {
    if (amountPaise > 0 && amountPaise !== Math.round(order.finalAmountInr * 100)) {
      logger.warn('Razorpay webhook payment amount mismatch', {
        orderId: order.orderId,
        expectedPaise: order.finalAmountInr * 100,
        receivedPaise: amountPaise,
      });
      return { handled: false, action: 'amount_mismatch' };
    }
    activatePaidOrderForUser({
      order,
      paymentId: paymentId || `pay_wh_${Date.now()}`,
      paymentMethod: method,
      webhookVerified: true,
      actorType: 'payment',
    });
    return { handled: true, action: 'subscription_activated' };
  }

  if (eventType === 'payment.failed') {
    const nowIso = new Date().toISOString();
    const failReason =
      typeof paymentEntity.error_description === 'string'
        ? paymentEntity.error_description
        : 'Payment declined or cancelled by customer.';

    order.status = 'failed';
    order.failureReason = failReason;
    order.updatedAt = nowIso;

    const existingSub = ensureUserSubscription(order.userId, order.userEmail);
    const hasActivePaid =
      existingSub.status === 'active' &&
      existingSub.planId !== 'plan_free' &&
      (!existingSub.expiryDate || Date.parse(existingSub.expiryDate) > Date.now());

    if (!hasActivePaid && existingSub.status !== 'suspended') {
      const prevStatus = existingSub.status;
      existingSub.status = 'payment_failed';
      existingSub.updatedAt = nowIso;
      appendStatusHistory({
        userId: order.userId,
        userEmail: existingSub.userEmail,
        fromStatus: prevStatus,
        toStatus: 'payment_failed',
        planId: existingSub.planId,
        planName: existingSub.planName,
        source: existingSub.source ?? 'payment',
        actorType: 'payment',
        reason: `Payment failed (${failReason}).`,
      });
    }

    state.paymentTransactions.unshift({
      id: `pay_fail_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      userId: order.userId,
      userEmail: order.userEmail,
      subscriptionId: existingSub.id,
      planId: order.planId,
      planName: order.planName,
      gateway: 'razorpay',
      transactionId: paymentId || `fail_${order.orderId}`,
      orderId: order.orderId,
      amountInr: order.finalAmountInr,
      currency: 'INR',
      paymentMethod: method,
      status: 'failed',
      failureReason: failReason.slice(0, 500),
      webhookVerified: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    persistRuntimeState();
    return { handled: true, action: 'payment_failed_recorded' };
  }

  return { handled: false, action: `ignored_${eventType}` };
}

export function manageCustomerSubscriptionSelfAction(params: {
  uid: string;
  userEmail: string;
  action: 'cancel' | 'toggle_auto_renew' | 'revert_to_free';
  autoRenew?: boolean;
}): UserSubscriptionRecord {
  const sub = ensureUserSubscription(params.uid, params.userEmail);
  const nowIso = new Date().toISOString();

  if (params.action === 'cancel') {
    if (sub.planId === 'plan_free' && sub.status === 'free') {
      throw new SubscriptionPolicyError('Free plan does not require cancellation.', 400, 'FREE_PLAN');
    }
    const prevStatus = sub.status;
    sub.status = 'cancelled';
    sub.autoRenew = false;
    sub.updatedAt = nowIso;
    appendStatusHistory({
      userId: params.uid,
      userEmail: sub.userEmail,
      fromStatus: prevStatus,
      toStatus: 'cancelled',
      planId: sub.planId,
      planName: sub.planName,
      source: sub.source ?? 'free_default',
      actorType: 'user',
      actorEmail: params.userEmail,
      reason: 'Customer cancelled subscription from dashboard.',
    });
    persistRuntimeState();
    return sub;
  }

  if (params.action === 'toggle_auto_renew') {
    if (sub.status !== 'active' || sub.planId === 'plan_free') {
      throw new SubscriptionPolicyError(
        'Auto-renewal settings apply only to active paid subscriptions.',
        400,
        'NO_ACTIVE_PAID_SUB'
      );
    }
    sub.autoRenew = Boolean(params.autoRenew);
    sub.updatedAt = nowIso;
    persistRuntimeState();
    return sub;
  }

  if (params.action === 'revert_to_free') {
    if (sub.status === 'suspended') {
      throw new SubscriptionPolicyError(
        'Suspended subscriptions can only be restored by an administrator.',
        403,
        'SUBSCRIPTION_SUSPENDED'
      );
    }
    const freePlan = getServerPlanById('plan_free') ?? resolvePlanDefaults(DEFAULT_PRICING_PLANS[0]);
    const prevStatus = sub.status;
    sub.planId = freePlan.id;
    sub.planName = freePlan.name;
    sub.billingCycle = 'manual';
    sub.status = 'free';
    sub.source = 'free_default';
    sub.expiryDate = '';
    sub.renewalDate = '';
    sub.autoRenew = false;
    sub.updatedAt = nowIso;
    appendStatusHistory({
      userId: params.uid,
      userEmail: sub.userEmail,
      fromStatus: prevStatus,
      toStatus: 'free',
      planId: freePlan.id,
      planName: freePlan.name,
      source: 'free_default',
      actorType: 'user',
      actorEmail: params.userEmail,
      reason: 'Reverted account to Free plan.',
    });
    persistRuntimeState();
    return sub;
  }

  throw new SubscriptionPolicyError('Unsupported subscription action.', 400, 'INVALID_ACTION');
}

export function recordAdminPaymentRefundOnServer(params: {
  txId: string;
  refundAmountInr: number;
  refundReason: string;
  actorUid: string;
  actorEmail: string;
  actorRole: 'super_admin';
}): { payment: PaymentTransactionRecord; invoice?: InvoiceRecord } {
  const state = getRuntimeState();
  const tx = state.paymentTransactions.find(
    (item) => item.id === params.txId || item.transactionId === params.txId
  );
  if (!tx) {
    throw new SubscriptionPolicyError('Payment transaction not found.', 404, 'PAYMENT_NOT_FOUND');
  }
  if (tx.status !== 'captured' && tx.status !== 'partially_refunded') {
    throw new SubscriptionPolicyError(
      `Cannot record refund for transaction in status "${tx.status}".`,
      400,
      'INVALID_PAYMENT_STATUS'
    );
  }
  if (
    !Number.isFinite(params.refundAmountInr) ||
    params.refundAmountInr <= 0 ||
    params.refundAmountInr > tx.amountInr
  ) {
    throw new SubscriptionPolicyError(
      `Refund amount must be between ₹1 and ₹${tx.amountInr}.`,
      400,
      'INVALID_REFUND_AMOUNT'
    );
  }
  const cleanReason = params.refundReason.trim().slice(0, 500);
  if (!cleanReason) {
    throw new SubscriptionPolicyError('A refund reason is required.', 400, 'REFUND_REASON_REQUIRED');
  }

  const nowIso = new Date().toISOString();
  const nextStatus = params.refundAmountInr >= tx.amountInr ? 'refunded' : 'partially_refunded';
  tx.status = nextStatus;
  tx.refundAmountInr = params.refundAmountInr;
  tx.refundReason = cleanReason;
  tx.updatedAt = nowIso;

  let matchedInvoice: InvoiceRecord | undefined;
  for (const inv of Object.values(state.invoices)) {
    if (inv.paymentId === tx.transactionId || (tx.orderId && inv.orderId === tx.orderId)) {
      inv.status = nextStatus;
      matchedInvoice = inv;
    }
  }

  appendServerAuditLog({
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    actorRole: params.actorRole,
    action: 'payment.refund_recorded',
    targetType: 'paymentTransaction',
    targetId: tx.id,
    summary: `Recorded ${nextStatus} of ₹${params.refundAmountInr} on ${tx.transactionId}. Reason: ${cleanReason}`,
    metadata: {
      transactionId: tx.transactionId,
      refundAmountInr: params.refundAmountInr,
      status: nextStatus,
    },
  });

  persistRuntimeState();
  return { payment: tx, invoice: matchedInvoice };
}

