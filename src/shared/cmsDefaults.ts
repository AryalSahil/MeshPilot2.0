import type {
  BlogCategory,
  BlogPostRecord,
  ChangelogEntryRecord,
  CmsPermissionKey,
  ContactInquiryCategory,
  FaqItemRecord,
  FaqTopic,
  GuideArticleRecord,
  LegalDocumentRecord,
  LegalDocumentSlug,
  PartnerCategory,
  SecurityReportCategory,
} from './types.ts';

export const BLOG_CATEGORIES: BlogCategory[] = [
  'Website Security',
  'DNS & Networking',
  'Website Monitoring',
  'Performance Optimization',
  'Developer Guides',
  'Product Updates',
  'Tutorials',
  'Industry Insights',
];

export const FAQ_TOPICS: FaqTopic[] = [
  'Getting Started',
  'Account Management',
  'Subscriptions and Billing',
  'Reports',
  'DNS Tools',
  'Website Monitoring',
  'Security',
  'Troubleshooting',
];

export const PARTNER_CATEGORIES: PartnerCategory[] = [
  'Agency Partner',
  'Technology Partner',
  'Reseller Partner',
  'Referral Partner',
  'Integration Partner',
];

export const CONTACT_INQUIRY_CATEGORIES: ContactInquiryCategory[] = [
  'General Inquiry',
  'Technical Support',
  'Billing',
  'Partnerships',
  'Careers',
  'Security Disclosure',
];

export const SECURITY_REPORT_CATEGORIES: SecurityReportCategory[] = [
  'Authentication / Authorization',
  'SSRF / Network Boundary',
  'Injection / XSS / CSRF',
  'Data Exposure',
  'API / Rate Limiting',
  'Other',
];

export const ALL_CMS_PERMISSIONS: Array<{ key: CmsPermissionKey; label: string }> = [
  { key: 'blog', label: 'Blog & Articles' },
  { key: 'guides', label: 'Guides & Tutorials' },
  { key: 'help', label: 'Help Centre / FAQs' },
  { key: 'changelog', label: 'Changelog' },
  { key: 'legal', label: 'Legal Policies' },
  { key: 'careers', label: 'Careers & Job Applications' },
  { key: 'partners', label: 'Partners & Applications' },
  { key: 'security', label: 'Security Disclosures' },
  { key: 'contact', label: 'Contact Inquiries' },
  { key: 'newsletter', label: 'Newsletter Subscribers' },
];

export const SUPPORT_ADMIN_DEFAULT_CMS_PERMISSIONS: CmsPermissionKey[] = ['contact', 'help'];

export const STANDARD_ADMIN_DEFAULT_CMS_PERMISSIONS: CmsPermissionKey[] = [
  'blog',
  'guides',
  'help',
  'changelog',
  'contact',
];

const SEED_ISO = '2026-04-01T09:00:00.000Z';

export const DEFAULT_BLOG_POSTS: BlogPostRecord[] = [
  {
    id: 'blog_tls_certificate_hygiene',
    title: 'Preventing Outages Before They Happen: A Practical TLS Certificate Checklist',
    slug: 'practical-tls-certificate-checklist',
    excerpt:
      'Learn how SAN mismatches, missing intermediate chains, and silent certificate expirations cause production downtime—and how to audit them continuously.',
    category: 'Website Security',
    tags: ['TLS', 'Certificates', 'HTTPS', 'Security Hygiene'],
    authorName: 'MeshPilot Editorial Team',
    status: 'published',
    featured: true,
    readMinutes: 5,
    publishedAt: '2026-03-18T10:00:00.000Z',
    seoTitle: 'Practical TLS Certificate Checklist | MeshPilot Blog',
    seoDescription:
      'Audit certificate validity, SAN hostname coverage, intermediate chains, and cipher suites with MeshPilot.',
    createdAt: SEED_ISO,
    updatedAt: SEED_ISO,
    content: `## Why TLS Failures Still Take Down Modern Applications

TLS issues rarely fail gracefully. A single expired certificate or missing intermediate chain immediately blocks API clients, triggers full-screen browser warnings, and breaks webhook deliveries across payment gateways and identity providers.

## 1. Verify Subject Alternative Name (SAN) Coverage

Modern browsers validate hostnames against the SAN extension rather than the legacy Common Name field. Whenever you launch a regional subdomain or apex-to-www redirect:

- Confirm both apex (\`example.com\`) and \`www\` hostnames appear in the SAN list.
- Test wildcard boundaries carefully—\`*.example.com\` covers one subdomain label, not nested hosts like \`api.v2.example.com\`.

## 2. Inspect the Complete Certificate Chain

Origin servers sometimes serve the leaf certificate without its intermediate Certificate Authority bundle. While desktop browsers may mask this with cached intermediates, mobile clients, curl jobs, and webhook consumers frequently reject the handshake.

## 3. Retire Deprecated TLS Protocols

TLS 1.0 and TLS 1.1 have known cryptographic weaknesses and are deprecated across modern compliance baselines. Configure your reverse proxy or CDN edge to negotiate TLS 1.2 and TLS 1.3 only, favoring AEAD ciphers such as \`TLS_AES_256_GCM_SHA384\`.

## 4. Establish Expiration Thresholds Early

Relying on manual calendar reminders is brittle. Run scheduled or pre-release checks with MeshPilot's **TLS Scan** tool to inspect days remaining, SAN entries, negotiated cipher suites, and certificate chain status in a single report.`,
  },
  {
    id: 'blog_dns_spf_dmarc_diagnostics',
    title: 'Understanding DNS Records, SPF, and DMARC During Domain Cutovers',
    slug: 'dns-records-spf-dmarc-cutover-guide',
    excerpt:
      'A step-by-step reference for lowering TTLs, verifying multi-resolver propagation, and validating email authentication records during DNS changes.',
    category: 'DNS & Networking',
    tags: ['DNS', 'SPF', 'DMARC', 'Email Security'],
    authorName: 'MeshPilot Editorial Team',
    status: 'published',
    featured: false,
    readMinutes: 6,
    publishedAt: '2026-03-24T10:00:00.000Z',
    seoTitle: 'DNS Cutover, SPF & DMARC Guide | MeshPilot Blog',
    seoDescription:
      'Prepare clean domain migrations by inspecting A, AAAA, CNAME, MX, SPF, and DMARC records across public resolvers.',
    createdAt: SEED_ISO,
    updatedAt: SEED_ISO,
    content: `## Treating DNS as Critical Infrastructure

Every web request begins with DNS resolution. Yet DNS records are frequently changed ad-hoc during hosting migrations without verifying TTLs, IPv6 AAAA targets, or email authentication rules.

## Lowering TTL Before Migration

If your active \`A\` or \`CNAME\` record carries a 3600-second (1-hour) or 86400-second (24-hour) TTL, resolvers worldwide will cache the old IP address long after you switch servers. Lower the TTL to 300 seconds at least 24 hours prior to your cutover window.

## Comparing Multiple Public Resolvers

Propagation does not happen instantaneously across the internet. Using MeshPilot's **DNS Records** scanner with multi-resolver propagation enabled lets you compare responses from Cloudflare, Google Public DNS, and Quad9 side by side.

## Protecting Transactional Email with SPF and DMARC

When adding a new SaaS mailer or moving domains, keep your TXT records clean:

- Maintain a single \`v=spf1\` TXT record per domain to avoid \`PermError\` failures.
- Publish a \`_dmarc\` TXT record specifying an enforcement policy (\`p=quarantine\` or \`p=reject\`) and reporting address.
- Verify custom DKIM selector records after activating new email infrastructure.`,
  },
  {
    id: 'blog_http_redirects_load_waterfall',
    title: 'Diagnosing Slow First-Byte Loads and Multi-Hop Redirect Chains',
    slug: 'diagnosing-slow-ttfb-and-redirect-chains',
    excerpt:
      'Discover how unoptimized HTTP-to-HTTPS and www canonical rules add unnecessary network round trips before HTML even begins downloading.',
    category: 'Performance Optimization',
    tags: ['TTFB', 'Redirects', 'Load Time', 'Performance'],
    authorName: 'MeshPilot Editorial Team',
    status: 'published',
    featured: false,
    readMinutes: 4,
    publishedAt: '2026-03-29T10:00:00.000Z',
    seoTitle: 'Diagnosing TTFB & Redirect Chains | MeshPilot Blog',
    seoDescription:
      'Use HTTP redirect hop tracing and load-time waterfalls to isolate latency bottlenecks in DNS, TLS, and TTFB.',
    createdAt: SEED_ISO,
    updatedAt: SEED_ISO,
    content: `## Hidden Latency Before Content Download

Users rarely notice a difference in origin CPU when DNS lookup, TLS negotiation, and unnecessary redirect hops consume hundreds of milliseconds before the browser receives the first byte of HTML.

## Eliminate Multi-Hop Canonical Chains

A common configuration mistake sends \`http://www.example.com\` to \`https://www.example.com\` (Hop 1), and then redirects \`https://www.example.com\` to \`https://example.com\` (Hop 2). Each extra hop forces a fresh HTTP request—and when hopping across hostnames, additional DNS and TLS overhead.

Collapse legacy rules so every variant resolves to the final canonical HTTPS URL in a single permanent \`301\` or \`308\` redirect.

## Isolate the Slowest Waterfall Stage

MeshPilot's **Load Time** analyzer splits total duration into DNS resolution, TCP connect, TLS handshake, server response (TTFB), and payload download. When TTFB dominates total duration, investigate database queries, upstream API calls, or CDN origin caching headers before tuning static assets.`,
  },
];

export const DEFAULT_GUIDE_ARTICLES: GuideArticleRecord[] = [
  {
    id: 'guide_dns_records',
    title: 'How to Check DNS Records',
    slug: 'how-to-check-dns-records',
    category: 'DNS & Email Authentication',
    summary:
      'Inspect A, AAAA, CNAME, MX, TXT, NS, SOA, SPF, and DMARC records to confirm domain routing and email posture.',
    diagramKey: 'dns-records',
    relatedToolId: 'dns',
    relatedBlogSlugs: ['dns-records-spf-dmarc-cutover-guide'],
    published: true,
    sortOrder: 1,
    createdAt: SEED_ISO,
    updatedAt: SEED_ISO,
    sections: [
      {
        heading: 'What DNS Records Reveal',
        body: 'DNS records map human-readable hostnames to IP addresses, mail exchangers, authoritative nameservers, and TXT verification policies such as SPF and DMARC.',
      },
      {
        heading: 'Step-by-Step Inspection Workflow',
        body: 'Follow these steps using MeshPilot DNS Records:',
        steps: [
          'Open DNS Records inside the MeshPilot dashboard and enter the bare domain (for example, example.com).',
          'Enable optional PTR lookup or enter your active DKIM selector in Advanced Options if auditing email authentication.',
          'Verify that A and AAAA records resolve to your intended edge or origin IPs with reasonable TTL values.',
          'Inspect TXT records for a single valid SPF policy and check the _dmarc summary for policy enforcement.',
        ],
      },
    ],
  },
  {
    id: 'guide_dns_propagation',
    title: 'How to Check DNS Propagation',
    slug: 'how-to-check-dns-propagation',
    category: 'DNS & Email Authentication',
    summary:
      'Compare DNS answers across independent public recursive resolvers after updating nameservers or A/CNAME records.',
    diagramKey: 'dns-propagation',
    relatedToolId: 'dns',
    relatedBlogSlugs: ['dns-records-spf-dmarc-cutover-guide'],
    published: true,
    sortOrder: 2,
    createdAt: SEED_ISO,
    updatedAt: SEED_ISO,
    sections: [
      {
        heading: 'Why Resolvers Show Different Answers',
        body: 'Recursive resolvers cache DNS records for up to the record TTL duration. Immediately after a record update, one resolver may return the updated IP while another serves cached records until its TTL expires.',
      },
      {
        heading: 'Verifying Multi-Resolver Convergence',
        body: 'Use MeshPilot to compare live recursive resolvers:',
        steps: [
          'Open DNS Records and enable the Multi-Resolver Propagation option.',
          'Run the scan and inspect returned IP sets and latency across Cloudflare (1.1.1.1), Google (8.8.8.8), and Quad9 (9.9.9.9).',
          'Wait for cached TTL windows to clear if any resolver still returns the prior destination before completing cutover checks.',
        ],
      },
    ],
  },
  {
    id: 'guide_http_status_codes',
    title: 'How to Analyze HTTP Status Codes',
    slug: 'how-to-analyze-http-status-codes',
    category: 'Availability & HTTP',
    summary:
      'Interpret 2xx, 3xx, 4xx, and 5xx HTTP responses alongside protocol comparison and security header telemetry.',
    diagramKey: 'http-status',
    relatedToolId: 'status',
    relatedBlogSlugs: ['diagnosing-slow-ttfb-and-redirect-chains'],
    published: true,
    sortOrder: 3,
    createdAt: SEED_ISO,
    updatedAt: SEED_ISO,
    sections: [
      {
        heading: 'Reading Status Classes Accurately',
        body: '2xx indicates successful responses; 3xx indicates redirection to another URL; 4xx identifies client/request issues such as 404 Not Found or 403 Forbidden; 5xx indicates upstream server or gateway failures such as 502 Bad Gateway or 504 Timeout.',
      },
      {
        heading: 'Protocol & Header Verification Steps',
        body: 'Use Site Status to diagnose availability cleanly:',
        steps: [
          'Submit your full https:// URL inside Site Status.',
          'Enable HTTP vs HTTPS comparison to confirm HTTP upgrades cleanly or responds as expected.',
          'Enable header capture to inspect Server, Content-Type, Strict-Transport-Security, and CSP headers.',
        ],
      },
    ],
  },
  {
    id: 'guide_301_vs_302',
    title: 'Understanding 301 vs 302 Redirects',
    slug: 'understanding-301-vs-302-redirects',
    category: 'Availability & HTTP',
    summary:
      'Learn when to use permanent vs temporary HTTP redirects, avoid redirect loops, and align apex/www canonical variants.',
    diagramKey: 'redirects',
    relatedToolId: 'redirect',
    relatedBlogSlugs: ['diagnosing-slow-ttfb-and-redirect-chains'],
    published: true,
    sortOrder: 4,
    createdAt: SEED_ISO,
    updatedAt: SEED_ISO,
    sections: [
      {
        heading: 'Permanent (301/308) vs Temporary (302/307)',
        body: 'Search engines transfer canonical ranking signals across permanent 301/308 redirects and index the destination URL. Temporary 302/307 redirects are meant for short-term maintenance or region routing where the original URL remains canonical.',
      },
      {
        heading: 'Auditing Redirect Chains',
        body: 'Check every hop with Redirect Check:',
        steps: [
          'Enter an incoming HTTP or subdomain URL (e.g. http://www.example.com).',
          'Review the hop-by-hop table for excessive hop counts (more than 2 hops) or circular loops.',
          'Enable canonical variant comparison to verify HTTP/HTTPS and www/apex variants converge to one URL.',
        ],
      },
    ],
  },
  {
    id: 'guide_broken_links',
    title: 'How to Find and Fix Broken Links',
    slug: 'how-to-find-and-fix-broken-links',
    category: 'Content & Site Quality',
    summary:
      'Identify dead internal routes, broken outbound citations, and server errors across key landing and documentation pages.',
    diagramKey: 'broken-links',
    relatedToolId: 'brokenlink',
    relatedBlogSlugs: [],
    published: true,
    sortOrder: 5,
    createdAt: SEED_ISO,
    updatedAt: SEED_ISO,
    sections: [
      {
        heading: 'Internal vs External Link Failures',
        body: 'Broken internal links damage navigation and crawlability directly within your site. External failures may reflect removed partner pages (404) or automated bot-mitigation rules (403) on third-party sites.',
      },
      {
        heading: 'Systematic Remediation Steps',
        body: 'Audit and export failing links:',
        steps: [
          'Run Broken Link Check against your homepage, documentation index, or release landing page.',
          'Filter by error category (404, 5xx, timeout, 403) and inspect internal vs external scope.',
          'Fix broken internal paths or add 301 redirects, and export CSV/PDF reports for team triage.',
        ],
      },
    ],
  },
  {
    id: 'guide_open_ports',
    title: 'Understanding Open Ports and Network Exposure',
    slug: 'understanding-open-ports-and-network-exposure',
    category: 'Network Security',
    summary:
      'Audit reachable TCP services responsibly on authorized infrastructure and reduce unintended administrative exposure.',
    diagramKey: 'open-ports',
    relatedToolId: 'openport',
    relatedBlogSlugs: ['practical-tls-certificate-checklist'],
    published: true,
    sortOrder: 6,
    createdAt: SEED_ISO,
    updatedAt: SEED_ISO,
    sections: [
      {
        heading: 'Reachability vs Confirmed Vulnerability',
        body: 'An open TCP port shows that a firewall or host listener accepts TCP handshakes on that port. While ports 80 and 443 are normal for public websites, exposed database or remote administration ports (22, 3389, 3306, 5432) deserve strict firewall review.',
      },
      {
        heading: 'Running Authorized Port Audits',
        body: 'Always verify authorization before scanning:',
        steps: [
          'Confirm ownership or explicit written authorization for the hostname or public IP.',
          'Add approved hosts to your Authorized Target Registry inside Workspace Settings.',
          'Review MeshPilot’s categorized exposure inventory (Web, Remote Admin, Database, Mail) and restrict non-public services to VPNs or allowlisted IPs.',
        ],
      },
    ],
  },
  {
    id: 'guide_tls_certificates',
    title: 'How to Inspect TLS Certificates',
    slug: 'how-to-inspect-tls-certificates',
    category: 'Network Security',
    summary:
      'Verify SSL/TLS certificate expiry, SAN hostname matching, intermediate chains, and TLS 1.3 support.',
    diagramKey: 'tls-handshake',
    relatedToolId: 'tls',
    relatedBlogSlugs: ['practical-tls-certificate-checklist'],
    published: true,
    sortOrder: 7,
    createdAt: SEED_ISO,
    updatedAt: SEED_ISO,
    sections: [
      {
        heading: 'Core Certificate Health Signals',
        body: 'A reliable HTTPS endpoint requires a non-expired leaf certificate, matching Subject Alternative Name entries, a complete intermediate chain signed by a trusted root CA, and modern TLS 1.2/1.3 protocol negotiation.',
      },
      {
        heading: 'Inspecting Your Domain',
        body: 'Check live TLS telemetry in seconds:',
        steps: [
          'Run TLS Scan with your domain name.',
          'Confirm SAN Hostname Match reports verified and check days remaining before expiration.',
          'Review supported protocol lists to verify deprecated SSLv3, TLS 1.0, and TLS 1.1 are disabled.',
        ],
      },
    ],
  },
  {
    id: 'guide_website_ping',
    title: 'How to Interpret Website Ping and Latency',
    slug: 'how-to-interpret-website-ping-and-latency',
    category: 'Network Performance',
    summary:
      'Evaluate min/avg/max RTT latency, jitter spread, packet loss, and cloud ICMP filtering behavior.',
    diagramKey: 'network-ping',
    relatedToolId: 'ping',
    relatedBlogSlugs: ['diagnosing-slow-ttfb-and-redirect-chains'],
    published: true,
    sortOrder: 8,
    createdAt: SEED_ISO,
    updatedAt: SEED_ISO,
    sections: [
      {
        heading: 'Latency, Jitter, and Packet Loss',
        body: 'Average RTT captures round-trip travel time in milliseconds, while jitter spread (max minus min RTT) reveals connection stability. Packet loss above 0% indicates dropped probes along the route—unless ICMP is intentionally blocked by a firewall.',
      },
      {
        heading: 'Establishing Baselines',
        body: 'Combine Ping with Site Status:',
        steps: [
          'Run Ping against your origin hostname or public IP.',
          'If ICMP reports unreachable while your website serves traffic normally, confirm HTTP availability via Site Status (many CDNs filter ICMP echo packets).',
          'Use Scan History comparison to spot latency spikes after routing or region changes.',
        ],
      },
    ],
  },
  {
    id: 'guide_load_time',
    title: 'How to Improve Website Load Time',
    slug: 'how-to-improve-website-load-time',
    category: 'Network Performance',
    summary:
      'Analyze DNS lookup, TCP connect, TLS handshake, TTFB, and payload transfer phases to pinpoint bottlenecks.',
    diagramKey: 'load-waterfall',
    relatedToolId: 'loadtime',
    relatedBlogSlugs: ['diagnosing-slow-ttfb-and-redirect-chains'],
    published: true,
    sortOrder: 9,
    createdAt: SEED_ISO,
    updatedAt: SEED_ISO,
    sections: [
      {
        heading: 'Reading the Five Timing Phases',
        body: 'Slow pages happen for different reasons: high DNS time points to nameserver latency; high TLS time suggests missing session resumption or extra hops; high TTFB indicates slow origin application code or uncached queries; high download time signals oversized payloads.',
      },
      {
        heading: 'Targeted Optimization Checklist',
        body: 'Fix the primary bottleneck stage identified by Load Time:',
        steps: [
          'Run Load Time and inspect the primary bottleneck indicator.',
          'For high TTFB, enable edge/CDN caching or optimize slow backend database queries.',
          'For high Download phase durations, enable Brotli/Gzip compression and trim unoptimized document sizes.',
        ],
      },
    ],
  },
  {
    id: 'guide_security_mistakes',
    title: 'Common Website Security Mistakes and How to Avoid Them',
    slug: 'common-website-security-mistakes',
    category: 'Security Best Practices',
    summary:
      'Prevent common operational pitfalls including expired TLS certs, missing email auth policies, leaked admin ports, and open redirect chains.',
    diagramKey: 'security-hygiene',
    relatedToolId: 'tls',
    relatedBlogSlugs: [
      'practical-tls-certificate-checklist',
      'dns-records-spf-dmarc-cutover-guide',
    ],
    published: true,
    sortOrder: 10,
    createdAt: SEED_ISO,
    updatedAt: SEED_ISO,
    sections: [
      {
        heading: 'Avoiding Preventable Misconfigurations',
        body: 'Many production security incidents begin as configuration drift: a forgotten staging port left open to 0.0.0.0/0, an unmonitored subdomain certificate expiring overnight, or missing SPF/DMARC policies permitting domain spoofing.',
      },
      {
        heading: 'Routine Multi-Tool Pre-Release Hygiene',
        body: 'Run a structured check across MeshPilot tools:',
        steps: [
          'Verify DNS Records for accurate A/AAAA/MX entries and active SPF + DMARC policies.',
          'Run TLS Scan and Site Status to confirm valid HTTPS, security headers, and clean redirect upgrades.',
          'Run Open Port Scanner on authorized servers to ensure only intended ports remain publicly reachable.',
        ],
      },
    ],
  },
];

export const DEFAULT_FAQ_ITEMS: FaqItemRecord[] = [
  {
    id: 'faq_gs_1',
    topic: 'Getting Started',
    question: 'Do public visitors consume scan credits or run live probes without an account?',
    answer:
      'No. All live diagnostic executions require an authenticated MeshPilot account. Public pages only illustrate sample telemetry and technical documentation.',
    sortOrder: 1,
    published: true,
    createdAt: SEED_ISO,
    updatedAt: SEED_ISO,
  },
  {
    id: 'faq_gs_2',
    topic: 'Getting Started',
    question: 'Which eight diagnostic scanners are included inside the dashboard?',
    answer:
      'MeshPilot provides DNS Records, Site Status, Redirect Check, Broken Link Check, Open Port Scanner, TLS Scan, Ping, and Load Time diagnostics.',
    sortOrder: 2,
    published: true,
    createdAt: SEED_ISO,
    updatedAt: SEED_ISO,
  },
  {
    id: 'faq_acc_1',
    topic: 'Account Management',
    question: 'How do I update my display name, company details, or password?',
    answer:
      'Open Profile from the user dashboard sidebar or /dashboard/profile to update your name, phone, company, job title, country, timezone, or rotate your account password.',
    sortOrder: 3,
    published: true,
    createdAt: SEED_ISO,
    updatedAt: SEED_ISO,
  },
  {
    id: 'faq_acc_2',
    topic: 'Account Management',
    question: 'Can I sign out of all active sessions at once?',
    answer:
      'Yes. In Profile -> Security Settings, use "Logout from all sessions" to invalidate all server-issued session cookies and tokens for your account.',
    sortOrder: 4,
    published: true,
    createdAt: SEED_ISO,
    updatedAt: SEED_ISO,
  },
  {
    id: 'faq_bill_1',
    topic: 'Subscriptions and Billing',
    question: 'What plan do newly registered users receive?',
    answer:
      'Every newly registered user starts strictly on the Free plan. Paid plan entitlements require either a verified Razorpay checkout payment or an authorized administrator assignment.',
    sortOrder: 5,
    published: true,
    createdAt: SEED_ISO,
    updatedAt: SEED_ISO,
  },
  {
    id: 'faq_bill_2',
    topic: 'Subscriptions and Billing',
    question: 'Where can I view invoices and manage my active subscription?',
    answer:
      'Visit /dashboard/billing (or Subscription & Billing in the dashboard sidebar) to inspect plan limits, monthly usage quotas, payment history, and downloadable invoices.',
    sortOrder: 6,
    published: true,
    createdAt: SEED_ISO,
    updatedAt: SEED_ISO,
  },
  {
    id: 'faq_rep_1',
    topic: 'Reports',
    question: 'What export formats does the Report Engine support?',
    answer:
      'Reports can be generated on the server as PDF, CSV, or JSON artifacts depending on your active subscription plan limits.',
    sortOrder: 7,
    published: true,
    createdAt: SEED_ISO,
    updatedAt: SEED_ISO,
  },
  {
    id: 'faq_dns_1',
    topic: 'DNS Tools',
    question: 'What input format should I use for DNS Records?',
    answer:
      'Enter a bare public domain name without protocol prefixes—for example, example.com rather than https://example.com/path.',
    sortOrder: 8,
    published: true,
    createdAt: SEED_ISO,
    updatedAt: SEED_ISO,
  },
  {
    id: 'faq_mon_1',
    topic: 'Website Monitoring',
    question: 'How does the Monitored Websites registry work?',
    answer:
      'Within your plan’s monitored website quota, you can register public domains in Settings/Monitoring, configure scan frequency, and review latest health status.',
    sortOrder: 9,
    published: true,
    createdAt: SEED_ISO,
    updatedAt: SEED_ISO,
  },
  {
    id: 'faq_sec_1',
    topic: 'Security',
    question: 'Why does MeshPilot reject localhost or private IP addresses?',
    answer:
      'To enforce strict SSRF protection, MeshPilot blocks loopback, private RFC 1918, link-local, and cloud metadata IPs both before and after DNS resolution.',
    sortOrder: 10,
    published: true,
    createdAt: SEED_ISO,
    updatedAt: SEED_ISO,
  },
  {
    id: 'faq_trb_1',
    topic: 'Troubleshooting',
    question: 'Why does Ping report unreachable when my website loads in a browser?',
    answer:
      'Many cloud firewalls and CDNs drop ICMP echo requests intentionally. Use Site Status to verify HTTPS origin and edge availability accurately.',
    sortOrder: 11,
    published: true,
    createdAt: SEED_ISO,
    updatedAt: SEED_ISO,
  },
];

export const DEFAULT_CHANGELOG_ENTRIES: ChangelogEntryRecord[] = [
  {
    id: 'chg_v1_4_0',
    version: 'v1.4.0',
    title: 'Public Company Platform, Learning Centre & CMS Expansion',
    category: 'Feature',
    releaseDate: '2026-04-01',
    summary:
      'Expanded the MeshPilot public site with full SaaS company, learning, security disclosure, partner, and operational transparency pages backed by admin CMS controls.',
    items: [
      'Added Resources and Company dropdown navigation plus comprehensive legal policy routes.',
      'Launched Blog & Insights, Learning Centre Guides with SVG technical diagrams, Searchable Help Centre, Changelog, and live System Status page.',
      'Added Careers, Partner Program, and Responsible Security Disclosure workflows with server-side validation, rate limiting, and safe file storage.',
      'Added RBAC-scoped Content Management inside the Admin Console.',
    ],
    published: true,
    createdAt: SEED_ISO,
    updatedAt: SEED_ISO,
  },
  {
    id: 'chg_v1_3_0',
    version: 'v1.3.0',
    title: 'User Profile Console, Subscription Sync & Billing Workspace',
    category: 'Improvement',
    releaseDate: '2026-03-20',
    summary:
      'Introduced dedicated /dashboard/profile and /dashboard/billing routes alongside authoritative server-side subscription synchronization.',
    items: [
      'Unified profile management with password rotation and logout-all-sessions enforcement.',
      'Synchronized admin-assigned plans and Razorpay checkout entitlements directly to customer dashboards.',
      'Added downloadable HTML/JSON billing invoices and full subscription status history.',
    ],
    published: true,
    createdAt: SEED_ISO,
    updatedAt: SEED_ISO,
  },
  {
    id: 'chg_v1_2_0',
    version: 'v1.2.0',
    title: 'Strict Backend Subscription Enforcement & Eight Diagnostic Scanners',
    category: 'Security Fix',
    releaseDate: '2026-03-05',
    summary:
      'Enforced server-side plan limits, atomic quota reservations, SSRF private-IP guards, and RBAC administrator separation.',
    items: [
      'Enforced Free-tier default on signup and backend quota verification on all 8 diagnostic scan endpoints.',
      'Added separate /login and /admin/login portals with HttpOnly signed sessions, CSRF protection, and optional TOTP 2FA.',
      'Implemented background PDF, CSV, and JSON report generation jobs.',
    ],
    published: true,
    createdAt: SEED_ISO,
    updatedAt: SEED_ISO,
  },
];

export const DEFAULT_LEGAL_DOCUMENTS: Record<LegalDocumentSlug, LegalDocumentRecord> = {
  privacy: {
    slug: 'privacy',
    title: 'Privacy Policy',
    subtitle:
      'How MeshPilot collects, stores, and protects account information, diagnostic telemetry, and inquiry submissions.',
    draftNotice: 'Draft Policy · Pending Formal Legal Review',
    lastUpdated: '2026-04-01',
    sections: [
      {
        heading: '1. Account & Profile Information',
        body: 'When you register or sign in using email/password or Google Authentication, MeshPilot stores your user identifier, email address, display name, optional organization profile fields, and authentication activity logs solely to operate and secure your account.',
      },
      {
        heading: '2. Diagnostic Scans, Authorized Targets & Reports',
        body: 'Targets submitted to our eight diagnostic tools, normalized scan outputs, generated PDF/CSV/JSON reports, and attested authorized target lists are scoped strictly to your authenticated workspace.',
      },
      {
        heading: '3. Public Forms, Career Applications & Attachments',
        body: 'Information and files submitted through Contact Us, Careers, Partner Program, Security Disclosure, or Newsletter forms are validated on the server and retained for administrative review. File attachments are stored outside public web roots and accessible only to authorized administrators.',
      },
      {
        heading: '4. Third-Party Infrastructure & API Providers',
        body: 'Live diagnostic checks route through configured backend diagnostic APIs (such as Geekflare), payment checkout integrates with Razorpay, and optional posture analysis uses server-side Gemini integration. Upstream API keys remain isolated on the backend server.',
      },
      {
        heading: '5. Data Retention & Access Requests',
        body: 'Report and workspace retention follow your active plan and platform settings. You may request account review or deletion through the Contact Us page.',
      },
    ],
  },
  terms: {
    slug: 'terms',
    title: 'Terms & Conditions',
    subtitle:
      'Rules governing account registration, diagnostic tool usage, billing cycles, and acceptable platform conduct.',
    draftNotice: 'Draft Terms · Pending Formal Legal Review',
    lastUpdated: '2026-04-01',
    sections: [
      {
        heading: '1. Account Eligibility & Security',
        body: 'You are responsible for maintaining the confidentiality of your account credentials and for all diagnostic scans executed within your workspace. Administrator portals are restricted strictly to explicitly authorized staff.',
      },
      {
        heading: '2. Authorized Testing Requirement',
        body: 'You may only scan domains, URLs, and public IP addresses that you own or have explicit authorization to test. Executing Open Port Scanner requires active ownership attestation and compliance with all applicable network security laws.',
      },
      {
        heading: '3. Subscription Plans, Billing & Cancellation',
        body: 'New accounts start on the Free tier. Paid subscriptions become active upon verified payment completion or authorized administrative assignment. Cancellations disable future automatic renewals while preserving access through the current paid period unless terminated for abuse.',
      },
      {
        heading: '4. Service Boundaries & Disclaimers',
        body: 'Diagnostic results reflect point-in-time network telemetry observed by upstream probes and do not constitute formal legal compliance certification or comprehensive penetration testing.',
      },
    ],
  },
  cookies: {
    slug: 'cookies',
    title: 'Cookie Policy',
    subtitle:
      'Details on essential session cookies, CSRF tokens, and browser storage used by MeshPilot.',
    draftNotice: 'Draft Policy · Pending Formal Legal Review',
    lastUpdated: '2026-04-01',
    sections: [
      {
        heading: '1. Essential Authentication & Security Cookies',
        body: 'MeshPilot uses HttpOnly signed cookies for user and administrator authentication sessions along with CSRF protection tokens required to secure state-changing API requests.',
      },
      {
        heading: '2. Client Identity Storage',
        body: 'If you sign in using Google Authentication via Firebase, Firebase stores session tokens locally in your browser so your workspace stays authenticated across page loads.',
      },
      {
        heading: '3. Absence of Cross-Site Ad Tracking',
        body: 'MeshPilot does not deploy third-party advertising cookies or cross-site behavioral ad trackers.',
      },
    ],
  },
  'acceptable-use': {
    slug: 'acceptable-use',
    title: 'Acceptable Use Policy',
    subtitle:
      'Permitted and prohibited uses of MeshPilot network diagnostics, API endpoints, and public forms.',
    draftNotice: 'Draft Policy · Pending Formal Legal Review',
    lastUpdated: '2026-04-01',
    sections: [
      {
        heading: '1. Authorized Infrastructure Only',
        body: 'Never target systems, servers, or domains without authorization. Attempting to scan private networks, loopback addresses, link-local addresses, or cloud metadata endpoints by circumventing SSRF protections is strictly prohibited.',
      },
      {
        heading: '2. Rate Limit Respect & Non-Abuse',
        body: 'Automated scraping, credential stuffing, denial-of-service attempts, bypassing subscription quota limits, or flooding public submission forms with spam is prohibited and may result in immediate account suspension.',
      },
      {
        heading: '3. Safe Security Disclosure Conduct',
        body: 'Security researchers reporting potential MeshPilot vulnerabilities via our Responsible Disclosure form must avoid accessing other users’ data, degrading availability, or exfiltrating records beyond minimal proof of concept.',
      },
    ],
  },
  'data-processing': {
    slug: 'data-processing',
    title: 'Data Processing Policy',
    subtitle:
      'Overview of operational data handling boundaries, third-party sub-processors, and workspace data lifecycle.',
    draftNotice: 'Draft Policy · Pending Formal Legal Review',
    lastUpdated: '2026-04-01',
    sections: [
      {
        heading: '1. Scope of Processed Operational Data',
        body: 'MeshPilot processes target hostnames/URLs submitted by authenticated users, resulting network telemetry, account identifiers, subscription records, and support/contact communications necessary to deliver the service.',
      },
      {
        heading: '2. Sub-Processor Categories',
        body: 'Depending on configured deployment integrations, data processing may involve cloud hosting infrastructure, Firebase Authentication/Firestore, Geekflare diagnostic APIs, Razorpay payment processing, transactional email delivery, and optional server-side AI scan analysis.',
      },
      {
        heading: '3. Security Controls & Isolation',
        body: 'Backend API routes validate authentication tokens and enforce role-based access control and ownership checks so customer scans, reports, and billing records remain isolated per account.',
      },
    ],
  },
};
