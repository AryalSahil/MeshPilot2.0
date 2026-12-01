import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  FileText,
  GitCompare,
  Loader2,
  Search,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { generateAndDownloadReport } from '../lib/apiClient.ts';
import { deleteScanRecord, saveReportRecord, timestampToMillis } from '../lib/firestoreStore.ts';
import { analyzeScanResult } from '../shared/analysisEngine.ts';
import { compareScanRecords } from '../shared/comparisonEngine.ts';
import type { ScanRecord, ScanToolId } from '../shared/types.ts';
import { TOOL_SPECS } from './navigationConfig.ts';

interface ScanHistoryViewProps {
  userId: string;
  scans: ScanRecord[];
  loading: boolean;
  onInspectScan: (scan: ScanRecord) => void;
}

export function ScanHistoryView({ userId, scans, loading, onInspectScan }: ScanHistoryViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [toolFilter, setToolFilter] = useState<'all' | ScanToolId>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'success' | 'failed'>('all');
  const [compareMode, setCompareMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scans.filter((scan) => {
      if (toolFilter !== 'all' && scan.tool !== toolFilter) return false;
      if (statusFilter !== 'all' && scan.status !== statusFilter) return false;
      if (q) {
        const matchId = scan.id.toLowerCase().includes(q);
        const matchTarget = scan.target.toLowerCase().includes(q);
        const matchSummary = scan.summary.toLowerCase().includes(q);
        return matchId || matchTarget || matchSummary;
      }
      return true;
    });
  }, [scans, searchQuery, toolFilter, statusFilter]);

  const comparePair = useMemo(() => {
    if (selectedIds.length !== 2) return null;
    const first = scans.find((s) => s.id === selectedIds[0]);
    const second = scans.find((s) => s.id === selectedIds[1]);
    if (!first || !second) return null;
    const ordered =
      timestampToMillis(first.createdAt) <= timestampToMillis(second.createdAt)
        ? ([first, second] as const)
        : ([second, first] as const);
    return {
      older: ordered[0],
      newer: ordered[1],
      diff:
        ordered[0].tool === ordered[1].tool
          ? compareScanRecords(ordered[0], ordered[1])
          : null,
    };
  }, [selectedIds, scans]);

  const toggleSelectForCompare = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((item) => item !== id);
      if (prev.length >= 2) return [prev[1], id];
      return [...prev, id];
    });
  };

  const handleDelete = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setDeletingId(id);
    try {
      await deleteScanRecord(id);
      setSelectedIds((prev) => prev.filter((item) => item !== id));
    } finally {
      setDeletingId(null);
    }
  };

  const handleExportPdf = async (e: React.MouseEvent, scan: ScanRecord) => {
    e.stopPropagation();
    if (!scan.results?.normalized) return;
    setExportingId(scan.id);
    setExportMessage(null);
    try {
      const ts = timestampToMillis(scan.createdAt);
      const isoTs = ts ? new Date(ts).toISOString() : new Date().toISOString();
      const analysis = analyzeScanResult(scan.tool, scan.results.normalized);
      const { job, downloadedBytes } = await generateAndDownloadReport({
        scanId: scan.id,
        tool: scan.tool,
        target: scan.target,
        summary: scan.summary,
        durationMs: scan.durationMs,
        scanTimestamp: isoTs,
        normalized: scan.results.normalized,
        aiAnalysis: scan.aiAnalysis,
        format: 'pdf',
      });
      await saveReportRecord(userId, {
        scanId: scan.id,
        tool: scan.tool,
        target: scan.target,
        format: 'pdf',
        status: 'completed',
        storageLocation: job.fileName,
        overallAssessment: analysis.overallAssessment,
        findingsCount: analysis.findings.length,
        fileSizeBytes: downloadedBytes,
        reportData: {
          toolTitle: TOOL_SPECS[scan.tool]?.title ?? scan.tool,
          summary: scan.summary,
          durationMs: scan.durationMs,
          scanTimestamp: isoTs,
          normalized: scan.results.normalized,
          analysis,
          ...(scan.aiAnalysis ? { aiAnalysis: scan.aiAnalysis } : {}),
        },
      });
      setExportMessage(`Exported PDF report ${job.fileName}`);
    } finally {
      setExportingId(null);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-14 rounded-xl bg-[#111827] border border-slate-800/80 animate-pulse" />
        <div className="h-80 rounded-xl bg-[#111827] border border-slate-800/80 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Filter & Compare Toolbar */}
      <section className="bg-[#111827] border border-slate-800/80 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by target, scan ID, or summary..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-[#090E1A] border border-slate-800 rounded-lg text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <select
            value={toolFilter}
            onChange={(e) => setToolFilter(e.target.value as 'all' | ScanToolId)}
            aria-label="Filter by scan tool"
            className="px-3 py-2 text-xs bg-[#090E1A] border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-emerald-500"
          >
            <option value="all">All Scanners</option>
            {(Object.keys(TOOL_SPECS) as ScanToolId[]).map((id) => (
              <option key={id} value={id}>
                {TOOL_SPECS[id].title}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'success' | 'failed')}
            aria-label="Filter by status"
            className="px-3 py-2 text-xs bg-[#090E1A] border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-emerald-500"
          >
            <option value="all">All Statuses</option>
            <option value="success">Success Only</option>
            <option value="failed">Failed Only</option>
          </select>
        </div>

        <button
          type="button"
          onClick={() => {
            setCompareMode((prev) => !prev);
            setSelectedIds([]);
          }}
          className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
            compareMode
              ? 'bg-emerald-600 text-white border-emerald-500'
              : 'bg-[#090E1A] text-slate-300 border-slate-800 hover:border-slate-700'
          }`}
        >
          <GitCompare className="w-3.5 h-3.5" />
          <span>
            {compareMode
              ? `Compare Mode (${selectedIds.length}/2 selected)`
              : 'Compare Results'}
          </span>
        </button>
      </section>

      {exportMessage && (
        <div className="p-3 rounded-xl bg-emerald-950/25 border border-emerald-900/50 text-xs text-emerald-300">
          {exportMessage}
        </div>
      )}

      {/* Side-by-Side Comparison Panel */}
      {comparePair && (
        <section className="bg-[#111827] border border-emerald-500/40 rounded-xl p-5 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">Scan Result Comparison</h3>
              <p className="text-xs text-slate-400">
                {comparePair.diff
                  ? comparePair.diff.summaryNote
                  : 'Side-by-side telemetry comparison between two persisted scan snapshots'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="p-1.5 text-slate-400 hover:text-slate-200 rounded-md"
              aria-label="Clear comparison"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {comparePair.diff && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                {comparePair.diff.fieldChanges.map((fc) => (
                  <div
                    key={fc.field}
                    className="p-3 rounded-lg bg-[#090E1A] border border-slate-800/80 space-y-1"
                  >
                    <div className="text-slate-400">{fc.field}</div>
                    <div className="font-mono text-[11px] text-slate-500">
                      Older: {fc.previous}
                    </div>
                    <div
                      className={`font-mono font-medium ${
                        fc.direction === 'improved'
                          ? 'text-emerald-400'
                          : fc.direction === 'regressed'
                          ? 'text-red-400'
                          : fc.direction === 'changed'
                          ? 'text-amber-300'
                          : 'text-slate-200'
                      }`}
                    >
                      Newer: {fc.current}
                    </div>
                  </div>
                ))}
              </div>

              {(comparePair.diff.newlyDetectedIssues.length > 0 ||
                comparePair.diff.resolvedIssues.length > 0) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="p-3.5 rounded-xl bg-[#090E1A] border border-red-900/40 space-y-1.5">
                    <div className="font-semibold text-red-300">
                      Newly Detected Issues ({comparePair.diff.newlyDetectedIssues.length})
                    </div>
                    {comparePair.diff.newlyDetectedIssues.length === 0 ? (
                      <div className="text-slate-500">No new issues introduced.</div>
                    ) : (
                      comparePair.diff.newlyDetectedIssues.map((iss) => (
                        <div key={iss.id} className="text-slate-300">
                          • {iss.title}
                        </div>
                      ))
                    )}
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#090E1A] border border-emerald-900/40 space-y-1.5">
                    <div className="font-semibold text-emerald-300">
                      Resolved Issues ({comparePair.diff.resolvedIssues.length})
                    </div>
                    {comparePair.diff.resolvedIssues.length === 0 ? (
                      <div className="text-slate-500">No previously flagged issues resolved.</div>
                    ) : (
                      comparePair.diff.resolvedIssues.map((iss) => (
                        <div key={iss.id} className="text-slate-300">
                          • {iss.title}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[comparePair.older, comparePair.newer].map((item, idx) => {
              const ts = timestampToMillis(item.createdAt);
              return (
                <div
                  key={item.id}
                  className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono text-emerald-400">
                      {idx === 0 ? 'Baseline (Older)' : 'Latest (Newer)'} ·{' '}
                      {TOOL_SPECS[item.tool]?.title ?? item.tool}
                    </span>
                    <span className="font-mono text-slate-500 tabular-nums">
                      {ts ? new Date(ts).toLocaleString() : '—'}
                    </span>
                  </div>

                  <div className="font-mono text-sm text-slate-100 break-all">{item.target}</div>

                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-800/80 text-xs">
                    <div>
                      <div className="text-slate-500">Status</div>
                      <div
                        className={
                          item.status === 'success'
                            ? 'text-emerald-400 font-medium'
                            : 'text-red-400 font-medium'
                        }
                      >
                        {item.status}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Duration</div>
                      <div className="font-mono text-slate-200 tabular-nums">
                        {item.durationMs} ms
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Findings</div>
                      <div className="font-mono text-slate-200 tabular-nums">
                        {item.findingsCount}
                      </div>
                    </div>
                  </div>

                  <p className="text-xs text-slate-300 leading-relaxed">{item.summary}</p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* History Table */}
      <section className="bg-[#111827] border border-slate-800/80 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            {scans.length === 0
              ? 'No scan history recorded yet. Execute a diagnostic scan to store results.'
              : 'No saved scans match your search or filter criteria.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800/80 bg-[#0C1322] text-xs font-medium text-slate-400">
                  {compareMode && <th className="py-3 px-4 w-12">Select</th>}
                  <th className="py-3 px-4">Scan ID</th>
                  <th className="py-3 px-4">Target</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Duration</th>
                  <th className="py-3 px-4 text-right">Timestamp</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-xs">
                {filtered.map((scan) => {
                  const ts = timestampToMillis(scan.createdAt);
                  const isSelected = selectedIds.includes(scan.id);
                  return (
                    <tr
                      key={scan.id}
                      onClick={() =>
                        compareMode ? toggleSelectForCompare(scan.id) : onInspectScan(scan)
                      }
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-emerald-500/10' : 'hover:bg-slate-800/40'
                      }`}
                    >
                      {compareMode && (
                        <td className="py-3 px-4">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelectForCompare(scan.id)}
                            onClick={(e) => e.stopPropagation()}
                            aria-label={`Select scan ${scan.id} for comparison`}
                            className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-emerald-500"
                          />
                        </td>
                      )}
                      <td className="py-3 px-4 font-mono text-slate-400 max-w-[140px] truncate">
                        {scan.id}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-200 max-w-[220px] truncate">
                        {scan.target}
                      </td>
                      <td className="py-3 px-4 text-slate-300 whitespace-nowrap">
                        {TOOL_SPECS[scan.tool]?.title ?? scan.tool}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {scan.status === 'success' ? (
                          <span className="inline-flex items-center gap-1.5 text-emerald-400 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Success
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-red-400 font-medium">
                            <XCircle className="w-3.5 h-3.5" />
                            Failed
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-300 tabular-nums whitespace-nowrap">
                        {scan.durationMs} ms
                      </td>
                      <td className="py-3 px-4 text-right text-slate-400 tabular-nums whitespace-nowrap">
                        {ts ? new Date(ts).toLocaleString() : '—'}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {scan.status === 'success' && scan.results?.normalized && (
                            <button
                              type="button"
                              disabled={exportingId === scan.id}
                              onClick={(e) => void handleExportPdf(e, scan)}
                              title="Download PDF report"
                              aria-label={`Download PDF report for ${scan.id}`}
                              className="p-1.5 text-slate-400 hover:text-emerald-400 rounded-md transition-colors"
                            >
                              {exportingId === scan.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <FileText className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={deletingId === scan.id}
                            onClick={(e) => handleDelete(e, scan.id)}
                            aria-label={`Delete scan ${scan.id}`}
                            className="p-1.5 text-slate-500 hover:text-red-400 rounded-md transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
