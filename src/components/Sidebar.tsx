import React from 'react';
import {
  Activity,
  Clock,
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
  X,
} from 'lucide-react';
import { SIDEBAR_NAV_ITEMS, type NavSectionId } from './navigationConfig.ts';

interface SidebarProps {
  activeSection: NavSectionId;
  onSelect: (id: NavSectionId) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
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
  settings: Settings,
};

export function Sidebar({
  activeSection,
  onSelect,
  mobileOpen,
  onCloseMobile,
  onGoPublic,
}: SidebarProps) {
  const groups: Array<{ key: 'core' | 'tools' | 'system'; heading: string }> = [
    { key: 'core', heading: 'Command' },
    { key: 'tools', heading: 'Diagnostic Scanners' },
    { key: 'system', heading: 'Operations' },
  ];

  const renderNav = () => (
    <div className="flex flex-col h-full bg-[#0C1322] border-r border-slate-800/80 w-64">
      <div className="h-16 px-5 flex items-center justify-between border-b border-slate-800/80 shrink-0">
        <button
          type="button"
          onClick={() => {
            onSelect('overview');
            onCloseMobile();
          }}
          className="flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-md"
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
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-2 text-slate-400 hover:text-slate-100 rounded-md"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav aria-label="Primary Navigation" className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        {groups.map((group) => {
          const items = SIDEBAR_NAV_ITEMS.filter((item) => item.group === group.key);
          return (
            <div key={group.key} className="space-y-1">
              <div className="px-3 pb-1.5 text-xs font-medium text-slate-500">
                {group.heading}
              </div>
              {items.map((item) => {
                const Icon = ICONS[item.id];
                const isActive = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelect(item.id);
                      onCloseMobile();
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                      isActive
                        ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/25'
                        : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50 border border-transparent'
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-emerald-400' : 'text-slate-500'}`} />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          );
        })}
      </nav>

      <div className="px-4 py-3.5 border-t border-slate-800/80 space-y-2">
        {onGoPublic && (
          <button
            type="button"
            onClick={() => {
              onCloseMobile();
              onGoPublic();
            }}
            className="w-full text-left px-3 py-2 text-xs font-medium text-slate-300 hover:text-emerald-400 hover:bg-slate-800/50 rounded-lg transition-colors"
          >
            Back to Public Website
          </button>
        )}
        <div className="px-3 text-xs text-slate-500">MeshPilot Security Core</div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block shrink-0">{renderNav()}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{renderNav()}</div>
        </div>
      )}
    </>
  );
}
