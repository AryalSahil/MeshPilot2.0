import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  FileCode2,
  HelpCircle,
  Lock,
  Terminal,
} from 'lucide-react';
import { useGsapReveal } from '../../lib/gsapAnimations.ts';
import { usePageSeo } from '../../lib/usePageSeo.ts';
import type { ActiveUserIdentity } from '../../shared/types.ts';
import { MpButton, MpCard, MpCopyButton } from '../ui/MonochromePrimitives.tsx';
import { PUBLIC_TOOL_CATALOG, type PublicRoute } from './publicTypes.ts';

interface DocumentationPageProps {
  user: ActiveUserIdentity | null;
  onNavigate: (route: PublicRoute) => void;
  initialTopic?: 'getting-started' | 'faq' | 'api';
}

type DocTopicId = 'getting-started' | 'api' | 'faq' | string;

export const DOCUMENTATION_FAQS = [
  {
    question: 'Do public visitors consume API credits or run unrestricted scans?',
    answer:
      'No. All live diagnostic endpoints require an authenticated MeshPilot account with server-verified session cookies or Firebase tokens and subscription quota checks.',
  },
  {
    question: 'What happens if I enter a private or localhost IP address?',
    answer:
      'MeshPilot enforces server-side SSRF protections. Private, loopback, link-local, and cloud metadata IP ranges are automatically rejected both before and after DNS resolution.',
  },
  {
    question: 'Why does Open Port Scanner require an ownership attestation?',
    answer:
      'Port scanning external infrastructure requires explicit authorization. MeshPilot requires attestation before running Open Port Scanner and lets you save approved targets in Settings.',
  },
  {
    question: 'Where are my scan history and diagnostic results stored?',
    answer:
      'Each authenticated scan is stored in your isolated workspace scoped strictly to your user ID, making historical response times and security findings available across sessions.',
  },
];

const API_ENDPOINTS = [
  {
    method: 'POST',
    path: '/api/scan/:tool',
    summary:
      'Executes one of the eight live diagnostic tools (dns, status, redirect, brokenlink, openport, tls, ping, loadtime) under authenticated subscription quota enforcement.',
    requestExample: `{
  "target": "example.com",
  "authorizationConfirmed": true,
  "options": {
    "dns": { "includePropagation": true, "includePtr": false }
  }
}`,
    responseExample: `{
  "tool": "dns",
  "target": "example.com",
  "durationMs": 412,
  "normalized": {
    "kind": "dns",
    "summary": { "totalRecords": 8, "spfPresent": true, "dmarcPresent": true }
  }
}`,
  },
  {
    method: 'POST',
    path: '/api/reports/jobs',
    summary:
      'Queues an asynchronous PDF, CSV, or JSON report export job from a completed normalized scan result, subject to your plan export limits.',
    requestExample: `{
  "scanId": "scan_1712042000",
  "tool": "tls",
  "target": "example.com",
  "format": "pdf",
  "summary": "TLS 1.3 active, 74 days remaining",
  "durationMs": 280,
  "scanTimestamp": "2026-04-01T10:00:00.000Z",
  "normalized": { "kind": "tls" }
}`,
    responseExample: `{
  "ok": true,
  "job": {
    "jobId": "repjob_abc123",
    "status": "queued",
    "fileName": "meshpilot-tls-example-com.pdf"
  }
}`,
  },
  {
    method: 'GET',
    path: '/api/subscription/me',
    summary:
      'Returns your live server-enforced plan entitlements, monthly scan quota usage, report export count, and allowed diagnostic tools.',
    requestExample: `// Headers:
// Cookie: meshpilot_user_session=... (or Authorization: Bearer <firebase_id_token>)`,
    responseExample: `{
  "ok": true,
  "entitlement": {
    "plan": { "id": "plan_free", "name": "Free" },
    "status": "free",
    "usage": { "totalScans": 2 }
  }
}`,
  },
  {
    method: 'GET',
    path: '/api/user/monitoring/websites',
    summary:
      'Lists monitored domains and schedule preferences bound to your authenticated user workspace.',
    requestExample: `// GET /api/user/monitoring/websites`,
    responseExample: `{
  "ok": true,
  "limit": 1,
  "monitoringEnabled": true,
  "websites": []
}`,
  },
];

export function DocumentationPage({
  user,
  onNavigate,
  initialTopic,
}: DocumentationPageProps) {
  const pageRef = useRef<HTMLDivElement>(null);
  useGsapReveal(pageRef, []);

  const [activeTopic, setActiveTopic] = useState<DocTopicId>(() => {
    if (initialTopic) return initialTopic;
    if (typeof window !== 'undefined' && window.location.hash === '#api') {
      return 'api';
    }
    return 'getting-started';
  });

  useEffect(() => {
    if (initialTopic) {
      setActiveTopic(initialTopic);
    } else if (typeof window !== 'undefined' && window.location.hash === '#api') {
      setActiveTopic('api');
    }
  }, [initialTopic]);

  useEffect(() => {
    const onHashChange = () => {
      if (window.location.hash === '#api') {
        setActiveTopic('api');
        const el = document.getElementById('api');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  usePageSeo({
    title:
      activeTopic === 'api'
        ? 'API Documentation – MeshPilot Authenticated Endpoints'
        : 'Documentation – MeshPilot Tool Guides & API Reference',
    description:
      'Read Getting Started instructions, step-by-step guides for all eight MeshPilot diagnostic scanners, and authenticated REST API documentation.',
    canonicalPath: '/documentation',
  });

  const selectedTool = PUBLIC_TOOL_CATALOG.find((t) => t.id === activeTopic);

  const navBtnClass = (active: boolean) =>
    `w-full text-left px-3 py-2 text-xs font-medium rounded-lg flex items-center gap-2 transition-colors cursor-pointer ${
      active
        ? 'bg-[#7C3AED] dark:bg-[#8B5CF6] text-white'
        : 'text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] hover:bg-white dark:hover:bg-[#1B2740]'
    }`;

  return (
    <div
      ref={pageRef}
      className="bg-[#F7F8FC] dark:bg-[#0B1020] text-[#172033] dark:text-[#F8FAFC] py-16 lg:py-24"
    >
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        <div className="max-w-3xl space-y-3">
          <div
            data-gsap="hero-stagger"
            className="text-xs font-mono uppercase tracking-[0.14em] text-[#7C3AED] dark:text-[#38BDF8]"
          >
            Documentation &amp; API Reference
          </div>
          <h1
            data-gsap="hero-stagger"
            className="text-3xl sm:text-4xl lg:text-[44px] font-bold tracking-[-0.03em] leading-[1.1]"
          >
            MeshPilot Platform, Tool &amp; API Guides
          </h1>
          <p
            data-gsap="hero-stagger"
            className="text-sm sm:text-base text-[#596579] dark:text-[#A7B1C5] leading-relaxed"
          >
            Learn how to authenticate your workspace, run all eight website and network diagnostic
            scanners, and integrate authenticated backend endpoints.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <aside className="lg:col-span-4 xl:col-span-3 rounded-2xl bg-[#F0F2FA] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] p-4 space-y-5">
            <div className="space-y-1">
              <div className="px-3 pb-1 text-[11px] font-mono font-semibold uppercase tracking-wider text-[#8791A3] dark:text-[#75819A]">
                Core Guides
              </div>
              <button
                type="button"
                onClick={() => setActiveTopic('getting-started')}
                className={navBtnClass(activeTopic === 'getting-started')}
              >
                <BookOpen className="w-3.5 h-3.5 shrink-0" />
                <span>Getting Started</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTopic('api')}
                className={navBtnClass(activeTopic === 'api')}
              >
                <FileCode2 className="w-3.5 h-3.5 shrink-0" />
                <span>API Documentation</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTopic('faq')}
                className={navBtnClass(activeTopic === 'faq')}
              >
                <HelpCircle className="w-3.5 h-3.5 shrink-0" />
                <span>Frequently Asked Questions</span>
              </button>
            </div>

            <div className="space-y-1">
              <div className="px-3 pb-1 text-[11px] font-mono font-semibold uppercase tracking-wider text-[#8791A3] dark:text-[#75819A]">
                Tool Guides
              </div>
              {PUBLIC_TOOL_CATALOG.map((tool) => (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => setActiveTopic(tool.id)}
                  className={navBtnClass(activeTopic === tool.id)}
                >
                  <Terminal className="w-3.5 h-3.5 shrink-0" />
                  <span>{tool.name}</span>
                </button>
              ))}
            </div>

            <div className="pt-3 border-t border-[#E4E8F0] dark:border-[#293650] space-y-2">
              <button
                type="button"
                onClick={() => onNavigate('/guides')}
                className="w-full text-left px-3 py-2 text-xs font-semibold text-[#7C3AED] dark:text-[#38BDF8] hover:underline flex items-center justify-between cursor-pointer"
              >
                <span>Step-by-Step Tutorials</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </aside>

          <MpCard className="lg:col-span-8 xl:col-span-9 rounded-2xl p-6 sm:p-8 space-y-6">
            {activeTopic === 'getting-started' && (
              <div className="space-y-6">
                <div className="space-y-2 border-b border-[#E4E8F0] dark:border-[#293650] pb-5">
                  <div className="text-xs font-mono text-[#7C3AED] dark:text-[#38BDF8]">
                    Quickstart
                  </div>
                  <h2 className="text-2xl font-bold">Getting Started with MeshPilot</h2>
                  <p className="text-sm text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
                    Follow these steps to sign in, verify backend connectivity, and run your first
                    diagnostic scan.
                  </p>
                </div>

                <ol className="space-y-4">
                  <li className="p-5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-1.5">
                    <div className="text-xs font-mono font-semibold text-[#7C3AED] dark:text-[#38BDF8]">
                      Step 1 · Authentication
                    </div>
                    <h3 className="text-sm font-semibold">
                      Sign in with Email/Password or Google Account
                    </h3>
                    <p className="text-xs text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
                      Create an account on /register or sign in at /login. New accounts begin on the
                      Free plan with workspace isolation for scan history, targets, and reports.
                    </p>
                  </li>
                  <li className="p-5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-1.5">
                    <div className="text-xs font-mono font-semibold text-[#7C3AED] dark:text-[#38BDF8]">
                      Step 2 · Optional Target Registry
                    </div>
                    <h3 className="text-sm font-semibold">Save Authorized Domains in Settings</h3>
                    <p className="text-xs text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
                      Open Settings in the dashboard to register domains or public IPs you own. Saved
                      targets appear as quick-select options across scanners and support Open Port
                      Scanner ownership attestation.
                    </p>
                  </li>
                  <li className="p-5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-1.5">
                    <div className="text-xs font-mono font-semibold text-[#7C3AED] dark:text-[#38BDF8]">
                      Step 3 · Run Diagnostics
                    </div>
                    <h3 className="text-sm font-semibold">
                      Execute Any of the 8 Scanners &amp; Export Reports
                    </h3>
                    <p className="text-xs text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
                      Choose a scanner from the sidebar, submit a valid public domain or URL, and
                      inspect structured telemetry, raw JSON payloads, or export PDF/CSV/JSON reports.
                    </p>
                  </li>
                </ol>

                <div className="flex flex-wrap gap-3">
                  <MpButton
                    variant="primary"
                    size="sm"
                    onClick={() => onNavigate(user ? '/dashboard' : '/register')}
                  >
                    <span>{user ? 'Open Operations Console' : 'Create Workspace Account'}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </MpButton>
                  <MpButton variant="outline" size="sm" onClick={() => setActiveTopic('api')}>
                    <FileCode2 className="w-3.5 h-3.5" />
                    <span>Explore API Reference</span>
                  </MpButton>
                </div>
              </div>
            )}

            {activeTopic === 'api' && (
              <div id="api" className="space-y-6">
                <div className="space-y-2 border-b border-[#E4E8F0] dark:border-[#293650] pb-5">
                  <div className="text-xs font-mono text-[#7C3AED] dark:text-[#38BDF8]">
                    REST API Reference
                  </div>
                  <h2 className="text-2xl font-bold">MeshPilot Authenticated API Endpoints</h2>
                  <p className="text-sm text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
                    All diagnostic, reporting, monitoring, and subscription endpoints execute behind
                    server-side authentication, CSRF protection, subscription quota validation, and
                    SSRF target filtering.
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <Lock className="w-4 h-4 text-[#7C3AED] dark:text-[#8B5CF6]" />
                    <span>Authentication &amp; Security Requirements</span>
                  </div>
                  <ul className="text-xs text-[#596579] dark:text-[#A7B1C5] space-y-1.5 list-disc pl-5 leading-relaxed">
                    <li>
                      Authenticate using either the signed{' '}
                      <code className="font-mono text-[#7C3AED] dark:text-[#38BDF8] bg-white dark:bg-[#151F35] px-1 py-0.5 rounded border border-[#E4E8F0] dark:border-[#293650]">
                        HttpOnly
                      </code>{' '}
                      session cookie issued by{' '}
                      <code className="font-mono text-[#7C3AED] dark:text-[#38BDF8] bg-white dark:bg-[#151F35] px-1 py-0.5 rounded border border-[#E4E8F0] dark:border-[#293650]">
                        /api/auth/login
                      </code>{' '}
                      (plus matching{' '}
                      <code className="font-mono text-[#7C3AED] dark:text-[#38BDF8] bg-white dark:bg-[#151F35] px-1 py-0.5 rounded border border-[#E4E8F0] dark:border-[#293650]">
                        X-CSRF-Token
                      </code>{' '}
                      header on state-changing requests) or a verified Firebase ID token in{' '}
                      <code className="font-mono text-[#7C3AED] dark:text-[#38BDF8] bg-white dark:bg-[#151F35] px-1 py-0.5 rounded border border-[#E4E8F0] dark:border-[#293650]">
                        Authorization: Bearer &lt;token&gt;
                      </code>
                      .
                    </li>
                    <li>
                      Every scan target undergoes dual pre-DNS and post-DNS SSRF validation rejecting
                      loopback, RFC 1918 private networks, link-local ranges, and metadata IPs.
                    </li>
                    <li>
                      Requests are subject to plan quotas and sliding-window per-user rate limits.
                    </li>
                  </ul>
                </div>

                <div className="space-y-5">
                  {API_ENDPOINTS.map((ep) => (
                    <div
                      key={ep.path}
                      className="rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] p-5 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2.5">
                        <div className="flex items-center gap-2.5">
                          <span className="px-2 py-0.5 rounded bg-[#7C3AED] dark:bg-[#8B5CF6] text-white font-mono text-[11px] font-bold">
                            {ep.method}
                          </span>
                          <code className="font-mono text-xs sm:text-sm font-semibold">
                            {ep.path}
                          </code>
                        </div>
                        <MpCopyButton value={ep.path} label="Copy path" />
                      </div>
                      <p className="text-xs text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
                        {ep.summary}
                      </p>
                      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3 pt-1">
                        <div className="space-y-1">
                          <div className="text-[11px] font-mono uppercase text-[#8791A3] dark:text-[#75819A]">
                            Request Payload / Headers
                          </div>
                          <pre className="p-3 rounded-lg bg-[#0B1020] border border-[#293650] text-[11px] font-mono text-[#A7B1C5] overflow-x-auto leading-relaxed">
                            {ep.requestExample}
                          </pre>
                        </div>
                        <div className="space-y-1">
                          <div className="text-[11px] font-mono uppercase text-[#8791A3] dark:text-[#75819A]">
                            Sample JSON Response
                          </div>
                          <pre className="p-3 rounded-lg bg-[#0B1020] border border-[#293650] text-[11px] font-mono text-[#F8FAFC] overflow-x-auto leading-relaxed">
                            {ep.responseExample}
                          </pre>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTopic === 'faq' && (
              <div className="space-y-6">
                <div className="space-y-2 border-b border-[#E4E8F0] dark:border-[#293650] pb-5">
                  <div className="text-xs font-mono text-[#7C3AED] dark:text-[#38BDF8]">
                    Reference
                  </div>
                  <h2 className="text-2xl font-bold">Frequently Asked Questions</h2>
                </div>
                <div className="space-y-4">
                  {DOCUMENTATION_FAQS.map((item) => (
                    <div
                      key={item.question}
                      className="p-5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-2"
                    >
                      <h3 className="text-sm font-semibold">{item.question}</h3>
                      <p className="text-xs text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
                        {item.answer}
                      </p>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('/help')}
                  className="inline-flex items-center gap-2 text-xs font-semibold text-[#7C3AED] dark:text-[#38BDF8] hover:underline cursor-pointer"
                >
                  <span>Browse full searchable Help Centre</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {selectedTool && (
              <div className="space-y-6">
                <div className="space-y-2 border-b border-[#E4E8F0] dark:border-[#293650] pb-5">
                  <div className="text-xs font-mono text-[#7C3AED] dark:text-[#38BDF8]">
                    Tool Guide
                  </div>
                  <h2 className="text-2xl font-bold">{selectedTool.name}</h2>
                  <p className="text-sm text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
                    {selectedTool.description}
                  </p>
                </div>

                <div className="space-y-3">
                  <h3 className="text-xs font-mono font-semibold uppercase tracking-wider text-[#596579] dark:text-[#A7B1C5]">
                    How to Run
                  </h3>
                  <ol className="space-y-2">
                    {selectedTool.docsSteps.map((step, i) => (
                      <li
                        key={step}
                        className="p-3.5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] flex items-start gap-3 text-xs"
                      >
                        <span className="font-mono text-[#7C3AED] dark:text-[#38BDF8] font-semibold tabular-nums">
                          0{i + 1}
                        </span>
                        <span className="text-[#596579] dark:text-[#A7B1C5]">{step}</span>
                      </li>
                    ))}
                  </ol>
                </div>

                <div className="space-y-3">
                  <h3 className="text-xs font-mono font-semibold uppercase tracking-wider text-[#596579] dark:text-[#A7B1C5]">
                    Returned Telemetry Fields
                  </h3>
                  <ul className="space-y-2">
                    {selectedTool.docsOutputs.map((out) => (
                      <li
                        key={out}
                        className="flex items-start gap-2 text-xs text-[#596579] dark:text-[#A7B1C5]"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                        <span>{out}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] text-xs">
                  <span className="text-[#596579] dark:text-[#A7B1C5]">Accepted input format: </span>
                  <span className="font-mono font-semibold text-[#172033] dark:text-[#F8FAFC]">
                    {selectedTool.inputExample}
                  </span>
                </div>
              </div>
            )}
          </MpCard>
        </div>
      </div>
    </div>
  );
}
