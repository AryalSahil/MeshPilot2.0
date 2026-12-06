import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Loader2,
  Mail,
  Search,
  Sparkles,
} from 'lucide-react';
import {
  fetchPublicBlogPostBySlug,
  fetchPublicBlogPosts,
  subscribeNewsletter,
} from '../../lib/cmsApiClient.ts';
import { useGsapReveal } from '../../lib/gsapAnimations.ts';
import { usePageSeo } from '../../lib/usePageSeo.ts';
import { BLOG_CATEGORIES, DEFAULT_BLOG_POSTS } from '../../shared/cmsDefaults.ts';
import type { BlogCategory, BlogPostRecord } from '../../shared/types.ts';
import {
  MP_INPUT_CLASS,
  MpBadge,
  MpButton,
  MpCard,
  MpSkeleton,
} from '../ui/MonochromePrimitives.tsx';
import type { PublicRoute } from './publicTypes.ts';

interface BlogPagesProps {
  slug?: string;
  initialCategory?: string;
  onNavigate: (route: PublicRoute) => void;
}

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');
}

function renderInlineFormatting(text: string): React.ReactNode[] {
  const segments = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return segments.map((seg, idx) => {
    if (seg.startsWith('`') && seg.endsWith('`') && seg.length > 2) {
      return (
        <code
          key={idx}
          className="px-1.5 py-0.5 mx-0.5 rounded bg-[#F0F2FA] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] font-mono text-xs text-[#7C3AED] dark:text-[#38BDF8]"
        >
          {seg.slice(1, -1)}
        </code>
      );
    }
    if (seg.startsWith('**') && seg.endsWith('**') && seg.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-[#172033] dark:text-[#F8FAFC]">
          {seg.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{seg}</React.Fragment>;
  });
}

function parseArticleContent(content: string): {
  headings: Array<{ id: string; text: string }>;
  blocks: Array<
    | { type: 'heading'; id: string; text: string }
    | { type: 'list'; items: string[] }
    | { type: 'paragraph'; text: string }
  >;
} {
  const lines = content.split(/\r?\n/);
  const headings: Array<{ id: string; text: string }> = [];
  const blocks: Array<
    | { type: 'heading'; id: string; text: string }
    | { type: 'list'; items: string[] }
    | { type: 'paragraph'; text: string }
  > = [];

  let listBuffer: string[] = [];
  let paraBuffer: string[] = [];

  const flushParagraph = () => {
    if (paraBuffer.length > 0) {
      blocks.push({ type: 'paragraph', text: paraBuffer.join(' ') });
      paraBuffer = [];
    }
  };
  const flushList = () => {
    if (listBuffer.length > 0) {
      blocks.push({ type: 'list', items: listBuffer });
      listBuffer = [];
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushParagraph();
      flushList();
      continue;
    }
    if (line.startsWith('## ')) {
      flushParagraph();
      flushList();
      const text = line.slice(3).trim();
      const id = slugifyHeading(text);
      headings.push({ id, text });
      blocks.push({ type: 'heading', id, text });
      continue;
    }
    if (line.startsWith('- ')) {
      flushParagraph();
      listBuffer.push(line.slice(2).trim());
      continue;
    }
    flushList();
    paraBuffer.push(line);
  }
  flushParagraph();
  flushList();

  return { headings, blocks };
}

function formatDateLabel(iso?: string): string {
  if (!iso) return 'Recent';
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return iso;
  return new Date(parsed).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function BlogPages({ slug, initialCategory, onNavigate }: BlogPagesProps) {
  if (slug) {
    return <BlogDetailView slug={slug} onNavigate={onNavigate} />;
  }
  return <BlogIndexView initialCategory={initialCategory} onNavigate={onNavigate} />;
}

function BlogDetailView({
  slug,
  onNavigate,
}: {
  slug: string;
  onNavigate: (route: PublicRoute) => void;
}) {
  const pageRef = useRef<HTMLDivElement>(null);
  const fallbackPost = DEFAULT_BLOG_POSTS.find((p) => p.slug === slug) ?? null;
  const [post, setPost] = useState<BlogPostRecord | null>(fallbackPost);
  const [related, setRelated] = useState<BlogPostRecord[]>([]);
  const [loading, setLoading] = useState(!fallbackPost);
  const [notFound, setNotFound] = useState(false);

  useGsapReveal(pageRef, [slug, loading]);

  useEffect(() => {
    let active = true;
    setNotFound(false);
    setLoading(!DEFAULT_BLOG_POSTS.some((p) => p.slug === slug));
    void fetchPublicBlogPostBySlug(slug)
      .then((res) => {
        if (!active) return;
        setPost(res.post);
        setRelated(res.related);
        setNotFound(false);
      })
      .catch(() => {
        if (!active) return;
        const local = DEFAULT_BLOG_POSTS.find((p) => p.slug === slug) ?? null;
        if (local) {
          setPost(local);
          setRelated(DEFAULT_BLOG_POSTS.filter((p) => p.slug !== slug).slice(0, 3));
        } else {
          setPost(null);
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

  const jsonLd = useMemo(() => {
    if (!post) return null;
    return {
      '@context': 'https://schema.org',
      '@type': 'BlogPosting',
      headline: post.seoTitle || post.title,
      description: post.seoDescription || post.excerpt,
      author: {
        '@type': 'Organization',
        name: post.authorName || 'MeshPilot Editorial Team',
      },
      datePublished: post.publishedAt || post.createdAt,
      dateModified: post.updatedAt,
      articleSection: post.category,
    };
  }, [post]);

  usePageSeo({
    title: post ? post.seoTitle || `${post.title} – MeshPilot Blog` : 'Article – MeshPilot Blog',
    description:
      post?.seoDescription ||
      post?.excerpt ||
      'Technical guides on DNS, TLS certificates, website availability, and security diagnostics.',
    canonicalPath: `/blog/${slug}`,
    ogType: 'article',
    ...(post?.coverImageUrl ? { imageUrl: post.coverImageUrl } : {}),
    jsonLd,
  });

  const parsed = useMemo(
    () => (post ? parseArticleContent(post.content) : { headings: [], blocks: [] }),
    [post]
  );

  if (loading) {
    return (
      <div className="bg-[#F7F8FC] dark:bg-[#0B1020] text-[#172033] dark:text-[#F8FAFC] py-20">
        <div className="max-w-4xl mx-auto px-4 flex items-center gap-3 text-sm text-[#596579] dark:text-[#A7B1C5]">
          <Loader2 className="w-4 h-4 animate-spin text-[#7C3AED] dark:text-[#8B5CF6]" />
          <span>Loading article...</span>
        </div>
      </div>
    );
  }

  if (notFound || !post) {
    return (
      <div className="bg-[#F7F8FC] dark:bg-[#0B1020] text-[#172033] dark:text-[#F8FAFC] py-20">
        <div className="max-w-3xl mx-auto px-4 text-center space-y-5">
          <h1 className="text-2xl font-bold">Article Not Found</h1>
          <p className="text-sm text-[#596579] dark:text-[#A7B1C5]">
            The requested article is unavailable, unpublished, or the URL slug changed.
          </p>
          <MpButton variant="primary" size="sm" onClick={() => onNavigate('/blog')}>
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to All Articles</span>
          </MpButton>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={pageRef}
      className="bg-[#F7F8FC] dark:bg-[#0B1020] text-[#172033] dark:text-[#F8FAFC] py-16 lg:py-24"
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        <div className="space-y-4 max-w-4xl">
          <button
            type="button"
            onClick={() => onNavigate('/blog')}
            className="inline-flex items-center gap-1.5 text-xs font-mono text-[#596579] dark:text-[#A7B1C5] hover:text-[#7C3AED] dark:hover:text-[#38BDF8] cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>MeshPilot Blog</span>
          </button>

          <div
            data-gsap="hero-stagger"
            className="flex flex-wrap items-center gap-3 text-xs font-mono text-[#596579] dark:text-[#A7B1C5]"
          >
            <button
              type="button"
              onClick={() =>
                onNavigate(`/blog/category/${encodeURIComponent(post.category)}` as PublicRoute)
              }
              className="text-[#7C3AED] dark:text-[#38BDF8] hover:underline font-semibold cursor-pointer"
            >
              {post.category}
            </button>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5" />
              {formatDateLabel(post.publishedAt || post.createdAt)}
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 tabular-nums">
              <Clock className="w-3.5 h-3.5" />
              {post.readMinutes} min read
            </span>
          </div>

          <h1
            data-gsap="hero-stagger"
            className="text-3xl sm:text-4xl font-bold tracking-[-0.025em] leading-tight"
          >
            {post.title}
          </h1>
          <p data-gsap="hero-stagger" className="text-base text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
            {post.excerpt}
          </p>
          <div data-gsap="hero-stagger" className="text-xs font-mono text-[#8791A3] dark:text-[#75819A]">
            By {post.authorName}
          </div>
        </div>

        {post.coverImageUrl && (
          <div className="max-w-4xl rounded-2xl overflow-hidden border border-[#E4E8F0] dark:border-[#293650] bg-[#10182B]">
            <img
              src={post.coverImageUrl}
              alt={post.title}
              className="w-full max-h-[420px] object-cover"
            />
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <MpCard className="lg:col-span-8 space-y-6 rounded-2xl p-6 sm:p-8">
            {parsed.blocks.map((block, idx) => {
              if (block.type === 'heading') {
                return (
                  <h2
                    key={`${block.id}-${idx}`}
                    id={block.id}
                    className="text-xl font-bold text-[#172033] dark:text-[#F8FAFC] pt-4 border-t border-[#E4E8F0] dark:border-[#293650] first:border-t-0 first:pt-0 scroll-mt-24"
                  >
                    {block.text}
                  </h2>
                );
              }
              if (block.type === 'list') {
                return (
                  <ul
                    key={idx}
                    className="space-y-2 text-sm text-[#596579] dark:text-[#A7B1C5] list-disc pl-5 leading-relaxed"
                  >
                    {block.items.map((item, liIdx) => (
                      <li key={liIdx}>{renderInlineFormatting(item)}</li>
                    ))}
                  </ul>
                );
              }
              return (
                <p
                  key={idx}
                  className="text-sm sm:text-base text-[#596579] dark:text-[#A7B1C5] leading-relaxed"
                >
                  {renderInlineFormatting(block.text)}
                </p>
              );
            })}

            {post.tags.length > 0 && (
              <div className="pt-4 border-t border-[#E4E8F0] dark:border-[#293650] flex flex-wrap items-center gap-3 text-xs font-mono text-[#596579] dark:text-[#A7B1C5]">
                <span>Topics:</span>
                {post.tags.map((tag, idx) => (
                  <React.Fragment key={tag}>
                    {idx > 0 && <span aria-hidden="true">·</span>}
                    <span className="text-[#172033] dark:text-[#F8FAFC]">#{tag}</span>
                  </React.Fragment>
                ))}
              </div>
            )}
          </MpCard>

          <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-24">
            {parsed.headings.length > 0 && (
              <div className="p-5 rounded-2xl bg-white dark:bg-[#151F35] border border-[#E4E8F0] dark:border-[#293650] space-y-3">
                <div className="text-xs font-mono uppercase tracking-wider text-[#8791A3] dark:text-[#75819A]">
                  In This Article
                </div>
                <nav className="space-y-2 text-xs">
                  {parsed.headings.map((h) => (
                    <a
                      key={h.id}
                      href={`#${h.id}`}
                      className="block text-[#596579] dark:text-[#A7B1C5] hover:text-[#7C3AED] dark:hover:text-[#38BDF8] transition-colors"
                    >
                      {h.text}
                    </a>
                  ))}
                </nav>
              </div>
            )}

            <div className="p-5 rounded-2xl bg-[#10182B] text-white border border-[#293650] space-y-3">
              <div className="text-xs font-mono text-[#38BDF8] uppercase tracking-wider">
                MeshPilot Workspace
              </div>
              <h3 className="text-base font-bold text-white">
                Run These Checks Against Your Domains
              </h3>
              <p className="text-xs text-[#A7B1C5] leading-relaxed">
                Inspect live DNS records, TLS certificates, redirect chains, and page load timings
                inside an authenticated dashboard.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('/features')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#8B5CF6] hover:text-[#38BDF8] transition-colors cursor-pointer"
              >
                <span>Explore Platform Diagnostics</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </aside>
        </div>

        {related.length > 0 && (
          <section
            data-gsap="fade-up"
            className="space-y-5 pt-6 border-t border-[#E4E8F0] dark:border-[#293650]"
          >
            <h2 className="text-lg font-bold">Related Articles</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {related.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(`/blog/${item.slug}` as PublicRoute)}
                  className="text-left p-5 rounded-xl bg-white dark:bg-[#151F35] border border-[#E4E8F0] dark:border-[#293650] hover:border-[#7C3AED] dark:hover:border-[#8B5CF6] transition-colors space-y-2.5 cursor-pointer"
                >
                  <div className="text-[11px] font-mono text-[#7C3AED] dark:text-[#38BDF8]">
                    {item.category}
                  </div>
                  <h3 className="text-sm font-semibold leading-snug">{item.title}</h3>
                  <p className="text-xs text-[#596579] dark:text-[#A7B1C5] line-clamp-2">
                    {item.excerpt}
                  </p>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

function BlogIndexView({
  initialCategory,
  onNavigate,
}: {
  initialCategory?: string;
  onNavigate: (route: PublicRoute) => void;
}) {
  const pageRef = useRef<HTMLDivElement>(null);
  useGsapReveal(pageRef, [initialCategory]);

  const [selectedCategory, setSelectedCategory] = useState<string>(initialCategory || '');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [posts, setPosts] = useState<BlogPostRecord[]>(DEFAULT_BLOG_POSTS);
  const [featured, setFeatured] = useState<BlogPostRecord | null>(
    DEFAULT_BLOG_POSTS.find((p) => p.featured) ?? DEFAULT_BLOG_POSTS[0] ?? null
  );
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);

  const [newsletterEmail, setNewsletterEmail] = useState('');
  const [newsletterHp, setNewsletterHp] = useState('');
  const [subscribing, setSubscribing] = useState(false);
  const [newsletterMessage, setNewsletterMessage] = useState<string | null>(null);
  const [newsletterError, setNewsletterError] = useState<string | null>(null);

  useEffect(() => {
    setSelectedCategory(initialCategory || '');
    setPage(1);
  }, [initialCategory]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void fetchPublicBlogPosts({
      ...(selectedCategory ? { category: selectedCategory } : {}),
      ...(search.trim() ? { search: search.trim() } : {}),
      page,
      limit: 6,
    })
      .then((res) => {
        if (!active) return;
        setPosts(res.items);
        setFeatured(res.featured);
        setTotalPages(res.totalPages);
      })
      .catch(() => {
        if (!active) return;
        const filtered = DEFAULT_BLOG_POSTS.filter((p) => {
          if (selectedCategory && p.category.toLowerCase() !== selectedCategory.toLowerCase()) {
            return false;
          }
          if (search.trim()) {
            const q = search.trim().toLowerCase();
            return (
              p.title.toLowerCase().includes(q) ||
              p.excerpt.toLowerCase().includes(q) ||
              p.tags.some((t) => t.toLowerCase().includes(q))
            );
          }
          return true;
        });
        setPosts(filtered);
        setTotalPages(1);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedCategory, search, page]);

  usePageSeo({
    title: selectedCategory
      ? `${selectedCategory} – MeshPilot Blog`
      : 'Blog & Insights – MeshPilot Website Monitoring & Security',
    description:
      'Practical engineering articles on DNS diagnostics, TLS certificate hygiene, HTTP redirects, network latency, and website reliability.',
    canonicalPath: selectedCategory
      ? `/blog/category/${encodeURIComponent(selectedCategory)}`
      : '/blog',
  });

  const handleSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    setNewsletterError(null);
    setNewsletterMessage(null);
    if (!newsletterEmail.trim() || !newsletterEmail.includes('@')) {
      setNewsletterError('Please enter a valid email address.');
      return;
    }
    setSubscribing(true);
    try {
      const res = await subscribeNewsletter({
        email: newsletterEmail.trim(),
        source: 'blog_page',
        website_hp: newsletterHp,
      });
      setNewsletterMessage(res.message);
      setNewsletterEmail('');
    } catch (err) {
      setNewsletterError(err instanceof Error ? err.message : 'Subscription failed.');
    } finally {
      setSubscribing(false);
    }
  };

  const handleCategorySelect = (cat: string) => {
    setPage(1);
    if (!cat) {
      setSelectedCategory('');
      onNavigate('/blog');
    } else {
      setSelectedCategory(cat);
      onNavigate(`/blog/category/${encodeURIComponent(cat)}` as PublicRoute);
    }
  };

  return (
    <div
      ref={pageRef}
      className="bg-[#F7F8FC] dark:bg-[#0B1020] text-[#172033] dark:text-[#F8FAFC] py-16 lg:py-24"
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        <section className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="max-w-2xl space-y-3">
            <div
              data-gsap="hero-stagger"
              className="text-xs font-mono uppercase tracking-[0.14em] text-[#7C3AED] dark:text-[#38BDF8]"
            >
              Resources · Editorial
            </div>
            <h1
              data-gsap="hero-stagger"
              className="text-3xl sm:text-4xl lg:text-[44px] font-bold tracking-[-0.03em] leading-[1.1]"
            >
              MeshPilot Engineering &amp; Security Blog
            </h1>
            <p
              data-gsap="hero-stagger"
              className="text-sm sm:text-base text-[#596579] dark:text-[#A7B1C5] leading-relaxed"
            >
              Practical field guides on DNS diagnostics, TLS certificates, HTTP status hygiene, and
              network latency analysis.
            </p>
          </div>
          <div data-gsap="hero-stagger" className="relative w-full md:w-72 shrink-0">
            <Search className="w-4 h-4 text-[#8791A3] dark:text-[#75819A] absolute left-3 top-3" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search articles..."
              className={`${MP_INPUT_CLASS} pl-9 py-2.5 text-xs`}
            />
          </div>
        </section>

        {featured && !selectedCategory && !search.trim() && (
          <section
            data-gsap="fade-up"
            className="rounded-2xl bg-[#10182B] text-white border border-[#293650] p-6 sm:p-8 flex flex-col lg:flex-row gap-6 items-start justify-between shadow-[0_20px_50px_rgba(11,16,32,0.22)]"
          >
            <div className="space-y-3 max-w-3xl">
              <div className="inline-flex items-center gap-2 text-xs font-mono text-[#38BDF8]">
                <Sparkles className="w-3.5 h-3.5 text-[#8B5CF6]" />
                <span>Featured · {featured.category}</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold text-white leading-snug">
                {featured.title}
              </h2>
              <p className="text-sm text-[#A7B1C5] leading-relaxed">{featured.excerpt}</p>
              <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-[#75819A]">
                <span>{featured.authorName}</span>
                <span>·</span>
                <span>{formatDateLabel(featured.publishedAt || featured.createdAt)}</span>
                <span>·</span>
                <span className="tabular-nums">{featured.readMinutes} min read</span>
              </div>
            </div>
            <MpButton
              variant="primary"
              size="sm"
              onClick={() => onNavigate(`/blog/${featured.slug}` as PublicRoute)}
            >
              <span>Read Featured Article</span>
              <ArrowRight className="w-4 h-4" />
            </MpButton>
          </section>
        )}

        <section className="border-b border-[#E4E8F0] dark:border-[#293650] pb-3 overflow-x-auto">
          <div className="flex items-center gap-2 min-w-max">
            <button
              type="button"
              onClick={() => handleCategorySelect('')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                !selectedCategory
                  ? 'bg-[#7C3AED] dark:bg-[#8B5CF6] text-white'
                  : 'text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] hover:bg-[#F0F2FA] dark:hover:bg-[#151F35]'
              }`}
            >
              All Topics
            </button>
            {BLOG_CATEGORIES.map((cat: BlogCategory) => {
              const active = selectedCategory.toLowerCase() === cat.toLowerCase();
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => handleCategorySelect(cat)}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#7C3AED] dark:bg-[#8B5CF6] text-white'
                      : 'text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] hover:bg-[#F0F2FA] dark:hover:bg-[#151F35]'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        </section>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {Array.from({ length: 3 }).map((_, idx) => (
              <MpSkeleton key={idx} className="h-56 rounded-2xl" />
            ))}
          </div>
        ) : posts.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-[#151F35] border border-[#E4E8F0] dark:border-[#293650] p-10 text-center space-y-3">
            <BookOpen className="w-8 h-8 text-[#8791A3] dark:text-[#75819A] mx-auto" />
            <h2 className="text-base font-semibold">No Matching Articles</h2>
            <p className="text-xs text-[#596579] dark:text-[#A7B1C5]">
              Try clearing your search filter or switching to another topic category.
            </p>
            <MpButton
              variant="outline"
              size="sm"
              onClick={() => {
                setSearch('');
                handleCategorySelect('');
              }}
            >
              View All Articles
            </MpButton>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {posts.map((post) => (
              <MpCard
                key={post.id}
                interactive
                className="p-6 flex flex-col justify-between space-y-4 rounded-2xl"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                    <MpBadge tone="accent">{post.category}</MpBadge>
                    <span className="text-[#8791A3] dark:text-[#75819A] tabular-nums">
                      {post.readMinutes} min
                    </span>
                  </div>
                  <h2 className="text-lg font-bold leading-snug">{post.title}</h2>
                  <p className="text-xs text-[#596579] dark:text-[#A7B1C5] leading-relaxed line-clamp-3">
                    {post.excerpt}
                  </p>
                </div>

                <div className="pt-3 border-t border-[#E4E8F0] dark:border-[#293650] flex items-center justify-between gap-3 text-xs">
                  <span className="font-mono text-[#8791A3] dark:text-[#75819A]">
                    {formatDateLabel(post.publishedAt || post.createdAt)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate(`/blog/${post.slug}` as PublicRoute)}
                    className="inline-flex items-center gap-1 font-semibold text-[#7C3AED] dark:text-[#38BDF8] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>Read Article</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </MpCard>
            ))}
          </div>
        )}

        {totalPages > 1 && (
          <div className="flex items-center justify-center gap-3 text-xs">
            <MpButton
              variant="outline"
              size="xs"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </MpButton>
            <span className="font-mono text-[#596579] dark:text-[#A7B1C5] tabular-nums">
              Page {page} of {totalPages}
            </span>
            <MpButton
              variant="outline"
              size="xs"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next
            </MpButton>
          </div>
        )}

        <section
          data-gsap="fade-up"
          className="rounded-2xl bg-white dark:bg-[#151F35] border border-[#E4E8F0] dark:border-[#293650] p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6"
        >
          <div className="space-y-1.5 max-w-xl">
            <div className="inline-flex items-center gap-2 text-xs font-mono text-[#7C3AED] dark:text-[#38BDF8]">
              <Mail className="w-3.5 h-3.5" />
              <span>Release Notes &amp; Diagnostics Digest</span>
            </div>
            <h2 className="text-lg font-bold">Subscribe to MeshPilot Updates</h2>
            <p className="text-xs text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
              Receive occasional technical notes when we publish new diagnostic guides, security
              checklists, or changelog updates.
            </p>
          </div>

          <form onSubmit={handleSubscribe} noValidate className="w-full lg:w-auto space-y-2">
            <div className="hidden" aria-hidden="true">
              <label htmlFor="nl-hp">Leave empty</label>
              <input
                id="nl-hp"
                type="text"
                tabIndex={-1}
                value={newsletterHp}
                onChange={(e) => setNewsletterHp(e.target.value)}
              />
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="email"
                required
                value={newsletterEmail}
                onChange={(e) => setNewsletterEmail(e.target.value)}
                placeholder="you@domain.com"
                className={`${MP_INPUT_CLASS} text-xs sm:min-w-[240px]`}
              />
              <MpButton
                type="submit"
                variant="primary"
                size="sm"
                loading={subscribing}
                disabled={subscribing}
              >
                <span>Subscribe</span>
              </MpButton>
            </div>
            {newsletterMessage && (
              <div className="text-xs text-emerald-700 dark:text-emerald-300 font-medium flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{newsletterMessage}</span>
              </div>
            )}
            {newsletterError && (
              <div className="text-xs text-rose-600 dark:text-rose-400 font-medium">
                {newsletterError}
              </div>
            )}
          </form>
        </section>
      </div>
    </div>
  );
}
