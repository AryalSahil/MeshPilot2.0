import React, { useMemo, useRef } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Globe,
  Lock,
  Megaphone,
  Play,
  ShieldAlert,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import { timestampToMillis } from '../lib/firestoreStore.ts';
import { useGsapBarReveal, useGsapCountUp } from '../lib/gsapAnimations.ts';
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
import {
  MpBadge,
  MpButton,
  MpCard,
  MpEmptyState,
  MpSkeleton,
  SemanticBadge,
  type SemanticTone,
} from './ui/MonochromePrimitives.tsx';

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

function getStatusSemanticTone(status: UserSubscriptionRecord['status']): SemanticTone {
  if (status === 'active') return 'operational';
  if (status === 'pending_payment') return 'warning';
  if (status === 'free') return 'neutral';
  return 'critical';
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
  const chartsRef = useRef<HTMLDivElement>(null);

  const stats = useMemo(() => {
    const total = scans.length;
    const successful = scans.filter((s) => s.status === 'success').length;
    const failed = scans.filter((s) => s.status === 'failed').length;
    const successRate = total > 0 ? Math.round((successful / total) * 100) : null;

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

    const toolMap = new Map<
      ScanToolId,
      { count: number; successCount: number; durationSum: number }
    >();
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

    // Recent latency timeline strictly from persisted scans (up to latest 12)
    const latencySeries = scans
      .slice(0, 12)
      .reverse()
      .map((s) => ({
        id: s.id,
        label: TOOL_SPECS[s.tool]?.title ?? s.tool,
        target: s.target,
        ms: Math.max(1, Math.round(s.durationMs || 0)),
        ok: s.status === 'success',
      }));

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
      successRate,
      monitoredWebsites: uniqueTargets.size,
      avgResponseMs,
      availabilityRate,
      availabilityChecksCount: availabilityChecks.length,
      availableCount,
      toolBreakdown,
      latencySeries,
      findings: findings.slice(0, 8),
    };
  }, [scans]);

  useGsapBarReveal(chartsRef, [loading, scans.length]);

  const animatedTotal = useGsapCountUp(loading ? null : stats.total, 0);
  const animatedTargets = useGsapCountUp(loading ? null : stats.monitoredWebsites, 0);
  const animatedAvailability = useGsapCountUp(loading ? null : stats.availabilityRate, 1);
  const animatedResponse = useGsapCountUp(loading ? null : stats.avgResponseMs, 0);

  if (loading) {
    return (
      <div className="space-y-6">
        <MpSkeleton className="h-24" />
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
  const maxLatencyMs = Math.max(100, ...stats.latencySeries.map((s) => s.ms));
  const activeSub = entitlement?.subscription ?? subscription;

  return (
    <div ref={chartsRef} className="space-y-6">
      {/* Workspace Command Header */}
      <MpCard
        data-gsap="widget"
        className="relative overflow-hidden p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 -right-12 w-72 h-44 rounded-full bg-[#7C3AED]/10 dark:bg-[#8B5CF6]/15 blur-2xl"
        />
        <div className="relative space-y-1.5">
          <div className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.12em] text-[#7C3AED] dark:text-[#38BDF8]">
            <Activity className="w-3.5 h-3.5" />
            <span>Infrastructure Diagnostic Console</span>
          </div>
          <h2 className="text-xl font-bold tracking-tight text-[#172033] dark:text-[#F8FAFC]">
            Website Visibility &amp; Security Overview
          </h2>
          <p className="text-xs text-[#596579] dark:text-[#A7B1C5] max-w-2xl">
            Every telemetry counter, latency reading, and alert below is computed directly from
            persisted scan executions in your workspace.
          </p>
        </div>

        <div className="relative flex flex-wrap items-center gap-2.5 shrink-0">
          <MpButton type="button" variant="primary" size="sm" onClick={() => onNavigate('status')}>
            <Play className="w-3.5 h-3.5" />
            <span>Quick Site Check</span>
          </MpButton>
          <MpButton type="button" variant="outline" size="sm" onClick={() => onNavigate('tls')}>
            <span>Run TLS Audit</span>
          </MpButton>
        </div>
      </MpCard>

      {/* Active Announcements */}
      {announcements.length > 0 && (
        <div className="space-y-2.5">
          {announcements.map((ann) => (
            <MpCard
              key={ann.id}
              data-gsap="widget"
              soft={ann.severity !== 'critical'}
              className={`p-4 text-xs flex items-start gap-3 ${
                ann.severity === 'critical'
                  ? 'border-rose-500/35 bg-rose-500/8 dark:bg-rose-500/12'
                  : ann.severity === 'warning'
                  ? 'border-amber-500/35 bg-amber-500/8 dark:bg-amber-500/12'
                  : ''
              }`}
            >
              <Megaphone className="w-4 h-4 shrink-0 mt-0.5 text-[#7C3AED] dark:text-[#38BDF8]" />
              <div className="space-y-1">
                <div className="font-semibold text-[#172033] dark:text-[#F8FAFC] flex items-center gap-2">
                  <span>{ann.title}</span>
                  {ann.severity === 'critical' && (
                    <SemanticBadge tone="critical" label="Critical" />
                  )}
                </div>
                <div className="leading-relaxed text-[#596579] dark:text-[#A7B1C5]">
                  {ann.message}
                </div>
              </div>
            </MpCard>
          ))}
        </div>
      )}

      {/* Active Subscription Bar */}
      {activeSub && (
        <MpCard
          data-gsap="widget"
          soft
          className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-xs"
        >
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-medium text-[#596579] dark:text-[#A7B1C5]">Active Plan</span>
            <span className="font-semibold text-[#172033] dark:text-[#F8FAFC]">
              {activeSub.planName}
            </span>
            <PremiumBadge badge={entitlement?.badge} size="sm" />
            <SemanticBadge
              tone={getStatusSemanticTone(activeSub.status)}
              label={formatSubscriptionStatusLabel(activeSub.status)}
              showIcon={false}
              className="font-mono uppercase"
            />
            {entitlement && (
              <span className="font-mono text-[#596579] dark:text-[#A7B1C5] tabular-nums">
                Scans this month:{' '}
                <strong className="text-[#172033] dark:text-[#F8FAFC]">
                  {entitlement.usage.totalScans}
                </strong>{' '}
                / {entitlement.features.monthlyScanLimit}
              </span>
            )}
          </div>
          <div className="flex items-center gap-4 text-[#596579] dark:text-[#A7B1C5]">
            {(activeSub.expiryDate || activeSub.renewalDate) && (
              <span className="font-mono tabular-nums">
                {(activeSub.status === 'active' ? 'Expires: ' : 'Date: ') +
                  (activeSub.expiryDate || activeSub.renewalDate).slice(0, 10)}
              </span>
            )}
            <button
              type="button"
              onClick={() => onNavigate('subscription')}
              className="text-[#7C3AED] dark:text-[#A78BFA] hover:underline font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
            >
              Manage Plan
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </MpCard>
      )}

      {/* Primary KPI Grid */}
      <section aria-label="Operational Summary">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <MpCard data-gsap="widget" className="p-5 space-y-2">
            <div className="flex items-center justify-between text-xs font-medium text-[#596579] dark:text-[#A7B1C5]">
              <span>Total Scans Performed</span>
              <TrendingUp className="w-3.5 h-3.5 text-[#7C3AED] dark:text-[#8B5CF6]" />
            </div>
            <div className="text-3xl font-bold text-[#172033] dark:text-[#F8FAFC] tabular-nums font-mono tracking-tight">
              {animatedTotal}
            </div>
            <div className="text-xs text-[#596579] dark:text-[#A7B1C5] flex items-center gap-2 tabular-nums">
              <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                {stats.successful} succeeded
              </span>
              <span className="text-[#CBD5E1] dark:text-[#293650]" aria-hidden="true">
                ·
              </span>
              <span
                className={
                  stats.failed > 0
                    ? 'text-rose-600 dark:text-rose-400 font-medium'
                    : 'text-[#8791A3] dark:text-[#75819A]'
                }
              >
                {stats.failed} failed
              </span>
            </div>
          </MpCard>

          <MpCard data-gsap="widget" className="p-5 space-y-2">
            <div className="flex items-center justify-between text-xs font-medium text-[#596579] dark:text-[#A7B1C5]">
              <span>Monitored Targets</span>
              <Globe className="w-3.5 h-3.5 text-[#0284C7] dark:text-[#38BDF8]" />
            </div>
            <div className="text-3xl font-bold text-[#172033] dark:text-[#F8FAFC] tabular-nums font-mono tracking-tight">
              {animatedTargets}
            </div>
            <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">
              Distinct domains and endpoints scanned
            </div>
          </MpCard>

          <MpCard data-gsap="widget" className="p-5 space-y-2">
            <div className="flex items-center justify-between text-xs font-medium text-[#596579] dark:text-[#A7B1C5]">
              <span>Website Availability</span>
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div className="text-3xl font-bold text-[#172033] dark:text-[#F8FAFC] tabular-nums font-mono tracking-tight">
              {stats.availabilityRate !== null ? `${animatedAvailability}%` : '—'}
            </div>
            <div className="text-xs text-[#596579] dark:text-[#A7B1C5] tabular-nums">
              {stats.availabilityChecksCount > 0
                ? `${stats.availableCount} of ${stats.availabilityChecksCount} uptime & ping probes reachable`
                : 'Run Site Status or Ping to measure availability'}
            </div>
          </MpCard>

          <MpCard data-gsap="widget" className="p-5 space-y-2">
            <div className="flex items-center justify-between text-xs font-medium text-[#596579] dark:text-[#A7B1C5]">
              <span>Average Response Time</span>
              <BarChart3 className="w-3.5 h-3.5 text-[#7C3AED] dark:text-[#38BDF8]" />
            </div>
            <div className="text-3xl font-bold text-[#172033] dark:text-[#F8FAFC] tabular-nums font-mono tracking-tight">
              {stats.avgResponseMs !== null ? `${animatedResponse} ms` : '—'}
            </div>
            <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">
              Measured across completed scan telemetry
            </div>
          </MpCard>
        </div>
      </section>

      {/* Empty State or Live Analytics & Activity */}
      {scans.length === 0 ? (
        <MpEmptyState
          icon={<Globe className="w-5 h-5" />}
          title="No Diagnostic Scans Recorded Yet"
          description="Every metric in MeshPilot comes directly from live diagnostic scans persisted to your workspace. Launch your first check below to populate telemetry."
          action={
            <div className="flex flex-wrap items-center justify-center gap-2.5">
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
          }
        />
      ) : (
        <div className="space-y-6">
          {/* Website Health & Latency Distribution Row */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Real Scan Latency Series */}
            <MpCard data-gsap="widget" className="lg:col-span-5 p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
                    Recent Scan Latency Profile
                  </h2>
                  <p className="text-xs text-[#596579] dark:text-[#A7B1C5]">
                    Execution time (ms) across your latest {stats.latencySeries.length} checks
                  </p>
                </div>
                {stats.successRate !== null && (
                  <SemanticBadge
                    tone={stats.successRate >= 85 ? 'operational' : 'warning'}
                    label={`${stats.successRate}% pass`}
                  />
                )}
              </div>

              <div className="h-32 flex items-end gap-2 pt-2 border-b border-[#E4E8F0] dark:border-[#293650] pb-2">
                {stats.latencySeries.map((point) => {
                  const heightPct = Math.max(12, Math.round((point.ms / maxLatencyMs) * 100));
                  return (
                    <div
                      key={point.id}
                      title={`${point.label} (${point.target}): ${point.ms} ms`}
                      className="flex-1 h-full flex flex-col justify-end items-center gap-1 group"
                    >
                      <div
                        data-gsap="bar-y"
                        style={{ height: `${heightPct}%` }}
                        className={`w-full rounded-t-md transition-opacity group-hover:opacity-85 ${
                          point.ok
                            ? 'bg-gradient-to-t from-[#7C3AED] to-[#38BDF8] dark:from-[#8B5CF6] dark:to-[#38BDF8]'
                            : 'bg-rose-500/80'
                        }`}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="flex items-center justify-between text-[11px] font-mono text-[#8791A3] dark:text-[#75819A] tabular-nums">
                <span>Older</span>
                <span>Peak: {maxLatencyMs} ms</span>
                <span>Latest</span>
              </div>
            </MpCard>

            {/* Per-Tool Execution Breakdown */}
            <MpCard data-gsap="widget" className="lg:col-span-7 p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-[#7C3AED] dark:text-[#38BDF8]" />
                  <h2 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
                    Diagnostic Execution Breakdown
                  </h2>
                </div>
                <span className="text-xs font-mono text-[#8791A3] dark:text-[#75819A] tabular-nums">
                  {stats.total} persisted scan{stats.total === 1 ? '' : 's'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {stats.toolBreakdown.map((item) => {
                  const pct = Math.max(8, Math.round((item.count / maxToolCount) * 100));
                  return (
                    <button
                      key={item.tool}
                      type="button"
                      onClick={() => onNavigate(item.tool)}
                      className="text-left p-3.5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650] transition-colors space-y-2 cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-[#172033] dark:text-[#F8FAFC] truncate">
                          {item.title}
                        </span>
                        <span className="font-mono font-semibold text-[#7C3AED] dark:text-[#C4B5FD] tabular-nums">
                          {item.count}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[#E4E8F0] dark:bg-[#1B2740] overflow-hidden">
                        <div
                          data-gsap="bar-x"
                          className="h-full bg-gradient-to-r from-[#7C3AED] to-[#38BDF8] rounded-full"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] font-mono text-[#596579] dark:text-[#A7B1C5] tabular-nums">
                        <span>{item.successCount} ok</span>
                        <span>avg {item.avgDurationMs} ms</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </MpCard>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
            {/* Recent Scan Activity */}
            <MpCard data-gsap="widget" className="xl:col-span-2 overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E4E8F0] dark:border-[#293650] flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
                    Recent Scan Activity
                  </h2>
                  <p className="text-xs text-[#596579] dark:text-[#A7B1C5] mt-0.5">
                    Latest live diagnostics saved to your history
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('history')}
                  className="text-xs font-semibold text-[#7C3AED] dark:text-[#A78BFA] hover:underline transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  View All History
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E4E8F0] dark:border-[#293650] bg-[#F7F8FC] dark:bg-[#10182B] text-xs font-medium text-[#596579] dark:text-[#A7B1C5]">
                      <th className="py-3 px-5">Target</th>
                      <th className="py-3 px-4">Scanner</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Duration</th>
                      <th className="py-3 px-5 text-right">Executed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E8F0] dark:divide-[#293650] text-sm">
                    {scans.slice(0, 8).map((scan) => {
                      const ts = timestampToMillis(scan.createdAt);
                      return (
                        <tr
                          key={scan.id}
                          onClick={() => onInspectScan(scan)}
                          className="hover:bg-[#F7F8FC] dark:hover:bg-[#1B2740]/60 cursor-pointer transition-colors"
                        >
                          <td className="py-3 px-5 font-mono text-xs text-[#172033] dark:text-[#F8FAFC] max-w-[220px] truncate">
                            {scan.target}
                          </td>
                          <td className="py-3 px-4 text-xs text-[#596579] dark:text-[#A7B1C5] whitespace-nowrap">
                            {TOOL_SPECS[scan.tool]?.title ?? scan.tool}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            {scan.status === 'success' ? (
                              <SemanticBadge tone="operational" label="Success" />
                            ) : (
                              <SemanticBadge tone="critical" label="Failed" />
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-xs text-[#172033] dark:text-[#F8FAFC] tabular-nums whitespace-nowrap">
                            {scan.durationMs} ms
                          </td>
                          <td className="py-3 px-5 text-right text-xs text-[#596579] dark:text-[#A7B1C5] tabular-nums whitespace-nowrap">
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
              <div className="px-5 py-4 border-b border-[#E4E8F0] dark:border-[#293650]">
                <h2 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
                  Latest Security Findings
                </h2>
                <p className="text-xs text-[#596579] dark:text-[#A7B1C5] mt-0.5">
                  Warnings, exposed ports, and failures from recent scans
                </p>
              </div>

              {stats.findings.length === 0 ? (
                <div className="p-6 flex-1 flex flex-col items-center justify-center text-center space-y-2">
                  <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
                  <p className="text-sm font-medium text-[#172033] dark:text-[#F8FAFC]">
                    No Active Findings
                  </p>
                  <p className="text-xs text-[#596579] dark:text-[#A7B1C5]">
                    Recent scans reported nominal certificates, links, and reachability.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-[#E4E8F0] dark:divide-[#293650]">
                  {stats.findings.map((finding, idx) => (
                    <button
                      key={`${finding.scanId}_${idx}`}
                      type="button"
                      onClick={() => {
                        const match = scans.find((s) => s.id === finding.scanId);
                        if (match) onInspectScan(match);
                      }}
                      className="w-full text-left px-5 py-3.5 hover:bg-[#F7F8FC] dark:hover:bg-[#1B2740]/60 transition-colors space-y-1 cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span
                          className={`inline-flex items-center gap-1.5 font-semibold ${
                            finding.severity === 'critical'
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {finding.severity === 'critical' ? (
                            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          )}
                          {TOOL_SPECS[finding.tool]?.title ?? finding.tool}
                        </span>
                        <span className="text-[#8791A3] dark:text-[#75819A] font-mono truncate max-w-[140px]">
                          {finding.target}
                        </span>
                      </div>
                      <p className="text-xs text-[#596579] dark:text-[#A7B1C5] leading-relaxed line-clamp-2">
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
          <h2 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
            Diagnostic Modules
          </h2>
          <MpBadge tone="cyan" className="font-mono">
            8 independent endpoints
          </MpBadge>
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
                className={`text-left p-4 bg-white dark:bg-[#151F35] border rounded-xl transition-all duration-150 space-y-1.5 cursor-pointer ${
                  locked
                    ? 'border-[#E4E8F0] dark:border-[#293650] opacity-80 hover:border-[#CBD5E1] dark:hover:border-[#3B4C6E]'
                    : 'border-[#E4E8F0] dark:border-[#293650] hover:border-[#7C3AED]/50 dark:hover:border-[#8B5CF6]/55 hover:shadow-[0_10px_28px_rgba(124,58,237,0.08)] dark:hover:shadow-[0_12px_30px_rgba(0,0,0,0.45)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
                    {spec.title}
                  </span>
                  {locked ? (
                    <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#8791A3] dark:text-[#75819A]">
                      <Lock className="w-3 h-3" />
                      Upgrade
                    </span>
                  ) : (
                    <span className="font-mono text-xs text-[#7C3AED] dark:text-[#38BDF8]">
                      {spec.endpoint}
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#596579] dark:text-[#A7B1C5] line-clamp-2">
                  {spec.description}
                </p>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
