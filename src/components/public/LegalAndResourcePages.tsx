import React from 'react';
import { ArrowRight } from 'lucide-react';
import { usePageSeo } from '../../lib/usePageSeo.ts';
import { DOCUMENTATION_FAQS } from './DocumentationPage.tsx';
import type { PublicRoute } from './publicTypes.ts';

interface LegalAndResourcePagesProps {
  route: '/privacy' | '/terms' | '/cookies' | '/support' | '/help' | '/faq';
  onNavigate: (route: PublicRoute) => void;
}

export function LegalAndResourcePages({ route, onNavigate }: LegalAndResourcePagesProps) {
  const titles: Record<LegalAndResourcePagesProps['route'], { title: string; desc: string }> = {
    '/privacy': {
      title: 'Privacy Policy – MeshPilot',
      desc: 'How MeshPilot handles account authentication, scan records, and contact submissions.',
    },
    '/terms': {
      title: 'Terms & Conditions – MeshPilot',
      desc: 'Acceptable use, authorized scanning rules, and platform conditions for MeshPilot.',
    },
    '/cookies': {
      title: 'Cookie Policy – MeshPilot',
      desc: 'Information about essential browser storage and authentication session tokens used by MeshPilot.',
    },
    '/support': {
      title: 'Support – MeshPilot',
      desc: 'Access MeshPilot diagnostic guides, troubleshooting steps, and direct contact channels.',
    },
    '/help': {
      title: 'Help Centre – MeshPilot',
      desc: 'Quick references for running scans, managing authorized targets, and inspecting outputs.',
    },
    '/faq': {
      title: 'FAQ – MeshPilot',
      desc: 'Answers to common questions about MeshPilot security diagnostics and account storage.',
    },
  };

  usePageSeo({
    title: titles[route].title,
    description: titles[route].desc,
  });

  return (
    <div className="bg-[#090E1A] text-slate-100 py-14 lg:py-20">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        {route === '/privacy' && (
          <>
            <div className="space-y-3 border-b border-slate-800/80 pb-6">
              <div className="text-xs font-mono uppercase tracking-wider text-emerald-400">
                Legal
              </div>
              <h1 className="text-3xl font-bold text-slate-50">Privacy Policy</h1>
              <p className="text-sm text-slate-400">
                MeshPilot collects only the account and diagnostic data required to operate your
                private monitoring workspace.
              </p>
            </div>
            <div className="space-y-6 text-sm text-slate-300 leading-relaxed">
              <section className="space-y-2">
                <h2 className="text-base font-semibold text-slate-100">1. Account Data</h2>
                <p>
                  When you sign in via Google Authentication, MeshPilot stores your user ID,
                  display name, email address, and profile timestamps in Firestore to isolate your
                  workspace records.
                </p>
              </section>
              <section className="space-y-2">
                <h2 className="text-base font-semibold text-slate-100">
                  2. Diagnostic & Contact Records
                </h2>
                <p>
                  Executed scans, authorized targets, and optional posture analyses are scoped to
                  your authenticated account. Messages submitted through the Contact form are
                  stored in Firestore solely for inquiry follow-up.
                </p>
              </section>
              <section className="space-y-2">
                <h2 className="text-base font-semibold text-slate-100">3. API Key Isolation</h2>
                <p>
                  External diagnostic provider credentials remain exclusively on the backend server
                  and are never exposed to client browsers.
                </p>
              </section>
            </div>
          </>
        )}

        {route === '/terms' && (
          <>
            <div className="space-y-3 border-b border-slate-800/80 pb-6">
              <div className="text-xs font-mono uppercase tracking-wider text-emerald-400">
                Legal
              </div>
              <h1 className="text-3xl font-bold text-slate-50">Terms & Conditions</h1>
              <p className="text-sm text-slate-400">
                Conditions governing responsible network diagnostics and website monitoring on
                MeshPilot.
              </p>
            </div>
            <div className="space-y-6 text-sm text-slate-300 leading-relaxed">
              <section className="space-y-2">
                <h2 className="text-base font-semibold text-slate-100">
                  1. Authorized Testing Only
                </h2>
                <p>
                  You must own or hold explicit permission to scan any target submitted to
                  MeshPilot, particularly when executing the Open Port Scanner.
                </p>
              </section>
              <section className="space-y-2">
                <h2 className="text-base font-semibold text-slate-100">
                  2. Rate Limits & Network Safeguards
                </h2>
                <p>
                  Automated abuse, attempts to bypass SSRF private-network blocking, or excessive
                  scanning beyond platform rate limits are prohibited.
                </p>
              </section>
              <section className="space-y-2">
                <h2 className="text-base font-semibold text-slate-100">
                  3. Plan Specifications
                </h2>
                <p>
                  Listed plan tiers and scan quotas are subject to configuration updates managed in
                  the platform database.
                </p>
              </section>
            </div>
          </>
        )}

        {route === '/cookies' && (
          <>
            <div className="space-y-3 border-b border-slate-800/80 pb-6">
              <div className="text-xs font-mono uppercase tracking-wider text-emerald-400">
                Legal
              </div>
              <h1 className="text-3xl font-bold text-slate-50">Cookie Policy</h1>
              <p className="text-sm text-slate-400">
                MeshPilot relies on essential browser storage strictly for authentication state.
              </p>
            </div>
            <div className="space-y-6 text-sm text-slate-300 leading-relaxed">
              <section className="space-y-2">
                <h2 className="text-base font-semibold text-slate-100">
                  Essential Session Storage
                </h2>
                <p>
                  Firebase Authentication stores session tokens locally in your browser so your
                  authenticated dashboard remains signed in across reloads and API requests can be
                  verified securely.
                </p>
              </section>
              <section className="space-y-2">
                <h2 className="text-base font-semibold text-slate-100">No Ad Tracking</h2>
                <p>
                  MeshPilot does not deploy third-party advertising cookies or cross-site ad
                  trackers.
                </p>
              </section>
            </div>
          </>
        )}

        {(route === '/support' || route === '/help') && (
          <>
            <div className="space-y-3 border-b border-slate-800/80 pb-6">
              <div className="text-xs font-mono uppercase tracking-wider text-blue-400">
                Resources
              </div>
              <h1 className="text-3xl font-bold text-slate-50">
                {route === '/support' ? 'MeshPilot Support' : 'Help Centre'}
              </h1>
              <p className="text-sm text-slate-400">
                Guidance for workspace setup, live API diagnostics, and direct technical inquiries.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="p-6 rounded-xl bg-[#111827] border border-slate-800/90 space-y-3">
                <h2 className="text-base font-semibold text-slate-100">Tool Documentation</h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Review input formats and telemetry field definitions for DNS Records, Site Status,
                  Redirect Check, Broken Link Check, Open Port Scanner, TLS Scan, Ping, and Load
                  Time.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('/docs')}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400 hover:text-emerald-300"
                >
                  <span>Open Documentation</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="p-6 rounded-xl bg-[#111827] border border-slate-800/90 space-y-3">
                <h2 className="text-base font-semibold text-slate-100">Submit an Inquiry</h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Need help with an account issue or want to discuss custom monitoring quotas? Send
                  us a direct inquiry via the contact form.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('/contact')}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400 hover:text-emerald-300"
                >
                  <span>Contact Support</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </>
        )}

        {route === '/faq' && (
          <>
            <div className="space-y-3 border-b border-slate-800/80 pb-6">
              <div className="text-xs font-mono uppercase tracking-wider text-blue-400">
                Resources
              </div>
              <h1 className="text-3xl font-bold text-slate-50">Frequently Asked Questions</h1>
            </div>
            <div className="space-y-4">
              {DOCUMENTATION_FAQS.map((item) => (
                <div
                  key={item.question}
                  className="p-5 rounded-xl bg-[#111827] border border-slate-800/90 space-y-2"
                >
                  <h2 className="text-sm font-semibold text-slate-100">{item.question}</h2>
                  <p className="text-xs text-slate-400 leading-relaxed">{item.answer}</p>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
