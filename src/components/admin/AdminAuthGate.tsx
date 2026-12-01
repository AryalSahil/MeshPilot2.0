import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  ShieldCheck,
} from 'lucide-react';
import {
  createAdminSession,
  fetchAdminAuthStatus,
  type AdminAuthStatusResponse,
} from '../../lib/adminApiClient.ts';
import { appendAuditLog, ensureAdminFirestoreRecord } from '../../lib/adminStore.ts';
import type { AdminSessionInfo } from '../../shared/types.ts';
import { ADMIN_ROLE_LABELS } from './adminNavConfig.ts';

interface AdminAuthGateProps {
  user: User | null;
  authLoading: boolean;
  onGoogleSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onAuthenticated: (session: AdminSessionInfo) => void;
  onBackToSite: () => void;
}

export function AdminAuthGate({
  user,
  authLoading,
  onGoogleSignIn,
  onSignOut,
  onAuthenticated,
  onBackToSite,
}: AdminAuthGateProps) {
  const [statusLoading, setStatusLoading] = useState(false);
  const [authStatus, setAuthStatus] = useState<AdminAuthStatusResponse | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [passcode, setPasscode] = useState('');
  const [setupPasscode, setSetupPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) {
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
  }, [user]);

  const handleAdminLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !authStatus) return;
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
      });

      // Ensure Firestore adminUsers record exists (bootstraps Root Super Admin or claims pending invite)
      await ensureAdminFirestoreRecord(user);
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
      setFormError(err instanceof Error ? err.message : 'Administrator authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#090E1A] text-slate-100 flex flex-col justify-center px-4 py-12">
      <div className="max-w-md w-full mx-auto bg-[#111827] border border-slate-800/90 rounded-2xl p-7 sm:p-8 space-y-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-black border border-slate-700/80 overflow-hidden shrink-0">
              <img
                src="/assets/aistudio/logo-128_8b9eedd3.png"
                alt="MeshPilot logo"
                className="w-full h-full object-cover"
              />
            </div>
            <div>
              <div className="text-sm font-semibold text-slate-100">MeshPilot Admin Portal</div>
              <div className="text-[11px] font-mono text-emerald-400">Restricted RBAC Console</div>
            </div>
          </div>

          <button
            type="button"
            onClick={onBackToSite}
            className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Public Site</span>
          </button>
        </div>

        {authLoading || statusLoading ? (
          <div className="py-10 flex flex-col items-center gap-3 text-xs text-slate-400">
            <Loader2 className="w-5 h-5 animate-spin text-emerald-400" />
            <span>Verifying administrator identity & RBAC policy...</span>
          </div>
        ) : !user ? (
          <div className="space-y-5">
            <div className="space-y-2">
              <h1 className="text-xl font-bold text-slate-50">Administrator Sign-In</h1>
              <p className="text-xs text-slate-400 leading-relaxed">
                Public registration is disabled for administrative accounts. Authenticate with your
                authorized Google identity to continue to passcode and 2FA verification.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void onGoogleSignIn()}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
            >
              <LogIn className="w-4 h-4" />
              <span>Verify Identity with Google</span>
            </button>
          </div>
        ) : statusError ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-red-950/30 border border-red-900/60 text-xs text-red-300 space-y-1">
              <div className="font-semibold text-red-200">Verification Error</div>
              <div>{statusError}</div>
            </div>
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="w-full px-4 py-2.5 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
            >
              Switch Account
            </button>
          </div>
        ) : authStatus && !authStatus.authorized ? (
          <div className="space-y-5">
            <div className="p-4 rounded-xl bg-red-950/30 border border-red-900/60 flex items-start gap-3 text-xs">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-semibold text-red-200">Administrator Access Denied</div>
                <p className="text-red-300/90 leading-relaxed">
                  The signed-in account (<span className="font-mono">{user.email}</span>) does not
                  hold an active Super Admin, Admin, or Support Admin assignment. Contact the
                  platform Super Admin to issue an administrator invitation.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="flex-1 px-4 py-2.5 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
              >
                Sign Out & Switch Account
              </button>
              <button
                type="button"
                onClick={onBackToSite}
                className="px-4 py-2.5 text-xs font-medium rounded-lg bg-[#090E1A] border border-slate-800 text-slate-300 hover:text-white transition-colors"
              >
                Back
              </button>
            </div>
          </div>
        ) : authStatus ? (
          <form onSubmit={handleAdminLoginSubmit} className="space-y-4">
            <div className="p-3.5 rounded-xl bg-[#090E1A] border border-emerald-500/30 flex items-start gap-3 text-xs">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="font-semibold text-slate-100 flex flex-wrap items-center gap-2">
                  <span className="truncate">{authStatus.email}</span>
                </div>
                <div className="text-emerald-400 font-mono mt-0.5">
                  Role: {authStatus.role ? ADMIN_ROLE_LABELS[authStatus.role] : 'Authorized'}
                </div>
              </div>
            </div>

            {!authStatus.passcodeConfigured && authStatus.isRootSuperAdmin ? (
              <div className="space-y-3">
                <div className="p-3 rounded-lg bg-blue-950/30 border border-blue-800/50 text-xs text-blue-200 leading-relaxed">
                  First-time Super Admin bootstrap: establish an Administrator Access Passcode
                  (hashed with scrypt on the backend) to protect Admin Portal sessions.
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="setup-passcode" className="block text-xs font-medium text-slate-300">
                    New Admin Passcode (min 8 chars)
                  </label>
                  <input
                    id="setup-passcode"
                    type="password"
                    value={setupPasscode}
                    onChange={(e) => setSetupPasscode(e.target.value)}
                    placeholder="Enter strong portal passcode"
                    className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#090E1A] border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-emerald-500"
                    autoComplete="new-password"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="confirm-passcode" className="block text-xs font-medium text-slate-300">
                    Confirm Admin Passcode
                  </label>
                  <input
                    id="confirm-passcode"
                    type="password"
                    value={confirmPasscode}
                    onChange={(e) => setConfirmPasscode(e.target.value)}
                    placeholder="Confirm portal passcode"
                    className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#090E1A] border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-emerald-500"
                    autoComplete="new-password"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <label htmlFor="admin-passcode" className="block text-xs font-medium text-slate-300">
                  Administrator Access Passcode
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
                  <input
                    id="admin-passcode"
                    type="password"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="Enter portal access passcode"
                    className="w-full pl-10 pr-3.5 py-2.5 text-sm font-mono bg-[#090E1A] border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-emerald-500"
                    autoComplete="current-password"
                  />
                </div>
              </div>
            )}

            {authStatus.twoFactorEnabled && (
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
                    className="w-full pl-10 pr-3.5 py-2.5 text-sm font-mono tracking-widest bg-[#090E1A] border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
            )}

            {formError && (
              <div className="p-3 rounded-lg bg-red-950/30 border border-red-900/60 text-xs text-red-300">
                {formError}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white transition-colors"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Unlocking Session...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {!authStatus.passcodeConfigured && authStatus.isRootSuperAdmin
                      ? 'Initialize Passcode & Open Console'
                      : 'Unlock Admin Console'}
                  </span>
                </>
              )}
            </button>

            <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-500">
              <span>Session stored in memory only</span>
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="text-slate-400 hover:text-slate-200 transition-colors"
              >
                Switch Account
              </button>
            </div>
          </form>
        ) : null}
      </div>
    </div>
  );
}
