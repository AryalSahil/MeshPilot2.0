import React, { useEffect, useMemo, useState } from 'react';
import {
  FileText,
  GitCompare,
  History,
  Loader2,
  Lock,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { generateAndDownloadReport } from '../lib/apiClient.ts';
import { deleteScanRecord, saveReportRecord, timestampToMillis } from '../lib/firestoreStore.ts';
import { analyzeScanResult } from '../shared/analysisEngine.ts';
import { compareScanRecords } from '../shared/comparisonEngine.ts';
import type { EntitlementSnapshot, ScanRecord, ScanToolId } from '../shared/types.ts';
import { TOOL_SPECS } from './navigationConfig.ts';
import {
  MP_INPUT_CLASS,
  MP_SELECT_CLASS,
  MpButton,
  MpCard,
  MpEmptyState,
  MpPagination,
  MpSkeleton,
  SemanticBadge,
} from './ui/MonochromePrimitives.tsx';

interface ScanHistoryViewProps {
  userId: string;
  scans: ScanRecord[];
  loading: boolean;
  entitlement?: EntitlementSnapshot | null;
  onRefreshEntitlement?: () => Promise<void>;
  onNavigateSubscription?: () => void;
  onInspectScan: (scan: ScanRecord) => void;
}

const PAGE_SIZE = 12;

export function ScanHistoryView({
  userId,
  scans,
  loading,
  entitlement = null,
  onRefreshEntitlement,
  onNavigateSubscription,
  onInspectScan,
}: ScanHistoryViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [toolFilter, setToolFilter] = useState<'all' | ScanToolId>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'success' | 'failed'>('all');
  const [compareMode, setCompareMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [page, setPage] = useState(1);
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

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  useEffect(() => {
    if (page > totalPages) setPage(1);
  }, [page, totalPages]);

  const pagedScans = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, page]);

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
      void onRefreshEntitlement?.();
    } catch (err) {
      setExportMessage(err instanceof Error ? err.message : 'PDF export blocked or failed.');
    } finally {
      setExportingId(null);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <MpSkeleton className="h-14" />
        <MpSkeleton className="h-80" />
      </div>
    );
  }

  const compareEnabled = entitlement ? entitlement.features.historicalComparisonEnabled : true;
  const reportsAllowed = entitlement ? entitlement.features.reportsCenterEnabled : true;

  return (
    <div className="space-y-6">
      {entitlement && (
        <MpCard
          soft
          className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#596579] dark:text-[#A7B1C5]"
        >
          <span>
            Scan History Retention Window:{' '}
            <span className="font-mono text-[#172033] dark:text-[#F8FAFC] font-semibold tabular-nums">
              {entitlement.features.scanHistoryDays} days
            </span>{' '}
            ({entitlement.plan.name} plan)
          </span>
          {!compareEnabled && onNavigateSubscription && (
            <button
              type="button"
              onClick={onNavigateSubscription}
              className="text-[#7C3AED] dark:text-[#A78BFA] hover:underline font-semibold cursor-pointer"
            >
              Upgrade to Starter+ for Historical Comparison
            </button>
          )}
        </MpCard>
      )}

      {/* Filter & Compare Toolbar */}
      <MpCard className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-[#8791A3] dark:text-[#75819A] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search by target, scan ID, or summary..."
              className={`${MP_INPUT_CLASS} pl-9 py-2 text-xs`}
            />
          </div>

          <select
            value={toolFilter}
            onChange={(e) => {
              setToolFilter(e.target.value as 'all' | ScanToolId);
              setPage(1);
            }}
            aria-label="Filter by scan tool"
            className={`${MP_SELECT_CLASS} text-xs`}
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
            onChange={(e) => {
              setStatusFilter(e.target.value as 'all' | 'success' | 'failed');
              setPage(1);
            }}
            aria-label="Filter by status"
            className={`${MP_SELECT_CLASS} text-xs`}
          >
            <option value="all">All Statuses</option>
            <option value="success">Success Only</option>
            <option value="failed">Failed Only</option>
          </select>
        </div>

        {compareEnabled ? (
          <MpButton
            type="button"
            variant={compareMode ? 'primary' : 'outline'}
            size="xs"
            onClick={() => {
              setCompareMode((prev) => !prev);
              setSelectedIds([]);
            }}
          >
            <GitCompare className="w-3.5 h-3.5" />
            <span>
              {compareMode
                ? `Compare Mode (${selectedIds.length}/2 selected)`
                : 'Compare Results'}
            </span>
          </MpButton>
        ) : (
          <span className="inline-flex items-center gap-1.5 px-3 py-2 text-xs text-[#8791A3] dark:text-[#75819A] bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] rounded-lg">
            <Lock className="w-3.5 h-3.5" />
            <span>Compare Results (Starter+)</span>
          </span>
        )}
      </MpCard>

      {exportMessage && (
        <div className="p-3 rounded-xl bg-[#F7F8FC] dark:bg-[#151F35] border border-[#7C3AED]/30 dark:border-[#8B5CF6]/35 text-xs text-[#172033] dark:text-[#F8FAFC] font-medium">
          {exportMessage}
        </div>
      )}

      {/* Side-by-Side Comparison Panel */}
      {comparePair && (
        <MpCard className="p-5 border-[#7C3AED]/40 dark:border-[#8B5CF6]/45 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
                Scan Result Comparison
              </h3>
              <p className="text-xs text-[#596579] dark:text-[#A7B1C5]">
                {comparePair.diff
                  ? comparePair.diff.summaryNote
                  : 'Side-by-side telemetry comparison between two persisted scan snapshots'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="p-1.5 text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] rounded-md cursor-pointer"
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
                    className="p-3 rounded-lg bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-1"
                  >
                    <div className="text-[#596579] dark:text-[#A7B1C5]">{fc.field}</div>
                    <div className="font-mono text-[11px] text-[#8791A3] dark:text-[#75819A]">
                      Older: {fc.previous}
                    </div>
                    <div className="font-mono font-semibold text-[#172033] dark:text-[#F8FAFC]">
                      Newer: {fc.current}
                    </div>
                  </div>
                ))}
              </div>

              {(comparePair.diff.newlyDetectedIssues.length > 0 ||
                comparePair.diff.resolvedIssues.length > 0) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="p-3.5 rounded-xl bg-rose-500/8 dark:bg-rose-500/12 border border-rose-500/25 space-y-1.5">
                    <div className="font-semibold text-rose-700 dark:text-rose-300">
                      Newly Detected Issues ({comparePair.diff.newlyDetectedIssues.length})
                    </div>
                    {comparePair.diff.newlyDetectedIssues.length === 0 ? (
                      <div className="text-[#596579] dark:text-[#A7B1C5]">
                        No new issues introduced.
                      </div>
                    ) : (
                      comparePair.diff.newlyDetectedIssues.map((iss) => (
                        <div key={iss.id} className="text-[#172033] dark:text-[#F8FAFC]">
                          • {iss.title}
                        </div>
                      ))
                    )}
                  </div>
                  <div className="p-3.5 rounded-xl bg-emerald-500/8 dark:bg-emerald-500/12 border border-emerald-500/25 space-y-1.5">
                    <div className="font-semibold text-emerald-700 dark:text-emerald-300">
                      Resolved Issues ({comparePair.diff.resolvedIssues.length})
                    </div>
                    {comparePair.diff.resolvedIssues.length === 0 ? (
                      <div className="text-[#596579] dark:text-[#A7B1C5]">
                        No previously flagged issues resolved.
                      </div>
                    ) : (
                      comparePair.diff.resolvedIssues.map((iss) => (
                        <div key={iss.id} className="text-[#172033] dark:text-[#F8FAFC]">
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
                  className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-3"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono font-semibold text-[#7C3AED] dark:text-[#38BDF8]">
                      {idx === 0 ? 'Baseline (Older)' : 'Latest (Newer)'} ·{' '}
                      {TOOL_SPECS[item.tool]?.title ?? item.tool}
                    </span>
                    <span className="font-mono text-[#596579] dark:text-[#A7B1C5] tabular-nums">
                      {ts ? new Date(ts).toLocaleString() : '—'}
                    </span>
                  </div>

                  <div className="font-mono text-sm font-semibold text-[#172033] dark:text-[#F8FAFC] break-all">
                    {item.target}
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#E4E8F0] dark:border-[#293650] text-xs">
                    <div>
                      <div className="text-[#596579] dark:text-[#A7B1C5]">Status</div>
                      <div className="text-[#172033] dark:text-[#F8FAFC] font-semibold">
                        {item.status}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#596579] dark:text-[#A7B1C5]">Duration</div>
                      <div className="font-mono text-[#172033] dark:text-[#F8FAFC] tabular-nums">
                        {item.durationMs} ms
                      </div>
                    </div>
                    <div>
                      <div className="text-[#596579] dark:text-[#A7B1C5]">Findings</div>
                      <div className="font-mono text-[#172033] dark:text-[#F8FAFC] tabular-nums">
                        {item.findingsCount}
                      </div>
                    </div>
                  </div>

                  <p className="text-xs text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
                    {item.summary}
                  </p>
                </div>
              );
            })}
          </div>
        </MpCard>
      )}

      {/* History Table */}
      <MpCard className="overflow-hidden">
        {filtered.length === 0 ? (
          <MpEmptyState
            icon={<History className="w-5 h-5" />}
            title={
              scans.length === 0 ? 'No Scan History Recorded Yet' : 'No Matching Scan Records'
            }
            description={
              scans.length === 0
                ? 'Execute a diagnostic scan across any of our eight endpoints to store telemetry.'
                : 'No saved scans match your search or filter criteria.'
            }
            className="border-0 rounded-none"
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E4E8F0] dark:border-[#293650] bg-[#F7F8FC] dark:bg-[#10182B] text-xs font-medium text-[#596579] dark:text-[#A7B1C5]">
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
                <tbody className="divide-y divide-[#E4E8F0] dark:divide-[#293650] text-xs">
                  {pagedScans.map((scan) => {
                    const ts = timestampToMillis(scan.createdAt);
                    const isSelected = selectedIds.includes(scan.id);
                    return (
                      <tr
                        key={scan.id}
                        onClick={() =>
                          compareMode ? toggleSelectForCompare(scan.id) : onInspectScan(scan)
                        }
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-[#7C3AED]/10 dark:bg-[#8B5CF6]/15'
                            : 'hover:bg-[#F7F8FC] dark:hover:bg-[#1B2740]/60'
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
                              className="h-4 w-4 rounded border-[#CBD5E1] dark:border-[#293650] accent-[#7C3AED]"
                            />
                          </td>
                        )}
                        <td className="py-3 px-4 font-mono text-[#8791A3] dark:text-[#75819A] max-w-[140px] truncate">
                          {scan.id}
                        </td>
                        <td className="py-3 px-4 font-mono text-[#172033] dark:text-[#F8FAFC] font-medium max-w-[220px] truncate">
                          {scan.target}
                        </td>
                        <td className="py-3 px-4 text-[#596579] dark:text-[#A7B1C5] whitespace-nowrap">
                          {TOOL_SPECS[scan.tool]?.title ?? scan.tool}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {scan.status === 'success' ? (
                            <SemanticBadge tone="operational" label="Success" />
                          ) : (
                            <SemanticBadge tone="critical" label="Failed" />
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-[#172033] dark:text-[#F8FAFC] tabular-nums whitespace-nowrap">
                          {scan.durationMs} ms
                        </td>
                        <td className="py-3 px-4 text-right text-[#596579] dark:text-[#A7B1C5] tabular-nums whitespace-nowrap">
                          {ts ? new Date(ts).toLocaleString() : '—'}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {reportsAllowed &&
                              scan.status === 'success' &&
                              scan.results?.normalized && (
                                <button
                                  type="button"
                                  disabled={exportingId === scan.id}
                                  onClick={(e) => void handleExportPdf(e, scan)}
                                  title="Download PDF report"
                                  aria-label={`Download PDF report for ${scan.id}`}
                                  className="p-1.5 text-[#7C3AED] dark:text-[#38BDF8] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] rounded-md transition-colors cursor-pointer"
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
                              className="p-1.5 text-[#8791A3] dark:text-[#75819A] hover:text-rose-600 dark:hover:text-rose-400 rounded-md transition-colors cursor-pointer"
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
            {totalPages > 1 && (
              <div className="px-4 py-3 border-t border-[#E4E8F0] dark:border-[#293650]">
                <MpPagination
                  page={page}
                  totalPages={totalPages}
                  totalItems={filtered.length}
                  onPageChange={setPage}
                />
              </div>
            )}
          </>
        )}
      </MpCard>
    </div>
  );
}
