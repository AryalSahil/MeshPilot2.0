import React from 'react';
import { LogIn, LogOut, Menu, User } from 'lucide-react';
import type { ActiveUserIdentity, EntitlementSnapshot } from '../shared/types.ts';
import { PremiumBadge } from './PremiumBadge.tsx';
import { SIDEBAR_NAV_ITEMS, type NavSectionId } from './navigationConfig.ts';
import { MpButton, MpSkeleton } from './ui/MonochromePrimitives.tsx';

interface TopBarProps {
  activeSection: NavSectionId;
  user: ActiveUserIdentity | null;
  entitlement?: EntitlementSnapshot | null;
  authLoading: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  onOpenMobileNav: () => void;
  onOpenSubscription?: () => void;
  onOpenProfile?: () => void;
}

export function TopBar({
  activeSection,
  user,
  entitlement = null,
  authLoading,
  onSignIn,
  onSignOut,
  onOpenMobileNav,
  onOpenSubscription,
  onOpenProfile,
}: TopBarProps) {
  const currentLabel =
    SIDEBAR_NAV_ITEMS.find((item) => item.id === activeSection)?.label ?? 'Overview';

  return (
    <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 bg-white/95 backdrop-blur-sm border-b border-[#E5E5E5] flex items-center justify-between gap-4 shrink-0">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileNav}
          aria-label="Open navigation menu"
          className="lg:hidden p-2 rounded-lg text-[#666666] hover:text-black hover:bg-[#F7F7F7] transition-colors cursor-pointer"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-2 text-sm min-w-0">
          <span className="text-[#888888] whitespace-nowrap shrink-0 hidden sm:inline">
            MeshPilot
          </span>
          <span className="text-[#CCCCCC] hidden sm:inline" aria-hidden="true">
            /
          </span>
          <h1 className="text-[#111111] font-semibold tracking-tight truncate">{currentLabel}</h1>
        </div>
      </div>

      <div className="flex items-center gap-3 shrink-0">
        {authLoading ? (
          <MpSkeleton className="h-8 w-28" />
        ) : user ? (
          <div className="flex items-center gap-2.5 sm:gap-3">
            {entitlement?.badge && (
              <button
                type="button"
                onClick={onOpenSubscription}
                className="hidden sm:inline-flex cursor-pointer"
              >
                <PremiumBadge badge={entitlement.badge} size="sm" />
              </button>
            )}
            <button
              type="button"
              onClick={onOpenProfile}
              title="Open Profile"
              className="inline-flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-[#F7F7F7] border border-transparent hover:border-[#E5E5E5] transition-colors text-xs text-[#111111] cursor-pointer"
            >
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'Operator'}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded-full border border-[#E5E5E5] object-cover shrink-0 grayscale"
                />
              ) : (
                <span className="w-7 h-7 rounded-full bg-[#F7F7F7] border border-[#E5E5E5] flex items-center justify-center shrink-0">
                  <User className="w-3.5 h-3.5 text-[#111111]" />
                </span>
              )}
              <span className="hidden md:inline max-w-[160px] truncate text-[#111111] font-medium">
                {user.displayName || user.email}
              </span>
            </button>
            <MpButton type="button" variant="outline" size="xs" onClick={onSignOut}>
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </MpButton>
          </div>
        ) : (
          <MpButton type="button" variant="primary" size="xs" onClick={onSignIn}>
            <LogIn className="w-3.5 h-3.5" />
            <span>Sign in</span>
          </MpButton>
        )}
      </div>
    </header>
  );
}
