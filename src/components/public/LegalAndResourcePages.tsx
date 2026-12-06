import React, { useEffect, useRef, useState } from 'react';
import { FileText, Shield } from 'lucide-react';
import { fetchPublicLegalDocument } from '../../lib/cmsApiClient.ts';
import { useGsapReveal } from '../../lib/gsapAnimations.ts';
import { usePageSeo } from '../../lib/usePageSeo.ts';
import { DEFAULT_LEGAL_DOCUMENTS } from '../../shared/cmsDefaults.ts';
import type { LegalDocumentRecord, LegalDocumentSlug } from '../../shared/types.ts';
import { MpCard } from '../ui/MonochromePrimitives.tsx';
import type { PublicRoute } from './publicTypes.ts';

interface LegalAndResourcePagesProps {
  route: '/privacy' | '/terms' | '/cookies' | '/acceptable-use' | '/data-processing';
  onNavigate: (route: PublicRoute) => void;
}

const SLUG_MAP: Record<LegalAndResourcePagesProps['route'], LegalDocumentSlug> = {
  '/privacy': 'privacy',
  '/terms': 'terms',
  '/cookies': 'cookies',
  '/acceptable-use': 'acceptable-use',
  '/data-processing': 'data-processing',
};

const LEGAL_NAV_LINKS: Array<{ route: LegalAndResourcePagesProps['route']; label: string }> = [
  { route: '/privacy', label: 'Privacy Policy' },
  { route: '/terms', label: 'Terms of Service' },
  { route: '/cookies', label: 'Cookie Policy' },
  { route: '/acceptable-use', label: 'Acceptable Use' },
  { route: '/data-processing', label: 'Data Processing' },
];

export function LegalAndResourcePages({ route, onNavigate }: LegalAndResourcePagesProps) {
  const pageRef = useRef<HTMLDivElement>(null);
  useGsapReveal(pageRef, [route]);

  const slug = SLUG_MAP[route];
  const [doc, setDoc] = useState<LegalDocumentRecord>(DEFAULT_LEGAL_DOCUMENTS[slug]);

  useEffect(() => {
    setDoc(DEFAULT_LEGAL_DOCUMENTS[slug]);
    let active = true;
    void fetchPublicLegalDocument(slug)
      .then((liveDoc) => {
        if (active) setDoc(liveDoc);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [slug]);

  usePageSeo({
    title: `${doc.title} – MeshPilot Legal & Policies`,
    description: doc.subtitle,
    canonicalPath: route,
  });

  return (
    <div ref={pageRef} className="bg-white text-[#111111] py-16 lg:py-24">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        {/* Cross-Links */}
        <nav
          aria-label="Legal documents navigation"
          className="flex flex-wrap gap-2 border-b border-[#E5E5E5] pb-4 text-xs"
        >
          {LEGAL_NAV_LINKS.map((item) => {
            const active = item.route === route;
            return (
              <button
                key={item.route}
                type="button"
                onClick={() => onNavigate(item.route)}
                className={`px-3.5 py-1.5 rounded-lg font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-black text-white'
                    : 'text-[#666666] hover:text-black hover:bg-[#F7F7F7]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Header */}
        <header className="space-y-3 border-b border-[#E5E5E5] pb-6">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
            <span className="uppercase tracking-wider text-black inline-flex items-center gap-1.5 font-semibold">
              <FileText className="w-3.5 h-3.5" />
              Legal Documentation
            </span>
            <span className="text-[#666666]">Last Updated: {doc.lastUpdated}</span>
          </div>
          <h1
            data-gsap="hero-stagger"
            className="text-3xl sm:text-4xl font-bold tracking-tight text-black"
          >
            {doc.title}
          </h1>
          <p data-gsap="hero-stagger" className="text-sm text-[#555555] leading-relaxed">
            {doc.subtitle}
          </p>
          {doc.draftNotice && (
            <div className="p-3.5 rounded-lg bg-[#F7F7F7] border border-[#CCCCCC] text-xs font-mono text-[#333333] inline-flex items-center gap-2">
              <Shield className="w-3.5 h-3.5 shrink-0 text-black" />
              <span>{doc.draftNotice}</span>
            </div>
          )}
        </header>

        {/* Sections */}
        <div className="space-y-5 text-sm text-[#333333] leading-relaxed">
          {doc.sections.map((section) => (
            <MpCard key={section.heading} className="p-6 space-y-2.5">
              <h2 className="text-base font-semibold text-black">{section.heading}</h2>
              <p className="text-[#444444] leading-relaxed whitespace-pre-wrap">{section.body}</p>
            </MpCard>
          ))}
        </div>

        <footer className="pt-4 border-t border-[#E5E5E5] flex flex-wrap items-center justify-between gap-4 text-xs text-[#666666]">
          <span>Questions regarding platform terms or data handling?</span>
          <div className="flex gap-4">
            <button
              type="button"
              onClick={() => onNavigate('/security')}
              className="text-black hover:underline font-semibold cursor-pointer"
            >
              Security Center
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/contact')}
              className="text-black hover:underline font-semibold cursor-pointer"
            >
              Contact Us
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
