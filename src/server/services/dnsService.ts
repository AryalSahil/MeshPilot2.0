import dns from 'node:dns/promises';
import { Resolver } from 'node:dns/promises';
import net from 'node:net';
import { callGeekflareEndpoint } from '../lib/geekflareClient.ts';
import { isPrivateOrReservedIp, validateHostOrDomainTarget } from '../security/ssrfGuard.ts';
import type {
  DnsEmailAuthSummary,
  DnsNormalizedResult,
  DnsPropagationCheck,
  DnsRecordEntry,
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

function asString(val: unknown): string {
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (Array.isArray(val)) return val.map((v) => asString(v)).join(' ');
  if (val && typeof val === 'object') return JSON.stringify(val);
  return '';
}

function extractRecordsFromPayload(domain: string, data: Record<string, unknown>): DnsRecordEntry[] {
  const entries: DnsRecordEntry[] = [];
  const source =
    data.records && typeof data.records === 'object' && !Array.isArray(data.records)
      ? (data.records as Record<string, unknown>)
      : data;

  const targetTypes = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS', 'SOA', 'PTR'];

  for (const recordType of targetTypes) {
    const rawList = source[recordType] ?? source[recordType.toLowerCase()];
    if (!rawList) continue;

    const list = Array.isArray(rawList) ? rawList : [rawList];
    for (const item of list) {
      if (typeof item === 'string') {
        entries.push({ type: recordType, hostname: domain, value: item, ttl: null });
        continue;
      }
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const ttl = asNumber(obj.ttl ?? obj.TTL);
      const hostname = asString(obj.name ?? obj.hostname ?? obj.host ?? domain) || domain;

      if (recordType === 'MX') {
        const exchange = asString(obj.exchange ?? obj.value ?? obj.target ?? obj.server ?? obj.data);
        const priority = asNumber(obj.priority ?? obj.preference);
        entries.push({
          type: 'MX',
          hostname,
          value: priority !== null ? `${priority} ${exchange}` : exchange,
          ttl,
          priority,
        });
      } else if (recordType === 'SOA') {
        const nsname = asString(obj.nsname ?? obj.mname ?? obj.primary ?? '');
        const hostmaster = asString(obj.hostmaster ?? obj.rname ?? '');
        const serial = asString(obj.serial ?? '');
        const summary = [nsname, hostmaster, serial ? `serial=${serial}` : '']
          .filter(Boolean)
          .join(' · ');
        entries.push({
          type: 'SOA',
          hostname,
          value: summary || JSON.stringify(obj),
          ttl,
        });
      } else if (recordType === 'TXT') {
        const val = asString(obj.entries ?? obj.value ?? obj.data ?? obj.txt ?? obj.address);
        entries.push({
          type: 'TXT',
          hostname,
          value: val,
          ttl,
        });
      } else {
        const val = asString(
          obj.address ?? obj.value ?? obj.server ?? obj.target ?? obj.cname ?? obj.ns ?? obj.data ?? obj.ptr
        );
        if (val) {
          entries.push({
            type: recordType,
            hostname,
            value: val,
            ttl,
          });
        }
      }
    }
  }

  return entries;
}

async function resolveTxtSafe(hostname: string): Promise<string[]> {
  try {
    const chunks = await Promise.race([
      dns.resolveTxt(hostname),
      new Promise<string[][]>((_, rej) => setTimeout(() => rej(new Error('DNS TXT timeout')), 3000)),
    ]);
    return chunks.map((parts) => parts.join(''));
  } catch {
    return [];
  }
}

async function runPropagationChecks(domain: string): Promise<DnsPropagationCheck[]> {
  const resolvers = [
    { name: 'Cloudflare DNS', ip: '1.1.1.1' },
    { name: 'Google Public DNS', ip: '8.8.8.8' },
    { name: 'Quad9 DNS', ip: '9.9.9.9' },
  ];

  return Promise.all(
    resolvers.map(async (r) => {
      const resolver = new Resolver();
      resolver.setServers([r.ip]);
      const start = Date.now();
      try {
        const ips = await Promise.race([
          resolver.resolve4(domain),
          new Promise<string[]>((_, rej) => setTimeout(() => rej(new Error('Resolver timeout')), 3500)),
        ]);
        return {
          resolver: r.name,
          resolverIp: r.ip,
          records: ips.filter((ip) => !isPrivateOrReservedIp(ip)),
          latencyMs: Date.now() - start,
          status: 'ok' as const,
        };
      } catch (err) {
        return {
          resolver: r.name,
          resolverIp: r.ip,
          records: [],
          latencyMs: Date.now() - start,
          status: 'error' as const,
          error: err instanceof Error ? err.message : 'Query failed',
        };
      }
    })
  );
}

export async function runDnsScan(
  targetInput: unknown,
  options?: ScanAdvancedOptions
): Promise<ScanExecutionResponse> {
  const validated = await validateHostOrDomainTarget(targetInput, { allowIp: false });

  const gfResult = await callGeekflareEndpoint('/dnsrecord', {
    url: validated.hostname,
  });

  const records = extractRecordsFromPayload(validated.hostname, gfResult.data);

  // Optional PTR lookup on returned public A/AAAA IPs
  if (options?.checkPtr) {
    const ipsToCheck = records
      .filter((r) => (r.type === 'A' || r.type === 'AAAA') && net.isIP(r.value) !== 0 && !isPrivateOrReservedIp(r.value))
      .slice(0, 4);
    await Promise.all(
      ipsToCheck.map(async (rec) => {
        try {
          const ptrs = await Promise.race([
            dns.reverse(rec.value),
            new Promise<string[]>((_, rej) => setTimeout(() => rej(new Error('PTR timeout')), 2500)),
          ]);
          for (const ptr of ptrs) {
            records.push({
              type: 'PTR',
              hostname: rec.value,
              value: ptr,
              ttl: null,
            });
          }
        } catch {
          // PTR often unconfigured; silently skip
        }
      })
    );
  }

  // DMARC lookup on _dmarc.<domain>
  const dmarcHost = `_dmarc.${validated.hostname}`;
  const dmarcTxts = await resolveTxtSafe(dmarcHost);
  const dmarcMatch = dmarcTxts.find((t) => /v=DMARC1/i.test(t));
  if (dmarcMatch && !records.some((r) => r.hostname === dmarcHost && /v=DMARC1/i.test(r.value))) {
    records.push({
      type: 'TXT',
      hostname: dmarcHost,
      value: dmarcMatch,
      ttl: null,
    });
  }

  // Optional DKIM selector check
  const selector =
    typeof options?.dkimSelector === 'string' && /^[a-zA-Z0-9._-]{1,63}$/.test(options.dkimSelector.trim())
      ? options.dkimSelector.trim()
      : '';
  let dkimRecord: string | undefined;
  if (selector) {
    const dkimHost = `${selector}._domainkey.${validated.hostname}`;
    const dkimTxts = await resolveTxtSafe(dkimHost);
    dkimRecord = dkimTxts.find((t) => /v=DKIM1|p=/i.test(t)) || dkimTxts[0];
    if (dkimRecord) {
      records.push({
        type: 'TXT',
        hostname: dkimHost,
        value: dkimRecord,
        ttl: null,
      });
    }
  }

  // Optional DNS propagation check
  const propagationChecks = options?.checkPropagation
    ? await runPropagationChecks(validated.hostname)
    : undefined;

  const countsByType: Record<string, number> = {};
  const seenKeys = new Set<string>();
  let duplicateRecordsCount = 0;

  for (const r of records) {
    countsByType[r.type] = (countsByType[r.type] ?? 0) + 1;
    const key = `${r.type}|${r.hostname.toLowerCase()}|${r.value.trim()}`;
    if (seenKeys.has(key)) duplicateRecordsCount += 1;
    seenKeys.add(key);
  }

  const ttls = records
    .map((r) => r.ttl)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0);

  const ttlSummary = {
    minTtl: ttls.length > 0 ? Math.min(...ttls) : null,
    maxTtl: ttls.length > 0 ? Math.max(...ttls) : null,
    avgTtl: ttls.length > 0 ? Math.round(ttls.reduce((a, b) => a + b, 0) / ttls.length) : null,
  };

  const spfRecord = records.find((r) => r.type === 'TXT' && /v=spf1/i.test(r.value))?.value;
  const dmarcPolicyMatch = dmarcMatch?.match(/\bp=([a-z]+)/i);

  const emailSecurity: DnsEmailAuthSummary = {
    spfPresent: Boolean(spfRecord),
    ...(spfRecord ? { spfRecord } : {}),
    dmarcPresent: Boolean(dmarcMatch),
    ...(dmarcMatch ? { dmarcRecord: dmarcMatch } : {}),
    ...(dmarcPolicyMatch ? { dmarcPolicy: dmarcPolicyMatch[1].toLowerCase() } : {}),
    dkimChecked: Boolean(selector),
    ...(selector ? { dkimSelector: selector, dkimPresent: Boolean(dkimRecord) } : {}),
    ...(dkimRecord ? { dkimRecord } : {}),
    mxCount: countsByType.MX ?? 0,
  };

  const nameservers = records.filter((r) => r.type === 'NS').map((r) => r.value);

  const normalized: DnsNormalizedResult = {
    kind: 'dns',
    domain: validated.hostname,
    totalRecords: records.length,
    countsByType,
    records,
    nameservers,
    ttlSummary,
    emailSecurity,
    ...(propagationChecks ? { propagationChecks } : {}),
    duplicateRecordsCount,
  };

  const issueCount =
    (records.length === 0 ? 1 : 0) +
    (!emailSecurity.spfPresent ? 1 : 0) +
    (!emailSecurity.dmarcPresent ? 1 : 0) +
    duplicateRecordsCount;

  return {
    ok: true,
    tool: 'dns',
    target: validated.hostname,
    timestamp: new Date().toISOString(),
    durationMs: gfResult.durationMs,
    creditsUsed: gfResult.creditsUsed,
    creditsRemaining: gfResult.creditsRemaining,
    httpStatus: gfResult.apiCode,
    apiStatus: gfResult.apiStatus,
    findingsCount: issueCount,
    summary:
      records.length > 0
        ? `Retrieved ${records.length} DNS records across ${Object.keys(countsByType).length} record types for ${validated.hostname}.`
        : `No standard DNS records returned for ${validated.hostname}.`,
    normalized,
    raw: gfResult.rawBody,
  };
}
