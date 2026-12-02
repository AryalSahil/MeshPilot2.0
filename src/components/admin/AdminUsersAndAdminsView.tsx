import React, { useMemo, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Eye,
  KeyRound,
  Loader2,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  resetTargetAdminTotp,
  syncAdminDirectoryOnServer,
  syncAdminInviteOnServer,
  syncUserSuspensionOnServer,
} from '../../lib/adminApiClient.ts';
import {
  appendAuditLog,
  createAdminInvite,
  deleteAdminUserRecord,
  deleteCustomerProfileRecord,
  revokeAdminInvite,
  updateAdminUserRecord,
  updateCustomerAdminFields,
} from '../../lib/adminStore.ts';
import { timestampToMillis } from '../../lib/firestoreStore.ts';
import type {
  AccountStatus,
  AdminInviteRecord,
  AdminRole,
  AdminSessionInfo,
  AdminUserRecord,
  ApiUsageSummary,
  CustomerProfileRecord,
  ReportRecord,
  ScanRecord,
  UserSubscriptionRecord,
} from '../../shared/types.ts';
import { ADMIN_ROLE_LABELS } from './adminNavConfig.ts';
import { AdminEmptyState, ConfirmationModal, formatDateTime } from './adminUi.tsx';

// --- User Management View ---
interface AdminUsersViewProps {
  session: AdminSessionInfo;
  users: CustomerProfileRecord[];
  admins: AdminUserRecord[];
  scans: ScanRecord[];
  reports: ReportRecord[];
  subscriptions: UserSubscriptionRecord[];
  apiUsageSummaries: ApiUsageSummary[];
  onRefresh: () => Promise<void>;
  onToast: (tone: 'success' | 'error', msg: string) => void;
}

export function AdminUsersView({
  session,
  users,
  admins,
  scans,
  reports,
  subscriptions,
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

  const [pendingStatusAction, setPendingStatusAction] = useState<{
    user: CustomerProfileRecord;
    targetStatus: AccountStatus;
  } | null>(null);
  const [confirmDeleteUser, setConfirmDeleteUser] = useState<CustomerProfileRecord | null>(null);
  const [deleteTyped, setDeleteTyped] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  const isSuper = session.role === 'super_admin';
  const canMutateUsers = session.role === 'super_admin' || session.role === 'admin';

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
  };

  const handleSaveNotesAndAssignment = async () => {
    if (!selectedUser || !canMutateUsers) return;
    setSavingNotes(true);
    try {
      await updateCustomerAdminFields(selectedUser.uid, {
        internalNotes: notesDraft.trim(),
        ...(isSuper && assignedAdminDraft ? { assignedAdminId: assignedAdminDraft } : {}),
      });
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'user.notes_updated',
        targetType: 'user',
        targetId: selectedUser.uid,
        summary: `Updated internal notes/assignment for ${selectedUser.email}`,
      });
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
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action:
          targetStatus === 'active'
            ? 'user.reactivated'
            : targetStatus === 'disabled'
            ? 'user.disabled'
            : 'user.suspended',
        targetType: 'user',
        targetId: targetUser.uid,
        summary: `Set account status of ${targetUser.email} to ${targetStatus}`,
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
      await deleteCustomerProfileRecord(confirmDeleteUser.uid);
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'user.deleted',
        targetType: 'user',
        targetId: confirmDeleteUser.uid,
        summary: `Deleted customer profile ${confirmDeleteUser.email}`,
      });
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
      <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by email, display name, or UID..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | AccountStatus)}
            className="px-3 py-2 text-xs bg-[#090E1A] border border-slate-800 rounded-lg text-slate-200"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
            <option value="disabled">Disabled</option>
          </select>

          <select
            value={planFilter}
            onChange={(e) => setPlanFilter(e.target.value)}
            className="px-3 py-2 text-xs bg-[#090E1A] border border-slate-800 rounded-lg text-slate-200"
          >
            <option value="all">All Plans</option>
            {distinctPlans.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>
      </div>

      {filteredUsers.length === 0 ? (
        <AdminEmptyState
          title="No Matching Customer Profiles"
          description="Customer accounts appear automatically in Firestore as operators authenticate into MeshPilot."
        />
      ) : (
        <div className="bg-[#111827] border border-slate-800/80 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800/80 text-slate-400 bg-[#0C1322]">
                  <th className="py-3 px-4 font-semibold">User</th>
                  <th className="py-3 px-4 font-semibold">Plan</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Scans</th>
                  <th className="py-3 px-4 font-semibold text-right">Credits Used</th>
                  <th className="py-3 px-4 font-semibold text-right">Joined</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredUsers.map((u) => {
                  const sub = subByUid.get(u.uid);
                  const usage = usageByUid.get(u.uid);
                  const effStatus: AccountStatus = u.status || 'active';
                  const manageable = canManageSpecificUser(u.uid);
                  return (
                    <tr key={u.uid} className="hover:bg-slate-800/30 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-100">{u.displayName}</div>
                        <div className="font-mono text-[11px] text-slate-400">{u.email}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-300">
                        {sub?.planName || u.planId || 'Free'}
                      </td>
                      <td className="py-3 px-4">
                        {effStatus === 'suspended' ? (
                          <span className="text-amber-400 font-medium">Suspended</span>
                        ) : effStatus === 'disabled' ? (
                          <span className="text-red-400 font-medium">Disabled</span>
                        ) : (
                          <span className="text-emerald-400 font-medium">Active</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-200">
                        {usage?.totalScans ?? scans.filter((s) => s.userId === u.uid).length}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-300">
                        {usage?.totalCreditsUsed ?? 0}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-400 whitespace-nowrap">
                        {formatDateTime(timestampToMillis(u.createdAt))}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openInspect(u)}
                            className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center gap-1"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Inspect</span>
                          </button>
                          {manageable && effStatus === 'active' && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingStatusAction({ user: u, targetStatus: 'suspended' })
                                }
                                className="px-2.5 py-1 rounded-md inline-flex items-center gap-1 bg-amber-600/20 text-amber-300 hover:bg-amber-600/30"
                              >
                                <Ban className="w-3.5 h-3.5" />
                                <span>Suspend</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingStatusAction({ user: u, targetStatus: 'disabled' })
                                }
                                className="px-2.5 py-1 rounded-md inline-flex items-center gap-1 bg-red-600/20 text-red-300 hover:bg-red-600/30"
                              >
                                <Ban className="w-3.5 h-3.5" />
                                <span>Disable</span>
                              </button>
                            </>
                          )}
                          {manageable && effStatus !== 'active' && (
                            <button
                              type="button"
                              onClick={() =>
                                setPendingStatusAction({ user: u, targetStatus: 'active' })
                              }
                              className="px-2.5 py-1 rounded-md inline-flex items-center gap-1 bg-emerald-600/20 text-emerald-300 hover:bg-emerald-600/30"
                            >
                              <UserCheck className="w-3.5 h-3.5" />
                              <span>Reactivate</span>
                            </button>
                          )}
                          {isSuper && u.uid !== session.uid && (
                            <button
                              type="button"
                              onClick={() => {
                                setDeleteTyped('');
                                setConfirmDeleteUser(u);
                              }}
                              aria-label={`Delete ${u.email}`}
                              className="p-1.5 rounded-md text-slate-500 hover:text-red-400"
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
        </div>
      )}

      {/* User Inspection Modal */}
      {selectedUser && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setSelectedUser(null)}
        >
          <div
            className="max-w-2xl w-full max-h-[88vh] overflow-y-auto bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 pb-3 border-b border-slate-800">
              <div>
                <h3 className="text-base font-semibold text-slate-100">{selectedUser.displayName}</h3>
                <div className="font-mono text-xs text-slate-400 mt-0.5">
                  {selectedUser.email} · {selectedUser.uid}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedUser(null)}
                className="p-1.5 text-slate-400 hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-[#090E1A] border border-slate-800">
                <div className="text-slate-400">Account Status</div>
                <div
                  className={`mt-1 font-semibold ${
                    selectedUser.status === 'disabled'
                      ? 'text-red-400'
                      : selectedUser.status === 'suspended'
                      ? 'text-amber-400'
                      : 'text-emerald-400'
                  }`}
                >
                  {selectedUser.status === 'disabled'
                    ? 'Disabled'
                    : selectedUser.status === 'suspended'
                    ? 'Suspended'
                    : 'Active'}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#090E1A] border border-slate-800">
                <div className="text-slate-400">Total Scans</div>
                <div className="mt-1 font-mono text-slate-100 tabular-nums">{selectedScans.length}</div>
              </div>
              <div className="p-3 rounded-lg bg-[#090E1A] border border-slate-800">
                <div className="text-slate-400">Saved Reports</div>
                <div className="mt-1 font-mono text-slate-100 tabular-nums">{selectedReports.length}</div>
              </div>
              <div className="p-3 rounded-lg bg-[#090E1A] border border-slate-800">
                <div className="text-slate-400">Credits Used</div>
                <div className="mt-1 font-mono text-slate-100 tabular-nums">
                  {usageByUid.get(selectedUser.uid)?.totalCreditsUsed ?? 0}
                </div>
              </div>
            </div>

            {canManageSpecificUser(selectedUser.uid) && (
              <div className="space-y-3 p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 text-xs">
                <div className="font-semibold text-slate-200">Internal Admin Notes & Assignment</div>
                {isSuper && (
                  <div className="space-y-1">
                    <label className="text-slate-400 block">Assigned Admin (optional)</label>
                    <select
                      value={assignedAdminDraft}
                      onChange={(e) => setAssignedAdminDraft(e.target.value)}
                      className="w-full px-3 py-2 bg-[#111827] border border-slate-800 rounded-lg text-slate-200"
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
                  className="w-full px-3 py-2 bg-[#111827] border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-emerald-500"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={savingNotes}
                    onClick={() => void handleSaveNotesAndAssignment()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
                  >
                    {savingNotes && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Save Admin Notes</span>
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-200">Recent Scans ({selectedScans.length})</div>
              {selectedScans.length === 0 ? (
                <div className="text-xs text-slate-500">No scans executed by this user yet.</div>
              ) : (
                <div className="divide-y divide-slate-800/60 border border-slate-800 rounded-lg bg-[#090E1A] text-xs">
                  {selectedScans.slice(0, 6).map((s) => (
                    <div key={s.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                      <span className="font-mono text-slate-200 truncate">{s.target}</span>
                      <span className="font-mono text-slate-400 shrink-0">
                        {s.tool} · {s.status} · {s.durationMs}ms
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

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
  const [inviting, setInviting] = useState(false);

  const [editingAdmin, setEditingAdmin] = useState<AdminUserRecord | null>(null);
  const [editRole, setEditRole] = useState<AdminRole>('admin');
  const [editAssignedUids, setEditAssignedUids] = useState<string[]>([]);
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
      const inv = await createAdminInvite({
        email: cleanEmail,
        displayName: inviteName.trim() || cleanEmail.split('@')[0],
        role: inviteRole,
        assignedUserIds: inviteRole === 'admin' ? assignedUids : [],
        invitedByUid: session.uid,
        invitedByEmail: session.email,
      });
      await syncAdminInviteOnServer({
        action: 'upsert',
        email: cleanEmail,
        displayName: inv.displayName,
        role: inviteRole,
        assignedUserIds: inviteRole === 'admin' ? assignedUids : [],
      });
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'admin.invited',
        targetType: 'adminInvite',
        targetId: inv.id,
        summary: `Invited ${cleanEmail} as ${ADMIN_ROLE_LABELS[inviteRole]}`,
      });
      onToast('success', `Invitation issued for ${cleanEmail} (${ADMIN_ROLE_LABELS[inviteRole]}).`);
      setInviteEmail('');
      setInviteName('');
      setAssignedUids([]);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to invite administrator.');
    } finally {
      setInviting(false);
    }
  };

  const handleRevokeInvite = async (inv: AdminInviteRecord) => {
    try {
      await revokeAdminInvite(inv.id);
      await syncAdminInviteOnServer({ action: 'revoke', email: inv.email });
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'admin.invite_revoked',
        targetType: 'adminInvite',
        targetId: inv.id,
        summary: `Revoked administrator invite for ${inv.email}`,
      });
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
      await updateAdminUserRecord(editingAdmin.uid, {
        role: editRole,
        assignedUserIds: nextAssigned,
      });
      await syncAdminDirectoryOnServer({
        action: 'upsert',
        uid: editingAdmin.uid,
        email: editingAdmin.email,
        displayName: editingAdmin.displayName,
        role: editRole,
        status: editingAdmin.status,
        assignedUserIds: nextAssigned,
      });
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'admin.role_updated',
        targetType: 'adminUser',
        targetId: editingAdmin.uid,
        summary: `Updated ${editingAdmin.email} role to ${ADMIN_ROLE_LABELS[editRole]}`,
      });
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
      await updateAdminUserRecord(adm.uid, { status: nextStatus });
      await syncAdminDirectoryOnServer({
        action: 'upsert',
        uid: adm.uid,
        email: adm.email,
        displayName: adm.displayName,
        role: adm.role,
        status: nextStatus,
        assignedUserIds: adm.assignedUserIds || [],
      });
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: nextStatus === 'suspended' ? 'admin.suspended' : 'admin.reactivated',
        targetType: 'adminUser',
        targetId: adm.uid,
        summary: `${nextStatus === 'suspended' ? 'Suspended' : 'Reactivated'} admin ${adm.email}`,
      });
      onToast('success', `Admin ${adm.email} marked ${nextStatus}.`);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to update admin status.');
    }
  };

  const handleReset2fa = async (adm: AdminUserRecord) => {
    try {
      await resetTargetAdminTotp(adm.uid);
      await updateAdminUserRecord(adm.uid, { twoFactorEnabled: false });
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'admin.2fa_reset',
        targetType: 'adminUser',
        targetId: adm.uid,
        summary: `Reset TOTP 2FA enrollment for ${adm.email}`,
      });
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
      await deleteAdminUserRecord(confirmRemove.uid);
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'admin.removed',
        targetType: 'adminUser',
        targetId: confirmRemove.uid,
        summary: `Removed administrator ${confirmRemove.email}`,
      });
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
      <section className="bg-[#111827] border border-slate-800/80 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <UserPlus className="w-4 h-4 text-emerald-400" />
          <h3 className="text-sm font-semibold text-slate-100">
            Invite / Authorize New Administrator
          </h3>
        </div>
        <p className="text-xs text-slate-400">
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
              className="px-3.5 py-2 font-mono bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
            />
            <input
              type="text"
              value={inviteName}
              onChange={(e) => setInviteName(e.target.value)}
              placeholder="Display Name"
              className="px-3.5 py-2 bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
            />
            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as AdminRole)}
              className="px-3.5 py-2 bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100"
            >
              <option value="admin">Admin (Assigned Users, Scans, Tickets)</option>
              <option value="support_admin">Support Admin (Profiles & Tickets Only)</option>
              <option value="super_admin">Super Admin (Full Platform Access)</option>
            </select>
          </div>

          {inviteRole === 'admin' && users.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-slate-400">Assign Customer Scope (optional):</div>
              <div className="max-h-32 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 p-3 rounded-lg bg-[#090E1A] border border-slate-800">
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
                        className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 text-emerald-500"
                      />
                      <span className="truncate font-mono text-[11px] text-slate-300">{u.email}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={inviting}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
            >
              {inviting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              <span>Issue Admin Invitation</span>
            </button>
          </div>
        </form>
      </section>

      {/* Active Administrators Table */}
      <section className="bg-[#111827] border border-slate-800/80 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800/80 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-100">
            Active Administrators ({admins.length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800/80 bg-[#0C1322] text-slate-400">
                <th className="py-3 px-4 font-semibold">Administrator</th>
                <th className="py-3 px-4 font-semibold">Role</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold">2FA</th>
                <th className="py-3 px-4 font-semibold">Assigned Users</th>
                <th className="py-3 px-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {admins.map((adm) => {
                const isSelf = adm.uid === session.uid;
                return (
                  <tr key={adm.uid} className="hover:bg-slate-800/30">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-100">
                        {adm.displayName} {isSelf ? '(You)' : ''}
                      </div>
                      <div className="font-mono text-[11px] text-slate-400">{adm.email}</div>
                    </td>
                    <td className="py-3 px-4 font-mono text-emerald-400">
                      {ADMIN_ROLE_LABELS[adm.role]}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={
                          adm.status === 'active' ? 'text-emerald-400 font-medium' : 'text-red-400 font-medium'
                        }
                      >
                        {adm.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-300">
                      {adm.twoFactorEnabled ? 'Enabled' : 'Off'}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-400">
                      {adm.role === 'super_admin'
                        ? 'All Users'
                        : `${adm.assignedUserIds?.length ?? 0} assigned`}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {!isSelf && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingAdmin(adm);
                              setEditRole(adm.role);
                              setEditAssignedUids(adm.assignedUserIds || []);
                            }}
                            className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200"
                          >
                            Edit Role
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleReset2fa(adm)}
                          className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 inline-flex items-center gap-1"
                        >
                          <KeyRound className="w-3 h-3" />
                          <span>Reset 2FA</span>
                        </button>
                        {!isSelf && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleToggleAdminStatus(adm)}
                              className="px-2.5 py-1 rounded-md bg-amber-600/20 hover:bg-amber-600/30 text-amber-300"
                            >
                              {adm.status === 'active' ? 'Suspend' : 'Enable'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmRemove(adm)}
                              className="p-1.5 text-slate-500 hover:text-red-400"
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
      </section>

      {/* Invitations History */}
      <section className="bg-[#111827] border border-slate-800/80 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800/80">
          <h3 className="text-sm font-semibold text-slate-100">
            Administrator Invitations ({invites.length})
          </h3>
        </div>
        {invites.length === 0 ? (
          <div className="p-6 text-xs text-slate-500">No administrator invitations issued yet.</div>
        ) : (
          <div className="divide-y divide-slate-800/60 text-xs">
            {invites.map((inv) => (
              <div key={inv.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-mono text-slate-100">{inv.email}</div>
                  <div className="text-slate-400">
                    {ADMIN_ROLE_LABELS[inv.role]} · Invited by {inv.invitedByEmail}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span
                    className={`font-mono ${
                      inv.status === 'claimed'
                        ? 'text-emerald-400'
                        : inv.status === 'pending'
                        ? 'text-blue-400'
                        : 'text-slate-500'
                    }`}
                  >
                    {inv.status}
                  </span>
                  {inv.status === 'pending' && (
                    <button
                      type="button"
                      onClick={() => void handleRevokeInvite(inv)}
                      className="px-2.5 py-1 rounded-md bg-red-600/20 hover:bg-red-600/30 text-red-300"
                    >
                      Revoke
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Edit Admin Modal */}
      {editingAdmin && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setEditingAdmin(null)}
        >
          <div
            className="max-w-lg w-full bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-4 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-semibold text-slate-100">Edit Administrator</h3>
                <div className="font-mono text-slate-400">{editingAdmin.email}</div>
              </div>
              <button
                type="button"
                onClick={() => setEditingAdmin(null)}
                className="text-slate-400 hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="block text-slate-300 font-medium">Role</label>
              <select
                value={editRole}
                onChange={(e) => setEditRole(e.target.value as AdminRole)}
                className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100"
              >
                <option value="super_admin">Super Admin</option>
                <option value="admin">Admin</option>
                <option value="support_admin">Support Admin</option>
              </select>
            </div>

            {editRole === 'admin' && (
              <div className="space-y-1.5">
                <label className="block text-slate-300 font-medium">Assigned Customers</label>
                <div className="max-h-40 overflow-y-auto space-y-1.5 p-3 bg-[#090E1A] border border-slate-800 rounded-lg">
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
                        className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 text-emerald-500"
                      />
                      <span className="font-mono text-slate-300 truncate">{u.email}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setEditingAdmin(null)}
                className="px-4 py-2 rounded-lg bg-slate-800 text-slate-200"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => void handleSaveAdminEdit()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
              >
                {savingEdit ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                <span>Save Role Assignment</span>
              </button>
            </div>
          </div>
        </div>
      )}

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
