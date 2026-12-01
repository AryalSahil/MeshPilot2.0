import React, { useMemo, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  CreditCard,
  Edit3,
  Eye,
  FileText,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { syncPlansOnServer, syncSubscriptionOnServer } from '../../lib/adminApiClient.ts';
import {
  appendAuditLog,
  deletePlanAdmin,
  recordRefundOnPaymentAdmin,
  savePlanAdmin,
  seedCompletePricingPlansAdmin,
  upsertUserSubscriptionAdmin,
} from '../../lib/adminStore.ts';
import { timestampToMillis } from '../../lib/firestoreStore.ts';
import type {
  AdminRole,
  AdminSessionInfo,
  AdminUserRecord,
  CustomerProfileRecord,
  PaymentTransactionRecord,
  PricingPlan,
  SubscriptionStatus,
  UserSubscriptionRecord,
} from '../../shared/types.ts';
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

// ============================================================================
// 1. AdminSubscriptionsView
// ============================================================================
interface AdminSubscriptionsViewProps {
  session: AdminSessionInfo;
  users: CustomerProfileRecord[];
  admins: AdminUserRecord[];
  subscriptions: UserSubscriptionRecord[];
  plans: PricingPlan[];
  onRefresh: () => Promise<void>;
  onToast: (tone: 'success' | 'error', msg: string) => void;
}

export function AdminSubscriptionsView({
  session,
  users,
  admins,
  subscriptions,
  plans,
  onRefresh,
  onToast,
}: AdminSubscriptionsViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | SubscriptionStatus>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingSub, setEditingSub] = useState<UserSubscriptionRecord | null>(null);

  const [targetUserId, setTargetUserId] = useState('');
  const [planId, setPlanId] = useState(plans[0]?.id || 'plan_free');
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual' | 'manual'>('monthly');
  const [status, setStatus] = useState<SubscriptionStatus>('active');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [renewalDate, setRenewalDate] = useState(() => addDaysIso(30));
  const [autoRenew, setAutoRenew] = useState(true);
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

  const filteredSubs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return subscriptions.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (q) {
        const hit =
          s.userEmail.toLowerCase().includes(q) ||
          s.planName.toLowerCase().includes(q) ||
          s.userId.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [subscriptions, search, statusFilter]);

  const openAssignNew = () => {
    setEditingSub(null);
    const firstAllowed = users.find((u) => canManageUser(u.uid));
    setTargetUserId(firstAllowed?.uid || '');
    setPlanId(plans[0]?.id || 'plan_free');
    setBillingCycle('monthly');
    setStatus('active');
    setStartDate(new Date().toISOString().slice(0, 10));
    setRenewalDate(addDaysIso(30));
    setAutoRenew(true);
    setNotes('');
    setModalOpen(true);
  };

  const openEdit = (sub: UserSubscriptionRecord) => {
    setEditingSub(sub);
    setTargetUserId(sub.userId);
    setPlanId(sub.planId);
    setBillingCycle(sub.billingCycle);
    setStatus(sub.status);
    setStartDate(sub.startDate || new Date().toISOString().slice(0, 10));
    setRenewalDate(sub.renewalDate || addDaysIso(30));
    setAutoRenew(sub.autoRenew);
    setNotes(sub.notes || '');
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
    setSaving(true);
    try {
      const subId = await upsertUserSubscriptionAdmin({
        existingId: editingSub?.id,
        userId: targetUserId,
        userEmail: editingSub?.userEmail || userObj?.email || targetUserId,
        planId: chosenPlan.id,
        planName: chosenPlan.name,
        billingCycle,
        status,
        startDate,
        renewalDate,
        autoRenew,
        notes,
        updatedByEmail: session.email,
      });

      await syncSubscriptionOnServer({
        userId: targetUserId,
        planId: chosenPlan.id,
        planName: chosenPlan.name,
        status,
        renewalDate,
      });

      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: editingSub ? 'subscription.updated' : 'subscription.assigned',
        targetType: 'subscription',
        targetId: subId,
        summary: `${editingSub ? 'Updated' : 'Assigned'} ${chosenPlan.name} (${status}) for ${
          editingSub?.userEmail || userObj?.email || targetUserId
        }`,
      });

      onToast('success', `Saved ${chosenPlan.name} subscription (${status}).`);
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
    nextStatus: SubscriptionStatus,
    extendDays = 0
  ) => {
    try {
      const baseMs = sub.renewalDate ? Math.max(Date.now(), Date.parse(sub.renewalDate)) : Date.now();
      const nextRenewal =
        extendDays > 0
          ? new Date(baseMs + extendDays * 86_400_000).toISOString().slice(0, 10)
          : sub.renewalDate;
      await upsertUserSubscriptionAdmin({
        existingId: sub.id,
        userId: sub.userId,
        userEmail: sub.userEmail,
        planId: sub.planId,
        planName: sub.planName,
        billingCycle: sub.billingCycle,
        status: nextStatus,
        startDate: sub.startDate,
        renewalDate: nextRenewal,
        autoRenew: nextStatus === 'cancelled' ? false : sub.autoRenew,
        notes: sub.notes,
        updatedByEmail: session.email,
      });
      await syncSubscriptionOnServer({
        userId: sub.userId,
        planId: sub.planId,
        planName: sub.planName,
        status: nextStatus,
        renewalDate: nextRenewal,
      });
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: extendDays > 0 ? 'subscription.extended' : `subscription.${nextStatus}`,
        targetType: 'subscription',
        targetId: sub.id,
        summary: `${
          extendDays > 0 ? `Extended renewal by ${extendDays}d` : `Set status=${nextStatus}`
        } for ${sub.userEmail}`,
      });
      onToast(
        'success',
        extendDays > 0
          ? `Extended ${sub.userEmail} renewal by ${extendDays} days.`
          : `Subscription for ${sub.userEmail} marked ${nextStatus}.`
      );
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to update subscription.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by customer email, UID, or plan..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-emerald-500"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | SubscriptionStatus)}
            className="px-3 py-2 text-xs bg-[#090E1A] border border-slate-800 rounded-lg text-slate-200"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="trial">Trial</option>
            <option value="expired">Expired</option>
            <option value="cancelled">Cancelled</option>
            <option value="suspended">Suspended</option>
          </select>
        </div>

        {canEditAny && (
          <button
            type="button"
            onClick={openAssignNew}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Assign Plan to User</span>
          </button>
        )}
      </div>

      {filteredSubs.length === 0 ? (
        <AdminEmptyState
          title="No Subscriptions Found"
          description="Assign plans manually for verified accounts or inspect active customer subscriptions once created."
        />
      ) : (
        <div className="bg-[#111827] border border-slate-800/80 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800/80 bg-[#0C1322] text-slate-400">
                  <th className="py-3 px-4 font-semibold">Customer</th>
                  <th className="py-3 px-4 font-semibold">Plan</th>
                  <th className="py-3 px-4 font-semibold">Cycle</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold">Renewal</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredSubs.map((sub) => {
                  const allowed = canManageUser(sub.userId);
                  return (
                    <tr key={sub.id} className="hover:bg-slate-800/30">
                      <td className="py-3 px-4">
                        <div className="font-mono text-slate-100">{sub.userEmail}</div>
                        <div className="font-mono text-[11px] text-slate-500">{sub.userId}</div>
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-200">{sub.planName}</td>
                      <td className="py-3 px-4 font-mono text-slate-300">{sub.billingCycle}</td>
                      <td className="py-3 px-4">
                        <span
                          className={`font-medium ${
                            sub.status === 'active'
                              ? 'text-emerald-400'
                              : sub.status === 'trial'
                              ? 'text-blue-400'
                              : sub.status === 'suspended' || sub.status === 'cancelled'
                              ? 'text-red-400'
                              : 'text-amber-400'
                          }`}
                        >
                          {sub.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-300 whitespace-nowrap">
                        {sub.renewalDate || '—'}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {allowed ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEdit(sub)}
                              className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleQuickAction(sub, 'active', 30)}
                              className="px-2.5 py-1 rounded-md bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300"
                            >
                              +30d
                            </button>
                            {sub.status !== 'suspended' && (
                              <button
                                type="button"
                                onClick={() => void handleQuickAction(sub, 'suspended')}
                                className="px-2.5 py-1 rounded-md bg-amber-600/20 hover:bg-amber-600/30 text-amber-300"
                              >
                                Suspend
                              </button>
                            )}
                            {sub.status !== 'cancelled' && (
                              <button
                                type="button"
                                onClick={() => void handleQuickAction(sub, 'cancelled')}
                                className="px-2.5 py-1 rounded-md bg-red-600/20 hover:bg-red-600/30 text-red-300"
                              >
                                Cancel
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-500">Read-only</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={handleSaveSubscription}
            className="max-w-lg w-full bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-4 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-base font-semibold text-slate-100">
                {editingSub ? 'Edit Customer Subscription' : 'Assign Subscription Plan'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-slate-400 hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!editingSub && (
              <div className="space-y-1">
                <label className="block text-slate-300 font-medium">Customer Account</label>
                <select
                  required
                  value={targetUserId}
                  onChange={(e) => setTargetUserId(e.target.value)}
                  className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100"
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
                <label className="block text-slate-300 font-medium">Plan</label>
                <select
                  value={planId}
                  onChange={(e) => setPlanId(e.target.value)}
                  className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100"
                >
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({formatInr(p.monthlyPriceInr)}/mo)
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="block text-slate-300 font-medium">Billing Cycle</label>
                <select
                  value={billingCycle}
                  onChange={(e) =>
                    setBillingCycle(e.target.value as 'monthly' | 'annual' | 'manual')
                  }
                  className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100"
                >
                  <option value="monthly">Monthly</option>
                  <option value="annual">Annual</option>
                  <option value="manual">Manual / Grant</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="block text-slate-300 font-medium">Status</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as SubscriptionStatus)}
                  className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100"
                >
                  <option value="active">active</option>
                  <option value="trial">trial</option>
                  <option value="expired">expired</option>
                  <option value="cancelled">cancelled</option>
                  <option value="suspended">suspended</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="block text-slate-300 font-medium">Renewal Date</label>
                <input
                  type="date"
                  required
                  value={renewalDate}
                  onChange={(e) => setRenewalDate(e.target.value)}
                  className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100 font-mono"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 cursor-pointer text-slate-300">
              <input
                type="checkbox"
                checked={autoRenew}
                onChange={(e) => setAutoRenew(e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-emerald-500"
              />
              <span>Auto-renewal enabled</span>
            </label>

            <div className="space-y-1">
              <label className="block text-slate-300 font-medium">Entitlement Notes</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Reason for plan grant, extension, or suspension..."
                className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100"
              />
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-lg bg-slate-800 text-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Save Subscription</span>
              </button>
            </div>
          </form>
        </div>
      )}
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
      const seeded = await seedCompletePricingPlansAdmin();
      await syncPlansOnServer(seeded);
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'plans.seeded',
        targetType: 'pricingPlan',
        targetId: 'catalog',
        summary: 'Seeded/reset default 5 INR pricing plans (Free, Starter, Pro, Business, Agency)',
      });
      onToast('success', 'Seeded default 5-tier INR catalog to Firestore & backend.');
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to seed pricing plans.');
    } finally {
      setSeeding(false);
    }
  };

  const openCreatePlan = () => {
    setIsNewPlan(true);
    setEditingPlan({
      id: `plan_custom_${Date.now()}`,
      name: '',
      audience: '',
      description: '',
      monthlyPriceInr: 999,
      annualPriceInr: 849,
      toolsIncluded: [...ALL_PLAN_TOOL_NAMES],
      monthlyScanLimit: 2000,
      monitoredWebsitesLimit: 25,
      scanHistoryDays: 90,
      reportGenerationLimit: 500,
      teamMembersLimit: 5,
      apiAccessEnabled: false,
      reportAvailability: 'Full PDF / CSV / JSON exports',
      supportLevel: 'Priority email support',
      highlighted: false,
      sortOrder: plans.length + 1,
      active: true,
      status: 'active',
    });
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
      const sanitized: PricingPlan = {
        ...editingPlan,
        id: editingPlan.id.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_') || `plan_${Date.now()}`,
        name: editingPlan.name.trim(),
        active: editingPlan.status ? editingPlan.status === 'active' : editingPlan.active,
      };
      await savePlanAdmin(sanitized);
      const nextList = isNewPlan
        ? [...plans, sanitized]
        : plans.map((p) => (p.id === sanitized.id ? sanitized : p));
      await syncPlansOnServer(nextList);
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: isNewPlan ? 'plan.created' : 'plan.updated',
        targetType: 'pricingPlan',
        targetId: sanitized.id,
        summary: `${isNewPlan ? 'Created' : 'Updated'} plan ${sanitized.name} (${formatInr(
          sanitized.monthlyPriceInr
        )}/mo)`,
      });
      onToast('success', `Saved plan ${sanitized.name}.`);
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
      await deletePlanAdmin(confirmDelete.id);
      await syncPlansOnServer(plans.filter((p) => p.id !== confirmDelete.id));
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'plan.deleted',
        targetType: 'pricingPlan',
        targetId: confirmDelete.id,
        summary: `Deleted pricing plan ${confirmDelete.name}`,
      });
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
      <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-slate-400">
          Changes save directly to Firestore <span className="font-mono text-slate-200">pricingPlans</span> and synchronize with backend enforcement & the public Pricing page.
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={seeding}
            onClick={() => void handleSeed()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
          >
            {seeding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            <span>Seed Default 5 INR Plans</span>
          </button>
          <button
            type="button"
            onClick={openCreatePlan}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create Custom Plan</span>
          </button>
        </div>
      </div>

      {plans.length === 0 ? (
        <AdminEmptyState
          title="No Plans Stored in Firestore"
          description="Click 'Seed Default 5 INR Plans' to initialize Free, Starter, Pro, Business, and Agency tiers in Firestore."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {plans.map((plan) => (
            <div
              key={plan.id}
              className={`bg-[#111827] border rounded-xl p-5 flex flex-col justify-between gap-4 ${
                plan.highlighted ? 'border-emerald-500/50' : 'border-slate-800/80'
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-bold text-slate-100">{plan.name}</h3>
                      <span
                        className={`text-[11px] font-mono ${
                          plan.active ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        {plan.status || (plan.active ? 'active' : 'disabled')}
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">{plan.id}</div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="text-lg font-bold text-slate-100">
                      {formatInr(plan.monthlyPriceInr)}
                      <span className="text-xs text-slate-400 font-normal">/mo</span>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Annual: {formatInr(plan.annualPriceInr)}/mo
                    </div>
                  </div>
                </div>

                <p className="text-xs text-slate-400">{plan.description || plan.audience}</p>

                <dl className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-slate-800/80">
                  <div>
                    <dt className="text-slate-500">Monthly Scans</dt>
                    <dd className="font-mono text-slate-200 tabular-nums">{plan.monthlyScanLimit}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Monitored Sites</dt>
                    <dd className="font-mono text-slate-200 tabular-nums">
                      {plan.monitoredWebsitesLimit}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">History Days</dt>
                    <dd className="font-mono text-slate-200 tabular-nums">
                      {plan.scanHistoryDays}d
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Tools Included</dt>
                    <dd className="font-mono text-slate-200 tabular-nums">
                      {plan.toolsIncluded.length} / 8
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-800/80 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setIsNewPlan(false);
                    setEditingPlan({ ...plan, status: plan.status || (plan.active ? 'active' : 'disabled') });
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Configure Plan</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(plan)}
                  aria-label={`Delete ${plan.name}`}
                  className="p-1.5 text-slate-500 hover:text-red-400"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {editingPlan && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setEditingPlan(null)}
        >
          <form
            onSubmit={handleSavePlan}
            className="max-w-2xl w-full max-h-[90vh] overflow-y-auto bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-4 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-base font-semibold text-slate-100">
                {isNewPlan ? 'Create Pricing Plan' : `Edit Plan · ${editingPlan.name}`}
              </h3>
              <button
                type="button"
                onClick={() => setEditingPlan(null)}
                className="text-slate-400 hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-slate-300 font-medium">Plan ID</label>
                <input
                  type="text"
                  disabled={!isNewPlan}
                  value={editingPlan.id}
                  onChange={(e) => setEditingPlan({ ...editingPlan, id: e.target.value })}
                  className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg font-mono text-slate-100 disabled:opacity-60"
                />
              </div>
              <div className="space-y-1">
                <label className="text-slate-300 font-medium">Plan Name</label>
                <input
                  type="text"
                  required
                  value={editingPlan.name}
                  onChange={(e) => setEditingPlan({ ...editingPlan, name: e.target.value })}
                  className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-slate-300 font-medium">Monthly Price (INR ₹)</label>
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
                  className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg font-mono text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-slate-300 font-medium">Annual Monthly Equivalent (INR ₹)</label>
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
                  className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg font-mono text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-slate-300 font-medium">Monthly Scan Limit</label>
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
                  className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg font-mono text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-slate-300 font-medium">Monitored Websites Limit</label>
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
                  className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg font-mono text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-slate-300 font-medium">History Retention (Days)</label>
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
                  className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg font-mono text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-slate-300 font-medium">Catalog Status</label>
                <select
                  value={editingPlan.status || 'active'}
                  onChange={(e) =>
                    setEditingPlan({
                      ...editingPlan,
                      status: e.target.value as 'active' | 'disabled' | 'archived',
                      active: e.target.value === 'active',
                    })
                  }
                  className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100"
                >
                  <option value="active">Active (Visible publicly)</option>
                  <option value="disabled">Disabled</option>
                  <option value="archived">Archived</option>
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-slate-300 font-medium">Audience / Description</label>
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
                className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100"
              />
            </div>

            <div className="space-y-2">
              <div className="text-slate-300 font-medium">Included Diagnostic Tools</div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3 rounded-lg bg-[#090E1A] border border-slate-800">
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
                        className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 text-emerald-500"
                      />
                      <span className="text-slate-300">{toolName}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-5">
              <label className="flex items-center gap-2 cursor-pointer text-slate-300">
                <input
                  type="checkbox"
                  checked={Boolean(editingPlan.highlighted)}
                  onChange={(e) => setEditingPlan({ ...editingPlan, highlighted: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-emerald-500"
                />
                <span>Highlight as Popular tier</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-slate-300">
                <input
                  type="checkbox"
                  checked={Boolean(editingPlan.apiAccessEnabled)}
                  onChange={(e) =>
                    setEditingPlan({ ...editingPlan, apiAccessEnabled: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-emerald-500"
                />
                <span>API Access Enabled</span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setEditingPlan(null)}
                className="px-4 py-2 rounded-lg bg-slate-800 text-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Save Plan</span>
              </button>
            </div>
          </form>
        </div>
      )}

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
      await recordRefundOnPaymentAdmin({
        txId: refundTx.id,
        originalAmountInr: refundTx.amountInr,
        refundAmountInr: amt,
        refundReason: refundReason.trim() || 'Super Admin issued refund',
      });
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
      });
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
      <div className="p-4 rounded-xl bg-[#0C1322] border border-slate-800/80 text-xs text-slate-300 flex flex-wrap items-center justify-between gap-2">
        <span>
          Razorpay transactions are written exclusively by verified webhook handlers (<span className="font-mono text-emerald-400">POST /api/webhooks/razorpay</span>). Fake transactions and manual success overrides are disabled by Firestore rules.
        </span>
      </div>

      <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Razorpay TX ID, customer email, or invoice..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-emerald-500"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as 'all' | PaymentTransactionRecord['status'])
          }
          className="px-3 py-2 text-xs bg-[#090E1A] border border-slate-800 rounded-lg text-slate-200"
        >
          <option value="all">All Payment Statuses</option>
          <option value="captured">Captured</option>
          <option value="failed">Failed</option>
          <option value="refunded">Refunded</option>
          <option value="partially_refunded">Partially Refunded</option>
          <option value="pending">Pending</option>
        </select>
      </div>

      {filteredPayments.length === 0 ? (
        <AdminEmptyState
          title="No Razorpay Payment Records Yet"
          description="Verified Razorpay payment captures, failures, and webhooks populate here automatically once live checkout webhooks arrive."
        />
      ) : (
        <div className="bg-[#111827] border border-slate-800/80 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800/80 bg-[#0C1322] text-slate-400">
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
              <tbody className="divide-y divide-slate-800/60">
                {filteredPayments.map((tx) => {
                  const refundable =
                    tx.status === 'captured' || tx.status === 'partially_refunded';
                  return (
                    <tr key={tx.id} className="hover:bg-slate-800/30">
                      <td className="py-3 px-4 font-mono">
                        <div className="text-slate-100">{tx.transactionId}</div>
                        <div className="text-[11px] text-slate-500">
                          {tx.invoiceNumber || tx.orderId || '—'}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-300">{tx.userEmail}</td>
                      <td className="py-3 px-4 text-slate-200">{tx.planName || tx.planId || '—'}</td>
                      <td className="py-3 px-4 font-mono text-slate-400">{tx.paymentMethod}</td>
                      <td className="py-3 px-4">
                        <span
                          className={`font-medium ${
                            tx.status === 'captured'
                              ? 'text-emerald-400'
                              : tx.status === 'failed'
                              ? 'text-red-400'
                              : tx.status === 'refunded' || tx.status === 'partially_refunded'
                              ? 'text-amber-400'
                              : 'text-slate-400'
                          }`}
                        >
                          {tx.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-100">
                        <div>{formatInr(tx.amountInr)}</div>
                        {tx.refundAmountInr ? (
                          <div className="text-[11px] text-amber-400">
                            -{formatInr(tx.refundAmountInr)} refunded
                          </div>
                        ) : null}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-400 whitespace-nowrap">
                        {formatDateTime(timestampToMillis(tx.createdAt))}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setInvoiceTx(tx)}
                            className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center gap-1"
                          >
                            <FileText className="w-3 h-3" />
                            <span>Invoice</span>
                          </button>
                          {refundable && (
                            <button
                              type="button"
                              onClick={() => handleOpenRefund(tx)}
                              className="px-2.5 py-1 rounded-md bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 inline-flex items-center gap-1"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Refund</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Invoice Modal */}
      {invoiceTx && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setInvoiceTx(null)}
        >
          <div
            className="max-w-md w-full bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-4 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-semibold text-slate-100">Payment Invoice Summary</h3>
                <div className="font-mono text-slate-400">{invoiceTx.transactionId}</div>
              </div>
              <button
                type="button"
                onClick={() => setInvoiceTx(null)}
                className="text-slate-400 hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <dl className="divide-y divide-slate-800/70">
              <div className="py-2 flex justify-between">
                <dt className="text-slate-400">Customer</dt>
                <dd className="font-mono text-slate-100">{invoiceTx.userEmail}</dd>
              </div>
              <div className="py-2 flex justify-between">
                <dt className="text-slate-400">Plan</dt>
                <dd className="text-slate-100">{invoiceTx.planName || invoiceTx.planId || '—'}</dd>
              </div>
              <div className="py-2 flex justify-between">
                <dt className="text-slate-400">Gateway / Method</dt>
                <dd className="font-mono text-slate-200">
                  {invoiceTx.gateway} · {invoiceTx.paymentMethod}
                </dd>
              </div>
              <div className="py-2 flex justify-between">
                <dt className="text-slate-400">Webhook Verified</dt>
                <dd className="font-mono text-emerald-400">
                  {invoiceTx.webhookVerified ? 'HMAC Verified' : 'Unverified'}
                </dd>
              </div>
              <div className="py-2 flex justify-between">
                <dt className="text-slate-400">Amount Charged</dt>
                <dd className="font-mono text-slate-100 font-semibold">
                  {formatInr(invoiceTx.amountInr)}
                </dd>
              </div>
              {invoiceTx.failureReason && (
                <div className="py-2 flex justify-between gap-4">
                  <dt className="text-slate-400">Failure Reason</dt>
                  <dd className="text-red-400 text-right">{invoiceTx.failureReason}</dd>
                </div>
              )}
              {invoiceTx.refundReason && (
                <div className="py-2 flex justify-between gap-4">
                  <dt className="text-slate-400">Refund Note</dt>
                  <dd className="text-amber-300 text-right">{invoiceTx.refundReason}</dd>
                </div>
              )}
            </dl>
          </div>
        </div>
      )}

      {/* Record Refund Modal */}
      {refundTx && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setRefundTx(null)}
        >
          <form
            onSubmit={handleSubmitRefund}
            className="max-w-md w-full bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-4 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-base font-semibold text-slate-100">Record Refund on Transaction</h3>
              <button
                type="button"
                onClick={() => setRefundTx(null)}
                className="text-slate-400 hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-400 leading-relaxed">
              Recording a refund updates transaction <span className="font-mono text-slate-200">{refundTx.transactionId}</span> (originally {formatInr(refundTx.amountInr)}) in Firestore and logs an immutable audit event.
            </p>
            <div className="space-y-1">
              <label className="block text-slate-300 font-medium">Refund Amount (INR)</label>
              <input
                type="number"
                min={1}
                max={refundTx.amountInr}
                required
                value={refundAmount}
                onChange={(e) => setRefundAmount(e.target.value)}
                className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg font-mono text-slate-100"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-slate-300 font-medium">Refund Reason</label>
              <textarea
                rows={2}
                required
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                placeholder="Customer cancellation, duplicate charge, service credit..."
                className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setRefundTx(null)}
                className="px-4 py-2 rounded-lg bg-slate-800 text-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingRefund}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold"
              >
                {submittingRefund && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Record Refund</span>
              </button>
            </div>
          </form>
        </div>
      )}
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

    // Revenue by plan (Actual collected)
    const revByPlanMap: Record<string, number> = {};
    for (const p of settled) {
      const key = p.planName || p.planId || 'Unassigned';
      const net = Math.max(0, (p.amountInr || 0) - (p.refundAmountInr || 0));
      revByPlanMap[key] = (revByPlanMap[key] || 0) + net;
    }
    const revByPlan = Object.entries(revByPlanMap)
      .map(([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value);

    // Monthly collected revenue (last 6 calendar months)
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
        <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-5">
          <div className="text-xs text-slate-400">Actual Collected Net Revenue</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
            {formatInr(analytics.netCollected)}
          </div>
          <div className="mt-1.5 text-xs text-slate-400 font-mono tabular-nums">
            Gross {formatInr(analytics.grossCollected)} · Refunds {formatInr(analytics.totalRefunded)}
          </div>
        </div>

        <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-5">
          <div className="text-xs text-slate-400">Projected MRR (Active Paid Plans)</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-blue-400 tabular-nums">
            {formatInr(analytics.projectedMrr)}
          </div>
          <div className="mt-1.5 text-xs text-slate-400 tabular-nums">
            {analytics.activePaidCount} active paid subscriptions
          </div>
        </div>

        <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-5">
          <div className="text-xs text-slate-400">Projected ARR</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
            {formatInr(analytics.projectedArr)}
          </div>
          <div className="mt-1.5 text-xs text-slate-400">Projected 12-month run-rate</div>
        </div>

        <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-5">
          <div className="text-xs text-slate-400">Failed Razorpay Attempts</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-red-400 tabular-nums">
            {analytics.failedCount}
          </div>
          <div className="mt-1.5 text-xs text-slate-400 font-mono tabular-nums">
            {formatInr(analytics.failedTotal)} uncollected
          </div>
        </div>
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
