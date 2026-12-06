import React, { useRef } from 'react';
import {
  Activity,
  ArrowRight,
  FileText,
  Globe,
  Link2,
  Lock,
  Network,
  Server,
  ShieldCheck,
  Target,
  Zap,
} from 'lucide-react';
import { useGsapReveal } from '../../lib/gsapAnimations.ts';
import { usePageSeo } from '../../lib/usePageSeo.ts';
import type { ActiveUserIdentity } from '../../shared/types.ts';
import { MpButton, MpCard } from '../ui/MonochromePrimitives.tsx';
import type { PublicRoute } from './publicTypes.ts';

interface AboutPageProps {
  user: ActiveUserIdentity | null;
  onNavigate: (route: PublicRoute) => void;
}

const DIAGNOSTIC_COVERAGE = [
  { icon: Globe, label: 'DNS Records & Email Auth' },
  { icon: Activity, label: 'Site Status & Protocol Checks' },
  { icon: ArrowRight, label: 'HTTP Redirect Tracing' },
  { icon: Link2, label: 'Broken Link Auditing' },
  { icon: Network, label: 'Authorized Port Scanning' },
  { icon: ShieldCheck, label: 'TLS Certificate Inspection' },
  { icon: Server, label: 'ICMP Ping & Jitter Telemetry' },
  { icon: Zap, label: 'Waterfall Load Time Analysis' },
];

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
    icon: FileText,
    title: 'Structured Normalized Telemetry & Reports',
    description:
      'Complex DNS records, redirect chains, TLS certificates, and load waterfalls normalize into structured tables and exportable PDF/CSV/JSON reports.',
  },
  {
    icon: Target,
    title: 'Persistent Workspace Audit History',
    description:
      'Each scan logs status, latency, and actionable findings to your private workspace so operators can track improvements across releases.',
  },
];

export function AboutPage({ user, onNavigate }: AboutPageProps) {
  usePageSeo({
    title: 'About – MeshPilot Website Monitoring & Network Security Platform',
    description:
      'Learn how MeshPilot simplifies website monitoring, DNS inspection, TLS validation, and security diagnostics in one unified workspace.',
    canonicalPath: '/about',
  });

  const pageRef = useRef<HTMLDivElement>(null);
  useGsapReveal(pageRef, []);

  return (
    <div
      ref={pageRef}
      className="bg-[#F7F8FC] dark:bg-[#0B1020] text-[#172033] dark:text-[#F8FAFC] py-16 lg:py-24"
    >
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 space-y-14">
        <section className="space-y-4">
          <div
            data-gsap="hero-stagger"
            className="text-xs font-mono uppercase tracking-[0.14em] text-[#7C3AED] dark:text-[#38BDF8]"
          >
            About MeshPilot
          </div>
          <h1
            data-gsap="hero-stagger"
            className="text-3xl sm:text-4xl lg:text-[48px] font-bold tracking-[-0.03em] leading-[1.08]"
          >
            Making Website Visibility Simpler
          </h1>
          <p
            data-gsap="hero-stagger"
            className="text-base sm:text-lg text-[#596579] dark:text-[#A7B1C5] leading-relaxed max-w-3xl"
          >
            MeshPilot is a web security diagnostics and infrastructure visibility SaaS platform built
            to unify website health checks, DNS inspection, TLS validation, redirect analysis, and
            network latency monitoring inside a single authenticated console.
          </p>
        </section>

        <section data-gsap="stagger-group" className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <MpCard data-gsap="stagger-item" className="p-6 sm:p-7 space-y-3 rounded-2xl">
            <h2 className="text-lg font-bold">Our Mission</h2>
            <p className="text-sm text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
              Give developers, website owners, agencies, and IT operators direct, dependable
              visibility into how their domains resolve, connect, encrypt, and perform without
              juggling scattered utilities.
            </p>
          </MpCard>

          <MpCard data-gsap="stagger-item" className="p-6 sm:p-7 space-y-3 rounded-2xl">
            <h2 className="text-lg font-bold">Our Vision</h2>
            <p className="text-sm text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
              Make disciplined website security hygiene and infrastructure diagnostics accessible,
              auditable, and fast enough to verify on every deployment and domain update.
            </p>
          </MpCard>
        </section>

        <section
          data-gsap="fade-up"
          className="rounded-2xl bg-white dark:bg-[#151F35] border border-[#E4E8F0] dark:border-[#293650] p-6 sm:p-8 space-y-5"
        >
          <div className="space-y-2">
            <h2 className="text-xl font-bold">Eight Integrated Diagnostic Tools</h2>
            <p className="text-sm text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
              Confirming a site launch or diagnosing an outage typically forces teams across
              disconnected lookup tools with no unified history. MeshPilot consolidates all eight
              core diagnostics alongside role-based access control and downloadable reports.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs">
            {DIAGNOSTIC_COVERAGE.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.label}
                  className="p-3.5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] flex items-center gap-2.5"
                >
                  <Icon className="w-4 h-4 text-[#7C3AED] dark:text-[#38BDF8] shrink-0" />
                  <span className="font-medium">{item.label}</span>
                </div>
              );
            })}
          </div>
        </section>

        <section className="space-y-6">
          <h2 data-gsap="fade-up" className="text-xl font-bold">
            Our Security &amp; Monitoring Principles
          </h2>
          <div data-gsap="stagger-group" className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {APPROACH_PILLARS.map((item, idx) => {
              const Icon = item.icon;
              return (
                <MpCard
                  key={item.title}
                  data-gsap="stagger-item"
                  interactive
                  className="p-6 space-y-3"
                >
                  <div className="w-10 h-10 rounded-lg bg-[#F0F2FA] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] flex items-center justify-center">
                    <Icon
                      className={`w-5 h-5 ${
                        idx % 2 === 0
                          ? 'text-[#7C3AED] dark:text-[#8B5CF6]'
                          : 'text-[#0284C7] dark:text-[#38BDF8]'
                      }`}
                    />
                  </div>
                  <h3 className="text-base font-semibold">{item.title}</h3>
                  <p className="text-sm text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
                    {item.description}
                  </p>
                </MpCard>
              );
            })}
          </div>
        </section>

        <section
          data-gsap="fade-up"
          className="rounded-2xl bg-[#10182B] text-white border border-[#293650] p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-5"
        >
          <div className="space-y-1.5">
            <h2 className="text-lg font-bold text-white">Explore MeshPilot in Practice</h2>
            <p className="text-xs text-[#A7B1C5]">
              Review all platform capabilities, check our architecture security controls, or reach
              our team directly.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <MpButton
              variant="primary"
              size="sm"
              onClick={() => onNavigate(user ? '/dashboard' : '/register')}
            >
              <span>{user ? 'Go to Dashboard' : 'Get Started Free'}</span>
              <ArrowRight className="w-4 h-4" />
            </MpButton>
            <button
              type="button"
              onClick={() => onNavigate('/features')}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#151F35] hover:bg-[#1B2740] text-white border border-[#293650] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Platform Features
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/contact')}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-transparent hover:bg-[#151F35] text-[#A7B1C5] hover:text-white border border-[#293650] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Contact Us
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
