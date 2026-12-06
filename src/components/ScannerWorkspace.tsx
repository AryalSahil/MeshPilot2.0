import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  History,
  Info,
  Loader2,
  Lock,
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
import { useGsapScanningPulse } from '../lib/gsapAnimations.ts';
import { analyzeScanResult } from '../shared/analysisEngine.ts';
import { areSameComparisonTarget, compareScanRecords } from '../shared/comparisonEngine.ts';
import type {
  AnalysisFinding,
  AuthorizedTarget,
  EntitlementSnapshot,
  ReportFormat,
  ReportRecord,
  ScanAdvancedOptions,
  ScanExecutionResponse,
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
  MpSkeleton,
  SemanticBadge,
  type SemanticTone,
} from './ui/MonochromePrimitives.tsx';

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
  entitlement?: EntitlementSnapshot | null;
  onRefreshEntitlement?: () => Promise<void>;
  onNavigateSubscription?: () => void;
  onInspectScan: (scan: ScanRecord) => void;
}

export function ScannerWorkspace({
  toolId,
  userId,
  authorizedTargets,
  recentToolScans,
  toolReports,
  entitlement = null,
  onRefreshEntitlement,
  onNavigateSubscription,
  onInspectScan,
}: ScannerWorkspaceProps) {
  const spec = TOOL_SPECS[toolId];
  const scanRingRef = useRef<HTMLSpanElement>(null);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('scan');
  const [target, setTarget] = useState('');
  const [authorizationConfirmed, setAuthorizationConfirmed] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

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

  useGsapScanningPulse(isScanning, scanRingRef);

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
      void onRefreshEntitlement?.();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Diagnostic scan failed.';
      setErrorMsg(msg);
      try {
        await saveFailedScan(userId, toolId, trimmed, Date.now() - startedAt, msg);
      } catch {
        // Ignore secondary logging error
      }
      void onRefreshEntitlement?.();
    } finally {
      setIsScanning(false);
    }
  };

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
      void onRefreshEntitlement?.();
    } catch (err) {
      setReportError(err instanceof Error ? err.message : 'Report generation failed.');
    } finally {
      setReportBusyFormat(null);
    }
  };

  const renderFindingCard = (f: AnalysisFinding) => {
    const tone: SemanticTone =
      f.severity === 'critical' || f.severity === 'high'
        ? 'critical'
        : f.severity === 'medium'
        ? 'warning'
        : 'info';

    const severityTone =
      f.severity === 'critical' || f.severity === 'high'
        ? 'border-rose-500/30 bg-rose-500/6 dark:bg-rose-500/10'
        : f.severity === 'medium'
        ? 'border-amber-500/30 bg-amber-500/6 dark:bg-amber-500/10'
        : 'border-[#E4E8F0] dark:border-[#293650] bg-[#F7F8FC] dark:bg-[#10182B]';

    return (
      <div key={f.id} className={`p-4 rounded-xl border ${severityTone} space-y-2 text-xs`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-[#172033] dark:text-[#F8FAFC] text-sm">
            {f.title}
          </span>
          <SemanticBadge
            tone={tone}
            label={`${f.severity.toUpperCase()} · ${
              f.category === 'confirmed'
                ? 'Confirmed'
                : f.category === 'concern'
                ? 'Potential Concern'
                : 'Informational'
            }`}
            className="font-mono"
          />
        </div>
        <p className="text-[#596579] dark:text-[#A7B1C5] leading-relaxed">{f.explanation}</p>
        <div className="text-[#596579] dark:text-[#A7B1C5]">
          <span className="font-medium text-[#172033] dark:text-[#F8FAFC]">Impact:</span> {f.impact}
        </div>
        <div className="font-mono text-[11px] text-[#596579] dark:text-[#A7B1C5] break-all bg-white dark:bg-[#151F35] p-2.5 rounded-lg border border-[#E4E8F0] dark:border-[#293650]">
          Evidence: {f.evidence}
        </div>
      </div>
    );
  };

  const subStatus = entitlement?.subscription.status;
  const subInactive =
    Boolean(entitlement) && subStatus !== 'free' && subStatus !== 'active';
  const toolAllowedByPlan = entitlement ? entitlement.toolsAllowed.includes(toolId) : true;
  const toolUsedThisMonth = entitlement?.usage.perToolScans[toolId] ?? 0;
  const toolLimitThisMonth = entitlement?.features.perToolScanLimits[toolId] ?? 0;
  const monthlyUsed = entitlement?.usage.totalScans ?? 0;
  const monthlyLimit = entitlement?.features.monthlyScanLimit ?? 0;
  const quotaExhausted = Boolean(
    entitlement &&
      ((monthlyLimit > 0 && monthlyUsed >= monthlyLimit) ||
        (toolAllowedByPlan && toolLimitThisMonth > 0 && toolUsedThisMonth >= toolLimitThisMonth))
  );
  const scanBlockedReason = subInactive
    ? `Subscription status is "${subStatus}". Renew or revert to Free to execute scans.`
    : !toolAllowedByPlan
    ? `${spec.title} requires an active Starter or higher subscription on your current plan.`
    : quotaExhausted
    ? `Monthly scan quota reached (${monthlyUsed}/${monthlyLimit} total, ${toolUsedThisMonth}/${toolLimitThisMonth} for ${spec.title}).`
    : null;

  const aiAllowed = entitlement ? entitlement.features.advancedAnalysisEnabled : true;
  const reportsAllowed = entitlement ? entitlement.features.reportsCenterEnabled : true;
  const allowedFormats = entitlement?.features.allowedReportFormats ?? ['pdf', 'csv', 'json'];

  return (
    <div className="space-y-6">
      {scanBlockedReason && (
        <MpCard className="p-4 border-amber-500/35 bg-amber-500/8 dark:bg-amber-500/12 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-start gap-2.5 text-[#172033] dark:text-[#F8FAFC]">
            <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">Plan Upgrade or Renewal Required</div>
              <div className="text-[#596579] dark:text-[#A7B1C5] mt-0.5">{scanBlockedReason}</div>
            </div>
          </div>
          {onNavigateSubscription && (
            <MpButton type="button" variant="primary" size="xs" onClick={onNavigateSubscription}>
              Upgrade / Manage Plan
            </MpButton>
          )}
        </MpCard>
      )}

      {/* Scanner Header + 7-Tab Navigation Bar */}
      <MpCard className="p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-lg font-semibold text-[#172033] dark:text-[#F8FAFC] tracking-tight">
                {spec.title}
              </h2>
              <span className="font-mono text-xs text-[#0284C7] dark:text-[#38BDF8] bg-[#0284C7]/10 dark:bg-[#38BDF8]/10 border border-[#0284C7]/25 dark:border-[#38BDF8]/25 px-2 py-0.5 rounded">
                POST {spec.endpoint}
              </span>
              {entitlement && toolAllowedByPlan && (
                <span className="font-mono text-[11px] text-[#596579] dark:text-[#A7B1C5] tabular-nums">
                  ({toolUsedThisMonth}/{toolLimitThisMonth} this month)
                </span>
              )}
            </div>
            <p className="text-sm text-[#596579] dark:text-[#A7B1C5]">{spec.description}</p>
          </div>
          {activeExecution && reportsAllowed && (
            <MpButton
              type="button"
              variant="outline"
              size="xs"
              onClick={() => setActiveTab('reports')}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Generate Report</span>
            </MpButton>
          )}
        </div>

        <nav
          aria-label={`${spec.title} workspace tabs`}
          className="flex items-center gap-1 p-1 bg-[#F0F2FA] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] rounded-xl overflow-x-auto"
        >
          {WORKSPACE_TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-white dark:bg-[#1B2740] text-[#172033] dark:text-[#F8FAFC] shadow-xs border border-[#E4E8F0] dark:border-[#293650]'
                    : 'text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] border border-transparent'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>
      </MpCard>

      {/* TAB 1: Overview */}
      {activeTab === 'overview' && (
        <MpCard className="p-6 space-y-6">
          <div className="space-y-2">
            <h3 className="text-base font-semibold text-[#172033] dark:text-[#F8FAFC]">
              {spec.title} Diagnostic Overview
            </h3>
            <p className="text-sm text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
              {spec.description}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-2.5">
              <div className="text-xs font-semibold text-[#172033] dark:text-[#F8FAFC]">
                Capabilities & Scope
              </div>
              <ul className="space-y-2 text-xs text-[#596579] dark:text-[#A7B1C5]">
                {TOOL_CAPABILITY_NOTES[toolId].map((note) => (
                  <li key={note} className="flex items-start gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#7C3AED] dark:text-[#8B5CF6] shrink-0 mt-0.5" />
                    <span>{note}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-2.5">
              <div className="text-xs font-semibold text-[#172033] dark:text-[#F8FAFC]">
                Workspace Telemetry Status
              </div>
              <div className="space-y-1.5 text-xs text-[#596579] dark:text-[#A7B1C5]">
                <div>
                  Saved {spec.title} scans:{' '}
                  <span className="font-mono text-[#172033] dark:text-[#F8FAFC] font-semibold tabular-nums">
                    {recentToolScans.length}
                  </span>
                </div>
                <div>
                  Generated reports:{' '}
                  <span className="font-mono text-[#172033] dark:text-[#F8FAFC] font-semibold tabular-nums">
                    {toolReports.length}
                  </span>
                </div>
                {activeExecution && (
                  <div>
                    Latest active target:{' '}
                    <span className="font-mono text-[#0284C7] dark:text-[#38BDF8] font-medium">
                      {activeExecution.target}
                    </span>
                  </div>
                )}
              </div>
              <div className="pt-2">
                <MpButton
                  type="button"
                  variant="primary"
                  size="xs"
                  onClick={() => setActiveTab('scan')}
                >
                  <span>Go to Scan Runner</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </MpButton>
              </div>
            </div>
          </div>
        </MpCard>
      )}

      {/* TAB 2: Scan */}
      {activeTab === 'scan' && (
        <div className="space-y-6">
          <MpCard className="p-5 sm:p-6 space-y-5">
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
                    className={`${MP_INPUT_CLASS} font-mono`}
                  />
                </div>
                <MpButton
                  type="submit"
                  variant="primary"
                  size="md"
                  loading={isScanning}
                  disabled={Boolean(scanBlockedReason)}
                >
                  {isScanning ? (
                    <span>Scanning...</span>
                  ) : scanBlockedReason ? (
                    <>
                      <Lock className="w-4 h-4" />
                      <span>Locked</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4" />
                      <span>Scan Now</span>
                    </>
                  )}
                </MpButton>
              </div>

              {authorizedTargets.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-[#596579] dark:text-[#A7B1C5]">Authorized assets:</span>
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
                        className="px-2.5 py-1 rounded-md bg-[#F0F2FA] dark:bg-[#1B2740] hover:bg-[#E4E8F0] dark:hover:bg-[#233252] border border-[#E4E8F0] dark:border-[#293650] text-[#172033] dark:text-[#F8FAFC] font-mono transition-colors cursor-pointer"
                      >
                        {asset.target}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Collapsible Advanced Scan Options */}
              {toolId !== 'loadtime' && (
                <div className="rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowAdvanced((prev) => !prev)}
                    className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-medium text-[#172033] dark:text-[#F8FAFC] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740]/60 transition-colors cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      <SlidersHorizontal className="w-3.5 h-3.5 text-[#7C3AED] dark:text-[#8B5CF6]" />
                      <span>Advanced Scan Options</span>
                    </span>
                    {showAdvanced ? (
                      <ChevronUp className="w-4 h-4 text-[#596579] dark:text-[#A7B1C5]" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#596579] dark:text-[#A7B1C5]" />
                    )}
                  </button>

                  {showAdvanced && (
                    <div className="px-4 py-3.5 border-t border-[#E4E8F0] dark:border-[#293650] bg-white dark:bg-[#151F35] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                      {toolId === 'dns' && (
                        <>
                          <div className="space-y-1">
                            <label
                              htmlFor="dkim-selector"
                              className="block text-[#596579] dark:text-[#A7B1C5]"
                            >
                              DKIM Selector (optional)
                            </label>
                            <input
                              id="dkim-selector"
                              type="text"
                              value={dkimSelector}
                              onChange={(e) => setDkimSelector(e.target.value)}
                              placeholder="e.g. google, default, s1"
                              className={`${MP_INPUT_CLASS} py-1.5 font-mono text-xs`}
                            />
                          </div>
                          <label className="flex items-center gap-2.5 text-[#172033] dark:text-[#F8FAFC] cursor-pointer pt-4">
                            <input
                              type="checkbox"
                              checked={checkPtr}
                              onChange={(e) => setCheckPtr(e.target.checked)}
                              className="h-4 w-4 rounded border-[#CBD5E1] dark:border-[#293650] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                            />
                            <span>Perform PTR reverse DNS lookup</span>
                          </label>
                          <label className="flex items-center gap-2.5 text-[#172033] dark:text-[#F8FAFC] cursor-pointer pt-4">
                            <input
                              type="checkbox"
                              checked={checkPropagation}
                              onChange={(e) => setCheckPropagation(e.target.checked)}
                              className="h-4 w-4 rounded border-[#CBD5E1] dark:border-[#293650] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                            />
                            <span>Check Cloudflare/Google/Quad9 propagation</span>
                          </label>
                        </>
                      )}

                      {toolId === 'status' && (
                        <>
                          <label className="flex items-center gap-2.5 text-[#172033] dark:text-[#F8FAFC] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checkBothProtocols}
                              onChange={(e) => setCheckBothProtocols(e.target.checked)}
                              className="h-4 w-4 rounded border-[#CBD5E1] dark:border-[#293650] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                            />
                            <span>Compare HTTP vs HTTPS protocol reachability</span>
                          </label>
                          <label className="flex items-center gap-2.5 text-[#172033] dark:text-[#F8FAFC] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={inspectHeaders}
                              onChange={(e) => setInspectHeaders(e.target.checked)}
                              className="h-4 w-4 rounded border-[#CBD5E1] dark:border-[#293650] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                            />
                            <span>Capture HTTP security & server headers</span>
                          </label>
                        </>
                      )}

                      {toolId === 'redirect' && (
                        <>
                          <label className="flex items-center gap-2.5 text-[#172033] dark:text-[#F8FAFC] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={compareVariants}
                              onChange={(e) => setCompareVariants(e.target.checked)}
                              className="h-4 w-4 rounded border-[#CBD5E1] dark:border-[#293650] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                            />
                            <span>Compare HTTP/HTTPS & WWW canonical variants</span>
                          </label>
                          <div className="space-y-1">
                            <label
                              htmlFor="max-hops"
                              className="block text-[#596579] dark:text-[#A7B1C5]"
                            >
                              Warning threshold (max hops)
                            </label>
                            <select
                              id="max-hops"
                              value={maxHops}
                              onChange={(e) => setMaxHops(Number(e.target.value))}
                              className={`${MP_SELECT_CLASS} py-1.5 text-xs`}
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
                          <label
                            htmlFor="crawl-depth"
                            className="block text-[#596579] dark:text-[#A7B1C5]"
                          >
                            Requested Link Audit Scope
                          </label>
                          <select
                            id="crawl-depth"
                            value={crawlDepth}
                            onChange={(e) => setCrawlDepth(Number(e.target.value))}
                            className={`${MP_SELECT_CLASS} py-1.5 text-xs`}
                          >
                            <option value={1}>Target page links (Depth 1)</option>
                            <option value={2}>Extended audit hint (Depth 2)</option>
                          </select>
                        </div>
                      )}

                      {toolId === 'openport' && (
                        <div className="sm:col-span-2 space-y-1">
                          <label
                            htmlFor="custom-ports"
                            className="block text-[#596579] dark:text-[#A7B1C5]"
                          >
                            Additional Custom TCP Ports (comma-separated, max 15)
                          </label>
                          <input
                            id="custom-ports"
                            type="text"
                            value={customPorts}
                            onChange={(e) => setCustomPorts(e.target.value)}
                            placeholder="e.g. 22, 80, 443, 8080, 8443"
                            className={`${MP_INPUT_CLASS} py-1.5 font-mono text-xs`}
                          />
                        </div>
                      )}

                      {toolId === 'tls' && (
                        <label className="flex items-center gap-2.5 text-[#172033] dark:text-[#F8FAFC] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={inspectChain}
                            onChange={(e) => setInspectChain(e.target.checked)}
                            className="h-4 w-4 rounded border-[#CBD5E1] dark:border-[#293650] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                          />
                          <span>Inspect SAN hostname match, cipher & intermediate chain</span>
                        </label>
                      )}

                      {toolId === 'ping' && (
                        <div className="space-y-1">
                          <label
                            htmlFor="ping-attempts"
                            className="block text-[#596579] dark:text-[#A7B1C5]"
                          >
                            Probe Attempt Count Hint
                          </label>
                          <select
                            id="ping-attempts"
                            value={attempts}
                            onChange={(e) => setAttempts(Number(e.target.value))}
                            className={`${MP_SELECT_CLASS} py-1.5 text-xs`}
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
                <label className="flex items-start gap-3 p-3.5 rounded-lg bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={authorizationConfirmed}
                    onChange={(e) => setAuthorizationConfirmed(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-[#CBD5E1] dark:border-[#293650] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                  />
                  <span className="text-xs text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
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
                className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-start gap-3 text-xs text-rose-700 dark:text-rose-300"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-semibold">Scan Execution Blocked or Failed</div>
                  <div>{errorMsg}</div>
                </div>
              </div>
            )}
          </MpCard>

          {isScanning && (
            <MpCard className="p-6 space-y-4">
              <div className="flex items-center gap-3 text-sm text-[#596579] dark:text-[#A7B1C5]">
                <div className="relative w-7 h-7 flex items-center justify-center shrink-0">
                  <span
                    ref={scanRingRef}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-full border-2 border-[#7C3AED] dark:border-[#38BDF8]"
                  />
                  <Loader2 className="w-4 h-4 text-[#7C3AED] dark:text-[#38BDF8] animate-spin" />
                </div>
                <span>
                  Executing live {spec.title} probe against{' '}
                  <span className="font-mono text-[#172033] dark:text-[#F8FAFC] font-semibold">
                    {target.trim()}
                  </span>{' '}
                  via Geekflare...
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <MpSkeleton className="h-20" />
                <MpSkeleton className="h-20" />
                <MpSkeleton className="h-20" />
              </div>
            </MpCard>
          )}

          {!isScanning && result && result.normalized && (
            <MpCard className="p-5 sm:p-6 space-y-6">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-[#E4E8F0] dark:border-[#293650]">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Live Result Saved to History</span>
                  </div>
                  <div className="text-sm text-[#172033] dark:text-[#F8FAFC]">{result.summary}</div>
                  <div className="text-xs text-[#596579] dark:text-[#A7B1C5] tabular-nums flex flex-wrap items-center gap-2">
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
                  <MpButton
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => setActiveTab('analysis')}
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>View Analysis</span>
                  </MpButton>
                  <MpButton
                    type="button"
                    variant="primary"
                    size="xs"
                    loading={reportBusyFormat === 'pdf'}
                    disabled={reportBusyFormat !== null}
                    onClick={() => void handleGenerateReport('pdf')}
                  >
                    {reportBusyFormat !== 'pdf' && <Download className="w-3.5 h-3.5" />}
                    <span>PDF Report</span>
                  </MpButton>
                </div>
              </div>

              {reportNotice && (
                <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 font-medium">
                  {reportNotice}
                </div>
              )}

              <ScanResultRenderer
                normalized={result.normalized}
                raw={result.raw}
                historyScans={recentToolScans}
              />
            </MpCard>
          )}
        </div>
      )}

      {/* TAB 3: Detailed Results */}
      {activeTab === 'results' && (
        <MpCard className="p-5 sm:p-6 space-y-6">
          {!activeExecution ? (
            <MpEmptyState
              title={`No ${spec.title} results yet`}
              description={`No completed ${spec.title} telemetry available yet. Run a scan from the Scan tab.`}
              action={
                <MpButton type="button" variant="primary" size="xs" onClick={() => setActiveTab('scan')}>
                  Go to Scan Tab
                </MpButton>
              }
            />
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E4E8F0] dark:border-[#293650]">
                <div>
                  <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">
                    Active Telemetry Snapshot ·{' '}
                    <span className="font-mono text-[#0284C7] dark:text-[#38BDF8]">
                      {activeExecution.target}
                    </span>
                  </div>
                  <div className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC] mt-0.5">
                    {activeExecution.summary}
                  </div>
                </div>
                <span className="font-mono text-xs text-[#596579] dark:text-[#A7B1C5] tabular-nums">
                  {new Date(activeExecution.timestamp).toLocaleString()}
                </span>
              </div>

              <ScanResultRenderer
                normalized={activeExecution.normalized}
                raw={activeExecution.raw}
                historyScans={recentToolScans}
              />

              {inlineComparison && (
                <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#172033] dark:text-[#F8FAFC]">
                    <GitCompare className="w-4 h-4 text-[#7C3AED] dark:text-[#8B5CF6]" />
                    <span>Comparison vs Previous Scan on {inlineComparison.target}</span>
                  </div>
                  <p className="text-xs text-[#596579] dark:text-[#A7B1C5]">
                    {inlineComparison.summaryNote}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                    {inlineComparison.fieldChanges.map((fc) => (
                      <div
                        key={fc.field}
                        className="p-3 rounded-lg bg-white dark:bg-[#151F35] border border-[#E4E8F0] dark:border-[#293650] space-y-1"
                      >
                        <div className="text-[#596579] dark:text-[#A7B1C5]">{fc.field}</div>
                        <div className="font-mono text-[11px] text-[#8791A3] dark:text-[#75819A]">
                          Prev: {fc.previous}
                        </div>
                        <div className="font-mono text-xs font-semibold text-[#172033] dark:text-[#F8FAFC]">
                          Curr: {fc.current}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </MpCard>
      )}

      {/* TAB 4: Analysis */}
      {activeTab === 'analysis' && (
        <MpCard className="p-5 sm:p-6 space-y-6">
          {!activeExecution || !deterministicAnalysis ? (
            <MpEmptyState
              icon={<ShieldCheck className="w-5 h-5" />}
              title="No active scan to analyze"
              description="Run a scan first to inspect automated findings, evidence, and security posture commentary."
              action={
                <MpButton type="button" variant="primary" size="xs" onClick={() => setActiveTab('scan')}>
                  Run a Scan
                </MpButton>
              }
            />
          ) : (
            <>
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-[#E4E8F0] dark:border-[#293650]">
                <div className="space-y-1">
                  <div className="text-xs text-[#596579] dark:text-[#A7B1C5]">
                    Overall Diagnostic Assessment
                  </div>
                  <div className="text-lg font-semibold text-[#172033] dark:text-[#F8FAFC]">
                    {deterministicAnalysis.overallAssessment}
                  </div>
                  <p className="text-xs text-[#596579] dark:text-[#A7B1C5] leading-relaxed max-w-3xl">
                    {deterministicAnalysis.executiveSummary}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {aiAllowed ? (
                    <>
                      <MpButton
                        type="button"
                        variant="outline"
                        size="xs"
                        loading={aiLoading === 'triage'}
                        disabled={aiLoading !== null}
                        onClick={handleQuickTriage}
                      >
                        {aiLoading !== 'triage' && <Zap className="w-3.5 h-3.5" />}
                        <span>Quick Triage</span>
                      </MpButton>
                      <MpButton
                        type="button"
                        variant="primary"
                        size="xs"
                        loading={aiLoading === 'deep'}
                        disabled={aiLoading !== null}
                        onClick={handleDeepAnalysis}
                      >
                        {aiLoading !== 'deep' && <Bot className="w-3.5 h-3.5" />}
                        <span>Deep Posture Review</span>
                      </MpButton>
                    </>
                  ) : (
                    onNavigateSubscription && (
                      <MpButton
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={onNavigateSubscription}
                      >
                        <Lock className="w-3.5 h-3.5" />
                        <span>Unlock AI Security Analysis (Pro+)</span>
                      </MpButton>
                    )
                  )}
                </div>
              </div>

              {triageNote && (
                <div className="p-3.5 rounded-lg bg-[#0284C7]/8 dark:bg-[#38BDF8]/10 border border-[#0284C7]/25 dark:border-[#38BDF8]/25 text-xs text-[#172033] dark:text-[#F8FAFC] flex items-start gap-2.5">
                  <Zap className="w-4 h-4 text-[#0284C7] dark:text-[#38BDF8] shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold">Fast Triage: </span>
                    {triageNote}
                  </div>
                </div>
              )}

              {aiError && (
                <div className="p-3.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300 font-medium">
                  {aiError}
                </div>
              )}

              {aiAnalysis && (
                <div className="p-4 rounded-xl bg-[#7C3AED]/8 dark:bg-[#8B5CF6]/12 border border-[#7C3AED]/30 dark:border-[#8B5CF6]/35 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#7C3AED] dark:text-[#C4B5FD]">
                    <ShieldCheck className="w-4 h-4" />
                    <span>Security Posture & Remediation Review</span>
                  </div>
                  <div className="text-xs text-[#172033] dark:text-[#F8FAFC] whitespace-pre-wrap leading-relaxed">
                    {aiAnalysis}
                  </div>
                </div>
              )}

              {deterministicAnalysis.findings.length === 0 ? (
                <div className="p-5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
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
        </MpCard>
      )}

      {/* TAB 5: Recommendations */}
      {activeTab === 'recommendations' && (
        <MpCard className="p-5 sm:p-6 space-y-6">
          {!deterministicAnalysis ? (
            <MpEmptyState
              title="No recommendations generated yet"
              description="Run a scan to generate prioritized remediation recommendations and scope notes."
              action={
                <MpButton type="button" variant="primary" size="xs" onClick={() => setActiveTab('scan')}>
                  Go to Scan Runner
                </MpButton>
              }
            />
          ) : (
            <>
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
                  Practical Remediation & Configuration Guidance
                </h3>
                <div className="space-y-2.5">
                  {deterministicAnalysis.recommendations.map((rec, idx) => (
                    <div
                      key={rec}
                      className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] flex items-start gap-3 text-xs text-[#172033] dark:text-[#F8FAFC]"
                    >
                      <span className="font-mono text-[#7C3AED] dark:text-[#8B5CF6] font-semibold shrink-0">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="leading-relaxed">{rec}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5 pt-3 border-t border-[#E4E8F0] dark:border-[#293650]">
                <h4 className="text-xs font-semibold text-[#596579] dark:text-[#A7B1C5]">
                  Measurement Scope & Diagnostic Limitations
                </h4>
                {deterministicAnalysis.limitations.map((lim) => (
                  <div
                    key={lim}
                    className="p-3.5 rounded-lg bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] text-xs text-[#596579] dark:text-[#A7B1C5] flex items-start gap-2.5"
                  >
                    <Info className="w-4 h-4 text-[#0284C7] dark:text-[#38BDF8] shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{lim}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </MpCard>
      )}

      {/* TAB 6: Reports */}
      {activeTab === 'reports' && (
        <MpCard className="p-5 sm:p-6 space-y-6">
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-[#172033] dark:text-[#F8FAFC]">
              Individual {spec.title} Report Generator
            </h3>
            <p className="text-xs text-[#596579] dark:text-[#A7B1C5]">
              Export formatted PDF, structured CSV, or machine-readable JSON reports for your latest{' '}
              {spec.title} telemetry and archive them in your Reports library.
            </p>
          </div>

          {!activeExecution ? (
            <div className="p-6 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] text-xs text-[#596579] dark:text-[#A7B1C5]">
              Execute a {spec.title} scan first to enable report exports for this tool.
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="text-[#596579] dark:text-[#A7B1C5]">Active Target:</span>{' '}
                  <span className="font-mono text-[#172033] dark:text-[#F8FAFC] font-semibold">
                    {activeExecution.target}
                  </span>
                </div>
                <div className="font-mono text-[#8791A3] dark:text-[#75819A]">
                  Ref: {activeScanRefId}
                </div>
              </div>

              {!reportsAllowed ? (
                <div className="p-4 rounded-lg bg-white dark:bg-[#151F35] border border-amber-500/35 flex flex-wrap items-center justify-between gap-3 text-xs text-[#172033] dark:text-[#F8FAFC]">
                  <span>
                    Report generation and export are disabled on the Free tier. Upgrade to Starter or
                    higher to export PDF, CSV, and JSON reports.
                  </span>
                  {onNavigateSubscription && (
                    <MpButton
                      type="button"
                      variant="primary"
                      size="xs"
                      onClick={onNavigateSubscription}
                    >
                      Upgrade Plan
                    </MpButton>
                  )}
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  {allowedFormats.includes('pdf') && (
                    <MpButton
                      type="button"
                      variant="primary"
                      size="xs"
                      loading={reportBusyFormat === 'pdf'}
                      disabled={reportBusyFormat !== null}
                      onClick={() => void handleGenerateReport('pdf')}
                    >
                      {reportBusyFormat !== 'pdf' && <FileText className="w-3.5 h-3.5" />}
                      <span>Generate & Download PDF</span>
                    </MpButton>
                  )}
                  {allowedFormats.includes('csv') && (
                    <MpButton
                      type="button"
                      variant="outline"
                      size="xs"
                      loading={reportBusyFormat === 'csv'}
                      disabled={reportBusyFormat !== null}
                      onClick={() => void handleGenerateReport('csv')}
                    >
                      {reportBusyFormat !== 'csv' && <FileSpreadsheet className="w-3.5 h-3.5" />}
                      <span>Export CSV</span>
                    </MpButton>
                  )}
                  {allowedFormats.includes('json') && (
                    <MpButton
                      type="button"
                      variant="outline"
                      size="xs"
                      loading={reportBusyFormat === 'json'}
                      disabled={reportBusyFormat !== null}
                      onClick={() => void handleGenerateReport('json')}
                    >
                      {reportBusyFormat !== 'json' && <FileCode className="w-3.5 h-3.5" />}
                      <span>Export JSON</span>
                    </MpButton>
                  )}
                </div>
              )}

              {reportNotice && (
                <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 font-medium">
                  {reportNotice}
                </div>
              )}
              {reportError && (
                <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300 font-medium">
                  {reportError}
                </div>
              )}
            </div>
          )}

          {toolReports.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-[#172033] dark:text-[#F8FAFC]">
                Saved {spec.title} Reports ({toolReports.length})
              </h4>
              <div className="divide-y divide-[#E4E8F0] dark:divide-[#293650] rounded-xl border border-[#E4E8F0] dark:border-[#293650] bg-[#F7F8FC] dark:bg-[#10182B]">
                {toolReports.slice(0, 10).map((rep) => {
                  const ts = timestampToMillis(rep.createdAt);
                  return (
                    <div
                      key={rep.id}
                      className="px-4 py-3 flex items-center justify-between gap-4 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-mono text-[#172033] dark:text-[#F8FAFC] font-medium truncate">
                          {rep.target} · {rep.format.toUpperCase()}
                        </div>
                        <div className="text-[#596579] dark:text-[#A7B1C5] truncate">
                          {rep.overallAssessment} · {rep.findingsCount} finding(s) ·{' '}
                          {ts ? new Date(ts).toLocaleString() : 'Just now'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void deleteReportRecord(rep.id)}
                        aria-label={`Delete report ${rep.id}`}
                        className="p-1.5 text-[#8791A3] dark:text-[#75819A] hover:text-rose-600 dark:hover:text-rose-400 rounded-md transition-colors shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </MpCard>
      )}

      {/* TAB 7: Scan History */}
      {activeTab === 'history' && (
        <MpCard className="overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E4E8F0] dark:border-[#293650] flex items-center justify-between bg-[#F7F8FC]/60 dark:bg-[#10182B]/70">
            <h3 className="text-xs font-semibold text-[#172033] dark:text-[#F8FAFC]">
              {spec.title} Execution History ({recentToolScans.length})
            </h3>
          </div>
          {recentToolScans.length === 0 ? (
            <div className="p-6">
              <MpEmptyState
                icon={<History className="w-5 h-5" />}
                title={`No ${spec.title} runs yet`}
                description="Completed scans for this diagnostic tool will appear here for inspection and comparison."
              />
            </div>
          ) : (
            <div className="divide-y divide-[#E4E8F0] dark:divide-[#293650]">
              {recentToolScans.slice(0, 20).map((scan) => {
                const ts = timestampToMillis(scan.createdAt);
                return (
                  <button
                    key={scan.id}
                    type="button"
                    onClick={() => onInspectScan(scan)}
                    className="w-full text-left px-5 py-3.5 hover:bg-[#F7F8FC] dark:hover:bg-[#1B2740]/50 flex items-center justify-between gap-4 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-xs text-[#172033] dark:text-[#F8FAFC] font-medium truncate">
                        {scan.target}
                      </div>
                      <div className="text-xs text-[#596579] dark:text-[#A7B1C5] truncate mt-0.5">
                        {scan.summary}
                      </div>
                    </div>
                    <div className="text-right shrink-0 space-y-1">
                      <SemanticBadge
                        tone={scan.status === 'success' ? 'operational' : 'critical'}
                        label={scan.status === 'success' ? 'Success' : 'Failed'}
                      />
                      <div className="font-mono text-xs text-[#8791A3] dark:text-[#75819A] tabular-nums">
                        {ts ? new Date(ts).toLocaleString() : '—'}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </MpCard>
      )}
    </div>
  );
}
