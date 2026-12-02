import React from 'react';
import { LogIn, LogOut, Menu } from 'lucide-react';
import type { ActiveUserIdentity } from '../shared/types.ts';
import { SIDEBAR_NAV_ITEMS, type NavSectionId } from './navigationConfig.ts';

interface TopBarProps {
  activeSection: NavSectionId;
  user: ActiveUserIdentity | null;
  authLoading: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  onOpenMobileNav: () => void;
}

export function TopBar({
  activeSection,
  user,
  authLoading,
  onSignIn,
  onSignOut,
  onOpenMobileNav,
}: TopBarProps) {
  const currentLabel =
    SIDEBAR_NAV_ITEMS.find((item) => item.id === activeSection)?.label ?? 'Overview';

  return (
    <header className="h-16 px-4 sm:px-6 bg-[#0C1322]/90 backdrop-blur-sm border-b border-slate-800/80 flex items-center justify-between gap-4 shrink-0">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileNav}
          aria-label="Open navigation menu"
          className="lg:hidden p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 transition-colors"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-2 text-sm min-w-0">
          <span className="text-slate-500 whitespace-nowrap shrink-0 hidden sm:inline">
            MeshPilot
          </span>
          <span className="text-slate-600 hidden sm:inline" aria-hidden="true">
            /
          </span>
          <h1 className="text-slate-100 font-semibold truncate">{currentLabel}</h1>
        </div>
      </div>

      <div className="flex items-center gap-3 shrink-0">
        {authLoading ? (
          <div className="h-8 w-28 rounded-lg bg-slate-800/70 animate-pulse" />
        ) : user ? (
          <div className="flex items-center gap-3">
            <div className="hidden md:flex items-center gap-2 text-xs text-slate-400">
              {user.photoURL && (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'Operator'}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded-full border border-slate-700 object-cover"
                />
              )}
              <span className="max-w-[180px] truncate text-slate-300 font-medium">
                {user.displayName || user.email}
              </span>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-300 bg-slate-800/70 hover:bg-slate-800 border border-slate-700/80 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onSignIn}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>Sign in with Google</span>
          </button>
        )}
      </div>
    </header>
  );
}
