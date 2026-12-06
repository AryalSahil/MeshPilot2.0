import React, { useMemo, useState } from 'react';
import {
  Edit3,
  FileText,
  History,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import {
  type AdminSubscriptionOverviewResponse,
  type EnrichedAdminSubscription,
  appendAuditLogApi,
  assignSubscriptionAdmin,
  deleteAdminPlanApi,
  recordAdminRefundApi,
  saveAdminPlanApi,
  syncPlansOnServer,
} from '../../lib/adminApiClient.ts';
import {
  appendAuditLog,
  deletePlanAdmin,
  recordRefundOnPaymentAdmin,
  savePlanAdmin,
  seedCompletePricingPlansAdmin,
  updateCustomerAdminFields,
  upsertUserSubscriptionAdmin,
} from '../../lib/adminStore.ts';
import { timestampToMillis } from '../../lib/firestoreStore.ts';
import {
  ALL_SCAN_TOOLS,
  DEFAULT_PRICING_PLANS,
  TOOL_ID_TO_NAME,
  formatSubscriptionSourceLabel,
  formatSubscriptionStatusLabel,
  resolvePlanDefaults,
} from '../../shared/subscriptionPlans.ts';
import type {
  AdminSessionInfo,
  AdminUserRecord,
  CustomerProfileRecord,
  InvoiceRecord,
  PaymentTransactionRecord,
  PricingPlan,
  ReportFormat,
  ScanToolId,
  SubscriptionAssignmentHistoryEntry,
  SubscriptionSource,
  SubscriptionStatus,
  SubscriptionStatusHistoryEntry,
  UserSubscriptionRecord,
} from '../../shared/types.ts';
import { PremiumBadge } from '../PremiumBadge.tsx';
import {
  MP_INPUT_CLASS,
  MP_SELECT_CLASS,
  MpBadge,
  MpButton,
  MpCard,
  MpModal,
} from '../ui/MonochromePrimitives.tsx';
import {
  AdminEmptyState,
  ConfirmationModal,
  formatDateTime,
  formatInr,
  HorizontalDistributionChart,
  TimelineColumnChart,
} from './adminUi.tsx';

const ALL_PLAN_TOOL_NAMES = [
  'DNS Records',
  'Site Status',
  'Redirect Check',
  'Broken Link Check',
  'Open Port Scanner',
  'TLS Scan',
  'Ping',
  'Load Time',
];

function addDaysIso(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

function subscriptionStatusTone(
  status: SubscriptionStatus
): 'black' | 'dark' | 'soft' | 'outline' {
  if (status === 'active') return 'black';
  if (status === 'free') return 'soft';
  if (status === 'pending_payment' || status === 'expired') return 'outline';
  return 'dark';
}

function paymentStatusTone(
  status: PaymentTransactionRecord['status']
): 'black' | 'dark' | 'soft' | 'outline' {
  if (status === 'captured') return 'black';
  if (status === 'pending') return 'soft';
  if (status === 'refunded' || status === 'partially_refunded') return 'outline';
  return 'dark';
}

// ============================================================================
// 1. AdminSubscriptionsView
// ============================================================================
interface AdminSubscriptionsViewProps {
  session: AdminSessionInfo;
  users: CustomerProfileRecord[];
  admins: AdminUserRecord[];
  subscriptions: UserSubscriptionRecord[];
  enrichedSubscriptions?: EnrichedAdminSubscription[];
  metrics?: AdminSubscriptionOverviewResponse['metrics'] | null;
  invoices?: InvoiceRecord[];
  assignmentHistory?: SubscriptionAssignmentHistoryEntry[];
  statusHistory?: SubscriptionStatusHistoryEntry[];
  plans: PricingPlan[];
  onRefresh: () => Promise<void>;
  onToast: (tone: 'success' | 'error', msg: string) => void;
}

export function AdminSubscriptionsView({
  session,
  users,
  admins,
  subscriptions,
  enrichedSubscriptions = [],
  metrics = null,
  invoices = [],
  assignmentHistory = [],
  statusHistory = [],
  plans,
  onRefresh,
  onToast,
}: AdminSubscriptionsViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | SubscriptionStatus>('all');
  const [planFilter, setPlanFilter] = useState<string>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | SubscriptionSource>('all');
  const [expiryFilter, setExpiryFilter] = useState<'all' | 'expiring_7d' | 'expired'>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingSub, setEditingSub] = useState<UserSubscriptionRecord | null>(null);
  const [historySub, setHistorySub] = useState<EnrichedAdminSubscription | null>(null);

  const [actionType, setActionType] =
    useState<SubscriptionAssignmentHistoryEntry['actionType']>('assign');
  const [targetUserId, setTargetUserId] = useState('');
  const [planId, setPlanId] = useState(plans[0]?.id || 'plan_pro');
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual' | 'manual'>('manual');
  const [status, setStatus] = useState<SubscriptionStatus>('active');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [renewalDate, setRenewalDate] = useState(() => addDaysIso(30));
  const [autoRenew, setAutoRenew] = useState(false);
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const canEditAny = session.role === 'super_admin' || session.role === 'admin';
  const currentAdminRec = useMemo(
    () => admins.find((a) => a.uid === session.uid),
    [admins, session.uid]
  );

  const canManageUser = (uid: string) => {
    if (session.role === 'super_admin') return true;
    if (session.role === 'admin') {
      return Boolean(currentAdminRec?.assignedUserIds?.includes(uid));
    }
    return false;
  };

  const rows: EnrichedAdminSubscription[] = useMemo(() => {
    if (enrichedSubscriptions.length > 0) return enrichedSubscriptions;
    return subscriptions.map((s) => ({
      ...s,
      accountStatus: 'active',
      badge: null,
      usage: {
        id: '',
        userId: s.userId,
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
      },
    }));
  }, [enrichedSubscriptions, subscriptions]);

  const planById = useMemo(() => new Map(plans.map((p) => [p.id, p])), [plans]);

  const computedKpis = useMemo(() => {
    if (metrics) return metrics;
    let freeSubscriptions = 0;
    let activePaidSubscriptions = 0;
    let expiredSubscriptions = 0;
    let cancelledSubscriptions = 0;
    let pendingOrFailedCount = 0;
    let suspendedSubscriptions = 0;
    let manuallyAssignedCount = 0;

    for (const s of rows) {
      if (s.source === 'admin_assigned') manuallyAssignedCount += 1;
      if (s.status === 'free') freeSubscriptions += 1;
      else if (s.status === 'active') {
        if (s.planId === 'plan_free') freeSubscriptions += 1;
        else activePaidSubscriptions += 1;
      } else if (s.status === 'expired') expiredSubscriptions += 1;
      else if (s.status === 'cancelled') cancelledSubscriptions += 1;
      else if (s.status === 'suspended') suspendedSubscriptions += 1;
      else if (s.status === 'pending_payment' || s.status === 'payment_failed') {
        pendingOrFailedCount += 1;
      }
    }

    return {
      totalSubscriptions: rows.length,
      freeSubscriptions,
      activePaidSubscriptions,
      expiredSubscriptions,
      cancelledSubscriptions,
      pendingOrFailedCount,
      suspendedSubscriptions,
      manuallyAssignedCount,
      verifiedPaymentRevenueInr: 0,
    };
  }, [metrics, rows]);

  const filteredSubs = useMemo(() => {
    const q = search.trim().toLowerCase();
    const now = Date.now();
    const sevenDaysMs = 7 * 86_400_000;
    return rows.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (planFilter !== 'all' && s.planId !== planFilter) return false;
      if (sourceFilter !== 'all' && (s.source || 'free_default') !== sourceFilter) return false;

      if (expiryFilter !== 'all') {
        const expMs = Date.parse(s.expiryDate || s.renewalDate || '');
        if (expiryFilter === 'expiring_7d') {
          if (!Number.isFinite(expMs) || expMs <= now || expMs - now > sevenDaysMs) return false;
        } else if (expiryFilter === 'expired') {
          if (s.status !== 'expired' && (!Number.isFinite(expMs) || expMs > now)) return false;
        }
      }

      if (q) {
        const hit =
          s.userEmail.toLowerCase().includes(q) ||
          s.planName.toLowerCase().includes(q) ||
          s.userId.toLowerCase().includes(q) ||
          (s.assignmentReason || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [rows, search, statusFilter, planFilter, sourceFilter, expiryFilter]);

  const openAssignNew = () => {
    setEditingSub(null);
    setActionType('assign');
    const firstAllowed = users.find((u) => canManageUser(u.uid));
    setTargetUserId(firstAllowed?.uid || '');
    const defaultPaid = plans.find((p) => p.id === 'plan_pro') || plans[0];
    setPlanId(defaultPaid?.id || 'plan_pro');
    setBillingCycle('manual');
    setStatus(defaultPaid?.id === 'plan_free' ? 'free' : 'active');
    setStartDate(new Date().toISOString().slice(0, 10));
    setRenewalDate(addDaysIso(defaultPaid?.planDurationDays || 30));
    setAutoRenew(false);
    setReason('');
    setNotes('');
    setModalOpen(true);
  };

  const openEdit = (sub: UserSubscriptionRecord) => {
    setEditingSub(sub);
    setActionType('assign');
    setTargetUserId(sub.userId);
    setPlanId(sub.planId);
    setBillingCycle(sub.billingCycle);
    setStatus(sub.status);
    setStartDate(sub.startDate || new Date().toISOString().slice(0, 10));
    setRenewalDate(sub.expiryDate || sub.renewalDate || addDaysIso(30));
    setAutoRenew(sub.autoRenew);
    setReason(sub.assignmentReason || '');
    setNotes(sub.adminNotes || sub.notes || '');
    setModalOpen(true);
  };

  const handleSaveSubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    const userObj = users.find((u) => u.uid === targetUserId);
    const chosenPlan = plans.find((p) => p.id === planId);
    if (!targetUserId || !chosenPlan) {
      onToast('error', 'Select both a valid customer account and a pricing plan.');
      return;
    }
    if (!reason.trim()) {
      onToast('error', 'Provide a reason for assigning or modifying this subscription.');
      return;
    }
    setSaving(true);
    try {
      const targetEmail = editingSub?.userEmail || userObj?.email || targetUserId;
      const res = await assignSubscriptionAdmin({
        userId: targetUserId,
        userEmail: targetEmail,
        actionType,
        planId: chosenPlan.id,
        billingCycle,
        startDate,
        expiryDate: renewalDate,
        status,
        autoRenew,
        reason: reason.trim(),
        adminNotes: notes.trim() || undefined,
      });

      const updatedSub = res.subscription;
      await upsertUserSubscriptionAdmin({
        existingId: updatedSub.id,
        userId: targetUserId,
        userEmail: targetEmail,
        planId: updatedSub.planId,
        planName: updatedSub.planName,
        billingCycle: updatedSub.billingCycle,
        status: updatedSub.status,
        startDate: updatedSub.startDate,
        renewalDate: updatedSub.expiryDate || updatedSub.renewalDate,
        autoRenew: updatedSub.autoRenew,
        notes: reason.trim(),
        updatedByEmail: session.email,
      }).catch(() => {});

      await updateCustomerAdminFields(targetUserId, {
        planId: updatedSub.planId,
      }).catch(() => {});

      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: `subscription.${actionType}`,
        targetType: 'subscription',
        targetId: updatedSub.id,
        summary: `${actionType}: ${updatedSub.planName} (${formatSubscriptionStatusLabel(
          updatedSub.status
        )}) for ${targetEmail} — ${reason.trim()}`,
      }).catch(() => {});

      onToast(
        'success',
        `Saved ${updatedSub.planName} (${formatSubscriptionStatusLabel(updatedSub.status)}) for ${targetEmail}.`
      );
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to save subscription.');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickAction = async (
    sub: UserSubscriptionRecord,
    action: SubscriptionAssignmentHistoryEntry['actionType'],
    nextStatus: SubscriptionStatus,
    extendDays = 0
  ) => {
    const actionLabel =
      extendDays > 0
        ? `Extended subscription by ${extendDays} days`
        : action === 'suspend'
          ? 'Administrative suspension'
          : action === 'reactivate'
            ? 'Administrative reactivation'
            : 'Administrative cancellation';
    try {
      const res = await assignSubscriptionAdmin({
        userId: sub.userId,
        userEmail: sub.userEmail,
        actionType: action,
        planId: sub.planId,
        billingCycle: sub.billingCycle,
        startDate: sub.startDate,
        extendDays: extendDays > 0 ? extendDays : undefined,
        status: nextStatus,
        autoRenew: nextStatus === 'cancelled' ? false : sub.autoRenew,
        reason: `${actionLabel} by ${session.email}`,
      });

      const updated = res.subscription;
      await upsertUserSubscriptionAdmin({
        existingId: updated.id,
        userId: updated.userId,
        userEmail: updated.userEmail,
        planId: updated.planId,
        planName: updated.planName,
        billingCycle: updated.billingCycle,
        status: updated.status,
        startDate: updated.startDate,
        renewalDate: updated.expiryDate || updated.renewalDate,
        autoRenew: updated.autoRenew,
        notes: actionLabel,
        updatedByEmail: session.email,
      }).catch(() => {});

      await updateCustomerAdminFields(updated.userId, {
        planId: updated.planId,
      }).catch(() => {});

      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: `subscription.${action}`,
        targetType: 'subscription',
        targetId: updated.id,
        summary: `${actionLabel} for ${sub.userEmail}`,
      }).catch(() => {});

      onToast(
        'success',
        extendDays > 0
          ? `Extended ${sub.userEmail} expiry by ${extendDays} days.`
          : `${sub.userEmail} subscription marked ${formatSubscriptionStatusLabel(updated.status)}.`
      );
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to update subscription.');
    }
  };

  return (
    <div className="space-y-6">
      {/* 8 KPI Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
        <MpCard className="p-4">
          <div className="text-[#596579] dark:text-[#A7B1C5]">Total Accounts</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
            {computedKpis.totalSubscriptions}
          </div>
        </MpCard>
        <MpCard className="p-4">
          <div className="text-[#596579] dark:text-[#A7B1C5]">Free Plan Users</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
            {computedKpis.freeSubscriptions}
          </div>
        </MpCard>
        <MpCard className="p-4">
          <div className="text-[#596579] dark:text-[#A7B1C5]">Active Paid Plans</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-[#7C3AED] dark:text-[#38BDF8] tabular-nums">
            {computedKpis.activePaidSubscriptions}
          </div>
        </MpCard>
        <MpCard className="p-4">
          <div className="text-[#596579] dark:text-[#A7B1C5]">Admin Assigned</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
            {computedKpis.manuallyAssignedCount}
          </div>
        </MpCard>
        <MpCard className="p-4">
          <div className="text-[#596579] dark:text-[#A7B1C5]">Expired</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-[#596579] dark:text-[#A7B1C5] tabular-nums">
            {computedKpis.expiredSubscriptions}
          </div>
        </MpCard>
        <MpCard className="p-4">
          <div className="text-[#596579] dark:text-[#A7B1C5]">Cancelled</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-[#596579] dark:text-[#A7B1C5] tabular-nums">
            {computedKpis.cancelledSubscriptions}
          </div>
        </MpCard>
        <MpCard className="p-4">
          <div className="text-[#596579] dark:text-[#A7B1C5]">Pending / Payment Failed</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
            {computedKpis.pendingOrFailedCount}
          </div>
        </MpCard>
        <MpCard className="p-4">
          <div className="text-[#596579] dark:text-[#A7B1C5]">Suspended / Verified Rev</div>
          <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
            <span className="text-2xl font-semibold text-[#172033] dark:text-[#F8FAFC]">
              {computedKpis.suspendedSubscriptions}
            </span>
            <span className="text-xs text-[#596579] dark:text-[#A7B1C5]">
              · {formatInr(computedKpis.verifiedPaymentRevenueInr)}
            </span>
          </div>
        </MpCard>
      </div>

      {/* Filters Toolbar */}
      <MpCard className="p-4 flex flex-col xl:flex-row gap-3 items-stretch xl:items-center justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-4 h-4 text-[#8791A3] dark:text-[#75819A] absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search email, UID, plan, or reason..."
              className={`${MP_INPUT_CLASS} pl-9 pr-3 py-2 text-xs`}
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | SubscriptionStatus)}
            className={`${MP_SELECT_CLASS} text-xs`}
          >
            <option value="all">All 7 Statuses</option>
            <option value="free">Free</option>
            <option value="active">Active</option>
            <option value="pending_payment">Pending Payment</option>
            <option value="expired">Expired</option>
            <option value="cancelled">Cancelled</option>
            <option value="suspended">Suspended</option>
            <option value="payment_failed">Payment Failed</option>
          </select>
          <select
            value={planFilter}
            onChange={(e) => setPlanFilter(e.target.value)}
            className={`${MP_SELECT_CLASS} text-xs`}
          >
            <option value="all">All Plans</option>
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as 'all' | SubscriptionSource)}
            className={`${MP_SELECT_CLASS} text-xs`}
          >
            <option value="all">All Sources</option>
            <option value="free_default">Free Default</option>
            <option value="admin_assigned">Admin Assigned</option>
            <option value="payment">Razorpay Paid</option>
          </select>
          <select
            value={expiryFilter}
            onChange={(e) => setExpiryFilter(e.target.value as 'all' | 'expiring_7d' | 'expired')}
            className={`${MP_SELECT_CLASS} text-xs`}
          >
            <option value="all">All Expiry Dates</option>
            <option value="expiring_7d">Expiring in 7 Days</option>
            <option value="expired">Past Expiry</option>
          </select>
        </div>

        {canEditAny && (
          <MpButton variant="primary" size="sm" onClick={openAssignNew}>
            <Plus className="w-3.5 h-3.5" />
            <span>Assign Plan to User</span>
          </MpButton>
        )}
      </MpCard>

      {filteredSubs.length === 0 ? (
        <AdminEmptyState
          title="No Subscriptions Found"
          description="Assign plans manually for verified accounts or inspect active customer subscriptions once created."
        />
      ) : (
        <MpCard className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E4E8F0] dark:border-[#293650] bg-[#F0F2FA] dark:bg-[#1B2740] text-[#596579] dark:text-[#A7B1C5]">
                  <th className="py-3 px-4 font-semibold">Customer</th>
                  <th className="py-3 px-4 font-semibold">Plan & Badge</th>
                  <th className="py-3 px-4 font-semibold">Status & Source</th>
                  <th className="py-3 px-4 font-semibold">Period</th>
                  <th className="py-3 px-4 font-semibold text-right">Usage</th>
                  <th className="py-3 px-4 font-semibold">Assigned By</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E8F0] dark:divide-[#293650]">
                {filteredSubs.map((sub) => {
                  const allowed = canManageUser(sub.userId);
                  const planObj = planById.get(sub.planId);
                  const monthlyLimit = planObj?.monthlyScanLimit ?? 25;
                  return (
                    <tr key={sub.id} className="hover:bg-[#F0F2FA]/70 dark:hover:bg-[#1B2740]/70 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-mono text-[#172033] dark:text-[#F8FAFC] font-medium">{sub.userEmail}</div>
                        <div className="font-mono text-[11px] text-[#8791A3] dark:text-[#75819A]">{sub.userId}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-[#172033] dark:text-[#F8FAFC]">{sub.planName}</span>
                          {sub.badge && <PremiumBadge badge={sub.badge} size="sm" />}
                        </div>
                        <div className="font-mono text-[11px] text-[#8791A3] dark:text-[#75819A]">{sub.billingCycle}</div>
                      </td>
                      <td className="py-3 px-4">
                        <MpBadge tone={subscriptionStatusTone(sub.status)}>
                          {formatSubscriptionStatusLabel(sub.status)}
                        </MpBadge>
                        <div className="text-[11px] text-[#8791A3] dark:text-[#75819A] mt-1">
                          {formatSubscriptionSourceLabel(sub.source || 'free_default')}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[#172033] dark:text-[#F8FAFC] whitespace-nowrap">
                        <div>{sub.startDate || '—'}</div>
                        <div className="text-[11px] text-[#8791A3] dark:text-[#75819A]">
                          Exp: {sub.expiryDate || sub.renewalDate || '—'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#172033] dark:text-[#F8FAFC] whitespace-nowrap">
                        {sub.usage?.totalScans ?? 0} / {monthlyLimit}
                      </td>
                      <td className="py-3 px-4 max-w-[180px]">
                        <div className="font-mono text-[11px] text-[#172033] dark:text-[#F8FAFC] truncate">
                          {sub.assignedByAdminEmail || (sub.source === 'payment' ? 'Razorpay' : 'System')}
                        </div>
                        {sub.assignmentReason && (
                          <div className="text-[11px] text-[#8791A3] dark:text-[#75819A] truncate" title={sub.assignmentReason}>
                            {sub.assignmentReason}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <MpButton
                            variant="outline"
                            size="xs"
                            onClick={() => setHistorySub(sub)}
                            title="View status & assignment history"
                          >
                            <History className="w-3.5 h-3.5" />
                          </MpButton>
                          {allowed ? (
                            <>
                              <MpButton variant="secondary" size="xs" onClick={() => openEdit(sub)}>
                                Edit
                              </MpButton>
                              <MpButton
                                variant="primary"
                                size="xs"
                                onClick={() => void handleQuickAction(sub, 'extend', 'active', 30)}
                              >
                                +30d
                              </MpButton>
                              {sub.status !== 'suspended' ? (
                                <MpButton
                                  variant="outline"
                                  size="xs"
                                  onClick={() => void handleQuickAction(sub, 'suspend', 'suspended')}
                                >
                                  Suspend
                                </MpButton>
                              ) : (
                                <MpButton
                                  variant="primary"
                                  size="xs"
                                  onClick={() => void handleQuickAction(sub, 'reactivate', 'active')}
                                >
                                  Reactivate
                                </MpButton>
                              )}
                              {sub.status !== 'cancelled' && sub.status !== 'free' && (
                                <MpButton
                                  variant="outline"
                                  size="xs"
                                  onClick={() => void handleQuickAction(sub, 'cancel', 'cancelled')}
                                >
                                  Cancel
                                </MpButton>
                              )}
                            </>
                          ) : (
                            <span className="text-[#8791A3] dark:text-[#75819A] px-1">Read-only</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </MpCard>
      )}

      {/* Assign / Edit Subscription Modal */}
      <MpModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingSub ? 'Manage Customer Subscription' : 'Assign Subscription Plan'}
        subtitle={editingSub?.userEmail}
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleSaveSubscription} className="p-6 space-y-4 text-xs">
          {!editingSub && (
            <div className="space-y-1">
              <label className="block text-[#172033] dark:text-[#F8FAFC] font-medium">Customer Account</label>
              <select
                required
                value={targetUserId}
                onChange={(e) => setTargetUserId(e.target.value)}
                className={`${MP_SELECT_CLASS} w-full text-xs`}
              >
                <option value="">Select user...</option>
                {users
                  .filter((u) => canManageUser(u.uid))
                  .map((u) => (
                    <option key={u.uid} value={u.uid}>
                      {u.email} ({u.displayName})
                    </option>
                  ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block text-[#172033] dark:text-[#F8FAFC] font-medium">Action Type</label>
              <select
                value={actionType}
                onChange={(e) => {
                  const act = e.target.value as SubscriptionAssignmentHistoryEntry['actionType'];
                  setActionType(act);
                  if (act === 'suspend') setStatus('suspended');
                  else if (act === 'cancel') setStatus('cancelled');
                  else if (act === 'reactivate' || act === 'assign' || act === 'upgrade') {
                    setStatus(planId === 'plan_free' ? 'free' : 'active');
                  }
                }}
                className={`${MP_SELECT_CLASS} w-full text-xs`}
              >
                <option value="assign">Assign Plan</option>
                <option value="upgrade">Upgrade</option>
                <option value="downgrade">Downgrade</option>
                <option value="extend">Extend Expiry</option>
                <option value="custom_dates">Custom Start & Expiry</option>
                <option value="suspend">Suspend</option>
                <option value="reactivate">Reactivate</option>
                <option value="cancel">Cancel</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-[#172033] dark:text-[#F8FAFC] font-medium">Plan</label>
              <select
                value={planId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setPlanId(nextId);
                  const pl = plans.find((p) => p.id === nextId);
                  if (nextId === 'plan_free') setStatus('free');
                  else {
                    setStatus('active');
                    if (pl?.planDurationDays) setRenewalDate(addDaysIso(pl.planDurationDays));
                  }
                }}
                className={`${MP_SELECT_CLASS} w-full text-xs`}
              >
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({formatInr(p.monthlyPriceInr)}/mo)
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-[#172033] dark:text-[#F8FAFC] font-medium">Billing Cycle</label>
              <select
                value={billingCycle}
                onChange={(e) => {
                  const c = e.target.value as 'monthly' | 'annual' | 'manual';
                  setBillingCycle(c);
                  if (c === 'annual') setRenewalDate(addDaysIso(365));
                  else if (c === 'monthly') setRenewalDate(addDaysIso(30));
                }}
                className={`${MP_SELECT_CLASS} w-full text-xs`}
              >
                <option value="manual">Manual / Admin Grant</option>
                <option value="monthly">Monthly</option>
                <option value="annual">Annual</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-[#172033] dark:text-[#F8FAFC] font-medium">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as SubscriptionStatus)}
                className={`${MP_SELECT_CLASS} w-full text-xs`}
              >
                <option value="active">{formatSubscriptionStatusLabel('active')}</option>
                <option value="free">{formatSubscriptionStatusLabel('free')}</option>
                <option value="pending_payment">
                  {formatSubscriptionStatusLabel('pending_payment')}
                </option>
                <option value="expired">{formatSubscriptionStatusLabel('expired')}</option>
                <option value="cancelled">{formatSubscriptionStatusLabel('cancelled')}</option>
                <option value="suspended">{formatSubscriptionStatusLabel('suspended')}</option>
                <option value="payment_failed">
                  {formatSubscriptionStatusLabel('payment_failed')}
                </option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-[#172033] dark:text-[#F8FAFC] font-medium">Start Date</label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
              />
            </div>

            <div className="space-y-1">
              <label className="block text-[#172033] dark:text-[#F8FAFC] font-medium">Expiry / Renewal Date</label>
              <input
                type="date"
                required
                value={renewalDate}
                onChange={(e) => setRenewalDate(e.target.value)}
                className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
              />
            </div>
          </div>

          <label className="flex items-center gap-2 cursor-pointer text-[#172033] dark:text-[#F8FAFC]">
            <input
              type="checkbox"
              checked={autoRenew}
              onChange={(e) => setAutoRenew(e.target.checked)}
              className="h-4 w-4 rounded border-[#CBD5E1] dark:border-[#334155] accent-[#7C3AED] dark:accent-[#8B5CF6]"
            />
            <span>Auto-renewal enabled</span>
          </label>

          <div className="space-y-1">
            <label className="block text-[#172033] dark:text-[#F8FAFC] font-medium">
              Assignment / Modification Reason <span className="font-mono">*</span>
            </label>
            <input
              type="text"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Reason for admin grant, upgrade, downgrade, or suspension..."
              className={`${MP_INPUT_CLASS} py-2 text-xs`}
            />
          </div>

          <div className="space-y-1">
            <label className="block text-[#172033] dark:text-[#F8FAFC] font-medium">Admin Notes (Optional)</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Internal audit details (does not create a fake payment transaction)..."
              className={`${MP_INPUT_CLASS} py-2 text-xs`}
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-[#E4E8F0] dark:border-[#293650]">
            <MpButton variant="secondary" size="sm" onClick={() => setModalOpen(false)}>
              Cancel
            </MpButton>
            <MpButton type="submit" variant="primary" size="sm" loading={saving}>
              Save Subscription
            </MpButton>
          </div>
        </form>
      </MpModal>

      {/* Subscription Audit & Assignment History Modal */}
      <MpModal
        open={Boolean(historySub)}
        onClose={() => setHistorySub(null)}
        title={
          historySub ? (
            <div className="flex flex-wrap items-center gap-2">
              <span>Subscription Details & Audit History</span>
              {historySub.badge && <PremiumBadge badge={historySub.badge} size="sm" />}
            </div>
          ) : undefined
        }
        subtitle={historySub ? `${historySub.userEmail} · ${historySub.userId}` : undefined}
        maxWidthClass="max-w-2xl"
      >
        {historySub && (() => {
          const userAssignLogs = assignmentHistory.filter((a) => a.userId === historySub.userId);
          const userStatusLogs = statusHistory.filter((s) => s.userId === historySub.userId);
          const userInvoices = invoices.filter((inv) => inv.userId === historySub.userId);
          return (
            <div className="p-6 space-y-5 text-xs">
              <div className="space-y-2">
                <div className="font-semibold text-[#172033] dark:text-[#F8FAFC]">
                  Admin Assignment History ({userAssignLogs.length})
                </div>
                {userAssignLogs.length === 0 ? (
                  <div className="text-[#8791A3] dark:text-[#75819A] p-3 rounded-lg bg-[#F0F2FA] dark:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650]">
                    No manual admin assignments recorded for this user.
                  </div>
                ) : (
                  <div className="divide-y divide-[#E4E8F0] dark:divide-[#293650] rounded-lg bg-[#F0F2FA] dark:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650]">
                    {userAssignLogs.map((entry) => (
                      <div key={entry.id} className="p-3 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#172033] dark:text-[#F8FAFC]">
                            {entry.actionType.toUpperCase()} → {entry.newPlanName} (
                            {formatSubscriptionStatusLabel(entry.newStatus)})
                          </span>
                          <span className="font-mono text-[11px] text-[#8791A3] dark:text-[#75819A]">
                            {new Date(entry.createdAt).toLocaleString()}
                          </span>
                        </div>
                        <div className="text-[#172033] dark:text-[#F8FAFC]">{entry.reason}</div>
                        <div className="text-[11px] text-[#596579] dark:text-[#A7B1C5]">
                          Admin: {entry.assignedByAdminEmail} · Window: {entry.startDate} →{' '}
                          {entry.expiryDate}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <div className="font-semibold text-[#172033] dark:text-[#F8FAFC]">
                  Status Change Timeline ({userStatusLogs.length})
                </div>
                {userStatusLogs.length === 0 ? (
                  <div className="text-[#8791A3] dark:text-[#75819A] p-3 rounded-lg bg-[#F0F2FA] dark:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650]">
                    No status transitions recorded yet.
                  </div>
                ) : (
                  <div className="divide-y divide-[#E4E8F0] dark:divide-[#293650] rounded-lg bg-[#F0F2FA] dark:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650]">
                    {userStatusLogs.map((evt) => (
                      <div key={evt.id} className="p-3 flex items-start justify-between gap-3">
                        <div>
                          <div className="text-[#172033] dark:text-[#F8FAFC] font-medium">
                            {evt.fromStatus
                              ? `${formatSubscriptionStatusLabel(evt.fromStatus)} → ${formatSubscriptionStatusLabel(evt.toStatus)}`
                              : formatSubscriptionStatusLabel(evt.toStatus)}{' '}
                            · {evt.planName}
                          </div>
                          <div className="text-[#596579] dark:text-[#A7B1C5]">
                            {evt.reason} ({formatSubscriptionSourceLabel(evt.source)})
                          </div>
                        </div>
                        <span className="font-mono text-[11px] text-[#8791A3] dark:text-[#75819A] shrink-0">
                          {new Date(evt.createdAt).toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {userInvoices.length > 0 && (
                <div className="space-y-2">
                  <div className="font-semibold text-[#172033] dark:text-[#F8FAFC]">
                    Verified Payment Invoices ({userInvoices.length})
                  </div>
                  <div className="divide-y divide-[#E4E8F0] dark:divide-[#293650] rounded-lg bg-[#F0F2FA] dark:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650]">
                    {userInvoices.map((inv) => (
                      <div key={inv.id} className="p-3 flex items-center justify-between gap-2">
                        <div>
                          <div className="font-mono text-[#172033] dark:text-[#F8FAFC]">
                            {inv.invoiceNumber} · {inv.planName}
                          </div>
                          <div className="text-[11px] text-[#596579] dark:text-[#A7B1C5]">
                            {inv.paymentId} · {inv.periodStart} → {inv.periodEnd}
                          </div>
                        </div>
                        <div className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {formatInr(inv.totalInr)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })()}
      </MpModal>
    </div>
  );
}

// ============================================================================
// 2. AdminPlansView (Super Admin Only)
// ============================================================================
interface AdminPlansViewProps {
  session: AdminSessionInfo;
  plans: PricingPlan[];
  onRefresh: () => Promise<void>;
  onToast: (tone: 'success' | 'error', msg: string) => void;
}

export function AdminPlansView({ session, plans, onRefresh, onToast }: AdminPlansViewProps) {
  const [editingPlan, setEditingPlan] = useState<PricingPlan | null>(null);
  const [isNewPlan, setIsNewPlan] = useState(false);
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<PricingPlan | null>(null);

  const handleSeed = async () => {
    setSeeding(true);
    try {
      const seeded = await seedCompletePricingPlansAdmin().catch(() => DEFAULT_PRICING_PLANS);
      await syncPlansOnServer(seeded);
      await appendAuditLogApi({
        action: 'plans.seeded',
        targetType: 'pricingPlan',
        targetId: 'catalog',
        summary: 'Seeded/reset default 5 INR pricing plans (Free, Starter, Pro, Business, Agency)',
      }).catch(() => {});
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'plans.seeded',
        targetType: 'pricingPlan',
        targetId: 'catalog',
        summary: 'Seeded/reset default 5 INR pricing plans (Free, Starter, Pro, Business, Agency)',
      }).catch(() => {});
      onToast('success', 'Seeded default 5-tier INR catalog to backend & Firestore.');
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to seed pricing plans.');
    } finally {
      setSeeding(false);
    }
  };

  const openCreatePlan = () => {
    setIsNewPlan(true);
    setEditingPlan(
      resolvePlanDefaults({
        id: `plan_custom_${Date.now()}`,
        name: '',
        audience: '',
        description: '',
        monthlyPriceInr: 999,
        annualPriceInr: 849,
        planDurationDays: 30,
        toolsIncluded: [...ALL_PLAN_TOOL_NAMES],
        monthlyScanLimit: 2000,
        monitoredWebsitesLimit: 25,
        scanHistoryDays: 90,
        reportGenerationLimit: 500,
        allowedReportFormats: ['pdf', 'csv', 'json'],
        reportRetentionDays: 90,
        teamMembersLimit: 5,
        advancedAnalysisEnabled: true,
        historicalComparisonEnabled: true,
        reportsCenterEnabled: true,
        monitoringEnabled: true,
        apiAccessEnabled: true,
        apiRequestLimit: 2000,
        badgeLabel: 'Custom Member',
        reportAvailability: 'Full PDF / CSV / JSON exports',
        supportLevel: 'Priority email support',
        highlighted: false,
        sortOrder: plans.length + 1,
        active: true,
        status: 'active',
      })
    );
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlan) return;
    if (!editingPlan.name.trim()) {
      onToast('error', 'Plan name is required.');
      return;
    }
    setSaving(true);
    try {
      const sanitized = resolvePlanDefaults({
        ...editingPlan,
        id: editingPlan.id.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_') || `plan_${Date.now()}`,
        name: editingPlan.name.trim(),
        active: editingPlan.status ? editingPlan.status === 'active' : editingPlan.active,
      });

      const saved = await saveAdminPlanApi(sanitized, isNewPlan);
      await savePlanAdmin(saved).catch(() => {});

      await appendAuditLogApi({
        action: isNewPlan ? 'plan.created' : 'plan.updated',
        targetType: 'pricingPlan',
        targetId: saved.id,
        summary: `${isNewPlan ? 'Created' : 'Updated'} plan ${saved.name} (${formatInr(
          saved.monthlyPriceInr
        )}/mo)`,
      }).catch(() => {});
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: isNewPlan ? 'plan.created' : 'plan.updated',
        targetType: 'pricingPlan',
        targetId: saved.id,
        summary: `${isNewPlan ? 'Created' : 'Updated'} plan ${saved.name} (${formatInr(
          saved.monthlyPriceInr
        )}/mo)`,
      }).catch(() => {});
      onToast('success', `Saved plan ${saved.name} and updated live enforcement rules.`);
      setEditingPlan(null);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to save pricing plan.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePlan = async () => {
    if (!confirmDelete) return;
    setSaving(true);
    try {
      await deleteAdminPlanApi(confirmDelete.id);
      await deletePlanAdmin(confirmDelete.id).catch(() => {});
      await appendAuditLogApi({
        action: 'plan.deleted',
        targetType: 'pricingPlan',
        targetId: confirmDelete.id,
        summary: `Deleted pricing plan ${confirmDelete.name}`,
      }).catch(() => {});
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'plan.deleted',
        targetType: 'pricingPlan',
        targetId: confirmDelete.id,
        summary: `Deleted pricing plan ${confirmDelete.name}`,
      }).catch(() => {});
      onToast('success', `Deleted plan ${confirmDelete.name}.`);
      setConfirmDelete(null);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to delete plan.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <MpCard className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">
          Changes save directly to Firestore{' '}
          <span className="font-mono text-[#172033] dark:text-[#F8FAFC]">pricingPlans</span> and synchronize with backend
          enforcement & the public Pricing page.
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <MpButton
            variant="outline"
            size="sm"
            loading={seeding}
            onClick={() => void handleSeed()}
          >
            {!seeding && <RefreshCw className="w-3.5 h-3.5" />}
            <span>Seed Default 5 INR Plans</span>
          </MpButton>
          <MpButton variant="primary" size="sm" onClick={openCreatePlan}>
            <Plus className="w-3.5 h-3.5" />
            <span>Create Custom Plan</span>
          </MpButton>
        </div>
      </MpCard>

      {plans.length === 0 ? (
        <AdminEmptyState
          title="No Plans Stored in Firestore"
          description="Click 'Seed Default 5 INR Plans' to initialize Free, Starter, Pro, Business, and Agency tiers in Firestore."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {plans.map((plan) => (
            <MpCard
              key={plan.id}
              interactive
              className={`p-5 flex flex-col justify-between gap-4 ${
                plan.highlighted ? 'border-[#7C3AED] dark:border-[#8B5CF6] ring-1 ring-[#7C3AED]/40 dark:ring-[#8B5CF6]/40' : ''
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-bold text-[#172033] dark:text-[#F8FAFC]">{plan.name}</h3>
                      <MpBadge tone={plan.active ? 'black' : 'outline'}>
                        {plan.status || (plan.active ? 'active' : 'disabled')}
                      </MpBadge>
                    </div>
                    <div className="font-mono text-[11px] text-[#8791A3] dark:text-[#75819A] mt-0.5">{plan.id}</div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="text-lg font-bold text-[#172033] dark:text-[#F8FAFC]">
                      {formatInr(plan.monthlyPriceInr)}
                      <span className="text-xs text-[#596579] dark:text-[#A7B1C5] font-normal">/mo</span>
                    </div>
                    <div className="text-[11px] text-[#596579] dark:text-[#A7B1C5]">
                      Annual: {formatInr(plan.annualPriceInr)}/mo
                    </div>
                  </div>
                </div>

                <p className="text-xs text-[#596579] dark:text-[#A7B1C5]">{plan.description || plan.audience}</p>

                <dl className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-[#E4E8F0] dark:border-[#293650]">
                  <div>
                    <dt className="text-[#8791A3] dark:text-[#75819A]">Monthly Scans</dt>
                    <dd className="font-mono text-[#172033] dark:text-[#F8FAFC] tabular-nums">{plan.monthlyScanLimit}</dd>
                  </div>
                  <div>
                    <dt className="text-[#8791A3] dark:text-[#75819A]">Monitored Sites</dt>
                    <dd className="font-mono text-[#172033] dark:text-[#F8FAFC] tabular-nums">
                      {plan.monitoredWebsitesLimit}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#8791A3] dark:text-[#75819A]">History Days</dt>
                    <dd className="font-mono text-[#172033] dark:text-[#F8FAFC] tabular-nums">
                      {plan.scanHistoryDays}d
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#8791A3] dark:text-[#75819A]">Tools Included</dt>
                    <dd className="font-mono text-[#172033] dark:text-[#F8FAFC] tabular-nums">
                      {plan.toolsIncluded.length} / 8
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#E4E8F0] dark:border-[#293650] text-xs">
                <MpButton
                  variant="secondary"
                  size="xs"
                  onClick={() => {
                    setIsNewPlan(false);
                    setEditingPlan(
                      resolvePlanDefaults({
                        ...plan,
                        status: plan.status || (plan.active ? 'active' : 'disabled'),
                      })
                    );
                  }}
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Configure Plan</span>
                </MpButton>
                <MpButton
                  variant="ghost"
                  size="xs"
                  onClick={() => setConfirmDelete(plan)}
                  aria-label={`Delete ${plan.name}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </MpButton>
              </div>
            </MpCard>
          ))}
        </div>
      )}

      <MpModal
        open={Boolean(editingPlan)}
        onClose={() => setEditingPlan(null)}
        title={
          editingPlan
            ? isNewPlan
              ? 'Create Pricing Plan'
              : `Edit Plan · ${editingPlan.name}`
            : undefined
        }
        maxWidthClass="max-w-2xl"
      >
        {editingPlan && (
          <form onSubmit={handleSavePlan} className="p-6 space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[#172033] dark:text-[#F8FAFC] font-medium">Plan ID</label>
                <input
                  type="text"
                  disabled={!isNewPlan}
                  value={editingPlan.id}
                  onChange={(e) => setEditingPlan({ ...editingPlan, id: e.target.value })}
                  className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[#172033] dark:text-[#F8FAFC] font-medium">Plan Name</label>
                <input
                  type="text"
                  required
                  value={editingPlan.name}
                  onChange={(e) => setEditingPlan({ ...editingPlan, name: e.target.value })}
                  className={`${MP_INPUT_CLASS} py-2 text-xs`}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[#172033] dark:text-[#F8FAFC] font-medium">Monthly Price (INR ₹)</label>
                <input
                  type="number"
                  min={0}
                  value={editingPlan.monthlyPriceInr}
                  onChange={(e) =>
                    setEditingPlan({
                      ...editingPlan,
                      monthlyPriceInr: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[#172033] dark:text-[#F8FAFC] font-medium">Annual Monthly Equivalent (INR ₹)</label>
                <input
                  type="number"
                  min={0}
                  value={editingPlan.annualPriceInr}
                  onChange={(e) =>
                    setEditingPlan({
                      ...editingPlan,
                      annualPriceInr: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[#172033] dark:text-[#F8FAFC] font-medium">Monthly Scan Limit</label>
                <input
                  type="number"
                  min={1}
                  value={editingPlan.monthlyScanLimit}
                  onChange={(e) =>
                    setEditingPlan({
                      ...editingPlan,
                      monthlyScanLimit: Math.max(1, Number(e.target.value) || 1),
                    })
                  }
                  className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[#172033] dark:text-[#F8FAFC] font-medium">Monitored Websites Limit</label>
                <input
                  type="number"
                  min={1}
                  value={editingPlan.monitoredWebsitesLimit}
                  onChange={(e) =>
                    setEditingPlan({
                      ...editingPlan,
                      monitoredWebsitesLimit: Math.max(1, Number(e.target.value) || 1),
                    })
                  }
                  className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[#172033] dark:text-[#F8FAFC] font-medium">History Retention (Days)</label>
                <input
                  type="number"
                  min={1}
                  value={editingPlan.scanHistoryDays}
                  onChange={(e) =>
                    setEditingPlan({
                      ...editingPlan,
                      scanHistoryDays: Math.max(1, Number(e.target.value) || 1),
                    })
                  }
                  className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[#172033] dark:text-[#F8FAFC] font-medium">Catalog Status</label>
                <select
                  value={editingPlan.status || 'active'}
                  onChange={(e) =>
                    setEditingPlan({
                      ...editingPlan,
                      status: e.target.value as 'active' | 'disabled' | 'archived',
                      active: e.target.value === 'active',
                    })
                  }
                  className={`${MP_SELECT_CLASS} w-full text-xs`}
                >
                  <option value="active">Active (Visible publicly)</option>
                  <option value="disabled">Disabled</option>
                  <option value="archived">Archived</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[#172033] dark:text-[#F8FAFC] font-medium">Duration (Days)</label>
                <input
                  type="number"
                  min={1}
                  value={editingPlan.planDurationDays ?? 30}
                  onChange={(e) =>
                    setEditingPlan({
                      ...editingPlan,
                      planDurationDays: Math.max(1, Number(e.target.value) || 30),
                    })
                  }
                  className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[#172033] dark:text-[#F8FAFC] font-medium">Badge Label (blank for Free)</label>
                <input
                  type="text"
                  value={editingPlan.badgeLabel || ''}
                  onChange={(e) =>
                    setEditingPlan({
                      ...editingPlan,
                      badgeLabel: e.target.value.trim() ? e.target.value : null,
                    })
                  }
                  placeholder="e.g., Pro Member"
                  className={`${MP_INPUT_CLASS} py-2 text-xs`}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[#172033] dark:text-[#F8FAFC] font-medium">Monthly Report Limit</label>
                <input
                  type="number"
                  min={0}
                  value={editingPlan.reportGenerationLimit}
                  onChange={(e) =>
                    setEditingPlan({
                      ...editingPlan,
                      reportGenerationLimit: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[#172033] dark:text-[#F8FAFC] font-medium">Report Retention (Days)</label>
                <input
                  type="number"
                  min={0}
                  value={editingPlan.reportRetentionDays ?? 30}
                  onChange={(e) =>
                    setEditingPlan({
                      ...editingPlan,
                      reportRetentionDays: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[#172033] dark:text-[#F8FAFC] font-medium">API Requests / Month</label>
                <input
                  type="number"
                  min={0}
                  value={editingPlan.apiRequestLimit ?? 0}
                  onChange={(e) =>
                    setEditingPlan({
                      ...editingPlan,
                      apiRequestLimit: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[#172033] dark:text-[#F8FAFC] font-medium">Team Members Limit</label>
                <input
                  type="number"
                  min={1}
                  value={editingPlan.teamMembersLimit}
                  onChange={(e) =>
                    setEditingPlan({
                      ...editingPlan,
                      teamMembersLimit: Math.max(1, Number(e.target.value) || 1),
                    })
                  }
                  className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[#172033] dark:text-[#F8FAFC] font-medium">Audience / Description</label>
              <input
                type="text"
                value={editingPlan.audience}
                onChange={(e) =>
                  setEditingPlan({
                    ...editingPlan,
                    audience: e.target.value,
                    description: e.target.value,
                  })
                }
                className={`${MP_INPUT_CLASS} py-2 text-xs`}
              />
            </div>

            <div className="space-y-2">
              <div className="text-[#172033] dark:text-[#F8FAFC] font-medium">Included Diagnostic Tools</div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3 rounded-lg bg-[#F0F2FA] dark:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650]">
                {ALL_PLAN_TOOL_NAMES.map((toolName) => {
                  const checked = editingPlan.toolsIncluded.includes(toolName);
                  return (
                    <label key={toolName} className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          const next = e.target.checked
                            ? [...editingPlan.toolsIncluded, toolName]
                            : editingPlan.toolsIncluded.filter((t) => t !== toolName);
                          setEditingPlan({ ...editingPlan, toolsIncluded: next });
                        }}
                        className="h-3.5 w-3.5 rounded border-[#CBD5E1] dark:border-[#334155] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                      />
                      <span className="text-[#172033] dark:text-[#F8FAFC]">{toolName}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-[#172033] dark:text-[#F8FAFC] font-medium">Per-Tool Monthly Scan Caps</div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3 rounded-lg bg-[#F0F2FA] dark:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650]">
                {ALL_SCAN_TOOLS.map((toolId: ScanToolId) => (
                  <div key={toolId} className="space-y-1">
                    <label className="block text-[11px] text-[#596579] dark:text-[#A7B1C5] truncate">
                      {TOOL_ID_TO_NAME[toolId]}
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={editingPlan.perToolScanLimits?.[toolId] ?? 0}
                      onChange={(e) =>
                        setEditingPlan({
                          ...editingPlan,
                          perToolScanLimits: {
                            ...(editingPlan.perToolScanLimits || {}),
                            [toolId]: Math.max(0, Number(e.target.value) || 0),
                          },
                        })
                      }
                      className={`${MP_INPUT_CLASS} py-1.5 text-xs font-mono`}
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-[#172033] dark:text-[#F8FAFC] font-medium">Allowed Export Formats</div>
              <div className="flex flex-wrap items-center gap-4 p-3 rounded-lg bg-[#F0F2FA] dark:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650]">
                {(['pdf', 'csv', 'json'] as ReportFormat[]).map((fmt) => {
                  const list = editingPlan.allowedReportFormats ?? [];
                  const checked = list.includes(fmt);
                  return (
                    <label key={fmt} className="flex items-center gap-2 cursor-pointer uppercase font-mono">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          const next = e.target.checked
                            ? Array.from(new Set([...list, fmt]))
                            : list.filter((x) => x !== fmt);
                          setEditingPlan({ ...editingPlan, allowedReportFormats: next });
                        }}
                        className="h-3.5 w-3.5 rounded border-[#CBD5E1] dark:border-[#334155] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                      />
                      <span className="text-[#172033] dark:text-[#F8FAFC]">{fmt}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <label className="flex items-center gap-2 cursor-pointer text-[#172033] dark:text-[#F8FAFC]">
                <input
                  type="checkbox"
                  checked={Boolean(editingPlan.advancedAnalysisEnabled)}
                  onChange={(e) =>
                    setEditingPlan({ ...editingPlan, advancedAnalysisEnabled: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-[#CBD5E1] dark:border-[#334155] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                />
                <span>AI Deep Analysis</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-[#172033] dark:text-[#F8FAFC]">
                <input
                  type="checkbox"
                  checked={Boolean(editingPlan.historicalComparisonEnabled)}
                  onChange={(e) =>
                    setEditingPlan({ ...editingPlan, historicalComparisonEnabled: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-[#CBD5E1] dark:border-[#334155] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                />
                <span>Scan Comparison</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-[#172033] dark:text-[#F8FAFC]">
                <input
                  type="checkbox"
                  checked={Boolean(editingPlan.reportsCenterEnabled)}
                  onChange={(e) =>
                    setEditingPlan({ ...editingPlan, reportsCenterEnabled: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-[#CBD5E1] dark:border-[#334155] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                />
                <span>Reports & Exports</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-[#172033] dark:text-[#F8FAFC]">
                <input
                  type="checkbox"
                  checked={Boolean(editingPlan.monitoringEnabled)}
                  onChange={(e) =>
                    setEditingPlan({ ...editingPlan, monitoringEnabled: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-[#CBD5E1] dark:border-[#334155] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                />
                <span>Website Monitoring</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-[#172033] dark:text-[#F8FAFC]">
                <input
                  type="checkbox"
                  checked={Boolean(editingPlan.apiAccessEnabled)}
                  onChange={(e) =>
                    setEditingPlan({ ...editingPlan, apiAccessEnabled: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-[#CBD5E1] dark:border-[#334155] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                />
                <span>API Access Enabled</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-[#172033] dark:text-[#F8FAFC]">
                <input
                  type="checkbox"
                  checked={Boolean(editingPlan.highlighted)}
                  onChange={(e) => setEditingPlan({ ...editingPlan, highlighted: e.target.checked })}
                  className="h-4 w-4 rounded border-[#CBD5E1] dark:border-[#334155] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                />
                <span>Highlight as Popular</span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-[#E4E8F0] dark:border-[#293650]">
              <MpButton variant="secondary" size="sm" onClick={() => setEditingPlan(null)}>
                Cancel
              </MpButton>
              <MpButton type="submit" variant="primary" size="sm" loading={saving}>
                Save Plan
              </MpButton>
            </div>
          </form>
        )}
      </MpModal>

      <ConfirmationModal
        open={Boolean(confirmDelete)}
        title="Delete Pricing Plan"
        description={`Delete "${confirmDelete?.name}" from Firestore? Existing subscriptions referencing this ID will remain logged but users cannot select it publicly.`}
        confirmLabel="Delete Plan"
        tone="danger"
        busy={saving}
        onConfirm={() => void handleDeletePlan()}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  );
}

// ============================================================================
// 3. AdminPaymentsView (Super Admin Only — Verified Razorpay Ledger + Refunds)
// ============================================================================
interface AdminPaymentsViewProps {
  session: AdminSessionInfo;
  payments: PaymentTransactionRecord[];
  onRefresh: () => Promise<void>;
  onToast: (tone: 'success' | 'error', msg: string) => void;
}

export function AdminPaymentsView({
  session,
  payments,
  onRefresh,
  onToast,
}: AdminPaymentsViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | PaymentTransactionRecord['status']>('all');
  const [invoiceTx, setInvoiceTx] = useState<PaymentTransactionRecord | null>(null);
  const [refundTx, setRefundTx] = useState<PaymentTransactionRecord | null>(null);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [submittingRefund, setSubmittingRefund] = useState(false);

  const filteredPayments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payments.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (q) {
        const hit =
          p.userEmail.toLowerCase().includes(q) ||
          p.transactionId.toLowerCase().includes(q) ||
          (p.invoiceNumber || '').toLowerCase().includes(q) ||
          (p.planName || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [payments, search, statusFilter]);

  const handleOpenRefund = (tx: PaymentTransactionRecord) => {
    setRefundTx(tx);
    setRefundAmount(String(tx.amountInr));
    setRefundReason('');
  };

  const handleSubmitRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundTx) return;
    const amt = Number(refundAmount);
    if (!Number.isFinite(amt) || amt <= 0 || amt > refundTx.amountInr) {
      onToast('error', `Refund amount must be between ₹1 and ₹${refundTx.amountInr}.`);
      return;
    }
    setSubmittingRefund(true);
    try {
      const reason = refundReason.trim() || 'Super Admin issued refund';
      await recordAdminRefundApi({
        txId: refundTx.id,
        refundAmountInr: amt,
        refundReason: reason,
      });
      await recordRefundOnPaymentAdmin({
        txId: refundTx.id,
        originalAmountInr: refundTx.amountInr,
        refundAmountInr: amt,
        refundReason: reason,
      }).catch(() => {});
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'payment.refund_recorded',
        targetType: 'paymentTransaction',
        targetId: refundTx.id,
        summary: `Recorded ${amt >= refundTx.amountInr ? 'full' : 'partial'} refund of ${formatInr(
          amt
        )} for ${refundTx.transactionId} (${refundTx.userEmail})`,
      }).catch(() => {});
      onToast('success', `Recorded refund of ${formatInr(amt)} on ${refundTx.transactionId}.`);
      setRefundTx(null);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to record refund.');
    } finally {
      setSubmittingRefund(false);
    }
  };

  return (
    <div className="space-y-6">
      <MpCard soft className="p-4 text-xs text-[#596579] dark:text-[#A7B1C5] flex flex-wrap items-center justify-between gap-2">
        <span>
          Razorpay transactions are written exclusively by verified webhook handlers (
          <span className="font-mono text-[#172033] dark:text-[#F8FAFC] font-medium">POST /api/webhooks/razorpay</span>
          ). Fake transactions and manual success overrides are disabled by Firestore rules.
        </span>
      </MpCard>

      <MpCard className="p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#8791A3] dark:text-[#75819A] absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Razorpay TX ID, customer email, or invoice..."
            className={`${MP_INPUT_CLASS} pl-9 pr-3 py-2 text-xs`}
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as 'all' | PaymentTransactionRecord['status'])
          }
          className={`${MP_SELECT_CLASS} text-xs`}
        >
          <option value="all">All Payment Statuses</option>
          <option value="captured">Captured</option>
          <option value="failed">Failed</option>
          <option value="refunded">Refunded</option>
          <option value="partially_refunded">Partially Refunded</option>
          <option value="pending">Pending</option>
        </select>
      </MpCard>

      {filteredPayments.length === 0 ? (
        <AdminEmptyState
          title="No Razorpay Payment Records Yet"
          description="Verified Razorpay payment captures, failures, and webhooks populate here automatically once live checkout webhooks arrive."
        />
      ) : (
        <MpCard className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E4E8F0] dark:border-[#293650] bg-[#F0F2FA] dark:bg-[#1B2740] text-[#596579] dark:text-[#A7B1C5]">
                  <th className="py-3 px-4 font-semibold">Transaction / Invoice</th>
                  <th className="py-3 px-4 font-semibold">Customer</th>
                  <th className="py-3 px-4 font-semibold">Plan</th>
                  <th className="py-3 px-4 font-semibold">Method</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Amount</th>
                  <th className="py-3 px-4 font-semibold text-right">Date</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E8F0] dark:divide-[#293650]">
                {filteredPayments.map((tx) => {
                  const refundable =
                    tx.status === 'captured' || tx.status === 'partially_refunded';
                  return (
                    <tr key={tx.id} className="hover:bg-[#F0F2FA]/70 dark:hover:bg-[#1B2740]/70 transition-colors">
                      <td className="py-3 px-4 font-mono">
                        <div className="text-[#172033] dark:text-[#F8FAFC] font-medium">{tx.transactionId}</div>
                        <div className="text-[11px] text-[#8791A3] dark:text-[#75819A]">
                          {tx.invoiceNumber || tx.orderId || '—'}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-[#172033] dark:text-[#F8FAFC]">{tx.userEmail}</td>
                      <td className="py-3 px-4 text-[#172033] dark:text-[#F8FAFC]">{tx.planName || tx.planId || '—'}</td>
                      <td className="py-3 px-4 font-mono text-[#596579] dark:text-[#A7B1C5]">{tx.paymentMethod}</td>
                      <td className="py-3 px-4">
                        <MpBadge tone={paymentStatusTone(tx.status)}>{tx.status}</MpBadge>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#172033] dark:text-[#F8FAFC]">
                        <div className="font-semibold">{formatInr(tx.amountInr)}</div>
                        {tx.refundAmountInr ? (
                          <div className="text-[11px] text-[#596579] dark:text-[#A7B1C5]">
                            -{formatInr(tx.refundAmountInr)} refunded
                          </div>
                        ) : null}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#596579] dark:text-[#A7B1C5] whitespace-nowrap">
                        {formatDateTime(timestampToMillis(tx.createdAt))}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <MpButton
                            variant="secondary"
                            size="xs"
                            onClick={() => setInvoiceTx(tx)}
                          >
                            <FileText className="w-3 h-3" />
                            <span>Invoice</span>
                          </MpButton>
                          {refundable && (
                            <MpButton
                              variant="outline"
                              size="xs"
                              onClick={() => handleOpenRefund(tx)}
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Refund</span>
                            </MpButton>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </MpCard>
      )}

      {/* Invoice Modal */}
      <MpModal
        open={Boolean(invoiceTx)}
        onClose={() => setInvoiceTx(null)}
        title="Payment Invoice Summary"
        subtitle={invoiceTx?.transactionId}
        maxWidthClass="max-w-md"
      >
        {invoiceTx && (
          <div className="p-6 text-xs">
            <dl className="divide-y divide-[#E4E8F0] dark:divide-[#293650]">
              <div className="py-2.5 flex justify-between gap-4">
                <dt className="text-[#596579] dark:text-[#A7B1C5]">Customer</dt>
                <dd className="font-mono text-[#172033] dark:text-[#F8FAFC]">{invoiceTx.userEmail}</dd>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <dt className="text-[#596579] dark:text-[#A7B1C5]">Plan</dt>
                <dd className="text-[#172033] dark:text-[#F8FAFC] font-medium">
                  {invoiceTx.planName || invoiceTx.planId || '—'}
                </dd>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <dt className="text-[#596579] dark:text-[#A7B1C5]">Gateway / Method</dt>
                <dd className="font-mono text-[#172033] dark:text-[#F8FAFC]">
                  {invoiceTx.gateway} · {invoiceTx.paymentMethod}
                </dd>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <dt className="text-[#596579] dark:text-[#A7B1C5]">Webhook Verified</dt>
                <dd className="font-mono text-emerald-600 dark:text-emerald-400 font-medium">
                  {invoiceTx.webhookVerified ? 'HMAC Verified' : 'Unverified'}
                </dd>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <dt className="text-[#596579] dark:text-[#A7B1C5]">Amount Charged</dt>
                <dd className="font-mono text-[#172033] dark:text-[#F8FAFC] font-semibold">
                  {formatInr(invoiceTx.amountInr)}
                </dd>
              </div>
              {invoiceTx.failureReason && (
                <div className="py-2.5 flex justify-between gap-4">
                  <dt className="text-[#596579] dark:text-[#A7B1C5]">Failure Reason</dt>
                  <dd className="text-[#172033] dark:text-[#F8FAFC] font-medium text-right">
                    {invoiceTx.failureReason}
                  </dd>
                </div>
              )}
              {invoiceTx.refundReason && (
                <div className="py-2.5 flex justify-between gap-4">
                  <dt className="text-[#596579] dark:text-[#A7B1C5]">Refund Note</dt>
                  <dd className="text-[#596579] dark:text-[#A7B1C5] text-right">{invoiceTx.refundReason}</dd>
                </div>
              )}
            </dl>
          </div>
        )}
      </MpModal>

      {/* Record Refund Modal */}
      <MpModal
        open={Boolean(refundTx)}
        onClose={() => setRefundTx(null)}
        title="Record Refund on Transaction"
        subtitle={refundTx?.transactionId}
        maxWidthClass="max-w-md"
      >
        {refundTx && (
          <form onSubmit={handleSubmitRefund} className="p-6 space-y-4 text-xs">
            <p className="text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
              Recording a refund updates transaction{' '}
              <span className="font-mono text-[#172033] dark:text-[#F8FAFC] font-medium">{refundTx.transactionId}</span>{' '}
              (originally {formatInr(refundTx.amountInr)}) in Firestore and logs an immutable audit
              event.
            </p>
            <div className="space-y-1">
              <label className="block text-[#172033] dark:text-[#F8FAFC] font-medium">Refund Amount (INR)</label>
              <input
                type="number"
                min={1}
                max={refundTx.amountInr}
                required
                value={refundAmount}
                onChange={(e) => setRefundAmount(e.target.value)}
                className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[#172033] dark:text-[#F8FAFC] font-medium">Refund Reason</label>
              <textarea
                rows={2}
                required
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                placeholder="Customer cancellation, duplicate charge, service credit..."
                className={`${MP_INPUT_CLASS} py-2 text-xs`}
              />
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-[#E4E8F0] dark:border-[#293650]">
              <MpButton variant="secondary" size="sm" onClick={() => setRefundTx(null)}>
                Cancel
              </MpButton>
              <MpButton type="submit" variant="primary" size="sm" loading={submittingRefund}>
                Record Refund
              </MpButton>
            </div>
          </form>
        )}
      </MpModal>
    </div>
  );
}

// ============================================================================
// 4. AdminRevenueView (Super Admin Only — Collected Revenue vs Projected MRR)
// ============================================================================
interface AdminRevenueViewProps {
  payments: PaymentTransactionRecord[];
  subscriptions: UserSubscriptionRecord[];
  plans: PricingPlan[];
}

export function AdminRevenueView({ payments, subscriptions, plans }: AdminRevenueViewProps) {
  const analytics = useMemo(() => {
    const settled = payments.filter(
      (p) => p.status === 'captured' || p.status === 'partially_refunded' || p.status === 'refunded'
    );
    const grossCollected = settled.reduce((acc, p) => acc + (p.amountInr || 0), 0);
    const totalRefunded = payments.reduce((acc, p) => acc + (p.refundAmountInr || 0), 0);
    const netCollected = Math.max(0, grossCollected - totalRefunded);

    const failedList = payments.filter((p) => p.status === 'failed');
    const failedTotal = failedList.reduce((acc, p) => acc + (p.amountInr || 0), 0);

    const activePaidSubs = subscriptions.filter((s) => {
      if (s.status !== 'active') return false;
      const plan = plans.find((p) => p.id === s.planId);
      return Boolean(plan && plan.monthlyPriceInr > 0);
    });

    const projectedMrr = activePaidSubs.reduce((acc, sub) => {
      const plan = plans.find((p) => p.id === sub.planId);
      if (!plan) return acc;
      return acc + (sub.billingCycle === 'annual' ? plan.annualPriceInr : plan.monthlyPriceInr);
    }, 0);
    const projectedArr = projectedMrr * 12;

    const revByPlanMap: Record<string, number> = {};
    for (const p of settled) {
      const key = p.planName || p.planId || 'Unassigned';
      const net = Math.max(0, (p.amountInr || 0) - (p.refundAmountInr || 0));
      revByPlanMap[key] = (revByPlanMap[key] || 0) + net;
    }
    const revByPlan = Object.entries(revByPlanMap)
      .map(([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value);

    const monthlyBuckets: Array<{ label: string; year: number; month: number; value: number }> = [];
    const now = new Date();
    for (let i = 5; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      monthlyBuckets.push({
        label: d.toLocaleDateString(undefined, { month: 'short', year: '2-digit' }),
        year: d.getFullYear(),
        month: d.getMonth(),
        value: 0,
      });
    }
    for (const p of settled) {
      const ms = timestampToMillis(p.createdAt);
      if (!ms) continue;
      const d = new Date(ms);
      const b = monthlyBuckets.find((m) => m.year === d.getFullYear() && m.month === d.getMonth());
      if (b) {
        b.value += Math.max(0, (p.amountInr || 0) - (p.refundAmountInr || 0));
      }
    }

    return {
      grossCollected,
      totalRefunded,
      netCollected,
      failedCount: failedList.length,
      failedTotal,
      activePaidCount: activePaidSubs.length,
      projectedMrr,
      projectedArr,
      revByPlan,
      monthlyBuckets: monthlyBuckets.map(({ label, value }) => ({ label, value })),
    };
  }, [payments, subscriptions, plans]);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MpCard className="p-5">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Actual Collected Net Revenue</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {formatInr(analytics.netCollected)}
          </div>
          <div className="mt-1.5 text-xs text-[#596579] dark:text-[#A7B1C5] font-mono tabular-nums">
            Gross {formatInr(analytics.grossCollected)} · Refunds {formatInr(analytics.totalRefunded)}
          </div>
        </MpCard>

        <MpCard className="p-5">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Projected MRR (Active Paid Plans)</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
            {formatInr(analytics.projectedMrr)}
          </div>
          <div className="mt-1.5 text-xs text-[#596579] dark:text-[#A7B1C5] tabular-nums">
            {analytics.activePaidCount} active paid subscriptions
          </div>
        </MpCard>

        <MpCard className="p-5">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Projected ARR</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
            {formatInr(analytics.projectedArr)}
          </div>
          <div className="mt-1.5 text-xs text-[#596579] dark:text-[#A7B1C5]">Projected 12-month run-rate</div>
        </MpCard>

        <MpCard className="p-5">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Failed Razorpay Attempts</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
            {analytics.failedCount}
          </div>
          <div className="mt-1.5 text-xs text-[#596579] dark:text-[#A7B1C5] font-mono tabular-nums">
            {formatInr(analytics.failedTotal)} uncollected
          </div>
        </MpCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <TimelineColumnChart
          title="Actual Collected Net Revenue (Last 6 Months)"
          subtitle="Verified Razorpay captures minus recorded refunds (INR)"
          buckets={analytics.monthlyBuckets}
          valueFormatter={formatInr}
          barColor="#10B981"
        />

        <HorizontalDistributionChart
          title="Collected Revenue by Plan"
          subtitle="Net settled INR revenue grouped by subscription tier"
          items={analytics.revByPlan}
          valueFormatter={formatInr}
          accent="blue"
        />
      </div>
    </div>
  );
}
