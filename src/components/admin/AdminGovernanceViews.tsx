import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Bell,
  CheckCircle2,
  KeyRound,
  Lock,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import {
  appendAuditLogApi,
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
  MaintenanceServiceKey,
  MaintenanceServiceState,
  NotificationLogRecord,
  ReportFormat,
  SystemHealthSnapshot,
  SystemSettingsConfig,
} from '../../shared/types.ts';
import {
  MP_INPUT_CLASS,
  MP_SELECT_CLASS,
  MpBadge,
  MpButton,
  MpCard,
  MpSkeleton,
} from '../ui/MonochromePrimitives.tsx';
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
      await saveSystemSettingsFirestore(updated).catch(() => {});
      const auditPayload = {
        action: 'monitoring.alerts_updated',
        targetType: 'systemSettings',
        targetId: 'global',
        summary: `Updated alert rules (emailAlerts=${updated.emailAlertsEnabled}, tlsWarningDays=${updated.tlsExpiryWarningDays})`,
      };
      await appendAuditLogApi(auditPayload).catch(() => {});
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        ...auditPayload,
      }).catch(() => {});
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
      <MpCard className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#172033] dark:text-[#F8FAFC]" />
            <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
              Platform Monitoring & Alert Rules
            </h3>
          </div>
          {isSuper && (
            <MpButton
              variant="primary"
              size="sm"
              loading={saving}
              onClick={() => void handleSaveAlerts()}
            >
              Save Alert Configuration
            </MpButton>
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
                className="p-3.5 rounded-xl bg-[#F0F2FA] dark:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650] flex items-center justify-between gap-3 cursor-pointer"
              >
                <span className="text-[#172033] dark:text-[#F8FAFC] font-medium">{item.label}</span>
                <input
                  type="checkbox"
                  disabled={!isSuper}
                  checked={Boolean(draft[k])}
                  onChange={(e) => setDraft({ ...draft, [k]: e.target.checked })}
                  className="h-4 w-4 rounded border-[#E4E8F0] dark:border-[#293650] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                />
              </label>
            );
          })}
        </div>

        <div className="max-w-xs text-xs space-y-1.5">
          <label className="text-[#172033] dark:text-[#F8FAFC] font-medium block">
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
            className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
          />
        </div>
      </MpCard>

      <MpCard className="overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E4E8F0] dark:border-[#293650]">
          <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
            Notification Delivery Logs ({notificationLogs.length})
          </h3>
        </div>
        {notificationLogs.length === 0 ? (
          <div className="p-6 text-xs text-[#8791A3] dark:text-[#75819A]">
            No notification dispatches recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E4E8F0] dark:border-[#293650] bg-[#F0F2FA] dark:bg-[#1B2740] text-[#596579] dark:text-[#A7B1C5]">
                  <th className="py-3 px-4 font-semibold">Timestamp</th>
                  <th className="py-3 px-4 font-semibold">Category</th>
                  <th className="py-3 px-4 font-semibold">Recipient</th>
                  <th className="py-3 px-4 font-semibold">Subject</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E8F0] dark:divide-[#293650]">
                {notificationLogs.map((n) => (
                  <tr key={n.id} className="hover:bg-[#F0F2FA]/70 dark:hover:bg-[#1B2740]/70 transition-colors">
                    <td className="py-2.5 px-4 font-mono text-[#596579] dark:text-[#A7B1C5] whitespace-nowrap">
                      {formatDateTime(timestampToMillis(n.createdAt))}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#172033] dark:text-[#F8FAFC]">{n.category}</td>
                    <td className="py-2.5 px-4 font-mono text-[#596579] dark:text-[#A7B1C5]">{n.recipient}</td>
                    <td className="py-2.5 px-4 text-[#172033] dark:text-[#F8FAFC]">{n.subject}</td>
                    <td className="py-2.5 px-4">
                      <MpBadge tone={n.status === 'sent' ? 'black' : n.status === 'failed' ? 'outline' : 'soft'}>
                        {n.status}
                      </MpBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </MpCard>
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
          <MpButton
            variant={logTab === 'audit' ? 'primary' : 'outline'}
            size="sm"
            onClick={() => setLogTab('audit')}
          >
            Admin Audit Trail ({logs.length})
          </MpButton>
          <MpButton
            variant={logTab === 'auth' ? 'primary' : 'outline'}
            size="sm"
            onClick={() => setLogTab('auth')}
          >
            Login &amp; Auth Activity ({loginLogs.length})
          </MpButton>
        </div>
      </div>

      <MpCard soft className="p-4 text-xs text-[#596579] dark:text-[#A7B1C5]">
        {logTab === 'audit' ? (
          <>
            Audit logs are append-only in Firestore (
            <span className="font-mono text-[#172033] dark:text-[#F8FAFC]">allow update, delete: if false</span>) to
            preserve tamper-evident administrative history.
          </>
        ) : (
          'Authentication events capture customer and administrator logins, logouts, lockouts, verifications, and password resets.'
        )}
      </MpCard>

      <MpCard className="p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#8791A3] dark:text-[#75819A] absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              logTab === 'audit'
                ? 'Search by actor email, action, target ID, or summary...'
                : 'Search by email, method, reason, or IP...'
            }
            className={`${MP_INPUT_CLASS} pl-9 py-2 text-xs`}
          />
        </div>
        {logTab === 'audit' ? (
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className={`${MP_SELECT_CLASS} text-xs font-mono`}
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
            className={`${MP_SELECT_CLASS} text-xs`}
          >
            <option value="all">All Portals</option>
            <option value="user">User Portal (/login)</option>
            <option value="admin">Admin Portal (/admin/login)</option>
          </select>
        )}
      </MpCard>

      {logTab === 'audit' ? (
        filtered.length === 0 ? (
          <AdminEmptyState
            title="No Audit Events Recorded"
            description="Sensitive logins, role changes, API key updates, refunds, and settings changes appear here."
          />
        ) : (
          <MpCard className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E4E8F0] dark:border-[#293650] bg-[#F0F2FA] dark:bg-[#1B2740] text-[#596579] dark:text-[#A7B1C5]">
                    <th className="py-3 px-4 font-semibold">Timestamp</th>
                    <th className="py-3 px-4 font-semibold">Actor</th>
                    <th className="py-3 px-4 font-semibold">Action</th>
                    <th className="py-3 px-4 font-semibold">Target</th>
                    <th className="py-3 px-4 font-semibold">Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E8F0] dark:divide-[#293650]">
                  {filtered.map((l) => (
                    <tr key={l.id} className="hover:bg-[#F0F2FA]/70 dark:hover:bg-[#1B2740]/70 transition-colors">
                      <td className="py-2.5 px-4 font-mono text-[#596579] dark:text-[#A7B1C5] whitespace-nowrap">
                        {formatDateTime(timestampToMillis(l.createdAt))}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-mono text-[#172033] dark:text-[#F8FAFC]">{l.actorEmail}</div>
                        <div className="text-[11px] text-[#596579] dark:text-[#A7B1C5]">
                          {ADMIN_ROLE_LABELS[l.actorRole] || l.actorRole}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 font-mono font-medium text-[#172033] dark:text-[#F8FAFC]">{l.action}</td>
                      <td className="py-2.5 px-4 font-mono text-[#596579] dark:text-[#A7B1C5]">
                        {l.targetType}:{l.targetId}
                      </td>
                      <td className="py-2.5 px-4 text-[#172033] dark:text-[#F8FAFC] max-w-md">{l.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </MpCard>
        )
      ) : filteredLoginLogs.length === 0 ? (
        <AdminEmptyState
          title="No Login Activity Recorded"
          description="Authentication attempts, lockouts, logouts, and password resets appear here."
        />
      ) : (
        <MpCard className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E4E8F0] dark:border-[#293650] bg-[#F0F2FA] dark:bg-[#1B2740] text-[#596579] dark:text-[#A7B1C5]">
                  <th className="py-3 px-4 font-semibold">Timestamp</th>
                  <th className="py-3 px-4 font-semibold">Email</th>
                  <th className="py-3 px-4 font-semibold">Portal / Role</th>
                  <th className="py-3 px-4 font-semibold">Method</th>
                  <th className="py-3 px-4 font-semibold">Outcome</th>
                  <th className="py-3 px-4 font-semibold">Detail / IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E8F0] dark:divide-[#293650]">
                {filteredLoginLogs.map((l) => (
                  <tr key={l.id} className="hover:bg-[#F0F2FA]/70 dark:hover:bg-[#1B2740]/70 transition-colors">
                    <td className="py-2.5 px-4 font-mono text-[#596579] dark:text-[#A7B1C5] whitespace-nowrap">
                      {formatDateTime(Date.parse(l.createdAt))}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#172033] dark:text-[#F8FAFC]">{l.email}</td>
                    <td className="py-2.5 px-4">
                      <span className="font-mono font-medium text-[#172033] dark:text-[#F8FAFC]">{l.portal}</span>{' '}
                      <span className="text-[#8791A3] dark:text-[#75819A]">({l.role})</span>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#596579] dark:text-[#A7B1C5]">{l.method}</td>
                    <td className="py-2.5 px-4">
                      <MpBadge tone={l.outcome === 'success' ? 'black' : 'outline'}>
                        {l.outcome}
                      </MpBadge>
                    </td>
                    <td className="py-2.5 px-4 text-[#172033] dark:text-[#F8FAFC]">
                      <div>{l.reason || '—'}</div>
                      <div className="font-mono text-[11px] text-[#8791A3] dark:text-[#75819A]">{l.ip}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </MpCard>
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
      await saveSystemSettingsFirestore(updated).catch(() => {});
      const auditPayload = {
        action: nextMaint ? 'platform.maintenance_enabled' : 'platform.maintenance_disabled',
        targetType: 'systemSettings',
        targetId: 'global',
        summary: `${nextMaint ? 'Enabled' : 'Disabled'} Platform Maintenance Mode`,
      };
      await appendAuditLogApi(auditPayload).catch(() => {});
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        ...auditPayload,
      }).catch(() => {});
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
    return <MpSkeleton className="h-64 rounded-xl" />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">
          Real-time server diagnostics, memory telemetry, integration readiness, and maintenance switches.
        </div>
        <MpButton
          variant="outline"
          size="sm"
          loading={probing}
          onClick={() => void loadHealth(true)}
        >
          {!probing && <RefreshCw className="w-3.5 h-3.5" />}
          <span>Run Live Health Probe</span>
        </MpButton>
      </div>

      {health && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <MpCard className="p-5 space-y-1.5">
              <div className="flex items-center gap-2 text-[#596579] dark:text-[#A7B1C5]">
                <Server className="w-3.5 h-3.5 text-[#172033] dark:text-[#F8FAFC]" />
                <span>Backend Runtime</span>
              </div>
              <div className="text-base font-semibold text-[#172033] dark:text-[#F8FAFC]">Healthy ({health.nodeVersion})</div>
              <div className="font-mono text-[#596579] dark:text-[#A7B1C5] tabular-nums">
                Uptime: {health.uptimeSeconds}s · RSS {health.memoryRssMb} MB
              </div>
            </MpCard>

            <MpCard className="p-5 space-y-1.5">
              <div className="flex items-center gap-2 text-[#596579] dark:text-[#A7B1C5]">
                <Activity className="w-3.5 h-3.5 text-[#172033] dark:text-[#F8FAFC]" />
                <span>Geekflare Engine</span>
              </div>
              <div className="text-base font-semibold text-[#172033] dark:text-[#F8FAFC]">
                {health.geekflareConfigured ? 'Key Configured' : 'Unconfigured'}
              </div>
              <div className="text-[#596579] dark:text-[#A7B1C5]">
                {health.geekflareReachabilityMessage ||
                  `Source: ${health.geekflareSource} (${health.geekflareMaskedKey || 'none'})`}
              </div>
            </MpCard>

            <MpCard className="p-5 space-y-1.5">
              <div className="flex items-center gap-2 text-[#596579] dark:text-[#A7B1C5]">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#172033] dark:text-[#F8FAFC]" />
                <span>Report & AI Engines</span>
              </div>
              <div className="text-base font-semibold text-[#172033] dark:text-[#F8FAFC]">
                Reports: {health.reportEngine.status}
              </div>
              <div className="font-mono text-[#596579] dark:text-[#A7B1C5] tabular-nums">
                Active Jobs: {health.reportEngine.activeJobs} · Gemini:{' '}
                {health.geminiConfigured ? 'Ready' : 'Off'}
              </div>
            </MpCard>

            <MpCard className="p-5 space-y-1.5">
              <div className="flex items-center gap-2 text-[#596579] dark:text-[#A7B1C5]">
                <Wrench className="w-3.5 h-3.5 text-[#172033] dark:text-[#F8FAFC]" />
                <span>Maintenance & Gateway</span>
              </div>
              <div className="text-base font-semibold text-[#172033] dark:text-[#F8FAFC]">
                {health.maintenanceMode ? 'Maintenance Active' : 'Normal Operation'}
              </div>
              <div className="font-mono text-[#596579] dark:text-[#A7B1C5]">
                Razorpay Webhook: {health.razorpayWebhookConfigured ? 'Configured' : 'Unconfigured'}
              </div>
            </MpCard>
          </div>

          {isSuper && (
            <MpCard className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
              <div className="space-y-1">
                <div className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">Platform Maintenance Mode</div>
                <p className="text-[#596579] dark:text-[#A7B1C5]">
                  When active, public pages and customer dashboards display the maintenance notice and scan endpoints pause, while administrators retain access to `/admin`.
                </p>
              </div>
              <MpButton
                variant={health.maintenanceMode ? 'primary' : 'outline'}
                size="sm"
                onClick={() => setConfirmMaint(true)}
              >
                {health.maintenanceMode ? 'Disable Maintenance Mode' : 'Enable Maintenance Mode'}
              </MpButton>
            </MpCard>
          )}

          <MpCard className="overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E4E8F0] dark:border-[#293650]">
              <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
                Recent Backend API Errors ({health.recentApiErrors.length})
              </h3>
            </div>
            {health.recentApiErrors.length === 0 ? (
              <div className="p-6 text-xs text-[#8791A3] dark:text-[#75819A]">
                Zero failed upstream API calls in the active runtime ring buffer.
              </div>
            ) : (
              <div className="divide-y divide-[#E4E8F0] dark:divide-[#293650] text-xs">
                {health.recentApiErrors.map((err) => (
                  <div key={err.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-semibold text-[#172033] dark:text-[#F8FAFC]">{err.endpoint}</span> ·{' '}
                      <span className="font-mono text-[#596579] dark:text-[#A7B1C5]">{err.target}</span>
                      <div className="text-[#596579] dark:text-[#A7B1C5] mt-0.5">{err.errorMessage || 'Upstream failure'}</div>
                    </div>
                    <span className="font-mono text-[#8791A3] dark:text-[#75819A]">{new Date(err.createdAt).toLocaleString()}</span>
                  </div>
                ))}
              </div>
            )}
          </MpCard>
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

const MAINTENANCE_SERVICES_META: Array<{ key: MaintenanceServiceKey; label: string }> = [
  { key: 'platform', label: 'Website Platform' },
  { key: 'dashboard', label: 'User Dashboard' },
  { key: 'auth', label: 'Authentication' },
  { key: 'monitoring', label: 'Website Monitoring' },
  { key: 'tools', label: 'DNS & Network Tools' },
  { key: 'reports', label: 'Reports & Analytics' },
];

function isoToDateTimeLocal(iso?: string): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function dateTimeLocalToIso(localStr: string): string {
  if (!localStr.trim()) return '';
  const ms = Date.parse(localStr);
  return Number.isNaN(ms) ? '' : new Date(ms).toISOString();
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
      await saveSystemSettingsFirestore(updated).catch(() => {});
      const auditPayload = {
        action: 'settings.global_updated',
        targetType: 'systemSettings',
        targetId: 'global',
        summary: `Updated global platform configuration (${tab} tab)`,
      };
      await appendAuditLogApi(auditPayload).catch(() => {});
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        ...auditPayload,
      }).catch(() => {});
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
      const auditPayload = {
        action: 'security.passcode_rotated',
        targetType: 'adminAuth',
        targetId: 'passcode',
        summary: 'Rotated Administrator Portal access passcode',
      };
      await appendAuditLogApi(auditPayload).catch(() => {});
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        ...auditPayload,
      }).catch(() => {});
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
      await updateAdminUserRecord(session.uid, { twoFactorEnabled: true }).catch(() => {});
      const auditPayload = {
        action: 'security.2fa_enabled',
        targetType: 'adminUser',
        targetId: session.uid,
        summary: `Verified and enabled TOTP 2FA for ${session.email}`,
      };
      await appendAuditLogApi(auditPayload).catch(() => {});
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        ...auditPayload,
      }).catch(() => {});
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
          <MpButton
            key={t.id}
            variant={tab === t.id ? 'primary' : 'outline'}
            size="sm"
            onClick={() => setTab(t.id as typeof tab)}
          >
            {t.label}
          </MpButton>
        ))}
      </div>

      <MpCard className="p-6">
        <form onSubmit={handleSaveSettings} className="space-y-5 text-xs">
          {tab === 'general' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className="space-y-1.5">
                <span className="text-[#172033] dark:text-[#F8FAFC] font-medium block">Platform Name</span>
                <input
                  type="text"
                  value={draft.platformName}
                  onChange={(e) => setDraft({ ...draft, platformName: e.target.value })}
                  className={`${MP_INPUT_CLASS} py-2 text-xs`}
                />
              </label>
              <label className="space-y-1.5">
                <span className="text-[#172033] dark:text-[#F8FAFC] font-medium block">Support Contact Email</span>
                <input
                  type="email"
                  value={draft.supportEmail}
                  onChange={(e) => setDraft({ ...draft, supportEmail: e.target.value })}
                  className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
                />
              </label>
              <label className="space-y-1.5 md:col-span-2">
                <span className="text-[#172033] dark:text-[#F8FAFC] font-medium block">Brand Tagline</span>
                <input
                  type="text"
                  value={draft.brandTagline}
                  onChange={(e) => setDraft({ ...draft, brandTagline: e.target.value })}
                  className={`${MP_INPUT_CLASS} py-2 text-xs`}
                />
              </label>
            </div>
          )}

          {tab === 'security' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="space-y-1.5">
                  <span className="text-[#172033] dark:text-[#F8FAFC] font-medium block">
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
                    className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
                  />
                </label>
                <label className="space-y-1.5">
                  <span className="text-[#172033] dark:text-[#F8FAFC] font-medium block">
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
                    className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
                  />
                </label>
              </div>
              <label className="flex items-center gap-2.5 cursor-pointer text-[#172033] dark:text-[#F8FAFC]">
                <input
                  type="checkbox"
                  checked={draft.enforceEmailVerification}
                  onChange={(e) =>
                    setDraft({ ...draft, enforceEmailVerification: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-[#E4E8F0] dark:border-[#293650] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                />
                <span>Require verified email on admin claims and sensitive actions</span>
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer text-[#172033] dark:text-[#F8FAFC]">
                <input
                  type="checkbox"
                  checked={draft.requireAdmin2FA}
                  onChange={(e) => setDraft({ ...draft, requireAdmin2FA: e.target.checked })}
                  className="h-4 w-4 rounded border-[#E4E8F0] dark:border-[#293650] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                />
                <span>Require TOTP 2FA on Admin Portal logins (once enrolled)</span>
              </label>
            </div>
          )}

          {tab === 'api' && (
            <div className="space-y-3 max-w-md">
              <label className="space-y-1.5 block">
                <span className="text-[#172033] dark:text-[#F8FAFC] font-medium block">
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
                  className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
                />
              </label>
            </div>
          )}

          {tab === 'reports' && (
            <div className="space-y-4">
              <label className="space-y-1.5 block max-w-xs">
                <span className="text-[#172033] dark:text-[#F8FAFC] font-medium block">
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
                  className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
                />
              </label>
              <div className="space-y-2">
                <span className="text-[#172033] dark:text-[#F8FAFC] font-medium block">Enabled Export Formats</span>
                <div className="flex gap-4">
                  {(['pdf', 'csv', 'json'] as ReportFormat[]).map((fmt) => {
                    const checked = draft.defaultReportFormats.includes(fmt);
                    return (
                      <label key={fmt} className="flex items-center gap-2 cursor-pointer uppercase font-mono text-[#172033] dark:text-[#F8FAFC]">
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
                          className="h-4 w-4 rounded border-[#E4E8F0] dark:border-[#293650] accent-[#7C3AED] dark:accent-[#8B5CF6]"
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
            <div className="space-y-6">
              <div className="space-y-3">
                <label className="flex items-center gap-2.5 cursor-pointer text-[#172033] dark:text-[#F8FAFC]">
                  <input
                    type="checkbox"
                    checked={draft.registrationEnabled}
                    onChange={(e) => setDraft({ ...draft, registrationEnabled: e.target.checked })}
                    className="h-4 w-4 rounded border-[#E4E8F0] dark:border-[#293650] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                  />
                  <span>Allow New Public Workspace Registrations (`/register`)</span>
                </label>

                <div className="p-4 rounded-xl border border-[#E4E8F0] dark:border-[#293650] bg-[#F0F2FA] dark:bg-[#1B2740] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <label className="flex items-center gap-2.5 cursor-pointer text-[#172033] dark:text-[#F8FAFC] font-semibold">
                    <input
                      type="checkbox"
                      checked={draft.maintenanceMode}
                      onChange={(e) => setDraft({ ...draft, maintenanceMode: e.target.checked })}
                      className="h-4 w-4 rounded border-[#E4E8F0] dark:border-[#293650] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                    />
                    <span>Enable Platform Maintenance Mode (Blocks non-admin traffic)</span>
                  </label>
                  <MpBadge tone={draft.maintenanceMode ? 'black' : 'outline'}>
                    {draft.maintenanceMode ? 'Maintenance Active' : 'Platform Live'}
                  </MpBadge>
                </div>
              </div>

              <div className="border-t border-[#E4E8F0] dark:border-[#293650] pt-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
                      Maintenance Page & Status Configuration
                    </h4>
                    <p className="text-[11px] text-[#596579] dark:text-[#A7B1C5] mt-0.5">
                      Only fields configured below appear publicly on the maintenance screen. Blank fields remain hidden rather than showing placeholder values.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <label className="space-y-1.5 block">
                    <span className="text-[#172033] dark:text-[#F8FAFC] font-medium block">
                      Maintenance Heading (Optional)
                    </span>
                    <input
                      type="text"
                      maxLength={160}
                      placeholder="WE'LL BE BACK SHORTLY."
                      value={draft.maintenanceHeading ?? ''}
                      onChange={(e) =>
                        setDraft({ ...draft, maintenanceHeading: e.target.value })
                      }
                      className={`${MP_INPUT_CLASS} py-2 text-xs`}
                    />
                  </label>

                  <label className="space-y-1.5 block">
                    <span className="text-[#172033] dark:text-[#F8FAFC] font-medium block">
                      Support / Contact Link
                    </span>
                    <input
                      type="text"
                      maxLength={300}
                      placeholder="/contact or mailto:support@meshpilot.io"
                      value={draft.maintenanceSupportUrl ?? ''}
                      onChange={(e) =>
                        setDraft({ ...draft, maintenanceSupportUrl: e.target.value })
                      }
                      className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
                    />
                  </label>

                  <label className="space-y-1.5 block md:col-span-2">
                    <span className="text-[#172033] dark:text-[#F8FAFC] font-medium block">
                      Primary Maintenance Message
                    </span>
                    <textarea
                      rows={2}
                      maxLength={500}
                      value={draft.maintenanceMessage}
                      onChange={(e) =>
                        setDraft({ ...draft, maintenanceMessage: e.target.value })
                      }
                      className={`${MP_INPUT_CLASS} text-xs`}
                    />
                  </label>

                  <label className="space-y-1.5 block md:col-span-2">
                    <span className="text-[#172033] dark:text-[#F8FAFC] font-medium block">
                      Reason for Maintenance (Optional)
                    </span>
                    <input
                      type="text"
                      maxLength={500}
                      placeholder="e.g., Core database indexing and TLS node certificate rotation"
                      value={draft.maintenanceReason ?? ''}
                      onChange={(e) =>
                        setDraft({ ...draft, maintenanceReason: e.target.value })
                      }
                      className={`${MP_INPUT_CLASS} py-2 text-xs`}
                    />
                  </label>

                  <label className="space-y-1.5 block">
                    <div className="flex items-center justify-between">
                      <span className="text-[#172033] dark:text-[#F8FAFC] font-medium">Start Date & Time</span>
                      {draft.maintenanceStartAt && (
                        <button
                          type="button"
                          onClick={() => setDraft({ ...draft, maintenanceStartAt: '' })}
                          className="text-[11px] text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] underline cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <input
                      type="datetime-local"
                      value={isoToDateTimeLocal(draft.maintenanceStartAt)}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          maintenanceStartAt: dateTimeLocalToIso(e.target.value),
                        })
                      }
                      className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
                    />
                  </label>

                  <label className="space-y-1.5 block">
                    <div className="flex items-center justify-between">
                      <span className="text-[#172033] dark:text-[#F8FAFC] font-medium">
                        Expected Completion Date & Time
                      </span>
                      {draft.maintenanceEndAt && (
                        <button
                          type="button"
                          onClick={() => setDraft({ ...draft, maintenanceEndAt: '' })}
                          className="text-[11px] text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] underline cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <input
                      type="datetime-local"
                      value={isoToDateTimeLocal(draft.maintenanceEndAt)}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          maintenanceEndAt: dateTimeLocalToIso(e.target.value),
                        })
                      }
                      className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
                    />
                  </label>

                  <label className="space-y-1.5 block md:col-span-2">
                    <span className="text-[#172033] dark:text-[#F8FAFC] font-medium block">
                      Latest Administrator Update (Optional)
                    </span>
                    <textarea
                      rows={2}
                      maxLength={1000}
                      placeholder="e.g., Primary scanner workers updated; verifying regional probe health."
                      value={draft.maintenanceLatestUpdate ?? ''}
                      onChange={(e) =>
                        setDraft({ ...draft, maintenanceLatestUpdate: e.target.value })
                      }
                      className={`${MP_INPUT_CLASS} text-xs`}
                    />
                  </label>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[#172033] dark:text-[#F8FAFC] font-medium">
                        Progress Percentage (Optional 0–100%)
                      </span>
                      {typeof draft.maintenanceProgressPercent === 'number' && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraft({ ...draft, maintenanceProgressPercent: null })
                          }
                          className="text-[11px] text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] underline cursor-pointer"
                        >
                          Omit Progress %
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        placeholder="Not configured (shows activity indicator)"
                        value={
                          typeof draft.maintenanceProgressPercent === 'number'
                            ? draft.maintenanceProgressPercent
                            : ''
                        }
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (raw === '') {
                            setDraft({ ...draft, maintenanceProgressPercent: null });
                          } else {
                            const num = Math.max(0, Math.min(100, Math.round(Number(raw))));
                            setDraft({
                              ...draft,
                              maintenanceProgressPercent: Number.isFinite(num) ? num : null,
                            });
                          }
                        }}
                        className={`${MP_INPUT_CLASS} py-2 text-xs font-mono tabular-nums`}
                      />
                    </div>
                  </div>

                  <div className="flex items-end pb-1.5">
                    <label className="flex items-center gap-2.5 cursor-pointer text-[#172033] dark:text-[#F8FAFC]">
                      <input
                        type="checkbox"
                        checked={draft.maintenanceRetryLater !== false}
                        onChange={(e) =>
                          setDraft({ ...draft, maintenanceRetryLater: e.target.checked })
                        }
                        className="h-4 w-4 rounded border-[#E4E8F0] dark:border-[#293650] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                      />
                      <span>Advise visitors to retry again later</span>
                    </label>
                  </div>
                </div>

                <div className="pt-3 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[#172033] dark:text-[#F8FAFC] font-semibold">
                      Affected Service Statuses
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            maintenanceServiceStatuses: {
                              platform: 'maintenance',
                              dashboard: 'maintenance',
                              auth: 'maintenance',
                              monitoring: 'maintenance',
                              tools: 'maintenance',
                              reports: 'maintenance',
                            },
                          })
                        }
                        className="text-[11px] px-2.5 py-1 rounded border border-[#E4E8F0] dark:border-[#293650] bg-white dark:bg-[#151F35] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] text-[#172033] dark:text-[#F8FAFC] cursor-pointer"
                      >
                        Mark All Maintenance
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDraft({ ...draft, maintenanceServiceStatuses: {} })
                        }
                        className="text-[11px] px-2.5 py-1 rounded border border-[#E4E8F0] dark:border-[#293650] bg-white dark:bg-[#151F35] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] text-[#596579] dark:text-[#A7B1C5] cursor-pointer"
                      >
                        Clear All
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {MAINTENANCE_SERVICES_META.map((svc) => {
                      const currentVal = draft.maintenanceServiceStatuses?.[svc.key] ?? '';
                      return (
                        <label
                          key={svc.key}
                          className="p-3 rounded-lg border border-[#E4E8F0] dark:border-[#293650] bg-white dark:bg-[#151F35] space-y-1.5 block"
                        >
                          <span className="text-[#172033] dark:text-[#F8FAFC] font-medium block text-xs">
                            {svc.label}
                          </span>
                          <select
                            value={currentVal}
                            onChange={(e) => {
                              const nextMap = { ...(draft.maintenanceServiceStatuses ?? {}) };
                              const val = e.target.value as MaintenanceServiceState | '';
                              if (!val) {
                                delete nextMap[svc.key];
                              } else {
                                nextMap[svc.key] = val;
                              }
                              setDraft({ ...draft, maintenanceServiceStatuses: nextMap });
                            }}
                            className={`${MP_SELECT_CLASS} w-full py-1.5 text-xs`}
                          >
                            <option value="">Status unavailable (unset)</option>
                            <option value="maintenance">Under Maintenance</option>
                            <option value="degraded">Degraded</option>
                            <option value="operational">Operational</option>
                            <option value="outage">Offline / Paused</option>
                          </select>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="pt-4 border-t border-[#E4E8F0] dark:border-[#293650] flex justify-end">
            <MpButton type="submit" variant="primary" size="md" loading={saving}>
              Save Settings
            </MpButton>
          </div>
        </form>
      </MpCard>

      {tab === 'security' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
          {/* Passcode Rotation */}
          <MpCard className="p-5 space-y-4">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#172033] dark:text-[#F8FAFC]" />
              <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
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
                className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
              />
              <MpButton type="submit" variant="secondary" size="sm" loading={rotatingPasscode}>
                {rotatingPasscode ? 'Rotating...' : 'Rotate Portal Passcode'}
              </MpButton>
            </form>
          </MpCard>

          {/* Personal TOTP 2FA Enrollment */}
          <MpCard className="p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Lock className="w-4 h-4 text-[#172033] dark:text-[#F8FAFC]" />
              <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
                Your TOTP Two-Factor Authentication
              </h3>
            </div>
            <p className="text-[#596579] dark:text-[#A7B1C5]">
              Current state:{' '}
              <MpBadge tone={session.twoFactorEnabled ? 'black' : 'soft'}>
                {session.twoFactorEnabled ? 'Enabled' : 'Not Enrolled'}
              </MpBadge>
            </p>
            {!totpSecret ? (
              <MpButton
                variant="primary"
                size="sm"
                loading={totpBusy}
                onClick={() => void handleStart2fa()}
              >
                {!totpBusy && <ShieldCheck className="w-3.5 h-3.5" />}
                <span>{session.twoFactorEnabled ? 'Re-enroll TOTP Secret' : 'Enroll TOTP Authenticator'}</span>
              </MpButton>
            ) : (
              <form onSubmit={handleVerify2fa} className="space-y-3">
                <div className="p-3 rounded-lg bg-[#F0F2FA] dark:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650] space-y-1.5">
                  <div className="text-[#596579] dark:text-[#A7B1C5]">Manual Secret Key (Base32):</div>
                  <div className="font-mono font-semibold text-[#172033] dark:text-[#F8FAFC] break-all">{totpSecret}</div>
                  {totpUri && (
                    <div className="text-[11px] font-mono text-[#8791A3] dark:text-[#75819A] break-all">{totpUri}</div>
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
                    className={`${MP_INPUT_CLASS} flex-1 py-2 text-xs font-mono`}
                  />
                  <MpButton type="submit" variant="primary" size="sm" loading={totpBusy}>
                    Verify & Enable
                  </MpButton>
                </div>
              </form>
            )}
          </MpCard>
        </div>
      )}
    </div>
  );
}
