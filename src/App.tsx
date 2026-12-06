import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { ArrowLeft, Bot, CheckCircle2, FileText, Loader2, XCircle } from 'lucide-react';
import { fetchPublicSystemStatus, setAdminSessionToken } from './lib/adminApiClient.ts';
import {
  fetchBackendSessionStatus,
  fetchCookieWorkspace,
  logoutAdminSession,
  logoutUserSession,
  syncGoogleSessionWithBackend,
} from './lib/authApiClient.ts';
import {
  subscribeMySubscription,
  subscribePublishedAnnouncements,
} from './lib/adminStore.ts';
import {
  fetchMyEntitlement,
  fetchPublishedAnnouncementsApi,
  generateAndDownloadReport,
  requestDeepSecurityAnalysis,
} from './lib/apiClient.ts';
import { auth, googleAuthProvider } from './lib/firebase.ts';
import {
  attachAiAnalysisToScan,
  saveReportRecord,
  subscribeApiUsage,
  subscribeAuthorizedTargets,
  subscribeCookieWorkspaceRefresh,
  subscribeReports,
  subscribeScans,
  syncUserProfile,
  timestampToMillis,
} from './lib/firestoreStore.ts';
import { useGsapPageTransition } from './lib/gsapAnimations.ts';
import { analyzeScanResult } from './shared/analysisEngine.ts';
import { AdminAuthGate } from './components/admin/AdminAuthGate.tsx';
import { AdminShell } from './components/admin/AdminShell.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { OverviewDashboard } from './components/OverviewDashboard.tsx';
import { ProfileView } from './components/ProfileView.tsx';
import { ReportsView } from './components/ReportsView.tsx';
import { ScanHistoryView } from './components/ScanHistoryView.tsx';
import { ScannerWorkspace } from './components/ScannerWorkspace.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { SubscriptionDashboardView } from './components/SubscriptionDashboardView.tsx';
import { TopBar } from './components/TopBar.tsx';
import { MpButton, MpModal } from './components/ui/MonochromePrimitives.tsx';
import { TOOL_SPECS, type NavSectionId } from './components/navigationConfig.ts';
import { ScanResultRenderer } from './components/results/ScanResultRenderer.tsx';
import { AboutPage } from './components/public/AboutPage.tsx';
import { AuthPage } from './components/public/AuthPage.tsx';
import { BlogPages } from './components/public/BlogPages.tsx';
import { CareersPage } from './components/public/CareersPage.tsx';
import { ChangelogPage, SystemStatusPage } from './components/public/ChangelogAndStatusPages.tsx';
import { ContactPage } from './components/public/ContactPage.tsx';
import { DocumentationPage } from './components/public/DocumentationPage.tsx';
import { FeaturesPage } from './components/public/FeaturesPage.tsx';
import { GuidesPages, ResourcesHubPage } from './components/public/GuidesPages.tsx';
import { HelpCenterPage } from './components/public/HelpAndContactPages.tsx';
import { HomePage } from './components/public/HomePage.tsx';
import { LegalAndResourcePages } from './components/public/LegalAndResourcePages.tsx';
import { MaintenancePage } from './components/public/MaintenancePage.tsx';
import { PartnersPage } from './components/public/PartnersPage.tsx';
import { PasswordRecoveryPage } from './components/public/PasswordRecoveryPage.tsx';
import { PricingPage } from './components/public/PricingPage.tsx';
import { PublicFooter } from './components/public/PublicFooter.tsx';
import { PublicNavbar } from './components/public/PublicNavbar.tsx';
import type { PublicRoute } from './components/public/publicTypes.ts';
import { SecurityCenterPage } from './components/public/SecurityCenterPage.tsx';
import { SolutionsPage } from './components/public/SolutionsPage.tsx';
import type {
  ActiveUserIdentity,
  AdminSessionInfo,
  AnnouncementRecord,
  ApiUsageSummary,
  AuthorizedTarget,
  AuthSessionUser,
  EntitlementSnapshot,
  PublicSystemStatus,
  ReportRecord,
  ScanRecord,
  ScanToolId,
  UserSubscriptionRecord,
} from './shared/types.ts';

const VALID_ROUTES = new Set<PublicRoute>([
  '/',
  '/features',
  '/solutions',
  '/pricing',
  '/docs',
  '/documentation',
  '/api-docs',
  '/about',
  '/careers',
  '/partners',
  '/security',
  '/security/report',
  '/contact',
  '/blog',
  '/resources',
  '/guides',
  '/changelog',
  '/status',
  '/login',
  '/register',
  '/forgot-password',
  '/dashboard',
  '/dashboard/profile',
  '/dashboard/billing',
  '/privacy',
  '/terms',
  '/cookies',
  '/acceptable-use',
  '/data-processing',
  '/support',
  '/help',
  '/faq',
  '/admin',
  '/admin/login',
  '/admin/forgot-password',
  '/admin/dashboard',
]);

function normalizeRoute(pathname: string): PublicRoute {
  const [rawPath] = pathname.split('#');
  const trimmed = (rawPath || '/').replace(/\/+$/, '') || '/';
  if (VALID_ROUTES.has(trimmed as PublicRoute)) {
    return trimmed as PublicRoute;
  }
  if (trimmed.startsWith('/blog/category/') && trimmed.length > '/blog/category/'.length) {
    return trimmed as PublicRoute;
  }
  if (trimmed.startsWith('/blog/') && trimmed.length > '/blog/'.length) {
    return trimmed as PublicRoute;
  }
  if (trimmed.startsWith('/guides/') && trimmed.length > '/guides/'.length) {
    return trimmed as PublicRoute;
  }
  return '/';
}

function isDashboardRoute(route: PublicRoute): boolean {
  return (
    route === '/dashboard' ||
    route === '/dashboard/profile' ||
    route === '/dashboard/billing'
  );
}

function sectionForRoute(route: PublicRoute): NavSectionId {
  if (route === '/dashboard/profile') return 'profile';
  if (route === '/dashboard/billing') return 'subscription';
  return 'overview';
}

function routeForSection(section: NavSectionId): PublicRoute {
  if (section === 'profile') return '/dashboard/profile';
  if (section === 'subscription') return '/dashboard/billing';
  return '/dashboard';
}

function isScanTool(section: NavSectionId): section is ScanToolId {
  return (
    section !== 'overview' &&
    section !== 'reports' &&
    section !== 'history' &&
    section !== 'subscription' &&
    section !== 'profile' &&
    section !== 'settings'
  );
}

function MeshPilotApp() {
  const [route, setRoute] = useState<PublicRoute>(() => normalizeRoute(window.location.pathname));

  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [firebaseLoading, setFirebaseLoading] = useState(true);
  const [backendUser, setBackendUser] = useState<AuthSessionUser | null>(null);
  const [backendLoading, setBackendLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [userSessionNotice, setUserSessionNotice] = useState<string | null>(null);
  const [adminSessionNotice, setAdminSessionNotice] = useState<string | null>(null);

  const [activeSection, setActiveSection] = useState<NavSectionId>(() =>
    sectionForRoute(normalizeRoute(window.location.pathname))
  );
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [scans, setScans] = useState<ScanRecord[]>([]);
  const [scansLoading, setScansLoading] = useState(false);
  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [authorizedTargets, setAuthorizedTargets] = useState<AuthorizedTarget[]>([]);
  const [apiUsage, setApiUsage] = useState<ApiUsageSummary | null>(null);
  const [subscription, setSubscription] = useState<UserSubscriptionRecord | null>(null);
  const [entitlement, setEntitlement] = useState<EntitlementSnapshot | null>(null);
  const [entitlementLoading, setEntitlementLoading] = useState(false);
  const [publishedAnnouncements, setPublishedAnnouncements] = useState<AnnouncementRecord[]>([]);
  const [firestoreError, setFirestoreError] = useState<string | null>(null);

  const [publicStatus, setPublicStatus] = useState<PublicSystemStatus>({
    maintenanceMode: false,
    maintenanceMessage: '',
    maintenanceProgressPercent: null,
    maintenanceRetryLater: true,
    maintenanceServiceStatuses: {},
    registrationEnabled: true,
    platformName: 'MeshPilot',
    brandTagline: 'Monitor. Secure. Optimize.',
  });
  const [adminSession, setAdminSession] = useState<AdminSessionInfo | null>(null);

  const [inspectedScan, setInspectedScan] = useState<ScanRecord | null>(null);
  const [modalAiLoading, setModalAiLoading] = useState(false);
  const [modalAiError, setModalAiError] = useState<string | null>(null);
  const [modalPdfLoading, setModalPdfLoading] = useState(false);

  const dashboardOutletRef = useRef<HTMLDivElement>(null);
  useGsapPageTransition(dashboardOutletRef, `${route}:${activeSection}`);

  const authLoading = firebaseLoading || backendLoading;

  const effectiveUser: ActiveUserIdentity | null = useMemo(() => {
    if (firebaseUser) {
      return {
        uid: firebaseUser.uid,
        email: firebaseUser.email,
        displayName: backendUser?.displayName || firebaseUser.displayName,
        photoURL: backendUser?.photoURL || firebaseUser.photoURL,
        phone: backendUser?.phone ?? null,
        companyName: backendUser?.companyName ?? null,
        jobTitle: backendUser?.jobTitle ?? null,
        country: backendUser?.country ?? null,
        timezone: backendUser?.timezone ?? null,
        emailVerified: firebaseUser.emailVerified,
        role: backendUser?.role || 'user',
        provider: 'google',
      };
    }
    if (backendUser) {
      return {
        uid: backendUser.uid,
        email: backendUser.email,
        displayName: backendUser.displayName,
        photoURL: backendUser.photoURL ?? null,
        phone: backendUser.phone ?? null,
        companyName: backendUser.companyName ?? null,
        jobTitle: backendUser.jobTitle ?? null,
        country: backendUser.country ?? null,
        timezone: backendUser.timezone ?? null,
        emailVerified: backendUser.emailVerified,
        role: backendUser.role,
        provider: backendUser.provider,
      };
    }
    return null;
  }, [firebaseUser, backendUser]);

  const navigateTo = useCallback((nextRoute: PublicRoute, replace = false) => {
    const [rawPath, rawHash] = nextRoute.split('#');
    const normalized = normalizeRoute(rawPath || '/');
    const targetHref = rawHash ? `${normalized}#${rawHash}` : normalized;
    const currentHref = `${window.location.pathname}${window.location.hash}`;
    if (currentHref !== targetHref) {
      if (replace) {
        window.history.replaceState({}, '', targetHref);
      } else {
        window.history.pushState({}, '', targetHref);
      }
      if (rawHash) {
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      }
    }
    setRoute(normalized);
    if (normalized === '/dashboard/profile') {
      setActiveSection('profile');
    } else if (normalized === '/dashboard/billing') {
      setActiveSection('subscription');
    }
    if (!rawHash) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      const next = normalizeRoute(window.location.pathname);
      setRoute(next);
      if (next === '/dashboard/profile') {
        setActiveSection('profile');
      } else if (next === '/dashboard/billing') {
        setActiveSection('subscription');
      } else if (next === '/dashboard') {
        setActiveSection((prev) =>
          prev === 'profile' || prev === 'subscription' ? 'overview' : prev
        );
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    void fetchPublicSystemStatus()
      .then((s) => setPublicStatus(s))
      .catch(() => {});
  }, [route]);

  // Hydrate HttpOnly cookie-based User & Admin sessions on mount
  useEffect(() => {
    let active = true;
    void fetchBackendSessionStatus()
      .then((snap) => {
        if (!active) return;
        setBackendUser(snap.user);
        setAdminSession(snap.adminSession);
        if (snap.sessionExpired) {
          setUserSessionNotice('Session expired. Please sign in again.');
          setAdminSessionNotice('Session expired. Please sign in again.');
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setBackendLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Listen to Firebase Auth state (Google SSO)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setFirebaseUser(currentUser);
      setFirebaseLoading(false);
      if (currentUser) {
        void syncUserProfile(currentUser).catch((err) => {
          console.error('Failed to sync profile:', err);
        });
        void currentUser
          .getIdToken()
          .then((idToken) => syncGoogleSessionWithBackend(idToken, false))
          .then((res) => {
            setBackendUser(res.user);
          })
          .catch(async (err) => {
            const msg = err instanceof Error ? err.message : '';
            if (
              msg.includes('suspended') ||
              msg.includes('disabled') ||
              msg.includes('Verification required')
            ) {
              setAuthError(msg);
              setBackendUser(null);
              await signOut(auth).catch(() => {});
            }
          });
      }
    });
    return () => unsub();
  }, []);

  const refreshEntitlement = useCallback(async () => {
    if (!effectiveUser) {
      setEntitlement(null);
      return;
    }
    try {
      const snap = await fetchMyEntitlement();
      setEntitlement(snap);
    } catch {
      // Preserve last known snapshot on transient network error
    }
  }, [effectiveUser]);

  useEffect(() => {
    if (!effectiveUser) {
      setEntitlement(null);
      setEntitlementLoading(false);
      return;
    }
    let active = true;
    setEntitlementLoading(true);
    void fetchMyEntitlement()
      .then((snap) => {
        if (active) setEntitlement(snap);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setEntitlementLoading(false);
      });
    return () => {
      active = false;
    };
  }, [effectiveUser]);

  // Auto-refresh entitlement when returning to tab/window so admin-assigned changes reflect immediately
  useEffect(() => {
    if (!effectiveUser) return;
    const handleFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void refreshEntitlement();
      }
    };
    window.addEventListener('focus', handleFocusOrVisible);
    document.addEventListener('visibilitychange', handleFocusOrVisible);
    return () => {
      window.removeEventListener('focus', handleFocusOrVisible);
      document.removeEventListener('visibilitychange', handleFocusOrVisible);
    };
  }, [effectiveUser, refreshEntitlement]);

  const selectDashboardSection = useCallback(
    (section: NavSectionId) => {
      setActiveSection(section);
      const targetRoute = routeForSection(section);
      if (route !== targetRoute) {
        navigateTo(targetRoute);
      }
      if (section === 'overview' || section === 'subscription' || section === 'profile') {
        void refreshEntitlement();
      }
    },
    [route, navigateTo, refreshEntitlement]
  );

  // Strict Route Guards & Authenticated Redirects
  useEffect(() => {
    if (authLoading) return;

    if (
      effectiveUser &&
      (route === '/login' || route === '/register' || route === '/forgot-password')
    ) {
      navigateTo('/dashboard', true);
      return;
    }

    if (isDashboardRoute(route) && !effectiveUser) {
      navigateTo('/login', true);
      return;
    }

    if (
      adminSession &&
      (route === '/admin/login' || route === '/admin/forgot-password' || route === '/admin')
    ) {
      navigateTo('/admin/dashboard', true);
      return;
    }

    if ((route === '/admin/dashboard' || route === '/admin') && !adminSession) {
      if (effectiveUser && !adminSession) {
        setAdminSessionNotice('You do not have permission to access the admin panel.');
      }
      navigateTo('/admin/login', true);
    }
  }, [authLoading, route, effectiveUser, adminSession, navigateTo]);

  // Load workspace scans/reports via Firestore (for Google Firebase users) or Cookie API (for Email/Password users)
  useEffect(() => {
    if (!effectiveUser) {
      setScans([]);
      setReports([]);
      setAuthorizedTargets([]);
      setApiUsage(null);
      setSubscription(null);
      setPublishedAnnouncements([]);
      return;
    }

    if (firebaseUser) {
      setScansLoading(true);
      setReportsLoading(true);
      setFirestoreError(null);

      const unsubScans = subscribeScans(
        firebaseUser.uid,
        (list) => {
          setScans(list);
          setScansLoading(false);
          setInspectedScan((curr) =>
            curr ? list.find((item) => item.id === curr.id) ?? curr : null
          );
        },
        (err) => {
          setFirestoreError(err.message);
          setScansLoading(false);
        }
      );

      const unsubReports = subscribeReports(
        firebaseUser.uid,
        (list) => {
          setReports(list);
          setReportsLoading(false);
        },
        (err) => {
          setFirestoreError(err.message);
          setReportsLoading(false);
        }
      );

      const unsubTargets = subscribeAuthorizedTargets(
        firebaseUser.uid,
        (list) => setAuthorizedTargets(list),
        (err) => setFirestoreError(err.message)
      );

      const unsubUsage = subscribeApiUsage(
        firebaseUser.uid,
        (usage) => setApiUsage(usage),
        (err) => setFirestoreError(err.message)
      );

      const unsubSub = subscribeMySubscription(
        firebaseUser.uid,
        (sub) => setSubscription(sub),
        () => {}
      );

      const unsubAnnouncements = subscribePublishedAnnouncements(
        (list) => setPublishedAnnouncements(list),
        () => {}
      );

      return () => {
        unsubScans();
        unsubReports();
        unsubTargets();
        unsubUsage();
        unsubSub();
        unsubAnnouncements();
      };
    }

    // Cookie-authenticated user workspace bridge
    let active = true;
    const refreshCookieWs = () => {
      setScansLoading(true);
      setReportsLoading(true);
      void fetchCookieWorkspace()
        .then((ws) => {
          if (!active) return;
          setScans(ws.scans);
          setReports(ws.reports);
          setInspectedScan((curr) =>
            curr ? ws.scans.find((item) => item.id === curr.id) ?? curr : null
          );
        })
        .catch(() => {})
        .finally(() => {
          if (active) {
            setScansLoading(false);
            setReportsLoading(false);
          }
        });
    };

    refreshCookieWs();
    void fetchPublishedAnnouncementsApi()
      .then((list) => {
        if (active) setPublishedAnnouncements(list);
      })
      .catch(() => {});
    const unsubWs = subscribeCookieWorkspaceRefresh(refreshCookieWs);
    return () => {
      active = false;
      unsubWs();
    };
  }, [effectiveUser, firebaseUser]);

  const targetedAnnouncements = useMemo(() => {
    if (!effectiveUser) return [];
    const activePlanId = entitlement?.plan.id || subscription?.planId || 'plan_free';
    return publishedAnnouncements.filter((a) => {
      if (a.targetType === 'all') return true;
      if (a.targetType === 'users') return a.targetUserIds.includes(effectiveUser.uid);
      if (a.targetType === 'plans') return a.targetPlanIds.includes(activePlanId);
      return false;
    });
  }, [publishedAnnouncements, effectiveUser, subscription, entitlement]);

  const handleGoogleSignIn = async (rememberMe = false) => {
    setAuthError(null);
    setUserSessionNotice(null);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      const idToken = await cred.user.getIdToken();
      const res = await syncGoogleSessionWithBackend(idToken, rememberMe);
      setBackendUser(res.user);
      if (route === '/login' || route === '/register' || route === '/forgot-password') {
        navigateTo('/dashboard');
      }
    } catch (err) {
      await signOut(auth).catch(() => {});
      setBackendUser(null);
      setAuthError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    }
  };

  const handleEmailAuthenticated = (sessionUser: AuthSessionUser) => {
    setAuthError(null);
    setUserSessionNotice(null);
    setBackendUser(sessionUser);
    navigateTo('/dashboard');
  };

  const handleSignOut = async () => {
    setInspectedScan(null);
    setEntitlement(null);
    setAdminSessionToken(null);
    setAdminSession(null);
    setBackendUser(null);
    setAdminSessionNotice(null);
    await Promise.all([
      logoutUserSession(),
      logoutAdminSession(),
      signOut(auth).catch(() => {}),
    ]);
  };

  const handleAnalyzeInspected = async () => {
    if (!inspectedScan || !inspectedScan.results?.normalized) return;
    setModalAiLoading(true);
    setModalAiError(null);
    try {
      const analysis = await requestDeepSecurityAnalysis({
        tool: inspectedScan.tool,
        target: inspectedScan.target,
        normalized: inspectedScan.results.normalized,
        summary: inspectedScan.summary,
      });
      await attachAiAnalysisToScan(inspectedScan.id, analysis);
      setInspectedScan({ ...inspectedScan, aiAnalysis: analysis });
    } catch (err) {
      setModalAiError(err instanceof Error ? err.message : 'Failed to run security analysis.');
    } finally {
      setModalAiLoading(false);
    }
  };

  const handleModalDownloadPdf = async () => {
    if (!effectiveUser || !inspectedScan || !inspectedScan.results?.normalized) return;
    setModalPdfLoading(true);
    setModalAiError(null);
    try {
      const ts = timestampToMillis(inspectedScan.createdAt);
      const isoTs = ts ? new Date(ts).toISOString() : new Date().toISOString();
      const analysis = analyzeScanResult(inspectedScan.tool, inspectedScan.results.normalized);
      const { job, downloadedBytes } = await generateAndDownloadReport({
        scanId: inspectedScan.id,
        tool: inspectedScan.tool,
        target: inspectedScan.target,
        summary: inspectedScan.summary,
        durationMs: inspectedScan.durationMs,
        scanTimestamp: isoTs,
        normalized: inspectedScan.results.normalized,
        aiAnalysis: inspectedScan.aiAnalysis,
        format: 'pdf',
      });
      await saveReportRecord(effectiveUser.uid, {
        scanId: inspectedScan.id,
        tool: inspectedScan.tool,
        target: inspectedScan.target,
        format: 'pdf',
        status: 'completed',
        storageLocation: job.fileName,
        overallAssessment: analysis.overallAssessment,
        findingsCount: analysis.findings.length,
        fileSizeBytes: downloadedBytes,
        reportData: {
          toolTitle: TOOL_SPECS[inspectedScan.tool]?.title ?? inspectedScan.tool,
          summary: inspectedScan.summary,
          durationMs: inspectedScan.durationMs,
          scanTimestamp: isoTs,
          normalized: inspectedScan.results.normalized,
          analysis,
          ...(inspectedScan.aiAnalysis ? { aiAnalysis: inspectedScan.aiAnalysis } : {}),
        },
      });
      void refreshEntitlement();
    } catch (err) {
      setModalAiError(err instanceof Error ? err.message : 'Failed to generate PDF report.');
    } finally {
      setModalPdfLoading(false);
    }
  };

  // Dedicated Admin Password Recovery Route (/admin/forgot-password)
  if (route === '/admin/forgot-password') {
    return <PasswordRecoveryPage portal="admin" onNavigate={(r) => navigateTo(r)} />;
  }

  // Dedicated Super Admin & Admin Portal (/admin, /admin/login, /admin/dashboard)
  if (route === '/admin' || route === '/admin/login' || route === '/admin/dashboard') {
    if (authLoading) {
      return (
        <div className="min-h-screen bg-[#F7F7F7] text-[#111111] flex items-center justify-center p-6">
          <div className="flex items-center gap-3 text-sm text-[#666666]">
            <Loader2 className="w-5 h-5 animate-spin text-black" />
            <span>Verifying administrator session...</span>
          </div>
        </div>
      );
    }

    if (!adminSession) {
      return (
        <AdminAuthGate
          sessionNotice={adminSessionNotice}
          onAuthenticated={(session) => {
            setAdminSessionNotice(null);
            setAdminSession(session);
            navigateTo('/admin/dashboard');
          }}
          onNavigate={(r) => navigateTo(r)}
        />
      );
    }

    return (
      <AdminShell
        session={adminSession}
        onLockAdminSession={async () => {
          await logoutAdminSession();
          setAdminSessionToken(null);
          setAdminSession(null);
          navigateTo('/admin/login');
        }}
        onSignOut={async () => {
          await handleSignOut();
          navigateTo('/admin/login');
        }}
        onGoPublic={() => {
          void fetchPublicSystemStatus()
            .then((s) => setPublicStatus(s))
            .catch(() => {});
          navigateTo('/');
        }}
        onPublicSettingsChanged={(next) => {
          setPublicStatus({
            maintenanceMode: Boolean(next.maintenanceMode),
            ...(next.maintenanceHeading ? { maintenanceHeading: next.maintenanceHeading } : {}),
            maintenanceMessage: next.maintenanceMessage,
            ...(next.maintenanceReason ? { maintenanceReason: next.maintenanceReason } : {}),
            ...(next.maintenanceStartAt ? { maintenanceStartAt: next.maintenanceStartAt } : {}),
            ...(next.maintenanceEndAt ? { maintenanceEndAt: next.maintenanceEndAt } : {}),
            ...(next.maintenanceLatestUpdate
              ? { maintenanceLatestUpdate: next.maintenanceLatestUpdate }
              : {}),
            maintenanceProgressPercent: next.maintenanceProgressPercent ?? null,
            maintenanceRetryLater: next.maintenanceRetryLater !== false,
            ...(next.maintenanceSupportUrl
              ? { maintenanceSupportUrl: next.maintenanceSupportUrl }
              : {}),
            maintenanceServiceStatuses: next.maintenanceServiceStatuses ?? {},
            ...(next.maintenanceUpdatedAt
              ? { maintenanceUpdatedAt: next.maintenanceUpdatedAt }
              : {}),
            registrationEnabled: Boolean(next.registrationEnabled),
            platformName: next.platformName,
            brandTagline: next.brandTagline,
          });
        }}
      />
    );
  }

  // Dedicated Customer Password Recovery Route (/forgot-password)
  if (route === '/forgot-password' && !publicStatus.maintenanceMode) {
    return (
      <div className="min-h-screen bg-white text-[#111111] flex flex-col">
        <PublicNavbar
          currentRoute={route}
          user={effectiveUser}
          onNavigate={(r) => navigateTo(r)}
        />
        <main className="flex-1">
          <PasswordRecoveryPage portal="user" onNavigate={(r) => navigateTo(r)} />
        </main>
        <PublicFooter onNavigate={(r) => navigateTo(r)} />
      </div>
    );
  }

  // Maintenance Mode Gate for public site and customer dashboard (bypassed for active admin session)
  if (publicStatus.maintenanceMode && !adminSession && !backendLoading) {
    const isMaintenanceSafePage =
      route === '/contact' ||
      route === '/support' ||
      route === '/help' ||
      route === '/faq' ||
      route === '/privacy' ||
      route === '/terms' ||
      route === '/cookies' ||
      route === '/acceptable-use' ||
      route === '/data-processing';

    if (isMaintenanceSafePage) {
      return (
        <div className="min-h-screen bg-white text-[#111111] flex flex-col">
          <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-[#E5E5E5]">
            <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
              <button
                type="button"
                onClick={() => navigateTo('/')}
                className="flex items-center gap-2.5 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black rounded-lg"
              >
                <div className="w-8 h-8 rounded-lg bg-black border border-black overflow-hidden flex items-center justify-center shrink-0">
                  <img
                    src="/assets/aistudio/logo-128_8b9eedd3.png"
                    alt={publicStatus.platformName || 'MeshPilot'}
                    className="w-full h-full object-cover grayscale contrast-125"
                  />
                </div>
                <span className="text-base font-bold tracking-tight text-black">
                  {publicStatus.platformName || 'MeshPilot'}
                </span>
              </button>

              <div className="flex items-center gap-4">
                <span className="hidden sm:inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.12em] text-[#666666]">
                  <span className="w-2 h-2 rounded-full bg-black inline-block" aria-hidden="true" />
                  <span>MAINTENANCE MODE</span>
                </span>
                <MpButton
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => navigateTo('/')}
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Maintenance Status</span>
                </MpButton>
              </div>
            </div>
          </header>

          <main className="flex-1">
            {route === '/contact' && <ContactPage onNavigate={(r) => navigateTo(r)} />}
            {(route === '/support' || route === '/help' || route === '/faq') && (
              <HelpCenterPage route={route} onNavigate={(r) => navigateTo(r)} />
            )}
            {(route === '/privacy' ||
              route === '/terms' ||
              route === '/cookies' ||
              route === '/acceptable-use' ||
              route === '/data-processing') && (
              <LegalAndResourcePages route={route} onNavigate={(r) => navigateTo(r)} />
            )}
          </main>

          <footer className="bg-white border-t border-[#E5E5E5]">
            <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#666666]">
              <div>
                © {new Date().getFullYear()} {publicStatus.platformName || 'MeshPilot'}. Complete Visibility. Smarter Website Security.
              </div>
              <div className="flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() => navigateTo('/')}
                  className="hover:text-black transition-colors cursor-pointer"
                >
                  Status Page
                </button>
                <button
                  type="button"
                  onClick={() => navigateTo('/privacy')}
                  className="hover:text-black transition-colors cursor-pointer"
                >
                  Privacy Policy
                </button>
                <button
                  type="button"
                  onClick={() => navigateTo('/terms')}
                  className="hover:text-black transition-colors cursor-pointer"
                >
                  Terms of Service
                </button>
              </div>
            </div>
          </footer>
        </div>
      );
    }

    return (
      <MaintenancePage
        status={publicStatus}
        onStatusUpdated={setPublicStatus}
        onMaintenanceEnded={(nextStatus) => {
          setPublicStatus(nextStatus);
          if (isDashboardRoute(route) && !effectiveUser) {
            navigateTo('/login');
          } else if (route !== '/' && route !== '/login' && !isDashboardRoute(route)) {
            navigateTo('/');
          }
        }}
        onNavigate={(r) => navigateTo(r)}
      />
    );
  }

  if (!isDashboardRoute(route)) {
    return (
      <div className="min-h-screen bg-white text-[#111111] flex flex-col">
        <PublicNavbar
          currentRoute={route}
          user={effectiveUser}
          onNavigate={(r) => navigateTo(r)}
        />

        <main className="flex-1">
          {route === '/' && <HomePage user={effectiveUser} onNavigate={(r) => navigateTo(r)} />}
          {route === '/features' && (
            <FeaturesPage user={effectiveUser} onNavigate={(r) => navigateTo(r)} />
          )}
          {route === '/solutions' && (
            <SolutionsPage user={effectiveUser} onNavigate={(r) => navigateTo(r)} />
          )}
          {route === '/pricing' && (
            <PricingPage user={effectiveUser} onNavigate={(r) => navigateTo(r)} />
          )}
          {(route === '/docs' || route === '/documentation' || route === '/api-docs') && (
            <DocumentationPage
              user={effectiveUser}
              onNavigate={(r) => navigateTo(r)}
              initialTopic={route === '/api-docs' ? 'api' : undefined}
            />
          )}
          {route === '/about' && (
            <AboutPage user={effectiveUser} onNavigate={(r) => navigateTo(r)} />
          )}
          {route === '/careers' && <CareersPage onNavigate={(r) => navigateTo(r)} />}
          {route === '/partners' && <PartnersPage onNavigate={(r) => navigateTo(r)} />}
          {(route === '/security' || route === '/security/report') && (
            <SecurityCenterPage
              mode={route === '/security/report' ? 'report' : 'overview'}
              onNavigate={(r) => navigateTo(r)}
            />
          )}
          {route === '/contact' && <ContactPage onNavigate={(r) => navigateTo(r)} />}
          {route === '/blog' && <BlogPages onNavigate={(r) => navigateTo(r)} />}
          {route.startsWith('/blog/category/') && (
            <BlogPages
              initialCategory={decodeURIComponent(route.slice('/blog/category/'.length))}
              onNavigate={(r) => navigateTo(r)}
            />
          )}
          {route.startsWith('/blog/') && !route.startsWith('/blog/category/') && (
            <BlogPages
              slug={decodeURIComponent(route.slice('/blog/'.length))}
              onNavigate={(r) => navigateTo(r)}
            />
          )}
          {route === '/resources' && <ResourcesHubPage onNavigate={(r) => navigateTo(r)} />}
          {route === '/guides' && <GuidesPages onNavigate={(r) => navigateTo(r)} />}
          {route.startsWith('/guides/') && (
            <GuidesPages
              slug={decodeURIComponent(route.slice('/guides/'.length))}
              onNavigate={(r) => navigateTo(r)}
            />
          )}
          {route === '/changelog' && <ChangelogPage onNavigate={(r) => navigateTo(r)} />}
          {route === '/status' && <SystemStatusPage onNavigate={(r) => navigateTo(r)} />}
          {(route === '/support' || route === '/help' || route === '/faq') && (
            <HelpCenterPage route={route} onNavigate={(r) => navigateTo(r)} />
          )}
          {(route === '/login' || route === '/register') && (
            <AuthPage
              mode={route === '/login' ? 'login' : 'register'}
              user={effectiveUser}
              authLoading={authLoading}
              authError={authError}
              sessionNotice={userSessionNotice}
              registrationEnabled={publicStatus.registrationEnabled}
              onGoogleSignIn={(rememberMe) => handleGoogleSignIn(rememberMe)}
              onEmailAuthenticated={handleEmailAuthenticated}
              onNavigate={(r) => navigateTo(r)}
            />
          )}
          {(route === '/privacy' ||
            route === '/terms' ||
            route === '/cookies' ||
            route === '/acceptable-use' ||
            route === '/data-processing') && (
            <LegalAndResourcePages route={route} onNavigate={(r) => navigateTo(r)} />
          )}
        </main>

        <PublicFooter onNavigate={(r) => navigateTo(r)} />
      </div>
    );
  }

  // /dashboard Route (requires authenticated effectiveUser)
  if (authLoading || !effectiveUser) {
    return (
      <div className="min-h-screen bg-[#F7F7F7] text-[#111111] flex items-center justify-center p-6">
        <div className="flex items-center gap-3 text-sm text-[#666666]">
          <Loader2 className="w-5 h-5 animate-spin text-black" />
          <span>Loading your MeshPilot workspace...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F7F7F7] text-[#111111] flex">
      <Sidebar
        activeSection={activeSection}
        onSelect={selectDashboardSection}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
        onGoPublic={() => navigateTo('/')}
        entitlement={entitlement}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <TopBar
          activeSection={activeSection}
          user={effectiveUser}
          authLoading={authLoading}
          entitlement={entitlement}
          onOpenSubscription={() => selectDashboardSection('subscription')}
          onOpenProfile={() => selectDashboardSection('profile')}
          onSignIn={() => navigateTo('/login')}
          onSignOut={() => void handleSignOut().then(() => navigateTo('/login'))}
          onOpenMobileNav={() => setMobileNavOpen(true)}
        />

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto">
          <div ref={dashboardOutletRef} className="space-y-6">
            {firestoreError && (
              <div className="p-4 rounded-xl bg-white border border-black text-xs text-[#111111] font-medium">
                Database sync error: {firestoreError}
              </div>
            )}

            {activeSection === 'overview' && (
              <OverviewDashboard
                scans={scans}
                loading={scansLoading}
                announcements={targetedAnnouncements}
                subscription={subscription}
                entitlement={entitlement}
                onNavigate={selectDashboardSection}
                onInspectScan={(scan) => {
                  setModalAiError(null);
                  setInspectedScan(scan);
                }}
              />
            )}

            {isScanTool(activeSection) && (
              <ScannerWorkspace
                toolId={activeSection}
                userId={effectiveUser.uid}
                authorizedTargets={authorizedTargets}
                recentToolScans={scans.filter((s) => s.tool === activeSection)}
                toolReports={reports.filter((r) => r.tool === activeSection)}
                entitlement={entitlement}
                onRefreshEntitlement={refreshEntitlement}
                onNavigateSubscription={() => selectDashboardSection('subscription')}
                onInspectScan={(scan) => {
                  setModalAiError(null);
                  setInspectedScan(scan);
                }}
              />
            )}

            {activeSection === 'reports' && (
              <ReportsView
                reports={reports}
                loading={reportsLoading}
                entitlement={entitlement}
                onRefreshEntitlement={refreshEntitlement}
                onNavigateSubscription={() => selectDashboardSection('subscription')}
              />
            )}

            {activeSection === 'history' && (
              <ScanHistoryView
                userId={effectiveUser.uid}
                scans={scans}
                loading={scansLoading}
                entitlement={entitlement}
                onRefreshEntitlement={refreshEntitlement}
                onNavigateSubscription={() => selectDashboardSection('subscription')}
                onInspectScan={(scan) => {
                  setModalAiError(null);
                  setInspectedScan(scan);
                }}
              />
            )}

            {activeSection === 'subscription' && (
              <SubscriptionDashboardView
                entitlement={entitlement}
                loading={entitlementLoading}
                userEmail={effectiveUser.email}
                userName={effectiveUser.displayName}
                onRefreshEntitlement={refreshEntitlement}
              />
            )}

            {activeSection === 'profile' && (
              <ProfileView
                user={effectiveUser}
                isFirebaseUser={Boolean(firebaseUser)}
                entitlement={entitlement}
                onProfileUpdated={(updatedSessionUser) => {
                  setBackendUser(updatedSessionUser);
                }}
                onOpenBilling={() => selectDashboardSection('subscription')}
                onSignOutCurrent={async () => {
                  await handleSignOut();
                  navigateTo('/login');
                }}
                onSignedOutAll={async () => {
                  await handleSignOut();
                  setUserSessionNotice('Signed out from all active sessions.');
                  navigateTo('/login');
                }}
              />
            )}

            {activeSection === 'settings' && (
              <SettingsView
                userId={effectiveUser.uid}
                userEmail={effectiveUser.email}
                userName={effectiveUser.displayName}
                apiUsage={apiUsage}
                authorizedTargets={authorizedTargets}
                subscription={subscription}
                entitlement={entitlement}
                onRefreshEntitlement={refreshEntitlement}
                onOpenAdminPortal={() => navigateTo('/admin/login')}
                onViewPlans={() => selectDashboardSection('subscription')}
              />
            )}
          </div>
        </main>
      </div>

      {/* Scan Detail Inspection Modal */}
      <MpModal
        open={Boolean(inspectedScan)}
        onClose={() => setInspectedScan(null)}
        maxWidthClass="max-w-4xl"
        subtitle={
          inspectedScan ? (
            <span className="flex items-center gap-2 font-mono">
              <span>{TOOL_SPECS[inspectedScan.tool]?.title ?? inspectedScan.tool}</span>
              <span aria-hidden="true">·</span>
              <span>{inspectedScan.id}</span>
            </span>
          ) : undefined
        }
        title={inspectedScan ? <span className="font-mono">{inspectedScan.target}</span> : undefined}
      >
        {inspectedScan && (
          <div className="p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                {inspectedScan.status === 'success' ? (
                  <span className="inline-flex items-center gap-1.5 text-black font-semibold">
                    <CheckCircle2 className="w-4 h-4" />
                    Success
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-[#111111] font-semibold">
                    <XCircle className="w-4 h-4" />
                    Failed
                  </span>
                )}
                <span className="text-[#CCCCCC]" aria-hidden="true">
                  ·
                </span>
                <span className="font-mono text-[#111111] tabular-nums">
                  {inspectedScan.durationMs} ms
                </span>
                <span className="text-[#CCCCCC]" aria-hidden="true">
                  ·
                </span>
                <span className="text-[#666666] tabular-nums">
                  {timestampToMillis(inspectedScan.createdAt)
                    ? new Date(timestampToMillis(inspectedScan.createdAt)).toLocaleString()
                    : 'Just now'}
                </span>
              </div>

              {inspectedScan.status === 'success' && inspectedScan.results?.normalized && (
                <div className="flex flex-wrap items-center gap-2">
                  {(!entitlement ||
                    (entitlement.features.reportsCenterEnabled &&
                      entitlement.features.allowedReportFormats.includes('pdf'))) && (
                    <MpButton
                      type="button"
                      variant="outline"
                      size="xs"
                      loading={modalPdfLoading}
                      onClick={() => void handleModalDownloadPdf()}
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Download PDF</span>
                    </MpButton>
                  )}

                  {!inspectedScan.aiAnalysis &&
                    (!entitlement || entitlement.features.advancedAnalysisEnabled) && (
                      <MpButton
                        type="button"
                        variant="primary"
                        size="xs"
                        loading={modalAiLoading}
                        onClick={() => void handleAnalyzeInspected()}
                      >
                        <Bot className="w-3.5 h-3.5" />
                        <span>Run Security Analysis</span>
                      </MpButton>
                    )}
                </div>
              )}
            </div>

            <div className="text-sm text-[#111111]">{inspectedScan.summary}</div>

            {modalAiError && (
              <div className="p-3 rounded-lg bg-[#F7F7F7] border border-black text-xs text-[#111111] font-medium">
                {modalAiError}
              </div>
            )}

            {inspectedScan.aiAnalysis && (
              <div className="p-4 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] space-y-2">
                <div className="text-xs font-semibold text-black">
                  Security Posture Analysis
                </div>
                <div className="text-xs text-[#444444] whitespace-pre-wrap leading-relaxed">
                  {inspectedScan.aiAnalysis}
                </div>
              </div>
            )}

            {inspectedScan.results?.normalized ? (
              <ScanResultRenderer
                normalized={inspectedScan.results.normalized}
                raw={inspectedScan.results.raw}
              />
            ) : inspectedScan.errorMessage ? (
              <div className="p-4 rounded-xl bg-[#F7F7F7] border border-black text-xs text-[#111111]">
                {inspectedScan.errorMessage}
              </div>
            ) : null}
          </div>
        )}
      </MpModal>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MeshPilotApp />
    </ErrorBoundary>
  );
}
