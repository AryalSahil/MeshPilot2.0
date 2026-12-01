import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Megaphone,
  MessageSquare,
  Plus,
  Search,
  Send,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  syncCouponsOnServer,
  validateCouponCodeOnServer,
} from '../../lib/adminApiClient.ts';
import {
  addTicketReply,
  appendAuditLog,
  deleteAnnouncementAdmin,
  deleteCouponAdmin,
  fetchTicketReplies,
  saveAnnouncementAdmin,
  saveCouponAdmin,
  updateContactSubmissionStatusAdmin,
  updateSupportTicketAdmin,
} from '../../lib/adminStore.ts';
import { timestampToMillis } from '../../lib/firestoreStore.ts';
import type {
  AdminSessionInfo,
  AdminUserRecord,
  AnnouncementRecord,
  ContactSubmission,
  CouponCodeRecord,
  CouponRedemptionRecord,
  CustomerProfileRecord,
  PricingPlan,
  SupportTicketRecord,
  SupportTicketReplyRecord,
  TicketPriority,
  TicketStatus,
} from '../../shared/types.ts';
import { ADMIN_ROLE_LABELS } from './adminNavConfig.ts';
import { AdminEmptyState, ConfirmationModal, formatDateTime, formatInr } from './adminUi.tsx';

// ============================================================================
// 1. AdminTicketsView (Support Tickets + Contact Inquiries)
// ============================================================================
interface AdminTicketsViewProps {
  session: AdminSessionInfo;
  tickets: SupportTicketRecord[];
  inquiries: ContactSubmission[];
  admins: AdminUserRecord[];
  onRefresh: () => Promise<void>;
  onToast: (tone: 'success' | 'error', msg: string) => void;
}

export function AdminTicketsView({
  session,
  tickets,
  inquiries,
  admins,
  onRefresh,
  onToast,
}: AdminTicketsViewProps) {
  const [tab, setTab] = useState<'tickets' | 'inquiries'>('tickets');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | TicketStatus>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | TicketPriority>('all');

  const [activeTicket, setActiveTicket] = useState<SupportTicketRecord | null>(null);
  const [replies, setReplies] = useState<SupportTicketReplyRecord[]>([]);
  const [loadingReplies, setLoadingReplies] = useState(false);
  const [replyMessage, setReplyMessage] = useState('');
  const [isInternalNote, setIsInternalNote] = useState(false);
  const [nextStatusDraft, setNextStatusDraft] = useState<TicketStatus>('In Progress');
  const [sendingReply, setSendingReply] = useState(false);

  const filteredTickets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tickets.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (q) {
        return (
          t.subject.toLowerCase().includes(q) ||
          t.userEmail.toLowerCase().includes(q) ||
          t.category.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [tickets, search, statusFilter, priorityFilter]);

  const openTicketModal = async (ticket: SupportTicketRecord) => {
    setActiveTicket(ticket);
    setNextStatusDraft(ticket.status);
    setReplyMessage('');
    setIsInternalNote(false);
    setLoadingReplies(true);
    try {
      const list = await fetchTicketReplies(ticket.id, false);
      setReplies(list);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to load replies.');
    } finally {
      setLoadingReplies(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTicket || !replyMessage.trim()) return;
    setSendingReply(true);
    try {
      await addTicketReply({
        ticketId: activeTicket.id,
        authorUid: session.uid,
        authorEmail: session.email,
        authorName: ADMIN_ROLE_LABELS[session.role],
        authorRole: session.role,
        message: replyMessage.trim(),
        isInternal: isInternalNote,
        nextStatus: isInternalNote ? undefined : nextStatusDraft,
      });
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: isInternalNote ? 'ticket.internal_note' : 'ticket.replied',
        targetType: 'supportTicket',
        targetId: activeTicket.id,
        summary: `${isInternalNote ? 'Added internal note' : 'Replied'} on ticket "${
          activeTicket.subject
        }"`,
      });
      setReplyMessage('');
      const refreshed = await fetchTicketReplies(activeTicket.id, false);
      setReplies(refreshed);
      await onRefresh();
      onToast('success', isInternalNote ? 'Internal note saved.' : 'Reply delivered to customer.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to post reply.');
    } finally {
      setSendingReply(false);
    }
  };

  const handleUpdateTicketMeta = async (
    ticketId: string,
    patch: Partial<
      Pick<
        SupportTicketRecord,
        'status' | 'priority' | 'assignedAdminUid' | 'assignedAdminEmail'
      >
    >
  ) => {
    try {
      await updateSupportTicketAdmin(ticketId, patch);
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'ticket.updated',
        targetType: 'supportTicket',
        targetId: ticketId,
        summary: `Updated ticket metadata: ${JSON.stringify(patch)}`,
      });
      if (activeTicket?.id === ticketId) {
        setActiveTicket({ ...activeTicket, ...patch });
      }
      await onRefresh();
      onToast('success', 'Support ticket updated.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to update ticket.');
    }
  };

  const handleMarkInquiryReviewed = async (inq: ContactSubmission) => {
    try {
      const next = inq.status === 'new' ? 'reviewed' : 'new';
      await updateContactSubmissionStatusAdmin(inq.id, next);
      await onRefresh();
      onToast('success', `Marked inquiry from ${inq.email} as ${next}.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to update inquiry.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-xl bg-[#111827] border border-slate-800">
          <button
            type="button"
            onClick={() => setTab('tickets')}
            className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors ${
              tab === 'tickets' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            Support Tickets ({tickets.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('inquiries')}
            className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors ${
              tab === 'inquiries'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            Public Contact Inquiries ({inquiries.length})
          </button>
        </div>
      </div>

      {tab === 'tickets' ? (
        <>
          <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-4 flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search tickets by subject, customer email, or category..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | TicketStatus)}
                className="px-3 py-2 text-xs bg-[#090E1A] border border-slate-800 rounded-lg text-slate-200"
              >
                <option value="all">All Statuses</option>
                <option value="Open">Open</option>
                <option value="In Progress">In Progress</option>
                <option value="Waiting for Customer">Waiting for Customer</option>
                <option value="Resolved">Resolved</option>
                <option value="Closed">Closed</option>
              </select>
              <select
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value as 'all' | TicketPriority)}
                className="px-3 py-2 text-xs bg-[#090E1A] border border-slate-800 rounded-lg text-slate-200"
              >
                <option value="all">All Priorities</option>
                <option value="Urgent">Urgent</option>
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </div>
          </div>

          {filteredTickets.length === 0 ? (
            <AdminEmptyState
              title="No Support Tickets Found"
              description="Customer tickets opened inside Dashboard Settings -> Support Tickets appear here in real time."
            />
          ) : (
            <div className="bg-[#111827] border border-slate-800/80 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-800/80 bg-[#0C1322] text-slate-400">
                      <th className="py-3 px-4 font-semibold">Subject / Category</th>
                      <th className="py-3 px-4 font-semibold">Customer</th>
                      <th className="py-3 px-4 font-semibold">Priority</th>
                      <th className="py-3 px-4 font-semibold">Status</th>
                      <th className="py-3 px-4 font-semibold">Assigned</th>
                      <th className="py-3 px-4 font-semibold text-right">Updated</th>
                      <th className="py-3 px-4 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {filteredTickets.map((t) => (
                      <tr key={t.id} className="hover:bg-slate-800/30">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-100">{t.subject}</div>
                          <div className="text-[11px] font-mono text-slate-400">{t.category}</div>
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-300">{t.userEmail}</td>
                        <td className="py-3 px-4">
                          <span
                            className={`font-medium ${
                              t.priority === 'Urgent'
                                ? 'text-red-400'
                                : t.priority === 'High'
                                ? 'text-amber-400'
                                : 'text-slate-300'
                            }`}
                          >
                            {t.priority}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-emerald-400 font-medium">{t.status}</td>
                        <td className="py-3 px-4 font-mono text-slate-400">
                          {t.assignedAdminEmail || 'Unassigned'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-400 whitespace-nowrap">
                          {formatDateTime(timestampToMillis(t.updatedAt))}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => void openTicketModal(t)}
                            className="px-3 py-1 rounded-md bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 inline-flex items-center gap-1"
                          >
                            <MessageSquare className="w-3 h-3" />
                            <span>Open Thread</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      ) : inquiries.length === 0 ? (
        <AdminEmptyState
          title="No Public Contact Inquiries"
          description="Messages submitted from the public Contact page are listed here."
        />
      ) : (
        <div className="bg-[#111827] border border-slate-800/80 rounded-xl divide-y divide-slate-800/60">
          {inquiries.map((inq) => (
            <div key={inq.id} className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4 text-xs">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-sm text-slate-100">{inq.subject}</span>
                  <span
                    className={`font-mono text-[11px] ${
                      inq.status === 'new' ? 'text-blue-400' : 'text-emerald-400'
                    }`}
                  >
                    {inq.status}
                  </span>
                </div>
                <div className="font-mono text-slate-400">
                  {inq.name} &lt;{inq.email}&gt; · {formatDateTime(timestampToMillis(inq.createdAt))}
                </div>
                <p className="text-slate-300 leading-relaxed max-w-3xl">{inq.message}</p>
              </div>
              <button
                type="button"
                onClick={() => void handleMarkInquiryReviewed(inq)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 whitespace-nowrap shrink-0"
              >
                {inq.status === 'new' ? 'Mark Reviewed' : 'Reopen'}
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Ticket Thread Modal */}
      {activeTicket && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setActiveTicket(null)}
        >
          <div
            className="max-w-3xl w-full max-h-[90vh] flex flex-col bg-[#111827] border border-slate-800 rounded-xl overflow-hidden text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-800 flex items-start justify-between gap-4">
              <div>
                <h3 className="text-base font-semibold text-slate-100">{activeTicket.subject}</h3>
                <div className="font-mono text-slate-400 mt-0.5">
                  {activeTicket.userName} ({activeTicket.userEmail}) · {activeTicket.category}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveTicket(null)}
                className="text-slate-400 hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5 flex-1">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-[#090E1A] border border-slate-800">
                <label className="space-y-1">
                  <span className="text-slate-400 block">Status</span>
                  <select
                    value={activeTicket.status}
                    onChange={(e) =>
                      void handleUpdateTicketMeta(activeTicket.id, {
                        status: e.target.value as TicketStatus,
                      })
                    }
                    className="w-full px-2.5 py-1.5 bg-[#111827] border border-slate-800 rounded text-slate-100"
                  >
                    <option value="Open">Open</option>
                    <option value="In Progress">In Progress</option>
                    <option value="Waiting for Customer">Waiting for Customer</option>
                    <option value="Resolved">Resolved</option>
                    <option value="Closed">Closed</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-slate-400 block">Priority</span>
                  <select
                    value={activeTicket.priority}
                    onChange={(e) =>
                      void handleUpdateTicketMeta(activeTicket.id, {
                        priority: e.target.value as TicketPriority,
                      })
                    }
                    className="w-full px-2.5 py-1.5 bg-[#111827] border border-slate-800 rounded text-slate-100"
                  >
                    <option value="Low">Low</option>
                    <option value="Medium">Medium</option>
                    <option value="High">High</option>
                    <option value="Urgent">Urgent</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-slate-400 block">Assigned Staff</span>
                  <select
                    value={activeTicket.assignedAdminUid || ''}
                    onChange={(e) => {
                      const adm = admins.find((a) => a.uid === e.target.value);
                      void handleUpdateTicketMeta(activeTicket.id, {
                        assignedAdminUid: adm?.uid || '',
                        assignedAdminEmail: adm?.email || '',
                      });
                    }}
                    className="w-full px-2.5 py-1.5 bg-[#111827] border border-slate-800 rounded text-slate-100"
                  >
                    <option value="">Unassigned</option>
                    {admins.map((a) => (
                      <option key={a.uid} value={a.uid}>
                        {a.displayName} ({a.email})
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800 space-y-1.5">
                <div className="text-slate-400 font-semibold">Original Customer Description</div>
                <p className="text-slate-200 whitespace-pre-wrap leading-relaxed">
                  {activeTicket.description}
                </p>
              </div>

              <div className="space-y-3">
                <div className="font-semibold text-slate-300">
                  Conversation & Internal Notes ({replies.length})
                </div>
                {loadingReplies ? (
                  <div className="text-slate-500">Loading thread...</div>
                ) : replies.length === 0 ? (
                  <div className="text-slate-500">No replies yet.</div>
                ) : (
                  replies.map((rep) => (
                    <div
                      key={rep.id}
                      className={`p-3.5 rounded-xl border space-y-1 ${
                        rep.isInternal
                          ? 'bg-amber-950/20 border-amber-500/40'
                          : rep.authorRole === 'customer'
                          ? 'bg-[#090E1A] border-slate-800'
                          : 'bg-emerald-950/15 border-emerald-500/30'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-100">
                          {rep.authorName} ({rep.authorEmail})
                          {rep.isInternal && (
                            <span className="ml-2 text-amber-400 font-mono">[Internal Note]</span>
                          )}
                        </span>
                        <span className="font-mono text-slate-500">
                          {formatDateTime(timestampToMillis(rep.createdAt))}
                        </span>
                      </div>
                      <p className="text-slate-200 whitespace-pre-wrap leading-relaxed">
                        {rep.message}
                      </p>
                    </div>
                  ))
                )}
              </div>

              <form onSubmit={handleSendReply} className="space-y-3 pt-3 border-t border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="flex items-center gap-2 cursor-pointer text-amber-300">
                    <input
                      type="checkbox"
                      checked={isInternalNote}
                      onChange={(e) => setIsInternalNote(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-amber-500"
                    />
                    <span>Internal Admin Note (hidden from customer)</span>
                  </label>
                  {!isInternalNote && (
                    <select
                      value={nextStatusDraft}
                      onChange={(e) => setNextStatusDraft(e.target.value as TicketStatus)}
                      className="px-2.5 py-1.5 bg-[#090E1A] border border-slate-800 rounded text-slate-200"
                    >
                      <option value="In Progress">Set Status: In Progress</option>
                      <option value="Waiting for Customer">Set Status: Waiting for Customer</option>
                      <option value="Resolved">Set Status: Resolved</option>
                      <option value="Closed">Set Status: Closed</option>
                    </select>
                  )}
                </div>

                <textarea
                  rows={3}
                  required
                  value={replyMessage}
                  onChange={(e) => setReplyMessage(e.target.value)}
                  placeholder={
                    isInternalNote
                      ? 'Write an internal note for admins & support staff...'
                      : 'Write your reply to the customer...'
                  }
                  className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-emerald-500"
                />

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={sendingReply}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg font-semibold text-white ${
                      isInternalNote
                        ? 'bg-amber-600 hover:bg-amber-500'
                        : 'bg-emerald-600 hover:bg-emerald-500'
                    }`}
                  >
                    {sendingReply ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    <span>{isInternalNote ? 'Save Internal Note' : 'Send Reply'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 2. AdminCouponsView (Super Admin Only)
// ============================================================================
interface AdminCouponsViewProps {
  session: AdminSessionInfo;
  coupons: CouponCodeRecord[];
  redemptions: CouponRedemptionRecord[];
  plans: PricingPlan[];
  onRefresh: () => Promise<void>;
  onToast: (tone: 'success' | 'error', msg: string) => void;
}

export function AdminCouponsView({
  session,
  coupons,
  redemptions,
  plans,
  onRefresh,
  onToast,
}: AdminCouponsViewProps) {
  const [code, setCode] = useState('');
  const [discountType, setDiscountType] = useState<'percentage' | 'fixed'>('percentage');
  const [discountValue, setDiscountValue] = useState(20);
  const [minPurchaseInr, setMinPurchaseInr] = useState(299);
  const [maxRedemptions, setMaxRedemptions] = useState(100);
  const [expiresAt, setExpiresAt] = useState(() =>
    new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10)
  );
  const [selectedPlanIds, setSelectedPlanIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  // Live Validator Tester
  const [testCode, setTestCode] = useState('');
  const [testPlanId, setTestPlanId] = useState(plans[1]?.id || plans[0]?.id || 'plan_starter');
  const [testAmount, setTestAmount] = useState(699);
  const [testOutcome, setTestOutcome] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<CouponCodeRecord | null>(null);

  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (cleanCode.length < 3) {
      onToast('error', 'Coupon code must be at least 3 alphanumeric characters.');
      return;
    }
    setSaving(true);
    try {
      const id = `cpn_${cleanCode}_${Date.now()}`;
      const newRec: Omit<CouponCodeRecord, 'createdAt' | 'updatedAt'> & { isNew: boolean } = {
        id,
        code: cleanCode,
        discountType,
        discountValue: Math.max(1, discountValue),
        minPurchaseInr: Math.max(0, minPurchaseInr),
        maxRedemptions: Math.max(1, maxRedemptions),
        redemptionCount: 0,
        applicablePlanIds: selectedPlanIds,
        expiresAt: new Date(`${expiresAt}T23:59:59Z`).toISOString(),
        active: true,
        createdByUid: session.uid,
        isNew: true,
      };
      await saveCouponAdmin(newRec);
      await syncCouponsOnServer([...coupons, newRec as unknown as CouponCodeRecord]);
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'coupon.created',
        targetType: 'coupon',
        targetId: id,
        summary: `Created coupon ${cleanCode} (${discountValue}${
          discountType === 'percentage' ? '%' : ' INR'
        } off)`,
      });
      setCode('');
      setSelectedPlanIds([]);
      onToast('success', `Created & synced coupon ${cleanCode}.`);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to create coupon.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (c: CouponCodeRecord) => {
    try {
      const updated = { ...c, active: !c.active };
      await saveCouponAdmin({ ...updated, isNew: false });
      await syncCouponsOnServer(coupons.map((x) => (x.id === c.id ? updated : x)));
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: updated.active ? 'coupon.enabled' : 'coupon.disabled',
        targetType: 'coupon',
        targetId: c.id,
        summary: `${updated.active ? 'Enabled' : 'Disabled'} coupon ${c.code}`,
      });
      onToast('success', `Coupon ${c.code} ${updated.active ? 'enabled' : 'disabled'}.`);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to update coupon.');
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    try {
      await deleteCouponAdmin(confirmDelete.id);
      await syncCouponsOnServer(coupons.filter((c) => c.id !== confirmDelete.id));
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'coupon.deleted',
        targetType: 'coupon',
        targetId: confirmDelete.id,
        summary: `Deleted coupon ${confirmDelete.code}`,
      });
      onToast('success', `Deleted coupon ${confirmDelete.code}.`);
      setConfirmDelete(null);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to delete coupon.');
    }
  };

  const handleValidateTest = async (e: React.FormEvent) => {
    e.preventDefault();
    setTestOutcome(null);
    try {
      const res = await validateCouponCodeOnServer({
        code: testCode,
        planId: testPlanId,
        purchaseAmountInr: testAmount,
      });
      setTestOutcome(
        `Valid: saves ${formatInr(res.discountAmountInr)} -> Final Payable ${formatInr(
          res.finalAmountInr
        )}`
      );
    } catch (err) {
      setTestOutcome(
        `Rejected: ${err instanceof Error ? err.message : 'Validation failed'}`
      );
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Create Coupon */}
        <section className="lg:col-span-2 bg-[#111827] border border-slate-800/80 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Tag className="w-4 h-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-slate-100">Create Discount Coupon</h3>
          </div>
          <form onSubmit={handleCreateCoupon} className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="CODE e.g. LAUNCH25"
                className="px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg font-mono text-slate-100 uppercase"
              />
              <select
                value={discountType}
                onChange={(e) => setDiscountType(e.target.value as 'percentage' | 'fixed')}
                className="px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100"
              >
                <option value="percentage">Percentage (%)</option>
                <option value="fixed">Fixed Amount (INR ₹)</option>
              </select>
              <input
                type="number"
                min={1}
                value={discountValue}
                onChange={(e) => setDiscountValue(Math.max(1, Number(e.target.value) || 1))}
                placeholder="Discount value"
                className="px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg font-mono text-slate-100"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="space-y-1">
                <span className="text-slate-400 block">Min Purchase (INR)</span>
                <input
                  type="number"
                  min={0}
                  value={minPurchaseInr}
                  onChange={(e) => setMinPurchaseInr(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg font-mono text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400 block">Max Redemptions</span>
                <input
                  type="number"
                  min={1}
                  value={maxRedemptions}
                  onChange={(e) => setMaxRedemptions(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg font-mono text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400 block">Expiry Date</span>
                <input
                  type="date"
                  required
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                  className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg font-mono text-slate-100"
                />
              </label>
            </div>

            {plans.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-slate-400 block">
                  Applicable Plans (leave empty for all paid plans)
                </span>
                <div className="flex flex-wrap gap-3 p-3 rounded-lg bg-[#090E1A] border border-slate-800">
                  {plans.map((p) => (
                    <label key={p.id} className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedPlanIds.includes(p.id)}
                        onChange={(e) =>
                          setSelectedPlanIds((prev) =>
                            e.target.checked ? [...prev, p.id] : prev.filter((id) => id !== p.id)
                          )
                        }
                        className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 text-emerald-500"
                      />
                      <span className="text-slate-300">{p.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                <span>Create Coupon</span>
              </button>
            </div>
          </form>
        </section>

        {/* Backend Coupon Validation Probe */}
        <section className="bg-[#111827] border border-slate-800/80 rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-100">Test Backend Coupon Validation</h3>
          <form onSubmit={handleValidateTest} className="space-y-3 text-xs">
            <input
              type="text"
              value={testCode}
              onChange={(e) => setTestCode(e.target.value.toUpperCase())}
              placeholder="Coupon code"
              className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg font-mono text-slate-100"
            />
            <select
              value={testPlanId}
              onChange={(e) => setTestPlanId(e.target.value)}
              className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100"
            >
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({formatInr(p.monthlyPriceInr)})
                </option>
              ))}
            </select>
            <input
              type="number"
              min={0}
              value={testAmount}
              onChange={(e) => setTestAmount(Number(e.target.value) || 0)}
              placeholder="Purchase Amount (INR)"
              className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg font-mono text-slate-100"
            />
            <button
              type="submit"
              className="w-full px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 font-medium"
            >
              Validate via /api/coupons/validate
            </button>
            {testOutcome && (
              <div className="p-3 rounded-lg bg-[#090E1A] border border-slate-800 font-mono text-emerald-300">
                {testOutcome}
              </div>
            )}
          </form>
        </section>
      </div>

      {/* Coupons Table */}
      <section className="bg-[#111827] border border-slate-800/80 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800/80">
          <h3 className="text-sm font-semibold text-slate-100">
            Active & Archived Coupons ({coupons.length})
          </h3>
        </div>
        {coupons.length === 0 ? (
          <div className="p-6 text-xs text-slate-500">No promotional coupons created yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800/80 bg-[#0C1322] text-slate-400">
                  <th className="py-3 px-4 font-semibold">Code</th>
                  <th className="py-3 px-4 font-semibold">Discount</th>
                  <th className="py-3 px-4 font-semibold">Redemptions</th>
                  <th className="py-3 px-4 font-semibold">Expires</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {coupons.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-800/30">
                    <td className="py-3 px-4 font-mono font-semibold text-emerald-400">{c.code}</td>
                    <td className="py-3 px-4 font-mono text-slate-100">
                      {c.discountType === 'percentage'
                        ? `${c.discountValue}% off`
                        : `${formatInr(c.discountValue)} off`}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-300">
                      {c.redemptionCount} / {c.maxRedemptions}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-400">
                      {c.expiresAt ? c.expiresAt.slice(0, 10) : '—'}
                    </td>
                    <td className="py-3 px-4">
                      <span className={c.active ? 'text-emerald-400' : 'text-slate-500'}>
                        {c.active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleToggleActive(c)}
                          className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200"
                        >
                          {c.active ? 'Disable' : 'Enable'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(c)}
                          className="p-1.5 text-slate-500 hover:text-red-400"
                          aria-label={`Delete ${c.code}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {redemptions.length > 0 && (
        <section className="bg-[#111827] border border-slate-800/80 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-800/80">
            <h3 className="text-sm font-semibold text-slate-100">
              Redemption History ({redemptions.length})
            </h3>
          </div>
          <div className="divide-y divide-slate-800/60 text-xs">
            {redemptions.map((r) => (
              <div key={r.id} className="px-5 py-3 flex items-center justify-between gap-2">
                <div>
                  <span className="font-mono text-emerald-400">{r.code}</span> ·{' '}
                  <span className="font-mono text-slate-300">{r.userEmail}</span>
                </div>
                <div className="font-mono text-slate-400">
                  Saved {formatInr(r.discountAppliedInr)} · {formatDateTime(timestampToMillis(r.createdAt))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <ConfirmationModal
        open={Boolean(confirmDelete)}
        title="Delete Coupon Code"
        description={`Delete coupon ${confirmDelete?.code} from Firestore and backend enforcement cache?`}
        confirmLabel="Delete Coupon"
        tone="danger"
        onConfirm={() => void handleDelete()}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  );
}

// ============================================================================
// 3. AdminAnnouncementsView (All Admin Roles)
// ============================================================================
interface AdminAnnouncementsViewProps {
  session: AdminSessionInfo;
  announcements: AnnouncementRecord[];
  plans: PricingPlan[];
  users: CustomerProfileRecord[];
  onRefresh: () => Promise<void>;
  onToast: (tone: 'success' | 'error', msg: string) => void;
}

export function AdminAnnouncementsView({
  session,
  announcements,
  plans,
  users,
  onRefresh,
  onToast,
}: AdminAnnouncementsViewProps) {
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [severity, setSeverity] = useState<AnnouncementRecord['severity']>('info');
  const [targetType, setTargetType] = useState<AnnouncementRecord['targetType']>('all');
  const [targetPlanIds, setTargetPlanIds] = useState<string[]>([]);
  const [targetUserIds, setTargetUserIds] = useState<string[]>([]);
  const [expiresAt, setExpiresAt] = useState('');
  const [status, setStatus] = useState<AnnouncementRecord['status']>('published');
  const [saving, setSaving] = useState(false);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) return;
    setSaving(true);
    try {
      const id = `ann_${Date.now()}`;
      await saveAnnouncementAdmin({
        id,
        title: title.trim(),
        message: message.trim(),
        severity,
        targetType,
        targetPlanIds: targetType === 'plans' ? targetPlanIds : [],
        targetUserIds: targetType === 'users' ? targetUserIds : [],
        ...(expiresAt ? { expiresAt: new Date(`${expiresAt}T23:59:59Z`).toISOString() } : {}),
        status,
        createdByUid: session.uid,
        createdByEmail: session.email,
        isNew: true,
      });
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'announcement.created',
        targetType: 'announcement',
        targetId: id,
        summary: `Created announcement "${title.trim()}" (${status}, target=${targetType})`,
      });
      setTitle('');
      setMessage('');
      setTargetPlanIds([]);
      setTargetUserIds([]);
      setExpiresAt('');
      onToast('success', 'Announcement saved and broadcast.');
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to save announcement.');
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (
    ann: AnnouncementRecord,
    nextStatus: AnnouncementRecord['status']
  ) => {
    try {
      await saveAnnouncementAdmin({ ...ann, status: nextStatus, isNew: false });
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: `announcement.${nextStatus}`,
        targetType: 'announcement',
        targetId: ann.id,
        summary: `Marked announcement "${ann.title}" as ${nextStatus}`,
      });
      onToast('success', `Announcement marked ${nextStatus}.`);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to update announcement.');
    }
  };

  const handleDelete = async (ann: AnnouncementRecord) => {
    try {
      await deleteAnnouncementAdmin(ann.id);
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'announcement.deleted',
        targetType: 'announcement',
        targetId: ann.id,
        summary: `Deleted announcement "${ann.title}"`,
      });
      onToast('success', 'Announcement removed.');
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to delete announcement.');
    }
  };

  return (
    <div className="space-y-6">
      <section className="bg-[#111827] border border-slate-800/80 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Megaphone className="w-4 h-4 text-emerald-400" />
          <h3 className="text-sm font-semibold text-slate-100">Publish Platform Announcement</h3>
        </div>
        <form onSubmit={handlePublish} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Announcement title (e.g. Scheduled TLS Engine Upgrade)"
              className="sm:col-span-2 px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100"
            />
            <select
              value={severity}
              onChange={(e) => setSeverity(e.target.value as AnnouncementRecord['severity'])}
              className="px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100"
            >
              <option value="info">Severity: Info</option>
              <option value="warning">Severity: Warning</option>
              <option value="critical">Severity: Critical</option>
            </select>
          </div>

          <textarea
            rows={3}
            required
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Write the message shown inside customer dashboards..."
            className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100"
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="space-y-1">
              <span className="text-slate-400 block">Audience Target</span>
              <select
                value={targetType}
                onChange={(e) => setTargetType(e.target.value as AnnouncementRecord['targetType'])}
                className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100"
              >
                <option value="all">All Users</option>
                <option value="plans">Specific Plans</option>
                <option value="users">Specific Users</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 block">Initial Status</span>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as AnnouncementRecord['status'])}
                className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100"
              >
                <option value="published">Publish Immediately</option>
                <option value="draft">Save as Draft</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 block">Auto-Expire Date (optional)</span>
              <input
                type="date"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg font-mono text-slate-100"
              />
            </label>
          </div>

          {targetType === 'plans' && (
            <div className="flex flex-wrap gap-3 p-3 rounded-lg bg-[#090E1A] border border-slate-800">
              {plans.map((p) => (
                <label key={p.id} className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={targetPlanIds.includes(p.id)}
                    onChange={(e) =>
                      setTargetPlanIds((prev) =>
                        e.target.checked ? [...prev, p.id] : prev.filter((id) => id !== p.id)
                      )
                    }
                    className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 text-emerald-500"
                  />
                  <span className="text-slate-300">{p.name}</span>
                </label>
              ))}
            </div>
          )}

          {targetType === 'users' && (
            <div className="max-h-32 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 p-3 rounded-lg bg-[#090E1A] border border-slate-800">
              {users.map((u) => (
                <label key={u.uid} className="flex items-center gap-1.5 cursor-pointer truncate">
                  <input
                    type="checkbox"
                    checked={targetUserIds.includes(u.uid)}
                    onChange={(e) =>
                      setTargetUserIds((prev) =>
                        e.target.checked ? [...prev, u.uid] : prev.filter((id) => id !== u.uid)
                      )
                    }
                    className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 text-emerald-500"
                  />
                  <span className="font-mono text-slate-300 truncate">{u.email}</span>
                </label>
              ))}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              <span>Save Announcement</span>
            </button>
          </div>
        </form>
      </section>

      <section className="bg-[#111827] border border-slate-800/80 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800/80">
          <h3 className="text-sm font-semibold text-slate-100">
            Announcements ({announcements.length})
          </h3>
        </div>
        {announcements.length === 0 ? (
          <div className="p-6 text-xs text-slate-500">No announcements published yet.</div>
        ) : (
          <div className="divide-y divide-slate-800/60 text-xs">
            {announcements.map((a) => (
              <div key={a.id} className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-100">{a.title}</span>
                    <span
                      className={`font-mono ${
                        a.severity === 'critical'
                          ? 'text-red-400'
                          : a.severity === 'warning'
                          ? 'text-amber-400'
                          : 'text-blue-400'
                      }`}
                    >
                      [{a.severity}]
                    </span>
                    <span className="font-mono text-emerald-400">{a.status}</span>
                  </div>
                  <p className="text-slate-300 leading-relaxed">{a.message}</p>
                  <div className="font-mono text-slate-500">
                    Target: {a.targetType} · By {a.createdByEmail}
                    {a.expiresAt ? ` · Expires ${a.expiresAt.slice(0, 10)}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {a.status !== 'published' ? (
                    <button
                      type="button"
                      onClick={() => void handleStatusChange(a, 'published')}
                      className="px-2.5 py-1 rounded-md bg-emerald-600/20 text-emerald-300"
                    >
                      Publish
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleStatusChange(a, 'expired')}
                      className="px-2.5 py-1 rounded-md bg-amber-600/20 text-amber-300"
                    >
                      Expire
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleDelete(a)}
                    aria-label={`Delete ${a.title}`}
                    className="p-1.5 text-slate-500 hover:text-red-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
