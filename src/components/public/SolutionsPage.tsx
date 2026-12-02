import React from 'react';
import {
  ArrowRight,
  Briefcase,
  Building2,
  Code2,
  Globe,
  ServerCog,
  Shield,
} from 'lucide-react';
import { usePageSeo } from '../../lib/usePageSeo.ts';
import type { ActiveUserIdentity } from '../../shared/types.ts';
import type { PublicRoute } from './publicTypes.ts';

interface SolutionsPageProps {
  user: ActiveUserIdentity | null;
  onNavigate: (route: PublicRoute) => void;
}

const SOLUTIONS = [
  {
    title: 'Developers',
    icon: Code2,
    summary:
      'Validate DNS cutovers, redirect rules, TLS handshakes, and server TTFB directly after staging or production releases.',
    tools: ['DNS Records', 'Redirect Check', 'Load Time', 'TLS Scan'],
    outcomes: [
      'Confirm zero redirect loops after reverse-proxy or CDN rule updates',
      'Pinpoint backend TTFB regressions separate from DNS or TLS overhead',
    ],
  },
  {
    title: 'Website Owners',
    icon: Globe,
    summary:
      'Ensure your domains stay reachable, fast, and free of dead links or expiring SSL certificates without terminal tools.',
    tools: ['Site Status', 'Broken Link Check', 'TLS Scan', 'Load Time'],
    outcomes: [
      'Spot 404 broken links before they degrade visitor trust or search rankings',
      'Check certificate expiration timelines and endpoint availability anytime',
    ],
  },
  {
    title: 'IT Professionals',
    icon: Shield,
    summary:
      'Standardize network troubleshooting and security verification across corporate domains and edge endpoints.',
    tools: ['DNS Records', 'Open Port Scanner', 'TLS Scan', 'Ping'],
    outcomes: [
      'Audit authorized public hosts for unintended exposed TCP service ports',
      'Store full diagnostic logs in structured, searchable scan history',
    ],
  },
  {
    title: 'Digital Agencies',
    icon: Briefcase,
    summary:
      'Audit client launch readiness across DNS, HTTPS redirects, page speed, and link integrity from a centralized workspace.',
    tools: ['Broken Link Check', 'Redirect Check', 'Site Status', 'Load Time'],
    outcomes: [
      'Verify pre-launch migrations across dozens of client domains cleanly',
      'Surface actionable TLS and performance findings during handoff reviews',
    ],
  },
  {
    title: 'Small Businesses',
    icon: Building2,
    summary:
      'Keep critical storefronts, booking portals, and company websites online and protected with straightforward workflows.',
    tools: ['Site Status', 'TLS Scan', 'Broken Link Check', 'Ping'],
    outcomes: [
      'Understand availability and certificate health in clear, readable summaries',
      'Start with accessible pricing tiers and upgrade only as domains grow',
    ],
  },
  {
    title: 'System Administrators',
    icon: ServerCog,
    summary:
      'Combine authoritative DNS queries, round-trip latency telemetry, and authorized port checks under strict SSRF controls.',
    tools: ['Open Port Scanner', 'Ping', 'DNS Records', 'TLS Scan'],
    outcomes: [
      'Maintain an Authorized Target Registry for explicit host testing governance',
      'Inspect raw provider JSON payloads alongside normalized diagnostic tables',
    ],
  },
];

export function SolutionsPage({ user, onNavigate }: SolutionsPageProps) {
  usePageSeo({
    title: 'Solutions – MeshPilot for Teams & Infrastructure Operators',
    description:
      'Discover how developers, website owners, IT professionals, digital agencies, small businesses, and system administrators use MeshPilot.',
  });

  return (
    <div className="bg-[#090E1A] text-slate-100 py-14 lg:py-20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-14">
        <div className="max-w-3xl space-y-4">
          <div className="text-xs font-mono uppercase tracking-wider text-blue-400">
            Solutions by Role
          </div>
          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-slate-50">
            Tailored Diagnostics for Every Web Operator
          </h1>
          <p className="text-base text-slate-300 leading-relaxed">
            Whether you ship code daily, manage client websites, or harden public servers, MeshPilot
            groups essential network and security telemetry into one coherent workflow.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {SOLUTIONS.map((item) => {
            const Icon = item.icon;
            return (
              <section
                key={item.title}
                className="rounded-2xl bg-[#111827] border border-slate-800/90 p-6 flex flex-col justify-between gap-6"
              >
                <div className="space-y-4">
                  <div className="w-11 h-11 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
                    <Icon className="w-5 h-5 text-emerald-400" />
                  </div>
                  <h2 className="text-xl font-bold text-slate-100">{item.title}</h2>
                  <p className="text-sm text-slate-300 leading-relaxed">{item.summary}</p>

                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Recommended Tools
                    </div>
                    <div className="text-xs font-mono text-emerald-400">
                      {item.tools.join(' · ')}
                    </div>
                  </div>

                  <ul className="space-y-2 pt-1 text-xs text-slate-400">
                    {item.outcomes.map((out) => (
                      <li key={out} className="leading-relaxed">
                        {out}
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={() => onNavigate(user ? '/dashboard' : '/register')}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg bg-[#090E1A] hover:bg-slate-800 text-slate-100 border border-slate-700/80 transition-colors"
                >
                  <span>{user ? 'Open Workspace' : `Start for ${item.title}`}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
