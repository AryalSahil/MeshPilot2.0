import tls from 'node:tls';
import { callGeekflareEndpoint } from '../lib/geekflareClient.ts';
import { validateUrlTarget } from '../security/ssrfGuard.ts';
import type {
  ScanAdvancedOptions,
  ScanExecutionResponse,
  SiteProtocolCheck,
  SiteStatusNormalizedResult,
} from '../../shared/types.ts';

function asNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '' && Number.isFinite(Number(val))) {
    return Number(val);
  }
  return null;
}

async function probeHttpProtocol(url: string, protocol: 'http' | 'https'): Promise<SiteProtocolCheck> {
  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, {
      method: 'HEAD',
      redirect: 'manual',
      signal: controller.signal,
    });
    clearTimeout(timer);
    return {
      protocol,
      url,
      available: res.status >= 200 && res.status < 500,
      httpStatus: res.status,
      responseTimeMs: Date.now() - start,
      redirectedTo: res.headers.get('location') || undefined,
    };
  } catch (err) {
    clearTimeout(timer);
    return {
      protocol,
      url,
      available: false,
      httpStatus: null,
      responseTimeMs: Date.now() - start,
      error: err instanceof Error ? err.message : 'Probe failed',
    };
  }
}

async function checkTlsPortReachable(hostname: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = tls.connect(
      { host: hostname, port: 443, servername: hostname, rejectUnauthorized: false },
      () => {
        const auth = socket.authorized || Boolean(socket.getPeerCertificate()?.subject);
        socket.end();
        resolve(auth);
      }
    );
    socket.setTimeout(4000, () => {
      socket.destroy();
      resolve(false);
    });
    socket.on('error', () => {
      socket.destroy();
      resolve(false);
    });
  });
}

async function fetchResponseHeaderSubset(url: string): Promise<Record<string, string>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, {
      method: 'HEAD',
      redirect: 'follow',
      signal: controller.signal,
    });
    clearTimeout(timer);
    const keepKeys = [
      'server',
      'content-type',
      'cache-control',
      'strict-transport-security',
      'x-frame-options',
      'x-content-type-options',
      'content-security-policy',
    ];
    const headers: Record<string, string> = {};
    for (const key of keepKeys) {
      const val = res.headers.get(key);
      if (val) headers[key] = val;
    }
    return headers;
  } catch {
    clearTimeout(timer);
    return {};
  }
}

export async function runSiteStatusScan(
  targetInput: unknown,
  options?: ScanAdvancedOptions
): Promise<ScanExecutionResponse> {
  const validated = await validateUrlTarget(targetInput, { allowIp: true });

  const gfResult = await callGeekflareEndpoint('/up', {
    url: validated.url,
  });

  const data = gfResult.data;
  const httpStatus = asNumber(data.statusCode ?? data.status ?? data.httpStatus);
  const reachableRaw = data.reachable ?? data.up ?? data.isUp ?? data.status;

  let available = false;
  if (typeof reachableRaw === 'boolean') {
    available = reachableRaw;
  } else if (typeof reachableRaw === 'string') {
    available = ['yes', 'up', 'true', 'online', 'reachable'].includes(reachableRaw.toLowerCase());
  } else if (httpStatus !== null) {
    available = httpStatus >= 200 && httpStatus < 500;
  }

  const finalUrl =
    (typeof data.finalUrl === 'string' && data.finalUrl) ||
    (typeof data.final_url === 'string' && data.final_url) ||
    (typeof data.url === 'string' && data.url) ||
    validated.url;

  const reason =
    (typeof data.reason === 'string' && data.reason) ||
    (typeof data.statusText === 'string' && data.statusText) ||
    (available ? 'Reachable' : 'Unavailable');

  const responseTimeMs =
    asNumber(data.responseTimeMs ?? data.responseTime ?? data.time ?? data.latency) ??
    gfResult.durationMs;

  const errorDetails =
    typeof data.error === 'string'
      ? data.error
      : typeof data.errorMessage === 'string'
      ? data.errorMessage
      : !available && reason
      ? reason
      : undefined;

  const shouldInspectHeaders = options?.inspectHeaders !== false;
  const [responseHeaders, sslAvailable, protocolChecks] = await Promise.all([
    shouldInspectHeaders && available
      ? fetchResponseHeaderSubset(validated.url)
      : Promise.resolve<Record<string, string>>({}),
    checkTlsPortReachable(validated.hostname),
    options?.checkBothProtocols
      ? Promise.all([
          probeHttpProtocol(`http://${validated.hostname}`, 'http'),
          probeHttpProtocol(`https://${validated.hostname}`, 'https'),
        ])
      : Promise.resolve(undefined),
  ]);

  const checkedAt = new Date().toISOString();
  const redirectDetected = finalUrl.replace(/\/$/, '') !== validated.url.replace(/\/$/, '');

  const normalized: SiteStatusNormalizedResult = {
    kind: 'status',
    url: validated.url,
    finalUrl,
    available,
    httpStatus,
    reason,
    responseTimeMs,
    checkedAt,
    redirectDetected,
    contentType: responseHeaders['content-type'] ?? null,
    serverHeader: responseHeaders['server'] ?? null,
    sslAvailable,
    ...(Object.keys(responseHeaders).length > 0 ? { responseHeaders } : {}),
    ...(protocolChecks ? { protocolChecks } : {}),
    ...(errorDetails ? { errorDetails } : {}),
  };

  const findingsCount =
    (!available ? 1 : 0) +
    (httpStatus !== null && httpStatus >= 400 ? 1 : 0) +
    (sslAvailable === false ? 1 : 0);

  return {
    ok: true,
    tool: 'status',
    target: validated.url,
    timestamp: checkedAt,
    durationMs: gfResult.durationMs,
    creditsUsed: gfResult.creditsUsed,
    creditsRemaining: gfResult.creditsRemaining,
    httpStatus,
    apiStatus: gfResult.apiStatus,
    findingsCount,
    summary: available
      ? `${validated.hostname} is reachable (${httpStatus ?? 'OK'} ${reason}) in ${responseTimeMs}ms.`
      : `${validated.hostname} appears unreachable (${httpStatus ?? 'No HTTP status'} ${reason}).`,
    normalized,
    raw: gfResult.rawBody,
  };
}
