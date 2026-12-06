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
import { MP_INPUT_CLASS, MpCopyButton } from '../ui/MonochromePrimitives.tsx';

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
        <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] text-xs text-[#666666]">
          Structured telemetry is unavailable for this scan record.
        </div>
        {raw && Object.keys(raw).length > 0 && (
          <pre className="p-4 rounded-xl bg-[#111111] border border-[#222222] text-xs font-mono text-[#E5E5E5] overflow-x-auto max-h-96">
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
        <div className="border-t border-[#E5E5E5] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowRaw((prev) => !prev)}
              className="text-xs font-medium text-[#666666] hover:text-black transition-colors cursor-pointer"
            >
              {showRaw ? 'Hide Raw Geekflare Response' : 'Inspect Raw Geekflare JSON'}
            </button>
            {showRaw && <MpCopyButton value={JSON.stringify(raw, null, 2)} label="Copy JSON" />}
          </div>
          {showRaw && (
            <pre className="mt-3 p-4 rounded-xl bg-[#111111] border border-[#222222] text-xs font-mono text-[#E5E5E5] overflow-x-auto max-h-96">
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
        <div className="p-3.5 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5]">
          <div className="text-xs text-[#666666]">Total DNS Records</div>
          <div className="mt-1 font-mono text-xl font-semibold text-black tabular-nums">
            {data.totalRecords ?? records.length}
          </div>
        </div>
        <div className="p-3.5 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5]">
          <div className="text-xs text-[#666666]">Authoritative NS</div>
          <div className="mt-1 font-mono text-xl font-semibold text-black tabular-nums">
            {data.nameservers?.length ?? countsByType.NS ?? 0}
          </div>
        </div>
        <div className="p-3.5 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5]">
          <div className="text-xs text-[#666666]">TTL Range (Min / Avg)</div>
          <div className="mt-1 font-mono text-sm font-semibold text-black tabular-nums">
            {data.ttlSummary?.minTtl !== null && data.ttlSummary?.minTtl !== undefined
              ? `${data.ttlSummary.minTtl}s / ${data.ttlSummary.avgTtl ?? '—'}s`
              : 'Not reported'}
          </div>
        </div>
        <div className="p-3.5 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5]">
          <div className="text-xs text-[#666666]">Duplicate Entries</div>
          <div className="mt-1 font-mono text-xl font-semibold text-black tabular-nums">
            {data.duplicateRecordsCount ?? 0}
          </div>
        </div>
      </div>

      {/* Email Authentication & Nameserver Panel */}
      {(data.emailSecurity || (data.nameservers && data.nameservers.length > 0)) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {data.emailSecurity && (
            <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] space-y-3">
              <div className="text-xs font-semibold text-black">
                Email Authentication Configuration
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="p-2.5 rounded-lg bg-white border border-[#E5E5E5]">
                  <div className="text-[#888888]">SPF</div>
                  <div
                    className={`mt-0.5 font-semibold ${
                      data.emailSecurity.spfPresent ? 'text-black' : 'text-[#666666]'
                    }`}
                  >
                    {data.emailSecurity.spfPresent ? 'Present' : 'Missing'}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-white border border-[#E5E5E5]">
                  <div className="text-[#888888]">DMARC</div>
                  <div
                    className={`mt-0.5 font-semibold ${
                      data.emailSecurity.dmarcPresent ? 'text-black' : 'text-[#666666]'
                    }`}
                  >
                    {data.emailSecurity.dmarcPresent
                      ? data.emailSecurity.dmarcPolicy
                        ? `p=${data.emailSecurity.dmarcPolicy}`
                        : 'Present'
                      : 'Missing'}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-white border border-[#E5E5E5]">
                  <div className="text-[#888888]">DKIM</div>
                  <div
                    className={`mt-0.5 font-semibold ${
                      !data.emailSecurity.dkimChecked
                        ? 'text-[#888888]'
                        : data.emailSecurity.dkimPresent
                        ? 'text-black'
                        : 'text-[#666666]'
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
                <div className="font-mono text-[11px] text-[#444444] break-all">
                  SPF: {data.emailSecurity.spfRecord}
                </div>
              )}
              {data.emailSecurity.dmarcRecord && (
                <div className="font-mono text-[11px] text-[#444444] break-all">
                  DMARC: {data.emailSecurity.dmarcRecord}
                </div>
              )}
            </div>
          )}

          <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] space-y-3">
            <div className="text-xs font-semibold text-black">
              Record Distribution & Nameservers
            </div>
            <div className="space-y-1.5">
              {Object.entries(countsByType).map(([type, count]) => (
                <div key={type} className="flex items-center gap-2 text-xs">
                  <span className="font-mono font-semibold w-12 text-black shrink-0">{type}</span>
                  <div className="flex-1 h-2 rounded-full bg-[#E5E5E5] overflow-hidden">
                    <div
                      className="h-full bg-black rounded-full"
                      style={{ width: `${Math.max(6, Math.round((count / maxTypeCount) * 100))}%` }}
                    />
                  </div>
                  <span className="font-mono w-6 text-right text-[#111111] tabular-nums">{count}</span>
                </div>
              ))}
            </div>
            {data.nameservers && data.nameservers.length > 0 && (
              <div className="pt-2 border-t border-[#E5E5E5] text-[11px] font-mono text-[#666666] break-all">
                NS: {data.nameservers.join(' · ')}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Record Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-[#666666] tabular-nums">
          Domain: <span className="font-mono text-black font-medium">{data.domain}</span>
          <span className="mx-2" aria-hidden="true">·</span>
          <span>{filtered.length} shown</span>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F7F7F7] border border-[#E5E5E5] rounded-lg">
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
                    ? 'bg-black text-white'
                    : 'text-[#666666] hover:text-black'
                }`}
              >
                {t} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="p-6 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] text-sm text-[#666666] text-center">
          No {typeFilter === 'ALL' ? '' : `${typeFilter} `}DNS records were returned for this domain.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#E5E5E5]">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E5E5E5] bg-[#F7F7F7] text-xs font-medium text-[#666666]">
                <th className="py-3 px-4 w-24">Type</th>
                <th className="py-3 px-4">Hostname</th>
                <th className="py-3 px-4">Record Value</th>
                <th className="py-3 px-4 text-right w-24">TTL</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E5E5] text-xs">
              {filtered.map((rec, idx) => (
                <tr key={`${rec.type}_${idx}`} className="hover:bg-[#F7F7F7]">
                  <td className="py-3 px-4 font-mono font-semibold text-black">{rec.type}</td>
                  <td className="py-3 px-4 font-mono text-[#444444]">{rec.hostname}</td>
                  <td className="py-3 px-4 font-mono text-black break-all">{rec.value}</td>
                  <td className="py-3 px-4 text-right font-mono text-[#666666] tabular-nums">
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
          <h4 className="text-xs font-semibold text-black">
            Multi-Resolver Propagation Check (IPv4 A Records)
          </h4>
          <div className="overflow-x-auto rounded-xl border border-[#E5E5E5]">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5E5E5] bg-[#F7F7F7] text-xs font-medium text-[#666666]">
                  <th className="py-2.5 px-4">Resolver</th>
                  <th className="py-2.5 px-4">IP</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Resolved Records</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E5E5] text-xs">
                {data.propagationChecks.map((chk) => (
                  <tr key={chk.resolverIp} className="hover:bg-[#F7F7F7]">
                    <td className="py-2.5 px-4 text-[#111111] font-medium">{chk.resolver}</td>
                    <td className="py-2.5 px-4 font-mono text-[#666666]">{chk.resolverIp}</td>
                    <td className="py-2.5 px-4 font-mono tabular-nums">
                      {chk.status === 'ok' ? (
                        <span className="text-black font-semibold">{chk.latencyMs} ms</span>
                      ) : (
                        <span className="text-[#666666]">{chk.error || 'Error'}</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#444444] break-all">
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
        <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] space-y-1">
          <div className="text-xs text-[#666666]">Website Availability</div>
          <div className="flex items-center gap-2 text-base font-semibold">
            {data.available ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-black" />
                <span className="text-black">Available / Reachable</span>
              </>
            ) : (
              <>
                <XCircle className="w-4 h-4 text-[#666666]" />
                <span className="text-[#444444]">Unavailable</span>
              </>
            )}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] space-y-1">
          <div className="text-xs text-[#666666]">HTTP Status Code</div>
          <div className="font-mono text-base font-semibold text-black tabular-nums">
            {data.httpStatus !== null ? `${data.httpStatus} ${data.reason}` : data.reason}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] space-y-1">
          <div className="text-xs text-[#666666]">Response Time</div>
          <div className="font-mono text-base font-semibold text-black tabular-nums">
            {data.responseTimeMs !== null ? `${data.responseTimeMs} ms` : '—'}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] space-y-1">
          <div className="text-xs text-[#666666]">HTTPS / TLS Listener</div>
          <div
            className={`text-sm font-semibold ${
              data.sslAvailable === true
                ? 'text-black'
                : data.sslAvailable === false
                ? 'text-[#666666]'
                : 'text-[#444444]'
            }`}
          >
            {data.sslAvailable === true
              ? 'TLS Port 443 Reachable'
              : data.sslAvailable === false
              ? 'TLS Unavailable / Failed'
              : 'Not Checked'}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] space-y-1">
          <div className="text-xs text-[#666666]">Redirect Detected</div>
          <div className="text-sm font-semibold text-black">
            {data.redirectDetected ? 'Yes (URL Changed)' : 'No'}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] space-y-1">
          <div className="text-xs text-[#666666]">Last Checked</div>
          <div className="font-mono text-xs text-[#111111] tabular-nums">
            {new Date(data.checkedAt).toLocaleString()}
          </div>
        </div>

        <div className="sm:col-span-2 lg:col-span-3 p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] space-y-1">
          <div className="text-xs text-[#666666]">Final Resolved URL</div>
          <div className="font-mono text-xs text-black break-all">{data.finalUrl}</div>
        </div>

        {data.errorDetails && (
          <div className="sm:col-span-2 lg:col-span-3 p-4 rounded-xl bg-[#F7F7F7] border border-black text-xs text-[#111111]">
            Error details: {data.errorDetails}
          </div>
        )}
      </div>

      {data.protocolChecks && data.protocolChecks.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-semibold text-black">HTTP vs HTTPS Protocol Comparison</h4>
          <div className="overflow-x-auto rounded-xl border border-[#E5E5E5]">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5E5E5] bg-[#F7F7F7] text-xs font-medium text-[#666666]">
                  <th className="py-2.5 px-4">Protocol</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Response</th>
                  <th className="py-2.5 px-4">Redirect Location</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E5E5] text-xs">
                {data.protocolChecks.map((pc) => (
                  <tr key={pc.protocol} className="hover:bg-[#F7F7F7]">
                    <td className="py-2.5 px-4 font-mono uppercase text-black font-semibold">
                      {pc.protocol}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums">
                      <span className={pc.available ? 'text-black font-semibold' : 'text-[#666666]'}>
                        {pc.httpStatus ?? (pc.error || 'Unreachable')}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#444444] tabular-nums">
                      {pc.responseTimeMs !== null ? `${pc.responseTimeMs} ms` : '—'}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#666666] break-all">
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
          <h4 className="text-xs font-semibold text-black">Captured HTTP Response Headers</h4>
          <div className="overflow-x-auto rounded-xl border border-[#E5E5E5]">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5E5E5] bg-[#F7F7F7] text-xs font-medium text-[#666666]">
                  <th className="py-2.5 px-4 w-56">Header Name</th>
                  <th className="py-2.5 px-4">Observed Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E5E5] text-xs">
                {Object.entries(data.responseHeaders).map(([key, val]) => (
                  <tr key={key} className="hover:bg-[#F7F7F7]">
                    <td className="py-2.5 px-4 font-mono font-semibold text-black">{key}</td>
                    <td className="py-2.5 px-4 font-mono text-[#444444] break-all">{val}</td>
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
        <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] space-y-1">
          <div className="text-xs text-[#666666]">Original URL</div>
          <div className="font-mono text-xs text-[#111111] break-all">{data.originalUrl}</div>
        </div>
        <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] space-y-1">
          <div className="text-xs text-[#666666]">Final Destination URL</div>
          <div className="font-mono text-xs text-black font-semibold break-all">
            {data.finalUrl}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] space-y-1">
          <div className="text-xs text-[#666666]">Hops & Loop Check</div>
          <div className="flex items-center gap-2 font-mono text-sm font-semibold tabular-nums">
            <span className="text-black">{data.redirectCount} hop(s)</span>
            <span className="text-[#CCCCCC]" aria-hidden="true">·</span>
            <span className={data.hasLoop ? 'text-black underline' : 'text-[#444444]'}>
              {data.hasLoop ? 'Loop' : 'Clean'}
            </span>
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] space-y-1">
          <div className="text-xs text-[#666666]">301/308 vs 302/307</div>
          <div className="font-mono text-sm font-semibold tabular-nums text-black">
            {data.permanentCount ?? 0} Perm · {data.temporaryCount ?? 0} Temp
          </div>
        </div>
      </div>

      {data.wwwConsistency && (
        <div className="p-3.5 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] text-xs text-[#444444]">
          Canonicalization check: <span className="text-black font-semibold">{data.wwwConsistency}</span>
        </div>
      )}

      {data.errorDetails && (
        <div className="p-4 rounded-xl bg-[#F7F7F7] border border-black text-xs text-[#111111] flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-black" />
          <span>{data.errorDetails}</span>
        </div>
      )}

      {data.chain.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-[#E5E5E5]">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E5E5E5] bg-[#F7F7F7] text-xs font-medium text-[#666666]">
                <th className="py-3 px-4 w-16">Hop</th>
                <th className="py-3 px-4 w-24">Status</th>
                <th className="py-3 px-4">URL</th>
                <th className="py-3 px-4">Location Header</th>
                <th className="py-3 px-4 text-right w-24">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E5E5] text-xs">
              {data.chain.map((hop) => (
                <tr key={hop.step} className="hover:bg-[#F7F7F7]">
                  <td className="py-3 px-4 font-mono text-[#666666] tabular-nums">#{hop.step}</td>
                  <td className="py-3 px-4 font-mono tabular-nums font-semibold text-black">
                    {hop.statusCode ?? '—'}
                  </td>
                  <td className="py-3 px-4 font-mono text-[#111111] break-all">{hop.url || '—'}</td>
                  <td className="py-3 px-4 font-mono text-[#666666] break-all">
                    {hop.location ? (
                      <span className="inline-flex items-center gap-1.5">
                        <ArrowRight className="w-3 h-3 text-[#888888] shrink-0" />
                        {hop.location}
                      </span>
                    ) : (
                      'Final Destination'
                    )}
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-[#666666] tabular-nums">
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
          <h4 className="text-xs font-semibold text-black">
            HTTP / HTTPS / WWW Variant Consistency
          </h4>
          <div className="overflow-x-auto rounded-xl border border-[#E5E5E5]">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5E5E5] bg-[#F7F7F7] text-xs font-medium text-[#666666]">
                  <th className="py-2.5 px-4">Variant</th>
                  <th className="py-2.5 px-4">Hops</th>
                  <th className="py-2.5 px-4">Final Status</th>
                  <th className="py-2.5 px-4">Final URL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E5E5] text-xs">
                {data.variantComparisons.map((v) => (
                  <tr key={v.label} className="hover:bg-[#F7F7F7]">
                    <td className="py-2.5 px-4 font-medium text-black">{v.label}</td>
                    <td className="py-2.5 px-4 font-mono text-[#444444] tabular-nums">{v.hopCount}</td>
                    <td className="py-2.5 px-4 font-mono tabular-nums font-semibold">
                      {v.error ? (
                        <span className="text-[#666666]">{v.error}</span>
                      ) : (
                        <span className="text-black">{v.finalStatus ?? '—'}</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#444444] break-all">{v.finalUrl}</td>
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
        <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5]">
          <div className="text-xs text-[#666666]">Total Links</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-black tabular-nums">
            {data.totalLinks}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5]">
          <div className="text-xs text-[#666666]">Working</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-black tabular-nums">
            {data.workingLinks}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5]">
          <div className="text-xs text-[#666666]">Broken</div>
          <div
            className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${
              data.brokenLinks > 0 ? 'text-black underline' : 'text-black'
            }`}
          >
            {data.brokenLinks}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5]">
          <div className="text-xs text-[#666666]">Redirected</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-[#444444] tabular-nums">
            {data.redirectedLinks ?? 0}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5]">
          <div className="text-xs text-[#666666]">Internal / External</div>
          <div className="mt-1 font-mono text-lg font-semibold text-black tabular-nums">
            {data.internalLinksCount ?? '—'} / {data.externalLinksCount ?? '—'}
          </div>
        </div>
      </div>

      {data.crawlDepthNote && (
        <div className="p-3 rounded-lg bg-[#F7F7F7] border border-[#E5E5E5] text-xs text-[#666666] flex items-center gap-2">
          <Info className="w-4 h-4 text-black shrink-0" />
          <span>{data.crawlDepthNote}</span>
        </div>
      )}

      {data.errorDistribution && Object.keys(data.errorDistribution).length > 0 && (
        <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] flex flex-wrap items-center gap-4 text-xs">
          <span className="text-[#666666] font-medium">Issue Breakdown:</span>
          {Object.entries(data.errorDistribution).map(([cat, count]) => (
            <span key={cat} className="font-mono text-[#111111] tabular-nums">
              {cat.toUpperCase()}: <span className="text-black font-semibold">{count}</span>
            </span>
          ))}
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F7F7F7] border border-[#E5E5E5] rounded-lg w-fit">
          {(['all', 'broken', 'working', 'redirected'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap cursor-pointer ${
                filter === tab ? 'bg-black text-white' : 'text-[#666666] hover:text-black'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-3.5 h-3.5 text-[#888888] absolute left-3 top-1/2 -translate-y-1/2" />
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
        <div className="p-6 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] text-sm text-[#666666] text-center">
          No links match the current filter criteria.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#E5E5E5]">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E5E5E5] bg-[#F7F7F7] text-xs font-medium text-[#666666]">
                <th className="py-3 px-4 w-28">HTTP Status</th>
                <th className="py-3 px-4 w-24">Scope</th>
                <th className="py-3 px-4">Destination URL</th>
                <th className="py-3 px-4">Source Page</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E5E5] text-xs">
              {filteredLinks.map((link, idx) => (
                <tr key={`${link.url}_${idx}`} className="hover:bg-[#F7F7F7]">
                  <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                    <span className={link.broken ? 'text-black font-bold underline' : 'text-[#444444]'}>
                      {link.statusCode ?? 'ERR'} · {link.broken ? 'Broken' : 'OK'}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-mono text-[#666666] capitalize">
                    {link.scope ?? '—'}
                  </td>
                  <td className="py-3 px-4 font-mono text-[#111111] break-all">
                    <div className="inline-flex items-center gap-1.5">
                      {link.url}
                      <ExternalLink className="w-3 h-3 text-[#888888] shrink-0" />
                    </div>
                    {link.anchorText && (
                      <div className="text-[11px] font-sans text-[#666666] mt-0.5">
                        Anchor: {link.anchorText}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-4 font-mono text-[#666666] break-all">{link.sourcePage}</td>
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
        <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5]">
          <div className="text-xs text-[#666666]">Open Ports Detected</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-black tabular-nums">
            {data.openPorts.length}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5]">
          <div className="text-xs text-[#666666]">Target / Resolved IP</div>
          <div className="mt-1 font-mono text-sm font-medium text-black">
            {data.resolvedIp || data.target}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5]">
          <div className="text-xs text-[#666666]">Scan Status</div>
          <div className="mt-1 text-sm font-semibold text-black capitalize">
            {data.scanStatus}
            {data.scannedPortsCount !== null ? ` · ${data.scannedPortsCount} checked` : ''}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5]">
          <div className="text-xs text-[#666666]">Probe Duration</div>
          <div className="mt-1 font-mono text-sm font-medium text-black tabular-nums">
            {data.scanDurationMs !== null && data.scanDurationMs !== undefined
              ? `${data.scanDurationMs} ms`
              : 'Measured'}
          </div>
        </div>
      </div>

      <div className="p-3.5 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] text-xs text-[#444444] flex items-start gap-2.5">
        <Info className="w-4 h-4 text-black shrink-0 mt-0.5" />
        <span>
          Open TCP ports confirm network reachability only and do not indicate confirmed software
          vulnerabilities. Review exposed administrative or database services against firewall policy.
        </span>
      </div>

      {data.openPorts.length === 0 ? (
        <div className="p-6 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] text-sm text-[#444444] text-center">
          No open ports were reported in the scanned range for {data.target}.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#E5E5E5]">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E5E5E5] bg-[#F7F7F7] text-xs font-medium text-[#666666]">
                <th className="py-3 px-4 w-24">Port</th>
                <th className="py-3 px-4 w-24">Protocol</th>
                <th className="py-3 px-4">Service</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Exposure Context</th>
                <th className="py-3 px-4 w-24">State</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E5E5] text-xs">
              {data.openPorts.map((port) => (
                <tr key={`${port.protocol}_${port.port}`} className="hover:bg-[#F7F7F7]">
                  <td className="py-3 px-4 font-mono font-semibold text-black tabular-nums">
                    {port.port}
                  </td>
                  <td className="py-3 px-4 font-mono text-[#444444]">{port.protocol}</td>
                  <td className="py-3 px-4 text-[#111111] font-medium">{port.service}</td>
                  <td className="py-3 px-4 text-[#444444]">{port.category || 'Network / Other'}</td>
                  <td className="py-3 px-4 text-[#666666]">
                    {port.exposureLevel || 'Informational'}
                  </td>
                  <td className="py-3 px-4 font-mono font-semibold text-black uppercase">
                    {port.state}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data.customPortsChecked && data.customPortsChecked.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-semibold text-black">Custom Ports Probed</h4>
          <div className="overflow-x-auto rounded-xl border border-[#E5E5E5]">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5E5E5] bg-[#F7F7F7] text-xs font-medium text-[#666666]">
                  <th className="py-2.5 px-4 w-28">Port</th>
                  <th className="py-2.5 px-4">Service</th>
                  <th className="py-2.5 px-4">Category</th>
                  <th className="py-2.5 px-4 w-28">TCP State</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E5E5] text-xs">
                {data.customPortsChecked.map((cp) => (
                  <tr key={cp.port} className="hover:bg-[#F7F7F7]">
                    <td className="py-2.5 px-4 font-mono text-black tabular-nums">{cp.port}</td>
                    <td className="py-2.5 px-4 text-[#444444]">{cp.service}</td>
                    <td className="py-2.5 px-4 text-[#666666]">{cp.category}</td>
                    <td className="py-2.5 px-4 font-mono uppercase">
                      <span className={cp.state === 'open' ? 'text-black font-semibold' : 'text-[#666666]'}>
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
        <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] space-y-1">
          <div className="text-xs text-[#666666]">Certificate Validity</div>
          <div className="flex items-center gap-2 text-sm font-semibold">
            {data.valid === true ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-black" />
                <span className="text-black">Valid</span>
              </>
            ) : data.valid === false ? (
              <>
                <XCircle className="w-4 h-4 text-[#666666]" />
                <span className="text-[#444444]">Invalid / Expired</span>
              </>
            ) : (
              <span className="text-[#666666]">Not Reported</span>
            )}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] space-y-1">
          <div className="text-xs text-[#666666]">SAN Hostname Match</div>
          <div
            className={`text-sm font-semibold ${
              data.hostnameMatch === true
                ? 'text-black'
                : data.hostnameMatch === false
                ? 'text-[#444444] underline'
                : 'text-[#666666]'
            }`}
          >
            {data.hostnameMatch === true
              ? 'Verified Match'
              : data.hostnameMatch === false
              ? 'Mismatch'
              : 'Not Reported'}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] space-y-1">
          <div className="text-xs text-[#666666]">Certificate Expiry</div>
          <div className="font-mono text-xs text-black tabular-nums">
            {data.validTo ? new Date(data.validTo).toLocaleDateString() : 'Not reported'}
            {data.daysRemaining !== null ? ` (${data.daysRemaining}d remaining)` : ''}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] space-y-1">
          <div className="text-xs text-[#666666]">Supported TLS Versions</div>
          <div className="font-mono text-xs text-black">
            {Array.isArray(data.tlsVersions) && data.tlsVersions.length > 0
              ? data.tlsVersions.join(' · ')
              : 'Not reported'}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] space-y-2 text-xs">
          <div className="text-[#666666]">Issuer & Subject</div>
          <div className="text-[#111111] font-medium break-all">
            Issuer: <span className="font-mono text-[#444444]">{data.issuer || 'Not reported'}</span>
          </div>
          <div className="text-[#111111] font-medium break-all">
            Subject: <span className="font-mono text-[#444444]">{data.subject || data.target}</span>
          </div>
          {data.negotiatedCipher && (
            <div className="text-[#111111] font-medium break-all">
              Negotiated Cipher:{' '}
              <span className="font-mono text-black font-semibold">{data.negotiatedCipher}</span>
            </div>
          )}
        </div>

        {data.sanNames && data.sanNames.length > 0 && (
          <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] space-y-2 text-xs">
            <div className="text-[#666666]">Subject Alternative Names ({data.sanNames.length})</div>
            <div className="font-mono text-[#444444] break-all max-h-24 overflow-y-auto">
              {data.sanNames.join(' · ')}
            </div>
          </div>
        )}
      </div>

      {data.certificateChain && data.certificateChain.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-semibold text-black">Observed Certificate Chain</h4>
          <div className="overflow-x-auto rounded-xl border border-[#E5E5E5]">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5E5E5] bg-[#F7F7F7] text-xs font-medium text-[#666666]">
                  <th className="py-2.5 px-4">Level</th>
                  <th className="py-2.5 px-4">Subject</th>
                  <th className="py-2.5 px-4">Issuer</th>
                  <th className="py-2.5 px-4">Valid To</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E5E5] text-xs">
                {data.certificateChain.map((c, idx) => (
                  <tr key={`${c.subject}_${idx}`} className="hover:bg-[#F7F7F7]">
                    <td className="py-2.5 px-4 font-mono text-[#666666]">#{idx + 1}</td>
                    <td className="py-2.5 px-4 font-mono text-black">{c.subject}</td>
                    <td className="py-2.5 px-4 font-mono text-[#444444]">{c.issuer}</td>
                    <td className="py-2.5 px-4 font-mono text-[#666666] tabular-nums">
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
          <h3 className="text-xs font-semibold text-black">
            Security Findings & Configuration Warnings
          </h3>
          <div className="divide-y divide-[#E5E5E5] rounded-xl border border-[#E5E5E5] bg-[#F7F7F7]">
            {(data.findings ?? []).map((f, i) => (
              <div key={i} className="p-4 flex items-start gap-3 text-xs">
                {f.severity === 'critical' ? (
                  <ShieldAlert className="w-4 h-4 text-black shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-[#444444] shrink-0 mt-0.5" />
                )}
                <div>
                  <div className="font-semibold text-black">{f.title}</div>
                  <div className="text-[#666666] mt-0.5">{f.detail}</div>
                </div>
              </div>
            ))}
            {data.warnings
              .filter((w) => !data.findings.some((f) => w.includes(f.title)))
              .map((w, i) => (
                <div key={`w_${i}`} className="p-4 flex items-start gap-3 text-xs">
                  <AlertTriangle className="w-4 h-4 text-[#444444] shrink-0 mt-0.5" />
                  <div className="text-[#111111]">{w}</div>
                </div>
              ))}
          </div>
        </div>
      ) : (
        <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] text-xs text-black flex items-center gap-2">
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
    { label: 'Min RTT', value: data.minLatencyMs, color: 'bg-[#111111]' },
    { label: 'Avg RTT', value: data.avgLatencyMs, color: 'bg-[#555555]' },
    { label: 'Max RTT', value: data.maxLatencyMs, color: 'bg-[#888888]' },
  ].filter((b): b is { label: string; value: number; color: string } => b.value !== null);

  const maxBar = Math.max(...rttBars.map((b) => b.value), 1);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {metrics.map((m) => (
          <div key={m.label} className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] space-y-1">
            <div className="text-xs text-[#666666]">{m.label}</div>
            <div className="font-mono text-sm font-semibold text-black tabular-nums">
              {m.value}
            </div>
          </div>
        ))}
      </div>

      {rttBars.length > 0 && (
        <div className="p-5 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] space-y-3">
          <div className="text-xs font-semibold text-black">Round-Trip Latency Profile</div>
          {rttBars.map((bar) => (
            <div key={bar.label} className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[#666666]">{bar.label}</span>
                <span className="font-mono text-black font-medium tabular-nums">{bar.value} ms</span>
              </div>
              <div className="h-2 rounded-full bg-[#E5E5E5] overflow-hidden">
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
        <div className="sm:col-span-2 p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5]">
          <div className="text-xs text-[#666666]">Performance Summary</div>
          <div className="mt-1 text-sm font-semibold text-black">{data.performanceSummary}</div>
        </div>
        <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5]">
          <div className="text-xs text-[#666666]">HTTP Status</div>
          <div className="mt-1 font-mono text-sm font-semibold text-black tabular-nums">
            {data.httpStatus ?? '—'}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5]">
          <div className="text-xs text-[#666666]">Primary Bottleneck</div>
          <div className="mt-1 font-mono text-xs font-semibold text-black">
            {data.bottleneckStage || 'Not isolated'}
          </div>
        </div>
      </div>

      {(data.pageSizeBytes !== undefined && data.pageSizeBytes !== null) ||
      (data.resourceCount !== undefined && data.resourceCount !== null) ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {data.pageSizeBytes !== undefined && data.pageSizeBytes !== null && (
            <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5]">
              <div className="text-xs text-[#666666]">Reported Payload Size</div>
              <div className="mt-1 font-mono text-sm font-semibold text-black tabular-nums">
                {(data.pageSizeBytes / 1024).toFixed(1)} KB ({data.pageSizeBytes} bytes)
              </div>
            </div>
          )}
          {data.resourceCount !== undefined && data.resourceCount !== null && (
            <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5]">
              <div className="text-xs text-[#666666]">Reported Resource Count</div>
              <div className="mt-1 font-mono text-sm font-semibold text-black tabular-nums">
                {data.resourceCount} requests
              </div>
            </div>
          )}
        </div>
      ) : null}

      {phases.length === 0 ? (
        <div className="p-5 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] text-xs text-[#666666]">
          No granular timing breakdown metrics were returned by the API for this request.
        </div>
      ) : (
        <div className="space-y-3 p-5 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5]">
          {phases.map((phase) => {
            const pct = Math.min(100, Math.max(4, Math.round(((phase.value ?? 0) / maxMs) * 100)));
            return (
              <div key={phase.label} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#444444] font-medium">{phase.label}</span>
                  <span className="font-mono text-black font-semibold tabular-nums">
                    {phase.value} ms
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[#E5E5E5] overflow-hidden">
                  <div
                    className="h-full bg-black rounded-full transition-all duration-300"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {historicalTrend.length >= 2 && (
        <div className="p-5 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] space-y-3">
          <div className="text-xs font-semibold text-black">
            Recent Load Time Trend ({historicalTrend.length} runs)
          </div>
          <div className="flex items-end gap-3 h-24 pt-2">
            {historicalTrend.map((point, idx) => {
              const hPct = Math.max(12, Math.round((point.ms / maxHistMs) * 100));
              return (
                <div key={point.id} className="flex-1 flex flex-col items-center gap-1.5 min-w-0">
                  <span className="font-mono text-[10px] text-[#666666] tabular-nums">
                    {point.ms}ms
                  </span>
                  <div className="w-full bg-[#E5E5E5] rounded-t-md h-14 flex items-end overflow-hidden">
                    <div
                      className="w-full bg-[#111111] rounded-t-md"
                      style={{ height: `${hPct}%` }}
                    />
                  </div>
                  <span className="font-mono text-[10px] text-[#888888]">#{idx + 1}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
