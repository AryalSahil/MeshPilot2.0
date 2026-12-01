import tls from 'node:tls';
import { callGeekflareEndpoint } from '../lib/geekflareClient.ts';
import { resolvePinnedPublicIp, validateHostOrDomainTarget } from '../security/ssrfGuard.ts';
import type {
  ScanAdvancedOptions,
  ScanExecutionResponse,
  TlsCertificateChainEntry,
  TlsFinding,
  TlsNormalizedResult,
} from '../../shared/types.ts';

function extractTlsVersions(data: Record<string, unknown>): string[] {
  const versions: string[] = [];
  const candidates = [
    data.protocols,
    data.tlsVersions,
    data.supportedProtocols,
    data.sslVersions,
    data.protocol,
  ];

  for (const c of candidates) {
    if (Array.isArray(c)) {
      for (const item of c) {
        if (typeof item === 'string' && !versions.includes(item)) {
          versions.push(item);
        } else if (item && typeof item === 'object') {
          const obj = item as Record<string, unknown>;
          const name = String(obj.name ?? obj.version ?? obj.protocol ?? '');
          const supported = obj.supported ?? obj.enabled ?? true;
          if (name && supported && !versions.includes(name)) {
            versions.push(name);
          }
        }
      }
    } else if (c && typeof c === 'object') {
      for (const [k, v] of Object.entries(c as Record<string, unknown>)) {
        if (v === true || v === 'supported' || v === 'enabled') {
          versions.push(k);
        }
      }
    }
  }

  return versions;
}

function matchesSanPattern(hostname: string, pattern: string): boolean {
  const host = hostname.toLowerCase();
  const pat = pattern.toLowerCase().trim();
  if (host === pat) return true;
  if (pat.startsWith('*.')) {
    const suffix = pat.slice(2);
    const parts = host.split('.');
    if (parts.length >= 2) {
      const parent = parts.slice(1).join('.');
      return parent === suffix;
    }
  }
  return false;
}

interface LiveTlsInspection {
  sanNames: string[];
  hostnameMatch: boolean | null;
  negotiatedCipher: string | null;
  negotiatedProtocol: string | null;
  certificateChain: TlsCertificateChainEntry[];
}

async function inspectLiveTlsHandshake(
  pinnedIp: string,
  servername: string
): Promise<LiveTlsInspection | null> {
  return new Promise((resolve) => {
    const socket = tls.connect(
      {
        host: pinnedIp,
        port: 443,
        servername,
        rejectUnauthorized: false,
      },
      () => {
        try {
          const peer = socket.getPeerCertificate(true);
          const cipher = socket.getCipher();
          const protocol = socket.getProtocol();

          const sanNames: string[] = [];
          if (peer && typeof peer.subjectaltname === 'string') {
            for (const entry of peer.subjectaltname.split(',')) {
              const cleaned = entry.trim().replace(/^DNS:/i, '').replace(/^IP Address:/i, '').trim();
              if (cleaned && !sanNames.includes(cleaned)) {
                sanNames.push(cleaned);
              }
            }
          }

          let hostnameMatch: boolean | null = null;
          if (sanNames.length > 0) {
            hostnameMatch = sanNames.some((san) => matchesSanPattern(servername, san));
          } else if (peer?.subject?.CN) {
            const cn = Array.isArray(peer.subject.CN) ? peer.subject.CN[0] : peer.subject.CN;
            if (cn) hostnameMatch = matchesSanPattern(servername, String(cn));
          }

          const certificateChain: TlsCertificateChainEntry[] = [];
          const visited = new Set<string>();
          let cursor = peer as tls.DetailedPeerCertificate | undefined;
          let depth = 0;

          while (cursor && cursor.subject && depth < 6) {
            const fingerprint = cursor.fingerprint256 || cursor.fingerprint || `${depth}_${cursor.serialNumber}`;
            if (visited.has(fingerprint)) break;
            visited.add(fingerprint);

            const subj = cursor.subject.CN || cursor.subject.O || JSON.stringify(cursor.subject);
            const iss = cursor.issuer?.CN || cursor.issuer?.O || JSON.stringify(cursor.issuer || {});
            certificateChain.push({
              subject: Array.isArray(subj) ? subj.join(', ') : String(subj),
              issuer: Array.isArray(iss) ? iss.join(', ') : String(iss),
              validFrom: cursor.valid_from || null,
              validTo: cursor.valid_to || null,
            });

            if (!cursor.issuerCertificate || cursor.issuerCertificate === cursor) {
              break;
            }
            cursor = cursor.issuerCertificate;
            depth += 1;
          }

          socket.end();
          resolve({
            sanNames,
            hostnameMatch,
            negotiatedCipher: cipher?.name ? `${cipher.name}${cipher.version ? ` (${cipher.version})` : ''}` : null,
            negotiatedProtocol: protocol || null,
            certificateChain,
          });
        } catch {
          socket.destroy();
          resolve(null);
        }
      }
    );

    socket.setTimeout(4000, () => {
      socket.destroy();
      resolve(null);
    });
    socket.on('error', () => {
      socket.destroy();
      resolve(null);
    });
  });
}

export async function runTlsScan(
  targetInput: unknown,
  options?: ScanAdvancedOptions
): Promise<ScanExecutionResponse> {
  const validated = await validateHostOrDomainTarget(targetInput, { allowIp: false });

  const gfResult = await callGeekflareEndpoint('/tlsscan', {
    url: validated.url,
  });

  const data = gfResult.data;
  const cert =
    data.certificate && typeof data.certificate === 'object' && !Array.isArray(data.certificate)
      ? (data.certificate as Record<string, unknown>)
      : data;

  const issuerRaw = cert.issuer ?? data.issuer;
  let issuer: string | null = null;
  if (typeof issuerRaw === 'string') {
    issuer = issuerRaw;
  } else if (issuerRaw && typeof issuerRaw === 'object') {
    const issObj = issuerRaw as Record<string, unknown>;
    issuer =
      String(issObj.O ?? issObj.CN ?? issObj.organization ?? issObj.commonName ?? '') ||
      JSON.stringify(issObj);
  }

  const subjectRaw = cert.subject ?? data.subject;
  let subject: string | null = null;
  if (typeof subjectRaw === 'string') {
    subject = subjectRaw;
  } else if (subjectRaw && typeof subjectRaw === 'object') {
    const subObj = subjectRaw as Record<string, unknown>;
    subject = String(subObj.CN ?? subObj.commonName ?? validated.hostname);
  }

  const validFrom =
    typeof cert.valid_from === 'string'
      ? cert.valid_from
      : typeof cert.validFrom === 'string'
      ? cert.validFrom
      : typeof cert.notBefore === 'string'
      ? cert.notBefore
      : null;

  const validTo =
    typeof cert.valid_to === 'string'
      ? cert.valid_to
      : typeof cert.validTo === 'string'
      ? cert.validTo
      : typeof cert.notAfter === 'string'
      ? cert.notAfter
      : typeof cert.expiry === 'string'
      ? cert.expiry
      : null;

  let daysRemaining: number | null = null;
  if (validTo) {
    const expMs = Date.parse(validTo);
    if (!Number.isNaN(expMs)) {
      daysRemaining = Math.floor((expMs - Date.now()) / (1000 * 60 * 60 * 24));
    }
  }

  const validExplicit =
    typeof cert.valid === 'boolean'
      ? cert.valid
      : typeof data.valid === 'boolean'
      ? data.valid
      : typeof data.certificateValid === 'boolean'
      ? data.certificateValid
      : daysRemaining !== null
      ? daysRemaining > 0
      : null;

  const tlsVersions = extractTlsVersions(data);
  const findings: TlsFinding[] = [];
  const warnings: string[] = [];

  let liveInspection: LiveTlsInspection | null = null;
  if (options?.inspectChain !== false) {
    const pinnedIp = await resolvePinnedPublicIp(validated.hostname);
    if (pinnedIp) {
      liveInspection = await inspectLiveTlsHandshake(pinnedIp, validated.hostname);
    }
  }

  if (liveInspection?.negotiatedProtocol && !tlsVersions.includes(liveInspection.negotiatedProtocol)) {
    tlsVersions.push(liveInspection.negotiatedProtocol);
  }

  const sanNamesFromApi = Array.isArray(cert.subjectaltname)
    ? cert.subjectaltname.map(String)
    : typeof cert.subjectaltname === 'string'
    ? cert.subjectaltname.split(',').map((s) => s.trim().replace(/^DNS:/i, ''))
    : undefined;

  const sanNames = sanNamesFromApi?.length ? sanNamesFromApi : liveInspection?.sanNames;
  const hostnameMatch =
    typeof data.hostnameMatch === 'boolean'
      ? data.hostnameMatch
      : liveInspection?.hostnameMatch ?? null;

  const negotiatedCipher =
    (typeof data.cipher === 'string' && data.cipher) ||
    (typeof data.negotiatedCipher === 'string' && data.negotiatedCipher) ||
    liveInspection?.negotiatedCipher ||
    null;

  const certificateChain = liveInspection?.certificateChain;

  if (validExplicit === false) {
    findings.push({
      severity: 'critical',
      title: 'Invalid or Expired Certificate',
      detail: 'The server presented a TLS certificate that failed validity checks.',
    });
  }

  if (hostnameMatch === false) {
    const msg = `Presented certificate SAN list does not match ${validated.hostname}.`;
    warnings.push(msg);
    findings.push({
      severity: 'critical',
      title: 'Certificate Hostname Mismatch',
      detail: msg,
    });
  }

  if (daysRemaining !== null && daysRemaining <= 14) {
    const msg =
      daysRemaining <= 0
        ? `Certificate expired ${Math.abs(daysRemaining)} days ago.`
        : `Certificate expires in ${daysRemaining} day(s).`;
    warnings.push(msg);
    findings.push({
      severity: daysRemaining <= 0 ? 'critical' : 'warning',
      title: 'Certificate Expiration Window',
      detail: msg,
    });
  }

  const legacyVersions = tlsVersions.filter((v) => /ssl|1\.0|1\.1/i.test(v));
  if (legacyVersions.length > 0) {
    const msg = `Deprecated protocol(s) supported: ${legacyVersions.join(', ')}.`;
    warnings.push(msg);
    findings.push({
      severity: 'warning',
      title: 'Legacy TLS/SSL Protocols Enabled',
      detail: msg,
    });
  }

  if (Array.isArray(data.vulnerabilities)) {
    for (const vuln of data.vulnerabilities) {
      if (typeof vuln === 'string') {
        warnings.push(vuln);
        findings.push({ severity: 'warning', title: vuln, detail: vuln });
      } else if (vuln && typeof vuln === 'object') {
        const vObj = vuln as Record<string, unknown>;
        const vulnerable = vObj.vulnerable ?? vObj.detected ?? true;
        if (vulnerable) {
          const title = String(vObj.name ?? vObj.id ?? 'TLS Vulnerability');
          const detail = String(vObj.description ?? vObj.detail ?? title);
          warnings.push(`${title}: ${detail}`);
          findings.push({ severity: 'critical', title, detail });
        }
      }
    }
  }

  if (Array.isArray(data.warnings)) {
    for (const w of data.warnings) {
      if (typeof w === 'string' && !warnings.includes(w)) {
        warnings.push(w);
      }
    }
  }

  const normalized: TlsNormalizedResult = {
    kind: 'tls',
    target: validated.hostname,
    valid: validExplicit,
    issuer,
    subject,
    validFrom,
    validTo,
    daysRemaining,
    ...(hostnameMatch !== null ? { hostnameMatch } : {}),
    ...(sanNames && sanNames.length > 0 ? { sanNames } : {}),
    ...(negotiatedCipher ? { negotiatedCipher } : {}),
    tlsVersions,
    ...(certificateChain && certificateChain.length > 0 ? { certificateChain } : {}),
    findings,
    warnings,
  };

  return {
    ok: true,
    tool: 'tls',
    target: validated.hostname,
    timestamp: new Date().toISOString(),
    durationMs: gfResult.durationMs,
    creditsUsed: gfResult.creditsUsed,
    creditsRemaining: gfResult.creditsRemaining,
    httpStatus: gfResult.apiCode,
    apiStatus: gfResult.apiStatus,
    findingsCount: findings.length,
    summary:
      validExplicit === false
        ? `TLS certificate validation failed for ${validated.hostname} (${findings.length} finding(s)).`
        : `TLS scan completed for ${validated.hostname}${
            issuer ? ` · Issuer: ${issuer}` : ''
          }${daysRemaining !== null ? ` · ${daysRemaining}d remaining` : ''}.`,
    normalized,
    raw: gfResult.rawBody,
  };
}
