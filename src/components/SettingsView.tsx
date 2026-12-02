import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  Database,
  Globe,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  Server,
  Shield,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { fetchAdminAuthStatus } from '../lib/adminApiClient.ts';
import {
  addTicketReply,
  createMonitoredWebsiteRecord,
  createSupportTicket,
  deleteMonitoredWebsiteRecord,
  fetchTicketReplies,
  subscribeMyMonitoredWebsites,
  subscribeMySupportTickets,
  updateSupportTicketAdmin,
} from '../lib/adminStore.ts';
import { fetchSystemStatus } from '../lib/apiClient.ts';
import { auth, testFirestoreConnection } from '../lib/firebase.ts';
import {
  addAuthorizedTarget,
  removeAuthorizedTarget,
  timestampToMillis,
} from '../lib/firestoreStore.ts';
import type {
  ApiUsageSummary,
  AuthorizedTarget,
  MonitoredWebsiteRecord,
  ScanToolId,
  SupportTicketRecord,
  SupportTicketReplyRecord,
  SystemSettingsStatus,
  TicketPriority,
  UserSubscriptionRecord,
} from '../shared/types.ts';

const ROOT_ADMIN_EMAIL = 'sahil265064@gmail.com';

interface SettingsViewProps {
  userId: string;
  userEmail?: string | null;
  userName?: string | null;
  apiUsage: ApiUsageSummary | null;
  authorizedTargets: AuthorizedTarget[];
  subscription?: UserSubscriptionRecord | null;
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
    if (!userId || !auth.currentUser) return;
    const unsubSites = subscribeMyMonitoredWebsites(
      userId,
      (list) => setMonitoredSites(list),
      () => {}
    );
    const unsubTickets = subscribeMySupportTickets(
      userId,
      (list) => {
        setTickets(list);
        setActiveTicket((curr) => (curr ? list.find((t) => t.id === curr.id) ?? curr : null));
      },
      () => {}
    );
    return () => {
      unsubSites();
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
      await createMonitoredWebsiteRecord({
        userId,
        userEmail: userEmail || undefined,
        domain: clean,
        label: siteLabel.trim() || clean,
        scheduleFrequency: siteSchedule,
        associatedTools: ['status', 'tls', 'dns'] as ScanToolId[],
      });
      setSiteDomain('');
      setSiteLabel('');
      setSiteNotice(`Registered ${clean} for ${siteSchedule} monitoring.`);
    } catch (err) {
      setSiteNotice(err instanceof Error ? err.message : 'Unable to register monitored website.');
    } finally {
      setAddingSite(false);
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticketSubject.trim() || !ticketDescription.trim()) return;
    setCreatingTicket(true);
    setTicketNotice(null);
    try {
      await createSupportTicket({
        userId,
        userEmail: userEmail || 'customer@meshpilot.io',
        userName: userName || userEmail?.split('@')[0] || 'Customer',
        subject: ticketSubject.trim(),
        category: ticketCategory,
        priority: ticketPriority,
        description: ticketDescription.trim(),
      });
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
      const list = await fetchTicketReplies(t.id, true);
      setTicketReplies(list);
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
      await addTicketReply({
        ticketId: activeTicket.id,
        authorUid: userId,
        authorEmail: userEmail || 'customer@meshpilot.io',
        authorName: userName || userEmail?.split('@')[0] || 'Customer',
        authorRole: 'customer',
        message: replyDraft.trim(),
        isInternal: false,
        nextStatus: activeTicket.status === 'Closed' ? 'Open' : undefined,
      });
      setReplyDraft('');
      const refreshed = await fetchTicketReplies(activeTicket.id, true);
      setTicketReplies(refreshed);
    } finally {
      setSendingReply(false);
    }
  };

  const handleToggleCloseTicket = async (t: SupportTicketRecord) => {
    const nextStatus = t.status === 'Closed' ? 'Open' : 'Closed';
    await updateSupportTicketAdmin(t.id, { status: nextStatus });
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
      <section className="bg-[#111827] border border-slate-800/80 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              System Health & API Connectivity
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Live status of backend services, Geekflare integration, and Firestore persistence
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadStatus(true)}
            disabled={probing || loadingStatus}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors whitespace-nowrap shrink-0"
          >
            {probing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>Test Live API Connection</span>
          </button>
        </div>

        {statusError && (
          <div className="p-3.5 rounded-lg bg-red-950/30 border border-red-900/50 text-xs text-red-300">
            {statusError}
          </div>
        )}

        {loadingStatus && !status ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="h-24 rounded-xl bg-slate-800/60 animate-pulse" />
            <div className="h-24 rounded-xl bg-slate-800/60 animate-pulse" />
            <div className="h-24 rounded-xl bg-slate-800/60 animate-pulse" />
          </div>
        ) : status ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-2">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <Server className="w-3.5 h-3.5 text-slate-500" />
                <span>Backend Server</span>
              </div>
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-400">
                <CheckCircle2 className="w-4 h-4" />
                <span>Healthy & Authenticated</span>
              </div>
              <div className="text-xs text-slate-500 font-mono tabular-nums">
                {new Date(status.serverTimestamp).toLocaleTimeString()}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-2">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <ShieldCheck className="w-3.5 h-3.5 text-slate-500" />
                <span>Geekflare API Key</span>
              </div>
              {status.geekflareConfigured ? (
                <div className="flex items-center gap-2 text-sm font-semibold text-emerald-400">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Configured ({status.geekflareMaskedKey})</span>
                </div>
              ) : (
                <div className="flex items-center gap-2 text-sm font-semibold text-amber-400">
                  <XCircle className="w-4 h-4" />
                  <span>Not Configured in Secrets</span>
                </div>
              )}
              <div className="text-xs text-slate-400">
                {status.geekflareReachabilityMessage ||
                  'Secret key remains strictly isolated on the backend server.'}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-2">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <Database className="w-3.5 h-3.5 text-slate-500" />
                <span>Database Connection</span>
              </div>
              <div
                className={`flex items-center gap-2 text-sm font-semibold ${
                  dbStatus?.ok ? 'text-emerald-400' : 'text-red-400'
                }`}
              >
                {dbStatus?.ok ? (
                  <CheckCircle2 className="w-4 h-4" />
                ) : (
                  <XCircle className="w-4 h-4" />
                )}
                <span>{dbStatus?.ok ? 'Firestore Connected' : 'Firestore Offline'}</span>
              </div>
              <div className="text-xs text-slate-400">
                {dbStatus?.message || 'Real-time scan persistence active'}
              </div>
            </div>
          </div>
        ) : null}
      </section>

      {/* Application Limits & API Credit Usage */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-[#111827] border border-slate-800/80 rounded-xl p-5 sm:p-6 space-y-4">
          <h3 className="text-sm font-semibold text-slate-100">
            Scan Limits & Security Controls
          </h3>
          {status && (
            <div className="divide-y divide-slate-800/60 text-xs">
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-slate-400">Standard Scan Rate Limit</span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {status.rateLimits.standardPerMinute} requests / min
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-slate-400">Open Port Scanner Rate Limit</span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {status.rateLimits.portScanPerMinute} requests / min
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-slate-400">Upstream Request Timeout</span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {Math.round(status.rateLimits.requestTimeoutMs / 1000)}s
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-slate-400">SSRF & Private IP Guard</span>
                <span className="text-emerald-400 font-medium">
                  {status.securityControls.ssrfProtection ? 'Enforced' : 'Disabled'}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-slate-400">Firebase Token Verification</span>
                <span className="text-emerald-400 font-medium">
                  {status.securityControls.firebaseTokenVerification ? 'Enforced' : 'Disabled'}
                </span>
              </div>
            </div>
          )}
        </section>

        <section className="bg-[#111827] border border-slate-800/80 rounded-xl p-5 sm:p-6 space-y-4">
          <h3 className="text-sm font-semibold text-slate-100">API Usage & Credit Tracking</h3>
          <div className="grid grid-cols-2 gap-4">
            <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80">
              <div className="text-xs text-slate-400">Total Scans Logged</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
                {apiUsage?.totalScans ?? 0}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80">
              <div className="text-xs text-slate-400">Credits Consumed</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
                {apiUsage?.totalCreditsUsed ?? 0}
              </div>
            </div>
          </div>
          <div className="text-xs text-slate-400 space-y-1">
            <div>
              Last Reported Remaining Credits:{' '}
              <span className="font-mono text-slate-200 tabular-nums">
                {apiUsage?.lastCreditsRemaining !== undefined
                  ? apiUsage.lastCreditsRemaining
                  : 'Reported when provider headers include balance'}
              </span>
            </div>
            <div>
              Most Recent Tool:{' '}
              <span className="font-mono text-slate-200">
                {apiUsage?.lastTool || 'None executed yet'}
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* Authorized Targets Registry */}
      <section className="bg-[#111827] border border-slate-800/80 rounded-xl p-5 sm:p-6 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">Authorized Target Registry</h3>
          <p className="text-xs text-slate-400 mt-0.5">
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
              className="px-3.5 py-2 text-xs font-mono bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
            />
            <input
              type="text"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="Asset label (e.g. Production Edge)"
              className="px-3.5 py-2 text-xs bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
            />
            <button
              type="submit"
              disabled={addingTarget}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{addingTarget ? 'Saving...' : 'Add Authorized Target'}</span>
            </button>
          </div>

          <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={attestOwned}
              onChange={(e) => setAttestOwned(e.target.checked)}
              className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-emerald-500"
            />
            <span>
              I attest that I own or have explicit authorization to run diagnostic and security scans
              on this target.
            </span>
          </label>

          {targetError && <div className="text-xs text-red-400">{targetError}</div>}
        </form>

        {authorizedTargets.length > 0 && (
          <div className="divide-y divide-slate-800/60 border border-slate-800/80 rounded-xl bg-[#090E1A]">
            {authorizedTargets.map((item) => (
              <div
                key={item.id}
                className="px-4 py-3 flex items-center justify-between gap-4 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-mono text-slate-200 truncate">{item.target}</div>
                  <div className="text-slate-400 truncate">{item.label}</div>
                </div>
                <button
                  type="button"
                  onClick={() => void removeAuthorizedTarget(item.id)}
                  aria-label={`Remove ${item.target}`}
                  className="p-1.5 text-slate-500 hover:text-red-400 rounded-md transition-colors shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Active Plan & Subscription Status */}
      <section className="bg-[#111827] border border-slate-800/80 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Active Plan & Subscription Status
            </h3>
          </div>
          {onViewPlans && (
            <button
              type="button"
              onClick={onViewPlans}
              className="px-3.5 py-2 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 whitespace-nowrap"
            >
              Compare Pricing Tiers
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3.5 rounded-xl bg-[#090E1A] border border-slate-800/80">
            <div className="text-slate-400">Current Tier</div>
            <div className="mt-1 font-semibold text-slate-100">
              {subscription?.planName || 'Free'}
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-[#090E1A] border border-slate-800/80">
            <div className="text-slate-400">Subscription Status</div>
            <div
              className={`mt-1 font-semibold ${
                subscription?.status === 'suspended' || subscription?.status === 'cancelled'
                  ? 'text-red-400'
                  : 'text-emerald-400'
              }`}
            >
              {subscription?.status || 'active'}
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-[#090E1A] border border-slate-800/80">
            <div className="text-slate-400">Billing Cycle</div>
            <div className="mt-1 font-mono text-slate-200">
              {subscription?.billingCycle || 'free'}
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-[#090E1A] border border-slate-800/80">
            <div className="text-slate-400">Renewal Date</div>
            <div className="mt-1 font-mono text-slate-200 tabular-nums">
              {subscription?.renewalDate || '—'}
            </div>
          </div>
        </div>
      </section>

      {/* Monitored Websites */}
      <section className="bg-[#111827] border border-slate-800/80 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Globe className="w-4 h-4 text-emerald-400" />
          <h3 className="text-sm font-semibold text-slate-100">Monitored Websites & Schedules</h3>
        </div>

        <form onSubmit={handleAddMonitoredSite} className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
          <input
            type="text"
            value={siteDomain}
            onChange={(e) => setSiteDomain(e.target.value)}
            placeholder="example.com"
            className="px-3.5 py-2 font-mono bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100"
          />
          <input
            type="text"
            value={siteLabel}
            onChange={(e) => setSiteLabel(e.target.value)}
            placeholder="Environment label"
            className="px-3.5 py-2 bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100"
          />
          <select
            value={siteSchedule}
            onChange={(e) =>
              setSiteSchedule(e.target.value as MonitoredWebsiteRecord['scheduleFrequency'])
            }
            className="px-3.5 py-2 bg-[#090E1A] border border-slate-800 rounded-lg text-slate-200"
          >
            <option value="manual">Schedule: Manual</option>
            <option value="hourly">Schedule: Hourly</option>
            <option value="daily">Schedule: Daily</option>
            <option value="weekly">Schedule: Weekly</option>
          </select>
          <button
            type="submit"
            disabled={addingSite}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
          >
            {addingSite ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
            <span>Register Website</span>
          </button>
        </form>

        {siteNotice && <div className="text-xs text-emerald-300">{siteNotice}</div>}

        {monitoredSites.length > 0 && (
          <div className="divide-y divide-slate-800/60 border border-slate-800/80 rounded-xl bg-[#090E1A] text-xs">
            {monitoredSites.map((s) => (
              <div key={s.id} className="px-4 py-3 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="font-mono text-slate-100 truncate">{s.domain}</div>
                  <div className="text-slate-400">
                    {s.label} · {s.scheduleFrequency} · Status:{' '}
                    <span className={s.status === 'active' ? 'text-emerald-400' : 'text-amber-400'}>
                      {s.status}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void deleteMonitoredWebsiteRecord(s.id)}
                  aria-label={`Remove ${s.domain}`}
                  className="p-1.5 text-slate-500 hover:text-red-400"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Customer Support Tickets */}
      <section className="bg-[#111827] border border-slate-800/80 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-emerald-400" />
          <h3 className="text-sm font-semibold text-slate-100">Support Tickets</h3>
        </div>

        <form onSubmit={handleCreateTicket} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={ticketSubject}
              onChange={(e) => setTicketSubject(e.target.value)}
              placeholder="Ticket subject"
              className="px-3.5 py-2 bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100"
            />
            <select
              value={ticketCategory}
              onChange={(e) => setTicketCategory(e.target.value as SupportTicketRecord['category'])}
              className="px-3.5 py-2 bg-[#090E1A] border border-slate-800 rounded-lg text-slate-200"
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
              className="px-3.5 py-2 bg-[#090E1A] border border-slate-800 rounded-lg text-slate-200"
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
            className="w-full px-3.5 py-2 bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100"
          />
          <div className="flex items-center justify-between gap-3">
            <span className="text-emerald-300">{ticketNotice}</span>
            <button
              type="submit"
              disabled={creatingTicket}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
            >
              {creatingTicket ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Plus className="w-3.5 h-3.5" />
              )}
              <span>Open Support Ticket</span>
            </button>
          </div>
        </form>

        {tickets.length > 0 && (
          <div className="divide-y divide-slate-800/60 border border-slate-800/80 rounded-xl bg-[#090E1A] text-xs">
            {tickets.map((t) => (
              <div
                key={t.id}
                className="px-4 py-3 flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <div className="font-semibold text-slate-100">{t.subject}</div>
                  <div className="text-slate-400">
                    {t.category} · Priority: {t.priority} · Status:{' '}
                    <span className="text-emerald-400">{t.status}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleOpenTicket(t)}
                    className="px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200"
                  >
                    View Conversation
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleCloseTicket(t)}
                    className="px-2.5 py-1.5 rounded-md bg-slate-800/60 hover:bg-slate-700 text-slate-300"
                  >
                    {t.status === 'Closed' ? 'Reopen' : 'Close'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {hasAdminAccess && onOpenAdminPortal && (
        <section className="bg-[#111827] border border-emerald-500/35 rounded-xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <Shield className="w-4 h-4 text-emerald-400" />
              <span>MeshPilot Administration Console</span>
            </div>
            <p className="text-xs text-slate-400">
              Your account is authorized for the dedicated RBAC Super Admin & Admin Panel (`/admin`).
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAdminPortal}
            className="px-4 py-2.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white whitespace-nowrap"
          >
            Open Admin Portal
          </button>
        </section>
      )}

      {/* Customer Ticket Conversation Modal (Public Replies Only) */}
      {activeTicket && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setActiveTicket(null)}
        >
          <div
            className="max-w-2xl w-full max-h-[85vh] flex flex-col bg-[#111827] border border-slate-800 rounded-xl overflow-hidden text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">{activeTicket.subject}</h3>
                <div className="text-slate-400">
                  {activeTicket.category} · Status: {activeTicket.status}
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

            <div className="p-6 overflow-y-auto space-y-4 flex-1">
              <div className="p-3.5 rounded-xl bg-[#090E1A] border border-slate-800 text-slate-200 whitespace-pre-wrap">
                {activeTicket.description}
              </div>

              {loadingReplies ? (
                <div className="text-slate-400">Loading messages...</div>
              ) : ticketReplies.length === 0 ? (
                <div className="text-slate-500">No support replies yet.</div>
              ) : (
                <div className="space-y-3">
                  {ticketReplies.map((r) => (
                    <div
                      key={r.id}
                      className={`p-3.5 rounded-xl border space-y-1 ${
                        r.authorRole === 'customer'
                          ? 'bg-[#090E1A] border-slate-800'
                          : 'bg-emerald-950/15 border-emerald-500/30'
                      }`}
                    >
                      <div className="flex justify-between gap-2 text-slate-400">
                        <span className="font-semibold text-slate-200">{r.authorName}</span>
                        <span className="font-mono">
                          {timestampToMillis(r.createdAt)
                            ? new Date(timestampToMillis(r.createdAt)).toLocaleString()
                            : 'Just now'}
                        </span>
                      </div>
                      <p className="text-slate-200 whitespace-pre-wrap">{r.message}</p>
                    </div>
                  ))}
                </div>
              )}

              <form onSubmit={handleSendCustomerReply} className="space-y-2 pt-2 border-t border-slate-800">
                <textarea
                  rows={2}
                  required
                  value={replyDraft}
                  onChange={(e) => setReplyDraft(e.target.value)}
                  placeholder="Write a follow-up message..."
                  className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={sendingReply}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
                  >
                    {sendingReply ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    <span>Send Follow-Up</span>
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
