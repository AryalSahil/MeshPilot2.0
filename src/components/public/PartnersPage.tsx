import React, { useRef, useState } from 'react';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Code2,
  Handshake,
  Layers,
  Send,
  Share2,
} from 'lucide-react';
import { submitPartnerApplication } from '../../lib/cmsApiClient.ts';
import { useGsapReveal } from '../../lib/gsapAnimations.ts';
import { usePageSeo } from '../../lib/usePageSeo.ts';
import { PARTNER_CATEGORIES } from '../../shared/cmsDefaults.ts';
import type { PartnerCategory } from '../../shared/types.ts';
import { MP_INPUT_CLASS, MpButton } from '../ui/MonochromePrimitives.tsx';
import type { PublicRoute } from './publicTypes.ts';

interface PartnersPageProps {
  onNavigate: (route: PublicRoute) => void;
}

const PARTNER_PROGRAMS: Array<{
  type: PartnerCategory;
  icon: typeof Building2;
  description: string;
}> = [
  {
    type: 'Agency Partner',
    icon: Building2,
    description:
      'Digital agencies and web consultancies managing client websites, DNS cutovers, SSL hygiene, and pre-launch audits.',
  },
  {
    type: 'Technology Partner',
    icon: Code2,
    description:
      'Hosting providers, monitoring vendors, and developer platforms integrating website diagnostics into customer workflows.',
  },
  {
    type: 'Reseller Partner',
    icon: Layers,
    description:
      'MSP teams and IT service providers provisioning MeshPilot workspace capacity alongside managed infrastructure.',
  },
  {
    type: 'Referral Partner',
    icon: Share2,
    description:
      'Technical educators, consultants, and community advisors introducing MeshPilot via dedicated partner referral codes.',
  },
  {
    type: 'Integration Partner',
    icon: Handshake,
    description:
      'Engineering partners building automated release gates, compliance exports, or operational reporting pipelines.',
  },
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function PartnersPage({ onNavigate }: PartnersPageProps) {
  usePageSeo({
    title: 'Partner Program – MeshPilot',
    description:
      'Collaborate with MeshPilot as an agency, technology, reseller, referral, or integration partner.',
    canonicalPath: '/partners',
  });

  const pageRef = useRef<HTMLDivElement>(null);
  useGsapReveal(pageRef, []);

  const [fullName, setFullName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [workEmail, setWorkEmail] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [country, setCountry] = useState('');
  const [partnershipType, setPartnershipType] = useState<PartnerCategory>('Agency Partner');
  const [estimatedCustomers, setEstimatedCustomers] = useState('1-10');
  const [shortDescription, setShortDescription] = useState('');
  const [additionalInfo, setAdditionalInfo] = useState('');
  const [websiteHp, setWebsiteHp] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!fullName.trim() || !businessName.trim()) {
      setError('Please enter both your name and business or agency name.');
      return;
    }
    if (!EMAIL_PATTERN.test(workEmail.trim())) {
      setError('Please enter a valid work email address.');
      return;
    }
    if (!websiteUrl.trim()) {
      setError('Please enter your company website URL.');
      return;
    }
    if (!country.trim()) {
      setError('Please enter your country.');
      return;
    }
    if (shortDescription.trim().length < 20) {
      setError('Please describe how you plan to use or recommend MeshPilot (min 20 characters).');
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitPartnerApplication({
        fullName: fullName.trim(),
        businessName: businessName.trim(),
        workEmail: workEmail.trim(),
        websiteUrl: websiteUrl.trim(),
        country: country.trim(),
        partnershipType,
        estimatedCustomers,
        shortDescription: shortDescription.trim(),
        ...(additionalInfo.trim() ? { additionalInfo: additionalInfo.trim() } : {}),
        website_hp: websiteHp,
      });
      setSubmittedRef(res.id);
      setFullName('');
      setBusinessName('');
      setWorkEmail('');
      setWebsiteUrl('');
      setCountry('');
      setShortDescription('');
      setAdditionalInfo('');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to submit partner application right now. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div ref={pageRef} className="bg-white text-[#111111] py-16 lg:py-24">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-16">
        {/* Hero */}
        <section className="max-w-3xl space-y-4">
          <div
            data-gsap="hero-stagger"
            className="text-xs font-mono uppercase tracking-[0.14em] text-[#666666]"
          >
            MeshPilot Partner Program
          </div>
          <h1
            data-gsap="hero-stagger"
            className="text-3xl sm:text-4xl lg:text-[48px] font-bold tracking-[-0.03em] leading-[1.08] text-black"
          >
            Grow Together with MeshPilot
          </h1>
          <p
            data-gsap="hero-stagger"
            className="text-base sm:text-lg text-[#666666] leading-relaxed"
          >
            Partner with MeshPilot to deliver reliable DNS diagnostics, TLS verification, website
            availability checks, and exportable PDF/CSV/JSON client reports across the websites you
            manage.
          </p>
        </section>

        {/* Partner Categories */}
        <section className="space-y-6">
          <div data-gsap="fade-up" className="space-y-1.5">
            <h2 className="text-xl font-bold text-black">Partnership Tracks</h2>
            <p className="text-sm text-[#666666]">
              Select the collaboration model aligned with how your organization serves clients.
            </p>
          </div>
          <div
            data-gsap="stagger-group"
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5"
          >
            {PARTNER_PROGRAMS.map((item) => {
              const Icon = item.icon;
              const selected = partnershipType === item.type;
              return (
                <button
                  key={item.type}
                  type="button"
                  data-gsap="stagger-item"
                  onClick={() => {
                    setPartnershipType(item.type);
                    document
                      .getElementById('partner-application-form')
                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                  className={`text-left p-6 rounded-xl border transition-all space-y-3 cursor-pointer ${
                    selected
                      ? 'bg-[#111111] text-white border-black shadow-[0_12px_30px_rgba(0,0,0,0.12)]'
                      : 'bg-white border-[#E5E5E5] hover:border-[#BDBDBD]'
                  }`}
                >
                  <div
                    className={`w-10 h-10 rounded-lg border flex items-center justify-center ${
                      selected
                        ? 'bg-white/10 border-white/20 text-white'
                        : 'bg-[#F7F7F7] border-[#E5E5E5] text-black'
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className={`text-base font-semibold ${selected ? 'text-white' : 'text-black'}`}>
                    {item.type}
                  </h3>
                  <p
                    className={`text-xs leading-relaxed ${
                      selected ? 'text-[#CCCCCC]' : 'text-[#666666]'
                    }`}
                  >
                    {item.description}
                  </p>
                </button>
              );
            })}
          </div>
        </section>

        {/* Honest Partner Benefits */}
        <section
          data-gsap="fade-up"
          className="rounded-2xl bg-[#F7F7F7] border border-[#E5E5E5] p-6 sm:p-8 space-y-4"
        >
          <h2 className="text-lg font-bold text-black">How Partnership Terms Work</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 text-xs leading-relaxed">
            <div className="p-4 rounded-xl bg-white border border-[#E5E5E5] space-y-1.5">
              <div className="font-semibold text-black">Individual Commercial Terms</div>
              <p className="text-[#666666]">
                Commercial, billing, and referral terms are configured individually per approved
                partnership agreement after application review rather than using generic tiers.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-white border border-[#E5E5E5] space-y-1.5">
              <div className="font-semibold text-black">Dedicated Referral Tracking</div>
              <p className="text-[#666666]">
                Approved partners receive a tracked partner code issued inside the MeshPilot
                Administration Console for streamlined account attribution.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-white border border-[#E5E5E5] space-y-1.5">
              <div className="font-semibold text-black">Direct Technical Onboarding</div>
              <p className="text-[#666666]">
                Discuss client quota requirements, custom report workflows, and technical
                documentation directly during review.
              </p>
            </div>
          </div>
          <div>
            <button
              type="button"
              onClick={() => onNavigate('/features')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-black hover:text-[#555555] cursor-pointer"
            >
              <span>Inspect All 8 Diagnostic Capabilities</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </section>

        {/* Partner Application Form */}
        <section
          id="partner-application-form"
          data-gsap="fade-up"
          className="rounded-2xl bg-[#F7F7F7] border border-[#E5E5E5] p-6 sm:p-8 space-y-6"
        >
          <div className="space-y-1.5 max-w-2xl">
            <div className="text-xs font-mono uppercase tracking-wider text-[#666666]">
              Partner Application
            </div>
            <h2 className="text-xl font-bold text-black">Apply to Become a MeshPilot Partner</h2>
            <p className="text-xs text-[#666666]">
              Submitted applications are reviewed by our administration team. Approved partners
              receive partner account confirmation and code issuance.
            </p>
          </div>

          {submittedRef ? (
            <div className="py-8 text-center space-y-4 bg-white rounded-xl border border-[#E5E5E5] p-6">
              <div className="w-12 h-12 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-6 h-6 text-black" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-lg font-semibold text-black">Application Received</h3>
                <p className="text-sm text-[#555555]">
                  Your partner application has been saved for review. Reference ID:{' '}
                  <span className="font-mono font-semibold text-black">{submittedRef}</span>
                </p>
              </div>
              <MpButton
                variant="outline"
                size="sm"
                onClick={() => setSubmittedRef(null)}
              >
                Submit Another Application
              </MpButton>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="space-y-5">
              <div className="hidden" aria-hidden="true">
                <label htmlFor="partner-hp">Leave empty</label>
                <input
                  id="partner-hp"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={websiteHp}
                  onChange={(e) => setWebsiteHp(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="p-fullname" className="block text-xs font-medium text-[#111111]">
                    Full Name <span className="text-black">*</span>
                  </label>
                  <input
                    id="p-fullname"
                    type="text"
                    required
                    maxLength={120}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Jordan Patel"
                    className={MP_INPUT_CLASS}
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="p-business" className="block text-xs font-medium text-[#111111]">
                    Company / Business Name <span className="text-black">*</span>
                  </label>
                  <input
                    id="p-business"
                    type="text"
                    required
                    maxLength={160}
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    placeholder="Northstar Web Operations"
                    className={MP_INPUT_CLASS}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="p-email" className="block text-xs font-medium text-[#111111]">
                    Work Email <span className="text-black">*</span>
                  </label>
                  <input
                    id="p-email"
                    type="email"
                    required
                    maxLength={320}
                    value={workEmail}
                    onChange={(e) => setWorkEmail(e.target.value)}
                    placeholder="partners@company.com"
                    className={MP_INPUT_CLASS}
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="p-website" className="block text-xs font-medium text-[#111111]">
                    Company Website <span className="text-black">*</span>
                  </label>
                  <input
                    id="p-website"
                    type="url"
                    required
                    maxLength={400}
                    value={websiteUrl}
                    onChange={(e) => setWebsiteUrl(e.target.value)}
                    placeholder="https://company.com"
                    className={MP_INPUT_CLASS}
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="p-country" className="block text-xs font-medium text-[#111111]">
                    Country <span className="text-black">*</span>
                  </label>
                  <input
                    id="p-country"
                    type="text"
                    required
                    maxLength={100}
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    placeholder="India / United Kingdom / US"
                    className={MP_INPUT_CLASS}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="p-type" className="block text-xs font-medium text-[#111111]">
                    Partnership Category
                  </label>
                  <select
                    id="p-type"
                    value={partnershipType}
                    onChange={(e) => setPartnershipType(e.target.value as PartnerCategory)}
                    className={MP_INPUT_CLASS}
                  >
                    {PARTNER_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="p-volume" className="block text-xs font-medium text-[#111111]">
                    Estimated Client Websites / Customers
                  </label>
                  <select
                    id="p-volume"
                    value={estimatedCustomers}
                    onChange={(e) => setEstimatedCustomers(e.target.value)}
                    className={MP_INPUT_CLASS}
                  >
                    <option value="1-10">1 – 10 websites / clients</option>
                    <option value="11-50">11 – 50 websites / clients</option>
                    <option value="51-200">51 – 200 websites / clients</option>
                    <option value="200+">200+ websites / clients</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="p-desc" className="block text-xs font-medium text-[#111111]">
                  How Do You Plan to Partner with MeshPilot? <span className="text-black">*</span>
                </label>
                <textarea
                  id="p-desc"
                  rows={4}
                  required
                  maxLength={3000}
                  value={shortDescription}
                  onChange={(e) => setShortDescription(e.target.value)}
                  placeholder="Describe your client base, monitoring workflows, or integration scope..."
                  className={`${MP_INPUT_CLASS} resize-y`}
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="p-notes" className="block text-xs font-medium text-[#111111]">
                  Additional Information (Optional)
                </label>
                <input
                  id="p-notes"
                  type="text"
                  maxLength={1000}
                  value={additionalInfo}
                  onChange={(e) => setAdditionalInfo(e.target.value)}
                  placeholder="Preferred timeline or technical questions..."
                  className={MP_INPUT_CLASS}
                />
              </div>

              {error && (
                <div className="p-3.5 rounded-lg bg-white border border-black text-xs text-black font-medium">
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
                <span>{submitting ? 'Submitting Application...' : 'Submit Partner Application'}</span>
              </MpButton>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
