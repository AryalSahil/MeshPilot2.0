import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Globe,
  Megaphone,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { timestampToMillis } from '../lib/firestoreStore.ts';
import { useGsapCountUp } from '../lib/gsapAnimations.ts';
import { formatSubscriptionStatusLabel } from '../shared/subscriptionPlans.ts';
import type {
  AnnouncementRecord,
  EntitlementSnapshot,
  PingNormalizedResult,
  ScanRecord,
  ScanToolId,
  SiteStatusNormalizedResult,
  TlsNormalizedResult,
  UserSubscriptionRecord,
} from '../shared/types.ts';
import { PremiumBadge } from './PremiumBadge.tsx';
import { TOOL_SPECS, type NavSectionId } from './navigationConfig.ts';
import { MpBadge, MpButton, MpCard, MpSkeleton } from './ui/MonochromePrimitives.tsx';

interface OverviewDashboardProps {
  scans: ScanRecord[];
  loading: boolean;
  announcements?: AnnouncementRecord[];
  subscription?: UserSubscriptionRecord | null;
  entitlement?: EntitlementSnapshot | null;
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

function getStatusBadgeTone(
  status: UserSubscriptionRecord['status']
): 'black' | 'dark' | 'soft' | 'outline' {
  if (status === 'active') return 'black';
  if (status === 'pending_payment') return 'dark';
  if (status === 'free') return 'soft';
  return 'outline';
}

export function OverviewDashboard({
  scans,
  loading,
  announcements = [],
  subscription = null,
  entitlement = null,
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

    // Derive per-tool volume & latency breakdown strictly from persisted scans
    const toolMap = new Map<ScanToolId, { count: number; successCount: number; durationSum: number }>();
    for (const scan of scans) {
      const entry = toolMap.get(scan.tool) || { count: 0, successCount: 0, durationSum: 0 };
      entry.count += 1;
      if (scan.status === 'success') entry.successCount += 1;
      entry.durationSum += Math.max(0, scan.durationMs || 0);
      toolMap.set(scan.tool, entry);
    }
    const toolBreakdown = Array.from(toolMap.entries())
      .map(([tool, entry]) => ({
        tool,
        title: TOOL_SPECS[tool]?.title ?? tool,
        count: entry.count,
        successCount: entry.successCount,
        avgDurationMs: entry.count > 0 ? Math.round(entry.durationSum / entry.count) : 0,
      }))
      .sort((a, b) => b.count - a.count);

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
          severity: 'warning',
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
      toolBreakdown,
      findings: findings.slice(0, 8),
    };
  }, [scans]);

  const animatedTotal = useGsapCountUp(loading ? null : stats.total, 0);
  const animatedTargets = useGsapCountUp(loading ? null : stats.monitoredWebsites, 0);
  const animatedAvailability = useGsapCountUp(loading ? null : stats.availabilityRate, 1);
  const animatedResponse = useGsapCountUp(loading ? null : stats.avgResponseMs, 0);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <MpSkeleton key={i} className="h-28" />
          ))}
        </div>
        <MpSkeleton className="h-72" />
      </div>
    );
  }

  const maxToolCount = Math.max(1, ...stats.toolBreakdown.map((t) => t.count));

  return (
    <div className="space-y-7">
      {announcements.length > 0 && (
        <div className="space-y-3">
          {announcements.map((ann) => (
            <MpCard
              key={ann.id}
              data-gsap="widget"
              className={`p-4 text-xs flex items-start gap-3 ${
                ann.severity === 'critical'
                  ? 'border-black bg-[#F7F7F7]'
                  : ann.severity === 'warning'
                  ? 'border-[#BDBDBD] bg-[#F7F7F7]'
                  : 'border-[#E5E5E5] bg-white'
              }`}
            >
              <Megaphone className="w-4 h-4 shrink-0 mt-0.5 text-black" />
              <div className="space-y-1">
                <div className="font-semibold text-[#111111] flex items-center gap-2">
                  <span>{ann.title}</span>
                  {ann.severity === 'critical' && <MpBadge tone="black">Critical</MpBadge>}
                </div>
                <div className="leading-relaxed text-[#666666]">{ann.message}</div>
              </div>
            </MpCard>
          ))}
        </div>
      )}

      {(() => {
        const activeSub = entitlement?.subscription ?? subscription;
        if (!activeSub) return null;
        return (
          <MpCard
            data-gsap="widget"
            className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-xs"
          >
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-medium text-[#666666]">Active Plan</span>
              <span className="font-semibold text-black">{activeSub.planName}</span>
              <PremiumBadge badge={entitlement?.badge} size="sm" />
              <MpBadge tone={getStatusBadgeTone(activeSub.status)} className="font-mono uppercase">
                {formatSubscriptionStatusLabel(activeSub.status)}
              </MpBadge>
              {entitlement && (
                <span className="font-mono text-[#666666] tabular-nums">
                  Scans this month: {entitlement.usage.totalScans} /{' '}
                  {entitlement.features.monthlyScanLimit}
                </span>
              )}
            </div>
            <div className="flex items-center gap-4 text-[#666666]">
              {(activeSub.expiryDate || activeSub.renewalDate) && (
                <span className="font-mono tabular-nums">
                  {(activeSub.status === 'active' ? 'Expires: ' : 'Date: ') +
                    (activeSub.expiryDate || activeSub.renewalDate).slice(0, 10)}
                </span>
              )}
              <button
                type="button"
                onClick={() => onNavigate('subscription')}
                className="text-black hover:underline font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
              >
                Manage Plan
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </MpCard>
        );
      })()}

      {/* Primary KPI Grid */}
      <section aria-label="Operational Summary">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <MpCard data-gsap="widget" className="p-5">
            <div className="text-xs font-medium text-[#666666]">Total Scans Performed</div>
            <div className="mt-2 text-3xl font-semibold text-black tabular-nums font-mono tracking-tight">
              {animatedTotal}
            </div>
            <div className="mt-2 text-xs text-[#666666] flex items-center gap-2 tabular-nums">
              <span className="text-[#111111] font-medium">{stats.successful} succeeded</span>
              <span className="text-[#CCCCCC]" aria-hidden="true">
                ·
              </span>
              <span className={stats.failed > 0 ? 'text-[#111111] font-medium' : 'text-[#888888]'}>
                {stats.failed} failed
              </span>
            </div>
          </MpCard>

          <MpCard data-gsap="widget" className="p-5">
            <div className="text-xs font-medium text-[#666666]">Monitored Targets</div>
            <div className="mt-2 text-3xl font-semibold text-black tabular-nums font-mono tracking-tight">
              {animatedTargets}
            </div>
            <div className="mt-2 text-xs text-[#666666]">
              Distinct domains and endpoints scanned
            </div>
          </MpCard>

          <MpCard data-gsap="widget" className="p-5">
            <div className="text-xs font-medium text-[#666666]">Website Availability</div>
            <div className="mt-2 text-3xl font-semibold text-black tabular-nums font-mono tracking-tight">
              {stats.availabilityRate !== null ? `${animatedAvailability}%` : '—'}
            </div>
            <div className="mt-2 text-xs text-[#666666] tabular-nums">
              {stats.availabilityChecksCount > 0
                ? `${stats.availableCount} of ${stats.availabilityChecksCount} uptime & ping probes reachable`
                : 'Run Site Status or Ping to measure availability'}
            </div>
          </MpCard>

          <MpCard data-gsap="widget" className="p-5">
            <div className="text-xs font-medium text-[#666666]">Average Response Time</div>
            <div className="mt-2 text-3xl font-semibold text-black tabular-nums font-mono tracking-tight">
              {stats.avgResponseMs !== null ? `${animatedResponse} ms` : '—'}
            </div>
            <div className="mt-2 text-xs text-[#666666]">
              Measured across completed scan telemetry
            </div>
          </MpCard>
        </div>
      </section>

      {/* Empty State or Activity / Breakdown */}
      {scans.length === 0 ? (
        <MpCard data-gsap="widget" className="p-10 text-center space-y-5">
          <div className="w-12 h-12 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] flex items-center justify-center mx-auto">
            <Globe className="w-5 h-5 text-black" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h2 className="text-lg font-semibold text-black tracking-tight">
              No Diagnostic Scans Recorded Yet
            </h2>
            <p className="text-sm text-[#666666] leading-relaxed">
              Every metric in MeshPilot comes directly from live Geekflare API scans persisted to your
              workspace. Launch your first check below to populate telemetry.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <MpButton type="button" variant="primary" size="sm" onClick={() => onNavigate('dns')}>
              <span>Run DNS Lookup</span>
              <ArrowRight className="w-4 h-4" />
            </MpButton>
            <MpButton type="button" variant="outline" size="sm" onClick={() => onNavigate('tls')}>
              <span>Inspect TLS Certificate</span>
            </MpButton>
            <MpButton type="button" variant="outline" size="sm" onClick={() => onNavigate('status')}>
              <span>Check Site Status</span>
            </MpButton>
          </div>
        </MpCard>
      ) : (
        <div className="space-y-6">
          {/* Monochrome Telemetry Distribution Bar Chart (derived strictly from live scans) */}
          {stats.toolBreakdown.length > 0 && (
            <MpCard data-gsap="widget" className="p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-black" />
                  <h2 className="text-sm font-semibold text-black">
                    Diagnostic Execution Breakdown
                  </h2>
                </div>
                <span className="text-xs font-mono text-[#888888] tabular-nums">
                  {stats.total} persisted scan{stats.total === 1 ? '' : 's'}
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                {stats.toolBreakdown.map((item) => {
                  const pct = Math.max(8, Math.round((item.count / maxToolCount) * 100));
                  return (
                    <button
                      key={item.tool}
                      type="button"
                      onClick={() => onNavigate(item.tool)}
                      className="text-left p-3.5 rounded-xl bg-[#F7F7F7] hover:bg-[#EFEFEF] border border-[#E5E5E5] transition-colors space-y-2 cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-[#111111] truncate">{item.title}</span>
                        <span className="font-mono font-semibold text-black tabular-nums">
                          {item.count}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[#E5E5E5] overflow-hidden">
                        <div
                          className="h-full bg-black rounded-full transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] font-mono text-[#666666] tabular-nums">
                        <span>{item.successCount} ok</span>
                        <span>avg {item.avgDurationMs} ms</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </MpCard>
          )}

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
            {/* Recent Scan Activity */}
            <MpCard data-gsap="widget" className="xl:col-span-2 overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E5E5E5] flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-sm font-semibold text-black">Recent Scan Activity</h2>
                  <p className="text-xs text-[#666666] mt-0.5">
                    Latest live diagnostics saved to your history
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('history')}
                  className="text-xs font-semibold text-black hover:underline transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  View All History
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E5E5E5] bg-[#F7F7F7] text-xs font-medium text-[#666666]">
                      <th className="py-3 px-5">Target</th>
                      <th className="py-3 px-4">Scanner</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Duration</th>
                      <th className="py-3 px-5 text-right">Executed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E5E5] text-sm">
                    {scans.slice(0, 8).map((scan) => {
                      const ts = timestampToMillis(scan.createdAt);
                      return (
                        <tr
                          key={scan.id}
                          onClick={() => onInspectScan(scan)}
                          className="hover:bg-[#F7F7F7] cursor-pointer transition-colors"
                        >
                          <td className="py-3 px-5 font-mono text-xs text-black max-w-[220px] truncate">
                            {scan.target}
                          </td>
                          <td className="py-3 px-4 text-xs text-[#444444] whitespace-nowrap">
                            {TOOL_SPECS[scan.tool]?.title ?? scan.tool}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            {scan.status === 'success' ? (
                              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-black">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Success
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#666666]">
                                <XCircle className="w-3.5 h-3.5" />
                                Failed
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-xs text-[#111111] tabular-nums whitespace-nowrap">
                            {scan.durationMs} ms
                          </td>
                          <td className="py-3 px-5 text-right text-xs text-[#666666] tabular-nums whitespace-nowrap">
                            {ts ? new Date(ts).toLocaleString() : 'Just now'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </MpCard>

            {/* Latest Security Findings */}
            <MpCard data-gsap="widget" className="overflow-hidden flex flex-col">
              <div className="px-5 py-4 border-b border-[#E5E5E5]">
                <h2 className="text-sm font-semibold text-black">Latest Security Findings</h2>
                <p className="text-xs text-[#666666] mt-0.5">
                  Warnings, exposed ports, and failures from recent scans
                </p>
              </div>

              {stats.findings.length === 0 ? (
                <div className="p-6 flex-1 flex flex-col items-center justify-center text-center space-y-2">
                  <CheckCircle2 className="w-6 h-6 text-black" />
                  <p className="text-sm font-medium text-black">No Active Findings</p>
                  <p className="text-xs text-[#666666]">
                    Recent scans reported nominal certificates, links, and reachability.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-[#E5E5E5]">
                  {stats.findings.map((finding, idx) => (
                    <button
                      key={`${finding.scanId}_${idx}`}
                      type="button"
                      onClick={() => {
                        const match = scans.find((s) => s.id === finding.scanId);
                        if (match) onInspectScan(match);
                      }}
                      className="w-full text-left px-5 py-3.5 hover:bg-[#F7F7F7] transition-colors space-y-1 cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span
                          className={`inline-flex items-center gap-1.5 font-semibold ${
                            finding.severity === 'critical' ? 'text-black' : 'text-[#444444]'
                          }`}
                        >
                          {finding.severity === 'critical' ? (
                            <ShieldAlert className="w-3.5 h-3.5 shrink-0 text-black" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-[#666666]" />
                          )}
                          {TOOL_SPECS[finding.tool]?.title ?? finding.tool}
                        </span>
                        <span className="text-[#888888] font-mono truncate max-w-[140px]">
                          {finding.target}
                        </span>
                      </div>
                      <p className="text-xs text-[#666666] leading-relaxed line-clamp-2">
                        {finding.message}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </MpCard>
          </div>
        </div>
      )}

      {/* Quick Scanner Launch Strip */}
      <section aria-label="Available Scanners" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-black">Diagnostic Modules</h2>
          <span className="text-xs text-[#888888] font-mono">8 independent endpoints</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {(Object.keys(TOOL_SPECS) as ScanToolId[]).map((toolId) => {
            const spec = TOOL_SPECS[toolId];
            const locked = Boolean(entitlement && !entitlement.toolsAllowed.includes(toolId));
            return (
              <button
                key={toolId}
                type="button"
                onClick={() => onNavigate(toolId)}
                className={`text-left p-4 bg-white border rounded-xl transition-all duration-150 space-y-1.5 cursor-pointer ${
                  locked
                    ? 'border-[#E5E5E5] opacity-75 hover:border-[#BDBDBD]'
                    : 'border-[#E5E5E5] hover:border-black hover:shadow-[0_6px_20px_rgba(0,0,0,0.04)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-black">{spec.title}</span>
                  <span
                    className={`font-mono text-xs ${
                      locked ? 'text-[#888888]' : 'text-[#111111]'
                    }`}
                  >
                    {locked ? 'Upgrade' : spec.endpoint}
                  </span>
                </div>
                <p className="text-xs text-[#666666] line-clamp-2">{spec.description}</p>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
