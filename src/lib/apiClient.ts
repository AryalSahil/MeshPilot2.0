import { auth } from './firebase.ts';
import { buildApiUrl } from './apiBase.ts';
import { getCsrfTokenFromCookie } from './authApiClient.ts';
import type {
  AnnouncementRecord,
  ContactInquiryCategory,
  EntitlementSnapshot,
  MonitoredWebsiteRecord,
  NormalizedScanResult,
  PaymentOrderRecord,
  PaymentTransactionRecord,
  PricingPlan,
  ReportFormat,
  ReportJobStatus,
  ScanAdvancedOptions,
  ScanComparisonResult,
  ScanExecutionResponse,
  ScanRecord,
  ScanToolId,
  SupportTicketRecord,
  SupportTicketReplyRecord,
  SystemSettingsStatus,
  TicketPriority,
  UserSubscriptionRecord,
  InvoiceRecord,
} from '../shared/types.ts';

async function getOptionalBearerToken(): Promise<string | null> {
  const user = auth.currentUser;
  if (!user) return null;
  try {
    return await user.getIdToken();
  } catch {
    return null;
  }
}

async function apiRequest<T>(urlPath: string, init?: RequestInit): Promise<T> {
  const token = await getOptionalBearerToken();
  const csrf = getCsrfTokenFromCookie();
  let response: Response;
  try {
    response = await fetch(buildApiUrl(urlPath), {
      ...init,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'MeshPilot',
        ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init?.headers ?? {}),
      },
    });
  } catch {
    throw new Error('Unable to connect to the backend server. Please try again.');
  }

  const contentType = response.headers.get('content-type') || '';
  const rawText = await response.text();
  let data: Record<string, unknown> = {};
  let jsonParsed = false;

  if (rawText.trim()) {
    try {
      data = JSON.parse(rawText) as Record<string, unknown>;
      jsonParsed = true;
    } catch {
      jsonParsed = false;
      if (response.ok) {
        throw new Error(
          `Expected JSON from backend (${contentType || 'unknown content-type'}), received non-JSON response.`
        );
      }
    }
  }

  if (!response.ok) {
    if (jsonParsed && typeof data.error === 'string' && data.error) {
      throw new Error(data.error);
    }
    if (response.status === 404) {
      throw new Error(
        'API endpoint not found (404). Verify backend deployment routing or VITE_API_BASE_URL configuration.'
      );
    }
    if (response.status === 502 || response.status === 503 || response.status === 504) {
      throw new Error('Unable to connect to the backend server. Please try again.');
    }
    throw new Error(`Request failed with status ${response.status}.`);
  }

  return data as T;
}

export async function executeDiagnosticScan(
  tool: ScanToolId,
  target: string,
  options?: { authorizationConfirmed?: boolean; advancedOptions?: ScanAdvancedOptions }
): Promise<ScanExecutionResponse> {
  const result = await apiRequest<ScanExecutionResponse>(`/api/scan/${tool}`, {
    method: 'POST',
    body: JSON.stringify({
      target,
      ...(options?.authorizationConfirmed !== undefined
        ? { authorizationConfirmed: options.authorizationConfirmed }
        : {}),
      ...(options?.advancedOptions ? { options: options.advancedOptions } : {}),
    }),
  });

  if (!result || !result.normalized || typeof result.normalized !== 'object' || !result.normalized.kind) {
    throw new Error('Diagnostic scan returned an incomplete payload without structured results.');
  }

  return result;
}

export async function fetchSystemStatus(probe = false): Promise<SystemSettingsStatus> {
  return apiRequest<SystemSettingsStatus>(`/api/settings/status${probe ? '?probe=true' : ''}`, {
    method: 'GET',
  });
}

export async function requestDeepSecurityAnalysis(params: {
  tool: ScanToolId;
  target: string;
  normalized: unknown;
  summary: string;
}): Promise<string> {
  const res = await apiRequest<{ ok: boolean; analysis: string }>('/api/ai/analyze', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  return res.analysis;
}

export async function requestQuickTriage(params: {
  tool: ScanToolId;
  target: string;
  summary: string;
  findingsCount: number;
}): Promise<string> {
  const res = await apiRequest<{ ok: boolean; triage: string }>('/api/ai/triage', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  return res.triage;
}

export interface CreateReportJobInput {
  scanId: string;
  tool: ScanToolId;
  target: string;
  summary: string;
  durationMs: number;
  scanTimestamp: string;
  normalized: NormalizedScanResult;
  aiAnalysis?: string;
  format: ReportFormat;
}

export async function createReportJob(params: CreateReportJobInput): Promise<ReportJobStatus> {
  const res = await apiRequest<{ ok: boolean; job: ReportJobStatus }>('/api/reports/jobs', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  return res.job;
}

export async function pollReportJobStatus(jobId: string): Promise<ReportJobStatus> {
  const res = await apiRequest<{ ok: boolean; job: ReportJobStatus }>(
    `/api/reports/jobs/${encodeURIComponent(jobId)}`,
    { method: 'GET' }
  );
  return res.job;
}

export async function downloadReportJobFile(jobId: string, fallbackFileName: string): Promise<number> {
  const token = await getOptionalBearerToken();
  const response = await fetch(buildApiUrl(`/api/reports/jobs/${encodeURIComponent(jobId)}/download`), {
    method: 'GET',
    credentials: 'include',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });

  if (!response.ok) {
    let errMsg = `Report download failed (${response.status}).`;
    try {
      const json = (await response.json()) as { error?: string };
      if (json.error) errMsg = json.error;
    } catch {
      // ignore non-json
    }
    throw new Error(errMsg);
  }

  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = fallbackFileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
  return blob.size;
}

export async function generateAndDownloadReport(
  params: CreateReportJobInput
): Promise<{ job: ReportJobStatus; downloadedBytes: number }> {
  let job = await createReportJob(params);
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (job.status === 'completed') break;
    if (job.status === 'failed') {
      throw new Error(job.error || 'Report generation job failed.');
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
    job = await pollReportJobStatus(job.jobId);
  }

  if (job.status !== 'completed') {
    throw new Error('Report generation timed out while processing.');
  }

  const downloadedBytes = await downloadReportJobFile(job.jobId, job.fileName);
  return { job, downloadedBytes };
}

export async function fetchPublicPlans(): Promise<{
  plans: PricingPlan[];
  razorpayConfigured: boolean;
  razorpayKeyId: string | null;
}> {
  return apiRequest('/api/plans', { method: 'GET' });
}

export async function fetchMyEntitlement(): Promise<EntitlementSnapshot> {
  const res = await apiRequest<{ ok: boolean; entitlement: EntitlementSnapshot }>(
    '/api/subscription/me',
    { method: 'GET' }
  );
  return res.entitlement;
}

export async function createCheckoutOrder(params: {
  planId: string;
  billingCycle: 'monthly' | 'annual';
  couponCode?: string;
}): Promise<{
  ok: boolean;
  order: PaymentOrderRecord;
  razorpayKeyId: string;
  amountPaise: number;
}> {
  return apiRequest('/api/subscriptions/checkout/order', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function verifyCheckoutPayment(params: {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}): Promise<{
  ok: boolean;
  verified: boolean;
  subscription: UserSubscriptionRecord;
  payment: PaymentTransactionRecord;
  invoice: InvoiceRecord;
  entitlement: EntitlementSnapshot;
}> {
  return apiRequest('/api/subscriptions/checkout/verify', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function manageMySubscription(params: {
  action: 'cancel' | 'toggle_auto_renew' | 'revert_to_free';
  autoRenew?: boolean;
}): Promise<EntitlementSnapshot> {
  const res = await apiRequest<{ ok: boolean; entitlement: EntitlementSnapshot }>(
    '/api/subscriptions/manage',
    {
      method: 'POST',
      body: JSON.stringify(params),
    }
  );
  return res.entitlement;
}

export async function downloadInvoiceFile(
  invoiceId: string,
  invoiceNumber: string,
  format: 'html' | 'json' = 'html'
): Promise<void> {
  const token = await getOptionalBearerToken();
  const response = await fetch(
    buildApiUrl(
      `/api/subscription/invoices/${encodeURIComponent(invoiceId)}/download?format=${format}`
    ),
    {
      method: 'GET',
      credentials: 'include',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    }
  );

  if (!response.ok) {
    let errMsg = `Invoice download failed (${response.status}).`;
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
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = `${invoiceNumber}.${format}`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}

export async function fetchMyMonitoredWebsites(): Promise<{
  websites: MonitoredWebsiteRecord[];
  limit: number;
  monitoringEnabled: boolean;
}> {
  return apiRequest('/api/user/monitoring/websites', { method: 'GET' });
}

export async function addMyMonitoredWebsite(params: {
  domain: string;
  label?: string;
  scheduleFrequency?: MonitoredWebsiteRecord['scheduleFrequency'];
}): Promise<MonitoredWebsiteRecord> {
  const res = await apiRequest<{ ok: boolean; website: MonitoredWebsiteRecord }>(
    '/api/user/monitoring/websites',
    {
      method: 'POST',
      body: JSON.stringify(params),
    }
  );
  return res.website;
}

export async function deleteMyMonitoredWebsite(siteId: string): Promise<void> {
  await apiRequest<{ ok: boolean }>(
    `/api/user/monitoring/websites/${encodeURIComponent(siteId)}`,
    { method: 'DELETE' }
  );
}

export async function compareScansApi(
  previous: ScanRecord,
  current: ScanRecord
): Promise<ScanComparisonResult> {
  const res = await apiRequest<{ ok: boolean; comparison: ScanComparisonResult }>(
    '/api/scans/compare',
    {
      method: 'POST',
      body: JSON.stringify({ previous, current }),
    }
  );
  return res.comparison;
}

export async function submitPublicContactApi(params: {
  name: string;
  email: string;
  category?: ContactInquiryCategory;
  subject: string;
  message: string;
  website_hp?: string;
}): Promise<string> {
  const res = await apiRequest<{ ok: boolean; id: string }>('/api/public/contact', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  return res.id;
}

export async function fetchMyTicketsApi(): Promise<SupportTicketRecord[]> {
  const res = await apiRequest<{ ok: boolean; tickets: SupportTicketRecord[] }>('/api/user/tickets', {
    method: 'GET',
  });
  return res.tickets;
}

export async function createMyTicketApi(params: {
  subject: string;
  category: SupportTicketRecord['category'];
  priority: TicketPriority;
  description: string;
}): Promise<SupportTicketRecord> {
  const res = await apiRequest<{ ok: boolean; ticket: SupportTicketRecord }>('/api/user/tickets', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  return res.ticket;
}

export async function updateMyTicketStatusApi(
  ticketId: string,
  status: 'Open' | 'Closed'
): Promise<SupportTicketRecord> {
  const res = await apiRequest<{ ok: boolean; ticket: SupportTicketRecord }>(
    `/api/user/tickets/${encodeURIComponent(ticketId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }
  );
  return res.ticket;
}

export async function fetchMyTicketRepliesApi(
  ticketId: string
): Promise<SupportTicketReplyRecord[]> {
  const res = await apiRequest<{ ok: boolean; replies: SupportTicketReplyRecord[] }>(
    `/api/user/tickets/${encodeURIComponent(ticketId)}/replies`,
    { method: 'GET' }
  );
  return res.replies;
}

export async function replyMyTicketApi(
  ticketId: string,
  message: string
): Promise<{ reply: SupportTicketReplyRecord; ticket: SupportTicketRecord }> {
  return apiRequest(`/api/user/tickets/${encodeURIComponent(ticketId)}/replies`, {
    method: 'POST',
    body: JSON.stringify({ message }),
  });
}

export async function fetchPublishedAnnouncementsApi(): Promise<AnnouncementRecord[]> {
  const res = await apiRequest<{ ok: boolean; announcements: AnnouncementRecord[] }>(
    '/api/user/announcements',
    { method: 'GET' }
  );
  return res.announcements;
}


