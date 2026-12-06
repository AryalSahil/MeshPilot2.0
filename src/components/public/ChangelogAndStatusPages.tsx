import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Clock,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { fetchPublicChangelog, fetchPublicPlatformHealth } from '../../lib/cmsApiClient.ts';
import { useGsapReveal } from '../../lib/gsapAnimations.ts';
import { usePageSeo } from '../../lib/usePageSeo.ts';
import { DEFAULT_CHANGELOG_ENTRIES } from '../../shared/cmsDefaults.ts';
import type {
  ChangelogCategory,
  ChangelogEntryRecord,
  PublicPlatformHealthStatus,
} from '../../shared/types.ts';
import { MpBadge, MpButton, MpCard, SemanticBadge } from '../ui/MonochromePrimitives.tsx';
import type { PublicRoute } from './publicTypes.ts';

const CHANGELOG_CATEGORIES: Array<'All' | ChangelogCategory> = [
  'All',
  'Feature',
  'Improvement',
  'Security Fix',
  'Platform Update',
];

export function ChangelogPage({ onNavigate }: { onNavigate: (route: PublicRoute) => void }) {
  usePageSeo({
    title: 'Changelog – MeshPilot Product Updates & Releases',
    description:
      'Review MeshPilot feature releases, security enhancements, and platform improvements across releases.',
    canonicalPath: '/changelog',
  });

  const pageRef = useRef<HTMLDivElement>(null);
  useGsapReveal(pageRef, []);

  const [entries, setEntries] = useState<ChangelogEntryRecord[]>(DEFAULT_CHANGELOG_ENTRIES);
  const [filter, setFilter] = useState<'All' | ChangelogCategory>('All');

  useEffect(() => {
    let active = true;
    void fetchPublicChangelog()
      .then((list) => {
        if (active && list.length > 0) setEntries(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const visibleEntries = useMemo(
    () => (filter === 'All' ? entries : entries.filter((e) => e.category === filter)),
    [entries, filter]
  );

  return (
    <div
      ref={pageRef}
      className="bg-[#F7F8FC] dark:bg-[#0B1020] text-[#172033] dark:text-[#F8FAFC] py-16 lg:py-24"
    >
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        <section className="space-y-3">
          <div
            data-gsap="hero-stagger"
            className="text-xs font-mono uppercase tracking-[0.14em] text-[#7C3AED] dark:text-[#38BDF8]"
          >
            Resources · Release Notes
          </div>
          <h1
            data-gsap="hero-stagger"
            className="text-3xl sm:text-4xl lg:text-[44px] font-bold tracking-[-0.03em] leading-[1.1]"
          >
            MeshPilot Changelog
          </h1>
          <p
            data-gsap="hero-stagger"
            className="text-sm sm:text-base text-[#596579] dark:text-[#A7B1C5] leading-relaxed"
          >
            Chronological log of shipped capabilities, backend security controls, and workspace
            improvements.
          </p>
        </section>

        <div className="flex flex-wrap gap-2 border-b border-[#E4E8F0] dark:border-[#293650] pb-3">
          {CHANGELOG_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setFilter(cat)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === cat
                  ? 'bg-[#7C3AED] dark:bg-[#8B5CF6] text-white'
                  : 'text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] hover:bg-[#F0F2FA] dark:hover:bg-[#151F35]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="space-y-6">
          {visibleEntries.map((entry) => (
            <MpCard key={entry.id} data-gsap="fade-up" className="rounded-2xl p-6 sm:p-8 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <MpBadge tone="accent" className="font-mono">
                    {entry.version}
                  </MpBadge>
                  <span className="font-mono text-xs text-[#596579] dark:text-[#A7B1C5]">
                    {entry.category}
                  </span>
                </div>
                <span className="font-mono text-xs text-[#8791A3] dark:text-[#75819A] tabular-nums">
                  {entry.releaseDate}
                </span>
              </div>

              <h2 className="text-xl font-bold">{entry.title}</h2>
              <p className="text-sm text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
                {entry.summary}
              </p>

              {entry.items.length > 0 && (
                <ul className="space-y-2 pt-3 border-t border-[#E4E8F0] dark:border-[#293650] text-xs sm:text-sm text-[#596579] dark:text-[#A7B1C5] list-disc pl-5 leading-relaxed">
                  {entry.items.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              )}
            </MpCard>
          ))}
        </div>

        <div className="pt-2 flex flex-wrap gap-3 text-xs">
          <MpButton variant="outline" size="sm" onClick={() => onNavigate('/status')}>
            <Activity className="w-3.5 h-3.5 text-[#7C3AED] dark:text-[#38BDF8]" />
            <span>Check System Status</span>
          </MpButton>
        </div>
      </div>
    </div>
  );
}

export function SystemStatusPage({ onNavigate }: { onNavigate: (route: PublicRoute) => void }) {
  usePageSeo({
    title: 'System Status – MeshPilot Live Platform Health',
    description:
      'Live server health probes for MeshPilot APIs, authentication, diagnostic scanner configuration, report engine, and billing integration.',
    canonicalPath: '/status',
  });

  const pageRef = useRef<HTMLDivElement>(null);
  useGsapReveal(pageRef, []);

  const [status, setStatus] = useState<PublicPlatformHealthStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadHealth = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await fetchPublicPlatformHealth();
      setStatus(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to probe live server health.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  const formatUptime = (seconds: number) => {
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    if (hrs > 0) return `${hrs}h ${mins}m`;
    return `${mins}m ${seconds % 60}s`;
  };

  return (
    <div
      ref={pageRef}
      className="bg-[#F7F8FC] dark:bg-[#0B1020] text-[#172033] dark:text-[#F8FAFC] py-16 lg:py-24"
    >
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-2">
            <div
              data-gsap="hero-stagger"
              className="text-xs font-mono uppercase tracking-[0.14em] text-[#7C3AED] dark:text-[#38BDF8]"
            >
              Platform Telemetry
            </div>
            <h1
              data-gsap="hero-stagger"
              className="text-3xl sm:text-4xl font-bold tracking-tight"
            >
              MeshPilot System Status
            </h1>
            <p data-gsap="hero-stagger" className="text-sm text-[#596579] dark:text-[#A7B1C5]">
              Real-time runtime readiness reported directly by the MeshPilot backend server.
            </p>
          </div>
          <MpButton
            variant="outline"
            size="sm"
            disabled={loading}
            onClick={() => void loadHealth()}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Probes</span>
          </MpButton>
        </section>

        {error && (
          <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300 font-medium flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {status && (
          <>
            <section
              className={`rounded-2xl p-6 border flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                status.overallState === 'Operational' && !status.maintenanceMode
                  ? 'bg-[#10182B] text-white border-emerald-500/40 shadow-[0_14px_40px_rgba(16,185,129,0.12)]'
                  : 'bg-amber-500/10 dark:bg-[#151F35] text-[#172033] dark:text-[#F8FAFC] border-amber-500/40'
              }`}
            >
              <div className="flex items-start gap-3">
                {status.maintenanceMode ? (
                  <Wrench className="w-6 h-6 text-amber-500 shrink-0 mt-0.5" />
                ) : status.overallState === 'Operational' ? (
                  <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <ShieldAlert className="w-6 h-6 text-amber-500 shrink-0 mt-0.5" />
                )}
                <div className="space-y-1">
                  <div className="text-lg font-bold">{status.overallState}</div>
                  <div
                    className={`text-xs ${
                      status.overallState === 'Operational' && !status.maintenanceMode
                        ? 'text-[#A7B1C5]'
                        : 'text-[#596579] dark:text-[#A7B1C5]'
                    }`}
                  >
                    {status.maintenanceMode
                      ? status.maintenanceMessage
                      : 'All checked runtime endpoints respond from live backend probe metrics.'}
                  </div>
                </div>
              </div>
              <div
                className={`text-xs font-mono space-y-1 sm:text-right shrink-0 tabular-nums ${
                  status.overallState === 'Operational' && !status.maintenanceMode
                    ? 'text-[#A7B1C5]'
                    : 'text-[#596579] dark:text-[#A7B1C5]'
                }`}
              >
                <div className="inline-flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Process Uptime: {formatUptime(status.uptimeSeconds)}</span>
                </div>
                <div>Checked: {new Date(status.checkedAt).toLocaleTimeString()}</div>
              </div>
            </section>

            <section className="rounded-2xl bg-white dark:bg-[#151F35] border border-[#E4E8F0] dark:border-[#293650] divide-y divide-[#E4E8F0] dark:divide-[#293650] overflow-hidden">
              {status.components.map((comp) => {
                const tone =
                  comp.state === 'Operational'
                    ? 'operational'
                    : comp.state === 'Degraded'
                    ? 'warning'
                    : 'critical';
                return (
                  <div
                    key={comp.id}
                    className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="space-y-1">
                      <div className="text-sm font-semibold">{comp.name}</div>
                      <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">{comp.detail}</div>
                    </div>
                    <SemanticBadge tone={tone} label={comp.state} className="font-mono" />
                  </div>
                );
              })}
            </section>

            <section className="p-5 rounded-xl bg-white dark:bg-[#151F35] border border-[#E4E8F0] dark:border-[#293650] text-xs text-[#596579] dark:text-[#A7B1C5] leading-relaxed flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="font-semibold text-[#172033] dark:text-[#F8FAFC] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#7C3AED] dark:text-[#38BDF8]" />
                  <span>Live Probe Transparency</span>
                </div>
                <p>
                  This status page reports current process uptime and live subsystem readiness
                  probes without fabricated historical SLA percentages.
                </p>
              </div>
              <MpButton variant="outline" size="xs" onClick={() => onNavigate('/changelog')}>
                View Changelog
              </MpButton>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
