import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Bell,
  BookOpen,
  ClipboardList,
  CreditCard,
  FileText,
  Globe,
  KeyRound,
  Layers,
  LayoutDashboard,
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
import { doc, getDoc } from 'firebase/firestore';
import {
  type AdminSubscriptionOverviewResponse,
  type EnrichedAdminSubscription,
  fetchAdminApiConfigStatus,
  fetchAdminSubscriptionsOverview,
  fetchAdminWorkspaceOverview,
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
import { auth, db } from '../../lib/firebase.ts';
import { timestampToMillis } from '../../lib/firestoreStore.ts';
import { useGsapPageTransition } from '../../lib/gsapAnimations.ts';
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
  InvoiceRecord,
  LoginActivityLogEntry,
  MonitoredWebsiteRecord,
  NotificationLogRecord,
  PaymentTransactionRecord,
  PricingPlan,
  ReportRecord,
  ScanRecord,
  SubscriptionAssignmentHistoryEntry,
  SubscriptionStatusHistoryEntry,
  SupportTicketRecord,
  SystemSettingsConfig,
  UserSubscriptionRecord,
} from '../../shared/types.ts';
import { MpBadge, MpButton, MpSkeleton, ThemeToggleButton } from '../ui/MonochromePrimitives.tsx';
import {
  ADMIN_NAV_ITEMS,
  ADMIN_ROLE_LABELS,
  type AdminSectionId,
} from './adminNavConfig.ts';
import { AdminCmsViews } from './AdminCmsViews.tsx';
import {
  AdminPaymentsView,
  AdminPlansView,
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
import { type AdminToast, ToastStack } from './adminUi.tsx';

interface AdminShellProps {
  session: AdminSessionInfo;
  onLockAdminSession: () => void;
  onSignOut: () => Promise<void>;
  onGoPublic: () => void;
  onPublicSettingsChanged?: (settings: SystemSettingsConfig) => void;
}

const DEFAULT_SETTINGS_FALLBACK: SystemSettingsConfig = {
  id: 'global',
  platformName: 'MeshPilot',
  supportEmail: 'support@meshpilot.io',
  brandTagline: 'Monitor. Secure. Optimize.',
  registrationEnabled: true,
  maintenanceMode: false,
  maintenanceHeading: '',
  maintenanceMessage:
    'MeshPilot is currently undergoing scheduled maintenance. We are improving our infrastructure and services to deliver a faster, more reliable experience.',
  maintenanceReason: '',
  maintenanceStartAt: '',
  maintenanceEndAt: '',
  maintenanceLatestUpdate: '',
  maintenanceProgressPercent: null,
  maintenanceRetryLater: true,
  maintenanceSupportUrl: '/contact',
  maintenanceServiceStatuses: {},
  maintenanceUpdatedAt: '',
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
    case 'cms':
      return <BookOpen className={cls} />;
    case 'logs':
      return <ClipboardList className={cls} />;
    case 'health':
      return <Activity className={cls} />;
    case 'settings':
      return <Settings className={cls} />;
  }
}

async function canUseVerifiedFirebaseAdmin(session: AdminSessionInfo): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  const userEmail = (user.email || '').trim().toLowerCase();
  if (!userEmail || userEmail !== session.email.trim().toLowerCase()) return false;
  if (userEmail === 'sahil265064@gmail.com') return true;
  try {
    const snap = await getDoc(doc(db, 'adminUsers', user.uid));
    return snap.exists() && snap.data()?.status === 'active';
  } catch {
    return false;
  }
}

function mergeByKey<T>(primary: T[], secondary: T[], getKey: (item: T) => string): T[] {
  const map = new Map<string, T>();
  for (const item of secondary) {
    map.set(getKey(item), item);
  }
  for (const item of primary) {
    map.set(getKey(item), item);
  }
  return Array.from(map.values());
}

export function AdminShell({
  session,
  onLockAdminSession,
  onSignOut,
  onGoPublic,
  onPublicSettingsChanged,
}: AdminShellProps) {
  const [activeSection, setActiveSection] = useState<AdminSectionId>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [toasts, setToasts] = useState<AdminToast[]>([]);

  const contentRef = useRef<HTMLDivElement>(null);
  useGsapPageTransition(contentRef, activeSection);

  // Datasets
  const [users, setUsers] = useState<CustomerProfileRecord[]>([]);
  const [admins, setAdmins] = useState<AdminUserRecord[]>([]);
  const [invites, setInvites] = useState<AdminInviteRecord[]>([]);
  const [scans, setScans] = useState<ScanRecord[]>([]);
  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [subscriptions, setSubscriptions] = useState<UserSubscriptionRecord[]>([]);
  const [enrichedSubscriptions, setEnrichedSubscriptions] = useState<EnrichedAdminSubscription[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [assignmentHistory, setAssignmentHistory] = useState<SubscriptionAssignmentHistoryEntry[]>([]);
  const [statusHistory, setStatusHistory] = useState<SubscriptionStatusHistoryEntry[]>([]);
  const [adminSubMetrics, setAdminSubMetrics] = useState<AdminSubscriptionOverviewResponse['metrics'] | null>(null);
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
        const useFirestoreAdmin = await canUseVerifiedFirebaseAdmin(session);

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
          subOverviewRes,
          workspaceOverviewRes,
        ] = await Promise.all([
          useFirestoreAdmin
            ? fetchAllCustomerProfiles().catch(() => [] as CustomerProfileRecord[])
            : Promise.resolve([] as CustomerProfileRecord[]),
          useFirestoreAdmin
            ? fetchAllSubscriptionsAdmin().catch(() => [] as UserSubscriptionRecord[])
            : Promise.resolve([] as UserSubscriptionRecord[]),
          useFirestoreAdmin
            ? fetchAllPlansAdmin().catch(() => [] as PricingPlan[])
            : Promise.resolve([] as PricingPlan[]),
          useFirestoreAdmin
            ? fetchAllSupportTicketsAdmin().catch(() => [] as SupportTicketRecord[])
            : Promise.resolve([] as SupportTicketRecord[]),
          useFirestoreAdmin
            ? fetchAllContactSubmissionsAdmin().catch(() => [] as ContactSubmission[])
            : Promise.resolve([] as ContactSubmission[]),
          useFirestoreAdmin
            ? fetchAllAnnouncementsAdmin().catch(() => [] as AnnouncementRecord[])
            : Promise.resolve([] as AnnouncementRecord[]),
          useFirestoreAdmin && isAdminOrSuper
            ? fetchAllAdminUsers().catch(() => [] as AdminUserRecord[])
            : Promise.resolve([] as AdminUserRecord[]),
          useFirestoreAdmin && isAdminOrSuper
            ? fetchAllScansAdmin().catch(() => [] as ScanRecord[])
            : Promise.resolve([] as ScanRecord[]),
          useFirestoreAdmin && isAdminOrSuper
            ? fetchAllReportsAdmin().catch(() => [] as ReportRecord[])
            : Promise.resolve([] as ReportRecord[]),
          useFirestoreAdmin && isAdminOrSuper
            ? fetchAllMonitoredWebsitesAdmin().catch(() => [] as MonitoredWebsiteRecord[])
            : Promise.resolve([] as MonitoredWebsiteRecord[]),
          useFirestoreAdmin && isAdminOrSuper
            ? fetchAllNotificationLogsAdmin().catch(() => [] as NotificationLogRecord[])
            : Promise.resolve([] as NotificationLogRecord[]),
          useFirestoreAdmin && isAdminOrSuper
            ? fetchAllApiUsageSummaries().catch(() => [] as ApiUsageSummary[])
            : Promise.resolve([] as ApiUsageSummary[]),
          useFirestoreAdmin && isSuper
            ? fetchAllAdminInvites().catch(() => [] as AdminInviteRecord[])
            : Promise.resolve([] as AdminInviteRecord[]),
          useFirestoreAdmin && isSuper
            ? fetchAllPaymentsAdmin().catch(() => [] as PaymentTransactionRecord[])
            : Promise.resolve([] as PaymentTransactionRecord[]),
          useFirestoreAdmin && isSuper
            ? fetchAllCouponsAdmin().catch(() => [] as CouponCodeRecord[])
            : Promise.resolve([] as CouponCodeRecord[]),
          useFirestoreAdmin && isSuper
            ? fetchCouponRedemptionsAdmin().catch(() => [] as CouponRedemptionRecord[])
            : Promise.resolve([] as CouponRedemptionRecord[]),
          useFirestoreAdmin && isSuper
            ? fetchAllAuditLogs().catch(() => [] as AuditLogRecord[])
            : Promise.resolve([] as AuditLogRecord[]),
          isSuper ? fetchAdminApiConfigStatus().catch(() => null) : Promise.resolve(null),
          isSuper ? fetchGlobalSettingsFromServer().catch(() => null) : Promise.resolve(null),
          useFirestoreAdmin && isSuper
            ? fetchSystemSettingsFirestore().catch(() => null)
            : Promise.resolve(null),
          fetchAdminServerUserDirectory(session.sessionToken).catch(() => [] as CustomerProfileRecord[]),
          isAdminOrSuper
            ? fetchAdminLoginActivityLogs(session.sessionToken).catch(
                () => [] as LoginActivityLogEntry[]
              )
            : Promise.resolve([] as LoginActivityLogEntry[]),
          isAdminOrSuper ? fetchAdminSubscriptionsOverview().catch(() => null) : Promise.resolve(null),
          fetchAdminWorkspaceOverview().catch(() => null),
        ]);

        const mergedUsersMap = new Map<string, CustomerProfileRecord>();
        for (const fu of usersRes) {
          mergedUsersMap.set(fu.uid, fu);
        }
        for (const su of serverUsersRes) {
          const prev = mergedUsersMap.get(su.uid);
          mergedUsersMap.set(su.uid, prev ? { ...prev, ...su } : su);
        }
        setUsers(Array.from(mergedUsersMap.values()));

        const planMergeMap = new Map<string, PricingPlan>();
        for (const defPlan of DEFAULT_PRICING_PLANS) {
          planMergeMap.set(defPlan.id, defPlan);
        }
        for (const fp of plansRes) {
          planMergeMap.set(fp.id, fp);
        }
        if (subOverviewRes?.plans && subOverviewRes.plans.length > 0) {
          for (const sp of subOverviewRes.plans) {
            planMergeMap.set(sp.id, sp);
          }
        }
        const effectivePlans = Array.from(planMergeMap.values()).sort(
          (a, b) => a.sortOrder - b.sortOrder
        );
        setPlans(effectivePlans);

        const mergedEnrichedMap = new Map<string, EnrichedAdminSubscription>();
        const emptyUsage = {
          id: '',
          userId: '',
          periodKey: '',
          totalScans: 0,
          perToolScans: {
            dns: 0,
            status: 0,
            redirect: 0,
            brokenlink: 0,
            openport: 0,
            tls: 0,
            ping: 0,
            loadtime: 0,
          },
          reportsGenerated: 0,
          apiRequests: 0,
          updatedAt: '',
        };
        for (const fsSub of subsRes) {
          mergedEnrichedMap.set(fsSub.userId, {
            ...fsSub,
            accountStatus: mergedUsersMap.get(fsSub.userId)?.status || 'active',
            badge: null,
            usage: { ...emptyUsage, userId: fsSub.userId },
          });
        }
        if (subOverviewRes?.subscriptions) {
          for (const svSub of subOverviewRes.subscriptions) {
            mergedEnrichedMap.set(svSub.userId, svSub);
          }
        }
        const mergedEnrichedList = Array.from(mergedEnrichedMap.values());
        setEnrichedSubscriptions(mergedEnrichedList);
        setSubscriptions(mergedEnrichedList);

        if (subOverviewRes) {
          setAdminSubMetrics(subOverviewRes.metrics);
          setInvoices(subOverviewRes.invoices || []);
          setAssignmentHistory(subOverviewRes.assignmentHistory || []);
          setStatusHistory(subOverviewRes.statusHistory || []);
        } else {
          setAdminSubMetrics(null);
          setInvoices([]);
          setAssignmentHistory([]);
          setStatusHistory([]);
        }

        const mergedTickets = mergeByKey(
          workspaceOverviewRes?.tickets || [],
          ticketsRes,
          (t) => t.id
        ).sort((a, b) => timestampToMillis(b.updatedAt) - timestampToMillis(a.updatedAt));
        setTickets(mergedTickets);

        const mergedInquiries = mergeByKey(
          workspaceOverviewRes?.inquiries || [],
          inquiriesRes,
          (i) => i.id
        ).sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
        setInquiries(mergedInquiries);

        const mergedAnnouncements = mergeByKey(
          workspaceOverviewRes?.announcements || [],
          announcementsRes,
          (a) => a.id
        ).sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
        setAnnouncements(mergedAnnouncements);

        if (isAdminOrSuper) {
          const mergedAdmins = mergeByKey(
            workspaceOverviewRes?.admins || [],
            adminsRes,
            (a) => a.uid
          );
          setAdmins(mergedAdmins);

          const mergedScans = mergeByKey(
            workspaceOverviewRes?.scans || [],
            scansRes,
            (s) => s.id
          ).sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
          setScans(mergedScans);

          const mergedReports = mergeByKey(
            workspaceOverviewRes?.reports || [],
            reportsRes,
            (r) => r.id
          ).sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
          setReports(mergedReports);

          const mergedWebsites = mergeByKey(
            workspaceOverviewRes?.websites || [],
            websitesRes,
            (w) => w.id
          );
          setWebsites(mergedWebsites);

          const mergedNotifLogs = mergeByKey(
            workspaceOverviewRes?.notificationLogs || [],
            notifRes,
            (n) => n.id
          ).sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
          setNotificationLogs(mergedNotifLogs);

          const mergedUsage = mergeByKey(
            workspaceOverviewRes?.apiUsageSummaries || [],
            apiUsageRes,
            (u) => u.userId
          );
          setApiUsageSummaries(mergedUsage);
          setLoginLogs(loginLogsRes);
        }

        if (isSuper) {
          const mergedInvites = mergeByKey(
            workspaceOverviewRes?.invites || [],
            invitesRes,
            (i) => i.id
          );
          setInvites(mergedInvites);

          const paymentMap = new Map<string, PaymentTransactionRecord>();
          for (const fp of paymentsRes) {
            paymentMap.set(fp.transactionId || fp.id, fp);
          }
          if (subOverviewRes?.payments) {
            for (const sp of subOverviewRes.payments) {
              paymentMap.set(sp.transactionId || sp.id, sp);
            }
          }
          setPayments(Array.from(paymentMap.values()));

          const mergedCoupons = mergeByKey(
            workspaceOverviewRes?.coupons || [],
            couponsRes,
            (c) => c.id
          );
          setCoupons(mergedCoupons);

          const mergedRedemptions = mergeByKey(
            workspaceOverviewRes?.couponRedemptions || [],
            redemptionsRes,
            (r) => r.id
          ).sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
          setRedemptions(mergedRedemptions);

          const mergedAuditLogs = mergeByKey(
            workspaceOverviewRes?.auditLogs || [],
            auditRes,
            (l) => l.id
          ).sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
          setAuditLogs(mergedAuditLogs);

          if (apiStatusRes) {
            setApiLogs(apiStatusRes.logs);
            setLastCreditsRemaining(apiStatusRes.summary.lastCreditsRemaining);
          }
          const resolvedSettings = serverSettingsRes || fsSettingsRes;
          if (resolvedSettings) {
            setSettings(resolvedSettings);
          }

          if (plansRes.length > 0 && (!subOverviewRes?.plans || subOverviewRes.plans.length === 0)) {
            void syncPlansOnServer(effectivePlans).catch(() => {});
          }
          if (couponsRes.length > 0 && !(workspaceOverviewRes?.coupons?.length)) {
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
              ...(adm.cmsPermissions ? { cmsPermissions: adm.cmsPermissions } : {}),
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
    [session, pushToast]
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
    <div className="flex flex-col h-full bg-white dark:bg-[#10182B] border-r border-[#E4E8F0] dark:border-[#293650] w-[264px]">
      <div className="h-16 px-4 border-b border-[#E4E8F0] dark:border-[#293650] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] overflow-hidden shrink-0">
            <img
              src="/assets/aistudio/logo-128_8b9eedd3.png"
              alt="MeshPilot logo"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC] truncate">
              MeshPilot Admin
            </div>
            <div className="text-[11px] font-mono text-[#7C3AED] dark:text-[#38BDF8] truncate">
              {ADMIN_ROLE_LABELS[session.role]}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          className="lg:hidden p-1.5 rounded-md text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] cursor-pointer"
          aria-label="Close navigation"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {navGroups.map((group) => (
          <div key={group.name} className="space-y-1">
            <div className="px-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#8791A3] dark:text-[#75819A]">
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
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-all duration-150 text-left cursor-pointer ${
                    active
                      ? 'bg-[#7C3AED] dark:bg-[#8B5CF6] text-white shadow-[0_2px_8px_rgba(124,58,237,0.3)]'
                      : 'text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740]'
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

      <div className="p-3 border-t border-[#E4E8F0] dark:border-[#293650] space-y-2 text-xs shrink-0">
        <MpButton variant="outline" size="sm" fullWidth onClick={onGoPublic}>
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to MeshPilot Site</span>
        </MpButton>
        <div className="flex gap-2">
          <MpButton variant="secondary" size="sm" className="flex-1" onClick={onLockAdminSession}>
            <Lock className="w-3.5 h-3.5" />
            <span>Lock</span>
          </MpButton>
          <MpButton
            variant="outline"
            size="sm"
            className="flex-1"
            onClick={() => void onSignOut()}
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </MpButton>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F7F8FC] dark:bg-[#0B1020] text-[#172033] dark:text-[#F8FAFC] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block shrink-0 sticky top-0 h-screen">{sidebarBody}</aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-[#0B1020]/65 backdrop-blur-[2px] flex"
          onClick={() => setMobileNavOpen(false)}
        >
          <div onClick={(e) => e.stopPropagation()}>{sidebarBody}</div>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header Bar */}
        <header className="h-16 px-4 sm:px-6 lg:px-8 border-b border-[#E4E8F0] dark:border-[#293650] bg-white/95 dark:bg-[#0B1020]/90 backdrop-blur-md flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open admin navigation"
              className="lg:hidden p-2 rounded-lg bg-[#F0F2FA] dark:bg-[#151F35] hover:bg-[#E4E8F0] dark:hover:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650] text-[#172033] dark:text-[#F8FAFC] cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC] truncate">
                {currentNav?.label}
              </h1>
              <p className="text-xs text-[#596579] dark:text-[#A7B1C5] truncate hidden sm:block">
                {currentNav?.description}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0 text-xs">
            <div className="hidden md:flex items-center gap-2.5">
              <span className="font-mono text-[#596579] dark:text-[#A7B1C5]">{session.email}</span>
              <MpBadge tone="accent">{ADMIN_ROLE_LABELS[session.role]}</MpBadge>
            </div>
            <ThemeToggleButton />
            <MpButton
              variant="outline"
              size="sm"
              loading={refreshing}
              onClick={() => void loadAllPermittedData(true)}
            >
              {!refreshing && <RefreshCw className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">Refresh</span>
            </MpButton>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {loading ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {Array.from({ length: 4 }).map((_, i) => (
                  <MpSkeleton key={i} className="h-28 rounded-xl" />
                ))}
              </div>
              <MpSkeleton className="h-72 rounded-xl" />
            </div>
          ) : (
            <div ref={contentRef} className="space-y-6">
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
                  adminSubMetrics={adminSubMetrics}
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
                  enrichedSubscriptions={enrichedSubscriptions}
                  plans={plans}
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
                  enrichedSubscriptions={enrichedSubscriptions}
                  metrics={adminSubMetrics}
                  invoices={invoices}
                  assignmentHistory={assignmentHistory}
                  statusHistory={statusHistory}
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

              {activeSection === 'cms' && (
                <AdminCmsViews session={session} onToast={pushToast} />
              )}

              {activeSection === 'logs' && session.role === 'super_admin' && (
                <AdminAuditLogsView logs={auditLogs} loginLogs={loginLogs} />
              )}

              {activeSection === 'health' && session.role !== 'support_admin' && (
                <AdminSystemHealthView
                  session={session}
                  onSettingsUpdated={(next) => {
                    setSettings(next);
                    onPublicSettingsChanged?.(next);
                  }}
                  onToast={pushToast}
                />
              )}

              {activeSection === 'settings' && session.role === 'super_admin' && (
                <AdminGlobalSettingsView
                  session={session}
                  settings={settings}
                  onSettingsUpdated={(next) => {
                    setSettings(next);
                    onPublicSettingsChanged?.(next);
                  }}
                  onToast={pushToast}
                />
              )}
            </div>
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
