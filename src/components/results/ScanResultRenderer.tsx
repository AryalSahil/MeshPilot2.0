import React, { useMemo, useState } from 'react';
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
        <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 text-xs text-slate-400">
          Structured telemetry is unavailable for this scan record.
        </div>
        {raw && Object.keys(raw).length > 0 && (
          <pre className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 text-xs font-mono text-slate-300 overflow-x-auto max-h-96">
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
        <div className="border-t border-slate-800/80 pt-4">
          <button
            type="button"
            onClick={() => setShowRaw((prev) => !prev)}
            className="text-xs font-medium text-slate-400 hover:text-slate-200 transition-colors"
          >
            {showRaw ? 'Hide Raw Geekflare Response' : 'Inspect Raw Geekflare JSON'}
          </button>
          {showRaw && (
            <pre className="mt-3 p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 text-xs font-mono text-slate-300 overflow-x-auto max-h-96">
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
        <div className="p-3.5 rounded-xl bg-[#090E1A] border border-slate-800/80">
          <div className="text-xs text-slate-400">Total DNS Records</div>
          <div className="mt-1 font-mono text-xl font-semibold text-slate-100 tabular-nums">
            {data.totalRecords ?? records.length}
          </div>
        </div>
        <div className="p-3.5 rounded-xl bg-[#090E1A] border border-slate-800/80">
          <div className="text-xs text-slate-400">Authoritative NS</div>
          <div className="mt-1 font-mono text-xl font-semibold text-slate-100 tabular-nums">
            {data.nameservers?.length ?? countsByType.NS ?? 0}
          </div>
        </div>
        <div className="p-3.5 rounded-xl bg-[#090E1A] border border-slate-800/80">
          <div className="text-xs text-slate-400">TTL Range (Min / Avg)</div>
          <div className="mt-1 font-mono text-sm font-semibold text-slate-100 tabular-nums">
            {data.ttlSummary?.minTtl !== null && data.ttlSummary?.minTtl !== undefined
              ? `${data.ttlSummary.minTtl}s / ${data.ttlSummary.avgTtl ?? '—'}s`
              : 'Not reported'}
          </div>
        </div>
        <div className="p-3.5 rounded-xl bg-[#090E1A] border border-slate-800/80">
          <div className="text-xs text-slate-400">Duplicate Entries</div>
          <div
            className={`mt-1 font-mono text-xl font-semibold tabular-nums ${
              (data.duplicateRecordsCount ?? 0) > 0 ? 'text-amber-400' : 'text-emerald-400'
            }`}
          >
            {data.duplicateRecordsCount ?? 0}
          </div>
        </div>
      </div>

      {/* Email Authentication & Nameserver Panel */}
      {(data.emailSecurity || (data.nameservers && data.nameservers.length > 0)) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {data.emailSecurity && (
            <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-3">
              <div className="text-xs font-semibold text-slate-200">
                Email Authentication Configuration
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="p-2.5 rounded-lg bg-[#0C1322] border border-slate-800/70">
                  <div className="text-slate-500">SPF</div>
                  <div
                    className={`mt-0.5 font-semibold ${
                      data.emailSecurity.spfPresent ? 'text-emerald-400' : 'text-amber-400'
                    }`}
                  >
                    {data.emailSecurity.spfPresent ? 'Present' : 'Missing'}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#0C1322] border border-slate-800/70">
                  <div className="text-slate-500">DMARC</div>
                  <div
                    className={`mt-0.5 font-semibold ${
                      data.emailSecurity.dmarcPresent ? 'text-emerald-400' : 'text-amber-400'
                    }`}
                  >
                    {data.emailSecurity.dmarcPresent
                      ? data.emailSecurity.dmarcPolicy
                        ? `p=${data.emailSecurity.dmarcPolicy}`
                        : 'Present'
                      : 'Missing'}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#0C1322] border border-slate-800/70">
                  <div className="text-slate-500">DKIM</div>
                  <div
                    className={`mt-0.5 font-semibold ${
                      !data.emailSecurity.dkimChecked
                        ? 'text-slate-400'
                        : data.emailSecurity.dkimPresent
                        ? 'text-emerald-400'
                        : 'text-amber-400'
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
                <div className="font-mono text-[11px] text-slate-400 break-all">
                  SPF: {data.emailSecurity.spfRecord}
                </div>
              )}
              {data.emailSecurity.dmarcRecord && (
                <div className="font-mono text-[11px] text-slate-400 break-all">
                  DMARC: {data.emailSecurity.dmarcRecord}
                </div>
              )}
            </div>
          )}

          <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-3">
            <div className="text-xs font-semibold text-slate-200">
              Record Distribution & Nameservers
            </div>
            <div className="space-y-1.5">
              {Object.entries(countsByType).map(([type, count]) => (
                <div key={type} className="flex items-center gap-2 text-xs">
                  <span className="font-mono w-12 text-emerald-400 shrink-0">{type}</span>
                  <div className="flex-1 h-2 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-emerald-500/80 rounded-full"
                      style={{ width: `${Math.max(6, Math.round((count / maxTypeCount) * 100))}%` }}
                    />
                  </div>
                  <span className="font-mono w-6 text-right text-slate-300 tabular-nums">{count}</span>
                </div>
              ))}
            </div>
            {data.nameservers && data.nameservers.length > 0 && (
              <div className="pt-2 border-t border-slate-800/70 text-[11px] font-mono text-slate-400 break-all">
                NS: {data.nameservers.join(' · ')}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Record Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-slate-400 tabular-nums">
          Domain: <span className="font-mono text-slate-200">{data.domain}</span>
          <span className="mx-2" aria-hidden="true">·</span>
          <span>{filtered.length} shown</span>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#090E1A] border border-slate-800/80 rounded-lg">
          {types.map((t) => {
            const count = t === 'ALL' ? (data.totalRecords ?? records.length) : countsByType[t] ?? 0;
            if (t === 'PTR' && count === 0) return null;
            return (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                  typeFilter === t
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {t} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="p-6 rounded-xl bg-[#090E1A] border border-slate-800/80 text-sm text-slate-400 text-center">
          No {typeFilter === 'ALL' ? '' : `${typeFilter} `}DNS records were returned for this domain.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-800/80">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800/80 bg-[#0C1322] text-xs font-medium text-slate-400">
                <th className="py-3 px-4 w-24">Type</th>
                <th className="py-3 px-4">Hostname</th>
                <th className="py-3 px-4">Record Value</th>
                <th className="py-3 px-4 text-right w-24">TTL</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-xs">
              {filtered.map((rec, idx) => (
                <tr key={`${rec.type}_${idx}`} className="hover:bg-slate-800/30">
                  <td className="py-3 px-4 font-mono font-semibold text-emerald-400">{rec.type}</td>
                  <td className="py-3 px-4 font-mono text-slate-300">{rec.hostname}</td>
                  <td className="py-3 px-4 font-mono text-slate-100 break-all">{rec.value}</td>
                  <td className="py-3 px-4 text-right font-mono text-slate-400 tabular-nums">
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
          <h4 className="text-xs font-semibold text-slate-300">
            Multi-Resolver Propagation Check (IPv4 A Records)
          </h4>
          <div className="overflow-x-auto rounded-xl border border-slate-800/80">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800/80 bg-[#0C1322] text-xs font-medium text-slate-400">
                  <th className="py-2.5 px-4">Resolver</th>
                  <th className="py-2.5 px-4">IP</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Resolved Records</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-xs">
                {data.propagationChecks.map((chk) => (
                  <tr key={chk.resolverIp} className="hover:bg-slate-800/30">
                    <td className="py-2.5 px-4 text-slate-200">{chk.resolver}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-400">{chk.resolverIp}</td>
                    <td className="py-2.5 px-4 font-mono tabular-nums">
                      {chk.status === 'ok' ? (
                        <span className="text-emerald-400">{chk.latencyMs} ms</span>
                      ) : (
                        <span className="text-red-400">{chk.error || 'Error'}</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-300 break-all">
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
        <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-1">
          <div className="text-xs text-slate-400">Website Availability</div>
          <div className="flex items-center gap-2 text-base font-semibold">
            {data.available ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <span className="text-emerald-400">Available / Reachable</span>
              </>
            ) : (
              <>
                <XCircle className="w-4 h-4 text-red-400" />
                <span className="text-red-400">Unavailable</span>
              </>
            )}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-1">
          <div className="text-xs text-slate-400">HTTP Status Code</div>
          <div className="font-mono text-base font-semibold text-slate-100 tabular-nums">
            {data.httpStatus !== null ? `${data.httpStatus} ${data.reason}` : data.reason}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-1">
          <div className="text-xs text-slate-400">Response Time</div>
          <div className="font-mono text-base font-semibold text-slate-100 tabular-nums">
            {data.responseTimeMs !== null ? `${data.responseTimeMs} ms` : '—'}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-1">
          <div className="text-xs text-slate-400">HTTPS / TLS Listener</div>
          <div
            className={`text-sm font-semibold ${
              data.sslAvailable === true
                ? 'text-emerald-400'
                : data.sslAvailable === false
                ? 'text-red-400'
                : 'text-slate-300'
            }`}
          >
            {data.sslAvailable === true
              ? 'TLS Port 443 Reachable'
              : data.sslAvailable === false
              ? 'TLS Unavailable / Failed'
              : 'Not Checked'}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-1">
          <div className="text-xs text-slate-400">Redirect Detected</div>
          <div className="text-sm font-semibold text-slate-100">
            {data.redirectDetected ? 'Yes (URL Changed)' : 'No'}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-1">
          <div className="text-xs text-slate-400">Last Checked</div>
          <div className="font-mono text-xs text-slate-200 tabular-nums">
            {new Date(data.checkedAt).toLocaleString()}
          </div>
        </div>

        <div className="sm:col-span-2 lg:col-span-3 p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-1">
          <div className="text-xs text-slate-400">Final Resolved URL</div>
          <div className="font-mono text-xs text-slate-200 break-all">{data.finalUrl}</div>
        </div>

        {data.errorDetails && (
          <div className="sm:col-span-2 lg:col-span-3 p-4 rounded-xl bg-red-950/25 border border-red-900/50 text-xs text-red-300">
            Error details: {data.errorDetails}
          </div>
        )}
      </div>

      {data.protocolChecks && data.protocolChecks.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-semibold text-slate-300">HTTP vs HTTPS Protocol Comparison</h4>
          <div className="overflow-x-auto rounded-xl border border-slate-800/80">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800/80 bg-[#0C1322] text-xs font-medium text-slate-400">
                  <th className="py-2.5 px-4">Protocol</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Response</th>
                  <th className="py-2.5 px-4">Redirect Location</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-xs">
                {data.protocolChecks.map((pc) => (
                  <tr key={pc.protocol} className="hover:bg-slate-800/30">
                    <td className="py-2.5 px-4 font-mono uppercase text-slate-200">{pc.protocol}</td>
                    <td className="py-2.5 px-4 font-mono tabular-nums">
                      <span className={pc.available ? 'text-emerald-400' : 'text-red-400'}>
                        {pc.httpStatus ?? (pc.error || 'Unreachable')}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-300 tabular-nums">
                      {pc.responseTimeMs !== null ? `${pc.responseTimeMs} ms` : '—'}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-400 break-all">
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
          <h4 className="text-xs font-semibold text-slate-300">Captured HTTP Response Headers</h4>
          <div className="overflow-x-auto rounded-xl border border-slate-800/80">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800/80 bg-[#0C1322] text-xs font-medium text-slate-400">
                  <th className="py-2.5 px-4 w-56">Header Name</th>
                  <th className="py-2.5 px-4">Observed Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-xs">
                {Object.entries(data.responseHeaders).map(([key, val]) => (
                  <tr key={key} className="hover:bg-slate-800/30">
                    <td className="py-2.5 px-4 font-mono text-emerald-400">{key}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-200 break-all">{val}</td>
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
        <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-1">
          <div className="text-xs text-slate-400">Original URL</div>
          <div className="font-mono text-xs text-slate-200 break-all">{data.originalUrl}</div>
        </div>
        <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-1">
          <div className="text-xs text-slate-400">Final Destination URL</div>
          <div className="font-mono text-xs text-emerald-300 break-all">{data.finalUrl}</div>
        </div>
        <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-1">
          <div className="text-xs text-slate-400">Hops & Loop Check</div>
          <div className="flex items-center gap-2 font-mono text-sm font-semibold tabular-nums">
            <span className="text-slate-100">{data.redirectCount} hop(s)</span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            {data.hasLoop ? (
              <span className="text-red-400">Loop</span>
            ) : (
              <span className="text-emerald-400">Clean</span>
            )}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-1">
          <div className="text-xs text-slate-400">301/308 vs 302/307</div>
          <div className="font-mono text-sm font-semibold tabular-nums text-slate-200">
            {data.permanentCount ?? 0} Perm · {data.temporaryCount ?? 0} Temp
          </div>
        </div>
      </div>

      {data.wwwConsistency && (
        <div className="p-3.5 rounded-xl bg-[#090E1A] border border-slate-800/80 text-xs text-slate-300">
          Canonicalization check: <span className="text-slate-100 font-medium">{data.wwwConsistency}</span>
        </div>
      )}

      {data.errorDetails && (
        <div className="p-4 rounded-xl bg-red-950/25 border border-red-900/50 text-xs text-red-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{data.errorDetails}</span>
        </div>
      )}

      {data.chain.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-slate-800/80">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800/80 bg-[#0C1322] text-xs font-medium text-slate-400">
                <th className="py-3 px-4 w-16">Hop</th>
                <th className="py-3 px-4 w-24">Status</th>
                <th className="py-3 px-4">URL</th>
                <th className="py-3 px-4">Location Header</th>
                <th className="py-3 px-4 text-right w-24">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-xs">
              {data.chain.map((hop) => (
                <tr key={hop.step} className="hover:bg-slate-800/30">
                  <td className="py-3 px-4 font-mono text-slate-400 tabular-nums">#{hop.step}</td>
                  <td className="py-3 px-4 font-mono tabular-nums">
                    <span
                      className={
                        hop.statusCode && hop.statusCode >= 400
                          ? 'text-red-400'
                          : hop.statusCode && hop.statusCode >= 300
                          ? 'text-amber-400'
                          : 'text-emerald-400'
                      }
                    >
                      {hop.statusCode ?? '—'}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-200 break-all">{hop.url || '—'}</td>
                  <td className="py-3 px-4 font-mono text-slate-400 break-all">
                    {hop.location ? (
                      <span className="inline-flex items-center gap-1.5">
                        <ArrowRight className="w-3 h-3 text-slate-500 shrink-0" />
                        {hop.location}
                      </span>
                    ) : (
                      'Final Destination'
                    )}
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-slate-400 tabular-nums">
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
          <h4 className="text-xs font-semibold text-slate-300">
            HTTP / HTTPS / WWW Variant Consistency
          </h4>
          <div className="overflow-x-auto rounded-xl border border-slate-800/80">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800/80 bg-[#0C1322] text-xs font-medium text-slate-400">
                  <th className="py-2.5 px-4">Variant</th>
                  <th className="py-2.5 px-4">Hops</th>
                  <th className="py-2.5 px-4">Final Status</th>
                  <th className="py-2.5 px-4">Final URL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-xs">
                {data.variantComparisons.map((v) => (
                  <tr key={v.label} className="hover:bg-slate-800/30">
                    <td className="py-2.5 px-4 font-medium text-slate-200">{v.label}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-300 tabular-nums">{v.hopCount}</td>
                    <td className="py-2.5 px-4 font-mono tabular-nums">
                      {v.error ? (
                        <span className="text-red-400">{v.error}</span>
                      ) : (
                        <span className="text-emerald-400">{v.finalStatus ?? '—'}</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-300 break-all">{v.finalUrl}</td>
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
        <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80">
          <div className="text-xs text-slate-400">Total Links</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
            {data.totalLinks}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80">
          <div className="text-xs text-slate-400">Working</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
            {data.workingLinks}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80">
          <div className="text-xs text-slate-400">Broken</div>
          <div
            className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${
              data.brokenLinks > 0 ? 'text-red-400' : 'text-slate-100'
            }`}
          >
            {data.brokenLinks}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80">
          <div className="text-xs text-slate-400">Redirected</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-amber-400 tabular-nums">
            {data.redirectedLinks ?? 0}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80">
          <div className="text-xs text-slate-400">Internal / External</div>
          <div className="mt-1 font-mono text-lg font-semibold text-slate-200 tabular-nums">
            {data.internalLinksCount ?? '—'} / {data.externalLinksCount ?? '—'}
          </div>
        </div>
      </div>

      {data.crawlDepthNote && (
        <div className="p-3 rounded-lg bg-[#090E1A] border border-slate-800/80 text-xs text-slate-400 flex items-center gap-2">
          <Info className="w-4 h-4 text-blue-400 shrink-0" />
          <span>{data.crawlDepthNote}</span>
        </div>
      )}

      {data.errorDistribution && Object.keys(data.errorDistribution).length > 0 && (
        <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 flex flex-wrap items-center gap-4 text-xs">
          <span className="text-slate-400 font-medium">Issue Breakdown:</span>
          {Object.entries(data.errorDistribution).map(([cat, count]) => (
            <span key={cat} className="font-mono text-slate-200 tabular-nums">
              {cat.toUpperCase()}: <span className="text-red-400">{count}</span>
            </span>
          ))}
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#090E1A] border border-slate-800/80 rounded-lg w-fit">
          {(['all', 'broken', 'working', 'redirected'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap ${
                filter === tab ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Filter by URL, anchor, or code..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-[#090E1A] border border-slate-800 rounded-lg text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
          />
        </div>
      </div>

      {filteredLinks.length === 0 ? (
        <div className="p-6 rounded-xl bg-[#090E1A] border border-slate-800/80 text-sm text-slate-400 text-center">
          No links match the current filter criteria.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-800/80">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800/80 bg-[#0C1322] text-xs font-medium text-slate-400">
                <th className="py-3 px-4 w-28">HTTP Status</th>
                <th className="py-3 px-4 w-24">Scope</th>
                <th className="py-3 px-4">Destination URL</th>
                <th className="py-3 px-4">Source Page</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-xs">
              {filteredLinks.map((link, idx) => (
                <tr key={`${link.url}_${idx}`} className="hover:bg-slate-800/30">
                  <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                    <span className={link.broken ? 'text-red-400 font-semibold' : 'text-emerald-400'}>
                      {link.statusCode ?? 'ERR'} · {link.broken ? 'Broken' : 'OK'}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-400 capitalize">
                    {link.scope ?? '—'}
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-200 break-all">
                    <div className="inline-flex items-center gap-1.5">
                      {link.url}
                      <ExternalLink className="w-3 h-3 text-slate-500 shrink-0" />
                    </div>
                    {link.anchorText && (
                      <div className="text-[11px] font-sans text-slate-500 mt-0.5">
                        Anchor: {link.anchorText}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-400 break-all">{link.sourcePage}</td>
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
        <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80">
          <div className="text-xs text-slate-400">Open Ports Detected</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
            {data.openPorts.length}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80">
          <div className="text-xs text-slate-400">Target / Resolved IP</div>
          <div className="mt-1 font-mono text-sm font-medium text-slate-200">
            {data.resolvedIp || data.target}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80">
          <div className="text-xs text-slate-400">Scan Status</div>
          <div className="mt-1 text-sm font-semibold text-emerald-400 capitalize">
            {data.scanStatus}
            {data.scannedPortsCount !== null ? ` · ${data.scannedPortsCount} checked` : ''}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80">
          <div className="text-xs text-slate-400">Probe Duration</div>
          <div className="mt-1 font-mono text-sm font-medium text-slate-200 tabular-nums">
            {data.scanDurationMs !== null && data.scanDurationMs !== undefined
              ? `${data.scanDurationMs} ms`
              : 'Measured'}
          </div>
        </div>
      </div>

      <div className="p-3.5 rounded-xl bg-[#090E1A] border border-slate-800/80 text-xs text-slate-300 flex items-start gap-2.5">
        <Info className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
        <span>
          Open TCP ports confirm network reachability only and do not indicate confirmed software
          vulnerabilities. Review exposed administrative or database services against firewall policy.
        </span>
      </div>

      {data.openPorts.length === 0 ? (
        <div className="p-6 rounded-xl bg-[#090E1A] border border-slate-800/80 text-sm text-slate-300 text-center">
          No open ports were reported in the scanned range for {data.target}.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-800/80">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800/80 bg-[#0C1322] text-xs font-medium text-slate-400">
                <th className="py-3 px-4 w-24">Port</th>
                <th className="py-3 px-4 w-24">Protocol</th>
                <th className="py-3 px-4">Service</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Exposure Context</th>
                <th className="py-3 px-4 w-24">State</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-xs">
              {data.openPorts.map((port) => (
                <tr key={`${port.protocol}_${port.port}`} className="hover:bg-slate-800/30">
                  <td className="py-3 px-4 font-mono font-semibold text-emerald-400 tabular-nums">
                    {port.port}
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-300">{port.protocol}</td>
                  <td className="py-3 px-4 text-slate-200">{port.service}</td>
                  <td className="py-3 px-4 text-slate-300">{port.category || 'Network / Other'}</td>
                  <td className="py-3 px-4 text-slate-400">
                    {port.exposureLevel || 'Informational'}
                  </td>
                  <td className="py-3 px-4 font-mono text-amber-400 uppercase">{port.state}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data.customPortsChecked && data.customPortsChecked.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-semibold text-slate-300">Custom Ports Probed</h4>
          <div className="overflow-x-auto rounded-xl border border-slate-800/80">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800/80 bg-[#0C1322] text-xs font-medium text-slate-400">
                  <th className="py-2.5 px-4 w-28">Port</th>
                  <th className="py-2.5 px-4">Service</th>
                  <th className="py-2.5 px-4">Category</th>
                  <th className="py-2.5 px-4 w-28">TCP State</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-xs">
                {data.customPortsChecked.map((cp) => (
                  <tr key={cp.port} className="hover:bg-slate-800/30">
                    <td className="py-2.5 px-4 font-mono text-slate-200 tabular-nums">{cp.port}</td>
                    <td className="py-2.5 px-4 text-slate-300">{cp.service}</td>
                    <td className="py-2.5 px-4 text-slate-400">{cp.category}</td>
                    <td className="py-2.5 px-4 font-mono uppercase">
                      <span
                        className={
                          cp.state === 'open'
                            ? 'text-amber-400'
                            : cp.state === 'closed'
                            ? 'text-slate-400'
                            : 'text-blue-400'
                        }
                      >
                        {cp.state}
                      </span>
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
        <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-1">
          <div className="text-xs text-slate-400">Certificate Validity</div>
          <div className="flex items-center gap-2 text-sm font-semibold">
            {data.valid === true ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <span className="text-emerald-400">Valid</span>
              </>
            ) : data.valid === false ? (
              <>
                <XCircle className="w-4 h-4 text-red-400" />
                <span className="text-red-400">Invalid / Expired</span>
              </>
            ) : (
              <span className="text-slate-300">Not Reported</span>
            )}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-1">
          <div className="text-xs text-slate-400">SAN Hostname Match</div>
          <div
            className={`text-sm font-semibold ${
              data.hostnameMatch === true
                ? 'text-emerald-400'
                : data.hostnameMatch === false
                ? 'text-red-400'
                : 'text-slate-300'
            }`}
          >
            {data.hostnameMatch === true
              ? 'Verified Match'
              : data.hostnameMatch === false
              ? 'Mismatch'
              : 'Not Reported'}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-1">
          <div className="text-xs text-slate-400">Certificate Expiry</div>
          <div className="font-mono text-xs text-slate-200 tabular-nums">
            {data.validTo ? new Date(data.validTo).toLocaleDateString() : 'Not reported'}
            {data.daysRemaining !== null ? ` (${data.daysRemaining}d remaining)` : ''}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-1">
          <div className="text-xs text-slate-400">Supported TLS Versions</div>
          <div className="font-mono text-xs text-slate-200">
            {Array.isArray(data.tlsVersions) && data.tlsVersions.length > 0
              ? data.tlsVersions.join(' · ')
              : 'Not reported'}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-2 text-xs">
          <div className="text-slate-400">Issuer & Subject</div>
          <div className="text-slate-200 font-medium break-all">
            Issuer: <span className="font-mono text-slate-300">{data.issuer || 'Not reported'}</span>
          </div>
          <div className="text-slate-200 font-medium break-all">
            Subject: <span className="font-mono text-slate-300">{data.subject || data.target}</span>
          </div>
          {data.negotiatedCipher && (
            <div className="text-slate-200 font-medium break-all">
              Negotiated Cipher: <span className="font-mono text-emerald-400">{data.negotiatedCipher}</span>
            </div>
          )}
        </div>

        {data.sanNames && data.sanNames.length > 0 && (
          <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-2 text-xs">
            <div className="text-slate-400">Subject Alternative Names ({data.sanNames.length})</div>
            <div className="font-mono text-slate-300 break-all max-h-24 overflow-y-auto">
              {data.sanNames.join(' · ')}
            </div>
          </div>
        )}
      </div>

      {data.certificateChain && data.certificateChain.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-semibold text-slate-300">Observed Certificate Chain</h4>
          <div className="overflow-x-auto rounded-xl border border-slate-800/80">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800/80 bg-[#0C1322] text-xs font-medium text-slate-400">
                  <th className="py-2.5 px-4">Level</th>
                  <th className="py-2.5 px-4">Subject</th>
                  <th className="py-2.5 px-4">Issuer</th>
                  <th className="py-2.5 px-4">Valid To</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-xs">
                {data.certificateChain.map((c, idx) => (
                  <tr key={`${c.subject}_${idx}`} className="hover:bg-slate-800/30">
                    <td className="py-2.5 px-4 font-mono text-slate-400">#{idx + 1}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-200">{c.subject}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-300">{c.issuer}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-400 tabular-nums">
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
          <h3 className="text-xs font-semibold text-slate-300">
            Security Findings & Configuration Warnings
          </h3>
          <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800/80 bg-[#090E1A]">
            {(data.findings ?? []).map((f, i) => (
              <div key={i} className="p-4 flex items-start gap-3 text-xs">
                {f.severity === 'critical' ? (
                  <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                )}
                <div>
                  <div className="font-semibold text-slate-200">{f.title}</div>
                  <div className="text-slate-400 mt-0.5">{f.detail}</div>
                </div>
              </div>
            ))}
            {data.warnings
              .filter((w) => !data.findings.some((f) => w.includes(f.title)))
              .map((w, i) => (
                <div key={`w_${i}`} className="p-4 flex items-start gap-3 text-xs">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <div className="text-slate-300">{w}</div>
                </div>
              ))}
          </div>
        </div>
      ) : (
        <div className="p-4 rounded-xl bg-emerald-950/20 border border-emerald-900/40 text-xs text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>No TLS configuration warnings or vulnerabilities flagged in API response.</span>
        </div>
      )}
    </div>
  );
}

function PingResultView({ data }: { data: PingNormalizedResult }) {
  const metrics: Array<{ label: string; value: string }> = [
    { label: 'Target Hostname', value: data.resolvedIp ? `${data.target} (${data.resolvedIp})` : data.target },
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
    { label: 'Min RTT', value: data.minLatencyMs, color: 'bg-emerald-500' },
    { label: 'Avg RTT', value: data.avgLatencyMs, color: 'bg-blue-500' },
    { label: 'Max RTT', value: data.maxLatencyMs, color: 'bg-amber-500' },
  ].filter((b): b is { label: string; value: number; color: string } => b.value !== null);

  const maxBar = Math.max(...rttBars.map((b) => b.value), 1);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {metrics.map((m) => (
          <div key={m.label} className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-1">
            <div className="text-xs text-slate-400">{m.label}</div>
            <div className="font-mono text-sm font-semibold text-slate-100 tabular-nums">
              {m.value}
            </div>
          </div>
        ))}
      </div>

      {rttBars.length > 0 && (
        <div className="p-5 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-3">
          <div className="text-xs font-semibold text-slate-300">Round-Trip Latency Profile</div>
          {rttBars.map((bar) => (
            <div key={bar.label} className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-slate-400">{bar.label}</span>
                <span className="font-mono text-slate-200 tabular-nums">{bar.value} ms</span>
              </div>
              <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                <div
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

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="sm:col-span-2 p-4 rounded-xl bg-[#090E1A] border border-slate-800/80">
          <div className="text-xs text-slate-400">Performance Summary</div>
          <div className="mt-1 text-sm font-semibold text-slate-100">{data.performanceSummary}</div>
        </div>
        <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80">
          <div className="text-xs text-slate-400">HTTP Status</div>
          <div className="mt-1 font-mono text-sm font-semibold text-emerald-400 tabular-nums">
            {data.httpStatus ?? '—'}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80">
          <div className="text-xs text-slate-400">Primary Bottleneck</div>
          <div className="mt-1 font-mono text-xs font-semibold text-amber-300">
            {data.bottleneckStage || 'Not isolated'}
          </div>
        </div>
      </div>

      {(data.pageSizeBytes !== undefined && data.pageSizeBytes !== null) ||
      (data.resourceCount !== undefined && data.resourceCount !== null) ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {data.pageSizeBytes !== undefined && data.pageSizeBytes !== null && (
            <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80">
              <div className="text-xs text-slate-400">Reported Payload Size</div>
              <div className="mt-1 font-mono text-sm font-semibold text-slate-100 tabular-nums">
                {(data.pageSizeBytes / 1024).toFixed(1)} KB ({data.pageSizeBytes} bytes)
              </div>
            </div>
          )}
          {data.resourceCount !== undefined && data.resourceCount !== null && (
            <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80">
              <div className="text-xs text-slate-400">Reported Resource Count</div>
              <div className="mt-1 font-mono text-sm font-semibold text-slate-100 tabular-nums">
                {data.resourceCount} requests
              </div>
            </div>
          )}
        </div>
      ) : null}

      {phases.length === 0 ? (
        <div className="p-5 rounded-xl bg-[#090E1A] border border-slate-800/80 text-xs text-slate-400">
          No granular timing breakdown metrics were returned by the API for this request.
        </div>
      ) : (
        <div className="space-y-3 p-5 rounded-xl bg-[#090E1A] border border-slate-800/80">
          {phases.map((phase) => {
            const pct = Math.min(100, Math.max(4, Math.round(((phase.value ?? 0) / maxMs) * 100)));
            return (
              <div key={phase.label} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300 font-medium">{phase.label}</span>
                  <span className="font-mono text-slate-100 tabular-nums">{phase.value} ms</span>
                </div>
                <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 rounded-full transition-all duration-300"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {historicalTrend.length >= 2 && (
        <div className="p-5 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-3">
          <div className="text-xs font-semibold text-slate-300">
            Recent Load Time Trend ({historicalTrend.length} runs)
          </div>
          <div className="flex items-end gap-3 h-24 pt-2">
            {historicalTrend.map((point, idx) => {
              const hPct = Math.max(12, Math.round((point.ms / maxHistMs) * 100));
              return (
                <div key={point.id} className="flex-1 flex flex-col items-center gap-1.5 min-w-0">
                  <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                    {point.ms}ms
                  </span>
                  <div className="w-full bg-slate-800/70 rounded-t-md h-14 flex items-end overflow-hidden">
                    <div
                      className="w-full bg-blue-500/80 rounded-t-md"
                      style={{ height: `${hPct}%` }}
                    />
                  </div>
                  <span className="font-mono text-[10px] text-slate-500">#{idx + 1}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
