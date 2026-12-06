import { auth } from './firebase.ts';
import { buildApiUrl, getAdminSessionToken } from './apiBase.ts';
import { getCsrfTokenFromCookie } from './authApiClient.ts';
import type {
  BlogCategory,
  BlogPostRecord,
  ChangelogEntryRecord,
  CmsPermissionKey,
  ContactSubmission,
  FaqItemRecord,
  FaqTopic,
  GuideArticleRecord,
  JobApplicationRecord,
  JobApplicationStatus,
  JobListingRecord,
  LegalDocumentRecord,
  LegalDocumentSlug,
  NewsletterSubscriberRecord,
  PartnerAccountRecord,
  PartnerApplicationRecord,
  PartnerApplicationStatus,
  PartnerCategory,
  PublicPlatformHealthStatus,
  SecurityReportCategory,
  SecurityReportRecord,
  SecurityReportSeverity,
  SecurityReportStatus,
  UploadedFileMetadata,
} from '../shared/types.ts';

async function cmsFetch<T>(urlPath: string, init?: RequestInit & { admin?: boolean }): Promise<T> {
  const csrf = getCsrfTokenFromCookie();
  let fbToken: string | null = null;
  if (init?.admin && auth.currentUser) {
    try {
      fbToken = await auth.currentUser.getIdToken();
    } catch {
      fbToken = null;
    }
  }
  const adminToken = init?.admin ? getAdminSessionToken() : null;

  let response: Response;
  try {
    response = await fetch(buildApiUrl(urlPath), {
      ...init,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'MeshPilot',
        ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
        ...(fbToken ? { Authorization: `Bearer ${fbToken}` } : {}),
        ...(adminToken ? { 'X-Admin-Session': adminToken } : {}),
        ...(init?.headers ?? {}),
      },
    });
  } catch {
    throw new Error('Unable to connect to the server. Please try again.');
  }

  const raw = await response.text();
  let parsed: Record<string, unknown> = {};
  if (raw.trim()) {
    try {
      parsed = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      if (response.ok) {
        throw new Error('Unexpected response format received from server.');
      }
    }
  }

  if (!response.ok) {
    const errMsg =
      typeof parsed.error === 'string' && parsed.error
        ? parsed.error
        : `Request failed with status ${response.status}.`;
    throw new Error(errMsg);
  }

  return parsed as T;
}

export async function fileToBase64Payload(file: File): Promise<{
  fileName: string;
  mimeType: string;
  contentBase64: string;
}> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',').pop() || '' : result;
      if (!base64) {
        reject(new Error('Could not read selected file.'));
        return;
      }
      resolve({
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        contentBase64: base64,
      });
    };
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}

// --- Public CMS Endpoints ---

export async function fetchPublicBlogPosts(params?: {
  category?: string;
  search?: string;
  page?: number;
  limit?: number;
}): Promise<{
  items: BlogPostRecord[];
  featured: BlogPostRecord | null;
  total: number;
  page: number;
  totalPages: number;
  categories: BlogCategory[];
}> {
  const qs = new URLSearchParams();
  if (params?.category) qs.set('category', params.category);
  if (params?.search) qs.set('search', params.search);
  if (params?.page) qs.set('page', String(params.page));
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return cmsFetch(`/api/cms/blog${suffix}`, { method: 'GET' });
}

export async function fetchPublicBlogPostBySlug(slug: string): Promise<{
  post: BlogPostRecord;
  related: BlogPostRecord[];
}> {
  return cmsFetch(`/api/cms/blog/${encodeURIComponent(slug)}`, { method: 'GET' });
}

export async function fetchPublicCareers(): Promise<JobListingRecord[]> {
  const res = await cmsFetch<{ ok: boolean; jobs: JobListingRecord[] }>('/api/cms/careers', {
    method: 'GET',
  });
  return res.jobs;
}

export async function submitJobApplication(params: {
  name: string;
  email: string;
  roleTitle: string;
  jobId?: string;
  portfolioUrl?: string;
  introduction: string;
  resumeFile: { fileName: string; mimeType: string; contentBase64: string };
  website_hp?: string;
}): Promise<{ id: string; message: string }> {
  return cmsFetch('/api/cms/careers/apply', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function submitPartnerApplication(params: {
  fullName: string;
  businessName: string;
  workEmail: string;
  websiteUrl: string;
  country: string;
  partnershipType: PartnerCategory;
  estimatedCustomers: string;
  shortDescription: string;
  additionalInfo?: string;
  website_hp?: string;
}): Promise<{ id: string; message: string }> {
  return cmsFetch('/api/cms/partners/apply', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function submitSecurityReport(params: {
  reporterName?: string;
  reporterEmail: string;
  category: SecurityReportCategory;
  affectedUrlOrComponent: string;
  description: string;
  stepsToReproduce: string;
  attachmentFile?: { fileName: string; mimeType: string; contentBase64: string };
  website_hp?: string;
}): Promise<{ id: string; message: string }> {
  return cmsFetch('/api/cms/security/report', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function fetchPublicGuides(): Promise<GuideArticleRecord[]> {
  const res = await cmsFetch<{ ok: boolean; items: GuideArticleRecord[] }>('/api/cms/guides', {
    method: 'GET',
  });
  return res.items;
}

export async function fetchPublicGuideBySlug(slug: string): Promise<{
  guide: GuideArticleRecord;
  relatedPosts: BlogPostRecord[];
}> {
  return cmsFetch(`/api/cms/guides/${encodeURIComponent(slug)}`, { method: 'GET' });
}

export async function fetchPublicFaqs(): Promise<{ items: FaqItemRecord[]; topics: FaqTopic[] }> {
  return cmsFetch('/api/cms/faqs', { method: 'GET' });
}

export async function fetchPublicChangelog(): Promise<ChangelogEntryRecord[]> {
  const res = await cmsFetch<{ ok: boolean; items: ChangelogEntryRecord[] }>('/api/cms/changelog', {
    method: 'GET',
  });
  return res.items;
}

export async function fetchPublicLegalDocument(slug: LegalDocumentSlug): Promise<LegalDocumentRecord> {
  const res = await cmsFetch<{ ok: boolean; document: LegalDocumentRecord }>(
    `/api/cms/legal/${encodeURIComponent(slug)}`,
    { method: 'GET' }
  );
  return res.document;
}

export async function fetchPublicPlatformHealth(): Promise<PublicPlatformHealthStatus> {
  const res = await cmsFetch<{ ok: boolean; status: PublicPlatformHealthStatus }>('/api/cms/status', {
    method: 'GET',
  });
  return res.status;
}

export async function subscribeNewsletter(params: {
  email: string;
  source?: string;
  website_hp?: string;
}): Promise<{ subscribed: boolean; message: string }> {
  return cmsFetch('/api/cms/newsletter/subscribe', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

// --- Admin CMS Endpoints ---

export interface AdminCmsOverviewResponse {
  ok: boolean;
  allowedSections: CmsPermissionKey[];
  blogPosts: BlogPostRecord[];
  guides: GuideArticleRecord[];
  faqs: FaqItemRecord[];
  changelogEntries: ChangelogEntryRecord[];
  legalDocuments: Partial<Record<LegalDocumentSlug, LegalDocumentRecord>>;
  jobListings: JobListingRecord[];
  jobApplications: JobApplicationRecord[];
  partnerApplications: PartnerApplicationRecord[];
  partners: PartnerAccountRecord[];
  securityReports: SecurityReportRecord[];
  contactSubmissions: ContactSubmission[];
  newsletterSubscribers: NewsletterSubscriberRecord[];
}

export async function fetchAdminCmsOverview(): Promise<AdminCmsOverviewResponse> {
  return cmsFetch('/api/admin/cms/overview', { method: 'GET', admin: true });
}

export async function saveAdminBlogPost(post: Partial<BlogPostRecord>): Promise<BlogPostRecord> {
  const res = await cmsFetch<{ ok: boolean; post: BlogPostRecord }>('/api/admin/cms/blog', {
    method: 'POST',
    admin: true,
    body: JSON.stringify(post),
  });
  return res.post;
}

export async function deleteAdminBlogPost(id: string): Promise<void> {
  await cmsFetch(`/api/admin/cms/blog/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    admin: true,
  });
}

export async function saveAdminJobListing(job: Partial<JobListingRecord>): Promise<JobListingRecord> {
  const res = await cmsFetch<{ ok: boolean; job: JobListingRecord }>('/api/admin/cms/careers/jobs', {
    method: 'POST',
    admin: true,
    body: JSON.stringify(job),
  });
  return res.job;
}

export async function deleteAdminJobListing(id: string): Promise<void> {
  await cmsFetch(`/api/admin/cms/careers/jobs/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    admin: true,
  });
}

export async function updateAdminJobApplication(
  id: string,
  patch: { status?: JobApplicationStatus; adminNotes?: string }
): Promise<JobApplicationRecord> {
  const res = await cmsFetch<{ ok: boolean; application: JobApplicationRecord }>(
    `/api/admin/cms/careers/applications/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      admin: true,
      body: JSON.stringify(patch),
    }
  );
  return res.application;
}

export async function updateAdminPartnerApplication(
  id: string,
  patch: { status?: PartnerApplicationStatus; adminNotes?: string; commissionNote?: string }
): Promise<{ application: PartnerApplicationRecord; partner?: PartnerAccountRecord }> {
  return cmsFetch(`/api/admin/cms/partners/applications/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    admin: true,
    body: JSON.stringify(patch),
  });
}

export async function saveAdminPartnerAccount(
  partner: Partial<PartnerAccountRecord>
): Promise<PartnerAccountRecord> {
  const res = await cmsFetch<{ ok: boolean; partner: PartnerAccountRecord }>('/api/admin/cms/partners', {
    method: 'POST',
    admin: true,
    body: JSON.stringify(partner),
  });
  return res.partner;
}

export async function updateAdminSecurityReport(
  id: string,
  patch: { status?: SecurityReportStatus; severity?: SecurityReportSeverity; adminNotes?: string }
): Promise<SecurityReportRecord> {
  const res = await cmsFetch<{ ok: boolean; report: SecurityReportRecord }>(
    `/api/admin/cms/security/reports/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      admin: true,
      body: JSON.stringify(patch),
    }
  );
  return res.report;
}

export async function saveAdminFaq(faq: Partial<FaqItemRecord>): Promise<FaqItemRecord> {
  const res = await cmsFetch<{ ok: boolean; faq: FaqItemRecord }>('/api/admin/cms/faqs', {
    method: 'POST',
    admin: true,
    body: JSON.stringify(faq),
  });
  return res.faq;
}

export async function deleteAdminFaq(id: string): Promise<void> {
  await cmsFetch(`/api/admin/cms/faqs/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    admin: true,
  });
}

export async function saveAdminGuide(guide: Partial<GuideArticleRecord>): Promise<GuideArticleRecord> {
  const res = await cmsFetch<{ ok: boolean; guide: GuideArticleRecord }>('/api/admin/cms/guides', {
    method: 'POST',
    admin: true,
    body: JSON.stringify(guide),
  });
  return res.guide;
}

export async function deleteAdminGuide(id: string): Promise<void> {
  await cmsFetch(`/api/admin/cms/guides/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    admin: true,
  });
}

export async function saveAdminChangelog(
  entry: Partial<ChangelogEntryRecord>
): Promise<ChangelogEntryRecord> {
  const res = await cmsFetch<{ ok: boolean; entry: ChangelogEntryRecord }>('/api/admin/cms/changelog', {
    method: 'POST',
    admin: true,
    body: JSON.stringify(entry),
  });
  return res.entry;
}

export async function deleteAdminChangelog(id: string): Promise<void> {
  await cmsFetch(`/api/admin/cms/changelog/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    admin: true,
  });
}

export async function updateAdminLegalDocument(
  slug: LegalDocumentSlug,
  doc: Partial<LegalDocumentRecord>
): Promise<LegalDocumentRecord> {
  const res = await cmsFetch<{ ok: boolean; document: LegalDocumentRecord }>(
    `/api/admin/cms/legal/${encodeURIComponent(slug)}`,
    {
      method: 'PUT',
      admin: true,
      body: JSON.stringify(doc),
    }
  );
  return res.document;
}

export async function deleteAdminNewsletterSubscriber(id: string): Promise<void> {
  await cmsFetch(`/api/admin/cms/newsletter/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    admin: true,
  });
}

export async function uploadAdminCmsMedia(file: File): Promise<{
  file: UploadedFileMetadata;
  url: string;
}> {
  const payload = await fileToBase64Payload(file);
  return cmsFetch('/api/admin/cms/media', {
    method: 'POST',
    admin: true,
    body: JSON.stringify(payload),
  });
}

export async function downloadAdminCmsFile(fileId: string, fallbackName: string): Promise<void> {
  let fbToken: string | null = null;
  if (auth.currentUser) {
    try {
      fbToken = await auth.currentUser.getIdToken();
    } catch {
      fbToken = null;
    }
  }
  const adminToken = getAdminSessionToken();
  const response = await fetch(buildApiUrl(`/api/admin/cms/files/${encodeURIComponent(fileId)}`), {
    method: 'GET',
    credentials: 'include',
    headers: {
      ...(fbToken ? { Authorization: `Bearer ${fbToken}` } : {}),
      ...(adminToken ? { 'X-Admin-Session': adminToken } : {}),
    },
  });
  if (!response.ok) {
    throw new Error(`Failed to download file (${response.status}).`);
  }
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = fallbackName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}
