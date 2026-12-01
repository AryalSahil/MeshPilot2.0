import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  Globe,
  KeyRound,
  Loader2,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  RotateCw,
  Search,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  downloadAdminReportFromServer,
  fetchAdminApiConfigStatus,
  retryScanOnServer,
  testGeekflareLiveConnection,
  updateGeekflareRuntimeKey,
  type AdminApiConfigStatusResponse,
} from '../../lib/adminApiClient.ts';
import {
  appendAuditLog,
  deleteReportAsAdmin,
  deleteScanAsAdmin,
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
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'api.geekflare_key_updated',
        targetType: 'apiConfig',
        targetId: 'geekflare',
        summary: 'Applied in-memory Geekflare API key runtime override',
      });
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
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'api.geekflare_key_cleared',
        targetType: 'apiConfig',
        targetId: 'geekflare',
        summary: 'Cleared Geekflare runtime key override; reverted to environment secret',
      });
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
    return <div className="h-64 rounded-xl bg-[#111827] border border-slate-800/80 animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      {/* Key Config & Live Probe */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-[#111827] border border-slate-800/80 rounded-xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-emerald-400" />
              <h3 className="text-sm font-semibold text-slate-100">
                Geekflare API Credential Status
              </h3>
            </div>
            <button
              type="button"
              onClick={() => void handleLiveProbe()}
              disabled={probing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
            >
              {probing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Activity className="w-3.5 h-3.5 text-emerald-400" />
              )}
              <span>Test Live Connection</span>
            </button>
          </div>

          <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800 text-xs space-y-2">
            <div className="flex justify-between">
              <span className="text-slate-400">Configuration State</span>
              <span className={status?.geekflareConfigured ? 'text-emerald-400 font-semibold' : 'text-red-400 font-semibold'}>
                {status?.geekflareConfigured ? 'Configured' : 'Not Configured'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Masked Key</span>
              <span className="font-mono text-slate-200">{status?.geekflareMaskedKey || '—'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Credential Source</span>
              <span className="font-mono text-blue-400">{status?.geekflareSource || 'unconfigured'}</span>
            </div>
          </div>

          {probeResult && (
            <div
              className={`p-3 rounded-lg border text-xs ${
                probeResult.reachable
                  ? 'bg-emerald-950/25 border-emerald-500/40 text-emerald-300'
                  : 'bg-red-950/25 border-red-800/60 text-red-300'
              }`}
            >
              {probeResult.message}
            </div>
          )}

          <form onSubmit={handleSaveKey} className="space-y-3 pt-2 border-t border-slate-800/80 text-xs">
            <label className="block text-slate-300 font-medium">
              Runtime API Key Override (Memory-Only; never logged or persisted in browser/disk)
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="password"
                value={newKeyInput}
                onChange={(e) => setNewKeyInput(e.target.value)}
                placeholder="Paste new Geekflare API key..."
                autoComplete="new-password"
                className="flex-1 px-3 py-2 font-mono bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100"
              />
              <button
                type="submit"
                disabled={savingKey}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold whitespace-nowrap"
              >
                {savingKey ? 'Applying...' : 'Apply Override'}
              </button>
              {status?.geekflareSource === 'runtime_override' && (
                <button
                  type="button"
                  disabled={savingKey}
                  onClick={() => void handleClearOverride()}
                  className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 whitespace-nowrap"
                >
                  Revert to Env
                </button>
              )}
            </div>
          </form>
        </section>

        {/* Telemetry Summary & Distribution */}
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-4 rounded-xl bg-[#111827] border border-slate-800/80">
              <div className="text-slate-400">Recent Calls</div>
              <div className="mt-1 font-mono text-xl font-semibold text-slate-100 tabular-nums">
                {status?.summary.totalCalls ?? 0}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-[#111827] border border-slate-800/80">
              <div className="text-slate-400">Failed Calls</div>
              <div className="mt-1 font-mono text-xl font-semibold text-red-400 tabular-nums">
                {status?.summary.failedCalls ?? 0}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-[#111827] border border-slate-800/80">
              <div className="text-slate-400">Avg Latency</div>
              <div className="mt-1 font-mono text-xl font-semibold text-slate-100 tabular-nums">
                {status?.summary.avgLatencyMs ?? 0} ms
              </div>
            </div>
            <div className="p-4 rounded-xl bg-[#111827] border border-slate-800/80">
              <div className="text-slate-400">Credits Remaining</div>
              <div className="mt-1 font-mono text-xl font-semibold text-emerald-400 tabular-nums">
                {status?.summary.lastCreditsRemaining ?? '—'}
              </div>
            </div>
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
      <section className="bg-[#111827] border border-slate-800/80 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800/80 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-100">
            API Request & Error Telemetry ({status?.logs.length ?? 0})
          </h3>
          <button
            type="button"
            onClick={() => void loadConfig()}
            className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-100"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>
        {!status || status.logs.length === 0 ? (
          <div className="p-6 text-xs text-slate-500">
            No runtime Geekflare API calls logged since last server restart.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800/80 bg-[#0C1322] text-slate-400">
                  <th className="py-3 px-4 font-semibold">Timestamp</th>
                  <th className="py-3 px-4 font-semibold">Tool / Endpoint</th>
                  <th className="py-3 px-4 font-semibold">Target</th>
                  <th className="py-3 px-4 font-semibold">Operator</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {status.logs.slice(0, 60).map((log) => (
                  <tr key={log.id} className="hover:bg-slate-800/30">
                    <td className="py-2.5 px-4 font-mono text-slate-400 whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-200">{log.endpoint}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-300 max-w-[180px] truncate">
                      {log.target}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-400 truncate max-w-[160px]">
                      {log.userEmail || log.userId}
                    </td>
                    <td className="py-2.5 px-4">
                      {log.status === 'success' ? (
                        <span className="text-emerald-400 font-medium">
                          OK ({log.upstreamStatus ?? log.httpStatus ?? 200})
                        </span>
                      ) : (
                        <span className="text-red-400 font-medium" title={log.errorMessage}>
                          Failed ({log.upstreamStatus ?? log.httpStatus ?? 'Err'})
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-300">
                      {log.durationMs} ms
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
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'scan.retried',
        targetType: 'scan',
        targetId: retryScan.id,
        summary: `Retried ${retryScan.tool} scan on ${retryScan.target} (${res.apiStatus}, ${res.durationMs}ms)`,
      });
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
      await deleteScanAsAdmin(confirmDelete.id);
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'scan.deleted',
        targetType: 'scan',
        targetId: confirmDelete.id,
        summary: `Deleted scan ${confirmDelete.id} (${confirmDelete.tool} · ${confirmDelete.target})`,
      });
      onToast('success', 'Scan record deleted.');
      setConfirmDelete(null);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to delete scan.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-4 flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by target domain/URL or user email..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={toolFilter}
            onChange={(e) => setToolFilter(e.target.value as 'all' | ScanToolId)}
            className="px-3 py-2 text-xs bg-[#090E1A] border border-slate-800 rounded-lg text-slate-200"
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
            className="px-3 py-2 text-xs bg-[#090E1A] border border-slate-800 rounded-lg text-slate-200"
          >
            <option value="all">All Statuses</option>
            <option value="success">Success</option>
            <option value="failed">Failed</option>
          </select>
        </div>
      </div>

      {filteredScans.length === 0 ? (
        <AdminEmptyState
          title="No Matching Scans"
          description="Executed diagnostic scans across all user workspaces appear here."
        />
      ) : (
        <div className="bg-[#111827] border border-slate-800/80 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800/80 bg-[#0C1322] text-slate-400">
                  <th className="py-3 px-4 font-semibold">Target</th>
                  <th className="py-3 px-4 font-semibold">Tool</th>
                  <th className="py-3 px-4 font-semibold">User</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Duration</th>
                  <th className="py-3 px-4 font-semibold text-right">Executed</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredScans.slice(0, 120).map((s) => (
                  <tr key={s.id} className="hover:bg-slate-800/30">
                    <td className="py-3 px-4 font-mono text-slate-100 max-w-[200px] truncate">
                      {s.target}
                    </td>
                    <td className="py-3 px-4 text-slate-300 whitespace-nowrap">
                      {TOOL_SPECS[s.tool]?.title ?? s.tool}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-400 max-w-[160px] truncate">
                      {userEmailMap.get(s.userId) || s.userId}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {s.status === 'success' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Success
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-red-400">
                          <XCircle className="w-3.5 h-3.5" />
                          Failed
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-300">
                      {s.durationMs} ms
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-400 whitespace-nowrap">
                      {formatDateTime(timestampToMillis(s.createdAt))}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setInspectedScan(s)}
                          className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center gap-1"
                        >
                          <Eye className="w-3 h-3" />
                          <span>Inspect</span>
                        </button>
                        {canRetryScan(s) && (
                          <button
                            type="button"
                            onClick={() => {
                              setOpenPortAuthChecked(false);
                              setRetryScan(s);
                            }}
                            className="px-2.5 py-1 rounded-md bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 inline-flex items-center gap-1"
                          >
                            <RotateCw className="w-3 h-3" />
                            <span>Retry</span>
                          </button>
                        )}
                        {isSuper && (
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(s)}
                            aria-label={`Delete scan ${s.id}`}
                            className="p-1.5 text-slate-500 hover:text-red-400"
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
        </div>
      )}

      {inspectedScan && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setInspectedScan(null)}
        >
          <div
            className="max-w-4xl w-full max-h-[88vh] overflow-y-auto bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-slate-800 pb-3">
              <div>
                <div className="text-xs text-slate-400">
                  {TOOL_SPECS[inspectedScan.tool]?.title} · {inspectedScan.id}
                </div>
                <div className="font-mono text-sm font-semibold text-slate-100">
                  {inspectedScan.target}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectedScan(null)}
                className="text-slate-400 hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-300">{inspectedScan.summary}</p>
            {inspectedScan.results?.normalized ? (
              <ScanResultRenderer
                normalized={inspectedScan.results.normalized}
                raw={inspectedScan.results.raw}
              />
            ) : (
              <div className="p-4 rounded-lg bg-red-950/25 border border-red-900/50 text-xs text-red-300">
                {inspectedScan.errorMessage || 'No structured payload stored for this failed scan.'}
              </div>
            )}
          </div>
        </div>
      )}

      {retryScan && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setRetryScan(null)}
        >
          <div
            className="max-w-md w-full bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-4 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-slate-100">Retry Diagnostic Scan</h3>
            <p className="text-slate-300 leading-relaxed">
              Re-run <span className="font-semibold">{TOOL_SPECS[retryScan.tool]?.title}</span> against{' '}
              <span className="font-mono text-emerald-400">{retryScan.target}</span> under full SSRF
              & private-IP security enforcement.
            </p>
            {retryScan.tool === 'openport' && (
              <label className="flex items-start gap-2.5 p-3 rounded-lg bg-[#090E1A] border border-amber-500/40 cursor-pointer text-amber-200">
                <input
                  type="checkbox"
                  checked={openPortAuthChecked}
                  onChange={(e) => setOpenPortAuthChecked(e.target.checked)}
                  className="h-4 w-4 mt-0.5 rounded border-slate-600 bg-slate-900 text-emerald-500"
                />
                <span>
                  I confirm explicit authorization exists for this Open Port Scanner retry on behalf
                  of customer {userEmailMap.get(retryScan.userId) || retryScan.userId}.
                </span>
              </label>
            )}
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setRetryScan(null)}
                className="px-4 py-2 rounded-lg bg-slate-800 text-slate-200"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={retrying}
                onClick={() => void handleConfirmRetry()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
              >
                {retrying && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Execute Retry</span>
              </button>
            </div>
          </div>
        </div>
      )}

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
        await deleteReportAsAdmin(r.id);
      }
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'reports.retention_purge',
        targetType: 'report',
        targetId: 'retention',
        summary: `Purged ${expiredReports.length} reports older than ${retentionDays} days`,
      });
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
      await deleteReportAsAdmin(confirmDelete.id);
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'report.deleted',
        targetType: 'report',
        targetId: confirmDelete.id,
        summary: `Deleted report ${confirmDelete.id} (${confirmDelete.target})`,
      });
      onToast('success', 'Report record deleted.');
      setConfirmDelete(null);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to delete report.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-4 flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
        <div className="flex flex-1 flex-wrap gap-2 items-center">
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search reports by target, assessment, or owner..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100"
            />
          </div>
          <select
            value={formatFilter}
            onChange={(e) => setFormatFilter(e.target.value as 'all' | ReportFormat)}
            className="px-3 py-2 text-xs bg-[#090E1A] border border-slate-800 rounded-lg text-slate-200"
          >
            <option value="all">All Formats</option>
            <option value="pdf">PDF</option>
            <option value="csv">CSV</option>
            <option value="json">JSON</option>
          </select>
        </div>

        {isSuper && (
          <button
            type="button"
            disabled={expiredReports.length === 0}
            onClick={() => setConfirmPurge(true)}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-amber-600/20 hover:bg-amber-600/30 disabled:opacity-40 text-amber-300 border border-amber-500/30 whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>
              Purge &gt; {retentionDays}d ({expiredReports.length})
            </span>
          </button>
        )}
      </div>

      {filteredReports.length === 0 ? (
        <AdminEmptyState
          title="No Saved Reports"
          description="Customer PDF, CSV, and JSON exports generated by the MeshPilot report engine appear here."
        />
      ) : (
        <div className="bg-[#111827] border border-slate-800/80 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800/80 bg-[#0C1322] text-slate-400">
                  <th className="py-3 px-4 font-semibold">Target</th>
                  <th className="py-3 px-4 font-semibold">Tool</th>
                  <th className="py-3 px-4 font-semibold">Owner</th>
                  <th className="py-3 px-4 font-semibold">Format</th>
                  <th className="py-3 px-4 font-semibold">Assessment</th>
                  <th className="py-3 px-4 font-semibold text-right">Created</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredReports.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-800/30">
                    <td className="py-3 px-4 font-mono text-slate-100 max-w-[180px] truncate">
                      {r.target}
                    </td>
                    <td className="py-3 px-4 text-slate-300">{TOOL_SPECS[r.tool]?.title ?? r.tool}</td>
                    <td className="py-3 px-4 font-mono text-slate-400 max-w-[160px] truncate">
                      {userEmailMap.get(r.userId) || r.userId}
                    </td>
                    <td className="py-3 px-4 font-mono uppercase text-emerald-400">{r.format}</td>
                    <td className="py-3 px-4 text-slate-200">{r.overallAssessment}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-400 whitespace-nowrap">
                      {formatDateTime(timestampToMillis(r.createdAt))}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setInspectReport(r)}
                          className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center gap-1"
                        >
                          <Eye className="w-3 h-3" />
                          <span>Inspect</span>
                        </button>
                        <button
                          type="button"
                          disabled={downloadingId === r.id}
                          onClick={() => void handleDownload(r)}
                          className="px-2.5 py-1 rounded-md bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 inline-flex items-center gap-1"
                        >
                          {downloadingId === r.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Download className="w-3 h-3" />
                          )}
                          <span>Download</span>
                        </button>
                        {isSuper && (
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(r)}
                            aria-label={`Delete report ${r.id}`}
                            className="p-1.5 text-slate-500 hover:text-red-400"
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
        </div>
      )}

      {inspectReport && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setInspectReport(null)}
        >
          <div
            className="max-w-3xl w-full max-h-[88vh] overflow-y-auto bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-4 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-slate-800 pb-3">
              <div>
                <div className="text-slate-400">
                  {inspectReport.reportData?.toolTitle} · {inspectReport.format.toUpperCase()}
                </div>
                <div className="font-mono text-sm font-semibold text-slate-100">
                  {inspectReport.target}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectReport(null)}
                className="text-slate-400 hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800 space-y-2">
              <div className="font-semibold text-slate-200">
                Overall Assessment: {inspectReport.overallAssessment}
              </div>
              <p className="text-slate-300 leading-relaxed">
                {inspectReport.reportData?.analysis?.executiveSummary || inspectReport.reportData?.summary}
              </p>
            </div>
            {inspectReport.reportData?.analysis?.findings?.length ? (
              <div className="space-y-2">
                <div className="font-semibold text-slate-200">
                  Findings ({inspectReport.reportData.analysis.findings.length})
                </div>
                {inspectReport.reportData.analysis.findings.map((f) => (
                  <div key={f.id} className="p-3 rounded-lg bg-[#090E1A] border border-slate-800 space-y-1">
                    <div className="font-semibold text-slate-100">
                      [{f.severity.toUpperCase()}] {f.title}
                    </div>
                    <div className="text-slate-400">{f.explanation}</div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      )}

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
      await updateMonitoredWebsiteAdmin(site.id, { status: nextStatus });
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: `website.${nextStatus}`,
        targetType: 'monitoredWebsite',
        targetId: site.id,
        summary: `Changed monitored website ${site.domain} status to ${nextStatus}`,
      });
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
      await updateMonitoredWebsiteAdmin(site.id, { scheduleFrequency });
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'website.schedule_updated',
        targetType: 'monitoredWebsite',
        targetId: site.id,
        summary: `Updated ${site.domain} schedule frequency to ${scheduleFrequency}`,
      });
      onToast('success', `Updated ${site.domain} schedule to ${scheduleFrequency}.`);
      await onRefresh();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to update schedule.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by domain, label, or customer email..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-[#090E1A] border border-slate-800 rounded-lg text-slate-100"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as 'all' | 'active' | 'paused' | 'suspended')
          }
          className="px-3 py-2 text-xs bg-[#090E1A] border border-slate-800 rounded-lg text-slate-200"
        >
          <option value="all">All Statuses</option>
          <option value="active">Active</option>
          <option value="paused">Paused</option>
          <option value="suspended">Suspended</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <AdminEmptyState
          title="No Monitored Websites Registered"
          description="Websites registered by customers in their Dashboard Settings appear here for schedule & health oversight."
        />
      ) : (
        <div className="bg-[#111827] border border-slate-800/80 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800/80 bg-[#0C1322] text-slate-400">
                  <th className="py-3 px-4 font-semibold">Domain / Asset</th>
                  <th className="py-3 px-4 font-semibold">Owner</th>
                  <th className="py-3 px-4 font-semibold">Tools</th>
                  <th className="py-3 px-4 font-semibold">Schedule</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filtered.map((site) => (
                  <tr key={site.id} className="hover:bg-slate-800/30">
                    <td className="py-3 px-4">
                      <div className="font-mono text-slate-100 flex items-center gap-1.5">
                        <Globe className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span>{site.domain}</span>
                      </div>
                      <div className="text-slate-400">{site.label}</div>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-400">
                      {site.userEmail || site.userId}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-300">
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
                        className="px-2 py-1 rounded bg-[#090E1A] border border-slate-800 text-slate-200 font-mono"
                      >
                        <option value="manual">manual</option>
                        <option value="hourly">hourly</option>
                        <option value="daily">daily</option>
                        <option value="weekly">weekly</option>
                      </select>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`font-medium ${
                          site.status === 'active'
                            ? 'text-emerald-400'
                            : site.status === 'paused'
                            ? 'text-amber-400'
                            : 'text-red-400'
                        }`}
                      >
                        {site.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {site.status !== 'active' ? (
                          <button
                            type="button"
                            onClick={() => void handleChangeStatus(site, 'active')}
                            className="px-2.5 py-1 rounded-md bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 inline-flex items-center gap-1"
                          >
                            <PlayCircle className="w-3 h-3" />
                            <span>Resume</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleChangeStatus(site, 'paused')}
                            className="px-2.5 py-1 rounded-md bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 inline-flex items-center gap-1"
                          >
                            <PauseCircle className="w-3 h-3" />
                            <span>Pause</span>
                          </button>
                        )}
                        {site.status !== 'suspended' && (
                          <button
                            type="button"
                            onClick={() => void handleChangeStatus(site, 'suspended')}
                            className="px-2.5 py-1 rounded-md bg-red-600/20 hover:bg-red-600/30 text-red-300"
                          >
                            Suspend
                          </button>
                        )}
                      </div>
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
