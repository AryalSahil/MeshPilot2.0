import React, { useRef } from 'react';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Clock,
  FileText,
  Globe,
  Info,
  Link2Off,
  Lock,
  Radar,
  Route,
  Signal,
  Sparkles,
} from 'lucide-react';
import { useGsapReveal } from '../../lib/gsapAnimations.ts';
import { usePageSeo } from '../../lib/usePageSeo.ts';
import type { ActiveUserIdentity, ScanToolId } from '../../shared/types.ts';
import { MpBadge, MpButton, MpCard } from '../ui/MonochromePrimitives.tsx';
import { PUBLIC_TOOL_CATALOG, type PublicRoute } from './publicTypes.ts';

interface FeaturesPageProps {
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

export function FeaturesPage({ user, onNavigate }: FeaturesPageProps) {
  usePageSeo({
    title: 'Platform Features – MeshPilot Security & Network Diagnostics',
    description:
      'Explore all eight MeshPilot diagnostic tools, advanced analysis capabilities, and downloadable individual PDF/CSV/JSON reports.',
  });

  const pageRef = useRef<HTMLDivElement>(null);
  useGsapReveal(pageRef, []);

  return (
    <div
      ref={pageRef}
      className="bg-[#F7F8FC] dark:bg-[#0B1020] text-[#172033] dark:text-[#F8FAFC] py-16 lg:py-24"
    >
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 space-y-16">
        <div className="max-w-3xl space-y-5">
          <div
            data-gsap="hero-stagger"
            className="text-xs font-mono uppercase tracking-[0.14em] text-[#7C3AED] dark:text-[#38BDF8]"
          >
            Platform Capabilities · Individual Reporting
          </div>
          <h1
            data-gsap="hero-stagger"
            className="text-3xl sm:text-4xl lg:text-[48px] font-bold tracking-[-0.03em] leading-[1.08]"
          >
            Eight Precision Scanners. Complete Evidence &amp; Reports.
          </h1>
          <p
            data-gsap="hero-stagger"
            className="text-base sm:text-lg text-[#596579] dark:text-[#A7B1C5] leading-relaxed"
          >
            Every scanner inside MeshPilot executes server-side through authenticated requests with
            SSRF validation, deterministic analysis, historical scan comparison, and downloadable
            PDF, CSV, and JSON reports.
          </p>

          <nav
            data-gsap="hero-stagger"
            aria-label="Diagnostic tool quick jump"
            className="flex flex-wrap gap-2 pt-2"
          >
            {PUBLIC_TOOL_CATALOG.map((tool) => (
              <a
                key={tool.id}
                href={`#feature-${tool.id}`}
                className="px-3.5 py-2 text-xs font-medium rounded-lg bg-white dark:bg-[#151F35] hover:bg-[#7C3AED] dark:hover:bg-[#8B5CF6] hover:text-white text-[#172033] dark:text-[#F8FAFC] border border-[#E4E8F0] dark:border-[#293650] transition-colors"
              >
                {tool.name}
              </a>
            ))}
          </nav>
        </div>

        <div className="space-y-8">
          {PUBLIC_TOOL_CATALOG.map((tool, index) => {
            const Icon = TOOL_ICONS[tool.id];
            return (
              <MpCard
                id={`feature-${tool.id}`}
                key={tool.id}
                data-gsap="fade-up"
                className="p-6 sm:p-8 lg:p-10 scroll-mt-24"
              >
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
                  <div className="lg:col-span-7 space-y-6">
                    <div className="flex items-start gap-4">
                      <div className="w-12 h-12 rounded-xl bg-[#F0F2FA] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] flex items-center justify-center shrink-0">
                        <Icon className="w-5 h-5 text-[#7C3AED] dark:text-[#8B5CF6]" />
                      </div>
                      <div className="space-y-1">
                        <div className="text-xs font-mono text-[#7C3AED] dark:text-[#38BDF8] tabular-nums">
                          TOOL {String(index + 1).padStart(2, '0')}
                        </div>
                        <h2 className="text-xl sm:text-2xl font-bold tracking-tight">
                          {tool.name}
                        </h2>
                        <p className="text-xs text-[#596579] dark:text-[#A7B1C5] font-medium">
                          {tool.tagline}
                        </p>
                      </div>
                    </div>

                    <p className="text-sm text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
                      {tool.description}
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-1">
                      <div className="space-y-2.5">
                        <h3 className="text-[11px] font-mono font-semibold uppercase tracking-wider text-[#596579] dark:text-[#A7B1C5]">
                          Core Capabilities
                        </h3>
                        <ul className="space-y-2">
                          {tool.capabilities.map((item) => (
                            <li
                              key={item}
                              className="flex items-start gap-2 text-xs text-[#596579] dark:text-[#A7B1C5]"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="space-y-2.5">
                        <h3 className="text-[11px] font-mono font-semibold uppercase tracking-wider text-[#596579] dark:text-[#A7B1C5]">
                          Advanced Analysis
                        </h3>
                        <ul className="space-y-2">
                          {tool.advancedFeatures.map((item) => (
                            <li
                              key={item}
                              className="flex items-start gap-2 text-xs text-[#596579] dark:text-[#A7B1C5]"
                            >
                              <Sparkles className="w-3.5 h-3.5 text-[#0284C7] dark:text-[#38BDF8] shrink-0 mt-0.5" />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-2">
                        <div className="text-xs font-semibold">How It Works</div>
                        <ul className="space-y-1.5 text-xs text-[#596579] dark:text-[#A7B1C5]">
                          {tool.howItWorks.map((step, i) => (
                            <li key={step}>
                              <span className="font-mono font-semibold text-[#7C3AED] dark:text-[#38BDF8] tabular-nums">
                                {i + 1}.{' '}
                              </span>
                              {step}
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-2">
                        <div className="text-xs font-semibold flex items-center gap-1.5">
                          <Info className="w-3.5 h-3.5 text-[#0284C7] dark:text-[#38BDF8]" />
                          <span>Scope &amp; Limitations</span>
                        </div>
                        <ul className="space-y-1.5 text-xs text-[#596579] dark:text-[#A7B1C5]">
                          {tool.limitations.map((lim) => (
                            <li key={lim}>{lim}</li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    <div className="p-4 rounded-xl bg-[#F0F2FA] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-1">
                      <div className="text-xs font-semibold">Operational Use Case</div>
                      <p className="text-xs text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
                        {tool.useCase}
                      </p>
                    </div>

                    <div>
                      <MpButton
                        variant="primary"
                        size="sm"
                        onClick={() => onNavigate(user ? '/dashboard' : '/register')}
                      >
                        <span>{user ? `Launch ${tool.name}` : 'Get Started'}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </MpButton>
                    </div>
                  </div>

                  <div className="lg:col-span-5 space-y-4">
                    <div className="rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] overflow-hidden">
                      <div className="px-4 py-3 bg-[#F0F2FA] dark:bg-[#1B2740] border-b border-[#E4E8F0] dark:border-[#293650] flex items-center justify-between gap-2 text-xs">
                        <span className="font-mono truncate">{tool.inputExample}</span>
                        <MpBadge tone="outline">Illustrative Example</MpBadge>
                      </div>
                      <div className="divide-y divide-[#E4E8F0] dark:divide-[#293650]">
                        {tool.sampleRows.map((row) => (
                          <div key={row.label} className="px-4 py-3 space-y-1 text-xs">
                            <div className="font-mono text-[#8791A3] dark:text-[#75819A]">
                              {row.label}
                            </div>
                            <div
                              className={`font-mono break-all ${
                                row.tone === 'ok'
                                  ? 'text-emerald-700 dark:text-emerald-300 font-semibold'
                                  : row.tone === 'warn'
                                  ? 'text-amber-700 dark:text-amber-300 font-semibold'
                                  : 'text-[#172033] dark:text-[#F8FAFC]'
                              }`}
                            >
                              {row.value}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-xl bg-[#10182B] text-white border border-[#293650] p-5 space-y-3">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                          <FileText className="w-3.5 h-3.5 text-[#8B5CF6]" />
                          <span>Illustrative Sample Report Preview</span>
                        </span>
                        <span className="font-mono text-[11px] text-[#38BDF8]">PDF · CSV · JSON</span>
                      </div>
                      <div className="text-xs text-[#A7B1C5]">
                        Sample Assessment:{' '}
                        <span className="font-medium text-white">
                          {tool.sampleReportSummary.assessment}
                        </span>
                      </div>
                      <ul className="space-y-1.5 text-xs text-[#A7B1C5]">
                        {tool.sampleReportSummary.highlights.map((hl) => (
                          <li key={hl} className="flex items-start gap-2">
                            <span className="text-[#8B5CF6]">—</span>
                            <span>{hl}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              </MpCard>
            );
          })}
        </div>
      </div>
    </div>
  );
}
