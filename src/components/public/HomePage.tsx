import React, { useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Clock,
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
      'Persist structured scan diagnostics, raw upstream payloads, and searchable history per target for audit comparisons.',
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

export function HomePage({ user, onNavigate }: HomePageProps) {
  usePageSeo({
    title: 'MeshPilot – Complete Visibility. Smarter Website Security.',
    description:
      'Monitor, analyze and understand your website infrastructure with powerful diagnostics and intelligent insights.',
  });

  const pageRef = useRef<HTMLDivElement>(null);
  useGsapReveal(pageRef, []);

  const [selectedToolId, setSelectedToolId] = useState<ScanToolId>('dns');
  const selectedTool =
    PUBLIC_TOOL_CATALOG.find((item) => item.id === selectedToolId) ?? PUBLIC_TOOL_CATALOG[0];
  const SelectedIcon = TOOL_ICONS[selectedTool.id];

  const handlePrimaryStart = () => {
    onNavigate(user ? '/dashboard' : '/register');
  };

  return (
    <div ref={pageRef} className="bg-white text-[#111111]">
      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-[#E5E5E5] bg-white">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(#E5E5E5_1px,transparent_1px)] [background-size:24px_24px] opacity-55"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-b from-white/40 via-white/80 to-white"
        />
        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-16 pb-20 lg:pt-24 lg:pb-28 space-y-14">
          <div className="max-w-3xl mx-auto text-center space-y-6">
            <div
              data-gsap="hero-stagger"
              className="text-xs font-mono tracking-wide text-[#666666]"
            >
              Website Infrastructure & Security Diagnostics
            </div>
            <h1
              data-gsap="hero-stagger"
              className="text-4xl sm:text-5xl lg:text-[60px] font-extrabold tracking-[-0.03em] text-black leading-[1.06]"
            >
              Complete Visibility.
              <br />
              Smarter Website Security.
            </h1>
            <p
              data-gsap="hero-stagger"
              className="text-base sm:text-lg text-[#666666] leading-relaxed max-w-2xl mx-auto"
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
                onClick={() => onNavigate('/features')}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold rounded-lg bg-white hover:bg-[#F7F7F7] text-[#111111] border border-[#E5E5E5] hover:border-[#CCCCCC] transition-all duration-150 whitespace-nowrap cursor-pointer"
              >
                <span>Explore Platform</span>
              </button>
              <button
                type="button"
                onClick={handlePrimaryStart}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold rounded-lg bg-black hover:bg-[#222222] text-white transition-all duration-150 active:scale-[0.99] whitespace-nowrap cursor-pointer"
              >
                <span>{user ? 'Open Dashboard' : 'Get Started'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Hero Dashboard Preview */}
          <div data-gsap="hero-visual" className="max-w-5xl mx-auto">
            <div data-gsap="parallax-y">
              <DashboardPreviewGraphic compact />
            </div>
          </div>
        </div>
      </section>

      {/* Interactive 8-Tool Preview Explorer */}
      <section className="py-20 lg:py-28 border-b border-[#E5E5E5] bg-[#F7F7F7]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
          <div data-gsap="fade-up" className="max-w-2xl space-y-3">
            <div className="text-xs font-mono text-[#666666]">
              Diagnostic Suite · 8 Integrated Scanners
            </div>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-black">
              Interactive Tool Explorer
            </h2>
            <p className="text-sm sm:text-base text-[#666666] leading-relaxed">
              Select any diagnostic module below to inspect what it checks and preview sample output
              telemetry. Live scans run inside your authenticated workspace with SSRF protection.
            </p>
          </div>

          <div data-gsap="fade-up" className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Tool Selector */}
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
                        ? 'bg-black border-black text-white shadow-[0_6px_20px_rgba(0,0,0,0.08)]'
                        : 'bg-white border-[#E5E5E5] text-[#111111] hover:border-[#BDBDBD]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                          active
                            ? 'bg-white/15 text-white'
                            : 'bg-[#F7F7F7] border border-[#E5E5E5] text-[#111111]'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold truncate">{tool.name}</div>
                        <div
                          className={`text-xs truncate ${
                            active ? 'text-neutral-300' : 'text-[#666666]'
                          }`}
                        >
                          {tool.tagline}
                        </div>
                      </div>
                    </div>
                    <ArrowRight
                      className={`w-4 h-4 shrink-0 transition-transform ${
                        active ? 'text-white translate-x-0.5' : 'text-[#888888]'
                      }`}
                    />
                  </button>
                );
              })}
            </div>

            {/* Tool Interactive Preview Card */}
            <div className="lg:col-span-7 rounded-2xl bg-white border border-[#E5E5E5] p-6 sm:p-8 space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E5E5E5] pb-5">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-black text-white flex items-center justify-center shrink-0">
                    <SelectedIcon className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-black">{selectedTool.name}</h3>
                    <p className="text-xs text-[#666666]">{selectedTool.tagline}</p>
                  </div>
                </div>
                <span className="text-[11px] font-mono text-[#666666]">
                  Illustrative Preview · Sample Data
                </span>
              </div>

              <p className="text-sm text-[#666666] leading-relaxed">{selectedTool.description}</p>

              <div className="rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] overflow-hidden">
                <div className="px-4 py-2.5 border-b border-[#E5E5E5] flex items-center justify-between text-xs bg-white">
                  <span className="text-[#666666]">
                    Example Input:{' '}
                    <span className="font-mono text-[#111111] font-medium">
                      {selectedTool.inputExample}
                    </span>
                  </span>
                  <span className="font-mono text-[#111111]">Normalized Output</span>
                </div>
                <div className="divide-y divide-[#E5E5E5]">
                  {selectedTool.sampleRows.map((row) => (
                    <div
                      key={row.label}
                      className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs"
                    >
                      <span className="font-mono text-[#666666]">{row.label}</span>
                      <span className="font-mono font-medium text-[#111111]">{row.value}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-[#111111]">Key Capabilities</div>
                <ul className="space-y-2">
                  {selectedTool.capabilities.map((cap) => (
                    <li key={cap} className="flex items-start gap-2 text-xs text-[#666666]">
                      <CheckCircle2 className="w-3.5 h-3.5 text-black shrink-0 mt-0.5" />
                      <span>{cap}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={handlePrimaryStart}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg bg-black hover:bg-[#222222] text-white transition-colors cursor-pointer"
                >
                  <span>{user ? 'Run Live Scan in Console' : 'Sign In to Run Live Scans'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/features')}
                  className="text-xs font-semibold text-[#111111] hover:underline transition-colors cursor-pointer"
                >
                  View Full Tool Specifications
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Why MeshPilot? */}
      <section className="py-20 lg:py-28 border-b border-[#E5E5E5] bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
          <div data-gsap="fade-up" className="max-w-2xl space-y-3">
            <div className="text-xs font-mono text-[#666666]">Platform Architecture</div>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-black">
              Built for operational clarity across DNS, network, and web layers
            </h2>
            <p className="text-sm sm:text-base text-[#666666] leading-relaxed">
              Replace fragmented command-line utilities and ad-hoc checks with unified diagnostic
              workflows backed by persistent scan history.
            </p>
          </div>

          <div
            data-gsap="stagger-group"
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5"
          >
            {WHY_MESHPILOT.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  data-gsap="stagger-item"
                  className="p-6 rounded-xl bg-white border border-[#E5E5E5] hover:border-[#BDBDBD] hover:shadow-[0_8px_24px_rgba(0,0,0,0.04)] transition-all duration-150 space-y-3.5"
                >
                  <div className="flex items-center justify-between">
                    <div className="w-9 h-9 rounded-lg bg-[#F7F7F7] border border-[#E5E5E5] flex items-center justify-center">
                      <Icon className="w-4 h-4 text-black" />
                    </div>
                    <span className="font-mono text-xs text-[#888888] tabular-nums">
                      {item.index}
                    </span>
                  </div>
                  <h3 className="text-base font-bold text-black">{item.title}</h3>
                  <p className="text-sm text-[#666666] leading-relaxed">{item.description}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section className="py-20 lg:py-28 border-b border-[#E5E5E5] bg-[#F7F7F7]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
          <div data-gsap="fade-up" className="max-w-2xl space-y-3">
            <div className="text-xs font-mono text-[#666666]">Workflow</div>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-black">
              From domain entry to actionable telemetry in three steps
            </h2>
          </div>

          <div data-gsap="stagger-group" className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {HOW_IT_WORKS.map((item) => (
              <div
                key={item.step}
                data-gsap="stagger-item"
                className="p-6 sm:p-7 rounded-xl bg-white border border-[#E5E5E5] space-y-4"
              >
                <div className="font-mono text-2xl font-bold text-black tabular-nums">
                  {item.step}
                </div>
                <h3 className="text-base font-bold text-black">{item.title}</h3>
                <p className="text-sm text-[#666666] leading-relaxed">{item.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Full Dashboard Preview Section */}
      <section className="py-20 lg:py-28 border-b border-[#E5E5E5] bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          <div
            data-gsap="fade-up"
            className="flex flex-col lg:flex-row lg:items-end justify-between gap-6"
          >
            <div className="max-w-2xl space-y-3">
              <div className="text-xs font-mono text-[#666666]">Operations Console</div>
              <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-black">
                Every website health signal in one unified view
              </h2>
              <p className="text-sm sm:text-base text-[#666666] leading-relaxed">
                Track endpoint status, DNS record inventories, TLS validity windows, response
                latencies, security findings, and chronological scan logs across your monitored
                targets.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/documentation')}
              className="self-start lg:self-auto px-4 py-2.5 text-xs font-semibold rounded-lg bg-white hover:bg-[#F7F7F7] text-[#111111] border border-[#E5E5E5] transition-colors whitespace-nowrap cursor-pointer"
            >
              Read Tool Documentation
            </button>
          </div>

          <div data-gsap="fade-up">
            <DashboardPreviewGraphic />
          </div>
        </div>
      </section>

      {/* Final Pure Black Call To Action */}
      <section className="py-20 lg:py-28 bg-black text-white">
        <div data-gsap="fade-up" className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-6">
          <h2 className="text-3xl sm:text-5xl font-bold tracking-tight text-white">
            Take control of your website infrastructure.
          </h2>
          <p className="text-sm sm:text-base text-neutral-300 max-w-xl mx-auto leading-relaxed">
            Launch authenticated diagnostics across DNS, TLS, redirects, broken links, latency, and
            authorized port checks in seconds.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={handlePrimaryStart}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold rounded-lg bg-white hover:bg-[#EDEDED] text-black transition-colors cursor-pointer"
            >
              <span>{user ? 'Go to Dashboard' : 'Get Started Free'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/pricing')}
              className="w-full sm:w-auto inline-flex items-center justify-center px-6 py-3 text-sm font-semibold rounded-lg bg-[#111111] hover:bg-[#222222] text-white border border-neutral-800 transition-colors cursor-pointer"
            >
              Compare Plans
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
