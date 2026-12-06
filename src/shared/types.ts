export type ScanToolId =
  | 'dns'
  | 'status'
  | 'redirect'
  | 'brokenlink'
  | 'openport'
  | 'tls'
  | 'ping'
  | 'loadtime';

export type ScanStatus = 'success' | 'failed';

export interface ScanAdvancedOptions {
  dkimSelector?: string;
  checkPtr?: boolean;
  checkPropagation?: boolean;
  checkBothProtocols?: boolean;
  inspectHeaders?: boolean;
  compareVariants?: boolean;
  maxHops?: number;
  crawlDepth?: number;
  customPorts?: string;
  inspectChain?: boolean;
  attempts?: number;
}

export interface DnsRecordEntry {
  type: 'A' | 'AAAA' | 'CNAME' | 'MX' | 'TXT' | 'NS' | 'SOA' | 'PTR' | string;
  hostname: string;
  value: string;
  ttl?: number | null;
  priority?: number | null;
}

export interface DnsPropagationCheck {
  resolver: string;
  resolverIp: string;
  records: string[];
  latencyMs: number;
  status: 'ok' | 'error';
  error?: string;
}

export interface DnsEmailAuthSummary {
  spfPresent: boolean;
  spfRecord?: string;
  dmarcPresent: boolean;
  dmarcRecord?: string;
  dmarcPolicy?: string;
  dkimChecked: boolean;
  dkimSelector?: string;
  dkimPresent?: boolean;
  dkimRecord?: string;
  mxCount: number;
}

export interface DnsNormalizedResult {
  kind: 'dns';
  domain: string;
  totalRecords: number;
  countsByType: Record<string, number>;
  records: DnsRecordEntry[];
  nameservers?: string[];
  ttlSummary?: {
    minTtl: number | null;
    maxTtl: number | null;
    avgTtl: number | null;
  };
  emailSecurity?: DnsEmailAuthSummary;
  propagationChecks?: DnsPropagationCheck[];
  duplicateRecordsCount?: number;
}

export interface SiteProtocolCheck {
  protocol: 'http' | 'https';
  url: string;
  available: boolean;
  httpStatus: number | null;
  responseTimeMs: number | null;
  redirectedTo?: string;
  error?: string;
}

export interface SiteStatusNormalizedResult {
  kind: 'status';
  url: string;
  finalUrl: string;
  available: boolean;
  httpStatus: number | null;
  reason: string;
  responseTimeMs: number | null;
  checkedAt: string;
  errorDetails?: string;
  redirectDetected?: boolean;
  contentType?: string | null;
  serverHeader?: string | null;
  sslAvailable?: boolean | null;
  responseHeaders?: Record<string, string>;
  protocolChecks?: SiteProtocolCheck[];
}

export interface RedirectHop {
  step: number;
  url: string;
  statusCode: number | null;
  location?: string;
  durationMs?: number | null;
}

export interface RedirectVariantComparison {
  label: string;
  startUrl: string;
  finalUrl: string;
  hopCount: number;
  finalStatus: number | null;
  hasLoop: boolean;
  error?: string;
}

export interface RedirectNormalizedResult {
  kind: 'redirect';
  originalUrl: string;
  finalUrl: string;
  redirectCount: number;
  hasLoop: boolean;
  errorDetails?: string;
  chain: RedirectHop[];
  totalDurationMs?: number | null;
  httpToHttpsEnforced?: boolean;
  wwwConsistency?: string;
  permanentCount?: number;
  temporaryCount?: number;
  variantComparisons?: RedirectVariantComparison[];
}

export interface BrokenLinkEntry {
  url: string;
  statusCode: number | null;
  statusText: string;
  broken: boolean;
  sourcePage: string;
  linkType?: string;
  anchorText?: string;
  scope?: 'internal' | 'external';
  redirected?: boolean;
  timedOut?: boolean;
  errorCategory?: '404' | '403' | '5xx' | 'timeout' | 'redirect' | 'unreachable' | 'ok';
}

export interface BrokenLinkNormalizedResult {
  kind: 'brokenlink';
  targetUrl: string;
  totalLinks: number;
  workingLinks: number;
  brokenLinks: number;
  redirectedLinks?: number;
  inaccessibleLinks?: number;
  internalLinksCount?: number;
  externalLinksCount?: number;
  errorDistribution?: Record<string, number>;
  crawlDepthNote?: string;
  links: BrokenLinkEntry[];
}

export interface OpenPortEntry {
  port: number;
  protocol: string;
  service: string;
  state: 'open' | 'closed' | 'filtered' | string;
  category?: 'Web' | 'Remote Admin' | 'Database' | 'Mail' | 'Network / Other';
  exposureLevel?: 'Standard Public' | 'Sensitive Administrative' | 'Elevated Caution' | 'Informational';
}

export interface OpenPortNormalizedResult {
  kind: 'openport';
  target: string;
  resolvedIp?: string;
  scannedPortsCount: number | null;
  openPorts: OpenPortEntry[];
  customPortsChecked?: OpenPortEntry[];
  scanStatus: string;
  scanDurationMs?: number | null;
  hostReachable?: boolean;
}

export interface TlsFinding {
  severity: 'critical' | 'warning' | 'info';
  title: string;
  detail: string;
}

export interface TlsCertificateChainEntry {
  subject: string;
  issuer: string;
  validFrom?: string | null;
  validTo?: string | null;
}

export interface TlsNormalizedResult {
  kind: 'tls';
  target: string;
  valid: boolean | null;
  issuer: string | null;
  subject: string | null;
  validFrom: string | null;
  validTo: string | null;
  daysRemaining: number | null;
  hostnameMatch?: boolean | null;
  sanNames?: string[];
  negotiatedCipher?: string | null;
  tlsVersions: string[];
  certificateChain?: TlsCertificateChainEntry[];
  findings: TlsFinding[];
  warnings: string[];
}

export interface PingNormalizedResult {
  kind: 'ping';
  target: string;
  resolvedIp?: string;
  reachable: boolean;
  responseTimeMs: number | null;
  minLatencyMs: number | null;
  avgLatencyMs: number | null;
  maxLatencyMs: number | null;
  jitterMs?: number | null;
  packetLossPercent: number | null;
  successfulResponses: number | null;
  failedResponses: number | null;
  packetsSent: number | null;
  latencyClassification?: 'Low' | 'Moderate' | 'Elevated' | 'High' | 'Unavailable';
  stabilityClassification?: 'Stable' | 'Variable' | 'Degraded' | 'Unreachable';
}

export interface LoadTimeNormalizedResult {
  kind: 'loadtime';
  url: string;
  totalLoadTimeMs: number | null;
  dnsLookupTimeMs: number | null;
  connectionTimeMs: number | null;
  tlsHandshakeTimeMs: number | null;
  serverResponseTimeMs: number | null;
  downloadTimeMs: number | null;
  pageSizeBytes?: number | null;
  resourceCount?: number | null;
  httpStatus: number | null;
  performanceSummary: string;
  bottleneckStage?: string | null;
}

export type NormalizedScanResult =
  | DnsNormalizedResult
  | SiteStatusNormalizedResult
  | RedirectNormalizedResult
  | BrokenLinkNormalizedResult
  | OpenPortNormalizedResult
  | TlsNormalizedResult
  | PingNormalizedResult
  | LoadTimeNormalizedResult;

export interface ScanExecutionResponse {
  ok: boolean;
  tool: ScanToolId;
  target: string;
  timestamp: string;
  durationMs: number;
  creditsUsed: number;
  creditsRemaining: number | null;
  httpStatus: number | null;
  apiStatus: string;
  findingsCount: number;
  summary: string;
  normalized: NormalizedScanResult;
  raw: Record<string, unknown>;
}

export interface ScanRecord {
  id: string;
  userId: string;
  tool: ScanToolId;
  target: string;
  status: ScanStatus;
  durationMs: number;
  creditsUsed: number;
  httpStatus?: number;
  findingsCount: number;
  summary: string;
  errorMessage?: string;
  results: {
    normalized?: NormalizedScanResult;
    raw?: Record<string, unknown>;
  };
  aiAnalysis?: string;
  createdAt: unknown;
}

export interface AuthorizedTarget {
  id: string;
  userId: string;
  target: string;
  label: string;
  attestation: boolean;
  createdAt: unknown;
}

export interface ApiUsageSummary {
  userId: string;
  totalScans: number;
  totalCreditsUsed: number;
  lastCreditsRemaining?: number;
  lastTool: string;
  updatedAt: unknown;
}

export interface SystemSettingsStatus {
  backendHealthy: boolean;
  geekflareConfigured: boolean;
  geekflareMaskedKey: string | null;
  geekflareEndpointReachable: boolean | null;
  geekflareReachabilityMessage: string | null;
  geminiConfigured: boolean;
  rateLimits: {
    standardPerMinute: number;
    portScanPerMinute: number;
    requestTimeoutMs: number;
  };
  securityControls: {
    ssrfProtection: boolean;
    privateIpBlocking: boolean;
    firebaseTokenVerification: boolean;
    portScanAuthorizationGate: boolean;
  };
  serverTimestamp: string;
}

export interface PricingPlan {
  id: string;
  name: string;
  audience: string;
  description?: string;
  monthlyPriceInr: number;
  annualPriceInr: number;
  planDurationDays?: number;
  toolsIncluded: string[];
  monthlyScanLimit: number;
  perToolScanLimits?: Partial<Record<ScanToolId, number>>;
  monitoredWebsitesLimit: number;
  scanHistoryDays: number;
  reportGenerationLimit?: number;
  allowedReportFormats?: ReportFormat[];
  reportRetentionDays?: number;
  teamMembersLimit?: number;
  advancedAnalysisEnabled?: boolean;
  historicalComparisonEnabled?: boolean;
  reportsCenterEnabled?: boolean;
  monitoringEnabled?: boolean;
  apiAccessEnabled?: boolean;
  apiRequestLimit?: number;
  badgeLabel?: string | null;
  reportAvailability: string;
  supportLevel: string;
  highlighted: boolean;
  sortOrder: number;
  active: boolean;
  status?: 'active' | 'disabled' | 'archived';
  updatedAt?: unknown;
}

export type ContactInquiryCategory =
  | 'General Inquiry'
  | 'Technical Support'
  | 'Billing'
  | 'Partnerships'
  | 'Careers'
  | 'Security Disclosure';

export interface ContactSubmission {
  id: string;
  name: string;
  email: string;
  category?: ContactInquiryCategory;
  subject: string;
  message: string;
  status: 'new' | 'reviewed';
  createdAt: unknown;
}

export type AnalysisSeverity = 'critical' | 'high' | 'medium' | 'low' | 'informational';

export interface AnalysisFinding {
  id: string;
  severity: AnalysisSeverity;
  category: 'confirmed' | 'concern' | 'informational';
  title: string;
  explanation: string;
  impact: string;
  recommendation: string;
  evidence: string;
}

export interface ScanAnalysisSummary {
  tool: ScanToolId;
  target: string;
  overallAssessment:
    | 'Healthy / Nominal'
    | 'Informational'
    | 'Attention Recommended'
    | 'Action Required'
    | 'Critical Issues Detected';
  executiveSummary: string;
  findings: AnalysisFinding[];
  recommendations: string[];
  limitations: string[];
  confirmedCount: number;
  concernCount: number;
  technicalMetrics: Array<{ label: string; value: string }>;
}

export type ReportFormat = 'pdf' | 'csv' | 'json';
export type ReportStatus = 'completed' | 'queued' | 'failed';

export interface ReportSnapshotPayload {
  toolTitle: string;
  summary: string;
  durationMs: number;
  scanTimestamp: string;
  normalized: NormalizedScanResult;
  analysis: ScanAnalysisSummary;
  aiAnalysis?: string;
}

export interface ReportRecord {
  id: string;
  scanId: string;
  userId: string;
  tool: ScanToolId;
  target: string;
  format: ReportFormat;
  status: ReportStatus;
  storageLocation: string;
  overallAssessment: string;
  findingsCount: number;
  fileSizeBytes?: number;
  reportData: ReportSnapshotPayload;
  createdAt: unknown;
}

export interface ReportJobStatus {
  jobId: string;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  format: ReportFormat;
  tool: ScanToolId;
  target: string;
  fileName: string;
  fileSizeBytes?: number;
  error?: string;
  createdAt: string;
}

export interface ComparisonDiffItem {
  field: string;
  previous: string;
  current: string;
  direction: 'improved' | 'regressed' | 'changed' | 'unchanged';
}

export interface ScanComparisonResult {
  tool: ScanToolId;
  target: string;
  previousScanId: string;
  currentScanId: string;
  previousTimestamp: number;
  currentTimestamp: number;
  newlyDetectedIssues: AnalysisFinding[];
  resolvedIssues: AnalysisFinding[];
  fieldChanges: ComparisonDiffItem[];
  summaryNote: string;
}

// --- Super Admin & Admin Panel Types ---

export type AdminRole = 'super_admin' | 'admin' | 'support_admin';
export type AccountStatus = 'active' | 'suspended' | 'disabled';
export type AdminAccountStatus = AccountStatus;

export type CmsPermissionKey =
  | 'blog'
  | 'careers'
  | 'partners'
  | 'security'
  | 'contact'
  | 'help'
  | 'guides'
  | 'changelog'
  | 'legal'
  | 'newsletter';

export interface AdminUserRecord {
  uid: string;
  email: string;
  displayName: string;
  role: AdminRole;
  status: AdminAccountStatus;
  assignedUserIds: string[];
  cmsPermissions?: CmsPermissionKey[];
  twoFactorEnabled: boolean;
  lastLoginAt?: unknown;
  createdByUid?: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface AdminInviteRecord {
  id: string;
  email: string;
  displayName: string;
  role: AdminRole;
  assignedUserIds: string[];
  cmsPermissions?: CmsPermissionKey[];
  status: 'pending' | 'claimed' | 'revoked';
  invitedByUid: string;
  invitedByEmail: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface CustomerProfileRecord {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  phone?: string;
  companyName?: string;
  jobTitle?: string;
  country?: string;
  timezone?: string;
  status?: AccountStatus;
  internalNotes?: string;
  assignedAdminId?: string;
  emailVerified?: boolean;
  planId?: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export type SubscriptionStatus =
  | 'free'
  | 'active'
  | 'pending_payment'
  | 'expired'
  | 'cancelled'
  | 'suspended'
  | 'payment_failed';

export type SubscriptionSource = 'free_default' | 'admin_assigned' | 'payment';

export interface UserSubscriptionRecord {
  id: string;
  userId: string;
  userEmail: string;
  planId: string;
  planName: string;
  billingCycle: 'monthly' | 'annual' | 'manual';
  status: SubscriptionStatus;
  source?: SubscriptionSource;
  startDate: string;
  expiryDate?: string;
  renewalDate: string;
  autoRenew: boolean;
  assignedByAdminUid?: string;
  assignedByAdminEmail?: string;
  assignmentDate?: string;
  assignmentReason?: string;
  adminNotes?: string;
  notes?: string;
  lastPaymentId?: string;
  lastOrderId?: string;
  updatedByEmail?: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface UsagePeriodRecord {
  id: string;
  userId: string;
  periodKey: string;
  totalScans: number;
  perToolScans: Record<ScanToolId, number>;
  reportsGenerated: number;
  apiRequests: number;
  updatedAt: string;
}

export interface SubscriptionAssignmentHistoryEntry {
  id: string;
  userId: string;
  userEmail: string;
  previousPlanId: string | null;
  previousPlanName: string | null;
  newPlanId: string;
  newPlanName: string;
  previousStatus: SubscriptionStatus | null;
  newStatus: SubscriptionStatus;
  actionType:
    | 'assign'
    | 'upgrade'
    | 'downgrade'
    | 'extend'
    | 'suspend'
    | 'reactivate'
    | 'cancel'
    | 'custom_dates';
  startDate: string;
  expiryDate: string;
  assignedByAdminUid: string;
  assignedByAdminEmail: string;
  reason: string;
  adminNotes?: string;
  createdAt: string;
}

export interface SubscriptionStatusHistoryEntry {
  id: string;
  userId: string;
  userEmail: string;
  fromStatus: SubscriptionStatus | null;
  toStatus: SubscriptionStatus;
  planId: string;
  planName: string;
  source: SubscriptionSource;
  actorType: 'system' | 'admin' | 'payment' | 'user';
  actorEmail?: string;
  reason: string;
  createdAt: string;
}

export interface PaymentOrderRecord {
  id: string;
  orderId: string;
  userId: string;
  userEmail: string;
  planId: string;
  planName: string;
  billingCycle: 'monthly' | 'annual';
  baseAmountInr: number;
  discountInr: number;
  finalAmountInr: number;
  currency: 'INR';
  couponCode?: string;
  status: 'created' | 'paid' | 'failed' | 'expired';
  razorpayPaymentId?: string;
  failureReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface InvoiceRecord {
  id: string;
  invoiceNumber: string;
  userId: string;
  userEmail: string;
  orderId: string;
  paymentId: string;
  planId: string;
  planName: string;
  billingCycle: 'monthly' | 'annual';
  subtotalInr: number;
  discountInr: number;
  totalInr: number;
  currency: 'INR';
  couponCode?: string;
  paymentMethod: string;
  status: 'paid' | 'refunded' | 'partially_refunded';
  issuedAt: string;
  periodStart: string;
  periodEnd: string;
}

export interface PremiumBadgeInfo {
  label: string;
  tier: 'starter' | 'pro' | 'business' | 'agency';
  planId: string;
  planName: string;
  verified: true;
}

export interface EntitlementSnapshot {
  subscription: UserSubscriptionRecord;
  plan: PricingPlan;
  badge: PremiumBadgeInfo | null;
  accountStatus: AccountStatus;
  isPremiumActive: boolean;
  daysRemaining: number | null;
  usage: UsagePeriodRecord;
  monitoredWebsitesCount: number;
  toolsAllowed: ScanToolId[];
  features: {
    advancedAnalysisEnabled: boolean;
    historicalComparisonEnabled: boolean;
    reportsCenterEnabled: boolean;
    monitoringEnabled: boolean;
    apiAccessEnabled: boolean;
    allowedReportFormats: ReportFormat[];
    scanHistoryDays: number;
    reportRetentionDays: number;
    reportGenerationLimit: number;
    monthlyScanLimit: number;
    monitoredWebsitesLimit: number;
    perToolScanLimits: Record<ScanToolId, number>;
    apiRequestLimit: number;
    teamMembersLimit: number;
  };
  razorpayConfigured: boolean;
  razorpayKeyId: string | null;
  recentPayments: PaymentTransactionRecord[];
  invoices: InvoiceRecord[];
  statusHistory: SubscriptionStatusHistoryEntry[];
  assignmentHistory: SubscriptionAssignmentHistoryEntry[];
}

export type PaymentStatus = 'captured' | 'failed' | 'refunded' | 'partially_refunded' | 'pending';

export interface PaymentTransactionRecord {
  id: string;
  userId: string;
  userEmail: string;
  subscriptionId?: string;
  planId?: string;
  planName?: string;
  gateway: 'razorpay';
  transactionId: string;
  orderId?: string;
  amountInr: number;
  currency: 'INR';
  paymentMethod: string;
  status: PaymentStatus;
  refundAmountInr?: number;
  refundReason?: string;
  invoiceNumber?: string;
  failureReason?: string;
  webhookVerified: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface ApiUsageLogEntry {
  id: string;
  userId: string;
  userEmail?: string;
  tool: ScanToolId;
  endpoint: string;
  target: string;
  status: 'success' | 'failed';
  httpStatus?: number | null;
  upstreamStatus?: number | null;
  durationMs: number;
  creditsUsed: number;
  creditsRemaining?: number | null;
  errorMessage?: string;
  createdAt: string;
}

export interface MonitoredWebsiteRecord {
  id: string;
  userId: string;
  userEmail?: string;
  domain: string;
  label: string;
  status: 'active' | 'paused' | 'suspended';
  scheduleFrequency: 'manual' | 'hourly' | 'daily' | 'weekly';
  associatedTools: ScanToolId[];
  lastScanAt?: string;
  nextScanAt?: string;
  lastHealthStatus?: 'healthy' | 'warning' | 'down' | 'unknown';
  lastResponseMs?: number;
  createdAt: unknown;
  updatedAt: unknown;
}

export type NotificationCategory =
  | 'downtime'
  | 'tls_expiry'
  | 'dns_change'
  | 'broken_link'
  | 'scan_failure'
  | 'scheduled_scan'
  | 'maintenance';

export interface NotificationLogRecord {
  id: string;
  userId: string;
  userEmail?: string;
  channel: 'email';
  category: NotificationCategory;
  recipient: string;
  subject: string;
  status: 'sent' | 'failed' | 'queued';
  errorMessage?: string;
  relatedTarget?: string;
  createdAt: unknown;
}

export type TicketStatus = 'Open' | 'In Progress' | 'Waiting for Customer' | 'Resolved' | 'Closed';
export type TicketPriority = 'Low' | 'Medium' | 'High' | 'Urgent';

export interface SupportTicketRecord {
  id: string;
  userId: string;
  userEmail: string;
  userName: string;
  subject: string;
  category: 'Technical' | 'Billing' | 'Security' | 'API' | 'Account';
  description: string;
  status: TicketStatus;
  priority: TicketPriority;
  assignedAdminUid?: string;
  assignedAdminEmail?: string;
  internalNotes?: string;
  lastReplyAt?: unknown;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface SupportTicketReplyRecord {
  id: string;
  ticketId: string;
  authorUid: string;
  authorEmail: string;
  authorName: string;
  authorRole: 'customer' | AdminRole;
  message: string;
  isInternal: boolean;
  createdAt: unknown;
}

export interface CouponCodeRecord {
  id: string;
  code: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  minPurchaseInr: number;
  maxRedemptions: number;
  redemptionCount: number;
  applicablePlanIds: string[];
  expiresAt: string;
  active: boolean;
  createdByUid: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface CouponRedemptionRecord {
  id: string;
  couponId: string;
  code: string;
  userId: string;
  userEmail: string;
  planId: string;
  discountAppliedInr: number;
  transactionId?: string;
  createdAt: unknown;
}

export interface AnnouncementRecord {
  id: string;
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'critical';
  targetType: 'all' | 'plans' | 'users';
  targetPlanIds: string[];
  targetUserIds: string[];
  scheduledAt?: string;
  expiresAt?: string;
  status: 'draft' | 'scheduled' | 'published' | 'expired';
  createdByUid: string;
  createdByEmail: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface AuditLogRecord {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorRole: AdminRole;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  metadata?: Record<string, unknown>;
  createdAt: unknown;
}

export type MaintenanceServiceKey =
  | 'platform'
  | 'dashboard'
  | 'auth'
  | 'monitoring'
  | 'tools'
  | 'reports';

export type MaintenanceServiceState =
  | 'operational'
  | 'degraded'
  | 'maintenance'
  | 'outage';

export type MaintenanceServiceStatuses = Partial<
  Record<MaintenanceServiceKey, MaintenanceServiceState | null>
>;

export interface SystemSettingsConfig {
  id: 'global';
  platformName: string;
  supportEmail: string;
  brandTagline: string;
  registrationEnabled: boolean;
  maintenanceMode: boolean;
  maintenanceHeading?: string;
  maintenanceMessage: string;
  maintenanceReason?: string;
  maintenanceStartAt?: string;
  maintenanceEndAt?: string;
  maintenanceLatestUpdate?: string;
  maintenanceProgressPercent?: number | null;
  maintenanceRetryLater?: boolean;
  maintenanceSupportUrl?: string;
  maintenanceServiceStatuses?: MaintenanceServiceStatuses;
  maintenanceUpdatedAt?: string;
  enforceEmailVerification: boolean;
  requireAdmin2FA: boolean;
  sessionTimeoutMinutes: number;
  maxFailedLogins: number;
  defaultApiTimeoutMs: number;
  reportRetentionDays: number;
  defaultReportFormats: ReportFormat[];
  emailAlertsEnabled: boolean;
  downtimeAlertsEnabled: boolean;
  tlsExpiryWarningDays: number;
  dnsChangeAlertsEnabled: boolean;
  brokenLinkAlertsEnabled: boolean;
  scanFailureAlertsEnabled: boolean;
  scheduledScanAlertsEnabled: boolean;
  updatedByEmail?: string;
  updatedAt?: unknown;
}

export interface PublicSystemStatus {
  maintenanceMode: boolean;
  maintenanceHeading?: string;
  maintenanceMessage: string;
  maintenanceReason?: string;
  maintenanceStartAt?: string;
  maintenanceEndAt?: string;
  maintenanceLatestUpdate?: string;
  maintenanceProgressPercent?: number | null;
  maintenanceRetryLater?: boolean;
  maintenanceSupportUrl?: string;
  maintenanceServiceStatuses?: MaintenanceServiceStatuses;
  maintenanceUpdatedAt?: string;
  registrationEnabled: boolean;
  platformName: string;
  brandTagline: string;
}

export interface SystemHealthSnapshot {
  backendHealthy: boolean;
  uptimeSeconds: number;
  nodeVersion: string;
  memoryRssMb: number;
  heapUsedMb: number;
  geekflareConfigured: boolean;
  geekflareMaskedKey: string | null;
  geekflareSource: 'env' | 'runtime_override' | 'unconfigured';
  geekflareReachable: boolean | null;
  geekflareReachabilityMessage: string | null;
  geminiConfigured: boolean;
  razorpayConfigured: boolean;
  razorpayWebhookConfigured: boolean;
  reportEngine: {
    status: 'healthy';
    activeJobs: number;
    completedJobsInMemory: number;
    retentionDays: number;
  };
  maintenanceMode: boolean;
  registrationEnabled: boolean;
  recentApiErrors: ApiUsageLogEntry[];
  serverTimestamp: string;
}

export interface AdminSessionInfo {
  authenticated: boolean;
  sessionToken?: string;
  role: AdminRole;
  email: string;
  uid: string;
  displayName?: string;
  cmsPermissions?: CmsPermissionKey[];
  passcodeConfigured: boolean;
  twoFactorRequired: boolean;
  twoFactorEnabled: boolean;
  expiresAt: string;
}

export interface AuthSessionUser {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  phone?: string;
  companyName?: string;
  jobTitle?: string;
  country?: string;
  timezone?: string;
  role: 'user' | AdminRole;
  provider: 'password' | 'google';
  emailVerified: boolean;
  status: AccountStatus;
  expiresAt: string;
}

export interface UserProfileDetails {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  phone?: string;
  companyName?: string;
  jobTitle?: string;
  country?: string;
  timezone?: string;
  emailVerified: boolean;
  provider: 'password' | 'google';
  status: AccountStatus;
  role: 'user' | AdminRole;
  hasPassword: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
  passwordUpdatedAt?: string;
}

export interface LoginActivityLogEntry {
  id: string;
  uid?: string;
  email: string;
  portal: 'user' | 'admin';
  role: 'user' | AdminRole | 'unknown';
  method: 'password' | 'google' | 'passcode' | 'logout' | 'password_reset' | 'email_verify';
  outcome: 'success' | 'failure';
  reason?: string;
  ip: string;
  userAgent: string;
  createdAt: string;
}

export interface ActiveUserIdentity {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL?: string | null;
  phone?: string | null;
  companyName?: string | null;
  jobTitle?: string | null;
  country?: string | null;
  timezone?: string | null;
  emailVerified?: boolean;
  role?: 'user' | AdminRole;
  provider?: 'password' | 'google';
}

// --- Public Website CMS, Careers, Partners, Security & Learning Centre Types ---

export type BlogCategory =
  | 'Website Security'
  | 'DNS & Networking'
  | 'Website Monitoring'
  | 'Performance Optimization'
  | 'Developer Guides'
  | 'Product Updates'
  | 'Tutorials'
  | 'Industry Insights';

export type BlogPostStatus = 'draft' | 'scheduled' | 'published';

export interface BlogPostRecord {
  id: string;
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  category: BlogCategory;
  tags: string[];
  coverImageUrl?: string;
  authorName: string;
  status: BlogPostStatus;
  featured: boolean;
  readMinutes: number;
  publishedAt?: string;
  scheduledAt?: string;
  seoTitle?: string;
  seoDescription?: string;
  createdAt: string;
  updatedAt: string;
}

export type JobListingStatus = 'draft' | 'published' | 'closed';

export interface JobListingRecord {
  id: string;
  title: string;
  department: string;
  locationType: 'Remote' | 'Hybrid' | 'On-Site';
  employmentType: 'Full-Time' | 'Part-Time' | 'Contract';
  summary: string;
  responsibilities: string[];
  requirements: string[];
  status: JobListingStatus;
  publishedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type JobApplicationStatus = 'New' | 'In Review' | 'Shortlisted' | 'Rejected' | 'Archived';

export interface JobApplicationRecord {
  id: string;
  name: string;
  email: string;
  roleTitle: string;
  jobId?: string;
  portfolioUrl?: string;
  introduction: string;
  resumeFileId: string;
  resumeFileName: string;
  resumeMimeType: string;
  resumeSizeBytes: number;
  status: JobApplicationStatus;
  adminNotes?: string;
  createdAt: string;
  updatedAt: string;
}

export type PartnerCategory =
  | 'Agency Partner'
  | 'Technology Partner'
  | 'Reseller Partner'
  | 'Referral Partner'
  | 'Integration Partner';

export type PartnerApplicationStatus = 'New' | 'In Review' | 'Approved' | 'Rejected';

export interface PartnerApplicationRecord {
  id: string;
  fullName: string;
  businessName: string;
  workEmail: string;
  websiteUrl: string;
  country: string;
  partnershipType: PartnerCategory;
  estimatedCustomers: string;
  shortDescription: string;
  additionalInfo?: string;
  status: PartnerApplicationStatus;
  adminNotes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PartnerAccountRecord {
  id: string;
  applicationId?: string;
  fullName: string;
  businessName: string;
  workEmail: string;
  websiteUrl: string;
  country: string;
  partnershipType: PartnerCategory;
  referralCode: string;
  status: 'Active' | 'Paused' | 'Revoked';
  commissionNote?: string;
  adminNotes?: string;
  approvedAt: string;
  updatedAt: string;
}

export type SecurityReportCategory =
  | 'Authentication / Authorization'
  | 'SSRF / Network Boundary'
  | 'Injection / XSS / CSRF'
  | 'Data Exposure'
  | 'API / Rate Limiting'
  | 'Other';

export type SecurityReportStatus = 'New' | 'Triaging' | 'Validated' | 'Resolved' | 'Informational';
export type SecurityReportSeverity = 'Low' | 'Medium' | 'High' | 'Critical' | 'Unassigned';

export interface SecurityReportRecord {
  id: string;
  reporterName?: string;
  reporterEmail: string;
  category: SecurityReportCategory;
  affectedUrlOrComponent: string;
  description: string;
  stepsToReproduce: string;
  attachmentFileId?: string;
  attachmentFileName?: string;
  attachmentMimeType?: string;
  attachmentSizeBytes?: number;
  status: SecurityReportStatus;
  severity: SecurityReportSeverity;
  adminNotes?: string;
  createdAt: string;
  updatedAt: string;
}

export type FaqTopic =
  | 'Getting Started'
  | 'Account Management'
  | 'Subscriptions and Billing'
  | 'Reports'
  | 'DNS Tools'
  | 'Website Monitoring'
  | 'Security'
  | 'Troubleshooting';

export interface FaqItemRecord {
  id: string;
  topic: FaqTopic;
  question: string;
  answer: string;
  sortOrder: number;
  published: boolean;
  createdAt: string;
  updatedAt: string;
}

export type GuideDiagramKey =
  | 'dns-records'
  | 'dns-propagation'
  | 'http-status'
  | 'redirects'
  | 'broken-links'
  | 'open-ports'
  | 'tls-handshake'
  | 'network-ping'
  | 'load-waterfall'
  | 'security-hygiene';

export interface GuideSectionBlock {
  heading: string;
  body: string;
  steps?: string[];
}

export interface GuideArticleRecord {
  id: string;
  title: string;
  slug: string;
  category: string;
  summary: string;
  sections: GuideSectionBlock[];
  diagramKey: GuideDiagramKey;
  relatedToolId?: ScanToolId;
  relatedBlogSlugs: string[];
  published: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export type ChangelogCategory = 'Feature' | 'Improvement' | 'Security Fix' | 'Platform Update';

export interface ChangelogEntryRecord {
  id: string;
  version: string;
  title: string;
  category: ChangelogCategory;
  releaseDate: string;
  summary: string;
  items: string[];
  published: boolean;
  createdAt: string;
  updatedAt: string;
}

export type LegalDocumentSlug =
  | 'privacy'
  | 'terms'
  | 'cookies'
  | 'acceptable-use'
  | 'data-processing';

export interface LegalDocumentRecord {
  slug: LegalDocumentSlug;
  title: string;
  subtitle: string;
  draftNotice: string;
  lastUpdated: string;
  sections: Array<{ heading: string; body: string }>;
  updatedByEmail?: string;
}

export interface NewsletterSubscriberRecord {
  id: string;
  email: string;
  status: 'subscribed' | 'unsubscribed';
  source: string;
  createdAt: string;
  updatedAt: string;
}

export interface UploadedFileMetadata {
  id: string;
  storageKey: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  category: 'resume' | 'security_attachment' | 'cms_media';
  createdAt: string;
}

export interface PublicSystemStatusProbe {
  id: string;
  name: string;
  state: 'Operational' | 'Degraded' | 'Configuration Required' | 'Maintenance';
  detail: string;
}

export interface PublicPlatformHealthStatus {
  overallState: 'Operational' | 'Partial Configuration' | 'Maintenance Mode';
  checkedAt: string;
  uptimeSeconds: number;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  registrationEnabled: boolean;
  components: PublicSystemStatusProbe[];
}



