import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Bell,
  ClipboardList,
  CreditCard,
  FileText,
  Globe,
  KeyRound,
  Layers,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  Megaphone,
  Menu,
  MessageSquare,
  RefreshCw,
  ScanLine,
  Settings,
  Shield,
  Tag,
  TrendingUp,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  fetchAdminApiConfigStatus,
  fetchGlobalSettingsFromServer,
  syncAdminDirectoryOnServer,
  syncCouponsOnServer,
  syncPlansOnServer,
} from '../../lib/adminApiClient.ts';
import {
  fetchAdminLoginActivityLogs,
  fetchAdminServerUserDirectory,
} from '../../lib/authApiClient.ts';
import {
  fetchAllAdminInvites,
  fetchAllAdminUsers,
  fetchAllAnnouncementsAdmin,
  fetchAllApiUsageSummaries,
  fetchAllAuditLogs,
  fetchAllContactSubmissionsAdmin,
  fetchAllCouponsAdmin,
  fetchAllCustomerProfiles,
  fetchAllMonitoredWebsitesAdmin,
  fetchAllNotificationLogsAdmin,
  fetchAllPaymentsAdmin,
  fetchAllPlansAdmin,
  fetchAllReportsAdmin,
  fetchAllScansAdmin,
  fetchAllSubscriptionsAdmin,
  fetchAllSupportTicketsAdmin,
  fetchCouponRedemptionsAdmin,
  fetchSystemSettingsFirestore,
} from '../../lib/adminStore.ts';
import { DEFAULT_PRICING_PLANS } from '../../lib/publicStore.ts';
import type {
  AdminInviteRecord,
  AdminSessionInfo,
  AdminUserRecord,
  AnnouncementRecord,
  ApiUsageLogEntry,
  ApiUsageSummary,
  AuditLogRecord,
  ContactSubmission,
  CouponCodeRecord,
  CouponRedemptionRecord,
  CustomerProfileRecord,
  LoginActivityLogEntry,
  MonitoredWebsiteRecord,
  NotificationLogRecord,
  PaymentTransactionRecord,
  PricingPlan,
  ReportRecord,
  ScanRecord,
  SupportTicketRecord,
  SystemSettingsConfig,
  UserSubscriptionRecord,
} from '../../shared/types.ts';
import {
  AdminPlansView,
  AdminPaymentsView,
  AdminRevenueView,
  AdminSubscriptionsView,
} from './AdminBillingViews.tsx';
import {
  AdminAuditLogsView,
  AdminGlobalSettingsView,
  AdminMonitoringAlertsView,
  AdminSystemHealthView,
} from './AdminGovernanceViews.tsx';
import {
  AdminApiManagementView,
  AdminReportsView,
  AdminScansView,
  AdminWebsitesView,
} from './AdminOperationsViews.tsx';
import { AdminOverviewView } from './AdminOverviewView.tsx';
import {
  AdminAnnouncementsView,
  AdminCouponsView,
  AdminTicketsView,
} from './AdminSupportAndCommsViews.tsx';
import { AdminAdministratorsView, AdminUsersView } from './AdminUsersAndAdminsView.tsx';
import {
  ADMIN_NAV_ITEMS,
  ADMIN_ROLE_LABELS,
  type AdminSectionId,
} from './adminNavConfig.ts';
import { type AdminToast, ToastStack } from './adminUi.tsx';

interface AdminShellProps {
  session: AdminSessionInfo;
  onLockAdminSession: () => void;
  onSignOut: () => Promise<void>;
  onGoPublic: () => void;
}

const DEFAULT_SETTINGS_FALLBACK: SystemSettingsConfig = {
  id: 'global',
  platformName: 'MeshPilot',
  supportEmail: 'support@meshpilot.io',
  brandTagline: 'Monitor. Secure. Optimize.',
  registrationEnabled: true,
  maintenanceMode: false,
  maintenanceMessage:
    'MeshPilot is undergoing scheduled maintenance. Diagnostic scanners will resume shortly.',
  enforceEmailVerification: true,
  requireAdmin2FA: false,
  sessionTimeoutMinutes: 120,
  maxFailedLogins: 5,
  defaultApiTimeoutMs: 30000,
  reportRetentionDays: 90,
  defaultReportFormats: ['pdf', 'csv', 'json'],
  emailAlertsEnabled: true,
  downtimeAlertsEnabled: true,
  tlsExpiryWarningDays: 30,
  dnsChangeAlertsEnabled: true,
  brokenLinkAlertsEnabled: true,
  scanFailureAlertsEnabled: true,
  scheduledScanAlertsEnabled: true,
};

function renderNavIcon(id: AdminSectionId) {
  const cls = 'w-4 h-4 shrink-0';
  switch (id) {
    case 'overview':
      return <LayoutDashboard className={cls} />;
    case 'users':
      return <Users className={cls} />;
    case 'administrators':
      return <Shield className={cls} />;
    case 'subscriptions':
      return <UserCheck className={cls} />;
    case 'plans':
      return <Layers className={cls} />;
    case 'payments':
      return <CreditCard className={cls} />;
    case 'revenue':
      return <TrendingUp className={cls} />;
    case 'coupons':
      return <Tag className={cls} />;
    case 'api':
      return <KeyRound className={cls} />;
    case 'scans':
      return <ScanLine className={cls} />;
    case 'reports':
      return <FileText className={cls} />;
    case 'websites':
      return <Globe className={cls} />;
    case 'monitoring':
      return <Bell className={cls} />;
    case 'tickets':
      return <MessageSquare className={cls} />;
    case 'announcements':
      return <Megaphone className={cls} />;
    case 'logs':
      return <ClipboardList className={cls} />;
    case 'health':
      return <Activity className={cls} />;
    case 'settings':
      return <Settings className={cls} />;
  }
}

export function AdminShell({
  session,
  onLockAdminSession,
  onSignOut,
  onGoPublic,
}: AdminShellProps) {
  const [activeSection, setActiveSection] = useState<AdminSectionId>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [toasts, setToasts] = useState<AdminToast[]>([]);

  // Datasets
  const [users, setUsers] = useState<CustomerProfileRecord[]>([]);
  const [admins, setAdmins] = useState<AdminUserRecord[]>([]);
  const [invites, setInvites] = useState<AdminInviteRecord[]>([]);
  const [scans, setScans] = useState<ScanRecord[]>([]);
  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [subscriptions, setSubscriptions] = useState<UserSubscriptionRecord[]>([]);
  const [plans, setPlans] = useState<PricingPlan[]>(DEFAULT_PRICING_PLANS);
  const [payments, setPayments] = useState<PaymentTransactionRecord[]>([]);
  const [websites, setWebsites] = useState<MonitoredWebsiteRecord[]>([]);
  const [notificationLogs, setNotificationLogs] = useState<NotificationLogRecord[]>([]);
  const [tickets, setTickets] = useState<SupportTicketRecord[]>([]);
  const [inquiries, setInquiries] = useState<ContactSubmission[]>([]);
  const [coupons, setCoupons] = useState<CouponCodeRecord[]>([]);
  const [redemptions, setRedemptions] = useState<CouponRedemptionRecord[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [loginLogs, setLoginLogs] = useState<LoginActivityLogEntry[]>([]);
  const [apiUsageSummaries, setApiUsageSummaries] = useState<ApiUsageSummary[]>([]);
  const [apiLogs, setApiLogs] = useState<ApiUsageLogEntry[]>([]);
  const [lastCreditsRemaining, setLastCreditsRemaining] = useState<number | null>(null);
  const [settings, setSettings] = useState<SystemSettingsConfig>(DEFAULT_SETTINGS_FALLBACK);

  const pushToast = useCallback((tone: 'success' | 'error', message: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, tone, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5500);
  }, []);

  const permittedNavItems = useMemo(
    () => ADMIN_NAV_ITEMS.filter((item) => item.allowedRoles.includes(session.role)),
    [session.role]
  );

  // Ensure activeSection remains allowed if role changes
  useEffect(() => {
    if (!permittedNavItems.some((i) => i.id === activeSection)) {
      setActiveSection('overview');
    }
  }, [permittedNavItems, activeSection]);

  const loadAllPermittedData = useCallback(
    async (isBackgroundRefresh = false) => {
      if (isBackgroundRefresh) setRefreshing(true);
      else setLoading(true);

      const isSuper = session.role === 'super_admin';
      const isAdminOrSuper = session.role === 'super_admin' || session.role === 'admin';

      try {
        const [
          usersRes,
          subsRes,
          plansRes,
          ticketsRes,
          inquiriesRes,
          announcementsRes,
          adminsRes,
          scansRes,
          reportsRes,
          websitesRes,
          notifRes,
          apiUsageRes,
          invitesRes,
          paymentsRes,
          couponsRes,
          redemptionsRes,
          auditRes,
          apiStatusRes,
          serverSettingsRes,
          fsSettingsRes,
          serverUsersRes,
          loginLogsRes,
        ] = await Promise.all([
          fetchAllCustomerProfiles().catch(() => [] as CustomerProfileRecord[]),
          fetchAllSubscriptionsAdmin().catch(() => [] as UserSubscriptionRecord[]),
          fetchAllPlansAdmin().catch(() => [] as PricingPlan[]),
          fetchAllSupportTicketsAdmin().catch(() => [] as SupportTicketRecord[]),
          fetchAllContactSubmissionsAdmin().catch(() => [] as ContactSubmission[]),
          fetchAllAnnouncementsAdmin().catch(() => [] as AnnouncementRecord[]),
          isAdminOrSuper ? fetchAllAdminUsers().catch(() => [] as AdminUserRecord[]) : Promise.resolve([]),
          isAdminOrSuper ? fetchAllScansAdmin().catch(() => [] as ScanRecord[]) : Promise.resolve([]),
          isAdminOrSuper ? fetchAllReportsAdmin().catch(() => [] as ReportRecord[]) : Promise.resolve([]),
          isAdminOrSuper
            ? fetchAllMonitoredWebsitesAdmin().catch(() => [] as MonitoredWebsiteRecord[])
            : Promise.resolve([]),
          isAdminOrSuper
            ? fetchAllNotificationLogsAdmin().catch(() => [] as NotificationLogRecord[])
            : Promise.resolve([]),
          isAdminOrSuper
            ? fetchAllApiUsageSummaries().catch(() => [] as ApiUsageSummary[])
            : Promise.resolve([]),
          isSuper ? fetchAllAdminInvites().catch(() => [] as AdminInviteRecord[]) : Promise.resolve([]),
          isSuper
            ? fetchAllPaymentsAdmin().catch(() => [] as PaymentTransactionRecord[])
            : Promise.resolve([]),
          isSuper ? fetchAllCouponsAdmin().catch(() => [] as CouponCodeRecord[]) : Promise.resolve([]),
          isSuper
            ? fetchCouponRedemptionsAdmin().catch(() => [] as CouponRedemptionRecord[])
            : Promise.resolve([]),
          isSuper ? fetchAllAuditLogs().catch(() => [] as AuditLogRecord[]) : Promise.resolve([]),
          isSuper ? fetchAdminApiConfigStatus().catch(() => null) : Promise.resolve(null),
          isSuper ? fetchGlobalSettingsFromServer().catch(() => null) : Promise.resolve(null),
          isSuper ? fetchSystemSettingsFirestore().catch(() => null) : Promise.resolve(null),
          fetchAdminServerUserDirectory(session.sessionToken).catch(() => [] as CustomerProfileRecord[]),
          isAdminOrSuper
            ? fetchAdminLoginActivityLogs(session.sessionToken).catch(
                () => [] as LoginActivityLogEntry[]
              )
            : Promise.resolve([]),
        ]);

        const mergedUsersMap = new Map<string, CustomerProfileRecord>();
        for (const su of serverUsersRes) {
          mergedUsersMap.set(su.uid, su);
        }
        for (const fu of usersRes) {
          const prev = mergedUsersMap.get(fu.uid);
          mergedUsersMap.set(fu.uid, prev ? { ...prev, ...fu } : fu);
        }
        setUsers(Array.from(mergedUsersMap.values()));
        setSubscriptions(subsRes);
        const effectivePlans = plansRes.length > 0 ? plansRes : DEFAULT_PRICING_PLANS;
        setPlans(effectivePlans);
        setTickets(ticketsRes);
        setInquiries(inquiriesRes);
        setAnnouncements(announcementsRes);

        if (isAdminOrSuper) {
          setAdmins(adminsRes);
          setScans(scansRes);
          setReports(reportsRes);
          setWebsites(websitesRes);
          setNotificationLogs(notifRes);
          setApiUsageSummaries(apiUsageRes);
          setLoginLogs(loginLogsRes);
        }

        if (isSuper) {
          setInvites(invitesRes);
          setPayments(paymentsRes);
          setCoupons(couponsRes);
          setRedemptions(redemptionsRes);
          setAuditLogs(auditRes);
          if (apiStatusRes) {
            setApiLogs(apiStatusRes.logs);
            setLastCreditsRemaining(apiStatusRes.summary.lastCreditsRemaining);
          }
          const resolvedSettings = fsSettingsRes || serverSettingsRes;
          if (resolvedSettings) {
            setSettings(resolvedSettings);
          }

          // Synchronize plans, coupons, and admin directory into Express runtime enforcement state
          void syncPlansOnServer(effectivePlans).catch(() => {});
          if (couponsRes.length > 0) {
            void syncCouponsOnServer(couponsRes).catch(() => {});
          }
          for (const adm of adminsRes) {
            void syncAdminDirectoryOnServer({
              action: 'upsert',
              uid: adm.uid,
              email: adm.email,
              displayName: adm.displayName,
              role: adm.role,
              status: adm.status,
              assignedUserIds: adm.assignedUserIds || [],
            }).catch(() => {});
          }
        }
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : 'Failed to load admin console.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [session.role, pushToast]
  );

  useEffect(() => {
    void loadAllPermittedData(false);
  }, [loadAllPermittedData]);

  const currentNav = useMemo(
    () => permittedNavItems.find((i) => i.id === activeSection) ?? permittedNavItems[0],
    [permittedNavItems, activeSection]
  );

  const navGroups = useMemo(() => {
    const groups: Array<{
      name: 'Core' | 'Users & Access' | 'Billing & Growth' | 'Operations' | 'Support & Governance';
      items: typeof permittedNavItems;
    }> = [
      { name: 'Core', items: [] },
      { name: 'Users & Access', items: [] },
      { name: 'Billing & Growth', items: [] },
      { name: 'Operations', items: [] },
      { name: 'Support & Governance', items: [] },
    ];
    for (const item of permittedNavItems) {
      groups.find((g) => g.name === item.group)?.items.push(item);
    }
    return groups.filter((g) => g.items.length > 0);
  }, [permittedNavItems]);

  const sidebarBody = (
    <div className="flex flex-col h-full bg-[#0C1322] border-r border-slate-800/80 w-[260px]">
      <div className="h-16 px-4 border-b border-slate-800/80 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-black border border-slate-700/80 overflow-hidden shrink-0">
            <img
              src="/assets/aistudio/logo-128_8b9eedd3.png"
              alt="MeshPilot logo"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-100 truncate">MeshPilot Admin</div>
            <div className="text-[11px] font-mono text-emerald-400 truncate">
              {ADMIN_ROLE_LABELS[session.role]}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          className="lg:hidden p-1.5 text-slate-400 hover:text-white"
          aria-label="Close navigation"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {navGroups.map((group) => (
          <div key={group.name} className="space-y-1">
            <div className="px-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              {group.name}
            </div>
            {group.items.map((item) => {
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveSection(item.id);
                    setMobileNavOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors text-left ${
                    active
                      ? 'bg-emerald-600/15 text-emerald-300 border border-emerald-500/30'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800/60 border border-transparent'
                  }`}
                >
                  {renderNavIcon(item.id)}
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-slate-800/80 space-y-2 text-xs">
        <button
          type="button"
          onClick={onGoPublic}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-lg bg-[#090E1A] hover:bg-slate-800 text-slate-300 border border-slate-800"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to MeshPilot Site</span>
        </button>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onLockAdminSession}
            className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Lock</span>
          </button>
          <button
            type="button"
            onClick={() => void onSignOut()}
            className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-red-950/30 hover:bg-red-900/40 text-red-300 border border-red-900/50"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#090E1A] text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block shrink-0 sticky top-0 h-screen">{sidebarBody}</aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-black/70 flex"
          onClick={() => setMobileNavOpen(false)}
        >
          <div onClick={(e) => e.stopPropagation()}>{sidebarBody}</div>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Breadcrumb Bar */}
        <header className="h-16 px-4 sm:px-6 lg:px-8 border-b border-slate-800/80 bg-[#0C1322] flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open admin navigation"
              className="lg:hidden p-2 rounded-lg bg-slate-800 text-slate-200"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-100 truncate">
                {currentNav?.label}
              </div>
              <div className="text-xs text-slate-400 truncate hidden sm:block">
                {currentNav?.description}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0 text-xs">
            <div className="hidden md:flex flex-col items-end">
              <span className="font-mono text-slate-200">{session.email}</span>
              <span className="font-mono text-[11px] text-emerald-400">
                {ADMIN_ROLE_LABELS[session.role]}
              </span>
            </div>
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void loadAllPermittedData(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
            >
              {refreshing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {loading ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-28 rounded-xl bg-[#111827] border border-slate-800/80 animate-pulse"
                  />
                ))}
              </div>
              <div className="h-72 rounded-xl bg-[#111827] border border-slate-800/80 animate-pulse" />
            </div>
          ) : (
            <>
              {activeSection === 'overview' && (
                <AdminOverviewView
                  role={session.role}
                  users={users}
                  scans={scans}
                  reports={reports}
                  subscriptions={subscriptions}
                  plans={plans}
                  payments={payments}
                  websites={websites}
                  tickets={tickets}
                  apiUsageSummaries={apiUsageSummaries}
                  apiLogs={apiLogs}
                  lastCreditsRemaining={lastCreditsRemaining}
                  onNavigate={setActiveSection}
                />
              )}

              {activeSection === 'users' && (
                <AdminUsersView
                  session={session}
                  users={users}
                  admins={admins}
                  scans={scans}
                  reports={reports}
                  subscriptions={subscriptions}
                  apiUsageSummaries={apiUsageSummaries}
                  onRefresh={() => loadAllPermittedData(true)}
                  onToast={pushToast}
                />
              )}

              {activeSection === 'administrators' && session.role === 'super_admin' && (
                <AdminAdministratorsView
                  session={session}
                  admins={admins}
                  invites={invites}
                  users={users}
                  onRefresh={() => loadAllPermittedData(true)}
                  onToast={pushToast}
                />
              )}

              {activeSection === 'subscriptions' && (
                <AdminSubscriptionsView
                  session={session}
                  users={users}
                  admins={admins}
                  subscriptions={subscriptions}
                  plans={plans}
                  onRefresh={() => loadAllPermittedData(true)}
                  onToast={pushToast}
                />
              )}

              {activeSection === 'plans' && session.role === 'super_admin' && (
                <AdminPlansView
                  session={session}
                  plans={plans}
                  onRefresh={() => loadAllPermittedData(true)}
                  onToast={pushToast}
                />
              )}

              {activeSection === 'payments' && session.role === 'super_admin' && (
                <AdminPaymentsView
                  session={session}
                  payments={payments}
                  onRefresh={() => loadAllPermittedData(true)}
                  onToast={pushToast}
                />
              )}

              {activeSection === 'revenue' && session.role === 'super_admin' && (
                <AdminRevenueView
                  payments={payments}
                  subscriptions={subscriptions}
                  plans={plans}
                />
              )}

              {activeSection === 'coupons' && session.role === 'super_admin' && (
                <AdminCouponsView
                  session={session}
                  coupons={coupons}
                  redemptions={redemptions}
                  plans={plans}
                  onRefresh={() => loadAllPermittedData(true)}
                  onToast={pushToast}
                />
              )}

              {activeSection === 'api' && session.role === 'super_admin' && (
                <AdminApiManagementView session={session} onToast={pushToast} />
              )}

              {activeSection === 'scans' && session.role !== 'support_admin' && (
                <AdminScansView
                  session={session}
                  scans={scans}
                  users={users}
                  admins={admins}
                  onRefresh={() => loadAllPermittedData(true)}
                  onToast={pushToast}
                />
              )}

              {activeSection === 'reports' && session.role !== 'support_admin' && (
                <AdminReportsView
                  session={session}
                  reports={reports}
                  users={users}
                  retentionDays={settings.reportRetentionDays}
                  onRefresh={() => loadAllPermittedData(true)}
                  onToast={pushToast}
                />
              )}

              {activeSection === 'websites' && session.role !== 'support_admin' && (
                <AdminWebsitesView
                  session={session}
                  websites={websites}
                  onRefresh={() => loadAllPermittedData(true)}
                  onToast={pushToast}
                />
              )}

              {activeSection === 'monitoring' && session.role !== 'support_admin' && (
                <AdminMonitoringAlertsView
                  session={session}
                  settings={settings}
                  notificationLogs={notificationLogs}
                  onSettingsUpdated={setSettings}
                  onToast={pushToast}
                />
              )}

              {activeSection === 'tickets' && (
                <AdminTicketsView
                  session={session}
                  tickets={tickets}
                  inquiries={inquiries}
                  admins={admins}
                  onRefresh={() => loadAllPermittedData(true)}
                  onToast={pushToast}
                />
              )}

              {activeSection === 'announcements' && (
                <AdminAnnouncementsView
                  session={session}
                  announcements={announcements}
                  plans={plans}
                  users={users}
                  onRefresh={() => loadAllPermittedData(true)}
                  onToast={pushToast}
                />
              )}

              {activeSection === 'logs' && session.role === 'super_admin' && (
                <AdminAuditLogsView logs={auditLogs} loginLogs={loginLogs} />
              )}

              {activeSection === 'health' && session.role !== 'support_admin' && (
                <AdminSystemHealthView
                  session={session}
                  onSettingsUpdated={setSettings}
                  onToast={pushToast}
                />
              )}

              {activeSection === 'settings' && session.role === 'super_admin' && (
                <AdminGlobalSettingsView
                  session={session}
                  settings={settings}
                  onSettingsUpdated={setSettings}
                  onToast={pushToast}
                />
              )}
            </>
          )}
        </main>
      </div>

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}
