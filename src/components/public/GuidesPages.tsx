import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Compass,
  FileText,
  HelpCircle,
  Loader2,
  Terminal,
} from 'lucide-react';
import { fetchPublicGuideBySlug, fetchPublicGuides } from '../../lib/cmsApiClient.ts';
import { useGsapReveal } from '../../lib/gsapAnimations.ts';
import { usePageSeo } from '../../lib/usePageSeo.ts';
import { DEFAULT_BLOG_POSTS, DEFAULT_GUIDE_ARTICLES } from '../../shared/cmsDefaults.ts';
import type { BlogPostRecord, GuideArticleRecord, GuideDiagramKey } from '../../shared/types.ts';
import { MpButton, MpCard } from '../ui/MonochromePrimitives.tsx';
import { PUBLIC_TOOL_CATALOG, type PublicRoute } from './publicTypes.ts';

function GuideDiagramSvg({ diagramKey }: { diagramKey: GuideDiagramKey }) {
  return (
    <div className="rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] p-4 overflow-x-auto">
      <svg
        viewBox="0 0 680 180"
        className="w-full min-w-[520px] h-auto"
        role="img"
        aria-label={`Technical flow diagram for ${diagramKey}`}
      >
        <defs>
          <marker
            id="mpArrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#111111" />
          </marker>
        </defs>

        {diagramKey === 'dns-records' && (
          <>
            <DiagramNode x={20} y={55} w={135} title="Domain Query" sub="example.com" />
            <DiagramArrow x1={155} y1={90} x2={205} y2={90} />
            <DiagramNode x={205} y={55} w={165} title="Zone Inspection" sub="A / AAAA / MX / TXT" highlight />
            <DiagramArrow x1={370} y1={90} x2={420} y2={90} />
            <DiagramNode x={420} y={55} w={240} title="Auth & TTL Summary" sub="SPF · _dmarc · DKIM · PTR" />
          </>
        )}

        {diagramKey === 'dns-propagation' && (
          <>
            <DiagramNode x={20} y={55} w={155} title="Zone Update" sub="New A / CNAME + TTL" />
            <DiagramArrow x1={175} y1={90} x2={230} y2={42} />
            <DiagramArrow x1={175} y1={90} x2={230} y2={90} />
            <DiagramArrow x1={175} y1={90} x2={230} y2={138} />
            <DiagramNode x={235} y={18} w={175} h={46} title="Cloudflare 1.1.1.1" sub="Resolver Cache Check" highlight />
            <DiagramNode x={235} y={67} w={175} h={46} title="Google 8.8.8.8" sub="Resolver Cache Check" highlight />
            <DiagramNode x={235} y={116} w={175} h={46} title="Quad9 9.9.9.9" sub="Resolver Cache Check" highlight />
            <DiagramArrow x1={410} y1={90} x2={465} y2={90} />
            <DiagramNode x={465} y={55} w={195} title="Convergence Matrix" sub="Compare Returned IPs" />
          </>
        )}

        {diagramKey === 'http-status' && (
          <>
            <DiagramNode x={20} y={55} w={145} title="HTTP Probe" sub="http:// & https://" />
            <DiagramArrow x1={165} y1={90} x2={215} y2={90} />
            <DiagramNode x={215} y={55} w={180} title="Origin / Edge" sub="Status 2xx / 3xx / 4xx / 5xx" highlight />
            <DiagramArrow x1={395} y1={90} x2={445} y2={90} />
            <DiagramNode x={445} y={55} w={215} title="Header & TLS Audit" sub="HSTS · CSP · Port 443 · Latency" />
          </>
        )}

        {diagramKey === 'redirects' && (
          <>
            <DiagramNode x={20} y={55} w={145} title="Incoming URL" sub="http://www.site.com" />
            <DiagramArrow x1={165} y1={90} x2={210} y2={90} />
            <DiagramNode x={210} y={55} w={145} title="Hop 1 · 301" sub="HTTPS Upgrade" highlight />
            <DiagramArrow x1={355} y1={90} x2={400} y2={90} />
            <DiagramNode x={400} y={55} w={260} title="Canonical Target · 200 OK" sub="Loop Check + Apex/WWW Match" />
          </>
        )}

        {diagramKey === 'broken-links' && (
          <>
            <DiagramNode x={20} y={55} w={155} title="Target Webpage" sub="Extract <a href>" />
            <DiagramArrow x1={175} y1={90} x2={225} y2={90} />
            <DiagramNode x={225} y={55} w={185} title="Scope Classifier" sub="Internal vs External" highlight />
            <DiagramArrow x1={410} y1={90} x2={460} y2={90} />
            <DiagramNode x={460} y={55} w={200} title="Status Breakdown" sub="200 OK · 404 · 403 · 5xx" />
          </>
        )}

        {diagramKey === 'open-ports' && (
          <>
            <DiagramNode x={20} y={55} w={155} title="Ownership Check" sub="SSRF Public IP Pinning" />
            <DiagramArrow x1={175} y1={90} x2={225} y2={90} />
            <DiagramNode x={225} y={55} w={185} title="TCP Handshake" sub="80 / 443 / Custom Ports" highlight />
            <DiagramArrow x1={410} y1={90} x2={460} y2={90} />
            <DiagramNode x={460} y={55} w={200} title="Exposure Inventory" sub="Web · Admin · DB · Filtered" />
          </>
        )}

        {diagramKey === 'tls-handshake' && (
          <>
            <DiagramNode x={20} y={55} w={145} title="TLS ClientHello" sub="Port 443 SNI" />
            <DiagramArrow x1={165} y1={90} x2={215} y2={90} />
            <DiagramNode x={215} y={55} w={195} title="Certificate & Chain" sub="SAN Match · Root CA · Expiry" highlight />
            <DiagramArrow x1={410} y1={90} x2={460} y2={90} />
            <DiagramNode x={460} y={55} w={200} title="Protocol Audit" sub="TLS 1.3 · AEAD Cipher Check" />
          </>
        )}

        {diagramKey === 'network-ping' && (
          <>
            <DiagramNode x={20} y={55} w={150} title="ICMP / Probe" sub="Public Host / IP" />
            <DiagramArrow x1={170} y1={90} x2={220} y2={90} />
            <DiagramNode x={220} y={55} w={185} title="RTT Distribution" sub="Min · Avg · Max ms" highlight />
            <DiagramArrow x1={405} y1={90} x2={455} y2={90} />
            <DiagramNode x={455} y={55} w={205} title="Jitter & Loss" sub="Spread · Stability Tier" />
          </>
        )}

        {diagramKey === 'load-waterfall' && (
          <>
            <DiagramNode x={15} y={55} w={115} title="1. DNS" sub="Lookup ms" />
            <DiagramArrow x1={130} y1={90} x2={150} y2={90} />
            <DiagramNode x={150} y={55} w={115} title="2. TCP + TLS" sub="Connect + SNI" highlight />
            <DiagramArrow x1={265} y1={90} x2={285} y2={90} />
            <DiagramNode x={285} y={55} w={135} title="3. Origin TTFB" sub="First Byte Wait" highlight />
            <DiagramArrow x1={420} y1={90} x2={440} y2={90} />
            <DiagramNode x={440} y={55} w={225} title="4. Transfer & Bottleneck" sub="Download ms + Slowest Stage" />
          </>
        )}

        {diagramKey === 'security-hygiene' && (
          <>
            <DiagramNode x={20} y={55} w={150} title="DNS + Email Auth" sub="SPF · DMARC · DKIM" />
            <DiagramArrow x1={170} y1={90} x2={220} y2={90} />
            <DiagramNode x={220} y={55} w={185} title="HTTPS + Redirects" sub="TLS 1.3 · SAN · Headers" highlight />
            <DiagramArrow x1={405} y1={90} x2={455} y2={90} />
            <DiagramNode x={455} y={55} w={205} title="Port Surface Audit" sub="Authorized TCP Hygiene" />
          </>
        )}
      </svg>
    </div>
  );
}

function DiagramNode({
  x,
  y,
  w,
  h = 70,
  title,
  sub,
  highlight = false,
}: {
  x: number;
  y: number;
  w: number;
  h?: number;
  title: string;
  sub: string;
  highlight?: boolean;
}) {
  const fill = highlight ? '#111111' : '#FFFFFF';
  const stroke = highlight ? '#000000' : '#D4D4D4';
  const titleColor = highlight ? '#FFFFFF' : '#111111';
  const subColor = highlight ? '#BBBBBB' : '#666666';
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={10} fill={fill} stroke={stroke} strokeWidth={1.2} />
      <text x={x + 12} y={y + (h < 55 ? 19 : 28)} fill={titleColor} fontSize={12} fontWeight={600}>
        {title}
      </text>
      <text
        x={x + 12}
        y={y + (h < 55 ? 36 : 49)}
        fill={subColor}
        fontSize={10.5}
        fontFamily="monospace"
      >
        {sub}
      </text>
    </g>
  );
}

function DiagramArrow({ x1, y1, x2, y2 }: { x1: number; y1: number; x2: number; y2: number }) {
  return (
    <line
      x1={x1}
      y1={y1}
      x2={x2}
      y2={y2}
      stroke="#111111"
      strokeWidth={1.5}
      markerEnd="url(#mpArrow)"
    />
  );
}

export function ResourcesHubPage({ onNavigate }: { onNavigate: (route: PublicRoute) => void }) {
  usePageSeo({
    title: 'Resources & Learning Centre – MeshPilot',
    description:
      'Access MeshPilot documentation, technical guides, blog articles, help centre FAQs, API docs, and release changelog.',
    canonicalPath: '/resources',
  });

  const pageRef = useRef<HTMLDivElement>(null);
  useGsapReveal(pageRef, []);

  const hubs: Array<{
    title: string;
    description: string;
    route: PublicRoute;
    icon: typeof BookOpen;
    cta: string;
  }> = [
    {
      title: 'Documentation',
      description: 'Complete workflow guides and output specs for all 8 diagnostic tools.',
      route: '/documentation',
      icon: BookOpen,
      cta: 'Read Documentation',
    },
    {
      title: 'Guides & Tutorials',
      description: '10 technical walkthroughs with step-by-step checklists and diagrams.',
      route: '/guides',
      icon: Compass,
      cta: 'Browse Guides',
    },
    {
      title: 'Engineering Blog',
      description: 'Deep dives on TLS hygiene, DNS migrations, redirects, and latency.',
      route: '/blog',
      icon: FileText,
      cta: 'Explore Blog',
    },
    {
      title: 'Help Centre & FAQs',
      description: 'Searchable answers on accounts, billing, quotas, DNS tools, and security.',
      route: '/help',
      icon: HelpCircle,
      cta: 'Open Help Centre',
    },
    {
      title: 'API Documentation',
      description: 'Server API routes, authentication headers, and tool request structures.',
      route: '/documentation#api',
      icon: Terminal,
      cta: 'View API Reference',
    },
    {
      title: 'Release Changelog',
      description: 'Versioned history of platform features, improvements, and security updates.',
      route: '/changelog',
      icon: FileText,
      cta: 'View Changelog',
    },
  ];

  return (
    <div ref={pageRef} className="bg-white text-[#111111] py-16 lg:py-24">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        <section className="max-w-3xl space-y-3">
          <div
            data-gsap="hero-stagger"
            className="text-xs font-mono uppercase tracking-[0.14em] text-[#666666]"
          >
            MeshPilot Learning Centre
          </div>
          <h1
            data-gsap="hero-stagger"
            className="text-3xl sm:text-4xl lg:text-[44px] font-bold tracking-[-0.03em] leading-[1.1] text-black"
          >
            Resources, Technical Guides &amp; Documentation
          </h1>
          <p
            data-gsap="hero-stagger"
            className="text-sm sm:text-base text-[#666666] leading-relaxed"
          >
            Learn how DNS resolution, TLS verification, redirect rules, TCP exposure, and latency
            diagnostics work together inside MeshPilot.
          </p>
        </section>

        <section
          data-gsap="stagger-group"
          className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5"
        >
          {hubs.map((hub) => {
            const Icon = hub.icon;
            return (
              <MpCard
                key={hub.title}
                data-gsap="stagger-item"
                interactive
                className="p-6 rounded-2xl flex flex-col justify-between space-y-4"
              >
                <div className="space-y-3">
                  <div className="w-10 h-10 rounded-lg bg-[#F7F7F7] border border-[#E5E5E5] flex items-center justify-center">
                    <Icon className="w-5 h-5 text-black" />
                  </div>
                  <h2 className="text-lg font-bold text-black">{hub.title}</h2>
                  <p className="text-xs text-[#666666] leading-relaxed">{hub.description}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate(hub.route)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-black hover:underline cursor-pointer"
                >
                  <span>{hub.cta}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </MpCard>
            );
          })}
        </section>
      </div>
    </div>
  );
}

export function GuidesPages({
  slug,
  onNavigate,
}: {
  slug?: string;
  onNavigate: (route: PublicRoute) => void;
}) {
  if (slug) {
    return <GuideDetailView slug={slug} onNavigate={onNavigate} />;
  }
  return <GuidesDirectoryView onNavigate={onNavigate} />;
}

function GuidesDirectoryView({ onNavigate }: { onNavigate: (route: PublicRoute) => void }) {
  usePageSeo({
    title: 'Guides & Tutorials – MeshPilot Learning Centre',
    description:
      'Step-by-step technical tutorials covering DNS records, propagation, HTTP status codes, redirects, broken links, open ports, TLS certificates, ping, and load time.',
    canonicalPath: '/guides',
  });

  const pageRef = useRef<HTMLDivElement>(null);
  useGsapReveal(pageRef, []);

  const [guides, setGuides] = useState<GuideArticleRecord[]>(DEFAULT_GUIDE_ARTICLES);
  const [selectedCategory, setSelectedCategory] = useState('All');

  useEffect(() => {
    let active = true;
    void fetchPublicGuides()
      .then((list) => {
        if (active && list.length > 0) setGuides(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(guides.map((g) => g.category)))],
    [guides]
  );

  const visibleGuides = useMemo(
    () =>
      selectedCategory === 'All'
        ? guides
        : guides.filter((g) => g.category === selectedCategory),
    [guides, selectedCategory]
  );

  return (
    <div ref={pageRef} className="bg-white text-[#111111] py-16 lg:py-24">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        <section className="max-w-3xl space-y-3">
          <div
            data-gsap="hero-stagger"
            className="text-xs font-mono uppercase tracking-[0.14em] text-[#666666]"
          >
            Learning Centre · Guides
          </div>
          <h1
            data-gsap="hero-stagger"
            className="text-3xl sm:text-4xl lg:text-[44px] font-bold tracking-[-0.03em] leading-[1.1] text-black"
          >
            Technical Guides &amp; Diagnostic Tutorials
          </h1>
          <p
            data-gsap="hero-stagger"
            className="text-sm sm:text-base text-[#666666] leading-relaxed"
          >
            Clear walkthroughs with workflow diagrams showing how to diagnose common DNS, HTTP,
            TLS, security exposure, and latency bottlenecks.
          </p>
        </section>

        <div className="flex flex-wrap gap-2 border-b border-[#E5E5E5] pb-3">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectedCategory === cat
                  ? 'bg-black text-white'
                  : 'text-[#666666] hover:text-black hover:bg-[#F7F7F7]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {visibleGuides.map((guide) => {
            const tool = PUBLIC_TOOL_CATALOG.find((t) => t.id === guide.relatedToolId);
            return (
              <MpCard
                key={guide.id}
                interactive
                className="p-6 rounded-2xl flex flex-col justify-between space-y-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                    <span className="text-black font-semibold">{guide.category}</span>
                    {tool && <span className="text-[#888888]">Tool: {tool.name}</span>}
                  </div>
                  <h2 className="text-lg font-bold text-black">{guide.title}</h2>
                  <p className="text-xs text-[#666666] leading-relaxed">{guide.summary}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate(`/guides/${guide.slug}` as PublicRoute)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-black hover:underline cursor-pointer"
                >
                  <span>Open Step-by-Step Guide</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </MpCard>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function GuideDetailView({
  slug,
  onNavigate,
}: {
  slug: string;
  onNavigate: (route: PublicRoute) => void;
}) {
  const pageRef = useRef<HTMLDivElement>(null);
  const localFallback = DEFAULT_GUIDE_ARTICLES.find((g) => g.slug === slug) ?? null;
  const [guide, setGuide] = useState<GuideArticleRecord | null>(localFallback);
  const [relatedPosts, setRelatedPosts] = useState<BlogPostRecord[]>([]);
  const [loading, setLoading] = useState(!localFallback);
  const [notFound, setNotFound] = useState(false);

  useGsapReveal(pageRef, [slug, loading]);

  useEffect(() => {
    let active = true;
    setNotFound(false);
    void fetchPublicGuideBySlug(slug)
      .then((res) => {
        if (!active) return;
        setGuide(res.guide);
        setRelatedPosts(res.relatedPosts);
      })
      .catch(() => {
        if (!active) return;
        const found = DEFAULT_GUIDE_ARTICLES.find((g) => g.slug === slug) ?? null;
        if (found) {
          setGuide(found);
          setRelatedPosts(
            DEFAULT_BLOG_POSTS.filter((p) => found.relatedBlogSlugs.includes(p.slug))
          );
        } else {
          setNotFound(true);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug]);

  usePageSeo({
    title: guide ? `${guide.title} – MeshPilot Guide` : 'Technical Guide – MeshPilot',
    description: guide?.summary || 'Step-by-step technical diagnostic guide from MeshPilot.',
    canonicalPath: `/guides/${slug}`,
  });

  if (loading) {
    return (
      <div className="bg-white text-[#111111] py-20">
        <div className="max-w-4xl mx-auto px-4 flex items-center gap-3 text-sm text-[#666666]">
          <Loader2 className="w-4 h-4 animate-spin text-black" />
          <span>Loading guide...</span>
        </div>
      </div>
    );
  }

  if (notFound || !guide) {
    return (
      <div className="bg-white text-[#111111] py-20 text-center space-y-4">
        <h1 className="text-2xl font-bold text-black">Guide Not Found</h1>
        <MpButton variant="primary" size="sm" onClick={() => onNavigate('/guides')}>
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Guides</span>
        </MpButton>
      </div>
    );
  }

  const relatedTool = PUBLIC_TOOL_CATALOG.find((t) => t.id === guide.relatedToolId);

  return (
    <div ref={pageRef} className="bg-white text-[#111111] py-16 lg:py-24">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => onNavigate('/guides')}
            className="inline-flex items-center gap-1.5 text-xs font-mono text-[#666666] hover:text-black cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>All Guides &amp; Tutorials</span>
          </button>
          <div
            data-gsap="hero-stagger"
            className="text-xs font-mono uppercase tracking-wider text-[#666666]"
          >
            {guide.category}
          </div>
          <h1
            data-gsap="hero-stagger"
            className="text-3xl sm:text-4xl font-bold tracking-tight text-black"
          >
            {guide.title}
          </h1>
          <p data-gsap="hero-stagger" className="text-base text-[#555555] leading-relaxed">
            {guide.summary}
          </p>
        </div>

        {/* Visual Technical Architecture Diagram */}
        <section data-gsap="fade-up" className="space-y-2">
          <div className="text-xs font-mono uppercase tracking-wider text-[#888888]">
            Diagnostic Workflow Diagram
          </div>
          <GuideDiagramSvg diagramKey={guide.diagramKey} />
        </section>

        {/* Guide Sections */}
        <div className="space-y-6">
          {guide.sections.map((section) => (
            <MpCard key={section.heading} data-gsap="fade-up" className="p-6 sm:p-8 space-y-3 rounded-2xl">
              <h2 className="text-lg font-bold text-black">{section.heading}</h2>
              <p className="text-sm text-[#444444] leading-relaxed">{section.body}</p>
              {section.steps && section.steps.length > 0 && (
                <ol className="space-y-2.5 pt-2">
                  {section.steps.map((step, idx) => (
                    <li key={idx} className="flex items-start gap-3 text-sm text-[#333333]">
                      <span className="w-6 h-6 rounded-md bg-[#F7F7F7] border border-[#E5E5E5] text-black font-mono font-semibold text-xs flex items-center justify-center shrink-0 tabular-nums">
                        {idx + 1}
                      </span>
                      <span className="leading-relaxed">{step}</span>
                    </li>
                  ))}
                </ol>
              )}
            </MpCard>
          ))}
        </div>

        {/* Related Tool + Blog Articles */}
        <div data-gsap="fade-up" className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {relatedTool && (
            <div className="p-6 rounded-2xl bg-black text-white space-y-3">
              <div className="text-xs font-mono text-[#AAAAAA] uppercase tracking-wider">
                Corresponding Scanner
              </div>
              <h3 className="text-base font-bold text-white">{relatedTool.name}</h3>
              <p className="text-xs text-[#CCCCCC] leading-relaxed">{relatedTool.tagline}</p>
              <div className="flex flex-wrap gap-3 pt-1">
                <MpButton
                  variant="inverted"
                  size="xs"
                  onClick={() => onNavigate('/dashboard')}
                >
                  <span>Open Dashboard Scanner</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </MpButton>
                <button
                  type="button"
                  onClick={() => onNavigate('/documentation')}
                  className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-[#1C1C1C] hover:bg-[#2A2A2A] text-white border border-[#333333] cursor-pointer"
                >
                  Read Docs
                </button>
              </div>
            </div>
          )}

          {relatedPosts.length > 0 && (
            <MpCard soft className="p-6 rounded-2xl space-y-3">
              <div className="text-xs font-mono text-[#666666] uppercase tracking-wider">
                Related Blog Reading
              </div>
              <div className="space-y-3">
                {relatedPosts.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onNavigate(`/blog/${p.slug}` as PublicRoute)}
                    className="block w-full text-left p-3.5 rounded-lg bg-white border border-[#E5E5E5] hover:border-black transition-colors cursor-pointer"
                  >
                    <div className="text-xs font-semibold text-black">{p.title}</div>
                    <div className="text-[11px] text-[#666666] mt-1">{p.category}</div>
                  </button>
                ))}
              </div>
            </MpCard>
          )}
        </div>
      </div>
    </div>
  );
}
