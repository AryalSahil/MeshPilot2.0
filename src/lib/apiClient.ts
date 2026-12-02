import { auth } from './firebase.ts';
import { getCsrfTokenFromCookie } from './authApiClient.ts';
import type {
  NormalizedScanResult,
  ReportFormat,
  ReportJobStatus,
  ScanAdvancedOptions,
  ScanExecutionResponse,
  ScanToolId,
  SystemSettingsStatus,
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

async function apiRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const token = await getOptionalBearerToken();
  const csrf = getCsrfTokenFromCookie();
  const response = await fetch(url, {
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

  const contentType = response.headers.get('content-type') || '';
  const rawText = await response.text();
  let data: Record<string, unknown> = {};

  if (rawText.trim()) {
    try {
      data = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      if (response.ok) {
        throw new Error(
          `Expected JSON from backend (${contentType || 'unknown content-type'}), received non-JSON response.`
        );
      }
      data = { error: `Request failed with status ${response.status}` };
    }
  }

  if (!response.ok) {
    const errMsg =
      (typeof data.error === 'string' && data.error) ||
      `Request failed with status ${response.status}`;
    throw new Error(errMsg);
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
  const response = await fetch(`/api/reports/jobs/${encodeURIComponent(jobId)}/download`, {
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
