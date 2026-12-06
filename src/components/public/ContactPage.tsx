import React, { useRef, useState } from 'react';
import { ArrowRight, CheckCircle2, Mail, Send, ShieldCheck } from 'lucide-react';
import { submitPublicContactApi } from '../../lib/apiClient.ts';
import { useGsapReveal } from '../../lib/gsapAnimations.ts';
import { usePageSeo } from '../../lib/usePageSeo.ts';
import { CONTACT_INQUIRY_CATEGORIES } from '../../shared/cmsDefaults.ts';
import type { ContactInquiryCategory } from '../../shared/types.ts';
import { MP_INPUT_CLASS, MpButton, MpCard } from '../ui/MonochromePrimitives.tsx';
import type { PublicRoute } from './publicTypes.ts';

interface ContactPageProps {
  onNavigate?: (route: PublicRoute) => void;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function ContactPage({ onNavigate }: ContactPageProps = {}) {
  usePageSeo({
    title: 'Contact – MeshPilot Support, Partnerships & Inquiries',
    description:
      'Get in touch with MeshPilot for general questions, technical support, billing, partnerships, careers, or responsible security disclosures.',
    canonicalPath: '/contact',
  });

  const pageRef = useRef<HTMLDivElement>(null);
  useGsapReveal(pageRef, []);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [category, setCategory] = useState<ContactInquiryCategory>('General Inquiry');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [websiteHp, setWebsiteHp] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedId, setSubmittedId] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanName = name.trim();
    const cleanEmail = email.trim();
    const cleanSubject = subject.trim();
    const cleanMessage = message.trim();

    if (!cleanName || cleanName.length > 120) {
      setError('Please enter your name (1 to 120 characters).');
      return;
    }
    if (!EMAIL_PATTERN.test(cleanEmail) || cleanEmail.length > 320) {
      setError('Please enter a valid email address.');
      return;
    }
    if (!cleanSubject || cleanSubject.length > 200) {
      setError('Please enter a brief subject (1 to 200 characters).');
      return;
    }
    if (!cleanMessage || cleanMessage.length > 4000) {
      setError('Please enter your message (up to 4,000 characters).');
      return;
    }

    setSubmitting(true);
    try {
      const id = await submitPublicContactApi({
        name: cleanName,
        email: cleanEmail,
        category,
        subject: cleanSubject,
        message: cleanMessage,
        website_hp: websiteHp,
      });
      setSubmittedId(id);
      setName('');
      setEmail('');
      setSubject('');
      setMessage('');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to submit your message right now. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div ref={pageRef} className="bg-white text-[#111111] py-16 lg:py-24">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        <div className="max-w-2xl space-y-3">
          <div
            data-gsap="hero-stagger"
            className="text-xs font-mono uppercase tracking-[0.14em] text-[#666666]"
          >
            Contact Us
          </div>
          <h1
            data-gsap="hero-stagger"
            className="text-3xl sm:text-4xl lg:text-[44px] font-bold tracking-[-0.03em] leading-[1.1] text-black"
          >
            Reach the MeshPilot Team
          </h1>
          <p
            data-gsap="hero-stagger"
            className="text-sm sm:text-base text-[#666666] leading-relaxed"
          >
            Have a question about diagnostic coverage, plan billing, partnerships, or technical
            integration? Select an inquiry category below and send us your message.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div data-gsap="stagger-group" className="lg:col-span-4 space-y-4">
            <MpCard data-gsap="stagger-item" className="p-5 space-y-3 rounded-2xl">
              <div className="w-9 h-9 rounded-lg bg-[#F7F7F7] border border-[#E5E5E5] flex items-center justify-center">
                <Mail className="w-4 h-4 text-black" />
              </div>
              <h2 className="text-sm font-semibold text-black">Categorized Routing</h2>
              <p className="text-xs text-[#666666] leading-relaxed">
                Submitted inquiries are stored securely on MeshPilot servers by category and
                reviewed directly inside the Administration Console.
              </p>
            </MpCard>

            <MpCard data-gsap="stagger-item" soft className="p-5 space-y-3 rounded-2xl">
              <div className="w-9 h-9 rounded-lg bg-white border border-[#E5E5E5] flex items-center justify-center">
                <ShieldCheck className="w-4 h-4 text-black" />
              </div>
              <h2 className="text-sm font-semibold text-black">
                Vulnerability Disclosure?
              </h2>
              <p className="text-xs text-[#666666] leading-relaxed">
                For detailed security bug reports with proof-of-concept steps or attachments, use our
                dedicated Responsible Disclosure workflow.
              </p>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('/security/report')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-black hover:text-[#555555] cursor-pointer"
                >
                  <span>Open Security Disclosure Form</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </MpCard>
          </div>

          <MpCard data-gsap="fade-up" soft className="lg:col-span-8 p-6 sm:p-8 rounded-2xl">
            {submittedId ? (
              <div className="py-8 text-center space-y-4 bg-white rounded-xl border border-[#E5E5E5] p-6">
                <div className="w-12 h-12 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-6 h-6 text-black" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-xl font-semibold text-black">Inquiry Received</h2>
                  <p className="text-sm text-[#555555]">
                    Your message has been saved successfully. Reference ID:{' '}
                    <span className="font-mono font-semibold text-black">{submittedId}</span>
                  </p>
                </div>
                <MpButton
                  variant="outline"
                  size="sm"
                  onClick={() => setSubmittedId(null)}
                >
                  Send Another Message
                </MpButton>
              </div>
            ) : (
              <form onSubmit={handleSubmit} noValidate className="space-y-5">
                <div className="hidden" aria-hidden="true">
                  <label htmlFor="contact-hp">Leave empty</label>
                  <input
                    id="contact-hp"
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    value={websiteHp}
                    onChange={(e) => setWebsiteHp(e.target.value)}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label htmlFor="contact-name" className="block text-xs font-medium text-[#111111]">
                      Name
                    </label>
                    <input
                      id="contact-name"
                      type="text"
                      required
                      maxLength={120}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Your full name"
                      className={MP_INPUT_CLASS}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="contact-email" className="block text-xs font-medium text-[#111111]">
                      Email
                    </label>
                    <input
                      id="contact-email"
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
                    <label htmlFor="contact-category" className="block text-xs font-medium text-[#111111]">
                      Inquiry Category
                    </label>
                    <select
                      id="contact-category"
                      value={category}
                      onChange={(e) => setCategory(e.target.value as ContactInquiryCategory)}
                      className={MP_INPUT_CLASS}
                    >
                      {CONTACT_INQUIRY_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="contact-subject" className="block text-xs font-medium text-[#111111]">
                      Subject
                    </label>
                    <input
                      id="contact-subject"
                      type="text"
                      required
                      maxLength={200}
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder="Brief summary of your inquiry"
                      className={MP_INPUT_CLASS}
                    />
                  </div>
                </div>

                {category === 'Security Disclosure' && onNavigate && (
                  <div className="p-3.5 rounded-lg bg-white border border-[#CCCCCC] text-xs text-[#111111] flex flex-wrap items-center justify-between gap-2">
                    <span>Need to include reproduction steps or proof-of-concept files?</span>
                    <button
                      type="button"
                      onClick={() => onNavigate('/security/report')}
                      className="font-semibold text-black hover:underline cursor-pointer"
                    >
                      Use Dedicated Disclosure Form →
                    </button>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label htmlFor="contact-message" className="block text-xs font-medium text-[#111111]">
                    Message
                  </label>
                  <textarea
                    id="contact-message"
                    required
                    rows={5}
                    maxLength={4000}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Describe how we can help..."
                    className={`${MP_INPUT_CLASS} resize-y`}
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
                  <span>{submitting ? 'Sending Message...' : 'Send Message'}</span>
                </MpButton>
              </form>
            )}
          </MpCard>
        </div>
      </div>
    </div>
  );
}
