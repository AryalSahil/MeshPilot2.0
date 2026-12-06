import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Briefcase,
  CheckCircle2,
  Compass,
  FileUp,
  Layers,
  Send,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import {
  fetchPublicCareers,
  fileToBase64Payload,
  submitJobApplication,
} from '../../lib/cmsApiClient.ts';
import { useGsapReveal } from '../../lib/gsapAnimations.ts';
import { usePageSeo } from '../../lib/usePageSeo.ts';
import type { JobListingRecord } from '../../shared/types.ts';
import { MP_INPUT_CLASS, MpBadge, MpButton, MpCard, MpSkeleton } from '../ui/MonochromePrimitives.tsx';
import type { PublicRoute } from './publicTypes.ts';

interface CareersPageProps {
  onNavigate: (route: PublicRoute) => void;
}

const WORKING_PRINCIPLES = [
  {
    icon: Terminal,
    title: 'Engineering Clarity First',
    description:
      'We build diagnostic software that turns noisy DNS, HTTP, TLS, and TCP responses into transparent, deterministic telemetry.',
  },
  {
    icon: ShieldCheck,
    title: 'Security by Default',
    description:
      'Every feature begins with strict backend authorization, SSRF private-network blocking, and clean secret isolation.',
  },
  {
    icon: Compass,
    title: 'Practical Autonomy',
    description:
      'Small teams shipping focused improvements across full-stack TypeScript, network diagnostics, and reliable cloud APIs.',
  },
  {
    icon: Layers,
    title: 'Honest Product Craft',
    description:
      'No inflated metrics or black-box claims—every chart, report, and quota counter reflects real backend execution.',
  },
];

const ACCEPTED_RESUME_EXTENSIONS = ['.pdf', '.doc', '.docx'];
const MAX_RESUME_BYTES = 5 * 1024 * 1024;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function CareersPage({ onNavigate }: CareersPageProps) {
  usePageSeo({
    title: 'Careers – Build Website Visibility Tools at MeshPilot',
    description:
      'Explore working principles, open roles, or submit a general interest engineering application at MeshPilot.',
    canonicalPath: '/careers',
  });

  const pageRef = useRef<HTMLDivElement>(null);
  useGsapReveal(pageRef, []);

  const [jobs, setJobs] = useState<JobListingRecord[]>([]);
  const [loadingJobs, setLoadingJobs] = useState(true);

  const [selectedJobId, setSelectedJobId] = useState<string>('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [roleTitle, setRoleTitle] = useState('');
  const [portfolioUrl, setPortfolioUrl] = useState('');
  const [introduction, setIntroduction] = useState('');
  const [resumeFile, setResumeFile] = useState<File | null>(null);
  const [websiteHp, setWebsiteHp] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetchPublicCareers()
      .then((list) => {
        if (active) setJobs(list);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingJobs(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSelectRoleForApplication = (job: JobListingRecord) => {
    setSelectedJobId(job.id);
    setRoleTitle(job.title);
    setSubmittedRef(null);
    const formEl = document.getElementById('careers-application-form');
    if (formEl) {
      formEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0] ?? null;
    if (!file) {
      setResumeFile(null);
      return;
    }
    const lower = file.name.toLowerCase();
    if (!ACCEPTED_RESUME_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
      setError('Resume must be a .pdf, .doc, or .docx document.');
      e.target.value = '';
      setResumeFile(null);
      return;
    }
    if (file.size > MAX_RESUME_BYTES) {
      setError('Resume file size must be 5 MB or smaller.');
      e.target.value = '';
      setResumeFile(null);
      return;
    }
    setResumeFile(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanName = name.trim();
    const cleanEmail = email.trim();
    const cleanRole = roleTitle.trim();
    const cleanIntro = introduction.trim();
    const cleanPortfolio = portfolioUrl.trim();

    if (!cleanName || cleanName.length > 120) {
      setError('Please enter your full name.');
      return;
    }
    if (!EMAIL_PATTERN.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (!cleanRole) {
      setError('Please specify the role or area of interest.');
      return;
    }
    if (cleanIntro.length < 20) {
      setError('Please provide a short introduction (at least 20 characters).');
      return;
    }
    if (!resumeFile) {
      setError('Please attach your resume (.pdf, .doc, or .docx, max 5 MB).');
      return;
    }

    setSubmitting(true);
    try {
      const payload = await fileToBase64Payload(resumeFile);
      const res = await submitJobApplication({
        name: cleanName,
        email: cleanEmail,
        roleTitle: cleanRole,
        ...(selectedJobId ? { jobId: selectedJobId } : {}),
        ...(cleanPortfolio ? { portfolioUrl: cleanPortfolio } : {}),
        introduction: cleanIntro,
        resumeFile: payload,
        website_hp: websiteHp,
      });
      setSubmittedRef(res.id);
      setName('');
      setEmail('');
      setRoleTitle('');
      setSelectedJobId('');
      setPortfolioUrl('');
      setIntroduction('');
      setResumeFile(null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to submit your application right now. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      ref={pageRef}
      className="bg-[#F7F8FC] dark:bg-[#0B1020] text-[#172033] dark:text-[#F8FAFC] py-16 lg:py-24 transition-colors"
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-16">
        {/* Hero */}
        <section className="max-w-3xl space-y-4">
          <div data-gsap="hero-stagger">
            <MpBadge tone="accent" className="font-mono uppercase tracking-[0.12em]">
              Careers at MeshPilot
            </MpBadge>
          </div>
          <h1
            data-gsap="hero-stagger"
            className="text-3xl sm:text-4xl lg:text-[48px] font-bold tracking-[-0.03em] leading-[1.08] text-[#172033] dark:text-[#F8FAFC]"
          >
            Build the Future of Website Visibility
          </h1>
          <p
            data-gsap="hero-stagger"
            className="text-base sm:text-lg text-[#596579] dark:text-[#A7B1C5] leading-relaxed"
          >
            MeshPilot helps developers, agencies, and security teams inspect DNS zones, TLS
            certificates, HTTP reliability, network latency, and exposed services in one workspace.
            Explore how we build software and reach out if you would like to collaborate with us.
          </p>
        </section>

        {/* Working Principles */}
        <section className="space-y-6">
          <div data-gsap="fade-up" className="space-y-1.5">
            <h2 className="text-xl font-bold text-[#172033] dark:text-[#F8FAFC]">
              Why Work at MeshPilot
            </h2>
            <p className="text-sm text-[#596579] dark:text-[#A7B1C5]">
              Our engineering culture focuses on measurable reliability, security discipline, and
              direct product ownership.
            </p>
          </div>
          <div data-gsap="stagger-group" className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {WORKING_PRINCIPLES.map((item) => {
              const Icon = item.icon;
              return (
                <MpCard
                  key={item.title}
                  data-gsap="stagger-item"
                  interactive
                  className="p-6 space-y-3"
                >
                  <div className="w-10 h-10 rounded-lg bg-[#7C3AED]/10 dark:bg-[#8B5CF6]/15 border border-[#7C3AED]/20 dark:border-[#8B5CF6]/25 flex items-center justify-center">
                    <Icon className="w-5 h-5 text-[#7C3AED] dark:text-[#C4B5FD]" />
                  </div>
                  <h3 className="text-base font-semibold text-[#172033] dark:text-[#F8FAFC]">
                    {item.title}
                  </h3>
                  <p className="text-sm text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
                    {item.description}
                  </p>
                </MpCard>
              );
            })}
          </div>
        </section>

        {/* Live Open Positions */}
        <section data-gsap="fade-up" className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-[#172033] dark:text-[#F8FAFC]">
                Current Openings
              </h2>
              <p className="text-xs text-[#596579] dark:text-[#A7B1C5] mt-1">
                Published directly from our active hiring registry.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/about')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#7C3AED] dark:text-[#A78BFA] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>About MeshPilot</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {loadingJobs ? (
            <MpSkeleton className="h-32 w-full rounded-2xl" />
          ) : jobs.length === 0 ? (
            <MpCard
              soft
              className="rounded-2xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-2 max-w-2xl">
                <div className="inline-flex items-center gap-2 text-xs font-mono text-[#596579] dark:text-[#A7B1C5]">
                  <Briefcase className="w-4 h-4 text-[#7C3AED] dark:text-[#8B5CF6]" />
                  <span>Hiring Status</span>
                </div>
                <h3 className="text-base font-semibold text-[#172033] dark:text-[#F8FAFC]">
                  No open positions are currently published
                </h3>
                <p className="text-sm text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
                  We do not have active public job requisitions open right now. However, if you build
                  distributed diagnostics, network security tooling, or modern SaaS interfaces,
                  you can submit a general interest profile below for future consideration.
                </p>
              </div>
              <a
                href="#careers-application-form"
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg bg-[#7C3AED] hover:bg-[#6D28D9] dark:bg-[#8B5CF6] dark:hover:bg-[#7C3AED] text-white whitespace-nowrap shrink-0 transition-colors shadow-[0_2px_10px_rgba(124,58,237,0.25)]"
              >
                <span>Submit General Interest</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
            </MpCard>
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {jobs.map((job) => (
                <MpCard key={job.id} className="p-6 space-y-4 rounded-2xl">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                    <div className="space-y-1.5">
                      <div className="text-xs font-mono text-[#7C3AED] dark:text-[#38BDF8]">
                        {job.department} · {job.locationType} · {job.employmentType}
                      </div>
                      <h3 className="text-lg font-bold text-[#172033] dark:text-[#F8FAFC]">
                        {job.title}
                      </h3>
                      <p className="text-sm text-[#596579] dark:text-[#A7B1C5] leading-relaxed max-w-3xl">
                        {job.summary}
                      </p>
                    </div>
                    <MpButton
                      variant="primary"
                      size="sm"
                      onClick={() => handleSelectRoleForApplication(job)}
                    >
                      <span>Apply for this Role</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </MpButton>
                  </div>

                  {(job.responsibilities.length > 0 || job.requirements.length > 0) && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-[#E4E8F0] dark:border-[#293650] text-xs">
                      {job.responsibilities.length > 0 && (
                        <div className="space-y-2">
                          <div className="font-semibold text-[#172033] dark:text-[#F8FAFC] uppercase tracking-wider">
                            Responsibilities
                          </div>
                          <ul className="space-y-1.5 text-[#596579] dark:text-[#A7B1C5] list-disc pl-4">
                            {job.responsibilities.map((item) => (
                              <li key={item}>{item}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {job.requirements.length > 0 && (
                        <div className="space-y-2">
                          <div className="font-semibold text-[#172033] dark:text-[#F8FAFC] uppercase tracking-wider">
                            Requirements
                          </div>
                          <ul className="space-y-1.5 text-[#596579] dark:text-[#A7B1C5] list-disc pl-4">
                            {job.requirements.map((item) => (
                              <li key={item}>{item}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </MpCard>
              ))}
            </div>
          )}
        </section>

        {/* Application Form */}
        <MpCard
          id="careers-application-form"
          data-gsap="fade-up"
          className="rounded-2xl p-6 sm:p-8 space-y-6"
        >
          <div className="space-y-1.5 max-w-2xl">
            <div className="text-xs font-mono uppercase tracking-wider text-[#7C3AED] dark:text-[#38BDF8]">
              Candidate Submission
            </div>
            <h2 className="text-xl font-bold text-[#172033] dark:text-[#F8FAFC]">
              {selectedJobId ? `Apply for ${roleTitle}` : 'Submit Your Profile or Role Interest'}
            </h2>
            <p className="text-xs text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
              Resumes are validated and stored outside public web directories for review strictly by
              authorized MeshPilot administrators.
            </p>
          </div>

          {submittedRef ? (
            <div className="py-8 text-center space-y-4 bg-[#F7F8FC] dark:bg-[#10182B] rounded-xl border border-[#E4E8F0] dark:border-[#293650] p-6">
              <div className="w-12 h-12 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-lg font-semibold text-[#172033] dark:text-[#F8FAFC]">
                  Application Submitted
                </h3>
                <p className="text-sm text-[#596579] dark:text-[#A7B1C5]">
                  Thank you for applying. Reference ID:{' '}
                  <span className="font-mono font-semibold text-[#172033] dark:text-[#F8FAFC]">
                    {submittedRef}
                  </span>
                </p>
              </div>
              <MpButton variant="outline" size="sm" onClick={() => setSubmittedRef(null)}>
                Submit Another Application
              </MpButton>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="space-y-5">
              {/* Honeypot field */}
              <div className="hidden" aria-hidden="true">
                <label htmlFor="careers-hp">Leave empty</label>
                <input
                  id="careers-hp"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={websiteHp}
                  onChange={(e) => setWebsiteHp(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="career-name"
                    className="block text-xs font-medium text-[#172033] dark:text-[#F8FAFC]"
                  >
                    Full Name <span className="text-[#7C3AED] dark:text-[#8B5CF6]">*</span>
                  </label>
                  <input
                    id="career-name"
                    type="text"
                    required
                    maxLength={120}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Alex Rivera"
                    className={MP_INPUT_CLASS}
                  />
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor="career-email"
                    className="block text-xs font-medium text-[#172033] dark:text-[#F8FAFC]"
                  >
                    Email Address <span className="text-[#7C3AED] dark:text-[#8B5CF6]">*</span>
                  </label>
                  <input
                    id="career-email"
                    type="email"
                    required
                    maxLength={320}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@domain.com"
                    className={MP_INPUT_CLASS}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="career-role"
                    className="block text-xs font-medium text-[#172033] dark:text-[#F8FAFC]"
                  >
                    Role / Area of Interest{' '}
                    <span className="text-[#7C3AED] dark:text-[#8B5CF6]">*</span>
                  </label>
                  <input
                    id="career-role"
                    type="text"
                    required
                    maxLength={160}
                    value={roleTitle}
                    onChange={(e) => {
                      setRoleTitle(e.target.value);
                      if (!jobs.some((j) => j.title === e.target.value)) {
                        setSelectedJobId('');
                      }
                    }}
                    placeholder="e.g., Full-Stack TypeScript Engineer, Security Systems"
                    className={MP_INPUT_CLASS}
                  />
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor="career-portfolio"
                    className="block text-xs font-medium text-[#172033] dark:text-[#F8FAFC]"
                  >
                    GitHub / LinkedIn / Portfolio URL (Optional)
                  </label>
                  <input
                    id="career-portfolio"
                    type="url"
                    maxLength={500}
                    value={portfolioUrl}
                    onChange={(e) => setPortfolioUrl(e.target.value)}
                    placeholder="https://github.com/username"
                    className={MP_INPUT_CLASS}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="career-intro"
                  className="block text-xs font-medium text-[#172033] dark:text-[#F8FAFC]"
                >
                  Short Introduction <span className="text-[#7C3AED] dark:text-[#8B5CF6]">*</span>
                </label>
                <textarea
                  id="career-intro"
                  rows={4}
                  required
                  maxLength={3000}
                  value={introduction}
                  onChange={(e) => setIntroduction(e.target.value)}
                  placeholder="Share relevant systems, web security, or SaaS infrastructure experience..."
                  className={`${MP_INPUT_CLASS} resize-y`}
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="career-resume"
                  className="block text-xs font-medium text-[#172033] dark:text-[#F8FAFC]"
                >
                  Resume Attachment (.pdf, .doc, .docx — Max 5 MB){' '}
                  <span className="text-[#7C3AED] dark:text-[#8B5CF6]">*</span>
                </label>
                <div className="flex flex-wrap items-center gap-3 p-3.5 rounded-lg bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
                  <FileUp className="w-4 h-4 text-[#7C3AED] dark:text-[#8B5CF6] shrink-0" />
                  <input
                    id="career-resume"
                    type="file"
                    accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    onChange={handleFileChange}
                    className="text-xs text-[#596579] dark:text-[#A7B1C5] file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border file:border-[#E4E8F0] dark:file:border-[#293650] file:text-xs file:font-semibold file:bg-white dark:file:bg-[#151F35] file:text-[#172033] dark:file:text-[#F8FAFC] hover:file:bg-[#F0F2FA] dark:hover:file:bg-[#1B2740] file:cursor-pointer"
                  />
                  {resumeFile && (
                    <span className="text-xs font-mono text-[#172033] dark:text-[#F8FAFC]">
                      {resumeFile.name} ({Math.max(1, Math.round(resumeFile.size / 1024))} KB)
                    </span>
                  )}
                </div>
              </div>

              {error && (
                <div className="p-3.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300 font-medium">
                  {error}
                </div>
              )}

              <MpButton
                type="submit"
                variant="primary"
                loading={submitting}
                disabled={submitting}
              >
                {!submitting && <Send className="w-4 h-4" />}
                <span>{submitting ? 'Submitting Application...' : 'Submit Application'}</span>
              </MpButton>
            </form>
          )}
        </MpCard>
      </div>
    </div>
  );
}
