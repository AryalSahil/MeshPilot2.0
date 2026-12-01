import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import type { ScanToolId } from '../../shared/types.ts';
import { appendApiUsageLog, getRuntimeState } from '../admin/runtimeStore.ts';
import { logger } from './logger.ts';

export const GEEKFLARE_BASE_URL = 'https://api.geekflare.com';
export const DEFAULT_TIMEOUT_MS = 30_000;

let runtimeGeekflareKeyOverride: string | null = null;

interface ScanTelemetryContext {
  userId: string;
  userEmail?: string;
  tool: ScanToolId;
  target: string;
}

const scanTelemetryAls = new AsyncLocalStorage<ScanTelemetryContext>();

export function runWithScanTelemetryContext<T>(
  ctx: ScanTelemetryContext,
  fn: () => Promise<T>
): Promise<T> {
  return scanTelemetryAls.run(ctx, fn);
}

const ENDPOINT_TO_TOOL: Record<string, ScanToolId> = {
  '/dnsrecord': 'dns',
  '/up': 'status',
  '/redirectcheck': 'redirect',
  '/brokenlink': 'brokenlink',
  '/openport': 'openport',
  '/tlsscan': 'tls',
  '/ping': 'ping',
  '/loadtime': 'loadtime',
};

export class GeekflareApiError extends Error {
  statusCode: number;
  upstreamStatus?: number;
  details?: unknown;

  constructor(message: string, statusCode = 502, upstreamStatus?: number, details?: unknown) {
    super(message);
    this.name = 'GeekflareApiError';
    this.statusCode = statusCode;
    this.upstreamStatus = upstreamStatus;
    this.details = details;
  }
}

export interface GeekflareCallResult {
  data: Record<string, unknown>;
  rawBody: Record<string, unknown>;
  apiStatus: string;
  apiCode: number;
  durationMs: number;
  creditsUsed: number;
  creditsRemaining: number | null;
}

const DEFAULT_CREDIT_COST: Record<string, number> = {
  '/dnsrecord': 1,
  '/up': 1,
  '/redirectcheck': 1,
  '/brokenlink': 2,
  '/openport': 2,
  '/tlsscan': 1,
  '/ping': 2,
  '/loadtime': 4,
};

function parseOptionalNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export function getActiveGeekflareApiKey(): string | null {
  if (runtimeGeekflareKeyOverride && runtimeGeekflareKeyOverride.trim()) {
    return runtimeGeekflareKeyOverride.trim();
  }
  const envKey = process.env.GEEKFLARE_API_KEY?.trim();
  return envKey || null;
}

export function setRuntimeGeekflareApiKey(newKey: string | null): void {
  const cleaned = newKey?.trim() || null;
  if (cleaned && cleaned.length < 8) {
    throw new Error('Geekflare API key appears invalid (too short).');
  }
  runtimeGeekflareKeyOverride = cleaned;
}

export function getGeekflareConfigStatus(): {
  configured: boolean;
  maskedKey: string | null;
  source: 'env' | 'runtime_override' | 'unconfigured';
} {
  if (runtimeGeekflareKeyOverride && runtimeGeekflareKeyOverride.trim()) {
    const k = runtimeGeekflareKeyOverride.trim();
    const suffix = k.length > 4 ? k.slice(-4) : '••••';
    return {
      configured: true,
      maskedKey: `••••••••${suffix}`,
      source: 'runtime_override',
    };
  }
  const key = process.env.GEEKFLARE_API_KEY?.trim();
  if (!key) {
    return { configured: false, maskedKey: null, source: 'unconfigured' };
  }
  const suffix = key.length > 4 ? key.slice(-4) : '••••';
  return {
    configured: true,
    maskedKey: `••••••••${suffix}`,
    source: 'env',
  };
}

function recordTelemetryLog(params: {
  endpoint: string;
  targetHint: string;
  status: 'success' | 'failed';
  httpStatus?: number | null;
  upstreamStatus?: number | null;
  durationMs: number;
  creditsUsed: number;
  creditsRemaining?: number | null;
  errorMessage?: string;
}): void {
  const ctx = scanTelemetryAls.getStore();
  appendApiUsageLog({
    id: `gf_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    userId: ctx?.userId || 'system',
    userEmail: ctx?.userEmail,
    tool: ctx?.tool || ENDPOINT_TO_TOOL[params.endpoint] || 'dns',
    endpoint: params.endpoint,
    target: (ctx?.target || params.targetHint || 'unknown').slice(0, 255),
    status: params.status,
    httpStatus: params.httpStatus ?? null,
    upstreamStatus: params.upstreamStatus ?? null,
    durationMs: Math.max(0, Math.round(params.durationMs)),
    creditsUsed: Math.max(0, params.creditsUsed),
    creditsRemaining: params.creditsRemaining ?? null,
    ...(params.errorMessage ? { errorMessage: params.errorMessage.slice(0, 500) } : {}),
    createdAt: new Date().toISOString(),
  });
}

export async function callGeekflareEndpoint(
  endpoint: string,
  payload: Record<string, unknown>,
  options?: { timeoutMs?: number }
): Promise<GeekflareCallResult> {
  const apiKey = getActiveGeekflareApiKey();
  const targetHint =
    (typeof payload.url === 'string' && payload.url) ||
    (typeof payload.domain === 'string' && payload.domain) ||
    (typeof payload.host === 'string' && payload.host) ||
    'unknown';

  if (!apiKey) {
    recordTelemetryLog({
      endpoint,
      targetHint,
      status: 'failed',
      httpStatus: 503,
      durationMs: 0,
      creditsUsed: 0,
      errorMessage: 'GEEKFLARE_API_KEY is not configured on the backend server.',
    });
    throw new GeekflareApiError(
      'GEEKFLARE_API_KEY is not configured on the backend server. Configure it in Admin API Management or Server Secrets to run live scans.',
      503
    );
  }

  const configuredTimeout = getRuntimeState().settings.defaultApiTimeoutMs || DEFAULT_TIMEOUT_MS;
  const timeoutMs = options?.timeoutMs ?? configuredTimeout;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const start = Date.now();
  const fullUrl = `${GEEKFLARE_BASE_URL}${endpoint}`;

  try {
    const response = await fetch(fullUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const durationMs = Date.now() - start;
    const rawText = await response.text();

    let parsedBody: Record<string, unknown> = {};
    try {
      parsedBody = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
    } catch {
      parsedBody = { rawText };
    }

    const headerCreditUsed =
      parseOptionalNumber(response.headers.get('x-credit-used')) ??
      parseOptionalNumber(response.headers.get('x-credits-used')) ??
      parseOptionalNumber(parsedBody.creditUsed) ??
      parseOptionalNumber(parsedBody.creditsUsed);

    const headerCreditsRemaining =
      parseOptionalNumber(response.headers.get('x-credits-remaining')) ??
      parseOptionalNumber(response.headers.get('x-credit-remaining')) ??
      parseOptionalNumber(response.headers.get('x-ratelimit-remaining')) ??
      parseOptionalNumber(parsedBody.creditsRemaining);

    const creditsUsed = headerCreditUsed ?? DEFAULT_CREDIT_COST[endpoint] ?? 1;

    if (!response.ok) {
      const upstreamMsg =
        (typeof parsedBody.message === 'string' && parsedBody.message) ||
        (typeof parsedBody.error === 'string' && parsedBody.error) ||
        `Geekflare API returned HTTP ${response.status}`;

      logger.warn('Geekflare upstream request failed', {
        endpoint,
        status: response.status,
        durationMs,
        message: upstreamMsg,
      });

      recordTelemetryLog({
        endpoint,
        targetHint,
        status: 'failed',
        httpStatus: response.status === 429 ? 429 : response.status >= 400 && response.status < 500 ? 400 : 502,
        upstreamStatus: response.status,
        durationMs,
        creditsUsed: 0,
        creditsRemaining: headerCreditsRemaining,
        errorMessage: upstreamMsg,
      });

      if (response.status === 401 || response.status === 403) {
        throw new GeekflareApiError(
          'Geekflare API authentication failed. Verify your GEEKFLARE_API_KEY in server secrets.',
          502,
          response.status,
          parsedBody
        );
      }

      if (response.status === 429) {
        throw new GeekflareApiError(
          'Geekflare API rate limit or credit quota reached. Please wait before retrying.',
          429,
          429,
          parsedBody
        );
      }

      throw new GeekflareApiError(
        upstreamMsg,
        response.status >= 400 && response.status < 500 ? 400 : 502,
        response.status,
        parsedBody
      );
    }

    const apiStatus =
      (typeof parsedBody.apiStatus === 'string' && parsedBody.apiStatus) ||
      (parsedBody.success === true ? 'success' : 'ok');

    const apiCode =
      parseOptionalNumber(parsedBody.apiCode) ??
      parseOptionalNumber(parsedBody.statusCode) ??
      response.status;

    if (
      parsedBody.success === false ||
      (typeof parsedBody.apiStatus === 'string' && parsedBody.apiStatus.toLowerCase() === 'error')
    ) {
      const msg =
        (typeof parsedBody.message === 'string' && parsedBody.message) ||
        (typeof parsedBody.error === 'string' && parsedBody.error) ||
        'Geekflare scan returned an error status.';
      recordTelemetryLog({
        endpoint,
        targetHint,
        status: 'failed',
        httpStatus: 400,
        upstreamStatus: apiCode,
        durationMs,
        creditsUsed: 0,
        creditsRemaining: headerCreditsRemaining,
        errorMessage: msg,
      });
      throw new GeekflareApiError(msg, 400, apiCode, parsedBody);
    }

    const innerData =
      parsedBody.data && typeof parsedBody.data === 'object' && !Array.isArray(parsedBody.data)
        ? (parsedBody.data as Record<string, unknown>)
        : parsedBody;

    recordTelemetryLog({
      endpoint,
      targetHint,
      status: 'success',
      httpStatus: response.status,
      upstreamStatus: apiCode,
      durationMs,
      creditsUsed,
      creditsRemaining: headerCreditsRemaining,
    });

    logger.info('Geekflare scan completed', {
      endpoint,
      apiStatus,
      apiCode,
      durationMs,
      creditsUsed,
    });

    return {
      data: innerData,
      rawBody: parsedBody,
      apiStatus,
      apiCode,
      durationMs,
      creditsUsed,
      creditsRemaining: headerCreditsRemaining,
    };
  } catch (error) {
    if (error instanceof GeekflareApiError) {
      throw error;
    }
    const durationMs = Date.now() - start;
    if (error instanceof Error && error.name === 'AbortError') {
      logger.error('Geekflare request timed out', { endpoint, timeoutMs });
      recordTelemetryLog({
        endpoint,
        targetHint,
        status: 'failed',
        httpStatus: 504,
        durationMs,
        creditsUsed: 0,
        errorMessage: `Timed out after ${Math.round(timeoutMs / 1000)}s`,
      });
      throw new GeekflareApiError(
        `Diagnostic scan timed out after ${Math.round(timeoutMs / 1000)}s while waiting for Geekflare.`,
        504
      );
    }
    const msg = error instanceof Error ? `Upstream network error: ${error.message}` : 'Upstream network error';
    logger.error('Geekflare network failure', {
      endpoint,
      reason: error instanceof Error ? error.message : 'Unknown error',
    });
    recordTelemetryLog({
      endpoint,
      targetHint,
      status: 'failed',
      httpStatus: 502,
      durationMs,
      creditsUsed: 0,
      errorMessage: msg,
    });
    throw new GeekflareApiError(msg, 502);
  } finally {
    clearTimeout(timer);
  }
}
