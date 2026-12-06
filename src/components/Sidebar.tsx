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
    { key: 'system', heading: 'Account & Operations' },
  ];

  const renderNav = (isMobileDrawer: boolean) => {
    const isMini = collapsed && !isMobileDrawer;

    return (
      <div
        className={`flex flex-col h-full bg-white border-r border-[#E5E5E5] transition-[width] duration-200 ${
          isMini ? 'w-[76px]' : 'w-64'
        }`}
      >
        <div
          className={`h-16 flex items-center justify-between border-b border-[#E5E5E5] shrink-0 ${
            isMini ? 'px-3.5' : 'px-5'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              onSelect('overview');
              onCloseMobile();
            }}
            className="flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black rounded-md cursor-pointer"
          >
            <div className="w-8 h-8 rounded-lg bg-black border border-[#E5E5E5] overflow-hidden flex items-center justify-center shrink-0">
              <img
                src="/assets/aistudio/logo-128_8b9eedd3.png"
                alt="MeshPilot logo"
                className="w-full h-full object-cover grayscale contrast-125"
              />
            </div>
            {!isMini && (
              <span className="text-base font-semibold tracking-tight text-black whitespace-nowrap">
                MeshPilot
              </span>
            )}
          </button>

          {isMobileDrawer ? (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
              className="lg:hidden p-2 text-[#666666] hover:text-black hover:bg-[#F7F7F7] rounded-md cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setCollapsed((v) => !v)}
              aria-label={isMini ? 'Expand sidebar' : 'Collapse sidebar'}
              title={isMini ? 'Expand sidebar' : 'Collapse sidebar'}
              className="hidden lg:inline-flex p-1.5 text-[#666666] hover:text-black hover:bg-[#F7F7F7] rounded-md transition-colors cursor-pointer"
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
                  <div className="px-3 pb-1.5 text-[11px] font-medium uppercase tracking-wider text-[#888888]">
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
                      } gap-2 py-2.5 text-sm font-medium rounded-lg transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black ${
                        isActive
                          ? 'bg-black text-white shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
                          : 'text-[#666666] hover:text-[#111111] hover:bg-[#F7F7F7]'
                      }`}
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            isActive ? 'text-white' : 'text-[#888888]'
                          }`}
                        />
                        {!isMini && <span className="truncate">{item.label}</span>}
                      </span>
                      {!isMini && isLockedTool && (
                        <Lock
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isActive ? 'text-white/75' : 'text-[#888888]'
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

        <div className="px-3 py-3.5 border-t border-[#E5E5E5] space-y-2">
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
              } py-2 text-xs font-medium text-[#666666] hover:text-black hover:bg-[#F7F7F7] rounded-lg transition-colors cursor-pointer`}
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
              {!isMini && <span>Back to Website</span>}
            </button>
          )}
          {!isMini && (
            <div className="px-3 text-[11px] font-mono text-[#888888]">MeshPilot Core</div>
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
            className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{renderNav(true)}</div>
        </div>
      )}
    </>
  );
}
