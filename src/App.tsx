import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  Bot,
  CheckCircle2,
  FileText,
  Loader2,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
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
import { generateAndDownloadReport, requestDeepSecurityAnalysis } from './lib/apiClient.ts';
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
import { analyzeScanResult } from './shared/analysisEngine.ts';
import { AdminAuthGate } from './components/admin/AdminAuthGate.tsx';
import { AdminShell } from './components/admin/AdminShell.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { OverviewDashboard } from './components/OverviewDashboard.tsx';
import { ReportsView } from './components/ReportsView.tsx';
import { ScanHistoryView } from './components/ScanHistoryView.tsx';
import { ScannerWorkspace } from './components/ScannerWorkspace.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { TopBar } from './components/TopBar.tsx';
import { TOOL_SPECS, type NavSectionId } from './components/navigationConfig.ts';
import { ScanResultRenderer } from './components/results/ScanResultRenderer.tsx';
import { AboutPage } from './components/public/AboutPage.tsx';
import { AuthPage } from './components/public/AuthPage.tsx';
import { ContactPage } from './components/public/ContactPage.tsx';
import { DocumentationPage } from './components/public/DocumentationPage.tsx';
import { FeaturesPage } from './components/public/FeaturesPage.tsx';
import { HomePage } from './components/public/HomePage.tsx';
import { LegalAndResourcePages } from './components/public/LegalAndResourcePages.tsx';
import { PasswordRecoveryPage } from './components/public/PasswordRecoveryPage.tsx';
import { PricingPage } from './components/public/PricingPage.tsx';
import { PublicFooter } from './components/public/PublicFooter.tsx';
import { PublicNavbar } from './components/public/PublicNavbar.tsx';
import type { PublicRoute } from './components/public/publicTypes.ts';
import { SolutionsPage } from './components/public/SolutionsPage.tsx';
import type {
  ActiveUserIdentity,
  AdminSessionInfo,
  AnnouncementRecord,
  ApiUsageSummary,
  AuthorizedTarget,
  AuthSessionUser,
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
  '/about',
  '/contact',
  '/login',
  '/register',
  '/forgot-password',
  '/dashboard',
  '/privacy',
  '/terms',
  '/cookies',
  '/support',
  '/help',
  '/faq',
  '/admin',
  '/admin/login',
  '/admin/forgot-password',
  '/admin/dashboard',
]);

function normalizeRoute(pathname: string): PublicRoute {
  const trimmed = pathname.replace(/\/+$/, '') || '/';
  if (VALID_ROUTES.has(trimmed as PublicRoute)) {
    return trimmed as PublicRoute;
  }
  return '/';
}

function isScanTool(section: NavSectionId): section is ScanToolId {
  return (
    section !== 'overview' &&
    section !== 'reports' &&
    section !== 'history' &&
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

  const [activeSection, setActiveSection] = useState<NavSectionId>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [scans, setScans] = useState<ScanRecord[]>([]);
  const [scansLoading, setScansLoading] = useState(false);
  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [authorizedTargets, setAuthorizedTargets] = useState<AuthorizedTarget[]>([]);
  const [apiUsage, setApiUsage] = useState<ApiUsageSummary | null>(null);
  const [subscription, setSubscription] = useState<UserSubscriptionRecord | null>(null);
  const [publishedAnnouncements, setPublishedAnnouncements] = useState<AnnouncementRecord[]>([]);
  const [firestoreError, setFirestoreError] = useState<string | null>(null);

  const [publicStatus, setPublicStatus] = useState<PublicSystemStatus>({
    maintenanceMode: false,
    maintenanceMessage: '',
    registrationEnabled: true,
    platformName: 'MeshPilot',
    brandTagline: 'Monitor. Secure. Optimize.',
  });
  const [adminSession, setAdminSession] = useState<AdminSessionInfo | null>(null);

  const [inspectedScan, setInspectedScan] = useState<ScanRecord | null>(null);
  const [modalAiLoading, setModalAiLoading] = useState(false);
  const [modalAiError, setModalAiError] = useState<string | null>(null);
  const [modalPdfLoading, setModalPdfLoading] = useState(false);

  const authLoading = firebaseLoading || backendLoading;

  const effectiveUser: ActiveUserIdentity | null = useMemo(() => {
    if (firebaseUser) {
      return {
        uid: firebaseUser.uid,
        email: firebaseUser.email,
        displayName: firebaseUser.displayName,
        photoURL: firebaseUser.photoURL,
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
        photoURL: null,
        emailVerified: backendUser.emailVerified,
        role: backendUser.role,
        provider: backendUser.provider,
      };
    }
    return null;
  }, [firebaseUser, backendUser]);

  const navigateTo = useCallback((nextRoute: PublicRoute, replace = false) => {
    const normalized = normalizeRoute(nextRoute);
    if (window.location.pathname !== normalized) {
      if (replace) {
        window.history.replaceState({}, '', normalized);
      } else {
        window.history.pushState({}, '', normalized);
      }
    }
    setRoute(normalized);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      setRoute(normalizeRoute(window.location.pathname));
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
          setAdminSessionNotice('Session expired.');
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

  // Strict Route Guards & Authenticated Redirects
  useEffect(() => {
    if (authLoading) return;

    // Customer already authenticated -> redirect away from customer auth pages
    if (
      effectiveUser &&
      (route === '/login' || route === '/register' || route === '/forgot-password')
    ) {
      navigateTo('/dashboard', true);
      return;
    }

    // Unauthenticated visitor trying to open /dashboard -> redirect to /login
    if (route === '/dashboard' && !effectiveUser) {
      navigateTo('/login', true);
      return;
    }

    // Admin already authenticated -> redirect away from /admin/login & /admin/forgot-password
    if (
      adminSession &&
      (route === '/admin/login' || route === '/admin/forgot-password' || route === '/admin')
    ) {
      navigateTo('/admin/dashboard', true);
      return;
    }

    // Prevent direct access to /admin/dashboard or /admin without verified admin session
    if ((route === '/admin/dashboard' || route === '/admin') && !adminSession) {
      if (effectiveUser && !adminSession) {
        setAdminSessionNotice('Unauthorized administrator access.');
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
    const unsubWs = subscribeCookieWorkspaceRefresh(refreshCookieWs);
    return () => {
      active = false;
      unsubWs();
    };
  }, [effectiveUser, firebaseUser]);

  const targetedAnnouncements = useMemo(() => {
    if (!effectiveUser) return [];
    const activePlanId = subscription?.planId || 'plan_free';
    return publishedAnnouncements.filter((a) => {
      if (a.targetType === 'all') return true;
      if (a.targetType === 'users') return a.targetUserIds.includes(effectiveUser.uid);
      if (a.targetType === 'plans') return a.targetPlanIds.includes(activePlanId);
      return false;
    });
  }, [publishedAnnouncements, effectiveUser, subscription]);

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
        <div className="min-h-screen bg-[#060A14] text-slate-100 flex items-center justify-center p-6">
          <div className="flex items-center gap-3 text-sm text-slate-400">
            <Loader2 className="w-5 h-5 animate-spin text-blue-400" />
            <span>Verifying administrator session...</span>
          </div>
        </div>
      );
    }

    if (!adminSession) {
      return (
        <AdminAuthGate
          firebaseUser={firebaseUser}
          authLoading={authLoading}
          sessionNotice={adminSessionNotice}
          onGoogleSignIn={async () => {
            await handleGoogleSignIn(false);
          }}
          onSignOut={handleSignOut}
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
        onGoPublic={() => navigateTo('/')}
      />
    );
  }

  // Dedicated Customer Password Recovery Route (/forgot-password)
  if (route === '/forgot-password') {
    return (
      <div className="min-h-screen bg-[#090E1A] text-slate-100 flex flex-col">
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
  if (publicStatus.maintenanceMode && !adminSession) {
    return (
      <div className="min-h-screen bg-[#090E1A] text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-[#111827] border border-amber-500/40 rounded-2xl p-8 text-center space-y-5">
          <div className="w-12 h-12 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center mx-auto">
            <Wrench className="w-6 h-6 text-amber-400" />
          </div>
          <div className="space-y-2">
            <div className="text-xs font-mono uppercase tracking-wider text-amber-400">
              {publicStatus.platformName} · Scheduled Maintenance
            </div>
            <h1 className="text-2xl font-bold text-slate-50">Platform Maintenance in Progress</h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              {publicStatus.maintenanceMessage ||
                'MeshPilot is undergoing scheduled maintenance. Diagnostic scanners will resume shortly.'}
            </p>
          </div>
          <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => navigateTo('/admin/login')}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
            >
              Administrator Login
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (route !== '/dashboard') {
    return (
      <div className="min-h-screen bg-[#090E1A] text-slate-100 flex flex-col">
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
          {(route === '/docs' || route === '/documentation') && (
            <DocumentationPage user={effectiveUser} onNavigate={(r) => navigateTo(r)} />
          )}
          {route === '/about' && (
            <AboutPage user={effectiveUser} onNavigate={(r) => navigateTo(r)} />
          )}
          {route === '/contact' && <ContactPage />}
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
            route === '/support' ||
            route === '/help' ||
            route === '/faq') && (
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
      <div className="min-h-screen bg-[#090E1A] text-slate-100 flex items-center justify-center p-6">
        <div className="flex items-center gap-3 text-sm text-slate-400">
          <Loader2 className="w-5 h-5 animate-spin text-emerald-400" />
          <span>Loading your MeshPilot workspace...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#090E1A] text-slate-100 flex">
      <Sidebar
        activeSection={activeSection}
        onSelect={setActiveSection}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
        onGoPublic={() => navigateTo('/')}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <TopBar
          activeSection={activeSection}
          user={effectiveUser}
          authLoading={authLoading}
          onSignIn={() => navigateTo('/login')}
          onSignOut={() => void handleSignOut().then(() => navigateTo('/login'))}
          onOpenMobileNav={() => setMobileNavOpen(true)}
        />

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto">
          <div className="space-y-6">
            {firestoreError && (
              <div className="p-4 rounded-xl bg-red-950/30 border border-red-900/60 text-xs text-red-300">
                Database sync error: {firestoreError}
              </div>
            )}

            {activeSection === 'overview' && (
              <OverviewDashboard
                scans={scans}
                loading={scansLoading}
                announcements={targetedAnnouncements}
                subscription={subscription}
                onNavigate={setActiveSection}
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
                onInspectScan={(scan) => {
                  setModalAiError(null);
                  setInspectedScan(scan);
                }}
              />
            )}

            {activeSection === 'reports' && (
              <ReportsView reports={reports} loading={reportsLoading} />
            )}

            {activeSection === 'history' && (
              <ScanHistoryView
                userId={effectiveUser.uid}
                scans={scans}
                loading={scansLoading}
                onInspectScan={(scan) => {
                  setModalAiError(null);
                  setInspectedScan(scan);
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
                onOpenAdminPortal={() => navigateTo('/admin/login')}
                onViewPlans={() => navigateTo('/pricing')}
              />
            )}
          </div>
        </main>
      </div>

      {/* Scan Detail Inspection Modal */}
      {inspectedScan && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setInspectedScan(null)}
        >
          <div
            className="bg-[#111827] border border-slate-800 rounded-xl max-w-4xl w-full max-h-[88vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <span>{TOOL_SPECS[inspectedScan.tool]?.title ?? inspectedScan.tool}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{inspectedScan.id}</span>
                </div>
                <div className="font-mono text-sm font-semibold text-slate-100 truncate mt-0.5">
                  {inspectedScan.target}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectedScan(null)}
                aria-label="Close scan details"
                className="p-2 text-slate-400 hover:text-slate-100 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4 text-xs">
                <div className="flex flex-wrap items-center gap-3">
                  {inspectedScan.status === 'success' ? (
                    <span className="inline-flex items-center gap-1.5 text-emerald-400 font-medium">
                      <CheckCircle2 className="w-4 h-4" />
                      Success
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-red-400 font-medium">
                      <XCircle className="w-4 h-4" />
                      Failed
                    </span>
                  )}
                  <span className="text-slate-600" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono text-slate-300 tabular-nums">
                    {inspectedScan.durationMs} ms
                  </span>
                  <span className="text-slate-600" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-slate-400 tabular-nums">
                    {timestampToMillis(inspectedScan.createdAt)
                      ? new Date(timestampToMillis(inspectedScan.createdAt)).toLocaleString()
                      : 'Just now'}
                  </span>
                </div>

                {inspectedScan.status === 'success' && inspectedScan.results?.normalized && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleModalDownloadPdf()}
                      disabled={modalPdfLoading}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors"
                    >
                      {modalPdfLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FileText className="w-3.5 h-3.5 text-emerald-400" />
                      )}
                      <span>Download PDF</span>
                    </button>

                    {!inspectedScan.aiAnalysis && (
                      <button
                        type="button"
                        onClick={() => void handleAnalyzeInspected()}
                        disabled={modalAiLoading}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/40 transition-colors"
                      >
                        {modalAiLoading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Bot className="w-3.5 h-3.5" />
                        )}
                        <span>Run Security Analysis</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="text-sm text-slate-200">{inspectedScan.summary}</div>

              {modalAiError && (
                <div className="p-3 rounded-lg bg-red-950/30 border border-red-900/50 text-xs text-red-300">
                  {modalAiError}
                </div>
              )}

              {inspectedScan.aiAnalysis && (
                <div className="p-4 rounded-xl bg-[#090E1A] border border-emerald-500/30 space-y-2">
                  <div className="text-xs font-semibold text-emerald-400">
                    Security Posture Analysis
                  </div>
                  <div className="text-xs text-slate-300 whitespace-pre-wrap leading-relaxed">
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
                <div className="p-4 rounded-xl bg-red-950/25 border border-red-900/50 text-xs text-red-300">
                  {inspectedScan.errorMessage}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}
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
