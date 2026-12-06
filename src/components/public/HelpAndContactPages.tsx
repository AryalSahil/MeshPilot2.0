import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  MessageSquare,
  Search,
} from 'lucide-react';
import { fetchPublicFaqs } from '../../lib/cmsApiClient.ts';
import { useGsapReveal } from '../../lib/gsapAnimations.ts';
import { usePageSeo } from '../../lib/usePageSeo.ts';
import { DEFAULT_FAQ_ITEMS, FAQ_TOPICS } from '../../shared/cmsDefaults.ts';
import type { FaqItemRecord, FaqTopic } from '../../shared/types.ts';
import { MP_INPUT_CLASS, MpButton, MpCard } from '../ui/MonochromePrimitives.tsx';
import type { PublicRoute } from './publicTypes.ts';

interface HelpCenterPageProps {
  route: '/help' | '/faq' | '/support';
  onNavigate: (route: PublicRoute) => void;
}

export function HelpCenterPage({ route, onNavigate }: HelpCenterPageProps) {
  const pageRef = useRef<HTMLDivElement>(null);
  useGsapReveal(pageRef, [route]);

  const [faqs, setFaqs] = useState<FaqItemRecord[]>(DEFAULT_FAQ_ITEMS);
  const [selectedTopic, setSelectedTopic] = useState<'All' | FaqTopic>('All');
  const [search, setSearch] = useState('');
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set([DEFAULT_FAQ_ITEMS[0]?.id ?? '']));

  useEffect(() => {
    let active = true;
    void fetchPublicFaqs()
      .then((res) => {
        if (active && res.items.length > 0) {
          setFaqs(res.items);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const filteredFaqs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return faqs.filter((item) => {
      if (selectedTopic !== 'All' && item.topic !== selectedTopic) return false;
      if (q) {
        return (
          item.question.toLowerCase().includes(q) ||
          item.answer.toLowerCase().includes(q) ||
          item.topic.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [faqs, selectedTopic, search]);

  const jsonLd = useMemo(
    () => ({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: filteredFaqs.slice(0, 12).map((item) => ({
        '@type': 'Question',
        name: item.question,
        acceptedAnswer: {
          '@type': 'Answer',
          text: item.answer,
        },
      })),
    }),
    [filteredFaqs]
  );

  usePageSeo({
    title:
      route === '/faq'
        ? 'Frequently Asked Questions – MeshPilot'
        : route === '/support'
        ? 'Support – MeshPilot Help & Inquiries'
        : 'Help Centre – MeshPilot Knowledge Base',
    description:
      'Search MeshPilot FAQs across Getting Started, Account Management, Subscriptions & Billing, Reports, DNS Tools, Monitoring, Security, and Troubleshooting.',
    canonicalPath: route,
    jsonLd,
  });

  const toggleItem = (id: string) => {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div ref={pageRef} className="bg-white text-[#111111] py-16 lg:py-24">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        {/* Header & Search */}
        <section className="max-w-3xl space-y-4">
          <div
            data-gsap="hero-stagger"
            className="text-xs font-mono uppercase tracking-[0.14em] text-[#666666]"
          >
            Resources · Help Centre
          </div>
          <h1
            data-gsap="hero-stagger"
            className="text-3xl sm:text-4xl lg:text-[44px] font-bold tracking-[-0.03em] leading-[1.1] text-black"
          >
            {route === '/faq'
              ? 'Frequently Asked Questions'
              : route === '/support'
              ? 'MeshPilot Support & Help Centre'
              : 'How Can We Help You?'}
          </h1>
          <p
            data-gsap="hero-stagger"
            className="text-sm sm:text-base text-[#666666] leading-relaxed"
          >
            Browse answers across account configuration, billing workflows, report exports, DNS
            diagnostics, and security controls.
          </p>

          <div data-gsap="hero-stagger" className="relative max-w-xl pt-2">
            <Search className="w-4 h-4 text-[#888888] absolute left-3.5 top-5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search help articles and questions..."
              className={`${MP_INPUT_CLASS} pl-10 py-3 rounded-xl`}
            />
          </div>
        </section>

        {/* Topic Filter Bar */}
        <section className="border-b border-[#E5E5E5] pb-3 overflow-x-auto">
          <div className="flex items-center gap-2 min-w-max">
            <button
              type="button"
              onClick={() => setSelectedTopic('All')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectedTopic === 'All'
                  ? 'bg-black text-white'
                  : 'text-[#666666] hover:text-black hover:bg-[#F7F7F7]'
              }`}
            >
              All Topics
            </button>
            {FAQ_TOPICS.map((topic) => (
              <button
                key={topic}
                type="button"
                onClick={() => setSelectedTopic(topic)}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedTopic === topic
                    ? 'bg-black text-white'
                    : 'text-[#666666] hover:text-black hover:bg-[#F7F7F7]'
                }`}
              >
                {topic}
              </button>
            ))}
          </div>
        </section>

        {/* Accordion List + Quick Escalation Sidebar */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-8 space-y-3">
            {filteredFaqs.length === 0 ? (
              <div className="rounded-2xl bg-[#F7F7F7] border border-[#E5E5E5] p-8 text-center space-y-3">
                <HelpCircle className="w-7 h-7 text-[#888888] mx-auto" />
                <div className="text-sm font-semibold text-black">No Matching FAQs Found</div>
                <p className="text-xs text-[#666666]">
                  Clear your search query or submit a direct inquiry to our support team.
                </p>
              </div>
            ) : (
              filteredFaqs.map((item) => {
                const isOpen = openIds.has(item.id);
                return (
                  <div
                    key={item.id}
                    className={`rounded-xl border overflow-hidden transition-colors ${
                      isOpen
                        ? 'bg-white border-black shadow-[0_6px_20px_rgba(0,0,0,0.04)]'
                        : 'bg-white border-[#E5E5E5] hover:border-[#BDBDBD]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleItem(item.id)}
                      aria-expanded={isOpen}
                      className="w-full px-5 py-4 text-left flex items-start justify-between gap-4 hover:bg-[#F7F7F7] transition-colors cursor-pointer"
                    >
                      <div className="space-y-1">
                        <div className="text-[11px] font-mono text-[#666666]">{item.topic}</div>
                        <h2 className="text-sm font-semibold text-black">{item.question}</h2>
                      </div>
                      {isOpen ? (
                        <ChevronUp className="w-4 h-4 text-black shrink-0 mt-1" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-[#888888] shrink-0 mt-1" />
                      )}
                    </button>
                    {isOpen && (
                      <div className="px-5 pb-4 pt-3 border-t border-[#E5E5E5] text-xs sm:text-sm text-[#444444] leading-relaxed">
                        {item.answer}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <aside className="lg:col-span-4 space-y-4">
            <MpCard className="p-5 rounded-2xl space-y-3">
              <div className="w-9 h-9 rounded-lg bg-[#F7F7F7] border border-[#E5E5E5] flex items-center justify-center">
                <BookOpen className="w-4 h-4 text-black" />
              </div>
              <h3 className="text-sm font-semibold text-black">Technical Documentation</h3>
              <p className="text-xs text-[#666666] leading-relaxed">
                Inspect scanner input rules, API endpoints, and telemetry field specifications.
              </p>
              <div className="flex flex-wrap gap-4">
                <button
                  type="button"
                  onClick={() => onNavigate('/documentation')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-black hover:underline cursor-pointer"
                >
                  <span>Documentation</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/guides')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#555555] hover:text-black cursor-pointer"
                >
                  <span>Guides</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </MpCard>

            <div className="p-5 rounded-2xl bg-black text-white space-y-3">
              <div className="w-9 h-9 rounded-lg bg-[#1C1C1C] border border-[#333333] flex items-center justify-center">
                <MessageSquare className="w-4 h-4 text-white" />
              </div>
              <h3 className="text-sm font-semibold text-white">Still Need Assistance?</h3>
              <p className="text-xs text-[#BBBBBB] leading-relaxed">
                Signed-in users can open support tickets inside Workspace Settings, or reach out via
                the Contact form.
              </p>
              <MpButton variant="inverted" size="xs" onClick={() => onNavigate('/contact')}>
                <span>Contact Support</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </MpButton>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
