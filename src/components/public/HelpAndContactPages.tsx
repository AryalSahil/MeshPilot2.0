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
    <div
      ref={pageRef}
      className="bg-[#F7F8FC] dark:bg-[#0B1020] text-[#172033] dark:text-[#F8FAFC] py-16 lg:py-24"
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        <section className="max-w-3xl space-y-4">
          <div
            data-gsap="hero-stagger"
            className="text-xs font-mono uppercase tracking-[0.14em] text-[#7C3AED] dark:text-[#38BDF8]"
          >
            Resources · Help Centre
          </div>
          <h1
            data-gsap="hero-stagger"
            className="text-3xl sm:text-4xl lg:text-[44px] font-bold tracking-[-0.03em] leading-[1.1]"
          >
            {route === '/faq'
              ? 'Frequently Asked Questions'
              : route === '/support'
              ? 'MeshPilot Support & Help Centre'
              : 'How Can We Help You?'}
          </h1>
          <p
            data-gsap="hero-stagger"
            className="text-sm sm:text-base text-[#596579] dark:text-[#A7B1C5] leading-relaxed"
          >
            Browse answers across account configuration, billing workflows, report exports, DNS
            diagnostics, and security controls.
          </p>

          <div data-gsap="hero-stagger" className="relative max-w-xl pt-2">
            <Search className="w-4 h-4 text-[#8791A3] dark:text-[#75819A] absolute left-3.5 top-5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search help articles and questions..."
              className={`${MP_INPUT_CLASS} pl-10 py-3 rounded-xl`}
            />
          </div>
        </section>

        <section className="border-b border-[#E4E8F0] dark:border-[#293650] pb-3 overflow-x-auto">
          <div className="flex items-center gap-2 min-w-max">
            <button
              type="button"
              onClick={() => setSelectedTopic('All')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectedTopic === 'All'
                  ? 'bg-[#7C3AED] dark:bg-[#8B5CF6] text-white'
                  : 'text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] hover:bg-[#F0F2FA] dark:hover:bg-[#151F35]'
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
                    ? 'bg-[#7C3AED] dark:bg-[#8B5CF6] text-white'
                    : 'text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] hover:bg-[#F0F2FA] dark:hover:bg-[#151F35]'
                }`}
              >
                {topic}
              </button>
            ))}
          </div>
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-8 space-y-3">
            {filteredFaqs.length === 0 ? (
              <div className="rounded-2xl bg-white dark:bg-[#151F35] border border-[#E4E8F0] dark:border-[#293650] p-8 text-center space-y-3">
                <HelpCircle className="w-7 h-7 text-[#8791A3] dark:text-[#75819A] mx-auto" />
                <div className="text-sm font-semibold">No Matching FAQs Found</div>
                <p className="text-xs text-[#596579] dark:text-[#A7B1C5]">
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
                        ? 'bg-white dark:bg-[#151F35] border-[#7C3AED] dark:border-[#8B5CF6] shadow-[0_8px_24px_rgba(124,58,237,0.08)]'
                        : 'bg-white dark:bg-[#151F35] border-[#E4E8F0] dark:border-[#293650] hover:border-[#7C3AED]/40 dark:hover:border-[#8B5CF6]/40'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleItem(item.id)}
                      aria-expanded={isOpen}
                      className="w-full px-5 py-4 text-left flex items-start justify-between gap-4 hover:bg-[#F7F8FC] dark:hover:bg-[#1B2740] transition-colors cursor-pointer"
                    >
                      <div className="space-y-1">
                        <div className="text-[11px] font-mono text-[#7C3AED] dark:text-[#38BDF8]">
                          {item.topic}
                        </div>
                        <h2 className="text-sm font-semibold">{item.question}</h2>
                      </div>
                      {isOpen ? (
                        <ChevronUp className="w-4 h-4 text-[#7C3AED] dark:text-[#8B5CF6] shrink-0 mt-1" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-[#8791A3] dark:text-[#75819A] shrink-0 mt-1" />
                      )}
                    </button>
                    {isOpen && (
                      <div className="px-5 pb-4 pt-3 border-t border-[#E4E8F0] dark:border-[#293650] text-xs sm:text-sm text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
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
              <div className="w-9 h-9 rounded-lg bg-[#F0F2FA] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] flex items-center justify-center">
                <BookOpen className="w-4 h-4 text-[#7C3AED] dark:text-[#8B5CF6]" />
              </div>
              <h3 className="text-sm font-semibold">Technical Documentation</h3>
              <p className="text-xs text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
                Inspect scanner input rules, API endpoints, and telemetry field specifications.
              </p>
              <div className="flex flex-wrap gap-4">
                <button
                  type="button"
                  onClick={() => onNavigate('/documentation')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#7C3AED] dark:text-[#38BDF8] hover:underline cursor-pointer"
                >
                  <span>Documentation</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/guides')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] cursor-pointer"
                >
                  <span>Guides</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </MpCard>

            <div className="p-5 rounded-2xl bg-[#10182B] text-white border border-[#293650] space-y-3">
              <div className="w-9 h-9 rounded-lg bg-[#151F35] border border-[#293650] flex items-center justify-center">
                <MessageSquare className="w-4 h-4 text-[#38BDF8]" />
              </div>
              <h3 className="text-sm font-semibold text-white">Still Need Assistance?</h3>
              <p className="text-xs text-[#A7B1C5] leading-relaxed">
                Signed-in users can open support tickets inside Workspace Settings, or reach out via
                the Contact form.
              </p>
              <MpButton variant="primary" size="xs" onClick={() => onNavigate('/contact')}>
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
