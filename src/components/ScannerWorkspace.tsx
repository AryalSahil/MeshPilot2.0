import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileCode,
  FileSpreadsheet,
  FileText,
  GitCompare,
  Info,
  Loader2,
  Play,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Zap,
} from 'lucide-react';
import {
  executeDiagnosticScan,
  generateAndDownloadReport,
  requestDeepSecurityAnalysis,
  requestQuickTriage,
} from '../lib/apiClient.ts';
import {
  attachAiAnalysisToScan,
  deleteReportRecord,
  saveFailedScan,
  saveReportRecord,
  saveSuccessfulScan,
  timestampToMillis,
} from '../lib/firestoreStore.ts';
import { analyzeScanResult } from '../shared/analysisEngine.ts';
import { areSameComparisonTarget, compareScanRecords } from '../shared/comparisonEngine.ts';
import type {
  AnalysisFinding,
  AuthorizedTarget,
  ReportFormat,
  ReportRecord,
  ScanAdvancedOptions,
  ScanExecutionResponse,
  ScanRecord,
  ScanToolId,
} from '../shared/types.ts';
import { TOOL_SPECS } from './navigationConfig.ts';
import { ScanResultRenderer } from './results/ScanResultRenderer.tsx';

type WorkspaceTab =
  | 'overview'
  | 'scan'
  | 'results'
  | 'analysis'
  | 'recommendations'
  | 'reports'
  | 'history';

const WORKSPACE_TABS: Array<{ id: WorkspaceTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'scan', label: 'Scan' },
  { id: 'results', label: 'Detailed Results' },
  { id: 'analysis', label: 'Analysis' },
  { id: 'recommendations', label: 'Recommendations' },
  { id: 'reports', label: 'Reports' },
  { id: 'history', label: 'Scan History' },
];

const TOOL_CAPABILITY_NOTES: Record<ScanToolId, string[]> = {
  dns: [
    'Retrieves A, AAAA, CNAME, MX, TXT, NS, SOA, and optional PTR reverse records.',
    'Evaluates SPF, DMARC (_dmarc), optional DKIM selectors, TTL spread, and duplicate entries.',
    'Supports multi-resolver propagation checks across 1.1.1.1, 8.8.8.8, and 9.9.9.9.',
  ],
  status: [
    'Measures HTTP/HTTPS reachability, status codes, response latency, and final resolved URL.',
    'Detects redirect shifts, verifies TLS port 443 availability, and inspects safe HTTP headers.',
    'Supports optional side-by-side HTTP vs HTTPS protocol reachability comparison.',
  ],
  redirect: [
    'Traces complete redirect hop chains with exact status codes and Location headers.',
    'Flags infinite redirect loops, temporary 302/307 rules, and missing HTTPS upgrades.',
    'Supports comparing HTTP/HTTPS and Apex/WWW canonical consistency across variants.',
  ],
  brokenlink: [
    'Audits hyperlinks discovered on a target page and isolates 404, 403, 5xx, and timeout failures.',
    'Separates internal vs external link coverage and summarizes status error distributions.',
    'Includes instant filter tabs and URL/anchor search across large link inventories.',
  ],
  openport: [
    'Requires explicit owner/operator authorization confirmation prior to every execution.',
    'Classifies exposed TCP ports by service category (Web, Remote Admin, Database, Mail) without false vulnerability claims.',
    'Supports optional custom port probing (up to 15 TCP ports) over SSRF-pinned public IPs.',
  ],
  tls: [
    'Verifies certificate validity, issuer, expiry countdown, and supported TLS/SSL protocols.',
    'Performs SSRF-safe handshake inspection for SAN hostname matching, negotiated cipher, and certificate chain.',
    'Flags deprecated SSLv3/TLS 1.0/1.1 protocols and approaching expiration windows.',
  ],
  ping: [
    'Measures network reachability, min/avg/max round-trip latency, and packet loss percentage.',
    'Calculates RTT spread (jitter) alongside neutral latency and stability classifications.',
    'Supports configurable probe attempt hints where accepted by the upstream runner.',
  ],
  loadtime: [
    'Benchmarks full page load duration broken down across DNS, TCP, TLS, TTFB, and download.',
    'Automatically isolates the slowest measured stage as the primary performance bottleneck.',
    'Displays payload size, resource counts, and historical latency trends when returned by telemetry.',
  ],
};

interface ScannerWorkspaceProps {
  toolId: ScanToolId;
  userId: string;
  authorizedTargets: AuthorizedTarget[];
  recentToolScans: ScanRecord[];
  toolReports: ReportRecord[];
  onInspectScan: (scan: ScanRecord) => void;
}

export function ScannerWorkspace({
  toolId,
  userId,
  authorizedTargets,
  recentToolScans,
  toolReports,
  onInspectScan,
}: ScannerWorkspaceProps) {
  const spec = TOOL_SPECS[toolId];
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('scan');
  const [target, setTarget] = useState('');
  const [authorizationConfirmed, setAuthorizationConfirmed] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Per-tool advanced options state
  const [dkimSelector, setDkimSelector] = useState('');
  const [checkPtr, setCheckPtr] = useState(false);
  const [checkPropagation, setCheckPropagation] = useState(false);
  const [checkBothProtocols, setCheckBothProtocols] = useState(false);
  const [inspectHeaders, setInspectHeaders] = useState(true);
  const [compareVariants, setCompareVariants] = useState(false);
  const [maxHops, setMaxHops] = useState(2);
  const [crawlDepth, setCrawlDepth] = useState(1);
  const [customPorts, setCustomPorts] = useState('');
  const [inspectChain, setInspectChain] = useState(true);
  const [attempts, setAttempts] = useState(4);

  const [isScanning, setIsScanning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<ScanExecutionResponse | null>(null);
  const [savedScanId, setSavedScanId] = useState<string | null>(null);

  const [aiLoading, setAiLoading] = useState<'deep' | 'triage' | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiAnalysis, setAiAnalysis] = useState<string | null>(null);
  const [triageNote, setTriageNote] = useState<string | null>(null);

  const [reportBusyFormat, setReportBusyFormat] = useState<ReportFormat | null>(null);
  const [reportNotice, setReportNotice] = useState<string | null>(null);
  const [reportError, setReportError] = useState<string | null>(null);

  // Reset active scan workspace cleanly when switching tools
  useEffect(() => {
    setActiveTab('scan');
    setErrorMsg(null);
    setResult(null);
    setSavedScanId(null);
    setAiError(null);
    setAiAnalysis(null);
    setTriageNote(null);
    setAuthorizationConfirmed(false);
    setReportNotice(null);
    setReportError(null);
  }, [toolId]);

  const buildAdvancedOptions = (): ScanAdvancedOptions => {
    if (toolId === 'dns') {
      return {
        ...(dkimSelector.trim() ? { dkimSelector: dkimSelector.trim() } : {}),
        checkPtr,
        checkPropagation,
      };
    }
    if (toolId === 'status') {
      return { checkBothProtocols, inspectHeaders };
    }
    if (toolId === 'redirect') {
      return { compareVariants, maxHops };
    }
    if (toolId === 'brokenlink') {
      return { crawlDepth };
    }
    if (toolId === 'openport') {
      return customPorts.trim() ? { customPorts: customPorts.trim() } : {};
    }
    if (toolId === 'tls') {
      return { inspectChain };
    }
    if (toolId === 'ping') {
      return { attempts };
    }
    return {};
  };

  const handleRunScan = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = target.trim();
    if (!trimmed) {
      setErrorMsg(`Enter a ${spec.inputLabel.toLowerCase()} to begin.`);
      return;
    }

    if (spec.requiresAuthorizationGate && !authorizationConfirmed) {
      setErrorMsg(
        'Confirm that you own or have explicit written authorization to scan this target before continuing.'
      );
      return;
    }

    setIsScanning(true);
    setErrorMsg(null);
    setResult(null);
    setSavedScanId(null);
    setAiAnalysis(null);
    setTriageNote(null);
    setAiError(null);
    setReportNotice(null);
    setReportError(null);

    const startedAt = Date.now();
    try {
      const execution = await executeDiagnosticScan(toolId, trimmed, {
        authorizationConfirmed: spec.requiresAuthorizationGate ? authorizationConfirmed : undefined,
        advancedOptions: buildAdvancedOptions(),
      });
      setResult(execution);
      const id = await saveSuccessfulScan(userId, execution);
      setSavedScanId(id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Diagnostic scan failed.';
      setErrorMsg(msg);
      try {
        await saveFailedScan(userId, toolId, trimmed, Date.now() - startedAt, msg);
      } catch {
        // Ignore secondary logging error
      }
    } finally {
      setIsScanning(false);
    }
  };

  // Fallback to most recent successful scan for this tool when inspecting tabs before a fresh run
  const activeExecution: ScanExecutionResponse | null = useMemo(() => {
    if (result) return result;
    const latestSuccess = recentToolScans.find(
      (s) => s.status === 'success' && s.results?.normalized
    );
    if (!latestSuccess || !latestSuccess.results?.normalized) return null;
    const ts = timestampToMillis(latestSuccess.createdAt);
    return {
      ok: true,
      tool: latestSuccess.tool,
      target: latestSuccess.target,
      timestamp: ts ? new Date(ts).toISOString() : new Date().toISOString(),
      durationMs: latestSuccess.durationMs,
      creditsUsed: latestSuccess.creditsUsed,
      creditsRemaining: null,
      httpStatus: latestSuccess.httpStatus ?? null,
      apiStatus: 'persisted',
      findingsCount: latestSuccess.findingsCount,
      summary: latestSuccess.summary,
      normalized: latestSuccess.results.normalized,
      raw: latestSuccess.results.raw ?? {},
    };
  }, [result, recentToolScans]);

  const activeScanRefId = useMemo(() => {
    if (savedScanId) return savedScanId;
    const latestSuccess = recentToolScans.find(
      (s) => s.status === 'success' && s.results?.normalized
    );
    return latestSuccess?.id ?? null;
  }, [savedScanId, recentToolScans]);

  const deterministicAnalysis = useMemo(() => {
    if (!activeExecution?.normalized) return null;
    return analyzeScanResult(activeExecution.tool, activeExecution.normalized);
  }, [activeExecution]);

  // Inline comparison against an earlier successful scan for the exact same target
  const inlineComparison = useMemo(() => {
    if (!activeExecution?.normalized) return null;
    const currentPseudoScan: ScanRecord = {
      id: activeScanRefId || 'current',
      userId,
      tool: activeExecution.tool,
      target: activeExecution.target,
      status: 'success',
      durationMs: activeExecution.durationMs,
      creditsUsed: activeExecution.creditsUsed,
      findingsCount: activeExecution.findingsCount,
      summary: activeExecution.summary,
      results: { normalized: activeExecution.normalized },
      createdAt: activeExecution.timestamp,
    };

    const previousCandidate = recentToolScans.find(
      (s) =>
        s.id !== activeScanRefId &&
        s.status === 'success' &&
        s.results?.normalized &&
        areSameComparisonTarget(s, currentPseudoScan)
    );

    if (!previousCandidate) return null;
    return compareScanRecords(previousCandidate, currentPseudoScan);
  }, [activeExecution, activeScanRefId, recentToolScans, userId]);

  const handleDeepAnalysis = async () => {
    if (!activeExecution) return;
    setAiLoading('deep');
    setAiError(null);
    try {
      const text = await requestDeepSecurityAnalysis({
        tool: activeExecution.tool,
        target: activeExecution.target,
        normalized: activeExecution.normalized,
        summary: activeExecution.summary,
      });
      setAiAnalysis(text);
      if (activeScanRefId) {
        await attachAiAnalysisToScan(activeScanRefId, text);
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to generate security analysis.');
    } finally {
      setAiLoading(null);
    }
  };

  const handleQuickTriage = async () => {
    if (!activeExecution) return;
    setAiLoading('triage');
    setAiError(null);
    try {
      const text = await requestQuickTriage({
        tool: activeExecution.tool,
        target: activeExecution.target,
        summary: activeExecution.summary,
        findingsCount: activeExecution.findingsCount,
      });
      setTriageNote(text);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to generate quick triage.');
    } finally {
      setAiLoading(null);
    }
  };

  const handleGenerateReport = async (format: ReportFormat) => {
    if (!activeExecution || !activeScanRefId || !deterministicAnalysis) {
      setReportError('Run and save a live diagnostic scan before generating a report.');
      return;
    }

    setReportBusyFormat(format);
    setReportError(null);
    setReportNotice(null);

    try {
      const { job, downloadedBytes } = await generateAndDownloadReport({
        scanId: activeScanRefId,
        tool: activeExecution.tool,
        target: activeExecution.target,
        summary: activeExecution.summary,
        durationMs: activeExecution.durationMs,
        scanTimestamp: activeExecution.timestamp,
        normalized: activeExecution.normalized,
        aiAnalysis: aiAnalysis || undefined,
        format,
      });

      await saveReportRecord(userId, {
        scanId: activeScanRefId,
        tool: activeExecution.tool,
        target: activeExecution.target,
        format,
        status: 'completed',
        storageLocation: job.fileName,
        overallAssessment: deterministicAnalysis.overallAssessment,
        findingsCount: deterministicAnalysis.findings.length,
        fileSizeBytes: downloadedBytes,
        reportData: {
          toolTitle: spec.title,
          summary: activeExecution.summary,
          durationMs: activeExecution.durationMs,
          scanTimestamp: activeExecution.timestamp,
          normalized: activeExecution.normalized,
          analysis: deterministicAnalysis,
          ...(aiAnalysis ? { aiAnalysis } : {}),
        },
      });

      setReportNotice(
        `Generated ${format.toUpperCase()} report "${job.fileName}" (${(downloadedBytes / 1024).toFixed(
          1
        )} KB) and saved it to Reports.`
      );
    } catch (err) {
      setReportError(err instanceof Error ? err.message : 'Report generation failed.');
    } finally {
      setReportBusyFormat(null);
    }
  };

  const renderFindingCard = (f: AnalysisFinding) => {
    const severityTone =
      f.severity === 'critical'
        ? 'text-red-400 border-red-900/60 bg-red-950/20'
        : f.severity === 'high'
        ? 'text-orange-400 border-orange-900/60 bg-orange-950/20'
        : f.severity === 'medium'
        ? 'text-amber-300 border-amber-900/60 bg-amber-950/20'
        : f.severity === 'low'
        ? 'text-blue-400 border-blue-900/60 bg-blue-950/20'
        : 'text-emerald-400 border-emerald-900/60 bg-emerald-950/15';

    return (
      <div key={f.id} className={`p-4 rounded-xl border ${severityTone} space-y-2 text-xs`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-slate-100 text-sm">{f.title}</span>
          <span className="font-mono uppercase text-[11px]">
            {f.severity} ·{' '}
            {f.category === 'confirmed'
              ? 'Confirmed'
              : f.category === 'concern'
              ? 'Potential Concern'
              : 'Informational'}
          </span>
        </div>
        <p className="text-slate-300 leading-relaxed">{f.explanation}</p>
        <div className="text-slate-400">
          <span className="font-medium text-slate-300">Impact:</span> {f.impact}
        </div>
        <div className="font-mono text-[11px] text-slate-400 break-all bg-[#090E1A]/80 p-2.5 rounded-lg border border-slate-800/80">
          Evidence: {f.evidence}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Scanner Header + 7-Tab Navigation Bar */}
      <section className="bg-[#111827] border border-slate-800/80 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-lg font-semibold text-slate-100">{spec.title}</h2>
              <span className="font-mono text-xs text-emerald-400">POST {spec.endpoint}</span>
            </div>
            <p className="text-sm text-slate-400">{spec.description}</p>
          </div>
          {activeExecution && (
            <button
              type="button"
              onClick={() => setActiveTab('reports')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#090E1A] hover:bg-slate-800 text-emerald-300 border border-emerald-500/30 transition-colors whitespace-nowrap shrink-0"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Generate Report</span>
            </button>
          )}
        </div>

        <nav
          aria-label={`${spec.title} workspace tabs`}
          className="flex flex-wrap items-center gap-1 p-1 bg-[#090E1A] border border-slate-800/80 rounded-lg overflow-x-auto"
        >
          {WORKSPACE_TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>
      </section>

      {/* TAB 1: Overview */}
      {activeTab === 'overview' && (
        <section className="bg-[#111827] border border-slate-800/80 rounded-xl p-6 space-y-6">
          <div className="space-y-2">
            <h3 className="text-base font-semibold text-slate-100">
              {spec.title} Diagnostic Overview
            </h3>
            <p className="text-sm text-slate-300 leading-relaxed">{spec.description}</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-2.5">
              <div className="text-xs font-semibold text-slate-300">Capabilities & Scope</div>
              <ul className="space-y-2 text-xs text-slate-300">
                {TOOL_CAPABILITY_NOTES[toolId].map((note) => (
                  <li key={note} className="flex items-start gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                    <span>{note}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-2.5">
              <div className="text-xs font-semibold text-slate-300">Workspace Telemetry Status</div>
              <div className="space-y-1.5 text-xs text-slate-400">
                <div>
                  Saved {spec.title} scans:{' '}
                  <span className="font-mono text-slate-100 tabular-nums">
                    {recentToolScans.length}
                  </span>
                </div>
                <div>
                  Generated reports:{' '}
                  <span className="font-mono text-slate-100 tabular-nums">
                    {toolReports.length}
                  </span>
                </div>
                {activeExecution && (
                  <div>
                    Latest active target:{' '}
                    <span className="font-mono text-emerald-400">{activeExecution.target}</span>
                  </div>
                )}
              </div>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('scan')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
                >
                  <span>Go to Scan Runner</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* TAB 2: Scan */}
      {activeTab === 'scan' && (
        <div className="space-y-6">
          <section className="bg-[#111827] border border-slate-800/80 rounded-xl p-5 sm:p-6 space-y-5">
            <form onSubmit={handleRunScan} className="space-y-4">
              <div className="flex flex-col sm:flex-row gap-3">
                <div className="flex-1">
                  <label htmlFor={`target-input-${toolId}`} className="sr-only">
                    {spec.inputLabel}
                  </label>
                  <input
                    id={`target-input-${toolId}`}
                    type="text"
                    value={target}
                    onChange={(e) => setTarget(e.target.value)}
                    placeholder={spec.placeholder}
                    disabled={isScanning}
                    className="w-full px-4 py-2.5 text-sm font-mono bg-[#090E1A] border border-slate-700/80 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500 transition-colors"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isScanning}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 disabled:cursor-not-allowed text-white transition-colors whitespace-nowrap shrink-0"
                >
                  {isScanning ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Scanning...</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4" />
                      <span>Scan Now</span>
                    </>
                  )}
                </button>
              </div>

              {authorizedTargets.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-slate-500">Authorized assets:</span>
                  {authorizedTargets.slice(0, 6).map((asset) => {
                    const candidateValue = spec.requiresUrl
                      ? asset.target.startsWith('http')
                        ? asset.target
                        : `https://${asset.target}`
                      : asset.target;
                    return (
                      <button
                        key={asset.id}
                        type="button"
                        onClick={() => setTarget(candidateValue)}
                        className="px-2.5 py-1 rounded-md bg-[#090E1A] hover:bg-slate-800 border border-slate-800 text-slate-300 font-mono transition-colors"
                      >
                        {asset.target}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Collapsible Advanced Scan Options */}
              {toolId !== 'loadtime' && (
                <div className="rounded-xl bg-[#090E1A] border border-slate-800/80 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowAdvanced((prev) => !prev)}
                    className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-medium text-slate-300 hover:bg-slate-800/30 transition-colors"
                  >
                    <span className="inline-flex items-center gap-2">
                      <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Advanced Scan Options</span>
                    </span>
                    {showAdvanced ? (
                      <ChevronUp className="w-4 h-4 text-slate-500" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-500" />
                    )}
                  </button>

                  {showAdvanced && (
                    <div className="px-4 py-3.5 border-t border-slate-800/80 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                      {toolId === 'dns' && (
                        <>
                          <div className="space-y-1">
                            <label htmlFor="dkim-selector" className="block text-slate-400">
                              DKIM Selector (optional)
                            </label>
                            <input
                              id="dkim-selector"
                              type="text"
                              value={dkimSelector}
                              onChange={(e) => setDkimSelector(e.target.value)}
                              placeholder="e.g. google, default, s1"
                              className="w-full px-3 py-1.5 font-mono bg-[#111827] border border-slate-700 rounded-md text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
                            />
                          </div>
                          <label className="flex items-center gap-2.5 text-slate-300 cursor-pointer pt-4">
                            <input
                              type="checkbox"
                              checked={checkPtr}
                              onChange={(e) => setCheckPtr(e.target.checked)}
                              className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-emerald-500"
                            />
                            <span>Perform PTR reverse DNS lookup</span>
                          </label>
                          <label className="flex items-center gap-2.5 text-slate-300 cursor-pointer pt-4">
                            <input
                              type="checkbox"
                              checked={checkPropagation}
                              onChange={(e) => setCheckPropagation(e.target.checked)}
                              className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-emerald-500"
                            />
                            <span>Check Cloudflare/Google/Quad9 propagation</span>
                          </label>
                        </>
                      )}

                      {toolId === 'status' && (
                        <>
                          <label className="flex items-center gap-2.5 text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checkBothProtocols}
                              onChange={(e) => setCheckBothProtocols(e.target.checked)}
                              className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-emerald-500"
                            />
                            <span>Compare HTTP vs HTTPS protocol reachability</span>
                          </label>
                          <label className="flex items-center gap-2.5 text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={inspectHeaders}
                              onChange={(e) => setInspectHeaders(e.target.checked)}
                              className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-emerald-500"
                            />
                            <span>Capture HTTP security & server headers</span>
                          </label>
                        </>
                      )}

                      {toolId === 'redirect' && (
                        <>
                          <label className="flex items-center gap-2.5 text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={compareVariants}
                              onChange={(e) => setCompareVariants(e.target.checked)}
                              className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-emerald-500"
                            />
                            <span>Compare HTTP/HTTPS & WWW canonical variants</span>
                          </label>
                          <div className="space-y-1">
                            <label htmlFor="max-hops" className="block text-slate-400">
                              Warning threshold (max hops)
                            </label>
                            <select
                              id="max-hops"
                              value={maxHops}
                              onChange={(e) => setMaxHops(Number(e.target.value))}
                              className="px-3 py-1.5 bg-[#111827] border border-slate-700 rounded-md text-slate-200"
                            >
                              <option value={1}>1 hop strict</option>
                              <option value={2}>2 hops standard</option>
                              <option value={3}>3 hops relaxed</option>
                            </select>
                          </div>
                        </>
                      )}

                      {toolId === 'brokenlink' && (
                        <div className="space-y-1">
                          <label htmlFor="crawl-depth" className="block text-slate-400">
                            Requested Link Audit Scope
                          </label>
                          <select
                            id="crawl-depth"
                            value={crawlDepth}
                            onChange={(e) => setCrawlDepth(Number(e.target.value))}
                            className="px-3 py-1.5 bg-[#111827] border border-slate-700 rounded-md text-slate-200"
                          >
                            <option value={1}>Target page links (Depth 1)</option>
                            <option value={2}>Extended audit hint (Depth 2)</option>
                          </select>
                        </div>
                      )}

                      {toolId === 'openport' && (
                        <div className="sm:col-span-2 space-y-1">
                          <label htmlFor="custom-ports" className="block text-slate-400">
                            Additional Custom TCP Ports (comma-separated, max 15)
                          </label>
                          <input
                            id="custom-ports"
                            type="text"
                            value={customPorts}
                            onChange={(e) => setCustomPorts(e.target.value)}
                            placeholder="e.g. 22, 80, 443, 8080, 8443"
                            className="w-full px-3 py-1.5 font-mono bg-[#111827] border border-slate-700 rounded-md text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
                          />
                        </div>
                      )}

                      {toolId === 'tls' && (
                        <label className="flex items-center gap-2.5 text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={inspectChain}
                            onChange={(e) => setInspectChain(e.target.checked)}
                            className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-emerald-500"
                          />
                          <span>Inspect SAN hostname match, cipher & intermediate chain</span>
                        </label>
                      )}

                      {toolId === 'ping' && (
                        <div className="space-y-1">
                          <label htmlFor="ping-attempts" className="block text-slate-400">
                            Probe Attempt Count Hint
                          </label>
                          <select
                            id="ping-attempts"
                            value={attempts}
                            onChange={(e) => setAttempts(Number(e.target.value))}
                            className="px-3 py-1.5 bg-[#111827] border border-slate-700 rounded-md text-slate-200"
                          >
                            <option value={4}>4 probes (default)</option>
                            <option value={6}>6 probes</option>
                            <option value={8}>8 probes</option>
                          </select>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {spec.requiresAuthorizationGate && (
                <label className="flex items-start gap-3 p-3.5 rounded-lg bg-[#090E1A] border border-slate-800/80 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={authorizationConfirmed}
                    onChange={(e) => setAuthorizationConfirmed(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-600 bg-slate-900 text-emerald-500 focus:ring-emerald-500"
                  />
                  <span className="text-xs text-slate-300 leading-relaxed">
                    I confirm that I own this target or have explicit authorization to run an
                    active TCP open port scan. Private, loopback, and internal network ranges are
                    blocked by MeshPilot SSRF policy.
                  </span>
                </label>
              )}
            </form>

            {errorMsg && (
              <div
                role="alert"
                className="p-4 rounded-xl bg-red-950/30 border border-red-900/60 flex items-start gap-3 text-xs text-red-300"
              >
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-semibold text-red-200">Scan Execution Blocked or Failed</div>
                  <div>{errorMsg}</div>
                </div>
              </div>
            )}
          </section>

          {isScanning && (
            <section className="bg-[#111827] border border-slate-800/80 rounded-xl p-6 space-y-4">
              <div className="flex items-center gap-3 text-sm text-slate-300">
                <Loader2 className="w-4 h-4 text-emerald-400 animate-spin" />
                <span>
                  Executing live {spec.title} probe against{' '}
                  <span className="font-mono text-slate-100">{target.trim()}</span> via Geekflare...
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="h-20 rounded-lg bg-slate-800/60 animate-pulse" />
                <div className="h-20 rounded-lg bg-slate-800/60 animate-pulse" />
                <div className="h-20 rounded-lg bg-slate-800/60 animate-pulse" />
              </div>
            </section>
          )}

          {!isScanning && result && result.normalized && (
            <section className="bg-[#111827] border border-slate-800/80 rounded-xl p-5 sm:p-6 space-y-6">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-800/80">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs font-medium text-emerald-400">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Live Result Saved to History</span>
                  </div>
                  <div className="text-sm text-slate-200">{result.summary}</div>
                  <div className="text-xs text-slate-400 tabular-nums flex flex-wrap items-center gap-2">
                    <span className="font-mono">{result.durationMs} ms</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{result.creditsUsed} credit(s)</span>
                    {result.creditsRemaining !== null && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{result.creditsRemaining} remaining</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>{new Date(result.timestamp).toLocaleTimeString()}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setActiveTab('analysis')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                    <span>View Analysis</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleGenerateReport('pdf')}
                    disabled={reportBusyFormat !== null}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/40 transition-colors"
                  >
                    {reportBusyFormat === 'pdf' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    <span>PDF Report</span>
                  </button>
                </div>
              </div>

              {reportNotice && (
                <div className="p-3 rounded-lg bg-emerald-950/25 border border-emerald-900/50 text-xs text-emerald-300">
                  {reportNotice}
                </div>
              )}

              <ScanResultRenderer
                normalized={result.normalized}
                raw={result.raw}
                historyScans={recentToolScans}
              />
            </section>
          )}
        </div>
      )}

      {/* TAB 3: Detailed Results */}
      {activeTab === 'results' && (
        <section className="bg-[#111827] border border-slate-800/80 rounded-xl p-5 sm:p-6 space-y-6">
          {!activeExecution ? (
            <div className="p-8 text-center text-sm text-slate-400">
              No completed {spec.title} telemetry available yet. Run a scan from the Scan tab.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800/80">
                <div>
                  <div className="text-xs text-slate-400">
                    Active Telemetry Snapshot · <span className="font-mono">{activeExecution.target}</span>
                  </div>
                  <div className="text-sm font-medium text-slate-100 mt-0.5">
                    {activeExecution.summary}
                  </div>
                </div>
                <span className="font-mono text-xs text-slate-400 tabular-nums">
                  {new Date(activeExecution.timestamp).toLocaleString()}
                </span>
              </div>

              <ScanResultRenderer
                normalized={activeExecution.normalized}
                raw={activeExecution.raw}
                historyScans={recentToolScans}
              />

              {inlineComparison && (
                <div className="p-4 rounded-xl bg-[#090E1A] border border-blue-500/30 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-blue-300">
                    <GitCompare className="w-4 h-4" />
                    <span>Comparison vs Previous Scan on {inlineComparison.target}</span>
                  </div>
                  <p className="text-xs text-slate-400">{inlineComparison.summaryNote}</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                    {inlineComparison.fieldChanges.map((fc) => (
                      <div
                        key={fc.field}
                        className="p-3 rounded-lg bg-[#0C1322] border border-slate-800/80 space-y-1"
                      >
                        <div className="text-slate-400">{fc.field}</div>
                        <div className="font-mono text-[11px] text-slate-500">
                          Prev: {fc.previous}
                        </div>
                        <div
                          className={`font-mono text-xs font-medium ${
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
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* TAB 4: Analysis */}
      {activeTab === 'analysis' && (
        <section className="bg-[#111827] border border-slate-800/80 rounded-xl p-5 sm:p-6 space-y-6">
          {!activeExecution || !deterministicAnalysis ? (
            <div className="p-8 text-center text-sm text-slate-400">
              Run a scan first to inspect automated findings, evidence, and security posture commentary.
            </div>
          ) : (
            <>
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-800/80">
                <div className="space-y-1">
                  <div className="text-xs text-slate-400">Overall Diagnostic Assessment</div>
                  <div className="text-lg font-semibold text-slate-100">
                    {deterministicAnalysis.overallAssessment}
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed max-w-3xl">
                    {deterministicAnalysis.executiveSummary}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleQuickTriage}
                    disabled={aiLoading !== null}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors"
                  >
                    {aiLoading === 'triage' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Zap className="w-3.5 h-3.5 text-amber-400" />
                    )}
                    <span>Quick Triage</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDeepAnalysis}
                    disabled={aiLoading !== null}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/40 transition-colors"
                  >
                    {aiLoading === 'deep' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Bot className="w-3.5 h-3.5" />
                    )}
                    <span>Deep Posture Review</span>
                  </button>
                </div>
              </div>

              {triageNote && (
                <div className="p-3.5 rounded-lg bg-[#090E1A] border border-amber-500/30 text-xs text-slate-200 flex items-start gap-2.5">
                  <Zap className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold text-amber-300">Fast Triage: </span>
                    {triageNote}
                  </div>
                </div>
              )}

              {aiError && (
                <div className="p-3.5 rounded-lg bg-red-950/30 border border-red-900/50 text-xs text-red-300">
                  {aiError}
                </div>
              )}

              {aiAnalysis && (
                <div className="p-4 rounded-xl bg-[#090E1A] border border-emerald-500/30 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
                    <ShieldCheck className="w-4 h-4" />
                    <span>Security Posture & Remediation Review</span>
                  </div>
                  <div className="text-xs text-slate-300 whitespace-pre-wrap leading-relaxed">
                    {aiAnalysis}
                  </div>
                </div>
              )}

              {deterministicAnalysis.findings.length === 0 ? (
                <div className="p-5 rounded-xl bg-emerald-950/20 border border-emerald-900/40 text-xs text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    No confirmed misconfigurations or warning conditions were detected in this scan.
                  </span>
                </div>
              ) : (
                <div className="space-y-3">
                  {deterministicAnalysis.findings.map((f) => renderFindingCard(f))}
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* TAB 5: Recommendations */}
      {activeTab === 'recommendations' && (
        <section className="bg-[#111827] border border-slate-800/80 rounded-xl p-5 sm:p-6 space-y-6">
          {!deterministicAnalysis ? (
            <div className="p-8 text-center text-sm text-slate-400">
              Run a scan to generate prioritized remediation recommendations and scope notes.
            </div>
          ) : (
            <>
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-slate-100">
                  Practical Remediation & Configuration Guidance
                </h3>
                <div className="space-y-2.5">
                  {deterministicAnalysis.recommendations.map((rec, idx) => (
                    <div
                      key={rec}
                      className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 flex items-start gap-3 text-xs text-slate-200"
                    >
                      <span className="font-mono text-emerald-400 font-semibold shrink-0">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="leading-relaxed">{rec}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5 pt-2 border-t border-slate-800/80">
                <h4 className="text-xs font-semibold text-slate-400">
                  Measurement Scope & Diagnostic Limitations
                </h4>
                {deterministicAnalysis.limitations.map((lim) => (
                  <div
                    key={lim}
                    className="p-3.5 rounded-lg bg-[#090E1A] border border-slate-800/80 text-xs text-slate-400 flex items-start gap-2.5"
                  >
                    <Info className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{lim}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {/* TAB 6: Reports */}
      {activeTab === 'reports' && (
        <section className="bg-[#111827] border border-slate-800/80 rounded-xl p-5 sm:p-6 space-y-6">
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-slate-100">
              Individual {spec.title} Report Generator
            </h3>
            <p className="text-xs text-slate-400">
              Export formatted PDF, structured CSV, or machine-readable JSON reports for your latest{' '}
              {spec.title} telemetry and archive them in your Reports library.
            </p>
          </div>

          {!activeExecution ? (
            <div className="p-6 rounded-xl bg-[#090E1A] border border-slate-800/80 text-xs text-slate-400">
              Execute a {spec.title} scan first to enable report exports for this tool.
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="text-slate-400">Active Target:</span>{' '}
                  <span className="font-mono text-slate-100">{activeExecution.target}</span>
                </div>
                <div className="font-mono text-slate-500">Ref: {activeScanRefId}</div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => void handleGenerateReport('pdf')}
                  disabled={reportBusyFormat !== null}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white transition-colors"
                >
                  {reportBusyFormat === 'pdf' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FileText className="w-3.5 h-3.5" />
                  )}
                  <span>Generate & Download PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleGenerateReport('csv')}
                  disabled={reportBusyFormat !== null}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-slate-200 border border-slate-700 transition-colors"
                >
                  {reportBusyFormat === 'csv' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                  )}
                  <span>Export CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleGenerateReport('json')}
                  disabled={reportBusyFormat !== null}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-slate-200 border border-slate-700 transition-colors"
                >
                  {reportBusyFormat === 'json' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FileCode className="w-3.5 h-3.5 text-blue-400" />
                  )}
                  <span>Export JSON</span>
                </button>
              </div>

              {reportNotice && (
                <div className="p-3 rounded-lg bg-emerald-950/25 border border-emerald-900/50 text-xs text-emerald-300">
                  {reportNotice}
                </div>
              )}
              {reportError && (
                <div className="p-3 rounded-lg bg-red-950/30 border border-red-900/50 text-xs text-red-300">
                  {reportError}
                </div>
              )}
            </div>
          )}

          {toolReports.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-slate-300">
                Saved {spec.title} Reports ({toolReports.length})
              </h4>
              <div className="divide-y divide-slate-800/70 rounded-xl border border-slate-800/80 bg-[#090E1A]">
                {toolReports.slice(0, 10).map((rep) => {
                  const ts = timestampToMillis(rep.createdAt);
                  return (
                    <div
                      key={rep.id}
                      className="px-4 py-3 flex items-center justify-between gap-4 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-mono text-slate-200 truncate">
                          {rep.target} · {rep.format.toUpperCase()}
                        </div>
                        <div className="text-slate-400 truncate">
                          {rep.overallAssessment} · {rep.findingsCount} finding(s) ·{' '}
                          {ts ? new Date(ts).toLocaleString() : 'Just now'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void deleteReportRecord(rep.id)}
                        aria-label={`Delete report ${rep.id}`}
                        className="p-1.5 text-slate-500 hover:text-red-400 rounded-md transition-colors shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* TAB 7: Scan History */}
      {activeTab === 'history' && (
        <section className="bg-[#111827] border border-slate-800/80 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800/80 flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-300">
              {spec.title} Execution History ({recentToolScans.length})
            </h3>
          </div>
          {recentToolScans.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-400">
              No {spec.title} runs recorded yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-800/60">
              {recentToolScans.slice(0, 20).map((scan) => {
                const ts = timestampToMillis(scan.createdAt);
                return (
                  <button
                    key={scan.id}
                    type="button"
                    onClick={() => onInspectScan(scan)}
                    className="w-full text-left px-5 py-3.5 hover:bg-slate-800/40 flex items-center justify-between gap-4 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-xs text-slate-200 truncate">{scan.target}</div>
                      <div className="text-xs text-slate-400 truncate mt-0.5">{scan.summary}</div>
                    </div>
                    <div className="text-right shrink-0 space-y-0.5">
                      <div
                        className={`text-xs font-medium ${
                          scan.status === 'success' ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {scan.status === 'success' ? 'Success' : 'Failed'}
                      </div>
                      <div className="font-mono text-xs text-slate-500 tabular-nums">
                        {ts ? new Date(ts).toLocaleString() : '—'}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
