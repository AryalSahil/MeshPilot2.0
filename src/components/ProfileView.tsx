import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  Calendar,
  CheckCircle2,
  Eye,
  EyeOff,
  Globe2,
  KeyRound,
  LogOut,
  Mail,
  Phone,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import {
  changeUserPasswordApi,
  fetchUserProfile,
  logoutAllSessionsApi,
  updateUserProfileApi,
} from '../lib/authApiClient.ts';
import { fetchOwnFirestoreProfile, updateOwnFirestoreProfile } from '../lib/firestoreStore.ts';
import {
  formatSubscriptionSourceLabel,
  formatSubscriptionStatusLabel,
} from '../shared/subscriptionPlans.ts';
import type {
  ActiveUserIdentity,
  AuthSessionUser,
  EntitlementSnapshot,
  UserProfileDetails,
} from '../shared/types.ts';
import { PremiumBadge } from './PremiumBadge.tsx';
import {
  MP_INPUT_CLASS,
  MpButton,
  MpCard,
  MpSkeleton,
  SemanticBadge,
} from './ui/MonochromePrimitives.tsx';

interface ProfileViewProps {
  user: ActiveUserIdentity;
  isFirebaseUser: boolean;
  entitlement: EntitlementSnapshot | null;
  onProfileUpdated: (sessionUser: AuthSessionUser) => void;
  onOpenBilling: () => void;
  onSignOutCurrent: () => Promise<void>;
  onSignedOutAll: () => Promise<void>;
}

const COMMON_TIMEZONES = [
  'UTC',
  'Asia/Kolkata',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
];

function computeInitials(name?: string | null, email?: string | null): string {
  const source = (name || email || 'MP').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function ProfileView({
  user,
  isFirebaseUser,
  entitlement,
  onProfileUpdated,
  onOpenBilling,
  onSignOutCurrent,
  onSignedOutAll,
}: ProfileViewProps) {
  const [profile, setProfile] = useState<UserProfileDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [displayName, setDisplayName] = useState(user.displayName || '');
  const [photoURL, setPhotoURL] = useState(user.photoURL || '');
  const [phone, setPhone] = useState(user.phone || '');
  const [companyName, setCompanyName] = useState(user.companyName || '');
  const [jobTitle, setJobTitle] = useState(user.jobTitle || '');
  const [country, setCountry] = useState(user.country || '');
  const [timezone, setTimezone] = useState(
    user.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  );
  const [avatarFailed, setAvatarFailed] = useState(false);

  const [savingProfile, setSavingProfile] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);

  const [signingOutAll, setSigningOutAll] = useState(false);
  const [sessionFeedback, setSessionFeedback] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);

    void Promise.all([
      fetchUserProfile(),
      isFirebaseUser ? fetchOwnFirestoreProfile(user.uid) : Promise.resolve(null),
    ])
      .then(([apiRes, fsProfile]) => {
        if (!active) return;
        const p = apiRes.profile;
        setProfile(p);
        setDisplayName(p.displayName || fsProfile?.displayName || user.displayName || '');
        setPhotoURL(p.photoURL || fsProfile?.photoURL || user.photoURL || '');
        setPhone(p.phone || fsProfile?.phone || '');
        setCompanyName(p.companyName || fsProfile?.companyName || '');
        setJobTitle(p.jobTitle || fsProfile?.jobTitle || '');
        setCountry(p.country || fsProfile?.country || '');
        setTimezone(
          p.timezone ||
            fsProfile?.timezone ||
            Intl.DateTimeFormat().resolvedOptions().timeZone ||
            'UTC'
        );
        setAvatarFailed(false);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Unable to load profile details.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [user.uid, isFirebaseUser, user.displayName, user.photoURL]);

  const passwordChecks = useMemo(
    () => [
      { label: 'At least 8 characters', ok: newPassword.length >= 8 },
      { label: 'Uppercase letter (A–Z)', ok: /[A-Z]/.test(newPassword) },
      { label: 'Lowercase letter (a–z)', ok: /[a-z]/.test(newPassword) },
      { label: 'Number (0–9)', ok: /\d/.test(newPassword) },
      { label: 'Special character (!@#$...)', ok: /[^A-Za-z0-9]/.test(newPassword) },
    ],
    [newPassword]
  );

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileFeedback(null);

    const trimmedName = displayName.trim();
    if (trimmedName.length < 2) {
      setProfileFeedback({
        tone: 'error',
        text: 'Display name must be at least 2 characters.',
      });
      return;
    }

    const trimmedPhoto = photoURL.trim();
    if (trimmedPhoto && !/^https?:\/\//i.test(trimmedPhoto)) {
      setProfileFeedback({
        tone: 'error',
        text: 'Profile photo URL must start with https:// or http://.',
      });
      return;
    }

    setSavingProfile(true);
    try {
      const patch = {
        displayName: trimmedName,
        photoURL: trimmedPhoto,
        phone: phone.trim(),
        companyName: companyName.trim(),
        jobTitle: jobTitle.trim(),
        country: country.trim(),
        timezone: timezone.trim(),
      };
      const res = await updateUserProfileApi(patch);
      if (isFirebaseUser) {
        await updateOwnFirestoreProfile(user.uid, patch).catch(() => {});
      }
      setProfile(res.profile);
      setAvatarFailed(false);
      if (res.user) onProfileUpdated(res.user);
      setProfileFeedback({
        tone: 'success',
        text: 'Profile changes saved across your MeshPilot workspace.',
      });
    } catch (err) {
      setProfileFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed to update profile.',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordFeedback(null);

    if (!currentPassword) {
      setPasswordFeedback({ tone: 'error', text: 'Enter your current password.' });
      return;
    }
    if (passwordChecks.some((c) => !c.ok)) {
      setPasswordFeedback({
        tone: 'error',
        text: 'New password must meet all complexity requirements below.',
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordFeedback({
        tone: 'error',
        text: 'New password and confirmation do not match.',
      });
      return;
    }

    setSavingPassword(true);
    try {
      const res = await changeUserPasswordApi({
        currentPassword,
        newPassword,
        confirmPassword,
      });
      if (res.user) onProfileUpdated(res.user);
      setProfile((prev) =>
        prev ? { ...prev, passwordUpdatedAt: new Date().toISOString() } : prev
      );
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordFeedback({
        tone: 'success',
        text: res.message || 'Password updated and session rotated successfully.',
      });
    } catch (err) {
      setPasswordFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to update password.',
      });
    } finally {
      setSavingPassword(false);
    }
  };

  const handleSignOutAll = async () => {
    setSessionFeedback(null);
    setSigningOutAll(true);
    try {
      await logoutAllSessionsApi();
      await onSignedOutAll();
    } catch (err) {
      setSessionFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to revoke all sessions.',
      });
      setSigningOutAll(false);
    }
  };

  if (loading && !profile) {
    return (
      <div className="space-y-4">
        <MpSkeleton className="h-36" />
        <MpSkeleton className="h-80" />
      </div>
    );
  }

  const effectivePhoto = photoURL.trim() || user.photoURL || '';
  const activePlan = entitlement?.plan;
  const activeSub = entitlement?.subscription;

  return (
    <div className="space-y-6">
      {loadError && (
        <div
          role="alert"
          className="rounded-xl p-4 border border-rose-500/30 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300 font-medium flex items-center gap-2.5"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {/* Account Overview Header Card */}
      <MpCard className="p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-start sm:items-center gap-4 min-w-0">
            <div className="w-16 h-16 rounded-2xl bg-[#F0F2FA] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] overflow-hidden flex items-center justify-center shrink-0">
              {effectivePhoto && !avatarFailed ? (
                <img
                  src={effectivePhoto}
                  alt={displayName || user.email || 'Profile avatar'}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-lg font-bold text-[#7C3AED] dark:text-[#C4B5FD] font-mono">
                  {computeInitials(displayName || user.displayName, user.email)}
                </span>
              )}
            </div>

            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-xl font-bold text-[#172033] dark:text-[#F8FAFC] tracking-tight truncate">
                  {profile?.displayName || displayName || user.displayName || 'Operator'}
                </h2>
                <PremiumBadge badge={entitlement?.badge} size="md" showVerifiedSubtext />
                <SemanticBadge
                  tone={(profile?.status || 'active') === 'active' ? 'operational' : 'neutral'}
                  label={profile?.status || 'active'}
                  className="font-mono uppercase"
                />
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#596579] dark:text-[#A7B1C5]">
                <span className="inline-flex items-center gap-1.5 text-[#172033] dark:text-[#F8FAFC]">
                  <Mail className="w-3.5 h-3.5 text-[#8791A3] dark:text-[#75819A]" />
                  {profile?.email || user.email}
                </span>
                {(profile?.emailVerified ?? user.emailVerified) && (
                  <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Verified Email
                  </span>
                )}
                <span className="font-mono text-[#8791A3] dark:text-[#75819A]">
                  UID: {profile?.uid || user.uid}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <div className="px-4 py-2.5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] text-xs">
              <div className="text-[#596579] dark:text-[#A7B1C5]">Current Plan</div>
              <div className="mt-0.5 font-semibold text-[#172033] dark:text-[#F8FAFC] flex items-center gap-2">
                <span>{activePlan?.name || 'Free'}</span>
                {activeSub && (
                  <span className="text-[11px] font-mono text-[#596579] dark:text-[#A7B1C5]">
                    ({formatSubscriptionStatusLabel(activeSub.status)} ·{' '}
                    {formatSubscriptionSourceLabel(activeSub.source || 'free_default')})
                  </span>
                )}
              </div>
            </div>
            <MpButton type="button" variant="primary" size="sm" onClick={onOpenBilling}>
              <span>Billing & Plans</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </MpButton>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-[#E4E8F0] dark:border-[#293650] text-xs">
          <div className="p-3.5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
            <div className="text-[#596579] dark:text-[#A7B1C5]">Auth Method</div>
            <div className="mt-1 font-medium text-[#172033] dark:text-[#F8FAFC]">
              {(profile?.provider || user.provider) === 'google'
                ? 'Google Single Sign-On'
                : 'Email & Password'}
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
            <div className="text-[#596579] dark:text-[#A7B1C5]">Account Role</div>
            <div className="mt-1 font-mono text-[#172033] dark:text-[#F8FAFC] uppercase">
              {profile?.role || user.role || 'user'}
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
            <div className="text-[#596579] dark:text-[#A7B1C5] flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-[#8791A3] dark:text-[#75819A]" />
              <span>Member Since</span>
            </div>
            <div className="mt-1 font-mono text-[#172033] dark:text-[#F8FAFC] tabular-nums">
              {profile?.createdAt ? new Date(profile.createdAt).toLocaleDateString() : '—'}
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
            <div className="text-[#596579] dark:text-[#A7B1C5]">Last Login</div>
            <div className="mt-1 font-mono text-[#172033] dark:text-[#F8FAFC] tabular-nums">
              {profile?.lastLoginAt ? new Date(profile.lastLoginAt).toLocaleString() : 'Active session'}
            </div>
          </div>
        </div>
      </MpCard>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Editable Profile Form */}
        <MpCard className="xl:col-span-2 p-6 space-y-5">
          <div className="flex items-center justify-between gap-2 border-b border-[#E4E8F0] dark:border-[#293650] pb-4">
            <div className="flex items-center gap-2.5">
              <UserIcon className="w-4 h-4 text-[#7C3AED] dark:text-[#8B5CF6]" />
              <div>
                <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
                  Personal & Organization Details
                </h3>
                <p className="text-xs text-[#596579] dark:text-[#A7B1C5] mt-0.5">
                  Update how your operator identity appears across workspaces and exported reports.
                </p>
              </div>
            </div>
          </div>

          {profileFeedback && (
            <div
              className={`p-3.5 rounded-xl border text-xs flex items-center gap-2 ${
                profileFeedback.tone === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300 font-medium'
              }`}
            >
              {profileFeedback.tone === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              )}
              <span>{profileFeedback.text}</span>
            </div>
          )}

          <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block font-medium text-[#172033] dark:text-[#F8FAFC]">
                  Full / Display Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={128}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Your full name"
                  className={MP_INPUT_CLASS}
                />
              </div>

              <div className="space-y-1.5">
                <label className="block font-medium text-[#172033] dark:text-[#F8FAFC]">
                  Account Email
                </label>
                <input
                  type="email"
                  disabled
                  value={profile?.email || user.email || ''}
                  className={MP_INPUT_CLASS}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block font-medium text-[#172033] dark:text-[#F8FAFC]">
                Profile Photo URL
              </label>
              <input
                type="url"
                maxLength={512}
                value={photoURL}
                onChange={(e) => setPhotoURL(e.target.value)}
                placeholder="https://example.com/avatar.png"
                className={`${MP_INPUT_CLASS} font-mono`}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="flex items-center gap-1.5 font-medium text-[#172033] dark:text-[#F8FAFC]">
                  <Phone className="w-3.5 h-3.5 text-[#8791A3] dark:text-[#75819A]" />
                  <span>Phone Number</span>
                </label>
                <input
                  type="tel"
                  maxLength={32}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  className={MP_INPUT_CLASS}
                />
              </div>

              <div className="space-y-1.5">
                <label className="flex items-center gap-1.5 font-medium text-[#172033] dark:text-[#F8FAFC]">
                  <Building2 className="w-3.5 h-3.5 text-[#8791A3] dark:text-[#75819A]" />
                  <span>Company / Organization</span>
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Acme Security Ops"
                  className={MP_INPUT_CLASS}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="block font-medium text-[#172033] dark:text-[#F8FAFC]">
                  Job Title / Role
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                  placeholder="Site Reliability Engineer"
                  className={MP_INPUT_CLASS}
                />
              </div>

              <div className="space-y-1.5">
                <label className="flex items-center gap-1.5 font-medium text-[#172033] dark:text-[#F8FAFC]">
                  <Globe2 className="w-3.5 h-3.5 text-[#8791A3] dark:text-[#75819A]" />
                  <span>Country / Region</span>
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  placeholder="India"
                  className={MP_INPUT_CLASS}
                />
              </div>

              <div className="space-y-1.5">
                <label className="block font-medium text-[#172033] dark:text-[#F8FAFC]">
                  Timezone
                </label>
                <input
                  list="meshpilot-timezones"
                  maxLength={64}
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  placeholder="Asia/Kolkata"
                  className={`${MP_INPUT_CLASS} font-mono`}
                />
                <datalist id="meshpilot-timezones">
                  {COMMON_TIMEZONES.map((tz) => (
                    <option key={tz} value={tz} />
                  ))}
                </datalist>
              </div>
            </div>

            <div className="pt-3 border-t border-[#E4E8F0] dark:border-[#293650] flex items-center justify-end gap-3">
              <MpButton type="submit" variant="primary" size="md" loading={savingProfile}>
                <span>{savingProfile ? 'Saving...' : 'Save Profile Changes'}</span>
              </MpButton>
            </div>
          </form>
        </MpCard>

        {/* Security & Sessions Column */}
        <div className="space-y-6">
          {/* Password Change Card */}
          <MpCard className="p-6 space-y-4">
            <div className="flex items-center gap-2 border-b border-[#E4E8F0] dark:border-[#293650] pb-3.5">
              <KeyRound className="w-4 h-4 text-[#0284C7] dark:text-[#38BDF8]" />
              <div>
                <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
                  Password & Credentials
                </h3>
                <p className="text-xs text-[#596579] dark:text-[#A7B1C5] mt-0.5">
                  {profile?.hasPassword
                    ? 'Rotate your account password and refresh your session.'
                    : 'Signed in with Google Single Sign-On.'}
                </p>
              </div>
            </div>

            {passwordFeedback && (
              <div
                className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                  passwordFeedback.tone === 'success'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300 font-medium'
                }`}
              >
                {passwordFeedback.tone === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{passwordFeedback.text}</span>
              </div>
            )}

            {profile?.hasPassword ? (
              <form onSubmit={(e) => void handleChangePassword(e)} className="space-y-3.5 text-xs">
                <div className="space-y-1">
                  <label className="block font-medium text-[#172033] dark:text-[#F8FAFC]">
                    Current Password
                  </label>
                  <div className="relative">
                    <input
                      type={showCurrentPw ? 'text' : 'password'}
                      required
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      autoComplete="current-password"
                      className={`${MP_INPUT_CLASS} pr-9`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPw((v) => !v)}
                      aria-label={showCurrentPw ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-2.5 text-[#8791A3] dark:text-[#75819A] hover:text-[#172033] dark:hover:text-[#F8FAFC] cursor-pointer"
                    >
                      {showCurrentPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="block font-medium text-[#172033] dark:text-[#F8FAFC]">
                    New Password
                  </label>
                  <div className="relative">
                    <input
                      type={showNewPw ? 'text' : 'password'}
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      autoComplete="new-password"
                      className={`${MP_INPUT_CLASS} pr-9`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPw((v) => !v)}
                      aria-label={showNewPw ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-2.5 text-[#8791A3] dark:text-[#75819A] hover:text-[#172033] dark:hover:text-[#F8FAFC] cursor-pointer"
                    >
                      {showNewPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 pt-1 text-[11px]">
                    {passwordChecks.map((rule) => (
                      <div
                        key={rule.label}
                        className={`flex items-center gap-1 ${
                          rule.ok
                            ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                            : 'text-[#8791A3] dark:text-[#75819A]'
                        }`}
                      >
                        <CheckCircle2 className="w-3 h-3 shrink-0" />
                        <span>{rule.label}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="block font-medium text-[#172033] dark:text-[#F8FAFC]">
                    Confirm New Password
                  </label>
                  <div className="relative">
                    <input
                      type={showConfirmPw ? 'text' : 'password'}
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      autoComplete="new-password"
                      className={`${MP_INPUT_CLASS} pr-9`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPw((v) => !v)}
                      aria-label={showConfirmPw ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-2.5 text-[#8791A3] dark:text-[#75819A] hover:text-[#172033] dark:hover:text-[#F8FAFC] cursor-pointer"
                    >
                      {showConfirmPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <MpButton
                  type="submit"
                  variant="primary"
                  size="sm"
                  fullWidth
                  loading={savingPassword}
                >
                  <span>{savingPassword ? 'Updating...' : 'Update Password'}</span>
                </MpButton>
              </form>
            ) : (
              <div className="p-3.5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] text-xs text-[#596579] dark:text-[#A7B1C5] leading-relaxed">
                This account authenticates via Google Identity. Password management and 2FA are
                handled through your Google Account security settings.
              </div>
            )}

            {profile?.passwordUpdatedAt && (
              <div className="text-[11px] text-[#8791A3] dark:text-[#75819A] font-mono">
                Password updated: {new Date(profile.passwordUpdatedAt).toLocaleString()}
              </div>
            )}
          </MpCard>

          {/* Session Controls Card */}
          <MpCard className="p-6 space-y-4">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
                Active Session Controls
              </h3>
              <p className="text-xs text-[#596579] dark:text-[#A7B1C5]">
                Sign out from this browser or invalidate all active MeshPilot session tokens across
                devices.
              </p>
            </div>

            {sessionFeedback && (
              <div className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300">
                {sessionFeedback.text}
              </div>
            )}

            <div className="space-y-2.5 text-xs">
              <MpButton
                type="button"
                variant="outline"
                size="sm"
                fullWidth
                onClick={() => void onSignOutCurrent()}
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out Current Session</span>
              </MpButton>

              <MpButton
                type="button"
                variant="secondary"
                size="sm"
                fullWidth
                loading={signingOutAll}
                onClick={() => void handleSignOutAll()}
              >
                {!signingOutAll && <LogOut className="w-3.5 h-3.5" />}
                <span>{signingOutAll ? 'Revoking Sessions...' : 'Sign Out All Sessions'}</span>
              </MpButton>
            </div>
          </MpCard>
        </div>
      </div>
    </div>
  );
}
