import React, { useState } from 'react';
import { ArrowRight, BookOpen, CheckCircle2, HelpCircle, Terminal } from 'lucide-react';
import { usePageSeo } from '../../lib/usePageSeo.ts';
import type { ActiveUserIdentity } from '../../shared/types.ts';
import { PUBLIC_TOOL_CATALOG, type PublicRoute } from './publicTypes.ts';

interface DocumentationPageProps {
  user: ActiveUserIdentity | null;
  onNavigate: (route: PublicRoute) => void;
}

type DocTopicId = 'getting-started' | 'faq' | string;

export const DOCUMENTATION_FAQS = [
  {
    question: 'Do public visitors consume API credits or run unrestricted scans?',
    answer:
      'No. All live Geekflare diagnostic endpoints require a verified Firebase authentication token and per-user rate limiting. The public website only displays interactive illustrative sample outputs.',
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
      'Each authenticated scan is stored in your isolated Firestore workspace scoped strictly to your user ID, making historical response times and security findings available across sessions.',
  },
];

export function DocumentationPage({ user, onNavigate }: DocumentationPageProps) {
  usePageSeo({
    title: 'Documentation – MeshPilot Tool Guides & FAQ',
    description:
      'Read Getting Started instructions, tool guides for all eight MeshPilot scanners, and frequently asked questions.',
  });

  const [activeTopic, setActiveTopic] = useState<DocTopicId>('getting-started');
  const selectedTool = PUBLIC_TOOL_CATALOG.find((t) => t.id === activeTopic);

  return (
    <div className="bg-[#090E1A] text-slate-100 py-14 lg:py-20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        <div className="max-w-3xl space-y-3">
          <div className="text-xs font-mono uppercase tracking-wider text-blue-400">
            Documentation
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-50">
            MeshPilot Platform & Tool Guides
          </h1>
          <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
            Learn how to authenticate your workspace, register authorized targets, and interpret
            outputs across all eight network and website diagnostic scanners.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Navigation */}
          <aside className="lg:col-span-4 xl:col-span-3 rounded-2xl bg-[#0C1322] border border-slate-800/90 p-4 space-y-5">
            <div className="space-y-1">
              <div className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Core Guides
              </div>
              <button
                type="button"
                onClick={() => setActiveTopic('getting-started')}
                className={`w-full text-left px-3 py-2 text-xs font-medium rounded-lg flex items-center gap-2 transition-colors ${
                  activeTopic === 'getting-started'
                    ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/25'
                    : 'text-slate-300 hover:bg-slate-800/50 border border-transparent'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5 shrink-0" />
                <span>Getting Started</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTopic('faq')}
                className={`w-full text-left px-3 py-2 text-xs font-medium rounded-lg flex items-center gap-2 transition-colors ${
                  activeTopic === 'faq'
                    ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/25'
                    : 'text-slate-300 hover:bg-slate-800/50 border border-transparent'
                }`}
              >
                <HelpCircle className="w-3.5 h-3.5 shrink-0" />
                <span>Frequently Asked Questions</span>
              </button>
            </div>

            <div className="space-y-1">
              <div className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Tool Guides
              </div>
              {PUBLIC_TOOL_CATALOG.map((tool) => (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => setActiveTopic(tool.id)}
                  className={`w-full text-left px-3 py-2 text-xs font-medium rounded-lg flex items-center gap-2 transition-colors ${
                    activeTopic === tool.id
                      ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/25'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50 border border-transparent'
                  }`}
                >
                  <Terminal className="w-3.5 h-3.5 shrink-0" />
                  <span>{tool.name}</span>
                </button>
              ))}
            </div>
          </aside>

          {/* Content Area */}
          <div className="lg:col-span-8 xl:col-span-9 rounded-2xl bg-[#111827] border border-slate-800/90 p-6 sm:p-8 space-y-6">
            {activeTopic === 'getting-started' && (
              <div className="space-y-6">
                <div className="space-y-2 border-b border-slate-800/80 pb-5">
                  <div className="text-xs font-mono text-emerald-400">Quickstart</div>
                  <h2 className="text-2xl font-bold text-slate-100">
                    Getting Started with MeshPilot
                  </h2>
                  <p className="text-sm text-slate-300 leading-relaxed">
                    Follow these steps to sign in, verify backend connectivity, and run your first
                    diagnostic scan.
                  </p>
                </div>

                <ol className="space-y-4">
                  <li className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-1.5">
                    <div className="text-xs font-mono text-emerald-400">Step 1 · Authentication</div>
                    <h3 className="text-sm font-semibold text-slate-100">
                      Sign in with your Google Account
                    </h3>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      Use Login or Get Started to authenticate with Firebase. MeshPilot scopes all
                      scan history and authorized targets strictly to your account.
                    </p>
                  </li>
                  <li className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-1.5">
                    <div className="text-xs font-mono text-emerald-400">
                      Step 2 · Optional Target Registry
                    </div>
                    <h3 className="text-sm font-semibold text-slate-100">
                      Save Authorized Domains in Settings
                    </h3>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      Open Settings in the dashboard to register domains or public IPs you own. Saved
                      targets appear as quick-select options across scanners.
                    </p>
                  </li>
                  <li className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-1.5">
                    <div className="text-xs font-mono text-emerald-400">Step 3 · Run Diagnostics</div>
                    <h3 className="text-sm font-semibold text-slate-100">
                      Execute Any of the 8 Scanners & Inspect Results
                    </h3>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      Choose a scanner from the sidebar, submit a valid public domain or URL, and
                      review structured telemetry, raw JSON payloads, or security posture notes.
                    </p>
                  </li>
                </ol>

                <button
                  type="button"
                  onClick={() => onNavigate(user ? '/dashboard' : '/register')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
                >
                  <span>{user ? 'Open Operations Console' : 'Create Workspace Account'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {activeTopic === 'faq' && (
              <div className="space-y-6">
                <div className="space-y-2 border-b border-slate-800/80 pb-5">
                  <div className="text-xs font-mono text-blue-400">Reference</div>
                  <h2 className="text-2xl font-bold text-slate-100">
                    Frequently Asked Questions
                  </h2>
                </div>
                <div className="space-y-4">
                  {DOCUMENTATION_FAQS.map((item) => (
                    <div
                      key={item.question}
                      className="p-5 rounded-xl bg-[#090E1A] border border-slate-800/80 space-y-2"
                    >
                      <h3 className="text-sm font-semibold text-slate-100">{item.question}</h3>
                      <p className="text-xs text-slate-400 leading-relaxed">{item.answer}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {selectedTool && (
              <div className="space-y-6">
                <div className="space-y-2 border-b border-slate-800/80 pb-5">
                  <div className="text-xs font-mono text-emerald-400">Tool Guide</div>
                  <h2 className="text-2xl font-bold text-slate-100">{selectedTool.name}</h2>
                  <p className="text-sm text-slate-300 leading-relaxed">
                    {selectedTool.description}
                  </p>
                </div>

                <div className="space-y-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    How to Run
                  </h3>
                  <ol className="space-y-2">
                    {selectedTool.docsSteps.map((step, i) => (
                      <li
                        key={step}
                        className="p-3.5 rounded-xl bg-[#090E1A] border border-slate-800/80 flex items-start gap-3 text-xs text-slate-300"
                      >
                        <span className="font-mono text-emerald-400 font-semibold">
                          0{i + 1}
                        </span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>
                </div>

                <div className="space-y-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Returned Telemetry Fields
                  </h3>
                  <ul className="space-y-2">
                    {selectedTool.docsOutputs.map((out) => (
                      <li key={out} className="flex items-start gap-2 text-xs text-slate-300">
                        <CheckCircle2 className="w-3.5 h-3.5 text-blue-400 shrink-0 mt-0.5" />
                        <span>{out}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800/80 text-xs">
                  <span className="text-slate-400">Accepted input format: </span>
                  <span className="font-mono text-slate-100">{selectedTool.inputExample}</span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
