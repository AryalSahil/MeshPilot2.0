import dns from 'node:dns/promises';
import net from 'node:net';

export class TargetValidationError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'TargetValidationError';
    this.statusCode = statusCode;
  }
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
  'instance-data',
]);

const BLOCKED_SUFFIXES = [
  '.local',
  '.internal',
  '.localhost',
  '.lan',
  '.home',
  '.corp',
  '.arpa',
  '.localdomain',
];

function ipv4ToInt(ip: string): number {
  const parts = ip.split('.').map((p) => Number(p));
  return (((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]) >>> 0;
}

function inCidr4(ip: string, base: string, maskBits: number): boolean {
  const ipNum = ipv4ToInt(ip);
  const baseNum = ipv4ToInt(base);
  const mask = maskBits === 0 ? 0 : (~((1 << (32 - maskBits)) - 1)) >>> 0;
  return (ipNum & mask) === (baseNum & mask);
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase();

  // Strip IPv6 zone index if present
  const cleaned = ip.split('%')[0];

  if (net.isIPv4(cleaned)) {
    return (
      inCidr4(cleaned, '0.0.0.0', 8) || // Current network
      inCidr4(cleaned, '10.0.0.0', 8) || // Private RFC1918
      inCidr4(cleaned, '100.64.0.0', 10) || // Shared CGNAT RFC6598
      inCidr4(cleaned, '127.0.0.0', 8) || // Loopback
      inCidr4(cleaned, '169.254.0.0', 16) || // Link-local / Cloud Metadata
      inCidr4(cleaned, '172.16.0.0', 12) || // Private RFC1918
      inCidr4(cleaned, '192.0.0.0', 24) || // IETF protocol assignments
      inCidr4(cleaned, '192.0.2.0', 24) || // TEST-NET-1
      inCidr4(cleaned, '192.168.0.0', 16) || // Private RFC1918
      inCidr4(cleaned, '198.18.0.0', 15) || // Benchmarking
      inCidr4(cleaned, '198.51.100.0', 24) || // TEST-NET-2
      inCidr4(cleaned, '203.0.113.0', 24) || // TEST-NET-3
      inCidr4(cleaned, '224.0.0.0', 4) || // Multicast
      inCidr4(cleaned, '240.0.0.0', 4) // Reserved / Broadcast
    );
  }

  if (net.isIPv6(cleaned)) {
    if (cleaned === '::' || cleaned === '::1' || cleaned === '0:0:0:0:0:0:0:1' || cleaned === '0:0:0:0:0:0:0:0') {
      return true;
    }
    // IPv4-mapped IPv6 e.g. ::ffff:127.0.0.1
    if (cleaned.startsWith('::ffff:')) {
      const mapped = cleaned.slice('::ffff:'.length);
      if (net.isIPv4(mapped)) {
        return isPrivateOrReservedIp(mapped);
      }
    }
    const firstHextet = parseInt(cleaned.split(':')[0] || '0', 16);
    // fc00::/7 (Unique local), fe80::/10 (Link-local), ff00::/8 (Multicast)
    if ((firstHextet & 0xfe00) === 0xfc00) return true;
    if ((firstHextet & 0xffc0) === 0xfe80) return true;
    if ((firstHextet & 0xff00) === 0xff00) return true;
    return false;
  }

  return true;
}

const DOMAIN_REGEX =
  /^(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$/;

function assertPublicHostname(hostname: string, allowIpLiteral: boolean): void {
  const normalized = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (!normalized || normalized.length > 253) {
    throw new TargetValidationError('Target hostname is empty or exceeds maximum length.');
  }

  if (BLOCKED_HOSTNAMES.has(normalized) || BLOCKED_SUFFIXES.some((s) => normalized.endsWith(s))) {
    throw new TargetValidationError(
      `Scanning internal, loopback, or reserved hostname "${normalized}" is blocked by SSRF policy.`,
      403
    );
  }

  const strippedIp = normalized.replace(/^\[|\]$/g, '');
  if (net.isIP(strippedIp) !== 0) {
    if (!allowIpLiteral) {
      throw new TargetValidationError('A valid public domain name is required for this diagnostic tool.');
    }
    if (isPrivateOrReservedIp(strippedIp)) {
      throw new TargetValidationError(
        `Scanning private, loopback, or reserved IP address "${strippedIp}" is blocked by SSRF policy.`,
        403
      );
    }
    return;
  }

  if (!DOMAIN_REGEX.test(normalized)) {
    throw new TargetValidationError(`"${hostname}" is not a valid public domain name or hostname.`);
  }
}

async function assertResolvedIpsArePublic(hostname: string): Promise<void> {
  const cleanHost = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (net.isIP(cleanHost) !== 0) {
    if (isPrivateOrReservedIp(cleanHost)) {
      throw new TargetValidationError(
        `Target IP "${cleanHost}" belongs to a private or restricted network range.`,
        403
      );
    }
    return;
  }

  try {
    const records = await dns.lookup(cleanHost, { all: true });
    for (const record of records) {
      if (isPrivateOrReservedIp(record.address)) {
        throw new TargetValidationError(
          `Target "${cleanHost}" resolves to a private or restricted network address (${record.address}) and is blocked.`,
          403
        );
      }
    }
  } catch (err) {
    if (err instanceof TargetValidationError) {
      throw err;
    }
    // If local DNS lookup fails (e.g., NXDOMAIN or transient resolver error), allow DNS tool to query Geekflare
    // or reject non-existent hosts? Allowing Geekflare to report NXDOMAIN on /dnsrecord is helpful;
    // for other tools, Geekflare itself will perform the remote check safely.
  }
}

export async function resolvePinnedPublicIp(hostname: string): Promise<string | null> {
  const cleanHost = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (net.isIP(cleanHost) !== 0) {
    if (isPrivateOrReservedIp(cleanHost)) {
      throw new TargetValidationError(
        `Target IP "${cleanHost}" belongs to a private or restricted network range.`,
        403
      );
    }
    return cleanHost;
  }

  try {
    const records = await dns.lookup(cleanHost, { all: true });
    for (const record of records) {
      if (isPrivateOrReservedIp(record.address)) {
        throw new TargetValidationError(
          `Target "${cleanHost}" resolves to a private or restricted network address (${record.address}) and is blocked.`,
          403
        );
      }
    }
    return records[0]?.address ?? null;
  } catch (err) {
    if (err instanceof TargetValidationError) {
      throw err;
    }
    return null;
  }
}

export interface ValidatedTarget {
  rawInput: string;
  hostname: string;
  url: string;
}

export async function validateUrlTarget(input: unknown, options?: { allowIp?: boolean }): Promise<ValidatedTarget> {
  if (typeof input !== 'string' || !input.trim()) {
    throw new TargetValidationError('Target URL is required.');
  }
  const trimmed = input.trim();
  if (trimmed.length > 512) {
    throw new TargetValidationError('Target URL exceeds maximum allowed length (512 characters).');
  }

  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new TargetValidationError('Invalid URL format. Provide a valid http:// or https:// URL.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new TargetValidationError('Only http:// and https:// protocols are permitted.', 403);
  }

  if (parsed.username || parsed.password) {
    throw new TargetValidationError('URLs with embedded credentials are not permitted.', 403);
  }

  assertPublicHostname(parsed.hostname, options?.allowIp ?? false);
  await assertResolvedIpsArePublic(parsed.hostname);

  return {
    rawInput: trimmed,
    hostname: parsed.hostname.toLowerCase(),
    url: parsed.toString(),
  };
}

export async function validateHostOrDomainTarget(
  input: unknown,
  options?: { allowIp?: boolean }
): Promise<ValidatedTarget> {
  if (typeof input !== 'string' || !input.trim()) {
    throw new TargetValidationError('Target domain or host is required.');
  }
  let trimmed = input.trim();
  if (trimmed.length > 255) {
    throw new TargetValidationError('Target domain exceeds maximum length (255 characters).');
  }

  // If user pasted a URL, extract hostname cleanly
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      trimmed = parsed.hostname;
    } catch {
      throw new TargetValidationError('Invalid domain or host format.');
    }
  } else {
    // Strip trailing path or port if mistakenly included
    trimmed = trimmed.split('/')[0].split('?')[0].split('#')[0];
  }

  const allowIp = options?.allowIp ?? false;
  assertPublicHostname(trimmed, allowIp);
  await assertResolvedIpsArePublic(trimmed);

  const normalizedHost = trimmed.toLowerCase().replace(/^\[|\]$/g, '');
  return {
    rawInput: input.trim(),
    hostname: normalizedHost,
    url: `https://${normalizedHost}`,
  };
}
