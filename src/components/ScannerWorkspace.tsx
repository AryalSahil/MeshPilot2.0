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
  MpBadge,
  MpButton,
  MpCard,
  MpSkeleton,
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
    const severityTone =
      f.severity === 'critical'
        ? 'border-black bg-[#F7F7F7]'
        : f.severity === 'high'
        ? 'border-[#555555] bg-[#F7F7F7]'
        : f.severity === 'medium'
        ? 'border-[#BDBDBD] bg-white'
        : 'border-[#E5E5E5] bg-white';

    return (
      <div key={f.id} className={`p-4 rounded-xl border ${severityTone} space-y-2 text-xs`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-black text-sm">{f.title}</span>
          <MpBadge
            tone={
              f.severity === 'critical' || f.severity === 'high'
                ? 'black'
                : f.severity === 'medium'
                ? 'dark'
                : 'outline'
            }
            className="font-mono uppercase"
          >
            {f.severity} ·{' '}
            {f.category === 'confirmed'
              ? 'Confirmed'
              : f.category === 'concern'
              ? 'Potential Concern'
              : 'Informational'}
          </MpBadge>
        </div>
        <p className="text-[#444444] leading-relaxed">{f.explanation}</p>
        <div className="text-[#666666]">
          <span className="font-medium text-[#111111]">Impact:</span> {f.impact}
        </div>
        <div className="font-mono text-[11px] text-[#444444] break-all bg-white p-2.5 rounded-lg border border-[#E5E5E5]">
          Evidence: {f.evidence}
        </div>
      </div>
    );
  };

  const subStatus = entitlement?.subscription.status;
  const subInactive =
    Boolean(entitlement) &&
    subStatus !== 'free' &&
    subStatus !== 'active';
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
        <MpCard className="p-4 border-black bg-[#F7F7F7] flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-start gap-2.5 text-[#111111]">
            <Lock className="w-4 h-4 text-black shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-black">Plan Upgrade or Renewal Required</div>
              <div className="text-[#666666] mt-0.5">{scanBlockedReason}</div>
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
              <h2 className="text-lg font-semibold text-black tracking-tight">{spec.title}</h2>
              <span className="font-mono text-xs text-[#666666] bg-[#F7F7F7] border border-[#E5E5E5] px-2 py-0.5 rounded">
                POST {spec.endpoint}
              </span>
              {entitlement && toolAllowedByPlan && (
                <span className="font-mono text-[11px] text-[#666666] tabular-nums">
                  ({toolUsedThisMonth}/{toolLimitThisMonth} this month)
                </span>
              )}
            </div>
            <p className="text-sm text-[#666666]">{spec.description}</p>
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
          className="flex flex-wrap items-center gap-1 p-1 bg-[#F7F7F7] border border-[#E5E5E5] rounded-xl overflow-x-auto"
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
                    ? 'bg-black text-white'
                    : 'text-[#666666] hover:text-black hover:bg-white'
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
            <h3 className="text-base font-semibold text-black">
              {spec.title} Diagnostic Overview
            </h3>
            <p className="text-sm text-[#666666] leading-relaxed">{spec.description}</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] space-y-2.5">
              <div className="text-xs font-semibold text-black">Capabilities & Scope</div>
              <ul className="space-y-2 text-xs text-[#444444]">
                {TOOL_CAPABILITY_NOTES[toolId].map((note) => (
                  <li key={note} className="flex items-start gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-black shrink-0 mt-0.5" />
                    <span>{note}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] space-y-2.5">
              <div className="text-xs font-semibold text-black">Workspace Telemetry Status</div>
              <div className="space-y-1.5 text-xs text-[#666666]">
                <div>
                  Saved {spec.title} scans:{' '}
                  <span className="font-mono text-black font-semibold tabular-nums">
                    {recentToolScans.length}
                  </span>
                </div>
                <div>
                  Generated reports:{' '}
                  <span className="font-mono text-black font-semibold tabular-nums">
                    {toolReports.length}
                  </span>
                </div>
                {activeExecution && (
                  <div>
                    Latest active target:{' '}
                    <span className="font-mono text-black font-medium">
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
                  <span className="text-[#666666]">Authorized assets:</span>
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
                        className="px-2.5 py-1 rounded-md bg-[#F7F7F7] hover:bg-[#EAEAEA] border border-[#E5E5E5] text-[#111111] font-mono transition-colors cursor-pointer"
                      >
                        {asset.target}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Collapsible Advanced Scan Options */}
              {toolId !== 'loadtime' && (
                <div className="rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowAdvanced((prev) => !prev)}
                    className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-medium text-[#111111] hover:bg-[#EFEFEF] transition-colors cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      <SlidersHorizontal className="w-3.5 h-3.5 text-black" />
                      <span>Advanced Scan Options</span>
                    </span>
                    {showAdvanced ? (
                      <ChevronUp className="w-4 h-4 text-[#666666]" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#666666]" />
                    )}
                  </button>

                  {showAdvanced && (
                    <div className="px-4 py-3.5 border-t border-[#E5E5E5] bg-white grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                      {toolId === 'dns' && (
                        <>
                          <div className="space-y-1">
                            <label htmlFor="dkim-selector" className="block text-[#666666]">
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
                          <label className="flex items-center gap-2.5 text-[#111111] cursor-pointer pt-4">
                            <input
                              type="checkbox"
                              checked={checkPtr}
                              onChange={(e) => setCheckPtr(e.target.checked)}
                              className="h-4 w-4 rounded border-[#CCCCCC] accent-black"
                            />
                            <span>Perform PTR reverse DNS lookup</span>
                          </label>
                          <label className="flex items-center gap-2.5 text-[#111111] cursor-pointer pt-4">
                            <input
                              type="checkbox"
                              checked={checkPropagation}
                              onChange={(e) => setCheckPropagation(e.target.checked)}
                              className="h-4 w-4 rounded border-[#CCCCCC] accent-black"
                            />
                            <span>Check Cloudflare/Google/Quad9 propagation</span>
                          </label>
                        </>
                      )}

                      {toolId === 'status' && (
                        <>
                          <label className="flex items-center gap-2.5 text-[#111111] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checkBothProtocols}
                              onChange={(e) => setCheckBothProtocols(e.target.checked)}
                              className="h-4 w-4 rounded border-[#CCCCCC] accent-black"
                            />
                            <span>Compare HTTP vs HTTPS protocol reachability</span>
                          </label>
                          <label className="flex items-center gap-2.5 text-[#111111] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={inspectHeaders}
                              onChange={(e) => setInspectHeaders(e.target.checked)}
                              className="h-4 w-4 rounded border-[#CCCCCC] accent-black"
                            />
                            <span>Capture HTTP security & server headers</span>
                          </label>
                        </>
                      )}

                      {toolId === 'redirect' && (
                        <>
                          <label className="flex items-center gap-2.5 text-[#111111] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={compareVariants}
                              onChange={(e) => setCompareVariants(e.target.checked)}
                              className="h-4 w-4 rounded border-[#CCCCCC] accent-black"
                            />
                            <span>Compare HTTP/HTTPS & WWW canonical variants</span>
                          </label>
                          <div className="space-y-1">
                            <label htmlFor="max-hops" className="block text-[#666666]">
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
                          <label htmlFor="crawl-depth" className="block text-[#666666]">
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
                          <label htmlFor="custom-ports" className="block text-[#666666]">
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
                        <label className="flex items-center gap-2.5 text-[#111111] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={inspectChain}
                            onChange={(e) => setInspectChain(e.target.checked)}
                            className="h-4 w-4 rounded border-[#CCCCCC] accent-black"
                          />
                          <span>Inspect SAN hostname match, cipher & intermediate chain</span>
                        </label>
                      )}

                      {toolId === 'ping' && (
                        <div className="space-y-1">
                          <label htmlFor="ping-attempts" className="block text-[#666666]">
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
                <label className="flex items-start gap-3 p-3.5 rounded-lg bg-[#F7F7F7] border border-[#E5E5E5] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={authorizationConfirmed}
                    onChange={(e) => setAuthorizationConfirmed(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-[#CCCCCC] accent-black"
                  />
                  <span className="text-xs text-[#444444] leading-relaxed">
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
                className="p-4 rounded-xl bg-[#F7F7F7] border border-black flex items-start gap-3 text-xs text-[#111111]"
              >
                <AlertTriangle className="w-4 h-4 text-black shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-semibold text-black">Scan Execution Blocked or Failed</div>
                  <div className="text-[#444444]">{errorMsg}</div>
                </div>
              </div>
            )}
          </MpCard>

          {isScanning && (
            <MpCard className="p-6 space-y-4">
              <div className="flex items-center gap-3 text-sm text-[#444444]">
                <Loader2 className="w-4 h-4 text-black animate-spin" />
                <span>
                  Executing live {spec.title} probe against{' '}
                  <span className="font-mono text-black font-semibold">{target.trim()}</span> via
                  Geekflare...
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
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-[#E5E5E5]">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs font-semibold text-black">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Live Result Saved to History</span>
                  </div>
                  <div className="text-sm text-[#111111]">{result.summary}</div>
                  <div className="text-xs text-[#666666] tabular-nums flex flex-wrap items-center gap-2">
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
                <div className="p-3 rounded-lg bg-[#F7F7F7] border border-[#111111] text-xs text-black font-medium">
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
            <div className="p-8 text-center text-sm text-[#666666]">
              No completed {spec.title} telemetry available yet. Run a scan from the Scan tab.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E5E5E5]">
                <div>
                  <div className="text-xs text-[#666666]">
                    Active Telemetry Snapshot ·{' '}
                    <span className="font-mono text-black">{activeExecution.target}</span>
                  </div>
                  <div className="text-sm font-semibold text-black mt-0.5">
                    {activeExecution.summary}
                  </div>
                </div>
                <span className="font-mono text-xs text-[#666666] tabular-nums">
                  {new Date(activeExecution.timestamp).toLocaleString()}
                </span>
              </div>

              <ScanResultRenderer
                normalized={activeExecution.normalized}
                raw={activeExecution.raw}
                historyScans={recentToolScans}
              />

              {inlineComparison && (
                <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-black">
                    <GitCompare className="w-4 h-4" />
                    <span>Comparison vs Previous Scan on {inlineComparison.target}</span>
                  </div>
                  <p className="text-xs text-[#666666]">{inlineComparison.summaryNote}</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                    {inlineComparison.fieldChanges.map((fc) => (
                      <div
                        key={fc.field}
                        className="p-3 rounded-lg bg-white border border-[#E5E5E5] space-y-1"
                      >
                        <div className="text-[#666666]">{fc.field}</div>
                        <div className="font-mono text-[11px] text-[#888888]">
                          Prev: {fc.previous}
                        </div>
                        <div className="font-mono text-xs font-semibold text-black">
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
            <div className="p-8 text-center text-sm text-[#666666]">
              Run a scan first to inspect automated findings, evidence, and security posture commentary.
            </div>
          ) : (
            <>
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-[#E5E5E5]">
                <div className="space-y-1">
                  <div className="text-xs text-[#666666]">Overall Diagnostic Assessment</div>
                  <div className="text-lg font-semibold text-black">
                    {deterministicAnalysis.overallAssessment}
                  </div>
                  <p className="text-xs text-[#444444] leading-relaxed max-w-3xl">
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
                <div className="p-3.5 rounded-lg bg-[#F7F7F7] border border-[#E5E5E5] text-xs text-[#111111] flex items-start gap-2.5">
                  <Zap className="w-4 h-4 text-black shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold text-black">Fast Triage: </span>
                    {triageNote}
                  </div>
                </div>
              )}

              {aiError && (
                <div className="p-3.5 rounded-lg bg-[#F7F7F7] border border-black text-xs text-[#111111] font-medium">
                  {aiError}
                </div>
              )}

              {aiAnalysis && (
                <div className="p-4 rounded-xl bg-[#F7F7F7] border border-black space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-black">
                    <ShieldCheck className="w-4 h-4" />
                    <span>Security Posture & Remediation Review</span>
                  </div>
                  <div className="text-xs text-[#444444] whitespace-pre-wrap leading-relaxed">
                    {aiAnalysis}
                  </div>
                </div>
              )}

              {deterministicAnalysis.findings.length === 0 ? (
                <div className="p-5 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] text-xs text-[#111111] flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-black" />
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
            <div className="p-8 text-center text-sm text-[#666666]">
              Run a scan to generate prioritized remediation recommendations and scope notes.
            </div>
          ) : (
            <>
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-black">
                  Practical Remediation & Configuration Guidance
                </h3>
                <div className="space-y-2.5">
                  {deterministicAnalysis.recommendations.map((rec, idx) => (
                    <div
                      key={rec}
                      className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] flex items-start gap-3 text-xs text-[#111111]"
                    >
                      <span className="font-mono text-black font-semibold shrink-0">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="leading-relaxed">{rec}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5 pt-3 border-t border-[#E5E5E5]">
                <h4 className="text-xs font-semibold text-[#666666]">
                  Measurement Scope & Diagnostic Limitations
                </h4>
                {deterministicAnalysis.limitations.map((lim) => (
                  <div
                    key={lim}
                    className="p-3.5 rounded-lg bg-[#F7F7F7] border border-[#E5E5E5] text-xs text-[#666666] flex items-start gap-2.5"
                  >
                    <Info className="w-4 h-4 text-black shrink-0 mt-0.5" />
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
            <h3 className="text-base font-semibold text-black">
              Individual {spec.title} Report Generator
            </h3>
            <p className="text-xs text-[#666666]">
              Export formatted PDF, structured CSV, or machine-readable JSON reports for your latest{' '}
              {spec.title} telemetry and archive them in your Reports library.
            </p>
          </div>

          {!activeExecution ? (
            <div className="p-6 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] text-xs text-[#666666]">
              Execute a {spec.title} scan first to enable report exports for this tool.
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="text-[#666666]">Active Target:</span>{' '}
                  <span className="font-mono text-black font-semibold">
                    {activeExecution.target}
                  </span>
                </div>
                <div className="font-mono text-[#888888]">Ref: {activeScanRefId}</div>
              </div>

              {!reportsAllowed ? (
                <div className="p-4 rounded-lg bg-white border border-black flex flex-wrap items-center justify-between gap-3 text-xs text-[#111111]">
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
                <div className="p-3 rounded-lg bg-white border border-[#111111] text-xs text-black font-medium">
                  {reportNotice}
                </div>
              )}
              {reportError && (
                <div className="p-3 rounded-lg bg-white border border-black text-xs text-black font-medium">
                  {reportError}
                </div>
              )}
            </div>
          )}

          {toolReports.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-black">
                Saved {spec.title} Reports ({toolReports.length})
              </h4>
              <div className="divide-y divide-[#E5E5E5] rounded-xl border border-[#E5E5E5] bg-[#F7F7F7]">
                {toolReports.slice(0, 10).map((rep) => {
                  const ts = timestampToMillis(rep.createdAt);
                  return (
                    <div
                      key={rep.id}
                      className="px-4 py-3 flex items-center justify-between gap-4 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-mono text-black font-medium truncate">
                          {rep.target} · {rep.format.toUpperCase()}
                        </div>
                        <div className="text-[#666666] truncate">
                          {rep.overallAssessment} · {rep.findingsCount} finding(s) ·{' '}
                          {ts ? new Date(ts).toLocaleString() : 'Just now'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void deleteReportRecord(rep.id)}
                        aria-label={`Delete report ${rep.id}`}
                        className="p-1.5 text-[#888888] hover:text-black rounded-md transition-colors shrink-0 cursor-pointer"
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
          <div className="px-5 py-3.5 border-b border-[#E5E5E5] flex items-center justify-between">
            <h3 className="text-xs font-semibold text-black">
              {spec.title} Execution History ({recentToolScans.length})
            </h3>
          </div>
          {recentToolScans.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#666666]">
              No {spec.title} runs recorded yet.
            </div>
          ) : (
            <div className="divide-y divide-[#E5E5E5]">
              {recentToolScans.slice(0, 20).map((scan) => {
                const ts = timestampToMillis(scan.createdAt);
                return (
                  <button
                    key={scan.id}
                    type="button"
                    onClick={() => onInspectScan(scan)}
                    className="w-full text-left px-5 py-3.5 hover:bg-[#F7F7F7] flex items-center justify-between gap-4 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-xs text-black font-medium truncate">
                        {scan.target}
                      </div>
                      <div className="text-xs text-[#666666] truncate mt-0.5">{scan.summary}</div>
                    </div>
                    <div className="text-right shrink-0 space-y-0.5">
                      <div
                        className={`text-xs font-semibold ${
                          scan.status === 'success' ? 'text-black' : 'text-[#666666]'
                        }`}
                      >
                        {scan.status === 'success' ? 'Success' : 'Failed'}
                      </div>
                      <div className="font-mono text-xs text-[#888888] tabular-nums">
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
