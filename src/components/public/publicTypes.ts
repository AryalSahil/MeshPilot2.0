import type { ScanToolId } from '../../shared/types.ts';

export type PublicRoute =
  | '/'
  | '/features'
  | '/solutions'
  | '/pricing'
  | '/docs'
  | '/documentation'
  | '/documentation#api'
  | '/api-docs'
  | '/about'
  | '/careers'
  | '/partners'
  | '/security'
  | '/security/report'
  | '/contact'
  | '/blog'
  | `/blog/${string}`
  | `/blog/category/${string}`
  | '/resources'
  | '/guides'
  | `/guides/${string}`
  | '/changelog'
  | '/status'
  | '/support'
  | '/help'
  | '/faq'
  | '/privacy'
  | '/terms'
  | '/cookies'
  | '/acceptable-use'
  | '/data-processing'
  | '/login'
  | '/register'
  | '/forgot-password'
  | '/dashboard'
  | '/dashboard/profile'
  | '/dashboard/billing'
  | '/admin'
  | '/admin/login'
  | '/admin/forgot-password'
  | '/admin/dashboard';

export interface PublicToolCatalogItem {
  id: ScanToolId;
  name: string;
  tagline: string;
  description: string;
  capabilities: string[];
  advancedFeatures: string[];
  benefits: string[];
  howItWorks: string[];
  limitations: string[];
  sampleReportSummary: {
    assessment: string;
    highlights: string[];
  };
  useCase: string;
  inputExample: string;
  sampleRows: Array<{ label: string; value: string; tone?: 'ok' | 'warn' | 'neutral' }>;
  docsSteps: string[];
  docsOutputs: string[];
}

export const PUBLIC_TOOL_CATALOG: PublicToolCatalogItem[] = [
  {
    id: 'dns',
    name: 'DNS Records',
    tagline: 'Authoritative zone inspection, email auth verification, and propagation telemetry',
    description:
      'Inspect live A, AAAA, CNAME, MX, TXT, NS, SOA, and optional PTR records along with SPF, DMARC, DKIM selector checks, TTL spread, and multi-resolver propagation.',
    capabilities: [
      'Queries A, AAAA, CNAME, MX, TXT, NS, and SOA records simultaneously',
      'Extracts hostnames, resolved values, priorities, and TTL values',
      'Groups record counts by type with duplicate detection',
    ],
    advancedFeatures: [
      'SPF, DMARC (_dmarc), and optional DKIM selector email authentication audits',
      'Multi-resolver propagation check across Cloudflare, Google, and Quad9',
      'Optional reverse PTR lookup on resolved public IP addresses',
    ],
    benefits: [
      'Catch misconfigured SPF/DMARC TXT policies and broken MX routing early',
      'Verify DNS migrations and TTL reductions before cutover windows',
    ],
    howItWorks: [
      'Validates the target domain against SSRF policy and executes a live Geekflare DNS lookup.',
      'Queries _dmarc and optional DKIM selectors, analyzes TTLs, and optionally compares public resolvers.',
    ],
    limitations: [
      'DKIM checks require supplying your active selector name; custom selectors are not brute-forced.',
    ],
    sampleReportSummary: {
      assessment: 'Attention Recommended',
      highlights: [
        'Executive Summary + Domain Record Inventory (PDF / CSV / JSON)',
        'Email Security Posture (SPF, DMARC, DKIM) & TTL Summary Table',
      ],
    },
    useCase:
      'Confirming that new CDN CNAMEs, IPv6 AAAA records, and SPF/DMARC email policies have propagated cleanly after a domain move.',
    inputExample: 'example.com',
    sampleRows: [
      { label: 'A · @', value: '93.184.216.34 · TTL 3600s', tone: 'ok' },
      { label: 'MX · 10', value: 'mail.example.com · TTL 1800s', tone: 'neutral' },
      { label: 'TXT · SPF', value: 'v=spf1 include:_spf.example.com ~all', tone: 'ok' },
      { label: 'TXT · DMARC', value: 'v=DMARC1; p=quarantine; rua=mailto:dmarc@example.com', tone: 'ok' },
    ],
    docsSteps: [
      'Open DNS Records inside the authenticated dashboard.',
      'Enter a bare domain name without protocol prefixes (e.g., example.com).',
      'Optionally enable PTR, propagation checks, or DKIM selector inspection in Advanced Options.',
    ],
    docsOutputs: [
      'Record type, hostname, destination value, MX priority, and TTL',
      'Email authentication posture, propagation matrix, and downloadable PDF/CSV/JSON report',
    ],
  },
  {
    id: 'status',
    name: 'Site Status',
    tagline: 'Instant endpoint reachability, protocol checks, and header telemetry',
    description:
      'Check whether a website responds reliably, inspect HTTP status codes, measure response latency, verify TLS port 443 reachability, and inspect safe response headers.',
    capabilities: [
      'Verifies availability against live HTTP/HTTPS responses',
      'Captures HTTP status code, reason phrase, and server response latency',
      'Surfaces resolved destination URL and connection failure details',
    ],
    advancedFeatures: [
      'Optional side-by-side HTTP vs HTTPS protocol reachability comparison',
      'Safe response header capture (Server, Content-Type, HSTS, CSP, X-Frame-Options)',
      'Port 443 TLS listener reachability verification',
    ],
    benefits: [
      'Separate origin downtime from upstream routing or TLS failures in seconds',
      'Track historical availability ratios directly in the Overview dashboard',
    ],
    howItWorks: [
      'Validates the URL against private-network SSRF rules and queries Geekflare availability.',
      'Optionally inspects HTTP vs HTTPS endpoints and reads safe public HTTP response headers.',
    ],
    limitations: [
      'Captures point-in-time probe telemetry rather than continuous sub-second synthetic uptime polling.',
    ],
    sampleReportSummary: {
      assessment: 'Healthy / Nominal',
      highlights: [
        'Availability & Latency Scorecard + Protocol Comparison Table',
        'Captured Response Headers & Diagnostic Recommendations',
      ],
    },
    useCase:
      'Checking production landing pages and public API health endpoints immediately after an infrastructure deployment.',
    inputExample: 'https://example.com',
    sampleRows: [
      { label: 'Availability', value: 'Reachable (200 OK)', tone: 'ok' },
      { label: 'Response Time', value: '118 ms', tone: 'ok' },
      { label: 'TLS Listener', value: 'Port 443 Reachable', tone: 'ok' },
      { label: 'Final URL', value: 'https://example.com/', tone: 'neutral' },
    ],
    docsSteps: [
      'Enter a complete HTTP or HTTPS URL in the Site Status scanner.',
      'Optionally enable HTTP vs HTTPS comparison and response header capture.',
      'Export an individual PDF, CSV, or JSON report from the Reports tab.',
    ],
    docsOutputs: [
      'Boolean availability indicator, HTTP status code, and TLS listener status',
      'Response time in milliseconds, final URL, headers, and protocol matrix',
    ],
  },
  {
    id: 'redirect',
    name: 'Redirect Check',
    tagline: 'Full HTTP redirect hop trace, canonical variant checks, and loop detection',
    description:
      'Follow every hop from an incoming URL to its final destination, inspecting permanent (301/308) vs temporary (302/307) codes, HTTPS upgrades, and redirect loops.',
    capabilities: [
      'Maps complete step-by-step redirect chains from source to final URL',
      'Logs exact HTTP status codes and Location headers at every hop',
      'Detects infinite redirect loops and excessive hop chains automatically',
    ],
    advancedFeatures: [
      'Permanent (301/308) vs temporary (302/307) status classification',
      'HTTP-to-HTTPS upgrade verification across redirect hops',
      'Optional HTTP/HTTPS and Apex/WWW canonical consistency comparison',
    ],
    benefits: [
      'Eliminate multi-hop latency penalties caused by legacy www-to-apex rules',
      'Prevent SEO crawl budget waste and broken campaign landing URLs',
    ],
    howItWorks: [
      'Executes a server-side Geekflare redirect trace and classifies every observed hop status.',
      'When variant comparison is enabled, probes HTTP/HTTPS apex and www variants under SSRF checks.',
    ],
    limitations: [
      'Evaluates server HTTP Location redirects; client-side JavaScript or HTML meta-refresh redirects are excluded.',
    ],
    sampleReportSummary: {
      assessment: 'Healthy / Nominal',
      highlights: [
        'Hop-by-Hop Redirect Chain Table + Status Breakdown Chart',
        'Canonical Variant Convergence & Loop Verification',
      ],
    },
    useCase:
      'Auditing http://www.example.com to ensure it resolves to https://example.com in a single clean 301 hop.',
    inputExample: 'http://www.example.com',
    sampleRows: [
      { label: 'Hop 1 · 301', value: 'http://www.example.com -> https://example.com/', tone: 'ok' },
      { label: 'Final · 200 OK', value: 'https://example.com/ (1 redirect)', tone: 'ok' },
      { label: 'HTTPS Upgrade', value: 'Enforced', tone: 'ok' },
      { label: 'Loop Check', value: 'No redirect loop detected', tone: 'ok' },
    ],
    docsSteps: [
      'Provide the starting URL (commonly an http:// or legacy subdomain address).',
      'Optionally enable HTTP/HTTPS/WWW variant comparison in Advanced Options.',
      'Review loop warnings or consolidate chains exceeding two hops.',
    ],
    docsOutputs: [
      'Original URL, final destination URL, permanent vs temporary hop counts',
      'Step-by-step hop table, loop status, and variant convergence table',
    ],
  },
  {
    id: 'brokenlink',
    name: 'Broken Link Check',
    tagline: 'Page-level link verification with internal/external scope and error breakdown',
    description:
      'Audit internal and outbound hyperlinks on a target webpage to surface 404, 403, 5xx, timeout, and redirected destinations with interactive filters.',
    capabilities: [
      'Discovers and validates hyperlinks embedded in a target webpage',
      'Separates working links from 404, 410, and 5xx failures',
      'Provides interactive status filters and instant URL search',
    ],
    advancedFeatures: [
      'Internal vs external link scope classification',
      'Error distribution grouping (404, 403, 5xx, timeout, redirect)',
      'Anchor text extraction whenever returned by the crawl response',
    ],
    benefits: [
      'Protect visitor trust and search rankings by removing dead references early',
      'Isolate internal broken routes vs third-party anti-bot 403 responses quickly',
    ],
    howItWorks: [
      'Submits the SSRF-validated URL to Geekflare broken-link auditing and normalizes every discovered link.',
      'Groups failures by category and scope for prioritization and CSV/PDF export.',
    ],
    limitations: [
      'Some external sites return HTTP 403 to automated link checkers despite loading normally in browsers.',
    ],
    sampleReportSummary: {
      assessment: 'Action Required',
      highlights: [
        'Link Health Distribution Chart (Working vs Broken vs Redirected)',
        'Complete Failing URL Inventory with Scope & HTTP Status',
      ],
    },
    useCase:
      'Scanning documentation hubs or marketing landing pages prior to a major product release.',
    inputExample: 'https://example.com/docs',
    sampleRows: [
      { label: 'Total Links Checked', value: '48 links (34 internal · 14 external)', tone: 'neutral' },
      { label: 'Working Links', value: '46 (200 / 301)', tone: 'ok' },
      { label: 'Broken Links', value: '2 (HTTP 404 Not Found)', tone: 'warn' },
      { label: 'Flagged Target', value: '/legacy-guide -> 404', tone: 'warn' },
    ],
    docsSteps: [
      'Enter the webpage URL you want to audit for hyperlinks.',
      'Review the summary metrics for working, broken, redirected, and internal/external links.',
      'Export the full link table to CSV or PDF for engineering handoff.',
    ],
    docsOutputs: [
      'Total, working, broken, redirected, and internal/external link counters',
      'Destination URL, HTTP status code, scope, anchor text, and source page',
    ],
  },
  {
    id: 'openport',
    name: 'Open Port Scanner',
    tagline: 'Authorized TCP exposure audit with neutral service classification',
    description:
      'Inspect exposed TCP ports and identified network services on infrastructure you own or have explicit authorization to test—reporting reachability accurately without false vulnerability claims.',
    capabilities: [
      'Scans common TCP service ports on authorized public hostnames and IPs',
      'Displays port numbers, transport protocol, service name, and state',
      'Enforces ownership attestation and strict private-IP SSRF protections',
    ],
    advancedFeatures: [
      'Neutral service categorization (Web, Remote Admin, Database, Mail, Network)',
      'Custom TCP port list probing (up to 15 ports) over SSRF-pinned public IPs',
      'Explicit reachability vs vulnerability distinction in analysis & reports',
    ],
    benefits: [
      'Spot unintended exposure of administrative, database, or legacy service ports',
      'Maintain an auditable Authorized Target Registry inside Settings',
    ],
    howItWorks: [
      'Requires explicit authorization confirmation, verifies public IP ownership against SSRF rules, and runs the TCP scan.',
      'Classifies each responding port by operational category without assuming software vulnerabilities.',
    ],
    limitations: [
      'An open TCP port indicates network reachability only; firewalls may mark closed ports as filtered.',
    ],
    sampleReportSummary: {
      assessment: 'Informational',
      highlights: [
        'Exposed Port Inventory Table with Service Category & Exposure Notes',
        'Custom Probed Ports State Summary (Open / Closed / Filtered)',
      ],
    },
    useCase:
      'Verifying that a newly provisioned cloud server exposes only ports 80 and 443 to the public internet.',
    inputExample: 'edge.example.com',
    sampleRows: [
      { label: 'Port 80 · TCP', value: 'HTTP · Web · Standard Public · OPEN', tone: 'neutral' },
      { label: 'Port 443 · TCP', value: 'HTTPS · Web · Standard Public · OPEN', tone: 'ok' },
      { label: 'Port 22 · TCP', value: 'SSH · Remote Admin · FILTERED', tone: 'ok' },
      { label: 'Authorization Gate', value: 'Verified ownership attestation required', tone: 'ok' },
    ],
    docsSteps: [
      'Confirm you own or have written authorization to test the target domain or public IP.',
      'Optionally enter custom TCP ports in Advanced Options and confirm the authorization checkbox.',
      'Review categorized exposure notes and download an audit PDF.',
    ],
    docsOutputs: [
      'Resolved public IP address, scan duration, and categorized open port inventory',
      'Custom probed port states (open / closed / filtered)',
    ],
  },
  {
    id: 'tls',
    name: 'TLS Scan',
    tagline: 'Certificate chain validity, SAN hostname match, expiry, and cipher audit',
    description:
      'Examine SSL/TLS certificates, issuing authorities, SAN hostname matching, negotiated ciphers, intermediate certificate chains, expiration countdowns, and legacy protocol warnings.',
    capabilities: [
      'Inspects certificate validity, subject, and issuing Certificate Authority',
      'Calculates exact remaining days before certificate expiration',
      'Lists supported TLS versions and surfaces cryptographic warnings',
    ],
    advancedFeatures: [
      'Live SSRF-pinned TLS handshake SAN hostname match verification',
      'Negotiated cipher suite telemetry and intermediate certificate chain walk',
      'Deprecated SSLv3, TLS 1.0, and TLS 1.1 flagging',
    ],
    benefits: [
      'Prevent unexpected certificate expirations and browser trust warnings',
      'Verify TLS 1.3 readiness and complete intermediate chain deployment',
    ],
    howItWorks: [
      'Combines Geekflare TLS inspection with an optional SSRF-pinned TLS handshake on port 443.',
      'Cross-checks Subject Alternative Names against the requested hostname and inspects expiry thresholds.',
    ],
    limitations: [
      'Cipher enumeration reflects the negotiated TLS parameters and fields exposed by the origin endpoint.',
    ],
    sampleReportSummary: {
      assessment: 'Healthy / Nominal',
      highlights: [
        'Certificate Validity, SAN Match, Issuer & Expiry Countdown',
        'Observed Certificate Chain Table & Protocol Recommendations',
      ],
    },
    useCase:
      'Auditing TLS 1.3 readiness, SAN coverage, and renewal windows across customer-facing domains.',
    inputExample: 'example.com',
    sampleRows: [
      { label: 'Certificate State', value: 'Valid · SAN Match Verified', tone: 'ok' },
      { label: 'Negotiated Cipher', value: 'TLS_AES_256_GCM_SHA384 (TLSv1.3)', tone: 'ok' },
      { label: 'Days Remaining', value: '74 days before expiry', tone: 'ok' },
      { label: 'TLS Protocols', value: 'TLS 1.3 · TLS 1.2', tone: 'ok' },
    ],
    docsSteps: [
      'Enter the domain name you want to inspect.',
      'Verify validity, SAN hostname match, issuer, cipher, and remaining days.',
      'Export a PDF compliance snapshot from the Reports tab.',
    ],
    docsOutputs: [
      'Validity status, SAN names, hostname match boolean, cipher, and certificate chain',
      'Supported TLS versions and prioritized security findings',
    ],
  },
  {
    id: 'ping',
    name: 'Ping',
    tagline: 'Round-trip latency, jitter spread, reachability, and packet loss diagnostics',
    description:
      'Measure ICMP/network reachability, min/avg/max RTT latency, jitter spread, and packet loss percentage with neutral latency and stability classifications.',
    capabilities: [
      'Reports host reachability and resolved public IP address',
      'Measures minimum, average, and maximum latency in milliseconds',
      'Tracks packets sent, successful replies, and packet loss percentage',
    ],
    advancedFeatures: [
      'Automated RTT spread (jitter) calculation from min/max responses',
      'Latency tier (Low / Moderate / Elevated / High) and stability classification',
      'Visual RTT range bar chart and historical comparison diffing',
    ],
    benefits: [
      'Distinguish network packet loss from application-level slowness',
      'Establish latency baselines for edge servers and regional POPs',
    ],
    howItWorks: [
      'Executes an SSRF-validated ping probe via Geekflare and normalizes min/avg/max RTT and packet counters.',
      'Derives jitter spread and network stability notes directly from returned measurements.',
    ],
    limitations: [
      'Many cloud firewalls and CDNs intentionally drop ICMP echo packets while serving HTTPS normally.',
    ],
    sampleReportSummary: {
      assessment: 'Healthy / Nominal',
      highlights: [
        'Min / Avg / Max RTT Bar Chart & Jitter Spread Summary',
        'Packet Loss Breakdown & Network Stability Guidance',
      ],
    },
    useCase:
      'Confirming stable low-latency connectivity after changing cloud hosting regions or BGP providers.',
    inputExample: 'example.com',
    sampleRows: [
      { label: 'Reachability', value: 'Reachable · 0% Packet Loss', tone: 'ok' },
      { label: 'Average Latency', value: '24.6 ms (Low)', tone: 'ok' },
      { label: 'Min / Max / Jitter', value: '21.8 ms / 28.4 ms · 6.6 ms spread', tone: 'neutral' },
      { label: 'Stability', value: 'Stable (4 sent · 4 received)', tone: 'ok' },
    ],
    docsSteps: [
      'Input a public hostname or IPv4/IPv6 address.',
      'Review reachability status, packet loss, and RTT spread metrics.',
      'Compare runs over time in Scan History or download a PDF report.',
    ],
    docsOutputs: [
      'Reachability status, resolved IP, packet loss, and stability classification',
      'Min, average, max RTT, and jitter spread in milliseconds',
    ],
  },
  {
    id: 'loadtime',
    name: 'Load Time',
    tagline: 'Granular timing waterfall from DNS lookup to content download & bottleneck isolation',
    description:
      'Benchmark full page load timing broken down across DNS resolution, TCP connection, TLS handshake, server TTFB, and payload transfer with automatic bottleneck detection.',
    capabilities: [
      'Measures total page load duration alongside HTTP response status',
      'Breaks latency into DNS, TCP connect, TLS handshake, TTFB, and download phases',
      'Summarizes performance tiers for rapid frontend/backend triage',
    ],
    advancedFeatures: [
      'Automatic primary bottleneck stage identification',
      'Payload size and resource count rendering whenever returned by telemetry',
      'Historical load-time trend chart across repeated scans on the same URL',
    ],
    benefits: [
      'Pinpoint whether slow loads originate in DNS, TLS negotiation, backend TTFB, or transfer size',
      'Quantify exact millisecond improvements after caching or CDN tuning',
    ],
    howItWorks: [
      'Runs a live Geekflare page-load timing probe and extracts every available network & server phase.',
      'Identifies the slowest positive timing phase as the primary bottleneck and graphs historical runs.',
    ],
    limitations: [
      'Reflects server/network response telemetry from the probe location rather than full browser JS hydration.',
    ],
    sampleReportSummary: {
      assessment: 'Healthy / Nominal',
      highlights: [
        'Waterfall Timing Chart (DNS / TCP / TLS / TTFB / Download)',
        'Bottleneck Diagnosis & Remediation Checklist',
      ],
    },
    useCase:
      'Diagnosing high Time to First Byte (TTFB) vs. slow TLS handshakes on global storefront URLs.',
    inputExample: 'https://example.com',
    sampleRows: [
      { label: 'Total Load Time', value: '312 ms (HTTP 200)', tone: 'ok' },
      { label: 'Primary Bottleneck', value: 'Server Response / TTFB (146 ms)', tone: 'neutral' },
      { label: 'DNS / TCP / TLS', value: '14 ms · 28 ms · 41 ms', tone: 'neutral' },
      { label: 'Download Phase', value: '83 ms', tone: 'ok' },
    ],
    docsSteps: [
      'Enter the full HTTPS URL you want to benchmark.',
      'Inspect the waterfall breakdown bar and primary bottleneck indicator.',
      'Re-run after optimizations to track millisecond deltas in Scan History.',
    ],
    docsOutputs: [
      'Total load time, primary bottleneck stage, and HTTP status code',
      'DNS, TCP connect, TLS handshake, TTFB, download timings, and historical trend chart',
    ],
  },
];
