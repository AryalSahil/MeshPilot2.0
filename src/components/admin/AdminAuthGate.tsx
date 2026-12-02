import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldAlert,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { setAdminSessionToken } from '../../lib/adminApiClient.ts';
import { loginAdminWithEmail } from '../../lib/authApiClient.ts';
import { usePageSeo } from '../../lib/usePageSeo.ts';
import type { AdminSessionInfo } from '../../shared/types.ts';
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
    <div className="min-h-screen bg-[#060A14] text-slate-100 flex flex-col justify-center px-4 py-12">
      <div className="max-w-md w-full mx-auto bg-[#0C1322] border border-blue-900/50 shadow-2xl shadow-black/60 rounded-2xl p-7 sm:p-8 space-y-6">
        {/* Branding Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-lg bg-black border border-blue-500/40 overflow-hidden shrink-0">
              <img
                src="/assets/aistudio/logo-128_8b9eedd3.png"
                alt="MeshPilot logo"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-100 truncate">
                MeshPilot Admin
              </div>
              <div className="text-[11px] font-mono text-blue-400">
                Restricted Operations Access
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Website</span>
          </button>
        </div>

        <div className="p-3.5 rounded-xl bg-[#060A14] border border-blue-900/40 flex items-start gap-2.5 text-xs">
          <ShieldCheck className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <h1 className="text-base font-bold text-slate-50">Admin Login</h1>
            <p className="text-slate-400 leading-relaxed">
              Authorized Super Admin, Admin, and Support Admin personnel only. Self-registration is
              disabled; all login attempts are audited.
            </p>
          </div>
        </div>

        {sessionNotice && !formError && (
          <div className="p-3.5 rounded-xl bg-amber-950/25 border border-amber-500/40 flex items-start gap-2.5 text-xs text-amber-200">
            <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span>{sessionNotice}</span>
          </div>
        )}

        {formError && (
          <div className="p-3.5 rounded-xl bg-red-950/30 border border-red-900/60 flex items-start gap-2.5 text-xs text-red-300">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span>{formError}</span>
          </div>
        )}

        <form onSubmit={handleEmailAdminLogin} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="adm-email" className="block text-xs font-medium text-slate-300">
              Email
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
              <input
                id="adm-email"
                type="email"
                required
                value={adminEmail}
                onChange={(e) => setAdminEmail(e.target.value)}
                placeholder="admin@meshpilot.io"
                autoComplete="email"
                className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-[#060A14] border border-slate-700 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {needsInitialSetup ? (
            <div className="space-y-3">
              <div className="p-3 rounded-lg bg-blue-950/30 border border-blue-800/50 text-xs text-blue-200 leading-relaxed">
                First-time Super Admin setup detected. Establish your administrator password
                (minimum 10 characters) to initialize console authentication.
              </div>
              <div className="space-y-1.5">
                <label htmlFor="adm-setup-pw" className="block text-xs font-medium text-slate-300">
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
                  className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#060A14] border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-blue-500"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="adm-confirm-pw" className="block text-xs font-medium text-slate-300">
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
                  className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#060A14] border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="adm-pw" className="block text-xs font-medium text-slate-300">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => onNavigate('/admin/forgot-password')}
                  className="text-xs text-blue-400 hover:text-blue-300 font-medium"
                >
                  Forgot password?
                </button>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
                <input
                  id="adm-pw"
                  type={showAdminPassword ? 'text' : 'password'}
                  required
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="Enter administrator password"
                  autoComplete="current-password"
                  className="w-full pl-10 pr-10 py-2.5 text-sm bg-[#060A14] border border-slate-700 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
                />
                <button
                  type="button"
                  onClick={() => setShowAdminPassword((p) => !p)}
                  aria-label={showAdminPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-2.5 p-0.5 text-slate-400 hover:text-slate-200"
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
              <label htmlFor="adm-email-totp" className="block text-xs font-medium text-slate-300">
                2FA Verification Code (6 digits)
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
                <input
                  id="adm-email-totp"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm font-mono tracking-widest bg-[#060A14] border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
          )}

          <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
              className="h-4 w-4 rounded border-slate-600 bg-[#060A14] text-blue-500"
            />
            <span>Remember me</span>
          </label>

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white transition-colors whitespace-nowrap"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Signing In...</span>
              </>
            ) : (
              <>
                <ShieldCheck className="w-4 h-4" />
                <span>Sign In</span>
              </>
            )}
          </button>
        </form>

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
            onClick={() => onNavigate('/login')}
            className="inline-flex items-center gap-1.5 text-emerald-400 hover:text-emerald-300 transition-colors"
          >
            <UserIcon className="w-3.5 h-3.5" />
            <span>User Login</span>
          </button>
        </div>
      </div>
    </div>
  );
}
