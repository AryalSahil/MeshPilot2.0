import React, { useState } from 'react';
import { ArrowRight, LayoutDashboard, Menu, X } from 'lucide-react';
import type { ActiveUserIdentity } from '../../shared/types.ts';
import type { PublicRoute } from './publicTypes.ts';

interface PublicNavbarProps {
  currentRoute: PublicRoute;
  user: ActiveUserIdentity | null;
  onNavigate: (route: PublicRoute) => void;
}

const NAV_LINKS: Array<{ route: PublicRoute; label: string }> = [
  { route: '/', label: 'Home' },
  { route: '/features', label: 'Features' },
  { route: '/solutions', label: 'Solutions' },
  { route: '/pricing', label: 'Pricing' },
  { route: '/docs', label: 'Documentation' },
  { route: '/about', label: 'About' },
  { route: '/contact', label: 'Contact' },
];

export function PublicNavbar({ currentRoute, user, onNavigate }: PublicNavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLink = (route: PublicRoute) => {
    setMobileOpen(false);
    onNavigate(route);
  };

  return (
    <header className="sticky top-0 z-40 bg-[#090E1A]/90 backdrop-blur-md border-b border-slate-800/80">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => handleLink('/')}
          className="flex items-center gap-2.5 text-left shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-lg"
        >
          <div className="w-8 h-8 rounded-lg bg-black border border-slate-700/80 overflow-hidden flex items-center justify-center shrink-0">
            <img
              src="/assets/aistudio/logo-128_8b9eedd3.png"
              alt="MeshPilot logo"
              className="w-full h-full object-cover"
            />
          </div>
          <span className="text-base font-semibold tracking-tight text-slate-100 whitespace-nowrap">
            MeshPilot
          </span>
        </button>

        <nav aria-label="Public Website Navigation" className="hidden lg:flex items-center gap-1">
          {NAV_LINKS.map((item) => {
            const active =
              currentRoute === item.route ||
              (item.route === '/docs' && currentRoute === '/documentation');
            return (
              <button
                key={item.route}
                type="button"
                onClick={() => handleLink(item.route)}
                className={`px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                  active
                    ? 'text-emerald-400 bg-emerald-500/10'
                    : 'text-slate-300 hover:text-slate-100 hover:bg-slate-800/50'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="hidden lg:flex items-center gap-2.5 shrink-0">
          {user ? (
            <button
              type="button"
              onClick={() => handleLink('/dashboard')}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap shrink-0"
            >
              <LayoutDashboard className="w-4 h-4" />
              <span>Dashboard</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => handleLink('/login')}
                className="px-3.5 py-2 text-sm font-medium text-slate-200 hover:text-white hover:bg-slate-800/70 rounded-lg border border-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                Login
              </button>
              <button
                type="button"
                onClick={() => handleLink('/register')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap shrink-0"
              >
                <span>Get Started</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
          className="lg:hidden p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800/70 transition-colors"
        >
          {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {mobileOpen && (
        <div className="lg:hidden border-t border-slate-800/80 bg-[#0C1322] px-4 py-4 space-y-2">
          <div className="grid grid-cols-1 gap-1">
            {NAV_LINKS.map((item) => {
              const active =
                currentRoute === item.route ||
                (item.route === '/docs' && currentRoute === '/documentation');
              return (
                <button
                  key={item.route}
                  type="button"
                  onClick={() => handleLink(item.route)}
                  className={`w-full text-left px-3 py-2.5 text-sm font-medium rounded-lg transition-colors ${
                    active
                      ? 'text-emerald-400 bg-emerald-500/10 border border-emerald-500/20'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800/50'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
          <div className="pt-3 border-t border-slate-800/80 flex flex-col sm:flex-row gap-2">
            {user ? (
              <button
                type="button"
                onClick={() => handleLink('/dashboard')}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white"
              >
                <LayoutDashboard className="w-4 h-4" />
                <span>Open Dashboard</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => handleLink('/login')}
                  className="w-full px-4 py-2.5 text-sm font-medium rounded-lg border border-slate-700 text-slate-200 hover:bg-slate-800"
                >
                  Login
                </button>
                <button
                  type="button"
                  onClick={() => handleLink('/register')}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white"
                >
                  <span>Get Started</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
