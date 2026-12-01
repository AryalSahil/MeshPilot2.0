import net from 'node:net';
import { callGeekflareEndpoint } from '../lib/geekflareClient.ts';
import {
  resolvePinnedPublicIp,
  TargetValidationError,
  validateHostOrDomainTarget,
} from '../security/ssrfGuard.ts';
import type {
  OpenPortEntry,
  OpenPortNormalizedResult,
  ScanAdvancedOptions,
  ScanExecutionResponse,
} from '../../shared/types.ts';

const WELL_KNOWN_PORTS: Record<number, string> = {
  21: 'FTP',
  22: 'SSH',
  23: 'Telnet',
  25: 'SMTP',
  53: 'DNS',
  80: 'HTTP',
  110: 'POP3',
  143: 'IMAP',
  443: 'HTTPS',
  465: 'SMTPS',
  587: 'SMTP Submission',
  993: 'IMAPS',
  995: 'POP3S',
  1433: 'MSSQL',
  3306: 'MySQL',
  3389: 'RDP',
  5432: 'PostgreSQL',
  5900: 'VNC',
  6379: 'Redis',
  8080: 'HTTP Alt',
  8443: 'HTTPS Alt',
  27017: 'MongoDB',
};

const WEB_PORTS = new Set([80, 443, 8000, 8080, 8443]);
const ADMIN_PORTS = new Set([21, 22, 23, 3389, 5900]);
const DB_PORTS = new Set([1433, 3306, 5432, 6379, 27017]);
const MAIL_PORTS = new Set([25, 110, 143, 465, 587, 993, 995]);
const ELEVATED_CAUTION_PORTS = new Set([21, 23, 25, 110, 143, 8080]);

function classifyPort(port: number): {
  category: OpenPortEntry['category'];
  exposureLevel: OpenPortEntry['exposureLevel'];
} {
  if (WEB_PORTS.has(port)) {
    return {
      category: 'Web',
      exposureLevel: port === 8080 ? 'Elevated Caution' : 'Standard Public',
    };
  }
  if (ADMIN_PORTS.has(port)) {
    return {
      category: 'Remote Admin',
      exposureLevel: 'Sensitive Administrative',
    };
  }
  if (DB_PORTS.has(port)) {
    return {
      category: 'Database',
      exposureLevel: 'Sensitive Administrative',
    };
  }
  if (MAIL_PORTS.has(port)) {
    return {
      category: 'Mail',
      exposureLevel: ELEVATED_CAUTION_PORTS.has(port) ? 'Elevated Caution' : 'Standard Public',
    };
  }
  return {
    category: 'Network / Other',
    exposureLevel: 'Informational',
  };
}

function parseCustomPorts(raw?: string): number[] {
  if (!raw || typeof raw !== 'string') return [];
  const seen = new Set<number>();
  const ports: number[] = [];
  for (const part of raw.split(/[\s,;]+/)) {
    if (!part) continue;
    if (!/^\d+$/.test(part)) continue;
    const num = Number(part);
    if (Number.isInteger(num) && num >= 1 && num <= 65535 && !seen.has(num)) {
      seen.add(num);
      ports.push(num);
      if (ports.length >= 15) break;
    }
  }
  return ports;
}

async function probeTcpPort(ip: string, port: number): Promise<'open' | 'closed' | 'filtered'> {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: ip, port });
    let settled = false;
    const finish = (state: 'open' | 'closed' | 'filtered') => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(state);
    };

    socket.setTimeout(1500, () => finish('filtered'));
    socket.on('connect', () => finish('open'));
    socket.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'ECONNREFUSED') {
        finish('closed');
      } else {
        finish('filtered');
      }
    });
  });
}

export async function runPortScan(
  targetInput: unknown,
  authorizationConfirmed: unknown,
  options?: ScanAdvancedOptions
): Promise<ScanExecutionResponse> {
  if (authorizationConfirmed !== true) {
    throw new TargetValidationError(
      'Explicit authorization confirmation is required before running an Open Port Scan. Only scan systems you own or have permission to test.',
      403
    );
  }

  const startedAt = Date.now();
  const validated = await validateHostOrDomainTarget(targetInput, { allowIp: true });

  const gfResult = await callGeekflareEndpoint('/openport', {
    url: validated.hostname,
  });

  const data = gfResult.data;
  const rawOpenPorts =
    (Array.isArray(data.openPorts) && data.openPorts) ||
    (Array.isArray(data.ports) && data.ports) ||
    (Array.isArray(data.open) && data.open) ||
    [];

  const openPorts: OpenPortEntry[] = rawOpenPorts
    .map((entry): OpenPortEntry | null => {
      if (typeof entry === 'number') {
        const cls = classifyPort(entry);
        return {
          port: entry,
          protocol: 'TCP',
          service: WELL_KNOWN_PORTS[entry] ?? 'Unknown',
          state: 'open',
          ...cls,
        };
      }
      if (typeof entry === 'string' && /^\d+$/.test(entry.trim())) {
        const portNum = Number(entry.trim());
        const cls = classifyPort(portNum);
        return {
          port: portNum,
          protocol: 'TCP',
          service: WELL_KNOWN_PORTS[portNum] ?? 'Unknown',
          state: 'open',
          ...cls,
        };
      }
      if (entry && typeof entry === 'object') {
        const obj = entry as Record<string, unknown>;
        const portNum = Number(obj.port ?? obj.portNumber);
        if (!Number.isFinite(portNum)) return null;
        const cls = classifyPort(portNum);
        return {
          port: portNum,
          protocol: String(obj.protocol ?? 'TCP').toUpperCase(),
          service: String(obj.service ?? obj.name ?? WELL_KNOWN_PORTS[portNum] ?? 'Unknown'),
          state: String(obj.state ?? obj.status ?? 'open').toLowerCase(),
          ...cls,
        };
      }
      return null;
    })
    .filter((p): p is OpenPortEntry => p !== null);

  const customPortList = parseCustomPorts(options?.customPorts);
  let customPortsChecked: OpenPortEntry[] | undefined;
  const pinnedIp = await resolvePinnedPublicIp(validated.hostname);

  if (customPortList.length > 0 && pinnedIp) {
    const probed = await Promise.all(
      customPortList.map(async (portNum) => {
        const state = await probeTcpPort(pinnedIp, portNum);
        const cls = classifyPort(portNum);
        return {
          port: portNum,
          protocol: 'TCP',
          service: WELL_KNOWN_PORTS[portNum] ?? 'Custom Port',
          state,
          ...cls,
        } satisfies OpenPortEntry;
      })
    );
    customPortsChecked = probed;

    for (const p of probed) {
      if (p.state === 'open' && !openPorts.some((existing) => existing.port === p.port)) {
        openPorts.push(p);
      }
    }
  }

  openPorts.sort((a, b) => a.port - b.port);

  const scannedPortsCount =
    typeof data.scannedPorts === 'number'
      ? data.scannedPorts
      : typeof data.totalScanned === 'number'
      ? data.totalScanned
      : customPortsChecked
      ? customPortsChecked.length
      : null;

  const sensitiveCount = openPorts.filter(
    (p) => p.exposureLevel === 'Sensitive Administrative'
  ).length;

  const resolvedIp =
    (typeof data.host === 'string' && data.host) ||
    (typeof data.ip === 'string' && data.ip) ||
    pinnedIp ||
    undefined;

  const scanDurationMs = Date.now() - startedAt;
  const hostReachable = Boolean(resolvedIp) || openPorts.length > 0;

  const normalized: OpenPortNormalizedResult = {
    kind: 'openport',
    target: validated.hostname,
    resolvedIp,
    scannedPortsCount,
    openPorts,
    ...(customPortsChecked ? { customPortsChecked } : {}),
    scanStatus: gfResult.apiStatus || 'completed',
    scanDurationMs,
    hostReachable,
  };

  return {
    ok: true,
    tool: 'openport',
    target: validated.hostname,
    timestamp: new Date().toISOString(),
    durationMs: gfResult.durationMs,
    creditsUsed: gfResult.creditsUsed,
    creditsRemaining: gfResult.creditsRemaining,
    httpStatus: gfResult.apiCode,
    apiStatus: gfResult.apiStatus,
    findingsCount: sensitiveCount > 0 ? sensitiveCount : openPorts.length,
    summary: `Detected ${openPorts.length} open TCP port${openPorts.length === 1 ? '' : 's'} on ${validated.hostname}${
      sensitiveCount > 0
        ? ` (${sensitiveCount} administrative/database service port${sensitiveCount === 1 ? '' : 's'} reachable)`
        : ''
    }.`,
    normalized,
    raw: gfResult.rawBody,
  };
}
