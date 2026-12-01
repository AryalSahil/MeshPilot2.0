import React, { useMemo, useState } from 'react';
import {
  Download,
  Eye,
  FileCode,
  FileSpreadsheet,
  FileText,
  GitCompare,
  Loader2,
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
  ReportFormat,
  ReportRecord,
  ScanRecord,
  ScanToolId,
} from '../shared/types.ts';
import { TOOL_SPECS } from './navigationConfig.ts';
import { ScanResultRenderer } from './results/ScanResultRenderer.tsx';

interface ReportsViewProps {
  reports: ReportRecord[];
  loading: boolean;
}

export function ReportsView({ reports, loading }: ReportsViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [toolFilter, setToolFilter] = useState<'all' | ScanToolId>('all');
  const [formatFilter, setFormatFilter] = useState<'all' | ReportFormat>('all');
  const [selectedCompareIds, setSelectedCompareIds] = useState<string[]>([]);
  const [compareMode, setCompareMode] = useState(false);

  const [viewingReport, setViewingReport] = useState<ReportRecord | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [retentionDays, setRetentionDays] = useState(30);
  const [purging, setPurging] = useState(false);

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
        <div className="h-24 rounded-xl bg-[#111827] border border-slate-800/80 animate-pulse" />
        <div className="h-72 rounded-xl bg-[#111827] border border-slate-800/80 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Summary Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-[#111827] border border-slate-800/80">
          <div className="text-xs text-slate-400">Saved Reports</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
            {reports.length}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#111827] border border-slate-800/80">
          <div className="text-xs text-slate-400">PDF Archives</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
            {reports.filter((r) => r.format === 'pdf').length}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#111827] border border-slate-800/80">
          <div className="text-xs text-slate-400">CSV & JSON Exports</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-blue-400 tabular-nums">
            {reports.filter((r) => r.format !== 'pdf').length}
          </div>
        </div>
        <div className="p-4 rounded-xl bg-[#111827] border border-slate-800/80">
          <div className="text-xs text-slate-400">Action / Attention Items</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-amber-400 tabular-nums">
            {
              reports.filter((r) =>
                ['Critical Issues Detected', 'Action Required', 'Attention Recommended'].includes(
                  r.overallAssessment
                )
              ).length
            }
          </div>
        </div>
      </section>

      {/* Filter, Retention & Compare Toolbar */}
      <section className="bg-[#111827] border border-slate-800/80 rounded-xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search domain, report ID, assessment..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-[#090E1A] border border-slate-800 rounded-lg text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <select
            value={toolFilter}
            onChange={(e) => setToolFilter(e.target.value as 'all' | ScanToolId)}
            aria-label="Filter reports by tool"
            className="px-3 py-2 text-xs bg-[#090E1A] border border-slate-800 rounded-lg text-slate-200"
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
            onChange={(e) => setFormatFilter(e.target.value as 'all' | ReportFormat)}
            aria-label="Filter reports by format"
            className="px-3 py-2 text-xs bg-[#090E1A] border border-slate-800 rounded-lg text-slate-200"
          >
            <option value="all">All Formats</option>
            <option value="pdf">PDF</option>
            <option value="csv">CSV</option>
            <option value="json">JSON</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1.5 bg-[#090E1A] border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs">
            <span className="text-slate-400">Retention:</span>
            <select
              value={retentionDays}
              onChange={(e) => setRetentionDays(Number(e.target.value))}
              aria-label="Report retention window"
              className="bg-transparent text-slate-200 focus:outline-none"
            >
              <option value={30}>30d</option>
              <option value={90}>90d</option>
              <option value={180}>180d</option>
            </select>
            <button
              type="button"
              onClick={() => void handlePurgeExpired()}
              disabled={purging || reports.length === 0}
              className="ml-1 text-amber-400 hover:text-amber-300 disabled:opacity-50 font-medium"
            >
              {purging ? 'Purging...' : 'Purge Older'}
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setCompareMode((p) => !p);
              setSelectedCompareIds([]);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
              compareMode
                ? 'bg-emerald-600 text-white border-emerald-500'
                : 'bg-[#090E1A] text-slate-300 border-slate-800 hover:border-slate-700'
            }`}
          >
            <GitCompare className="w-3.5 h-3.5" />
            <span>
              {compareMode
                ? `Compare (${selectedCompareIds.length}/2)`
                : 'Compare Reports'}
            </span>
          </button>
        </div>
      </section>

      {actionMsg && (
        <div className="p-3 rounded-xl bg-emerald-950/25 border border-emerald-900/50 text-xs text-emerald-300">
          {actionMsg}
        </div>
      )}
      {actionErr && (
        <div className="p-3 rounded-xl bg-red-950/30 border border-red-900/50 text-xs text-red-300">
          {actionErr}
        </div>
      )}

      {/* Report Comparison Panel */}
      {compareReportsDiff && (
        <section className="bg-[#111827] border border-emerald-500/40 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">Report Comparison</h3>
              <p className="text-xs text-slate-400">
                {compareReportsDiff.diff
                  ? compareReportsDiff.diff.summaryNote
                  : 'Cross-tool side-by-side summary'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedCompareIds([])}
              className="p-1.5 text-slate-400 hover:text-slate-200 rounded-md"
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
                  className="p-3 rounded-lg bg-[#090E1A] border border-slate-800/80 space-y-1"
                >
                  <div className="text-slate-400">{fc.field}</div>
                  <div className="font-mono text-[11px] text-slate-500">Prev: {fc.previous}</div>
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
                    Curr: {fc.current}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Reports Table */}
      <section className="bg-[#111827] border border-slate-800/80 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <div className="text-sm font-medium text-slate-200">No Reports Found</div>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Run any of the eight diagnostic tools and open the Reports tab to generate and save
              downloadable PDF, CSV, or JSON reports.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800/80 bg-[#0C1322] text-xs font-medium text-slate-400">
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
              <tbody className="divide-y divide-slate-800/60 text-xs">
                {filtered.map((rep) => {
                  const ts = timestampToMillis(rep.createdAt);
                  const isSel = selectedCompareIds.includes(rep.id);
                  return (
                    <tr
                      key={rep.id}
                      onClick={() =>
                        compareMode ? toggleCompareId(rep.id) : setViewingReport(rep)
                      }
                      className={`cursor-pointer transition-colors ${
                        isSel ? 'bg-emerald-500/10' : 'hover:bg-slate-800/40'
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
                            className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-emerald-500"
                          />
                        </td>
                      )}
                      <td className="py-3 px-4 font-mono text-slate-200 max-w-[210px] truncate">
                        {rep.target}
                      </td>
                      <td className="py-3 px-4 text-slate-300 whitespace-nowrap">
                        {TOOL_SPECS[rep.tool]?.title ?? rep.tool}
                      </td>
                      <td className="py-3 px-4 font-mono uppercase text-emerald-400 whitespace-nowrap">
                        {rep.format}
                      </td>
                      <td className="py-3 px-4 text-slate-300 whitespace-nowrap">
                        {rep.overallAssessment}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-300 tabular-nums">
                        {rep.findingsCount}
                      </td>
                      <td className="py-3 px-4 text-right text-slate-400 tabular-nums whitespace-nowrap">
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
                            className="p-1.5 text-slate-400 hover:text-slate-100 rounded-md"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDownload(rep)}
                            disabled={busyKey === `${rep.id}_${rep.format}`}
                            title={`Download ${rep.format.toUpperCase()}`}
                            aria-label={`Download report ${rep.id}`}
                            className="p-1.5 text-emerald-400 hover:text-emerald-300 rounded-md disabled:opacity-50"
                          >
                            {busyKey === `${rep.id}_${rep.format}` ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Download className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(rep.id)}
                            disabled={busyKey === `del_${rep.id}`}
                            title="Delete report"
                            aria-label={`Delete report ${rep.id}`}
                            className="p-1.5 text-slate-500 hover:text-red-400 rounded-md disabled:opacity-50"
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

      {/* Report Detail Modal */}
      {viewingReport && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setViewingReport(null)}
        >
          <div
            className="bg-[#111827] border border-slate-800 rounded-xl max-w-4xl w-full max-h-[88vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <span>{TOOL_SPECS[viewingReport.tool]?.title ?? viewingReport.tool} Report</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{viewingReport.id}</span>
                </div>
                <div className="font-mono text-sm font-semibold text-slate-100 truncate mt-0.5">
                  {viewingReport.target}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewingReport(null)}
                aria-label="Close report details"
                className="p-2 text-slate-400 hover:text-slate-100 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800/80">
                <div className="text-xs text-slate-300 space-y-1">
                  <div>
                    Assessment:{' '}
                    <span className="font-semibold text-emerald-400">
                      {viewingReport.overallAssessment}
                    </span>{' '}
                    · Ref: <span className="font-mono text-slate-400">{viewingReport.scanId}</span>
                  </div>
                  <div className="text-slate-400">{viewingReport.reportData.analysis.executiveSummary}</div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleDownload(viewingReport, 'pdf')}
                    disabled={busyKey !== null}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDownload(viewingReport, 'csv')}
                    disabled={busyKey !== null}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                    <span>CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDownload(viewingReport, 'json')}
                    disabled={busyKey !== null}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                  >
                    <FileCode className="w-3.5 h-3.5 text-blue-400" />
                    <span>JSON</span>
                  </button>
                </div>
              </div>

              {viewingReport.reportData.analysis.findings.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold text-slate-300">
                    Documented Findings ({viewingReport.reportData.analysis.findings.length})
                  </h4>
                  <div className="space-y-2">
                    {viewingReport.reportData.analysis.findings.map((f) => (
                      <div
                        key={f.id}
                        className="p-3 rounded-lg bg-[#090E1A] border border-slate-800/80 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-100">{f.title}</span>
                          <span className="font-mono uppercase text-[11px] text-amber-300">
                            {f.severity}
                          </span>
                        </div>
                        <div className="text-slate-400">{f.explanation}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <ScanResultRenderer normalized={viewingReport.reportData.normalized} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
