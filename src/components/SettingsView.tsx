import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  Database,
  Globe,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  Server,
  Shield,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { fetchAdminAuthStatus } from '../lib/adminApiClient.ts';
import {
  addTicketReply,
  createSupportTicket,
  fetchTicketReplies,
  subscribeMySupportTickets,
  updateSupportTicketAdmin,
} from '../lib/adminStore.ts';
import {
  addMyMonitoredWebsite,
  createMyTicketApi,
  deleteMyMonitoredWebsite,
  fetchMyMonitoredWebsites,
  fetchMyTicketRepliesApi,
  fetchMyTicketsApi,
  fetchSystemStatus,
  replyMyTicketApi,
  updateMyTicketStatusApi,
} from '../lib/apiClient.ts';
import { auth, testFirestoreConnection } from '../lib/firebase.ts';
import {
  addAuthorizedTarget,
  removeAuthorizedTarget,
  timestampToMillis,
} from '../lib/firestoreStore.ts';
import { formatSubscriptionStatusLabel } from '../shared/subscriptionPlans.ts';
import type {
  ApiUsageSummary,
  AuthorizedTarget,
  EntitlementSnapshot,
  MonitoredWebsiteRecord,
  SupportTicketRecord,
  SupportTicketReplyRecord,
  SystemSettingsStatus,
  TicketPriority,
  UserSubscriptionRecord,
} from '../shared/types.ts';
import { PremiumBadge } from './PremiumBadge.tsx';
import {
  MP_INPUT_CLASS,
  MP_SELECT_CLASS,
  MpBadge,
  MpButton,
  MpCard,
  MpModal,
  MpSkeleton,
} from './ui/MonochromePrimitives.tsx';

const ROOT_ADMIN_EMAIL = 'sahil265064@gmail.com';

interface SettingsViewProps {
  userId: string;
  userEmail?: string | null;
  userName?: string | null;
  apiUsage: ApiUsageSummary | null;
  authorizedTargets: AuthorizedTarget[];
  subscription?: UserSubscriptionRecord | null;
  entitlement?: EntitlementSnapshot | null;
  onRefreshEntitlement?: () => Promise<void>;
  onOpenAdminPortal?: () => void;
  onViewPlans?: () => void;
}

export function SettingsView({
  userId,
  userEmail,
  userName,
  apiUsage,
  authorizedTargets,
  subscription = null,
  entitlement = null,
  onRefreshEntitlement,
  onOpenAdminPortal,
  onViewPlans,
}: SettingsViewProps) {
  const [status, setStatus] = useState<SystemSettingsStatus | null>(null);
  const [dbStatus, setDbStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [probing, setProbing] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [newTarget, setNewTarget] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [attestOwned, setAttestOwned] = useState(false);
  const [targetError, setTargetError] = useState<string | null>(null);
  const [addingTarget, setAddingTarget] = useState(false);

  const [hasAdminAccess, setHasAdminAccess] = useState(
    (userEmail || '').toLowerCase() === ROOT_ADMIN_EMAIL
  );

  // Monitored Websites State
  const [monitoredSites, setMonitoredSites] = useState<MonitoredWebsiteRecord[]>([]);
  const [siteDomain, setSiteDomain] = useState('');
  const [siteLabel, setSiteLabel] = useState('');
  const [siteSchedule, setSiteSchedule] =
    useState<MonitoredWebsiteRecord['scheduleFrequency']>('daily');
  const [addingSite, setAddingSite] = useState(false);
  const [siteNotice, setSiteNotice] = useState<string | null>(null);

  // Support Tickets State
  const [tickets, setTickets] = useState<SupportTicketRecord[]>([]);
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketCategory, setTicketCategory] =
    useState<SupportTicketRecord['category']>('Technical');
  const [ticketPriority, setTicketPriority] = useState<TicketPriority>('Medium');
  const [ticketDescription, setTicketDescription] = useState('');
  const [creatingTicket, setCreatingTicket] = useState(false);
  const [ticketNotice, setTicketNotice] = useState<string | null>(null);

  const [activeTicket, setActiveTicket] = useState<SupportTicketRecord | null>(null);
  const [ticketReplies, setTicketReplies] = useState<SupportTicketReplyRecord[]>([]);
  const [loadingReplies, setLoadingReplies] = useState(false);
  const [replyDraft, setReplyDraft] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  const loadStatus = async (probe = false) => {
    if (probe) setProbing(true);
    else setLoadingStatus(true);
    setStatusError(null);
    try {
      const [sys, dbRes] = await Promise.all([
        fetchSystemStatus(probe),
        auth.currentUser
          ? testFirestoreConnection()
          : Promise.resolve({
              ok: true,
              message: 'Cookie-authenticated session active (server persistence enabled).',
            }),
      ]);
      setStatus(sys);
      setDbStatus({ ok: dbRes.ok, message: dbRes.message });
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Unable to fetch backend status.');
    } finally {
      setLoadingStatus(false);
      setProbing(false);
    }
  };

  useEffect(() => {
    void loadStatus(false);
  }, []);

  useEffect(() => {
    if ((userEmail || '').toLowerCase() === ROOT_ADMIN_EMAIL) {
      setHasAdminAccess(true);
    }
    void fetchAdminAuthStatus()
      .then((res) => {
        if (res.authorized) setHasAdminAccess(true);
      })
      .catch(() => {});
  }, [userEmail]);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    void fetchMyMonitoredWebsites()
      .then((res) => {
        if (active) setMonitoredSites(res.websites);
      })
      .catch(() => {});

    void fetchMyTicketsApi()
      .then((list) => {
        if (!active) return;
        setTickets((prev) => {
          const map = new Map<string, SupportTicketRecord>();
          for (const t of prev) map.set(t.id, t);
          for (const t of list) map.set(t.id, t);
          return Array.from(map.values()).sort(
            (a, b) => timestampToMillis(b.updatedAt) - timestampToMillis(a.updatedAt)
          );
        });
      })
      .catch(() => {});

    if (!auth.currentUser) {
      return () => {
        active = false;
      };
    }

    const unsubTickets = subscribeMySupportTickets(
      userId,
      (list) => {
        setTickets((prev) => {
          const map = new Map<string, SupportTicketRecord>();
          for (const t of prev) map.set(t.id, t);
          for (const t of list) map.set(t.id, t);
          const merged = Array.from(map.values()).sort(
            (a, b) => timestampToMillis(b.updatedAt) - timestampToMillis(a.updatedAt)
          );
          setActiveTicket((curr) => (curr ? merged.find((t) => t.id === curr.id) ?? curr : null));
          return merged;
        });
      },
      () => {}
    );
    return () => {
      active = false;
      unsubTickets();
    };
  }, [userId]);

  const handleAddMonitoredSite = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = siteDomain.trim().replace(/^https?:\/\//i, '').split('/')[0].toLowerCase();
    if (!clean) {
      setSiteNotice('Enter a valid domain name (e.g. example.com).');
      return;
    }
    setAddingSite(true);
    setSiteNotice(null);
    try {
      const created = await addMyMonitoredWebsite({
        domain: clean,
        label: siteLabel.trim() || clean,
        scheduleFrequency: siteSchedule,
      });
      setMonitoredSites((prev) => [created, ...prev]);
      setSiteDomain('');
      setSiteLabel('');
      setSiteNotice(`Registered ${clean} for ${siteSchedule} monitoring.`);
      await onRefreshEntitlement?.();
    } catch (err) {
      setSiteNotice(err instanceof Error ? err.message : 'Unable to register monitored website.');
    } finally {
      setAddingSite(false);
    }
  };

  const handleDeleteMonitoredSite = async (siteId: string) => {
    setSiteNotice(null);
    try {
      await deleteMyMonitoredWebsite(siteId);
      setMonitoredSites((prev) => prev.filter((s) => s.id !== siteId));
      await onRefreshEntitlement?.();
    } catch (err) {
      setSiteNotice(err instanceof Error ? err.message : 'Unable to remove monitored website.');
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticketSubject.trim() || !ticketDescription.trim()) return;
    setCreatingTicket(true);
    setTicketNotice(null);
    try {
      const created = await createMyTicketApi({
        subject: ticketSubject.trim(),
        category: ticketCategory,
        priority: ticketPriority,
        description: ticketDescription.trim(),
      });
      if (auth.currentUser) {
        void createSupportTicket({
          userId,
          userEmail: userEmail || 'customer@meshpilot.io',
          userName: userName || userEmail?.split('@')[0] || 'Customer',
          subject: ticketSubject.trim(),
          category: ticketCategory,
          priority: ticketPriority,
          description: ticketDescription.trim(),
        }).catch(() => {});
      }
      setTickets((prev) => [created, ...prev.filter((t) => t.id !== created.id)]);
      setTicketSubject('');
      setTicketDescription('');
      setTicketNotice('Support ticket opened. Our team will respond in this thread.');
    } catch (err) {
      setTicketNotice(err instanceof Error ? err.message : 'Unable to open support ticket.');
    } finally {
      setCreatingTicket(false);
    }
  };

  const handleOpenTicket = async (t: SupportTicketRecord) => {
    setActiveTicket(t);
    setReplyDraft('');
    setLoadingReplies(true);
    try {
      const [serverList, fsList] = await Promise.all([
        fetchMyTicketRepliesApi(t.id).catch(() => []),
        auth.currentUser ? fetchTicketReplies(t.id, true).catch(() => []) : Promise.resolve([]),
      ]);
      const combined = new Map<string, SupportTicketReplyRecord>();
      for (const r of fsList) combined.set(r.id, r);
      for (const r of serverList) combined.set(r.id, r);
      setTicketReplies(
        Array.from(combined.values()).sort(
          (a, b) => timestampToMillis(a.createdAt) - timestampToMillis(b.createdAt)
        )
      );
    } catch {
      setTicketReplies([]);
    } finally {
      setLoadingReplies(false);
    }
  };

  const handleSendCustomerReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTicket || !replyDraft.trim()) return;
    setSendingReply(true);
    try {
      const msg = replyDraft.trim();
      const res = await replyMyTicketApi(activeTicket.id, msg);
      if (auth.currentUser) {
        void addTicketReply({
          ticketId: activeTicket.id,
          authorUid: userId,
          authorEmail: userEmail || 'customer@meshpilot.io',
          authorName: userName || userEmail?.split('@')[0] || 'Customer',
          authorRole: 'customer',
          message: msg,
          isInternal: false,
          nextStatus: activeTicket.status === 'Closed' ? 'Open' : undefined,
        }).catch(() => {});
      }
      setReplyDraft('');
      setActiveTicket(res.ticket);
      setTickets((prev) => prev.map((item) => (item.id === res.ticket.id ? res.ticket : item)));
      setTicketReplies((prev) => [...prev.filter((r) => r.id !== res.reply.id), res.reply]);
    } catch (err) {
      setTicketNotice(err instanceof Error ? err.message : 'Unable to send reply.');
    } finally {
      setSendingReply(false);
    }
  };

  const handleToggleCloseTicket = async (t: SupportTicketRecord) => {
    const nextStatus = t.status === 'Closed' ? 'Open' : 'Closed';
    try {
      const updated = await updateMyTicketStatusApi(t.id, nextStatus);
      if (auth.currentUser) {
        void updateSupportTicketAdmin(t.id, { status: nextStatus }).catch(() => {});
      }
      setTickets((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setActiveTicket((curr) => (curr && curr.id === updated.id ? updated : curr));
    } catch (err) {
      setTicketNotice(err instanceof Error ? err.message : 'Unable to update ticket status.');
    }
  };

  const handleAddTarget = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newTarget.trim().replace(/^https?:\/\//i, '').split('/')[0];
    if (!cleaned) {
      setTargetError('Enter a valid domain name or public IP address.');
      return;
    }
    if (!attestOwned) {
      setTargetError('You must attest ownership or authorized permission to add a target.');
      return;
    }
    setAddingTarget(true);
    setTargetError(null);
    try {
      await addAuthorizedTarget(userId, cleaned, newLabel.trim() || cleaned);
      setNewTarget('');
      setNewLabel('');
      setAttestOwned(false);
    } catch (err) {
      setTargetError(err instanceof Error ? err.message : 'Failed to save authorized target.');
    } finally {
      setAddingTarget(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Connection & Health Status */}
      <MpCard className="p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-black">
              System Health & API Connectivity
            </h2>
            <p className="text-xs text-[#666666] mt-0.5">
              Live status of backend services, Geekflare integration, and Firestore persistence
            </p>
          </div>
          <MpButton
            type="button"
            variant="outline"
            size="xs"
            loading={probing}
            disabled={loadingStatus}
            onClick={() => void loadStatus(true)}
          >
            {!probing && <RefreshCw className="w-3.5 h-3.5" />}
            <span>Test Live API Connection</span>
          </MpButton>
        </div>

        {statusError && (
          <div className="p-3.5 rounded-lg bg-[#F7F7F7] border border-black text-xs text-[#111111]">
            {statusError}
          </div>
        )}

        {loadingStatus && !status ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <MpSkeleton className="h-24" />
            <MpSkeleton className="h-24" />
            <MpSkeleton className="h-24" />
          </div>
        ) : status ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] space-y-2">
              <div className="flex items-center gap-2 text-xs text-[#666666]">
                <Server className="w-3.5 h-3.5 text-[#888888]" />
                <span>Backend Server</span>
              </div>
              <div className="flex items-center gap-2 text-sm font-semibold text-black">
                <CheckCircle2 className="w-4 h-4" />
                <span>Healthy & Authenticated</span>
              </div>
              <div className="text-xs text-[#888888] font-mono tabular-nums">
                {new Date(status.serverTimestamp).toLocaleTimeString()}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] space-y-2">
              <div className="flex items-center gap-2 text-xs text-[#666666]">
                <ShieldCheck className="w-3.5 h-3.5 text-[#888888]" />
                <span>Geekflare API Key</span>
              </div>
              {status.geekflareConfigured ? (
                <div className="flex items-center gap-2 text-sm font-semibold text-black">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Configured ({status.geekflareMaskedKey})</span>
                </div>
              ) : (
                <div className="flex items-center gap-2 text-sm font-semibold text-[#666666]">
                  <XCircle className="w-4 h-4" />
                  <span>Not Configured in Secrets</span>
                </div>
              )}
              <div className="text-xs text-[#666666]">
                {status.geekflareReachabilityMessage ||
                  'Secret key remains strictly isolated on the backend server.'}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] space-y-2">
              <div className="flex items-center gap-2 text-xs text-[#666666]">
                <Database className="w-3.5 h-3.5 text-[#888888]" />
                <span>Database Connection</span>
              </div>
              <div
                className={`flex items-center gap-2 text-sm font-semibold ${
                  dbStatus?.ok ? 'text-black' : 'text-[#666666]'
                }`}
              >
                {dbStatus?.ok ? (
                  <CheckCircle2 className="w-4 h-4" />
                ) : (
                  <XCircle className="w-4 h-4" />
                )}
                <span>{dbStatus?.ok ? 'Firestore Connected' : 'Firestore Offline'}</span>
              </div>
              <div className="text-xs text-[#666666]">
                {dbStatus?.message || 'Real-time scan persistence active'}
              </div>
            </div>
          </div>
        ) : null}
      </MpCard>

      {/* Application Limits & API Credit Usage */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <MpCard className="p-5 sm:p-6 space-y-4">
          <h3 className="text-sm font-semibold text-black">
            Scan Limits & Security Controls
          </h3>
          {status && (
            <div className="divide-y divide-[#E5E5E5] text-xs">
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#666666]">Standard Scan Rate Limit</span>
                <span className="font-mono text-black tabular-nums">
                  {status.rateLimits.standardPerMinute} requests / min
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#666666]">Open Port Scanner Rate Limit</span>
                <span className="font-mono text-black tabular-nums">
                  {status.rateLimits.portScanPerMinute} requests / min
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#666666]">Upstream Request Timeout</span>
                <span className="font-mono text-black tabular-nums">
                  {Math.round(status.rateLimits.requestTimeoutMs / 1000)}s
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#666666]">SSRF & Private IP Guard</span>
                <span className="text-black font-semibold">
                  {status.securityControls.ssrfProtection ? 'Enforced' : 'Disabled'}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#666666]">Firebase Token Verification</span>
                <span className="text-black font-semibold">
                  {status.securityControls.firebaseTokenVerification ? 'Enforced' : 'Disabled'}
                </span>
              </div>
            </div>
          )}
        </MpCard>

        <MpCard className="p-5 sm:p-6 space-y-4">
          <h3 className="text-sm font-semibold text-black">API Usage & Credit Tracking</h3>
          <div className="grid grid-cols-2 gap-4">
            <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5]">
              <div className="text-xs text-[#666666]">Total Scans Logged</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-black tabular-nums">
                {apiUsage?.totalScans ?? 0}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5]">
              <div className="text-xs text-[#666666]">Credits Consumed</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-black tabular-nums">
                {apiUsage?.totalCreditsUsed ?? 0}
              </div>
            </div>
          </div>
          <div className="text-xs text-[#666666] space-y-1">
            <div>
              Last Reported Remaining Credits:{' '}
              <span className="font-mono text-black tabular-nums">
                {apiUsage?.lastCreditsRemaining !== undefined
                  ? apiUsage.lastCreditsRemaining
                  : 'Reported when provider headers include balance'}
              </span>
            </div>
            <div>
              Most Recent Tool:{' '}
              <span className="font-mono text-black">
                {apiUsage?.lastTool || 'None executed yet'}
              </span>
            </div>
          </div>
        </MpCard>
      </div>

      {/* Authorized Targets Registry */}
      <MpCard className="p-5 sm:p-6 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-black">Authorized Target Registry</h3>
          <p className="text-xs text-[#666666] mt-0.5">
            Register domains or public IPs you own or have permission to test for quick selection in
            scanners.
          </p>
        </div>

        <form onSubmit={handleAddTarget} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              value={newTarget}
              onChange={(e) => setNewTarget(e.target.value)}
              placeholder="domain.com or public IP"
              className={`${MP_INPUT_CLASS} font-mono text-xs`}
            />
            <input
              type="text"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="Asset label (e.g. Production Edge)"
              className={`${MP_INPUT_CLASS} text-xs`}
            />
            <MpButton type="submit" variant="primary" size="sm" loading={addingTarget}>
              {!addingTarget && <Plus className="w-3.5 h-3.5" />}
              <span>{addingTarget ? 'Saving...' : 'Add Authorized Target'}</span>
            </MpButton>
          </div>

          <label className="flex items-center gap-2.5 text-xs text-[#444444] cursor-pointer">
            <input
              type="checkbox"
              checked={attestOwned}
              onChange={(e) => setAttestOwned(e.target.checked)}
              className="h-4 w-4 rounded border-[#CCCCCC] accent-black"
            />
            <span>
              I attest that I own or have explicit authorization to run diagnostic and security scans
              on this target.
            </span>
          </label>

          {targetError && <div className="text-xs text-black font-medium">{targetError}</div>}
        </form>

        {authorizedTargets.length > 0 && (
          <div className="divide-y divide-[#E5E5E5] border border-[#E5E5E5] rounded-xl bg-[#F7F7F7]">
            {authorizedTargets.map((item) => (
              <div
                key={item.id}
                className="px-4 py-3 flex items-center justify-between gap-4 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-mono text-black font-medium truncate">{item.target}</div>
                  <div className="text-[#666666] truncate">{item.label}</div>
                </div>
                <button
                  type="button"
                  onClick={() => void removeAuthorizedTarget(item.id)}
                  aria-label={`Remove ${item.target}`}
                  className="p-1.5 text-[#888888] hover:text-black rounded-md transition-colors shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </MpCard>

      {/* Active Plan & Subscription Status */}
      {(() => {
        const effectiveSub = entitlement?.subscription ?? subscription;
        return (
          <MpCard className="p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <CreditCard className="w-4 h-4 text-black" />
                <h3 className="text-sm font-semibold text-black">
                  Active Plan & Subscription Status
                </h3>
                <PremiumBadge badge={entitlement?.badge} size="sm" />
              </div>
              {onViewPlans && (
                <MpButton type="button" variant="outline" size="xs" onClick={onViewPlans}>
                  Manage Subscription & Billing
                </MpButton>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3.5 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5]">
                <div className="text-[#666666]">Current Tier</div>
                <div className="mt-1 font-semibold text-black">
                  {effectiveSub?.planName || 'Free'}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5]">
                <div className="text-[#666666]">Subscription Status</div>
                <div className="mt-1 font-semibold text-black">
                  {effectiveSub ? formatSubscriptionStatusLabel(effectiveSub.status) : 'Free'}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5]">
                <div className="text-[#666666]">Billing Cycle</div>
                <div className="mt-1 font-mono text-black">
                  {effectiveSub?.billingCycle || 'manual'}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5]">
                <div className="text-[#666666]">Expiry / Renewal Date</div>
                <div className="mt-1 font-mono text-black tabular-nums">
                  {(effectiveSub?.expiryDate || effectiveSub?.renewalDate || '').slice(0, 10) || '—'}
                </div>
              </div>
            </div>
          </MpCard>
        );
      })()}

      {/* Monitored Websites */}
      <MpCard className="p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-black" />
            <h3 className="text-sm font-semibold text-black">Monitored Websites & Schedules</h3>
          </div>
          {entitlement && (
            <span className="font-mono text-xs text-[#666666] tabular-nums">
              {monitoredSites.length} / {entitlement.features.monitoredWebsitesLimit} targets
            </span>
          )}
        </div>

        {entitlement && !entitlement.features.monitoringEnabled && (
          <div className="p-3.5 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] text-xs text-[#111111] flex flex-wrap items-center justify-between gap-2">
            <span>
              Automated website monitoring requires an active Starter, Pro, Business, or Agency
              subscription.
            </span>
            {onViewPlans && (
              <MpButton type="button" variant="primary" size="xs" onClick={onViewPlans}>
                Upgrade Plan
              </MpButton>
            )}
          </div>
        )}

        <form onSubmit={handleAddMonitoredSite} className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
          <input
            type="text"
            value={siteDomain}
            disabled={Boolean(entitlement && !entitlement.features.monitoringEnabled)}
            onChange={(e) => setSiteDomain(e.target.value)}
            placeholder="example.com"
            className={`${MP_INPUT_CLASS} font-mono text-xs`}
          />
          <input
            type="text"
            value={siteLabel}
            disabled={Boolean(entitlement && !entitlement.features.monitoringEnabled)}
            onChange={(e) => setSiteLabel(e.target.value)}
            placeholder="Environment label"
            className={`${MP_INPUT_CLASS} text-xs`}
          />
          <select
            value={siteSchedule}
            disabled={Boolean(entitlement && !entitlement.features.monitoringEnabled)}
            onChange={(e) =>
              setSiteSchedule(e.target.value as MonitoredWebsiteRecord['scheduleFrequency'])
            }
            className={`${MP_SELECT_CLASS} text-xs`}
          >
            <option value="manual">Schedule: Manual</option>
            <option value="hourly">Schedule: Hourly</option>
            <option value="daily">Schedule: Daily</option>
            <option value="weekly">Schedule: Weekly</option>
          </select>
          <MpButton
            type="submit"
            variant="primary"
            size="sm"
            loading={addingSite}
            disabled={Boolean(entitlement && !entitlement.features.monitoringEnabled)}
          >
            {!addingSite && <Plus className="w-3.5 h-3.5" />}
            <span>Register Website</span>
          </MpButton>
        </form>

        {siteNotice && <div className="text-xs text-black font-medium">{siteNotice}</div>}

        {monitoredSites.length > 0 && (
          <div className="divide-y divide-[#E5E5E5] border border-[#E5E5E5] rounded-xl bg-[#F7F7F7] text-xs">
            {monitoredSites.map((s) => (
              <div key={s.id} className="px-4 py-3 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="font-mono text-black font-medium truncate">{s.domain}</div>
                  <div className="text-[#666666] flex flex-wrap items-center gap-1.5 mt-0.5">
                    <span>
                      {s.label} · {s.scheduleFrequency} ·
                    </span>
                    <MpBadge tone={s.status === 'active' ? 'black' : 'outline'}>
                      {s.status}
                    </MpBadge>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteMonitoredSite(s.id)}
                  aria-label={`Remove ${s.domain}`}
                  className="p-1.5 text-[#888888] hover:text-black cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </MpCard>

      {/* Customer Support Tickets */}
      <MpCard className="p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-black" />
          <h3 className="text-sm font-semibold text-black">Support Tickets</h3>
        </div>

        <form onSubmit={handleCreateTicket} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={ticketSubject}
              onChange={(e) => setTicketSubject(e.target.value)}
              placeholder="Ticket subject"
              className={`${MP_INPUT_CLASS} text-xs`}
            />
            <select
              value={ticketCategory}
              onChange={(e) => setTicketCategory(e.target.value as SupportTicketRecord['category'])}
              className={`${MP_SELECT_CLASS} text-xs`}
            >
              <option value="Technical">Category: Technical</option>
              <option value="Billing">Category: Billing</option>
              <option value="Security">Category: Security</option>
              <option value="API">Category: API</option>
              <option value="Account">Category: Account</option>
            </select>
            <select
              value={ticketPriority}
              onChange={(e) => setTicketPriority(e.target.value as TicketPriority)}
              className={`${MP_SELECT_CLASS} text-xs`}
            >
              <option value="Low">Priority: Low</option>
              <option value="Medium">Priority: Medium</option>
              <option value="High">Priority: High</option>
              <option value="Urgent">Priority: Urgent</option>
            </select>
          </div>
          <textarea
            rows={2}
            required
            value={ticketDescription}
            onChange={(e) => setTicketDescription(e.target.value)}
            placeholder="Describe your diagnostic, account, or billing question..."
            className={`${MP_INPUT_CLASS} text-xs`}
          />
          <div className="flex items-center justify-between gap-3">
            <span className="text-[#111111] font-medium">{ticketNotice}</span>
            <MpButton type="submit" variant="primary" size="xs" loading={creatingTicket}>
              {!creatingTicket && <Plus className="w-3.5 h-3.5" />}
              <span>Open Support Ticket</span>
            </MpButton>
          </div>
        </form>

        {tickets.length > 0 && (
          <div className="divide-y divide-[#E5E5E5] border border-[#E5E5E5] rounded-xl bg-[#F7F7F7] text-xs">
            {tickets.map((t) => (
              <div
                key={t.id}
                className="px-4 py-3 flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <div className="font-semibold text-black">{t.subject}</div>
                  <div className="text-[#666666] flex flex-wrap items-center gap-2 mt-0.5">
                    <span>
                      {t.category} · Priority: {t.priority}
                    </span>
                    <MpBadge tone={t.status === 'Closed' ? 'outline' : 'black'}>
                      {t.status}
                    </MpBadge>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <MpButton
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => void handleOpenTicket(t)}
                  >
                    View Conversation
                  </MpButton>
                  <MpButton
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => void handleToggleCloseTicket(t)}
                  >
                    {t.status === 'Closed' ? 'Reopen' : 'Close'}
                  </MpButton>
                </div>
              </div>
            ))}
          </div>
        )}
      </MpCard>

      {hasAdminAccess && onOpenAdminPortal && (
        <div className="bg-black text-white border border-black rounded-xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Shield className="w-4 h-4 text-white" />
              <span>MeshPilot Administration Console</span>
            </div>
            <p className="text-xs text-[#CCCCCC]">
              Your account is authorized for the dedicated RBAC Super Admin & Admin Panel (`/admin`).
            </p>
          </div>
          <MpButton type="button" variant="inverted" size="sm" onClick={onOpenAdminPortal}>
            Open Admin Portal
          </MpButton>
        </div>
      )}

      {/* Customer Ticket Conversation Modal (Public Replies Only) */}
      <MpModal
        open={Boolean(activeTicket)}
        onClose={() => setActiveTicket(null)}
        title={activeTicket?.subject}
        subtitle={
          activeTicket ? `${activeTicket.category} · Status: ${activeTicket.status}` : undefined
        }
        maxWidthClass="max-w-2xl"
      >
        {activeTicket && (
          <div className="p-6 space-y-4 text-xs">
            <div className="p-3.5 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] text-[#111111] whitespace-pre-wrap">
              {activeTicket.description}
            </div>

            {loadingReplies ? (
              <div className="text-[#666666]">Loading messages...</div>
            ) : ticketReplies.length === 0 ? (
              <div className="text-[#888888]">No support replies yet.</div>
            ) : (
              <div className="space-y-3">
                {ticketReplies.map((r) => (
                  <div
                    key={r.id}
                    className={`p-3.5 rounded-xl border space-y-1 ${
                      r.authorRole === 'customer'
                        ? 'bg-[#F7F7F7] border-[#E5E5E5]'
                        : 'bg-white border-black'
                    }`}
                  >
                    <div className="flex justify-between gap-2 text-[#666666]">
                      <span className="font-semibold text-black">{r.authorName}</span>
                      <span className="font-mono">
                        {timestampToMillis(r.createdAt)
                          ? new Date(timestampToMillis(r.createdAt)).toLocaleString()
                          : 'Just now'}
                      </span>
                    </div>
                    <p className="text-[#111111] whitespace-pre-wrap">{r.message}</p>
                  </div>
                ))}
              </div>
            )}

            <form onSubmit={handleSendCustomerReply} className="space-y-2 pt-3 border-t border-[#E5E5E5]">
              <textarea
                rows={2}
                required
                value={replyDraft}
                onChange={(e) => setReplyDraft(e.target.value)}
                placeholder="Write a follow-up message..."
                className={`${MP_INPUT_CLASS} text-xs`}
              />
              <div className="flex justify-end">
                <MpButton type="submit" variant="primary" size="xs" loading={sendingReply}>
                  {!sendingReply && <Send className="w-3.5 h-3.5" />}
                  <span>Send Follow-Up</span>
                </MpButton>
              </div>
            </form>
          </div>
        )}
      </MpModal>
    </div>
  );
}
