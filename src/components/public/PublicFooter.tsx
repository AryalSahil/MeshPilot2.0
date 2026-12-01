import React from 'react';
import type { PublicRoute } from './publicTypes.ts';

interface PublicFooterProps {
  onNavigate: (route: PublicRoute) => void;
}

const FOOTER_COLUMNS: Array<{
  heading: string;
  links: Array<{ label: string; route: PublicRoute }>;
}> = [
  {
    heading: 'Product',
    links: [
      { label: 'Features', route: '/features' },
      { label: 'Pricing', route: '/pricing' },
      { label: 'Solutions', route: '/solutions' },
      { label: 'Documentation', route: '/docs' },
    ],
  },
  {
    heading: 'Company',
    links: [
      { label: 'About', route: '/about' },
      { label: 'Contact', route: '/contact' },
    ],
  },
  {
    heading: 'Resources',
    links: [
      { label: 'Help Centre', route: '/help' },
      { label: 'FAQ', route: '/faq' },
      { label: 'Support', route: '/support' },
    ],
  },
  {
    heading: 'Legal',
    links: [
      { label: 'Privacy Policy', route: '/privacy' },
      { label: 'Terms & Conditions', route: '/terms' },
      { label: 'Cookie Policy', route: '/cookies' },
    ],
  },
];

export function PublicFooter({ onNavigate }: PublicFooterProps) {
  return (
    <footer className="bg-[#0C1322] border-t border-slate-800/80">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16">
        <div className="grid grid-cols-1 lg:grid-cols-6 gap-10">
          <div className="lg:col-span-2 space-y-4">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="inline-flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-lg"
            >
              <div className="w-8 h-8 rounded-lg bg-black border border-slate-700/80 overflow-hidden flex items-center justify-center shrink-0">
                <img
                  src="/assets/aistudio/logo-128_8b9eedd3.png"
                  alt="MeshPilot logo"
                  className="w-full h-full object-cover"
                />
              </div>
              <span className="text-base font-semibold tracking-tight text-slate-100">
                MeshPilot
              </span>
            </button>
            <div className="text-xs font-mono text-emerald-400">
              Monitor. Secure. Optimize.
            </div>
            <p className="text-sm text-slate-400 leading-relaxed max-w-sm">
              Unified website monitoring, DNS diagnostics, TLS verification, and network telemetry
              built for infrastructure teams and website operators.
            </p>
          </div>

          <div className="lg:col-span-4 grid grid-cols-2 sm:grid-cols-4 gap-8">
            {FOOTER_COLUMNS.map((col) => (
              <div key={col.heading} className="space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  {col.heading}
                </h3>
                <ul className="space-y-2.5">
                  {col.links.map((link) => (
                    <li key={link.label}>
                      <button
                        type="button"
                        onClick={() => onNavigate(link.route)}
                        className="text-sm text-slate-400 hover:text-emerald-400 transition-colors text-left"
                      >
                        {link.label}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-12 pt-8 border-t border-slate-800/80 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500">
          <div>© {new Date().getFullYear()} MeshPilot. All rights reserved.</div>
          <div className="flex flex-wrap items-center gap-4">
            <span>Authenticated security diagnostics · Private SSRF-hardened execution</span>
            <button
              type="button"
              onClick={() => onNavigate('/admin/login')}
              className="text-slate-400 hover:text-emerald-400 transition-colors"
            >
              Admin Portal
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}
