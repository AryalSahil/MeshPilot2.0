import React from 'react';
import { Activity, CheckCircle2, Globe, Lock, ShieldAlert, Signal } from 'lucide-react';

interface DashboardPreviewGraphicProps {
  compact?: boolean;
}

const SAMPLE_SCAN_ROWS = [
  { tool: 'TLS Scan', target: 'example.com', status: 'Valid · 74d left', duration: '198 ms', ok: true },
  { tool: 'DNS Records', target: 'example.com', status: '14 records', duration: '142 ms', ok: true },
  { tool: 'Site Status', target: 'https://app.example.com', status: 'HTTP 200', duration: '118 ms', ok: true },
  { tool: 'Redirect Check', target: 'http://www.example.com', status: '2 hops -> HTTPS', duration: '264 ms', ok: true },
];

export function DashboardPreviewGraphic({ compact = false }: DashboardPreviewGraphicProps) {
  return (
    <div className="rounded-2xl bg-[#0C1322] border border-slate-800/90 shadow-2xl shadow-black/50 overflow-hidden">
      {/* Preview Chrome Header */}
      <div className="px-4 sm:px-5 py-3 bg-[#090E1A] border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-5 h-5 rounded bg-black border border-slate-700 overflow-hidden shrink-0">
            <img
              src="/assets/aistudio/logo-128_8b9eedd3.png"
              alt="MeshPilot workspace preview"
              className="w-full h-full object-cover"
            />
          </div>
          <span className="text-xs font-medium text-slate-200 truncate">
            MeshPilot Operations Console
          </span>
        </div>
        <span className="text-[11px] font-mono text-amber-300/90">
          Illustrative Preview · Sample Telemetry Data
        </span>
      </div>

      <div className="p-4 sm:p-6 space-y-5">
        {/* Top Metrics */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="p-3.5 rounded-xl bg-[#111827] border border-slate-800/80 space-y-1">
            <div className="flex items-center gap-1.5 text-xs text-slate-400">
              <Activity className="w-3.5 h-3.5 text-emerald-400" />
              <span>Website Status</span>
            </div>
            <div className="font-mono text-lg font-semibold text-emerald-400 tabular-nums">
              200 OK
            </div>
            <div className="text-[11px] text-slate-500">99.98% availability</div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#111827] border border-slate-800/80 space-y-1">
            <div className="flex items-center gap-1.5 text-xs text-slate-400">
              <Lock className="w-3.5 h-3.5 text-blue-400" />
              <span>TLS Certificate</span>
            </div>
            <div className="font-mono text-lg font-semibold text-slate-100 tabular-nums">
              TLS 1.3
            </div>
            <div className="text-[11px] text-slate-500">Valid · 74d remaining</div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#111827] border border-slate-800/80 space-y-1">
            <div className="flex items-center gap-1.5 text-xs text-slate-400">
              <Signal className="w-3.5 h-3.5 text-emerald-400" />
              <span>Response Time</span>
            </div>
            <div className="font-mono text-lg font-semibold text-slate-100 tabular-nums">
              118 ms
            </div>
            <div className="text-[11px] text-slate-500">24 ms avg ping</div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#111827] border border-slate-800/80 space-y-1">
            <div className="flex items-center gap-1.5 text-xs text-slate-400">
              <Globe className="w-3.5 h-3.5 text-blue-400" />
              <span>DNS Records</span>
            </div>
            <div className="font-mono text-lg font-semibold text-slate-100 tabular-nums">
              14 Active
            </div>
            <div className="text-[11px] text-slate-500">A · AAAA · MX · TXT</div>
          </div>
        </div>

        {/* Middle Telemetry Grid */}
        <div className={`grid grid-cols-1 ${compact ? 'lg:grid-cols-2' : 'lg:grid-cols-3'} gap-4`}>
          <div className="p-4 rounded-xl bg-[#111827] border border-slate-800/80 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-200">Security Findings</span>
              <span className="text-[11px] font-mono text-emerald-400">Sample Audit</span>
            </div>
            <div className="space-y-2.5 text-xs">
              <div className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <div className="text-slate-200 font-medium">HTTPS & TLS 1.3 Enforced</div>
                  <div className="text-slate-500">Certificate chain verified with valid anchor</div>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <div className="text-slate-200 font-medium">2 Broken Links Flagged</div>
                  <div className="text-slate-500">404 status on legacy /docs reference path</div>
                </div>
              </div>
            </div>
          </div>

          <div
            className={`${
              compact ? '' : 'lg:col-span-2'
            } rounded-xl bg-[#111827] border border-slate-800/80 overflow-hidden`}
          >
            <div className="px-4 py-3 border-b border-slate-800/80 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-200">Recent Scan History</span>
              <span className="text-[11px] text-slate-500">Example Diagnostic Log</span>
            </div>
            <div className="divide-y divide-slate-800/60">
              {SAMPLE_SCAN_ROWS.map((row) => (
                <div
                  key={`${row.tool}-${row.target}`}
                  className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0 flex items-center gap-2.5">
                    <span className="font-medium text-slate-200 whitespace-nowrap">{row.tool}</span>
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span className="font-mono text-slate-400 truncate">{row.target}</span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                    <span className="text-emerald-400 hidden sm:inline">{row.status}</span>
                    <span className="text-slate-400">{row.duration}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
