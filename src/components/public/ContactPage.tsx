import React, { useState } from 'react';
import { CheckCircle2, Loader2, Mail, Send, ShieldCheck } from 'lucide-react';
import { submitContactInquiry } from '../../lib/publicStore.ts';
import { usePageSeo } from '../../lib/usePageSeo.ts';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function ContactPage() {
  usePageSeo({
    title: 'Contact – MeshPilot Support & Inquiries',
    description:
      'Get in touch with the MeshPilot team for product questions, plan inquiries, technical feedback, or security notes.',
  });

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');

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
      const id = await submitContactInquiry({
        name: cleanName,
        email: cleanEmail,
        subject: cleanSubject,
        message: cleanMessage,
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
    <div className="bg-[#090E1A] text-slate-100 py-14 lg:py-20">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        <div className="max-w-2xl space-y-3">
          <div className="text-xs font-mono uppercase tracking-wider text-emerald-400">
            Contact Us
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-50">
            Reach the MeshPilot Team
          </h1>
          <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
            Have a question about diagnostic coverage, plan limits, or technical integration? Send
            us an inquiry below and it will be logged directly for review.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-4 space-y-4">
            <div className="p-5 rounded-2xl bg-[#111827] border border-slate-800/90 space-y-3">
              <div className="w-9 h-9 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
                <Mail className="w-4 h-4 text-emerald-400" />
              </div>
              <h2 className="text-sm font-semibold text-slate-100">Direct Inquiry Routing</h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                Submitted messages are persisted securely to Firestore and reviewed by the platform
                administrator inside Settings.
              </p>
            </div>

            <div className="p-5 rounded-2xl bg-[#111827] border border-slate-800/90 space-y-3">
              <div className="w-9 h-9 rounded-lg bg-blue-500/15 border border-blue-500/30 flex items-center justify-center">
                <ShieldCheck className="w-4 h-4 text-blue-400" />
              </div>
              <h2 className="text-sm font-semibold text-slate-100">Security & Authorization</h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                For questions regarding authorized scanning policies or SSRF boundaries, include
                the target domain context in your message.
              </p>
            </div>
          </div>

          <div className="lg:col-span-8 rounded-2xl bg-[#111827] border border-slate-800/90 p-6 sm:p-8">
            {submittedId ? (
              <div className="py-8 text-center space-y-4">
                <div className="w-12 h-12 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-6 h-6 text-emerald-400" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-xl font-semibold text-slate-100">Inquiry Received</h2>
                  <p className="text-sm text-slate-300">
                    Your message has been saved successfully. Reference ID:{' '}
                    <span className="font-mono text-emerald-400">{submittedId}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSubmittedId(null)}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
                >
                  Send Another Message
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} noValidate className="space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label htmlFor="contact-name" className="block text-xs font-medium text-slate-300">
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
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#090E1A] border border-slate-800 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="contact-email" className="block text-xs font-medium text-slate-300">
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
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#090E1A] border border-slate-800 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="contact-subject" className="block text-xs font-medium text-slate-300">
                    Subject
                  </label>
                  <input
                    id="contact-subject"
                    type="text"
                    required
                    maxLength={200}
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Plan inquiry, diagnostic question, or feedback"
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#090E1A] border border-slate-800 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="contact-message" className="block text-xs font-medium text-slate-300">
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
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#090E1A] border border-slate-800 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500 resize-y"
                  />
                </div>

                {error && (
                  <div className="p-3.5 rounded-lg bg-red-950/30 border border-red-900/50 text-xs text-red-300">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white transition-colors"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  <span>{submitting ? 'Sending Message...' : 'Send Message'}</span>
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
