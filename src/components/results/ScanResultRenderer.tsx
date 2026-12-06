import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Info,
  Search,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { useGsapBarReveal } from '../../lib/gsapAnimations.ts';
import type {
  BrokenLinkNormalizedResult,
  DnsNormalizedResult,
  LoadTimeNormalizedResult,
  NormalizedScanResult,
  OpenPortNormalizedResult,
  PingNormalizedResult,
  RedirectNormalizedResult,
  ScanRecord,
  SiteStatusNormalizedResult,
  TlsNormalizedResult,
} from '../../shared/types.ts';
import { MP_INPUT_CLASS, MpCopyButton, SemanticBadge } from '../ui/MonochromePrimitives.tsx';

interface ScanResultRendererProps {
  normalized?: NormalizedScanResult | null;
  raw?: Record<string, unknown>;
  historyScans?: ScanRecord[];
}

export function ScanResultRenderer({ normalized, raw, historyScans }: ScanResultRendererProps) {
  const [showRaw, setShowRaw] = useState(false);

  if (!normalized || typeof normalized !== 'object' || !normalized.kind) {
    return (
      <div className="space-y-4">
        <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] text-xs text-[#596579] dark:text-[#A7B1C5]">
          Structured telemetry is unavailable for this scan record.
        </div>
        {raw && Object.keys(raw).length > 0 && (
          <pre className="p-4 rounded-xl bg-[#0B1020] border border-[#293650] text-xs font-mono text-[#F8FAFC] overflow-x-auto max-h-96">
            {JSON.stringify(raw, null, 2)}
          </pre>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {normalized.kind === 'dns' && <DnsResultView data={normalized} />}
      {normalized.kind === 'status' && <SiteStatusResultView data={normalized} />}
      {normalized.kind === 'redirect' && <RedirectResultView data={normalized} />}
      {normalized.kind === 'brokenlink' && <BrokenLinkResultView data={normalized} />}
      {normalized.kind === 'openport' && <OpenPortResultView data={normalized} />}
      {normalized.kind === 'tls' && <TlsResultView data={normalized} />}
      {normalized.kind === 'ping' && <PingResultView data={normalized} />}
      {normalized.kind === 'loadtime' && (
        <LoadTimeResultView data={normalized} historyScans={historyScans} />
      )}

      {raw && Object.keys(raw).length > 0 && (
        <div className="border-t border-[#E4E8F0] dark:border-[#293650] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowRaw((prev) => !prev)}
              className="text-xs font-medium text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] transition-colors cursor-pointer"
            >
              {showRaw ? 'Hide Raw Geekflare Response' : 'Inspect Raw Geekflare JSON'}
            </button>
            {showRaw && <MpCopyButton value={JSON.stringify(raw, null, 2)} label="Copy JSON" />}
          </div>
          {showRaw && (
            <pre className="mt-3 p-4 rounded-xl bg-[#0B1020] border border-[#293650] text-xs font-mono text-[#F8FAFC] overflow-x-auto max-h-96">
              {JSON.stringify(raw, null, 2)}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}

function DnsResultView({ data }: { data: DnsNormalizedResult }) {
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const types = ['ALL', 'A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS', 'SOA', 'PTR'];
  const records = Array.isArray(data.records) ? data.records : [];
  const countsByType = data.countsByType ?? {};
  const maxTypeCount = Math.max(...Object.values(countsByType), 1);

  const filtered = useMemo(() => {
    if (typeFilter === 'ALL') return records;
    return records.filter((r) => String(r.type).toUpperCase() === typeFilter);
  }, [records, typeFilter]);

  return (
    <div className="space-y-5">
      {/* Top DNS Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Total DNS Records</div>
          <div className="mt-1 font-mono text-xl font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
            {data.totalRecords ?? records.length}
          </div>
        </div>
        <div className="p-3.5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Authoritative NS</div>
          <div className="mt-1 font-mono text-xl font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
            {data.nameservers?.length ?? countsByType.NS ?? 0}
          </div>
        </div>
        <div className="p-3.5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">TTL Range (Min / Avg)</div>
          <div className="mt-1 font-mono text-sm font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
            {data.ttlSummary?.minTtl !== null && data.ttlSummary?.minTtl !== undefined
              ? `${data.ttlSummary.minTtl}s / ${data.ttlSummary.avgTtl ?? '—'}s`
              : 'Not reported'}
          </div>
        </div>
        <div className="p-3.5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Duplicate Entries</div>
          <div className="mt-1 font-mono text-xl font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
            {data.duplicateRecordsCount ?? 0}
          </div>
        </div>
      </div>

      {/* Email Authentication & Nameserver Panel */}
      {(data.emailSecurity || (data.nameservers && data.nameservers.length > 0)) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {data.emailSecurity && (
            <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-3">
              <div className="text-xs font-semibold text-[#172033] dark:text-[#F8FAFC]">
                Email Authentication Configuration
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="p-2.5 rounded-lg bg-white dark:bg-[#151F35] border border-[#E4E8F0] dark:border-[#293650]">
                  <div className="text-[#8791A3] dark:text-[#75819A]">SPF</div>
                  <div
                    className={`mt-0.5 font-semibold ${
                      data.emailSecurity.spfPresent
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {data.emailSecurity.spfPresent ? 'Present' : 'Missing'}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-white dark:bg-[#151F35] border border-[#E4E8F0] dark:border-[#293650]">
                  <div className="text-[#8791A3] dark:text-[#75819A]">DMARC</div>
                  <div
                    className={`mt-0.5 font-semibold ${
                      data.emailSecurity.dmarcPresent
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {data.emailSecurity.dmarcPresent
                      ? data.emailSecurity.dmarcPolicy
                        ? `p=${data.emailSecurity.dmarcPolicy}`
                        : 'Present'
                      : 'Missing'}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-white dark:bg-[#151F35] border border-[#E4E8F0] dark:border-[#293650]">
                  <div className="text-[#8791A3] dark:text-[#75819A]">DKIM</div>
                  <div
                    className={`mt-0.5 font-semibold ${
                      !data.emailSecurity.dkimChecked
                        ? 'text-[#8791A3] dark:text-[#75819A]'
                        : data.emailSecurity.dkimPresent
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {!data.emailSecurity.dkimChecked
                      ? 'No selector'
                      : data.emailSecurity.dkimPresent
                      ? 'Verified'
                      : 'Not found'}
                  </div>
                </div>
              </div>
              {data.emailSecurity.spfRecord && (
                <div className="font-mono text-[11px] text-[#596579] dark:text-[#A7B1C5] break-all">
                  SPF: {data.emailSecurity.spfRecord}
                </div>
              )}
              {data.emailSecurity.dmarcRecord && (
                <div className="font-mono text-[11px] text-[#596579] dark:text-[#A7B1C5] break-all">
                  DMARC: {data.emailSecurity.dmarcRecord}
                </div>
              )}
            </div>
          )}

          <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-3">
            <div className="text-xs font-semibold text-[#172033] dark:text-[#F8FAFC]">
              Record Distribution & Nameservers
            </div>
            <div className="space-y-1.5">
              {Object.entries(countsByType).map(([type, count]) => (
                <div key={type} className="flex items-center gap-2 text-xs">
                  <span className="font-mono font-semibold w-12 text-[#172033] dark:text-[#F8FAFC] shrink-0">
                    {type}
                  </span>
                  <div className="flex-1 h-2 rounded-full bg-[#E4E8F0] dark:bg-[#1B2740] overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[#7C3AED] to-[#38BDF8] rounded-full"
                      style={{ width: `${Math.max(6, Math.round((count / maxTypeCount) * 100))}%` }}
                    />
                  </div>
                  <span className="font-mono w-6 text-right text-[#172033] dark:text-[#F8FAFC] tabular-nums">
                    {count}
                  </span>
                </div>
              ))}
            </div>
            {data.nameservers && data.nameservers.length > 0 && (
              <div className="pt-2 border-t border-[#E4E8F0] dark:border-[#293650] text-[11px] font-mono text-[#596579] dark:text-[#A7B1C5] break-all">
                NS: {data.nameservers.join(' · ')}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Record Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-[#596579] dark:text-[#A7B1C5] tabular-nums">
          Domain:{' '}
          <span className="font-mono text-[#172033] dark:text-[#F8FAFC] font-medium">
            {data.domain}
          </span>
          <span className="mx-2" aria-hidden="true">
            ·
          </span>
          <span>{filtered.length} shown</span>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F0F2FA] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] rounded-lg">
          {types.map((t) => {
            const count = t === 'ALL' ? (data.totalRecords ?? records.length) : countsByType[t] ?? 0;
            if (t === 'PTR' && count === 0) return null;
            return (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums cursor-pointer ${
                  typeFilter === t
                    ? 'bg-[#7C3AED] dark:bg-[#8B5CF6] text-white'
                    : 'text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC]'
                }`}
              >
                {t} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="p-6 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] text-sm text-[#596579] dark:text-[#A7B1C5] text-center">
          No {typeFilter === 'ALL' ? '' : `${typeFilter} `}DNS records were returned for this domain.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#E4E8F0] dark:border-[#293650]">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E4E8F0] dark:border-[#293650] bg-[#F7F8FC] dark:bg-[#10182B] text-xs font-medium text-[#596579] dark:text-[#A7B1C5]">
                <th className="py-3 px-4 w-24">Type</th>
                <th className="py-3 px-4">Hostname</th>
                <th className="py-3 px-4">Record Value</th>
                <th className="py-3 px-4 text-right w-24">TTL</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E8F0] dark:divide-[#293650] text-xs">
              {filtered.map((rec, idx) => (
                <tr
                  key={`${rec.type}_${idx}`}
                  className="hover:bg-[#F7F8FC] dark:hover:bg-[#1B2740]/50 transition-colors"
                >
                  <td className="py-3 px-4 font-mono font-semibold text-[#7C3AED] dark:text-[#C4B5FD]">
                    {rec.type}
                  </td>
                  <td className="py-3 px-4 font-mono text-[#596579] dark:text-[#A7B1C5]">
                    {rec.hostname}
                  </td>
                  <td className="py-3 px-4 font-mono text-[#172033] dark:text-[#F8FAFC] break-all">
                    {rec.value}
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-[#596579] dark:text-[#A7B1C5] tabular-nums">
                    {rec.ttl !== null && rec.ttl !== undefined ? `${rec.ttl}s` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Optional Multi-Resolver Propagation Results */}
      {data.propagationChecks && data.propagationChecks.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-semibold text-[#172033] dark:text-[#F8FAFC]">
            Multi-Resolver Propagation Check (IPv4 A Records)
          </h4>
          <div className="overflow-x-auto rounded-xl border border-[#E4E8F0] dark:border-[#293650]">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E4E8F0] dark:border-[#293650] bg-[#F7F8FC] dark:bg-[#10182B] text-xs font-medium text-[#596579] dark:text-[#A7B1C5]">
                  <th className="py-2.5 px-4">Resolver</th>
                  <th className="py-2.5 px-4">IP</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Resolved Records</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E8F0] dark:divide-[#293650] text-xs">
                {data.propagationChecks.map((chk) => (
                  <tr
                    key={chk.resolverIp}
                    className="hover:bg-[#F7F8FC] dark:hover:bg-[#1B2740]/50 transition-colors"
                  >
                    <td className="py-2.5 px-4 text-[#172033] dark:text-[#F8FAFC] font-medium">
                      {chk.resolver}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#596579] dark:text-[#A7B1C5]">
                      {chk.resolverIp}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums">
                      {chk.status === 'ok' ? (
                        <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                          {chk.latencyMs} ms
                        </span>
                      ) : (
                        <span className="text-rose-600 dark:text-rose-400">
                          {chk.error || 'Error'}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#596579] dark:text-[#A7B1C5] break-all">
                      {chk.records.length > 0 ? chk.records.join(', ') : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function SiteStatusResultView({ data }: { data: SiteStatusNormalizedResult }) {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-1">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Website Availability</div>
          <div className="flex items-center gap-2 text-base font-semibold">
            {data.available ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span className="text-emerald-600 dark:text-emerald-400">Available / Reachable</span>
              </>
            ) : (
              <>
                <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                <span className="text-rose-600 dark:text-rose-400">Unavailable</span>
              </>
            )}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-1">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">HTTP Status Code</div>
          <div className="font-mono text-base font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
            {data.httpStatus !== null ? `${data.httpStatus} ${data.reason}` : data.reason}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-1">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Response Time</div>
          <div className="font-mono text-base font-semibold text-[#0284C7] dark:text-[#38BDF8] tabular-nums">
            {data.responseTimeMs !== null ? `${data.responseTimeMs} ms` : '—'}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-1">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">HTTPS / TLS Listener</div>
          <div
            className={`text-sm font-semibold ${
              data.sslAvailable === true
                ? 'text-emerald-600 dark:text-emerald-400'
                : data.sslAvailable === false
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-[#596579] dark:text-[#A7B1C5]'
            }`}
          >
            {data.sslAvailable === true
              ? 'TLS Port 443 Reachable'
              : data.sslAvailable === false
              ? 'TLS Unavailable / Failed'
              : 'Not Checked'}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-1">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Redirect Detected</div>
          <div className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
            {data.redirectDetected ? 'Yes (URL Changed)' : 'No'}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-1">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Last Checked</div>
          <div className="font-mono text-xs text-[#172033] dark:text-[#F8FAFC] tabular-nums">
            {new Date(data.checkedAt).toLocaleString()}
          </div>
        </div>

        <div className="sm:col-span-2 lg:col-span-3 p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-1">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Final Resolved URL</div>
          <div className="font-mono text-xs text-[#172033] dark:text-[#F8FAFC] break-all">
            {data.finalUrl}
          </div>
        </div>

        {data.errorDetails && (
          <div className="sm:col-span-2 lg:col-span-3 p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300">
            Error details: {data.errorDetails}
          </div>
        )}
      </div>

      {data.protocolChecks && data.protocolChecks.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-semibold text-[#172033] dark:text-[#F8FAFC]">
            HTTP vs HTTPS Protocol Comparison
          </h4>
          <div className="overflow-x-auto rounded-xl border border-[#E4E8F0] dark:border-[#293650]">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E4E8F0] dark:border-[#293650] bg-[#F7F8FC] dark:bg-[#10182B] text-xs font-medium text-[#596579] dark:text-[#A7B1C5]">
                  <th className="py-2.5 px-4">Protocol</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Response</th>
                  <th className="py-2.5 px-4">Redirect Location</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E8F0] dark:divide-[#293650] text-xs">
                {data.protocolChecks.map((pc) => (
                  <tr
                    key={pc.protocol}
                    className="hover:bg-[#F7F8FC] dark:hover:bg-[#1B2740]/50 transition-colors"
                  >
                    <td className="py-2.5 px-4 font-mono uppercase text-[#172033] dark:text-[#F8FAFC] font-semibold">
                      {pc.protocol}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums">
                      <span
                        className={
                          pc.available
                            ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                            : 'text-rose-600 dark:text-rose-400'
                        }
                      >
                        {pc.httpStatus ?? (pc.error || 'Unreachable')}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#596579] dark:text-[#A7B1C5] tabular-nums">
                      {pc.responseTimeMs !== null ? `${pc.responseTimeMs} ms` : '—'}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#596579] dark:text-[#A7B1C5] break-all">
                      {pc.redirectedTo || 'None'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {data.responseHeaders && Object.keys(data.responseHeaders).length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-semibold text-[#172033] dark:text-[#F8FAFC]">
            Captured HTTP Response Headers
          </h4>
          <div className="overflow-x-auto rounded-xl border border-[#E4E8F0] dark:border-[#293650]">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E4E8F0] dark:border-[#293650] bg-[#F7F8FC] dark:bg-[#10182B] text-xs font-medium text-[#596579] dark:text-[#A7B1C5]">
                  <th className="py-2.5 px-4 w-56">Header Name</th>
                  <th className="py-2.5 px-4">Observed Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E8F0] dark:divide-[#293650] text-xs">
                {Object.entries(data.responseHeaders).map(([key, val]) => (
                  <tr
                    key={key}
                    className="hover:bg-[#F7F8FC] dark:hover:bg-[#1B2740]/50 transition-colors"
                  >
                    <td className="py-2.5 px-4 font-mono font-semibold text-[#7C3AED] dark:text-[#C4B5FD]">
                      {key}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#596579] dark:text-[#A7B1C5] break-all">
                      {val}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function RedirectResultView({ data }: { data: RedirectNormalizedResult }) {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-1">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Original URL</div>
          <div className="font-mono text-xs text-[#172033] dark:text-[#F8FAFC] break-all">
            {data.originalUrl}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-1">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Final Destination URL</div>
          <div className="font-mono text-xs text-[#0284C7] dark:text-[#38BDF8] font-semibold break-all">
            {data.finalUrl}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-1">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Hops & Loop Check</div>
          <div className="flex items-center gap-2 font-mono text-sm font-semibold tabular-nums">
            <span className="text-[#172033] dark:text-[#F8FAFC]">{data.redirectCount} hop(s)</span>
            <span className="text-[#CBD5E1] dark:text-[#293650]" aria-hidden="true">
              ·
            </span>
            <span
              className={
                data.hasLoop
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }
            >
              {data.hasLoop ? 'Loop' : 'Clean'}
            </span>
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-1">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">301/308 vs 302/307</div>
          <div className="font-mono text-sm font-semibold tabular-nums text-[#172033] dark:text-[#F8FAFC]">
            {data.permanentCount ?? 0} Perm · {data.temporaryCount ?? 0} Temp
          </div>
        </div>
      </div>

      {data.wwwConsistency && (
        <div className="p-3.5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] text-xs text-[#596579] dark:text-[#A7B1C5]">
          Canonicalization check:{' '}
          <span className="text-[#172033] dark:text-[#F8FAFC] font-semibold">
            {data.wwwConsistency}
          </span>
        </div>
      )}

      {data.errorDetails && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{data.errorDetails}</span>
        </div>
      )}

      {data.chain.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-[#E4E8F0] dark:border-[#293650]">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E4E8F0] dark:border-[#293650] bg-[#F7F8FC] dark:bg-[#10182B] text-xs font-medium text-[#596579] dark:text-[#A7B1C5]">
                <th className="py-3 px-4 w-16">Hop</th>
                <th className="py-3 px-4 w-24">Status</th>
                <th className="py-3 px-4">URL</th>
                <th className="py-3 px-4">Location Header</th>
                <th className="py-3 px-4 text-right w-24">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E8F0] dark:divide-[#293650] text-xs">
              {data.chain.map((hop) => (
                <tr
                  key={hop.step}
                  className="hover:bg-[#F7F8FC] dark:hover:bg-[#1B2740]/50 transition-colors"
                >
                  <td className="py-3 px-4 font-mono text-[#596579] dark:text-[#A7B1C5] tabular-nums">
                    #{hop.step}
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums font-semibold text-[#7C3AED] dark:text-[#C4B5FD]">
                    {hop.statusCode ?? '—'}
                  </td>
                  <td className="py-3 px-4 font-mono text-[#172033] dark:text-[#F8FAFC] break-all">
                    {hop.url || '—'}
                  </td>
                  <td className="py-3 px-4 font-mono text-[#596579] dark:text-[#A7B1C5] break-all">
                    {hop.location ? (
                      <span className="inline-flex items-center gap-1.5">
                        <ArrowRight className="w-3 h-3 text-[#8791A3] dark:text-[#75819A] shrink-0" />
                        {hop.location}
                      </span>
                    ) : (
                      'Final Destination'
                    )}
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-[#596579] dark:text-[#A7B1C5] tabular-nums">
                    {hop.durationMs !== null && hop.durationMs !== undefined ? `${hop.durationMs} ms` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data.variantComparisons && data.variantComparisons.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-semibold text-[#172033] dark:text-[#F8FAFC]">
            HTTP / HTTPS / WWW Variant Consistency
          </h4>
          <div className="overflow-x-auto rounded-xl border border-[#E4E8F0] dark:border-[#293650]">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E4E8F0] dark:border-[#293650] bg-[#F7F8FC] dark:bg-[#10182B] text-xs font-medium text-[#596579] dark:text-[#A7B1C5]">
                  <th className="py-2.5 px-4">Variant</th>
                  <th className="py-2.5 px-4">Hops</th>
                  <th className="py-2.5 px-4">Final Status</th>
                  <th className="py-2.5 px-4">Final URL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E8F0] dark:divide-[#293650] text-xs">
                {data.variantComparisons.map((v) => (
                  <tr
                    key={v.label}
                    className="hover:bg-[#F7F8FC] dark:hover:bg-[#1B2740]/50 transition-colors"
                  >
                    <td className="py-2.5 px-4 font-medium text-[#172033] dark:text-[#F8FAFC]">
                      {v.label}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#596579] dark:text-[#A7B1C5] tabular-nums">
                      {v.hopCount}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums font-semibold">
                      {v.error ? (
                        <span className="text-rose-600 dark:text-rose-400">{v.error}</span>
                      ) : (
                        <span className="text-[#172033] dark:text-[#F8FAFC]">
                          {v.finalStatus ?? '—'}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#596579] dark:text-[#A7B1C5] break-all">
                      {v.finalUrl}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function BrokenLinkResultView({ data }: { data: BrokenLinkNormalizedResult }) {
  const [filter, setFilter] = useState<'all' | 'broken' | 'working' | 'redirected'>('all');
  const [queryText, setQueryText] = useState('');
  const links = Array.isArray(data.links) ? data.links : [];

  const filteredLinks = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    return links.filter((link) => {
      if (filter === 'broken' && !link.broken) return false;
      if (filter === 'working' && link.broken) return false;
      if (filter === 'redirected' && !link.redirected) return false;
      if (q) {
        const matchUrl = (link.url || '').toLowerCase().includes(q);
        const matchSource = (link.sourcePage || '').toLowerCase().includes(q);
        const matchAnchor = (link.anchorText || '').toLowerCase().includes(q);
        const matchStatus = String(link.statusCode ?? '').includes(q);
        return matchUrl || matchSource || matchAnchor || matchStatus;
      }
      return true;
    });
  }, [links, filter, queryText]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Total Links</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
            {data.totalLinks}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Working</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {data.workingLinks}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Broken</div>
          <div
            className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${
              data.brokenLinks > 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-[#172033] dark:text-[#F8FAFC]'
            }`}
          >
            {data.brokenLinks}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Redirected</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-[#0284C7] dark:text-[#38BDF8] tabular-nums">
            {data.redirectedLinks ?? 0}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Internal / External</div>
          <div className="mt-1 font-mono text-lg font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
            {data.internalLinksCount ?? '—'} / {data.externalLinksCount ?? '—'}
          </div>
        </div>
      </div>

      {data.crawlDepthNote && (
        <div className="p-3 rounded-lg bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] text-xs text-[#596579] dark:text-[#A7B1C5] flex items-center gap-2">
          <Info className="w-4 h-4 text-[#0284C7] dark:text-[#38BDF8] shrink-0" />
          <span>{data.crawlDepthNote}</span>
        </div>
      )}

      {data.errorDistribution && Object.keys(data.errorDistribution).length > 0 && (
        <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] flex flex-wrap items-center gap-4 text-xs">
          <span className="text-[#596579] dark:text-[#A7B1C5] font-medium">Issue Breakdown:</span>
          {Object.entries(data.errorDistribution).map(([cat, count]) => (
            <span key={cat} className="font-mono text-[#172033] dark:text-[#F8FAFC] tabular-nums">
              {cat.toUpperCase()}:{' '}
              <span className="text-rose-600 dark:text-rose-400 font-semibold">{count}</span>
            </span>
          ))}
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F0F2FA] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] rounded-lg w-fit">
          {(['all', 'broken', 'working', 'redirected'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap cursor-pointer ${
                filter === tab
                  ? 'bg-[#7C3AED] dark:bg-[#8B5CF6] text-white'
                  : 'text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC]'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-3.5 h-3.5 text-[#8791A3] dark:text-[#75819A] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Filter by URL, anchor, or code..."
            className={`${MP_INPUT_CLASS} pl-9 py-2 text-xs`}
          />
        </div>
      </div>

      {filteredLinks.length === 0 ? (
        <div className="p-6 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] text-sm text-[#596579] dark:text-[#A7B1C5] text-center">
          No links match the current filter criteria.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#E4E8F0] dark:border-[#293650]">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E4E8F0] dark:border-[#293650] bg-[#F7F8FC] dark:bg-[#10182B] text-xs font-medium text-[#596579] dark:text-[#A7B1C5]">
                <th className="py-3 px-4 w-28">HTTP Status</th>
                <th className="py-3 px-4 w-24">Scope</th>
                <th className="py-3 px-4">Destination URL</th>
                <th className="py-3 px-4">Source Page</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E8F0] dark:divide-[#293650] text-xs">
              {filteredLinks.map((link, idx) => (
                <tr
                  key={`${link.url}_${idx}`}
                  className="hover:bg-[#F7F8FC] dark:hover:bg-[#1B2740]/50 transition-colors"
                >
                  <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                    <SemanticBadge
                      tone={link.broken ? 'critical' : 'operational'}
                      label={`${link.statusCode ?? 'ERR'} · ${link.broken ? 'Broken' : 'OK'}`}
                    />
                  </td>
                  <td className="py-3 px-4 font-mono text-[#596579] dark:text-[#A7B1C5] capitalize">
                    {link.scope ?? '—'}
                  </td>
                  <td className="py-3 px-4 font-mono text-[#172033] dark:text-[#F8FAFC] break-all">
                    <div className="inline-flex items-center gap-1.5">
                      {link.url}
                      <ExternalLink className="w-3 h-3 text-[#8791A3] dark:text-[#75819A] shrink-0" />
                    </div>
                    {link.anchorText && (
                      <div className="text-[11px] font-sans text-[#596579] dark:text-[#A7B1C5] mt-0.5">
                        Anchor: {link.anchorText}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-4 font-mono text-[#596579] dark:text-[#A7B1C5] break-all">
                    {link.sourcePage}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function OpenPortResultView({ data }: { data: OpenPortNormalizedResult }) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Open Ports Detected</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
            {data.openPorts.length}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Target / Resolved IP</div>
          <div className="mt-1 font-mono text-sm font-medium text-[#172033] dark:text-[#F8FAFC]">
            {data.resolvedIp || data.target}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Scan Status</div>
          <div className="mt-1 text-sm font-semibold text-[#172033] dark:text-[#F8FAFC] capitalize">
            {data.scanStatus}
            {data.scannedPortsCount !== null ? ` · ${data.scannedPortsCount} checked` : ''}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Probe Duration</div>
          <div className="mt-1 font-mono text-sm font-medium text-[#172033] dark:text-[#F8FAFC] tabular-nums">
            {data.scanDurationMs !== null && data.scanDurationMs !== undefined
              ? `${data.scanDurationMs} ms`
              : 'Measured'}
          </div>
        </div>
      </div>

      <div className="p-3.5 rounded-xl bg-[#0284C7]/8 dark:bg-[#38BDF8]/10 border border-[#0284C7]/25 dark:border-[#38BDF8]/25 text-xs text-[#172033] dark:text-[#F8FAFC] flex items-start gap-2.5">
        <Info className="w-4 h-4 text-[#0284C7] dark:text-[#38BDF8] shrink-0 mt-0.5" />
        <span>
          Open TCP ports confirm network reachability only and do not indicate confirmed software
          vulnerabilities. Review exposed administrative or database services against firewall policy.
        </span>
      </div>

      {data.openPorts.length === 0 ? (
        <div className="p-6 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] text-sm text-[#596579] dark:text-[#A7B1C5] text-center">
          No open ports were reported in the scanned range for {data.target}.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#E4E8F0] dark:border-[#293650]">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E4E8F0] dark:border-[#293650] bg-[#F7F8FC] dark:bg-[#10182B] text-xs font-medium text-[#596579] dark:text-[#A7B1C5]">
                <th className="py-3 px-4 w-24">Port</th>
                <th className="py-3 px-4 w-24">Protocol</th>
                <th className="py-3 px-4">Service</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Exposure Context</th>
                <th className="py-3 px-4 w-24">State</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E8F0] dark:divide-[#293650] text-xs">
              {data.openPorts.map((port) => (
                <tr
                  key={`${port.protocol}_${port.port}`}
                  className="hover:bg-[#F7F8FC] dark:hover:bg-[#1B2740]/50 transition-colors"
                >
                  <td className="py-3 px-4 font-mono font-semibold text-[#7C3AED] dark:text-[#C4B5FD] tabular-nums">
                    {port.port}
                  </td>
                  <td className="py-3 px-4 font-mono text-[#596579] dark:text-[#A7B1C5]">
                    {port.protocol}
                  </td>
                  <td className="py-3 px-4 text-[#172033] dark:text-[#F8FAFC] font-medium">
                    {port.service}
                  </td>
                  <td className="py-3 px-4 text-[#596579] dark:text-[#A7B1C5]">
                    {port.category || 'Network / Other'}
                  </td>
                  <td className="py-3 px-4 text-[#596579] dark:text-[#A7B1C5]">
                    {port.exposureLevel || 'Informational'}
                  </td>
                  <td className="py-3 px-4">
                    <SemanticBadge tone="info" label={port.state.toUpperCase()} className="font-mono" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data.customPortsChecked && data.customPortsChecked.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-semibold text-[#172033] dark:text-[#F8FAFC]">
            Custom Ports Probed
          </h4>
          <div className="overflow-x-auto rounded-xl border border-[#E4E8F0] dark:border-[#293650]">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E4E8F0] dark:border-[#293650] bg-[#F7F8FC] dark:bg-[#10182B] text-xs font-medium text-[#596579] dark:text-[#A7B1C5]">
                  <th className="py-2.5 px-4 w-28">Port</th>
                  <th className="py-2.5 px-4">Service</th>
                  <th className="py-2.5 px-4">Category</th>
                  <th className="py-2.5 px-4 w-28">TCP State</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E8F0] dark:divide-[#293650] text-xs">
                {data.customPortsChecked.map((cp) => (
                  <tr
                    key={cp.port}
                    className="hover:bg-[#F7F8FC] dark:hover:bg-[#1B2740]/50 transition-colors"
                  >
                    <td className="py-2.5 px-4 font-mono text-[#172033] dark:text-[#F8FAFC] tabular-nums">
                      {cp.port}
                    </td>
                    <td className="py-2.5 px-4 text-[#596579] dark:text-[#A7B1C5]">{cp.service}</td>
                    <td className="py-2.5 px-4 text-[#596579] dark:text-[#A7B1C5]">
                      {cp.category}
                    </td>
                    <td className="py-2.5 px-4 font-mono uppercase">
                      <SemanticBadge
                        tone={cp.state === 'open' ? 'info' : 'neutral'}
                        label={cp.state}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function TlsResultView({ data }: { data: TlsNormalizedResult }) {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-1">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Certificate Validity</div>
          <div className="flex items-center gap-2 text-sm font-semibold">
            {data.valid === true ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span className="text-emerald-600 dark:text-emerald-400">Valid</span>
              </>
            ) : data.valid === false ? (
              <>
                <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                <span className="text-rose-600 dark:text-rose-400">Invalid / Expired</span>
              </>
            ) : (
              <span className="text-[#596579] dark:text-[#A7B1C5]">Not Reported</span>
            )}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-1">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">SAN Hostname Match</div>
          <div
            className={`text-sm font-semibold ${
              data.hostnameMatch === true
                ? 'text-emerald-600 dark:text-emerald-400'
                : data.hostnameMatch === false
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-[#596579] dark:text-[#A7B1C5]'
            }`}
          >
            {data.hostnameMatch === true
              ? 'Verified Match'
              : data.hostnameMatch === false
              ? 'Mismatch'
              : 'Not Reported'}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-1">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Certificate Expiry</div>
          <div className="font-mono text-xs text-[#172033] dark:text-[#F8FAFC] tabular-nums">
            {data.validTo ? new Date(data.validTo).toLocaleDateString() : 'Not reported'}
            {data.daysRemaining !== null ? ` (${data.daysRemaining}d remaining)` : ''}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-1">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Supported TLS Versions</div>
          <div className="font-mono text-xs text-[#172033] dark:text-[#F8FAFC]">
            {Array.isArray(data.tlsVersions) && data.tlsVersions.length > 0
              ? data.tlsVersions.join(' · ')
              : 'Not reported'}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-2 text-xs">
          <div className="text-[#596579] dark:text-[#A7B1C5]">Issuer & Subject</div>
          <div className="text-[#172033] dark:text-[#F8FAFC] font-medium break-all">
            Issuer:{' '}
            <span className="font-mono text-[#596579] dark:text-[#A7B1C5]">
              {data.issuer || 'Not reported'}
            </span>
          </div>
          <div className="text-[#172033] dark:text-[#F8FAFC] font-medium break-all">
            Subject:{' '}
            <span className="font-mono text-[#596579] dark:text-[#A7B1C5]">
              {data.subject || data.target}
            </span>
          </div>
          {data.negotiatedCipher && (
            <div className="text-[#172033] dark:text-[#F8FAFC] font-medium break-all">
              Negotiated Cipher:{' '}
              <span className="font-mono text-[#7C3AED] dark:text-[#C4B5FD] font-semibold">
                {data.negotiatedCipher}
              </span>
            </div>
          )}
        </div>

        {data.sanNames && data.sanNames.length > 0 && (
          <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-2 text-xs">
            <div className="text-[#596579] dark:text-[#A7B1C5]">
              Subject Alternative Names ({data.sanNames.length})
            </div>
            <div className="font-mono text-[#596579] dark:text-[#A7B1C5] break-all max-h-24 overflow-y-auto">
              {data.sanNames.join(' · ')}
            </div>
          </div>
        )}
      </div>

      {data.certificateChain && data.certificateChain.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-semibold text-[#172033] dark:text-[#F8FAFC]">
            Observed Certificate Chain
          </h4>
          <div className="overflow-x-auto rounded-xl border border-[#E4E8F0] dark:border-[#293650]">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E4E8F0] dark:border-[#293650] bg-[#F7F8FC] dark:bg-[#10182B] text-xs font-medium text-[#596579] dark:text-[#A7B1C5]">
                  <th className="py-2.5 px-4">Level</th>
                  <th className="py-2.5 px-4">Subject</th>
                  <th className="py-2.5 px-4">Issuer</th>
                  <th className="py-2.5 px-4">Valid To</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E8F0] dark:divide-[#293650] text-xs">
                {data.certificateChain.map((c, idx) => (
                  <tr
                    key={`${c.subject}_${idx}`}
                    className="hover:bg-[#F7F8FC] dark:hover:bg-[#1B2740]/50 transition-colors"
                  >
                    <td className="py-2.5 px-4 font-mono text-[#596579] dark:text-[#A7B1C5]">
                      #{idx + 1}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#172033] dark:text-[#F8FAFC]">
                      {c.subject}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#596579] dark:text-[#A7B1C5]">
                      {c.issuer}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#596579] dark:text-[#A7B1C5] tabular-nums">
                      {c.validTo ? new Date(c.validTo).toLocaleDateString() : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {(Array.isArray(data.findings) && data.findings.length > 0) ||
      (Array.isArray(data.warnings) && data.warnings.length > 0) ? (
        <div className="space-y-2">
          <h3 className="text-xs font-semibold text-[#172033] dark:text-[#F8FAFC]">
            Security Findings & Configuration Warnings
          </h3>
          <div className="divide-y divide-[#E4E8F0] dark:divide-[#293650] rounded-xl border border-[#E4E8F0] dark:border-[#293650] bg-[#F7F8FC] dark:bg-[#10182B]">
            {(data.findings ?? []).map((f, i) => (
              <div key={i} className="p-4 flex items-start gap-3 text-xs">
                {f.severity === 'critical' ? (
                  <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                )}
                <div>
                  <div className="font-semibold text-[#172033] dark:text-[#F8FAFC]">{f.title}</div>
                  <div className="text-[#596579] dark:text-[#A7B1C5] mt-0.5">{f.detail}</div>
                </div>
              </div>
            ))}
            {data.warnings
              .filter((w) => !data.findings.some((f) => w.includes(f.title)))
              .map((w, i) => (
                <div key={`w_${i}`} className="p-4 flex items-start gap-3 text-xs">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="text-[#172033] dark:text-[#F8FAFC]">{w}</div>
                </div>
              ))}
          </div>
        </div>
      ) : (
        <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>No TLS configuration warnings or vulnerabilities flagged in API response.</span>
        </div>
      )}
    </div>
  );
}

function PingResultView({ data }: { data: PingNormalizedResult }) {
  const chartRef = useRef<HTMLDivElement>(null);
  const metrics: Array<{ label: string; value: string }> = [
    {
      label: 'Target Hostname',
      value: data.resolvedIp ? `${data.target} (${data.resolvedIp})` : data.target,
    },
    { label: 'Reachability', value: data.reachable ? 'Reachable' : 'Unreachable' },
  ];

  if (data.latencyClassification) {
    metrics.push({ label: 'Latency Classification', value: data.latencyClassification });
  }
  if (data.stabilityClassification) {
    metrics.push({ label: 'Stability Classification', value: data.stabilityClassification });
  }
  if (data.responseTimeMs !== null) {
    metrics.push({ label: 'Response Time', value: `${data.responseTimeMs} ms` });
  }
  if (data.avgLatencyMs !== null) {
    const range =
      data.minLatencyMs !== null && data.maxLatencyMs !== null
        ? ` (min ${data.minLatencyMs} / max ${data.maxLatencyMs} ms)`
        : '';
    metrics.push({ label: 'Latency (Avg)', value: `${data.avgLatencyMs} ms${range}` });
  }
  if (data.jitterMs !== null && data.jitterMs !== undefined) {
    metrics.push({ label: 'RTT Spread (Jitter)', value: `${data.jitterMs} ms` });
  }
  if (data.packetLossPercent !== null) {
    metrics.push({ label: 'Packet Loss', value: `${data.packetLossPercent}%` });
  }
  if (data.successfulResponses !== null) {
    metrics.push({
      label: 'Packets (Sent / Received)',
      value: `${data.packetsSent ?? '—'} sent · ${data.successfulResponses} ok`,
    });
  }

  const rttBars = [
    { label: 'Min RTT', value: data.minLatencyMs, color: 'bg-emerald-500 dark:bg-emerald-400' },
    { label: 'Avg RTT', value: data.avgLatencyMs, color: 'bg-[#0284C7] dark:bg-[#38BDF8]' },
    { label: 'Max RTT', value: data.maxLatencyMs, color: 'bg-[#7C3AED] dark:bg-[#8B5CF6]' },
  ].filter((b): b is { label: string; value: number; color: string } => b.value !== null);

  const maxBar = Math.max(...rttBars.map((b) => b.value), 1);
  useGsapBarReveal(chartRef, [rttBars.length, data.avgLatencyMs]);

  return (
    <div ref={chartRef} className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {metrics.map((m) => (
          <div
            key={m.label}
            className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-1"
          >
            <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">{m.label}</div>
            <div className="font-mono text-sm font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
              {m.value}
            </div>
          </div>
        ))}
      </div>

      {rttBars.length > 0 && (
        <div className="p-5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-3">
          <div className="text-xs font-semibold text-[#172033] dark:text-[#F8FAFC]">
            Round-Trip Latency Profile
          </div>
          {rttBars.map((bar) => (
            <div key={bar.label} className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[#596579] dark:text-[#A7B1C5]">{bar.label}</span>
                <span className="font-mono text-[#172033] dark:text-[#F8FAFC] font-medium tabular-nums">
                  {bar.value} ms
                </span>
              </div>
              <div className="h-2 rounded-full bg-[#E4E8F0] dark:bg-[#1B2740] overflow-hidden">
                <div
                  data-gsap="bar-x"
                  className={`h-full rounded-full ${bar.color}`}
                  style={{ width: `${Math.max(5, Math.round((bar.value / maxBar) * 100))}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function LoadTimeResultView({
  data,
  historyScans,
}: {
  data: LoadTimeNormalizedResult;
  historyScans?: ScanRecord[];
}) {
  const chartRef = useRef<HTMLDivElement>(null);
  const phases: Array<{ label: string; value: number | null }> = [
    { label: 'Total Load Time', value: data.totalLoadTimeMs },
    { label: 'DNS Lookup Time', value: data.dnsLookupTimeMs },
    { label: 'Connection Time', value: data.connectionTimeMs },
    { label: 'TLS Handshake Time', value: data.tlsHandshakeTimeMs },
    { label: 'Server Response (TTFB)', value: data.serverResponseTimeMs },
    { label: 'Content Download Time', value: data.downloadTimeMs },
  ].filter((p) => p.value !== null);

  const maxMs = Math.max(...phases.map((p) => p.value ?? 0), 1);

  const historicalTrend = useMemo(() => {
    if (!historyScans || historyScans.length < 2) return [];
    const targetHost = data.url.toLowerCase().replace(/\/$/, '');
    return historyScans
      .filter((s) => {
        if (s.tool !== 'loadtime' || s.status !== 'success') return false;
        const n = s.results?.normalized as LoadTimeNormalizedResult | undefined;
        return (
          n?.kind === 'loadtime' &&
          n.totalLoadTimeMs !== null &&
          n.url.toLowerCase().replace(/\/$/, '') === targetHost
        );
      })
      .slice(0, 6)
      .reverse()
      .map((s) => ({
        id: s.id,
        ms: (s.results.normalized as LoadTimeNormalizedResult).totalLoadTimeMs ?? 0,
      }));
  }, [historyScans, data.url]);

  const maxHistMs = Math.max(...historicalTrend.map((h) => h.ms), 1);
  useGsapBarReveal(chartRef, [phases.length, historicalTrend.length, data.totalLoadTimeMs]);

  return (
    <div ref={chartRef} className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="sm:col-span-2 p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Performance Summary</div>
          <div className="mt-1 text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
            {data.performanceSummary}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">HTTP Status</div>
          <div className="mt-1 font-mono text-sm font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
            {data.httpStatus ?? '—'}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Primary Bottleneck</div>
          <div className="mt-1 font-mono text-xs font-semibold text-[#7C3AED] dark:text-[#C4B5FD]">
            {data.bottleneckStage || 'Not isolated'}
          </div>
        </div>
      </div>

      {(data.pageSizeBytes !== undefined && data.pageSizeBytes !== null) ||
      (data.resourceCount !== undefined && data.resourceCount !== null) ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {data.pageSizeBytes !== undefined && data.pageSizeBytes !== null && (
            <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
              <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Reported Payload Size</div>
              <div className="mt-1 font-mono text-sm font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
                {(data.pageSizeBytes / 1024).toFixed(1)} KB ({data.pageSizeBytes} bytes)
              </div>
            </div>
          )}
          {data.resourceCount !== undefined && data.resourceCount !== null && (
            <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
              <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">
                Reported Resource Count
              </div>
              <div className="mt-1 font-mono text-sm font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
                {data.resourceCount} requests
              </div>
            </div>
          )}
        </div>
      ) : null}

      {phases.length === 0 ? (
        <div className="p-5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] text-xs text-[#596579] dark:text-[#A7B1C5]">
          No granular timing breakdown metrics were returned by the API for this request.
        </div>
      ) : (
        <div className="space-y-3 p-5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
          {phases.map((phase) => {
            const pct = Math.min(100, Math.max(4, Math.round(((phase.value ?? 0) / maxMs) * 100)));
            return (
              <div key={phase.label} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#596579] dark:text-[#A7B1C5] font-medium">
                    {phase.label}
                  </span>
                  <span className="font-mono text-[#172033] dark:text-[#F8FAFC] font-semibold tabular-nums">
                    {phase.value} ms
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[#E4E8F0] dark:bg-[#1B2740] overflow-hidden">
                  <div
                    data-gsap="bar-x"
                    className="h-full bg-gradient-to-r from-[#7C3AED] to-[#38BDF8] rounded-full transition-all duration-300"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {historicalTrend.length >= 2 && (
        <div className="p-5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-3">
          <div className="text-xs font-semibold text-[#172033] dark:text-[#F8FAFC]">
            Recent Load Time Trend ({historicalTrend.length} runs)
          </div>
          <div className="flex items-end gap-3 h-24 pt-2">
            {historicalTrend.map((point, idx) => {
              const hPct = Math.max(12, Math.round((point.ms / maxHistMs) * 100));
              return (
                <div key={point.id} className="flex-1 flex flex-col items-center gap-1.5 min-w-0">
                  <span className="font-mono text-[10px] text-[#596579] dark:text-[#A7B1C5] tabular-nums">
                    {point.ms}ms
                  </span>
                  <div className="w-full bg-[#E4E8F0] dark:bg-[#1B2740] rounded-t-md h-14 flex items-end overflow-hidden">
                    <div
                      data-gsap="bar-y"
                      className="w-full bg-gradient-to-t from-[#7C3AED] to-[#38BDF8] rounded-t-md"
                      style={{ height: `${hPct}%` }}
                    />
                  </div>
                  <span className="font-mono text-[10px] text-[#8791A3] dark:text-[#75819A]">
                    #{idx + 1}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
