import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  CheckCircle2,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import {
  enrollAdminTotp,
  fetchGlobalSettingsFromServer,
  fetchSystemHealthSnapshot,
  rotateAdminPasscode,
  saveGlobalSettingsToServer,
  verifyAdminTotp,
} from '../../lib/adminApiClient.ts';
import {
  appendAuditLog,
  saveSystemSettingsFirestore,
  updateAdminUserRecord,
} from '../../lib/adminStore.ts';
import { timestampToMillis } from '../../lib/firestoreStore.ts';
import type {
  AdminSessionInfo,
  AuditLogRecord,
  LoginActivityLogEntry,
  NotificationLogRecord,
  ReportFormat,
  SystemHealthSnapshot,
  SystemSettingsConfig,
} from '../../shared/types.ts';
import { ADMIN_ROLE_LABELS } from './adminNavConfig.ts';
import { AdminEmptyState, ConfirmationModal, formatDateTime } from './adminUi.tsx';

// ============================================================================
// 1. AdminMonitoringAlertsView (Super Admin & Admin)
// ============================================================================
interface AdminMonitoringAlertsViewProps {
  session: AdminSessionInfo;
  settings: SystemSettingsConfig;
  notificationLogs: NotificationLogRecord[];
  onSettingsUpdated: (next: SystemSettingsConfig) => void;
  onToast: (tone: 'success' | 'error', msg: string) => void;
}

export function AdminMonitoringAlertsView({
  session,
  settings,
  notificationLogs,
  onSettingsUpdated,
  onToast,
}: AdminMonitoringAlertsViewProps) {
  const isSuper = session.role === 'super_admin';
  const [draft, setDraft] = useState<SystemSettingsConfig>(settings);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const handleSaveAlerts = async () => {
    if (!isSuper) return;
    setSaving(true);
    try {
      const updated = await saveGlobalSettingsToServer({
        emailAlertsEnabled: draft.emailAlertsEnabled,
        downtimeAlertsEnabled: draft.downtimeAlertsEnabled,
        tlsExpiryWarningDays: draft.tlsExpiryWarningDays,
        dnsChangeAlertsEnabled: draft.dnsChangeAlertsEnabled,
        brokenLinkAlertsEnabled: draft.brokenLinkAlertsEnabled,
        scanFailureAlertsEnabled: draft.scanFailureAlertsEnabled,
        scheduledScanAlertsEnabled: draft.scheduledScanAlertsEnabled,
      });
      await saveSystemSettingsFirestore(updated);
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'monitoring.alerts_updated',
        targetType: 'systemSettings',
        targetId: 'global',
        summary: `Updated alert rules (emailAlerts=${updated.emailAlertsEnabled}, tlsWarningDays=${updated.tlsExpiryWarningDays})`,
      });
      onSettingsUpdated(updated);
      onToast('success', 'Monitoring & email alert rules saved.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to save alert settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="bg-[#111827] border border-slate-800/80 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Platform Monitoring & Alert Rules
            </h3>
          </div>
          {isSuper && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveAlerts()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Save Alert Configuration</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          {[
            { key: 'emailAlertsEnabled', label: 'Master Email Alerts Enabled' },
            { key: 'downtimeAlertsEnabled', label: 'Site Downtime Alerts' },
            { key: 'dnsChangeAlertsEnabled', label: 'DNS Record Change Alerts' },
            { key: 'brokenLinkAlertsEnabled', label: 'Broken Link Alerts' },
            { key: 'scanFailureAlertsEnabled', label: 'Scan Execution Failure Alerts' },
            { key: 'scheduledScanAlertsEnabled', label: 'Scheduled Scan Notifications' },
          ].map((item) => {
            const k = item.key as keyof SystemSettingsConfig;
            return (
              <label
                key={item.key}
                className="p-3.5 rounded-xl bg-[#090E1A] border border-slate-800 flex items-center justify-between gap-3 cursor-pointer"
              >
                <span className="text-slate-200">{item.label}</span>
                <input
                  type="checkbox"
                  disabled={!isSuper}
                  checked={Boolean(draft[k])}
                  onChange={(e) => setDraft({ ...draft, [k]: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-emerald-500"
                />
              </label>
            );
          })}
        </div>

        <div className="max-w-xs text-xs space-y-1">
          <label className="text-slate-300 font-medium block">
            TLS Expiry Warning Threshold (Days Before Expiry)
          </label>
          <input
            type="number"
            min={1}
            max={180}
            disabled={!isSuper}
            value={draft.tlsExpiryWarningDays}
            onChange={(e) =>
              setDraft({
                ...draft,
                tlsExpiryWarningDays: Math.max(1, Math.min(180, Number(e.target.value) || 30)),
              })
            }
            className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg font-mono text-slate-100"
          />
        </div>
      </section>

      <section className="bg-[#111827] border border-slate-800/80 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800/80">
          <h3 className="text-sm font-semibold text-slate-100">
            Notification Delivery Logs ({notificationLogs.length})
          </h3>
        </div>
        {notificationLogs.length === 0 ? (
          <div className="p-6 text-xs text-slate-500">
            No notification dispatches recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800/80 bg-[#0C1322] text-slate-400">
                  <th className="py-3 px-4 font-semibold">Timestamp</th>
                  <th className="py-3 px-4 font-semibold">Category</th>
                  <th className="py-3 px-4 font-semibold">Recipient</th>
                  <th className="py-3 px-4 font-semibold">Subject</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {notificationLogs.map((n) => (
                  <tr key={n.id} className="hover:bg-slate-800/30">
                    <td className="py-2.5 px-4 font-mono text-slate-400 whitespace-nowrap">
                      {formatDateTime(timestampToMillis(n.createdAt))}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-200">{n.category}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-300">{n.recipient}</td>
                    <td className="py-2.5 px-4 text-slate-200">{n.subject}</td>
                    <td className="py-2.5 px-4">
                      <span
                        className={
                          n.status === 'sent'
                            ? 'text-emerald-400'
                            : n.status === 'failed'
                            ? 'text-red-400'
                            : 'text-amber-400'
                        }
                      >
                        {n.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

// ============================================================================
// 2. AdminAuditLogsView (Super Admin Only — Audit Trail & Login Activity Logs)
// ============================================================================
export function AdminAuditLogsView({
  logs,
  loginLogs = [],
}: {
  logs: AuditLogRecord[];
  loginLogs?: LoginActivityLogEntry[];
}) {
  const [logTab, setLogTab] = useState<'audit' | 'auth'>('audit');
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('all');
  const [portalFilter, setPortalFilter] = useState<'all' | 'user' | 'admin'>('all');

  const actions = useMemo(() => {
    const s = new Set<string>();
    for (const l of logs) s.add(l.action);
    return Array.from(s).sort();
  }, [logs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((l) => {
      if (actionFilter !== 'all' && l.action !== actionFilter) return false;
      if (q) {
        return (
          l.actorEmail.toLowerCase().includes(q) ||
          l.action.toLowerCase().includes(q) ||
          l.summary.toLowerCase().includes(q) ||
          l.targetId.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [logs, search, actionFilter]);

  const filteredLoginLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return loginLogs.filter((l) => {
      if (portalFilter !== 'all' && l.portal !== portalFilter) return false;
      if (q) {
        return (
          l.email.toLowerCase().includes(q) ||
          l.method.toLowerCase().includes(q) ||
          (l.reason || '').toLowerCase().includes(q) ||
          l.ip.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [loginLogs, search, portalFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setLogTab('audit')}
            className={`px-4 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
              logTab === 'audit'
                ? 'bg-emerald-600 border-emerald-500 text-white'
                : 'bg-[#111827] border-slate-800 text-slate-300 hover:text-white'
            }`}
          >
            Admin Audit Trail ({logs.length})
          </button>
          <button
            type="button"
            onClick={() => setLogTab('auth')}
            className={`px-4 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
              logTab === 'auth'
                ? 'bg-emerald-600 border-emerald-500 text-white'
                : 'bg-[#111827] border-slate-800 text-slate-300 hover:text-white'
            }`}
          >
            Login &amp; Auth Activity ({loginLogs.length})
          </button>
        </div>
      </div>

      <div className="p-4 rounded-xl bg-[#0C1322] border border-slate-800/80 text-xs text-slate-300">
        {logTab === 'audit' ? (
          <>
            Audit logs are append-only in Firestore (
            <span className="font-mono text-emerald-400">allow update, delete: if false</span>) to
            preserve tamper-evident administrative history.
          </>
        ) : (
          'Authentication events capture customer and administrator logins, logouts, lockouts, verifications, and password resets.'
        )}
      </div>

      <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              logTab === 'audit'
                ? 'Search by actor email, action, target ID, or summary...'
                : 'Search by email, method, reason, or IP...'
            }
            className="w-full pl-9 pr-3 py-2 text-xs bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100"
          />
        </div>
        {logTab === 'audit' ? (
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="px-3 py-2 text-xs bg-[#090E1A] border border-slate-800 rounded-lg text-slate-200 font-mono"
          >
            <option value="all">All Actions</option>
            {actions.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        ) : (
          <select
            value={portalFilter}
            onChange={(e) => setPortalFilter(e.target.value as 'all' | 'user' | 'admin')}
            className="px-3 py-2 text-xs bg-[#090E1A] border border-slate-800 rounded-lg text-slate-200"
          >
            <option value="all">All Portals</option>
            <option value="user">User Portal (/login)</option>
            <option value="admin">Admin Portal (/admin/login)</option>
          </select>
        )}
      </div>

      {logTab === 'audit' ? (
        filtered.length === 0 ? (
          <AdminEmptyState
            title="No Audit Events Recorded"
            description="Sensitive logins, role changes, API key updates, refunds, and settings changes appear here."
          />
        ) : (
          <div className="bg-[#111827] border border-slate-800/80 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800/80 bg-[#0C1322] text-slate-400">
                    <th className="py-3 px-4 font-semibold">Timestamp</th>
                    <th className="py-3 px-4 font-semibold">Actor</th>
                    <th className="py-3 px-4 font-semibold">Action</th>
                    <th className="py-3 px-4 font-semibold">Target</th>
                    <th className="py-3 px-4 font-semibold">Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {filtered.map((l) => (
                    <tr key={l.id} className="hover:bg-slate-800/30">
                      <td className="py-2.5 px-4 font-mono text-slate-400 whitespace-nowrap">
                        {formatDateTime(timestampToMillis(l.createdAt))}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-mono text-slate-200">{l.actorEmail}</div>
                        <div className="text-[11px] text-emerald-400">
                          {ADMIN_ROLE_LABELS[l.actorRole] || l.actorRole}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-blue-400">{l.action}</td>
                      <td className="py-2.5 px-4 font-mono text-slate-400">
                        {l.targetType}:{l.targetId}
                      </td>
                      <td className="py-2.5 px-4 text-slate-200 max-w-md">{l.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : filteredLoginLogs.length === 0 ? (
        <AdminEmptyState
          title="No Login Activity Recorded"
          description="Authentication attempts, lockouts, logouts, and password resets appear here."
        />
      ) : (
        <div className="bg-[#111827] border border-slate-800/80 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800/80 bg-[#0C1322] text-slate-400">
                  <th className="py-3 px-4 font-semibold">Timestamp</th>
                  <th className="py-3 px-4 font-semibold">Email</th>
                  <th className="py-3 px-4 font-semibold">Portal / Role</th>
                  <th className="py-3 px-4 font-semibold">Method</th>
                  <th className="py-3 px-4 font-semibold">Outcome</th>
                  <th className="py-3 px-4 font-semibold">Detail / IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredLoginLogs.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-800/30">
                    <td className="py-2.5 px-4 font-mono text-slate-400 whitespace-nowrap">
                      {formatDateTime(Date.parse(l.createdAt))}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-200">{l.email}</td>
                    <td className="py-2.5 px-4">
                      <span
                        className={`font-mono ${
                          l.portal === 'admin' ? 'text-blue-400' : 'text-slate-300'
                        }`}
                      >
                        {l.portal}
                      </span>{' '}
                      <span className="text-slate-500">({l.role})</span>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-300">{l.method}</td>
                    <td className="py-2.5 px-4">
                      <span
                        className={
                          l.outcome === 'success'
                            ? 'text-emerald-400 font-medium'
                            : 'text-red-400 font-medium'
                        }
                      >
                        {l.outcome}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-slate-300">
                      <div>{l.reason || '—'}</div>
                      <div className="font-mono text-[11px] text-slate-500">{l.ip}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 3. AdminSystemHealthView (Super Admin & Admin)
// ============================================================================
interface AdminSystemHealthViewProps {
  session: AdminSessionInfo;
  onSettingsUpdated: (next: SystemSettingsConfig) => void;
  onToast: (tone: 'success' | 'error', msg: string) => void;
}

export function AdminSystemHealthView({
  session,
  onSettingsUpdated,
  onToast,
}: AdminSystemHealthViewProps) {
  const [health, setHealth] = useState<SystemHealthSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [probing, setProbing] = useState(false);
  const [togglingMaint, setTogglingMaint] = useState(false);
  const [confirmMaint, setConfirmMaint] = useState(false);

  const isSuper = session.role === 'super_admin';

  const loadHealth = async (probe = false) => {
    if (probe) setProbing(true);
    else setLoading(true);
    try {
      const snap = await fetchSystemHealthSnapshot(probe);
      setHealth(snap);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to fetch system health.');
    } finally {
      setLoading(false);
      setProbing(false);
    }
  };

  useEffect(() => {
    void loadHealth(false);
  }, []);

  const handleToggleMaintenance = async () => {
    if (!health || !isSuper) return;
    const nextMaint = !health.maintenanceMode;
    setTogglingMaint(true);
    try {
      const updated = await saveGlobalSettingsToServer({ maintenanceMode: nextMaint });
      await saveSystemSettingsFirestore(updated);
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: nextMaint ? 'platform.maintenance_enabled' : 'platform.maintenance_disabled',
        targetType: 'systemSettings',
        targetId: 'global',
        summary: `${nextMaint ? 'Enabled' : 'Disabled'} Platform Maintenance Mode`,
      });
      onSettingsUpdated(updated);
      setHealth({ ...health, maintenanceMode: nextMaint });
      setConfirmMaint(false);
      onToast('success', `Maintenance Mode ${nextMaint ? 'enabled' : 'disabled'}.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to toggle Maintenance Mode.');
    } finally {
      setTogglingMaint(false);
    }
  };

  if (loading && !health) {
    return <div className="h-64 rounded-xl bg-[#111827] border border-slate-800/80 animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-slate-400">
          Real-time server diagnostics, memory telemetry, integration readiness, and maintenance switches.
        </div>
        <button
          type="button"
          disabled={probing}
          onClick={() => void loadHealth(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
        >
          {probing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
          <span>Run Live Health Probe</span>
        </button>
      </div>

      {health && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <div className="p-5 rounded-xl bg-[#111827] border border-slate-800/80 space-y-1.5">
              <div className="flex items-center gap-2 text-slate-400">
                <Server className="w-3.5 h-3.5 text-emerald-400" />
                <span>Backend Runtime</span>
              </div>
              <div className="text-base font-semibold text-emerald-400">Healthy ({health.nodeVersion})</div>
              <div className="font-mono text-slate-400 tabular-nums">
                Uptime: {health.uptimeSeconds}s · RSS {health.memoryRssMb} MB
              </div>
            </div>

            <div className="p-5 rounded-xl bg-[#111827] border border-slate-800/80 space-y-1.5">
              <div className="flex items-center gap-2 text-slate-400">
                <Activity className="w-3.5 h-3.5 text-blue-400" />
                <span>Geekflare Engine</span>
              </div>
              <div
                className={`text-base font-semibold ${
                  health.geekflareConfigured ? 'text-emerald-400' : 'text-red-400'
                }`}
              >
                {health.geekflareConfigured ? 'Key Configured' : 'Unconfigured'}
              </div>
              <div className="text-slate-400">
                {health.geekflareReachabilityMessage ||
                  `Source: ${health.geekflareSource} (${health.geekflareMaskedKey || 'none'})`}
              </div>
            </div>

            <div className="p-5 rounded-xl bg-[#111827] border border-slate-800/80 space-y-1.5">
              <div className="flex items-center gap-2 text-slate-400">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>Report & AI Engines</span>
              </div>
              <div className="text-base font-semibold text-slate-100">
                Reports: {health.reportEngine.status}
              </div>
              <div className="font-mono text-slate-400 tabular-nums">
                Active Jobs: {health.reportEngine.activeJobs} · Gemini:{' '}
                {health.geminiConfigured ? 'Ready' : 'Off'}
              </div>
            </div>

            <div className="p-5 rounded-xl bg-[#111827] border border-slate-800/80 space-y-1.5">
              <div className="flex items-center gap-2 text-slate-400">
                <Wrench className="w-3.5 h-3.5 text-amber-400" />
                <span>Maintenance & Gateway</span>
              </div>
              <div
                className={`text-base font-semibold ${
                  health.maintenanceMode ? 'text-amber-400' : 'text-emerald-400'
                }`}
              >
                {health.maintenanceMode ? 'Maintenance Active' : 'Normal Operation'}
              </div>
              <div className="font-mono text-slate-400">
                Razorpay Webhook: {health.razorpayWebhookConfigured ? 'Configured' : 'Unconfigured'}
              </div>
            </div>
          </div>

          {isSuper && (
            <section className="p-5 rounded-xl bg-[#111827] border border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
              <div className="space-y-1">
                <div className="text-sm font-semibold text-slate-100">Platform Maintenance Mode</div>
                <p className="text-slate-400">
                  When active, public pages and customer dashboards display the maintenance notice and scan endpoints pause, while administrators retain access to `/admin`.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmMaint(true)}
                className={`px-4 py-2.5 rounded-lg font-semibold whitespace-nowrap ${
                  health.maintenanceMode
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                    : 'bg-amber-600 hover:bg-amber-500 text-white'
                }`}
              >
                {health.maintenanceMode ? 'Disable Maintenance Mode' : 'Enable Maintenance Mode'}
              </button>
            </section>
          )}

          <section className="bg-[#111827] border border-slate-800/80 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-800/80">
              <h3 className="text-sm font-semibold text-slate-100">
                Recent Backend API Errors ({health.recentApiErrors.length})
              </h3>
            </div>
            {health.recentApiErrors.length === 0 ? (
              <div className="p-6 text-xs text-slate-500">
                Zero failed upstream API calls in the active runtime ring buffer.
              </div>
            ) : (
              <div className="divide-y divide-slate-800/60 text-xs">
                {health.recentApiErrors.map((err) => (
                  <div key={err.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono text-red-400">{err.endpoint}</span> ·{' '}
                      <span className="font-mono text-slate-200">{err.target}</span>
                      <div className="text-slate-400 mt-0.5">{err.errorMessage || 'Upstream failure'}</div>
                    </div>
                    <span className="font-mono text-slate-500">{new Date(err.createdAt).toLocaleString()}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      <ConfirmationModal
        open={confirmMaint}
        title={health?.maintenanceMode ? 'Disable Maintenance Mode' : 'Enable Maintenance Mode'}
        description={
          health?.maintenanceMode
            ? 'Restore public website and customer dashboard access immediately?'
            : 'Enabling Maintenance Mode blocks non-admin users from running diagnostics and displays the platform maintenance gate.'
        }
        confirmLabel={health?.maintenanceMode ? 'Restore Platform' : 'Activate Maintenance'}
        tone={health?.maintenanceMode ? 'primary' : 'warning'}
        busy={togglingMaint}
        onConfirm={() => void handleToggleMaintenance()}
        onCancel={() => setConfirmMaint(false)}
      />
    </div>
  );
}

// ============================================================================
// 4. AdminGlobalSettingsView (Super Admin Only — Tabbed Config + 2FA + Passcode)
// ============================================================================
interface AdminGlobalSettingsViewProps {
  session: AdminSessionInfo;
  settings: SystemSettingsConfig;
  onSettingsUpdated: (next: SystemSettingsConfig) => void;
  onToast: (tone: 'success' | 'error', msg: string) => void;
}

export function AdminGlobalSettingsView({
  session,
  settings,
  onSettingsUpdated,
  onToast,
}: AdminGlobalSettingsViewProps) {
  const [tab, setTab] = useState<'general' | 'security' | 'api' | 'reports' | 'toggles'>('general');
  const [draft, setDraft] = useState<SystemSettingsConfig>(settings);
  const [saving, setSaving] = useState(false);

  // Passcode Rotation
  const [newPasscode, setNewPasscode] = useState('');
  const [rotatingPasscode, setRotatingPasscode] = useState(false);

  // TOTP 2FA Enrollment
  const [totpSecret, setTotpSecret] = useState<string | null>(null);
  const [totpUri, setTotpUri] = useState<string | null>(null);
  const [totpVerifyCode, setTotpVerifyCode] = useState('');
  const [totpBusy, setTotpBusy] = useState(false);

  useEffect(() => {
    void fetchGlobalSettingsFromServer()
      .then((s) => setDraft(s))
      .catch(() => {});
  }, []);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await saveGlobalSettingsToServer(draft);
      await saveSystemSettingsFirestore(updated);
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'settings.global_updated',
        targetType: 'systemSettings',
        targetId: 'global',
        summary: `Updated global platform configuration (${tab} tab)`,
      });
      onSettingsUpdated(updated);
      onToast('success', 'Global platform settings saved and synchronized.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to save global settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleRotatePasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPasscode.trim().length < 8) {
      onToast('error', 'New Admin Passcode must be at least 8 characters long.');
      return;
    }
    setRotatingPasscode(true);
    try {
      await rotateAdminPasscode(newPasscode.trim());
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'security.passcode_rotated',
        targetType: 'adminAuth',
        targetId: 'passcode',
        summary: 'Rotated Administrator Portal access passcode',
      });
      setNewPasscode('');
      onToast('success', 'Administrator Portal passcode rotated.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to rotate passcode.');
    } finally {
      setRotatingPasscode(false);
    }
  };

  const handleStart2fa = async () => {
    setTotpBusy(true);
    try {
      const res = await enrollAdminTotp();
      setTotpSecret(res.secretBase32);
      setTotpUri(res.otpAuthUri);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to start 2FA enrollment.');
    } finally {
      setTotpBusy(false);
    }
  };

  const handleVerify2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (totpVerifyCode.trim().length !== 6) {
      onToast('error', 'Enter the 6-digit code from your authenticator app.');
      return;
    }
    setTotpBusy(true);
    try {
      await verifyAdminTotp(totpVerifyCode.trim());
      await updateAdminUserRecord(session.uid, { twoFactorEnabled: true });
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'security.2fa_enabled',
        targetType: 'adminUser',
        targetId: session.uid,
        summary: `Verified and enabled TOTP 2FA for ${session.email}`,
      });
      setTotpSecret(null);
      setTotpUri(null);
      setTotpVerifyCode('');
      onToast('success', 'TOTP Two-Factor Authentication is now active on your account.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : '2FA verification failed.');
    } finally {
      setTotpBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'general', label: 'General & Brand' },
          { id: 'security', label: 'Security & 2FA' },
          { id: 'api', label: 'API & Timeouts' },
          { id: 'reports', label: 'Report Retention' },
          { id: 'toggles', label: 'Platform Switches' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as typeof tab)}
            className={`px-4 py-2 text-xs font-semibold rounded-lg border transition-colors ${
              tab === t.id
                ? 'bg-emerald-600 border-emerald-500 text-white'
                : 'bg-[#111827] border-slate-800 text-slate-300 hover:text-white'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <form
        onSubmit={handleSaveSettings}
        className="bg-[#111827] border border-slate-800/80 rounded-xl p-6 space-y-5 text-xs"
      >
        {tab === 'general' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="space-y-1.5">
              <span className="text-slate-300 font-medium block">Platform Name</span>
              <input
                type="text"
                value={draft.platformName}
                onChange={(e) => setDraft({ ...draft, platformName: e.target.value })}
                className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100"
              />
            </label>
            <label className="space-y-1.5">
              <span className="text-slate-300 font-medium block">Support Contact Email</span>
              <input
                type="email"
                value={draft.supportEmail}
                onChange={(e) => setDraft({ ...draft, supportEmail: e.target.value })}
                className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1.5 md:col-span-2">
              <span className="text-slate-300 font-medium block">Brand Tagline</span>
              <input
                type="text"
                value={draft.brandTagline}
                onChange={(e) => setDraft({ ...draft, brandTagline: e.target.value })}
                className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100"
              />
            </label>
          </div>
        )}

        {tab === 'security' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className="space-y-1.5">
                <span className="text-slate-300 font-medium block">
                  Admin Session Timeout (Minutes)
                </span>
                <input
                  type="number"
                  min={5}
                  max={1440}
                  value={draft.sessionTimeoutMinutes}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      sessionTimeoutMinutes: Math.max(5, Number(e.target.value) || 120),
                    })
                  }
                  className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg font-mono text-slate-100"
                />
              </label>
              <label className="space-y-1.5">
                <span className="text-slate-300 font-medium block">
                  Brute-Force Lockout Threshold (Attempts)
                </span>
                <input
                  type="number"
                  min={3}
                  max={20}
                  value={draft.maxFailedLogins}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      maxFailedLogins: Math.max(3, Number(e.target.value) || 5),
                    })
                  }
                  className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg font-mono text-slate-100"
                />
              </label>
            </div>
            <label className="flex items-center gap-2.5 cursor-pointer text-slate-200">
              <input
                type="checkbox"
                checked={draft.enforceEmailVerification}
                onChange={(e) =>
                  setDraft({ ...draft, enforceEmailVerification: e.target.checked })
                }
                className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-emerald-500"
              />
              <span>Require verified email on admin claims and sensitive actions</span>
            </label>
            <label className="flex items-center gap-2.5 cursor-pointer text-slate-200">
              <input
                type="checkbox"
                checked={draft.requireAdmin2FA}
                onChange={(e) => setDraft({ ...draft, requireAdmin2FA: e.target.checked })}
                className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-emerald-500"
              />
              <span>Require TOTP 2FA on Admin Portal logins (once enrolled)</span>
            </label>
          </div>
        )}

        {tab === 'api' && (
          <div className="space-y-3 max-w-md">
            <label className="space-y-1.5 block">
              <span className="text-slate-300 font-medium block">
                Default Upstream API Timeout (Milliseconds)
              </span>
              <input
                type="number"
                min={5000}
                max={120000}
                step={1000}
                value={draft.defaultApiTimeoutMs}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    defaultApiTimeoutMs: Math.max(5000, Number(e.target.value) || 30000),
                  })
                }
                className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg font-mono text-slate-100"
              />
            </label>
          </div>
        )}

        {tab === 'reports' && (
          <div className="space-y-4">
            <label className="space-y-1.5 block max-w-xs">
              <span className="text-slate-300 font-medium block">
                Report Retention Policy (Days)
              </span>
              <input
                type="number"
                min={7}
                max={3650}
                value={draft.reportRetentionDays}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    reportRetentionDays: Math.max(7, Number(e.target.value) || 90),
                  })
                }
                className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg font-mono text-slate-100"
              />
            </label>
            <div className="space-y-2">
              <span className="text-slate-300 font-medium block">Enabled Export Formats</span>
              <div className="flex gap-4">
                {(['pdf', 'csv', 'json'] as ReportFormat[]).map((fmt) => {
                  const checked = draft.defaultReportFormats.includes(fmt);
                  return (
                    <label key={fmt} className="flex items-center gap-2 cursor-pointer uppercase font-mono text-slate-200">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          const next = e.target.checked
                            ? [...draft.defaultReportFormats, fmt]
                            : draft.defaultReportFormats.filter((f) => f !== fmt);
                          setDraft({
                            ...draft,
                            defaultReportFormats: next.length ? next : ['pdf'],
                          });
                        }}
                        className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-emerald-500"
                      />
                      <span>{fmt}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {tab === 'toggles' && (
          <div className="space-y-4">
            <label className="flex items-center gap-2.5 cursor-pointer text-slate-200">
              <input
                type="checkbox"
                checked={draft.registrationEnabled}
                onChange={(e) => setDraft({ ...draft, registrationEnabled: e.target.checked })}
                className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-emerald-500"
              />
              <span>Allow New Public Workspace Registrations (`/register`)</span>
            </label>
            <label className="flex items-center gap-2.5 cursor-pointer text-amber-300">
              <input
                type="checkbox"
                checked={draft.maintenanceMode}
                onChange={(e) => setDraft({ ...draft, maintenanceMode: e.target.checked })}
                className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-amber-500"
              />
              <span>Platform Maintenance Mode (Blocks public & customer scan traffic)</span>
            </label>
            <label className="space-y-1.5 block">
              <span className="text-slate-300 font-medium block">Maintenance Banner Message</span>
              <textarea
                rows={2}
                value={draft.maintenanceMessage}
                onChange={(e) => setDraft({ ...draft, maintenanceMessage: e.target.value })}
                className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100"
              />
            </label>
          </div>
        )}

        <div className="pt-4 border-t border-slate-800/80 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Save Settings</span>
          </button>
        </div>
      </form>

      {tab === 'security' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
          {/* Passcode Rotation */}
          <section className="bg-[#111827] border border-slate-800/80 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-emerald-400" />
              <h3 className="text-sm font-semibold text-slate-100">
                Rotate Admin Portal Access Passcode
              </h3>
            </div>
            <form onSubmit={handleRotatePasscode} className="space-y-3">
              <input
                type="password"
                required
                minLength={8}
                value={newPasscode}
                onChange={(e) => setNewPasscode(e.target.value)}
                placeholder="New strong passcode (min 8 chars)"
                autoComplete="new-password"
                className="w-full px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg font-mono text-slate-100"
              />
              <button
                type="submit"
                disabled={rotatingPasscode}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold"
              >
                {rotatingPasscode ? 'Rotating...' : 'Rotate Portal Passcode'}
              </button>
            </form>
          </section>

          {/* Personal TOTP 2FA Enrollment */}
          <section className="bg-[#111827] border border-slate-800/80 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Lock className="w-4 h-4 text-emerald-400" />
              <h3 className="text-sm font-semibold text-slate-100">
                Your TOTP Two-Factor Authentication
              </h3>
            </div>
            <p className="text-slate-400">
              Current state:{' '}
              <span className="font-mono text-emerald-400">
                {session.twoFactorEnabled ? 'Enabled' : 'Not Enrolled'}
              </span>
            </p>
            {!totpSecret ? (
              <button
                type="button"
                disabled={totpBusy}
                onClick={() => void handleStart2fa()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{session.twoFactorEnabled ? 'Re-enroll TOTP Secret' : 'Enroll TOTP Authenticator'}</span>
              </button>
            ) : (
              <form onSubmit={handleVerify2fa} className="space-y-3">
                <div className="p-3 rounded-lg bg-[#090E1A] border border-slate-800 space-y-1.5">
                  <div className="text-slate-400">Manual Secret Key (Base32):</div>
                  <div className="font-mono text-emerald-400 break-all">{totpSecret}</div>
                  {totpUri && (
                    <div className="text-[11px] font-mono text-slate-500 break-all">{totpUri}</div>
                  )}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={totpVerifyCode}
                    onChange={(e) => setTotpVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Enter 6-digit code"
                    className="flex-1 px-3 py-2 bg-[#090E1A] border border-slate-800 rounded-lg font-mono text-slate-100"
                  />
                  <button
                    type="submit"
                    disabled={totpBusy}
                    className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
                  >
                    Verify & Enable
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
