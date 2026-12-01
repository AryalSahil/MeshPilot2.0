import { callGeekflareEndpoint } from '../lib/geekflareClient.ts';
import { validateUrlTarget } from '../security/ssrfGuard.ts';
import type {
  LoadTimeNormalizedResult,
  ScanAdvancedOptions,
  ScanExecutionResponse,
} from '../../shared/types.ts';

function asNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const cleaned = val.replace(/ms$/i, '').trim();
    if (cleaned !== '' && Number.isFinite(Number(cleaned))) return Number(cleaned);
  }
  return null;
}

export async function runLoadTimeScan(
  targetInput: unknown,
  _options?: ScanAdvancedOptions
): Promise<ScanExecutionResponse> {
  const validated = await validateUrlTarget(targetInput, { allowIp: false });

  const gfResult = await callGeekflareEndpoint(
    '/loadtime',
    { url: validated.url },
    { timeoutMs: 45_000 }
  );

  const data = gfResult.data;
  const timings =
    data.timings && typeof data.timings === 'object' && !Array.isArray(data.timings)
      ? (data.timings as Record<string, unknown>)
      : data;

  const dnsLookupTimeMs = asNumber(
    timings.dnsLookupMs ?? timings.dnsLookup ?? timings.dns ?? timings.namelookup_time
  );
  const connectionTimeMs = asNumber(
    timings.tcpConnectionMs ?? timings.connectionTimeMs ?? timings.connect ?? timings.connect_time
  );
  const tlsHandshakeTimeMs = asNumber(
    timings.tlsHandshakeMs ?? timings.sslTimeMs ?? timings.tls ?? timings.appconnect_time
  );
  const serverResponseTimeMs = asNumber(
    timings.timeToFirstByteMs ?? timings.ttfb ?? timings.serverResponseTimeMs ?? timings.starttransfer_time
  );
  const downloadTimeMs = asNumber(
    timings.contentDownloadMs ?? timings.downloadTimeMs ?? timings.download
  );
  const totalLoadTimeMs = asNumber(
    data.loadTimeMs ?? data.totalLoadTimeMs ?? data.loadTime ?? data.total_time ?? timings.total
  );

  const pageSizeBytes = asNumber(
    data.pageSizeBytes ?? data.size_download ?? data.contentLength ?? data.pageSize ?? timings.size_download
  );
  const resourceCount = asNumber(
    data.resourceCount ?? data.requests ?? data.requestCount ?? data.totalRequests
  );

  const httpStatus = asNumber(data.statusCode ?? data.httpStatus ?? data.http_code);

  const stageCandidates: Array<{ name: string; ms: number | null }> = [
    { name: 'DNS Lookup', ms: dnsLookupTimeMs },
    { name: 'TCP Connection', ms: connectionTimeMs },
    { name: 'TLS Handshake', ms: tlsHandshakeTimeMs },
    { name: 'Server Response (TTFB)', ms: serverResponseTimeMs },
    { name: 'Content Download', ms: downloadTimeMs },
  ];

  let bottleneckStage: string | null = null;
  let maxPhaseMs = -1;
  for (const stage of stageCandidates) {
    if (stage.ms !== null && stage.ms > maxPhaseMs) {
      maxPhaseMs = stage.ms;
      bottleneckStage = `${stage.name} (${stage.ms} ms)`;
    }
  }

  let performanceSummary = 'Load telemetry captured.';
  if (totalLoadTimeMs !== null) {
    if (totalLoadTimeMs < 1000) {
      performanceSummary = `Fast load (${totalLoadTimeMs}ms total)`;
    } else if (totalLoadTimeMs < 2500) {
      performanceSummary = `Moderate load (${totalLoadTimeMs}ms total)`;
    } else {
      performanceSummary = `Slow load (${totalLoadTimeMs}ms total — optimization recommended)`;
    }
  }

  const normalized: LoadTimeNormalizedResult = {
    kind: 'loadtime',
    url: validated.url,
    totalLoadTimeMs,
    dnsLookupTimeMs,
    connectionTimeMs,
    tlsHandshakeTimeMs,
    serverResponseTimeMs,
    downloadTimeMs,
    ...(pageSizeBytes !== null ? { pageSizeBytes } : {}),
    ...(resourceCount !== null ? { resourceCount } : {}),
    httpStatus,
    performanceSummary,
    ...(bottleneckStage ? { bottleneckStage } : {}),
  };

  return {
    ok: true,
    tool: 'loadtime',
    target: validated.url,
    timestamp: new Date().toISOString(),
    durationMs: gfResult.durationMs,
    creditsUsed: gfResult.creditsUsed,
    creditsRemaining: gfResult.creditsRemaining,
    httpStatus,
    apiStatus: gfResult.apiStatus,
    findingsCount: totalLoadTimeMs !== null && totalLoadTimeMs >= 2500 ? 1 : 0,
    summary:
      totalLoadTimeMs !== null
        ? `${validated.hostname} loaded in ${totalLoadTimeMs}ms${
            serverResponseTimeMs !== null ? ` (TTFB ${serverResponseTimeMs}ms)` : ''
          }.`
        : `Load time analysis completed for ${validated.hostname}.`,
    normalized,
    raw: gfResult.rawBody,
  };
}
