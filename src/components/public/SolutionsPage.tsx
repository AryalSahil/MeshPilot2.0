import React, { useRef } from 'react';
import {
  ArrowRight,
  Briefcase,
  Building2,
  Code2,
  Globe,
  ServerCog,
  Shield,
} from 'lucide-react';
import { useGsapReveal } from '../../lib/gsapAnimations.ts';
import { usePageSeo } from '../../lib/usePageSeo.ts';
import type { ActiveUserIdentity } from '../../shared/types.ts';
import { MpButton, MpCard } from '../ui/MonochromePrimitives.tsx';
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

  const pageRef = useRef<HTMLDivElement>(null);
  useGsapReveal(pageRef, []);

  return (
    <div
      ref={pageRef}
      className="bg-[#F7F8FC] dark:bg-[#0B1020] text-[#172033] dark:text-[#F8FAFC] py-16 lg:py-24"
    >
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 space-y-14">
        <div className="max-w-3xl space-y-4">
          <div
            data-gsap="hero-stagger"
            className="text-xs font-mono uppercase tracking-[0.14em] text-[#7C3AED] dark:text-[#38BDF8]"
          >
            Solutions by Role
          </div>
          <h1
            data-gsap="hero-stagger"
            className="text-3xl sm:text-4xl lg:text-[48px] font-bold tracking-[-0.03em] leading-[1.08]"
          >
            Tailored Diagnostics for Every Web Operator
          </h1>
          <p
            data-gsap="hero-stagger"
            className="text-base sm:text-lg text-[#596579] dark:text-[#A7B1C5] leading-relaxed"
          >
            Whether you ship code daily, manage client websites, or harden public servers, MeshPilot
            groups essential network and security telemetry into one coherent workflow.
          </p>
        </div>

        <div
          data-gsap="stagger-group"
          className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6"
        >
          {SOLUTIONS.map((item, idx) => {
            const Icon = item.icon;
            return (
              <MpCard
                key={item.title}
                data-gsap="stagger-item"
                interactive
                className="p-6 sm:p-7 flex flex-col justify-between gap-6"
              >
                <div className="space-y-4">
                  <div className="w-11 h-11 rounded-xl bg-[#F0F2FA] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] flex items-center justify-center">
                    <Icon
                      className={`w-5 h-5 ${
                        idx % 2 === 0
                          ? 'text-[#7C3AED] dark:text-[#8B5CF6]'
                          : 'text-[#0284C7] dark:text-[#38BDF8]'
                      }`}
                    />
                  </div>
                  <h2 className="text-xl font-bold tracking-tight">{item.title}</h2>
                  <p className="text-sm text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
                    {item.summary}
                  </p>

                  <div className="space-y-1.5 pt-1">
                    <div className="text-[11px] font-mono uppercase tracking-wider text-[#8791A3] dark:text-[#75819A]">
                      Recommended Tools
                    </div>
                    <div className="text-xs font-mono text-[#7C3AED] dark:text-[#38BDF8]">
                      {item.tools.join(' · ')}
                    </div>
                  </div>

                  <ul className="space-y-2 pt-2 border-t border-[#E4E8F0] dark:border-[#293650] text-xs text-[#596579] dark:text-[#A7B1C5]">
                    {item.outcomes.map((out) => (
                      <li key={out} className="leading-relaxed flex items-start gap-2">
                        <span className="text-[#7C3AED] dark:text-[#8B5CF6] font-mono">—</span>
                        <span>{out}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <MpButton
                  variant="outline"
                  size="sm"
                  fullWidth
                  onClick={() => onNavigate(user ? '/dashboard' : '/register')}
                >
                  <span>{user ? 'Open Workspace' : `Start for ${item.title}`}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </MpButton>
              </MpCard>
            );
          })}
        </div>
      </div>
    </div>
  );
}
