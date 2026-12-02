import React from 'react';
import { ArrowRight, Lock, ShieldCheck, Target, Zap } from 'lucide-react';
import { usePageSeo } from '../../lib/usePageSeo.ts';
import type { ActiveUserIdentity } from '../../shared/types.ts';
import type { PublicRoute } from './publicTypes.ts';

interface AboutPageProps {
  user: ActiveUserIdentity | null;
  onNavigate: (route: PublicRoute) => void;
}

const APPROACH_PILLARS = [
  {
    icon: ShieldCheck,
    title: 'Server-Isolated Execution',
    description:
      'Diagnostic API keys remain strictly isolated on the backend server. No upstream scanner credentials are ever exposed to browser clients.',
  },
  {
    icon: Lock,
    title: 'SSRF & Authorization Controls',
    description:
      'Every submitted domain, URL, or IP passes strict validation and private-network filtering before outbound probes are dispatched.',
  },
  {
    icon: Zap,
    title: 'Structured Normalized Telemetry',
    description:
      'Complex DNS records, redirect chains, TLS certificates, and load waterfalls are normalized into readable operational tables alongside raw payloads.',
  },
  {
    icon: Target,
    title: 'Persistent Audit History',
    description:
      'Each scan logs status, latency, and findings to your private workspace so operators can track improvements across releases.',
  },
];

export function AboutPage({ user, onNavigate }: AboutPageProps) {
  usePageSeo({
    title: 'About – MeshPilot Network & Website Security Platform',
    description:
      'Learn about MeshPilot, our mission, vision, and practical engineering approach to website monitoring and network diagnostics.',
  });

  return (
    <div className="bg-[#090E1A] text-slate-100 py-14 lg:py-20">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 space-y-14">
        <div className="space-y-4">
          <div className="text-xs font-mono uppercase tracking-wider text-emerald-400">
            About MeshPilot
          </div>
          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-slate-50">
            Monitor. Secure. Optimize.
          </h1>
          <p className="text-base text-slate-300 leading-relaxed max-w-3xl">
            MeshPilot is a web security diagnostics and infrastructure visibility platform built to
            unify everyday website health checks, DNS inspection, TLS validation, and network
            latency monitoring inside a single workspace.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <section className="rounded-2xl bg-[#111827] border border-slate-800/90 p-6 space-y-3">
            <h2 className="text-lg font-bold text-slate-100">Our Mission</h2>
            <p className="text-sm text-slate-300 leading-relaxed">
              Give developers, website owners, and IT operators direct, dependable visibility into
              how their websites resolve, connect, encrypt, and perform without juggling scattered
              command-line utilities.
            </p>
          </section>

          <section className="rounded-2xl bg-[#111827] border border-slate-800/90 p-6 space-y-3">
            <h2 className="text-lg font-bold text-slate-100">Our Vision</h2>
            <p className="text-sm text-slate-300 leading-relaxed">
              Make disciplined website security hygiene and infrastructure diagnostics accessible,
              auditable, and fast enough to run on every deployment and domain update.
            </p>
          </section>
        </div>

        <section className="rounded-2xl bg-[#0C1322] border border-slate-800/90 p-6 sm:p-8 space-y-4">
          <h2 className="text-xl font-bold text-slate-100">Why We Are Building MeshPilot</h2>
          <p className="text-sm text-slate-300 leading-relaxed">
            Confirming a site launch or diagnosing an outage typically forces engineers to bounce
            between separate DNS lookups, SSL checkers, redirect tracers, link crawlers, and latency
            tools—with no unified history of what changed. MeshPilot brings those eight core
            diagnostics together in one authenticated console backed by persistent scan history.
          </p>
        </section>

        <section className="space-y-6">
          <h2 className="text-xl font-bold text-slate-100">
            Our Security & Monitoring Approach
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {APPROACH_PILLARS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="p-6 rounded-xl bg-[#111827] border border-slate-800/90 space-y-3"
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
        </section>

        <div className="pt-2 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => onNavigate(user ? '/dashboard' : '/register')}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
          >
            <span>{user ? 'Go to Dashboard' : 'Start Monitoring'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/contact')}
            className="px-5 py-2.5 text-sm font-semibold rounded-lg bg-[#111827] hover:bg-slate-800 text-slate-200 border border-slate-700/80 transition-colors"
          >
            Contact Us
          </button>
        </div>
      </div>
    </div>
  );
}
