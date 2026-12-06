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
import { MP_INPUT_CLASS, MpButton, MpCard } from '../ui/MonochromePrimitives.tsx';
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
      className="min-h-screen bg-[#F7F7F7] text-[#111111] flex flex-col justify-center px-4 py-12"
    >
      <div data-gsap="hero-stagger" className="max-w-md w-full mx-auto">
        <MpCard className="p-7 sm:p-8 space-y-6 shadow-[0_20px_50px_rgba(0,0,0,0.06)]">
          {/* Branding Header */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-lg bg-black border border-[#E5E5E5] overflow-hidden shrink-0">
                <img
                  src="/assets/aistudio/logo-128_8b9eedd3.png"
                  alt="MeshPilot logo"
                  className="w-full h-full object-cover grayscale contrast-125"
                />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#111111] truncate">
                  MeshPilot Admin
                </div>
                <div className="text-[11px] font-mono text-[#666666]">
                  Restricted Operations Access
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#666666] hover:text-black transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Website</span>
            </button>
          </div>

          <div className="p-3.5 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] flex items-start gap-2.5 text-xs">
            <ShieldCheck className="w-4 h-4 text-[#111111] shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <h1 className="text-base font-bold text-[#111111]">Admin Login</h1>
              <p className="text-[#666666] leading-relaxed">
                Authorized Super Admin, Admin, and Support Admin personnel only. Self-registration is
                disabled; all login attempts are audited.
              </p>
            </div>
          </div>

          {sessionNotice && !formError && (
            <div className="p-3.5 rounded-xl bg-[#F7F7F7] border border-[#CCCCCC] flex items-start gap-2.5 text-xs text-[#111111]">
              <ShieldAlert className="w-4 h-4 text-[#111111] shrink-0 mt-0.5" />
              <span>{sessionNotice}</span>
            </div>
          )}

          {formError && (
            <div className="p-3.5 rounded-xl bg-[#111111] border border-black flex items-start gap-2.5 text-xs text-white">
              <AlertTriangle className="w-4 h-4 text-white shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          <form onSubmit={handleEmailAdminLogin} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="adm-email" className="block text-xs font-medium text-[#111111]">
                Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#888888] absolute left-3.5 top-3" />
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
                <div className="p-3 rounded-lg bg-[#F7F7F7] border border-[#E5E5E5] text-xs text-[#111111] leading-relaxed">
                  First-time Super Admin setup detected. Establish your administrator password
                  (minimum 10 characters) to initialize console authentication.
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="adm-setup-pw" className="block text-xs font-medium text-[#111111]">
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
                  <label htmlFor="adm-confirm-pw" className="block text-xs font-medium text-[#111111]">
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
                  <label htmlFor="adm-pw" className="block text-xs font-medium text-[#111111]">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => onNavigate('/admin/forgot-password')}
                    className="text-xs text-[#666666] hover:text-black underline underline-offset-2 font-medium cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#888888] absolute left-3.5 top-3" />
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
                    className="absolute right-3 top-2.5 p-0.5 text-[#888888] hover:text-black cursor-pointer"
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
                <label htmlFor="adm-email-totp" className="block text-xs font-medium text-[#111111]">
                  2FA Verification Code (6 digits)
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#888888] absolute left-3.5 top-3" />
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

            <label className="flex items-center gap-2.5 text-xs text-[#666666] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="h-4 w-4 rounded border-[#CCCCCC] accent-black"
              />
              <span>Remember me</span>
            </label>

            <MpButton type="submit" variant="primary" size="md" fullWidth loading={submitting}>
              <ShieldCheck className="w-4 h-4" />
              <span>{submitting ? 'Signing In...' : 'Sign In'}</span>
            </MpButton>
          </form>

          <div className="pt-3 border-t border-[#E5E5E5] flex items-center justify-between text-xs text-[#666666]">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="hover:text-black transition-colors cursor-pointer"
            >
              Back to Website
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/login')}
              className="inline-flex items-center gap-1.5 text-[#111111] font-medium hover:underline underline-offset-2 transition-colors cursor-pointer"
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
