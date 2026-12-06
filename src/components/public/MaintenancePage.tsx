import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import {
  Activity,
  AlertCircle,
  ArrowRight,
  Clock,
  FileBarChart2,
  Globe,
  HelpCircle,
  LayoutDashboard,
  RefreshCw,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { probePublicSystemStatus } from '../../lib/adminApiClient.ts';
import { prefersReducedMotion } from '../../lib/gsapAnimations.ts';
import { usePageSeo } from '../../lib/usePageSeo.ts';
import type {
  MaintenanceServiceKey,
  MaintenanceServiceState,
  PublicSystemStatus,
} from '../../shared/types.ts';
import { MpButton } from '../ui/MonochromePrimitives.tsx';
import type { PublicRoute } from './publicTypes.ts';

interface MaintenancePageProps {
  status: PublicSystemStatus;
  onStatusUpdated: (nextStatus: PublicSystemStatus) => void;
  onMaintenanceEnded: (nextStatus: PublicSystemStatus) => void;
  onNavigate: (route: PublicRoute) => void;
}

const SERVICE_CARDS: Array<{
  key: MaintenanceServiceKey;
  label: string;
  description: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    key: 'platform',
    label: 'Website Platform',
    description: 'Public marketing, documentation, and edge delivery',
    Icon: Globe,
  },
  {
    key: 'dashboard',
    label: 'User Dashboard',
    description: 'Customer workspace, saved targets, and account views',
    Icon: LayoutDashboard,
  },
  {
    key: 'auth',
    label: 'Authentication',
    description: 'Session validation, login flows, and token exchange',
    Icon: ShieldCheck,
  },
  {
    key: 'monitoring',
    label: 'Website Monitoring',
    description: 'Scheduled probes and uptime verification pipelines',
    Icon: Activity,
  },
  {
    key: 'tools',
    label: 'DNS & Network Tools',
    description: 'Diagnostic scanners for DNS, TLS, ports, and latency',
    Icon: Terminal,
  },
  {
    key: 'reports',
    label: 'Reports & Analytics',
    description: 'PDF, CSV, and JSON report generation workers',
    Icon: FileBarChart2,
  },
];

const POLL_INTERVAL_MS = 25_000;
const CHECK_THROTTLE_MS = 3_000;

function formatTimestamp(iso?: string): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString();
  }
}

function formatClockTime(date: Date): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(date);
  } catch {
    return date.toLocaleTimeString();
  }
}

function getSafeSupportTarget(raw?: string): {
  type: 'internal' | 'external';
  href: string;
} {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) {
    return { type: 'internal', href: '/contact' };
  }
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return { type: 'internal', href: trimmed };
  }
  if (/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(trimmed)) {
    return { type: 'external', href: trimmed };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return { type: 'external', href: parsed.toString() };
    }
  } catch {
    // fallback below
  }
  return { type: 'internal', href: '/contact' };
}

function renderServiceStatusBadge(state: MaintenanceServiceState | null | undefined): {
  label: string;
  indicatorClass: string;
  textClass: string;
} {
  switch (state) {
    case 'operational':
      return {
        label: 'Operational',
        indicatorClass: 'bg-black border border-black',
        textClass: 'text-black font-medium',
      };
    case 'degraded':
      return {
        label: 'Degraded Performance',
        indicatorClass: 'bg-[#666666] border border-black',
        textClass: 'text-[#111111] font-medium',
      };
    case 'maintenance':
      return {
        label: 'Under Maintenance',
        indicatorClass: 'bg-black/20 border-2 border-black',
        textClass: 'text-black font-medium',
      };
    case 'outage':
      return {
        label: 'Offline / Paused',
        indicatorClass: 'bg-white border-2 border-[#666666]',
        textClass: 'text-[#666666] font-medium',
      };
    default:
      return {
        label: 'Status unavailable',
        indicatorClass: 'bg-transparent border border-dashed border-[#888888]',
        textClass: 'text-[#888888]',
      };
  }
}

export function MaintenancePage({
  status,
  onStatusUpdated,
  onMaintenanceEnded,
  onNavigate,
}: MaintenancePageProps) {
  usePageSeo({
    title: `Scheduled Maintenance – ${status.platformName || 'MeshPilot'}`,
    description:
      'MeshPilot is currently undergoing scheduled maintenance. Service status and updates are displayed here.',
  });

  const rootRef = useRef<HTMLDivElement>(null);
  const outerRingRef = useRef<SVGGElement>(null);
  const innerRingRef = useRef<SVGGElement>(null);
  const pulseCoreRef = useRef<HTMLDivElement>(null);
  const activityBarRef = useRef<HTMLDivElement>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);

  const [checking, setChecking] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: 'neutral' | 'error';
    message: string;
  } | null>(null);
  const lastManualCheckRef = useRef<number>(0);
  const inFlightRef = useRef<boolean>(false);
  const lastPollRef = useRef<number>(Date.now());

  const heading =
    status.maintenanceHeading?.trim() || "WE'LL BE BACK SHORTLY.";
  const description =
    status.maintenanceMessage?.trim() ||
    "MeshPilot is currently undergoing scheduled maintenance. We're improving our infrastructure and services to deliver a faster, more reliable experience.";
  const formattedStart = useMemo(
    () => formatTimestamp(status.maintenanceStartAt),
    [status.maintenanceStartAt]
  );
  const formattedEnd = useMemo(
    () => formatTimestamp(status.maintenanceEndAt),
    [status.maintenanceEndAt]
  );
  const formattedUpdated = useMemo(
    () => formatTimestamp(status.maintenanceUpdatedAt),
    [status.maintenanceUpdatedAt]
  );
  const hasProgressPercent =
    typeof status.maintenanceProgressPercent === 'number' &&
    Number.isFinite(status.maintenanceProgressPercent);
  const clampedProgress = hasProgressPercent
    ? Math.max(0, Math.min(100, Math.round(status.maintenanceProgressPercent as number)))
    : null;
  const supportTarget = useMemo(
    () => getSafeSupportTarget(status.maintenanceSupportUrl),
    [status.maintenanceSupportUrl]
  );
  const retryLater = status.maintenanceRetryLater !== false;

  // GSAP Entrance + Subtle Monochrome Infrastructure Motion
  useEffect(() => {
    const root = rootRef.current;
    if (!root || prefersReducedMotion()) return;

    const ctx = gsap.context(() => {
      const heroItems = root.querySelectorAll<HTMLElement>('[data-maint-hero]');
      if (heroItems.length > 0) {
        gsap.fromTo(
          heroItems,
          { opacity: 0, y: 16 },
          {
            opacity: 1,
            y: 0,
            duration: 0.55,
            stagger: 0.07,
            ease: 'power3.out',
            clearProps: 'transform,opacity',
          }
        );
      }

      const cards = root.querySelectorAll<HTMLElement>('[data-maint-card]');
      if (cards.length > 0) {
        gsap.fromTo(
          cards,
          { opacity: 0, y: 18 },
          {
            opacity: 1,
            y: 0,
            duration: 0.5,
            delay: 0.14,
            stagger: 0.06,
            ease: 'power3.out',
            clearProps: 'transform,opacity',
          }
        );
      }

      const serviceItems = root.querySelectorAll<HTMLElement>('[data-maint-service]');
      if (serviceItems.length > 0) {
        gsap.fromTo(
          serviceItems,
          { opacity: 0, y: 10 },
          {
            opacity: 1,
            y: 0,
            duration: 0.4,
            delay: 0.24,
            stagger: 0.04,
            ease: 'power2.out',
            clearProps: 'transform,opacity',
          }
        );
      }

      if (outerRingRef.current) {
        gsap.to(outerRingRef.current, {
          rotation: 360,
          transformOrigin: '50% 50%',
          duration: 36,
          repeat: -1,
          ease: 'none',
        });
      }

      if (innerRingRef.current) {
        gsap.to(innerRingRef.current, {
          rotation: -360,
          transformOrigin: '50% 50%',
          duration: 24,
          repeat: -1,
          ease: 'none',
        });
      }

      if (pulseCoreRef.current) {
        gsap.to(pulseCoreRef.current, {
          scale: 1.12,
          opacity: 0.72,
          duration: 1.8,
          repeat: -1,
          yoyo: true,
          ease: 'sine.inOut',
        });
      }

      if (activityBarRef.current) {
        gsap.fromTo(
          activityBarRef.current,
          { xPercent: -100 },
          {
            xPercent: 260,
            duration: 2.1,
            repeat: -1,
            ease: 'power1.inOut',
          }
        );
      }
    }, root);

    return () => {
      ctx.revert();
    };
  }, []);

  // Animate progress fill width whenever backend progress updates
  useEffect(() => {
    const bar = progressBarRef.current;
    if (!bar || clampedProgress === null) return;
    if (prefersReducedMotion()) {
      bar.style.width = `${clampedProgress}%`;
      return;
    }
    const tween = gsap.to(bar, {
      width: `${clampedProgress}%`,
      duration: 0.55,
      ease: 'power2.out',
    });
    return () => {
      tween.kill();
    };
  }, [clampedProgress]);

  const performStatusCheck = useCallback(
    async (manual: boolean) => {
      if (inFlightRef.current) return;

      if (manual) {
        const elapsed = Date.now() - lastManualCheckRef.current;
        if (elapsed < CHECK_THROTTLE_MS) {
          const waitSec = Math.max(1, Math.ceil((CHECK_THROTTLE_MS - elapsed) / 1000));
          setFeedback({
            tone: 'neutral',
            message: `Status checked just now. Please wait ${waitSec}s before checking again.`,
          });
          return;
        }
        lastManualCheckRef.current = Date.now();
        setChecking(true);
      }

      inFlightRef.current = true;
      lastPollRef.current = Date.now();

      try {
        const res = await probePublicSystemStatus();
        if (!res.ok) {
          if (manual) {
            setFeedback({
              tone: 'error',
              message:
                'Unable to reach the status endpoint right now. Please try again in a moment.',
            });
          }
          return;
        }

        onStatusUpdated(res.status);
        if (!res.status.maintenanceMode) {
          setFeedback({
            tone: 'neutral',
            message: 'Maintenance complete. Restoring MeshPilot...',
          });
          onMaintenanceEnded(res.status);
          return;
        }

        if (manual) {
          setFeedback({
            tone: 'neutral',
            message: `Scheduled maintenance is still active · Checked at ${formatClockTime(new Date())}.`,
          });
        }
      } catch {
        if (manual) {
          setFeedback({
            tone: 'error',
            message: 'Network check failed. Please verify your connection and try again.',
          });
        }
      } finally {
        inFlightRef.current = false;
        if (manual) {
          setChecking(false);
        }
      }
    },
    [onMaintenanceEnded, onStatusUpdated]
  );

  // Visibility-aware periodic background polling
  useEffect(() => {
    const runIfVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void performStatusCheck(false);
      }
    };

    const intervalId = window.setInterval(runIfVisible, POLL_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (
        document.visibilityState === 'visible' &&
        Date.now() - lastPollRef.current >= 10_000
      ) {
        void performStatusCheck(false);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [performStatusCheck]);

  const handleSupportClick = () => {
    if (supportTarget.type === 'internal') {
      onNavigate(supportTarget.href as PublicRoute);
    }
  };

  const hasInfoDetails = Boolean(
    status.maintenanceReason ||
      formattedStart ||
      formattedEnd ||
      status.maintenanceLatestUpdate
  );

  return (
    <div
      ref={rootRef}
      className="min-h-screen bg-[#FFFFFF] text-[#000000] flex flex-col selection:bg-black selection:text-white"
    >
      {/* 1. Minimal Top Navigation */}
      <header className="sticky top-0 z-30 bg-[#FFFFFF]/95 backdrop-blur-sm border-b border-[#E5E5E5]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-black border border-black overflow-hidden flex items-center justify-center shrink-0">
              <img
                src="/assets/aistudio/logo-128_8b9eedd3.png"
                alt={status.platformName || 'MeshPilot'}
                className="w-full h-full object-cover grayscale contrast-125"
              />
            </div>
            <span className="text-base font-bold tracking-tight text-black truncate">
              {status.platformName || 'MeshPilot'}
            </span>
          </div>

          <div className="flex items-center gap-4 sm:gap-6 shrink-0">
            <div className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.12em] text-[#666666]">
              <span className="w-2 h-2 rounded-full bg-black inline-block" aria-hidden="true" />
              <span>MAINTENANCE MODE</span>
            </div>

            {supportTarget.type === 'internal' ? (
              <button
                type="button"
                onClick={handleSupportClick}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-2 text-xs font-medium text-[#666666] hover:text-black transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black rounded-md"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Help &amp; Contact</span>
                <span className="sm:hidden">Help</span>
              </button>
            ) : (
              <a
                href={supportTarget.href}
                target={supportTarget.href.startsWith('http') ? '_blank' : undefined}
                rel={supportTarget.href.startsWith('http') ? 'noopener noreferrer' : undefined}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-2 text-xs font-medium text-[#666666] hover:text-black transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black rounded-md"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Help &amp; Contact</span>
                <span className="sm:hidden">Help</span>
              </a>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {/* 2. Hero Section */}
        <section className="border-b border-[#E5E5E5]">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-20 lg:py-24">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
              <div className="lg:col-span-8 space-y-6">
                <div
                  data-maint-hero
                  className="inline-flex items-center gap-2.5 text-xs font-mono uppercase tracking-[0.14em] text-[#666666]"
                >
                  <span className="w-2 h-2 rounded-full bg-black" aria-hidden="true" />
                  <span>Scheduled Infrastructure Maintenance</span>
                </div>

                <h1
                  data-maint-hero
                  className="text-3xl sm:text-5xl lg:text-[52px] font-bold tracking-[-0.035em] leading-[1.05] text-black"
                >
                  {heading}
                </h1>

                <p
                  data-maint-hero
                  className="text-base sm:text-lg text-[#666666] leading-relaxed max-w-2xl"
                >
                  {description}
                </p>

                {formattedEnd && (
                  <div
                    data-maint-hero
                    className="inline-flex flex-wrap items-center gap-2.5 px-4 py-2.5 rounded-lg bg-[#F8F8F8] border border-[#E5E5E5] text-xs"
                  >
                    <Clock className="w-3.5 h-3.5 text-black shrink-0" />
                    <span className="text-[#666666]">Estimated completion:</span>
                    <span className="font-mono font-semibold text-black tabular-nums">
                      {formattedEnd}
                    </span>
                  </div>
                )}

                <div data-maint-hero className="pt-1 flex flex-wrap items-center gap-4">
                  <MpButton
                    type="button"
                    variant="primary"
                    size="lg"
                    loading={checking}
                    onClick={() => void performStatusCheck(true)}
                    className="min-h-[44px]"
                  >
                    {!checking && <RefreshCw className="w-4 h-4 shrink-0" />}
                    <span>{checking ? 'Checking...' : 'Check Again'}</span>
                  </MpButton>

                  {supportTarget.type === 'internal' ? (
                    <MpButton
                      type="button"
                      variant="outline"
                      size="lg"
                      onClick={handleSupportClick}
                      className="min-h-[44px]"
                    >
                      <span>Contact Support</span>
                      <ArrowRight className="w-4 h-4 shrink-0" />
                    </MpButton>
                  ) : (
                    <a
                      href={supportTarget.href}
                      target={supportTarget.href.startsWith('http') ? '_blank' : undefined}
                      rel={supportTarget.href.startsWith('http') ? 'noopener noreferrer' : undefined}
                      className="inline-flex items-center justify-center gap-2 px-6 py-3 min-h-[44px] text-sm font-medium rounded-lg border border-[#E5E5E5] bg-white hover:bg-[#F7F7F7] hover:border-[#CCCCCC] text-black transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black"
                    >
                      <span>Contact Support</span>
                      <ArrowRight className="w-4 h-4 shrink-0" />
                    </a>
                  )}
                </div>

                {feedback && (
                  <div
                    role="status"
                    aria-live="polite"
                    className={`flex items-start gap-2.5 px-4 py-3 rounded-lg border text-xs ${
                      feedback.tone === 'error'
                        ? 'bg-[#0A0A0A] text-white border-black'
                        : 'bg-[#F8F8F8] text-[#111111] border-[#E5E5E5]'
                    }`}
                  >
                    <AlertCircle
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        feedback.tone === 'error' ? 'text-white' : 'text-black'
                      }`}
                    />
                    <span>{feedback.message}</span>
                  </div>
                )}
              </div>

              {/* Minimalist Monochrome Infrastructure Ring & Node Visual */}
              <div className="lg:col-span-4 flex justify-center lg:justify-end">
                <div
                  data-maint-hero
                  aria-hidden="true"
                  className="relative w-52 h-52 sm:w-60 sm:h-60 rounded-2xl bg-[#F8F8F8] border border-[#E5E5E5] flex items-center justify-center overflow-hidden"
                >
                  <svg
                    viewBox="0 0 200 200"
                    className="w-44 h-44 text-black"
                    fill="none"
                  >
                    <circle
                      cx="100"
                      cy="100"
                      r="78"
                      stroke="#E5E5E5"
                      strokeWidth="1.25"
                    />
                    <g ref={outerRingRef}>
                      <circle
                        cx="100"
                        cy="100"
                        r="78"
                        stroke="#000000"
                        strokeWidth="1.5"
                        strokeDasharray="18 14 4 14"
                        strokeLinecap="round"
                      />
                      <circle cx="100" cy="22" r="3" fill="#000000" />
                      <circle cx="178" cy="100" r="2.5" fill="#666666" />
                    </g>

                    <g ref={innerRingRef}>
                      <circle
                        cx="100"
                        cy="100"
                        r="50"
                        stroke="#888888"
                        strokeWidth="1.25"
                        strokeDasharray="8 10"
                      />
                      <rect
                        x="97"
                        y="47"
                        width="6"
                        height="6"
                        rx="1.5"
                        fill="#000000"
                      />
                      <rect
                        x="97"
                        y="147"
                        width="6"
                        height="6"
                        rx="1.5"
                        fill="#000000"
                      />
                    </g>

                    <circle
                      cx="100"
                      cy="100"
                      r="24"
                      fill="#FFFFFF"
                      stroke="#E5E5E5"
                      strokeWidth="1.25"
                    />
                  </svg>

                  <div
                    ref={pulseCoreRef}
                    className="absolute w-7 h-7 rounded-lg bg-[#0A0A0A] border border-black flex items-center justify-center shadow-sm"
                  >
                    <span className="w-2 h-2 rounded-full bg-white" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3. Maintenance Progress Section */}
        <section className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-12">
          <div
            data-maint-card
            className="rounded-2xl bg-[#F8F8F8] border border-[#E5E5E5] p-6 sm:p-8 space-y-5"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="text-[11px] font-mono uppercase tracking-[0.14em] text-[#888888]">
                  Maintenance Progress
                </div>
                <h2 className="text-lg font-semibold tracking-tight text-black">
                  Platform Upgrade in Progress
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono text-[#666666] tabular-nums">
                {formattedEnd && <span>ETA: {formattedEnd}</span>}
                {formattedUpdated && (
                  <>
                    {formattedEnd && <span aria-hidden="true">·</span>}
                    <span>Updated: {formattedUpdated}</span>
                  </>
                )}
                {clampedProgress !== null && (
                  <>
                    {(formattedEnd || formattedUpdated) && <span aria-hidden="true">·</span>}
                    <span className="text-black font-semibold">{clampedProgress}%</span>
                  </>
                )}
              </div>
            </div>

            <p className="text-sm text-[#666666] leading-relaxed">
              {status.maintenanceLatestUpdate?.trim() || description}
            </p>

            {/* Real progress bar if numeric %, neutral monochrome activity indicator otherwise */}
            <div className="space-y-2">
              <div
                className="relative h-2 w-full rounded-full bg-[#E5E5E5] overflow-hidden"
                role="progressbar"
                aria-valuemin={clampedProgress !== null ? 0 : undefined}
                aria-valuemax={clampedProgress !== null ? 100 : undefined}
                aria-valuenow={clampedProgress !== null ? clampedProgress : undefined}
                aria-label="Maintenance progress"
              >
                {clampedProgress !== null ? (
                  <div
                    ref={progressBarRef}
                    style={{ width: `${clampedProgress}%` }}
                    className="h-full rounded-full bg-black transition-[width] duration-300"
                  />
                ) : (
                  <div
                    ref={activityBarRef}
                    className="h-full w-1/3 rounded-full bg-[#0A0A0A]"
                  />
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#888888]">
                <span>
                  {clampedProgress !== null
                    ? 'Reported maintenance completion'
                    : 'Live maintenance activity in progress'}
                </span>
                <span>Auto-checking every 25s while this tab is open</span>
              </div>
            </div>
          </div>
        </section>

        {/* 4. Service Status Overview ("WHAT'S HAPPENING?") */}
        <section className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-12">
          <div data-maint-card className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
              <div className="space-y-1">
                <div className="text-[11px] font-mono uppercase tracking-[0.14em] text-[#888888]">
                  Component Visibility
                </div>
                <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-black">
                  WHAT&apos;S HAPPENING?
                </h2>
              </div>
              <p className="text-xs text-[#666666]">
                Component statuses reflect live administrator configuration.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {SERVICE_CARDS.map(({ key, label, description: svcDesc, Icon }) => {
                const rawState = status.maintenanceServiceStatuses?.[key];
                const badge = renderServiceStatusBadge(rawState);
                return (
                  <div
                    key={key}
                    data-maint-service
                    className="rounded-xl bg-white border border-[#E5E5E5] p-5 flex flex-col justify-between gap-4 transition-colors duration-150 hover:border-[#CCCCCC]"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <h3 className="text-sm font-semibold text-black truncate">
                          {label}
                        </h3>
                        <p className="text-xs text-[#666666] leading-relaxed">
                          {svcDesc}
                        </p>
                      </div>
                      <div className="w-8 h-8 rounded-lg bg-[#F8F8F8] border border-[#E5E5E5] flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4 text-black" />
                      </div>
                    </div>

                    <div className="pt-3 border-t border-[#E5E5E5] flex items-center gap-2 text-xs">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${badge.indicatorClass}`}
                        aria-hidden="true"
                      />
                      <span className={badge.textClass}>{badge.label}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* 5. Maintenance Information Card */}
        <section className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
          <div
            data-maint-card
            className="rounded-2xl bg-[#0A0A0A] text-white border border-[#1E1E1E] p-6 sm:p-8 space-y-6"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-white/15">
              <div>
                <div className="text-[11px] font-mono uppercase tracking-[0.14em] text-[#888888]">
                  Maintenance Advisory
                </div>
                <h2 className="text-lg font-semibold tracking-tight text-white mt-0.5">
                  Maintenance Information
                </h2>
              </div>
              {formattedUpdated && (
                <div className="text-xs font-mono text-[#888888] tabular-nums">
                  Last updated {formattedUpdated}
                </div>
              )}
            </div>

            <dl className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-5 text-sm">
              {status.maintenanceReason && (
                <div className="md:col-span-2 space-y-1">
                  <dt className="text-[11px] font-mono uppercase tracking-wider text-[#888888]">
                    Reason for Maintenance
                  </dt>
                  <dd className="text-white leading-relaxed">
                    {status.maintenanceReason}
                  </dd>
                </div>
              )}

              {formattedStart && (
                <div className="space-y-1">
                  <dt className="text-[11px] font-mono uppercase tracking-wider text-[#888888]">
                    Maintenance Start Time
                  </dt>
                  <dd className="font-mono text-white tabular-nums">{formattedStart}</dd>
                </div>
              )}

              {formattedEnd && (
                <div className="space-y-1">
                  <dt className="text-[11px] font-mono uppercase tracking-wider text-[#888888]">
                    Expected Completion Time
                  </dt>
                  <dd className="font-mono text-white tabular-nums">{formattedEnd}</dd>
                </div>
              )}

              {status.maintenanceLatestUpdate && (
                <div className="md:col-span-2 space-y-1">
                  <dt className="text-[11px] font-mono uppercase tracking-wider text-[#888888]">
                    Latest Administrator Update
                  </dt>
                  <dd className="text-[#E5E5E5] leading-relaxed">
                    {status.maintenanceLatestUpdate}
                  </dd>
                </div>
              )}

              <div className="md:col-span-2 space-y-1">
                <dt className="text-[11px] font-mono uppercase tracking-wider text-[#888888]">
                  Retry Guidance
                </dt>
                <dd className="text-[#CCCCCC] leading-relaxed">
                  {retryLater
                    ? 'Please retry later or leave this window open. MeshPilot will automatically redirect you once maintenance concludes.'
                    : hasInfoDetails
                    ? 'Our engineering team is actively working through this maintenance window. Reach out to support if you need assistance.'
                    : 'Scheduled maintenance is underway. Reach out to support if you require immediate assistance.'}
                </dd>
              </div>
            </dl>
          </div>
        </section>
      </main>

      {/* 6. Minimal Footer */}
      <footer className="bg-white border-t border-[#E5E5E5]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2.5">
              <div className="w-6 h-6 rounded-md bg-black border border-black overflow-hidden flex items-center justify-center shrink-0">
                <img
                  src="/assets/aistudio/logo-128_8b9eedd3.png"
                  alt={status.platformName || 'MeshPilot'}
                  className="w-full h-full object-cover grayscale contrast-125"
                />
              </div>
              <span className="text-sm font-bold tracking-tight text-black">
                {status.platformName || 'MeshPilot'}
              </span>
            </div>
            <p className="text-xs text-[#666666]">
              Complete Visibility. Smarter Website Security.
            </p>
            <p className="text-xs text-[#888888]">
              © {new Date().getFullYear()} {status.platformName || 'MeshPilot'}. All rights reserved.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
            {supportTarget.type === 'internal' ? (
              <button
                type="button"
                onClick={handleSupportClick}
                className="text-[#666666] hover:text-black transition-colors cursor-pointer"
              >
                Contact Support
              </button>
            ) : (
              <a
                href={supportTarget.href}
                target={supportTarget.href.startsWith('http') ? '_blank' : undefined}
                rel={supportTarget.href.startsWith('http') ? 'noopener noreferrer' : undefined}
                className="text-[#666666] hover:text-black transition-colors"
              >
                Contact Support
              </a>
            )}
            <button
              type="button"
              onClick={() => onNavigate('/privacy')}
              className="text-[#666666] hover:text-black transition-colors cursor-pointer"
            >
              Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/terms')}
              className="text-[#666666] hover:text-black transition-colors cursor-pointer"
            >
              Terms of Service
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/admin/login')}
              className="text-[#888888] hover:text-black transition-colors cursor-pointer"
            >
              Admin Portal
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
