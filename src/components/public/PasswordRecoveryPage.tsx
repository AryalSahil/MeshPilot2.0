import React, { useEffect, useMemo, useRef, useState } from 'react';
import { sendPasswordResetEmail } from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Shield,
} from 'lucide-react';
import {
  requestAdminPasswordReset,
  requestUserPasswordReset,
  resetAdminPassword,
  resetUserPassword,
} from '../../lib/authApiClient.ts';
import { auth } from '../../lib/firebase.ts';
import { useGsapReveal } from '../../lib/gsapAnimations.ts';
import { usePageSeo } from '../../lib/usePageSeo.ts';
import { MP_INPUT_CLASS, MpButton, MpCard } from '../ui/MonochromePrimitives.tsx';
import type { PublicRoute } from './publicTypes.ts';

interface PasswordRecoveryPageProps {
  portal: 'user' | 'admin';
  onNavigate: (route: PublicRoute) => void;
}

const PASSWORD_RULES = [
  { id: 'len', label: 'At least 10 characters', test: (p: string) => p.length >= 10 },
  { id: 'upper', label: 'One uppercase letter (A-Z)', test: (p: string) => /[A-Z]/.test(p) },
  { id: 'lower', label: 'One lowercase letter (a-z)', test: (p: string) => /[a-z]/.test(p) },
  { id: 'num', label: 'One number (0-9)', test: (p: string) => /[0-9]/.test(p) },
  { id: 'sym', label: 'One symbol (!@#$...)', test: (p: string) => /[^A-Za-z0-9]/.test(p) },
];

export function PasswordRecoveryPage({ portal, onNavigate }: PasswordRecoveryPageProps) {
  const isAdmin = portal === 'admin';
  const backLoginRoute: PublicRoute = isAdmin ? '/admin/login' : '/login';

  usePageSeo({
    title: isAdmin ? 'Administrator Password Recovery – MeshPilot' : 'Forgot Password – MeshPilot',
    description: isAdmin
      ? 'Secure administrator credential recovery for the MeshPilot Operations Console.'
      : 'Reset your MeshPilot password securely using single-use expiring verification tokens.',
  });

  const pageRef = useRef<HTMLDivElement>(null);
  useGsapReveal(pageRef, [portal]);

  const [step, setStep] = useState<'request' | 'reset'>(() => {
    const token = new URLSearchParams(window.location.search).get('token');
    return token ? 'reset' : 'request';
  });

  const [email, setEmail] = useState('');
  const [token, setToken] = useState(
    () => new URLSearchParams(window.location.search).get('token') || ''
  );
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [emailConfigured, setEmailConfigured] = useState<boolean | null>(null);
  const [resetComplete, setResetComplete] = useState(false);

  useEffect(() => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setResetComplete(false);
    const urlToken = new URLSearchParams(window.location.search).get('token');
    if (urlToken) {
      setToken(urlToken);
      setStep('reset');
    } else {
      setStep('request');
    }
  }, [portal]);

  const passwordChecks = useMemo(
    () => PASSWORD_RULES.map((rule) => ({ ...rule, passed: rule.test(newPassword) })),
    [newPassword]
  );

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }

    setSubmitting(true);
    try {
      const res = isAdmin
        ? await requestAdminPasswordReset(cleanEmail)
        : await requestUserPasswordReset(cleanEmail);

      setEmailConfigured(res.emailDeliveryConfigured);
      if (!res.emailDeliveryConfigured && !isAdmin) {
        await sendPasswordResetEmail(auth, cleanEmail).catch(() => {});
      }
      setSuccessMsg(res.message);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to submit recovery request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!token.trim()) {
      setErrorMsg('Enter your single-use recovery token.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('Password confirmation does not match.');
      return;
    }
    const failedRule = passwordChecks.find((c) => !c.passed);
    if (failedRule) {
      setErrorMsg(`Password requirement not met: ${failedRule.label}.`);
      return;
    }

    setSubmitting(true);
    try {
      const res = isAdmin
        ? await resetAdminPassword({
            token: token.trim(),
            newPassword,
            confirmPassword,
          })
        : await resetUserPassword({
            token: token.trim(),
            newPassword,
            confirmPassword,
          });
      setSuccessMsg(res.message);
      setResetComplete(true);
      setNewPassword('');
      setConfirmPassword('');
      if (window.location.search) {
        window.history.replaceState({}, '', window.location.pathname);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      ref={pageRef}
      className="min-h-screen bg-[#F7F8FC] dark:bg-[#0B1020] text-[#172033] dark:text-[#F8FAFC] flex items-center justify-center px-4 py-12"
    >
      <MpCard
        data-gsap="hero-stagger"
        className="max-w-md w-full rounded-2xl p-7 sm:p-8 space-y-6 shadow-[0_24px_60px_rgba(11,16,32,0.12)] dark:shadow-[0_28px_72px_rgba(0,0,0,0.55)]"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#10182B] border border-[#293650] overflow-hidden shrink-0">
              <img
                src="/assets/aistudio/logo-128_8b9eedd3.png"
                alt="MeshPilot logo"
                className="w-full h-full object-cover"
              />
            </div>
            <div>
              <div className="text-sm font-semibold">
                {isAdmin ? 'MeshPilot Admin Recovery' : 'MeshPilot Account Recovery'}
              </div>
              <div className="text-[11px] font-mono text-[#7C3AED] dark:text-[#38BDF8]">
                {isAdmin ? 'Restricted Security Reset' : 'Monitor. Secure. Optimize.'}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate(backLoginRoute)}
            className="inline-flex items-center gap-1 text-xs text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{isAdmin ? 'Admin Login' : 'User Login'}</span>
          </button>
        </div>

        <div className="space-y-1.5">
          <h1 className="text-xl font-bold flex items-center gap-2">
            {isAdmin && (
              <Shield className="w-5 h-5 text-[#7C3AED] dark:text-[#8B5CF6] shrink-0" />
            )}
            <span>{step === 'request' ? 'Reset Your Password' : 'Choose a New Password'}</span>
          </h1>
          <p className="text-xs text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
            {step === 'request'
              ? isAdmin
                ? 'Enter your authorized administrator email. Recovery tokens expire in 15 minutes and are isolated strictly from customer reset flows.'
                : 'Enter the email address associated with your MeshPilot account to receive single-use password reset instructions.'
              : 'Enter the single-use recovery token from your email and choose a strong new password. All existing sessions will be invalidated.'}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#F0F2FA] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] text-xs">
          <button
            type="button"
            onClick={() => {
              setStep('request');
              setErrorMsg(null);
            }}
            className={`py-2 px-3 rounded-lg font-medium transition-colors whitespace-nowrap cursor-pointer ${
              step === 'request'
                ? 'bg-[#7C3AED] dark:bg-[#8B5CF6] text-white'
                : 'text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC]'
            }`}
          >
            Request Reset Link
          </button>
          <button
            type="button"
            onClick={() => {
              setStep('reset');
              setErrorMsg(null);
            }}
            className={`py-2 px-3 rounded-lg font-medium transition-colors whitespace-nowrap cursor-pointer ${
              step === 'reset'
                ? 'bg-[#7C3AED] dark:bg-[#8B5CF6] text-white'
                : 'text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC]'
            }`}
          >
            Enter Reset Token
          </button>
        </div>

        {errorMsg && (
          <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-300 font-medium">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-2 text-xs text-emerald-800 dark:text-emerald-200">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
            {emailConfigured === false && (
              <div className="text-[11px] text-[#596579] dark:text-[#A7B1C5] pl-6 leading-relaxed">
                Outbound transactional email delivery (`RESEND_API_KEY`) is not yet configured on
                this server. Configure `RESEND_API_KEY` in environment secrets to deliver custom
                recovery links directly to inboxes.
              </div>
            )}
          </div>
        )}

        {resetComplete ? (
          <MpButton
            type="button"
            variant="primary"
            fullWidth
            onClick={() => onNavigate(backLoginRoute)}
          >
            {isAdmin ? 'Return to Admin Login' : 'Return to Sign In'}
          </MpButton>
        ) : step === 'request' ? (
          <form onSubmit={handleRequestSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="rec-email" className="block text-xs font-medium">
                {isAdmin ? 'Administrator Email' : 'Email Address'}
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#8791A3] dark:text-[#75819A] absolute left-3.5 top-3" />
                <input
                  id="rec-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={isAdmin ? 'admin@company.com' : 'you@company.com'}
                  autoComplete="email"
                  className={`${MP_INPUT_CLASS} pl-10`}
                />
              </div>
            </div>

            <MpButton
              type="submit"
              variant="primary"
              fullWidth
              loading={submitting}
              disabled={submitting}
            >
              <span>{submitting ? 'Sending Instructions...' : 'Send Recovery Link'}</span>
            </MpButton>
          </form>
        ) : (
          <form onSubmit={handleResetSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="rec-token" className="block text-xs font-medium">
                Single-Use Recovery Token
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-[#8791A3] dark:text-[#75819A] absolute left-3.5 top-3" />
                <input
                  id="rec-token"
                  type="text"
                  required
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="Paste reset token"
                  className={`${MP_INPUT_CLASS} pl-10 font-mono`}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="rec-new-pw" className="block text-xs font-medium">
                New Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#8791A3] dark:text-[#75819A] absolute left-3.5 top-3" />
                <input
                  id="rec-new-pw"
                  type={showNew ? 'text' : 'password'}
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimum 10 characters"
                  autoComplete="new-password"
                  className={`${MP_INPUT_CLASS} pl-10 pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowNew((p) => !p)}
                  aria-label={showNew ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-2.5 p-0.5 text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] cursor-pointer"
                >
                  {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="rec-confirm-pw" className="block text-xs font-medium">
                Confirm New Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#8791A3] dark:text-[#75819A] absolute left-3.5 top-3" />
                <input
                  id="rec-confirm-pw"
                  type={showConfirm ? 'text' : 'password'}
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm new password"
                  autoComplete="new-password"
                  className={`${MP_INPUT_CLASS} pl-10 pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm((p) => !p)}
                  aria-label={showConfirm ? 'Hide confirmation' : 'Show confirmation'}
                  className="absolute right-3 top-2.5 p-0.5 text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] cursor-pointer"
                >
                  {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-[#F0F2FA] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] grid grid-cols-1 gap-1.5 text-[11px]">
              {passwordChecks.map((rule) => (
                <div
                  key={rule.id}
                  className={`flex items-center gap-2 ${
                    rule.passed
                      ? 'text-emerald-700 dark:text-emerald-300 font-medium'
                      : 'text-[#8791A3] dark:text-[#75819A]'
                  }`}
                >
                  <Check
                    className={`w-3.5 h-3.5 shrink-0 ${
                      rule.passed
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-[#CBD5E1] dark:text-[#3A4D70]'
                    }`}
                  />
                  <span>{rule.label}</span>
                </div>
              ))}
            </div>

            <MpButton
              type="submit"
              variant="primary"
              fullWidth
              loading={submitting}
              disabled={submitting}
            >
              <span>
                {submitting ? 'Updating Password...' : 'Update Password & Revoke Sessions'}
              </span>
            </MpButton>
          </form>
        )}

        <div className="pt-4 border-t border-[#E4E8F0] dark:border-[#293650] flex items-center justify-between text-xs text-[#596579] dark:text-[#A7B1C5]">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="hover:text-[#172033] dark:hover:text-[#F8FAFC] transition-colors cursor-pointer"
          >
            Back to Website
          </button>
          <button
            type="button"
            onClick={() => onNavigate(isAdmin ? '/login' : '/admin/login')}
            className="hover:text-[#172033] dark:hover:text-[#F8FAFC] transition-colors cursor-pointer"
          >
            {isAdmin ? 'User Login' : 'Admin Login'}
          </button>
        </div>
      </MpCard>
    </div>
  );
}
