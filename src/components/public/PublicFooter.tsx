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
    <footer className="bg-white border-t border-[#E5E5E5]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 lg:py-16">
        <div className="grid grid-cols-1 lg:grid-cols-6 gap-10">
          <div className="lg:col-span-2 space-y-4">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="inline-flex items-center gap-2.5 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black rounded-lg"
            >
              <div className="w-8 h-8 rounded-lg bg-black border border-black overflow-hidden flex items-center justify-center shrink-0">
                <img
                  src="/assets/aistudio/logo-128_8b9eedd3.png"
                  alt="MeshPilot"
                  className="w-full h-full object-cover grayscale contrast-125"
                />
              </div>
              <span className="text-base font-bold tracking-tight text-black">MeshPilot</span>
            </button>
            <div className="text-xs font-medium text-[#111111]">
              Complete Visibility. Smarter Website Security.
            </div>
            <p className="text-sm text-[#666666] leading-relaxed max-w-sm">
              Unified website monitoring, DNS diagnostics, TLS certificate verification, and network
              telemetry engineered for infrastructure teams and website operators.
            </p>
          </div>

          <div className="lg:col-span-4 grid grid-cols-2 sm:grid-cols-4 gap-8">
            {FOOTER_COLUMNS.map((col) => (
              <div key={col.heading} className="space-y-3">
                <h3 className="text-xs font-semibold text-[#111111]">{col.heading}</h3>
                <ul className="space-y-2.5">
                  {col.links.map((link) => (
                    <li key={link.label}>
                      <button
                        type="button"
                        onClick={() => onNavigate(link.route)}
                        className="text-sm text-[#666666] hover:text-black transition-colors text-left cursor-pointer"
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

        <div className="mt-12 pt-8 border-t border-[#E5E5E5] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#888888]">
          <div>© {new Date().getFullYear()} MeshPilot. All rights reserved.</div>
          <div className="flex flex-wrap items-center gap-5">
            <span>Authenticated diagnostics · SSRF-hardened execution</span>
            <button
              type="button"
              onClick={() => onNavigate('/status')}
              className="text-[#666666] hover:text-black transition-colors cursor-pointer"
            >
              System Status
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/admin/login')}
              className="text-[#666666] hover:text-black transition-colors cursor-pointer"
            >
              Admin Portal
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}
