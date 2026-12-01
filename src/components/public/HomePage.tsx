import React, { useState } from 'react';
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
import type { User } from 'firebase/auth';
import { usePageSeo } from '../../lib/usePageSeo.ts';
import type { ScanToolId } from '../../shared/types.ts';
import { DashboardPreviewGraphic } from './DashboardPreviewGraphic.tsx';
import { PUBLIC_TOOL_CATALOG, type PublicRoute } from './publicTypes.ts';

interface HomePageProps {
  user: User | null;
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
    title: 'Centralized Website Monitoring',
    description:
      'Consolidate DNS records, availability checks, TLS posture, and load benchmarks into a single authenticated command console.',
    icon: Layers,
  },
  {
    title: 'Faster Issue Detection',
    description:
      'Surface broken links, redirect chains, expiring certificates, and unresponsive HTTP endpoints before visitors encounter errors.',
    icon: Zap,
  },
  {
    title: 'Network Visibility',
    description:
      'Inspect round-trip latency, packet loss, and authorized TCP port exposure across public domains and edge servers.',
    icon: Signal,
  },
  {
    title: 'Website Security Insights',
    description:
      'Verify TLS certificate chains, review supported protocol versions, and run structured posture analysis on captured scan data.',
    icon: ShieldCheck,
  },
  {
    title: 'Performance Monitoring',
    description:
      'Isolate DNS lookup, TCP connect, TLS negotiation, server TTFB, and payload transfer timings in one waterfall view.',
    icon: Clock,
  },
  {
    title: 'Detailed Scan Reports',
    description:
      'Persist structured scan diagnostics, raw upstream payloads, and searchable history per target for audit comparisons.',
    icon: FileText,
  },
];

const HOW_IT_WORKS = [
  {
    step: '01',
    title: 'Add your website or domain.',
    description:
      'Sign in to your private MeshPilot workspace and enter a target domain, URL, or registered authorized host.',
  },
  {
    step: '02',
    title: 'Run security and performance checks.',
    description:
      'Execute any of the eight real-time diagnostic tools through our authenticated backend and SSRF-hardened API proxy.',
  },
  {
    step: '03',
    title: 'Analyze results and monitor continuously.',
    description:
      'Inspect normalized records, latency breakdowns, security findings, and persistent scan history from one dashboard.',
  },
];

export function HomePage({ user, onNavigate }: HomePageProps) {
  usePageSeo({
    title: 'MeshPilot – Monitor. Secure. Optimize.',
    description:
      'Monitor your websites, analyze network performance, detect security issues, and maintain complete visibility of your digital infrastructure with MeshPilot.',
  });

  const [selectedToolId, setSelectedToolId] = useState<ScanToolId>('dns');
  const selectedTool =
    PUBLIC_TOOL_CATALOG.find((item) => item.id === selectedToolId) ?? PUBLIC_TOOL_CATALOG[0];
  const SelectedIcon = TOOL_ICONS[selectedTool.id];

  const handlePrimaryStart = () => {
    onNavigate(user ? '/dashboard' : '/register');
  };

  return (
    <div className="bg-[#090E1A] text-slate-100">
      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-slate-800/80">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(16,185,129,0.12),transparent_60%)]"
        />
        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-14 pb-16 lg:pt-20 lg:pb-24 space-y-12">
          <div className="max-w-3xl mx-auto text-center space-y-6">
            <div className="text-xs font-mono uppercase tracking-[0.2em] text-emerald-400">
              Monitor. Secure. Optimize.
            </div>
            <h1 className="text-3xl sm:text-5xl lg:text-[54px] font-bold tracking-tight text-slate-50 leading-[1.12]">
              Complete Visibility. Smarter Website Security.
            </h1>
            <p className="text-base sm:text-lg text-slate-300 leading-relaxed max-w-2xl mx-auto">
              Monitor your websites, analyze network performance, detect security issues and
              maintain complete visibility of your digital infrastructure with MeshPilot.
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3.5 pt-2">
              <button
                type="button"
                onClick={handlePrimaryStart}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap"
              >
                <span>Start Monitoring</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/features')}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold rounded-lg bg-[#111827] hover:bg-slate-800 text-slate-100 border border-slate-700/80 transition-colors whitespace-nowrap"
              >
                <span>Explore Features</span>
              </button>
            </div>
          </div>

          {/* Hero Dashboard Preview */}
          <div className="max-w-5xl mx-auto">
            <DashboardPreviewGraphic compact />
          </div>
        </div>
      </section>

      {/* Interactive 8-Tool Preview Explorer */}
      <section className="py-16 lg:py-24 border-b border-slate-800/80 bg-[#0C1322]/40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          <div className="max-w-2xl space-y-3">
            <div className="text-xs font-mono uppercase tracking-wider text-blue-400">
              Diagnostic Suite · 8 Integrated Tools
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-100">
              Interactive Tool Explorer
            </h2>
            <p className="text-sm sm:text-base text-slate-400 leading-relaxed">
              Select any diagnostic module below to inspect what it checks and preview sample output
              telemetry. Live scans execute inside the authenticated workspace with server-side
              credentials and SSRF protection.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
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
                    className={`w-full text-left px-4 py-3 rounded-xl border transition-colors flex items-center justify-between gap-3 ${
                      active
                        ? 'bg-[#111827] border-emerald-500/50 text-slate-100'
                        : 'bg-[#0C1322] border-slate-800/80 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                          active
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : 'bg-slate-800/70 text-slate-400'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold truncate">{tool.name}</div>
                        <div className="text-xs text-slate-500 truncate">{tool.tagline}</div>
                      </div>
                    </div>
                    <ArrowRight
                      className={`w-4 h-4 shrink-0 ${
                        active ? 'text-emerald-400' : 'text-slate-600'
                      }`}
                    />
                  </button>
                );
              })}
            </div>

            {/* Tool Interactive Preview Card */}
            <div className="lg:col-span-7 rounded-2xl bg-[#111827] border border-slate-800/90 p-5 sm:p-7 space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800/80 pb-5">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
                    <SelectedIcon className="w-5 h-5 text-emerald-400" />
                  </div>
                  <div>
                    <h3 className="text-lg font-semibold text-slate-100">{selectedTool.name}</h3>
                    <p className="text-xs text-slate-400">{selectedTool.tagline}</p>
                  </div>
                </div>
                <span className="text-[11px] font-mono text-amber-300/90">
                  Interactive Output Preview · Sample Data
                </span>
              </div>

              <p className="text-sm text-slate-300 leading-relaxed">{selectedTool.description}</p>

              <div className="rounded-xl bg-[#090E1A] border border-slate-800/80 overflow-hidden">
                <div className="px-4 py-2.5 border-b border-slate-800/80 flex items-center justify-between text-xs">
                  <span className="text-slate-400">
                    Example Input:{' '}
                    <span className="font-mono text-slate-200">{selectedTool.inputExample}</span>
                  </span>
                  <span className="font-mono text-emerald-400">Normalized Telemetry</span>
                </div>
                <div className="divide-y divide-slate-800/60">
                  {selectedTool.sampleRows.map((row) => (
                    <div
                      key={row.label}
                      className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs"
                    >
                      <span className="font-mono text-slate-400">{row.label}</span>
                      <span
                        className={`font-mono ${
                          row.tone === 'ok'
                            ? 'text-emerald-400'
                            : row.tone === 'warn'
                              ? 'text-amber-300'
                              : 'text-slate-200'
                        }`}
                      >
                        {row.value}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Key Capabilities
                </div>
                <ul className="space-y-1.5">
                  {selectedTool.capabilities.map((cap) => (
                    <li key={cap} className="flex items-start gap-2 text-xs text-slate-300">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                      <span>{cap}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={handlePrimaryStart}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
                >
                  <span>{user ? 'Run Live Scan in Console' : 'Sign In to Run Live Scans'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/features')}
                  className="text-xs font-medium text-blue-400 hover:text-blue-300 transition-colors"
                >
                  View Full Tool Specifications
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Why MeshPilot? */}
      <section className="py-16 lg:py-24 border-b border-slate-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
          <div className="max-w-2xl space-y-3">
            <div className="text-xs font-mono uppercase tracking-wider text-emerald-400">
              Why MeshPilot?
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-100">
              Built for operational clarity across DNS, network, and web layers
            </h2>
            <p className="text-sm sm:text-base text-slate-400 leading-relaxed">
              Replace fragmented command-line utilities and ad-hoc checks with unified diagnostic
              workflows backed by persistent scan history.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {WHY_MESHPILOT.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="p-6 rounded-xl bg-[#111827] border border-slate-800/80 hover:border-slate-700 transition-colors space-y-3"
                >
                  <div className="w-10 h-10 rounded-lg bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center">
                    <Icon className="w-5 h-5 text-emerald-400" />
                  </div>
                  <h3 className="text-base font-semibold text-slate-100">{item.title}</h3>
                  <p className="text-sm text-slate-400 leading-relaxed">{item.description}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section className="py-16 lg:py-24 border-b border-slate-800/80 bg-[#0C1322]/40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
          <div className="max-w-2xl space-y-3">
            <div className="text-xs font-mono uppercase tracking-wider text-blue-400">
              How It Works
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-100">
              From domain entry to actionable security telemetry in three steps
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {HOW_IT_WORKS.map((item) => (
              <div
                key={item.step}
                className="p-6 rounded-xl bg-[#111827] border border-slate-800/80 space-y-4"
              >
                <div className="font-mono text-2xl font-bold text-emerald-400 tabular-nums">
                  {item.step}
                </div>
                <h3 className="text-base font-semibold text-slate-100">{item.title}</h3>
                <p className="text-sm text-slate-400 leading-relaxed">{item.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Full Dashboard Preview Section */}
      <section className="py-16 lg:py-24 border-b border-slate-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="max-w-2xl space-y-3">
              <div className="text-xs font-mono uppercase tracking-wider text-emerald-400">
                Operations Console Preview
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-100">
                Every website health signal in one unified view
              </h2>
              <p className="text-sm sm:text-base text-slate-400 leading-relaxed">
                Track endpoint status, DNS record inventories, TLS validity windows, response
                latencies, security findings, and chronological scan logs across your monitored
                targets.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/docs')}
              className="self-start lg:self-auto px-4 py-2 text-xs font-semibold rounded-lg bg-[#111827] hover:bg-slate-800 text-slate-200 border border-slate-700/80 transition-colors whitespace-nowrap"
            >
              Read Tool Documentation
            </button>
          </div>

          <DashboardPreviewGraphic />
        </div>
      </section>

      {/* Final Call To Action */}
      <section className="py-16 lg:py-24">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="rounded-2xl bg-[#0C1322] border border-emerald-500/30 p-8 sm:p-12 text-center space-y-6">
            <h2 className="text-2xl sm:text-4xl font-bold tracking-tight text-slate-50">
              Take Control of Your Website Infrastructure.
            </h2>
            <p className="text-sm sm:text-base text-slate-300 max-w-xl mx-auto leading-relaxed">
              Launch authenticated diagnostics across DNS, TLS, redirects, broken links, latency,
              and authorized port checks in seconds.
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
              <button
                type="button"
                onClick={handlePrimaryStart}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
              >
                <span>Get Started Free</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/pricing')}
                className="w-full sm:w-auto inline-flex items-center justify-center px-6 py-3 text-sm font-semibold rounded-lg bg-[#111827] hover:bg-slate-800 text-slate-200 border border-slate-700/80 transition-colors"
              >
                Compare Plans
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
