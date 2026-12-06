import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Download,
  Eye,
  Globe,
  KeyRound,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  RotateCw,
  Search,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  appendAuditLogApi,
  deleteAdminReportApi,
  deleteAdminScanApi,
  downloadAdminReportFromServer,
  fetchAdminApiConfigStatus,
  retryScanOnServer,
  testGeekflareLiveConnection,
  updateAdminWebsiteApi,
  updateGeekflareRuntimeKey,
  type AdminApiConfigStatusResponse,
} from '../../lib/adminApiClient.ts';
import {
  appendAuditLog,
  deleteReportAsAdmin,
  deleteScanAsAdmin,
  hasVerifiedFirebaseClientSession,
  updateMonitoredWebsiteAdmin,
} from '../../lib/adminStore.ts';
import { timestampToMillis } from '../../lib/firestoreStore.ts';
import type {
  AdminSessionInfo,
  AdminUserRecord,
  CustomerProfileRecord,
  MonitoredWebsiteRecord,
  ReportFormat,
  ReportRecord,
  ScanRecord,
  ScanToolId,
} from '../../shared/types.ts';
import { TOOL_SPECS } from '../navigationConfig.ts';
import { ScanResultRenderer } from '../results/ScanResultRenderer.tsx';
import {
  MP_INPUT_CLASS,
  MP_SELECT_CLASS,
  MpBadge,
  MpButton,
  MpCard,
  MpModal,
  MpSkeleton,
} from '../ui/MonochromePrimitives.tsx';
import { AdminEmptyState, ConfirmationModal, formatDateTime, HorizontalDistributionChart } from './adminUi.tsx';

// ============================================================================
// 1. AdminApiManagementView (Super Admin Only)
// ============================================================================
interface AdminApiManagementViewProps {
  session: AdminSessionInfo;
  onToast: (tone: 'success' | 'error', msg: string) => void;
}

export function AdminApiManagementView({ session, onToast }: AdminApiManagementViewProps) {
  const [status, setStatus] = useState<AdminApiConfigStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [newKeyInput, setNewKeyInput] = useState('');
  const [savingKey, setSavingKey] = useState(false);
  const [probing, setProbing] = useState(false);
  const [probeResult, setProbeResult] = useState<{
    reachable: boolean;
    message: string;
    latencyMs: number | null;
  } | null>(null);

  const loadConfig = async () => {
    setLoading(true);
    try {
      const res = await fetchAdminApiConfigStatus();
      setStatus(res);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to load API telemetry.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadConfig();
  }, []);

  const handleSaveKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKeyInput.trim()) {
      onToast('error', 'Enter a valid Geekflare API key to apply runtime override.');
      return;
    }
    setSavingKey(true);
    try {
      await updateGeekflareRuntimeKey(newKeyInput.trim(), false);
      await appendAuditLogApi({
        action: 'api.geekflare_key_updated',
        targetType: 'apiConfig',
        targetId: 'geekflare',
        summary: 'Applied in-memory Geekflare API key runtime override',
      }).catch(() => {});
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'api.geekflare_key_updated',
        targetType: 'apiConfig',
        targetId: 'geekflare',
        summary: 'Applied in-memory Geekflare API key runtime override',
      }).catch(() => {});
      setNewKeyInput('');
      onToast('success', 'Geekflare runtime API key updated in server memory.');
      await loadConfig();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to update API key.');
    } finally {
      setSavingKey(false);
    }
  };

  const handleClearOverride = async () => {
    setSavingKey(true);
    try {
      await updateGeekflareRuntimeKey(null, true);
      await appendAuditLogApi({
        action: 'api.geekflare_key_cleared',
        targetType: 'apiConfig',
        targetId: 'geekflare',
        summary: 'Cleared Geekflare runtime key override; reverted to environment secret',
      }).catch(() => {});
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'api.geekflare_key_cleared',
        targetType: 'apiConfig',
        targetId: 'geekflare',
        summary: 'Cleared Geekflare runtime key override; reverted to environment secret',
      }).catch(() => {});
      onToast('success', 'Reverted Geekflare API key to server environment secret.');
      await loadConfig();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to clear override.');
    } finally {
      setSavingKey(false);
    }
  };

  const handleLiveProbe = async () => {
    setProbing(true);
    try {
      const res = await testGeekflareLiveConnection();
      setProbeResult(res);
      onToast(res.reachable ? 'success' : 'error', res.message);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Live probe failed.');
    } finally {
      setProbing(false);
    }
  };

  const toolUsageDist = useMemo(() => {
    if (!status) return [];
    const counts: Record<string, number> = {};
    for (const l of status.logs) {
      counts[l.tool] = (counts[l.tool] || 0) + 1;
    }
    return Object.entries(counts)
      .map(([tool, val]) => ({
        label: TOOL_SPECS[tool as ScanToolId]?.title ?? tool,
        value: val,
      }))
      .sort((a, b) => b.value - a.value);
  }, [status]);

  if (loading && !status) {
    return <MpSkeleton className="h-64 rounded-xl" />;
  }

  return (
    <div className="space-y-6">
      {/* Key Config & Live Probe */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <MpCard className="p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#172033] dark:text-[#F8FAFC]" />
              <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
                Geekflare API Credential Status
              </h3>
            </div>
            <MpButton
              variant="outline"
              size="xs"
              loading={probing}
              onClick={() => void handleLiveProbe()}
            >
              {!probing && <Activity className="w-3.5 h-3.5" />}
              <span>Test Live Connection</span>
            </MpButton>
          </div>

          <div className="p-4 rounded-xl bg-[#F0F2FA] dark:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650] text-xs space-y-2">
            <div className="flex justify-between">
              <span className="text-[#596579] dark:text-[#A7B1C5]">Configuration State</span>
              <MpBadge tone={status?.geekflareConfigured ? 'black' : 'outline'}>
                {status?.geekflareConfigured ? 'Configured' : 'Not Configured'}
              </MpBadge>
            </div>
            <div className="flex justify-between">
              <span className="text-[#596579] dark:text-[#A7B1C5]">Masked Key</span>
              <span className="font-mono text-[#172033] dark:text-[#F8FAFC]">{status?.geekflareMaskedKey || '—'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#596579] dark:text-[#A7B1C5]">Credential Source</span>
              <span className="font-mono text-[#172033] dark:text-[#F8FAFC]">{status?.geekflareSource || 'unconfigured'}</span>
            </div>
          </div>

          {probeResult && (
            <div
              className={`p-3 rounded-lg border text-xs ${
                probeResult.reachable
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-200'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-200'
              }`}
            >
              {probeResult.message}
            </div>
          )}

          <form onSubmit={handleSaveKey} className="space-y-3 pt-3 border-t border-[#E4E8F0] dark:border-[#293650] text-xs">
            <label className="block text-[#172033] dark:text-[#F8FAFC] font-medium">
              Runtime API Key Override (Memory-Only; never logged or persisted in browser/disk)
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="password"
                value={newKeyInput}
                onChange={(e) => setNewKeyInput(e.target.value)}
                placeholder="Paste new Geekflare API key..."
                autoComplete="new-password"
                className={`${MP_INPUT_CLASS} flex-1 py-2 text-xs font-mono`}
              />
              <MpButton type="submit" variant="primary" size="sm" loading={savingKey}>
                {savingKey ? 'Applying...' : 'Apply Override'}
              </MpButton>
              {status?.geekflareSource === 'runtime_override' && (
                <MpButton
                  variant="secondary"
                  size="sm"
                  disabled={savingKey}
                  onClick={() => void handleClearOverride()}
                >
                  Revert to Env
                </MpButton>
              )}
            </div>
          </form>
        </MpCard>

        {/* Telemetry Summary & Distribution */}
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <MpCard className="p-4">
              <div className="text-[#596579] dark:text-[#A7B1C5]">Recent Calls</div>
              <div className="mt-1 font-mono text-xl font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
                {status?.summary.totalCalls ?? 0}
              </div>
            </MpCard>
            <MpCard className="p-4">
              <div className="text-[#596579] dark:text-[#A7B1C5]">Failed Calls</div>
              <div className="mt-1 font-mono text-xl font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
                {status?.summary.failedCalls ?? 0}
              </div>
            </MpCard>
            <MpCard className="p-4">
              <div className="text-[#596579] dark:text-[#A7B1C5]">Avg Latency</div>
              <div className="mt-1 font-mono text-xl font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
                {status?.summary.avgLatencyMs ?? 0} ms
              </div>
            </MpCard>
            <MpCard className="p-4">
              <div className="text-[#596579] dark:text-[#A7B1C5]">Credits Remaining</div>
              <div className="mt-1 font-mono text-xl font-semibold text-[#7C3AED] dark:text-[#38BDF8] tabular-nums">
                {status?.summary.lastCreditsRemaining ?? '—'}
              </div>
            </MpCard>
          </div>

          <HorizontalDistributionChart
            title="Calls by Endpoint"
            subtitle="Runtime calls logged in telemetry ring buffer"
            items={toolUsageDist}
            accent="emerald"
          />
        </div>
      </div>

      {/* Request & Error Log Table */}
      <MpCard className="overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E4E8F0] dark:border-[#293650] flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
            API Request & Error Telemetry ({status?.logs.length ?? 0})
          </h3>
          <MpButton variant="ghost" size="xs" onClick={() => void loadConfig()}>
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </MpButton>
        </div>
        {!status || status.logs.length === 0 ? (
          <div className="p-6 text-xs text-[#8791A3] dark:text-[#75819A]">
            No runtime Geekflare API calls logged since last server restart.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E4E8F0] dark:border-[#293650] bg-[#F0F2FA] dark:bg-[#1B2740] text-[#596579] dark:text-[#A7B1C5]">
                  <th className="py-3 px-4 font-semibold">Timestamp</th>
                  <th className="py-3 px-4 font-semibold">Tool / Endpoint</th>
                  <th className="py-3 px-4 font-semibold">Target</th>
                  <th className="py-3 px-4 font-semibold">Operator</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E8F0] dark:divide-[#293650]">
                {status.logs.slice(0, 60).map((log) => (
                  <tr key={log.id} className="hover:bg-[#F0F2FA]/70 dark:hover:bg-[#1B2740]/70 transition-colors">
                    <td className="py-2.5 px-4 font-mono text-[#596579] dark:text-[#A7B1C5] whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#172033] dark:text-[#F8FAFC]">{log.endpoint}</td>
                    <td className="py-2.5 px-4 font-mono text-[#596579] dark:text-[#A7B1C5] max-w-[180px] truncate">
                      {log.target}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#596579] dark:text-[#A7B1C5] truncate max-w-[160px]">
                      {log.userEmail || log.userId}
                    </td>
                    <td className="py-2.5 px-4">
                      {log.status === 'success' ? (
                        <MpBadge tone="black">
                          OK ({log.upstreamStatus ?? log.httpStatus ?? 200})
                        </MpBadge>
                      ) : (
                        <span title={log.errorMessage}>
                          <MpBadge tone="outline">
                            Failed ({log.upstreamStatus ?? log.httpStatus ?? 'Err'})
                          </MpBadge>
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#172033] dark:text-[#F8FAFC]">
                      {log.durationMs} ms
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
// 2. AdminScansView (Super Admin & Admin)
// ============================================================================
interface AdminScansViewProps {
  session: AdminSessionInfo;
  scans: ScanRecord[];
  users: CustomerProfileRecord[];
  admins: AdminUserRecord[];
  onRefresh: () => Promise<void>;
  onToast: (tone: 'success' | 'error', msg: string) => void;
}

export function AdminScansView({
  session,
  scans,
  users,
  admins,
  onRefresh,
  onToast,
}: AdminScansViewProps) {
  const [search, setSearch] = useState('');
  const [toolFilter, setToolFilter] = useState<'all' | ScanToolId>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'success' | 'failed'>('all');
  const [inspectedScan, setInspectedScan] = useState<ScanRecord | null>(null);
  const [retryScan, setRetryScan] = useState<ScanRecord | null>(null);
  const [openPortAuthChecked, setOpenPortAuthChecked] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<ScanRecord | null>(null);

  const isSuper = session.role === 'super_admin';
  const currentAdmin = useMemo(
    () => admins.find((a) => a.uid === session.uid),
    [admins, session.uid]
  );

  const userEmailMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const u of users) map.set(u.uid, u.email);
    return map;
  }, [users]);

  const canRetryScan = (s: ScanRecord) =>
    isSuper || Boolean(currentAdmin?.assignedUserIds?.includes(s.userId));

  const filteredScans = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scans.filter((s) => {
      if (toolFilter !== 'all' && s.tool !== toolFilter) return false;
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (q) {
        const ownerEmail = (userEmailMap.get(s.userId) || '').toLowerCase();
        const hit =
          s.target.toLowerCase().includes(q) ||
          s.userId.toLowerCase().includes(q) ||
          ownerEmail.includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [scans, search, toolFilter, statusFilter, userEmailMap]);

  const handleConfirmRetry = async () => {
    if (!retryScan) return;
    if (retryScan.tool === 'openport' && !openPortAuthChecked) {
      onToast('error', 'Confirm target ownership/authorization before retrying an Open Port scan.');
      return;
    }
    setRetrying(true);
    try {
      const res = await retryScanOnServer({
        tool: retryScan.tool,
        target: retryScan.target,
        userId: retryScan.userId,
        authorizationConfirmed: retryScan.tool === 'openport' ? openPortAuthChecked : false,
      });
      await appendAuditLogApi({
        action: 'scan.retried',
        targetType: 'scan',
        targetId: retryScan.id,
        summary: `Retried ${retryScan.tool} scan on ${retryScan.target} (${res.apiStatus}, ${res.durationMs}ms)`,
      }).catch(() => {});
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'scan.retried',
        targetType: 'scan',
        targetId: retryScan.id,
        summary: `Retried ${retryScan.tool} scan on ${retryScan.target} (${res.apiStatus}, ${res.durationMs}ms)`,
      }).catch(() => {});
      onToast('success', `Retry completed: ${res.summary}`);
      setRetryScan(null);
      setOpenPortAuthChecked(false);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Scan retry failed.');
    } finally {
      setRetrying(false);
    }
  };

  const handleDeleteScan = async () => {
    if (!confirmDelete) return;
    try {
      await deleteAdminScanApi(confirmDelete.id);
      await deleteScanAsAdmin(confirmDelete.id).catch(() => {});
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'scan.deleted',
        targetType: 'scan',
        targetId: confirmDelete.id,
        summary: `Deleted scan ${confirmDelete.id} (${confirmDelete.tool} · ${confirmDelete.target})`,
      }).catch(() => {});
      onToast('success', 'Scan record deleted.');
      setConfirmDelete(null);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to delete scan.');
    }
  };

  return (
    <div className="space-y-6">
      <MpCard className="p-4 flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#8791A3] dark:text-[#75819A] absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by target domain/URL or user email..."
            className={`${MP_INPUT_CLASS} pl-9 py-2 text-xs`}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={toolFilter}
            onChange={(e) => setToolFilter(e.target.value as 'all' | ScanToolId)}
            className={`${MP_SELECT_CLASS} text-xs`}
          >
            <option value="all">All 8 Tools</option>
            {(Object.keys(TOOL_SPECS) as ScanToolId[]).map((id) => (
              <option key={id} value={id}>
                {TOOL_SPECS[id].title}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'success' | 'failed')}
            className={`${MP_SELECT_CLASS} text-xs`}
          >
            <option value="all">All Statuses</option>
            <option value="success">Success</option>
            <option value="failed">Failed</option>
          </select>
        </div>
      </MpCard>

      {filteredScans.length === 0 ? (
        <AdminEmptyState
          title="No Matching Scans"
          description="Executed diagnostic scans across all user workspaces appear here."
        />
      ) : (
        <MpCard className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E4E8F0] dark:border-[#293650] bg-[#F0F2FA] dark:bg-[#1B2740] text-[#596579] dark:text-[#A7B1C5]">
                  <th className="py-3 px-4 font-semibold">Target</th>
                  <th className="py-3 px-4 font-semibold">Tool</th>
                  <th className="py-3 px-4 font-semibold">User</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Duration</th>
                  <th className="py-3 px-4 font-semibold text-right">Executed</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E8F0] dark:divide-[#293650]">
                {filteredScans.slice(0, 120).map((s) => (
                  <tr key={s.id} className="hover:bg-[#F0F2FA]/70 dark:hover:bg-[#1B2740]/70 transition-colors">
                    <td className="py-3 px-4 font-mono text-[#172033] dark:text-[#F8FAFC] max-w-[200px] truncate">
                      {s.target}
                    </td>
                    <td className="py-3 px-4 text-[#596579] dark:text-[#A7B1C5] whitespace-nowrap">
                      {TOOL_SPECS[s.tool]?.title ?? s.tool}
                    </td>
                    <td className="py-3 px-4 font-mono text-[#596579] dark:text-[#A7B1C5] max-w-[160px] truncate">
                      {userEmailMap.get(s.userId) || s.userId}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {s.status === 'success' ? (
                        <MpBadge tone="black">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Success</span>
                        </MpBadge>
                      ) : (
                        <MpBadge tone="outline">
                          <XCircle className="w-3 h-3" />
                          <span>Failed</span>
                        </MpBadge>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#172033] dark:text-[#F8FAFC]">
                      {s.durationMs} ms
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#596579] dark:text-[#A7B1C5] whitespace-nowrap">
                      {formatDateTime(timestampToMillis(s.createdAt))}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <MpButton
                          variant="secondary"
                          size="xs"
                          onClick={() => setInspectedScan(s)}
                        >
                          <Eye className="w-3 h-3" />
                          <span>Inspect</span>
                        </MpButton>
                        {canRetryScan(s) && (
                          <MpButton
                            variant="outline"
                            size="xs"
                            onClick={() => {
                              setOpenPortAuthChecked(false);
                              setRetryScan(s);
                            }}
                          >
                            <RotateCw className="w-3 h-3" />
                            <span>Retry</span>
                          </MpButton>
                        )}
                        {isSuper && (
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(s)}
                            aria-label={`Delete scan ${s.id}`}
                            className="p-1.5 text-[#8791A3] dark:text-[#75819A] hover:text-[#172033] dark:hover:text-[#F8FAFC] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] rounded-md transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </MpCard>
      )}

      <MpModal
        open={Boolean(inspectedScan)}
        onClose={() => setInspectedScan(null)}
        title={inspectedScan?.target}
        subtitle={
          inspectedScan
            ? `${TOOL_SPECS[inspectedScan.tool]?.title} · ${inspectedScan.id}`
            : undefined
        }
        maxWidthClass="max-w-4xl"
      >
        {inspectedScan && (
          <div className="p-6 space-y-4">
            <p className="text-xs text-[#596579] dark:text-[#A7B1C5]">{inspectedScan.summary}</p>
            {inspectedScan.results?.normalized ? (
              <ScanResultRenderer
                normalized={inspectedScan.results.normalized}
                raw={inspectedScan.results.raw}
              />
            ) : (
              <div className="p-4 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-200">
                {inspectedScan.errorMessage || 'No structured payload stored for this failed scan.'}
              </div>
            )}
          </div>
        )}
      </MpModal>

      <MpModal
        open={Boolean(retryScan)}
        onClose={() => setRetryScan(null)}
        title="Retry Diagnostic Scan"
        maxWidthClass="max-w-md"
      >
        {retryScan && (
          <div className="p-6 space-y-4 text-xs text-[#172033] dark:text-[#F8FAFC]">
            <p className="text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
              Re-run <span className="font-semibold text-[#172033] dark:text-[#F8FAFC]">{TOOL_SPECS[retryScan.tool]?.title}</span> against{' '}
              <span className="font-mono font-semibold text-[#7C3AED] dark:text-[#38BDF8]">{retryScan.target}</span> under full SSRF
              & private-IP security enforcement.
            </p>
            {retryScan.tool === 'openport' && (
              <label className="flex items-start gap-2.5 p-3 rounded-lg bg-amber-500/10 border border-amber-500/35 cursor-pointer text-[#172033] dark:text-[#F8FAFC]">
                <input
                  type="checkbox"
                  checked={openPortAuthChecked}
                  onChange={(e) => setOpenPortAuthChecked(e.target.checked)}
                  className="h-4 w-4 mt-0.5 rounded border-[#CBD5E1] dark:border-[#334155] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                />
                <span>
                  I confirm explicit authorization exists for this Open Port Scanner retry on behalf
                  of customer {userEmailMap.get(retryScan.userId) || retryScan.userId}.
                </span>
              </label>
            )}
            <div className="flex justify-end gap-2 pt-2 border-t border-[#E4E8F0] dark:border-[#293650]">
              <MpButton variant="secondary" size="sm" onClick={() => setRetryScan(null)}>
                Cancel
              </MpButton>
              <MpButton
                variant="primary"
                size="sm"
                loading={retrying}
                onClick={() => void handleConfirmRetry()}
              >
                Execute Retry
              </MpButton>
            </div>
          </div>
        )}
      </MpModal>

      <ConfirmationModal
        open={Boolean(confirmDelete)}
        title="Delete Scan Record"
        description={`Delete scan ${confirmDelete?.id} (${confirmDelete?.target}) from Firestore?`}
        confirmLabel="Delete Scan"
        tone="danger"
        onConfirm={() => void handleDeleteScan()}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  );
}

// ============================================================================
// 3. AdminReportsView (Super Admin & Admin)
// ============================================================================
interface AdminReportsViewProps {
  session: AdminSessionInfo;
  reports: ReportRecord[];
  users: CustomerProfileRecord[];
  retentionDays: number;
  onRefresh: () => Promise<void>;
  onToast: (tone: 'success' | 'error', msg: string) => void;
}

export function AdminReportsView({
  session,
  reports,
  users,
  retentionDays,
  onRefresh,
  onToast,
}: AdminReportsViewProps) {
  const [search, setSearch] = useState('');
  const [formatFilter, setFormatFilter] = useState<'all' | ReportFormat>('all');
  const [inspectReport, setInspectReport] = useState<ReportRecord | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ReportRecord | null>(null);
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [purging, setPurging] = useState(false);

  const isSuper = session.role === 'super_admin';
  const userEmailMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const u of users) map.set(u.uid, u.email);
    return map;
  }, [users]);

  const filteredReports = useMemo(() => {
    const q = search.trim().toLowerCase();
    return reports.filter((r) => {
      if (formatFilter !== 'all' && r.format !== formatFilter) return false;
      if (q) {
        const owner = (userEmailMap.get(r.userId) || '').toLowerCase();
        if (
          !r.target.toLowerCase().includes(q) &&
          !owner.includes(q) &&
          !r.overallAssessment.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [reports, search, formatFilter, userEmailMap]);

  const expiredReports = useMemo(() => {
    const cutoff = Date.now() - Math.max(7, retentionDays) * 86_400_000;
    return reports.filter((r) => {
      const ms = timestampToMillis(r.createdAt);
      return ms > 0 && ms < cutoff;
    });
  }, [reports, retentionDays]);

  const handleDownload = async (r: ReportRecord) => {
    if (!r.reportData?.normalized) {
      onToast('error', 'Report snapshot payload is incomplete.');
      return;
    }
    setDownloadingId(r.id);
    try {
      await downloadAdminReportFromServer({
        scanId: r.scanId,
        tool: r.tool,
        target: r.target,
        summary: r.reportData.summary,
        durationMs: r.reportData.durationMs,
        scanTimestamp: r.reportData.scanTimestamp,
        normalized: r.reportData.normalized,
        aiAnalysis: r.reportData.aiAnalysis,
        format: r.format,
        fileNameHint: r.storageLocation || `meshpilot-${r.tool}-${r.scanId}.${r.format}`,
      });
      onToast('success', `Downloaded ${r.format.toUpperCase()} report for ${r.target}.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handlePurgeExpired = async () => {
    setPurging(true);
    try {
      for (const r of expiredReports) {
        await deleteAdminReportApi(r.id);
        await deleteReportAsAdmin(r.id).catch(() => {});
      }
      await appendAuditLogApi({
        action: 'reports.retention_purge',
        targetType: 'report',
        targetId: 'retention',
        summary: `Purged ${expiredReports.length} reports older than ${retentionDays} days`,
      }).catch(() => {});
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'reports.retention_purge',
        targetType: 'report',
        targetId: 'retention',
        summary: `Purged ${expiredReports.length} reports older than ${retentionDays} days`,
      }).catch(() => {});
      onToast('success', `Purged ${expiredReports.length} expired report record(s).`);
      setConfirmPurge(false);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Purge failed.');
    } finally {
      setPurging(false);
    }
  };

  const handleDeleteOne = async () => {
    if (!confirmDelete) return;
    try {
      await deleteAdminReportApi(confirmDelete.id);
      await deleteReportAsAdmin(confirmDelete.id).catch(() => {});
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'report.deleted',
        targetType: 'report',
        targetId: confirmDelete.id,
        summary: `Deleted report ${confirmDelete.id} (${confirmDelete.target})`,
      }).catch(() => {});
      onToast('success', 'Report record deleted.');
      setConfirmDelete(null);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to delete report.');
    }
  };

  return (
    <div className="space-y-6">
      <MpCard className="p-4 flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
        <div className="flex flex-1 flex-wrap gap-2 items-center">
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <Search className="w-4 h-4 text-[#8791A3] dark:text-[#75819A] absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search reports by target, assessment, or owner..."
              className={`${MP_INPUT_CLASS} pl-9 py-2 text-xs`}
            />
          </div>
          <select
            value={formatFilter}
            onChange={(e) => setFormatFilter(e.target.value as 'all' | ReportFormat)}
            className={`${MP_SELECT_CLASS} text-xs`}
          >
            <option value="all">All Formats</option>
            <option value="pdf">PDF</option>
            <option value="csv">CSV</option>
            <option value="json">JSON</option>
          </select>
        </div>

        {isSuper && (
          <MpButton
            variant="outline"
            size="sm"
            disabled={expiredReports.length === 0}
            onClick={() => setConfirmPurge(true)}
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>
              Purge &gt; {retentionDays}d ({expiredReports.length})
            </span>
          </MpButton>
        )}
      </MpCard>

      {filteredReports.length === 0 ? (
        <AdminEmptyState
          title="No Saved Reports"
          description="Customer PDF, CSV, and JSON exports generated by the MeshPilot report engine appear here."
        />
      ) : (
        <MpCard className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E4E8F0] dark:border-[#293650] bg-[#F0F2FA] dark:bg-[#1B2740] text-[#596579] dark:text-[#A7B1C5]">
                  <th className="py-3 px-4 font-semibold">Target</th>
                  <th className="py-3 px-4 font-semibold">Tool</th>
                  <th className="py-3 px-4 font-semibold">Owner</th>
                  <th className="py-3 px-4 font-semibold">Format</th>
                  <th className="py-3 px-4 font-semibold">Assessment</th>
                  <th className="py-3 px-4 font-semibold text-right">Created</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E8F0] dark:divide-[#293650]">
                {filteredReports.map((r) => (
                  <tr key={r.id} className="hover:bg-[#F0F2FA]/70 dark:hover:bg-[#1B2740]/70 transition-colors">
                    <td className="py-3 px-4 font-mono text-[#172033] dark:text-[#F8FAFC] max-w-[180px] truncate">
                      {r.target}
                    </td>
                    <td className="py-3 px-4 text-[#596579] dark:text-[#A7B1C5]">{TOOL_SPECS[r.tool]?.title ?? r.tool}</td>
                    <td className="py-3 px-4 font-mono text-[#596579] dark:text-[#A7B1C5] max-w-[160px] truncate">
                      {userEmailMap.get(r.userId) || r.userId}
                    </td>
                    <td className="py-3 px-4">
                      <MpBadge tone="soft" className="font-mono uppercase">
                        {r.format}
                      </MpBadge>
                    </td>
                    <td className="py-3 px-4 text-[#172033] dark:text-[#F8FAFC]">{r.overallAssessment}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#596579] dark:text-[#A7B1C5] whitespace-nowrap">
                      {formatDateTime(timestampToMillis(r.createdAt))}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <MpButton
                          variant="secondary"
                          size="xs"
                          onClick={() => setInspectReport(r)}
                        >
                          <Eye className="w-3 h-3" />
                          <span>Inspect</span>
                        </MpButton>
                        <MpButton
                          variant="primary"
                          size="xs"
                          loading={downloadingId === r.id}
                          onClick={() => void handleDownload(r)}
                        >
                          {downloadingId !== r.id && <Download className="w-3 h-3" />}
                          <span>Download</span>
                        </MpButton>
                        {isSuper && (
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(r)}
                            aria-label={`Delete report ${r.id}`}
                            className="p-1.5 text-[#8791A3] dark:text-[#75819A] hover:text-[#172033] dark:hover:text-[#F8FAFC] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] rounded-md transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </MpCard>
      )}

      <MpModal
        open={Boolean(inspectReport)}
        onClose={() => setInspectReport(null)}
        title={inspectReport?.target}
        subtitle={
          inspectReport
            ? `${inspectReport.reportData?.toolTitle} · ${inspectReport.format.toUpperCase()}`
            : undefined
        }
        maxWidthClass="max-w-3xl"
      >
        {inspectReport && (
          <div className="p-6 space-y-4 text-xs text-[#172033] dark:text-[#F8FAFC]">
            <div className="p-4 rounded-xl bg-[#F0F2FA] dark:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650] space-y-2">
              <div className="font-semibold text-[#172033] dark:text-[#F8FAFC]">
                Overall Assessment: {inspectReport.overallAssessment}
              </div>
              <p className="text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
                {inspectReport.reportData?.analysis?.executiveSummary || inspectReport.reportData?.summary}
              </p>
            </div>
            {inspectReport.reportData?.analysis?.findings?.length ? (
              <div className="space-y-2">
                <div className="font-semibold text-[#172033] dark:text-[#F8FAFC]">
                  Findings ({inspectReport.reportData.analysis.findings.length})
                </div>
                {inspectReport.reportData.analysis.findings.map((f) => (
                  <div key={f.id} className="p-3 rounded-lg bg-[#F0F2FA] dark:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650] space-y-1">
                    <div className="font-semibold text-[#172033] dark:text-[#F8FAFC]">
                      [{f.severity.toUpperCase()}] {f.title}
                    </div>
                    <div className="text-[#596579] dark:text-[#A7B1C5]">{f.explanation}</div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        )}
      </MpModal>

      <ConfirmationModal
        open={Boolean(confirmDelete)}
        title="Delete Report Record"
        description={`Permanently delete report ${confirmDelete?.storageLocation || confirmDelete?.id}?`}
        confirmLabel="Delete Report"
        tone="danger"
        onConfirm={() => void handleDeleteOne()}
        onCancel={() => setConfirmDelete(null)}
      />

      <ConfirmationModal
        open={confirmPurge}
        title="Purge Expired Reports"
        description={`Delete ${expiredReports.length} report(s) older than ${retentionDays} days according to retention policy?`}
        confirmLabel="Purge Reports"
        tone="warning"
        busy={purging}
        onConfirm={() => void handlePurgeExpired()}
        onCancel={() => setConfirmPurge(false)}
      />
    </div>
  );
}

// ============================================================================
// 4. AdminWebsitesView (Super Admin & Admin)
// ============================================================================
interface AdminWebsitesViewProps {
  session: AdminSessionInfo;
  websites: MonitoredWebsiteRecord[];
  onRefresh: () => Promise<void>;
  onToast: (tone: 'success' | 'error', msg: string) => void;
}

export function AdminWebsitesView({
  session,
  websites,
  onRefresh,
  onToast,
}: AdminWebsitesViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'paused' | 'suspended'>('all');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return websites.filter((w) => {
      if (statusFilter !== 'all' && w.status !== statusFilter) return false;
      if (q) {
        return (
          w.domain.toLowerCase().includes(q) ||
          w.label.toLowerCase().includes(q) ||
          (w.userEmail || w.userId).toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [websites, search, statusFilter]);

  const handleChangeStatus = async (
    site: MonitoredWebsiteRecord,
    nextStatus: 'active' | 'paused' | 'suspended'
  ) => {
    try {
      let serverUpdated = false;
      try {
        await updateAdminWebsiteApi(site.id, { status: nextStatus });
        serverUpdated = true;
      } catch (err) {
        if (!hasVerifiedFirebaseClientSession()) throw err;
      }
      await updateMonitoredWebsiteAdmin(site.id, { status: nextStatus }).catch((err) => {
        if (!serverUpdated) throw err;
      });
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: `website.${nextStatus}`,
        targetType: 'monitoredWebsite',
        targetId: site.id,
        summary: `Changed monitored website ${site.domain} status to ${nextStatus}`,
      }).catch(() => {});
      onToast('success', `${site.domain} marked ${nextStatus}.`);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to update website status.');
    }
  };

  const handleScheduleChange = async (
    site: MonitoredWebsiteRecord,
    scheduleFrequency: MonitoredWebsiteRecord['scheduleFrequency']
  ) => {
    try {
      let serverUpdated = false;
      try {
        await updateAdminWebsiteApi(site.id, { scheduleFrequency });
        serverUpdated = true;
      } catch (err) {
        if (!hasVerifiedFirebaseClientSession()) throw err;
      }
      await updateMonitoredWebsiteAdmin(site.id, { scheduleFrequency }).catch((err) => {
        if (!serverUpdated) throw err;
      });
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'website.schedule_updated',
        targetType: 'monitoredWebsite',
        targetId: site.id,
        summary: `Updated ${site.domain} schedule frequency to ${scheduleFrequency}`,
      }).catch(() => {});
      onToast('success', `Updated ${site.domain} schedule to ${scheduleFrequency}.`);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to update schedule.');
    }
  };

  return (
    <div className="space-y-6">
      <MpCard className="p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#8791A3] dark:text-[#75819A] absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by domain, label, or customer email..."
            className={`${MP_INPUT_CLASS} pl-9 py-2 text-xs`}
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as 'all' | 'active' | 'paused' | 'suspended')
          }
          className={`${MP_SELECT_CLASS} text-xs`}
        >
          <option value="all">All Statuses</option>
          <option value="active">Active</option>
          <option value="paused">Paused</option>
          <option value="suspended">Suspended</option>
        </select>
      </MpCard>

      {filtered.length === 0 ? (
        <AdminEmptyState
          title="No Monitored Websites Registered"
          description="Websites registered by customers in their Dashboard Settings appear here for schedule & health oversight."
        />
      ) : (
        <MpCard className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E4E8F0] dark:border-[#293650] bg-[#F0F2FA] dark:bg-[#1B2740] text-[#596579] dark:text-[#A7B1C5]">
                  <th className="py-3 px-4 font-semibold">Domain / Asset</th>
                  <th className="py-3 px-4 font-semibold">Owner</th>
                  <th className="py-3 px-4 font-semibold">Tools</th>
                  <th className="py-3 px-4 font-semibold">Schedule</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E8F0] dark:divide-[#293650]">
                {filtered.map((site) => (
                  <tr key={site.id} className="hover:bg-[#F0F2FA]/70 dark:hover:bg-[#1B2740]/70 transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-mono font-medium text-[#172033] dark:text-[#F8FAFC] flex items-center gap-1.5">
                        <Globe className="w-3.5 h-3.5 text-[#172033] dark:text-[#F8FAFC] shrink-0" />
                        <span>{site.domain}</span>
                      </div>
                      <div className="text-[#596579] dark:text-[#A7B1C5]">{site.label}</div>
                    </td>
                    <td className="py-3 px-4 font-mono text-[#596579] dark:text-[#A7B1C5]">
                      {site.userEmail || site.userId}
                    </td>
                    <td className="py-3 px-4 font-mono text-[#596579] dark:text-[#A7B1C5]">
                      {site.associatedTools?.join(', ') || 'status, tls'}
                    </td>
                    <td className="py-3 px-4">
                      <select
                        value={site.scheduleFrequency}
                        onChange={(e) =>
                          void handleScheduleChange(
                            site,
                            e.target.value as MonitoredWebsiteRecord['scheduleFrequency']
                          )
                        }
                        className={`${MP_SELECT_CLASS} py-1 px-2 text-xs font-mono`}
                      >
                        <option value="manual">manual</option>
                        <option value="hourly">hourly</option>
                        <option value="daily">daily</option>
                        <option value="weekly">weekly</option>
                      </select>
                    </td>
                    <td className="py-3 px-4">
                      <MpBadge
                        tone={
                          site.status === 'active'
                            ? 'black'
                            : site.status === 'paused'
                            ? 'soft'
                            : 'outline'
                        }
                      >
                        {site.status}
                      </MpBadge>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {site.status !== 'active' ? (
                          <MpButton
                            variant="primary"
                            size="xs"
                            onClick={() => void handleChangeStatus(site, 'active')}
                          >
                            <PlayCircle className="w-3 h-3" />
                            <span>Resume</span>
                          </MpButton>
                        ) : (
                          <MpButton
                            variant="secondary"
                            size="xs"
                            onClick={() => void handleChangeStatus(site, 'paused')}
                          >
                            <PauseCircle className="w-3 h-3" />
                            <span>Pause</span>
                          </MpButton>
                        )}
                        {site.status !== 'suspended' && (
                          <MpButton
                            variant="outline"
                            size="xs"
                            onClick={() => void handleChangeStatus(site, 'suspended')}
                          >
                            Suspend
                          </MpButton>
                        )}
                      </div>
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
