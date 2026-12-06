import React, { useMemo, useState } from 'react';
import {
  Megaphone,
  MessageSquare,
  Plus,
  Search,
  Send,
  Tag,
  Trash2,
} from 'lucide-react';
import {
  addAdminTicketReplyApi,
  deleteAdminAnnouncementApi,
  deleteAdminCouponApi,
  fetchAdminTicketRepliesApi,
  saveAdminAnnouncementApi,
  saveAdminCouponApi,
  syncCouponsOnServer,
  updateAdminContactStatusApi,
  updateAdminTicketApi,
  validateCouponCodeOnServer,
} from '../../lib/adminApiClient.ts';
import {
  addTicketReply,
  appendAuditLog,
  deleteAnnouncementAdmin,
  deleteCouponAdmin,
  fetchTicketReplies,
  hasVerifiedFirebaseClientSession,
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

  const loadMergedReplies = async (ticketId: string): Promise<SupportTicketReplyRecord[]> => {
    const [serverList, fsList] = await Promise.all([
      fetchAdminTicketRepliesApi(ticketId).catch(() => [] as SupportTicketReplyRecord[]),
      hasVerifiedFirebaseClientSession()
        ? fetchTicketReplies(ticketId, false).catch(() => [] as SupportTicketReplyRecord[])
        : Promise.resolve([] as SupportTicketReplyRecord[]),
    ]);
    const map = new Map<string, SupportTicketReplyRecord>();
    for (const r of fsList) map.set(r.id, r);
    for (const r of serverList) map.set(r.id, r);
    return Array.from(map.values()).sort(
      (a, b) => timestampToMillis(a.createdAt) - timestampToMillis(b.createdAt)
    );
  };

  const openTicketModal = async (ticket: SupportTicketRecord) => {
    setActiveTicket(ticket);
    setNextStatusDraft(ticket.status);
    setReplyMessage('');
    setIsInternalNote(false);
    setLoadingReplies(true);
    try {
      const list = await loadMergedReplies(ticket.id);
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
      const cleanMessage = replyMessage.trim();
      const nextStatus = isInternalNote ? undefined : nextStatusDraft;
      let savedOnServer = false;
      try {
        await addAdminTicketReplyApi(activeTicket.id, {
          message: cleanMessage,
          isInternal: isInternalNote,
          nextStatus,
        });
        savedOnServer = true;
      } catch (err) {
        if (!hasVerifiedFirebaseClientSession()) throw err;
      }

      await addTicketReply({
        ticketId: activeTicket.id,
        authorUid: session.uid,
        authorEmail: session.email,
        authorName: ADMIN_ROLE_LABELS[session.role],
        authorRole: session.role,
        message: cleanMessage,
        isInternal: isInternalNote,
        nextStatus,
      }).catch((err) => {
        if (!savedOnServer) throw err;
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
      }).catch(() => {});
      setReplyMessage('');
      const refreshed = await loadMergedReplies(activeTicket.id);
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
      let savedOnServer = false;
      try {
        await updateAdminTicketApi(ticketId, patch);
        savedOnServer = true;
      } catch (err) {
        if (!hasVerifiedFirebaseClientSession()) throw err;
      }
      await updateSupportTicketAdmin(ticketId, patch).catch((err) => {
        if (!savedOnServer) throw err;
      });
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'ticket.updated',
        targetType: 'supportTicket',
        targetId: ticketId,
        summary: `Updated ticket metadata: ${JSON.stringify(patch)}`,
      }).catch(() => {});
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
      let savedOnServer = false;
      try {
        await updateAdminContactStatusApi(inq.id, next);
        savedOnServer = true;
      } catch (err) {
        if (!hasVerifiedFirebaseClientSession()) throw err;
      }
      await updateContactSubmissionStatusAdmin(inq.id, next).catch((err) => {
        if (!savedOnServer) throw err;
      });
      await onRefresh();
      onToast('success', `Marked inquiry from ${inq.email} as ${next}.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to update inquiry.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-xl bg-white dark:bg-[#151F35] border border-[#E4E8F0] dark:border-[#293650] gap-1">
          <MpButton
            variant={tab === 'tickets' ? 'primary' : 'ghost'}
            size="sm"
            onClick={() => setTab('tickets')}
          >
            Support Tickets ({tickets.length})
          </MpButton>
          <MpButton
            variant={tab === 'inquiries' ? 'primary' : 'ghost'}
            size="sm"
            onClick={() => setTab('inquiries')}
          >
            Public Contact Inquiries ({inquiries.length})
          </MpButton>
        </div>
      </div>

      {tab === 'tickets' ? (
        <>
          <MpCard className="p-4 flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-[#8791A3] dark:text-[#75819A] absolute left-3 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search tickets by subject, customer email, or category..."
                className={`${MP_INPUT_CLASS} pl-9 pr-3 py-2 text-xs`}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | TicketStatus)}
                className={`${MP_SELECT_CLASS} text-xs`}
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
                className={`${MP_SELECT_CLASS} text-xs`}
              >
                <option value="all">All Priorities</option>
                <option value="Urgent">Urgent</option>
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </div>
          </MpCard>

          {filteredTickets.length === 0 ? (
            <AdminEmptyState
              title="No Support Tickets Found"
              description="Customer tickets opened inside Dashboard Settings -> Support Tickets appear here in real time."
            />
          ) : (
            <MpCard className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#E4E8F0] dark:border-[#293650] bg-[#F0F2FA] dark:bg-[#1B2740] text-[#596579] dark:text-[#A7B1C5]">
                      <th className="py-3 px-4 font-semibold">Subject / Category</th>
                      <th className="py-3 px-4 font-semibold">Customer</th>
                      <th className="py-3 px-4 font-semibold">Priority</th>
                      <th className="py-3 px-4 font-semibold">Status</th>
                      <th className="py-3 px-4 font-semibold">Assigned</th>
                      <th className="py-3 px-4 font-semibold text-right">Updated</th>
                      <th className="py-3 px-4 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E8F0] dark:divide-[#293650]">
                    {filteredTickets.map((t) => (
                      <tr key={t.id} className="hover:bg-[#F0F2FA]/70 dark:hover:bg-[#1B2740]/70 transition-colors">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-[#172033] dark:text-[#F8FAFC]">{t.subject}</div>
                          <div className="text-[11px] font-mono text-[#596579] dark:text-[#A7B1C5]">{t.category}</div>
                        </td>
                        <td className="py-3 px-4 font-mono text-[#172033] dark:text-[#F8FAFC]">{t.userEmail}</td>
                        <td className="py-3 px-4">
                          <MpBadge
                            tone={
                              t.priority === 'Urgent'
                                ? 'black'
                                : t.priority === 'High'
                                  ? 'dark'
                                  : 'soft'
                            }
                          >
                            {t.priority}
                          </MpBadge>
                        </td>
                        <td className="py-3 px-4">
                          <MpBadge
                            tone={
                              t.status === 'Resolved' || t.status === 'Closed' ? 'soft' : 'outline'
                            }
                          >
                            {t.status}
                          </MpBadge>
                        </td>
                        <td className="py-3 px-4 font-mono text-[#596579] dark:text-[#A7B1C5]">
                          {t.assignedAdminEmail || 'Unassigned'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-[#596579] dark:text-[#A7B1C5] whitespace-nowrap">
                          {formatDateTime(timestampToMillis(t.updatedAt))}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <MpButton
                            variant="secondary"
                            size="xs"
                            onClick={() => void openTicketModal(t)}
                          >
                            <MessageSquare className="w-3 h-3" />
                            <span>Open Thread</span>
                          </MpButton>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </MpCard>
          )}
        </>
      ) : inquiries.length === 0 ? (
        <AdminEmptyState
          title="No Public Contact Inquiries"
          description="Messages submitted from the public Contact page are listed here."
        />
      ) : (
        <MpCard className="divide-y divide-[#E4E8F0] dark:divide-[#293650]">
          {inquiries.map((inq) => (
            <div
              key={inq.id}
              className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4 text-xs"
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-sm text-[#172033] dark:text-[#F8FAFC]">{inq.subject}</span>
                  <MpBadge tone={inq.status === 'new' ? 'black' : 'soft'}>{inq.status}</MpBadge>
                </div>
                <div className="font-mono text-[#596579] dark:text-[#A7B1C5]">
                  {inq.name} &lt;{inq.email}&gt; · {formatDateTime(timestampToMillis(inq.createdAt))}
                </div>
                <p className="text-[#172033] dark:text-[#F8FAFC] leading-relaxed max-w-3xl">{inq.message}</p>
              </div>
              <MpButton
                variant="secondary"
                size="xs"
                onClick={() => void handleMarkInquiryReviewed(inq)}
              >
                {inq.status === 'new' ? 'Mark Reviewed' : 'Reopen'}
              </MpButton>
            </div>
          ))}
        </MpCard>
      )}

      {/* Ticket Thread Modal */}
      <MpModal
        open={Boolean(activeTicket)}
        onClose={() => setActiveTicket(null)}
        title={activeTicket?.subject}
        subtitle={
          activeTicket
            ? `${activeTicket.userName} (${activeTicket.userEmail}) · ${activeTicket.category}`
            : undefined
        }
        maxWidthClass="max-w-3xl"
      >
        {activeTicket && (
          <div className="p-6 space-y-5 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-[#F0F2FA] dark:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650]">
              <label className="space-y-1">
                <span className="text-[#596579] dark:text-[#A7B1C5] block font-medium">Status</span>
                <select
                  value={activeTicket.status}
                  onChange={(e) =>
                    void handleUpdateTicketMeta(activeTicket.id, {
                      status: e.target.value as TicketStatus,
                    })
                  }
                  className={`${MP_SELECT_CLASS} w-full py-1.5 text-xs`}
                >
                  <option value="Open">Open</option>
                  <option value="In Progress">In Progress</option>
                  <option value="Waiting for Customer">Waiting for Customer</option>
                  <option value="Resolved">Resolved</option>
                  <option value="Closed">Closed</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[#596579] dark:text-[#A7B1C5] block font-medium">Priority</span>
                <select
                  value={activeTicket.priority}
                  onChange={(e) =>
                    void handleUpdateTicketMeta(activeTicket.id, {
                      priority: e.target.value as TicketPriority,
                    })
                  }
                  className={`${MP_SELECT_CLASS} w-full py-1.5 text-xs`}
                >
                  <option value="Low">Low</option>
                  <option value="Medium">Medium</option>
                  <option value="High">High</option>
                  <option value="Urgent">Urgent</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[#596579] dark:text-[#A7B1C5] block font-medium">Assigned Staff</span>
                <select
                  value={activeTicket.assignedAdminUid || ''}
                  onChange={(e) => {
                    const adm = admins.find((a) => a.uid === e.target.value);
                    void handleUpdateTicketMeta(activeTicket.id, {
                      assignedAdminUid: adm?.uid || '',
                      assignedAdminEmail: adm?.email || '',
                    });
                  }}
                  className={`${MP_SELECT_CLASS} w-full py-1.5 text-xs`}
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

            <div className="p-4 rounded-xl bg-[#F0F2FA] dark:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650] space-y-1.5">
              <div className="text-[#596579] dark:text-[#A7B1C5] font-semibold">Original Customer Description</div>
              <p className="text-[#172033] dark:text-[#F8FAFC] whitespace-pre-wrap leading-relaxed">
                {activeTicket.description}
              </p>
            </div>

            <div className="space-y-3">
              <div className="font-semibold text-[#172033] dark:text-[#F8FAFC]">
                Conversation & Internal Notes ({replies.length})
              </div>
              {loadingReplies ? (
                <div className="text-[#8791A3] dark:text-[#75819A]">Loading thread...</div>
              ) : replies.length === 0 ? (
                <div className="text-[#8791A3] dark:text-[#75819A]">No replies yet.</div>
              ) : (
                replies.map((rep) => (
                  <div
                    key={rep.id}
                    className={`p-3.5 rounded-xl border space-y-1 ${
                      rep.isInternal
                        ? 'bg-amber-500/10 border-amber-500/35 border-dashed text-[#172033] dark:text-[#F8FAFC]'
                        : rep.authorRole === 'customer'
                          ? 'bg-white dark:bg-[#10182B] border-[#E4E8F0] dark:border-[#293650] text-[#172033] dark:text-[#F8FAFC]'
                          : 'bg-[#7C3AED]/10 dark:bg-[#8B5CF6]/15 border-[#7C3AED]/30 dark:border-[#8B5CF6]/35 text-[#172033] dark:text-[#F8FAFC]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">
                        {rep.authorName} ({rep.authorEmail})
                        {rep.isInternal && (
                          <span className="ml-2 font-mono text-[11px] text-amber-600 dark:text-amber-400">
                            [Internal Note]
                          </span>
                        )}
                      </span>
                      <span className="font-mono text-[#8791A3] dark:text-[#75819A]">
                        {formatDateTime(timestampToMillis(rep.createdAt))}
                      </span>
                    </div>
                    <p className="whitespace-pre-wrap leading-relaxed">{rep.message}</p>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={handleSendReply} className="space-y-3 pt-3 border-t border-[#E4E8F0] dark:border-[#293650]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-2 cursor-pointer text-[#172033] dark:text-[#F8FAFC] font-medium">
                  <input
                    type="checkbox"
                    checked={isInternalNote}
                    onChange={(e) => setIsInternalNote(e.target.checked)}
                    className="h-4 w-4 rounded border-[#E4E8F0] dark:border-[#293650] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                  />
                  <span>Internal Admin Note (hidden from customer)</span>
                </label>
                {!isInternalNote && (
                  <select
                    value={nextStatusDraft}
                    onChange={(e) => setNextStatusDraft(e.target.value as TicketStatus)}
                    className={`${MP_SELECT_CLASS} py-1.5 text-xs`}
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
                className={`${MP_INPUT_CLASS} py-2 text-xs`}
              />

              <div className="flex justify-end">
                <MpButton
                  type="submit"
                  variant={isInternalNote ? 'outline' : 'primary'}
                  size="sm"
                  loading={sendingReply}
                >
                  {!sendingReply && <Send className="w-3.5 h-3.5" />}
                  <span>{isInternalNote ? 'Save Internal Note' : 'Send Reply'}</span>
                </MpButton>
              </div>
            </form>
          </div>
        )}
      </MpModal>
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
      const saved = await saveAdminCouponApi(newRec as unknown as Partial<CouponCodeRecord>);
      await saveCouponAdmin({ ...newRec, id: saved.id }).catch(() => {});
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'coupon.created',
        targetType: 'coupon',
        targetId: saved.id,
        summary: `Created coupon ${cleanCode} (${discountValue}${
          discountType === 'percentage' ? '%' : ' INR'
        } off)`,
      }).catch(() => {});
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
      await saveAdminCouponApi(updated);
      await saveCouponAdmin({ ...updated, isNew: false }).catch(() => {});
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: updated.active ? 'coupon.enabled' : 'coupon.disabled',
        targetType: 'coupon',
        targetId: c.id,
        summary: `${updated.active ? 'Enabled' : 'Disabled'} coupon ${c.code}`,
      }).catch(() => {});
      onToast('success', `Coupon ${c.code} ${updated.active ? 'enabled' : 'disabled'}.`);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to update coupon.');
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    try {
      let deletedOnServer = false;
      try {
        await deleteAdminCouponApi(confirmDelete.id);
        deletedOnServer = true;
      } catch (err) {
        if (!hasVerifiedFirebaseClientSession()) throw err;
      }
      await deleteCouponAdmin(confirmDelete.id).catch((err) => {
        if (!deletedOnServer) throw err;
      });
      await syncCouponsOnServer(coupons.filter((c) => c.id !== confirmDelete.id)).catch(() => {});
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'coupon.deleted',
        targetType: 'coupon',
        targetId: confirmDelete.id,
        summary: `Deleted coupon ${confirmDelete.code}`,
      }).catch(() => {});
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
        <MpCard className="lg:col-span-2 p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Tag className="w-4 h-4 text-[#172033] dark:text-[#F8FAFC]" />
            <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">Create Discount Coupon</h3>
          </div>
          <form onSubmit={handleCreateCoupon} className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="CODE e.g. LAUNCH25"
                className={`${MP_INPUT_CLASS} py-2 text-xs font-mono uppercase`}
              />
              <select
                value={discountType}
                onChange={(e) => setDiscountType(e.target.value as 'percentage' | 'fixed')}
                className={`${MP_SELECT_CLASS} text-xs`}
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
                className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="space-y-1">
                <span className="text-[#596579] dark:text-[#A7B1C5] block">Min Purchase (INR)</span>
                <input
                  type="number"
                  min={0}
                  value={minPurchaseInr}
                  onChange={(e) => setMinPurchaseInr(Math.max(0, Number(e.target.value) || 0))}
                  className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#596579] dark:text-[#A7B1C5] block">Max Redemptions</span>
                <input
                  type="number"
                  min={1}
                  value={maxRedemptions}
                  onChange={(e) => setMaxRedemptions(Math.max(1, Number(e.target.value) || 1))}
                  className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#596579] dark:text-[#A7B1C5] block">Expiry Date</span>
                <input
                  type="date"
                  required
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                  className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
                />
              </label>
            </div>

            {plans.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-[#596579] dark:text-[#A7B1C5] block">
                  Applicable Plans (leave empty for all paid plans)
                </span>
                <div className="flex flex-wrap gap-3 p-3 rounded-lg bg-[#F0F2FA] dark:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650]">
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
                        className="h-3.5 w-3.5 rounded border-[#E4E8F0] dark:border-[#293650] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                      />
                      <span className="text-[#172033] dark:text-[#F8FAFC]">{p.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end">
              <MpButton type="submit" variant="primary" size="sm" loading={saving}>
                {!saving && <Plus className="w-3.5 h-3.5" />}
                <span>Create Coupon</span>
              </MpButton>
            </div>
          </form>
        </MpCard>

        {/* Backend Coupon Validation Probe */}
        <MpCard className="p-5 space-y-4">
          <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">Test Backend Coupon Validation</h3>
          <form onSubmit={handleValidateTest} className="space-y-3 text-xs">
            <input
              type="text"
              value={testCode}
              onChange={(e) => setTestCode(e.target.value.toUpperCase())}
              placeholder="Coupon code"
              className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
            />
            <select
              value={testPlanId}
              onChange={(e) => setTestPlanId(e.target.value)}
              className={`${MP_SELECT_CLASS} w-full text-xs`}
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
              className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
            />
            <MpButton type="submit" variant="secondary" size="sm" fullWidth>
              Validate via /api/coupons/validate
            </MpButton>
            {testOutcome && (
              <div className="p-3 rounded-lg bg-[#F0F2FA] dark:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650] font-mono text-[#172033] dark:text-[#F8FAFC]">
                {testOutcome}
              </div>
            )}
          </form>
        </MpCard>
      </div>

      {/* Coupons Table */}
      <MpCard className="overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E4E8F0] dark:border-[#293650]">
          <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
            Active & Archived Coupons ({coupons.length})
          </h3>
        </div>
        {coupons.length === 0 ? (
          <div className="p-6 text-xs text-[#8791A3] dark:text-[#75819A]">No promotional coupons created yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E4E8F0] dark:border-[#293650] bg-[#F0F2FA] dark:bg-[#1B2740] text-[#596579] dark:text-[#A7B1C5]">
                  <th className="py-3 px-4 font-semibold">Code</th>
                  <th className="py-3 px-4 font-semibold">Discount</th>
                  <th className="py-3 px-4 font-semibold">Redemptions</th>
                  <th className="py-3 px-4 font-semibold">Expires</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E8F0] dark:divide-[#293650]">
                {coupons.map((c) => (
                  <tr key={c.id} className="hover:bg-[#F0F2FA]/70 dark:hover:bg-[#1B2740]/70 transition-colors">
                    <td className="py-3 px-4 font-mono font-semibold text-[#172033] dark:text-[#F8FAFC]">{c.code}</td>
                    <td className="py-3 px-4 font-mono text-[#172033] dark:text-[#F8FAFC]">
                      {c.discountType === 'percentage'
                        ? `${c.discountValue}% off`
                        : `${formatInr(c.discountValue)} off`}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-[#596579] dark:text-[#A7B1C5]">
                      {c.redemptionCount} / {c.maxRedemptions}
                    </td>
                    <td className="py-3 px-4 font-mono text-[#596579] dark:text-[#A7B1C5]">
                      {c.expiresAt ? c.expiresAt.slice(0, 10) : '—'}
                    </td>
                    <td className="py-3 px-4">
                      <MpBadge tone={c.active ? 'black' : 'outline'}>
                        {c.active ? 'Active' : 'Inactive'}
                      </MpBadge>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <MpButton
                          variant="secondary"
                          size="xs"
                          onClick={() => void handleToggleActive(c)}
                        >
                          {c.active ? 'Disable' : 'Enable'}
                        </MpButton>
                        <MpButton
                          variant="ghost"
                          size="xs"
                          onClick={() => setConfirmDelete(c)}
                          aria-label={`Delete ${c.code}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </MpButton>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </MpCard>

      {redemptions.length > 0 && (
        <MpCard className="overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E4E8F0] dark:border-[#293650]">
            <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
              Redemption History ({redemptions.length})
            </h3>
          </div>
          <div className="divide-y divide-[#E4E8F0] dark:divide-[#293650] text-xs">
            {redemptions.map((r) => (
              <div key={r.id} className="px-5 py-3 flex items-center justify-between gap-2">
                <div>
                  <span className="font-mono font-semibold text-[#172033] dark:text-[#F8FAFC]">{r.code}</span> ·{' '}
                  <span className="font-mono text-[#596579] dark:text-[#A7B1C5]">{r.userEmail}</span>
                </div>
                <div className="font-mono text-[#596579] dark:text-[#A7B1C5]">
                  Saved {formatInr(r.discountAppliedInr)} · {formatDateTime(timestampToMillis(r.createdAt))}
                </div>
              </div>
            ))}
          </div>
        </MpCard>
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
      const payload = {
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
      };
      const saved = await saveAdminAnnouncementApi(payload);
      await saveAnnouncementAdmin({ ...payload, id: saved.id, isNew: true }).catch(() => {});
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'announcement.created',
        targetType: 'announcement',
        targetId: saved.id,
        summary: `Created announcement "${title.trim()}" (${status}, target=${targetType})`,
      }).catch(() => {});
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
      const updated = { ...ann, status: nextStatus };
      await saveAdminAnnouncementApi(updated);
      await saveAnnouncementAdmin({ ...updated, isNew: false }).catch(() => {});
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: `announcement.${nextStatus}`,
        targetType: 'announcement',
        targetId: ann.id,
        summary: `Marked announcement "${ann.title}" as ${nextStatus}`,
      }).catch(() => {});
      onToast('success', `Announcement marked ${nextStatus}.`);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to update announcement.');
    }
  };

  const handleDelete = async (ann: AnnouncementRecord) => {
    try {
      let deletedOnServer = false;
      try {
        await deleteAdminAnnouncementApi(ann.id);
        deletedOnServer = true;
      } catch (err) {
        if (!hasVerifiedFirebaseClientSession()) throw err;
      }
      await deleteAnnouncementAdmin(ann.id).catch((err) => {
        if (!deletedOnServer) throw err;
      });
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'announcement.deleted',
        targetType: 'announcement',
        targetId: ann.id,
        summary: `Deleted announcement "${ann.title}"`,
      }).catch(() => {});
      onToast('success', 'Announcement removed.');
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to delete announcement.');
    }
  };

  return (
    <div className="space-y-6">
      <MpCard className="p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Megaphone className="w-4 h-4 text-[#172033] dark:text-[#F8FAFC]" />
          <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">Publish Platform Announcement</h3>
        </div>
        <form onSubmit={handlePublish} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Announcement title (e.g. Scheduled TLS Engine Upgrade)"
              className={`${MP_INPUT_CLASS} sm:col-span-2 py-2 text-xs`}
            />
            <select
              value={severity}
              onChange={(e) => setSeverity(e.target.value as AnnouncementRecord['severity'])}
              className={`${MP_SELECT_CLASS} text-xs`}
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
            className={`${MP_INPUT_CLASS} py-2 text-xs`}
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="space-y-1">
              <span className="text-[#596579] dark:text-[#A7B1C5] block">Audience Target</span>
              <select
                value={targetType}
                onChange={(e) => setTargetType(e.target.value as AnnouncementRecord['targetType'])}
                className={`${MP_SELECT_CLASS} w-full text-xs`}
              >
                <option value="all">All Users</option>
                <option value="plans">Specific Plans</option>
                <option value="users">Specific Users</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[#596579] dark:text-[#A7B1C5] block">Initial Status</span>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as AnnouncementRecord['status'])}
                className={`${MP_SELECT_CLASS} w-full text-xs`}
              >
                <option value="published">Publish Immediately</option>
                <option value="draft">Save as Draft</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[#596579] dark:text-[#A7B1C5] block">Auto-Expire Date (optional)</span>
              <input
                type="date"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
              />
            </label>
          </div>

          {targetType === 'plans' && (
            <div className="flex flex-wrap gap-3 p-3 rounded-lg bg-[#F0F2FA] dark:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650]">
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
                    className="h-3.5 w-3.5 rounded border-[#E4E8F0] dark:border-[#293650] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                  />
                  <span className="text-[#172033] dark:text-[#F8FAFC]">{p.name}</span>
                </label>
              ))}
            </div>
          )}

          {targetType === 'users' && (
            <div className="max-h-32 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 p-3 rounded-lg bg-[#F0F2FA] dark:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650]">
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
                    className="h-3.5 w-3.5 rounded border-[#E4E8F0] dark:border-[#293650] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                  />
                  <span className="font-mono text-[#172033] dark:text-[#F8FAFC] truncate">{u.email}</span>
                </label>
              ))}
            </div>
          )}

          <div className="flex justify-end">
            <MpButton type="submit" variant="primary" size="sm" loading={saving}>
              Save Announcement
            </MpButton>
          </div>
        </form>
      </MpCard>

      <MpCard className="overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E4E8F0] dark:border-[#293650]">
          <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
            Announcements ({announcements.length})
          </h3>
        </div>
        {announcements.length === 0 ? (
          <div className="p-6 text-xs text-[#8791A3] dark:text-[#75819A]">No announcements published yet.</div>
        ) : (
          <div className="divide-y divide-[#E4E8F0] dark:divide-[#293650] text-xs">
            {announcements.map((a) => (
              <div key={a.id} className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">{a.title}</span>
                    <MpBadge tone={a.severity === 'critical' ? 'black' : 'soft'}>
                      {a.severity}
                    </MpBadge>
                    <MpBadge tone={a.status === 'published' ? 'dark' : 'outline'}>
                      {a.status}
                    </MpBadge>
                  </div>
                  <p className="text-[#172033] dark:text-[#F8FAFC] leading-relaxed">{a.message}</p>
                  <div className="font-mono text-[#8791A3] dark:text-[#75819A]">
                    Target: {a.targetType} · By {a.createdByEmail}
                    {a.expiresAt ? ` · Expires ${a.expiresAt.slice(0, 10)}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {a.status !== 'published' ? (
                    <MpButton
                      variant="primary"
                      size="xs"
                      onClick={() => void handleStatusChange(a, 'published')}
                    >
                      Publish
                    </MpButton>
                  ) : (
                    <MpButton
                      variant="secondary"
                      size="xs"
                      onClick={() => void handleStatusChange(a, 'expired')}
                    >
                      Expire
                    </MpButton>
                  )}
                  <MpButton
                    variant="ghost"
                    size="xs"
                    onClick={() => void handleDelete(a)}
                    aria-label={`Delete ${a.title}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </MpButton>
                </div>
              </div>
            ))}
          </div>
        )}
      </MpCard>
    </div>
  );
}
