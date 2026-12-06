import React, { useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Clock,
  FileCode,
  FileSpreadsheet,
  FileText,
  Globe,
  Layers,
  Link2Off,
  Lock,
  Radar,
  Route,
  ShieldCheck,
  Signal,
  Zap,
} from 'lucide-react';
import { useGsapReveal } from '../../lib/gsapAnimations.ts';
import { usePageSeo } from '../../lib/usePageSeo.ts';
import type { ActiveUserIdentity, ScanToolId } from '../../shared/types.ts';
import { DashboardPreviewGraphic } from './DashboardPreviewGraphic.tsx';
import { DOCUMENTATION_FAQS } from './DocumentationPage.tsx';
import { PUBLIC_TOOL_CATALOG, type PublicRoute } from './publicTypes.ts';

interface HomePageProps {
  user: ActiveUserIdentity | null;
  onNavigate: (route: PublicRoute) => void;
}

const TOOL_ICONS: Record<ScanToolId, React.ComponentType<{ className?: string }>> = {
  dns: Globe,
  status: Activity,
  redirect: Route,
  brokenlink: Link2Off,
  openport: Radar,
  tls: Lock,
  ping: Signal,
  loadtime: Clock,
};

const WHY_MESHPILOT = [
  {
    index: '01',
    title: 'Centralized Website Monitoring',
    description:
      'Consolidate DNS records, availability checks, TLS posture, and load benchmarks into a single authenticated command console.',
    icon: Layers,
  },
  {
    index: '02',
    title: 'Faster Issue Detection',
    description:
      'Surface broken links, redirect chains, expiring certificates, and unresponsive HTTP endpoints before visitors encounter errors.',
    icon: Zap,
  },
  {
    index: '03',
    title: 'Network Visibility',
    description:
      'Inspect round-trip latency, packet loss, and authorized TCP port exposure across public domains and edge servers.',
    icon: Signal,
  },
  {
    index: '04',
    title: 'Website Security Insights',
    description:
      'Verify TLS certificate chains, review supported protocol versions, and run structured posture analysis on captured scan data.',
    icon: ShieldCheck,
  },
  {
    index: '05',
    title: 'Performance Monitoring',
    description:
      'Isolate DNS lookup, TCP connect, TLS negotiation, server TTFB, and payload transfer timings in one waterfall view.',
    icon: Clock,
  },
  {
    index: '06',
    title: 'Detailed Scan Reports',
    description:
      'Persist structured scan diagnostics, raw upstream payloads, and export PDF, CSV, or JSON reports per target.',
    icon: FileText,
  },
];

const HOW_IT_WORKS = [
  {
    step: '01',
    title: 'Add your website or domain',
    description:
      'Sign in to your private MeshPilot workspace and enter a target domain, URL, or registered authorized host.',
  },
  {
    step: '02',
    title: 'Run security and performance checks',
    description:
      'Execute any of the eight real-time diagnostic tools through our authenticated backend and SSRF-hardened API proxy.',
  },
  {
    step: '03',
    title: 'Analyze results and export reports',
    description:
      'Inspect normalized records, latency breakdowns, security findings, and persistent scan history from one dashboard.',
  },
];

const SECURITY_CONTROLS = [
  {
    title: 'Dual-Pass SSRF Target Pinning',
    detail:
      'Validates hostnames both before and after DNS resolution so private RFC 1918, loopback, and cloud metadata IPs are never probed.',
  },
  {
    title: 'Email Auth & DNS Hygiene',
    detail:
      'Audits SPF, _dmarc, optional DKIM selectors, and multi-resolver convergence across Cloudflare, Google, and Quad9.',
  },
  {
    title: 'TLS Chain & SAN Verification',
    detail:
      'Checks Subject Alternative Name hostname alignment, certificate expiration windows, intermediate chains, and AEAD cipher selection.',
  },
  {
    title: 'Authorized TCP Exposure Gates',
    detail:
      'Enforces explicit ownership attestation and optional registered target verification before probing public TCP ports.',
  },
];

const HOME_PRICING_TIERS = [
  {
    name: 'Free',
    price: 'INR 0',
    cadence: 'forever',
    summary: 'Core diagnostics to inspect public DNS, availability, redirects, and TLS.',
    highlights: ['Core DNS & Status tools', 'Private workspace history', 'SSRF-safe scanning'],
    featured: false,
  },
  {
    name: 'Starter',
    price: 'INR 499',
    cadence: '/ month',
    summary: 'Expanded monthly scan volume, all 8 tools, and formatted exports.',
    highlights: ['All 8 diagnostic scanners', 'PDF, CSV & JSON exports', 'Saved target registry'],
    featured: false,
  },
  {
    name: 'Pro',
    price: 'INR 1,499',
    cadence: '/ month',
    summary: 'Higher operational quotas, scheduled monitoring websites, and priority support.',
    highlights: ['High monthly scan limits', 'Monitoring websites & alerts', 'Full report archive'],
    featured: true,
  },
  {
    name: 'Enterprise',
    price: 'Custom / Pro+',
    cadence: 'tailored',
    summary: 'Workspace flexibility and dedicated administrative entitlement controls.',
    highlights: ['Admin-managed entitlements', 'Extended audit retention', 'Direct engineering support'],
    featured: false,
  },
];

export function HomePage({ user, onNavigate }: HomePageProps) {
  usePageSeo({
    title: 'MeshPilot – Complete Visibility. Smarter Website Security.',
    description:
      'Monitor, analyze and understand your website infrastructure with powerful diagnostics and intelligent insights.',
  });

  const pageRef = useRef<HTMLDivElement>(null);
  useGsapReveal(pageRef, []);

  const [selectedToolId, setSelectedToolId] = useState<ScanToolId>('dns');
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);

  const selectedTool =
    PUBLIC_TOOL_CATALOG.find((item) => item.id === selectedToolId) ?? PUBLIC_TOOL_CATALOG[0];
  const SelectedIcon = TOOL_ICONS[selectedTool.id];

  const handlePrimaryStart = () => {
    onNavigate(user ? '/dashboard' : '/register');
  };

  return (
    <div
      ref={pageRef}
      className="bg-[#F7F8FC] dark:bg-[#0B1020] text-[#172033] dark:text-[#F8FAFC]"
    >
      {/* 1. Hero Section */}
      <section className="relative overflow-hidden border-b border-[#E4E8F0] dark:border-[#293650]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 mp-grid-bg opacity-80"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-32 left-1/2 -translate-x-1/2 w-[820px] h-[420px] rounded-full blur-3xl opacity-70 dark:opacity-100"
          style={{
            background:
              'radial-gradient(ellipse at center, var(--mp-glow) 0%, var(--mp-cyan-glow) 45%, transparent 72%)',
          }}
        />
        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-16 pb-20 lg:pt-24 lg:pb-28 space-y-14">
          <div className="max-w-3xl mx-auto text-center space-y-6">
            <div
              data-gsap="hero-stagger"
              className="text-xs font-mono uppercase tracking-[0.14em] text-[#7C3AED] dark:text-[#38BDF8]"
            >
              Website Infrastructure &amp; Security Diagnostics
            </div>
            <h1
              data-gsap="hero-stagger"
              className="text-4xl sm:text-5xl lg:text-[60px] font-extrabold tracking-[-0.03em] text-[#172033] dark:text-[#F8FAFC] leading-[1.06]"
            >
              Complete Visibility.
              <br />
              Smarter Website Security.
            </h1>
            <p
              data-gsap="hero-stagger"
              className="text-base sm:text-lg text-[#596579] dark:text-[#A7B1C5] leading-relaxed max-w-2xl mx-auto"
            >
              Monitor, analyze and understand your website infrastructure with powerful diagnostics
              and intelligent insights.
            </p>
            <div
              data-gsap="hero-stagger"
              className="flex flex-col sm:flex-row items-center justify-center gap-3.5 pt-2"
            >
              <button
                type="button"
                onClick={handlePrimaryStart}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold rounded-lg bg-[#7C3AED] hover:bg-[#6D28D9] dark:bg-[#8B5CF6] dark:hover:bg-[#7C3AED] text-white transition-all duration-150 active:scale-[0.99] whitespace-nowrap cursor-pointer shadow-[0_6px_22px_rgba(124,58,237,0.3)]"
              >
                <span>{user ? 'Open Dashboard' : 'Get Started'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/features')}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold rounded-lg bg-white dark:bg-[#151F35] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] text-[#172033] dark:text-[#F8FAFC] border border-[#E4E8F0] dark:border-[#293650] transition-all duration-150 whitespace-nowrap cursor-pointer"
              >
                <span>Explore Platform</span>
              </button>
            </div>
          </div>

          <div data-gsap="hero-visual" className="max-w-5xl mx-auto">
            <div data-gsap="parallax-y">
              <DashboardPreviewGraphic compact />
            </div>
          </div>
        </div>
      </section>

      {/* 2. Core Platform Capabilities */}
      <section className="py-20 lg:py-28 border-b border-[#E4E8F0] dark:border-[#293650] bg-white dark:bg-[#10182B]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
          <div data-gsap="fade-up" className="max-w-2xl space-y-3">
            <div className="text-xs font-mono uppercase tracking-[0.12em] text-[#7C3AED] dark:text-[#8B5CF6]">
              Platform Architecture
            </div>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#172033] dark:text-[#F8FAFC]">
              Built for operational clarity across DNS, network, and web layers
            </h2>
            <p className="text-sm sm:text-base text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
              Replace fragmented command-line utilities and ad-hoc checks with unified diagnostic
              workflows backed by persistent scan history.
            </p>
          </div>

          <div
            data-gsap="stagger-group"
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5"
          >
            {WHY_MESHPILOT.map((item, idx) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  data-gsap="stagger-item"
                  className="p-6 rounded-xl bg-[#F7F8FC] dark:bg-[#151F35] border border-[#E4E8F0] dark:border-[#293650] hover:border-[#7C3AED]/40 dark:hover:border-[#8B5CF6]/45 hover:shadow-[0_10px_28px_rgba(124,58,237,0.08)] dark:hover:shadow-[0_14px_34px_rgba(0,0,0,0.4)] transition-all duration-150 space-y-3.5"
                >
                  <div className="flex items-center justify-between">
                    <div className="w-9 h-9 rounded-lg bg-white dark:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650] flex items-center justify-center">
                      <Icon
                        className={`w-4 h-4 ${
                          idx % 2 === 0
                            ? 'text-[#7C3AED] dark:text-[#8B5CF6]'
                            : 'text-[#0284C7] dark:text-[#38BDF8]'
                        }`}
                      />
                    </div>
                    <span className="font-mono text-xs text-[#8791A3] dark:text-[#75819A] tabular-nums">
                      {item.index}
                    </span>
                  </div>
                  <h3 className="text-base font-bold text-[#172033] dark:text-[#F8FAFC]">
                    {item.title}
                  </h3>
                  <p className="text-sm text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
                    {item.description}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. Interactive 8 Diagnostic Tools Showcase */}
      <section className="py-20 lg:py-28 border-b border-[#E4E8F0] dark:border-[#293650] bg-[#F7F8FC] dark:bg-[#0B1020]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
          <div data-gsap="fade-up" className="max-w-2xl space-y-3">
            <div className="text-xs font-mono uppercase tracking-[0.12em] text-[#0284C7] dark:text-[#38BDF8]">
              Diagnostic Suite · 8 Integrated Scanners
            </div>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#172033] dark:text-[#F8FAFC]">
              Interactive Tool Explorer
            </h2>
            <p className="text-sm sm:text-base text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
              Select any diagnostic module below to inspect what it checks and preview sample output
              telemetry. Live scans run inside your authenticated workspace with SSRF protection.
            </p>
          </div>

          <div data-gsap="fade-up" className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
              {PUBLIC_TOOL_CATALOG.map((tool) => {
                const Icon = TOOL_ICONS[tool.id];
                const active = tool.id === selectedTool.id;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => setSelectedToolId(tool.id)}
                    className={`w-full text-left px-4 py-3 rounded-xl border transition-all duration-150 flex items-center justify-between gap-3 cursor-pointer ${
                      active
                        ? 'bg-[#7C3AED] dark:bg-[#8B5CF6] border-[#7C3AED] dark:border-[#8B5CF6] text-white shadow-[0_8px_24px_rgba(124,58,237,0.28)]'
                        : 'bg-white dark:bg-[#151F35] border-[#E4E8F0] dark:border-[#293650] text-[#172033] dark:text-[#F8FAFC] hover:border-[#7C3AED]/45 dark:hover:border-[#8B5CF6]/45'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                          active
                            ? 'bg-white/15 text-white'
                            : 'bg-[#F0F2FA] dark:bg-[#1B2740] border border-[#E4E8F0] dark:border-[#293650] text-[#7C3AED] dark:text-[#8B5CF6]'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold truncate">{tool.name}</div>
                        <div
                          className={`text-xs truncate ${
                            active ? 'text-violet-100' : 'text-[#596579] dark:text-[#A7B1C5]'
                          }`}
                        >
                          {tool.tagline}
                        </div>
                      </div>
                    </div>
                    <ArrowRight
                      className={`w-4 h-4 shrink-0 transition-transform ${
                        active ? 'text-white translate-x-0.5' : 'text-[#8791A3] dark:text-[#75819A]'
                      }`}
                    />
                  </button>
                );
              })}
            </div>

            <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#151F35] border border-[#E4E8F0] dark:border-[#293650] p-6 sm:p-8 space-y-6 shadow-[0_12px_36px_rgba(11,16,32,0.06)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.4)]">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E4E8F0] dark:border-[#293650] pb-5">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#7C3AED] dark:bg-[#8B5CF6] text-white flex items-center justify-center shrink-0">
                    <SelectedIcon className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-[#172033] dark:text-[#F8FAFC]">
                      {selectedTool.name}
                    </h3>
                    <p className="text-xs text-[#596579] dark:text-[#A7B1C5]">
                      {selectedTool.tagline}
                    </p>
                  </div>
                </div>
                <span className="text-[11px] font-mono text-[#7C3AED] dark:text-[#38BDF8]">
                  Illustrative Preview · Sample Data
                </span>
              </div>

              <p className="text-sm text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
                {selectedTool.description}
              </p>

              <div className="rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] overflow-hidden">
                <div className="px-4 py-2.5 border-b border-[#E4E8F0] dark:border-[#293650] flex items-center justify-between text-xs bg-[#F0F2FA] dark:bg-[#1B2740]">
                  <span className="text-[#596579] dark:text-[#A7B1C5]">
                    Example Input:{' '}
                    <span className="font-mono text-[#172033] dark:text-[#F8FAFC] font-medium">
                      {selectedTool.inputExample}
                    </span>
                  </span>
                  <span className="font-mono text-[#7C3AED] dark:text-[#38BDF8]">
                    Normalized Output
                  </span>
                </div>
                <div className="divide-y divide-[#E4E8F0] dark:divide-[#293650]">
                  {selectedTool.sampleRows.map((row) => (
                    <div
                      key={row.label}
                      className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs"
                    >
                      <span className="font-mono text-[#596579] dark:text-[#A7B1C5]">
                        {row.label}
                      </span>
                      <span
                        className={`font-mono font-medium ${
                          row.tone === 'ok'
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : row.tone === 'warn'
                            ? 'text-amber-700 dark:text-amber-300'
                            : 'text-[#172033] dark:text-[#F8FAFC]'
                        }`}
                      >
                        {row.value}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-[#172033] dark:text-[#F8FAFC]">
                  Key Capabilities
                </div>
                <ul className="space-y-2">
                  {selectedTool.capabilities.map((cap) => (
                    <li
                      key={cap}
                      className="flex items-start gap-2 text-xs text-[#596579] dark:text-[#A7B1C5]"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      <span>{cap}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={handlePrimaryStart}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg bg-[#7C3AED] hover:bg-[#6D28D9] dark:bg-[#8B5CF6] dark:hover:bg-[#7C3AED] text-white transition-colors cursor-pointer"
                >
                  <span>{user ? 'Run Live Scan in Console' : 'Sign In to Run Live Scans'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/features')}
                  className="text-xs font-semibold text-[#7C3AED] dark:text-[#38BDF8] hover:underline transition-colors cursor-pointer"
                >
                  View Full Tool Specifications
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 4. Monitoring & Analysis Workflow */}
      <section className="py-20 lg:py-28 border-b border-[#E4E8F0] dark:border-[#293650] bg-white dark:bg-[#10182B]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
          <div data-gsap="fade-up" className="max-w-2xl space-y-3">
            <div className="text-xs font-mono uppercase tracking-[0.12em] text-[#7C3AED] dark:text-[#8B5CF6]">
              Workflow
            </div>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#172033] dark:text-[#F8FAFC]">
              From domain entry to actionable telemetry in three steps
            </h2>
          </div>

          <div data-gsap="stagger-group" className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {HOW_IT_WORKS.map((item) => (
              <div
                key={item.step}
                data-gsap="stagger-item"
                className="p-6 sm:p-7 rounded-xl bg-[#F7F8FC] dark:bg-[#151F35] border border-[#E4E8F0] dark:border-[#293650] space-y-4"
              >
                <div className="font-mono text-2xl font-bold text-[#7C3AED] dark:text-[#38BDF8] tabular-nums">
                  {item.step}
                </div>
                <h3 className="text-base font-bold text-[#172033] dark:text-[#F8FAFC]">
                  {item.title}
                </h3>
                <p className="text-sm text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
                  {item.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 5. Security & Infrastructure Checks + Reports Preview */}
      <section className="py-20 lg:py-28 border-b border-[#E4E8F0] dark:border-[#293650] bg-[#F7F8FC] dark:bg-[#0B1020]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div
            data-gsap="fade-up"
            className="lg:col-span-7 p-6 sm:p-8 rounded-2xl bg-white dark:bg-[#151F35] border border-[#E4E8F0] dark:border-[#293650] space-y-6"
          >
            <div className="space-y-2">
              <div className="text-xs font-mono uppercase tracking-[0.12em] text-[#7C3AED] dark:text-[#8B5CF6]">
                Security &amp; Infrastructure Guardrails
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#172033] dark:text-[#F8FAFC]">
                Built for safe, server-verified diagnostics
              </h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {SECURITY_CONTROLS.map((ctrl) => (
                <div
                  key={ctrl.title}
                  className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-1.5"
                >
                  <div className="text-xs font-semibold text-[#172033] dark:text-[#F8FAFC]">
                    {ctrl.title}
                  </div>
                  <p className="text-xs text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
                    {ctrl.detail}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div
            data-gsap="fade-up"
            className="lg:col-span-5 p-6 sm:p-8 rounded-2xl bg-white dark:bg-[#151F35] border border-[#E4E8F0] dark:border-[#293650] flex flex-col justify-between space-y-6"
          >
            <div className="space-y-3">
              <div className="text-xs font-mono uppercase tracking-[0.12em] text-[#0284C7] dark:text-[#38BDF8]">
                Reports &amp; Exports
              </div>
              <h2 className="text-2xl font-bold tracking-tight text-[#172033] dark:text-[#F8FAFC]">
                Audit-ready PDF, CSV &amp; JSON exports
              </h2>
              <p className="text-xs sm:text-sm text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
                Every normalized scan result can be packaged into executive PDF briefings,
                spreadsheet-ready CSV tables, or raw JSON payloads for CI/CD and incident reviews.
              </p>
            </div>

            <div className="space-y-2.5">
              {[
                {
                  icon: FileText,
                  label: 'Formatted PDF Diagnostic Report',
                  meta: 'Executive summary + findings + recommendations',
                },
                {
                  icon: FileSpreadsheet,
                  label: 'Structured CSV Data Export',
                  meta: 'DNS zones, broken link tables & port inventories',
                },
                {
                  icon: FileCode,
                  label: 'Machine-Readable JSON Snapshot',
                  meta: 'Normalized telemetry & raw response archive',
                },
              ].map((exp) => {
                const ExpIcon = exp.icon;
                return (
                  <div
                    key={exp.label}
                    className="p-3.5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] flex items-start gap-3"
                  >
                    <ExpIcon className="w-4 h-4 text-[#7C3AED] dark:text-[#8B5CF6] shrink-0 mt-0.5" />
                    <div>
                      <div className="text-xs font-semibold text-[#172033] dark:text-[#F8FAFC]">
                        {exp.label}
                      </div>
                      <div className="text-[11px] text-[#596579] dark:text-[#A7B1C5]">
                        {exp.meta}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* 6. Full Operations Console Showcase */}
      <section className="py-20 lg:py-28 border-b border-[#E4E8F0] dark:border-[#293650] bg-white dark:bg-[#10182B]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          <div
            data-gsap="fade-up"
            className="flex flex-col lg:flex-row lg:items-end justify-between gap-6"
          >
            <div className="max-w-2xl space-y-3">
              <div className="text-xs font-mono uppercase tracking-[0.12em] text-[#7C3AED] dark:text-[#8B5CF6]">
                Operations Console
              </div>
              <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#172033] dark:text-[#F8FAFC]">
                Every website health signal in one unified view
              </h2>
              <p className="text-sm sm:text-base text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
                Track endpoint status, DNS record inventories, TLS validity windows, response
                latencies, security findings, and chronological scan logs across your monitored
                targets.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/documentation')}
              className="self-start lg:self-auto px-4 py-2.5 text-xs font-semibold rounded-lg bg-[#F0F2FA] dark:bg-[#151F35] hover:bg-[#E4E8F0] dark:hover:bg-[#1B2740] text-[#172033] dark:text-[#F8FAFC] border border-[#E4E8F0] dark:border-[#293650] transition-colors whitespace-nowrap cursor-pointer"
            >
              Read Tool Documentation
            </button>
          </div>

          <div data-gsap="fade-up">
            <DashboardPreviewGraphic />
          </div>
        </div>
      </section>

      {/* 7. Pricing Preview Section */}
      <section className="py-20 lg:py-28 border-b border-[#E4E8F0] dark:border-[#293650] bg-[#F7F8FC] dark:bg-[#0B1020]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
          <div
            data-gsap="fade-up"
            className="flex flex-col md:flex-row md:items-end justify-between gap-6"
          >
            <div className="max-w-2xl space-y-3">
              <div className="text-xs font-mono uppercase tracking-[0.12em] text-[#0284C7] dark:text-[#38BDF8]">
                Transparent Subscriptions
              </div>
              <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#172033] dark:text-[#F8FAFC]">
                Backend-enforced plans built to scale with your fleet
              </h2>
              <p className="text-sm text-[#596579] dark:text-[#A7B1C5]">
                Start free and upgrade only when your team needs higher monthly scan capacity, all
                eight scanners, and downloadable reports.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/pricing')}
              className="self-start md:self-auto inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg bg-[#7C3AED] hover:bg-[#6D28D9] dark:bg-[#8B5CF6] dark:hover:bg-[#7C3AED] text-white transition-colors cursor-pointer"
            >
              <span>Compare All Plans</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div data-gsap="stagger-group" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
            {HOME_PRICING_TIERS.map((tier) => (
              <div
                key={tier.name}
                data-gsap="stagger-item"
                className={`p-6 rounded-2xl border flex flex-col justify-between space-y-5 ${
                  tier.featured
                    ? 'bg-[#10182B] text-white border-[#7C3AED] dark:border-[#8B5CF6] shadow-[0_14px_40px_rgba(124,58,237,0.22)]'
                    : 'bg-white dark:bg-[#151F35] text-[#172033] dark:text-[#F8FAFC] border-[#E4E8F0] dark:border-[#293650]'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold">{tier.name}</span>
                    {tier.featured && (
                      <span className="text-[11px] font-mono text-[#38BDF8]">Popular</span>
                    )}
                  </div>
                  <div className="flex items-baseline gap-1.5 tabular-nums">
                    <span className="text-2xl font-extrabold font-mono">{tier.price}</span>
                    <span
                      className={`text-xs ${
                        tier.featured ? 'text-[#A7B1C5]' : 'text-[#596579] dark:text-[#A7B1C5]'
                      }`}
                    >
                      {tier.cadence}
                    </span>
                  </div>
                  <p
                    className={`text-xs leading-relaxed ${
                      tier.featured ? 'text-[#A7B1C5]' : 'text-[#596579] dark:text-[#A7B1C5]'
                    }`}
                  >
                    {tier.summary}
                  </p>
                  <ul className="space-y-2 pt-2">
                    {tier.highlights.map((hl) => (
                      <li key={hl} className="flex items-start gap-2 text-xs">
                        <CheckCircle2
                          className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                            tier.featured
                              ? 'text-[#38BDF8]'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        />
                        <span>{hl}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={() => onNavigate('/pricing')}
                  className={`w-full py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                    tier.featured
                      ? 'bg-[#8B5CF6] hover:bg-[#7C3AED] text-white border-[#8B5CF6]'
                      : 'bg-[#F0F2FA] dark:bg-[#1B2740] hover:bg-[#E4E8F0] dark:hover:bg-[#243454] text-[#172033] dark:text-[#F8FAFC] border-[#E4E8F0] dark:border-[#293650]'
                  }`}
                >
                  View Plan Details
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 8. FAQs Accordion */}
      <section className="py-20 lg:py-24 border-b border-[#E4E8F0] dark:border-[#293650] bg-white dark:bg-[#10182B]">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
          <div data-gsap="fade-up" className="text-center space-y-2.5">
            <div className="text-xs font-mono uppercase tracking-[0.12em] text-[#7C3AED] dark:text-[#8B5CF6]">
              Frequently Asked Questions
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#172033] dark:text-[#F8FAFC]">
              Security, architecture &amp; workspace answers
            </h2>
          </div>

          <div data-gsap="fade-up" className="space-y-3">
            {DOCUMENTATION_FAQS.map((faq, idx) => {
              const isOpen = openFaqIndex === idx;
              return (
                <div
                  key={faq.question}
                  className="rounded-xl bg-[#F7F8FC] dark:bg-[#151F35] border border-[#E4E8F0] dark:border-[#293650] overflow-hidden"
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                    className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left cursor-pointer hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] transition-colors"
                  >
                    <span className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
                      {faq.question}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-[#7C3AED] dark:text-[#8B5CF6] shrink-0 transition-transform duration-150 ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-5 pb-4 pt-1 text-xs sm:text-sm text-[#596579] dark:text-[#A7B1C5] leading-relaxed border-t border-[#E4E8F0]/70 dark:border-[#293650]/70">
                      {faq.answer}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 9. Final Midnight Indigo Call To Action */}
      <section className="relative overflow-hidden py-20 lg:py-28 bg-[#0B1020] text-[#F8FAFC]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse at top center, rgba(139, 92, 246, 0.22) 0%, rgba(56, 189, 248, 0.1) 42%, transparent 72%)',
          }}
        />
        <div
          data-gsap="fade-up"
          className="relative max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-6"
        >
          <h2 className="text-3xl sm:text-5xl font-bold tracking-tight text-white">
            Take control of your website infrastructure.
          </h2>
          <p className="text-sm sm:text-base text-[#A7B1C5] max-w-xl mx-auto leading-relaxed">
            Launch authenticated diagnostics across DNS, TLS, redirects, broken links, latency, and
            authorized port checks in seconds.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={handlePrimaryStart}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-white transition-colors cursor-pointer shadow-[0_6px_24px_rgba(139,92,246,0.35)]"
            >
              <span>{user ? 'Go to Dashboard' : 'Get Started Free'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/pricing')}
              className="w-full sm:w-auto inline-flex items-center justify-center px-6 py-3 text-sm font-semibold rounded-lg bg-[#151F35] hover:bg-[#1B2740] text-[#F8FAFC] border border-[#293650] transition-colors cursor-pointer"
            >
              Compare Plans
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
