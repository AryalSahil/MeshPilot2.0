import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogIn,
  Mail,
  Shield,
  ShieldAlert,
  User as UserIcon,
} from 'lucide-react';
import {
  loginWithEmail,
  registerWithEmail,
  resendVerificationEmail,
  verifyEmailToken,
} from '../../lib/authApiClient.ts';
import { useGsapReveal } from '../../lib/gsapAnimations.ts';
import { usePageSeo } from '../../lib/usePageSeo.ts';
import type { ActiveUserIdentity, AuthSessionUser } from '../../shared/types.ts';
import { MP_INPUT_CLASS, MpButton, MpCard } from '../ui/MonochromePrimitives.tsx';
import type { PublicRoute } from './publicTypes.ts';

interface AuthPageProps {
  mode: 'login' | 'register';
  user: ActiveUserIdentity | null;
  authLoading: boolean;
  authError: string | null;
  sessionNotice?: string | null;
  registrationEnabled?: boolean;
  onGoogleSignIn: (rememberMe: boolean) => Promise<void> | void;
  onEmailAuthenticated: (user: AuthSessionUser) => void;
  onNavigate: (route: PublicRoute) => void;
}

const PASSWORD_RULES = [
  { id: 'len', label: 'At least 10 characters', test: (p: string) => p.length >= 10 },
  { id: 'upper', label: 'One uppercase letter (A-Z)', test: (p: string) => /[A-Z]/.test(p) },
  { id: 'lower', label: 'One lowercase letter (a-z)', test: (p: string) => /[a-z]/.test(p) },
  { id: 'num', label: 'One number (0-9)', test: (p: string) => /[0-9]/.test(p) },
  { id: 'sym', label: 'One symbol (!@#$...)', test: (p: string) => /[^A-Za-z0-9]/.test(p) },
];

export function AuthPage({
  mode,
  user,
  authLoading,
  authError,
  sessionNotice = null,
  registrationEnabled = true,
  onGoogleSignIn,
  onEmailAuthenticated,
  onNavigate,
}: AuthPageProps) {
  const isRegister = mode === 'register';
  const registrationPaused = isRegister && !registrationEnabled;

  usePageSeo({
    title: isRegister ? 'Create Account – MeshPilot' : 'Sign In – MeshPilot',
    description: isRegister
      ? 'Create your MeshPilot workspace to run live DNS, TLS, port, latency, and website security diagnostics.'
      : 'Sign in to your MeshPilot security operations workspace.',
  });

  const pageRef = useRef<HTMLDivElement>(null);
  useGsapReveal(pageRef, [mode]);

  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [needsVerificationEmail, setNeedsVerificationEmail] = useState<string | null>(null);
  const [resendingVerify, setResendingVerify] = useState(false);
  const [verifyingToken, setVerifyingToken] = useState(false);

  useEffect(() => {
    setFormError(null);
    setInfoMessage(null);
    setNeedsVerificationEmail(null);
    setPassword('');
    setConfirmPassword('');
  }, [mode]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const verifyToken = params.get('verifyToken');
    if (!verifyToken) return;

    let active = true;
    setVerifyingToken(true);
    setFormError(null);
    void verifyEmailToken(verifyToken)
      .then((res) => {
        if (!active) return;
        setInfoMessage(res.message);
        if (res.email) setEmail(res.email);
        const cleanUrl = window.location.pathname;
        window.history.replaceState({}, '', cleanUrl);
      })
      .catch((err) => {
        if (!active) return;
        setFormError(err instanceof Error ? err.message : 'Verification link is invalid or expired.');
      })
      .finally(() => {
        if (active) setVerifyingToken(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const passwordChecks = useMemo(
    () => PASSWORD_RULES.map((rule) => ({ ...rule, passed: rule.test(password) })),
    [password]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setInfoMessage(null);
    setNeedsVerificationEmail(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setFormError('Please enter a valid email address.');
      return;
    }

    if (isRegister) {
      if (displayName.trim().length < 2) {
        setFormError('Please enter your name (at least 2 characters).');
        return;
      }
      if (password !== confirmPassword) {
        setFormError('Password confirmation does not match.');
        return;
      }
      const failedRule = passwordChecks.find((c) => !c.passed);
      if (failedRule) {
        setFormError(`Password requirement not met: ${failedRule.label}.`);
        return;
      }
    } else if (!password) {
      setFormError('Please enter your password.');
      return;
    }

    setSubmitting(true);
    try {
      if (isRegister) {
        const res = await registerWithEmail({
          displayName: displayName.trim(),
          email: cleanEmail,
          password,
          confirmPassword,
          rememberMe,
        });
        if (res.requiresVerification) {
          setNeedsVerificationEmail(cleanEmail);
          setInfoMessage(
            res.message ||
              'Verification required. Please check your inbox to verify your account before signing in.'
          );
          setPassword('');
          setConfirmPassword('');
          return;
        }
        if (res.user) {
          onEmailAuthenticated(res.user);
        }
      } else {
        const res = await loginWithEmail({
          email: cleanEmail,
          password,
          rememberMe,
        });
        onEmailAuthenticated(res.user);
      }
    } catch (err) {
      const eObj = err as Error & { requiresVerification?: boolean };
      if (eObj.requiresVerification) {
        setNeedsVerificationEmail(cleanEmail);
      }
      setFormError(eObj.message || 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    if (!needsVerificationEmail) return;
    setResendingVerify(true);
    try {
      const res = await resendVerificationEmail(needsVerificationEmail);
      setInfoMessage(res.message);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to resend verification email.');
    } finally {
      setResendingVerify(false);
    }
  };

  const handleGoogleClick = async () => {
    setFormError(null);
    setGoogleBusy(true);
    try {
      await onGoogleSignIn(rememberMe);
    } finally {
      setGoogleBusy(false);
    }
  };

  const combinedError = formError || authError;

  return (
    <div
      ref={pageRef}
      className="relative overflow-hidden bg-[#F7F8FC] dark:bg-[#0B1020] text-[#172033] dark:text-[#F8FAFC] py-12 lg:py-20 px-4 sm:px-6 min-h-[calc(100vh-140px)] flex items-center"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[560px] h-[340px] rounded-full blur-3xl opacity-75"
        style={{
          background:
            'radial-gradient(ellipse at center, var(--mp-glow) 0%, var(--mp-cyan-glow) 50%, transparent 75%)',
        }}
      />
      <MpCard
        data-gsap="hero-stagger"
        className="relative max-w-md w-full mx-auto shadow-[0_24px_60px_rgba(11,16,32,0.12)] dark:shadow-[0_28px_72px_rgba(0,0,0,0.55)] p-7 sm:p-8 space-y-6 rounded-2xl"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#10182B] border border-[#293650] overflow-hidden shrink-0">
              <img
                src="/assets/aistudio/logo-128_8b9eedd3.png"
                alt="MeshPilot logo"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold">MeshPilot</div>
              <div className="text-[11px] font-mono text-[#7C3AED] dark:text-[#38BDF8]">
                Monitor. Secure. Optimize.
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-1 text-xs text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Home</span>
          </button>
        </div>

        <div className="space-y-1.5">
          <h1 className="text-2xl font-bold tracking-tight">
            {isRegister ? 'Create your MeshPilot account' : 'Sign in to MeshPilot'}
          </h1>
          <p className="text-sm text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
            {isRegister
              ? 'Provision your private security workspace for live DNS, TLS, port, and uptime diagnostics.'
              : 'Access your monitoring dashboard, diagnostic scanners, and saved security reports.'}
          </p>
        </div>

        {verifyingToken && (
          <div className="p-3.5 rounded-xl bg-[#F0F2FA] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] flex items-center gap-2.5 text-xs">
            <Loader2 className="w-4 h-4 animate-spin shrink-0 text-[#7C3AED] dark:text-[#8B5CF6]" />
            <span>Verifying your email address...</span>
          </div>
        )}

        {sessionNotice && !combinedError && (
          <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-200">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{sessionNotice}</span>
          </div>
        )}

        {authLoading ? (
          <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#596579] dark:text-[#A7B1C5]">
            <Loader2 className="w-4 h-4 animate-spin text-[#7C3AED] dark:text-[#8B5CF6]" />
            <span>Checking active session...</span>
          </div>
        ) : user ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-start gap-3 text-xs">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="font-semibold">Authenticated Session Active</div>
                <div className="text-[#596579] dark:text-[#A7B1C5] mt-0.5 truncate">{user.email}</div>
              </div>
            </div>
            <MpButton variant="primary" fullWidth onClick={() => onNavigate('/dashboard')}>
              <span>Continue to Dashboard</span>
            </MpButton>
          </div>
        ) : registrationPaused ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-[#F0F2FA] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] text-xs text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
              New workspace registrations are currently paused by the platform administrator.
              Existing customers may sign in or reach out via our Contact page.
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <MpButton
                variant="primary"
                size="sm"
                className="flex-1"
                onClick={() => onNavigate('/login')}
              >
                Existing User Sign In
              </MpButton>
              <MpButton
                variant="outline"
                size="sm"
                className="flex-1"
                onClick={() => onNavigate('/contact')}
              >
                Contact Support
              </MpButton>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {combinedError && (
              <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-300">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="space-y-1.5 flex-1">
                  <div className="font-medium">{combinedError}</div>
                  {needsVerificationEmail && (
                    <button
                      type="button"
                      disabled={resendingVerify}
                      onClick={() => void handleResendVerification()}
                      className="underline font-semibold cursor-pointer"
                    >
                      {resendingVerify ? 'Sending...' : 'Resend verification email'}
                    </button>
                  )}
                </div>
              </div>
            )}

            {infoMessage && (
              <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-start gap-2.5 text-xs text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{infoMessage}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {isRegister && (
                <div className="space-y-1.5">
                  <label htmlFor="auth-name" className="block text-xs font-medium">
                    Full Name
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-[#8791A3] dark:text-[#75819A] absolute left-3.5 top-3" />
                    <input
                      id="auth-name"
                      type="text"
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Alex Mercer"
                      autoComplete="name"
                      className={`${MP_INPUT_CLASS} pl-10`}
                    />
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <label htmlFor="auth-email" className="block text-xs font-medium">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#8791A3] dark:text-[#75819A] absolute left-3.5 top-3" />
                  <input
                    id="auth-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@company.com"
                    autoComplete="email"
                    className={`${MP_INPUT_CLASS} pl-10`}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="auth-password" className="block text-xs font-medium">
                    Password
                  </label>
                  {!isRegister && (
                    <button
                      type="button"
                      onClick={() => onNavigate('/forgot-password')}
                      className="text-xs text-[#7C3AED] dark:text-[#38BDF8] hover:underline underline-offset-4 font-medium transition-colors cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#8791A3] dark:text-[#75819A] absolute left-3.5 top-3" />
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={isRegister ? 'Create a strong password' : 'Enter your password'}
                    autoComplete={isRegister ? 'new-password' : 'current-password'}
                    className={`${MP_INPUT_CLASS} pl-10 pr-10`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-2.5 p-0.5 text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] transition-colors cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {isRegister && (
                <>
                  <div className="space-y-1.5">
                    <label htmlFor="auth-confirm-password" className="block text-xs font-medium">
                      Confirm Password
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#8791A3] dark:text-[#75819A] absolute left-3.5 top-3" />
                      <input
                        id="auth-confirm-password"
                        type={showConfirmPassword ? 'text' : 'password'}
                        required
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter your password"
                        autoComplete="new-password"
                        className={`${MP_INPUT_CLASS} pl-10 pr-10`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((prev) => !prev)}
                        aria-label={showConfirmPassword ? 'Hide confirmation' : 'Show confirmation'}
                        className="absolute right-3 top-2.5 p-0.5 text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] transition-colors cursor-pointer"
                      >
                        {showConfirmPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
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
                </>
              )}

              <label className="flex items-center gap-2.5 text-xs text-[#596579] dark:text-[#A7B1C5] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="h-4 w-4 rounded border-[#CBD5E1] dark:border-[#293650] accent-[#7C3AED] dark:accent-[#8B5CF6]"
                />
                <span>Remember me on this device</span>
              </label>

              <MpButton
                type="submit"
                variant="primary"
                fullWidth
                loading={submitting}
                disabled={submitting || googleBusy}
              >
                {!submitting && <LogIn className="w-4 h-4" />}
                <span>
                  {submitting
                    ? isRegister
                      ? 'Creating Account...'
                      : 'Signing In...'
                    : isRegister
                      ? 'Create Account'
                      : 'Sign In'}
                </span>
              </MpButton>
            </form>

            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-[#E4E8F0] dark:border-[#293650]" />
              <span className="shrink mx-3 text-[11px] font-mono uppercase tracking-wider text-[#8791A3] dark:text-[#75819A]">
                Or continue with
              </span>
              <div className="flex-grow border-t border-[#E4E8F0] dark:border-[#293650]" />
            </div>

            <MpButton
              type="button"
              variant="outline"
              fullWidth
              loading={googleBusy}
              disabled={submitting || googleBusy}
              onClick={() => void handleGoogleClick()}
            >
              {!googleBusy && (
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.9 1.5l2.7-2.6C16.9 3.3 14.7 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12s4.3 9.6 9.6 9.6c5.5 0 9.2-3.9 9.2-9.4 0-.6-.1-1.1-.2-1.6H12z"
                  />
                </svg>
              )}
              <span>Continue with Google</span>
            </MpButton>

            <div className="pt-4 border-t border-[#E4E8F0] dark:border-[#293650] space-y-2.5 text-center text-xs text-[#596579] dark:text-[#A7B1C5]">
              <div>
                {isRegister ? (
                  <>
                    Already have an account?{' '}
                    <button
                      type="button"
                      onClick={() => onNavigate('/login')}
                      className="text-[#7C3AED] dark:text-[#38BDF8] hover:underline underline-offset-4 font-semibold cursor-pointer"
                    >
                      Sign in
                    </button>
                  </>
                ) : (
                  <>
                    Don&apos;t have an account?{' '}
                    <button
                      type="button"
                      onClick={() => onNavigate('/register')}
                      className="text-[#7C3AED] dark:text-[#38BDF8] hover:underline underline-offset-4 font-semibold cursor-pointer"
                    >
                      Create an account
                    </button>
                  </>
                )}
              </div>

              <div className="flex items-center justify-center gap-4 text-[11px] text-[#8791A3] dark:text-[#75819A]">
                <button
                  type="button"
                  onClick={() => onNavigate('/')}
                  className="hover:text-[#172033] dark:hover:text-[#F8FAFC] transition-colors cursor-pointer"
                >
                  Back to Home
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => onNavigate('/admin/login')}
                  className="inline-flex items-center gap-1 hover:text-[#172033] dark:hover:text-[#F8FAFC] transition-colors cursor-pointer"
                >
                  <Shield className="w-3 h-3" />
                  <span>Admin Login</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </MpCard>
    </div>
  );
}
