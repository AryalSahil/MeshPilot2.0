import { analyzeScanResult } from './analysisEngine.ts';
import type {
  BrokenLinkNormalizedResult,
  ComparisonDiffItem,
  DnsNormalizedResult,
  LoadTimeNormalizedResult,
  OpenPortNormalizedResult,
  PingNormalizedResult,
  RedirectNormalizedResult,
  ScanComparisonResult,
  ScanRecord,
  SiteStatusNormalizedResult,
  TlsNormalizedResult,
} from './types.ts';

function toTimestampMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof val === 'string') return Date.parse(val) || 0;
  if (typeof val === 'object') {
    const obj = val as { toMillis?: () => number; seconds?: number };
    if (typeof obj.toMillis === 'function') return obj.toMillis();
    if (typeof obj.seconds === 'number') return obj.seconds * 1000;
  }
  return 0;
}

function normalizeTargetKey(target: string): string {
  const trimmed = target.trim().toLowerCase();
  try {
    if (/^https?:\/\//i.test(trimmed)) {
      const u = new URL(trimmed);
      return `${u.hostname}${u.pathname === '/' ? '' : u.pathname}`;
    }
  } catch {
    // fallback
  }
  return trimmed.replace(/\/$/, '');
}

export function areSameComparisonTarget(a: ScanRecord, b: ScanRecord): boolean {
  return a.tool === b.tool && normalizeTargetKey(a.target) === normalizeTargetKey(b.target);
}

function numericDiff(
  label: string,
  prev: number | null | undefined,
  curr: number | null | undefined,
  unit: string,
  lowerIsBetter: boolean
): ComparisonDiffItem | null {
  if (prev === null || prev === undefined || curr === null || curr === undefined) return null;
  const delta = Math.round((curr - prev) * 10) / 10;
  let direction: ComparisonDiffItem['direction'] = 'unchanged';
  if (delta !== 0) {
    if (lowerIsBetter) direction = delta < 0 ? 'improved' : 'regressed';
    else direction = delta > 0 ? 'improved' : 'regressed';
  }
  const sign = delta > 0 ? '+' : '';
  return {
    field: label,
    previous: `${prev}${unit}`,
    current: `${curr}${unit} (${sign}${delta}${unit})`,
    direction,
  };
}

export function compareScanRecords(
  olderScan: ScanRecord,
  newerScan: ScanRecord
): ScanComparisonResult | null {
  const prevNorm = olderScan.results?.normalized;
  const currNorm = newerScan.results?.normalized;
  if (!prevNorm || !currNorm || prevNorm.kind !== currNorm.kind) {
    return null;
  }

  const prevAnalysis = analyzeScanResult(olderScan.tool, prevNorm);
  const currAnalysis = analyzeScanResult(newerScan.tool, currNorm);

  const prevIssueIds = new Set(prevAnalysis.findings.filter((f) => f.category !== 'informational').map((f) => f.id));
  const currIssueIds = new Set(currAnalysis.findings.filter((f) => f.category !== 'informational').map((f) => f.id));

  const newlyDetectedIssues = currAnalysis.findings.filter(
    (f) => f.category !== 'informational' && !prevIssueIds.has(f.id)
  );
  const resolvedIssues = prevAnalysis.findings.filter(
    (f) => f.category !== 'informational' && !currIssueIds.has(f.id)
  );

  const fieldChanges: ComparisonDiffItem[] = [];

  if (prevNorm.kind === 'dns' && currNorm.kind === 'dns') {
    const p = prevNorm as DnsNormalizedResult;
    const c = currNorm as DnsNormalizedResult;
    const countDiff = numericDiff('Total DNS Records', p.totalRecords, c.totalRecords, '', false);
    if (countDiff) fieldChanges.push(countDiff);

    const pSet = new Set(p.records.map((r) => `${r.type}|${r.hostname}|${r.value}`));
    const cSet = new Set(c.records.map((r) => `${r.type}|${r.hostname}|${r.value}`));
    const added = c.records.filter((r) => !pSet.has(`${r.type}|${r.hostname}|${r.value}`));
    const removed = p.records.filter((r) => !cSet.has(`${r.type}|${r.hostname}|${r.value}`));

    if (added.length > 0 || removed.length > 0) {
      fieldChanges.push({
        field: 'Changed DNS Records',
        previous: `${removed.length} removed`,
        current: `${added.length} added`,
        direction: 'changed',
      });
    } else {
      fieldChanges.push({
        field: 'DNS Record Set',
        previous: `${p.records.length} records`,
        current: `${c.records.length} records (identical)`,
        direction: 'unchanged',
      });
    }
  } else if (prevNorm.kind === 'status' && currNorm.kind === 'status') {
    const p = prevNorm as SiteStatusNormalizedResult;
    const c = currNorm as SiteStatusNormalizedResult;
    fieldChanges.push({
      field: 'Website Availability',
      previous: p.available ? 'Reachable' : 'Unavailable',
      current: c.available ? 'Reachable' : 'Unavailable',
      direction:
        p.available === c.available ? 'unchanged' : c.available ? 'improved' : 'regressed',
    });
    if (p.httpStatus !== null && c.httpStatus !== null) {
      fieldChanges.push({
        field: 'HTTP Status Code',
        previous: String(p.httpStatus),
        current: String(c.httpStatus),
        direction:
          p.httpStatus === c.httpStatus
            ? 'unchanged'
            : c.httpStatus < 400 && p.httpStatus >= 400
              ? 'improved'
              : c.httpStatus >= 400 && p.httpStatus < 400
                ? 'regressed'
                : 'changed',
      });
    }
    const rt = numericDiff('Response Time', p.responseTimeMs, c.responseTimeMs, ' ms', true);
    if (rt) fieldChanges.push(rt);
  } else if (prevNorm.kind === 'redirect' && currNorm.kind === 'redirect') {
    const p = prevNorm as RedirectNormalizedResult;
    const c = currNorm as RedirectNormalizedResult;
    const hops = numericDiff('Redirect Count', p.redirectCount, c.redirectCount, ' hop(s)', true);
    if (hops) fieldChanges.push(hops);
    fieldChanges.push({
      field: 'Final Destination URL',
      previous: p.finalUrl,
      current: c.finalUrl,
      direction: p.finalUrl === c.finalUrl ? 'unchanged' : 'changed',
    });
    fieldChanges.push({
      field: 'Redirect Loop',
      previous: p.hasLoop ? 'Detected' : 'None',
      current: c.hasLoop ? 'Detected' : 'None',
      direction: p.hasLoop === c.hasLoop ? 'unchanged' : c.hasLoop ? 'regressed' : 'improved',
    });
  } else if (prevNorm.kind === 'brokenlink' && currNorm.kind === 'brokenlink') {
    const p = prevNorm as BrokenLinkNormalizedResult;
    const c = currNorm as BrokenLinkNormalizedResult;
    const tot = numericDiff('Total Links Audited', p.totalLinks, c.totalLinks, '', false);
    if (tot) fieldChanges.push(tot);
    const brk = numericDiff('Broken Links', p.brokenLinks, c.brokenLinks, '', true);
    if (brk) fieldChanges.push(brk);

    const prevBrokenSet = new Set(p.links.filter((l) => l.broken).map((l) => l.url));
    const currBrokenSet = new Set(c.links.filter((l) => l.broken).map((l) => l.url));
    const newlyBroken = [...currBrokenSet].filter((u) => !prevBrokenSet.has(u));
    const fixedLinks = [...prevBrokenSet].filter((u) => !currBrokenSet.has(u));
    if (newlyBroken.length > 0 || fixedLinks.length > 0) {
      fieldChanges.push({
        field: 'Changed Broken URLs',
        previous: `${fixedLinks.length} fixed`,
        current: `${newlyBroken.length} newly broken`,
        direction: newlyBroken.length > fixedLinks.length ? 'regressed' : 'improved',
      });
    }
  } else if (prevNorm.kind === 'openport' && currNorm.kind === 'openport') {
    const p = prevNorm as OpenPortNormalizedResult;
    const c = currNorm as OpenPortNormalizedResult;
    const pSet = new Set(p.openPorts.map((x) => `${x.port}/${x.protocol}`));
    const cSet = new Set(c.openPorts.map((x) => `${x.port}/${x.protocol}`));
    const opened = [...cSet].filter((x) => !pSet.has(x));
    const closed = [...pSet].filter((x) => !cSet.has(x));
    const cnt = numericDiff('Open Ports Count', p.openPorts.length, c.openPorts.length, '', true);
    if (cnt) fieldChanges.push(cnt);
    fieldChanges.push({
      field: 'Exposed Port Changes',
      previous: closed.length > 0 ? `Closed: ${closed.join(', ')}` : 'None closed',
      current: opened.length > 0 ? `Newly open: ${opened.join(', ')}` : 'None added',
      direction: opened.length === 0 && closed.length === 0 ? 'unchanged' : 'changed',
    });
  } else if (prevNorm.kind === 'tls' && currNorm.kind === 'tls') {
    const p = prevNorm as TlsNormalizedResult;
    const c = currNorm as TlsNormalizedResult;
    if (p.valid !== null && c.valid !== null) {
      fieldChanges.push({
        field: 'Certificate Validity',
        previous: p.valid ? 'Valid' : 'Invalid',
        current: c.valid ? 'Valid' : 'Invalid',
        direction: p.valid === c.valid ? 'unchanged' : c.valid ? 'improved' : 'regressed',
      });
    }
    if (p.issuer && c.issuer) {
      fieldChanges.push({
        field: 'Certificate Issuer',
        previous: p.issuer,
        current: c.issuer,
        direction: p.issuer === c.issuer ? 'unchanged' : 'changed',
      });
    }
    const exp = numericDiff('Days Until Expiry', p.daysRemaining, c.daysRemaining, 'd', false);
    if (exp) fieldChanges.push(exp);
  } else if (prevNorm.kind === 'ping' && currNorm.kind === 'ping') {
    const p = prevNorm as PingNormalizedResult;
    const c = currNorm as PingNormalizedResult;
    fieldChanges.push({
      field: 'Host Reachability',
      previous: p.reachable ? 'Reachable' : 'Unreachable',
      current: c.reachable ? 'Reachable' : 'Unreachable',
      direction: p.reachable === c.reachable ? 'unchanged' : c.reachable ? 'improved' : 'regressed',
    });
    const avg = numericDiff('Average Latency', p.avgLatencyMs ?? p.responseTimeMs, c.avgLatencyMs ?? c.responseTimeMs, ' ms', true);
    if (avg) fieldChanges.push(avg);
    const loss = numericDiff('Packet Loss', p.packetLossPercent, c.packetLossPercent, '%', true);
    if (loss) fieldChanges.push(loss);
  } else if (prevNorm.kind === 'loadtime' && currNorm.kind === 'loadtime') {
    const p = prevNorm as LoadTimeNormalizedResult;
    const c = currNorm as LoadTimeNormalizedResult;
    const tot = numericDiff('Total Load Time', p.totalLoadTimeMs, c.totalLoadTimeMs, ' ms', true);
    if (tot) fieldChanges.push(tot);
    const dns = numericDiff('DNS Lookup Time', p.dnsLookupTimeMs, c.dnsLookupTimeMs, ' ms', true);
    if (dns) fieldChanges.push(dns);
    const ttfb = numericDiff('Server Response (TTFB)', p.serverResponseTimeMs, c.serverResponseTimeMs, ' ms', true);
    if (ttfb) fieldChanges.push(ttfb);
    const dl = numericDiff('Download Time', p.downloadTimeMs, c.downloadTimeMs, ' ms', true);
    if (dl) fieldChanges.push(dl);
  }

  return {
    tool: newerScan.tool,
    target: newerScan.target,
    previousScanId: olderScan.id,
    currentScanId: newerScan.id,
    previousTimestamp: toTimestampMs(olderScan.createdAt),
    currentTimestamp: toTimestampMs(newerScan.createdAt),
    newlyDetectedIssues,
    resolvedIssues,
    fieldChanges,
    summaryNote: `Compared ${fieldChanges.length} shared metric(s): ${newlyDetectedIssues.length} newly detected issue(s), ${resolvedIssues.length} resolved issue(s).`,
  };
}
