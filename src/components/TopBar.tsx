import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Bell,
  ChevronDown,
  CreditCard,
  LogIn,
  LogOut,
  Megaphone,
  Menu,
  Receipt,
  Search,
  Settings,
  User,
} from 'lucide-react';
import { timestampToMillis } from '../lib/firestoreStore.ts';
import type {
  ActiveUserIdentity,
  AnnouncementRecord,
  EntitlementSnapshot,
  ScanRecord,
  ScanToolId,
} from '../shared/types.ts';
import { PremiumBadge } from './PremiumBadge.tsx';
import { SIDEBAR_NAV_ITEMS, TOOL_SPECS, type NavSectionId } from './navigationConfig.ts';
import {
  MpBadge,
  MpButton,
  MpDropdown,
  MpModal,
  MpSkeleton,
  SemanticBadge,
  ThemeToggleButton,
} from './ui/MonochromePrimitives.tsx';

interface TopBarProps {
  activeSection: NavSectionId;
  user: ActiveUserIdentity | null;
  entitlement?: EntitlementSnapshot | null;
  authLoading: boolean;
  announcements?: AnnouncementRecord[];
  scans?: ScanRecord[];
  onSignIn: () => void;
  onSignOut: () => void;
  onOpenMobileNav: () => void;
  onNavigateSection?: (id: NavSectionId) => void;
  onInspectScan?: (scan: ScanRecord) => void;
  onOpenSubscription?: () => void;
  onOpenBilling?: () => void;
  onOpenProfile?: () => void;
  onOpenSettings?: () => void;
}

export function TopBar({
  activeSection,
  user,
  entitlement = null,
  authLoading,
  announcements = [],
  scans = [],
  onSignIn,
  onSignOut,
  onOpenMobileNav,
  onNavigateSection,
  onInspectScan,
  onOpenSubscription,
  onOpenBilling,
  onOpenProfile,
  onOpenSettings,
}: TopBarProps) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const currentLabel =
    SIDEBAR_NAV_ITEMS.find((item) => item.id === activeSection)?.label ?? 'Overview';

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matchedNav = SIDEBAR_NAV_ITEMS.filter((item) => {
      if (!q) return true;
      const spec = TOOL_SPECS[item.id as ScanToolId];
      return (
        item.label.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q) ||
        (spec ? spec.description.toLowerCase().includes(q) : false)
      );
    }).slice(0, 8);

    const matchedScans = scans
      .filter((s) => {
        if (!q) return false;
        return (
          s.target.toLowerCase().includes(q) ||
          s.tool.toLowerCase().includes(q) ||
          s.summary.toLowerCase().includes(q)
        );
      })
      .slice(0, 5);

    return { matchedNav, matchedScans };
  }, [searchQuery, scans]);

  const jumpTo = (section: NavSectionId) => {
    if (onNavigateSection) {
      onNavigateSection(section);
    } else if (section === 'subscription') {
      onOpenSubscription?.();
    } else if (section === 'profile') {
      onOpenProfile?.();
    }
    setSearchOpen(false);
    setSearchQuery('');
  };

  return (
    <>
      <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 bg-white/90 dark:bg-[#0B1020]/90 backdrop-blur-md border-b border-[#E4E8F0] dark:border-[#293650] flex items-center justify-between gap-3 shrink-0 transition-colors">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileNav}
            aria-label="Open navigation menu"
            className="lg:hidden p-2 rounded-lg text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] transition-colors cursor-pointer"
          >
            <Menu className="w-5 h-5" />
          </button>

          <div className="flex items-center gap-2 text-sm min-w-0">
            <span className="text-[#8791A3] dark:text-[#75819A] whitespace-nowrap shrink-0 hidden sm:inline">
              MeshPilot
            </span>
            <span
              className="text-[#CBD5E1] dark:text-[#293650] hidden sm:inline"
              aria-hidden="true"
            >
              /
            </span>
            <h1 className="text-[#172033] dark:text-[#F8FAFC] font-semibold tracking-tight truncate">
              {currentLabel}
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          {/* Quick Search / Command Jump */}
          {user && (
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search scanners and scans"
              className="inline-flex items-center gap-2 h-9 px-2.5 sm:px-3 rounded-lg border border-[#E4E8F0] dark:border-[#293650] bg-[#F7F8FC] dark:bg-[#151F35] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] text-xs text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] transition-colors cursor-pointer"
            >
              <Search className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden md:inline">Search tools &amp; scans...</span>
              <kbd className="hidden lg:inline-flex px-1.5 py-0.5 text-[10px] font-mono rounded bg-white dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] text-[#8791A3] dark:text-[#75819A]">
                ⌘K
              </kbd>
            </button>
          )}

          {/* Notifications / Announcements */}
          {user && (
            <MpDropdown
              open={notifOpen}
              onOpenChange={setNotifOpen}
              align="right"
              widthClass="w-80"
              trigger={
                <button
                  type="button"
                  onClick={() => setNotifOpen((p) => !p)}
                  aria-label="Notifications and advisories"
                  className="relative w-9 h-9 rounded-lg border border-[#E4E8F0] dark:border-[#293650] bg-white dark:bg-[#151F35] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] flex items-center justify-center transition-colors cursor-pointer"
                >
                  <Bell className="w-4 h-4" />
                  {announcements.length > 0 && (
                    <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#7C3AED] dark:bg-[#8B5CF6] text-white text-[10px] font-mono font-bold flex items-center justify-center">
                      {Math.min(9, announcements.length)}
                    </span>
                  )}
                </button>
              }
            >
              <div className="p-3 border-b border-[#E4E8F0] dark:border-[#293650] flex items-center justify-between">
                <span className="text-xs font-semibold text-[#172033] dark:text-[#F8FAFC]">
                  System Advisories
                </span>
                <span className="text-[11px] font-mono text-[#8791A3] dark:text-[#75819A]">
                  {announcements.length} active
                </span>
              </div>
              <div className="max-h-72 overflow-y-auto divide-y divide-[#E4E8F0] dark:divide-[#293650]">
                {announcements.length === 0 ? (
                  <div className="p-4 text-center text-xs text-[#596579] dark:text-[#A7B1C5]">
                    No active platform advisories right now.
                  </div>
                ) : (
                  announcements.map((ann) => (
                    <div key={ann.id} className="p-3 space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#172033] dark:text-[#F8FAFC] flex items-center gap-1.5">
                          <Megaphone className="w-3.5 h-3.5 text-[#7C3AED] dark:text-[#38BDF8] shrink-0" />
                          {ann.title}
                        </span>
                        {ann.severity === 'critical' ? (
                          <SemanticBadge tone="critical" label="Critical" showIcon={false} />
                        ) : ann.severity === 'warning' ? (
                          <SemanticBadge tone="warning" label="Notice" showIcon={false} />
                        ) : null}
                      </div>
                      <p className="text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
                        {ann.message}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </MpDropdown>
          )}

          <ThemeToggleButton compact />

          {authLoading ? (
            <MpSkeleton className="h-9 w-28" />
          ) : user ? (
            <div className="flex items-center gap-2">
              {entitlement?.badge && (
                <button
                  type="button"
                  onClick={onOpenSubscription}
                  className="hidden sm:inline-flex cursor-pointer"
                >
                  <PremiumBadge badge={entitlement.badge} size="sm" />
                </button>
              )}

              <MpDropdown
                open={profileOpen}
                onOpenChange={setProfileOpen}
                align="right"
                widthClass="w-60"
                trigger={
                  <button
                    type="button"
                    onClick={() => setProfileOpen((p) => !p)}
                    className="inline-flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-lg border border-[#E4E8F0] dark:border-[#293650] bg-white dark:bg-[#151F35] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] transition-colors text-xs text-[#172033] dark:text-[#F8FAFC] cursor-pointer"
                  >
                    {user.photoURL ? (
                      <img
                        src={user.photoURL}
                        alt={user.displayName || 'Operator'}
                        referrerPolicy="no-referrer"
                        className="w-7 h-7 rounded-full border border-[#E4E8F0] dark:border-[#293650] object-cover shrink-0"
                      />
                    ) : (
                      <span className="w-7 h-7 rounded-full bg-[#7C3AED]/15 dark:bg-[#8B5CF6]/20 border border-[#7C3AED]/30 dark:border-[#8B5CF6]/35 flex items-center justify-center shrink-0">
                        <User className="w-3.5 h-3.5 text-[#7C3AED] dark:text-[#C4B5FD]" />
                      </span>
                    )}
                    <span className="hidden md:inline max-w-[130px] truncate font-medium">
                      {user.displayName || user.email}
                    </span>
                    <ChevronDown className="w-3.5 h-3.5 text-[#8791A3] dark:text-[#75819A]" />
                  </button>
                }
              >
                <div className="px-3.5 py-3 border-b border-[#E4E8F0] dark:border-[#293650] space-y-1">
                  <div className="text-xs font-semibold text-[#172033] dark:text-[#F8FAFC] truncate">
                    {user.displayName || 'MeshPilot Operator'}
                  </div>
                  <div className="text-[11px] font-mono text-[#596579] dark:text-[#A7B1C5] truncate">
                    {user.email}
                  </div>
                  {entitlement && (
                    <div className="pt-1">
                      <MpBadge tone="accent" className="text-[10px]">
                        {entitlement.plan.name} Plan
                      </MpBadge>
                    </div>
                  )}
                </div>

                <div className="p-1.5 space-y-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      onOpenProfile?.();
                    }}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[#172033] dark:text-[#F8FAFC] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] transition-colors cursor-pointer"
                  >
                    <User className="w-3.5 h-3.5 text-[#7C3AED] dark:text-[#8B5CF6]" />
                    <span>Profile</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      onOpenSubscription?.();
                    }}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[#172033] dark:text-[#F8FAFC] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] transition-colors cursor-pointer"
                  >
                    <CreditCard className="w-3.5 h-3.5 text-[#7C3AED] dark:text-[#8B5CF6]" />
                    <span>Subscription</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      if (onOpenBilling) onOpenBilling();
                      else onOpenSubscription?.();
                    }}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[#172033] dark:text-[#F8FAFC] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] transition-colors cursor-pointer"
                  >
                    <Receipt className="w-3.5 h-3.5 text-[#0284C7] dark:text-[#38BDF8]" />
                    <span>Billing &amp; Invoices</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      if (onOpenSettings) onOpenSettings();
                      else onNavigateSection?.('settings');
                    }}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[#172033] dark:text-[#F8FAFC] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] transition-colors cursor-pointer"
                  >
                    <Settings className="w-3.5 h-3.5 text-[#596579] dark:text-[#A7B1C5]" />
                    <span>Settings</span>
                  </button>
                </div>

                <div className="p-1.5 border-t border-[#E4E8F0] dark:border-[#293650]">
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      onSignOut();
                    }}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </MpDropdown>
            </div>
          ) : (
            <MpButton type="button" variant="primary" size="xs" onClick={onSignIn}>
              <LogIn className="w-3.5 h-3.5" />
              <span>Sign in</span>
            </MpButton>
          )}
        </div>
      </header>

      {/* Command Jump / Quick Search Modal */}
      <MpModal
        open={searchOpen}
        onClose={() => {
          setSearchOpen(false);
          setSearchQuery('');
        }}
        title="Quick Jump"
        subtitle="Jump directly to any diagnostic tool, workspace view, or saved scan"
        maxWidthClass="max-w-lg"
      >
        <div className="p-4 space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 text-[#8791A3] dark:text-[#75819A] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Type a scanner (DNS, TLS, Load Time) or scanned domain..."
              className="w-full pl-10 pr-4 py-2.5 text-sm rounded-lg bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] text-[#172033] dark:text-[#F8FAFC] placeholder:text-[#8791A3] dark:placeholder:text-[#75819A] focus:outline-none focus:border-[#7C3AED] dark:focus:border-[#8B5CF6]"
            />
          </div>

          <div className="space-y-3">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#8791A3] dark:text-[#75819A] px-2 pb-1.5">
                Workspace &amp; Tools
              </div>
              <div className="space-y-1">
                {searchResults.matchedNav.map((item) => {
                  const spec = TOOL_SPECS[item.id as ScanToolId];
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => jumpTo(item.id)}
                      className="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-left text-xs hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[#172033] dark:text-[#F8FAFC]">
                          {item.label}
                        </div>
                        {spec && (
                          <div className="text-[11px] text-[#596579] dark:text-[#A7B1C5] truncate">
                            {spec.description}
                          </div>
                        )}
                      </div>
                      <ArrowRight className="w-3.5 h-3.5 text-[#7C3AED] dark:text-[#38BDF8] shrink-0" />
                    </button>
                  );
                })}
              </div>
            </div>

            {searchResults.matchedScans.length > 0 && (
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#8791A3] dark:text-[#75819A] px-2 pb-1.5">
                  Matching Scan Records
                </div>
                <div className="space-y-1">
                  {searchResults.matchedScans.map((scan) => {
                    const ts = timestampToMillis(scan.createdAt);
                    return (
                      <button
                        key={scan.id}
                        type="button"
                        onClick={() => {
                          setSearchOpen(false);
                          setSearchQuery('');
                          onInspectScan?.(scan);
                        }}
                        className="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-left text-xs hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] transition-colors cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="font-mono font-semibold text-[#172033] dark:text-[#F8FAFC] truncate">
                            {scan.target}
                          </div>
                          <div className="text-[11px] text-[#596579] dark:text-[#A7B1C5]">
                            {TOOL_SPECS[scan.tool]?.title ?? scan.tool} ·{' '}
                            {ts ? new Date(ts).toLocaleDateString() : 'Recent'}
                          </div>
                        </div>
                        <span className="font-mono text-[11px] text-[#7C3AED] dark:text-[#38BDF8] shrink-0">
                          {scan.durationMs} ms
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </MpModal>
    </>
  );
}
