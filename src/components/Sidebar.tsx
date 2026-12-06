import React, { useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  FileText,
  Globe,
  History,
  LayoutDashboard,
  Link2Off,
  Lock,
  Radar,
  Receipt,
  Route,
  Settings,
  Signal,
  User,
  X,
} from 'lucide-react';
import type { EntitlementSnapshot, ScanToolId } from '../shared/types.ts';
import { SIDEBAR_NAV_ITEMS, type NavSectionId } from './navigationConfig.ts';

interface SidebarProps {
  activeSection: NavSectionId;
  onSelect: (id: NavSectionId) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  entitlement?: EntitlementSnapshot | null;
  onGoPublic?: () => void;
}

const ICONS: Record<NavSectionId, React.ComponentType<{ className?: string }>> = {
  overview: LayoutDashboard,
  dns: Globe,
  status: Activity,
  redirect: Route,
  brokenlink: Link2Off,
  openport: Radar,
  tls: Lock,
  ping: Signal,
  loadtime: Clock,
  reports: FileText,
  history: History,
  subscription: CreditCard,
  billing: Receipt,
  profile: User,
  settings: Settings,
};

export function Sidebar({
  activeSection,
  onSelect,
  mobileOpen,
  onCloseMobile,
  entitlement = null,
  onGoPublic,
}: SidebarProps) {
  const [collapsed, setCollapsed] = useState(false);

  const groups: Array<{ key: 'core' | 'tools' | 'system'; heading: string }> = [
    { key: 'core', heading: 'Workspace' },
    { key: 'tools', heading: 'Diagnostic Scanners' },
    { key: 'system', heading: 'Account & Billing' },
  ];

  const renderNav = (isMobileDrawer: boolean) => {
    const isMini = collapsed && !isMobileDrawer;

    return (
      <div
        className={`flex flex-col h-full bg-white dark:bg-[#10182B] border-r border-[#E4E8F0] dark:border-[#293650] transition-[width] duration-200 ${
          isMini ? 'w-[76px]' : 'w-64'
        }`}
      >
        <div
          className={`h-16 flex items-center justify-between border-b border-[#E4E8F0] dark:border-[#293650] shrink-0 ${
            isMini ? 'px-3.5' : 'px-5'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              onSelect('overview');
              onCloseMobile();
            }}
            className="flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED] dark:focus-visible:ring-[#8B5CF6] rounded-md cursor-pointer"
          >
            <div className="w-8 h-8 rounded-lg bg-[#10182B] border border-[#293650] overflow-hidden flex items-center justify-center shrink-0">
              <img
                src="/assets/aistudio/logo-128_8b9eedd3.png"
                alt="MeshPilot logo"
                className="w-full h-full object-cover"
              />
            </div>
            {!isMini && (
              <span className="text-base font-bold tracking-tight text-[#172033] dark:text-[#F8FAFC] whitespace-nowrap">
                MeshPilot
              </span>
            )}
          </button>

          {isMobileDrawer ? (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
              className="lg:hidden p-2 text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] rounded-md cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setCollapsed((v) => !v)}
              aria-label={isMini ? 'Expand sidebar' : 'Collapse sidebar'}
              title={isMini ? 'Expand sidebar' : 'Collapse sidebar'}
              className="hidden lg:inline-flex p-1.5 text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] rounded-md transition-colors cursor-pointer"
            >
              {isMini ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
            </button>
          )}
        </div>

        <nav aria-label="Primary Navigation" className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
          {groups.map((group) => {
            const items = SIDEBAR_NAV_ITEMS.filter((item) => item.group === group.key);
            return (
              <div key={group.key} className="space-y-1">
                {!isMini && (
                  <div className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#8791A3] dark:text-[#75819A]">
                    {group.heading}
                  </div>
                )}
                {items.map((item) => {
                  const Icon = ICONS[item.id];
                  const isActive = activeSection === item.id;
                  const isLockedTool =
                    Boolean(entitlement) &&
                    group.key === 'tools' &&
                    !entitlement!.toolsAllowed.includes(item.id as ScanToolId);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={isMini ? item.label : undefined}
                      onClick={() => {
                        onSelect(item.id);
                        onCloseMobile();
                      }}
                      className={`w-full flex items-center ${
                        isMini ? 'justify-center px-2.5' : 'justify-between px-3'
                      } gap-2 py-2.5 text-sm font-medium rounded-lg transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED] dark:focus-visible:ring-[#8B5CF6] ${
                        isActive
                          ? 'bg-[#7C3AED] dark:bg-[#8B5CF6] text-white shadow-[0_4px_14px_rgba(124,58,237,0.28)]'
                          : 'text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740]'
                      }`}
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            isActive
                              ? 'text-white'
                              : 'text-[#8791A3] dark:text-[#75819A]'
                          }`}
                        />
                        {!isMini && <span className="truncate">{item.label}</span>}
                      </span>
                      {!isMini && isLockedTool && (
                        <Lock
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isActive ? 'text-white/80' : 'text-[#8791A3] dark:text-[#75819A]'
                          }`}
                          aria-label="Requires plan upgrade"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        <div className="px-3 py-3.5 border-t border-[#E4E8F0] dark:border-[#293650] space-y-2.5">
          {!isMini && entitlement && (
            <div className="px-3 py-2.5 rounded-xl bg-[#F7F8FC] dark:bg-[#151F35] border border-[#E4E8F0] dark:border-[#293650] space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-[#172033] dark:text-[#F8FAFC] truncate">
                  {entitlement.plan.name}
                </span>
                <span className="font-mono text-[#7C3AED] dark:text-[#38BDF8] tabular-nums">
                  {entitlement.usage.totalScans}/{entitlement.features.monthlyScanLimit}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-[#E4E8F0] dark:bg-[#1B2740] overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#7C3AED] to-[#38BDF8] transition-all duration-300"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round(
                        (entitlement.usage.totalScans /
                          Math.max(1, entitlement.features.monthlyScanLimit)) *
                          100
                      )
                    )}%`,
                  }}
                />
              </div>
            </div>
          )}

          {onGoPublic && (
            <button
              type="button"
              title="Back to Public Website"
              onClick={() => {
                onCloseMobile();
                onGoPublic();
              }}
              className={`w-full flex items-center ${
                isMini ? 'justify-center px-2' : 'gap-2 px-3'
              } py-2 text-xs font-medium text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] rounded-lg transition-colors cursor-pointer`}
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
              {!isMini && <span>Back to Website</span>}
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      <aside className="hidden lg:block shrink-0 sticky top-0 h-screen">{renderNav(false)}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#0B1020]/70 backdrop-blur-[2px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{renderNav(true)}</div>
        </div>
      )}
    </>
  );
}
