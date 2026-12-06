import React from 'react';
import { Activity, AlertTriangle, CheckCircle2, Globe, Lock, Signal } from 'lucide-react';

interface DashboardPreviewGraphicProps {
  compact?: boolean;
}

const SAMPLE_SCAN_ROWS = [
  { tool: 'TLS Scan', target: 'example.com', status: 'Valid · 74d left', duration: '198 ms', ok: true },
  { tool: 'DNS Records', target: 'example.com', status: '14 records', duration: '142 ms', ok: true },
  { tool: 'Site Status', target: 'https://app.example.com', status: 'HTTP 200 OK', duration: '118 ms', ok: true },
  { tool: 'Redirect Check', target: 'http://www.example.com', status: '2 hops -> HTTPS', duration: '264 ms', ok: false },
];

const SAMPLE_LATENCY_SERIES = [
  { label: 'DNS', ms: 18, pct: 18 },
  { label: 'TCP', ms: 24, pct: 24 },
  { label: 'TLS', ms: 38, pct: 38 },
  { label: 'TTFB', ms: 84, pct: 74 },
  { label: 'Transfer', ms: 32, pct: 30 },
];

export function DashboardPreviewGraphic({ compact = false }: DashboardPreviewGraphicProps) {
  return (
    <div className="rounded-2xl bg-white dark:bg-[#151F35] border border-[#E4E8F0] dark:border-[#293650] shadow-[0_24px_60px_rgba(11,16,32,0.12)] dark:shadow-[0_28px_72px_rgba(0,0,0,0.55)] overflow-hidden text-[#172033] dark:text-[#F8FAFC]">
      {/* Preview Chrome Header */}
      <div className="px-4 sm:px-5 py-3 bg-[#F0F2FA] dark:bg-[#10182B] border-b border-[#E4E8F0] dark:border-[#293650] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex items-center gap-1.5 mr-1" aria-hidden="true">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-400/70" />
            <span className="w-2.5 h-2.5 rounded-full bg-amber-400/70" />
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400/70" />
          </div>
          <div className="w-5 h-5 rounded bg-[#10182B] border border-[#293650] overflow-hidden shrink-0">
            <img
              src="/assets/aistudio/logo-128_8b9eedd3.png"
              alt="MeshPilot console preview"
              className="w-full h-full object-cover"
            />
          </div>
          <span className="text-xs font-semibold text-[#172033] dark:text-[#F8FAFC] truncate">
            MeshPilot Operations Console
          </span>
        </div>
        <span className="text-[11px] font-mono text-[#596579] dark:text-[#A7B1C5]">
          Illustrative Preview · Sample Telemetry Data
        </span>
      </div>

      <div className="p-4 sm:p-6 space-y-5">
        {/* Top Metrics */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs text-[#596579] dark:text-[#A7B1C5]">
              <Activity className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Website Status</span>
            </div>
            <div className="font-mono text-xl font-bold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
              200 OK
            </div>
            <div className="text-[11px] text-[#8791A3] dark:text-[#75819A]">Illustrative HTTPS check</div>
          </div>

          <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs text-[#596579] dark:text-[#A7B1C5]">
              <Lock className="w-3.5 h-3.5 text-[#7C3AED] dark:text-[#8B5CF6]" />
              <span>TLS Certificate</span>
            </div>
            <div className="font-mono text-xl font-bold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
              TLS 1.3
            </div>
            <div className="text-[11px] text-[#8791A3] dark:text-[#75819A]">Valid · 74d sample expiry</div>
          </div>

          <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs text-[#596579] dark:text-[#A7B1C5]">
              <Signal className="w-3.5 h-3.5 text-[#0284C7] dark:text-[#38BDF8]" />
              <span>Performance Latency</span>
            </div>
            <div className="font-mono text-xl font-bold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
              118 ms
            </div>
            <div className="text-[11px] text-[#8791A3] dark:text-[#75819A]">24 ms sample ping RTT</div>
          </div>

          <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs text-[#596579] dark:text-[#A7B1C5]">
              <Globe className="w-3.5 h-3.5 text-[#7C3AED] dark:text-[#8B5CF6]" />
              <span>DNS Records</span>
            </div>
            <div className="font-mono text-xl font-bold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
              14 Active
            </div>
            <div className="text-[11px] text-[#8791A3] dark:text-[#75819A]">A · AAAA · MX · TXT</div>
          </div>
        </div>

        {/* Middle Telemetry Grid */}
        <div className={`grid grid-cols-1 ${compact ? 'lg:grid-cols-2' : 'lg:grid-cols-3'} gap-4`}>
          <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#172033] dark:text-[#F8FAFC]">
                Sample Security &amp; Latency Profile
              </span>
              <span className="text-[11px] font-mono text-[#7C3AED] dark:text-[#8B5CF6]">
                Sample Output
              </span>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <div className="text-[#172033] dark:text-[#F8FAFC] font-medium">
                    HTTPS &amp; TLS 1.3 Enforced
                  </div>
                  <div className="text-[#596579] dark:text-[#A7B1C5]">
                    Certificate chain verified with valid anchor
                  </div>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <div className="text-[#172033] dark:text-[#F8FAFC] font-medium">
                    2 Broken Links Flagged
                  </div>
                  <div className="text-[#596579] dark:text-[#A7B1C5]">
                    404 status on legacy /docs reference path
                  </div>
                </div>
              </div>
            </div>

            {!compact && (
              <div className="pt-2 border-t border-[#E4E8F0] dark:border-[#293650] space-y-2">
                <div className="text-[11px] font-medium text-[#596579] dark:text-[#A7B1C5]">
                  Illustrative Load Waterfall (ms)
                </div>
                <div className="space-y-1.5">
                  {SAMPLE_LATENCY_SERIES.map((bar, idx) => (
                    <div key={bar.label} className="flex items-center gap-2 text-[11px]">
                      <span className="w-12 font-mono text-[#596579] dark:text-[#A7B1C5]">
                        {bar.label}
                      </span>
                      <div className="flex-1 h-2 rounded-full bg-[#E4E8F0] dark:bg-[#1B2740] overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            idx % 2 === 0
                              ? 'bg-[#7C3AED] dark:bg-[#8B5CF6]'
                              : 'bg-[#0284C7] dark:bg-[#38BDF8]'
                          }`}
                          style={{ width: `${bar.pct}%` }}
                        />
                      </div>
                      <span className="w-10 text-right font-mono text-[#172033] dark:text-[#F8FAFC] tabular-nums">
                        {bar.ms} ms
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div
            className={`${
              compact ? '' : 'lg:col-span-2'
            } rounded-xl bg-white dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] overflow-hidden`}
          >
            <div className="px-4 py-3 border-b border-[#E4E8F0] dark:border-[#293650] bg-[#F0F2FA]/70 dark:bg-[#151F35] flex items-center justify-between">
              <span className="text-xs font-semibold text-[#172033] dark:text-[#F8FAFC]">
                Sample Scan Log
              </span>
              <span className="text-[11px] text-[#8791A3] dark:text-[#75819A]">
                Illustrative Output
              </span>
            </div>
            <div className="divide-y divide-[#E4E8F0] dark:divide-[#293650]">
              {SAMPLE_SCAN_ROWS.map((row) => (
                <div
                  key={`${row.tool}-${row.target}`}
                  className="px-4 py-3 flex items-center justify-between gap-3 text-xs hover:bg-[#F7F8FC] dark:hover:bg-[#151F35] transition-colors"
                >
                  <div className="min-w-0 flex items-center gap-2.5">
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        row.ok ? 'bg-emerald-500' : 'bg-amber-500'
                      }`}
                    />
                    <span className="font-semibold text-[#172033] dark:text-[#F8FAFC] whitespace-nowrap">
                      {row.tool}
                    </span>
                    <span className="text-[#8791A3] dark:text-[#75819A]" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono text-[#596579] dark:text-[#A7B1C5] truncate">
                      {row.target}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                    <span className="text-[#172033] dark:text-[#F8FAFC] hidden sm:inline">
                      {row.status}
                    </span>
                    <span className="text-[#8791A3] dark:text-[#75819A]">{row.duration}</span>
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
