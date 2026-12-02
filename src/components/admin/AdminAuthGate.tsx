import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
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
import {
  createAdminSession,
  fetchAdminAuthStatus,
  setAdminSessionToken,
  type AdminAuthStatusResponse,
} from '../../lib/adminApiClient.ts';
import { loginAdminWithEmail } from '../../lib/authApiClient.ts';
import { appendAuditLog, ensureAdminFirestoreRecord } from '../../lib/adminStore.ts';
import { usePageSeo } from '../../lib/usePageSeo.ts';
import type { AdminSessionInfo } from '../../shared/types.ts';
import type { PublicRoute } from '../public/publicTypes.ts';
import { ADMIN_ROLE_LABELS } from './adminNavConfig.ts';

interface AdminAuthGateProps {
  firebaseUser: User | null;
  authLoading: boolean;
  sessionNotice?: string | null;
  onGoogleSignIn: (rememberMe: boolean) => Promise<void>;
  onSignOut: () => Promise<void>;
  onAuthenticated: (session: AdminSessionInfo) => void;
  onNavigate: (route: PublicRoute) => void;
}

export function AdminAuthGate({
  firebaseUser,
  authLoading,
  sessionNotice = null,
  onGoogleSignIn,
  onSignOut,
  onAuthenticated,
  onNavigate,
}: AdminAuthGateProps) {
  usePageSeo({
    title: 'Administrator Login – MeshPilot',
    description:
      'Restricted RBAC authentication portal for MeshPilot Super Administrators, Administrators, and Support Administrators.',
  });

  // Google Firebase SSO verification state (when a Google session is active)
  const [statusLoading, setStatusLoading] = useState(false);
  const [authStatus, setAuthStatus] = useState<AdminAuthStatusResponse | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [useEmailFormInstead, setUseEmailFormInstead] = useState(false);

  // Email + Password + 2FA Login state
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);

  // Google Passcode / First-run setup / 2FA state
  const [passcode, setPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [setupPasscode, setSetupPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [needsInitialSetup, setNeedsInitialSetup] = useState(false);
  const [showTotpField, setShowTotpField] = useState(false);
  const [totpCode, setTotpCode] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!firebaseUser) {
      setAuthStatus(null);
      setStatusError(null);
      return;
    }
    let active = true;
    setStatusLoading(true);
    setStatusError(null);
    void fetchAdminAuthStatus()
      .then((res) => {
        if (!active) return;
        setAuthStatus(res);
      })
      .catch((err) => {
        if (!active) return;
        setStatusError(
          err instanceof Error ? err.message : 'Unable to verify administrator privileges.'
        );
      })
      .finally(() => {
        if (active) setStatusLoading(false);
      });
    return () => {
      active = false;
    };
  }, [firebaseUser]);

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
        setFormError('Initial Administrator password must be at least 10 characters long.');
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
      setFormError(eObj.message || 'Administrator authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleAdminUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !authStatus) return;
    setFormError(null);

    const needsSetup = !authStatus.passcodeConfigured && authStatus.isRootSuperAdmin;
    if (needsSetup) {
      if (setupPasscode.trim().length < 8) {
        setFormError('Initial Admin Passcode must be at least 8 characters long.');
        return;
      }
      if (setupPasscode.trim() !== confirmPasscode.trim()) {
        setFormError('Passcode confirmation does not match.');
        return;
      }
    } else if (!passcode.trim()) {
      setFormError('Enter your Administrator Access Passcode.');
      return;
    }

    setSubmitting(true);
    try {
      const session = await createAdminSession({
        passcode: needsSetup ? setupPasscode.trim() : passcode.trim(),
        ...(needsSetup ? { setupPasscode: setupPasscode.trim() } : {}),
        ...(totpCode.trim() ? { totpCode: totpCode.trim() } : {}),
        rememberMe,
      });

      await ensureAdminFirestoreRecord(firebaseUser);
      await appendAuditLog({
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        action: 'admin.login',
        targetType: 'adminSession',
        targetId: session.uid,
        summary: `Authenticated into MeshPilot Admin Portal as ${ADMIN_ROLE_LABELS[session.role]}`,
      }).catch(() => {});

      onAuthenticated(session);
    } catch (err) {
      const eObj = err as Error & { requiresTotp?: boolean };
      if (eObj.requiresTotp) setShowTotpField(true);
      setFormError(eObj.message || 'Administrator authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSsoClick = async () => {
    setFormError(null);
    setUseEmailFormInstead(false);
    setGoogleBusy(true);
    try {
      await onGoogleSignIn(rememberMe);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Google Admin SSO failed.');
    } finally {
      setGoogleBusy(false);
    }
  };

  const showGoogleVerificationPanel = Boolean(firebaseUser && !useEmailFormInstead);

  return (
    <div className="min-h-screen bg-[#060A14] text-slate-100 flex flex-col justify-center px-4 py-12">
      <div className="max-w-md w-full mx-auto bg-[#0C1322] border border-blue-900/50 shadow-2xl shadow-black/60 rounded-2xl p-7 sm:p-8 space-y-6">
        {/* Header Bar */}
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
                MeshPilot Admin Console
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
            <h1 className="text-base font-bold text-slate-50">Dedicated Administrator Login</h1>
            <p className="text-slate-400 leading-relaxed">
              Authorized Super Admin, Admin, and Support Admin personnel only. Self-registration is
              disabled; all login attempts are logged.
            </p>
          </div>
        </div>

        {sessionNotice && !formError && (
          <div className="p-3.5 rounded-xl bg-amber-950/25 border border-amber-500/40 flex items-start gap-2.5 text-xs text-amber-200">
            <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span>{sessionNotice}</span>
          </div>
        )}

        {authLoading || (showGoogleVerificationPanel && statusLoading) ? (
          <div className="py-10 flex flex-col items-center gap-3 text-xs text-slate-400">
            <Loader2 className="w-5 h-5 animate-spin text-blue-400" />
            <span>Verifying administrator identity & RBAC policy...</span>
          </div>
        ) : showGoogleVerificationPanel && statusError ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-red-950/30 border border-red-900/60 text-xs text-red-300 space-y-1">
              <div className="font-semibold text-red-200">Verification Error</div>
              <div>{statusError}</div>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="flex-1 px-4 py-2.5 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors whitespace-nowrap"
              >
                Switch Account
              </button>
              <button
                type="button"
                onClick={() => setUseEmailFormInstead(true)}
                className="flex-1 px-4 py-2.5 text-xs font-medium rounded-lg bg-[#060A14] border border-slate-700 text-slate-300 hover:text-white transition-colors whitespace-nowrap"
              >
                Use Admin Email & Password
              </button>
            </div>
          </div>
        ) : showGoogleVerificationPanel && authStatus && !authStatus.authorized ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-red-950/30 border border-red-900/60 flex items-start gap-3 text-xs">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-semibold text-red-200">Unauthorized administrator access.</div>
                <p className="text-red-300/90 leading-relaxed">
                  The active Google session (<span className="font-mono">{firebaseUser?.email}</span>)
                  is a standard customer account and does not hold an active Super Admin, Admin, or
                  Support Admin role.
                </p>
              </div>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="flex-1 px-4 py-2.5 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors whitespace-nowrap"
              >
                Sign Out & Switch Account
              </button>
              <button
                type="button"
                onClick={() => setUseEmailFormInstead(true)}
                className="flex-1 px-4 py-2.5 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-500 text-white transition-colors whitespace-nowrap"
              >
                Admin Email Login
              </button>
            </div>
          </div>
        ) : showGoogleVerificationPanel && authStatus ? (
          <form onSubmit={handleGoogleAdminUnlock} className="space-y-4">
            <div className="p-3.5 rounded-xl bg-[#060A14] border border-emerald-500/30 flex items-start gap-3 text-xs">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="font-semibold text-slate-100 truncate">{authStatus.email}</div>
                <div className="text-emerald-400 font-mono mt-0.5">
                  Role: {authStatus.role ? ADMIN_ROLE_LABELS[authStatus.role] : 'Authorized'}
                </div>
              </div>
            </div>

            {!authStatus.passcodeConfigured && authStatus.isRootSuperAdmin ? (
              <div className="space-y-3">
                <div className="p-3 rounded-lg bg-blue-950/30 border border-blue-800/50 text-xs text-blue-200 leading-relaxed">
                  First-time Super Admin bootstrap: establish an Administrator Access Password
                  (hashed with scrypt on the backend) to protect Admin Console sessions.
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="setup-passcode" className="block text-xs font-medium text-slate-300">
                    New Admin Password (min 8 chars)
                  </label>
                  <input
                    id="setup-passcode"
                    type="password"
                    value={setupPasscode}
                    onChange={(e) => setSetupPasscode(e.target.value)}
                    placeholder="Enter strong portal password"
                    className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#060A14] border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-blue-500"
                    autoComplete="new-password"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="confirm-passcode" className="block text-xs font-medium text-slate-300">
                    Confirm Admin Password
                  </label>
                  <input
                    id="confirm-passcode"
                    type="password"
                    value={confirmPasscode}
                    onChange={(e) => setConfirmPasscode(e.target.value)}
                    placeholder="Confirm portal password"
                    className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#060A14] border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-blue-500"
                    autoComplete="new-password"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="admin-passcode" className="block text-xs font-medium text-slate-300">
                    Administrator Password / Access Passcode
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
                  <KeyRound className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
                  <input
                    id="admin-passcode"
                    type={showPasscode ? 'text' : 'password'}
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="Enter portal access passcode"
                    className="w-full pl-10 pr-10 py-2.5 text-sm font-mono bg-[#060A14] border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-blue-500"
                    autoComplete="current-password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasscode((p) => !p)}
                    aria-label={showPasscode ? 'Hide passcode' : 'Show passcode'}
                    className="absolute right-3 top-2.5 p-0.5 text-slate-400 hover:text-slate-200"
                  >
                    {showPasscode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            {(authStatus.twoFactorEnabled || showTotpField) && (
              <div className="space-y-1.5">
                <label htmlFor="admin-totp" className="block text-xs font-medium text-slate-300">
                  2FA Authenticator Code (6 digits)
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
                  <input
                    id="admin-totp"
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
              <span>Remember administrator session</span>
            </label>

            {formError && (
              <div className="p-3 rounded-lg bg-red-950/30 border border-red-900/60 text-xs text-red-300">
                {formError}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white transition-colors whitespace-nowrap"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Verifying Credentials...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {!authStatus.passcodeConfigured && authStatus.isRootSuperAdmin
                      ? 'Initialize Password & Sign In'
                      : 'Sign In as Administrator'}
                  </span>
                </>
              )}
            </button>

            <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-500">
              <button
                type="button"
                onClick={() => setUseEmailFormInstead(true)}
                className="text-slate-400 hover:text-slate-200 transition-colors"
              >
                Use Email & Password
              </button>
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="text-slate-400 hover:text-slate-200 transition-colors"
              >
                Switch Google Account
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-5">
            {formError && (
              <div className="p-3.5 rounded-xl bg-red-950/30 border border-red-900/60 flex items-start gap-2.5 text-xs text-red-300">
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleEmailAdminLogin} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="adm-email" className="block text-xs font-medium text-slate-300">
                  Administrator Email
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
                    First-time Super Admin setup detected. Establish your Administrator password
                    (minimum 10 characters) to initialize portal authentication.
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="adm-setup-pw"
                      className="block text-xs font-medium text-slate-300"
                    >
                      New Administrator Password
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
                    <label
                      htmlFor="adm-confirm-pw"
                      className="block text-xs font-medium text-slate-300"
                    >
                      Confirm Administrator Password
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

              {showTotpField ? (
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
              ) : (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setShowTotpField(true)}
                    className="text-[11px] text-slate-400 hover:text-blue-400 transition-colors"
                  >
                    + Enter 2FA Authenticator Code
                  </button>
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
                disabled={submitting || googleBusy}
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
                    <span>Sign In as Administrator</span>
                  </>
                )}
              </button>
            </form>

            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-slate-800" />
              <span className="shrink mx-3 text-[11px] uppercase tracking-wider text-slate-500">
                Or Admin SSO
              </span>
              <div className="flex-grow border-t border-slate-800" />
            </div>

            <button
              type="button"
              disabled={submitting || googleBusy}
              onClick={() => void handleGoogleSsoClick()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg bg-[#060A14] hover:bg-slate-800/80 border border-slate-700 text-slate-200 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              {googleBusy ? (
                <Loader2 className="w-4 h-4 animate-spin text-blue-400" />
              ) : (
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.9 1.5l2.7-2.6C16.9 3.3 14.7 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12s4.3 9.6 9.6 9.6c5.5 0 9.2-3.9 9.2-9.4 0-.6-.1-1.1-.2-1.6H12z"
                  />
                </svg>
              )}
              <span>Continue with Google (Admin SSO)</span>
            </button>

            {firebaseUser && (
              <div className="text-center">
                <button
                  type="button"
                  onClick={() => setUseEmailFormInstead(false)}
                  className="text-xs text-blue-400 hover:text-blue-300"
                >
                  Verify active Google identity ({firebaseUser.email})
                </button>
              </div>
            )}
          </div>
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
