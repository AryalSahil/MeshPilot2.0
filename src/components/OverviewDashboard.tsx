import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Globe,
  Megaphone,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { timestampToMillis } from '../lib/firestoreStore.ts';
import type {
  AnnouncementRecord,
  PingNormalizedResult,
  ScanRecord,
  ScanToolId,
  SiteStatusNormalizedResult,
  TlsNormalizedResult,
  UserSubscriptionRecord,
} from '../shared/types.ts';
import { TOOL_SPECS, type NavSectionId } from './navigationConfig.ts';

interface OverviewDashboardProps {
  scans: ScanRecord[];
  loading: boolean;
  announcements?: AnnouncementRecord[];
  subscription?: UserSubscriptionRecord | null;
  onNavigate: (section: NavSectionId) => void;
  onInspectScan: (scan: ScanRecord) => void;
}

interface DerivedFinding {
  scanId: string;
  tool: ScanToolId;
  target: string;
  severity: 'critical' | 'warning';
  message: string;
  timestampMs: number;
}

export function OverviewDashboard({
  scans,
  loading,
  announcements = [],
  subscription = null,
  onNavigate,
  onInspectScan,
}: OverviewDashboardProps) {
  const stats = useMemo(() => {
    const total = scans.length;
    const successful = scans.filter((s) => s.status === 'success').length;
    const failed = scans.filter((s) => s.status === 'failed').length;

    const uniqueTargets = new Set(
      scans.map((s) => {
        try {
          if (/^https?:\/\//i.test(s.target)) {
            return new URL(s.target).hostname.toLowerCase();
          }
        } catch {
          // ignore
        }
        return s.target.toLowerCase();
      })
    );

    const responseTimes = scans
      .map((s) => {
        const norm = s.results?.normalized;
        if (norm && norm.kind === 'status' && typeof norm.responseTimeMs === 'number') {
          return norm.responseTimeMs;
        }
        if (norm && norm.kind === 'loadtime' && typeof norm.totalLoadTimeMs === 'number') {
          return norm.totalLoadTimeMs;
        }
        if (norm && norm.kind === 'ping' && typeof norm.avgLatencyMs === 'number') {
          return norm.avgLatencyMs;
        }
        return s.durationMs > 0 ? s.durationMs : null;
      })
      .filter((v): v is number => v !== null && Number.isFinite(v));

    const avgResponseMs =
      responseTimes.length > 0
        ? Math.round(responseTimes.reduce((a, b) => a + b, 0) / responseTimes.length)
        : null;

    // Availability derived strictly from Site Status and Ping checks
    const availabilityChecks = scans.filter(
      (s) => s.status === 'success' && (s.tool === 'status' || s.tool === 'ping')
    );
    const availableCount = availabilityChecks.filter((s) => {
      const norm = s.results?.normalized;
      if (!norm) return false;
      if (norm.kind === 'status') return (norm as SiteStatusNormalizedResult).available;
      if (norm.kind === 'ping') return (norm as PingNormalizedResult).reachable;
      return false;
    }).length;

    const availabilityRate =
      availabilityChecks.length > 0
        ? Math.round((availableCount / availabilityChecks.length) * 1000) / 10
        : null;

    // Derive real security findings from persisted scans
    const findings: DerivedFinding[] = [];
    for (const scan of scans) {
      const ts = timestampToMillis(scan.createdAt);
      if (scan.status === 'failed') {
        findings.push({
          scanId: scan.id,
          tool: scan.tool,
          target: scan.target,
          severity: 'warning',
          message: scan.errorMessage || scan.summary,
          timestampMs: ts,
        });
        continue;
      }
      const norm = scan.results?.normalized;
      if (!norm) continue;

      if (norm.kind === 'tls') {
        const tls = norm as TlsNormalizedResult;
        for (const f of tls.findings) {
          findings.push({
            scanId: scan.id,
            tool: 'tls',
            target: scan.target,
            severity: f.severity === 'critical' ? 'critical' : 'warning',
            message: `${f.title} — ${f.detail}`,
            timestampMs: ts,
          });
        }
      } else if (norm.kind === 'brokenlink' && norm.brokenLinks > 0) {
        findings.push({
          scanId: scan.id,
          tool: 'brokenlink',
          target: scan.target,
          severity: 'warning',
          message: `${norm.brokenLinks} broken link(s) detected out of ${norm.totalLinks} checked.`,
          timestampMs: ts,
        });
      } else if (norm.kind === 'redirect' && norm.hasLoop) {
        findings.push({
          scanId: scan.id,
          tool: 'redirect',
          target: scan.target,
          severity: 'critical',
          message: 'Redirect loop detected in destination chain.',
          timestampMs: ts,
        });
      } else if (norm.kind === 'openport' && norm.openPorts.length > 0) {
        findings.push({
          scanId: scan.id,
          tool: 'openport',
          target: scan.target,
          severity: scan.findingsCount > 0 ? 'warning' : 'warning',
          message: `${norm.openPorts.length} open port(s) exposed: ${norm.openPorts
            .slice(0, 6)
            .map((p) => p.port)
            .join(', ')}`,
          timestampMs: ts,
        });
      } else if (norm.kind === 'status' && !norm.available) {
        findings.push({
          scanId: scan.id,
          tool: 'status',
          target: scan.target,
          severity: 'critical',
          message: `Website unreachable (${norm.httpStatus ?? 'No HTTP code'} · ${norm.reason}).`,
          timestampMs: ts,
        });
      }
    }

    return {
      total,
      successful,
      failed,
      monitoredWebsites: uniqueTargets.size,
      avgResponseMs,
      availabilityRate,
      availabilityChecksCount: availabilityChecks.length,
      availableCount,
      findings: findings.slice(0, 8),
    };
  }, [scans]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-28 rounded-xl bg-[#111827] border border-slate-800/80 animate-pulse"
            />
          ))}
        </div>
        <div className="h-72 rounded-xl bg-[#111827] border border-slate-800/80 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {announcements.length > 0 && (
        <div className="space-y-3">
          {announcements.map((ann) => (
            <div
              key={ann.id}
              className={`p-4 rounded-xl border text-xs flex items-start gap-3 ${
                ann.severity === 'critical'
                  ? 'bg-red-950/25 border-red-500/40 text-red-200'
                  : ann.severity === 'warning'
                  ? 'bg-amber-950/25 border-amber-500/40 text-amber-200'
                  : 'bg-[#0C1322] border-blue-500/40 text-slate-200'
              }`}
            >
              <Megaphone className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
              <div className="space-y-1">
                <div className="font-semibold text-slate-100">{ann.title}</div>
                <div className="leading-relaxed text-slate-300">{ann.message}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      {subscription && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#111827] border border-slate-800/80 text-xs">
          <div className="flex items-center gap-3">
            <span className="font-medium text-slate-400">Active Plan:</span>
            <span className="font-semibold text-slate-100">{subscription.planName}</span>
            <span
              className={`px-2 py-0.5 rounded font-mono uppercase tracking-wider text-[10px] ${
                subscription.status === 'active'
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                  : subscription.status === 'trial'
                  ? 'bg-blue-500/15 text-blue-300 border border-blue-500/30'
                  : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
              }`}
            >
              {subscription.status}
            </span>
          </div>
          <div className="flex items-center gap-4 text-slate-400">
            {subscription.renewalDate && (
              <span className="font-mono tabular-nums">
                Renews: {subscription.renewalDate.slice(0, 10)}
              </span>
            )}
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="text-emerald-400 hover:text-emerald-300 font-medium inline-flex items-center gap-1 transition-colors"
            >
              Manage Plan
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Primary KPI Grid */}
      <section aria-label="Operational Summary">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-5">
            <div className="text-xs font-medium text-slate-400">Total Scans Performed</div>
            <div className="mt-2 text-3xl font-semibold text-slate-100 tabular-nums font-mono">
              {stats.total}
            </div>
            <div className="mt-2 text-xs text-slate-400 flex items-center gap-2 tabular-nums">
              <span className="text-emerald-400">{stats.successful} succeeded</span>
              <span aria-hidden="true">·</span>
              <span className={stats.failed > 0 ? 'text-red-400' : 'text-slate-500'}>
                {stats.failed} failed
              </span>
            </div>
          </div>

          <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-5">
            <div className="text-xs font-medium text-slate-400">Monitored Targets</div>
            <div className="mt-2 text-3xl font-semibold text-slate-100 tabular-nums font-mono">
              {stats.monitoredWebsites}
            </div>
            <div className="mt-2 text-xs text-slate-400">
              Distinct domains and endpoints scanned
            </div>
          </div>

          <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-5">
            <div className="text-xs font-medium text-slate-400">Website Availability</div>
            <div className="mt-2 text-3xl font-semibold text-slate-100 tabular-nums font-mono">
              {stats.availabilityRate !== null ? `${stats.availabilityRate}%` : '—'}
            </div>
            <div className="mt-2 text-xs text-slate-400 tabular-nums">
              {stats.availabilityChecksCount > 0
                ? `${stats.availableCount} of ${stats.availabilityChecksCount} uptime & ping probes reachable`
                : 'Run Site Status or Ping to measure availability'}
            </div>
          </div>

          <div className="bg-[#111827] border border-slate-800/80 rounded-xl p-5">
            <div className="text-xs font-medium text-slate-400">Average Response Time</div>
            <div className="mt-2 text-3xl font-semibold text-slate-100 tabular-nums font-mono">
              {stats.avgResponseMs !== null ? `${stats.avgResponseMs} ms` : '—'}
            </div>
            <div className="mt-2 text-xs text-slate-400">
              Measured across completed scan telemetry
            </div>
          </div>
        </div>
      </section>

      {/* Empty State Prompt when no real scans exist yet */}
      {scans.length === 0 ? (
        <section className="bg-[#111827] border border-slate-800/80 rounded-xl p-8 text-center space-y-4">
          <div className="w-11 h-11 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center mx-auto">
            <Globe className="w-5 h-5 text-emerald-400" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h2 className="text-lg font-semibold text-slate-100">No Diagnostic Scans Recorded Yet</h2>
            <p className="text-sm text-slate-400 leading-relaxed">
              Every metric in MeshPilot comes directly from live Geekflare API scans persisted to your
              workspace. Launch your first check below to populate telemetry.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('dns')}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap"
            >
              <span>Run DNS Lookup</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('tls')}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors whitespace-nowrap"
            >
              <span>Inspect TLS Certificate</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('status')}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors whitespace-nowrap"
            >
              <span>Check Site Status</span>
            </button>
          </div>
        </section>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          {/* Recent Scan Activity */}
          <section className="xl:col-span-2 bg-[#111827] border border-slate-800/80 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-800/80 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-100">Recent Scan Activity</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Latest live diagnostics saved to your history
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('history')}
                className="text-xs font-medium text-emerald-400 hover:text-emerald-300 transition-colors whitespace-nowrap shrink-0"
              >
                View All History
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800/80 text-xs font-medium text-slate-400">
                    <th className="py-3 px-5">Target</th>
                    <th className="py-3 px-4">Scanner</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Duration</th>
                    <th className="py-3 px-5 text-right">Executed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 text-sm">
                  {scans.slice(0, 8).map((scan) => {
                    const ts = timestampToMillis(scan.createdAt);
                    return (
                      <tr
                        key={scan.id}
                        onClick={() => onInspectScan(scan)}
                        className="hover:bg-slate-800/40 cursor-pointer transition-colors"
                      >
                        <td className="py-3 px-5 font-mono text-xs text-slate-200 max-w-[220px] truncate">
                          {scan.target}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-300 whitespace-nowrap">
                          {TOOL_SPECS[scan.tool]?.title ?? scan.tool}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {scan.status === 'success' ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Success
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-400">
                              <XCircle className="w-3.5 h-3.5" />
                              Failed
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs text-slate-300 tabular-nums whitespace-nowrap">
                          {scan.durationMs} ms
                        </td>
                        <td className="py-3 px-5 text-right text-xs text-slate-400 tabular-nums whitespace-nowrap">
                          {ts ? new Date(ts).toLocaleString() : 'Just now'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Latest Security Findings */}
          <section className="bg-[#111827] border border-slate-800/80 rounded-xl overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-slate-800/80">
              <h2 className="text-sm font-semibold text-slate-100">Latest Security Findings</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Warnings, exposed ports, and failures from recent scans
              </p>
            </div>

            {stats.findings.length === 0 ? (
              <div className="p-6 flex-1 flex flex-col items-center justify-center text-center space-y-2">
                <CheckCircle2 className="w-6 h-6 text-emerald-400" />
                <p className="text-sm font-medium text-slate-200">No Active Findings</p>
                <p className="text-xs text-slate-400">
                  Recent scans reported nominal certificates, links, and reachability.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-800/60">
                {stats.findings.map((finding, idx) => (
                  <button
                    key={`${finding.scanId}_${idx}`}
                    type="button"
                    onClick={() => {
                      const match = scans.find((s) => s.id === finding.scanId);
                      if (match) onInspectScan(match);
                    }}
                    className="w-full text-left px-5 py-3.5 hover:bg-slate-800/40 transition-colors space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span
                        className={`inline-flex items-center gap-1.5 font-medium ${
                          finding.severity === 'critical' ? 'text-red-400' : 'text-amber-400'
                        }`}
                      >
                        {finding.severity === 'critical' ? (
                          <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        )}
                        {TOOL_SPECS[finding.tool]?.title ?? finding.tool}
                      </span>
                      <span className="text-slate-500 font-mono truncate max-w-[140px]">
                        {finding.target}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed line-clamp-2">
                      {finding.message}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Quick Scanner Launch Strip */}
      <section aria-label="Available Scanners" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-200">Diagnostic Modules</h2>
          <span className="text-xs text-slate-500">8 independent Geekflare endpoints</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {(Object.keys(TOOL_SPECS) as ScanToolId[]).map((toolId) => {
            const spec = TOOL_SPECS[toolId];
            return (
              <button
                key={toolId}
                type="button"
                onClick={() => onNavigate(toolId)}
                className="text-left p-4 bg-[#111827] hover:bg-[#161F30] border border-slate-800/80 hover:border-emerald-500/40 rounded-xl transition-colors space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-slate-100">{spec.title}</span>
                  <span className="font-mono text-xs text-emerald-400">{spec.endpoint}</span>
                </div>
                <p className="text-xs text-slate-400 line-clamp-2">{spec.description}</p>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
