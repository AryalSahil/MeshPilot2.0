import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  ShieldAlert,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { setAdminSessionToken } from '../../lib/adminApiClient.ts';
import { loginAdminWithEmail } from '../../lib/authApiClient.ts';
import { useGsapReveal } from '../../lib/gsapAnimations.ts';
import { usePageSeo } from '../../lib/usePageSeo.ts';
import type { AdminSessionInfo } from '../../shared/types.ts';
import { MP_INPUT_CLASS, MpButton, MpCard, ThemeToggleButton } from '../ui/MonochromePrimitives.tsx';
import type { PublicRoute } from '../public/publicTypes.ts';

interface AdminAuthGateProps {
  sessionNotice?: string | null;
  onAuthenticated: (session: AdminSessionInfo) => void;
  onNavigate: (route: PublicRoute) => void;
}

export function AdminAuthGate({
  sessionNotice = null,
  onAuthenticated,
  onNavigate,
}: AdminAuthGateProps) {
  usePageSeo({
    title: 'Admin Login – MeshPilot',
    description:
      'Restricted RBAC authentication portal for MeshPilot Super Administrators, Administrators, and Support Administrators.',
  });

  const pageRef = useRef<HTMLDivElement>(null);
  useGsapReveal(pageRef, []);

  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);

  const [setupPasscode, setSetupPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [needsInitialSetup, setNeedsInitialSetup] = useState(false);
  const [showTotpField, setShowTotpField] = useState(false);
  const [totpCode, setTotpCode] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const handleEmailAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const cleanEmail = adminEmail.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setFormError('Enter a valid administrator email address.');
      return;
    }

    if (needsInitialSetup) {
      if (setupPasscode.trim().length < 10) {
        setFormError('Initial administrator password must be at least 10 characters long.');
        return;
      }
      if (setupPasscode.trim() !== confirmPasscode.trim()) {
        setFormError('Password confirmation does not match.');
        return;
      }
    } else if (!adminPassword) {
      setFormError('Enter your administrator password.');
      return;
    }

    setSubmitting(true);
    try {
      const session = await loginAdminWithEmail({
        email: cleanEmail,
        password: needsInitialSetup ? setupPasscode.trim() : adminPassword,
        ...(needsInitialSetup ? { setupPasscode: setupPasscode.trim() } : {}),
        ...(totpCode.trim() ? { totpCode: totpCode.trim() } : {}),
        rememberMe,
      });
      if (session.sessionToken) {
        setAdminSessionToken(session.sessionToken);
      }
      onAuthenticated(session);
    } catch (err) {
      const eObj = err as Error & { requiresTotp?: boolean; needsInitialSetup?: boolean };
      if (eObj.requiresTotp) setShowTotpField(true);
      if (eObj.needsInitialSetup) setNeedsInitialSetup(true);
      setFormError(eObj.message || 'Invalid email or password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      ref={pageRef}
      className="min-h-screen bg-[#F7F8FC] dark:bg-[#0B1020] text-[#172033] dark:text-[#F8FAFC] flex flex-col justify-center px-4 py-12"
    >
      <div data-gsap="hero-stagger" className="max-w-md w-full mx-auto">
        <MpCard className="p-7 sm:p-8 space-y-6 shadow-[0_24px_60px_rgba(11,16,32,0.12)] dark:shadow-[0_24px_60px_rgba(0,0,0,0.45)]">
          {/* Branding Header */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-lg bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] overflow-hidden shrink-0">
                <img
                  src="/assets/aistudio/logo-128_8b9eedd3.png"
                  alt="MeshPilot logo"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC] truncate">
                  MeshPilot Admin
                </div>
                <div className="text-[11px] font-mono text-[#596579] dark:text-[#A7B1C5]">
                  Restricted Operations Access
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <ThemeToggleButton />
              <button
                type="button"
                onClick={() => onNavigate('/')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#596579] dark:text-[#A7B1C5] hover:text-[#7C3AED] dark:hover:text-[#38BDF8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Back</span>
              </button>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#F0F2FA] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] flex items-start gap-2.5 text-xs">
            <ShieldCheck className="w-4 h-4 text-[#7C3AED] dark:text-[#8B5CF6] shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <h1 className="text-base font-bold text-[#172033] dark:text-[#F8FAFC]">Admin Login</h1>
              <p className="text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
                Authorized Super Admin, Admin, and Support Admin personnel only. Self-registration is
                disabled; all login attempts are audited.
              </p>
            </div>
          </div>

          {sessionNotice && !formError && (
            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-200">
              <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <span>{sessionNotice}</span>
            </div>
          )}

          {formError && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-200">
              <AlertTriangle className="w-4 h-4 text-rose-500 dark:text-rose-400 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          <form onSubmit={handleEmailAdminLogin} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="adm-email" className="block text-xs font-medium text-[#172033] dark:text-[#F8FAFC]">
                Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#8791A3] dark:text-[#75819A] absolute left-3.5 top-3" />
                <input
                  id="adm-email"
                  type="email"
                  required
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="admin@meshpilot.io"
                  autoComplete="email"
                  className={`${MP_INPUT_CLASS} pl-10`}
                />
              </div>
            </div>

            {needsInitialSetup ? (
              <div className="space-y-3">
                <div className="p-3 rounded-lg bg-[#7C3AED]/10 dark:bg-[#8B5CF6]/15 border border-[#7C3AED]/25 text-xs text-[#172033] dark:text-[#F8FAFC] leading-relaxed">
                  First-time Super Admin setup detected. Establish your administrator password
                  (minimum 10 characters) to initialize console authentication.
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="adm-setup-pw" className="block text-xs font-medium text-[#172033] dark:text-[#F8FAFC]">
                    New Password
                  </label>
                  <input
                    id="adm-setup-pw"
                    type="password"
                    required
                    value={setupPasscode}
                    onChange={(e) => setSetupPasscode(e.target.value)}
                    placeholder="Minimum 10 characters"
                    autoComplete="new-password"
                    className={`${MP_INPUT_CLASS} font-mono`}
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="adm-confirm-pw" className="block text-xs font-medium text-[#172033] dark:text-[#F8FAFC]">
                    Confirm Password
                  </label>
                  <input
                    id="adm-confirm-pw"
                    type="password"
                    required
                    value={confirmPasscode}
                    onChange={(e) => setConfirmPasscode(e.target.value)}
                    placeholder="Re-enter password"
                    autoComplete="new-password"
                    className={`${MP_INPUT_CLASS} font-mono`}
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="adm-pw" className="block text-xs font-medium text-[#172033] dark:text-[#F8FAFC]">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => onNavigate('/admin/forgot-password')}
                    className="text-xs text-[#7C3AED] dark:text-[#38BDF8] hover:underline underline-offset-2 font-medium cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#8791A3] dark:text-[#75819A] absolute left-3.5 top-3" />
                  <input
                    id="adm-pw"
                    type={showAdminPassword ? 'text' : 'password'}
                    required
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    placeholder="Enter administrator password"
                    autoComplete="current-password"
                    className={`${MP_INPUT_CLASS} pl-10 pr-10`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowAdminPassword((p) => !p)}
                    aria-label={showAdminPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-2.5 p-0.5 text-[#8791A3] dark:text-[#75819A] hover:text-[#172033] dark:hover:text-[#F8FAFC] cursor-pointer"
                  >
                    {showAdminPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
            )}

            {showTotpField && (
              <div className="space-y-1.5">
                <label htmlFor="adm-email-totp" className="block text-xs font-medium text-[#172033] dark:text-[#F8FAFC]">
                  2FA Verification Code (6 digits)
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#8791A3] dark:text-[#75819A] absolute left-3.5 top-3" />
                  <input
                    id="adm-email-totp"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    className={`${MP_INPUT_CLASS} pl-10 font-mono tracking-widest`}
                  />
                </div>
              </div>
            )}

            <label className="flex items-center gap-2.5 text-xs text-[#596579] dark:text-[#A7B1C5] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="h-4 w-4 rounded border-[#E4E8F0] dark:border-[#293650] accent-[#7C3AED] dark:accent-[#8B5CF6]"
              />
              <span>Remember me</span>
            </label>

            <MpButton type="submit" variant="primary" size="md" fullWidth loading={submitting}>
              <ShieldCheck className="w-4 h-4" />
              <span>{submitting ? 'Signing In...' : 'Sign In'}</span>
            </MpButton>
          </form>

          <div className="pt-3 border-t border-[#E4E8F0] dark:border-[#293650] flex items-center justify-between text-xs text-[#596579] dark:text-[#A7B1C5]">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="hover:text-[#172033] dark:hover:text-[#F8FAFC] transition-colors cursor-pointer"
            >
              Back to Website
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/login')}
              className="inline-flex items-center gap-1.5 text-[#7C3AED] dark:text-[#38BDF8] font-medium hover:underline underline-offset-2 transition-colors cursor-pointer"
            >
              <UserIcon className="w-3.5 h-3.5" />
              <span>User Login</span>
            </button>
          </div>
        </MpCard>
      </div>
    </div>
  );
}
