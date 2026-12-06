import React, { useEffect, useMemo, useState } from 'react';
import {
  Download,
  Eye,
  FileCode,
  FileSpreadsheet,
  FileText,
  GitCompare,
  Loader2,
  Lock,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { generateAndDownloadReport } from '../lib/apiClient.ts';
import {
  deleteReportRecord,
  purgeExpiredReports,
  timestampToMillis,
} from '../lib/firestoreStore.ts';
import { compareScanRecords } from '../shared/comparisonEngine.ts';
import type {
  EntitlementSnapshot,
  ReportFormat,
  ReportRecord,
  ScanRecord,
  ScanToolId,
} from '../shared/types.ts';
import { TOOL_SPECS } from './navigationConfig.ts';
import { ScanResultRenderer } from './results/ScanResultRenderer.tsx';
import {
  MP_INPUT_CLASS,
  MP_SELECT_CLASS,
  MpButton,
  MpCard,
  MpEmptyState,
  MpModal,
  MpPagination,
  MpSkeleton,
  SemanticBadge,
  type SemanticTone,
} from './ui/MonochromePrimitives.tsx';

interface ReportsViewProps {
  reports: ReportRecord[];
  loading: boolean;
  entitlement?: EntitlementSnapshot | null;
  onRefreshEntitlement?: () => Promise<void>;
  onNavigateSubscription?: () => void;
}

const PAGE_SIZE = 12;

function getAssessmentTone(assessment: string): SemanticTone {
  const lower = assessment.toLowerCase();
  if (lower.includes('critical') || lower.includes('action required')) return 'critical';
  if (lower.includes('attention') || lower.includes('warning')) return 'warning';
  if (lower.includes('healthy') || lower.includes('optimal') || lower.includes('nominal')) {
    return 'operational';
  }
  return 'info';
}

export function ReportsView({
  reports,
  loading,
  entitlement = null,
  onRefreshEntitlement,
  onNavigateSubscription,
}: ReportsViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [toolFilter, setToolFilter] = useState<'all' | ScanToolId>('all');
  const [formatFilter, setFormatFilter] = useState<'all' | ReportFormat>('all');
  const [selectedCompareIds, setSelectedCompareIds] = useState<string[]>([]);
  const [compareMode, setCompareMode] = useState(false);
  const [page, setPage] = useState(1);

  const [viewingReport, setViewingReport] = useState<ReportRecord | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [retentionDays, setRetentionDays] = useState(30);
  const [purging, setPurging] = useState(false);

  const reportsEnabled = entitlement ? entitlement.features.reportsCenterEnabled : true;
  const compareEnabled = entitlement ? entitlement.features.historicalComparisonEnabled : true;
  const allowedFormats = entitlement?.features.allowedReportFormats ?? ['pdf', 'csv', 'json'];

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return reports.filter((rep) => {
      if (toolFilter !== 'all' && rep.tool !== toolFilter) return false;
      if (formatFilter !== 'all' && rep.format !== formatFilter) return false;
      if (q) {
        return (
          rep.target.toLowerCase().includes(q) ||
          rep.id.toLowerCase().includes(q) ||
          rep.scanId.toLowerCase().includes(q) ||
          rep.overallAssessment.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [reports, searchQuery, toolFilter, formatFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  useEffect(() => {
    if (page > totalPages) setPage(1);
  }, [page, totalPages]);

  const pagedReports = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, page]);

  const compareReportsDiff = useMemo(() => {
    if (selectedCompareIds.length !== 2) return null;
    const first = reports.find((r) => r.id === selectedCompareIds[0]);
    const second = reports.find((r) => r.id === selectedCompareIds[1]);
    if (!first || !second) return null;

    const sorted =
      timestampToMillis(first.createdAt) <= timestampToMillis(second.createdAt)
        ? [first, second]
        : [second, first];

    const toPseudoScan = (r: ReportRecord): ScanRecord => ({
      id: r.scanId,
      userId: r.userId,
      tool: r.tool,
      target: r.target,
      status: 'success',
      durationMs: r.reportData.durationMs,
      creditsUsed: 0,
      findingsCount: r.findingsCount,
      summary: r.reportData.summary,
      results: { normalized: r.reportData.normalized },
      createdAt: r.createdAt,
    });

    return {
      older: sorted[0],
      newer: sorted[1],
      diff:
        sorted[0].tool === sorted[1].tool
          ? compareScanRecords(toPseudoScan(sorted[0]), toPseudoScan(sorted[1]))
          : null,
    };
  }, [selectedCompareIds, reports]);

  const toggleCompareId = (id: string) => {
    setSelectedCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 2) return [prev[1], id];
      return [...prev, id];
    });
  };

  const handleDownload = async (rep: ReportRecord, formatOverride?: ReportFormat) => {
    const fmt = formatOverride ?? rep.format;
    const key = `${rep.id}_${fmt}`;
    setBusyKey(key);
    setActionErr(null);
    setActionMsg(null);
    try {
      const { job } = await generateAndDownloadReport({
        scanId: rep.scanId,
        tool: rep.tool,
        target: rep.target,
        summary: rep.reportData.summary,
        durationMs: rep.reportData.durationMs,
        scanTimestamp: rep.reportData.scanTimestamp,
        normalized: rep.reportData.normalized,
        aiAnalysis: rep.reportData.aiAnalysis,
        format: fmt,
      });
      setActionMsg(`Downloaded ${job.fileName}`);
      void onRefreshEntitlement?.();
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDelete = async (repId: string) => {
    setBusyKey(`del_${repId}`);
    setActionErr(null);
    try {
      await deleteReportRecord(repId);
      setSelectedCompareIds((prev) => prev.filter((id) => id !== repId));
      if (viewingReport?.id === repId) setViewingReport(null);
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Failed to delete report.');
    } finally {
      setBusyKey(null);
    }
  };

  const handlePurgeExpired = async () => {
    setPurging(true);
    setActionErr(null);
    setActionMsg(null);
    try {
      const count = await purgeExpiredReports(reports, retentionDays);
      setActionMsg(
        count > 0
          ? `Purged ${count} report(s) older than ${retentionDays} days.`
          : `No reports older than ${retentionDays} days found.`
      );
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Retention purge failed.');
    } finally {
      setPurging(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <MpSkeleton className="h-24" />
        <MpSkeleton className="h-72" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {entitlement && !reportsEnabled && (
        <MpCard
          soft
          className="p-4 border-[#7C3AED]/30 dark:border-[#8B5CF6]/35 flex flex-wrap items-center justify-between gap-3 text-xs"
        >
          <div className="flex items-start gap-2.5">
            <Lock className="w-4 h-4 text-[#7C3AED] dark:text-[#C4B5FD] shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-[#172033] dark:text-[#F8FAFC]">
                Reports &amp; Exports Locked on {entitlement.plan.name}
              </div>
              <div className="text-[#596579] dark:text-[#A7B1C5] mt-0.5">
                Upgrade to Starter, Pro, Business, or Agency to generate and download PDF, CSV, and
                JSON reports.
              </div>
            </div>
          </div>
          {onNavigateSubscription && (
            <MpButton type="button" variant="primary" size="xs" onClick={onNavigateSubscription}>
              Upgrade Plan
            </MpButton>
          )}
        </MpCard>
      )}

      {entitlement && reportsEnabled && (
        <MpCard soft className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#596579] dark:text-[#A7B1C5]">
          <span>
            Monthly Report Quota:{' '}
            <span className="font-mono text-[#172033] dark:text-[#F8FAFC] font-semibold tabular-nums">
              {entitlement.usage.reportsGenerated} / {entitlement.features.reportGenerationLimit}
            </span>
          </span>
          <span className="font-mono">
            Formats:{' '}
            {allowedFormats.length > 0
              ? allowedFormats.map((f) => f.toUpperCase()).join(', ')
              : 'None'}{' '}
            · Retention: {entitlement.features.reportRetentionDays}d
          </span>
        </MpCard>
      )}

      {/* Summary Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MpCard className="p-4">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">Saved Reports</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
            {reports.length}
          </div>
        </MpCard>
        <MpCard className="p-4">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">PDF Archives</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#7C3AED] dark:text-[#C4B5FD] tabular-nums">
            {reports.filter((r) => r.format === 'pdf').length}
          </div>
        </MpCard>
        <MpCard className="p-4">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">CSV &amp; JSON Exports</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#0284C7] dark:text-[#38BDF8] tabular-nums">
            {reports.filter((r) => r.format !== 'pdf').length}
          </div>
        </MpCard>
        <MpCard className="p-4">
          <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">
            Action / Attention Items
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">
            {
              reports.filter((r) =>
                ['Critical Issues Detected', 'Action Required', 'Attention Recommended'].includes(
                  r.overallAssessment
                )
              ).length
            }
          </div>
        </MpCard>
      </section>

      {/* Filter, Retention & Compare Toolbar */}
      <MpCard className="p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-4 h-4 text-[#8791A3] dark:text-[#75819A] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search domain, report ID, assessment..."
              className={`${MP_INPUT_CLASS} pl-9 py-2 text-xs`}
            />
          </div>

          <select
            value={toolFilter}
            onChange={(e) => {
              setToolFilter(e.target.value as 'all' | ScanToolId);
              setPage(1);
            }}
            aria-label="Filter reports by tool"
            className={`${MP_SELECT_CLASS} text-xs`}
          >
            <option value="all">All Tools</option>
            {(Object.keys(TOOL_SPECS) as ScanToolId[]).map((id) => (
              <option key={id} value={id}>
                {TOOL_SPECS[id].title}
              </option>
            ))}
          </select>

          <select
            value={formatFilter}
            onChange={(e) => {
              setFormatFilter(e.target.value as 'all' | ReportFormat);
              setPage(1);
            }}
            aria-label="Filter reports by format"
            className={`${MP_SELECT_CLASS} text-xs`}
          >
            <option value="all">All Formats</option>
            <option value="pdf">PDF</option>
            <option value="csv">CSV</option>
            <option value="json">JSON</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1.5 bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] rounded-lg px-2.5 py-1.5 text-xs">
            <span className="text-[#596579] dark:text-[#A7B1C5]">Retention:</span>
            <select
              value={retentionDays}
              onChange={(e) => setRetentionDays(Number(e.target.value))}
              aria-label="Report retention window"
              className="bg-transparent text-[#172033] dark:text-[#F8FAFC] font-medium focus:outline-none"
            >
              <option value={30}>30d</option>
              <option value={90}>90d</option>
              <option value={180}>180d</option>
            </select>
            <button
              type="button"
              onClick={() => void handlePurgeExpired()}
              disabled={purging || reports.length === 0}
              className="ml-1 text-[#7C3AED] dark:text-[#A78BFA] hover:underline disabled:opacity-50 font-semibold cursor-pointer"
            >
              {purging ? 'Purging...' : 'Purge Older'}
            </button>
          </div>

          <MpButton
            type="button"
            variant={compareMode ? 'primary' : 'outline'}
            size="xs"
            disabled={!compareEnabled}
            title={
              compareEnabled
                ? 'Compare two reports side by side'
                : 'Historical report comparison requires Pro plan or higher'
            }
            onClick={() => {
              if (!compareEnabled) return;
              setCompareMode((p) => !p);
              setSelectedCompareIds([]);
            }}
          >
            {compareEnabled ? (
              <GitCompare className="w-3.5 h-3.5" />
            ) : (
              <Lock className="w-3.5 h-3.5" />
            )}
            <span>
              {compareMode
                ? `Compare (${selectedCompareIds.length}/2)`
                : compareEnabled
                  ? 'Compare Reports'
                  : 'Compare (Pro+)'}
            </span>
          </MpButton>
        </div>
      </MpCard>

      {actionMsg && (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 font-medium">
          {actionMsg}
        </div>
      )}
      {actionErr && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300 font-medium">
          {actionErr}
        </div>
      )}

      {/* Report Comparison Panel */}
      {compareReportsDiff && (
        <MpCard className="p-5 border-[#7C3AED]/40 dark:border-[#8B5CF6]/45 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
                Report Comparison
              </h3>
              <p className="text-xs text-[#596579] dark:text-[#A7B1C5]">
                {compareReportsDiff.diff
                  ? compareReportsDiff.diff.summaryNote
                  : 'Cross-tool side-by-side summary'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedCompareIds([])}
              className="p-1.5 text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] rounded-md cursor-pointer"
              aria-label="Clear report comparison"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {compareReportsDiff.diff && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              {compareReportsDiff.diff.fieldChanges.map((fc) => (
                <div
                  key={fc.field}
                  className="p-3 rounded-lg bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-1"
                >
                  <div className="text-[#596579] dark:text-[#A7B1C5]">{fc.field}</div>
                  <div className="font-mono text-[11px] text-[#8791A3] dark:text-[#75819A]">
                    Prev: {fc.previous}
                  </div>
                  <div className="font-mono font-semibold text-[#172033] dark:text-[#F8FAFC]">
                    Curr: {fc.current}
                  </div>
                </div>
              ))}
            </div>
          )}
        </MpCard>
      )}

      {/* Reports Table */}
      <MpCard className="overflow-hidden">
        {filtered.length === 0 ? (
          <MpEmptyState
            icon={<FileText className="w-5 h-5" />}
            title="No Reports Found"
            description="Run any of the eight diagnostic tools and open the Reports tab to generate and save downloadable PDF, CSV, or JSON reports."
            className="border-0 rounded-none"
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E4E8F0] dark:border-[#293650] bg-[#F7F8FC] dark:bg-[#10182B] text-xs font-medium text-[#596579] dark:text-[#A7B1C5]">
                    {compareMode && <th className="py-3 px-4 w-12">Select</th>}
                    <th className="py-3 px-4">Target</th>
                    <th className="py-3 px-4">Scanner</th>
                    <th className="py-3 px-4">Format</th>
                    <th className="py-3 px-4">Assessment</th>
                    <th className="py-3 px-4 text-right">Findings</th>
                    <th className="py-3 px-4 text-right">Generated</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E8F0] dark:divide-[#293650] text-xs">
                  {pagedReports.map((rep) => {
                    const ts = timestampToMillis(rep.createdAt);
                    const isSel = selectedCompareIds.includes(rep.id);
                    return (
                      <tr
                        key={rep.id}
                        onClick={() =>
                          compareMode ? toggleCompareId(rep.id) : setViewingReport(rep)
                        }
                        className={`cursor-pointer transition-colors ${
                          isSel
                            ? 'bg-[#7C3AED]/10 dark:bg-[#8B5CF6]/15'
                            : 'hover:bg-[#F7F8FC] dark:hover:bg-[#1B2740]/60'
                        }`}
                      >
                        {compareMode && (
                          <td className="py-3 px-4">
                            <input
                              type="checkbox"
                              checked={isSel}
                              onChange={() => toggleCompareId(rep.id)}
                              onClick={(e) => e.stopPropagation()}
                              aria-label={`Select report ${rep.id}`}
                              className="h-4 w-4 rounded border-[#CBD5E1] dark:border-[#293650] accent-[#7C3AED]"
                            />
                          </td>
                        )}
                        <td className="py-3 px-4 font-mono text-[#172033] dark:text-[#F8FAFC] font-medium max-w-[210px] truncate">
                          {rep.target}
                        </td>
                        <td className="py-3 px-4 text-[#596579] dark:text-[#A7B1C5] whitespace-nowrap">
                          {TOOL_SPECS[rep.tool]?.title ?? rep.tool}
                        </td>
                        <td className="py-3 px-4 font-mono uppercase text-[#7C3AED] dark:text-[#38BDF8] font-semibold whitespace-nowrap">
                          {rep.format}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <SemanticBadge
                            tone={getAssessmentTone(rep.overallAssessment)}
                            label={rep.overallAssessment}
                            showIcon={false}
                          />
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-[#172033] dark:text-[#F8FAFC] tabular-nums">
                          {rep.findingsCount}
                        </td>
                        <td className="py-3 px-4 text-right text-[#596579] dark:text-[#A7B1C5] tabular-nums whitespace-nowrap">
                          {ts ? new Date(ts).toLocaleString() : 'Just now'}
                        </td>
                        <td
                          className="py-3 px-4 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setViewingReport(rep)}
                              title="View report details"
                              aria-label={`View report ${rep.id}`}
                              className="p-1.5 text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] rounded-md cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            {(() => {
                              const rowDownloadAllowed =
                                reportsEnabled && allowedFormats.includes(rep.format);
                              return (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (rowDownloadAllowed) void handleDownload(rep);
                                  }}
                                  disabled={
                                    !rowDownloadAllowed || busyKey === `${rep.id}_${rep.format}`
                                  }
                                  title={
                                    rowDownloadAllowed
                                      ? `Download ${rep.format.toUpperCase()}`
                                      : `${rep.format.toUpperCase()} export locked on ${entitlement?.plan.name || 'current plan'}`
                                  }
                                  aria-label={`Download report ${rep.id}`}
                                  className="p-1.5 text-[#7C3AED] dark:text-[#38BDF8] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] rounded-md disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                                >
                                  {busyKey === `${rep.id}_${rep.format}` ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : rowDownloadAllowed ? (
                                    <Download className="w-3.5 h-3.5" />
                                  ) : (
                                    <Lock className="w-3.5 h-3.5 text-[#8791A3] dark:text-[#75819A]" />
                                  )}
                                </button>
                              );
                            })()}
                            <button
                              type="button"
                              onClick={() => void handleDelete(rep.id)}
                              disabled={busyKey === `del_${rep.id}`}
                              title="Delete report"
                              aria-label={`Delete report ${rep.id}`}
                              className="p-1.5 text-[#8791A3] dark:text-[#75819A] hover:text-rose-600 dark:hover:text-rose-400 rounded-md disabled:opacity-50 cursor-pointer"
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

      {/* Report Detail Modal */}
      <MpModal
        open={Boolean(viewingReport)}
        onClose={() => setViewingReport(null)}
        maxWidthClass="max-w-4xl"
        subtitle={
          viewingReport ? (
            <span className="flex items-center gap-2 font-mono">
              <span>{TOOL_SPECS[viewingReport.tool]?.title ?? viewingReport.tool} Report</span>
              <span aria-hidden="true">·</span>
              <span>{viewingReport.id}</span>
            </span>
          ) : undefined
        }
        title={viewingReport ? <span className="font-mono">{viewingReport.target}</span> : undefined}
      >
        {viewingReport && (
          <div className="p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E4E8F0] dark:border-[#293650]">
              <div className="text-xs text-[#596579] dark:text-[#A7B1C5] space-y-1">
                <div>
                  Assessment:{' '}
                  <span className="font-semibold text-[#172033] dark:text-[#F8FAFC]">
                    {viewingReport.overallAssessment}
                  </span>{' '}
                  · Ref:{' '}
                  <span className="font-mono text-[#7C3AED] dark:text-[#38BDF8]">
                    {viewingReport.scanId}
                  </span>
                </div>
                <div>{viewingReport.reportData.analysis.executiveSummary}</div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <MpButton
                  type="button"
                  variant="primary"
                  size="xs"
                  disabled={
                    busyKey !== null || !reportsEnabled || !allowedFormats.includes('pdf')
                  }
                  title={
                    reportsEnabled && allowedFormats.includes('pdf')
                      ? 'Download PDF report'
                      : 'PDF export requires an upgraded plan'
                  }
                  onClick={() => void handleDownload(viewingReport, 'pdf')}
                >
                  {reportsEnabled && allowedFormats.includes('pdf') ? (
                    <FileText className="w-3.5 h-3.5" />
                  ) : (
                    <Lock className="w-3.5 h-3.5" />
                  )}
                  <span>PDF</span>
                </MpButton>
                <MpButton
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={
                    busyKey !== null || !reportsEnabled || !allowedFormats.includes('csv')
                  }
                  title={
                    reportsEnabled && allowedFormats.includes('csv')
                      ? 'Download CSV report'
                      : 'CSV export requires an upgraded plan'
                  }
                  onClick={() => void handleDownload(viewingReport, 'csv')}
                >
                  {reportsEnabled && allowedFormats.includes('csv') ? (
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                  ) : (
                    <Lock className="w-3.5 h-3.5" />
                  )}
                  <span>CSV</span>
                </MpButton>
                <MpButton
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={
                    busyKey !== null || !reportsEnabled || !allowedFormats.includes('json')
                  }
                  title={
                    reportsEnabled && allowedFormats.includes('json')
                      ? 'Download JSON report'
                      : 'JSON export requires an upgraded plan'
                  }
                  onClick={() => void handleDownload(viewingReport, 'json')}
                >
                  {reportsEnabled && allowedFormats.includes('json') ? (
                    <FileCode className="w-3.5 h-3.5" />
                  ) : (
                    <Lock className="w-3.5 h-3.5" />
                  )}
                  <span>JSON</span>
                </MpButton>
              </div>
            </div>

            {viewingReport.reportData.analysis.findings.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-[#172033] dark:text-[#F8FAFC]">
                  Documented Findings ({viewingReport.reportData.analysis.findings.length})
                </h4>
                <div className="space-y-2">
                  {viewingReport.reportData.analysis.findings.map((f) => (
                    <div
                      key={f.id}
                      className="p-3 rounded-lg bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#172033] dark:text-[#F8FAFC]">
                          {f.title}
                        </span>
                        <SemanticBadge
                          tone={
                            f.severity === 'high'
                              ? 'critical'
                              : f.severity === 'medium'
                              ? 'warning'
                              : f.severity === 'low'
                              ? 'info'
                              : 'neutral'
                          }
                          label={f.severity}
                          showIcon={false}
                          className="font-mono uppercase text-[10px]"
                        />
                      </div>
                      <div className="text-[#596579] dark:text-[#A7B1C5]">{f.explanation}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <ScanResultRenderer normalized={viewingReport.reportData.normalized} />
          </div>
        )}
      </MpModal>
    </div>
  );
}
