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
  toolsIncluded: string[];
  monthlyScanLimit: number;
  monitoredWebsitesLimit: number;
  scanHistoryDays: number;
  reportGenerationLimit?: number;
  teamMembersLimit?: number;
  apiAccessEnabled?: boolean;
  reportAvailability: string;
  supportLevel: string;
  highlighted: boolean;
  sortOrder: number;
  active: boolean;
  status?: 'active' | 'disabled' | 'archived';
  updatedAt?: unknown;
}

export interface ContactSubmission {
  id: string;
  name: string;
  email: string;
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

export interface AdminUserRecord {
  uid: string;
  email: string;
  displayName: string;
  role: AdminRole;
  status: AdminAccountStatus;
  assignedUserIds: string[];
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
  status?: AccountStatus;
  internalNotes?: string;
  assignedAdminId?: string;
  emailVerified?: boolean;
  planId?: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export type SubscriptionStatus = 'active' | 'expired' | 'cancelled' | 'trial' | 'suspended';

export interface UserSubscriptionRecord {
  id: string;
  userId: string;
  userEmail: string;
  planId: string;
  planName: string;
  billingCycle: 'monthly' | 'annual' | 'manual';
  status: SubscriptionStatus;
  startDate: string;
  renewalDate: string;
  autoRenew: boolean;
  notes?: string;
  updatedByEmail?: string;
  createdAt: unknown;
  updatedAt: unknown;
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

export interface SystemSettingsConfig {
  id: 'global';
  platformName: string;
  supportEmail: string;
  brandTagline: string;
  registrationEnabled: boolean;
  maintenanceMode: boolean;
  maintenanceMessage: string;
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
  maintenanceMessage: string;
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
  passcodeConfigured: boolean;
  twoFactorRequired: boolean;
  twoFactorEnabled: boolean;
  expiresAt: string;
}

export interface AuthSessionUser {
  uid: string;
  email: string;
  displayName: string;
  role: 'user' | AdminRole;
  provider: 'password' | 'google';
  emailVerified: boolean;
  status: AccountStatus;
  expiresAt: string;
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
  emailVerified?: boolean;
  role?: 'user' | AdminRole;
  provider?: 'password' | 'google';
}


