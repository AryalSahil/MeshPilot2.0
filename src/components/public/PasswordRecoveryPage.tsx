import React, { useEffect, useMemo, useState } from 'react';
import { sendPasswordResetEmail } from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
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
import { usePageSeo } from '../../lib/usePageSeo.ts';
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

  const [step, setStep] = useState<'request' | 'reset'>(() => {
    const token = new URLSearchParams(window.location.search).get('token');
    return token ? 'reset' : 'request';
  });

  const [email, setEmail] = useState('');
  const [token, setToken] = useState(() => new URLSearchParams(window.location.search).get('token') || '');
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
        // Also attempt Firebase Auth reset email if user registered via Firebase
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
      className={`min-h-screen ${
        isAdmin ? 'bg-[#060A14]' : 'bg-[#090E1A]'
      } text-slate-100 flex items-center justify-center px-4 py-12`}
    >
      <div
        className={`max-w-md w-full rounded-2xl p-7 sm:p-8 space-y-6 border shadow-2xl shadow-black/50 ${
          isAdmin
            ? 'bg-[#0C1322] border-blue-900/50'
            : 'bg-[#111827] border-slate-800/90'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-black border border-slate-700/80 overflow-hidden shrink-0">
              <img
                src="/assets/aistudio/logo-128_8b9eedd3.png"
                alt="MeshPilot logo"
                className="w-full h-full object-cover"
              />
            </div>
            <div>
              <div className="text-sm font-semibold text-slate-100">
                {isAdmin ? 'MeshPilot Admin Recovery' : 'MeshPilot Account Recovery'}
              </div>
              <div className="text-[11px] font-mono text-emerald-400">
                {isAdmin ? 'Restricted Security Reset' : 'Monitor. Secure. Optimize.'}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate(backLoginRoute)}
            className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200 transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{isAdmin ? 'Admin Login' : 'User Login'}</span>
          </button>
        </div>

        <div className="space-y-1.5">
          <h1 className="text-xl font-bold text-slate-50 flex items-center gap-2">
            {isAdmin && <Shield className="w-5 h-5 text-blue-400 shrink-0" />}
            <span>{step === 'request' ? 'Reset Your Password' : 'Choose a New Password'}</span>
          </h1>
          <p className="text-xs text-slate-400 leading-relaxed">
            {step === 'request'
              ? isAdmin
                ? 'Enter your authorized administrator email. Recovery tokens expire in 15 minutes and are isolated strictly from customer reset flows.'
                : 'Enter the email address associated with your MeshPilot account to receive single-use password reset instructions.'
              : 'Enter the single-use recovery token from your email and choose a strong new password. All existing sessions will be invalidated.'}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#090E1A] border border-slate-800/80 text-xs">
          <button
            type="button"
            onClick={() => {
              setStep('request');
              setErrorMsg(null);
            }}
            className={`py-2 px-3 rounded-lg font-medium transition-colors whitespace-nowrap ${
              step === 'request'
                ? 'bg-slate-800 text-slate-100'
                : 'text-slate-400 hover:text-slate-200'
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
            className={`py-2 px-3 rounded-lg font-medium transition-colors whitespace-nowrap ${
              step === 'reset'
                ? 'bg-slate-800 text-slate-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Enter Reset Token
          </button>
        </div>

        {errorMsg && (
          <div className="p-3.5 rounded-xl bg-red-950/30 border border-red-900/60 flex items-start gap-2.5 text-xs text-red-300">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="p-3.5 rounded-xl bg-emerald-950/25 border border-emerald-500/35 space-y-2 text-xs text-emerald-200">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
            {emailConfigured === false && (
              <div className="text-[11px] text-amber-300/90 pl-6 leading-relaxed">
                Outbound transactional email delivery (`RESEND_API_KEY`) is not yet configured on
                this server. Configure `RESEND_API_KEY` in environment secrets to deliver custom
                recovery links directly to inboxes.
              </div>
            )}
          </div>
        )}

        {resetComplete ? (
          <button
            type="button"
            onClick={() => onNavigate(backLoginRoute)}
            className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-colors whitespace-nowrap"
          >
            {isAdmin ? 'Return to Admin Login' : 'Return to Sign In'}
          </button>
        ) : step === 'request' ? (
          <form onSubmit={handleRequestSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="rec-email" className="block text-xs font-medium text-slate-300">
                {isAdmin ? 'Administrator Email' : 'Email Address'}
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
                <input
                  id="rec-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={isAdmin ? 'admin@company.com' : 'you@company.com'}
                  autoComplete="email"
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-[#090E1A] border border-slate-700/90 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className={`w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg disabled:opacity-60 text-white transition-colors whitespace-nowrap ${
                isAdmin
                  ? 'bg-blue-600 hover:bg-blue-500'
                  : 'bg-emerald-600 hover:bg-emerald-500'
              }`}
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Sending Instructions...</span>
                </>
              ) : (
                <span>Send Recovery Link</span>
              )}
            </button>
          </form>
        ) : (
          <form onSubmit={handleResetSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="rec-token" className="block text-xs font-medium text-slate-300">
                Single-Use Recovery Token
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
                <input
                  id="rec-token"
                  type="text"
                  required
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="Paste reset token"
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm font-mono bg-[#090E1A] border border-slate-700/90 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="rec-new-pw" className="block text-xs font-medium text-slate-300">
                New Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
                <input
                  id="rec-new-pw"
                  type={showNew ? 'text' : 'password'}
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimum 10 characters"
                  autoComplete="new-password"
                  className="w-full pl-10 pr-10 py-2.5 text-sm bg-[#090E1A] border border-slate-700/90 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="button"
                  onClick={() => setShowNew((p) => !p)}
                  aria-label={showNew ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-2.5 p-0.5 text-slate-400 hover:text-slate-200"
                >
                  {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="rec-confirm-pw" className="block text-xs font-medium text-slate-300">
                Confirm New Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
                <input
                  id="rec-confirm-pw"
                  type={showConfirm ? 'text' : 'password'}
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm new password"
                  autoComplete="new-password"
                  className="w-full pl-10 pr-10 py-2.5 text-sm bg-[#090E1A] border border-slate-700/90 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm((p) => !p)}
                  aria-label={showConfirm ? 'Hide confirmation' : 'Show confirmation'}
                  className="absolute right-3 top-2.5 p-0.5 text-slate-400 hover:text-slate-200"
                >
                  {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-[#090E1A] border border-slate-800/80 grid grid-cols-1 gap-1.5 text-[11px]">
              {passwordChecks.map((rule) => (
                <div
                  key={rule.id}
                  className={`flex items-center gap-2 ${
                    rule.passed ? 'text-emerald-400' : 'text-slate-500'
                  }`}
                >
                  <Check
                    className={`w-3.5 h-3.5 shrink-0 ${
                      rule.passed ? 'text-emerald-400' : 'text-slate-600'
                    }`}
                  />
                  <span>{rule.label}</span>
                </div>
              ))}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white transition-colors whitespace-nowrap"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Updating Password...</span>
                </>
              ) : (
                <span>Update Password & Revoke Sessions</span>
              )}
            </button>
          </form>
        )}

        <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-400">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="hover:text-slate-200 transition-colors"
          >
            Back to Website
          </button>
          <button
            type="button"
            onClick={() => onNavigate(isAdmin ? '/login' : '/admin/login')}
            className="text-slate-400 hover:text-emerald-400 transition-colors"
          >
            {isAdmin ? 'User Login' : 'Admin Login'}
          </button>
        </div>
      </div>
    </div>
  );
}
