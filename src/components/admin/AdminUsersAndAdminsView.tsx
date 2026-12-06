import React, { useMemo, useState } from 'react';
import {
  Ban,
  Eye,
  KeyRound,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  type EnrichedAdminSubscription,
  appendAuditLogApi,
  assignSubscriptionAdmin,
  resetTargetAdminTotp,
  syncAdminDirectoryOnServer,
  syncAdminInviteOnServer,
  syncUserSuspensionOnServer,
  updateCustomerProfileAdminApi,
} from '../../lib/adminApiClient.ts';
import {
  appendAuditLog,
  createAdminInvite,
  deleteAdminUserRecord,
  deleteCustomerProfileRecord,
  revokeAdminInvite,
  updateAdminUserRecord,
  updateCustomerAdminFields,
  upsertUserSubscriptionAdmin,
} from '../../lib/adminStore.ts';
import { timestampToMillis } from '../../lib/firestoreStore.ts';
import {
  DEFAULT_PRICING_PLANS,
  formatSubscriptionSourceLabel,
  formatSubscriptionStatusLabel,
} from '../../shared/subscriptionPlans.ts';
import {
  ALL_CMS_PERMISSIONS,
  STANDARD_ADMIN_DEFAULT_CMS_PERMISSIONS,
} from '../../shared/cmsDefaults.ts';
import type {
  AccountStatus,
  AdminInviteRecord,
  AdminRole,
  AdminSessionInfo,
  AdminUserRecord,
  ApiUsageSummary,
  CmsPermissionKey,
  CustomerProfileRecord,
  PricingPlan,
  ReportRecord,
  ScanRecord,
  SubscriptionAssignmentHistoryEntry,
  SubscriptionStatus,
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
import { ADMIN_ROLE_LABELS } from './adminNavConfig.ts';
import { AdminEmptyState, ConfirmationModal, formatDateTime, formatInr } from './adminUi.tsx';

// --- User Management View ---
interface AdminUsersViewProps {
  session: AdminSessionInfo;
  users: CustomerProfileRecord[];
  admins: AdminUserRecord[];
  scans: ScanRecord[];
  reports: ReportRecord[];
  subscriptions: UserSubscriptionRecord[];
  enrichedSubscriptions?: EnrichedAdminSubscription[];
  plans?: PricingPlan[];
  apiUsageSummaries: ApiUsageSummary[];
  onRefresh: () => Promise<void>;
  onToast: (tone: 'success' | 'error', msg: string) => void;
}

function addDaysIsoDate(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

export function AdminUsersView({
  session,
  users,
  admins,
  scans,
  reports,
  subscriptions,
  enrichedSubscriptions = [],
  plans = DEFAULT_PRICING_PLANS,
  apiUsageSummaries,
  onRefresh,
  onToast,
}: AdminUsersViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | AccountStatus>('all');
  const [planFilter, setPlanFilter] = useState('all');

  const [selectedUser, setSelectedUser] = useState<CustomerProfileRecord | null>(null);
  const [notesDraft, setNotesDraft] = useState('');
  const [assignedAdminDraft, setAssignedAdminDraft] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);

  // Embedded subscription assignment state for Inspect Customer modal
  const [showSubAssign, setShowSubAssign] = useState(false);
  const [subActionType, setSubActionType] =
    useState<SubscriptionAssignmentHistoryEntry['actionType']>('assign');
  const [subPlanId, setSubPlanId] = useState('plan_pro');
  const [subBillingCycle, setSubBillingCycle] = useState<'manual' | 'monthly' | 'annual'>('manual');
  const [subStatus, setSubStatus] = useState<SubscriptionStatus>('active');
  const [subStartDate, setSubStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [subExpiryDate, setSubExpiryDate] = useState(() => addDaysIsoDate(30));
  const [subExtendDays, setSubExtendDays] = useState(30);
  const [subAutoRenew, setSubAutoRenew] = useState(false);
  const [subReason, setSubReason] = useState('');
  const [subNotes, setSubNotes] = useState('');
  const [savingSub, setSavingSub] = useState(false);

  const [pendingStatusAction, setPendingStatusAction] = useState<{
    user: CustomerProfileRecord;
    targetStatus: AccountStatus;
  } | null>(null);
  const [confirmDeleteUser, setConfirmDeleteUser] = useState<CustomerProfileRecord | null>(null);
  const [deleteTyped, setDeleteTyped] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  const isSuper = session.role === 'super_admin';
  const canMutateUsers = session.role === 'super_admin' || session.role === 'admin';
  const effectivePlans = plans.length > 0 ? plans : DEFAULT_PRICING_PLANS;

  const currentAdminRec = useMemo(
    () => admins.find((a) => a.uid === session.uid),
    [admins, session.uid]
  );

  const subByUid = useMemo(() => {
    const map = new Map<string, UserSubscriptionRecord>();
    for (const s of subscriptions) {
      if (!map.has(s.userId)) map.set(s.userId, s);
    }
    return map;
  }, [subscriptions]);

  const enrichedByUid = useMemo(() => {
    const map = new Map<string, EnrichedAdminSubscription>();
    for (const es of enrichedSubscriptions) {
      map.set(es.userId, es);
    }
    return map;
  }, [enrichedSubscriptions]);

  const usageByUid = useMemo(() => {
    const map = new Map<string, ApiUsageSummary>();
    for (const u of apiUsageSummaries) map.set(u.userId, u);
    return map;
  }, [apiUsageSummaries]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (q) {
        const hit =
          u.email.toLowerCase().includes(q) ||
          u.displayName.toLowerCase().includes(q) ||
          u.uid.toLowerCase().includes(q);
        if (!hit) return false;
      }
      const effStatus = u.status || 'active';
      if (statusFilter !== 'all' && effStatus !== statusFilter) return false;
      if (planFilter !== 'all') {
        const plan = subByUid.get(u.uid)?.planName || u.planId || 'Free';
        if (plan.toLowerCase() !== planFilter.toLowerCase()) return false;
      }
      return true;
    });
  }, [users, search, statusFilter, planFilter, subByUid]);

  const distinctPlans = useMemo(() => {
    const set = new Set<string>(['Free']);
    for (const s of subscriptions) if (s.planName) set.add(s.planName);
    return Array.from(set);
  }, [subscriptions]);

  const canManageSpecificUser = (targetUid: string): boolean => {
    if (isSuper) return true;
    if (session.role !== 'admin') return false;
    return Boolean(currentAdminRec?.assignedUserIds?.includes(targetUid));
  };

  const openInspect = (u: CustomerProfileRecord) => {
    setSelectedUser(u);
    setNotesDraft(u.internalNotes || '');
    setAssignedAdminDraft(u.assignedAdminId || '');
    const existingSub = enrichedByUid.get(u.uid) || subByUid.get(u.uid);
    setShowSubAssign(false);
    setSubActionType('assign');
    setSubPlanId(existingSub?.planId || 'plan_pro');
    setSubBillingCycle(existingSub?.billingCycle || 'manual');
    setSubStatus(existingSub?.status === 'free' ? 'active' : existingSub?.status || 'active');
    setSubStartDate(existingSub?.startDate || new Date().toISOString().slice(0, 10));
    setSubExpiryDate(existingSub?.expiryDate || existingSub?.renewalDate || addDaysIsoDate(30));
    setSubExtendDays(30);
    setSubAutoRenew(Boolean(existingSub?.autoRenew));
    setSubReason('');
    setSubNotes(existingSub?.adminNotes || existingSub?.notes || '');
  };

  const handleAssignSubscriptionFromInspect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser || !canManageSpecificUser(selectedUser.uid)) return;
    if (!subReason.trim()) {
      onToast('error', 'Provide an administrative reason for this subscription action.');
      return;
    }
    setSavingSub(true);
    try {
      const res = await assignSubscriptionAdmin({
        userId: selectedUser.uid,
        userEmail: selectedUser.email,
        actionType: subActionType,
        planId: subPlanId,
        billingCycle: subBillingCycle,
        startDate: subStartDate,
        expiryDate: subExpiryDate,
        extendDays: subActionType === 'extend' ? subExtendDays : undefined,
        status: subStatus,
        autoRenew: subAutoRenew,
        reason: subReason.trim(),
        adminNotes: subNotes.trim() || undefined,
      });

      const updatedSub = res.subscription;
      await upsertUserSubscriptionAdmin({
        existingId: updatedSub.id,
        userId: selectedUser.uid,
        userEmail: selectedUser.email,
        planId: updatedSub.planId,
        planName: updatedSub.planName,
        billingCycle: updatedSub.billingCycle,
        status: updatedSub.status,
        startDate: updatedSub.startDate,
        renewalDate: updatedSub.expiryDate || updatedSub.renewalDate,
        autoRenew: updatedSub.autoRenew,
        notes: subReason.trim(),
        updatedByEmail: session.email,
      }).catch(() => {});

      await updateCustomerAdminFields(selectedUser.uid, {
        planId: updatedSub.planId,
      }).catch(() => {});

      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: `subscription.${subActionType}`,
        targetType: 'subscription',
        targetId: updatedSub.id,
        summary: `${subActionType}: ${updatedSub.planName} (${updatedSub.status}) for ${selectedUser.email} — ${subReason.trim()}`,
      }).catch(() => {});

      onToast(
        'success',
        `Updated subscription for ${selectedUser.email}: ${updatedSub.planName} (${formatSubscriptionStatusLabel(updatedSub.status)}).`
      );
      setShowSubAssign(false);
      setSubReason('');
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to assign subscription.');
    } finally {
      setSavingSub(false);
    }
  };

  const handleSaveNotesAndAssignment = async () => {
    if (!selectedUser || !canMutateUsers) return;
    setSavingNotes(true);
    try {
      await updateCustomerProfileAdminApi(selectedUser.uid, {
        internalNotes: notesDraft.trim(),
        ...(isSuper ? { assignedAdminId: assignedAdminDraft } : {}),
      });
      await updateCustomerAdminFields(selectedUser.uid, {
        internalNotes: notesDraft.trim(),
        ...(isSuper && assignedAdminDraft ? { assignedAdminId: assignedAdminDraft } : {}),
      }).catch(() => {});
      await appendAuditLogApi({
        action: 'user.notes_updated',
        targetType: 'user',
        targetId: selectedUser.uid,
        summary: `Updated internal notes/assignment for ${selectedUser.email}`,
      }).catch(() => {});
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'user.notes_updated',
        targetType: 'user',
        targetId: selectedUser.uid,
        summary: `Updated internal notes/assignment for ${selectedUser.email}`,
      }).catch(() => {});
      onToast('success', `Saved profile notes for ${selectedUser.email}.`);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to update user notes.');
    } finally {
      setSavingNotes(false);
    }
  };

  const handleConfirmStatusUpdate = async () => {
    if (!pendingStatusAction) return;
    const { user: targetUser, targetStatus } = pendingStatusAction;
    setActionBusy(true);
    try {
      await syncUserSuspensionOnServer(targetUser.uid, targetStatus);
      await updateCustomerAdminFields(targetUser.uid, {
        status: targetStatus,
      }).catch(() => {});
      const auditPayload = {
        action:
          targetStatus === 'active'
            ? 'user.reactivated'
            : targetStatus === 'disabled'
            ? 'user.disabled'
            : 'user.suspended',
        targetType: 'user',
        targetId: targetUser.uid,
        summary: `Set account status of ${targetUser.email} to ${targetStatus}`,
      };
      await appendAuditLogApi(auditPayload).catch(() => {});
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        ...auditPayload,
      }).catch(() => {});
      onToast('success', `${targetUser.email} is now ${targetStatus}.`);
      setPendingStatusAction(null);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to update account status.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteUser) return;
    setActionBusy(true);
    try {
      await syncUserSuspensionOnServer(confirmDeleteUser.uid, 'disabled').catch(() => {});
      await deleteCustomerProfileRecord(confirmDeleteUser.uid).catch(() => {});
      await appendAuditLogApi({
        action: 'user.deleted',
        targetType: 'user',
        targetId: confirmDeleteUser.uid,
        summary: `Deleted/disabled customer profile ${confirmDeleteUser.email}`,
      }).catch(() => {});
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'user.deleted',
        targetType: 'user',
        targetId: confirmDeleteUser.uid,
        summary: `Deleted customer profile ${confirmDeleteUser.email}`,
      }).catch(() => {});
      onToast('success', `Removed user profile ${confirmDeleteUser.email}.`);
      setConfirmDeleteUser(null);
      setDeleteTyped('');
      if (selectedUser?.uid === confirmDeleteUser.uid) setSelectedUser(null);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to delete user profile.');
    } finally {
      setActionBusy(false);
    }
  };

  const selectedScans = useMemo(
    () => (selectedUser ? scans.filter((s) => s.userId === selectedUser.uid) : []),
    [selectedUser, scans]
  );
  const selectedReports = useMemo(
    () => (selectedUser ? reports.filter((r) => r.userId === selectedUser.uid) : []),
    [selectedUser, reports]
  );

  return (
    <div className="space-y-6">
      <MpCard className="p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#8791A3] dark:text-[#75819A] absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by email, display name, or UID..."
            className={`${MP_INPUT_CLASS} pl-9 py-2 text-xs`}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | AccountStatus)}
            className={`${MP_SELECT_CLASS} text-xs`}
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
            <option value="disabled">Disabled</option>
          </select>

          <select
            value={planFilter}
            onChange={(e) => setPlanFilter(e.target.value)}
            className={`${MP_SELECT_CLASS} text-xs`}
          >
            <option value="all">All Plans</option>
            {distinctPlans.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>
      </MpCard>

      {filteredUsers.length === 0 ? (
        <AdminEmptyState
          title="No Matching Customer Profiles"
          description="Customer accounts appear automatically in Firestore as operators authenticate into MeshPilot."
        />
      ) : (
        <MpCard className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E4E8F0] dark:border-[#293650] text-[#596579] dark:text-[#A7B1C5] bg-[#F0F2FA] dark:bg-[#1B2740]">
                  <th className="py-3 px-4 font-semibold">User</th>
                  <th className="py-3 px-4 font-semibold">Plan</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Scans</th>
                  <th className="py-3 px-4 font-semibold text-right">Credits Used</th>
                  <th className="py-3 px-4 font-semibold text-right">Joined</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E8F0] dark:divide-[#293650]">
                {filteredUsers.map((u) => {
                  const enriched = enrichedByUid.get(u.uid);
                  const sub = enriched || subByUid.get(u.uid);
                  const usage = usageByUid.get(u.uid);
                  const effStatus: AccountStatus = u.status || 'active';
                  const manageable = canManageSpecificUser(u.uid);
                  return (
                    <tr key={u.uid} className="hover:bg-[#F0F2FA]/70 dark:hover:bg-[#1B2740]/70 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#172033] dark:text-[#F8FAFC]">{u.displayName}</div>
                        <div className="font-mono text-[11px] text-[#596579] dark:text-[#A7B1C5]">{u.email}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono font-medium text-[#172033] dark:text-[#F8FAFC]">
                            {sub?.planName || u.planId || 'Free'}
                          </span>
                          {enriched?.badge && <PremiumBadge badge={enriched.badge} size="sm" />}
                        </div>
                        {sub && (
                          <div className="text-[11px] text-[#8791A3] dark:text-[#75819A] mt-0.5">
                            {formatSubscriptionStatusLabel(sub.status)} ·{' '}
                            {formatSubscriptionSourceLabel(sub.source || 'free_default')}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <MpBadge
                          tone={
                            effStatus === 'disabled'
                              ? 'dark'
                              : effStatus === 'suspended'
                              ? 'outline'
                              : 'black'
                          }
                        >
                          {effStatus === 'suspended'
                            ? 'Suspended'
                            : effStatus === 'disabled'
                            ? 'Disabled'
                            : 'Active'}
                        </MpBadge>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#172033] dark:text-[#F8FAFC]">
                        {usage?.totalScans ?? scans.filter((s) => s.userId === u.uid).length}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#596579] dark:text-[#A7B1C5]">
                        {usage?.totalCreditsUsed ?? 0}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#596579] dark:text-[#A7B1C5] whitespace-nowrap">
                        {formatDateTime(timestampToMillis(u.createdAt))}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <MpButton variant="secondary" size="xs" onClick={() => openInspect(u)}>
                            <Eye className="w-3.5 h-3.5" />
                            <span>Inspect</span>
                          </MpButton>
                          {manageable && effStatus === 'active' && (
                            <>
                              <MpButton
                                variant="outline"
                                size="xs"
                                onClick={() =>
                                  setPendingStatusAction({ user: u, targetStatus: 'suspended' })
                                }
                              >
                                <Ban className="w-3.5 h-3.5" />
                                <span>Suspend</span>
                              </MpButton>
                              <MpButton
                                variant="outline"
                                size="xs"
                                onClick={() =>
                                  setPendingStatusAction({ user: u, targetStatus: 'disabled' })
                                }
                              >
                                <Ban className="w-3.5 h-3.5" />
                                <span>Disable</span>
                              </MpButton>
                            </>
                          )}
                          {manageable && effStatus !== 'active' && (
                            <MpButton
                              variant="primary"
                              size="xs"
                              onClick={() =>
                                setPendingStatusAction({ user: u, targetStatus: 'active' })
                              }
                            >
                              <UserCheck className="w-3.5 h-3.5" />
                              <span>Reactivate</span>
                            </MpButton>
                          )}
                          {isSuper && u.uid !== session.uid && (
                            <button
                              type="button"
                              onClick={() => {
                                setDeleteTyped('');
                                setConfirmDeleteUser(u);
                              }}
                              aria-label={`Delete ${u.email}`}
                              className="p-1.5 rounded-md text-[#8791A3] dark:text-[#75819A] hover:text-[#172033] dark:hover:text-[#F8FAFC] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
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
        </MpCard>
      )}

      {/* User Inspection Modal */}
      {selectedUser && (() => {
        const selectedEnriched = enrichedByUid.get(selectedUser.uid);
        const selectedSub = selectedEnriched || subByUid.get(selectedUser.uid);
        const canManageSelected = canManageSpecificUser(selectedUser.uid);
        return (
          <MpModal open={Boolean(selectedUser)} onClose={() => setSelectedUser(null)} maxWidthClass="max-w-3xl">
            <div className="p-6 space-y-5 text-[#172033] dark:text-[#F8FAFC]">
              <div className="flex items-start justify-between gap-4 pb-3 border-b border-[#E4E8F0] dark:border-[#293650]">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-semibold text-[#172033] dark:text-[#F8FAFC]">{selectedUser.displayName}</h3>
                    {selectedEnriched?.badge && <PremiumBadge badge={selectedEnriched.badge} size="md" />}
                  </div>
                  <div className="font-mono text-xs text-[#596579] dark:text-[#A7B1C5]">
                    {selectedUser.email} · {selectedUser.uid}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedUser(null)}
                  className="p-1.5 rounded-lg text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-[#F0F2FA] dark:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650]">
                  <div className="text-[#596579] dark:text-[#A7B1C5]">Account Status</div>
                  <div className="mt-1 font-semibold text-[#172033] dark:text-[#F8FAFC]">
                    {selectedUser.status === 'disabled'
                      ? 'Disabled'
                      : selectedUser.status === 'suspended'
                      ? 'Suspended'
                      : 'Active'}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-[#F0F2FA] dark:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650]">
                  <div className="text-[#596579] dark:text-[#A7B1C5]">Total Scans</div>
                  <div className="mt-1 font-mono font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">{selectedScans.length}</div>
                </div>
                <div className="p-3 rounded-lg bg-[#F0F2FA] dark:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650]">
                  <div className="text-[#596579] dark:text-[#A7B1C5]">Saved Reports</div>
                  <div className="mt-1 font-mono font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">{selectedReports.length}</div>
                </div>
                <div className="p-3 rounded-lg bg-[#F0F2FA] dark:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650]">
                  <div className="text-[#596579] dark:text-[#A7B1C5]">Credits Used</div>
                  <div className="mt-1 font-mono font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
                    {usageByUid.get(selectedUser.uid)?.totalCreditsUsed ?? 0}
                  </div>
                </div>
              </div>

              {/* Subscription Entitlement & Admin Assignment Panel */}
              <div className="p-4 rounded-xl bg-[#F0F2FA] dark:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650] space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-[#172033] dark:text-[#F8FAFC]">Subscription & Entitlement Control</div>
                    <div className="text-[#596579] dark:text-[#A7B1C5] mt-0.5">
                      {selectedSub ? (
                        <>
                          Plan: <span className="text-[#172033] dark:text-[#F8FAFC] font-semibold">{selectedSub.planName}</span>{' '}
                          · Status:{' '}
                          <span className="text-[#172033] dark:text-[#F8FAFC] font-medium">
                            {formatSubscriptionStatusLabel(selectedSub.status)}
                          </span>{' '}
                          · Source: {formatSubscriptionSourceLabel(selectedSub.source || 'free_default')}
                          {(selectedSub.expiryDate || selectedSub.renewalDate) && (
                            <> · Expires: <span className="font-mono">{selectedSub.expiryDate || selectedSub.renewalDate}</span></>
                          )}
                        </>
                      ) : (
                        'Free Default tier (no active paid subscription)'
                      )}
                    </div>
                    {selectedEnriched?.usage && (
                      <div className="text-[11px] font-mono text-[#596579] dark:text-[#A7B1C5] mt-1 tabular-nums">
                        Monthly Usage ({selectedEnriched.usage.periodKey}): {selectedEnriched.usage.totalScans} scans ·{' '}
                        {selectedEnriched.usage.reportsGenerated} reports
                      </div>
                    )}
                  </div>

                  {canManageSelected && (
                    <MpButton
                      variant="primary"
                      size="xs"
                      onClick={() => setShowSubAssign((p) => !p)}
                    >
                      {showSubAssign ? 'Hide Subscription Form' : 'Assign / Manage Plan'}
                    </MpButton>
                  )}
                </div>

                {selectedSub?.assignedByAdminEmail && (
                  <div className="text-[11px] text-[#596579] dark:text-[#A7B1C5] border-t border-[#E4E8F0] dark:border-[#293650] pt-2">
                    Last assigned by <span className="font-mono text-[#172033] dark:text-[#F8FAFC]">{selectedSub.assignedByAdminEmail}</span>
                    {selectedSub.assignmentReason ? ` — Reason: ${selectedSub.assignmentReason}` : ''}
                  </div>
                )}

                {showSubAssign && canManageSelected && (
                  <form
                    onSubmit={handleAssignSubscriptionFromInspect}
                    className="pt-3 border-t border-[#E4E8F0] dark:border-[#293650] space-y-3"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="space-y-1">
                        <label className="block text-[#172033] dark:text-[#F8FAFC] font-medium">Action</label>
                        <select
                          value={subActionType}
                          onChange={(e) => {
                            const act = e.target.value as SubscriptionAssignmentHistoryEntry['actionType'];
                            setSubActionType(act);
                            if (act === 'suspend') setSubStatus('suspended');
                            else if (act === 'cancel') setSubStatus('cancelled');
                            else if (act === 'reactivate' || act === 'assign' || act === 'upgrade') setSubStatus('active');
                            else if (act === 'downgrade' && subPlanId === 'plan_free') setSubStatus('free');
                          }}
                          className={`${MP_SELECT_CLASS} w-full text-xs`}
                        >
                          <option value="assign">Assign Plan</option>
                          <option value="upgrade">Upgrade</option>
                          <option value="downgrade">Downgrade</option>
                          <option value="extend">Extend Expiry</option>
                          <option value="custom_dates">Custom Start / Expiry</option>
                          <option value="suspend">Suspend Access</option>
                          <option value="reactivate">Reactivate Access</option>
                          <option value="cancel">Cancel Subscription</option>
                        </select>
                      </div>

                      <div className="space-y-1">
                        <label className="block text-[#172033] dark:text-[#F8FAFC] font-medium">Plan</label>
                        <select
                          value={subPlanId}
                          onChange={(e) => {
                            const nextId = e.target.value;
                            setSubPlanId(nextId);
                            const pl = effectivePlans.find((p) => p.id === nextId);
                            if (nextId === 'plan_free') {
                              setSubStatus('free');
                            } else {
                              setSubStatus('active');
                              if (pl?.planDurationDays) {
                                setSubExpiryDate(addDaysIsoDate(pl.planDurationDays));
                              }
                            }
                          }}
                          className={`${MP_SELECT_CLASS} w-full text-xs`}
                        >
                          {effectivePlans.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({formatInr(p.monthlyPriceInr)}/mo)
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1">
                        <label className="block text-[#172033] dark:text-[#F8FAFC] font-medium">Status</label>
                        <select
                          value={subStatus}
                          onChange={(e) => setSubStatus(e.target.value as SubscriptionStatus)}
                          className={`${MP_SELECT_CLASS} w-full text-xs`}
                        >
                          <option value="active">{formatSubscriptionStatusLabel('active')}</option>
                          <option value="free">{formatSubscriptionStatusLabel('free')}</option>
                          <option value="pending_payment">{formatSubscriptionStatusLabel('pending_payment')}</option>
                          <option value="expired">{formatSubscriptionStatusLabel('expired')}</option>
                          <option value="cancelled">{formatSubscriptionStatusLabel('cancelled')}</option>
                          <option value="suspended">{formatSubscriptionStatusLabel('suspended')}</option>
                          <option value="payment_failed">{formatSubscriptionStatusLabel('payment_failed')}</option>
                        </select>
                      </div>

                      <div className="space-y-1">
                        <label className="block text-[#172033] dark:text-[#F8FAFC] font-medium">Billing Cycle</label>
                        <select
                          value={subBillingCycle}
                          onChange={(e) => {
                            const c = e.target.value as 'manual' | 'monthly' | 'annual';
                            setSubBillingCycle(c);
                            if (c === 'annual') setSubExpiryDate(addDaysIsoDate(365));
                            else if (c === 'monthly') setSubExpiryDate(addDaysIsoDate(30));
                          }}
                          className={`${MP_SELECT_CLASS} w-full text-xs`}
                        >
                          <option value="manual">Admin Grant (Manual)</option>
                          <option value="monthly">Monthly Cycle</option>
                          <option value="annual">Annual Cycle</option>
                        </select>
                      </div>

                      <div className="space-y-1">
                        <label className="block text-[#172033] dark:text-[#F8FAFC] font-medium">Start Date</label>
                        <input
                          type="date"
                          value={subStartDate}
                          onChange={(e) => setSubStartDate(e.target.value)}
                          className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
                        />
                      </div>

                      {subActionType === 'extend' ? (
                        <div className="space-y-1">
                          <label className="block text-[#172033] dark:text-[#F8FAFC] font-medium">Extend By (Days)</label>
                          <input
                            type="number"
                            min={1}
                            value={subExtendDays}
                            onChange={(e) => setSubExtendDays(Math.max(1, Number(e.target.value) || 30))}
                            className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
                          />
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <label className="block text-[#172033] dark:text-[#F8FAFC] font-medium">Expiry Date</label>
                          <input
                            type="date"
                            value={subExpiryDate}
                            onChange={(e) => setSubExpiryDate(e.target.value)}
                            className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
                          />
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="block text-[#172033] dark:text-[#F8FAFC] font-medium">
                          Reason *
                        </label>
                        <input
                          type="text"
                          required
                          value={subReason}
                          onChange={(e) => setSubReason(e.target.value)}
                          placeholder="e.g., Enterprise pilot grant, contract extension..."
                          className={`${MP_INPUT_CLASS} py-2 text-xs`}
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="block text-[#172033] dark:text-[#F8FAFC] font-medium">Internal Admin Notes</label>
                        <input
                          type="text"
                          value={subNotes}
                          onChange={(e) => setSubNotes(e.target.value)}
                          placeholder="Optional internal audit context..."
                          className={`${MP_INPUT_CLASS} py-2 text-xs`}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <label className="flex items-center gap-2 cursor-pointer text-[#596579] dark:text-[#A7B1C5]">
                        <input
                          type="checkbox"
                          checked={subAutoRenew}
                          onChange={(e) => setSubAutoRenew(e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-[#CBD5E1] dark:border-[#334155] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                        />
                        <span>Auto-renew flag enabled</span>
                      </label>
                      <MpButton type="submit" variant="primary" size="sm" loading={savingSub}>
                        Apply Subscription Change
                      </MpButton>
                    </div>
                  </form>
                )}
              </div>

              {canManageSelected && (
                <div className="space-y-3 p-4 rounded-xl bg-[#F0F2FA] dark:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650] text-xs">
                  <div className="font-semibold text-[#172033] dark:text-[#F8FAFC]">Internal Admin Notes & Assignment</div>
                  {isSuper && (
                    <div className="space-y-1">
                      <label className="text-[#596579] dark:text-[#A7B1C5] block">Assigned Admin (optional)</label>
                      <select
                        value={assignedAdminDraft}
                        onChange={(e) => setAssignedAdminDraft(e.target.value)}
                        className={`${MP_SELECT_CLASS} w-full text-xs`}
                      >
                        <option value="">Unassigned</option>
                        {admins.map((a) => (
                          <option key={a.uid} value={a.uid}>
                            {a.displayName} ({a.email} · {ADMIN_ROLE_LABELS[a.role]})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <textarea
                    rows={3}
                    value={notesDraft}
                    onChange={(e) => setNotesDraft(e.target.value)}
                    placeholder="Record internal operational notes (never visible to customer)..."
                    className={`${MP_INPUT_CLASS} text-xs`}
                  />
                  <div className="flex justify-end">
                    <MpButton
                      variant="primary"
                      size="sm"
                      loading={savingNotes}
                      onClick={() => void handleSaveNotesAndAssignment()}
                    >
                      Save Admin Notes
                    </MpButton>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#172033] dark:text-[#F8FAFC]">Recent Scans ({selectedScans.length})</div>
                {selectedScans.length === 0 ? (
                  <div className="text-xs text-[#8791A3] dark:text-[#75819A]">No scans executed by this user yet.</div>
                ) : (
                  <div className="divide-y divide-[#E4E8F0] dark:divide-[#293650] border border-[#E4E8F0] dark:border-[#293650] rounded-lg bg-[#F0F2FA] dark:bg-[#1B2740] text-xs">
                    {selectedScans.slice(0, 6).map((s) => (
                      <div key={s.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                        <span className="font-mono text-[#172033] dark:text-[#F8FAFC] truncate">{s.target}</span>
                        <span className="font-mono text-[#596579] dark:text-[#A7B1C5] shrink-0">
                          {s.tool} · {s.status} · {s.durationMs}ms
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </MpModal>
        );
      })()}

      <ConfirmationModal
        open={Boolean(pendingStatusAction)}
        title={
          pendingStatusAction?.targetStatus === 'active'
            ? 'Reactivate Customer Account'
            : pendingStatusAction?.targetStatus === 'disabled'
            ? 'Disable Customer Account'
            : 'Suspend Customer Account'
        }
        description={
          pendingStatusAction?.targetStatus === 'active'
            ? `Restore authentication, diagnostic scanning, and API access for ${pendingStatusAction?.user.email}?`
            : `Setting ${pendingStatusAction?.user.email} to ${pendingStatusAction?.targetStatus} immediately revokes active sessions and blocks sign-in and scan execution.`
        }
        confirmLabel={
          pendingStatusAction?.targetStatus === 'active'
            ? 'Reactivate'
            : pendingStatusAction?.targetStatus === 'disabled'
            ? 'Disable Account'
            : 'Suspend Account'
        }
        tone={
          pendingStatusAction?.targetStatus === 'active'
            ? 'primary'
            : pendingStatusAction?.targetStatus === 'disabled'
            ? 'danger'
            : 'warning'
        }
        busy={actionBusy}
        onConfirm={() => void handleConfirmStatusUpdate()}
        onCancel={() => setPendingStatusAction(null)}
      />

      <ConfirmationModal
        open={Boolean(confirmDeleteUser)}
        title="Delete Customer Profile Record"
        description={`Permanently delete the Firestore user profile document for ${confirmDeleteUser?.email}. This action is irreversible.`}
        confirmLabel="Delete User Profile"
        tone="danger"
        requireTypedText="DELETE"
        typedValue={deleteTyped}
        onTypedChange={setDeleteTyped}
        busy={actionBusy}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setConfirmDeleteUser(null)}
      />
    </div>
  );
}

// --- Administrators & RBAC Management View (Super Admin Only) ---
interface AdminAdministratorsViewProps {
  session: AdminSessionInfo;
  admins: AdminUserRecord[];
  invites: AdminInviteRecord[];
  users: CustomerProfileRecord[];
  onRefresh: () => Promise<void>;
  onToast: (tone: 'success' | 'error', msg: string) => void;
}

export function AdminAdministratorsView({
  session,
  admins,
  invites,
  users,
  onRefresh,
  onToast,
}: AdminAdministratorsViewProps) {
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<AdminRole>('admin');
  const [assignedUids, setAssignedUids] = useState<string[]>([]);
  const [inviteCmsPerms, setInviteCmsPerms] = useState<CmsPermissionKey[]>(
    STANDARD_ADMIN_DEFAULT_CMS_PERMISSIONS
  );
  const [inviting, setInviting] = useState(false);

  const [editingAdmin, setEditingAdmin] = useState<AdminUserRecord | null>(null);
  const [editRole, setEditRole] = useState<AdminRole>('admin');
  const [editAssignedUids, setEditAssignedUids] = useState<string[]>([]);
  const [editCmsPerms, setEditCmsPerms] = useState<CmsPermissionKey[]>(
    STANDARD_ADMIN_DEFAULT_CMS_PERMISSIONS
  );
  const [savingEdit, setSavingEdit] = useState(false);

  const [confirmRemove, setConfirmRemove] = useState<AdminUserRecord | null>(null);
  const [removing, setRemoving] = useState(false);

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = inviteEmail.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      onToast('error', 'Enter a valid administrator Google email address.');
      return;
    }
    setInviting(true);
    try {
      const displayName = inviteName.trim() || cleanEmail.split('@')[0];
      const scopeUids = inviteRole === 'admin' ? assignedUids : [];
      const cmsPerms = inviteRole === 'admin' ? inviteCmsPerms : undefined;
      const serverRes = await syncAdminInviteOnServer({
        action: 'upsert',
        email: cleanEmail,
        displayName,
        role: inviteRole,
        assignedUserIds: scopeUids,
        ...(cmsPerms ? { cmsPermissions: cmsPerms } : {}),
      });
      const invId = serverRes?.invite?.id || `inv_${Date.now()}`;
      await createAdminInvite({
        email: cleanEmail,
        displayName,
        role: inviteRole,
        assignedUserIds: scopeUids,
        ...(cmsPerms ? { cmsPermissions: cmsPerms } : {}),
        invitedByUid: session.uid,
        invitedByEmail: session.email,
      }).catch(() => null);
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'admin.invited',
        targetType: 'adminInvite',
        targetId: invId,
        summary: `Invited ${cleanEmail} as ${ADMIN_ROLE_LABELS[inviteRole]}`,
      }).catch(() => {});
      onToast('success', `Invitation issued for ${cleanEmail} (${ADMIN_ROLE_LABELS[inviteRole]}).`);
      setInviteEmail('');
      setInviteName('');
      setAssignedUids([]);
      setInviteCmsPerms(STANDARD_ADMIN_DEFAULT_CMS_PERMISSIONS);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to invite administrator.');
    } finally {
      setInviting(false);
    }
  };

  const handleRevokeInvite = async (inv: AdminInviteRecord) => {
    try {
      await syncAdminInviteOnServer({ action: 'revoke', id: inv.id, email: inv.email }).catch(() => {});
      await revokeAdminInvite(inv.id).catch(() => {});
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'admin.invite_revoked',
        targetType: 'adminInvite',
        targetId: inv.id,
        summary: `Revoked administrator invite for ${inv.email}`,
      }).catch(() => {});
      onToast('success', `Revoked invite for ${inv.email}.`);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to revoke invite.');
    }
  };

  const handleSaveAdminEdit = async () => {
    if (!editingAdmin) return;
    setSavingEdit(true);
    try {
      const nextAssigned = editRole === 'admin' ? editAssignedUids : [];
      const nextCmsPerms = editRole === 'admin' ? editCmsPerms : undefined;
      await syncAdminDirectoryOnServer({
        action: 'upsert',
        uid: editingAdmin.uid,
        email: editingAdmin.email,
        displayName: editingAdmin.displayName,
        role: editRole,
        status: editingAdmin.status,
        assignedUserIds: nextAssigned,
        ...(nextCmsPerms ? { cmsPermissions: nextCmsPerms } : {}),
      });
      await updateAdminUserRecord(editingAdmin.uid, {
        role: editRole,
        assignedUserIds: nextAssigned,
        ...(nextCmsPerms ? { cmsPermissions: nextCmsPerms } : {}),
      }).catch(() => {});
      await appendAuditLogApi({
        action: 'admin.role_updated',
        targetType: 'adminUser',
        targetId: editingAdmin.uid,
        summary: `Updated ${editingAdmin.email} role to ${ADMIN_ROLE_LABELS[editRole]}`,
      }).catch(() => {});
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'admin.role_updated',
        targetType: 'adminUser',
        targetId: editingAdmin.uid,
        summary: `Updated ${editingAdmin.email} role to ${ADMIN_ROLE_LABELS[editRole]}`,
      }).catch(() => {});
      onToast('success', `Updated permissions for ${editingAdmin.email}.`);
      setEditingAdmin(null);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to update administrator.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleAdminStatus = async (adm: AdminUserRecord) => {
    if (adm.uid === session.uid) {
      onToast('error', 'You cannot suspend your own active Super Admin session.');
      return;
    }
    const nextStatus = adm.status === 'active' ? 'suspended' : 'active';
    try {
      await syncAdminDirectoryOnServer({
        action: 'upsert',
        uid: adm.uid,
        email: adm.email,
        displayName: adm.displayName,
        role: adm.role,
        status: nextStatus,
        assignedUserIds: adm.assignedUserIds || [],
      });
      await updateAdminUserRecord(adm.uid, { status: nextStatus }).catch(() => {});
      const auditPayload = {
        action: nextStatus === 'suspended' ? 'admin.suspended' : 'admin.reactivated',
        targetType: 'adminUser',
        targetId: adm.uid,
        summary: `${nextStatus === 'suspended' ? 'Suspended' : 'Reactivated'} admin ${adm.email}`,
      };
      await appendAuditLogApi(auditPayload).catch(() => {});
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        ...auditPayload,
      }).catch(() => {});
      onToast('success', `Admin ${adm.email} marked ${nextStatus}.`);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to update admin status.');
    }
  };

  const handleReset2fa = async (adm: AdminUserRecord) => {
    try {
      await resetTargetAdminTotp(adm.uid);
      await updateAdminUserRecord(adm.uid, { twoFactorEnabled: false }).catch(() => {});
      const auditPayload = {
        action: 'admin.2fa_reset',
        targetType: 'adminUser',
        targetId: adm.uid,
        summary: `Reset TOTP 2FA enrollment for ${adm.email}`,
      };
      await appendAuditLogApi(auditPayload).catch(() => {});
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        ...auditPayload,
      }).catch(() => {});
      onToast('success', `Reset 2FA for ${adm.email}.`);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to reset 2FA.');
    }
  };

  const handleConfirmRemoveAdmin = async () => {
    if (!confirmRemove) return;
    setRemoving(true);
    try {
      await syncAdminDirectoryOnServer({ action: 'remove', uid: confirmRemove.uid });
      await deleteAdminUserRecord(confirmRemove.uid).catch(() => {});
      const auditPayload = {
        action: 'admin.removed',
        targetType: 'adminUser',
        targetId: confirmRemove.uid,
        summary: `Removed administrator ${confirmRemove.email}`,
      };
      await appendAuditLogApi(auditPayload).catch(() => {});
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        ...auditPayload,
      }).catch(() => {});
      onToast('success', `Removed administrator ${confirmRemove.email}.`);
      setConfirmRemove(null);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to remove administrator.');
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Invite New Administrator */}
      <MpCard className="p-5 space-y-4">
        <div className="flex items-center gap-2">
          <UserPlus className="w-4 h-4 text-[#172033] dark:text-[#F8FAFC]" />
          <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
            Invite / Authorize New Administrator
          </h3>
        </div>
        <p className="text-xs text-[#596579] dark:text-[#A7B1C5]">
          Public registration for admin accounts is disabled. Only Google accounts verified against an
          active Super Admin invitation can claim administrative privileges in `/admin/login`.
        </p>

        <form onSubmit={handleCreateInvite} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="colleague@company.com"
              className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
            />
            <input
              type="text"
              value={inviteName}
              onChange={(e) => setInviteName(e.target.value)}
              placeholder="Display Name"
              className={`${MP_INPUT_CLASS} py-2 text-xs`}
            />
            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as AdminRole)}
              className={`${MP_SELECT_CLASS} text-xs`}
            >
              <option value="admin">Admin (Assigned Users, Scans, Tickets)</option>
              <option value="support_admin">Support Admin (Profiles & Tickets Only)</option>
              <option value="super_admin">Super Admin (Full Platform Access)</option>
            </select>
          </div>

          {inviteRole === 'admin' && (
            <div className="space-y-4">
              {users.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[#596579] dark:text-[#A7B1C5]">Assign Customer Scope (optional):</div>
                  <div className="max-h-32 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 p-3 rounded-lg bg-[#F0F2FA] dark:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650]">
                    {users.map((u) => {
                      const checked = assignedUids.includes(u.uid);
                      return (
                        <label key={u.uid} className="flex items-center gap-2 cursor-pointer truncate">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              setAssignedUids((prev) =>
                                e.target.checked ? [...prev, u.uid] : prev.filter((id) => id !== u.uid)
                              );
                            }}
                            className="h-3.5 w-3.5 rounded border-[#CBD5E1] dark:border-[#334155] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                          />
                          <span className="truncate font-mono text-[11px] text-[#172033] dark:text-[#F8FAFC]">{u.email}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <div className="text-[#596579] dark:text-[#A7B1C5]">CMS Content & Submissions Permissions:</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 p-3 rounded-lg bg-[#F0F2FA] dark:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650]">
                  {ALL_CMS_PERMISSIONS.map((perm) => {
                    const checked = inviteCmsPerms.includes(perm.key);
                    return (
                      <label key={perm.key} className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            setInviteCmsPerms((prev) =>
                              e.target.checked
                                ? [...prev, perm.key]
                                : prev.filter((k) => k !== perm.key)
                            );
                          }}
                          className="h-3.5 w-3.5 rounded border-[#CBD5E1] dark:border-[#334155] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                        />
                        <span className="text-[11px] text-[#172033] dark:text-[#F8FAFC]">{perm.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <MpButton type="submit" variant="primary" size="sm" loading={inviting}>
              {!inviting && <Plus className="w-3.5 h-3.5" />}
              <span>Issue Admin Invitation</span>
            </MpButton>
          </div>
        </form>
      </MpCard>

      {/* Active Administrators Table */}
      <MpCard className="overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E4E8F0] dark:border-[#293650] flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
            Active Administrators ({admins.length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#E4E8F0] dark:border-[#293650] bg-[#F0F2FA] dark:bg-[#1B2740] text-[#596579] dark:text-[#A7B1C5]">
                <th className="py-3 px-4 font-semibold">Administrator</th>
                <th className="py-3 px-4 font-semibold">Role</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold">2FA</th>
                <th className="py-3 px-4 font-semibold">Assigned Users</th>
                <th className="py-3 px-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E8F0] dark:divide-[#293650]">
              {admins.map((adm) => {
                const isSelf = adm.uid === session.uid;
                return (
                  <tr key={adm.uid} className="hover:bg-[#F0F2FA]/70 dark:hover:bg-[#1B2740]/70 transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-medium text-[#172033] dark:text-[#F8FAFC]">
                        {adm.displayName} {isSelf ? '(You)' : ''}
                      </div>
                      <div className="font-mono text-[11px] text-[#596579] dark:text-[#A7B1C5]">{adm.email}</div>
                    </td>
                    <td className="py-3 px-4">
                      <MpBadge tone={adm.role === 'super_admin' ? 'black' : 'soft'}>
                        {ADMIN_ROLE_LABELS[adm.role]}
                      </MpBadge>
                    </td>
                    <td className="py-3 px-4">
                      <MpBadge tone={adm.status === 'active' ? 'black' : 'outline'}>
                        {adm.status}
                      </MpBadge>
                    </td>
                    <td className="py-3 px-4 font-mono text-[#596579] dark:text-[#A7B1C5]">
                      {adm.twoFactorEnabled ? 'Enabled' : 'Off'}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-[#596579] dark:text-[#A7B1C5]">
                      {adm.role === 'super_admin'
                        ? 'All Users'
                        : `${adm.assignedUserIds?.length ?? 0} assigned`}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {!isSelf && (
                          <MpButton
                            variant="secondary"
                            size="xs"
                            onClick={() => {
                              setEditingAdmin(adm);
                              setEditRole(adm.role);
                              setEditAssignedUids(adm.assignedUserIds || []);
                              setEditCmsPerms(
                                adm.cmsPermissions && adm.cmsPermissions.length > 0
                                  ? adm.cmsPermissions
                                  : STANDARD_ADMIN_DEFAULT_CMS_PERMISSIONS
                              );
                            }}
                          >
                            Edit Role
                          </MpButton>
                        )}
                        <MpButton
                          variant="outline"
                          size="xs"
                          onClick={() => void handleReset2fa(adm)}
                        >
                          <KeyRound className="w-3 h-3" />
                          <span>Reset 2FA</span>
                        </MpButton>
                        {!isSelf && (
                          <>
                            <MpButton
                              variant="outline"
                              size="xs"
                              onClick={() => void handleToggleAdminStatus(adm)}
                            >
                              {adm.status === 'active' ? 'Suspend' : 'Enable'}
                            </MpButton>
                            <button
                              type="button"
                              onClick={() => setConfirmRemove(adm)}
                              className="p-1.5 text-[#8791A3] dark:text-[#75819A] hover:text-[#172033] dark:hover:text-[#F8FAFC] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] rounded-md transition-colors cursor-pointer"
                              aria-label={`Remove ${adm.email}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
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

      {/* Invitations History */}
      <MpCard className="overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E4E8F0] dark:border-[#293650]">
          <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
            Administrator Invitations ({invites.length})
          </h3>
        </div>
        {invites.length === 0 ? (
          <div className="p-6 text-xs text-[#8791A3] dark:text-[#75819A]">No administrator invitations issued yet.</div>
        ) : (
          <div className="divide-y divide-[#E4E8F0] dark:divide-[#293650] text-xs">
            {invites.map((inv) => (
              <div key={inv.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-mono font-medium text-[#172033] dark:text-[#F8FAFC]">{inv.email}</div>
                  <div className="text-[#596579] dark:text-[#A7B1C5]">
                    {ADMIN_ROLE_LABELS[inv.role]} · Invited by {inv.invitedByEmail}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <MpBadge
                    tone={
                      inv.status === 'claimed'
                        ? 'black'
                        : inv.status === 'pending'
                        ? 'soft'
                        : 'outline'
                    }
                  >
                    {inv.status}
                  </MpBadge>
                  {inv.status === 'pending' && (
                    <MpButton
                      variant="outline"
                      size="xs"
                      onClick={() => void handleRevokeInvite(inv)}
                    >
                      Revoke
                    </MpButton>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </MpCard>

      {/* Edit Admin Modal */}
      <MpModal
        open={Boolean(editingAdmin)}
        onClose={() => setEditingAdmin(null)}
        title="Edit Administrator"
        subtitle={editingAdmin?.email}
        maxWidthClass="max-w-lg"
      >
        {editingAdmin && (
          <div className="p-6 space-y-4 text-xs text-[#172033] dark:text-[#F8FAFC]">
            <div className="space-y-1.5">
              <label className="block text-[#172033] dark:text-[#F8FAFC] font-medium">Role</label>
              <select
                value={editRole}
                onChange={(e) => setEditRole(e.target.value as AdminRole)}
                className={`${MP_SELECT_CLASS} w-full text-xs`}
              >
                <option value="super_admin">Super Admin</option>
                <option value="admin">Admin</option>
                <option value="support_admin">Support Admin</option>
              </select>
            </div>

            {editRole === 'admin' && (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label className="block text-[#172033] dark:text-[#F8FAFC] font-medium">Assigned Customers</label>
                  <div className="max-h-36 overflow-y-auto space-y-1.5 p-3 bg-[#F0F2FA] dark:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650] rounded-lg">
                    {users.map((u) => (
                      <label key={u.uid} className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editAssignedUids.includes(u.uid)}
                          onChange={(e) =>
                            setEditAssignedUids((prev) =>
                              e.target.checked ? [...prev, u.uid] : prev.filter((id) => id !== u.uid)
                            )
                          }
                          className="h-3.5 w-3.5 rounded border-[#CBD5E1] dark:border-[#334155] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                        />
                        <span className="font-mono text-[#172033] dark:text-[#F8FAFC] truncate">{u.email}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[#172033] dark:text-[#F8FAFC] font-medium">CMS Permissions</label>
                  <div className="max-h-40 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 p-3 bg-[#F0F2FA] dark:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650] rounded-lg">
                    {ALL_CMS_PERMISSIONS.map((perm) => (
                      <label key={perm.key} className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editCmsPerms.includes(perm.key)}
                          onChange={(e) =>
                            setEditCmsPerms((prev) =>
                              e.target.checked
                                ? [...prev, perm.key]
                                : prev.filter((k) => k !== perm.key)
                            )
                          }
                          className="h-3.5 w-3.5 rounded border-[#CBD5E1] dark:border-[#334155] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                        />
                        <span className="text-[#172033] dark:text-[#F8FAFC] truncate">{perm.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-3 border-t border-[#E4E8F0] dark:border-[#293650]">
              <MpButton variant="secondary" size="sm" onClick={() => setEditingAdmin(null)}>
                Cancel
              </MpButton>
              <MpButton
                variant="primary"
                size="sm"
                loading={savingEdit}
                onClick={() => void handleSaveAdminEdit()}
              >
                {!savingEdit && <ShieldCheck className="w-3.5 h-3.5" />}
                <span>Save Role Assignment</span>
              </MpButton>
            </div>
          </div>
        )}
      </MpModal>

      <ConfirmationModal
        open={Boolean(confirmRemove)}
        title="Remove Administrator"
        description={`Revoke all administrative privileges and remove ${confirmRemove?.email} from MeshPilot Admin Portal?`}
        confirmLabel="Remove Administrator"
        tone="danger"
        busy={removing}
        onConfirm={() => void handleConfirmRemoveAdmin()}
        onCancel={() => setConfirmRemove(null)}
      />
    </div>
  );
}
