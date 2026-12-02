import fs from 'node:fs';
import path from 'node:path';
import { analyzeScanResult } from '../../shared/analysisEngine.ts';
import type {
  AnalysisFinding,
  BrokenLinkNormalizedResult,
  DnsNormalizedResult,
  LoadTimeNormalizedResult,
  NormalizedScanResult,
  OpenPortNormalizedResult,
  PingNormalizedResult,
  RedirectNormalizedResult,
  ReportFormat,
  ScanAnalysisSummary,
  ScanToolId,
  SiteStatusNormalizedResult,
  TlsNormalizedResult,
} from '../../shared/types.ts';

export interface ReportBuildInput {
  scanId: string;
  tool: ScanToolId;
  toolTitle: string;
  target: string;
  summary: string;
  durationMs: number;
  scanTimestamp: string;
  normalized: NormalizedScanResult;
  aiAnalysis?: string;
}

export interface GeneratedReportArtifact {
  buffer: Buffer;
  mimeType: string;
  fileName: string;
  analysis: ScanAnalysisSummary;
}

const TOOL_TITLES: Record<ScanToolId, string> = {
  dns: 'DNS Records',
  status: 'Site Status',
  redirect: 'Redirect Check',
  brokenlink: 'Broken Link Check',
  openport: 'Open Port Scanner',
  tls: 'TLS Scan',
  ping: 'Ping',
  loadtime: 'Load Time',
};

function sanitizeFileSlug(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/[^a-z0-9.-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'target'
  );
}

export function buildReportFileName(tool: ScanToolId, target: string, format: ReportFormat): string {
  const datePart = new Date().toISOString().slice(0, 10);
  return `meshpilot-${tool}-${sanitizeFileSlug(target)}-${datePart}.${format}`;
}

function csvEscape(val: unknown): string {
  let s = val === null || val === undefined ? '' : String(val);
  // Mitigate CSV spreadsheet formula injection
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function toCsvRow(cells: unknown[]): string {
  return cells.map(csvEscape).join(',');
}

export function buildCsvReport(
  input: ReportBuildInput,
  analysis: ScanAnalysisSummary
): GeneratedReportArtifact {
  const lines: string[] = [];
  const toolTitle = input.toolTitle || TOOL_TITLES[input.tool];

  lines.push(toCsvRow(['MeshPilot Diagnostic Report', toolTitle]));
  lines.push(toCsvRow(['Scan Reference ID', input.scanId]));
  lines.push(toCsvRow(['Target', input.target]));
  lines.push(toCsvRow(['Scan Timestamp', input.scanTimestamp]));
  lines.push(toCsvRow(['Duration (ms)', input.durationMs]));
  lines.push(toCsvRow(['Overall Assessment', analysis.overallAssessment]));
  lines.push(toCsvRow(['Executive Summary', analysis.executiveSummary]));
  lines.push('');

  const norm = input.normalized;
  if (norm.kind === 'dns') {
    const dns = norm as DnsNormalizedResult;
    lines.push(toCsvRow(['Type', 'Hostname', 'Value', 'TTL (s)', 'Priority']));
    for (const r of dns.records) {
      lines.push(toCsvRow([r.type, r.hostname, r.value, r.ttl ?? '', r.priority ?? '']));
    }
    if (dns.propagationChecks && dns.propagationChecks.length > 0) {
      lines.push('');
      lines.push(toCsvRow(['Resolver', 'Resolver IP', 'Status', 'Latency (ms)', 'Resolved IPs']));
      for (const p of dns.propagationChecks) {
        lines.push(toCsvRow([p.resolver, p.resolverIp, p.status, p.latencyMs, p.records.join(' | ')]));
      }
    }
  } else if (norm.kind === 'status') {
    const st = norm as SiteStatusNormalizedResult;
    lines.push(toCsvRow(['Metric', 'Value']));
    lines.push(toCsvRow(['URL', st.url]));
    lines.push(toCsvRow(['Final URL', st.finalUrl]));
    lines.push(toCsvRow(['Available', st.available ? 'Yes' : 'No']));
    lines.push(toCsvRow(['HTTP Status', st.httpStatus ?? st.reason]));
    lines.push(toCsvRow(['Response Time (ms)', st.responseTimeMs ?? '']));
    lines.push(toCsvRow(['SSL Available', st.sslAvailable === null || st.sslAvailable === undefined ? '' : String(st.sslAvailable)]));
    lines.push(toCsvRow(['Server Header', st.serverHeader ?? '']));
    lines.push(toCsvRow(['Content Type', st.contentType ?? '']));
    if (st.protocolChecks && st.protocolChecks.length > 0) {
      lines.push('');
      lines.push(toCsvRow(['Protocol', 'URL', 'Available', 'HTTP Status', 'Response Time (ms)', 'Redirect Target']));
      for (const pc of st.protocolChecks) {
        lines.push(toCsvRow([pc.protocol.toUpperCase(), pc.url, pc.available ? 'Yes' : 'No', pc.httpStatus ?? '', pc.responseTimeMs ?? '', pc.redirectedTo ?? '']));
      }
    }
  } else if (norm.kind === 'redirect') {
    const rd = norm as RedirectNormalizedResult;
    lines.push(toCsvRow(['Step', 'Status Code', 'URL', 'Location Header', 'Duration (ms)']));
    for (const hop of rd.chain) {
      lines.push(toCsvRow([hop.step, hop.statusCode ?? '', hop.url, hop.location ?? 'Final', hop.durationMs ?? '']));
    }
    if (rd.variantComparisons && rd.variantComparisons.length > 0) {
      lines.push('');
      lines.push(toCsvRow(['Variant', 'Start URL', 'Final URL', 'Hops', 'Final Status', 'Loop']));
      for (const v of rd.variantComparisons) {
        lines.push(toCsvRow([v.label, v.startUrl, v.finalUrl, v.hopCount, v.finalStatus ?? '', v.hasLoop ? 'Yes' : 'No']));
      }
    }
  } else if (norm.kind === 'brokenlink') {
    const bl = norm as BrokenLinkNormalizedResult;
    lines.push(toCsvRow(['Status Code', 'Broken', 'Scope', 'Category', 'Destination URL', 'Anchor Text', 'Source Page']));
    for (const l of bl.links) {
      lines.push(
        toCsvRow([
          l.statusCode ?? 'ERR',
          l.broken ? 'Broken' : 'OK',
          l.scope ?? '',
          l.errorCategory ?? '',
          l.url,
          l.anchorText ?? '',
          l.sourcePage,
        ])
      );
    }
  } else if (norm.kind === 'openport') {
    const op = norm as OpenPortNormalizedResult;
    lines.push(toCsvRow(['Port', 'Protocol', 'Service', 'Category', 'Exposure Level', 'State']));
    for (const p of op.openPorts) {
      lines.push(toCsvRow([p.port, p.protocol, p.service, p.category ?? '', p.exposureLevel ?? '', p.state]));
    }
    if (op.customPortsChecked && op.customPortsChecked.length > 0) {
      lines.push('');
      lines.push(toCsvRow(['Custom Port', 'Protocol', 'Service', 'State']));
      for (const cp of op.customPortsChecked) {
        lines.push(toCsvRow([cp.port, cp.protocol, cp.service, cp.state]));
      }
    }
  } else if (norm.kind === 'tls') {
    const tls = norm as TlsNormalizedResult;
    lines.push(toCsvRow(['Property', 'Value']));
    lines.push(toCsvRow(['Target', tls.target]));
    lines.push(toCsvRow(['Valid', tls.valid === null ? 'Unknown' : tls.valid ? 'Valid' : 'Invalid']));
    lines.push(toCsvRow(['Issuer', tls.issuer ?? '']));
    lines.push(toCsvRow(['Subject', tls.subject ?? '']));
    lines.push(toCsvRow(['Valid From', tls.validFrom ?? '']));
    lines.push(toCsvRow(['Valid To', tls.validTo ?? '']));
    lines.push(toCsvRow(['Days Remaining', tls.daysRemaining ?? '']));
    lines.push(toCsvRow(['Hostname Match', tls.hostnameMatch === null || tls.hostnameMatch === undefined ? '' : String(tls.hostnameMatch)]));
    lines.push(toCsvRow(['Negotiated Cipher', tls.negotiatedCipher ?? '']));
    lines.push(toCsvRow(['TLS Versions', tls.tlsVersions.join(' | ')]));
    lines.push(toCsvRow(['SAN Names', (tls.sanNames ?? []).join(' | ')]));
  } else if (norm.kind === 'ping') {
    const ping = norm as PingNormalizedResult;
    lines.push(toCsvRow(['Metric', 'Value']));
    lines.push(toCsvRow(['Target', ping.target]));
    lines.push(toCsvRow(['Resolved IP', ping.resolvedIp ?? '']));
    lines.push(toCsvRow(['Reachable', ping.reachable ? 'Yes' : 'No']));
    lines.push(toCsvRow(['Min Latency (ms)', ping.minLatencyMs ?? '']));
    lines.push(toCsvRow(['Avg Latency (ms)', ping.avgLatencyMs ?? ping.responseTimeMs ?? '']));
    lines.push(toCsvRow(['Max Latency (ms)', ping.maxLatencyMs ?? '']));
    lines.push(toCsvRow(['Jitter Spread (ms)', ping.jitterMs ?? '']));
    lines.push(toCsvRow(['Packet Loss (%)', ping.packetLossPercent ?? '']));
    lines.push(toCsvRow(['Latency Classification', ping.latencyClassification ?? '']));
    lines.push(toCsvRow(['Stability Classification', ping.stabilityClassification ?? '']));
  } else if (norm.kind === 'loadtime') {
    const lt = norm as LoadTimeNormalizedResult;
    lines.push(toCsvRow(['Phase', 'Duration (ms) / Value']));
    lines.push(toCsvRow(['Total Load Time (ms)', lt.totalLoadTimeMs ?? '']));
    lines.push(toCsvRow(['DNS Lookup (ms)', lt.dnsLookupTimeMs ?? '']));
    lines.push(toCsvRow(['TCP Connection (ms)', lt.connectionTimeMs ?? '']));
    lines.push(toCsvRow(['TLS Handshake (ms)', lt.tlsHandshakeTimeMs ?? '']));
    lines.push(toCsvRow(['Server TTFB (ms)', lt.serverResponseTimeMs ?? '']));
    lines.push(toCsvRow(['Content Download (ms)', lt.downloadTimeMs ?? '']));
    lines.push(toCsvRow(['Bottleneck Stage', lt.bottleneckStage ?? '']));
    if (lt.pageSizeBytes !== null && lt.pageSizeBytes !== undefined) {
      lines.push(toCsvRow(['Page Size (bytes)', lt.pageSizeBytes]));
    }
    if (lt.resourceCount !== null && lt.resourceCount !== undefined) {
      lines.push(toCsvRow(['Resource Count', lt.resourceCount]));
    }
  }

  lines.push('');
  lines.push(toCsvRow(['Severity', 'Classification', 'Finding Title', 'Evidence', 'Recommendation']));
  for (const f of analysis.findings) {
    lines.push(toCsvRow([f.severity.toUpperCase(), f.category, f.title, f.evidence, f.recommendation]));
  }

  return {
    buffer: Buffer.from(lines.join('\r\n'), 'utf8'),
    mimeType: 'text/csv; charset=utf-8',
    fileName: buildReportFileName(input.tool, input.target, 'csv'),
    analysis,
  };
}

export function buildJsonReport(
  input: ReportBuildInput,
  analysis: ScanAnalysisSummary
): GeneratedReportArtifact {
  const payload = {
    platform: 'MeshPilot',
    tagline: 'Monitor. Secure. Optimize.',
    reportVersion: '2.0',
    generatedAt: new Date().toISOString(),
    scanReferenceId: input.scanId,
    tool: input.tool,
    toolTitle: input.toolTitle || TOOL_TITLES[input.tool],
    target: input.target,
    scanTimestamp: input.scanTimestamp,
    durationMs: input.durationMs,
    summary: input.summary,
    analysis,
    ...(input.aiAnalysis ? { aiPostureNotes: input.aiAnalysis } : {}),
    telemetry: input.normalized,
  };

  return {
    buffer: Buffer.from(JSON.stringify(payload, null, 2), 'utf8'),
    mimeType: 'application/json; charset=utf-8',
    fileName: buildReportFileName(input.tool, input.target, 'json'),
    analysis,
  };
}

function severityColor(severity: AnalysisFinding['severity']): string {
  switch (severity) {
    case 'critical':
      return '#DC2626';
    case 'high':
      return '#EA580C';
    case 'medium':
      return '#D97706';
    case 'low':
      return '#2563EB';
    default:
      return '#059669';
  }
}

function assessmentColor(assessment: ScanAnalysisSummary['overallAssessment']): string {
  switch (assessment) {
    case 'Critical Issues Detected':
      return '#DC2626';
    case 'Action Required':
      return '#EA580C';
    case 'Attention Recommended':
      return '#D97706';
    default:
      return '#059669';
  }
}

export async function buildPdfReport(
  input: ReportBuildInput,
  analysis: ScanAnalysisSummary
): Promise<GeneratedReportArtifact> {
  const { default: PDFDocument } = await import('pdfkit');
  const doc = new PDFDocument({
    size: 'A4',
    margin: 44,
    bufferPages: true,
    info: {
      Title: `MeshPilot ${input.toolTitle || TOOL_TITLES[input.tool]} Report - ${input.target}`,
      Author: 'MeshPilot Security & Network Diagnostics',
      Subject: `Diagnostic scan report for ${input.target}`,
    },
  });

  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));

  const donePromise = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const leftX = doc.page.margins.left;
  const bottomLimit = doc.page.height - doc.page.margins.bottom - 24;

  const ensureSpace = (neededHeight: number) => {
    if (doc.y + neededHeight > bottomLimit) {
      doc.addPage();
    }
  };

  const drawSectionTitle = (title: string) => {
    ensureSpace(34);
    doc.moveDown(0.4);
    const y = doc.y;
    doc.rect(leftX, y, 3, 14).fill('#10B981');
    doc
      .fillColor('#0F172A')
      .font('Helvetica-Bold')
      .fontSize(12)
      .text(title, leftX + 10, y + 1, { width: pageWidth - 10 });
    doc.moveDown(0.5);
  };

  const drawKeyValueGrid = (rows: Array<{ label: string; value: string }>) => {
    const colWidth = (pageWidth - 12) / 2;
    for (let i = 0; i < rows.length; i += 2) {
      ensureSpace(40);
      const y = doc.y;
      const pair = rows.slice(i, i + 2);
      pair.forEach((cell, idx) => {
        const x = leftX + idx * (colWidth + 12);
        doc
          .roundedRect(x, y, colWidth, 34, 4)
          .fillAndStroke('#F8FAFC', '#E2E8F0');
        doc
          .fillColor('#64748B')
          .font('Helvetica')
          .fontSize(7.5)
          .text(cell.label.toUpperCase(), x + 8, y + 6, { width: colWidth - 16, lineBreak: false });
        doc
          .fillColor('#0F172A')
          .font('Helvetica-Bold')
          .fontSize(9.5)
          .text(cell.value || '—', x + 8, y + 17, { width: colWidth - 16, ellipsis: true, lineBreak: false });
      });
      doc.y = y + 40;
    }
  };

  const drawHorizontalBarChart = (
    title: string,
    items: Array<{ label: string; value: number; display: string; color?: string }>
  ) => {
    if (items.length === 0) return;
    ensureSpace(26 + items.length * 22);
    doc
      .fillColor('#334155')
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .text(title, leftX, doc.y);
    doc.moveDown(0.3);

    const maxVal = Math.max(...items.map((i) => i.value), 1);
    const labelW = 135;
    const valueW = 72;
    const barTrackW = pageWidth - labelW - valueW - 12;

    for (const item of items) {
      ensureSpace(22);
      const y = doc.y;
      doc
        .fillColor('#334155')
        .font('Helvetica')
        .fontSize(8.5)
        .text(item.label, leftX, y + 2, { width: labelW, ellipsis: true, lineBreak: false });

      const trackX = leftX + labelW + 6;
      doc.roundedRect(trackX, y + 2, barTrackW, 10, 3).fill('#E2E8F0');
      const fillW = item.value > 0 ? Math.max(6, Math.round((item.value / maxVal) * barTrackW)) : 0;
      if (fillW > 0) {
        doc.roundedRect(trackX, y + 2, fillW, 10, 3).fill(item.color || '#10B981');
      }

      doc
        .fillColor('#0F172A')
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .text(item.display, trackX + barTrackW + 6, y + 2, {
          width: valueW,
          align: 'right',
          lineBreak: false,
        });
      doc.y = y + 18;
    }
    doc.moveDown(0.3);
  };

  const drawSimpleTable = (headers: string[], colWidths: number[], rows: string[][]) => {
    if (rows.length === 0) return;
    const renderHeader = () => {
      ensureSpace(24);
      const y = doc.y;
      doc.rect(leftX, y, pageWidth, 20).fill('#0F172A');
      let x = leftX;
      headers.forEach((h, idx) => {
        doc
          .fillColor('#F8FAFC')
          .font('Helvetica-Bold')
          .fontSize(8)
          .text(h, x + 6, y + 6, { width: colWidths[idx] - 12, lineBreak: false, ellipsis: true });
        x += colWidths[idx];
      });
      doc.y = y + 22;
    };

    renderHeader();
    rows.slice(0, 60).forEach((row, rIdx) => {
      const rowHeight = 20;
      if (doc.y + rowHeight > bottomLimit) {
        doc.addPage();
        renderHeader();
      }
      const y = doc.y;
      doc.rect(leftX, y, pageWidth, rowHeight).fill(rIdx % 2 === 0 ? '#FFFFFF' : '#F8FAFC');
      doc.moveTo(leftX, y + rowHeight).lineTo(leftX + pageWidth, y + rowHeight).strokeColor('#E2E8F0').lineWidth(0.5).stroke();

      let x = leftX;
      row.forEach((cell, idx) => {
        doc
          .fillColor('#1E293B')
          .font('Helvetica')
          .fontSize(7.8)
          .text(cell || '—', x + 6, y + 6, {
            width: colWidths[idx] - 12,
            lineBreak: false,
            ellipsis: true,
          });
        x += colWidths[idx];
      });
      doc.y = y + rowHeight;
    });

    if (rows.length > 60) {
      doc.moveDown(0.3);
      doc
        .fillColor('#64748B')
        .font('Helvetica-Oblique')
        .fontSize(8)
        .text(`Showing first 60 of ${rows.length} entries. Export CSV or JSON for complete row archive.`);
    }
    doc.moveDown(0.5);
  };

  // --- Header Banner ---
  const headerY = doc.y;
  doc.roundedRect(leftX, headerY, pageWidth, 68, 6).fill('#090E1A');

  const logoPath = path.resolve(process.cwd(), 'public/assets/aistudio/logo-128_8b9eedd3.png');
  let textOffsetX = leftX + 14;
  if (fs.existsSync(logoPath)) {
    try {
      doc.image(logoPath, leftX + 14, headerY + 14, { width: 40, height: 40 });
      textOffsetX = leftX + 64;
    } catch {
      // fallback without image if asset unreadable
    }
  }

  doc
    .fillColor('#10B981')
    .font('Helvetica-Bold')
    .fontSize(9)
    .text('MESHPILOT · MONITOR. SECURE. OPTIMIZE.', textOffsetX, headerY + 14);
  doc
    .fillColor('#F8FAFC')
    .font('Helvetica-Bold')
    .fontSize(16)
    .text(`${input.toolTitle || TOOL_TITLES[input.tool]} Diagnostic Report`, textOffsetX, headerY + 27);
  doc
    .fillColor('#94A3B8')
    .font('Helvetica')
    .fontSize(8.5)
    .text(`Target: ${input.target}   |   Ref: ${input.scanId}`, textOffsetX, headerY + 47, {
      width: pageWidth - (textOffsetX - leftX) - 12,
      ellipsis: true,
      lineBreak: false,
    });

  doc.y = headerY + 80;

  // --- Metadata & Overall Assessment Strip ---
  drawKeyValueGrid([
    { label: 'Target Asset', value: input.target },
    { label: 'Scan Reference ID', value: input.scanId },
    { label: 'Scan Timestamp', value: new Date(input.scanTimestamp).toLocaleString() },
    { label: 'Execution Duration', value: `${input.durationMs} ms` },
  ]);

  ensureSpace(34);
  const badgeY = doc.y;
  const assessColor = assessmentColor(analysis.overallAssessment);
  doc.roundedRect(leftX, badgeY, pageWidth, 26, 4).fill('#F1F5F9');
  doc.rect(leftX, badgeY, 5, 26).fill(assessColor);
  doc
    .fillColor('#334155')
    .font('Helvetica-Bold')
    .fontSize(9)
    .text('OVERALL ASSESSMENT:', leftX + 12, badgeY + 8, { continued: true })
    .fillColor(assessColor)
    .text(`  ${analysis.overallAssessment.toUpperCase()}`, { continued: true })
    .fillColor('#475569')
    .font('Helvetica')
    .text(`   (${analysis.confirmedCount} confirmed · ${analysis.concernCount} review item(s))`);
  doc.y = badgeY + 34;

  // --- Executive Summary ---
  drawSectionTitle('1. Executive Summary');
  doc
    .fillColor('#1E293B')
    .font('Helvetica')
    .fontSize(9.5)
    .text(analysis.executiveSummary, leftX, doc.y, { width: pageWidth, lineGap: 3 });

  if (input.aiAnalysis) {
    doc.moveDown(0.5);
    ensureSpace(45);
    doc
      .fillColor('#0F172A')
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .text('Security Posture Commentary:');
    doc
      .fillColor('#334155')
      .font('Helvetica')
      .fontSize(8.8)
      .text(input.aiAnalysis, leftX, doc.y + 2, { width: pageWidth, lineGap: 2.5 });
  }

  // --- Technical Summary & Tool-Specific Results ---
  drawSectionTitle('2. Technical Results & Telemetry');
  drawKeyValueGrid(analysis.technicalMetrics);

  const norm = input.normalized;
  if (norm.kind === 'dns') {
    const dns = norm as DnsNormalizedResult;
    const typeItems = Object.entries(dns.countsByType).map(([type, count]) => ({
      label: `${type} Records`,
      value: count,
      display: String(count),
      color: '#10B981',
    }));
    drawHorizontalBarChart('DNS Record Distribution by Type', typeItems);

    if (dns.emailSecurity) {
      drawKeyValueGrid([
        { label: 'SPF Policy', value: dns.emailSecurity.spfPresent ? 'Configured' : 'Missing' },
        {
          label: 'DMARC Policy',
          value: dns.emailSecurity.dmarcPresent
            ? `Present (${dns.emailSecurity.dmarcPolicy || 'configured'})`
            : 'Missing',
        },
        {
          label: 'TTL Range (Min / Max)',
          value:
            dns.ttlSummary?.minTtl !== null && dns.ttlSummary?.minTtl !== undefined
              ? `${dns.ttlSummary.minTtl}s / ${dns.ttlSummary.maxTtl ?? '—'}s`
              : 'Not reported',
        },
        { label: 'Nameservers Count', value: String(dns.nameservers?.length ?? 0) },
      ]);
    }

    drawSimpleTable(
      ['Type', 'Hostname', 'Record Value', 'TTL'],
      [54, 130, pageWidth - 234, 50],
      dns.records.map((r) => [
        r.type,
        r.hostname,
        r.value,
        r.ttl !== null && r.ttl !== undefined ? `${r.ttl}s` : '—',
      ])
    );

    if (dns.propagationChecks && dns.propagationChecks.length > 0) {
      drawSimpleTable(
        ['Resolver', 'Resolver IP', 'Status', 'Resolved Addresses'],
        [120, 85, 65, pageWidth - 270],
        dns.propagationChecks.map((p) => [
          p.resolver,
          p.resolverIp,
          p.status === 'ok' ? `${p.latencyMs}ms` : 'Error',
          p.records.join(', ') || p.error || '—',
        ])
      );
    }
  } else if (norm.kind === 'status') {
    const st = norm as SiteStatusNormalizedResult;
    if (st.protocolChecks && st.protocolChecks.length > 0) {
      drawSimpleTable(
        ['Protocol', 'URL', 'Status', 'Latency', 'Redirect Location'],
        [60, 145, 70, 65, pageWidth - 340],
        st.protocolChecks.map((p) => [
          p.protocol.toUpperCase(),
          p.url,
          p.httpStatus ? String(p.httpStatus) : p.error || 'Failed',
          p.responseTimeMs !== null ? `${p.responseTimeMs}ms` : '—',
          p.redirectedTo || 'None',
        ])
      );
    }
    if (st.responseHeaders && Object.keys(st.responseHeaders).length > 0) {
      drawSimpleTable(
        ['Response Header', 'Observed Value'],
        [160, pageWidth - 160],
        Object.entries(st.responseHeaders).map(([k, v]) => [k, v])
      );
    }
  } else if (norm.kind === 'redirect') {
    const rd = norm as RedirectNormalizedResult;
    drawHorizontalBarChart('Redirect Hop Code Breakdown', [
      { label: 'Permanent (301/308)', value: rd.permanentCount ?? 0, display: String(rd.permanentCount ?? 0), color: '#10B981' },
      { label: 'Temporary (302/307)', value: rd.temporaryCount ?? 0, display: String(rd.temporaryCount ?? 0), color: '#D97706' },
      { label: 'Total Redirect Hops', value: rd.redirectCount, display: String(rd.redirectCount), color: '#3B82F6' },
    ]);
    drawSimpleTable(
      ['Hop', 'Status', 'URL', 'Location Header'],
      [42, 56, (pageWidth - 98) / 2, (pageWidth - 98) / 2],
      rd.chain.map((h) => [
        `#${h.step}`,
        h.statusCode ? String(h.statusCode) : '—',
        h.url,
        h.location || 'Final Destination',
      ])
    );
    if (rd.variantComparisons && rd.variantComparisons.length > 0) {
      drawSimpleTable(
        ['Variant', 'Hops', 'Status', 'Final Destination'],
        [95, 45, 55, pageWidth - 195],
        rd.variantComparisons.map((v) => [
          v.label,
          String(v.hopCount),
          v.finalStatus ? String(v.finalStatus) : v.error || 'ERR',
          v.finalUrl,
        ])
      );
    }
  } else if (norm.kind === 'brokenlink') {
    const bl = norm as BrokenLinkNormalizedResult;
    drawHorizontalBarChart('Link Health Distribution', [
      { label: 'Working Links', value: bl.workingLinks, display: String(bl.workingLinks), color: '#10B981' },
      { label: 'Broken Links', value: bl.brokenLinks, display: String(bl.brokenLinks), color: '#DC2626' },
      { label: 'Redirected Links', value: bl.redirectedLinks ?? 0, display: String(bl.redirectedLinks ?? 0), color: '#D97706' },
    ]);
    const brokenFirst = [...bl.links].sort((a, b) => Number(b.broken) - Number(a.broken));
    drawSimpleTable(
      ['Status', 'Scope', 'Destination URL', 'Anchor / Source'],
      [60, 62, pageWidth - 262, 140],
      brokenFirst.map((l) => [
        `${l.statusCode ?? 'ERR'} ${l.broken ? 'Fail' : 'OK'}`,
        l.scope || '—',
        l.url,
        l.anchorText || l.sourcePage,
      ])
    );
  } else if (norm.kind === 'openport') {
    const op = norm as OpenPortNormalizedResult;
    drawSimpleTable(
      ['Port', 'Proto', 'Service', 'Category', 'Exposure Note', 'State'],
      [48, 46, 100, 95, pageWidth - 344, 55],
      op.openPorts.map((p) => [
        String(p.port),
        p.protocol,
        p.service,
        p.category || 'Network',
        p.exposureLevel || 'Informational',
        p.state.toUpperCase(),
      ])
    );
    if (op.customPortsChecked && op.customPortsChecked.length > 0) {
      drawSimpleTable(
        ['Custom Port', 'Protocol', 'Service', 'Probed State'],
        [90, 80, pageWidth - 270, 100],
        op.customPortsChecked.map((cp) => [
          String(cp.port),
          cp.protocol,
          cp.service,
          cp.state.toUpperCase(),
        ])
      );
    }
  } else if (norm.kind === 'tls') {
    const tls = norm as TlsNormalizedResult;
    drawKeyValueGrid([
      {
        label: 'Hostname / SAN Match',
        value:
          tls.hostnameMatch === true
            ? 'Verified Match'
            : tls.hostnameMatch === false
            ? 'Mismatch Detected'
            : 'Not Reported',
      },
      { label: 'Negotiated Cipher', value: tls.negotiatedCipher || 'Not reported' },
      { label: 'Valid From', value: tls.validFrom || '—' },
      { label: 'Valid To', value: tls.validTo || '—' },
    ]);
    if (tls.certificateChain && tls.certificateChain.length > 0) {
      drawSimpleTable(
        ['Chain Subject', 'Issuer', 'Valid To'],
        [165, 165, pageWidth - 330],
        tls.certificateChain.map((c) => [c.subject, c.issuer, c.validTo || '—'])
      );
    }
  } else if (norm.kind === 'ping') {
    const ping = norm as PingNormalizedResult;
    const rttBars: Array<{ label: string; value: number; display: string; color?: string }> = [];
    if (ping.minLatencyMs !== null) {
      rttBars.push({ label: 'Minimum RTT', value: ping.minLatencyMs, display: `${ping.minLatencyMs} ms`, color: '#10B981' });
    }
    if (ping.avgLatencyMs !== null) {
      rttBars.push({ label: 'Average RTT', value: ping.avgLatencyMs, display: `${ping.avgLatencyMs} ms`, color: '#3B82F6' });
    }
    if (ping.maxLatencyMs !== null) {
      rttBars.push({ label: 'Maximum RTT', value: ping.maxLatencyMs, display: `${ping.maxLatencyMs} ms`, color: '#D97706' });
    }
    drawHorizontalBarChart('Round-Trip Latency Profile (ms)', rttBars);
  } else if (norm.kind === 'loadtime') {
    const lt = norm as LoadTimeNormalizedResult;
    const phaseBars = [
      { label: 'DNS Lookup', value: lt.dnsLookupTimeMs, color: '#3B82F6' },
      { label: 'TCP Connect', value: lt.connectionTimeMs, color: '#0EA5E9' },
      { label: 'TLS Handshake', value: lt.tlsHandshakeTimeMs, color: '#6366F1' },
      { label: 'Server TTFB', value: lt.serverResponseTimeMs, color: '#10B981' },
      { label: 'Content Download', value: lt.downloadTimeMs, color: '#14B8A6' },
    ]
      .filter((p): p is { label: string; value: number; color: string } => p.value !== null && p.value !== undefined)
      .map((p) => ({ label: p.label, value: p.value, display: `${p.value} ms`, color: p.color }));
    drawHorizontalBarChart('Page Load Timing Breakdown (ms)', phaseBars);
  }

  // --- Identified Issues & Analysis ---
  drawSectionTitle('3. Identified Issues & Diagnostic Findings');
  if (analysis.findings.length === 0) {
    doc
      .fillColor('#059669')
      .font('Helvetica')
      .fontSize(9.5)
      .text('No issues or configuration warnings were flagged for this diagnostic scan.');
    doc.moveDown(0.4);
  } else {
    for (const finding of analysis.findings) {
      ensureSpace(64);
      const y = doc.y;
      const col = severityColor(finding.severity);
      doc.roundedRect(leftX, y, pageWidth, 56, 4).fillAndStroke('#F8FAFC', '#E2E8F0');
      doc.rect(leftX, y, 4, 56).fill(col);

      doc
        .fillColor(col)
        .font('Helvetica-Bold')
        .fontSize(8)
        .text(
          `${finding.severity.toUpperCase()}  ·  ${
            finding.category === 'confirmed'
              ? 'CONFIRMED'
              : finding.category === 'concern'
              ? 'POTENTIAL CONCERN'
              : 'INFORMATIONAL'
          }`,
          leftX + 12,
          y + 7,
          { lineBreak: false }
        );
      doc
        .fillColor('#0F172A')
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .text(finding.title, leftX + 12, y + 18, { width: pageWidth - 24, ellipsis: true, lineBreak: false });
      doc
        .fillColor('#334155')
        .font('Helvetica')
        .fontSize(8.2)
        .text(`${finding.explanation} Evidence: ${finding.evidence}`, leftX + 12, y + 32, {
          width: pageWidth - 24,
          height: 20,
          ellipsis: true,
        });
      doc.y = y + 62;
    }
  }

  // --- Recommendations ---
  drawSectionTitle('4. Recommended Remediation & Next Steps');
  analysis.recommendations.forEach((rec, idx) => {
    ensureSpace(24);
    doc
      .fillColor('#0F172A')
      .font('Helvetica-Bold')
      .fontSize(8.8)
      .text(`${idx + 1}. `, leftX, doc.y, { continued: true })
      .font('Helvetica')
      .fillColor('#334155')
      .text(rec, { width: pageWidth - 16, lineGap: 2 });
    doc.moveDown(0.25);
  });

  // --- Technical Information & Limitations ---
  drawSectionTitle('5. Technical Scope & Limitations');
  analysis.limitations.forEach((lim) => {
    ensureSpace(22);
    doc
      .fillColor('#475569')
      .font('Helvetica')
      .fontSize(8.3)
      .text(`• ${lim}`, leftX, doc.y, { width: pageWidth, lineGap: 2 });
    doc.moveDown(0.2);
  });

  // --- Page Numbers & Footers across every buffered page ---
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i += 1) {
    doc.switchToPage(i);
    const footerY = doc.page.height - 28;
    doc
      .moveTo(leftX, footerY - 6)
      .lineTo(leftX + pageWidth, footerY - 6)
      .strokeColor('#CBD5E1')
      .lineWidth(0.5)
      .stroke();
    doc
      .fillColor('#64748B')
      .font('Helvetica')
      .fontSize(7.5)
      .text(
        `MeshPilot Security Core  ·  Ref: ${input.scanId}  ·  Generated ${new Date().toISOString().slice(0, 10)}`,
        leftX,
        footerY,
        { width: pageWidth - 80, lineBreak: false }
      );
    doc
      .fillColor('#475569')
      .font('Helvetica-Bold')
      .fontSize(7.5)
      .text(`Page ${i + 1} of ${range.count}`, leftX + pageWidth - 80, footerY, {
        width: 80,
        align: 'right',
        lineBreak: false,
      });
  }

  doc.end();
  const buffer = await donePromise;

  return {
    buffer,
    mimeType: 'application/pdf',
    fileName: buildReportFileName(input.tool, input.target, 'pdf'),
    analysis,
  };
}

export async function generateReportArtifact(
  input: ReportBuildInput,
  format: ReportFormat
): Promise<GeneratedReportArtifact> {
  const analysis = analyzeScanResult(input.tool, input.normalized);
  if (format === 'csv') {
    return buildCsvReport(input, analysis);
  }
  if (format === 'json') {
    return buildJsonReport(input, analysis);
  }
  return buildPdfReport(input, analysis);
}
