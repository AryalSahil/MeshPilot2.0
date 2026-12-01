import React from 'react';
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
import type { User } from 'firebase/auth';
import { usePageSeo } from '../../lib/usePageSeo.ts';
import type { ScanToolId } from '../../shared/types.ts';
import { PUBLIC_TOOL_CATALOG, type PublicRoute } from './publicTypes.ts';

interface FeaturesPageProps {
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

export function FeaturesPage({ user, onNavigate }: FeaturesPageProps) {
  usePageSeo({
    title: 'Features – MeshPilot Security & Network Diagnostics',
    description:
      'Explore all eight MeshPilot diagnostic tools, advanced analysis capabilities, and downloadable individual PDF/CSV/JSON reports.',
  });

  return (
    <div className="bg-[#090E1A] text-slate-100 py-14 lg:py-20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-14">
        {/* Page Header */}
        <div className="max-w-3xl space-y-4">
          <div className="text-xs font-mono uppercase tracking-wider text-emerald-400">
            Platform Capabilities & Individual Reporting
          </div>
          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-slate-50">
            Eight Advanced Scanners. Complete Evidence & Reports.
          </h1>
          <p className="text-base text-slate-300 leading-relaxed">
            Every scanner inside MeshPilot executes server-side through authenticated requests with
            SSRF validation, deterministic analysis, historical scan comparison, and downloadable
            PDF, CSV, and JSON reports.
          </p>
          <div className="flex flex-wrap gap-2 pt-2">
            {PUBLIC_TOOL_CATALOG.map((tool) => (
              <a
                key={tool.id}
                href={`#feature-${tool.id}`}
                className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#111827] hover:bg-slate-800 text-slate-300 border border-slate-800 transition-colors"
              >
                {tool.name}
              </a>
            ))}
          </div>
        </div>

        {/* 8 Dedicated Tool Sections */}
        <div className="space-y-10">
          {PUBLIC_TOOL_CATALOG.map((tool, index) => {
            const Icon = TOOL_ICONS[tool.id];
            return (
              <section
                id={`feature-${tool.id}`}
                key={tool.id}
                className="rounded-2xl bg-[#111827] border border-slate-800/90 p-6 sm:p-8 scroll-mt-24"
              >
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                  <div className="lg:col-span-7 space-y-5">
                    <div className="flex items-start gap-4">
                      <div className="w-11 h-11 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
                        <Icon className="w-5 h-5 text-emerald-400" />
                      </div>
                      <div className="space-y-1">
                        <div className="text-xs font-mono text-slate-500">
                          Tool {String(index + 1).padStart(2, '0')}
                        </div>
                        <h2 className="text-xl sm:text-2xl font-bold text-slate-100">
                          {tool.name}
                        </h2>
                        <p className="text-xs text-blue-400 font-medium">{tool.tagline}</p>
                      </div>
                    </div>

                    <p className="text-sm text-slate-300 leading-relaxed">{tool.description}</p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-1">
                      <div className="space-y-2">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                          Core Capabilities
                        </h3>
                        <ul className="space-y-2">
                          {tool.capabilities.map((item) => (
                            <li key={item} className="flex items-start gap-2 text-xs text-slate-300">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="space-y-2">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                          Advanced Analysis
                        </h3>
                        <ul className="space-y-2">
                          {tool.advancedFeatures.map((item) => (
                            <li key={item} className="flex items-start gap-2 text-xs text-slate-300">
                              <Sparkles className="w-3.5 h-3.5 text-blue-400 shrink-0 mt-0.5" />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-2">
                        <div className="text-xs font-semibold text-slate-200">How It Works</div>
                        <ul className="space-y-1.5 text-xs text-slate-400">
                          {tool.howItWorks.map((step, i) => (
                            <li key={step}>
                              <span className="font-mono text-emerald-400">{i + 1}. </span>
                              {step}
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-2">
                        <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                          <Info className="w-3.5 h-3.5 text-blue-400" />
                          <span>Scope & Limitations</span>
                        </div>
                        <ul className="space-y-1.5 text-xs text-slate-400">
                          {tool.limitations.map((lim) => (
                            <li key={lim}>{lim}</li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-1">
                      <div className="text-xs font-semibold text-slate-200">Operational Use Case</div>
                      <p className="text-xs text-slate-400 leading-relaxed">{tool.useCase}</p>
                    </div>

                    <div>
                      <button
                        type="button"
                        onClick={() => onNavigate(user ? '/dashboard' : '/register')}
                        className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
                      >
                        <span>{user ? `Launch ${tool.name}` : 'Get Started'}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Illustrative Sample Output + Illustrative Report Preview */}
                  <div className="lg:col-span-5 space-y-4">
                    <div className="rounded-xl bg-[#090E1A] border border-slate-800/80 overflow-hidden">
                      <div className="px-4 py-3 border-b border-slate-800/80 flex items-center justify-between gap-2 text-xs">
                        <span className="font-mono text-slate-300 truncate">{tool.inputExample}</span>
                        <span className="text-[11px] font-mono text-amber-300/90 shrink-0">
                          Illustrative Example Output
                        </span>
                      </div>
                      <div className="divide-y divide-slate-800/60">
                        {tool.sampleRows.map((row) => (
                          <div key={row.label} className="px-4 py-3 space-y-1 text-xs">
                            <div className="font-mono text-slate-500">{row.label}</div>
                            <div
                              className={`font-mono break-all ${
                                row.tone === 'ok'
                                  ? 'text-emerald-400'
                                  : row.tone === 'warn'
                                  ? 'text-amber-300'
                                  : 'text-slate-200'
                              }`}
                            >
                              {row.value}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-xl bg-[#090E1A] border border-emerald-500/25 p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
                          <FileText className="w-3.5 h-3.5" />
                          <span>Illustrative Sample Report Preview</span>
                        </span>
                        <span className="font-mono text-[11px] text-slate-500">PDF · CSV · JSON</span>
                      </div>
                      <div className="text-xs text-slate-300">
                        Sample Assessment:{' '}
                        <span className="font-medium text-slate-100">
                          {tool.sampleReportSummary.assessment}
                        </span>
                      </div>
                      <ul className="space-y-1 text-xs text-slate-400">
                        {tool.sampleReportSummary.highlights.map((hl) => (
                          <li key={hl}>• {hl}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
