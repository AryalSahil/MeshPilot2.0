import type {
  AccountStatus,
  PremiumBadgeInfo,
  PricingPlan,
  ReportFormat,
  ScanToolId,
  SubscriptionSource,
  SubscriptionStatus,
  UserSubscriptionRecord,
} from './types.ts';

export const ALL_SCAN_TOOLS: ScanToolId[] = [
  'dns',
  'status',
  'redirect',
  'brokenlink',
  'openport',
  'tls',
  'ping',
  'loadtime',
];

export const TOOL_ID_TO_NAME: Record<ScanToolId, string> = {
  dns: 'DNS Records',
  status: 'Site Status',
  redirect: 'Redirect Check',
  brokenlink: 'Broken Link Check',
  openport: 'Open Port Scanner',
  tls: 'TLS Scan',
  ping: 'Ping',
  loadtime: 'Load Time',
};

export const NAME_TO_TOOL_ID: Record<string, ScanToolId> = {
  'DNS Records': 'dns',
  dns: 'dns',
  'Site Status': 'status',
  status: 'status',
  'Redirect Check': 'redirect',
  redirect: 'redirect',
  'Broken Link Check': 'brokenlink',
  brokenlink: 'brokenlink',
  'Open Port Scanner': 'openport',
  openport: 'openport',
  'TLS Scan': 'tls',
  tls: 'tls',
  Ping: 'ping',
  ping: 'ping',
  'Load Time': 'loadtime',
  loadtime: 'loadtime',
};

export const DEFAULT_PRICING_PLANS: PricingPlan[] = [
  {
    id: 'plan_free',
    name: 'Free',
    audience: 'For individual developers & testing',
    description: 'Essential DNS, uptime, TLS, redirect, and ping checks with strict monthly limits.',
    monthlyPriceInr: 0,
    annualPriceInr: 0,
    planDurationDays: 30,
    toolsIncluded: ['DNS Records', 'Site Status', 'Redirect Check', 'TLS Scan', 'Ping'],
    monthlyScanLimit: 25,
    perToolScanLimits: {
      dns: 10,
      status: 10,
      redirect: 5,
      brokenlink: 0,
      openport: 0,
      tls: 10,
      ping: 10,
      loadtime: 0,
    },
    monitoredWebsitesLimit: 0,
    scanHistoryDays: 7,
    reportGenerationLimit: 0,
    allowedReportFormats: [],
    reportRetentionDays: 0,
    teamMembersLimit: 1,
    advancedAnalysisEnabled: false,
    historicalComparisonEnabled: false,
    reportsCenterEnabled: false,
    monitoringEnabled: false,
    apiAccessEnabled: false,
    apiRequestLimit: 0,
    badgeLabel: null,
    reportAvailability: 'On-screen diagnostic views',
    supportLevel: 'Documentation & Community',
    highlighted: false,
    sortOrder: 1,
    active: true,
    status: 'active',
  },
  {
    id: 'plan_starter',
    name: 'Starter',
    audience: 'For solo website owners & makers',
    description: 'Expanded diagnostics including Broken Link & Load Time with CSV/JSON exports.',
    monthlyPriceInr: 299,
    annualPriceInr: 249,
    planDurationDays: 30,
    toolsIncluded: [
      'DNS Records',
      'Site Status',
      'Redirect Check',
      'Broken Link Check',
      'TLS Scan',
      'Ping',
      'Load Time',
    ],
    monthlyScanLimit: 300,
    perToolScanLimits: {
      dns: 100,
      status: 100,
      redirect: 80,
      brokenlink: 50,
      openport: 0,
      tls: 100,
      ping: 100,
      loadtime: 60,
    },
    monitoredWebsitesLimit: 5,
    scanHistoryDays: 30,
    reportGenerationLimit: 40,
    allowedReportFormats: ['pdf', 'csv', 'json'],
    reportRetentionDays: 30,
    teamMembersLimit: 1,
    advancedAnalysisEnabled: false,
    historicalComparisonEnabled: true,
    reportsCenterEnabled: true,
    monitoringEnabled: true,
    apiAccessEnabled: false,
    apiRequestLimit: 0,
    badgeLabel: 'Starter Member',
    reportAvailability: 'PDF, CSV, JSON exports & history comparison',
    supportLevel: 'Email support (48h response)',
    highlighted: false,
    sortOrder: 2,
    active: true,
    status: 'active',
  },
  {
    id: 'plan_pro',
    name: 'Pro',
    audience: 'For IT professionals & growing teams',
    description: 'Full access to all 8 security tools, AI security analysis, and priority exports.',
    monthlyPriceInr: 699,
    annualPriceInr: 579,
    planDurationDays: 30,
    toolsIncluded: [
      'DNS Records',
      'Site Status',
      'Redirect Check',
      'Broken Link Check',
      'Open Port Scanner',
      'TLS Scan',
      'Ping',
      'Load Time',
    ],
    monthlyScanLimit: 1200,
    perToolScanLimits: {
      dns: 400,
      status: 400,
      redirect: 300,
      brokenlink: 200,
      openport: 150,
      tls: 400,
      ping: 400,
      loadtime: 300,
    },
    monitoredWebsitesLimit: 20,
    scanHistoryDays: 90,
    reportGenerationLimit: 250,
    allowedReportFormats: ['pdf', 'csv', 'json'],
    reportRetentionDays: 90,
    teamMembersLimit: 3,
    advancedAnalysisEnabled: true,
    historicalComparisonEnabled: true,
    reportsCenterEnabled: true,
    monitoringEnabled: true,
    apiAccessEnabled: true,
    apiRequestLimit: 1000,
    badgeLabel: 'Pro Member',
    reportAvailability: 'Full PDF/CSV/JSON suite, comparison & AI posture notes',
    supportLevel: 'Priority email support (24h)',
    highlighted: true,
    sortOrder: 3,
    active: true,
    status: 'active',
  },
  {
    id: 'plan_business',
    name: 'Business',
    audience: 'For high-uptime commercial operations',
    description: 'High-volume security telemetry, executive PDF briefs, and multi-target monitoring.',
    monthlyPriceInr: 1499,
    annualPriceInr: 1249,
    planDurationDays: 30,
    toolsIncluded: [
      'DNS Records',
      'Site Status',
      'Redirect Check',
      'Broken Link Check',
      'Open Port Scanner',
      'TLS Scan',
      'Ping',
      'Load Time',
    ],
    monthlyScanLimit: 4000,
    perToolScanLimits: {
      dns: 1500,
      status: 1500,
      redirect: 1200,
      brokenlink: 800,
      openport: 600,
      tls: 1500,
      ping: 1500,
      loadtime: 1200,
    },
    monitoredWebsitesLimit: 60,
    scanHistoryDays: 180,
    reportGenerationLimit: 1000,
    allowedReportFormats: ['pdf', 'csv', 'json'],
    reportRetentionDays: 180,
    teamMembersLimit: 10,
    advancedAnalysisEnabled: true,
    historicalComparisonEnabled: true,
    reportsCenterEnabled: true,
    monitoringEnabled: true,
    apiAccessEnabled: true,
    apiRequestLimit: 5000,
    badgeLabel: 'Business Member',
    reportAvailability: 'Full audit trail, executive reports & AI analysis',
    supportLevel: 'Priority engineering support',
    highlighted: false,
    sortOrder: 4,
    active: true,
    status: 'active',
  },
  {
    id: 'plan_agency',
    name: 'Agency',
    audience: 'For digital agencies & MSPs',
    description: 'Enterprise-scale scanning, multi-client monitoring, full archive, and dedicated channel.',
    monthlyPriceInr: 2999,
    annualPriceInr: 2499,
    planDurationDays: 30,
    toolsIncluded: [
      'DNS Records',
      'Site Status',
      'Redirect Check',
      'Broken Link Check',
      'Open Port Scanner',
      'TLS Scan',
      'Ping',
      'Load Time',
    ],
    monthlyScanLimit: 12000,
    perToolScanLimits: {
      dns: 5000,
      status: 5000,
      redirect: 4000,
      brokenlink: 3000,
      openport: 2500,
      tls: 5000,
      ping: 5000,
      loadtime: 4000,
    },
    monitoredWebsitesLimit: 200,
    scanHistoryDays: 365,
    reportGenerationLimit: 5000,
    allowedReportFormats: ['pdf', 'csv', 'json'],
    reportRetentionDays: 365,
    teamMembersLimit: 25,
    advancedAnalysisEnabled: true,
    historicalComparisonEnabled: true,
    reportsCenterEnabled: true,
    monitoringEnabled: true,
    apiAccessEnabled: true,
    apiRequestLimit: 25000,
    badgeLabel: 'Agency Member',
    reportAvailability: 'Multi-target audit archive, executive reports & AI analysis',
    supportLevel: 'Dedicated support channel',
    highlighted: false,
    sortOrder: 5,
    active: true,
    status: 'active',
  },
];

export function normalizeSubscriptionStatus(
  raw: string | undefined | null,
  planId?: string | null
): SubscriptionStatus {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'free') return 'free';
  if (val === 'active') return 'active';
  if (val === 'pending_payment' || val === 'pending') return 'pending_payment';
  if (val === 'expired') return 'expired';
  if (val === 'cancelled' || val === 'canceled') return 'cancelled';
  if (val === 'suspended') return 'suspended';
  if (val === 'payment_failed' || val === 'failed') return 'payment_failed';
  if (val === 'trial') return planId && planId !== 'plan_free' ? 'active' : 'free';
  return planId && planId !== 'plan_free' ? 'active' : 'free';
}

export function normalizeSubscriptionSource(
  raw: string | undefined | null,
  planId?: string | null
): SubscriptionSource {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'admin_assigned' || val === 'manual') return 'admin_assigned';
  if (val === 'payment' || val === 'razorpay') return 'payment';
  if (val === 'free_default') return 'free_default';
  return planId && planId !== 'plan_free' ? 'admin_assigned' : 'free_default';
}

export function formatSubscriptionStatusLabel(status: SubscriptionStatus): string {
  switch (status) {
    case 'free':
      return 'Free';
    case 'active':
      return 'Active';
    case 'pending_payment':
      return 'Pending Payment';
    case 'expired':
      return 'Expired';
    case 'cancelled':
      return 'Cancelled';
    case 'suspended':
      return 'Suspended';
    case 'payment_failed':
      return 'Payment Failed';
  }
}

export function formatSubscriptionSourceLabel(source: SubscriptionSource): string {
  switch (source) {
    case 'payment':
      return 'Razorpay Paid';
    case 'admin_assigned':
      return 'Admin Assigned';
    case 'free_default':
    default:
      return 'Free Default';
  }
}

export function resolvePlanDefaults(plan: Partial<PricingPlan> & { id: string }): PricingPlan {
  const base =
    DEFAULT_PRICING_PLANS.find((p) => p.id === plan.id) ??
    DEFAULT_PRICING_PLANS[0];

  const isFree = plan.id === 'plan_free' || (plan.monthlyPriceInr ?? base.monthlyPriceInr) === 0;
  const normalizedFormats: ReportFormat[] = Array.isArray(plan.allowedReportFormats)
    ? plan.allowedReportFormats.filter(
        (f): f is ReportFormat => f === 'pdf' || f === 'csv' || f === 'json'
      )
    : (base.allowedReportFormats ?? []);

  return {
    ...base,
    ...plan,
    planDurationDays:
      typeof plan.planDurationDays === 'number' && plan.planDurationDays > 0
        ? Math.round(plan.planDurationDays)
        : base.planDurationDays,
    perToolScanLimits: {
      ...base.perToolScanLimits,
      ...(plan.perToolScanLimits ?? {}),
    },
    reportGenerationLimit:
      typeof plan.reportGenerationLimit === 'number'
        ? Math.max(0, Math.round(plan.reportGenerationLimit))
        : base.reportGenerationLimit,
    allowedReportFormats: normalizedFormats,
    reportRetentionDays:
      typeof plan.reportRetentionDays === 'number'
        ? Math.max(0, Math.round(plan.reportRetentionDays))
        : base.reportRetentionDays,
    teamMembersLimit:
      typeof plan.teamMembersLimit === 'number'
        ? Math.max(1, Math.round(plan.teamMembersLimit))
        : base.teamMembersLimit,
    advancedAnalysisEnabled:
      typeof plan.advancedAnalysisEnabled === 'boolean'
        ? plan.advancedAnalysisEnabled
        : base.advancedAnalysisEnabled,
    historicalComparisonEnabled:
      typeof plan.historicalComparisonEnabled === 'boolean'
        ? plan.historicalComparisonEnabled
        : base.historicalComparisonEnabled,
    reportsCenterEnabled:
      typeof plan.reportsCenterEnabled === 'boolean'
        ? plan.reportsCenterEnabled
        : base.reportsCenterEnabled,
    monitoringEnabled:
      typeof plan.monitoringEnabled === 'boolean'
        ? plan.monitoringEnabled
        : base.monitoringEnabled,
    apiAccessEnabled:
      typeof plan.apiAccessEnabled === 'boolean'
        ? plan.apiAccessEnabled
        : base.apiAccessEnabled,
    apiRequestLimit:
      typeof plan.apiRequestLimit === 'number'
        ? Math.max(0, Math.round(plan.apiRequestLimit))
        : base.apiRequestLimit,
    badgeLabel:
      plan.badgeLabel !== undefined
        ? plan.badgeLabel
        : isFree
        ? null
        : base.badgeLabel ?? `${plan.name || base.name} Member`,
  };
}

export function getAllowedToolIdsForPlan(plan: PricingPlan): ScanToolId[] {
  const included = Array.isArray(plan.toolsIncluded) ? plan.toolsIncluded : [];
  const allowed = new Set<ScanToolId>();
  for (const item of included) {
    const id = NAME_TO_TOOL_ID[item] ?? NAME_TO_TOOL_ID[item.trim()];
    if (id) {
      allowed.add(id);
    }
  }
  return Array.from(allowed);
}

export function resolvePlanTierFromIdOrName(
  planId: string,
  planName: string
): PremiumBadgeInfo['tier'] {
  const lower = `${planId} ${planName}`.toLowerCase();
  if (lower.includes('agency')) return 'agency';
  if (lower.includes('business')) return 'business';
  if (lower.includes('pro')) return 'pro';
  return 'starter';
}

export function getPremiumBadgeInfo(params: {
  subscription: Pick<UserSubscriptionRecord, 'planId' | 'planName' | 'status' | 'expiryDate' | 'renewalDate'> | null | undefined;
  plan?: PricingPlan | null;
  accountStatus?: AccountStatus;
  nowMs?: number;
}): PremiumBadgeInfo | null {
  const { subscription, plan, accountStatus = 'active', nowMs = Date.now() } = params;
  if (accountStatus !== 'active') return null;
  if (!subscription) return null;

  const status = normalizeSubscriptionStatus(subscription.status, subscription.planId);
  if (status !== 'active') return null;

  const expiryRaw = subscription.expiryDate || subscription.renewalDate;
  if (expiryRaw) {
    const expMs = Date.parse(expiryRaw);
    if (!Number.isFinite(expMs) || expMs <= nowMs) {
      return null;
    }
  }

  const resolvedPlan = plan
    ? resolvePlanDefaults(plan)
    : resolvePlanDefaults({ id: subscription.planId || 'plan_free' });

  const isPaidPlan =
    subscription.planId !== 'plan_free' &&
    (resolvedPlan.monthlyPriceInr > 0 || resolvedPlan.annualPriceInr > 0 || Boolean(resolvedPlan.badgeLabel));

  if (!isPaidPlan) return null;

  const label = resolvedPlan.badgeLabel || `${resolvedPlan.name} Member`;
  return {
    label,
    tier: resolvePlanTierFromIdOrName(resolvedPlan.id, resolvedPlan.name),
    planId: resolvedPlan.id,
    planName: resolvedPlan.name,
    verified: true,
  };
}
