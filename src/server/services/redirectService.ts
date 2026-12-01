import { callGeekflareEndpoint } from '../lib/geekflareClient.ts';
import { validateUrlTarget } from '../security/ssrfGuard.ts';
import type {
  RedirectHop,
  RedirectNormalizedResult,
  RedirectVariantComparison,
  ScanAdvancedOptions,
  ScanExecutionResponse,
} from '../../shared/types.ts';

function asNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '' && Number.isFinite(Number(val))) {
    return Number(val);
  }
  return null;
}

async function traceVariantRedirects(startUrl: string, label: string): Promise<RedirectVariantComparison> {
  const visited = new Set<string>();
  let current = startUrl;
  let hopCount = 0;
  let hasLoop = false;
  let finalStatus: number | null = null;

  for (let i = 0; i < 6; i += 1) {
    if (visited.has(current)) {
      hasLoop = true;
      break;
    }
    visited.add(current);

    try {
      await validateUrlTarget(current, { allowIp: true });
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      const res = await fetch(current, {
        method: 'HEAD',
        redirect: 'manual',
        signal: controller.signal,
      });
      clearTimeout(timer);
      finalStatus = res.status;

      const location = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && location) {
        hopCount += 1;
        current = new URL(location, current).toString();
      } else {
        break;
      }
    } catch (err) {
      return {
        label,
        startUrl,
        finalUrl: current,
        hopCount,
        finalStatus,
        hasLoop,
        error: err instanceof Error ? err.message : 'Probe error',
      };
    }
  }

  return {
    label,
    startUrl,
    finalUrl: current,
    hopCount,
    finalStatus,
    hasLoop,
  };
}

export async function runRedirectScan(
  targetInput: unknown,
  options?: ScanAdvancedOptions
): Promise<ScanExecutionResponse> {
  const validated = await validateUrlTarget(targetInput, { allowIp: true });

  const gfResult = await callGeekflareEndpoint('/redirectcheck', {
    url: validated.url,
  });

  const data = gfResult.data;
  const rawChain =
    (Array.isArray(data.redirects) && data.redirects) ||
    (Array.isArray(data.chain) && data.chain) ||
    (Array.isArray(data.hops) && data.hops) ||
    (Array.isArray(data.result) && data.result) ||
    [];

  const chain: RedirectHop[] = rawChain.map((hop, idx) => {
    if (typeof hop === 'string') {
      return { step: idx + 1, url: hop, statusCode: null };
    }
    const obj = (hop && typeof hop === 'object' ? hop : {}) as Record<string, unknown>;
    return {
      step: idx + 1,
      url: String(obj.url ?? obj.from ?? obj.location ?? ''),
      statusCode: asNumber(obj.statusCode ?? obj.status ?? obj.code),
      location:
        typeof obj.location === 'string'
          ? obj.location
          : typeof obj.to === 'string'
          ? obj.to
          : undefined,
      durationMs: asNumber(obj.duration ?? obj.time ?? obj.responseTime),
    };
  });

  const finalUrl =
    (typeof data.finalUrl === 'string' && data.finalUrl) ||
    (typeof data.final_url === 'string' && data.final_url) ||
    (typeof data.destination === 'string' && data.destination) ||
    (chain.length > 0 ? chain[chain.length - 1].location || chain[chain.length - 1].url : validated.url);

  const seenUrls = new Set<string>();
  let detectedLoop = Boolean(data.hasLoop || data.loopDetected || data.redirectLoop);
  for (const hop of chain) {
    if (hop.url && seenUrls.has(hop.url)) {
      detectedLoop = true;
    }
    if (hop.url) seenUrls.add(hop.url);
  }

  const redirectCount =
    asNumber(data.redirectCount ?? data.totalRedirects) ??
    Math.max(
      0,
      chain.filter((c) => (c.statusCode ?? 0) >= 300 && (c.statusCode ?? 0) < 400).length ||
        (chain.length > 1 ? chain.length - 1 : 0)
    );

  const permanentCount = chain.filter((c) => c.statusCode === 301 || c.statusCode === 308).length;
  const temporaryCount = chain.filter((c) => c.statusCode === 302 || c.statusCode === 307).length;
  const httpToHttpsEnforced =
    validated.url.startsWith('http://') ? finalUrl.startsWith('https://') : finalUrl.startsWith('https://');

  const errorDetails =
    typeof data.error === 'string'
      ? data.error
      : detectedLoop
      ? 'Redirect loop detected in hop chain.'
      : undefined;

  const finalHopStatus = chain.length > 0 ? chain[chain.length - 1].statusCode : asNumber(data.statusCode);
  const totalDurationMs = asNumber(data.totalTime ?? data.duration ?? data.responseTime) ?? gfResult.durationMs;

  let variantComparisons: RedirectVariantComparison[] | undefined;
  let wwwConsistency: string | undefined;

  if (options?.compareVariants) {
    const bareHost = validated.hostname.replace(/^www\./i, '');
    const variants = [
      { label: 'HTTP Apex', url: `http://${bareHost}` },
      { label: 'HTTPS Apex', url: `https://${bareHost}` },
      { label: 'HTTP WWW', url: `http://www.${bareHost}` },
      { label: 'HTTPS WWW', url: `https://www.${bareHost}` },
    ];
    variantComparisons = await Promise.all(variants.map((v) => traceVariantRedirects(v.url, v.label)));
    const uniqueFinals = new Set(
      variantComparisons.filter((v) => !v.error).map((v) => v.finalUrl.replace(/\/$/, '').toLowerCase())
    );
    wwwConsistency =
      uniqueFinals.size <= 1
        ? 'All reachable variants converge to a single canonical URL.'
        : `Variants diverge into ${uniqueFinals.size} distinct destinations.`;
  }

  const maxAllowedHops =
    typeof options?.maxHops === 'number' && options.maxHops >= 1 ? options.maxHops : 2;

  const normalized: RedirectNormalizedResult = {
    kind: 'redirect',
    originalUrl: validated.url,
    finalUrl,
    redirectCount,
    hasLoop: detectedLoop,
    totalDurationMs,
    httpToHttpsEnforced,
    permanentCount,
    temporaryCount,
    ...(wwwConsistency ? { wwwConsistency } : {}),
    ...(variantComparisons ? { variantComparisons } : {}),
    ...(errorDetails ? { errorDetails } : {}),
    chain,
  };

  const findingsCount =
    (detectedLoop ? 1 : 0) +
    (redirectCount > maxAllowedHops ? 1 : 0) +
    (temporaryCount > 0 ? 1 : 0);

  return {
    ok: true,
    tool: 'redirect',
    target: validated.url,
    timestamp: new Date().toISOString(),
    durationMs: gfResult.durationMs,
    creditsUsed: gfResult.creditsUsed,
    creditsRemaining: gfResult.creditsRemaining,
    httpStatus: finalHopStatus,
    apiStatus: gfResult.apiStatus,
    findingsCount,
    summary: detectedLoop
      ? `Redirect loop detected while tracing ${validated.url} (${redirectCount} hops).`
      : `Traced ${redirectCount} redirect${redirectCount === 1 ? '' : 's'} from ${validated.url} to ${finalUrl}.`,
    normalized,
    raw: gfResult.rawBody,
  };
}
