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
      { label: 'Platform & Features', route: '/features' },
      { label: 'Solutions', route: '/solutions' },
      { label: 'Pricing', route: '/pricing' },
      { label: 'Documentation', route: '/documentation' },
      { label: 'API Documentation', route: '/documentation#api' },
      { label: 'Changelog', route: '/changelog' },
    ],
  },
  {
    heading: 'Resources',
    links: [
      { label: 'Blog', route: '/blog' },
      { label: 'Guides & Tutorials', route: '/guides' },
      { label: 'Help Centre', route: '/help' },
      { label: 'System Status', route: '/status' },
    ],
  },
  {
    heading: 'Company',
    links: [
      { label: 'About Us', route: '/about' },
      { label: 'Careers', route: '/careers' },
      { label: 'Partner Program', route: '/partners' },
      { label: 'Security', route: '/security' },
      { label: 'Contact Us', route: '/contact' },
    ],
  },
  {
    heading: 'Legal',
    links: [
      { label: 'Privacy Policy', route: '/privacy' },
      { label: 'Terms & Conditions', route: '/terms' },
      { label: 'Cookie Policy', route: '/cookies' },
      { label: 'Acceptable Use Policy', route: '/acceptable-use' },
      { label: 'Data Processing Policy', route: '/data-processing' },
    ],
  },
];

export function PublicFooter({ onNavigate }: PublicFooterProps) {
  return (
    <footer className="bg-white dark:bg-[#0B1020] border-t border-[#E4E8F0] dark:border-[#293650] transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 lg:py-16">
        <div className="grid grid-cols-1 lg:grid-cols-6 gap-10">
          <div className="lg:col-span-2 space-y-4">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="inline-flex items-center gap-2.5 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED] dark:focus-visible:ring-[#8B5CF6] rounded-lg"
            >
              <div className="w-8 h-8 rounded-lg bg-[#10182B] dark:bg-[#151F35] border border-[#293650] overflow-hidden flex items-center justify-center shrink-0">
                <img
                  src="/assets/aistudio/logo-128_8b9eedd3.png"
                  alt="MeshPilot"
                  className="w-full h-full object-cover"
                />
              </div>
              <span className="text-base font-bold tracking-tight text-[#172033] dark:text-[#F8FAFC]">
                MeshPilot
              </span>
            </button>
            <div className="text-xs font-medium text-[#7C3AED] dark:text-[#8B5CF6]">
              Complete Visibility. Smarter Website Security.
            </div>
            <p className="text-sm text-[#596579] dark:text-[#A7B1C5] leading-relaxed max-w-sm">
              Unified website monitoring, DNS diagnostics, TLS certificate verification, and network
              telemetry engineered for infrastructure teams and website operators.
            </p>
          </div>

          <div className="lg:col-span-4 grid grid-cols-2 sm:grid-cols-4 gap-8">
            {FOOTER_COLUMNS.map((col) => (
              <div key={col.heading} className="space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#172033] dark:text-[#F8FAFC]">
                  {col.heading}
                </h3>
                <ul className="space-y-2.5">
                  {col.links.map((link) => (
                    <li key={link.label}>
                      <button
                        type="button"
                        onClick={() => onNavigate(link.route)}
                        className="text-sm text-[#596579] dark:text-[#A7B1C5] hover:text-[#7C3AED] dark:hover:text-[#38BDF8] transition-colors text-left cursor-pointer"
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

        <div className="mt-12 pt-8 border-t border-[#E4E8F0] dark:border-[#293650] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#8791A3] dark:text-[#75819A]">
          <div>© {new Date().getFullYear()} MeshPilot. All rights reserved.</div>
          <div className="flex flex-wrap items-center gap-5">
            <span>Authenticated diagnostics · SSRF-hardened execution</span>
            <button
              type="button"
              onClick={() => onNavigate('/status')}
              className="text-[#596579] dark:text-[#A7B1C5] hover:text-[#7C3AED] dark:hover:text-[#38BDF8] transition-colors cursor-pointer"
            >
              System Status
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/admin/login')}
              className="text-[#596579] dark:text-[#A7B1C5] hover:text-[#7C3AED] dark:hover:text-[#38BDF8] transition-colors cursor-pointer"
            >
              Admin Portal
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}
