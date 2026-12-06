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
  SemanticBadge,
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
            <h2 className="text-base font-semibold text-[#172033] dark:text-[#F8FAFC]">
              System Health & API Connectivity
            </h2>
            <p className="text-xs text-[#596579] dark:text-[#A7B1C5] mt-0.5">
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
          <div className="p-3.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300">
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
            <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-2">
              <div className="flex items-center gap-2 text-xs text-[#596579] dark:text-[#A7B1C5]">
                <Server className="w-3.5 h-3.5 text-[#8791A3] dark:text-[#75819A]" />
                <span>Backend Server</span>
              </div>
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Healthy & Authenticated</span>
              </div>
              <div className="text-xs text-[#8791A3] dark:text-[#75819A] font-mono tabular-nums">
                {new Date(status.serverTimestamp).toLocaleTimeString()}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-2">
              <div className="flex items-center gap-2 text-xs text-[#596579] dark:text-[#A7B1C5]">
                <ShieldCheck className="w-3.5 h-3.5 text-[#8791A3] dark:text-[#75819A]" />
                <span>Geekflare API Key</span>
              </div>
              {status.geekflareConfigured ? (
                <div className="flex items-center gap-2 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Configured ({status.geekflareMaskedKey})</span>
                </div>
              ) : (
                <div className="flex items-center gap-2 text-sm font-semibold text-amber-600 dark:text-amber-400">
                  <XCircle className="w-4 h-4 shrink-0" />
                  <span>Not Configured in Secrets</span>
                </div>
              )}
              <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">
                {status.geekflareReachabilityMessage ||
                  'Secret key remains strictly isolated on the backend server.'}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-2">
              <div className="flex items-center gap-2 text-xs text-[#596579] dark:text-[#A7B1C5]">
                <Database className="w-3.5 h-3.5 text-[#8791A3] dark:text-[#75819A]" />
                <span>Database Connection</span>
              </div>
              <div
                className={`flex items-center gap-2 text-sm font-semibold ${
                  dbStatus?.ok
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {dbStatus?.ok ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <XCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{dbStatus?.ok ? 'Firestore Connected' : 'Firestore Offline'}</span>
              </div>
              <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">
                {dbStatus?.message || 'Real-time scan persistence active'}
              </div>
            </div>
          </div>
        ) : null}
      </MpCard>

      {/* Application Limits & API Credit Usage */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <MpCard className="p-5 sm:p-6 space-y-4">
          <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
            Scan Limits & Security Controls
          </h3>
          {status && (
            <div className="divide-y divide-[#E4E8F0] dark:divide-[#293650] text-xs">
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#596579] dark:text-[#A7B1C5]">Standard Scan Rate Limit</span>
                <span className="font-mono text-[#172033] dark:text-[#F8FAFC] tabular-nums">
                  {status.rateLimits.standardPerMinute} requests / min
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#596579] dark:text-[#A7B1C5]">Open Port Scanner Rate Limit</span>
                <span className="font-mono text-[#172033] dark:text-[#F8FAFC] tabular-nums">
                  {status.rateLimits.portScanPerMinute} requests / min
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#596579] dark:text-[#A7B1C5]">Upstream Request Timeout</span>
                <span className="font-mono text-[#172033] dark:text-[#F8FAFC] tabular-nums">
                  {Math.round(status.rateLimits.requestTimeoutMs / 1000)}s
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#596579] dark:text-[#A7B1C5]">SSRF & Private IP Guard</span>
                <SemanticBadge
                  tone={status.securityControls.ssrfProtection ? 'operational' : 'critical'}
                  label={status.securityControls.ssrfProtection ? 'Enforced' : 'Disabled'}
                />
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#596579] dark:text-[#A7B1C5]">Firebase Token Verification</span>
                <SemanticBadge
                  tone={status.securityControls.firebaseTokenVerification ? 'operational' : 'critical'}
                  label={status.securityControls.firebaseTokenVerification ? 'Enforced' : 'Disabled'}
                />
              </div>
            </div>
          )}
        </MpCard>

        <MpCard className="p-5 sm:p-6 space-y-4">
          <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
            API Usage & Credit Tracking
          </h3>
          <div className="grid grid-cols-2 gap-4">
            <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
              <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Total Scans Logged</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
                {apiUsage?.totalScans ?? 0}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
              <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Credits Consumed</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
                {apiUsage?.totalCreditsUsed ?? 0}
              </div>
            </div>
          </div>
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5] space-y-1">
            <div>
              Last Reported Remaining Credits:{' '}
              <span className="font-mono text-[#172033] dark:text-[#F8FAFC] tabular-nums">
                {apiUsage?.lastCreditsRemaining !== undefined
                  ? apiUsage.lastCreditsRemaining
                  : 'Reported when provider headers include balance'}
              </span>
            </div>
            <div>
              Most Recent Tool:{' '}
              <span className="font-mono text-[#172033] dark:text-[#F8FAFC]">
                {apiUsage?.lastTool || 'None executed yet'}
              </span>
            </div>
          </div>
        </MpCard>
      </div>

      {/* Authorized Targets Registry */}
      <MpCard className="p-5 sm:p-6 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
            Authorized Target Registry
          </h3>
          <p className="text-xs text-[#596579] dark:text-[#A7B1C5] mt-0.5">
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

          <label className="flex items-center gap-2.5 text-xs text-[#596579] dark:text-[#A7B1C5] cursor-pointer">
            <input
              type="checkbox"
              checked={attestOwned}
              onChange={(e) => setAttestOwned(e.target.checked)}
              className="h-4 w-4 rounded border-[#CBD5E1] dark:border-[#293650] accent-[#7C3AED] dark:accent-[#8B5CF6]"
            />
            <span>
              I attest that I own or have explicit authorization to run diagnostic and security scans
              on this target.
            </span>
          </label>

          {targetError && (
            <div className="text-xs text-rose-600 dark:text-rose-400 font-medium">
              {targetError}
            </div>
          )}
        </form>

        {authorizedTargets.length > 0 && (
          <div className="divide-y divide-[#E4E8F0] dark:divide-[#293650] border border-[#E4E8F0] dark:border-[#293650] rounded-xl bg-[#F7F8FC] dark:bg-[#10182B]">
            {authorizedTargets.map((item) => (
              <div
                key={item.id}
                className="px-4 py-3 flex items-center justify-between gap-4 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-mono text-[#172033] dark:text-[#F8FAFC] font-medium truncate">
                    {item.target}
                  </div>
                  <div className="text-[#596579] dark:text-[#A7B1C5] truncate">{item.label}</div>
                </div>
                <button
                  type="button"
                  onClick={() => void removeAuthorizedTarget(item.id)}
                  aria-label={`Remove ${item.target}`}
                  className="p-1.5 text-[#8791A3] dark:text-[#75819A] hover:text-rose-600 dark:hover:text-rose-400 rounded-md transition-colors shrink-0 cursor-pointer"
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
                <CreditCard className="w-4 h-4 text-[#7C3AED] dark:text-[#8B5CF6]" />
                <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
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
              <div className="p-3.5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
                <div className="text-[#596579] dark:text-[#A7B1C5]">Current Tier</div>
                <div className="mt-1 font-semibold text-[#172033] dark:text-[#F8FAFC]">
                  {effectiveSub?.planName || 'Free'}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
                <div className="text-[#596579] dark:text-[#A7B1C5]">Subscription Status</div>
                <div className="mt-1 font-semibold text-[#172033] dark:text-[#F8FAFC]">
                  {effectiveSub ? formatSubscriptionStatusLabel(effectiveSub.status) : 'Free'}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
                <div className="text-[#596579] dark:text-[#A7B1C5]">Billing Cycle</div>
                <div className="mt-1 font-mono text-[#172033] dark:text-[#F8FAFC]">
                  {effectiveSub?.billingCycle || 'manual'}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
                <div className="text-[#596579] dark:text-[#A7B1C5]">Expiry / Renewal Date</div>
                <div className="mt-1 font-mono text-[#172033] dark:text-[#F8FAFC] tabular-nums">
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
            <Globe className="w-4 h-4 text-[#0284C7] dark:text-[#38BDF8]" />
            <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
              Monitored Websites & Schedules
            </h3>
          </div>
          {entitlement && (
            <span className="font-mono text-xs text-[#596579] dark:text-[#A7B1C5] tabular-nums">
              {monitoredSites.length} / {entitlement.features.monitoredWebsitesLimit} targets
            </span>
          )}
        </div>

        {entitlement && !entitlement.features.monitoringEnabled && (
          <div className="p-3.5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] text-xs text-[#172033] dark:text-[#F8FAFC] flex flex-wrap items-center justify-between gap-2">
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

        {siteNotice && (
          <div className="text-xs text-[#7C3AED] dark:text-[#C4B5FD] font-medium">{siteNotice}</div>
        )}

        {monitoredSites.length > 0 && (
          <div className="divide-y divide-[#E4E8F0] dark:divide-[#293650] border border-[#E4E8F0] dark:border-[#293650] rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] text-xs">
            {monitoredSites.map((s) => (
              <div key={s.id} className="px-4 py-3 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="font-mono text-[#172033] dark:text-[#F8FAFC] font-medium truncate">
                    {s.domain}
                  </div>
                  <div className="text-[#596579] dark:text-[#A7B1C5] flex flex-wrap items-center gap-1.5 mt-0.5">
                    <span>
                      {s.label} · {s.scheduleFrequency} ·
                    </span>
                    <SemanticBadge
                      tone={s.status === 'active' ? 'operational' : 'neutral'}
                      label={s.status}
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteMonitoredSite(s.id)}
                  aria-label={`Remove ${s.domain}`}
                  className="p-1.5 text-[#8791A3] dark:text-[#75819A] hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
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
          <MessageSquare className="w-4 h-4 text-[#7C3AED] dark:text-[#8B5CF6]" />
          <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">Support Tickets</h3>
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
            <span className="text-[#7C3AED] dark:text-[#C4B5FD] font-medium">{ticketNotice}</span>
            <MpButton type="submit" variant="primary" size="xs" loading={creatingTicket}>
              {!creatingTicket && <Plus className="w-3.5 h-3.5" />}
              <span>Open Support Ticket</span>
            </MpButton>
          </div>
        </form>

        {tickets.length > 0 && (
          <div className="divide-y divide-[#E4E8F0] dark:divide-[#293650] border border-[#E4E8F0] dark:border-[#293650] rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] text-xs">
            {tickets.map((t) => (
              <div
                key={t.id}
                className="px-4 py-3 flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <div className="font-semibold text-[#172033] dark:text-[#F8FAFC]">{t.subject}</div>
                  <div className="text-[#596579] dark:text-[#A7B1C5] flex flex-wrap items-center gap-2 mt-0.5">
                    <span>
                      {t.category} · Priority: {t.priority}
                    </span>
                    <MpBadge tone={t.status === 'Closed' ? 'outline' : 'accent'}>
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
        <div className="bg-[#10182B] dark:bg-[#151F35] text-[#F8FAFC] border border-[#293650] rounded-xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
              <Shield className="w-4 h-4 text-[#8B5CF6]" />
              <span>MeshPilot Administration Console</span>
            </div>
            <p className="text-xs text-[#A7B1C5]">
              Your account is authorized for the dedicated RBAC Super Admin & Admin Panel (`/admin`).
            </p>
          </div>
          <MpButton type="button" variant="primary" size="sm" onClick={onOpenAdminPortal}>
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
            <div className="p-3.5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] text-[#172033] dark:text-[#F8FAFC] whitespace-pre-wrap">
              {activeTicket.description}
            </div>

            {loadingReplies ? (
              <div className="text-[#596579] dark:text-[#A7B1C5]">Loading messages...</div>
            ) : ticketReplies.length === 0 ? (
              <div className="text-[#8791A3] dark:text-[#75819A]">No support replies yet.</div>
            ) : (
              <div className="space-y-3">
                {ticketReplies.map((r) => (
                  <div
                    key={r.id}
                    className={`p-3.5 rounded-xl border space-y-1 ${
                      r.authorRole === 'customer'
                        ? 'bg-[#F7F8FC] dark:bg-[#10182B] border-[#E4E8F0] dark:border-[#293650]'
                        : 'bg-[#7C3AED]/8 dark:bg-[#8B5CF6]/12 border-[#7C3AED]/30 dark:border-[#8B5CF6]/35'
                    }`}
                  >
                    <div className="flex justify-between gap-2 text-[#596579] dark:text-[#A7B1C5]">
                      <span className="font-semibold text-[#172033] dark:text-[#F8FAFC]">
                        {r.authorName}
                      </span>
                      <span className="font-mono">
                        {timestampToMillis(r.createdAt)
                          ? new Date(timestampToMillis(r.createdAt)).toLocaleString()
                          : 'Just now'}
                      </span>
                    </div>
                    <p className="text-[#172033] dark:text-[#F8FAFC] whitespace-pre-wrap">
                      {r.message}
                    </p>
                  </div>
                ))}
              </div>
            )}

            <form
              onSubmit={handleSendCustomerReply}
              className="space-y-2 pt-3 border-t border-[#E4E8F0] dark:border-[#293650]"
            >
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
