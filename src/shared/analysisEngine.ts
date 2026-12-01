import type {
  AnalysisFinding,
  BrokenLinkNormalizedResult,
  DnsNormalizedResult,
  LoadTimeNormalizedResult,
  NormalizedScanResult,
  OpenPortNormalizedResult,
  PingNormalizedResult,
  RedirectNormalizedResult,
  ScanAnalysisSummary,
  ScanToolId,
  SiteStatusNormalizedResult,
  TlsNormalizedResult,
} from './types.ts';

function computeAssessment(findings: AnalysisFinding[]): ScanAnalysisSummary['overallAssessment'] {
  if (findings.some((f) => f.severity === 'critical')) return 'Critical Issues Detected';
  if (findings.some((f) => f.severity === 'high')) return 'Action Required';
  if (findings.some((f) => f.severity === 'medium' || f.severity === 'low')) {
    return 'Attention Recommended';
  }
  if (findings.some((f) => f.category === 'informational')) {
    return 'Healthy / Nominal';
  }
  return 'Healthy / Nominal';
}

function dedupeRecommendations(findings: AnalysisFinding[], fallback: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const f of findings) {
    if (f.recommendation && !seen.has(f.recommendation)) {
      seen.add(f.recommendation);
      out.push(f.recommendation);
    }
  }
  for (const rec of fallback) {
    if (!seen.has(rec)) {
      seen.add(rec);
      out.push(rec);
    }
  }
  return out;
}

function analyzeDns(data: DnsNormalizedResult): ScanAnalysisSummary {
  const findings: AnalysisFinding[] = [];
  const records = Array.isArray(data.records) ? data.records : [];
  const counts = data.countsByType ?? {};
  const aCount = counts.A ?? 0;
  const aaaaCount = counts.AAAA ?? 0;
  const nsCount = counts.NS ?? 0;
  const mxCount = counts.MX ?? 0;
  const soaCount = counts.SOA ?? 0;

  if (records.length === 0) {
    findings.push({
      id: 'dns-no-records',
      severity: 'high',
      category: 'confirmed',
      title: 'No DNS records returned',
      explanation: `No standard A, AAAA, CNAME, MX, TXT, NS, or SOA records were returned for ${data.domain}.`,
      impact: 'Domains without DNS records cannot resolve web traffic or route email.',
      recommendation: 'Verify domain registration status and confirm authoritative nameservers are delegated cleanly.',
      evidence: `Total records returned: 0 for ${data.domain}`,
    });
  } else {
    if (aCount === 0 && (counts.CNAME ?? 0) === 0) {
      findings.push({
        id: 'dns-missing-a',
        severity: 'medium',
        category: 'concern',
        title: 'No IPv4 A or CNAME record detected at apex',
        explanation: 'Neither an A record nor a CNAME record was found in the DNS lookup output.',
        impact: 'Visitors on IPv4-only networks may be unable to reach the root hostname unless served via an alias.',
        recommendation: 'Add an A record (or ANAME/ALIAS if using managed DNS) pointing to your edge server IPv4 address.',
        evidence: `A=${aCount}, CNAME=${counts.CNAME ?? 0}`,
      });
    }

    if (aaaaCount === 0) {
      findings.push({
        id: 'dns-missing-aaaa',
        severity: 'informational',
        category: 'informational',
        title: 'No IPv6 AAAA record configured',
        explanation: 'The domain resolves over IPv4 without an advertised IPv6 AAAA record.',
        impact: 'IPv6-native clients must traverse carrier NAT64/DNS64 translation rather than connecting natively.',
        recommendation: 'If your hosting provider or CDN supports IPv6, publish an AAAA record alongside your A record.',
        evidence: `AAAA=0 (A=${aCount})`,
      });
    }

    if (nsCount < 2) {
      findings.push({
        id: 'dns-ns-redundancy',
        severity: nsCount === 0 ? 'high' : 'medium',
        category: 'concern',
        title: 'Insufficient authoritative nameserver redundancy',
        explanation: `Only ${nsCount} NS record(s) were returned for ${data.domain}.`,
        impact: 'Relying on fewer than two diverse authoritative nameservers risks total domain resolution failure during maintenance or outage.',
        recommendation: 'Configure at least two geographically separated authoritative NS records.',
        evidence: `NS count=${nsCount}`,
      });
    }

    if (soaCount === 0) {
      findings.push({
        id: 'dns-missing-soa',
        severity: 'low',
        category: 'concern',
        title: 'SOA record not observed in response',
        explanation: 'No Start of Authority (SOA) record appeared in the returned record set.',
        impact: 'SOA defines zone serials and negative caching behavior for recursive resolvers.',
        recommendation: 'Verify authoritative zone configuration if inspecting an apex domain rather than a subdomain.',
        evidence: `SOA count=${soaCount}`,
      });
    }
  }

  const emailSec = data.emailSecurity;
  if (emailSec) {
    if (!emailSec.spfPresent) {
      findings.push({
        id: 'dns-missing-spf',
        severity: 'medium',
        category: 'confirmed',
        title: 'Missing SPF (Sender Policy Framework) TXT policy',
        explanation: `No valid v=spf1 TXT record was found on ${data.domain}.`,
        impact: 'Mail receivers cannot verify which mail servers are authorized to send email on behalf of your domain, increasing spoofing exposure.',
        recommendation: 'Publish a TXT record starting with "v=spf1" listing only legitimate outbound mail senders (or "v=spf1 -all" if the domain sends no email).',
        evidence: `SPF record present: false (MX records: ${mxCount})`,
      });
    } else if (emailSec.spfRecord && /\+all\b/i.test(emailSec.spfRecord)) {
      findings.push({
        id: 'dns-permissive-spf',
        severity: 'high',
        category: 'confirmed',
        title: 'Overly permissive SPF "+all" qualifier detected',
        explanation: 'The published SPF record ends with "+all", authorizing every IP on the internet to send mail for this domain.',
        impact: 'Neutralizes SPF spoofing protection completely.',
        recommendation: 'Replace "+all" with "~all" (softfail) or "-all" (hardfail) after verifying authorized senders.',
        evidence: emailSec.spfRecord,
      });
    }

    if (!emailSec.dmarcPresent) {
      findings.push({
        id: 'dns-missing-dmarc',
        severity: 'medium',
        category: 'confirmed',
        title: 'Missing DMARC policy (_dmarc TXT)',
        explanation: `No _dmarc.${data.domain} TXT policy starting with v=DMARC1 was detected.`,
        impact: 'Receivers lack policy guidance (none/quarantine/reject) and reporting instructions when SPF or DKIM alignment fails.',
        recommendation: 'Publish a _dmarc TXT record starting with "v=DMARC1; p=quarantine; rua=mailto:..." (or p=none initially for monitoring).',
        evidence: `DMARC present: false on _dmarc.${data.domain}`,
      });
    } else if (emailSec.dmarcPolicy === 'none') {
      findings.push({
        id: 'dns-dmarc-monitoring-only',
        severity: 'low',
        category: 'concern',
        title: 'DMARC policy is set to monitoring mode (p=none)',
        explanation: 'DMARC exists, but its enforcement policy is currently "p=none".',
        impact: 'Unauthenticated messages are logged in aggregate reports rather than quarantined or rejected.',
        recommendation: 'After reviewing DMARC aggregate reports for legitimate senders, transition gradually to p=quarantine and p=reject.',
        evidence: emailSec.dmarcRecord || 'p=none',
      });
    }

    if (emailSec.dkimChecked && emailSec.dkimPresent === false) {
      findings.push({
        id: 'dns-dkim-not-found',
        severity: 'low',
        category: 'concern',
        title: `DKIM record not found for selector "${emailSec.dkimSelector}"`,
        explanation: `No DKIM public key TXT record resolved at ${emailSec.dkimSelector}._domainkey.${data.domain}.`,
        impact: 'If your mail provider uses this selector, outgoing mail will lack cryptographic DKIM signatures.',
        recommendation: 'Confirm the active DKIM selector name in your mail provider settings and publish the corresponding TXT/CNAME key.',
        evidence: `Selector queried: ${emailSec.dkimSelector}._domainkey.${data.domain}`,
      });
    }
  }

  if ((data.duplicateRecordsCount ?? 0) > 0) {
    findings.push({
      id: 'dns-duplicate-records',
      severity: 'low',
      category: 'confirmed',
      title: `${data.duplicateRecordsCount} duplicate DNS record entry(s) observed`,
      explanation: 'Identical type/hostname/value entries appeared more than once in the lookup response.',
      impact: 'Duplicate TXT/SPF records can create ambiguity or exceed DNS lookup limits.',
      recommendation: 'Consolidate duplicate entries in your authoritative DNS zone.',
      evidence: `Duplicate record entries detected: ${data.duplicateRecordsCount}`,
    });
  }

  const spfCount = records.filter((r) => r.type === 'TXT' && /v=spf1/i.test(r.value)).length;
  if (spfCount > 1) {
    findings.push({
      id: 'dns-multiple-spf',
      severity: 'high',
      category: 'confirmed',
      title: 'Multiple SPF TXT records detected (RFC 7208 conflict)',
      explanation: `Found ${spfCount} separate v=spf1 TXT records. RFC 7208 permits at most one SPF record per hostname.`,
      impact: 'Receiving mail servers typically return a PermError and fail SPF evaluation.',
      recommendation: 'Merge all authorized mechanisms into a single v=spf1 TXT record.',
      evidence: `Count of v=spf1 TXT records: ${spfCount}`,
    });
  }

  if (data.ttlSummary?.minTtl !== null && data.ttlSummary?.minTtl !== undefined && data.ttlSummary.minTtl < 60) {
    findings.push({
      id: 'dns-low-ttl',
      severity: 'informational',
      category: 'informational',
      title: `Very low TTL detected (${data.ttlSummary.minTtl}s)`,
      explanation: 'One or more DNS records have a TTL below 60 seconds.',
      impact: 'Extremely low TTLs increase authoritative DNS query volume and client resolution latency, though useful right before a migration.',
      recommendation: 'Raise TTL to 300s–3600s once migrations complete unless fast failover is intentionally required.',
      evidence: `Min TTL=${data.ttlSummary.minTtl}s, Max TTL=${data.ttlSummary.maxTtl ?? '—'}s`,
    });
  }

  const assessment = computeAssessment(findings);
  return {
    tool: 'dns',
    target: data.domain,
    overallAssessment: assessment,
    executiveSummary: `DNS analysis inspected ${records.length} record(s) across ${Object.keys(counts).length} type(s) for ${data.domain}. Email authentication check: SPF ${
      emailSec?.spfPresent ? 'present' : 'missing'
    }, DMARC ${emailSec?.dmarcPresent ? 'present' : 'missing'}.`,
    findings,
    recommendations: dedupeRecommendations(findings, [
      'Maintain at least two diverse authoritative nameservers and periodically review TTL settings.',
    ]),
    limitations: [
      'DKIM records use provider-specific selectors; absence of a default selector does not prove DKIM is unconfigured under another custom selector.',
      'PTR reverse lookups reflect the IPv4/IPv6 addresses returned during this lookup and depend on upstream ISP/cloud PTR delegation.',
    ],
    confirmedCount: findings.filter((f) => f.category === 'confirmed').length,
    concernCount: findings.filter((f) => f.category === 'concern').length,
    technicalMetrics: [
      { label: 'Total Records', value: String(data.totalRecords ?? records.length) },
      { label: 'Nameservers (NS)', value: String(nsCount) },
      { label: 'MX Records', value: String(mxCount) },
      { label: 'SPF Policy', value: emailSec?.spfPresent ? 'Present' : 'Missing' },
      { label: 'DMARC Policy', value: emailSec?.dmarcPresent ? emailSec.dmarcPolicy || 'Present' : 'Missing' },
    ],
  };
}

function analyzeSiteStatus(data: SiteStatusNormalizedResult): ScanAnalysisSummary {
  const findings: AnalysisFinding[] = [];

  if (!data.available) {
    findings.push({
      id: 'status-unavailable',
      severity: 'critical',
      category: 'confirmed',
      title: 'Website endpoint unavailable',
      explanation: `The target ${data.url} did not return a reachable healthy response (${data.httpStatus ?? 'No HTTP code'} · ${data.reason}).`,
      impact: 'Users and API consumers attempting to reach this endpoint are experiencing downtime or connection failures.',
      recommendation: 'Check origin server health, reverse proxy logs, DNS resolution, and TLS listener configuration immediately.',
      evidence: data.errorDetails || `HTTP ${data.httpStatus ?? 'N/A'} · ${data.reason}`,
    });
  } else if (data.httpStatus !== null && data.httpStatus >= 400) {
    findings.push({
      id: 'status-http-error',
      severity: data.httpStatus >= 500 ? 'critical' : 'high',
      category: 'confirmed',
      title: `HTTP ${data.httpStatus} response returned`,
      explanation: `The server responded with HTTP ${data.httpStatus} (${data.reason}).`,
      impact: 'Client or server error responses indicate broken routing, authorization denials, or application failures.',
      recommendation: 'Inspect web server error logs and application routing rules for the requested URL.',
      evidence: `HTTP Status=${data.httpStatus}, Final URL=${data.finalUrl}`,
    });
  }

  if (data.responseTimeMs !== null && data.responseTimeMs >= 2000) {
    findings.push({
      id: 'status-slow-response',
      severity: data.responseTimeMs >= 4000 ? 'high' : 'medium',
      category: 'confirmed',
      title: `Elevated server response time (${data.responseTimeMs} ms)`,
      explanation: `Initial availability check completed in ${data.responseTimeMs} ms.`,
      impact: 'Slow initial HTTP responses degrade user experience and risk upstream health check timeouts.',
      recommendation: 'Profile backend execution time, database queries, and edge caching headers; run Load Time for stage breakdown.',
      evidence: `Response time=${data.responseTimeMs} ms`,
    });
  }

  if (data.sslAvailable === false) {
    findings.push({
      id: 'status-no-ssl',
      severity: 'high',
      category: 'confirmed',
      title: 'HTTPS / TLS listener unreachable or invalid on port 443',
      explanation: 'Probing HTTPS connectivity indicated TLS is unavailable or failed handshake.',
      impact: 'Visitors cannot establish encrypted connections, causing browser security warnings.',
      recommendation: 'Install a valid TLS certificate and enable HTTPS on port 443; verify with TLS Scan.',
      evidence: 'SSL availability probe returned false',
    });
  }

  if (data.redirectDetected && data.finalUrl !== data.url) {
    findings.push({
      id: 'status-redirected',
      severity: 'informational',
      category: 'informational',
      title: 'Endpoint redirected before serving final response',
      explanation: `Requested URL ${data.url} resolved to ${data.finalUrl}.`,
      impact: 'Expected for HTTP-to-HTTPS or apex canonicalization, but unnecessary extra hops add latency.',
      recommendation: 'Run Redirect Check if you want to inspect every hop and verify 301 canonical behavior.',
      evidence: `${data.url} -> ${data.finalUrl}`,
    });
  }

  if (data.protocolChecks && data.protocolChecks.length > 1) {
    const httpCheck = data.protocolChecks.find((p) => p.protocol === 'http');
    const httpsCheck = data.protocolChecks.find((p) => p.protocol === 'https');
    if (httpCheck?.available && httpsCheck?.available && !(httpCheck.redirectedTo || '').startsWith('https://')) {
      findings.push({
        id: 'status-http-no-redirect',
        severity: 'medium',
        category: 'concern',
        title: 'Plain HTTP served without explicit redirect to HTTPS',
        explanation: `HTTP probe (${httpCheck.url}) returned ${httpCheck.httpStatus ?? 'OK'} without a Location redirect to HTTPS.`,
        impact: 'Users typing the bare domain over HTTP may remain on unencrypted traffic.',
        recommendation: 'Configure a permanent 301/308 redirect from HTTP (port 80) to HTTPS (port 443).',
        evidence: `HTTP status=${httpCheck.httpStatus ?? 'N/A'}, redirect target=${httpCheck.redirectedTo ?? 'none'}`,
      });
    }
  }

  const assessment = computeAssessment(findings);
  return {
    tool: 'status',
    target: data.url,
    overallAssessment: assessment,
    executiveSummary: `${data.url} is currently ${data.available ? 'reachable' : 'unavailable'} (HTTP ${
      data.httpStatus ?? 'N/A'
    }, ${data.responseTimeMs !== null ? `${data.responseTimeMs} ms` : 'response time unmeasured'}).`,
    findings,
    recommendations: dedupeRecommendations(findings, [
      'Schedule periodic availability checks and verify HTTPS HSTS headers remain active.',
    ]),
    limitations: [
      'Site Status captures a point-in-time probe from the diagnostic runner rather than continuous 24/7 distributed pings.',
      'Exposed Server and Content-Type headers depend on origin server header policies.',
    ],
    confirmedCount: findings.filter((f) => f.category === 'confirmed').length,
    concernCount: findings.filter((f) => f.category === 'concern').length,
    technicalMetrics: [
      { label: 'Availability', value: data.available ? 'Reachable' : 'Unavailable' },
      { label: 'HTTP Status', value: data.httpStatus !== null ? String(data.httpStatus) : data.reason },
      { label: 'Response Time', value: data.responseTimeMs !== null ? `${data.responseTimeMs} ms` : '—' },
      { label: 'Final URL', value: data.finalUrl },
    ],
  };
}

function analyzeRedirect(data: RedirectNormalizedResult): ScanAnalysisSummary {
  const findings: AnalysisFinding[] = [];
  const chain = Array.isArray(data.chain) ? data.chain : [];

  if (data.hasLoop) {
    findings.push({
      id: 'redirect-loop',
      severity: 'critical',
      category: 'confirmed',
      title: 'Infinite redirect loop detected',
      explanation: 'A URL in the redirect chain repeated, creating a circular redirect loop.',
      impact: 'Browsers and crawlers abort loading with ERR_TOO_MANY_REDIRECTS, causing total site failure.',
      recommendation: 'Inspect reverse proxy, CDN SSL mode (e.g. Flexible vs Full Strict), and web server rewrite rules to break the cycle.',
      evidence: data.errorDetails || `Loop observed across ${chain.length} hops`,
    });
  }

  if (data.redirectCount > 2) {
    findings.push({
      id: 'redirect-long-chain',
      severity: 'medium',
      category: 'confirmed',
      title: `Multi-hop redirect chain (${data.redirectCount} redirects)`,
      explanation: `Resolving ${data.originalUrl} required ${data.redirectCount} sequential HTTP redirects before reaching ${data.finalUrl}.`,
      impact: 'Each extra redirect introduces an additional TCP/TLS/HTTP round trip, slowing First Contentful Paint and diluting search crawl efficiency.',
      recommendation: 'Collapse intermediate hops (e.g., redirect http://www directly to https://apex in a single 301 response).',
      evidence: `Redirect count=${data.redirectCount}; final=${data.finalUrl}`,
    });
  }

  const tempHops = chain.filter((h) => h.statusCode === 302 || h.statusCode === 307);
  if (tempHops.length > 0) {
    findings.push({
      id: 'redirect-temporary-codes',
      severity: 'low',
      category: 'concern',
      title: `Temporary redirect status (${tempHops.map((h) => h.statusCode).join(', ')}) used`,
      explanation: 'One or more hops returned a temporary 302 or 307 redirect instead of permanent 301/308.',
      impact: 'Search engines may continue indexing the non-canonical source URL rather than transferring link equity to the final URL.',
      recommendation: 'Use HTTP 301 or 308 for permanent domain, HTTPS, and www canonicalization rules.',
      evidence: `Temporary hops: ${tempHops.map((h) => `#${h.step} (${h.statusCode})`).join(', ')}`,
    });
  }

  if (data.originalUrl.startsWith('http://') && !data.finalUrl.startsWith('https://')) {
    findings.push({
      id: 'redirect-no-https-upgrade',
      severity: 'high',
      category: 'confirmed',
      title: 'HTTP request did not upgrade to HTTPS',
      explanation: `Tracing ${data.originalUrl} ended at ${data.finalUrl} without upgrading to HTTPS.`,
      impact: 'Plaintext HTTP traffic exposes session cookies and content to passive interception.',
      recommendation: 'Enforce automatic 301/308 redirection from all HTTP URLs to HTTPS.',
      evidence: `Original=${data.originalUrl} -> Final=${data.finalUrl}`,
    });
  }

  if (data.variantComparisons && data.variantComparisons.length > 1) {
    const finals = new Set(data.variantComparisons.map((v) => v.finalUrl.replace(/\/$/, '').toLowerCase()));
    if (finals.size > 1) {
      findings.push({
        id: 'redirect-inconsistent-canonical',
        severity: 'medium',
        category: 'concern',
        title: 'Inconsistent canonical destinations across HTTP/HTTPS/WWW variants',
        explanation: 'Different URL variants (apex vs www or http vs https) resolved to different final destinations.',
        impact: 'Split canonical URLs cause duplicate indexing and inconsistent cookie scopes.',
        recommendation: 'Standardize all domain variants (http, https, www, non-www) onto one canonical HTTPS destination.',
        evidence: Array.from(finals).join(' vs '),
      });
    }
  }

  const assessment = computeAssessment(findings);
  return {
    tool: 'redirect',
    target: data.originalUrl,
    overallAssessment: assessment,
    executiveSummary: data.hasLoop
      ? `Redirect loop detected while tracing ${data.originalUrl} (${data.redirectCount} hop(s)).`
      : `Traced ${data.redirectCount} redirect(s) from ${data.originalUrl} to ${data.finalUrl}.`,
    findings,
    recommendations: dedupeRecommendations(findings, [
      'Keep canonical redirects to a single 301/308 hop directly to your final HTTPS URL.',
    ]),
    limitations: [
      'Redirect Check evaluates server-side HTTP Location headers; client-side JavaScript or HTML meta-refresh redirects are not HTTP redirect hops.',
    ],
    confirmedCount: findings.filter((f) => f.category === 'confirmed').length,
    concernCount: findings.filter((f) => f.category === 'concern').length,
    technicalMetrics: [
      { label: 'Original URL', value: data.originalUrl },
      { label: 'Final Destination', value: data.finalUrl },
      { label: 'Total Redirects', value: String(data.redirectCount) },
      { label: 'Loop Detected', value: data.hasLoop ? 'Yes' : 'No' },
    ],
  };
}

function analyzeBrokenLinks(data: BrokenLinkNormalizedResult): ScanAnalysisSummary {
  const findings: AnalysisFinding[] = [];
  const links = Array.isArray(data.links) ? data.links : [];
  const broken = links.filter((l) => l.broken);
  const notFound = broken.filter((l) => l.statusCode === 404);
  const forbidden = broken.filter((l) => l.statusCode === 403);
  const serverErr = broken.filter((l) => l.statusCode !== null && l.statusCode >= 500);
  const timeouts = broken.filter((l) => l.timedOut || l.errorCategory === 'timeout' || l.statusCode === 0);

  if (notFound.length > 0) {
    findings.push({
      id: 'brokenlink-404',
      severity: notFound.length >= 5 ? 'high' : 'medium',
      category: 'confirmed',
      title: `${notFound.length} link(s) returning HTTP 404 Not Found`,
      explanation: 'Target pages linked from the scanned page do not exist at the referenced URL.',
      impact: 'Dead links frustrate visitors, break user journeys, and waste search engine crawl equity.',
      recommendation: 'Update broken href targets to valid destinations or add 301 redirects for moved content.',
      evidence: notFound.slice(0, 5).map((l) => l.url).join(', '),
    });
  }

  if (serverErr.length > 0) {
    findings.push({
      id: 'brokenlink-5xx',
      severity: 'high',
      category: 'confirmed',
      title: `${serverErr.length} link(s) returning 5xx server errors`,
      explanation: 'Destination URLs responded with HTTP 500-series server errors.',
      impact: 'Linked internal endpoints or upstream integrations are failing under request.',
      recommendation: 'Prioritize investigating internal 5xx endpoints before external links.',
      evidence: serverErr.slice(0, 5).map((l) => `${l.url} (${l.statusCode})`).join(', '),
    });
  }

  if (forbidden.length > 0) {
    findings.push({
      id: 'brokenlink-403',
      severity: 'low',
      category: 'concern',
      title: `${forbidden.length} link(s) returned HTTP 403 Forbidden`,
      explanation: 'Destination servers rejected automated HTTP checks with 403 Forbidden.',
      impact: 'Could indicate either genuinely restricted access or anti-bot WAF rules blocking automated link checkers.',
      recommendation: 'Manually verify 403 external links in a browser and replace any that genuinely deny public access.',
      evidence: forbidden.slice(0, 5).map((l) => l.url).join(', '),
    });
  }

  if (timeouts.length > 0) {
    findings.push({
      id: 'brokenlink-timeout',
      severity: 'medium',
      category: 'concern',
      title: `${timeouts.length} link(s) timed out or failed network connection`,
      explanation: 'Automated link requests did not receive a timely HTTP response.',
      impact: 'Visitors clicking these links may experience indefinite hangs or unreachable external domains.',
      recommendation: 'Remove or replace stale third-party domains that no longer resolve or respond.',
      evidence: timeouts.slice(0, 5).map((l) => l.url).join(', '),
    });
  }

  if (broken.length === 0 && data.brokenLinks > 0) {
    findings.push({
      id: 'brokenlink-summary-count',
      severity: 'medium',
      category: 'confirmed',
      title: `${data.brokenLinks} broken link(s) reported`,
      explanation: `Broken link probe flagged ${data.brokenLinks} non-working link(s) out of ${data.totalLinks}.`,
      impact: 'Dead links degrade user trust and navigation integrity.',
      recommendation: 'Inspect the detailed link table and repair or remove failing destinations.',
      evidence: `brokenLinks=${data.brokenLinks} / totalLinks=${data.totalLinks}`,
    });
  }

  const assessment = computeAssessment(findings);
  return {
    tool: 'brokenlink',
    target: data.targetUrl,
    overallAssessment: assessment,
    executiveSummary: `Audited ${data.totalLinks} link(s) on ${data.targetUrl}: ${data.workingLinks} working and ${data.brokenLinks} broken.`,
    findings,
    recommendations: dedupeRecommendations(findings, [
      'Re-run link audits after documentation updates, navigation edits, or CMS migrations.',
    ]),
    limitations: [
      'Some external sites return 403 or block automated HEAD/GET link checkers despite loading normally in interactive browsers.',
      'Coverage reflects links discovered by the Geekflare broken-link crawl on the target page.',
    ],
    confirmedCount: findings.filter((f) => f.category === 'confirmed').length,
    concernCount: findings.filter((f) => f.category === 'concern').length,
    technicalMetrics: [
      { label: 'Total Links Scanned', value: String(data.totalLinks) },
      { label: 'Working Links', value: String(data.workingLinks) },
      { label: 'Broken Links', value: String(data.brokenLinks) },
      { label: 'Internal / External', value: `${data.internalLinksCount ?? '—'} / ${data.externalLinksCount ?? '—'}` },
    ],
  };
}

const SENSITIVE_ADMIN_OR_DB_PORTS = new Set([21, 22, 23, 3306, 3389, 5432, 6379, 27017, 1433, 5900]);
const LEGACY_PLAINTEXT_PORTS = new Set([21, 23, 25, 110, 143]);

function analyzeOpenPorts(data: OpenPortNormalizedResult): ScanAnalysisSummary {
  const findings: AnalysisFinding[] = [];
  const openPorts = Array.isArray(data.openPorts) ? data.openPorts : [];

  const adminDb = openPorts.filter((p) => SENSITIVE_ADMIN_OR_DB_PORTS.has(p.port));
  const legacyPlain = openPorts.filter((p) => LEGACY_PLAINTEXT_PORTS.has(p.port));

  if (adminDb.length > 0) {
    findings.push({
      id: 'openport-sensitive-exposure',
      severity: 'medium',
      category: 'concern',
      title: `Sensitive administrative or database port(s) reachable publicly (${adminDb.map((p) => p.port).join(', ')})`,
      explanation: `TCP probe observed open responses on port(s) commonly associated with remote management or database services (${adminDb
        .map((p) => `${p.port}/${p.service}`)
        .join(', ')}). Note: an open port alone confirms network reachability, not a software vulnerability.`,
      impact: 'Exposing management or database ports to the entire public internet increases brute-force and credential-stuffing surface if not strictly firewall-restricted.',
      recommendation: 'Restrict administrative/database ports via VPN, SSH bastion, or IP allowlists rather than leaving them open to 0.0.0.0/0.',
      evidence: adminDb.map((p) => `Port ${p.port} (${p.protocol}) · ${p.service} · ${p.state}`).join('; '),
    });
  }

  if (legacyPlain.length > 0) {
    findings.push({
      id: 'openport-plaintext-services',
      severity: 'low',
      category: 'concern',
      title: `Legacy or unencrypted service port(s) open (${legacyPlain.map((p) => p.port).join(', ')})`,
      explanation: `Ports commonly assigned to plaintext protocols (${legacyPlain.map((p) => `${p.port}/${p.service}`).join(', ')}) accepted connections.`,
      impact: 'Plaintext protocols such as Telnet (23) or unencrypted FTP (21) risk credential exposure if used without TLS/SSH replacements.',
      recommendation: 'Verify whether these ports are intentionally required; disable unused services or migrate to encrypted alternatives (SFTP/SSH/STARTTLS).',
      evidence: legacyPlain.map((p) => `Port ${p.port} · ${p.service}`).join('; '),
    });
  }

  if (openPorts.length > 0 && adminDb.length === 0 && legacyPlain.length === 0) {
    findings.push({
      id: 'openport-standard-web',
      severity: 'informational',
      category: 'informational',
      title: `Standard public service port(s) open (${openPorts.map((p) => p.port).join(', ')})`,
      explanation: 'Detected open ports align with expected public-facing services (such as HTTP/HTTPS).',
      impact: 'Public web ports are expected for websites; keep underlying server software and TLS configurations patched.',
      recommendation: 'Periodically verify firewall rules match only intended public services.',
      evidence: openPorts.map((p) => `${p.port}/${p.service}`).join(', '),
    });
  }

  const assessment = computeAssessment(findings);
  return {
    tool: 'openport',
    target: data.target,
    overallAssessment: assessment,
    executiveSummary: `Authorized port scan for ${data.target} identified ${openPorts.length} open port(s)${
      data.resolvedIp ? ` on IP ${data.resolvedIp}` : ''
    }. Open port visibility reflects network reachability only and does not claim confirmed service vulnerabilities.`,
    findings,
    recommendations: dedupeRecommendations(findings, [
      'Apply least-privilege firewall rules and restrict remote administration ports to trusted operator IPs or VPNs.',
    ]),
    limitations: [
      'An open TCP port indicates network reachability only; this tool never asserts a service is vulnerable solely because a port responds.',
      'Firewalls or rate-limiters may cause ports to report as filtered or timeout even when running internally.',
    ],
    confirmedCount: findings.filter((f) => f.category === 'confirmed').length,
    concernCount: findings.filter((f) => f.category === 'concern').length,
    technicalMetrics: [
      { label: 'Target', value: data.resolvedIp ? `${data.target} (${data.resolvedIp})` : data.target },
      { label: 'Open Ports', value: String(openPorts.length) },
      { label: 'Scan Status', value: data.scanStatus },
      { label: 'Custom Ports Checked', value: String(data.customPortsChecked?.length ?? 0) },
    ],
  };
}

function analyzeTls(data: TlsNormalizedResult): ScanAnalysisSummary {
  const findings: AnalysisFinding[] = [];

  if (data.valid === false) {
    findings.push({
      id: 'tls-invalid-cert',
      severity: 'critical',
      category: 'confirmed',
      title: 'TLS certificate validation failed',
      explanation: 'The certificate presented by the server failed validity or trust verification.',
      impact: 'Modern browsers block access with full-page security warnings, breaking visitor trust and API clients.',
      recommendation: 'Renew or reissue a trusted certificate from a recognized Certificate Authority and deploy the full intermediate chain.',
      evidence: `valid=false · issuer=${data.issuer ?? 'unknown'}`,
    });
  }

  if (data.hostnameMatch === false) {
    findings.push({
      id: 'tls-hostname-mismatch',
      severity: 'critical',
      category: 'confirmed',
      title: 'Certificate Subject Alternative Name (SAN) does not match hostname',
      explanation: `The presented certificate SAN/CN does not cover ${data.target}.`,
      impact: 'TLS clients reject connections when the requested hostname is missing from the certificate SAN list.',
      recommendation: `Reissue the certificate ensuring "${data.target}" is explicitly listed in the Subject Alternative Names.`,
      evidence: `Requested=${data.target}; Subject=${data.subject ?? 'N/A'}; SANs=${(data.sanNames ?? []).join(', ') || 'none'}`,
    });
  }

  if (data.daysRemaining !== null) {
    if (data.daysRemaining <= 0) {
      findings.push({
        id: 'tls-expired',
        severity: 'critical',
        category: 'confirmed',
        title: `Certificate expired ${Math.abs(data.daysRemaining)} day(s) ago`,
        explanation: `Certificate validity ended on ${data.validTo}.`,
        impact: 'All HTTPS connections fail strict certificate expiration checks immediately.',
        recommendation: 'Renew and install an active certificate immediately and automate renewal monitoring.',
        evidence: `validTo=${data.validTo} (${data.daysRemaining}d remaining)`,
      });
    } else if (data.daysRemaining <= 14) {
      findings.push({
        id: 'tls-expiring-soon',
        severity: 'high',
        category: 'confirmed',
        title: `Certificate expiring in ${data.daysRemaining} day(s)`,
        explanation: `The active TLS certificate expires on ${data.validTo}.`,
        impact: 'Risk of imminent HTTPS outage if automated renewal (ACME/Certbot/managed SSL) stalls.',
        recommendation: 'Verify automatic renewal jobs or manually renew before the 14-day threshold.',
        evidence: `daysRemaining=${data.daysRemaining}`,
      });
    } else if (data.daysRemaining <= 30) {
      findings.push({
        id: 'tls-expiring-30d',
        severity: 'medium',
        category: 'concern',
        title: `Certificate expires within 30 days (${data.daysRemaining}d left)`,
        explanation: 'The certificate renewal window is approaching within one month.',
        impact: 'Worth confirming automated renewal is healthy ahead of expiry.',
        recommendation: 'Confirm auto-renewal hooks are active.',
        evidence: `daysRemaining=${data.daysRemaining}`,
      });
    }
  }

  const versions = Array.isArray(data.tlsVersions) ? data.tlsVersions : [];
  const legacy = versions.filter((v) => /ssl|1\.0|1\.1/i.test(v));
  if (legacy.length > 0) {
    findings.push({
      id: 'tls-deprecated-protocols',
      severity: 'high',
      category: 'confirmed',
      title: `Deprecated TLS/SSL protocol(s) enabled (${legacy.join(', ')})`,
      explanation: `Server supports legacy protocol version(s): ${legacy.join(', ')}.`,
      impact: 'TLS 1.0, TLS 1.1, and SSLv3 suffer from known cryptographic weaknesses and fail modern compliance baselines.',
      recommendation: 'Disable SSLv3, TLS 1.0, and TLS 1.1 on your load balancer or web server; serve only TLS 1.2 and TLS 1.3.',
      evidence: `Supported protocols: ${versions.join(', ')}`,
    });
  }

  if (versions.length > 0 && !versions.some((v) => /1\.3/.test(v))) {
    findings.push({
      id: 'tls-no-13',
      severity: 'informational',
      category: 'informational',
      title: 'TLS 1.3 not detected in supported protocol list',
      explanation: 'TLS 1.2 appears supported without TLS 1.3.',
      impact: 'TLS 1.3 reduces handshake round trips and removes legacy cipher negotiation overhead.',
      recommendation: 'Enable TLS 1.3 alongside TLS 1.2 on your CDN or origin TLS terminator.',
      evidence: `Protocols observed: ${versions.join(', ')}`,
    });
  }

  for (const f of data.findings ?? []) {
    if (!findings.some((existing) => existing.title.toLowerCase() === f.title.toLowerCase())) {
      findings.push({
        id: `tls-api-${findings.length}`,
        severity: f.severity === 'critical' ? 'critical' : f.severity === 'warning' ? 'medium' : 'informational',
        category: f.severity === 'info' ? 'informational' : 'confirmed',
        title: f.title,
        explanation: f.detail,
        impact: 'Reported directly by TLS inspection.',
        recommendation: 'Review server TLS cipher suites and certificate configuration.',
        evidence: f.detail,
      });
    }
  }

  const assessment = computeAssessment(findings);
  return {
    tool: 'tls',
    target: data.target,
    overallAssessment: assessment,
    executiveSummary: `TLS inspection for ${data.target}: certificate ${
      data.valid === true ? 'valid' : data.valid === false ? 'invalid' : 'checked'
    }${data.issuer ? ` (Issuer: ${data.issuer})` : ''}${
      data.daysRemaining !== null ? `, ${data.daysRemaining} day(s) remaining` : ''
    }.`,
    findings,
    recommendations: dedupeRecommendations(findings, [
      'Enforce TLS 1.2 and TLS 1.3 exclusively and automate certificate renewal checks.',
    ]),
    limitations: [
      'Cipher enumeration and intermediate chain visibility depend on fields returned by the upstream TLS endpoint and direct TLS handshake inspection.',
    ],
    confirmedCount: findings.filter((f) => f.category === 'confirmed').length,
    concernCount: findings.filter((f) => f.category === 'concern').length,
    technicalMetrics: [
      { label: 'Certificate Valid', value: data.valid === true ? 'Valid' : data.valid === false ? 'Invalid' : 'Unknown' },
      { label: 'Issuer', value: data.issuer || 'Not reported' },
      { label: 'Days Remaining', value: data.daysRemaining !== null ? `${data.daysRemaining}d` : '—' },
      { label: 'TLS Protocols', value: versions.join(', ') || 'Not reported' },
    ],
  };
}

function analyzePing(data: PingNormalizedResult): ScanAnalysisSummary {
  const findings: AnalysisFinding[] = [];

  if (!data.reachable) {
    findings.push({
      id: 'ping-unreachable',
      severity: 'critical',
      category: 'confirmed',
      title: 'Target host unreachable via Ping probe',
      explanation: `${data.target} did not respond to network ping probes.`,
      impact: 'Host may be offline, routing may be disrupted, or upstream firewall policies drop ICMP packets.',
      recommendation: 'Verify host uptime via Site Status (HTTP) and inspect firewall ICMP rules if ping monitoring is expected.',
      evidence: `reachable=false, packetLoss=${data.packetLossPercent ?? '100'}%`,
    });
  } else {
    if (data.packetLossPercent !== null && data.packetLossPercent > 0) {
      findings.push({
        id: 'ping-packet-loss',
        severity: data.packetLossPercent >= 20 ? 'high' : 'medium',
        category: 'confirmed',
        title: `Packet loss observed (${data.packetLossPercent}%)`,
        explanation: `${data.packetLossPercent}% of transmitted probe packets failed to return a response.`,
        impact: 'Packet loss causes TCP retransmissions, degraded page loads, and dropped API connections.',
        recommendation: 'Monitor over repeated intervals to distinguish transient routing congestion from persistent link loss.',
        evidence: `Loss=${data.packetLossPercent}%, successful=${data.successfulResponses ?? '—'}, failed=${data.failedResponses ?? '—'}`,
      });
    }

    const avg = data.avgLatencyMs ?? data.responseTimeMs;
    if (avg !== null && avg >= 200) {
      findings.push({
        id: 'ping-high-latency',
        severity: avg >= 400 ? 'high' : 'medium',
        category: 'concern',
        title: `Elevated network round-trip latency (${avg} ms avg)`,
        explanation: `Average measured ping latency was ${avg} ms.`,
        impact: 'High baseline RTT amplifies TLS handshake and multi-request loading delays for distant users.',
        recommendation: 'Evaluate regional CDN edge caching or multi-region hosting closer to primary traffic.',
        evidence: `avg=${avg}ms, min=${data.minLatencyMs ?? '—'}ms, max=${data.maxLatencyMs ?? '—'}ms`,
      });
    }

    if (data.jitterMs !== null && data.jitterMs !== undefined && data.jitterMs > 50) {
      findings.push({
        id: 'ping-high-jitter',
        severity: 'low',
        category: 'concern',
        title: `Latency variance / jitter detected (${data.jitterMs} ms spread)`,
        explanation: `Difference between min (${data.minLatencyMs} ms) and max (${data.maxLatencyMs} ms) RTT exceeded 50 ms.`,
        impact: 'Inconsistent network paths can cause unpredictable response times.',
        recommendation: 'Run follow-up Ping checks and compare historical latency stability.',
        evidence: `min=${data.minLatencyMs}ms, max=${data.maxLatencyMs}ms, spread=${data.jitterMs}ms`,
      });
    }
  }

  const assessment = computeAssessment(findings);
  return {
    tool: 'ping',
    target: data.target,
    overallAssessment: assessment,
    executiveSummary: data.reachable
      ? `${data.target} is reachable${
          data.avgLatencyMs !== null ? ` with ${data.avgLatencyMs} ms average RTT` : ''
        }${data.packetLossPercent !== null ? ` and ${data.packetLossPercent}% packet loss` : ''}.`
      : `${data.target} did not return ICMP ping responses during this diagnostic check.`,
    findings,
    recommendations: dedupeRecommendations(findings, [
      'Compare Ping checks across multiple timestamps to establish baseline network stability.',
    ]),
    limitations: [
      'Many cloud firewalls and CDNs drop ICMP echo requests while still serving HTTPS traffic normally; verify with Site Status if Ping fails.',
    ],
    confirmedCount: findings.filter((f) => f.category === 'confirmed').length,
    concernCount: findings.filter((f) => f.category === 'concern').length,
    technicalMetrics: [
      { label: 'Reachability', value: data.reachable ? 'Reachable' : 'Unreachable' },
      { label: 'Avg Latency', value: data.avgLatencyMs !== null ? `${data.avgLatencyMs} ms` : data.responseTimeMs !== null ? `${data.responseTimeMs} ms` : '—' },
      { label: 'Packet Loss', value: data.packetLossPercent !== null ? `${data.packetLossPercent}%` : '—' },
      { label: 'Classification', value: data.latencyClassification || 'Measured' },
    ],
  };
}

function analyzeLoadTime(data: LoadTimeNormalizedResult): ScanAnalysisSummary {
  const findings: AnalysisFinding[] = [];

  if (data.totalLoadTimeMs !== null && data.totalLoadTimeMs >= 2500) {
    findings.push({
      id: 'loadtime-slow-total',
      severity: data.totalLoadTimeMs >= 4500 ? 'high' : 'medium',
      category: 'confirmed',
      title: `Slow total page load (${data.totalLoadTimeMs} ms)`,
      explanation: `Total measured load duration for ${data.url} reached ${data.totalLoadTimeMs} ms.`,
      impact: 'Page loads exceeding 2.5 seconds measurably increase user bounce rates and degrade Core Web Vitals.',
      recommendation: 'Optimize the slowest measured phase (backend TTFB, asset compression, or CDN edge caching).',
      evidence: `totalLoadTimeMs=${data.totalLoadTimeMs}`,
    });
  }

  if (data.serverResponseTimeMs !== null && data.serverResponseTimeMs >= 800) {
    findings.push({
      id: 'loadtime-slow-ttfb',
      severity: data.serverResponseTimeMs >= 1500 ? 'high' : 'medium',
      category: 'confirmed',
      title: `High Server Response Time / TTFB (${data.serverResponseTimeMs} ms)`,
      explanation: `Origin server took ${data.serverResponseTimeMs} ms before transmitting the first response byte.`,
      impact: 'Every downstream HTML, CSS, and script fetch is delayed until TTFB completes.',
      recommendation: 'Enable full-page/edge caching where appropriate, optimize database queries, and keep server runtimes warm.',
      evidence: `serverResponseTimeMs=${data.serverResponseTimeMs}`,
    });
  }

  if (data.dnsLookupTimeMs !== null && data.dnsLookupTimeMs >= 200) {
    findings.push({
      id: 'loadtime-slow-dns',
      severity: 'low',
      category: 'concern',
      title: `Elevated DNS resolution phase (${data.dnsLookupTimeMs} ms)`,
      explanation: `DNS lookup contributed ${data.dnsLookupTimeMs} ms to initial connection setup.`,
      impact: 'Slow DNS resolution adds latency on first-time visits before TCP/TLS even begins.',
      recommendation: 'Use an anycast managed DNS provider and maintain reasonable record TTLs.',
      evidence: `dnsLookupTimeMs=${data.dnsLookupTimeMs}`,
    });
  }

  if (data.tlsHandshakeTimeMs !== null && data.tlsHandshakeTimeMs >= 300) {
    findings.push({
      id: 'loadtime-slow-tls',
      severity: 'low',
      category: 'concern',
      title: `Slow TLS handshake duration (${data.tlsHandshakeTimeMs} ms)`,
      explanation: `TLS negotiation required ${data.tlsHandshakeTimeMs} ms.`,
      impact: 'Slow TLS handshakes delay secure channel setup, particularly on mobile networks.',
      recommendation: 'Enable TLS 1.3 (1-RTT), OCSP stapling, and edge TLS termination near visitors.',
      evidence: `tlsHandshakeTimeMs=${data.tlsHandshakeTimeMs}`,
    });
  }

  if (data.httpStatus !== null && data.httpStatus >= 400) {
    findings.push({
      id: 'loadtime-http-error',
      severity: data.httpStatus >= 500 ? 'high' : 'medium',
      category: 'confirmed',
      title: `Load test returned HTTP ${data.httpStatus}`,
      explanation: `Page load measurement received HTTP status ${data.httpStatus}.`,
      impact: 'Timing reflects an error response rather than healthy document delivery.',
      recommendation: 'Verify the URL path returns HTTP 200 OK before benchmarking optimizations.',
      evidence: `httpStatus=${data.httpStatus}`,
    });
  }

  const assessment = computeAssessment(findings);
  return {
    tool: 'loadtime',
    target: data.url,
    overallAssessment: assessment,
    executiveSummary: `${data.performanceSummary}${
      data.bottleneckStage ? ` Primary measured stage: ${data.bottleneckStage}.` : ''
    }`,
    findings,
    recommendations: dedupeRecommendations(findings, [
      'Compare Load Time scans before and after caching or asset optimization changes.',
    ]),
    limitations: [
      'Individual waterfall phases (DNS, TCP, TLS, TTFB, download) and page size are displayed strictly when returned by the upstream telemetry provider.',
    ],
    confirmedCount: findings.filter((f) => f.category === 'confirmed').length,
    concernCount: findings.filter((f) => f.category === 'concern').length,
    technicalMetrics: [
      { label: 'Total Load Time', value: data.totalLoadTimeMs !== null ? `${data.totalLoadTimeMs} ms` : '—' },
      { label: 'Server TTFB', value: data.serverResponseTimeMs !== null ? `${data.serverResponseTimeMs} ms` : '—' },
      { label: 'HTTP Status', value: data.httpStatus !== null ? String(data.httpStatus) : '—' },
      { label: 'Primary Stage', value: data.bottleneckStage || 'Evaluated' },
    ],
  };
}

export function analyzeScanResult(
  tool: ScanToolId,
  normalized: NormalizedScanResult
): ScanAnalysisSummary {
  switch (normalized.kind) {
    case 'dns':
      return analyzeDns(normalized);
    case 'status':
      return analyzeSiteStatus(normalized);
    case 'redirect':
      return analyzeRedirect(normalized);
    case 'brokenlink':
      return analyzeBrokenLinks(normalized);
    case 'openport':
      return analyzeOpenPorts(normalized);
    case 'tls':
      return analyzeTls(normalized);
    case 'ping':
      return analyzePing(normalized);
    case 'loadtime':
      return analyzeLoadTime(normalized);
    default:
      return {
        tool,
        target: 'unknown',
        overallAssessment: 'Informational',
        executiveSummary: 'Scan completed.',
        findings: [],
        recommendations: [],
        limitations: [],
        confirmedCount: 0,
        concernCount: 0,
        technicalMetrics: [],
      };
  }
}
