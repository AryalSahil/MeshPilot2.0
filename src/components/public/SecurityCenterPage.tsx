import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Database,
  FileUp,
  KeyRound,
  Lock,
  Send,
  Server,
  ShieldCheck,
} from 'lucide-react';
import { fileToBase64Payload, submitSecurityReport } from '../../lib/cmsApiClient.ts';
import { useGsapReveal } from '../../lib/gsapAnimations.ts';
import { usePageSeo } from '../../lib/usePageSeo.ts';
import { SECURITY_REPORT_CATEGORIES } from '../../shared/cmsDefaults.ts';
import type { SecurityReportCategory } from '../../shared/types.ts';
import { MP_INPUT_CLASS, MpBadge, MpButton, MpCard } from '../ui/MonochromePrimitives.tsx';
import type { PublicRoute } from './publicTypes.ts';

interface SecurityCenterPageProps {
  mode: 'overview' | 'report';
  onNavigate: (route: PublicRoute) => void;
}

const IMPLEMENTED_CONTROLS = [
  {
    icon: Lock,
    title: 'Application Security & SSRF Boundary',
    items: [
      'Pre-execution and post-DNS resolution SSRF guards block loopback, RFC 1918 private networks, link-local ranges, and cloud metadata endpoints.',
      'CSRF token enforcement, rate limiting on authentication and public forms, and strict server-side input validation across all routes.',
      'Role-Based Access Control (RBAC) strictly separates customer workspaces from administrator portals.',
    ],
  },
  {
    icon: Database,
    title: 'Data Protection & Key Isolation',
    items: [
      'Upstream diagnostic, AI, and payment secrets remain strictly isolated in server-side runtime environments and are never exposed to client bundles.',
      'User diagnostic scans, authorized targets, and generated reports are isolated by authenticated account ownership checks.',
      'Uploaded files and attachments are validated by magic bytes/file size and stored outside public web directories.',
    ],
  },
  {
    icon: Server,
    title: 'Infrastructure & Execution Guardrails',
    items: [
      'Authorized port scanning enforces explicit user ownership confirmation before TCP probes run.',
      'Background PDF/CSV/JSON report jobs and quota checks are verified atomically on the backend server prior to execution.',
      'Security audit logging records administrative mutations, session sign-ins, and account modifications.',
    ],
  },
  {
    icon: KeyRound,
    title: 'Account & Session Security',
    items: [
      'Password hashing with bcrypt/scrypt-class primitives, HttpOnly signed session cookies, and optional TOTP two-factor authentication for administrators.',
      'Customers can rotate account passwords and revoke all active sessions immediately from Profile -> Security Settings.',
      'Strict Free-tier signup defaults ensure paid features cannot be unlocked via client-side state tampering.',
    ],
  },
];

const PLANNED_EVALUATIONS = [
  'Independent external third-party penetration testing prior to formal compliance attestation.',
  'Formal compliance framework evaluations (such as SOC 2 or ISO 27001 readiness reviews) once scheduled and verified.',
  'Automated continuous dependency provenance & SBOM attestation workflows across deployment pipelines.',
];

const ACCEPTED_ATTACHMENT_EXTS = ['.txt', '.md', '.pdf', '.png', '.jpg', '.jpeg', '.json'];
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function SecurityCenterPage({ mode, onNavigate }: SecurityCenterPageProps) {
  usePageSeo({
    title:
      mode === 'report'
        ? 'Responsible Disclosure & Security Report – MeshPilot'
        : 'Security Center – MeshPilot Architecture & Trust Controls',
    description:
      mode === 'report'
        ? 'Submit a responsible security vulnerability report directly to the MeshPilot engineering and security team.'
        : 'Review MeshPilot’s implemented application security, SSRF boundaries, key isolation, account controls, and responsible disclosure process.',
    canonicalPath: mode === 'report' ? '/security/report' : '/security',
  });

  const pageRef = useRef<HTMLDivElement>(null);
  useGsapReveal(pageRef, [mode]);

  const [reporterName, setReporterName] = useState('');
  const [reporterEmail, setReporterEmail] = useState('');
  const [category, setCategory] = useState<SecurityReportCategory>('Authentication / Authorization');
  const [affectedUrlOrComponent, setAffectedUrlOrComponent] = useState('');
  const [description, setDescription] = useState('');
  const [stepsToReproduce, setStepsToReproduce] = useState('');
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [websiteHp, setWebsiteHp] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);

  const handleAttachmentChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0] ?? null;
    if (!file) {
      setAttachmentFile(null);
      return;
    }
    const lower = file.name.toLowerCase();
    if (!ACCEPTED_ATTACHMENT_EXTS.some((ext) => lower.endsWith(ext))) {
      setError('Attachment must be .txt, .md, .pdf, .png, .jpg, .jpeg, or .json.');
      e.target.value = '';
      setAttachmentFile(null);
      return;
    }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      setError('Attachment size must be 5 MB or smaller.');
      e.target.value = '';
      setAttachmentFile(null);
      return;
    }
    setAttachmentFile(file);
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!EMAIL_PATTERN.test(reporterEmail.trim())) {
      setError('Please enter a valid contact email address.');
      return;
    }
    if (!affectedUrlOrComponent.trim()) {
      setError('Please specify the affected URL, API endpoint, or component.');
      return;
    }
    if (description.trim().length < 20) {
      setError('Please provide a clear description (at least 20 characters).');
      return;
    }
    if (stepsToReproduce.trim().length < 15) {
      setError('Please provide actionable reproduction steps (at least 15 characters).');
      return;
    }

    setSubmitting(true);
    try {
      const attachmentPayload = attachmentFile
        ? await fileToBase64Payload(attachmentFile)
        : undefined;
      const res = await submitSecurityReport({
        ...(reporterName.trim() ? { reporterName: reporterName.trim() } : {}),
        reporterEmail: reporterEmail.trim(),
        category,
        affectedUrlOrComponent: affectedUrlOrComponent.trim(),
        description: description.trim(),
        stepsToReproduce: stepsToReproduce.trim(),
        ...(attachmentPayload ? { attachmentFile: attachmentPayload } : {}),
        website_hp: websiteHp,
      });
      setSubmittedRef(res.id);
      setReporterName('');
      setReporterEmail('');
      setAffectedUrlOrComponent('');
      setDescription('');
      setStepsToReproduce('');
      setAttachmentFile(null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to submit your report right now. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (mode === 'report') {
    return (
      <div
        ref={pageRef}
        className="bg-[#F7F8FC] dark:bg-[#0B1020] text-[#172033] dark:text-[#F8FAFC] py-16 lg:py-24 transition-colors"
      >
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => onNavigate('/security')}
              className="text-xs font-mono text-[#7C3AED] dark:text-[#38BDF8] hover:underline cursor-pointer"
            >
              ← Back to Security Center
            </button>
            <h1
              data-gsap="hero-stagger"
              className="text-3xl sm:text-4xl font-bold tracking-tight text-[#172033] dark:text-[#F8FAFC]"
            >
              Responsible Security Disclosure
            </h1>
            <p
              data-gsap="hero-stagger"
              className="text-sm sm:text-base text-[#596579] dark:text-[#A7B1C5] leading-relaxed"
            >
              Submit potential security findings directly to our platform administration console.
              Please avoid accessing customer records, exfiltrating data beyond minimal proof of
              concept, or degrading service availability during research.
            </p>
          </div>

          <MpCard data-gsap="fade-up" className="p-6 sm:p-8 rounded-2xl">
            {submittedRef ? (
              <div className="py-8 text-center space-y-4 bg-[#F7F8FC] dark:bg-[#10182B] rounded-xl border border-[#E4E8F0] dark:border-[#293650] p-6">
                <div className="w-12 h-12 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-xl font-semibold text-[#172033] dark:text-[#F8FAFC]">
                    Security Report Logged
                  </h2>
                  <p className="text-sm text-[#596579] dark:text-[#A7B1C5]">
                    Your report has been persisted for engineering triage. Reference ID:{' '}
                    <span className="font-mono font-semibold text-[#172033] dark:text-[#F8FAFC]">
                      {submittedRef}
                    </span>
                  </p>
                </div>
                <div className="flex flex-wrap justify-center gap-3">
                  <MpButton variant="outline" size="sm" onClick={() => setSubmittedRef(null)}>
                    Submit Another Report
                  </MpButton>
                  <MpButton variant="primary" size="sm" onClick={() => onNavigate('/security')}>
                    Return to Security Center
                  </MpButton>
                </div>
              </div>
            ) : (
              <form onSubmit={handleReportSubmit} noValidate className="space-y-5">
                <div className="hidden" aria-hidden="true">
                  <label htmlFor="sec-hp">Leave empty</label>
                  <input
                    id="sec-hp"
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
                      htmlFor="sec-name"
                      className="block text-xs font-medium text-[#172033] dark:text-[#F8FAFC]"
                    >
                      Your Name / Handle (Optional)
                    </label>
                    <input
                      id="sec-name"
                      type="text"
                      maxLength={120}
                      value={reporterName}
                      onChange={(e) => setReporterName(e.target.value)}
                      placeholder="Researcher handle or name"
                      className={MP_INPUT_CLASS}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="sec-email"
                      className="block text-xs font-medium text-[#172033] dark:text-[#F8FAFC]"
                    >
                      Contact Email <span className="text-[#7C3AED] dark:text-[#8B5CF6]">*</span>
                    </label>
                    <input
                      id="sec-email"
                      type="email"
                      required
                      maxLength={320}
                      value={reporterEmail}
                      onChange={(e) => setReporterEmail(e.target.value)}
                      placeholder="researcher@domain.com"
                      className={MP_INPUT_CLASS}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="sec-cat"
                      className="block text-xs font-medium text-[#172033] dark:text-[#F8FAFC]"
                    >
                      Issue Category
                    </label>
                    <select
                      id="sec-cat"
                      value={category}
                      onChange={(e) => setCategory(e.target.value as SecurityReportCategory)}
                      className={MP_INPUT_CLASS}
                    >
                      {SECURITY_REPORT_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="sec-comp"
                      className="block text-xs font-medium text-[#172033] dark:text-[#F8FAFC]"
                    >
                      Affected URL / Endpoint / Component{' '}
                      <span className="text-[#7C3AED] dark:text-[#8B5CF6]">*</span>
                    </label>
                    <input
                      id="sec-comp"
                      type="text"
                      required
                      maxLength={300}
                      value={affectedUrlOrComponent}
                      onChange={(e) => setAffectedUrlOrComponent(e.target.value)}
                      placeholder="e.g., /api/scan or /dashboard/profile"
                      className={MP_INPUT_CLASS}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="sec-desc"
                    className="block text-xs font-medium text-[#172033] dark:text-[#F8FAFC]"
                  >
                    Vulnerability Summary &amp; Impact{' '}
                    <span className="text-[#7C3AED] dark:text-[#8B5CF6]">*</span>
                  </label>
                  <textarea
                    id="sec-desc"
                    rows={4}
                    required
                    maxLength={4000}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Explain the security behavior observed and potential impact..."
                    className={`${MP_INPUT_CLASS} resize-y`}
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="sec-steps"
                    className="block text-xs font-medium text-[#172033] dark:text-[#F8FAFC]"
                  >
                    Steps to Reproduce <span className="text-[#7C3AED] dark:text-[#8B5CF6]">*</span>
                  </label>
                  <textarea
                    id="sec-steps"
                    rows={5}
                    required
                    maxLength={6000}
                    value={stepsToReproduce}
                    onChange={(e) => setStepsToReproduce(e.target.value)}
                    placeholder="1. Send request...&#10;2. Observe behavior..."
                    className={`${MP_INPUT_CLASS} font-mono resize-y`}
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="sec-file"
                    className="block text-xs font-medium text-[#172033] dark:text-[#F8FAFC]"
                  >
                    Optional Proof-of-Concept Attachment (.txt, .md, .pdf, .png, .jpg, .json — Max 5
                    MB)
                  </label>
                  <div className="flex flex-wrap items-center gap-3 p-3.5 rounded-lg bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
                    <FileUp className="w-4 h-4 text-[#7C3AED] dark:text-[#8B5CF6] shrink-0" />
                    <input
                      id="sec-file"
                      type="file"
                      accept=".txt,.md,.pdf,.png,.jpg,.jpeg,.json"
                      onChange={handleAttachmentChange}
                      className="text-xs text-[#596579] dark:text-[#A7B1C5] file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border file:border-[#E4E8F0] dark:file:border-[#293650] file:text-xs file:font-semibold file:bg-white dark:file:bg-[#151F35] file:text-[#172033] dark:file:text-[#F8FAFC] hover:file:bg-[#F0F2FA] dark:hover:file:bg-[#1B2740] file:cursor-pointer"
                    />
                    {attachmentFile && (
                      <span className="text-xs font-mono text-[#172033] dark:text-[#F8FAFC]">
                        {attachmentFile.name} ({Math.max(1, Math.round(attachmentFile.size / 1024))}{' '}
                        KB)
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
                  <span>{submitting ? 'Submitting Report...' : 'Submit Security Report'}</span>
                </MpButton>
              </form>
            )}
          </MpCard>
        </div>
      </div>
    );
  }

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
              MeshPilot Security Center
            </MpBadge>
          </div>
          <h1
            data-gsap="hero-stagger"
            className="text-3xl sm:text-4xl lg:text-[48px] font-bold tracking-[-0.03em] leading-[1.08] text-[#172033] dark:text-[#F8FAFC]"
          >
            Security Is Built Into Everything We Do
          </h1>
          <p
            data-gsap="hero-stagger"
            className="text-base sm:text-lg text-[#596579] dark:text-[#A7B1C5] leading-relaxed"
          >
            A security and diagnostic platform earns trust through verifiable architecture. Below is
            an accurate summary of the controls currently enforced in MeshPilot alongside our
            responsible disclosure channel.
          </p>
          <div data-gsap="hero-stagger" className="pt-2 flex flex-wrap gap-3">
            <MpButton variant="primary" onClick={() => onNavigate('/security/report')}>
              <ShieldCheck className="w-4 h-4" />
              <span>Report a Security Vulnerability</span>
            </MpButton>
            <MpButton variant="outline" onClick={() => onNavigate('/acceptable-use')}>
              <span>Acceptable Use Policy</span>
              <ArrowRight className="w-4 h-4" />
            </MpButton>
          </div>
        </section>

        {/* Implemented Controls */}
        <section className="space-y-6">
          <div data-gsap="fade-up" className="space-y-1">
            <h2 className="text-xl font-bold text-[#172033] dark:text-[#F8FAFC]">
              Implemented Security Controls
            </h2>
            <p className="text-sm text-[#596579] dark:text-[#A7B1C5]">
              Active technical safeguards enforced across our application runtime and API routes.
            </p>
          </div>
          <div data-gsap="stagger-group" className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {IMPLEMENTED_CONTROLS.map((block) => {
              const Icon = block.icon;
              return (
                <MpCard
                  key={block.title}
                  data-gsap="stagger-item"
                  interactive
                  className="p-6 space-y-4 rounded-2xl"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-lg bg-[#7C3AED]/10 dark:bg-[#8B5CF6]/15 border border-[#7C3AED]/20 dark:border-[#8B5CF6]/25 flex items-center justify-center shrink-0">
                      <Icon className="w-5 h-5 text-[#7C3AED] dark:text-[#C4B5FD]" />
                    </div>
                    <h3 className="text-base font-semibold text-[#172033] dark:text-[#F8FAFC]">
                      {block.title}
                    </h3>
                  </div>
                  <ul className="space-y-2.5 text-xs text-[#596579] dark:text-[#A7B1C5] leading-relaxed list-disc pl-4">
                    {block.items.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </MpCard>
              );
            })}
          </div>
        </section>

        {/* Trust & Compliance Transparency */}
        <section data-gsap="fade-up" className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <MpCard soft className="lg:col-span-7 rounded-2xl p-6 sm:p-8 space-y-4">
            <div className="text-xs font-mono uppercase tracking-wider text-[#7C3AED] dark:text-[#38BDF8]">
              Trust &amp; Evaluation Transparency
            </div>
            <h2 className="text-xl font-bold text-[#172033] dark:text-[#F8FAFC]">
              Implemented Controls vs. Planned Evaluations
            </h2>
            <p className="text-sm text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
              MeshPilot does not claim third-party SOC 2, ISO 27001, or completed external audit
              certifications until formal evaluations are completed and verified. Our focus today is
              enforcing concrete engineering controls in production while preparing for structured
              future assessments:
            </p>
            <ul className="space-y-2 text-xs text-[#596579] dark:text-[#A7B1C5] leading-relaxed list-disc pl-4">
              {PLANNED_EVALUATIONS.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </MpCard>

          <div className="lg:col-span-5 rounded-2xl bg-gradient-to-br from-[#10182B] via-[#151F35] to-[#1B2740] text-[#F8FAFC] border border-[#293650] p-6 sm:p-8 flex flex-col justify-between space-y-5 shadow-[0_18px_40px_rgba(11,16,32,0.22)]">
            <div className="space-y-3">
              <div className="w-10 h-10 rounded-lg bg-[#8B5CF6]/15 border border-[#8B5CF6]/30 flex items-center justify-center">
                <AlertTriangle className="w-5 h-5 text-[#C4B5FD]" />
              </div>
              <h2 className="text-lg font-bold text-[#F8FAFC]">
                Coordinated Vulnerability Disclosure
              </h2>
              <p className="text-xs text-[#A7B1C5] leading-relaxed">
                Found a bug in authentication, SSRF validation, RBAC enforcement, or report
                generation? Submit a detailed report directly through our dedicated disclosure
                intake form so it routes straight to administrative security triage.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <MpButton
                variant="primary"
                size="sm"
                onClick={() => onNavigate('/security/report')}
              >
                <span>Open Disclosure Form</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </MpButton>
              <button
                type="button"
                onClick={() => onNavigate('/contact')}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#1B2740] hover:bg-[#233252] text-[#F8FAFC] border border-[#293650] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                General Security Inquiry
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
