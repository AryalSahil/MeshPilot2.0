import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  Download,
  Edit3,
  FileText,
  Handshake,
  HelpCircle,
  History,
  ImagePlus,
  Mail,
  Newspaper,
  Plus,
  RefreshCw,
  Scale,
  ShieldAlert,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { updateAdminContactStatusApi } from '../../lib/adminApiClient.ts';
import {
  type AdminCmsOverviewResponse,
  deleteAdminBlogPost,
  deleteAdminChangelog,
  deleteAdminFaq,
  deleteAdminGuide,
  deleteAdminJobListing,
  deleteAdminNewsletterSubscriber,
  downloadAdminCmsFile,
  fetchAdminCmsOverview,
  saveAdminBlogPost,
  saveAdminChangelog,
  saveAdminFaq,
  saveAdminGuide,
  saveAdminJobListing,
  saveAdminPartnerAccount,
  updateAdminJobApplication,
  updateAdminLegalDocument,
  updateAdminPartnerApplication,
  updateAdminSecurityReport,
  uploadAdminCmsMedia,
} from '../../lib/cmsApiClient.ts';
import {
  ALL_CMS_PERMISSIONS,
  BLOG_CATEGORIES,
  CONTACT_INQUIRY_CATEGORIES,
  FAQ_TOPICS,
} from '../../shared/cmsDefaults.ts';
import type {
  AdminSessionInfo,
  BlogCategory,
  BlogPostRecord,
  BlogPostStatus,
  ChangelogCategory,
  ChangelogEntryRecord,
  CmsPermissionKey,
  ContactSubmission,
  FaqItemRecord,
  FaqTopic,
  GuideArticleRecord,
  GuideDiagramKey,
  JobApplicationRecord,
  JobApplicationStatus,
  JobListingRecord,
  JobListingStatus,
  LegalDocumentRecord,
  LegalDocumentSlug,
  PartnerAccountRecord,
  PartnerApplicationRecord,
  PartnerApplicationStatus,
  ScanToolId,
  SecurityReportRecord,
  SecurityReportSeverity,
  SecurityReportStatus,
} from '../../shared/types.ts';
import {
  MP_INPUT_CLASS,
  MP_SELECT_CLASS,
  MpBadge,
  MpButton,
  MpCard,
  MpSkeleton,
} from '../ui/MonochromePrimitives.tsx';
import { AdminEmptyState, ConfirmationModal, formatDateTime } from './adminUi.tsx';

interface AdminCmsViewsProps {
  session: AdminSessionInfo;
  onToast: (tone: 'success' | 'error', msg: string) => void;
}

const LEGAL_SLUGS: Array<{ slug: LegalDocumentSlug; label: string }> = [
  { slug: 'privacy', label: 'Privacy Policy' },
  { slug: 'terms', label: 'Terms & Conditions' },
  { slug: 'cookies', label: 'Cookie Policy' },
  { slug: 'acceptable-use', label: 'Acceptable Use' },
  { slug: 'data-processing', label: 'Data Processing' },
];

const DIAGRAM_KEYS: GuideDiagramKey[] = [
  'dns-records',
  'dns-propagation',
  'http-status',
  'redirects',
  'broken-links',
  'open-ports',
  'tls-handshake',
  'network-ping',
  'load-waterfall',
  'security-hygiene',
];

const TOOL_IDS: ScanToolId[] = [
  'dns',
  'status',
  'redirect',
  'brokenlink',
  'openport',
  'tls',
  'ping',
  'loadtime',
];

function tabIcon(key: CmsPermissionKey) {
  const cls = 'w-3.5 h-3.5 shrink-0';
  switch (key) {
    case 'blog':
      return <Newspaper className={cls} />;
    case 'guides':
      return <FileText className={cls} />;
    case 'help':
      return <HelpCircle className={cls} />;
    case 'changelog':
      return <History className={cls} />;
    case 'legal':
      return <Scale className={cls} />;
    case 'careers':
      return <Briefcase className={cls} />;
    case 'partners':
      return <Handshake className={cls} />;
    case 'security':
      return <ShieldAlert className={cls} />;
    case 'contact':
      return <Mail className={cls} />;
    case 'newsletter':
      return <Users className={cls} />;
  }
}

export function AdminCmsViews({ onToast }: AdminCmsViewsProps) {
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<AdminCmsOverviewResponse | null>(null);
  const [activeTab, setActiveTab] = useState<CmsPermissionKey>('blog');

  const loadCms = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchAdminCmsOverview();
      setOverview(data);
      if (data.allowedSections.length > 0 && !data.allowedSections.includes(activeTab)) {
        setActiveTab(data.allowedSections[0]);
      }
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to load CMS workspace.');
    } finally {
      setLoading(false);
    }
  }, [activeTab, onToast]);

  useEffect(() => {
    void loadCms();
  }, [loadCms]);

  const orderedTabs = useMemo(() => {
    if (!overview) return [];
    const allowed = new Set(overview.allowedSections);
    return ALL_CMS_PERMISSIONS.filter((p) => allowed.has(p.key));
  }, [overview]);

  if (loading && !overview) {
    return (
      <MpCard className="p-6 space-y-3">
        <MpSkeleton className="h-9 w-full" />
        <MpSkeleton className="h-44 w-full" />
      </MpCard>
    );
  }

  if (!overview || orderedTabs.length === 0) {
    return (
      <AdminEmptyState
        title="No CMS Permissions Assigned"
        description="Contact a Super Admin to enable one or more CMS sections for your administrator role."
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Sub-navigation bar scoped to admin RBAC permissions */}
      <MpCard className="p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {orderedTabs.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <MpButton
                key={tab.key}
                variant={active ? 'primary' : 'ghost'}
                size="xs"
                onClick={() => setActiveTab(tab.key)}
              >
                {tabIcon(tab.key)}
                <span>{tab.label}</span>
              </MpButton>
            );
          })}
        </div>
        <MpButton
          variant="outline"
          size="xs"
          disabled={loading}
          onClick={() => void loadCms()}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Reload CMS</span>
        </MpButton>
      </MpCard>

      {activeTab === 'blog' && (
        <BlogCmsPanel posts={overview.blogPosts} onReload={loadCms} onToast={onToast} />
      )}
      {activeTab === 'guides' && (
        <GuidesCmsPanel guides={overview.guides} onReload={loadCms} onToast={onToast} />
      )}
      {activeTab === 'help' && (
        <FaqsCmsPanel faqs={overview.faqs} onReload={loadCms} onToast={onToast} />
      )}
      {activeTab === 'changelog' && (
        <ChangelogCmsPanel
          entries={overview.changelogEntries}
          onReload={loadCms}
          onToast={onToast}
        />
      )}
      {activeTab === 'legal' && (
        <LegalCmsPanel
          documents={overview.legalDocuments}
          onReload={loadCms}
          onToast={onToast}
        />
      )}
      {activeTab === 'careers' && (
        <CareersCmsPanel
          jobs={overview.jobListings}
          applications={overview.jobApplications}
          onReload={loadCms}
          onToast={onToast}
        />
      )}
      {activeTab === 'partners' && (
        <PartnersCmsPanel
          applications={overview.partnerApplications}
          partners={overview.partners}
          onReload={loadCms}
          onToast={onToast}
        />
      )}
      {activeTab === 'security' && (
        <SecurityReportsCmsPanel
          reports={overview.securityReports}
          onReload={loadCms}
          onToast={onToast}
        />
      )}
      {activeTab === 'contact' && (
        <ContactInquiriesCmsPanel
          inquiries={overview.contactSubmissions}
          onReload={loadCms}
          onToast={onToast}
        />
      )}
      {activeTab === 'newsletter' && (
        <NewsletterCmsPanel
          subscribers={overview.newsletterSubscribers}
          onReload={loadCms}
          onToast={onToast}
        />
      )}
    </div>
  );
}

// ----------------------------------------------------------------------------
// 1. Blog CMS Panel
// ----------------------------------------------------------------------------
function BlogCmsPanel({
  posts,
  onReload,
  onToast,
}: {
  posts: BlogPostRecord[];
  onReload: () => Promise<void>;
  onToast: (t: 'success' | 'error', m: string) => void;
}) {
  const [editing, setEditing] = useState<Partial<BlogPostRecord> | null>(null);
  const [tagsText, setTagsText] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<BlogPostRecord | null>(null);

  const openEditor = (post?: BlogPostRecord) => {
    if (post) {
      setEditing({ ...post });
      setTagsText(post.tags.join(', '));
    } else {
      setEditing({
        title: '',
        slug: '',
        excerpt: '',
        content: '## Overview\n\nWrite your article content here.',
        category: 'Website Security',
        authorName: 'MeshPilot Editorial Team',
        status: 'draft',
        featured: false,
        readMinutes: 5,
      });
      setTagsText('');
    }
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editing) return;
    setUploadingCover(true);
    try {
      const res = await uploadAdminCmsMedia(file);
      setEditing({ ...editing, coverImageUrl: res.url });
      onToast('success', 'Uploaded blog cover image.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Cover upload failed.');
    } finally {
      setUploadingCover(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    try {
      const tags = tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      await saveAdminBlogPost({ ...editing, tags });
      onToast('success', 'Blog article saved.');
      setEditing(null);
      await onReload();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to save blog article.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteAdminBlogPost(deleteTarget.id);
      onToast('success', 'Deleted blog post.');
      setDeleteTarget(null);
      await onReload();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to delete blog post.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
            Blog Articles ({posts.length})
          </h3>
          <p className="text-xs text-[#596579] dark:text-[#A7B1C5]">
            Create, schedule, feature, publish, or draft editorial blog articles.
          </p>
        </div>
        <MpButton variant="primary" size="sm" onClick={() => openEditor()}>
          <Plus className="w-3.5 h-3.5" />
          <span>New Article</span>
        </MpButton>
      </div>

      {editing && (
        <MpCard className="p-5 border-[#7C3AED]/45 dark:border-[#8B5CF6]/50">
          <form onSubmit={handleSave} className="space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-[#E4E8F0] dark:border-[#293650] pb-2.5">
              <span className="font-semibold text-sm text-[#172033] dark:text-[#F8FAFC]">
                {editing.id ? 'Edit Article' : 'Create New Article'}
              </span>
              <button
                type="button"
                onClick={() => setEditing(null)}
                aria-label="Close editor"
                className="p-1 text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <input
                type="text"
                required
                value={editing.title || ''}
                onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                placeholder="Article Title"
                className={`${MP_INPUT_CLASS} py-2 text-xs`}
              />
              <input
                type="text"
                value={editing.slug || ''}
                onChange={(e) => setEditing({ ...editing, slug: e.target.value })}
                placeholder="URL Slug (auto-generated if blank)"
                className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
              />
              <select
                value={editing.category || 'Website Security'}
                onChange={(e) => setEditing({ ...editing, category: e.target.value as BlogCategory })}
                className={`${MP_SELECT_CLASS} text-xs`}
              >
                {BLOG_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={editing.status || 'draft'}
                  onChange={(e) => setEditing({ ...editing, status: e.target.value as BlogPostStatus })}
                  className={`${MP_SELECT_CLASS} text-xs`}
                >
                  <option value="draft">Draft</option>
                  <option value="scheduled">Scheduled</option>
                  <option value="published">Published</option>
                </select>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={editing.readMinutes ?? 5}
                  onChange={(e) => setEditing({ ...editing, readMinutes: Number(e.target.value) || 5 })}
                  placeholder="Minutes"
                  className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
                />
              </div>
            </div>

            {editing.status === 'scheduled' && (
              <div className="space-y-1">
                <label className="text-[#596579] dark:text-[#A7B1C5] block">Scheduled Publish Date/Time (ISO / UTC)</label>
                <input
                  type="datetime-local"
                  value={editing.scheduledAt ? editing.scheduledAt.slice(0, 16) : ''}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      scheduledAt: e.target.value ? new Date(e.target.value).toISOString() : '',
                    })
                  }
                  className={`${MP_INPUT_CLASS} py-2 text-xs font-mono max-w-xs`}
                />
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <input
                type="text"
                value={editing.authorName || ''}
                onChange={(e) => setEditing({ ...editing, authorName: e.target.value })}
                placeholder="Author Name (e.g., MeshPilot Editorial Team)"
                className={`${MP_INPUT_CLASS} py-2 text-xs`}
              />
              <input
                type="text"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="Comma-separated tags (e.g., TLS, DNS, Security)"
                className={`${MP_INPUT_CLASS} py-2 text-xs`}
              />
            </div>

            <div className="flex flex-wrap items-center gap-3 p-3 rounded-lg bg-[#F0F2FA] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
              <ImagePlus className="w-4 h-4 text-[#172033] dark:text-[#F8FAFC]" />
              <input
                type="text"
                value={editing.coverImageUrl || ''}
                onChange={(e) => setEditing({ ...editing, coverImageUrl: e.target.value })}
                placeholder="Optional Cover Image URL or upload PNG/JPG/WebP..."
                className={`${MP_INPUT_CLASS} flex-1 min-w-[200px] py-1.5 text-xs font-mono`}
              />
              <label className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#151F35] border border-[#E4E8F0] dark:border-[#293650] hover:bg-[#E4E8F0] dark:hover:bg-[#1B2740] text-[#172033] dark:text-[#F8FAFC] font-medium cursor-pointer transition-colors">
                {uploadingCover ? 'Uploading...' : 'Upload Image'}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => void handleCoverUpload(e)}
                  className="hidden"
                />
              </label>
            </div>

            <textarea
              rows={2}
              required
              value={editing.excerpt || ''}
              onChange={(e) => setEditing({ ...editing, excerpt: e.target.value })}
              placeholder="Concise summary / meta excerpt..."
              className={`${MP_INPUT_CLASS} py-2 text-xs`}
            />

            <textarea
              rows={10}
              required
              value={editing.content || ''}
              onChange={(e) => setEditing({ ...editing, content: e.target.value })}
              placeholder="Article body (supports ## Section Headings, - Bullet Lists, **bold**, and `inline code`)"
              className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <input
                type="text"
                value={editing.seoTitle || ''}
                onChange={(e) => setEditing({ ...editing, seoTitle: e.target.value })}
                placeholder="Optional SEO Title"
                className={`${MP_INPUT_CLASS} py-2 text-xs`}
              />
              <input
                type="text"
                value={editing.seoDescription || ''}
                onChange={(e) => setEditing({ ...editing, seoDescription: e.target.value })}
                placeholder="Optional SEO Meta Description"
                className={`${MP_INPUT_CLASS} py-2 text-xs`}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E4E8F0] dark:border-[#293650]">
              <label className="flex items-center gap-2 cursor-pointer text-[#172033] dark:text-[#F8FAFC]">
                <input
                  type="checkbox"
                  checked={Boolean(editing.featured)}
                  onChange={(e) => setEditing({ ...editing, featured: e.target.checked })}
                  className="h-3.5 w-3.5 rounded border-[#E4E8F0] dark:border-[#293650] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                />
                <span>Feature on Blog landing hero</span>
              </label>
              <div className="flex gap-2">
                <MpButton variant="secondary" size="sm" onClick={() => setEditing(null)}>
                  Cancel
                </MpButton>
                <MpButton type="submit" variant="primary" size="sm" loading={saving}>
                  Save Article
                </MpButton>
              </div>
            </div>
          </form>
        </MpCard>
      )}

      <MpCard className="divide-y divide-[#E4E8F0] dark:divide-[#293650]">
        {posts.map((post) => (
          <div
            key={post.id}
            className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
          >
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-sm text-[#172033] dark:text-[#F8FAFC]">{post.title}</span>
                {post.featured && <MpBadge tone="dark">Featured</MpBadge>}
                <MpBadge
                  tone={
                    post.status === 'published'
                      ? 'black'
                      : post.status === 'scheduled'
                        ? 'soft'
                        : 'outline'
                  }
                >
                  {post.status}
                </MpBadge>
              </div>
              <div className="font-mono text-[#596579] dark:text-[#A7B1C5] truncate">
                /blog/{post.slug} · {post.category} · {post.readMinutes} min
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <MpButton variant="secondary" size="xs" onClick={() => openEditor(post)}>
                <Edit3 className="w-3.5 h-3.5" />
                <span>Edit</span>
              </MpButton>
              <MpButton
                variant="ghost"
                size="xs"
                onClick={() => setDeleteTarget(post)}
                aria-label={`Delete ${post.title}`}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </MpButton>
            </div>
          </div>
        ))}
      </MpCard>

      <ConfirmationModal
        open={Boolean(deleteTarget)}
        title="Delete Blog Post"
        description={`Permanently delete "${deleteTarget?.title}" from the MeshPilot Blog?`}
        confirmLabel="Delete Article"
        tone="danger"
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

// ----------------------------------------------------------------------------
// 2. Guides & Tutorials CMS Panel
// ----------------------------------------------------------------------------
function GuidesCmsPanel({
  guides,
  onReload,
  onToast,
}: {
  guides: GuideArticleRecord[];
  onReload: () => Promise<void>;
  onToast: (t: 'success' | 'error', m: string) => void;
}) {
  const [editing, setEditing] = useState<Partial<GuideArticleRecord> | null>(null);
  const [sectionHeading, setSectionHeading] = useState('');
  const [sectionBody, setSectionBody] = useState('');
  const [stepsText, setStepsText] = useState('');
  const [saving, setSaving] = useState(false);

  const openEditor = (g?: GuideArticleRecord) => {
    if (g) {
      setEditing({ ...g });
      setSectionHeading(g.sections[0]?.heading || 'Overview');
      setSectionBody(g.sections[0]?.body || '');
      const stepsSrc = g.sections.find((s) => s.steps && s.steps.length > 0)?.steps ?? [];
      setStepsText(stepsSrc.join('\n'));
    } else {
      setEditing({
        title: '',
        slug: '',
        category: 'DNS & Email Authentication',
        summary: '',
        diagramKey: 'dns-records',
        relatedToolId: 'dns',
        relatedBlogSlugs: [],
        published: true,
        sortOrder: guides.length + 1,
      });
      setSectionHeading('How It Works');
      setSectionBody('');
      setStepsText('');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    try {
      const steps = stepsText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      const restSections = (editing.sections || []).slice(1);
      const primarySection = {
        heading: sectionHeading.trim() || 'Overview',
        body: sectionBody.trim() || editing.summary || '',
        ...(steps.length > 0 ? { steps } : {}),
      };
      const sections = restSections.length > 0 ? [primarySection, ...restSections] : [primarySection];
      await saveAdminGuide({ ...editing, sections });
      onToast('success', 'Guide saved.');
      setEditing(null);
      await onReload();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to save guide.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
            Learning Centre Guides ({guides.length})
          </h3>
          <p className="text-xs text-[#596579] dark:text-[#A7B1C5]">Manage technical walkthroughs and diagram keys.</p>
        </div>
        <MpButton variant="primary" size="sm" onClick={() => openEditor()}>
          <Plus className="w-3.5 h-3.5" />
          <span>New Guide</span>
        </MpButton>
      </div>

      {editing && (
        <MpCard className="p-5 border-[#7C3AED]/45 dark:border-[#8B5CF6]/50">
          <form onSubmit={handleSave} className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                required
                value={editing.title || ''}
                onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                placeholder="Guide Title"
                className={`${MP_INPUT_CLASS} py-2 text-xs`}
              />
              <input
                type="text"
                value={editing.slug || ''}
                onChange={(e) => setEditing({ ...editing, slug: e.target.value })}
                placeholder="URL Slug"
                className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
              />
              <input
                type="text"
                value={editing.category || ''}
                onChange={(e) => setEditing({ ...editing, category: e.target.value })}
                placeholder="Category"
                className={`${MP_INPUT_CLASS} py-2 text-xs`}
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={editing.diagramKey || 'dns-records'}
                  onChange={(e) =>
                    setEditing({ ...editing, diagramKey: e.target.value as GuideDiagramKey })
                  }
                  className={`${MP_SELECT_CLASS} text-xs`}
                >
                  {DIAGRAM_KEYS.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
                <select
                  value={editing.relatedToolId || 'dns'}
                  onChange={(e) =>
                    setEditing({ ...editing, relatedToolId: e.target.value as ScanToolId })
                  }
                  className={`${MP_SELECT_CLASS} text-xs`}
                >
                  {TOOL_IDS.map((t) => (
                    <option key={t} value={t}>
                      Tool: {t}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <textarea
              rows={2}
              required
              value={editing.summary || ''}
              onChange={(e) => setEditing({ ...editing, summary: e.target.value })}
              placeholder="Guide Summary"
              className={`${MP_INPUT_CLASS} py-2 text-xs`}
            />
            <input
              type="text"
              value={sectionHeading}
              onChange={(e) => setSectionHeading(e.target.value)}
              placeholder="Primary Section Heading"
              className={`${MP_INPUT_CLASS} py-2 text-xs`}
            />
            <textarea
              rows={3}
              required
              value={sectionBody}
              onChange={(e) => setSectionBody(e.target.value)}
              placeholder="Section explanation..."
              className={`${MP_INPUT_CLASS} py-2 text-xs`}
            />
            <textarea
              rows={3}
              value={stepsText}
              onChange={(e) => setStepsText(e.target.value)}
              placeholder="Action steps (one step per line)..."
              className={`${MP_INPUT_CLASS} py-2 text-xs`}
            />
            <div className="flex items-center justify-between pt-2 border-t border-[#E4E8F0] dark:border-[#293650]">
              <label className="flex items-center gap-2 text-[#172033] dark:text-[#F8FAFC] cursor-pointer">
                <input
                  type="checkbox"
                  checked={editing.published ?? true}
                  onChange={(e) => setEditing({ ...editing, published: e.target.checked })}
                  className="h-3.5 w-3.5 rounded border-[#E4E8F0] dark:border-[#293650] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                />
                <span>Published</span>
              </label>
              <div className="flex gap-2">
                <MpButton variant="secondary" size="sm" onClick={() => setEditing(null)}>
                  Cancel
                </MpButton>
                <MpButton type="submit" variant="primary" size="sm" loading={saving}>
                  Save Guide
                </MpButton>
              </div>
            </div>
          </form>
        </MpCard>
      )}

      <MpCard className="divide-y divide-[#E4E8F0] dark:divide-[#293650]">
        {guides.map((g) => (
          <div key={g.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <div className="font-semibold text-[#172033] dark:text-[#F8FAFC]">{g.title}</div>
              <div className="font-mono text-[#596579] dark:text-[#A7B1C5]">
                /guides/{g.slug} · {g.category} · {g.published ? 'Published' : 'Hidden'}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <MpButton variant="secondary" size="xs" onClick={() => openEditor(g)}>
                Edit
              </MpButton>
              <MpButton
                variant="ghost"
                size="xs"
                onClick={() =>
                  void deleteAdminGuide(g.id)
                    .then(() => {
                      onToast('success', 'Guide deleted.');
                      return onReload();
                    })
                    .catch((err) => onToast('error', err instanceof Error ? err.message : 'Delete failed.'))
                }
                aria-label={`Delete ${g.title}`}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </MpButton>
            </div>
          </div>
        ))}
      </MpCard>
    </div>
  );
}

// ----------------------------------------------------------------------------
// 3. Help Centre / FAQs CMS Panel
// ----------------------------------------------------------------------------
function FaqsCmsPanel({
  faqs,
  onReload,
  onToast,
}: {
  faqs: FaqItemRecord[];
  onReload: () => Promise<void>;
  onToast: (t: 'success' | 'error', m: string) => void;
}) {
  const [topic, setTopic] = useState<FaqTopic>('Getting Started');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await saveAdminFaq({
        ...(editingId ? { id: editingId } : {}),
        topic,
        question,
        answer,
        published: true,
      });
      setQuestion('');
      setAnswer('');
      setEditingId(null);
      onToast('success', 'FAQ saved.');
      await onReload();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to save FAQ.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <MpCard className="p-5">
        <form onSubmit={handleSave} className="space-y-3 text-xs">
          <div className="font-semibold text-sm text-[#172033] dark:text-[#F8FAFC]">
            {editingId ? 'Edit FAQ Item' : 'Add FAQ Item'}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select
              value={topic}
              onChange={(e) => setTopic(e.target.value as FaqTopic)}
              className={`${MP_SELECT_CLASS} text-xs`}
            >
              {FAQ_TOPICS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Question"
              className={`${MP_INPUT_CLASS} sm:col-span-2 py-2 text-xs`}
            />
          </div>
          <textarea
            rows={3}
            required
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            placeholder="Answer..."
            className={`${MP_INPUT_CLASS} py-2 text-xs`}
          />
          <div className="flex justify-end gap-2">
            {editingId && (
              <MpButton
                variant="secondary"
                size="sm"
                onClick={() => {
                  setEditingId(null);
                  setQuestion('');
                  setAnswer('');
                }}
              >
                Cancel Edit
              </MpButton>
            )}
            <MpButton type="submit" variant="primary" size="sm" loading={saving}>
              {editingId ? 'Update FAQ' : 'Save FAQ'}
            </MpButton>
          </div>
        </form>
      </MpCard>

      <MpCard className="divide-y divide-[#E4E8F0] dark:divide-[#293650]">
        {faqs.map((faq) => (
          <div
            key={faq.id}
            className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 text-xs"
          >
            <div className="space-y-1">
              <div className="font-mono text-[#596579] dark:text-[#A7B1C5]">{faq.topic}</div>
              <div className="font-semibold text-[#172033] dark:text-[#F8FAFC]">{faq.question}</div>
              <div className="text-[#596579] dark:text-[#A7B1C5] leading-relaxed">{faq.answer}</div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <MpButton
                variant="secondary"
                size="xs"
                onClick={() => {
                  setEditingId(faq.id);
                  setTopic(faq.topic);
                  setQuestion(faq.question);
                  setAnswer(faq.answer);
                }}
              >
                Edit
              </MpButton>
              <MpButton
                variant="ghost"
                size="xs"
                onClick={() =>
                  void deleteAdminFaq(faq.id)
                    .then(() => {
                      onToast('success', 'FAQ deleted.');
                      return onReload();
                    })
                    .catch((err) => onToast('error', err instanceof Error ? err.message : 'Delete failed.'))
                }
                aria-label={`Delete FAQ ${faq.question}`}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </MpButton>
            </div>
          </div>
        ))}
      </MpCard>
    </div>
  );
}

// ----------------------------------------------------------------------------
// 4. Changelog CMS Panel
// ----------------------------------------------------------------------------
function ChangelogCmsPanel({
  entries,
  onReload,
  onToast,
}: {
  entries: ChangelogEntryRecord[];
  onReload: () => Promise<void>;
  onToast: (t: 'success' | 'error', m: string) => void;
}) {
  const [version, setVersion] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ChangelogCategory>('Feature');
  const [releaseDate, setReleaseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [summary, setSummary] = useState('');
  const [itemsText, setItemsText] = useState('');
  const [saving, setSaving] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await saveAdminChangelog({
        version,
        title,
        category,
        releaseDate,
        summary,
        items: itemsText
          .split('\n')
          .map((i) => i.trim())
          .filter(Boolean),
        published: true,
      });
      setVersion('');
      setTitle('');
      setSummary('');
      setItemsText('');
      onToast('success', 'Published changelog release.');
      await onReload();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to save changelog entry.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <MpCard className="p-5">
        <form onSubmit={handleCreate} className="space-y-3 text-xs">
          <div className="font-semibold text-sm text-[#172033] dark:text-[#F8FAFC]">Publish Changelog Entry</div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              type="text"
              required
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              placeholder="v1.4.1"
              className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as ChangelogCategory)}
              className={`${MP_SELECT_CLASS} text-xs`}
            >
              <option value="Feature">Feature</option>
              <option value="Improvement">Improvement</option>
              <option value="Security Fix">Security Fix</option>
              <option value="Platform Update">Platform Update</option>
            </select>
            <input
              type="date"
              value={releaseDate}
              onChange={(e) => setReleaseDate(e.target.value)}
              className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
            />
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Release headline"
              className={`${MP_INPUT_CLASS} py-2 text-xs`}
            />
          </div>
          <textarea
            rows={2}
            required
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="Release summary..."
            className={`${MP_INPUT_CLASS} py-2 text-xs`}
          />
          <textarea
            rows={3}
            value={itemsText}
            onChange={(e) => setItemsText(e.target.value)}
            placeholder="Bullet items (one per line)..."
            className={`${MP_INPUT_CLASS} py-2 text-xs`}
          />
          <div className="flex justify-end">
            <MpButton type="submit" variant="primary" size="sm" loading={saving}>
              Publish Entry
            </MpButton>
          </div>
        </form>
      </MpCard>

      <MpCard className="divide-y divide-[#E4E8F0] dark:divide-[#293650]">
        {entries.map((entry) => (
          <div key={entry.id} className="p-4 flex items-start justify-between gap-3 text-xs">
            <div className="space-y-1">
              <div className="font-mono text-[#596579] dark:text-[#A7B1C5]">
                <span className="font-semibold text-[#172033] dark:text-[#F8FAFC]">{entry.version}</span> · {entry.category} ·{' '}
                {entry.releaseDate}
              </div>
              <div className="font-semibold text-[#172033] dark:text-[#F8FAFC]">{entry.title}</div>
              <div className="text-[#596579] dark:text-[#A7B1C5]">{entry.summary}</div>
            </div>
            <MpButton
              variant="ghost"
              size="xs"
              onClick={() =>
                void deleteAdminChangelog(entry.id)
                  .then(() => {
                    onToast('success', 'Changelog entry deleted.');
                    return onReload();
                  })
                  .catch((err) => onToast('error', err instanceof Error ? err.message : 'Delete failed.'))
              }
              aria-label={`Delete changelog ${entry.version}`}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </MpButton>
          </div>
        ))}
      </MpCard>
    </div>
  );
}

// ----------------------------------------------------------------------------
// 5. Legal Policies CMS Panel
// ----------------------------------------------------------------------------
function LegalCmsPanel({
  documents,
  onReload,
  onToast,
}: {
  documents: Partial<Record<LegalDocumentSlug, LegalDocumentRecord>>;
  onReload: () => Promise<void>;
  onToast: (t: 'success' | 'error', m: string) => void;
}) {
  const [slug, setSlug] = useState<LegalDocumentSlug>('privacy');
  const current = documents[slug];
  const [title, setTitle] = useState(current?.title || '');
  const [subtitle, setSubtitle] = useState(current?.subtitle || '');
  const [draftNotice, setDraftNotice] = useState(current?.draftNotice || '');
  const [lastUpdated, setLastUpdated] = useState(current?.lastUpdated || '');
  const [sections, setSections] = useState(current?.sections || []);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const doc = documents[slug];
    if (doc) {
      setTitle(doc.title);
      setSubtitle(doc.subtitle);
      setDraftNotice(doc.draftNotice);
      setLastUpdated(doc.lastUpdated);
      setSections(doc.sections);
    }
  }, [slug, documents]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateAdminLegalDocument(slug, {
        title,
        subtitle,
        draftNotice,
        lastUpdated,
        sections,
      });
      onToast('success', `Saved ${title}.`);
      await onReload();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to save legal document.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {LEGAL_SLUGS.map((item) => (
          <MpButton
            key={item.slug}
            variant={slug === item.slug ? 'primary' : 'outline'}
            size="xs"
            onClick={() => setSlug(item.slug)}
          >
            {item.label}
          </MpButton>
        ))}
      </div>

      <MpCard className="p-5">
        <form onSubmit={handleSave} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Title"
              className={`${MP_INPUT_CLASS} py-2 text-xs`}
            />
            <input
              type="text"
              value={draftNotice}
              onChange={(e) => setDraftNotice(e.target.value)}
              placeholder="Draft / Legal Notice Banner"
              className={`${MP_INPUT_CLASS} py-2 text-xs`}
            />
            <input
              type="text"
              value={lastUpdated}
              onChange={(e) => setLastUpdated(e.target.value)}
              placeholder="YYYY-MM-DD"
              className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
            />
          </div>
          <input
            type="text"
            required
            value={subtitle}
            onChange={(e) => setSubtitle(e.target.value)}
            placeholder="Document subtitle"
            className={`${MP_INPUT_CLASS} py-2 text-xs`}
          />

          <div className="space-y-3">
            {sections.map((sec, idx) => (
              <div key={idx} className="p-3 rounded-lg bg-[#F0F2FA] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <input
                    type="text"
                    value={sec.heading}
                    onChange={(e) =>
                      setSections((prev) =>
                        prev.map((s, i) => (i === idx ? { ...s, heading: e.target.value } : s))
                      )
                    }
                    className={`${MP_INPUT_CLASS} flex-1 py-1.5 text-xs font-semibold`}
                  />
                  {sections.length > 1 && (
                    <MpButton
                      variant="ghost"
                      size="xs"
                      onClick={() => setSections((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label="Remove section"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </MpButton>
                  )}
                </div>
                <textarea
                  rows={3}
                  value={sec.body}
                  onChange={(e) =>
                    setSections((prev) =>
                      prev.map((s, i) => (i === idx ? { ...s, body: e.target.value } : s))
                    )
                  }
                  className={`${MP_INPUT_CLASS} py-1.5 text-xs`}
                />
              </div>
            ))}
            <MpButton
              variant="secondary"
              size="xs"
              onClick={() => setSections((prev) => [...prev, { heading: 'New Section', body: '' }])}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Section</span>
            </MpButton>
          </div>

          <div className="flex justify-end pt-2 border-t border-[#E4E8F0] dark:border-[#293650]">
            <MpButton type="submit" variant="primary" size="sm" loading={saving}>
              Save Legal Document
            </MpButton>
          </div>
        </form>
      </MpCard>
    </div>
  );
}

// ----------------------------------------------------------------------------
// 6. Careers CMS Panel (Jobs + Resume Applications)
// ----------------------------------------------------------------------------
function CareersCmsPanel({
  jobs,
  applications,
  onReload,
  onToast,
}: {
  jobs: JobListingRecord[];
  applications: JobApplicationRecord[];
  onReload: () => Promise<void>;
  onToast: (t: 'success' | 'error', m: string) => void;
}) {
  const [title, setTitle] = useState('');
  const [department, setDepartment] = useState('Engineering');
  const [locationType, setLocationType] = useState<JobListingRecord['locationType']>('Remote');
  const [employmentType, setEmploymentType] = useState<JobListingRecord['employmentType']>('Full-Time');
  const [summary, setSummary] = useState('');
  const [status, setStatus] = useState<JobListingStatus>('draft');
  const [saving, setSaving] = useState(false);

  const handleSaveJob = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await saveAdminJobListing({
        title,
        department,
        locationType,
        employmentType,
        summary,
        status,
        responsibilities: [],
        requirements: [],
      });
      setTitle('');
      setSummary('');
      onToast('success', 'Saved job listing.');
      await onReload();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to save job listing.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Job Openings Editor */}
      <MpCard className="p-5">
        <form onSubmit={handleSaveJob} className="space-y-3 text-xs">
          <div className="font-semibold text-sm text-[#172033] dark:text-[#F8FAFC]">
            Manage Open Positions ({jobs.length})
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Role Title"
              className={`${MP_INPUT_CLASS} sm:col-span-2 py-2 text-xs`}
            />
            <input
              type="text"
              required
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              placeholder="Department"
              className={`${MP_INPUT_CLASS} py-2 text-xs`}
            />
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as JobListingStatus)}
              className={`${MP_SELECT_CLASS} text-xs`}
            >
              <option value="draft">Draft</option>
              <option value="published">Published</option>
              <option value="closed">Closed</option>
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select
              value={locationType}
              onChange={(e) => setLocationType(e.target.value as JobListingRecord['locationType'])}
              className={`${MP_SELECT_CLASS} text-xs`}
            >
              <option value="Remote">Remote</option>
              <option value="Hybrid">Hybrid</option>
              <option value="On-Site">On-Site</option>
            </select>
            <select
              value={employmentType}
              onChange={(e) => setEmploymentType(e.target.value as JobListingRecord['employmentType'])}
              className={`${MP_SELECT_CLASS} text-xs`}
            >
              <option value="Full-Time">Full-Time</option>
              <option value="Part-Time">Part-Time</option>
              <option value="Contract">Contract</option>
            </select>
          </div>
          <textarea
            rows={2}
            required
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="Role summary..."
            className={`${MP_INPUT_CLASS} py-2 text-xs`}
          />
          <div className="flex justify-end">
            <MpButton type="submit" variant="primary" size="sm" loading={saving}>
              Create Job Opening
            </MpButton>
          </div>
        </form>
      </MpCard>

      {jobs.length > 0 && (
        <MpCard className="divide-y divide-[#E4E8F0] dark:divide-[#293650] text-xs">
          {jobs.map((job) => (
            <div key={job.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-[#172033] dark:text-[#F8FAFC]">{job.title}</div>
                <div className="font-mono text-[#596579] dark:text-[#A7B1C5]">
                  {job.department} · {job.locationType} · {job.status}
                </div>
              </div>
              <div className="flex gap-2">
                <MpButton
                  variant="secondary"
                  size="xs"
                  onClick={() =>
                    void saveAdminJobListing({
                      ...job,
                      status: job.status === 'published' ? 'closed' : 'published',
                    })
                      .then(() => {
                        onToast('success', 'Updated job status.');
                        return onReload();
                      })
                      .catch((err) => onToast('error', err instanceof Error ? err.message : 'Update failed.'))
                  }
                >
                  {job.status === 'published' ? 'Close Role' : 'Publish Role'}
                </MpButton>
                <MpButton
                  variant="ghost"
                  size="xs"
                  onClick={() =>
                    void deleteAdminJobListing(job.id)
                      .then(() => {
                        onToast('success', 'Deleted job.');
                        return onReload();
                      })
                      .catch((err) => onToast('error', err instanceof Error ? err.message : 'Delete failed.'))
                  }
                  aria-label={`Delete job ${job.title}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </MpButton>
              </div>
            </div>
          ))}
        </MpCard>
      )}

      {/* Candidate Applications */}
      <MpCard className="overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E4E8F0] dark:border-[#293650] text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
          Candidate Applications ({applications.length})
        </div>
        {applications.length === 0 ? (
          <div className="p-6 text-xs text-[#8791A3] dark:text-[#75819A]">No candidate applications submitted yet.</div>
        ) : (
          <div className="divide-y divide-[#E4E8F0] dark:divide-[#293650] text-xs">
            {applications.map((app) => (
              <div
                key={app.id}
                className="p-4 flex flex-col md:flex-row md:items-start justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="font-semibold text-[#172033] dark:text-[#F8FAFC]">
                    {app.name} — <span className="font-mono text-[#596579] dark:text-[#A7B1C5]">{app.roleTitle}</span>
                  </div>
                  <div className="font-mono text-[#596579] dark:text-[#A7B1C5]">
                    {app.email} · {formatDateTime(Date.parse(app.createdAt))}
                    {app.portfolioUrl ? ` · ${app.portfolioUrl}` : ''}
                  </div>
                  <p className="text-[#172033] dark:text-[#F8FAFC] leading-relaxed max-w-2xl">{app.introduction}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <select
                    value={app.status}
                    onChange={(e) =>
                      void updateAdminJobApplication(app.id, {
                        status: e.target.value as JobApplicationStatus,
                      })
                        .then(() => {
                          onToast('success', 'Application status updated.');
                          return onReload();
                        })
                        .catch((err) => onToast('error', err instanceof Error ? err.message : 'Update failed.'))
                    }
                    className={`${MP_SELECT_CLASS} py-1.5 text-xs`}
                  >
                    {(
                      ['New', 'In Review', 'Shortlisted', 'Rejected', 'Archived'] as JobApplicationStatus[]
                    ).map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <MpButton
                    variant="secondary"
                    size="xs"
                    onClick={() =>
                      void downloadAdminCmsFile(app.resumeFileId, app.resumeFileName).catch((err) =>
                        onToast('error', err instanceof Error ? err.message : 'Download failed.')
                      )
                    }
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Resume ({Math.max(1, Math.round(app.resumeSizeBytes / 1024))} KB)</span>
                  </MpButton>
                </div>
              </div>
            ))}
          </div>
        )}
      </MpCard>
    </div>
  );
}

// ----------------------------------------------------------------------------
// 7. Partners CMS Panel
// ----------------------------------------------------------------------------
function PartnersCmsPanel({
  applications,
  partners,
  onReload,
  onToast,
}: {
  applications: PartnerApplicationRecord[];
  partners: PartnerAccountRecord[];
  onReload: () => Promise<void>;
  onToast: (t: 'success' | 'error', m: string) => void;
}) {
  return (
    <div className="space-y-6">
      <MpCard className="overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E4E8F0] dark:border-[#293650] text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
          Partner Applications ({applications.length})
        </div>
        {applications.length === 0 ? (
          <div className="p-6 text-xs text-[#8791A3] dark:text-[#75819A]">No partner applications submitted yet.</div>
        ) : (
          <div className="divide-y divide-[#E4E8F0] dark:divide-[#293650] text-xs">
            {applications.map((app) => (
              <div
                key={app.id}
                className="p-4 flex flex-col md:flex-row md:items-start justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="font-semibold text-[#172033] dark:text-[#F8FAFC]">
                    {app.businessName} ({app.fullName}) —{' '}
                    <span className="font-mono text-[#596579] dark:text-[#A7B1C5]">{app.partnershipType}</span>
                  </div>
                  <div className="font-mono text-[#596579] dark:text-[#A7B1C5]">
                    {app.workEmail} · {app.websiteUrl} · {app.country} · Est.{' '}
                    {app.estimatedCustomers}
                  </div>
                  <p className="text-[#172033] dark:text-[#F8FAFC] leading-relaxed max-w-2xl">{app.shortDescription}</p>
                </div>
                <select
                  value={app.status}
                  onChange={(e) =>
                    void updateAdminPartnerApplication(app.id, {
                      status: e.target.value as PartnerApplicationStatus,
                    })
                      .then((res) => {
                        onToast(
                          'success',
                          res.partner
                            ? `Approved ${app.businessName} (Code: ${res.partner.referralCode}).`
                            : 'Partner application updated.'
                        );
                        return onReload();
                      })
                      .catch((err) => onToast('error', err instanceof Error ? err.message : 'Update failed.'))
                  }
                  className={`${MP_SELECT_CLASS} py-1.5 text-xs shrink-0`}
                >
                  {(['New', 'In Review', 'Approved', 'Rejected'] as PartnerApplicationStatus[]).map(
                    (s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    )
                  )}
                </select>
              </div>
            ))}
          </div>
        )}
      </MpCard>

      <MpCard className="overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E4E8F0] dark:border-[#293650] text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
          Approved Partners ({partners.length})
        </div>
        {partners.length === 0 ? (
          <div className="p-6 text-xs text-[#8791A3] dark:text-[#75819A]">
            Approving a partner application automatically activates their partner record and referral
            code here.
          </div>
        ) : (
          <div className="divide-y divide-[#E4E8F0] dark:divide-[#293650] text-xs">
            {partners.map((p) => (
              <div key={p.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-[#172033] dark:text-[#F8FAFC] flex flex-wrap items-center gap-2">
                    <span>{p.businessName}</span>
                    <MpBadge tone="soft">
                      <span className="font-mono">{p.referralCode}</span>
                    </MpBadge>
                  </div>
                  <div className="font-mono text-[#596579] dark:text-[#A7B1C5] mt-0.5">
                    {p.fullName} &lt;{p.workEmail}&gt; · {p.partnershipType}
                  </div>
                </div>
                <select
                  value={p.status}
                  onChange={(e) =>
                    void saveAdminPartnerAccount({
                      ...p,
                      status: e.target.value as PartnerAccountRecord['status'],
                    })
                      .then(() => {
                        onToast('success', 'Partner account status updated.');
                        return onReload();
                      })
                      .catch((err) => onToast('error', err instanceof Error ? err.message : 'Update failed.'))
                  }
                  className={`${MP_SELECT_CLASS} py-1.5 text-xs`}
                >
                  <option value="Active">Active</option>
                  <option value="Paused">Paused</option>
                  <option value="Revoked">Revoked</option>
                </select>
              </div>
            ))}
          </div>
        )}
      </MpCard>
    </div>
  );
}

// ----------------------------------------------------------------------------
// 8. Security Disclosures CMS Panel
// ----------------------------------------------------------------------------
function SecurityReportsCmsPanel({
  reports,
  onReload,
  onToast,
}: {
  reports: SecurityReportRecord[];
  onReload: () => Promise<void>;
  onToast: (t: 'success' | 'error', m: string) => void;
}) {
  return (
    <MpCard className="overflow-hidden">
      <div className="px-5 py-4 border-b border-[#E4E8F0] dark:border-[#293650] text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
        Responsible Security Disclosures ({reports.length})
      </div>
      {reports.length === 0 ? (
        <div className="p-6 text-xs text-[#8791A3] dark:text-[#75819A]">
          No security vulnerability disclosures have been submitted yet.
        </div>
      ) : (
        <div className="divide-y divide-[#E4E8F0] dark:divide-[#293650] text-xs">
          {reports.map((rep) => (
            <div key={rep.id} className="p-5 space-y-3">
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="font-semibold text-[#172033] dark:text-[#F8FAFC]">
                    {rep.category} ·{' '}
                    <span className="font-mono text-[#596579] dark:text-[#A7B1C5]">{rep.affectedUrlOrComponent}</span>
                  </div>
                  <div className="font-mono text-[#596579] dark:text-[#A7B1C5]">
                    Reporter:{' '}
                    {rep.reporterName
                      ? `${rep.reporterName} <${rep.reporterEmail}>`
                      : rep.reporterEmail}{' '}
                    · {formatDateTime(Date.parse(rep.createdAt))}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <select
                    value={rep.severity}
                    onChange={(e) =>
                      void updateAdminSecurityReport(rep.id, {
                        severity: e.target.value as SecurityReportSeverity,
                      })
                        .then(() => {
                          onToast('success', 'Updated report severity.');
                          return onReload();
                        })
                        .catch((err) => onToast('error', err instanceof Error ? err.message : 'Update failed.'))
                    }
                    className={`${MP_SELECT_CLASS} py-1.5 text-xs`}
                  >
                    {(
                      ['Unassigned', 'Low', 'Medium', 'High', 'Critical'] as SecurityReportSeverity[]
                    ).map((s) => (
                      <option key={s} value={s}>
                        Severity: {s}
                      </option>
                    ))}
                  </select>
                  <select
                    value={rep.status}
                    onChange={(e) =>
                      void updateAdminSecurityReport(rep.id, {
                        status: e.target.value as SecurityReportStatus,
                      })
                        .then(() => {
                          onToast('success', 'Updated report status.');
                          return onReload();
                        })
                        .catch((err) => onToast('error', err instanceof Error ? err.message : 'Update failed.'))
                    }
                    className={`${MP_SELECT_CLASS} py-1.5 text-xs`}
                  >
                    {(
                      ['New', 'Triaging', 'Validated', 'Resolved', 'Informational'] as SecurityReportStatus[]
                    ).map((s) => (
                      <option key={s} value={s}>
                        Status: {s}
                      </option>
                    ))}
                  </select>
                  {rep.attachmentFileId && rep.attachmentFileName && (
                    <MpButton
                      variant="secondary"
                      size="xs"
                      onClick={() =>
                        void downloadAdminCmsFile(rep.attachmentFileId!, rep.attachmentFileName!).catch(
                          (err) => onToast('error', err instanceof Error ? err.message : 'Download failed.')
                        )
                      }
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Attachment</span>
                    </MpButton>
                  )}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#F0F2FA] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-2">
                <div className="text-[#172033] dark:text-[#F8FAFC]">{rep.description}</div>
                <pre className="text-[11px] font-mono text-[#596579] dark:text-[#A7B1C5] whitespace-pre-wrap">
                  {rep.stepsToReproduce}
                </pre>
              </div>
            </div>
          ))}
        </div>
      )}
    </MpCard>
  );
}

// ----------------------------------------------------------------------------
// 9. Contact Inquiries CMS Panel
// ----------------------------------------------------------------------------
function ContactInquiriesCmsPanel({
  inquiries,
  onReload,
  onToast,
}: {
  inquiries: ContactSubmission[];
  onReload: () => Promise<void>;
  onToast: (t: 'success' | 'error', m: string) => void;
}) {
  const [catFilter, setCatFilter] = useState('All');
  const filtered = useMemo(
    () =>
      catFilter === 'All'
        ? inquiries
        : inquiries.filter((i) => (i.category || 'General Inquiry') === catFilter),
    [inquiries, catFilter]
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
          Contact Inquiries ({filtered.length})
        </div>
        <select
          value={catFilter}
          onChange={(e) => setCatFilter(e.target.value)}
          className={`${MP_SELECT_CLASS} py-1.5 text-xs`}
        >
          <option value="All">All Categories</option>
          {CONTACT_INQUIRY_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      <MpCard className="divide-y divide-[#E4E8F0] dark:divide-[#293650] text-xs">
        {filtered.length === 0 ? (
          <div className="p-6 text-[#8791A3] dark:text-[#75819A]">No inquiries matching the selected category.</div>
        ) : (
          filtered.map((inq) => (
            <div
              key={inq.id}
              className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-[#172033] dark:text-[#F8FAFC]">{inq.subject}</span>
                  <MpBadge tone="outline">{inq.category || 'General Inquiry'}</MpBadge>
                  <MpBadge tone={inq.status === 'new' ? 'black' : 'soft'}>{inq.status}</MpBadge>
                </div>
                <div className="font-mono text-[#596579] dark:text-[#A7B1C5]">
                  {inq.name} &lt;{inq.email}&gt; · {formatDateTime(Date.parse(String(inq.createdAt)))}
                </div>
                <p className="text-[#172033] dark:text-[#F8FAFC] leading-relaxed max-w-2xl">{inq.message}</p>
              </div>
              <MpButton
                variant="secondary"
                size="xs"
                onClick={() =>
                  void updateAdminContactStatusApi(
                    inq.id,
                    inq.status === 'new' ? 'reviewed' : 'new'
                  )
                    .then(() => {
                      onToast('success', 'Inquiry status updated.');
                      return onReload();
                    })
                    .catch((err) => onToast('error', err instanceof Error ? err.message : 'Update failed.'))
                }
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{inq.status === 'new' ? 'Mark Reviewed' : 'Reopen'}</span>
              </MpButton>
            </div>
          ))
        )}
      </MpCard>
    </div>
  );
}

// ----------------------------------------------------------------------------
// 10. Newsletter Subscribers CMS Panel
// ----------------------------------------------------------------------------
function NewsletterCmsPanel({
  subscribers,
  onReload,
  onToast,
}: {
  subscribers: AdminCmsOverviewResponse['newsletterSubscribers'];
  onReload: () => Promise<void>;
  onToast: (t: 'success' | 'error', m: string) => void;
}) {
  return (
    <MpCard className="overflow-hidden">
      <div className="px-5 py-4 border-b border-[#E4E8F0] dark:border-[#293650] text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
        Newsletter Subscribers ({subscribers.length})
      </div>
      {subscribers.length === 0 ? (
        <div className="p-6 text-xs text-[#8791A3] dark:text-[#75819A]">No subscribers recorded yet.</div>
      ) : (
        <div className="divide-y divide-[#E4E8F0] dark:divide-[#293650] text-xs">
          {subscribers.map((sub) => (
            <div key={sub.id} className="px-5 py-3 flex items-center justify-between gap-3">
              <div>
                <div className="font-mono text-[#172033] dark:text-[#F8FAFC]">{sub.email}</div>
                <div className="text-[#596579] dark:text-[#A7B1C5]">
                  Source: {sub.source} · {sub.status} · {formatDateTime(Date.parse(sub.createdAt))}
                </div>
              </div>
              <MpButton
                variant="ghost"
                size="xs"
                onClick={() =>
                  void deleteAdminNewsletterSubscriber(sub.id)
                    .then(() => {
                      onToast('success', 'Subscriber removed.');
                      return onReload();
                    })
                    .catch((err) => onToast('error', err instanceof Error ? err.message : 'Remove failed.'))
                }
                aria-label={`Remove subscriber ${sub.email}`}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </MpButton>
            </div>
          ))}
        </div>
      )}
    </MpCard>
  );
}
