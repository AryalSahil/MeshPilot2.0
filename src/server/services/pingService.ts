import { callGeekflareEndpoint } from '../lib/geekflareClient.ts';
import { validateHostOrDomainTarget } from '../security/ssrfGuard.ts';
import type {
  PingNormalizedResult,
  ScanAdvancedOptions,
  ScanExecutionResponse,
} from '../../shared/types.ts';

function parseMs(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const cleaned = val.replace(/ms$/i, '').replace(/%$/, '').trim();
    const num = Number(cleaned);
    if (cleaned !== '' && Number.isFinite(num)) return num;
  }
  return null;
}

function classifyLatency(
  reachable: boolean,
  avgLatencyMs: number | null
): PingNormalizedResult['latencyClassification'] {
  if (!reachable || avgLatencyMs === null) return 'Unavailable';
  if (avgLatencyMs < 50) return 'Low';
  if (avgLatencyMs < 120) return 'Moderate';
  if (avgLatencyMs < 250) return 'Elevated';
  return 'High';
}

function classifyStability(
  reachable: boolean,
  packetLossPercent: number | null,
  jitterMs: number | null
): PingNormalizedResult['stabilityClassification'] {
  if (!reachable) return 'Unreachable';
  if ((packetLossPercent !== null && packetLossPercent > 0) || (jitterMs !== null && jitterMs > 80)) {
    return 'Degraded';
  }
  if (jitterMs !== null && jitterMs > 30) {
    return 'Variable';
  }
  return 'Stable';
}

export async function runPingScan(
  targetInput: unknown,
  options?: ScanAdvancedOptions
): Promise<ScanExecutionResponse> {
  const validated = await validateHostOrDomainTarget(targetInput, { allowIp: true });

  const gfBody: Record<string, unknown> = {
    url: validated.hostname,
  };
  if (typeof options?.attempts === 'number' && options.attempts >= 1 && options.attempts <= 10) {
    gfBody.count = Math.round(options.attempts);
  }

  const gfResult = await callGeekflareEndpoint('/ping', gfBody);

  const data = gfResult.data;
  const rtt =
    data.rtt && typeof data.rtt === 'object' && !Array.isArray(data.rtt)
      ? (data.rtt as Record<string, unknown>)
      : {};

  const minLatencyMs = parseMs(rtt.min ?? data.min ?? data.minLatency);
  const avgLatencyMs = parseMs(rtt.avg ?? data.avg ?? data.avgLatency ?? data.latency);
  const maxLatencyMs = parseMs(rtt.max ?? data.max ?? data.maxLatency);
  const responseTimeMs = parseMs(data.responseTime ?? data.time) ?? avgLatencyMs;

  const jitterMs =
    minLatencyMs !== null && maxLatencyMs !== null
      ? Math.max(0, Math.round((maxLatencyMs - minLatencyMs) * 10) / 10)
      : null;

  const packetsSent = parseMs(data.packetsSent ?? data.transmitted ?? data.sent);
  const packetsReceived = parseMs(data.packetsReceived ?? data.received ?? data.successful);
  const explicitFailed = parseMs(data.packetsFailed ?? data.failed ?? data.lost);
  const packetLossPercent = parseMs(data.packetLoss ?? data.loss);

  const successfulResponses = packetsReceived;
  const failedResponses =
    explicitFailed !== null
      ? explicitFailed
      : packetsSent !== null && packetsReceived !== null
      ? Math.max(0, packetsSent - packetsReceived)
      : null;

  const reachable =
    typeof data.alive === 'boolean'
      ? data.alive
      : typeof data.reachable === 'boolean'
      ? data.reachable
      : successfulResponses !== null
      ? successfulResponses > 0
      : avgLatencyMs !== null || responseTimeMs !== null;

  const resolvedIp =
    typeof data.ip === 'string'
      ? data.ip
      : typeof data.numeric_host === 'string'
      ? data.numeric_host
      : undefined;

  const latencyClassification = classifyLatency(reachable, avgLatencyMs ?? responseTimeMs);
  const stabilityClassification = classifyStability(reachable, packetLossPercent, jitterMs);

  const normalized: PingNormalizedResult = {
    kind: 'ping',
    target: validated.hostname,
    ...(resolvedIp ? { resolvedIp } : {}),
    reachable,
    responseTimeMs,
    minLatencyMs,
    avgLatencyMs,
    maxLatencyMs,
    ...(jitterMs !== null ? { jitterMs } : {}),
    packetLossPercent,
    successfulResponses,
    failedResponses,
    packetsSent,
    latencyClassification,
    stabilityClassification,
  };

  return {
    ok: true,
    tool: 'ping',
    target: validated.hostname,
    timestamp: new Date().toISOString(),
    durationMs: gfResult.durationMs,
    creditsUsed: gfResult.creditsUsed,
    creditsRemaining: gfResult.creditsRemaining,
    httpStatus: gfResult.apiCode,
    apiStatus: gfResult.apiStatus,
    findingsCount:
      (!reachable ? 1 : 0) +
      (packetLossPercent !== null && packetLossPercent > 0 ? 1 : 0),
    summary: reachable
      ? `Ping to ${validated.hostname} succeeded${
          avgLatencyMs !== null ? ` (avg ${avgLatencyMs}ms · ${latencyClassification})` : responseTimeMs !== null ? ` (${responseTimeMs}ms)` : ''
        }${packetLossPercent !== null ? ` · ${packetLossPercent}% loss` : ''}.`
      : `Ping to ${validated.hostname} reported host unreachable or 100% packet loss.`,
    normalized,
    raw: gfResult.rawBody,
  };
}
