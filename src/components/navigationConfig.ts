import type { ScanToolId } from '../shared/types.ts';

export type NavSectionId =
  | 'overview'
  | ScanToolId
  | 'reports'
  | 'history'
  | 'subscription'
  | 'billing'
  | 'profile'
  | 'settings';

export interface NavItem {
  id: NavSectionId;
  label: string;
  group: 'core' | 'tools' | 'system';
}

export const SIDEBAR_NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', group: 'core' },
  { id: 'dns', label: 'DNS Records', group: 'tools' },
  { id: 'status', label: 'Site Status', group: 'tools' },
  { id: 'redirect', label: 'Redirect Check', group: 'tools' },
  { id: 'brokenlink', label: 'Broken Link Check', group: 'tools' },
  { id: 'openport', label: 'Open Port Scanner', group: 'tools' },
  { id: 'tls', label: 'TLS Scan', group: 'tools' },
  { id: 'ping', label: 'Ping', group: 'tools' },
  { id: 'loadtime', label: 'Load Time', group: 'tools' },
  { id: 'reports', label: 'Reports', group: 'system' },
  { id: 'history', label: 'Scan History', group: 'system' },
  { id: 'subscription', label: 'Subscription', group: 'system' },
  { id: 'billing', label: 'Billing', group: 'system' },
  { id: 'profile', label: 'Profile', group: 'system' },
  { id: 'settings', label: 'Settings', group: 'system' },
];

export interface ToolSpec {
  id: ScanToolId;
  title: string;
  endpoint: string;
  inputLabel: string;
  placeholder: string;
  description: string;
  requiresUrl: boolean;
  requiresAuthorizationGate?: boolean;
}

export const TOOL_SPECS: Record<ScanToolId, ToolSpec> = {
  dns: {
    id: 'dns',
    title: 'DNS Records',
    endpoint: '/dnsrecord',
    inputLabel: 'Domain Name',
    placeholder: 'example.com',
    description: 'Retrieve live A, AAAA, CNAME, MX, TXT, NS, and SOA records with TTL telemetry.',
    requiresUrl: false,
  },
  status: {
    id: 'status',
    title: 'Site Status',
    endpoint: '/up',
    inputLabel: 'Website URL',
    placeholder: 'https://example.com',
    description: 'Verify endpoint availability, HTTP response code, final resolved URL, and latency.',
    requiresUrl: true,
  },
  redirect: {
    id: 'redirect',
    title: 'Redirect Check',
    endpoint: '/redirectcheck',
    inputLabel: 'Website URL',
    placeholder: 'http://example.com',
    description: 'Trace complete HTTP redirect hop chains, status codes, destinations, and loops.',
    requiresUrl: true,
  },
  brokenlink: {
    id: 'brokenlink',
    title: 'Broken Link Check',
    endpoint: '/brokenlink',
    inputLabel: 'Page URL',
    placeholder: 'https://example.com',
    description: 'Audit outbound and internal links on a webpage to surface 4xx and 5xx failures.',
    requiresUrl: true,
  },
  openport: {
    id: 'openport',
    title: 'Open Port Scanner',
    endpoint: '/openport',
    inputLabel: 'Authorized Domain or Public IP',
    placeholder: 'example.com',
    description: 'Inspect exposed TCP ports and detected services on systems you are authorized to test.',
    requiresUrl: false,
    requiresAuthorizationGate: true,
  },
  tls: {
    id: 'tls',
    title: 'TLS Scan',
    endpoint: '/tlsscan',
    inputLabel: 'Domain Name',
    placeholder: 'example.com',
    description: 'Inspect certificate chain validity, issuer, expiry window, TLS versions, and warnings.',
    requiresUrl: false,
  },
  ping: {
    id: 'ping',
    title: 'Ping',
    endpoint: '/ping',
    inputLabel: 'Hostname or Public IP',
    placeholder: 'example.com',
    description: 'Measure network reachability, round-trip latency, and packet loss statistics.',
    requiresUrl: false,
  },
  loadtime: {
    id: 'loadtime',
    title: 'Load Time',
    endpoint: '/loadtime',
    inputLabel: 'Website URL',
    placeholder: 'https://example.com',
    description: 'Measure total load duration, DNS lookup, TCP handshake, TTFB, and content download.',
    requiresUrl: true,
  },
};
