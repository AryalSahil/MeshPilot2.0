import { callGeekflareEndpoint } from '../lib/geekflareClient.ts';
import { validateUrlTarget } from '../security/ssrfGuard.ts';
import type {
  BrokenLinkEntry,
  BrokenLinkNormalizedResult,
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

function classifyScope(linkUrl: string, targetHost: string): 'internal' | 'external' {
  try {
    const u = new URL(linkUrl);
    const linkHost = u.hostname.toLowerCase().replace(/^www\./, '');
    const baseHost = targetHost.toLowerCase().replace(/^www\./, '');
    return linkHost === baseHost ? 'internal' : 'external';
  } catch {
    return linkUrl.startsWith('/') || linkUrl.startsWith('#') ? 'internal' : 'external';
  }
}

function classifyLinkError(
  statusCode: number | null,
  statusText: string,
  broken: boolean
): BrokenLinkEntry['errorCategory'] {
  if (/timeout|timed out|etimedout/i.test(statusText) || statusCode === 408) return 'timeout';
  if (statusCode !== null && statusCode >= 300 && statusCode < 400) return 'redirect';
  if (statusCode === 404 || statusCode === 410) return '404';
  if (statusCode === 403 || statusCode === 401) return '403';
  if (statusCode !== null && statusCode >= 500) return '5xx';
  if (broken || statusCode === 0 || (statusCode !== null && statusCode >= 400)) return 'unreachable';
  return 'ok';
}

export async function runBrokenLinkScan(
  targetInput: unknown,
  options?: ScanAdvancedOptions
): Promise<ScanExecutionResponse> {
  const validated = await validateUrlTarget(targetInput, { allowIp: false });

  const gfResult = await callGeekflareEndpoint(
    '/brokenlink',
    { url: validated.url },
    { timeoutMs: 45_000 }
  );

  const data = gfResult.data;
  const rawLinks =
    (Array.isArray(data.links) && data.links) ||
    (Array.isArray(data.results) && data.results) ||
    (Array.isArray(data.urls) && data.urls) ||
    [];

  const brokenListExplicit = Array.isArray(data.brokenLinks) ? data.brokenLinks : [];
  const workingListExplicit = Array.isArray(data.workingLinks) ? data.workingLinks : [];

  const combined = rawLinks.length > 0 ? rawLinks : [...brokenListExplicit, ...workingListExplicit];

  const links: BrokenLinkEntry[] = combined.map((item) => {
    const obj = (item && typeof item === 'object' ? item : { url: String(item) }) as Record<string, unknown>;
    const statusCode = asNumber(obj.statusCode ?? obj.status ?? obj.code);
    const statusText = String(
      obj.statusText ?? obj.reason ?? obj.message ?? (statusCode ? `HTTP ${statusCode}` : 'Unknown')
    );
    const broken =
      typeof obj.broken === 'boolean'
        ? obj.broken
        : statusCode !== null
        ? statusCode >= 400 || statusCode === 0
        : Boolean(obj.error);

    const destUrl = String(obj.url ?? obj.link ?? obj.href ?? obj.destination ?? '');
    const errorCategory = classifyLinkError(statusCode, statusText, broken);
    const redirected = errorCategory === 'redirect' || Boolean(obj.redirected);
    const timedOut = errorCategory === 'timeout';

    return {
      url: destUrl,
      statusCode,
      statusText,
      broken,
      sourcePage: String(obj.source ?? obj.sourcePage ?? obj.referrer ?? validated.url),
      linkType: typeof obj.type === 'string' ? obj.type : undefined,
      anchorText:
        typeof obj.anchorText === 'string'
          ? obj.anchorText
          : typeof obj.text === 'string'
          ? obj.text
          : undefined,
      scope: classifyScope(destUrl, validated.hostname),
      redirected,
      timedOut,
      errorCategory,
    };
  });

  const totalLinks = asNumber(data.totalLinks ?? data.total) ?? links.length;
  const brokenCount =
    typeof data.brokenCount === 'number'
      ? data.brokenCount
      : links.filter((l) => l.broken).length;
  const workingCount =
    typeof data.workingCount === 'number'
      ? data.workingCount
      : Math.max(0, totalLinks - brokenCount);

  const redirectedLinks = links.filter((l) => l.redirected).length;
  const inaccessibleLinks = links.filter((l) => l.timedOut || l.statusCode === 403 || l.statusCode === 0).length;
  const internalLinksCount = links.filter((l) => l.scope === 'internal').length;
  const externalLinksCount = links.filter((l) => l.scope === 'external').length;

  const errorDistribution: Record<string, number> = {};
  for (const link of links) {
    if (!link.broken && !link.redirected) continue;
    const cat = link.errorCategory || 'other';
    errorDistribution[cat] = (errorDistribution[cat] ?? 0) + 1;
  }

  const crawlDepthNote =
    options?.crawlDepth && options.crawlDepth > 1
      ? `Depth ${options.crawlDepth} requested; Geekflare /brokenlink inspects links discovered on the submitted target page.`
      : undefined;

  const normalized: BrokenLinkNormalizedResult = {
    kind: 'brokenlink',
    targetUrl: validated.url,
    totalLinks,
    workingLinks: workingCount,
    brokenLinks: brokenCount,
    redirectedLinks,
    inaccessibleLinks,
    internalLinksCount,
    externalLinksCount,
    errorDistribution,
    ...(crawlDepthNote ? { crawlDepthNote } : {}),
    links,
  };

  return {
    ok: true,
    tool: 'brokenlink',
    target: validated.url,
    timestamp: new Date().toISOString(),
    durationMs: gfResult.durationMs,
    creditsUsed: gfResult.creditsUsed,
    creditsRemaining: gfResult.creditsRemaining,
    httpStatus: gfResult.apiCode,
    apiStatus: gfResult.apiStatus,
    findingsCount: brokenCount,
    summary: `Checked ${totalLinks} links on ${validated.hostname}: ${workingCount} working, ${brokenCount} broken.`,
    normalized,
    raw: gfResult.rawBody,
  };
}
