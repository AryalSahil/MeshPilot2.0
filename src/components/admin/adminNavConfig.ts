import type { AdminRole } from '../../shared/types.ts';

export type AdminSectionId =
  | 'overview'
  | 'users'
  | 'administrators'
  | 'subscriptions'
  | 'plans'
  | 'payments'
  | 'revenue'
  | 'api'
  | 'scans'
  | 'reports'
  | 'websites'
  | 'monitoring'
  | 'tickets'
  | 'coupons'
  | 'announcements'
  | 'cms'
  | 'logs'
  | 'health'
  | 'settings';

export interface AdminNavItem {
  id: AdminSectionId;
  label: string;
  group: 'Core' | 'Users & Access' | 'Billing & Growth' | 'Operations' | 'Support & Governance';
  allowedRoles: AdminRole[];
  description: string;
}

export const ADMIN_NAV_ITEMS: AdminNavItem[] = [
  {
    id: 'overview',
    label: 'Overview',
    group: 'Core',
    allowedRoles: ['super_admin', 'admin', 'support_admin'],
    description: 'Platform KPIs, live analytics, and operational telemetry across MeshPilot.',
  },
  {
    id: 'users',
    label: 'User Management',
    group: 'Users & Access',
    allowedRoles: ['super_admin', 'admin', 'support_admin'],
    description: 'Search customers, inspect diagnostic usage, manage status, and record admin notes.',
  },
  {
    id: 'administrators',
    label: 'Administrators',
    group: 'Users & Access',
    allowedRoles: ['super_admin'],
    description: 'Invite team administrators, enforce RBAC roles, assign user scopes, and reset 2FA.',
  },
  {
    id: 'subscriptions',
    label: 'Subscriptions',
    group: 'Billing & Growth',
    allowedRoles: ['super_admin', 'admin', 'support_admin'],
    description: 'View and manage customer plan assignments, renewals, trials, and suspensions.',
  },
  {
    id: 'plans',
    label: 'Plans & Pricing',
    group: 'Billing & Growth',
    allowedRoles: ['super_admin'],
    description: 'Configure INR plans, tool inclusions, scan quotas, and entitlement limits.',
  },
  {
    id: 'payments',
    label: 'Payments',
    group: 'Billing & Growth',
    allowedRoles: ['super_admin'],
    description: 'Verified Razorpay transaction ledger, failures, invoices, and refund records.',
  },
  {
    id: 'revenue',
    label: 'Revenue Analytics',
    group: 'Billing & Growth',
    allowedRoles: ['super_admin'],
    description: 'Collected INR revenue vs projected MRR/ARR, plan revenue split, and refunds.',
  },
  {
    id: 'coupons',
    label: 'Coupons & Promotions',
    group: 'Billing & Growth',
    allowedRoles: ['super_admin'],
    description: 'Create and audit discount codes with expiry, plan scope, and usage limits.',
  },
  {
    id: 'api',
    label: 'API Management',
    group: 'Operations',
    allowedRoles: ['super_admin'],
    description: 'Geekflare API key status, live probe testing, request logs, latency, and credits.',
  },
  {
    id: 'scans',
    label: 'Scan Management',
    group: 'Operations',
    allowedRoles: ['super_admin', 'admin'],
    description: 'Inspect all diagnostic scans across 8 tools and retry eligible failed checks.',
  },
  {
    id: 'reports',
    label: 'Report Management',
    group: 'Operations',
    allowedRoles: ['super_admin', 'admin'],
    description: 'Audit generated PDF/CSV/JSON reports, download exports, and enforce retention.',
  },
  {
    id: 'websites',
    label: 'Websites & Domains',
    group: 'Operations',
    allowedRoles: ['super_admin', 'admin'],
    description: 'Central registry of customer monitored domains, schedules, and pause controls.',
  },
  {
    id: 'monitoring',
    label: 'Monitoring & Alerts',
    group: 'Operations',
    allowedRoles: ['super_admin', 'admin'],
    description: 'Email alert toggles, expiry thresholds, and notification delivery logs.',
  },
  {
    id: 'tickets',
    label: 'Support Tickets',
    group: 'Support & Governance',
    allowedRoles: ['super_admin', 'admin', 'support_admin'],
    description: 'Respond to customer tickets, manage priorities, assign staff, and review inquiries.',
  },
  {
    id: 'announcements',
    label: 'Announcements',
    group: 'Support & Governance',
    allowedRoles: ['super_admin', 'admin', 'support_admin'],
    description: 'Publish targeted maintenance or feature notices across plans or user groups.',
  },
  {
    id: 'cms',
    label: 'Content & Company CMS',
    group: 'Support & Governance',
    allowedRoles: ['super_admin', 'admin', 'support_admin'],
    description:
      'Manage blog posts, guides, FAQs, changelog, legal policies, careers, partners, security reports, and inquiries.',
  },
  {
    id: 'logs',
    label: 'Activity Logs',
    group: 'Support & Governance',
    allowedRoles: ['super_admin'],
    description: 'Immutable audit trail of sensitive administrative mutations and logins.',
  },
  {
    id: 'health',
    label: 'System Health',
    group: 'Support & Governance',
    allowedRoles: ['super_admin', 'admin'],
    description: 'Backend, Firestore, Geekflare, report engine health, and Maintenance Mode.',
  },
  {
    id: 'settings',
    label: 'Global Settings',
    group: 'Support & Governance',
    allowedRoles: ['super_admin'],
    description: 'Platform configuration, security rules, TOTP 2FA setup, and passcode rotation.',
  },
];

export const ADMIN_ROLE_LABELS: Record<AdminRole, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  support_admin: 'Support Admin',
};
