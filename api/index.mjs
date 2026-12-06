var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/server/lib/logger.ts
function formatLog(level, message, meta) {
  const payload = {
    timestamp: (/* @__PURE__ */ new Date()).toISOString(),
    level,
    service: "mesh-pilot",
    message,
    ...meta ? { meta } : {}
  };
  return JSON.stringify(payload);
}
var logger;
var init_logger = __esm({
  "src/server/lib/logger.ts"() {
    logger = {
      info(message, meta) {
        console.log(formatLog("info", message, meta));
      },
      warn(message, meta) {
        console.warn(formatLog("warn", message, meta));
      },
      error(message, meta) {
        console.error(formatLog("error", message, meta));
      }
    };
  }
});

// src/server/lib/firebaseAdmin.ts
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
function resolveFirebaseProjectId() {
  const envProjectId = process.env.FIREBASE_PROJECT_ID?.trim() || process.env.GOOGLE_CLOUD_PROJECT?.trim() || process.env.GCLOUD_PROJECT?.trim() || process.env.VITE_FIREBASE_PROJECT_ID?.trim();
  if (envProjectId) return envProjectId;
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(process.cwd(), "firebase-applet-config.json"),
    path.resolve(__dirname, "../../../firebase-applet-config.json"),
    path.resolve(__dirname, "../firebase-applet-config.json"),
    path.resolve(__dirname, "../../firebase-applet-config.json")
  ];
  for (const candidate of candidates) {
    try {
      if (!fs.existsSync(candidate)) continue;
      const raw = fs.readFileSync(candidate, "utf8");
      const parsed = JSON.parse(raw);
      if (typeof parsed.projectId === "string" && parsed.projectId.trim()) {
        return parsed.projectId.trim();
      }
    } catch {
    }
  }
  return DEFAULT_FIREBASE_PROJECT_ID;
}
async function getFirebaseAdminAuth() {
  if (cachedAuth) return cachedAuth;
  const [{ getApp: getApp2, getApps, initializeApp }, { getAuth }] = await Promise.all([
    import("firebase-admin/app"),
    import("firebase-admin/auth")
  ]);
  const projectId = resolveFirebaseProjectId();
  const app = getApps().length ? getApp2() : initializeApp({ projectId });
  cachedAuth = getAuth(app);
  return cachedAuth;
}
function createAuthError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}
async function fetchGoogleSecureTokenCerts() {
  if (cachedCerts && Date.now() < cachedCerts.expiresAtMs) {
    return cachedCerts.keys;
  }
  let response;
  try {
    response = await fetch(GOOGLE_SECURE_TOKEN_CERTS_URL);
  } catch (err) {
    throw createAuthError(
      "auth/network-request-failed",
      err instanceof Error ? `Failed to fetch Google signing certificates: ${err.message}` : "Failed to fetch Google signing certificates."
    );
  }
  if (!response.ok) {
    throw createAuthError(
      "auth/network-request-failed",
      `Google signing certificate endpoint returned HTTP ${response.status}.`
    );
  }
  const keys = await response.json();
  const cacheControl = response.headers.get("cache-control") || "";
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Math.min(86400, Number(maxAgeMatch[1]))) : 3600;
  cachedCerts = {
    keys,
    expiresAtMs: Date.now() + maxAgeSec * 1e3
  };
  return keys;
}
async function verifyIdTokenViaGoogleCerts(token, projectId) {
  const parts = token.split(".");
  if (parts.length !== 3) {
    throw createAuthError("auth/argument-error", "Decoding Firebase ID token failed.");
  }
  const [headerB64, payloadB64, sigB64] = parts;
  let header;
  let payload;
  try {
    header = JSON.parse(Buffer.from(headerB64, "base64url").toString("utf8"));
    payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
  } catch {
    throw createAuthError("auth/argument-error", "Decoding Firebase ID token payload failed.");
  }
  if (header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid) {
    throw createAuthError("auth/invalid-id-token", "Unsupported or unsigned Firebase ID token.");
  }
  const certs = await fetchGoogleSecureTokenCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw createAuthError("auth/invalid-id-token", "Firebase ID token signing key not recognized.");
  }
  const verifier = crypto.createVerify("RSA-SHA256");
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const sigBuf = Buffer.from(sigB64, "base64url");
  const signatureValid = verifier.verify(certPem, sigBuf);
  if (!signatureValid) {
    throw createAuthError("auth/invalid-id-token", "Firebase ID token signature verification failed.");
  }
  const nowSec = Math.floor(Date.now() / 1e3);
  const exp = typeof payload.exp === "number" ? payload.exp : 0;
  const iat = typeof payload.iat === "number" ? payload.iat : 0;
  const authTime = typeof payload.auth_time === "number" ? payload.auth_time : iat;
  const aud = typeof payload.aud === "string" ? payload.aud : "";
  const iss = typeof payload.iss === "string" ? payload.iss : "";
  const sub = typeof payload.sub === "string" ? payload.sub : "";
  if (!exp || exp <= nowSec) {
    throw createAuthError("auth/id-token-expired", "Firebase ID token has expired.");
  }
  if (iat > nowSec + 300 || authTime > nowSec + 300) {
    throw createAuthError("auth/invalid-id-token", "Firebase ID token issued-at timestamp is invalid.");
  }
  if (aud !== projectId || iss !== `https://securetoken.google.com/${projectId}`) {
    throw createAuthError("auth/invalid-id-token", "Firebase ID token audience or issuer mismatch.");
  }
  if (!sub || sub.length > 128) {
    throw createAuthError("auth/invalid-id-token", "Firebase ID token subject is missing.");
  }
  return {
    ...payload,
    uid: sub,
    sub,
    aud,
    iss,
    exp,
    iat,
    auth_time: authTime
  };
}
async function verifyFirebaseIdToken(token) {
  const cleanToken = typeof token === "string" ? token.trim() : "";
  if (!cleanToken || cleanToken.split(".").length !== 3) {
    throw createAuthError("auth/argument-error", "Invalid Firebase ID token format.");
  }
  const projectId = resolveFirebaseProjectId();
  try {
    const auth = await getFirebaseAdminAuth();
    return await auth.verifyIdToken(cleanToken);
  } catch (err) {
    const code = typeof err?.code === "string" ? err.code : "";
    if (code.startsWith("auth/")) {
      logger.warn("Firebase ID token verification rejected", {
        errorCode: code,
        errorType: err instanceof Error ? err.name : typeof err
      });
      throw err;
    }
    logger.warn("firebase-admin verifyIdToken failed with non-auth error; trying X.509 fallback", {
      errorCode: code || "unknown",
      errorType: err instanceof Error ? err.name : typeof err,
      errorMessage: err instanceof Error ? err.message : String(err)
    });
    return await verifyIdTokenViaGoogleCerts(cleanToken, projectId);
  }
}
var DEFAULT_FIREBASE_PROJECT_ID, GOOGLE_SECURE_TOKEN_CERTS_URL, cachedCerts, cachedAuth;
var init_firebaseAdmin = __esm({
  "src/server/lib/firebaseAdmin.ts"() {
    init_logger();
    DEFAULT_FIREBASE_PROJECT_ID = "buoyant-sol-mmvz5";
    GOOGLE_SECURE_TOKEN_CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
    cachedCerts = null;
    cachedAuth = null;
  }
});

// src/shared/subscriptionPlans.ts
function normalizeSubscriptionStatus(raw, planId) {
  const val = String(raw || "").trim().toLowerCase();
  if (val === "free") return "free";
  if (val === "active") return "active";
  if (val === "pending_payment" || val === "pending") return "pending_payment";
  if (val === "expired") return "expired";
  if (val === "cancelled" || val === "canceled") return "cancelled";
  if (val === "suspended") return "suspended";
  if (val === "payment_failed" || val === "failed") return "payment_failed";
  if (val === "trial") return planId && planId !== "plan_free" ? "active" : "free";
  return planId && planId !== "plan_free" ? "active" : "free";
}
function normalizeSubscriptionSource(raw, planId) {
  const val = String(raw || "").trim().toLowerCase();
  if (val === "admin_assigned" || val === "manual") return "admin_assigned";
  if (val === "payment" || val === "razorpay") return "payment";
  if (val === "free_default") return "free_default";
  return planId && planId !== "plan_free" ? "admin_assigned" : "free_default";
}
function resolvePlanDefaults(plan) {
  const base = DEFAULT_PRICING_PLANS.find((p) => p.id === plan.id) ?? DEFAULT_PRICING_PLANS[0];
  const isFree = plan.id === "plan_free" || (plan.monthlyPriceInr ?? base.monthlyPriceInr) === 0;
  const normalizedFormats = Array.isArray(plan.allowedReportFormats) ? plan.allowedReportFormats.filter(
    (f) => f === "pdf" || f === "csv" || f === "json"
  ) : base.allowedReportFormats ?? [];
  return {
    ...base,
    ...plan,
    planDurationDays: typeof plan.planDurationDays === "number" && plan.planDurationDays > 0 ? Math.round(plan.planDurationDays) : base.planDurationDays,
    perToolScanLimits: {
      ...base.perToolScanLimits,
      ...plan.perToolScanLimits ?? {}
    },
    reportGenerationLimit: typeof plan.reportGenerationLimit === "number" ? Math.max(0, Math.round(plan.reportGenerationLimit)) : base.reportGenerationLimit,
    allowedReportFormats: normalizedFormats,
    reportRetentionDays: typeof plan.reportRetentionDays === "number" ? Math.max(0, Math.round(plan.reportRetentionDays)) : base.reportRetentionDays,
    teamMembersLimit: typeof plan.teamMembersLimit === "number" ? Math.max(1, Math.round(plan.teamMembersLimit)) : base.teamMembersLimit,
    advancedAnalysisEnabled: typeof plan.advancedAnalysisEnabled === "boolean" ? plan.advancedAnalysisEnabled : base.advancedAnalysisEnabled,
    historicalComparisonEnabled: typeof plan.historicalComparisonEnabled === "boolean" ? plan.historicalComparisonEnabled : base.historicalComparisonEnabled,
    reportsCenterEnabled: typeof plan.reportsCenterEnabled === "boolean" ? plan.reportsCenterEnabled : base.reportsCenterEnabled,
    monitoringEnabled: typeof plan.monitoringEnabled === "boolean" ? plan.monitoringEnabled : base.monitoringEnabled,
    apiAccessEnabled: typeof plan.apiAccessEnabled === "boolean" ? plan.apiAccessEnabled : base.apiAccessEnabled,
    apiRequestLimit: typeof plan.apiRequestLimit === "number" ? Math.max(0, Math.round(plan.apiRequestLimit)) : base.apiRequestLimit,
    badgeLabel: plan.badgeLabel !== void 0 ? plan.badgeLabel : isFree ? null : base.badgeLabel ?? `${plan.name || base.name} Member`
  };
}
function getAllowedToolIdsForPlan(plan) {
  const included = Array.isArray(plan.toolsIncluded) ? plan.toolsIncluded : [];
  const allowed = /* @__PURE__ */ new Set();
  for (const item of included) {
    const id = NAME_TO_TOOL_ID[item] ?? NAME_TO_TOOL_ID[item.trim()];
    if (id) {
      allowed.add(id);
    }
  }
  return Array.from(allowed);
}
function resolvePlanTierFromIdOrName(planId, planName) {
  const lower = `${planId} ${planName}`.toLowerCase();
  if (lower.includes("agency")) return "agency";
  if (lower.includes("business")) return "business";
  if (lower.includes("pro")) return "pro";
  return "starter";
}
function getPremiumBadgeInfo(params) {
  const { subscription, plan, accountStatus = "active", nowMs = Date.now() } = params;
  if (accountStatus !== "active") return null;
  if (!subscription) return null;
  const status = normalizeSubscriptionStatus(subscription.status, subscription.planId);
  if (status !== "active") return null;
  const expiryRaw = subscription.expiryDate || subscription.renewalDate;
  if (expiryRaw) {
    const expMs = Date.parse(expiryRaw);
    if (!Number.isFinite(expMs) || expMs <= nowMs) {
      return null;
    }
  }
  const resolvedPlan = plan ? resolvePlanDefaults(plan) : resolvePlanDefaults({ id: subscription.planId || "plan_free" });
  const isPaidPlan = subscription.planId !== "plan_free" && (resolvedPlan.monthlyPriceInr > 0 || resolvedPlan.annualPriceInr > 0 || Boolean(resolvedPlan.badgeLabel));
  if (!isPaidPlan) return null;
  const label = resolvedPlan.badgeLabel || `${resolvedPlan.name} Member`;
  return {
    label,
    tier: resolvePlanTierFromIdOrName(resolvedPlan.id, resolvedPlan.name),
    planId: resolvedPlan.id,
    planName: resolvedPlan.name,
    verified: true
  };
}
var ALL_SCAN_TOOLS, TOOL_ID_TO_NAME, NAME_TO_TOOL_ID, DEFAULT_PRICING_PLANS;
var init_subscriptionPlans = __esm({
  "src/shared/subscriptionPlans.ts"() {
    ALL_SCAN_TOOLS = [
      "dns",
      "status",
      "redirect",
      "brokenlink",
      "openport",
      "tls",
      "ping",
      "loadtime"
    ];
    TOOL_ID_TO_NAME = {
      dns: "DNS Records",
      status: "Site Status",
      redirect: "Redirect Check",
      brokenlink: "Broken Link Check",
      openport: "Open Port Scanner",
      tls: "TLS Scan",
      ping: "Ping",
      loadtime: "Load Time"
    };
    NAME_TO_TOOL_ID = {
      "DNS Records": "dns",
      dns: "dns",
      "Site Status": "status",
      status: "status",
      "Redirect Check": "redirect",
      redirect: "redirect",
      "Broken Link Check": "brokenlink",
      brokenlink: "brokenlink",
      "Open Port Scanner": "openport",
      openport: "openport",
      "TLS Scan": "tls",
      tls: "tls",
      Ping: "ping",
      ping: "ping",
      "Load Time": "loadtime",
      loadtime: "loadtime"
    };
    DEFAULT_PRICING_PLANS = [
      {
        id: "plan_free",
        name: "Free",
        audience: "For individual developers & testing",
        description: "Essential DNS, uptime, TLS, redirect, and ping checks with strict monthly limits.",
        monthlyPriceInr: 0,
        annualPriceInr: 0,
        planDurationDays: 30,
        toolsIncluded: ["DNS Records", "Site Status", "Redirect Check", "TLS Scan", "Ping"],
        monthlyScanLimit: 25,
        perToolScanLimits: {
          dns: 10,
          status: 10,
          redirect: 5,
          brokenlink: 0,
          openport: 0,
          tls: 10,
          ping: 10,
          loadtime: 0
        },
        monitoredWebsitesLimit: 0,
        scanHistoryDays: 7,
        reportGenerationLimit: 0,
        allowedReportFormats: [],
        reportRetentionDays: 0,
        teamMembersLimit: 1,
        advancedAnalysisEnabled: false,
        historicalComparisonEnabled: false,
        reportsCenterEnabled: false,
        monitoringEnabled: false,
        apiAccessEnabled: false,
        apiRequestLimit: 0,
        badgeLabel: null,
        reportAvailability: "On-screen diagnostic views",
        supportLevel: "Documentation & Community",
        highlighted: false,
        sortOrder: 1,
        active: true,
        status: "active"
      },
      {
        id: "plan_starter",
        name: "Starter",
        audience: "For solo website owners & makers",
        description: "Expanded diagnostics including Broken Link & Load Time with CSV/JSON exports.",
        monthlyPriceInr: 299,
        annualPriceInr: 249,
        planDurationDays: 30,
        toolsIncluded: [
          "DNS Records",
          "Site Status",
          "Redirect Check",
          "Broken Link Check",
          "TLS Scan",
          "Ping",
          "Load Time"
        ],
        monthlyScanLimit: 300,
        perToolScanLimits: {
          dns: 100,
          status: 100,
          redirect: 80,
          brokenlink: 50,
          openport: 0,
          tls: 100,
          ping: 100,
          loadtime: 60
        },
        monitoredWebsitesLimit: 5,
        scanHistoryDays: 30,
        reportGenerationLimit: 40,
        allowedReportFormats: ["pdf", "csv", "json"],
        reportRetentionDays: 30,
        teamMembersLimit: 1,
        advancedAnalysisEnabled: false,
        historicalComparisonEnabled: true,
        reportsCenterEnabled: true,
        monitoringEnabled: true,
        apiAccessEnabled: false,
        apiRequestLimit: 0,
        badgeLabel: "Starter Member",
        reportAvailability: "PDF, CSV, JSON exports & history comparison",
        supportLevel: "Email support (48h response)",
        highlighted: false,
        sortOrder: 2,
        active: true,
        status: "active"
      },
      {
        id: "plan_pro",
        name: "Pro",
        audience: "For IT professionals & growing teams",
        description: "Full access to all 8 security tools, AI security analysis, and priority exports.",
        monthlyPriceInr: 699,
        annualPriceInr: 579,
        planDurationDays: 30,
        toolsIncluded: [
          "DNS Records",
          "Site Status",
          "Redirect Check",
          "Broken Link Check",
          "Open Port Scanner",
          "TLS Scan",
          "Ping",
          "Load Time"
        ],
        monthlyScanLimit: 1200,
        perToolScanLimits: {
          dns: 400,
          status: 400,
          redirect: 300,
          brokenlink: 200,
          openport: 150,
          tls: 400,
          ping: 400,
          loadtime: 300
        },
        monitoredWebsitesLimit: 20,
        scanHistoryDays: 90,
        reportGenerationLimit: 250,
        allowedReportFormats: ["pdf", "csv", "json"],
        reportRetentionDays: 90,
        teamMembersLimit: 3,
        advancedAnalysisEnabled: true,
        historicalComparisonEnabled: true,
        reportsCenterEnabled: true,
        monitoringEnabled: true,
        apiAccessEnabled: true,
        apiRequestLimit: 1e3,
        badgeLabel: "Pro Member",
        reportAvailability: "Full PDF/CSV/JSON suite, comparison & AI posture notes",
        supportLevel: "Priority email support (24h)",
        highlighted: true,
        sortOrder: 3,
        active: true,
        status: "active"
      },
      {
        id: "plan_business",
        name: "Business",
        audience: "For high-uptime commercial operations",
        description: "High-volume security telemetry, executive PDF briefs, and multi-target monitoring.",
        monthlyPriceInr: 1499,
        annualPriceInr: 1249,
        planDurationDays: 30,
        toolsIncluded: [
          "DNS Records",
          "Site Status",
          "Redirect Check",
          "Broken Link Check",
          "Open Port Scanner",
          "TLS Scan",
          "Ping",
          "Load Time"
        ],
        monthlyScanLimit: 4e3,
        perToolScanLimits: {
          dns: 1500,
          status: 1500,
          redirect: 1200,
          brokenlink: 800,
          openport: 600,
          tls: 1500,
          ping: 1500,
          loadtime: 1200
        },
        monitoredWebsitesLimit: 60,
        scanHistoryDays: 180,
        reportGenerationLimit: 1e3,
        allowedReportFormats: ["pdf", "csv", "json"],
        reportRetentionDays: 180,
        teamMembersLimit: 10,
        advancedAnalysisEnabled: true,
        historicalComparisonEnabled: true,
        reportsCenterEnabled: true,
        monitoringEnabled: true,
        apiAccessEnabled: true,
        apiRequestLimit: 5e3,
        badgeLabel: "Business Member",
        reportAvailability: "Full audit trail, executive reports & AI analysis",
        supportLevel: "Priority engineering support",
        highlighted: false,
        sortOrder: 4,
        active: true,
        status: "active"
      },
      {
        id: "plan_agency",
        name: "Agency",
        audience: "For digital agencies & MSPs",
        description: "Enterprise-scale scanning, multi-client monitoring, full archive, and dedicated channel.",
        monthlyPriceInr: 2999,
        annualPriceInr: 2499,
        planDurationDays: 30,
        toolsIncluded: [
          "DNS Records",
          "Site Status",
          "Redirect Check",
          "Broken Link Check",
          "Open Port Scanner",
          "TLS Scan",
          "Ping",
          "Load Time"
        ],
        monthlyScanLimit: 12e3,
        perToolScanLimits: {
          dns: 5e3,
          status: 5e3,
          redirect: 4e3,
          brokenlink: 3e3,
          openport: 2500,
          tls: 5e3,
          ping: 5e3,
          loadtime: 4e3
        },
        monitoredWebsitesLimit: 200,
        scanHistoryDays: 365,
        reportGenerationLimit: 5e3,
        allowedReportFormats: ["pdf", "csv", "json"],
        reportRetentionDays: 365,
        teamMembersLimit: 25,
        advancedAnalysisEnabled: true,
        historicalComparisonEnabled: true,
        reportsCenterEnabled: true,
        monitoringEnabled: true,
        apiAccessEnabled: true,
        apiRequestLimit: 25e3,
        badgeLabel: "Agency Member",
        reportAvailability: "Multi-target audit archive, executive reports & AI analysis",
        supportLevel: "Dedicated support channel",
        highlighted: false,
        sortOrder: 5,
        active: true,
        status: "active"
      }
    ];
  }
});

// src/shared/cmsDefaults.ts
var BLOG_CATEGORIES, FAQ_TOPICS, PARTNER_CATEGORIES, CONTACT_INQUIRY_CATEGORIES, SECURITY_REPORT_CATEGORIES, ALL_CMS_PERMISSIONS, SUPPORT_ADMIN_DEFAULT_CMS_PERMISSIONS, STANDARD_ADMIN_DEFAULT_CMS_PERMISSIONS, SEED_ISO, DEFAULT_BLOG_POSTS, DEFAULT_GUIDE_ARTICLES, DEFAULT_FAQ_ITEMS, DEFAULT_CHANGELOG_ENTRIES, DEFAULT_LEGAL_DOCUMENTS;
var init_cmsDefaults = __esm({
  "src/shared/cmsDefaults.ts"() {
    BLOG_CATEGORIES = [
      "Website Security",
      "DNS & Networking",
      "Website Monitoring",
      "Performance Optimization",
      "Developer Guides",
      "Product Updates",
      "Tutorials",
      "Industry Insights"
    ];
    FAQ_TOPICS = [
      "Getting Started",
      "Account Management",
      "Subscriptions and Billing",
      "Reports",
      "DNS Tools",
      "Website Monitoring",
      "Security",
      "Troubleshooting"
    ];
    PARTNER_CATEGORIES = [
      "Agency Partner",
      "Technology Partner",
      "Reseller Partner",
      "Referral Partner",
      "Integration Partner"
    ];
    CONTACT_INQUIRY_CATEGORIES = [
      "General Inquiry",
      "Technical Support",
      "Billing",
      "Partnerships",
      "Careers",
      "Security Disclosure"
    ];
    SECURITY_REPORT_CATEGORIES = [
      "Authentication / Authorization",
      "SSRF / Network Boundary",
      "Injection / XSS / CSRF",
      "Data Exposure",
      "API / Rate Limiting",
      "Other"
    ];
    ALL_CMS_PERMISSIONS = [
      { key: "blog", label: "Blog & Articles" },
      { key: "guides", label: "Guides & Tutorials" },
      { key: "help", label: "Help Centre / FAQs" },
      { key: "changelog", label: "Changelog" },
      { key: "legal", label: "Legal Policies" },
      { key: "careers", label: "Careers & Job Applications" },
      { key: "partners", label: "Partners & Applications" },
      { key: "security", label: "Security Disclosures" },
      { key: "contact", label: "Contact Inquiries" },
      { key: "newsletter", label: "Newsletter Subscribers" }
    ];
    SUPPORT_ADMIN_DEFAULT_CMS_PERMISSIONS = ["contact", "help"];
    STANDARD_ADMIN_DEFAULT_CMS_PERMISSIONS = [
      "blog",
      "guides",
      "help",
      "changelog",
      "contact"
    ];
    SEED_ISO = "2026-04-01T09:00:00.000Z";
    DEFAULT_BLOG_POSTS = [
      {
        id: "blog_tls_certificate_hygiene",
        title: "Preventing Outages Before They Happen: A Practical TLS Certificate Checklist",
        slug: "practical-tls-certificate-checklist",
        excerpt: "Learn how SAN mismatches, missing intermediate chains, and silent certificate expirations cause production downtime\u2014and how to audit them continuously.",
        category: "Website Security",
        tags: ["TLS", "Certificates", "HTTPS", "Security Hygiene"],
        authorName: "MeshPilot Editorial Team",
        status: "published",
        featured: true,
        readMinutes: 5,
        publishedAt: "2026-03-18T10:00:00.000Z",
        seoTitle: "Practical TLS Certificate Checklist | MeshPilot Blog",
        seoDescription: "Audit certificate validity, SAN hostname coverage, intermediate chains, and cipher suites with MeshPilot.",
        createdAt: SEED_ISO,
        updatedAt: SEED_ISO,
        content: `## Why TLS Failures Still Take Down Modern Applications

TLS issues rarely fail gracefully. A single expired certificate or missing intermediate chain immediately blocks API clients, triggers full-screen browser warnings, and breaks webhook deliveries across payment gateways and identity providers.

## 1. Verify Subject Alternative Name (SAN) Coverage

Modern browsers validate hostnames against the SAN extension rather than the legacy Common Name field. Whenever you launch a regional subdomain or apex-to-www redirect:

- Confirm both apex (\`example.com\`) and \`www\` hostnames appear in the SAN list.
- Test wildcard boundaries carefully\u2014\`*.example.com\` covers one subdomain label, not nested hosts like \`api.v2.example.com\`.

## 2. Inspect the Complete Certificate Chain

Origin servers sometimes serve the leaf certificate without its intermediate Certificate Authority bundle. While desktop browsers may mask this with cached intermediates, mobile clients, curl jobs, and webhook consumers frequently reject the handshake.

## 3. Retire Deprecated TLS Protocols

TLS 1.0 and TLS 1.1 have known cryptographic weaknesses and are deprecated across modern compliance baselines. Configure your reverse proxy or CDN edge to negotiate TLS 1.2 and TLS 1.3 only, favoring AEAD ciphers such as \`TLS_AES_256_GCM_SHA384\`.

## 4. Establish Expiration Thresholds Early

Relying on manual calendar reminders is brittle. Run scheduled or pre-release checks with MeshPilot's **TLS Scan** tool to inspect days remaining, SAN entries, negotiated cipher suites, and certificate chain status in a single report.`
      },
      {
        id: "blog_dns_spf_dmarc_diagnostics",
        title: "Understanding DNS Records, SPF, and DMARC During Domain Cutovers",
        slug: "dns-records-spf-dmarc-cutover-guide",
        excerpt: "A step-by-step reference for lowering TTLs, verifying multi-resolver propagation, and validating email authentication records during DNS changes.",
        category: "DNS & Networking",
        tags: ["DNS", "SPF", "DMARC", "Email Security"],
        authorName: "MeshPilot Editorial Team",
        status: "published",
        featured: false,
        readMinutes: 6,
        publishedAt: "2026-03-24T10:00:00.000Z",
        seoTitle: "DNS Cutover, SPF & DMARC Guide | MeshPilot Blog",
        seoDescription: "Prepare clean domain migrations by inspecting A, AAAA, CNAME, MX, SPF, and DMARC records across public resolvers.",
        createdAt: SEED_ISO,
        updatedAt: SEED_ISO,
        content: `## Treating DNS as Critical Infrastructure

Every web request begins with DNS resolution. Yet DNS records are frequently changed ad-hoc during hosting migrations without verifying TTLs, IPv6 AAAA targets, or email authentication rules.

## Lowering TTL Before Migration

If your active \`A\` or \`CNAME\` record carries a 3600-second (1-hour) or 86400-second (24-hour) TTL, resolvers worldwide will cache the old IP address long after you switch servers. Lower the TTL to 300 seconds at least 24 hours prior to your cutover window.

## Comparing Multiple Public Resolvers

Propagation does not happen instantaneously across the internet. Using MeshPilot's **DNS Records** scanner with multi-resolver propagation enabled lets you compare responses from Cloudflare, Google Public DNS, and Quad9 side by side.

## Protecting Transactional Email with SPF and DMARC

When adding a new SaaS mailer or moving domains, keep your TXT records clean:

- Maintain a single \`v=spf1\` TXT record per domain to avoid \`PermError\` failures.
- Publish a \`_dmarc\` TXT record specifying an enforcement policy (\`p=quarantine\` or \`p=reject\`) and reporting address.
- Verify custom DKIM selector records after activating new email infrastructure.`
      },
      {
        id: "blog_http_redirects_load_waterfall",
        title: "Diagnosing Slow First-Byte Loads and Multi-Hop Redirect Chains",
        slug: "diagnosing-slow-ttfb-and-redirect-chains",
        excerpt: "Discover how unoptimized HTTP-to-HTTPS and www canonical rules add unnecessary network round trips before HTML even begins downloading.",
        category: "Performance Optimization",
        tags: ["TTFB", "Redirects", "Load Time", "Performance"],
        authorName: "MeshPilot Editorial Team",
        status: "published",
        featured: false,
        readMinutes: 4,
        publishedAt: "2026-03-29T10:00:00.000Z",
        seoTitle: "Diagnosing TTFB & Redirect Chains | MeshPilot Blog",
        seoDescription: "Use HTTP redirect hop tracing and load-time waterfalls to isolate latency bottlenecks in DNS, TLS, and TTFB.",
        createdAt: SEED_ISO,
        updatedAt: SEED_ISO,
        content: `## Hidden Latency Before Content Download

Users rarely notice a difference in origin CPU when DNS lookup, TLS negotiation, and unnecessary redirect hops consume hundreds of milliseconds before the browser receives the first byte of HTML.

## Eliminate Multi-Hop Canonical Chains

A common configuration mistake sends \`http://www.example.com\` to \`https://www.example.com\` (Hop 1), and then redirects \`https://www.example.com\` to \`https://example.com\` (Hop 2). Each extra hop forces a fresh HTTP request\u2014and when hopping across hostnames, additional DNS and TLS overhead.

Collapse legacy rules so every variant resolves to the final canonical HTTPS URL in a single permanent \`301\` or \`308\` redirect.

## Isolate the Slowest Waterfall Stage

MeshPilot's **Load Time** analyzer splits total duration into DNS resolution, TCP connect, TLS handshake, server response (TTFB), and payload download. When TTFB dominates total duration, investigate database queries, upstream API calls, or CDN origin caching headers before tuning static assets.`
      }
    ];
    DEFAULT_GUIDE_ARTICLES = [
      {
        id: "guide_dns_records",
        title: "How to Check DNS Records",
        slug: "how-to-check-dns-records",
        category: "DNS & Email Authentication",
        summary: "Inspect A, AAAA, CNAME, MX, TXT, NS, SOA, SPF, and DMARC records to confirm domain routing and email posture.",
        diagramKey: "dns-records",
        relatedToolId: "dns",
        relatedBlogSlugs: ["dns-records-spf-dmarc-cutover-guide"],
        published: true,
        sortOrder: 1,
        createdAt: SEED_ISO,
        updatedAt: SEED_ISO,
        sections: [
          {
            heading: "What DNS Records Reveal",
            body: "DNS records map human-readable hostnames to IP addresses, mail exchangers, authoritative nameservers, and TXT verification policies such as SPF and DMARC."
          },
          {
            heading: "Step-by-Step Inspection Workflow",
            body: "Follow these steps using MeshPilot DNS Records:",
            steps: [
              "Open DNS Records inside the MeshPilot dashboard and enter the bare domain (for example, example.com).",
              "Enable optional PTR lookup or enter your active DKIM selector in Advanced Options if auditing email authentication.",
              "Verify that A and AAAA records resolve to your intended edge or origin IPs with reasonable TTL values.",
              "Inspect TXT records for a single valid SPF policy and check the _dmarc summary for policy enforcement."
            ]
          }
        ]
      },
      {
        id: "guide_dns_propagation",
        title: "How to Check DNS Propagation",
        slug: "how-to-check-dns-propagation",
        category: "DNS & Email Authentication",
        summary: "Compare DNS answers across independent public recursive resolvers after updating nameservers or A/CNAME records.",
        diagramKey: "dns-propagation",
        relatedToolId: "dns",
        relatedBlogSlugs: ["dns-records-spf-dmarc-cutover-guide"],
        published: true,
        sortOrder: 2,
        createdAt: SEED_ISO,
        updatedAt: SEED_ISO,
        sections: [
          {
            heading: "Why Resolvers Show Different Answers",
            body: "Recursive resolvers cache DNS records for up to the record TTL duration. Immediately after a record update, one resolver may return the updated IP while another serves cached records until its TTL expires."
          },
          {
            heading: "Verifying Multi-Resolver Convergence",
            body: "Use MeshPilot to compare live recursive resolvers:",
            steps: [
              "Open DNS Records and enable the Multi-Resolver Propagation option.",
              "Run the scan and inspect returned IP sets and latency across Cloudflare (1.1.1.1), Google (8.8.8.8), and Quad9 (9.9.9.9).",
              "Wait for cached TTL windows to clear if any resolver still returns the prior destination before completing cutover checks."
            ]
          }
        ]
      },
      {
        id: "guide_http_status_codes",
        title: "How to Analyze HTTP Status Codes",
        slug: "how-to-analyze-http-status-codes",
        category: "Availability & HTTP",
        summary: "Interpret 2xx, 3xx, 4xx, and 5xx HTTP responses alongside protocol comparison and security header telemetry.",
        diagramKey: "http-status",
        relatedToolId: "status",
        relatedBlogSlugs: ["diagnosing-slow-ttfb-and-redirect-chains"],
        published: true,
        sortOrder: 3,
        createdAt: SEED_ISO,
        updatedAt: SEED_ISO,
        sections: [
          {
            heading: "Reading Status Classes Accurately",
            body: "2xx indicates successful responses; 3xx indicates redirection to another URL; 4xx identifies client/request issues such as 404 Not Found or 403 Forbidden; 5xx indicates upstream server or gateway failures such as 502 Bad Gateway or 504 Timeout."
          },
          {
            heading: "Protocol & Header Verification Steps",
            body: "Use Site Status to diagnose availability cleanly:",
            steps: [
              "Submit your full https:// URL inside Site Status.",
              "Enable HTTP vs HTTPS comparison to confirm HTTP upgrades cleanly or responds as expected.",
              "Enable header capture to inspect Server, Content-Type, Strict-Transport-Security, and CSP headers."
            ]
          }
        ]
      },
      {
        id: "guide_301_vs_302",
        title: "Understanding 301 vs 302 Redirects",
        slug: "understanding-301-vs-302-redirects",
        category: "Availability & HTTP",
        summary: "Learn when to use permanent vs temporary HTTP redirects, avoid redirect loops, and align apex/www canonical variants.",
        diagramKey: "redirects",
        relatedToolId: "redirect",
        relatedBlogSlugs: ["diagnosing-slow-ttfb-and-redirect-chains"],
        published: true,
        sortOrder: 4,
        createdAt: SEED_ISO,
        updatedAt: SEED_ISO,
        sections: [
          {
            heading: "Permanent (301/308) vs Temporary (302/307)",
            body: "Search engines transfer canonical ranking signals across permanent 301/308 redirects and index the destination URL. Temporary 302/307 redirects are meant for short-term maintenance or region routing where the original URL remains canonical."
          },
          {
            heading: "Auditing Redirect Chains",
            body: "Check every hop with Redirect Check:",
            steps: [
              "Enter an incoming HTTP or subdomain URL (e.g. http://www.example.com).",
              "Review the hop-by-hop table for excessive hop counts (more than 2 hops) or circular loops.",
              "Enable canonical variant comparison to verify HTTP/HTTPS and www/apex variants converge to one URL."
            ]
          }
        ]
      },
      {
        id: "guide_broken_links",
        title: "How to Find and Fix Broken Links",
        slug: "how-to-find-and-fix-broken-links",
        category: "Content & Site Quality",
        summary: "Identify dead internal routes, broken outbound citations, and server errors across key landing and documentation pages.",
        diagramKey: "broken-links",
        relatedToolId: "brokenlink",
        relatedBlogSlugs: [],
        published: true,
        sortOrder: 5,
        createdAt: SEED_ISO,
        updatedAt: SEED_ISO,
        sections: [
          {
            heading: "Internal vs External Link Failures",
            body: "Broken internal links damage navigation and crawlability directly within your site. External failures may reflect removed partner pages (404) or automated bot-mitigation rules (403) on third-party sites."
          },
          {
            heading: "Systematic Remediation Steps",
            body: "Audit and export failing links:",
            steps: [
              "Run Broken Link Check against your homepage, documentation index, or release landing page.",
              "Filter by error category (404, 5xx, timeout, 403) and inspect internal vs external scope.",
              "Fix broken internal paths or add 301 redirects, and export CSV/PDF reports for team triage."
            ]
          }
        ]
      },
      {
        id: "guide_open_ports",
        title: "Understanding Open Ports and Network Exposure",
        slug: "understanding-open-ports-and-network-exposure",
        category: "Network Security",
        summary: "Audit reachable TCP services responsibly on authorized infrastructure and reduce unintended administrative exposure.",
        diagramKey: "open-ports",
        relatedToolId: "openport",
        relatedBlogSlugs: ["practical-tls-certificate-checklist"],
        published: true,
        sortOrder: 6,
        createdAt: SEED_ISO,
        updatedAt: SEED_ISO,
        sections: [
          {
            heading: "Reachability vs Confirmed Vulnerability",
            body: "An open TCP port shows that a firewall or host listener accepts TCP handshakes on that port. While ports 80 and 443 are normal for public websites, exposed database or remote administration ports (22, 3389, 3306, 5432) deserve strict firewall review."
          },
          {
            heading: "Running Authorized Port Audits",
            body: "Always verify authorization before scanning:",
            steps: [
              "Confirm ownership or explicit written authorization for the hostname or public IP.",
              "Add approved hosts to your Authorized Target Registry inside Workspace Settings.",
              "Review MeshPilot\u2019s categorized exposure inventory (Web, Remote Admin, Database, Mail) and restrict non-public services to VPNs or allowlisted IPs."
            ]
          }
        ]
      },
      {
        id: "guide_tls_certificates",
        title: "How to Inspect TLS Certificates",
        slug: "how-to-inspect-tls-certificates",
        category: "Network Security",
        summary: "Verify SSL/TLS certificate expiry, SAN hostname matching, intermediate chains, and TLS 1.3 support.",
        diagramKey: "tls-handshake",
        relatedToolId: "tls",
        relatedBlogSlugs: ["practical-tls-certificate-checklist"],
        published: true,
        sortOrder: 7,
        createdAt: SEED_ISO,
        updatedAt: SEED_ISO,
        sections: [
          {
            heading: "Core Certificate Health Signals",
            body: "A reliable HTTPS endpoint requires a non-expired leaf certificate, matching Subject Alternative Name entries, a complete intermediate chain signed by a trusted root CA, and modern TLS 1.2/1.3 protocol negotiation."
          },
          {
            heading: "Inspecting Your Domain",
            body: "Check live TLS telemetry in seconds:",
            steps: [
              "Run TLS Scan with your domain name.",
              "Confirm SAN Hostname Match reports verified and check days remaining before expiration.",
              "Review supported protocol lists to verify deprecated SSLv3, TLS 1.0, and TLS 1.1 are disabled."
            ]
          }
        ]
      },
      {
        id: "guide_website_ping",
        title: "How to Interpret Website Ping and Latency",
        slug: "how-to-interpret-website-ping-and-latency",
        category: "Network Performance",
        summary: "Evaluate min/avg/max RTT latency, jitter spread, packet loss, and cloud ICMP filtering behavior.",
        diagramKey: "network-ping",
        relatedToolId: "ping",
        relatedBlogSlugs: ["diagnosing-slow-ttfb-and-redirect-chains"],
        published: true,
        sortOrder: 8,
        createdAt: SEED_ISO,
        updatedAt: SEED_ISO,
        sections: [
          {
            heading: "Latency, Jitter, and Packet Loss",
            body: "Average RTT captures round-trip travel time in milliseconds, while jitter spread (max minus min RTT) reveals connection stability. Packet loss above 0% indicates dropped probes along the route\u2014unless ICMP is intentionally blocked by a firewall."
          },
          {
            heading: "Establishing Baselines",
            body: "Combine Ping with Site Status:",
            steps: [
              "Run Ping against your origin hostname or public IP.",
              "If ICMP reports unreachable while your website serves traffic normally, confirm HTTP availability via Site Status (many CDNs filter ICMP echo packets).",
              "Use Scan History comparison to spot latency spikes after routing or region changes."
            ]
          }
        ]
      },
      {
        id: "guide_load_time",
        title: "How to Improve Website Load Time",
        slug: "how-to-improve-website-load-time",
        category: "Network Performance",
        summary: "Analyze DNS lookup, TCP connect, TLS handshake, TTFB, and payload transfer phases to pinpoint bottlenecks.",
        diagramKey: "load-waterfall",
        relatedToolId: "loadtime",
        relatedBlogSlugs: ["diagnosing-slow-ttfb-and-redirect-chains"],
        published: true,
        sortOrder: 9,
        createdAt: SEED_ISO,
        updatedAt: SEED_ISO,
        sections: [
          {
            heading: "Reading the Five Timing Phases",
            body: "Slow pages happen for different reasons: high DNS time points to nameserver latency; high TLS time suggests missing session resumption or extra hops; high TTFB indicates slow origin application code or uncached queries; high download time signals oversized payloads."
          },
          {
            heading: "Targeted Optimization Checklist",
            body: "Fix the primary bottleneck stage identified by Load Time:",
            steps: [
              "Run Load Time and inspect the primary bottleneck indicator.",
              "For high TTFB, enable edge/CDN caching or optimize slow backend database queries.",
              "For high Download phase durations, enable Brotli/Gzip compression and trim unoptimized document sizes."
            ]
          }
        ]
      },
      {
        id: "guide_security_mistakes",
        title: "Common Website Security Mistakes and How to Avoid Them",
        slug: "common-website-security-mistakes",
        category: "Security Best Practices",
        summary: "Prevent common operational pitfalls including expired TLS certs, missing email auth policies, leaked admin ports, and open redirect chains.",
        diagramKey: "security-hygiene",
        relatedToolId: "tls",
        relatedBlogSlugs: [
          "practical-tls-certificate-checklist",
          "dns-records-spf-dmarc-cutover-guide"
        ],
        published: true,
        sortOrder: 10,
        createdAt: SEED_ISO,
        updatedAt: SEED_ISO,
        sections: [
          {
            heading: "Avoiding Preventable Misconfigurations",
            body: "Many production security incidents begin as configuration drift: a forgotten staging port left open to 0.0.0.0/0, an unmonitored subdomain certificate expiring overnight, or missing SPF/DMARC policies permitting domain spoofing."
          },
          {
            heading: "Routine Multi-Tool Pre-Release Hygiene",
            body: "Run a structured check across MeshPilot tools:",
            steps: [
              "Verify DNS Records for accurate A/AAAA/MX entries and active SPF + DMARC policies.",
              "Run TLS Scan and Site Status to confirm valid HTTPS, security headers, and clean redirect upgrades.",
              "Run Open Port Scanner on authorized servers to ensure only intended ports remain publicly reachable."
            ]
          }
        ]
      }
    ];
    DEFAULT_FAQ_ITEMS = [
      {
        id: "faq_gs_1",
        topic: "Getting Started",
        question: "Do public visitors consume scan credits or run live probes without an account?",
        answer: "No. All live diagnostic executions require an authenticated MeshPilot account. Public pages only illustrate sample telemetry and technical documentation.",
        sortOrder: 1,
        published: true,
        createdAt: SEED_ISO,
        updatedAt: SEED_ISO
      },
      {
        id: "faq_gs_2",
        topic: "Getting Started",
        question: "Which eight diagnostic scanners are included inside the dashboard?",
        answer: "MeshPilot provides DNS Records, Site Status, Redirect Check, Broken Link Check, Open Port Scanner, TLS Scan, Ping, and Load Time diagnostics.",
        sortOrder: 2,
        published: true,
        createdAt: SEED_ISO,
        updatedAt: SEED_ISO
      },
      {
        id: "faq_acc_1",
        topic: "Account Management",
        question: "How do I update my display name, company details, or password?",
        answer: "Open Profile from the user dashboard sidebar or /dashboard/profile to update your name, phone, company, job title, country, timezone, or rotate your account password.",
        sortOrder: 3,
        published: true,
        createdAt: SEED_ISO,
        updatedAt: SEED_ISO
      },
      {
        id: "faq_acc_2",
        topic: "Account Management",
        question: "Can I sign out of all active sessions at once?",
        answer: 'Yes. In Profile -> Security Settings, use "Logout from all sessions" to invalidate all server-issued session cookies and tokens for your account.',
        sortOrder: 4,
        published: true,
        createdAt: SEED_ISO,
        updatedAt: SEED_ISO
      },
      {
        id: "faq_bill_1",
        topic: "Subscriptions and Billing",
        question: "What plan do newly registered users receive?",
        answer: "Every newly registered user starts strictly on the Free plan. Paid plan entitlements require either a verified Razorpay checkout payment or an authorized administrator assignment.",
        sortOrder: 5,
        published: true,
        createdAt: SEED_ISO,
        updatedAt: SEED_ISO
      },
      {
        id: "faq_bill_2",
        topic: "Subscriptions and Billing",
        question: "Where can I view invoices and manage my active subscription?",
        answer: "Visit /dashboard/billing (or Subscription & Billing in the dashboard sidebar) to inspect plan limits, monthly usage quotas, payment history, and downloadable invoices.",
        sortOrder: 6,
        published: true,
        createdAt: SEED_ISO,
        updatedAt: SEED_ISO
      },
      {
        id: "faq_rep_1",
        topic: "Reports",
        question: "What export formats does the Report Engine support?",
        answer: "Reports can be generated on the server as PDF, CSV, or JSON artifacts depending on your active subscription plan limits.",
        sortOrder: 7,
        published: true,
        createdAt: SEED_ISO,
        updatedAt: SEED_ISO
      },
      {
        id: "faq_dns_1",
        topic: "DNS Tools",
        question: "What input format should I use for DNS Records?",
        answer: "Enter a bare public domain name without protocol prefixes\u2014for example, example.com rather than https://example.com/path.",
        sortOrder: 8,
        published: true,
        createdAt: SEED_ISO,
        updatedAt: SEED_ISO
      },
      {
        id: "faq_mon_1",
        topic: "Website Monitoring",
        question: "How does the Monitored Websites registry work?",
        answer: "Within your plan\u2019s monitored website quota, you can register public domains in Settings/Monitoring, configure scan frequency, and review latest health status.",
        sortOrder: 9,
        published: true,
        createdAt: SEED_ISO,
        updatedAt: SEED_ISO
      },
      {
        id: "faq_sec_1",
        topic: "Security",
        question: "Why does MeshPilot reject localhost or private IP addresses?",
        answer: "To enforce strict SSRF protection, MeshPilot blocks loopback, private RFC 1918, link-local, and cloud metadata IPs both before and after DNS resolution.",
        sortOrder: 10,
        published: true,
        createdAt: SEED_ISO,
        updatedAt: SEED_ISO
      },
      {
        id: "faq_trb_1",
        topic: "Troubleshooting",
        question: "Why does Ping report unreachable when my website loads in a browser?",
        answer: "Many cloud firewalls and CDNs drop ICMP echo requests intentionally. Use Site Status to verify HTTPS origin and edge availability accurately.",
        sortOrder: 11,
        published: true,
        createdAt: SEED_ISO,
        updatedAt: SEED_ISO
      }
    ];
    DEFAULT_CHANGELOG_ENTRIES = [
      {
        id: "chg_v1_4_0",
        version: "v1.4.0",
        title: "Public Company Platform, Learning Centre & CMS Expansion",
        category: "Feature",
        releaseDate: "2026-04-01",
        summary: "Expanded the MeshPilot public site with full SaaS company, learning, security disclosure, partner, and operational transparency pages backed by admin CMS controls.",
        items: [
          "Added Resources and Company dropdown navigation plus comprehensive legal policy routes.",
          "Launched Blog & Insights, Learning Centre Guides with SVG technical diagrams, Searchable Help Centre, Changelog, and live System Status page.",
          "Added Careers, Partner Program, and Responsible Security Disclosure workflows with server-side validation, rate limiting, and safe file storage.",
          "Added RBAC-scoped Content Management inside the Admin Console."
        ],
        published: true,
        createdAt: SEED_ISO,
        updatedAt: SEED_ISO
      },
      {
        id: "chg_v1_3_0",
        version: "v1.3.0",
        title: "User Profile Console, Subscription Sync & Billing Workspace",
        category: "Improvement",
        releaseDate: "2026-03-20",
        summary: "Introduced dedicated /dashboard/profile and /dashboard/billing routes alongside authoritative server-side subscription synchronization.",
        items: [
          "Unified profile management with password rotation and logout-all-sessions enforcement.",
          "Synchronized admin-assigned plans and Razorpay checkout entitlements directly to customer dashboards.",
          "Added downloadable HTML/JSON billing invoices and full subscription status history."
        ],
        published: true,
        createdAt: SEED_ISO,
        updatedAt: SEED_ISO
      },
      {
        id: "chg_v1_2_0",
        version: "v1.2.0",
        title: "Strict Backend Subscription Enforcement & Eight Diagnostic Scanners",
        category: "Security Fix",
        releaseDate: "2026-03-05",
        summary: "Enforced server-side plan limits, atomic quota reservations, SSRF private-IP guards, and RBAC administrator separation.",
        items: [
          "Enforced Free-tier default on signup and backend quota verification on all 8 diagnostic scan endpoints.",
          "Added separate /login and /admin/login portals with HttpOnly signed sessions, CSRF protection, and optional TOTP 2FA.",
          "Implemented background PDF, CSV, and JSON report generation jobs."
        ],
        published: true,
        createdAt: SEED_ISO,
        updatedAt: SEED_ISO
      }
    ];
    DEFAULT_LEGAL_DOCUMENTS = {
      privacy: {
        slug: "privacy",
        title: "Privacy Policy",
        subtitle: "How MeshPilot collects, stores, and protects account information, diagnostic telemetry, and inquiry submissions.",
        draftNotice: "Draft Policy \xB7 Pending Formal Legal Review",
        lastUpdated: "2026-04-01",
        sections: [
          {
            heading: "1. Account & Profile Information",
            body: "When you register or sign in using email/password or Google Authentication, MeshPilot stores your user identifier, email address, display name, optional organization profile fields, and authentication activity logs solely to operate and secure your account."
          },
          {
            heading: "2. Diagnostic Scans, Authorized Targets & Reports",
            body: "Targets submitted to our eight diagnostic tools, normalized scan outputs, generated PDF/CSV/JSON reports, and attested authorized target lists are scoped strictly to your authenticated workspace."
          },
          {
            heading: "3. Public Forms, Career Applications & Attachments",
            body: "Information and files submitted through Contact Us, Careers, Partner Program, Security Disclosure, or Newsletter forms are validated on the server and retained for administrative review. File attachments are stored outside public web roots and accessible only to authorized administrators."
          },
          {
            heading: "4. Third-Party Infrastructure & API Providers",
            body: "Live diagnostic checks route through configured backend diagnostic APIs (such as Geekflare), payment checkout integrates with Razorpay, and optional posture analysis uses server-side Gemini integration. Upstream API keys remain isolated on the backend server."
          },
          {
            heading: "5. Data Retention & Access Requests",
            body: "Report and workspace retention follow your active plan and platform settings. You may request account review or deletion through the Contact Us page."
          }
        ]
      },
      terms: {
        slug: "terms",
        title: "Terms & Conditions",
        subtitle: "Rules governing account registration, diagnostic tool usage, billing cycles, and acceptable platform conduct.",
        draftNotice: "Draft Terms \xB7 Pending Formal Legal Review",
        lastUpdated: "2026-04-01",
        sections: [
          {
            heading: "1. Account Eligibility & Security",
            body: "You are responsible for maintaining the confidentiality of your account credentials and for all diagnostic scans executed within your workspace. Administrator portals are restricted strictly to explicitly authorized staff."
          },
          {
            heading: "2. Authorized Testing Requirement",
            body: "You may only scan domains, URLs, and public IP addresses that you own or have explicit authorization to test. Executing Open Port Scanner requires active ownership attestation and compliance with all applicable network security laws."
          },
          {
            heading: "3. Subscription Plans, Billing & Cancellation",
            body: "New accounts start on the Free tier. Paid subscriptions become active upon verified payment completion or authorized administrative assignment. Cancellations disable future automatic renewals while preserving access through the current paid period unless terminated for abuse."
          },
          {
            heading: "4. Service Boundaries & Disclaimers",
            body: "Diagnostic results reflect point-in-time network telemetry observed by upstream probes and do not constitute formal legal compliance certification or comprehensive penetration testing."
          }
        ]
      },
      cookies: {
        slug: "cookies",
        title: "Cookie Policy",
        subtitle: "Details on essential session cookies, CSRF tokens, and browser storage used by MeshPilot.",
        draftNotice: "Draft Policy \xB7 Pending Formal Legal Review",
        lastUpdated: "2026-04-01",
        sections: [
          {
            heading: "1. Essential Authentication & Security Cookies",
            body: "MeshPilot uses HttpOnly signed cookies for user and administrator authentication sessions along with CSRF protection tokens required to secure state-changing API requests."
          },
          {
            heading: "2. Client Identity Storage",
            body: "If you sign in using Google Authentication via Firebase, Firebase stores session tokens locally in your browser so your workspace stays authenticated across page loads."
          },
          {
            heading: "3. Absence of Cross-Site Ad Tracking",
            body: "MeshPilot does not deploy third-party advertising cookies or cross-site behavioral ad trackers."
          }
        ]
      },
      "acceptable-use": {
        slug: "acceptable-use",
        title: "Acceptable Use Policy",
        subtitle: "Permitted and prohibited uses of MeshPilot network diagnostics, API endpoints, and public forms.",
        draftNotice: "Draft Policy \xB7 Pending Formal Legal Review",
        lastUpdated: "2026-04-01",
        sections: [
          {
            heading: "1. Authorized Infrastructure Only",
            body: "Never target systems, servers, or domains without authorization. Attempting to scan private networks, loopback addresses, link-local addresses, or cloud metadata endpoints by circumventing SSRF protections is strictly prohibited."
          },
          {
            heading: "2. Rate Limit Respect & Non-Abuse",
            body: "Automated scraping, credential stuffing, denial-of-service attempts, bypassing subscription quota limits, or flooding public submission forms with spam is prohibited and may result in immediate account suspension."
          },
          {
            heading: "3. Safe Security Disclosure Conduct",
            body: "Security researchers reporting potential MeshPilot vulnerabilities via our Responsible Disclosure form must avoid accessing other users\u2019 data, degrading availability, or exfiltrating records beyond minimal proof of concept."
          }
        ]
      },
      "data-processing": {
        slug: "data-processing",
        title: "Data Processing Policy",
        subtitle: "Overview of operational data handling boundaries, third-party sub-processors, and workspace data lifecycle.",
        draftNotice: "Draft Policy \xB7 Pending Formal Legal Review",
        lastUpdated: "2026-04-01",
        sections: [
          {
            heading: "1. Scope of Processed Operational Data",
            body: "MeshPilot processes target hostnames/URLs submitted by authenticated users, resulting network telemetry, account identifiers, subscription records, and support/contact communications necessary to deliver the service."
          },
          {
            heading: "2. Sub-Processor Categories",
            body: "Depending on configured deployment integrations, data processing may involve cloud hosting infrastructure, Firebase Authentication/Firestore, Geekflare diagnostic APIs, Razorpay payment processing, transactional email delivery, and optional server-side AI scan analysis."
          },
          {
            heading: "3. Security Controls & Isolation",
            body: "Backend API routes validate authentication tokens and enforce role-based access control and ownership checks so customer scans, reports, and billing records remain isolated per account."
          }
        ]
      }
    };
  }
});

// src/server/admin/runtimeStore.ts
import fs2 from "node:fs";
import os from "node:os";
import path2 from "node:path";
function sanitizeCmsPermissions(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw) {
    if (typeof item === "string" && VALID_CMS_KEY_SET.has(item)) {
      if (!out.includes(item)) {
        out.push(item);
      }
    }
  }
  return out;
}
function resolveEffectiveCmsPermissions(role, explicitPermissions) {
  if (role === "super_admin") {
    return [...ALL_CMS_KEYS];
  }
  if (role === "support_admin") {
    return [...SUPPORT_ADMIN_DEFAULT_CMS_PERMISSIONS];
  }
  const cleaned = sanitizeCmsPermissions(explicitPermissions);
  return cleaned.length > 0 ? cleaned : [...STANDARD_ADMIN_DEFAULT_CMS_PERMISSIONS];
}
function buildDefaultPlansMap() {
  const map = {};
  for (const p of DEFAULT_PRICING_PLANS) {
    map[p.id] = resolvePlanDefaults(p);
  }
  return map;
}
function normalizeLegacySubscriptionMap(raw) {
  const out = {};
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  for (const [uid, entry] of Object.entries(raw)) {
    if (!entry || typeof entry !== "object") continue;
    const planId = typeof entry.planId === "string" && entry.planId ? entry.planId : "plan_free";
    const expiryDate = typeof entry.expiryDate === "string" && entry.expiryDate ? entry.expiryDate : typeof entry.renewalDate === "string" && entry.renewalDate ? entry.renewalDate : "";
    out[uid] = {
      id: typeof entry.id === "string" && entry.id ? entry.id : `sub_${uid}`,
      userId: typeof entry.userId === "string" && entry.userId ? entry.userId : uid,
      userEmail: typeof entry.userEmail === "string" ? entry.userEmail : "",
      planId,
      planName: typeof entry.planName === "string" && entry.planName ? entry.planName : "Free",
      billingCycle: entry.billingCycle === "monthly" || entry.billingCycle === "annual" || entry.billingCycle === "manual" ? entry.billingCycle : "manual",
      status: normalizeSubscriptionStatus(entry.status, planId),
      source: normalizeSubscriptionSource(entry.source, planId),
      startDate: typeof entry.startDate === "string" && entry.startDate ? entry.startDate : nowIso,
      expiryDate,
      renewalDate: typeof entry.renewalDate === "string" && entry.renewalDate ? entry.renewalDate : expiryDate,
      autoRenew: Boolean(entry.autoRenew),
      ...entry.assignedByAdminUid ? { assignedByAdminUid: entry.assignedByAdminUid } : {},
      ...entry.assignedByAdminEmail ? { assignedByAdminEmail: entry.assignedByAdminEmail } : {},
      ...entry.assignmentDate ? { assignmentDate: entry.assignmentDate } : {},
      ...entry.assignmentReason ? { assignmentReason: entry.assignmentReason } : {},
      ...entry.adminNotes ? { adminNotes: entry.adminNotes } : {},
      ...entry.notes ? { notes: entry.notes } : {},
      ...entry.lastPaymentId ? { lastPaymentId: entry.lastPaymentId } : {},
      ...entry.lastOrderId ? { lastOrderId: entry.lastOrderId } : {},
      ...entry.updatedByEmail ? { updatedByEmail: entry.updatedByEmail } : {},
      createdAt: entry.createdAt ?? nowIso,
      updatedAt: entry.updatedAt ?? nowIso
    };
  }
  return out;
}
function normalizePlansMap(raw) {
  if (!raw || typeof raw !== "object" || Object.keys(raw).length === 0) {
    return buildDefaultPlansMap();
  }
  const out = {};
  for (const [id, p] of Object.entries(raw)) {
    if (p && typeof p === "object") {
      out[id] = resolvePlanDefaults({ ...p, id: p.id || id });
    }
  }
  return Object.keys(out).length > 0 ? out : buildDefaultPlansMap();
}
function createDefaultCmsState() {
  return {
    blogPosts: DEFAULT_BLOG_POSTS.map((p) => ({ ...p, tags: [...p.tags] })),
    jobListings: [],
    jobApplications: [],
    partnerApplications: [],
    partners: [],
    securityReports: [],
    faqs: DEFAULT_FAQ_ITEMS.map((f) => ({ ...f })),
    guides: DEFAULT_GUIDE_ARTICLES.map((g) => ({
      ...g,
      sections: g.sections.map((s) => ({ ...s, steps: s.steps ? [...s.steps] : void 0 })),
      relatedBlogSlugs: [...g.relatedBlogSlugs]
    })),
    changelogEntries: DEFAULT_CHANGELOG_ENTRIES.map((c) => ({ ...c, items: [...c.items] })),
    legalDocuments: {
      privacy: { ...DEFAULT_LEGAL_DOCUMENTS.privacy, sections: DEFAULT_LEGAL_DOCUMENTS.privacy.sections.map((s) => ({ ...s })) },
      terms: { ...DEFAULT_LEGAL_DOCUMENTS.terms, sections: DEFAULT_LEGAL_DOCUMENTS.terms.sections.map((s) => ({ ...s })) },
      cookies: { ...DEFAULT_LEGAL_DOCUMENTS.cookies, sections: DEFAULT_LEGAL_DOCUMENTS.cookies.sections.map((s) => ({ ...s })) },
      "acceptable-use": {
        ...DEFAULT_LEGAL_DOCUMENTS["acceptable-use"],
        sections: DEFAULT_LEGAL_DOCUMENTS["acceptable-use"].sections.map((s) => ({ ...s }))
      },
      "data-processing": {
        ...DEFAULT_LEGAL_DOCUMENTS["data-processing"],
        sections: DEFAULT_LEGAL_DOCUMENTS["data-processing"].sections.map((s) => ({ ...s }))
      }
    },
    newsletterSubscribers: [],
    uploadedFiles: {}
  };
}
function normalizeCmsState(raw) {
  const base = createDefaultCmsState();
  if (!raw || typeof raw !== "object") {
    return base;
  }
  return {
    blogPosts: Array.isArray(raw.blogPosts) && raw.blogPosts.length > 0 ? raw.blogPosts : base.blogPosts,
    jobListings: Array.isArray(raw.jobListings) ? raw.jobListings : [],
    jobApplications: Array.isArray(raw.jobApplications) ? raw.jobApplications : [],
    partnerApplications: Array.isArray(raw.partnerApplications) ? raw.partnerApplications : [],
    partners: Array.isArray(raw.partners) ? raw.partners : [],
    securityReports: Array.isArray(raw.securityReports) ? raw.securityReports : [],
    faqs: Array.isArray(raw.faqs) && raw.faqs.length > 0 ? raw.faqs : base.faqs,
    guides: Array.isArray(raw.guides) && raw.guides.length > 0 ? raw.guides : base.guides,
    changelogEntries: Array.isArray(raw.changelogEntries) && raw.changelogEntries.length > 0 ? raw.changelogEntries : base.changelogEntries,
    legalDocuments: {
      privacy: raw.legalDocuments?.privacy ?? base.legalDocuments.privacy,
      terms: raw.legalDocuments?.terms ?? base.legalDocuments.terms,
      cookies: raw.legalDocuments?.cookies ?? base.legalDocuments.cookies,
      "acceptable-use": raw.legalDocuments?.["acceptable-use"] ?? base.legalDocuments["acceptable-use"],
      "data-processing": raw.legalDocuments?.["data-processing"] ?? base.legalDocuments["data-processing"]
    },
    newsletterSubscribers: Array.isArray(raw.newsletterSubscribers) ? raw.newsletterSubscribers : [],
    uploadedFiles: raw.uploadedFiles && typeof raw.uploadedFiles === "object" ? raw.uploadedFiles : {}
  };
}
function createInitialState() {
  return {
    settings: { ...DEFAULT_SYSTEM_SETTINGS },
    passcodeHash: null,
    totpSecrets: {},
    adminDirectory: {},
    suspendedUserIds: [],
    disabledUserIds: [],
    userSubscriptions: {},
    plans: buildDefaultPlansMap(),
    coupons: {},
    apiUsageLogs: [],
    processedWebhookEventIds: [],
    usageRecords: {},
    monitoredWebsites: {},
    paymentOrders: {},
    paymentTransactions: [],
    invoices: {},
    assignmentHistory: [],
    statusHistory: [],
    adminAuditLogs: [],
    adminInvites: [],
    contactSubmissions: [],
    supportTickets: [],
    ticketReplies: {},
    announcements: [],
    notificationLogs: [],
    couponRedemptions: [],
    customerMetadata: {},
    cms: createDefaultCmsState()
  };
}
function loadStateFromDisk() {
  const fallback = createInitialState();
  try {
    if (!fs2.existsSync(STATE_FILE_PATH)) {
      return fallback;
    }
    const raw = fs2.readFileSync(STATE_FILE_PATH, "utf8");
    if (!raw.trim()) return fallback;
    const parsed = JSON.parse(raw);
    return {
      settings: { ...DEFAULT_SYSTEM_SETTINGS, ...parsed.settings ?? {} },
      passcodeHash: typeof parsed.passcodeHash === "string" ? parsed.passcodeHash : null,
      totpSecrets: parsed.totpSecrets && typeof parsed.totpSecrets === "object" ? parsed.totpSecrets : {},
      adminDirectory: parsed.adminDirectory && typeof parsed.adminDirectory === "object" ? parsed.adminDirectory : {},
      suspendedUserIds: Array.isArray(parsed.suspendedUserIds) ? parsed.suspendedUserIds : [],
      disabledUserIds: Array.isArray(parsed.disabledUserIds) ? parsed.disabledUserIds : [],
      userSubscriptions: parsed.userSubscriptions && typeof parsed.userSubscriptions === "object" ? normalizeLegacySubscriptionMap(parsed.userSubscriptions) : {},
      plans: normalizePlansMap(parsed.plans),
      coupons: parsed.coupons && typeof parsed.coupons === "object" ? parsed.coupons : {},
      apiUsageLogs: Array.isArray(parsed.apiUsageLogs) ? parsed.apiUsageLogs.slice(0, 500) : [],
      processedWebhookEventIds: Array.isArray(parsed.processedWebhookEventIds) ? parsed.processedWebhookEventIds.slice(-1e3) : [],
      usageRecords: parsed.usageRecords && typeof parsed.usageRecords === "object" ? parsed.usageRecords : {},
      monitoredWebsites: parsed.monitoredWebsites && typeof parsed.monitoredWebsites === "object" ? parsed.monitoredWebsites : {},
      paymentOrders: parsed.paymentOrders && typeof parsed.paymentOrders === "object" ? parsed.paymentOrders : {},
      paymentTransactions: Array.isArray(parsed.paymentTransactions) ? parsed.paymentTransactions.slice(0, 1e3) : [],
      invoices: parsed.invoices && typeof parsed.invoices === "object" ? parsed.invoices : {},
      assignmentHistory: Array.isArray(parsed.assignmentHistory) ? parsed.assignmentHistory.slice(0, 1e3) : [],
      statusHistory: Array.isArray(parsed.statusHistory) ? parsed.statusHistory.slice(0, 1e3) : [],
      adminAuditLogs: Array.isArray(parsed.adminAuditLogs) ? parsed.adminAuditLogs.slice(0, 1e3) : [],
      adminInvites: Array.isArray(parsed.adminInvites) ? parsed.adminInvites.slice(0, 200) : [],
      contactSubmissions: Array.isArray(parsed.contactSubmissions) ? parsed.contactSubmissions.slice(0, 500) : [],
      supportTickets: Array.isArray(parsed.supportTickets) ? parsed.supportTickets.slice(0, 500) : [],
      ticketReplies: parsed.ticketReplies && typeof parsed.ticketReplies === "object" ? parsed.ticketReplies : {},
      announcements: Array.isArray(parsed.announcements) ? parsed.announcements.slice(0, 200) : [],
      notificationLogs: Array.isArray(parsed.notificationLogs) ? parsed.notificationLogs.slice(0, 500) : [],
      couponRedemptions: Array.isArray(parsed.couponRedemptions) ? parsed.couponRedemptions.slice(0, 500) : [],
      customerMetadata: parsed.customerMetadata && typeof parsed.customerMetadata === "object" ? parsed.customerMetadata : {},
      cms: normalizeCmsState(parsed.cms)
    };
  } catch {
    return fallback;
  }
}
function persistRuntimeState() {
  const tmpPath = `${STATE_FILE_PATH}.tmp`;
  try {
    fs2.writeFileSync(tmpPath, JSON.stringify(runtimeState, null, 2), {
      encoding: "utf8",
      mode: 384
    });
    fs2.renameSync(tmpPath, STATE_FILE_PATH);
  } catch {
  }
}
function getRuntimeState() {
  return runtimeState;
}
function sanitizeMaintenanceSupportUrl(raw) {
  if (typeof raw !== "string") return void 0;
  const trimmed = raw.trim().slice(0, 300);
  if (!trimmed) return void 0;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }
  if (/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    return void 0;
  }
  return void 0;
}
function sanitizeMaintenanceServiceStatuses(raw) {
  const clean = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return clean;
  }
  for (const [key, val] of Object.entries(raw)) {
    if (!VALID_MAINTENANCE_SERVICE_KEYS.has(key)) continue;
    if (typeof val === "string" && VALID_MAINTENANCE_SERVICE_STATES.has(val)) {
      clean[key] = val;
    }
  }
  return clean;
}
function cleanOptionalText(raw) {
  if (typeof raw !== "string") return void 0;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : void 0;
}
function getPublicSystemStatus() {
  const s = runtimeState.settings;
  const progress = typeof s.maintenanceProgressPercent === "number" && Number.isFinite(s.maintenanceProgressPercent) ? Math.max(0, Math.min(100, Math.round(s.maintenanceProgressPercent))) : null;
  const heading = cleanOptionalText(s.maintenanceHeading);
  const reason = cleanOptionalText(s.maintenanceReason);
  const startAt = cleanOptionalText(s.maintenanceStartAt);
  const endAt = cleanOptionalText(s.maintenanceEndAt);
  const latestUpdate = cleanOptionalText(s.maintenanceLatestUpdate);
  const updatedAt = cleanOptionalText(s.maintenanceUpdatedAt);
  const supportUrl = sanitizeMaintenanceSupportUrl(s.maintenanceSupportUrl);
  const serviceStatuses = sanitizeMaintenanceServiceStatuses(s.maintenanceServiceStatuses);
  return {
    maintenanceMode: Boolean(s.maintenanceMode),
    ...heading ? { maintenanceHeading: heading } : {},
    maintenanceMessage: s.maintenanceMessage,
    ...reason ? { maintenanceReason: reason } : {},
    ...startAt ? { maintenanceStartAt: startAt } : {},
    ...endAt ? { maintenanceEndAt: endAt } : {},
    ...latestUpdate ? { maintenanceLatestUpdate: latestUpdate } : {},
    maintenanceProgressPercent: progress,
    maintenanceRetryLater: typeof s.maintenanceRetryLater === "boolean" ? s.maintenanceRetryLater : true,
    ...supportUrl ? { maintenanceSupportUrl: supportUrl } : {},
    maintenanceServiceStatuses: serviceStatuses,
    ...updatedAt ? { maintenanceUpdatedAt: updatedAt } : {},
    registrationEnabled: Boolean(s.registrationEnabled),
    platformName: s.platformName,
    brandTagline: s.brandTagline
  };
}
function updateSystemSettingsRuntime(patch, updatedByEmail) {
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const touchedMaintenance = Object.keys(patch).some((k) => k.startsWith("maintenance"));
  runtimeState.settings = {
    ...runtimeState.settings,
    ...patch,
    id: "global",
    ...touchedMaintenance ? { maintenanceUpdatedAt: nowIso } : {},
    updatedByEmail,
    updatedAt: nowIso
  };
  persistRuntimeState();
  return runtimeState.settings;
}
function appendApiUsageLog(entry) {
  runtimeState.apiUsageLogs.unshift(entry);
  if (runtimeState.apiUsageLogs.length > 500) {
    runtimeState.apiUsageLogs = runtimeState.apiUsageLogs.slice(0, 500);
  }
  persistRuntimeState();
}
function getApiUsageLogs(limitCount = 200) {
  return runtimeState.apiUsageLogs.slice(0, Math.max(1, Math.min(500, limitCount)));
}
function isUserSuspended(uid) {
  return runtimeState.suspendedUserIds.includes(uid);
}
function isUserDisabled(uid) {
  return runtimeState.disabledUserIds.includes(uid);
}
function getUserOperationalStatus(uid) {
  if (runtimeState.disabledUserIds.includes(uid)) return "disabled";
  if (runtimeState.suspendedUserIds.includes(uid)) return "suspended";
  return "active";
}
function setUserSuspendedState(uid, suspended) {
  const set = new Set(runtimeState.suspendedUserIds);
  if (suspended) {
    set.add(uid);
  } else {
    set.delete(uid);
  }
  runtimeState.suspendedUserIds = Array.from(set);
  persistRuntimeState();
}
function setUserDisabledState(uid, disabled) {
  const set = new Set(runtimeState.disabledUserIds);
  if (disabled) {
    set.add(uid);
  } else {
    set.delete(uid);
  }
  runtimeState.disabledUserIds = Array.from(set);
  persistRuntimeState();
}
function upsertAdminDirectoryEntry(entry) {
  runtimeState.adminDirectory[entry.uid] = {
    ...entry,
    email: entry.email.toLowerCase()
  };
  persistRuntimeState();
}
function removeAdminDirectoryEntry(uid) {
  delete runtimeState.adminDirectory[uid];
  persistRuntimeState();
}
function resolveAdminRoleRecord(uid, email) {
  const normalizedEmail = (email || "").trim().toLowerCase();
  if (normalizedEmail === ROOT_SUPER_ADMIN_EMAIL) {
    const existing = runtimeState.adminDirectory[uid];
    return {
      uid,
      email: normalizedEmail,
      displayName: existing?.displayName || "Root Super Admin",
      role: "super_admin",
      status: "active",
      assignedUserIds: existing?.assignedUserIds || [],
      cmsPermissions: resolveEffectiveCmsPermissions("super_admin")
    };
  }
  const byUid = runtimeState.adminDirectory[uid];
  if (byUid && (!normalizedEmail || byUid.email.toLowerCase() === normalizedEmail)) {
    return byUid;
  }
  if (normalizedEmail) {
    const byEmail = Object.values(runtimeState.adminDirectory).find(
      (entry) => entry.email.toLowerCase() === normalizedEmail
    );
    if (byEmail) return byEmail;
  }
  return null;
}
function recordProcessedWebhookEvent(eventId) {
  if (runtimeState.processedWebhookEventIds.includes(eventId)) {
    return false;
  }
  runtimeState.processedWebhookEventIds.push(eventId);
  if (runtimeState.processedWebhookEventIds.length > 1e3) {
    runtimeState.processedWebhookEventIds = runtimeState.processedWebhookEventIds.slice(-1e3);
  }
  persistRuntimeState();
  return true;
}
var ROOT_SUPER_ADMIN_EMAIL, STATE_FILE_PATH, ALL_CMS_KEYS, VALID_CMS_KEY_SET, DEFAULT_SYSTEM_SETTINGS, runtimeState, VALID_MAINTENANCE_SERVICE_KEYS, VALID_MAINTENANCE_SERVICE_STATES;
var init_runtimeStore = __esm({
  "src/server/admin/runtimeStore.ts"() {
    init_subscriptionPlans();
    init_cmsDefaults();
    ROOT_SUPER_ADMIN_EMAIL = "sahil265064@gmail.com";
    STATE_FILE_PATH = process.env.VERCEL ? path2.join(os.tmpdir(), ".meshpilot-admin-state.json") : path2.resolve(process.cwd(), ".meshpilot-admin-state.json");
    ALL_CMS_KEYS = ALL_CMS_PERMISSIONS.map((p) => p.key);
    VALID_CMS_KEY_SET = new Set(ALL_CMS_KEYS);
    DEFAULT_SYSTEM_SETTINGS = {
      id: "global",
      platformName: "MeshPilot",
      supportEmail: "support@meshpilot.io",
      brandTagline: "Monitor. Secure. Optimize.",
      registrationEnabled: true,
      maintenanceMode: false,
      maintenanceHeading: "",
      maintenanceMessage: "MeshPilot is currently undergoing scheduled maintenance. We are improving our infrastructure and services to deliver a faster, more reliable experience.",
      maintenanceReason: "",
      maintenanceStartAt: "",
      maintenanceEndAt: "",
      maintenanceLatestUpdate: "",
      maintenanceProgressPercent: null,
      maintenanceRetryLater: true,
      maintenanceSupportUrl: "/contact",
      maintenanceServiceStatuses: {},
      maintenanceUpdatedAt: "",
      enforceEmailVerification: true,
      requireAdmin2FA: false,
      sessionTimeoutMinutes: 120,
      maxFailedLogins: 5,
      defaultApiTimeoutMs: 3e4,
      reportRetentionDays: 90,
      defaultReportFormats: ["pdf", "csv", "json"],
      emailAlertsEnabled: true,
      downtimeAlertsEnabled: true,
      tlsExpiryWarningDays: 14,
      dnsChangeAlertsEnabled: true,
      brokenLinkAlertsEnabled: true,
      scanFailureAlertsEnabled: true,
      scheduledScanAlertsEnabled: true
    };
    runtimeState = loadStateFromDisk();
    VALID_MAINTENANCE_SERVICE_KEYS = /* @__PURE__ */ new Set([
      "platform",
      "dashboard",
      "auth",
      "monitoring",
      "tools",
      "reports"
    ]);
    VALID_MAINTENANCE_SERVICE_STATES = /* @__PURE__ */ new Set([
      "operational",
      "degraded",
      "maintenance",
      "outage"
    ]);
  }
});

// src/server/subscriptions/subscriptionService.ts
import crypto2 from "node:crypto";
function getCurrentBillingPeriodKey(date = /* @__PURE__ */ new Date()) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}
function emptyPerToolScans() {
  return {
    dns: 0,
    status: 0,
    redirect: 0,
    brokenlink: 0,
    openport: 0,
    tls: 0,
    ping: 0,
    loadtime: 0
  };
}
function getOrCreateUsageRecord(uid, periodKey = getCurrentBillingPeriodKey()) {
  const state = getRuntimeState();
  const key = `${uid}:${periodKey}`;
  const existing = state.usageRecords[key];
  if (existing) {
    return {
      ...existing,
      perToolScans: { ...emptyPerToolScans(), ...existing.perToolScans ?? {} }
    };
  }
  const created = {
    id: key,
    userId: uid,
    periodKey,
    totalScans: 0,
    perToolScans: emptyPerToolScans(),
    reportsGenerated: 0,
    apiRequests: 0,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  state.usageRecords[key] = created;
  return created;
}
function getAllServerPlans() {
  const state = getRuntimeState();
  const values = Object.values(state.plans);
  if (values.length === 0) {
    for (const def of DEFAULT_PRICING_PLANS) {
      state.plans[def.id] = resolvePlanDefaults(def);
    }
    persistRuntimeState();
  }
  return Object.values(state.plans).map((p) => resolvePlanDefaults(p)).sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99));
}
function getActiveServerPlans() {
  return getAllServerPlans().filter(
    (p) => p.active !== false && p.status !== "disabled" && p.status !== "archived"
  );
}
function getServerPlanById(planId) {
  const state = getRuntimeState();
  const found = state.plans[planId];
  if (found) return resolvePlanDefaults(found);
  const def = DEFAULT_PRICING_PLANS.find((p) => p.id === planId);
  return def ? resolvePlanDefaults(def) : null;
}
function upsertServerPlan(input) {
  const state = getRuntimeState();
  const existing = state.plans[input.id];
  const merged = resolvePlanDefaults({
    ...existing ?? {},
    ...input,
    id: input.id.trim(),
    active: input.status !== void 0 ? input.status === "active" : input.active !== void 0 ? Boolean(input.active) : existing?.active ?? true,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  });
  state.plans[merged.id] = merged;
  persistRuntimeState();
  return merged;
}
function deleteServerPlan(planId) {
  if (planId === "plan_free") {
    throw new SubscriptionPolicyError("The default Free plan cannot be deleted.", 400, "PROTECTED_PLAN");
  }
  const state = getRuntimeState();
  if (!state.plans[planId]) return false;
  delete state.plans[planId];
  persistRuntimeState();
  return true;
}
function appendStatusHistory(entry) {
  const state = getRuntimeState();
  state.statusHistory.unshift({
    id: `sth_${Date.now()}_${crypto2.randomBytes(4).toString("hex")}`,
    ...entry,
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  });
  if (state.statusHistory.length > 1e3) {
    state.statusHistory = state.statusHistory.slice(0, 1e3);
  }
}
function appendServerAuditLog(entry) {
  const state = getRuntimeState();
  state.adminAuditLogs.unshift({
    id: `audit_${Date.now()}_${crypto2.randomBytes(4).toString("hex")}`,
    ...entry,
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  });
  if (state.adminAuditLogs.length > 1e3) {
    state.adminAuditLogs = state.adminAuditLogs.slice(0, 1e3);
  }
}
function migrateUserBillingAndSubscriptionRecords(fromUid, toUid, userEmail = "") {
  const cleanFrom = fromUid.trim();
  const cleanTo = toUid.trim();
  if (!cleanFrom || !cleanTo || cleanFrom === cleanTo) return false;
  const state = getRuntimeState();
  const cleanEmail = userEmail.trim().toLowerCase();
  let mutated = false;
  const oldSub = state.userSubscriptions[cleanFrom];
  const newSub = state.userSubscriptions[cleanTo];
  if (oldSub) {
    const oldIsNonDefault = oldSub.planId !== "plan_free" || oldSub.source !== "free_default";
    const newIsDefault = !newSub || newSub.planId === "plan_free" && newSub.source === "free_default";
    if (oldIsNonDefault && newIsDefault) {
      state.userSubscriptions[cleanTo] = {
        ...oldSub,
        id: `sub_${cleanTo}`,
        userId: cleanTo,
        userEmail: cleanEmail || oldSub.userEmail,
        updatedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      mutated = true;
    } else if (newSub && !newSub.userEmail && (cleanEmail || oldSub.userEmail)) {
      newSub.userEmail = cleanEmail || oldSub.userEmail;
      mutated = true;
    }
    delete state.userSubscriptions[cleanFrom];
    mutated = true;
  }
  for (const [key, usage] of Object.entries(state.usageRecords)) {
    if (usage.userId !== cleanFrom && !key.startsWith(`${cleanFrom}:`)) continue;
    const targetKey = `${cleanTo}:${usage.periodKey}`;
    const existingUsage = state.usageRecords[targetKey];
    if (!existingUsage) {
      state.usageRecords[targetKey] = {
        ...usage,
        id: targetKey,
        userId: cleanTo
      };
    } else {
      const mergedTools = emptyPerToolScans();
      for (const tool of ALL_SCAN_TOOLS) {
        mergedTools[tool] = (existingUsage.perToolScans?.[tool] ?? 0) + (usage.perToolScans?.[tool] ?? 0);
      }
      state.usageRecords[targetKey] = {
        ...existingUsage,
        totalScans: existingUsage.totalScans + usage.totalScans,
        reportsGenerated: existingUsage.reportsGenerated + usage.reportsGenerated,
        apiRequests: existingUsage.apiRequests + usage.apiRequests,
        perToolScans: mergedTools,
        updatedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
    }
    delete state.usageRecords[key];
    mutated = true;
  }
  const oldSites = state.monitoredWebsites[cleanFrom];
  if (oldSites && oldSites.length > 0) {
    const currentSites = state.monitoredWebsites[cleanTo] ?? [];
    const seenDomains = new Set(currentSites.map((s) => s.domain.toLowerCase()));
    const merged = [...currentSites];
    for (const s of oldSites) {
      if (!seenDomains.has(s.domain.toLowerCase())) {
        merged.push({ ...s, userId: cleanTo, userEmail: cleanEmail || s.userEmail });
      }
    }
    state.monitoredWebsites[cleanTo] = merged;
    delete state.monitoredWebsites[cleanFrom];
    mutated = true;
  }
  for (const order of Object.values(state.paymentOrders)) {
    if (order.userId === cleanFrom) {
      order.userId = cleanTo;
      if (cleanEmail) order.userEmail = cleanEmail;
      mutated = true;
    }
  }
  for (const tx of state.paymentTransactions) {
    if (tx.userId === cleanFrom) {
      tx.userId = cleanTo;
      if (cleanEmail) tx.userEmail = cleanEmail;
      mutated = true;
    }
  }
  for (const inv of Object.values(state.invoices)) {
    if (inv.userId === cleanFrom) {
      inv.userId = cleanTo;
      if (cleanEmail) inv.userEmail = cleanEmail;
      mutated = true;
    }
  }
  for (const entry of state.assignmentHistory) {
    if (entry.userId === cleanFrom) {
      entry.userId = cleanTo;
      if (cleanEmail) entry.userEmail = cleanEmail;
      mutated = true;
    }
  }
  for (const entry of state.statusHistory) {
    if (entry.userId === cleanFrom) {
      entry.userId = cleanTo;
      if (cleanEmail) entry.userEmail = cleanEmail;
      mutated = true;
    }
  }
  for (const ticket of state.supportTickets) {
    if (ticket.userId === cleanFrom) {
      ticket.userId = cleanTo;
      if (cleanEmail) ticket.userEmail = cleanEmail;
      mutated = true;
    }
  }
  if (state.customerMetadata[cleanFrom]) {
    if (!state.customerMetadata[cleanTo]) {
      state.customerMetadata[cleanTo] = state.customerMetadata[cleanFrom];
    }
    delete state.customerMetadata[cleanFrom];
    mutated = true;
  }
  if (state.suspendedUserIds.includes(cleanFrom)) {
    state.suspendedUserIds = Array.from(
      /* @__PURE__ */ new Set([...state.suspendedUserIds.filter((id) => id !== cleanFrom), cleanTo])
    );
    mutated = true;
  }
  if (state.disabledUserIds.includes(cleanFrom)) {
    state.disabledUserIds = Array.from(
      /* @__PURE__ */ new Set([...state.disabledUserIds.filter((id) => id !== cleanFrom), cleanTo])
    );
    mutated = true;
  }
  if (mutated) {
    persistRuntimeState();
  }
  return mutated;
}
function ensureUserSubscription(uid, userEmail = "") {
  const state = getRuntimeState();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const cleanEmail = userEmail.trim().toLowerCase();
  let sub = state.userSubscriptions[uid];
  if (cleanEmail) {
    const emailMatchEntry = Object.entries(state.userSubscriptions).find(
      ([otherUid, rec]) => otherUid !== uid && rec.userEmail.trim().toLowerCase() === cleanEmail && (!sub || sub.planId === "plan_free" && sub.source === "free_default" && (rec.planId !== "plan_free" || rec.source !== "free_default"))
    );
    if (emailMatchEntry) {
      migrateUserBillingAndSubscriptionRecords(emailMatchEntry[0], uid, cleanEmail);
      sub = state.userSubscriptions[uid];
    }
  }
  if (!sub) {
    const freePlan = getServerPlanById("plan_free") ?? resolvePlanDefaults(DEFAULT_PRICING_PLANS[0]);
    sub = {
      id: `sub_${uid}`,
      userId: uid,
      userEmail: cleanEmail,
      planId: freePlan.id,
      planName: freePlan.name,
      billingCycle: "manual",
      status: "free",
      source: "free_default",
      startDate: nowIso,
      expiryDate: "",
      renewalDate: "",
      autoRenew: false,
      createdAt: nowIso,
      updatedAt: nowIso
    };
    state.userSubscriptions[uid] = sub;
    appendStatusHistory({
      userId: uid,
      userEmail: cleanEmail,
      fromStatus: null,
      toStatus: "free",
      planId: freePlan.id,
      planName: freePlan.name,
      source: "free_default",
      actorType: "system",
      reason: "Default Free plan provisioned on account creation."
    });
    persistRuntimeState();
    return sub;
  }
  let mutated = false;
  if (cleanEmail && sub.userEmail !== cleanEmail) {
    sub.userEmail = cleanEmail;
    mutated = true;
  }
  sub.status = normalizeSubscriptionStatus(sub.status, sub.planId);
  sub.source = normalizeSubscriptionSource(sub.source, sub.planId);
  if (!sub.expiryDate && sub.renewalDate) {
    sub.expiryDate = sub.renewalDate;
    mutated = true;
  }
  if (!sub.renewalDate && sub.expiryDate) {
    sub.renewalDate = sub.expiryDate;
    mutated = true;
  }
  const expiryRaw = sub.expiryDate || sub.renewalDate;
  if (sub.status === "active" && expiryRaw) {
    const expMs = Date.parse(expiryRaw);
    if (Number.isFinite(expMs) && expMs <= nowMs) {
      const prevStatus = sub.status;
      sub.status = "expired";
      sub.autoRenew = false;
      sub.updatedAt = nowIso;
      appendStatusHistory({
        userId: uid,
        userEmail: sub.userEmail || cleanEmail,
        fromStatus: prevStatus,
        toStatus: "expired",
        planId: sub.planId,
        planName: sub.planName,
        source: sub.source ?? "free_default",
        actorType: "system",
        reason: `Subscription expired automatically at ${expiryRaw}.`
      });
      mutated = true;
    }
  }
  if (mutated) {
    persistRuntimeState();
  }
  return sub;
}
function getRazorpayPublicConfig() {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim() || null;
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim() || null;
  return {
    configured: Boolean(keyId && keySecret),
    keyId
  };
}
function resolveEntitlementSnapshot(uid, userEmail = "") {
  const sub = ensureUserSubscription(uid, userEmail);
  const state = getRuntimeState();
  const accountStatus = getUserOperationalStatus(uid);
  const rawPlan = getServerPlanById(sub.planId) ?? getServerPlanById("plan_free") ?? resolvePlanDefaults(DEFAULT_PRICING_PLANS[0]);
  const plan = resolvePlanDefaults(rawPlan);
  const usage = getOrCreateUsageRecord(uid);
  const badge = getPremiumBadgeInfo({
    subscription: sub,
    plan,
    accountStatus
  });
  const isStatusOperational = accountStatus === "active" && (sub.status === "active" || sub.status === "free");
  const isPremiumActive = Boolean(badge);
  const expiryRaw = sub.expiryDate || sub.renewalDate;
  let daysRemaining = null;
  if (expiryRaw && Number.isFinite(Date.parse(expiryRaw))) {
    const diffMs = Date.parse(expiryRaw) - Date.now();
    daysRemaining = Math.max(0, Math.ceil(diffMs / (24 * 60 * 60 * 1e3)));
  }
  const toolsAllowed = isStatusOperational ? getAllowedToolIdsForPlan(plan) : [];
  const perToolLimits = {
    dns: plan.perToolScanLimits?.dns ?? plan.monthlyScanLimit,
    status: plan.perToolScanLimits?.status ?? plan.monthlyScanLimit,
    redirect: plan.perToolScanLimits?.redirect ?? plan.monthlyScanLimit,
    brokenlink: plan.perToolScanLimits?.brokenlink ?? plan.monthlyScanLimit,
    openport: plan.perToolScanLimits?.openport ?? plan.monthlyScanLimit,
    tls: plan.perToolScanLimits?.tls ?? plan.monthlyScanLimit,
    ping: plan.perToolScanLimits?.ping ?? plan.monthlyScanLimit,
    loadtime: plan.perToolScanLimits?.loadtime ?? plan.monthlyScanLimit
  };
  const monitoredSites = state.monitoredWebsites[uid] ?? [];
  const rz = getRazorpayPublicConfig();
  const recentPayments = state.paymentTransactions.filter((p) => p.userId === uid).slice(0, 50);
  const invoices = Object.values(state.invoices).filter((inv) => inv.userId === uid).sort((a, b) => Date.parse(b.issuedAt) - Date.parse(a.issuedAt));
  const statusHistory = state.statusHistory.filter((s) => s.userId === uid).slice(0, 50);
  const assignmentHistory = state.assignmentHistory.filter((a) => a.userId === uid).slice(0, 50);
  return {
    subscription: sub,
    plan,
    badge,
    accountStatus,
    isPremiumActive,
    daysRemaining,
    usage,
    monitoredWebsitesCount: monitoredSites.length,
    toolsAllowed,
    features: {
      advancedAnalysisEnabled: isStatusOperational && Boolean(plan.advancedAnalysisEnabled),
      historicalComparisonEnabled: isStatusOperational && Boolean(plan.historicalComparisonEnabled),
      reportsCenterEnabled: isStatusOperational && Boolean(plan.reportsCenterEnabled),
      monitoringEnabled: isStatusOperational && Boolean(plan.monitoringEnabled),
      apiAccessEnabled: isStatusOperational && Boolean(plan.apiAccessEnabled),
      allowedReportFormats: isStatusOperational ? plan.allowedReportFormats ?? [] : [],
      scanHistoryDays: plan.scanHistoryDays,
      reportRetentionDays: plan.reportRetentionDays ?? plan.scanHistoryDays,
      reportGenerationLimit: plan.reportGenerationLimit ?? 0,
      monthlyScanLimit: plan.monthlyScanLimit,
      monitoredWebsitesLimit: plan.monitoredWebsitesLimit,
      perToolScanLimits: perToolLimits,
      apiRequestLimit: plan.apiRequestLimit ?? 0,
      teamMembersLimit: plan.teamMembersLimit ?? 1
    },
    razorpayConfigured: rz.configured,
    razorpayKeyId: rz.keyId,
    recentPayments,
    invoices,
    statusHistory,
    assignmentHistory
  };
}
function assertAccountAndSubscriptionActive(uid, email = "") {
  const accountStatus = getUserOperationalStatus(uid);
  if (accountStatus === "suspended") {
    throw new SubscriptionPolicyError("Account suspended.", 403, "ACCOUNT_SUSPENDED");
  }
  if (accountStatus === "disabled") {
    throw new SubscriptionPolicyError("Account disabled.", 403, "ACCOUNT_DISABLED");
  }
  const sub = ensureUserSubscription(uid, email);
  if (sub.status === "suspended") {
    throw new SubscriptionPolicyError(
      "Your subscription is suspended. Contact an administrator.",
      403,
      "SUBSCRIPTION_SUSPENDED"
    );
  }
  if (sub.status === "expired") {
    throw new SubscriptionPolicyError(
      "Your subscription has expired. Renew or upgrade your plan to regain access.",
      403,
      "SUBSCRIPTION_EXPIRED"
    );
  }
  if (sub.status === "cancelled") {
    throw new SubscriptionPolicyError(
      "Your subscription is cancelled. Reactivate or select a plan to continue.",
      403,
      "SUBSCRIPTION_CANCELLED"
    );
  }
  if (sub.status === "pending_payment" || sub.status === "payment_failed") {
    throw new SubscriptionPolicyError(
      `Subscription is ${sub.status.replace("_", " ")}. Complete payment verification or switch back to Free plan.`,
      403,
      "PAYMENT_REQUIRED"
    );
  }
  const plan = getServerPlanById(sub.planId);
  if (!plan || plan.active === false || plan.status === "disabled" || plan.status === "archived") {
    throw new SubscriptionPolicyError(
      "Your assigned plan is currently inactive. Contact support or switch plans.",
      403,
      "PLAN_INACTIVE"
    );
  }
  return { sub, plan };
}
function reserveScanQuota(uid, email, tool) {
  const { plan } = assertAccountAndSubscriptionActive(uid, email || "");
  const allowedTools = getAllowedToolIdsForPlan(plan);
  const toolTitle = TOOL_ID_TO_NAME[tool];
  if (!allowedTools.includes(tool)) {
    throw new SubscriptionPolicyError(
      `Your active "${plan.name}" plan does not include ${toolTitle}. Upgrade to unlock this scanner.`,
      403,
      "TOOL_LOCKED"
    );
  }
  const periodKey = getCurrentBillingPeriodKey();
  const usage = getOrCreateUsageRecord(uid, periodKey);
  const userPeriodKey = `${uid}:${periodKey}`;
  const toolPeriodKey = `${uid}:${periodKey}:${tool}`;
  const inFlightTotal = inFlightTotalByUserPeriod.get(userPeriodKey) ?? 0;
  const inFlightTool = inFlightToolByUserPeriod.get(toolPeriodKey) ?? 0;
  if (usage.totalScans + inFlightTotal >= plan.monthlyScanLimit) {
    throw new SubscriptionPolicyError(
      `Monthly scan limit reached (${usage.totalScans}/${plan.monthlyScanLimit} on ${plan.name} plan). Upgrade to run additional scans.`,
      403,
      "MONTHLY_SCAN_LIMIT_REACHED"
    );
  }
  const perToolLimit = plan.perToolScanLimits?.[tool];
  if (typeof perToolLimit === "number") {
    if (perToolLimit <= 0) {
      throw new SubscriptionPolicyError(
        `${toolTitle} is restricted on the "${plan.name}" plan. Upgrade to unlock.`,
        403,
        "TOOL_LIMIT_ZERO"
      );
    }
    const usedForTool = usage.perToolScans[tool] ?? 0;
    if (usedForTool + inFlightTool >= perToolLimit) {
      throw new SubscriptionPolicyError(
        `Monthly ${toolTitle} limit reached (${usedForTool}/${perToolLimit} on ${plan.name} plan).`,
        403,
        "TOOL_SCAN_LIMIT_REACHED"
      );
    }
  }
  inFlightTotalByUserPeriod.set(userPeriodKey, inFlightTotal + 1);
  inFlightToolByUserPeriod.set(toolPeriodKey, inFlightTool + 1);
  return {
    uid,
    tool,
    periodKey,
    released: false,
    committed: false
  };
}
function commitScanReservation(reservation) {
  if (reservation.committed || reservation.released) return;
  reservation.committed = true;
  const userPeriodKey = `${reservation.uid}:${reservation.periodKey}`;
  const toolPeriodKey = `${reservation.uid}:${reservation.periodKey}:${reservation.tool}`;
  const totalInFlight = inFlightTotalByUserPeriod.get(userPeriodKey) ?? 0;
  if (totalInFlight <= 1) inFlightTotalByUserPeriod.delete(userPeriodKey);
  else inFlightTotalByUserPeriod.set(userPeriodKey, totalInFlight - 1);
  const toolInFlight = inFlightToolByUserPeriod.get(toolPeriodKey) ?? 0;
  if (toolInFlight <= 1) inFlightToolByUserPeriod.delete(toolPeriodKey);
  else inFlightToolByUserPeriod.set(toolPeriodKey, toolInFlight - 1);
  const usage = getOrCreateUsageRecord(reservation.uid, reservation.periodKey);
  usage.totalScans += 1;
  usage.perToolScans[reservation.tool] = (usage.perToolScans[reservation.tool] ?? 0) + 1;
  usage.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
  getRuntimeState().usageRecords[usage.id] = usage;
  persistRuntimeState();
}
function releaseScanReservation(reservation) {
  if (reservation.committed || reservation.released) return;
  reservation.released = true;
  const userPeriodKey = `${reservation.uid}:${reservation.periodKey}`;
  const toolPeriodKey = `${reservation.uid}:${reservation.periodKey}:${reservation.tool}`;
  const totalInFlight = inFlightTotalByUserPeriod.get(userPeriodKey) ?? 0;
  if (totalInFlight <= 1) inFlightTotalByUserPeriod.delete(userPeriodKey);
  else inFlightTotalByUserPeriod.set(userPeriodKey, totalInFlight - 1);
  const toolInFlight = inFlightToolByUserPeriod.get(toolPeriodKey) ?? 0;
  if (toolInFlight <= 1) inFlightToolByUserPeriod.delete(toolPeriodKey);
  else inFlightToolByUserPeriod.set(toolPeriodKey, toolInFlight - 1);
}
function assertAndConsumeReportQuota(uid, email, format) {
  const { plan } = assertAccountAndSubscriptionActive(uid, email || "");
  if (!plan.reportsCenterEnabled) {
    throw new SubscriptionPolicyError(
      `Report exports are not included in the "${plan.name}" plan. Upgrade to Starter or higher.`,
      403,
      "REPORTS_LOCKED"
    );
  }
  const allowedFormats = plan.allowedReportFormats ?? [];
  if (!allowedFormats.includes(format)) {
    throw new SubscriptionPolicyError(
      `${format.toUpperCase()} report export is not permitted on the "${plan.name}" plan.`,
      403,
      "REPORT_FORMAT_LOCKED"
    );
  }
  const limit = plan.reportGenerationLimit ?? 0;
  const usage = getOrCreateUsageRecord(uid);
  if (usage.reportsGenerated >= limit) {
    throw new SubscriptionPolicyError(
      `Monthly report generation limit reached (${usage.reportsGenerated}/${limit} on ${plan.name} plan).`,
      403,
      "REPORT_LIMIT_REACHED"
    );
  }
  usage.reportsGenerated += 1;
  usage.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
  getRuntimeState().usageRecords[usage.id] = usage;
  persistRuntimeState();
  return usage;
}
function assertAiAnalysisAccess(uid, email) {
  const { plan } = assertAccountAndSubscriptionActive(uid, email || "");
  if (!plan.advancedAnalysisEnabled) {
    throw new SubscriptionPolicyError(
      `AI security posture analysis requires a Pro, Business, or Agency subscription (current: ${plan.name}).`,
      403,
      "AI_ANALYSIS_LOCKED"
    );
  }
  return plan;
}
function assertHistoricalComparisonAccess(uid, email) {
  const { plan } = assertAccountAndSubscriptionActive(uid, email || "");
  if (!plan.historicalComparisonEnabled) {
    throw new SubscriptionPolicyError(
      `Historical scan comparison is not available on the "${plan.name}" plan. Upgrade to unlock comparison analytics.`,
      403,
      "COMPARISON_LOCKED"
    );
  }
  return plan;
}
function listMonitoredWebsitesForUser(uid) {
  const list = getRuntimeState().monitoredWebsites[uid] ?? [];
  return [...list];
}
function addMonitoredWebsiteForUser(params) {
  const { plan } = assertAccountAndSubscriptionActive(params.uid, params.userEmail || "");
  if (!plan.monitoringEnabled || plan.monitoredWebsitesLimit <= 0) {
    throw new SubscriptionPolicyError(
      `Website monitoring is not included in the "${plan.name}" plan. Upgrade to add monitored targets.`,
      403,
      "MONITORING_LOCKED"
    );
  }
  const state = getRuntimeState();
  const current = state.monitoredWebsites[params.uid] ?? [];
  if (current.length >= plan.monitoredWebsitesLimit) {
    throw new SubscriptionPolicyError(
      `Monitored websites limit reached (${current.length}/${plan.monitoredWebsitesLimit} on ${plan.name} plan).`,
      403,
      "MONITORING_LIMIT_REACHED"
    );
  }
  const cleanDomain = params.domain.trim().replace(/^https?:\/\//i, "").split("/")[0].toLowerCase().slice(0, 255);
  if (!cleanDomain || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(cleanDomain)) {
    throw new SubscriptionPolicyError("Enter a valid domain name (e.g. example.com).", 400, "INVALID_DOMAIN");
  }
  if (current.some((w) => w.domain === cleanDomain)) {
    throw new SubscriptionPolicyError(
      `${cleanDomain} is already registered in your monitored websites list.`,
      409,
      "DUPLICATE_DOMAIN"
    );
  }
  const allowed = new Set(getAllowedToolIdsForPlan(plan));
  const requestedTools = (params.associatedTools ?? ["status", "tls", "dns"]).filter(
    (t) => ALL_SCAN_TOOLS.includes(t) && allowed.has(t)
  );
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const record = {
    id: `site_${Date.now()}_${crypto2.randomBytes(4).toString("hex")}`,
    userId: params.uid,
    userEmail: params.userEmail,
    domain: cleanDomain,
    label: (params.label || cleanDomain).trim().slice(0, 120),
    status: "active",
    scheduleFrequency: params.scheduleFrequency,
    associatedTools: requestedTools.length > 0 ? requestedTools : ["status"],
    lastHealthStatus: "unknown",
    createdAt: nowIso,
    updatedAt: nowIso
  };
  state.monitoredWebsites[params.uid] = [record, ...current];
  persistRuntimeState();
  return record;
}
function removeMonitoredWebsiteForUser(uid, siteId) {
  const state = getRuntimeState();
  const current = state.monitoredWebsites[uid] ?? [];
  const next = current.filter((w) => w.id !== siteId);
  if (next.length === current.length) return false;
  state.monitoredWebsites[uid] = next;
  persistRuntimeState();
  return true;
}
function assignSubscriptionByAdmin(params) {
  if (params.actorRole === "admin") {
    const adminRec = resolveAdminRoleRecord(params.actorUid, params.actorEmail);
    if (!adminRec || !adminRec.assignedUserIds.includes(params.targetUserId)) {
      throw new SubscriptionPolicyError(
        "Admins may only assign or manage subscriptions for their assigned users.",
        403,
        "ADMIN_SCOPE_DENIED"
      );
    }
  }
  const plan = getServerPlanById(params.planId);
  if (!plan) {
    throw new SubscriptionPolicyError(`Plan "${params.planId}" does not exist.`, 400, "INVALID_PLAN");
  }
  const reason = params.reason.trim();
  if (!reason) {
    throw new SubscriptionPolicyError("Assignment reason is required.", 400, "REASON_REQUIRED");
  }
  const existing = ensureUserSubscription(params.targetUserId, params.targetUserEmail || "");
  const prevPlanId = existing.planId;
  const prevPlanName = existing.planName;
  const prevStatus = existing.status;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const durationDays = params.billingCycle === "annual" ? 365 : plan.planDurationDays || 30;
  let nextStartDate = existing.startDate || nowIso;
  if (params.startDate && Number.isFinite(Date.parse(params.startDate))) {
    nextStartDate = new Date(Date.parse(params.startDate)).toISOString();
  } else if (params.actionType === "assign" || params.actionType === "upgrade" || params.actionType === "downgrade" || params.actionType === "reactivate") {
    nextStartDate = nowIso;
  }
  let nextExpiryDate = existing.expiryDate || existing.renewalDate || "";
  if (params.actionType === "extend") {
    const extraDays = Math.max(1, Math.min(3650, Math.round(params.extendDays || durationDays)));
    const baseMs = nextExpiryDate && Number.isFinite(Date.parse(nextExpiryDate)) && Date.parse(nextExpiryDate) > nowMs ? Date.parse(nextExpiryDate) : nowMs;
    nextExpiryDate = new Date(baseMs + extraDays * 24 * 60 * 60 * 1e3).toISOString();
  } else if (params.expiryDate && Number.isFinite(Date.parse(params.expiryDate))) {
    nextExpiryDate = new Date(Date.parse(params.expiryDate)).toISOString();
  } else if (plan.id === "plan_free" && params.actionType === "downgrade") {
    nextExpiryDate = "";
  } else if (params.actionType === "assign" || params.actionType === "upgrade" || params.actionType === "downgrade" || params.actionType === "reactivate") {
    const startMs = Date.parse(nextStartDate) || nowMs;
    nextExpiryDate = new Date(startMs + durationDays * 24 * 60 * 60 * 1e3).toISOString();
  }
  let nextStatus;
  if (params.status) {
    nextStatus = normalizeSubscriptionStatus(params.status, plan.id);
  } else if (params.actionType === "suspend") {
    nextStatus = "suspended";
  } else if (params.actionType === "cancel") {
    nextStatus = "cancelled";
  } else if (plan.id === "plan_free") {
    nextStatus = "free";
  } else {
    nextStatus = "active";
  }
  if (nextStatus === "active" && nextExpiryDate && Date.parse(nextExpiryDate) <= nowMs) {
    nextStatus = "expired";
  }
  const nextSource = plan.id === "plan_free" && nextStatus === "free" ? "free_default" : "admin_assigned";
  const state = getRuntimeState();
  const cleanTargetEmail = (params.targetUserEmail || existing.userEmail || "").trim().toLowerCase();
  if (cleanTargetEmail) {
    for (const [otherUid, rec] of Object.entries(state.userSubscriptions)) {
      if (otherUid !== params.targetUserId && rec.userEmail.trim().toLowerCase() === cleanTargetEmail) {
        delete state.userSubscriptions[otherUid];
      }
    }
  }
  const updated = {
    ...existing,
    userId: params.targetUserId,
    userEmail: cleanTargetEmail,
    planId: plan.id,
    planName: plan.name,
    billingCycle: params.billingCycle || existing.billingCycle || "manual",
    status: nextStatus,
    source: nextSource,
    startDate: nextStartDate,
    expiryDate: nextExpiryDate,
    renewalDate: nextExpiryDate,
    autoRenew: typeof params.autoRenew === "boolean" ? params.autoRenew : nextStatus === "cancelled" || nextStatus === "suspended" ? false : existing.autoRenew,
    assignedByAdminUid: params.actorUid,
    assignedByAdminEmail: params.actorEmail,
    assignmentDate: nowIso,
    assignmentReason: reason.slice(0, 500),
    adminNotes: params.adminNotes !== void 0 ? params.adminNotes.trim().slice(0, 1e3) : existing.adminNotes,
    notes: params.adminNotes !== void 0 ? params.adminNotes.trim().slice(0, 1e3) : existing.notes,
    updatedByEmail: params.actorEmail,
    updatedAt: nowIso
  };
  state.userSubscriptions[params.targetUserId] = updated;
  const assignmentEntry = {
    id: `asg_${Date.now()}_${crypto2.randomBytes(4).toString("hex")}`,
    userId: params.targetUserId,
    userEmail: updated.userEmail,
    previousPlanId: prevPlanId,
    previousPlanName: prevPlanName,
    newPlanId: plan.id,
    newPlanName: plan.name,
    previousStatus: prevStatus,
    newStatus: nextStatus,
    actionType: params.actionType,
    startDate: nextStartDate,
    expiryDate: nextExpiryDate,
    assignedByAdminUid: params.actorUid,
    assignedByAdminEmail: params.actorEmail,
    reason: reason.slice(0, 500),
    adminNotes: params.adminNotes?.trim().slice(0, 1e3),
    createdAt: nowIso
  };
  state.assignmentHistory.unshift(assignmentEntry);
  if (state.assignmentHistory.length > 1e3) {
    state.assignmentHistory = state.assignmentHistory.slice(0, 1e3);
  }
  appendStatusHistory({
    userId: params.targetUserId,
    userEmail: updated.userEmail,
    fromStatus: prevStatus,
    toStatus: nextStatus,
    planId: plan.id,
    planName: plan.name,
    source: nextSource,
    actorType: "admin",
    actorEmail: params.actorEmail,
    reason: `${params.actionType}: ${reason}`
  });
  appendServerAuditLog({
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    actorRole: params.actorRole,
    action: `subscription.${params.actionType}`,
    targetType: "subscription",
    targetId: updated.id,
    summary: `${params.actionType.toUpperCase()} ${updated.userEmail || params.targetUserId} -> ${plan.name} (${nextStatus}) by ${params.actorEmail}. Reason: ${reason}`,
    metadata: {
      targetUserId: params.targetUserId,
      previousPlanId: prevPlanId,
      newPlanId: plan.id,
      previousStatus: prevStatus,
      newStatus: nextStatus,
      expiryDate: nextExpiryDate
    }
  });
  persistRuntimeState();
  return { subscription: updated, assignment: assignmentEntry };
}
function getRazorpayCredentials() {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim();
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
  if (!keyId || !keySecret) {
    throw new SubscriptionPolicyError(
      "Live Razorpay checkout is not configured on the server (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET missing). Ask a Super Admin to configure payment credentials or assign a plan.",
      503,
      "RAZORPAY_UNCONFIGURED"
    );
  }
  return { keyId, keySecret };
}
function calculateCouponDiscount(couponCode, planId, baseAmountInr) {
  const code = (couponCode || "").trim().toUpperCase();
  if (!code) return { discountInr: 0 };
  const state = getRuntimeState();
  const coupon = Object.values(state.coupons).find((c) => c.code.toUpperCase() === code);
  if (!coupon) {
    throw new SubscriptionPolicyError("Coupon code not found.", 400, "INVALID_COUPON");
  }
  if (!coupon.active) {
    throw new SubscriptionPolicyError("Coupon code is currently inactive.", 400, "INVALID_COUPON");
  }
  if (coupon.expiresAt && Date.parse(coupon.expiresAt) < Date.now()) {
    throw new SubscriptionPolicyError("Coupon code has expired.", 400, "INVALID_COUPON");
  }
  if (coupon.redemptionCount >= coupon.maxRedemptions) {
    throw new SubscriptionPolicyError("Coupon redemption limit reached.", 400, "INVALID_COUPON");
  }
  if (coupon.applicablePlanIds.length > 0 && !coupon.applicablePlanIds.includes(planId)) {
    throw new SubscriptionPolicyError("Coupon is not valid for this plan.", 400, "INVALID_COUPON");
  }
  if (baseAmountInr < coupon.minPurchaseInr) {
    throw new SubscriptionPolicyError(
      `Minimum purchase of \u20B9${coupon.minPurchaseInr} required for this coupon.`,
      400,
      "INVALID_COUPON"
    );
  }
  const discountInr = coupon.discountType === "percentage" ? Math.round(baseAmountInr * coupon.discountValue / 100) : Math.min(baseAmountInr, coupon.discountValue);
  return {
    couponId: coupon.id,
    cleanCode: coupon.code,
    discountInr: Math.max(0, Math.min(baseAmountInr - 1, discountInr))
  };
}
async function createRazorpayOrderForUser(params) {
  const { keyId, keySecret } = getRazorpayCredentials();
  const accountStatus = getUserOperationalStatus(params.uid);
  if (accountStatus !== "active") {
    throw new SubscriptionPolicyError("Account is not active.", 403, "ACCOUNT_RESTRICTED");
  }
  const plan = getServerPlanById(params.planId);
  if (!plan || !plan.active || plan.status === "disabled" || plan.status === "archived") {
    throw new SubscriptionPolicyError("Selected subscription plan is not available.", 400, "INVALID_PLAN");
  }
  const baseAmountInr = params.billingCycle === "annual" ? plan.annualPriceInr * 12 : plan.monthlyPriceInr;
  if (baseAmountInr <= 0 || plan.id === "plan_free") {
    throw new SubscriptionPolicyError(
      "Paid checkout is only applicable to paid subscription plans.",
      400,
      "FREE_PLAN_NO_CHECKOUT"
    );
  }
  const { cleanCode, discountInr } = calculateCouponDiscount(
    params.couponCode,
    plan.id,
    baseAmountInr
  );
  const finalAmountInr = Math.max(1, baseAmountInr - discountInr);
  const amountPaise = Math.round(finalAmountInr * 100);
  const receipt = `mp_${params.uid.slice(0, 10)}_${Date.now()}`.slice(0, 40);
  const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`;
  const rzRes = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: authHeader
    },
    body: JSON.stringify({
      amount: amountPaise,
      currency: "INR",
      receipt,
      notes: {
        userId: params.uid,
        userEmail: params.userEmail,
        planId: plan.id,
        planName: plan.name,
        billingCycle: params.billingCycle,
        couponCode: cleanCode || ""
      }
    })
  });
  const rzBody = await rzRes.json().catch(() => ({}));
  if (!rzRes.ok || !rzBody.id) {
    logger.warn("Razorpay order creation failed", { status: rzRes.status });
    throw new SubscriptionPolicyError(
      rzBody.error?.description || "Failed to create Razorpay checkout order.",
      502,
      "RAZORPAY_ORDER_FAILED"
    );
  }
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const orderRecord = {
    id: rzBody.id,
    orderId: rzBody.id,
    userId: params.uid,
    userEmail: params.userEmail.trim().toLowerCase(),
    planId: plan.id,
    planName: plan.name,
    billingCycle: params.billingCycle,
    baseAmountInr,
    discountInr,
    finalAmountInr,
    currency: "INR",
    ...cleanCode ? { couponCode: cleanCode } : {},
    status: "created",
    createdAt: nowIso,
    updatedAt: nowIso
  };
  const state = getRuntimeState();
  state.paymentOrders[orderRecord.orderId] = orderRecord;
  const currentSub = ensureUserSubscription(params.uid, params.userEmail);
  const hasActivePaid = currentSub.status === "active" && currentSub.planId !== "plan_free" && (!currentSub.expiryDate || Date.parse(currentSub.expiryDate) > Date.now());
  if (!hasActivePaid && currentSub.status !== "suspended") {
    const prevStatus = currentSub.status;
    currentSub.status = "pending_payment";
    currentSub.lastOrderId = orderRecord.orderId;
    currentSub.updatedAt = nowIso;
    appendStatusHistory({
      userId: params.uid,
      userEmail: currentSub.userEmail,
      fromStatus: prevStatus,
      toStatus: "pending_payment",
      planId: plan.id,
      planName: plan.name,
      source: "payment",
      actorType: "user",
      actorEmail: params.userEmail,
      reason: `Initiated Razorpay checkout order ${orderRecord.orderId}.`
    });
  }
  persistRuntimeState();
  return { order: orderRecord, razorpayKeyId: keyId, amountPaise };
}
function activatePaidOrderForUser(params) {
  const state = getRuntimeState();
  const plan = getServerPlanById(params.order.planId) ?? resolvePlanDefaults(DEFAULT_PRICING_PLANS[1]);
  const existingSub = ensureUserSubscription(params.order.userId, params.order.userEmail);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const durationDays = params.order.billingCycle === "annual" ? 365 : plan.planDurationDays || 30;
  const startMs = existingSub.status === "active" && existingSub.planId === plan.id && existingSub.expiryDate && Date.parse(existingSub.expiryDate) > nowMs ? Date.parse(existingSub.expiryDate) : nowMs;
  const expiryIso = new Date(startMs + durationDays * 24 * 60 * 60 * 1e3).toISOString();
  const startIso = existingSub.status === "active" && existingSub.planId === plan.id ? existingSub.startDate : nowIso;
  const prevStatus = existingSub.status;
  const updatedSub = {
    ...existingSub,
    userId: params.order.userId,
    userEmail: params.order.userEmail,
    planId: plan.id,
    planName: plan.name,
    billingCycle: params.order.billingCycle,
    status: "active",
    source: "payment",
    startDate: startIso,
    expiryDate: expiryIso,
    renewalDate: expiryIso,
    autoRenew: true,
    lastPaymentId: params.paymentId,
    lastOrderId: params.order.orderId,
    updatedByEmail: params.order.userEmail,
    updatedAt: nowIso
  };
  state.userSubscriptions[params.order.userId] = updatedSub;
  if (params.order.couponCode) {
    const coupon = Object.values(state.coupons).find(
      (c) => c.code.toUpperCase() === params.order.couponCode.toUpperCase()
    );
    if (coupon && params.order.status !== "paid") {
      coupon.redemptionCount = (coupon.redemptionCount || 0) + 1;
      coupon.updatedAt = nowIso;
      state.couponRedemptions.unshift({
        id: `red_${Date.now()}_${crypto2.randomBytes(4).toString("hex")}`,
        couponId: coupon.id,
        code: coupon.code,
        userId: params.order.userId,
        userEmail: params.order.userEmail,
        planId: plan.id,
        discountAppliedInr: params.order.discountInr,
        transactionId: params.paymentId,
        createdAt: nowIso
      });
      if (state.couponRedemptions.length > 500) {
        state.couponRedemptions = state.couponRedemptions.slice(0, 500);
      }
    }
  }
  params.order.status = "paid";
  params.order.razorpayPaymentId = params.paymentId;
  params.order.updatedAt = nowIso;
  const existingInvoice = Object.values(state.invoices).find((i) => i.paymentId === params.paymentId);
  const invoiceNumber = existingInvoice?.invoiceNumber || `INV-${new Date(nowMs).getUTCFullYear()}${String(new Date(nowMs).getUTCMonth() + 1).padStart(
    2,
    "0"
  )}-${crypto2.randomBytes(3).toString("hex").toUpperCase()}`;
  const invoice = existingInvoice ?? {
    id: `inv_${Date.now()}_${crypto2.randomBytes(4).toString("hex")}`,
    invoiceNumber,
    userId: params.order.userId,
    userEmail: params.order.userEmail,
    orderId: params.order.orderId,
    paymentId: params.paymentId,
    planId: plan.id,
    planName: plan.name,
    billingCycle: params.order.billingCycle,
    subtotalInr: params.order.baseAmountInr,
    discountInr: params.order.discountInr,
    totalInr: params.order.finalAmountInr,
    currency: "INR",
    ...params.order.couponCode ? { couponCode: params.order.couponCode } : {},
    paymentMethod: params.paymentMethod || "razorpay",
    status: "paid",
    issuedAt: nowIso,
    periodStart: startIso,
    periodEnd: expiryIso
  };
  state.invoices[invoice.id] = invoice;
  const existingTx = state.paymentTransactions.find((p) => p.transactionId === params.paymentId);
  const payment = existingTx ?? {
    id: `pay_${Date.now()}_${crypto2.randomBytes(4).toString("hex")}`,
    userId: params.order.userId,
    userEmail: params.order.userEmail,
    subscriptionId: updatedSub.id,
    planId: plan.id,
    planName: plan.name,
    gateway: "razorpay",
    transactionId: params.paymentId,
    orderId: params.order.orderId,
    amountInr: params.order.finalAmountInr,
    currency: "INR",
    paymentMethod: params.paymentMethod || "razorpay",
    status: "captured",
    invoiceNumber: invoice.invoiceNumber,
    webhookVerified: params.webhookVerified,
    createdAt: nowIso,
    updatedAt: nowIso
  };
  if (!existingTx) {
    state.paymentTransactions.unshift(payment);
    if (state.paymentTransactions.length > 1e3) {
      state.paymentTransactions = state.paymentTransactions.slice(0, 1e3);
    }
  } else if (params.webhookVerified && !existingTx.webhookVerified) {
    existingTx.webhookVerified = true;
    existingTx.updatedAt = nowIso;
  }
  appendStatusHistory({
    userId: params.order.userId,
    userEmail: params.order.userEmail,
    fromStatus: prevStatus,
    toStatus: "active",
    planId: plan.id,
    planName: plan.name,
    source: "payment",
    actorType: params.actorType,
    actorEmail: params.order.userEmail,
    reason: `Verified Razorpay payment ${params.paymentId} (Order ${params.order.orderId}).`
  });
  persistRuntimeState();
  return { subscription: updatedSub, payment, invoice };
}
async function verifyRazorpayCheckoutPayment(params) {
  const { keyId, keySecret } = getRazorpayCredentials();
  const orderId = params.orderId.trim();
  const paymentId = params.paymentId.trim();
  const signature = params.signature.trim();
  if (!orderId || !paymentId || !signature) {
    throw new SubscriptionPolicyError(
      "razorpay_order_id, razorpay_payment_id, and razorpay_signature are required.",
      400,
      "INVALID_VERIFICATION_PAYLOAD"
    );
  }
  const state = getRuntimeState();
  const order = state.paymentOrders[orderId];
  if (!order) {
    throw new SubscriptionPolicyError("Checkout order was not found.", 404, "ORDER_NOT_FOUND");
  }
  if (order.userId !== params.uid) {
    throw new SubscriptionPolicyError(
      "Order does not belong to the authenticated account.",
      403,
      "ORDER_OWNERSHIP_MISMATCH"
    );
  }
  const replayTx = state.paymentTransactions.find((p) => p.transactionId === paymentId);
  if (replayTx && replayTx.orderId && replayTx.orderId !== orderId) {
    throw new SubscriptionPolicyError(
      "This payment ID has already been redeemed for another order.",
      409,
      "PAYMENT_REPLAY_REJECTED"
    );
  }
  const expectedSig = crypto2.createHmac("sha256", keySecret).update(`${orderId}|${paymentId}`).digest("hex");
  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto2.timingSafeEqual(sigBuf, expBuf)) {
    throw new SubscriptionPolicyError("Invalid Razorpay payment signature.", 400, "INVALID_SIGNATURE");
  }
  if (order.status === "paid" && order.razorpayPaymentId === paymentId) {
    const existingSub = ensureUserSubscription(params.uid, params.userEmail);
    const existingInv = Object.values(state.invoices).find((i) => i.paymentId === paymentId);
    const existingTx = state.paymentTransactions.find((p) => p.transactionId === paymentId);
    if (existingInv && existingTx) {
      return { subscription: existingSub, payment: existingTx, invoice: existingInv };
    }
  }
  const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`;
  const rzRes = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
    method: "GET",
    headers: { Authorization: authHeader }
  });
  if (!rzRes.ok) {
    throw new SubscriptionPolicyError(
      "Unable to verify payment status with Razorpay gateway.",
      502,
      "RAZORPAY_VERIFY_FAILED"
    );
  }
  const rzPayment = await rzRes.json().catch(() => ({}));
  if (rzPayment.id !== paymentId || rzPayment.order_id !== orderId || rzPayment.currency !== "INR" || rzPayment.amount !== Math.round(order.finalAmountInr * 100) || rzPayment.status !== "captured" && rzPayment.status !== "authorized") {
    throw new SubscriptionPolicyError(
      "Razorpay payment details did not match expected order amount, currency, or captured status.",
      400,
      "PAYMENT_MISMATCH"
    );
  }
  return activatePaidOrderForUser({
    order,
    paymentId,
    paymentMethod: rzPayment.method || "razorpay",
    webhookVerified: false,
    actorType: "payment"
  });
}
function processVerifiedRazorpayWebhookEvent(payload) {
  const eventType = typeof payload.event === "string" ? payload.event : "";
  const paymentEntity = payload.payload?.payment?.entity;
  if (!paymentEntity) {
    return { handled: false, action: "no_payment_entity" };
  }
  const state = getRuntimeState();
  const orderId = typeof paymentEntity.order_id === "string" ? paymentEntity.order_id : "";
  const paymentId = typeof paymentEntity.id === "string" ? paymentEntity.id : "";
  const amountPaise = typeof paymentEntity.amount === "number" ? paymentEntity.amount : 0;
  const method = typeof paymentEntity.method === "string" ? paymentEntity.method : "razorpay";
  const notes = paymentEntity.notes && typeof paymentEntity.notes === "object" ? paymentEntity.notes : {};
  let order = orderId ? state.paymentOrders[orderId] : void 0;
  if (!order && typeof notes.userId === "string" && typeof notes.planId === "string") {
    const plan = getServerPlanById(String(notes.planId));
    if (plan) {
      const billingCycle = notes.billingCycle === "annual" ? "annual" : "monthly";
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      const amountInr = Math.max(0, Math.round(amountPaise / 100));
      order = {
        id: orderId || `ord_wh_${Date.now()}`,
        orderId: orderId || `ord_wh_${Date.now()}`,
        userId: String(notes.userId),
        userEmail: typeof notes.userEmail === "string" ? notes.userEmail.toLowerCase() : "",
        planId: plan.id,
        planName: plan.name,
        billingCycle,
        baseAmountInr: amountInr,
        discountInr: 0,
        finalAmountInr: amountInr,
        currency: "INR",
        status: "created",
        createdAt: nowIso,
        updatedAt: nowIso
      };
      state.paymentOrders[order.orderId] = order;
    }
  }
  if (!order) {
    return { handled: false, action: "order_not_matched" };
  }
  if (eventType === "payment.captured") {
    if (amountPaise > 0 && amountPaise !== Math.round(order.finalAmountInr * 100)) {
      logger.warn("Razorpay webhook payment amount mismatch", {
        orderId: order.orderId,
        expectedPaise: order.finalAmountInr * 100,
        receivedPaise: amountPaise
      });
      return { handled: false, action: "amount_mismatch" };
    }
    activatePaidOrderForUser({
      order,
      paymentId: paymentId || `pay_wh_${Date.now()}`,
      paymentMethod: method,
      webhookVerified: true,
      actorType: "payment"
    });
    return { handled: true, action: "subscription_activated" };
  }
  if (eventType === "payment.failed") {
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const failReason = typeof paymentEntity.error_description === "string" ? paymentEntity.error_description : "Payment declined or cancelled by customer.";
    order.status = "failed";
    order.failureReason = failReason;
    order.updatedAt = nowIso;
    const existingSub = ensureUserSubscription(order.userId, order.userEmail);
    const hasActivePaid = existingSub.status === "active" && existingSub.planId !== "plan_free" && (!existingSub.expiryDate || Date.parse(existingSub.expiryDate) > Date.now());
    if (!hasActivePaid && existingSub.status !== "suspended") {
      const prevStatus = existingSub.status;
      existingSub.status = "payment_failed";
      existingSub.updatedAt = nowIso;
      appendStatusHistory({
        userId: order.userId,
        userEmail: existingSub.userEmail,
        fromStatus: prevStatus,
        toStatus: "payment_failed",
        planId: existingSub.planId,
        planName: existingSub.planName,
        source: existingSub.source ?? "payment",
        actorType: "payment",
        reason: `Payment failed (${failReason}).`
      });
    }
    state.paymentTransactions.unshift({
      id: `pay_fail_${Date.now()}_${crypto2.randomBytes(3).toString("hex")}`,
      userId: order.userId,
      userEmail: order.userEmail,
      subscriptionId: existingSub.id,
      planId: order.planId,
      planName: order.planName,
      gateway: "razorpay",
      transactionId: paymentId || `fail_${order.orderId}`,
      orderId: order.orderId,
      amountInr: order.finalAmountInr,
      currency: "INR",
      paymentMethod: method,
      status: "failed",
      failureReason: failReason.slice(0, 500),
      webhookVerified: true,
      createdAt: nowIso,
      updatedAt: nowIso
    });
    persistRuntimeState();
    return { handled: true, action: "payment_failed_recorded" };
  }
  return { handled: false, action: `ignored_${eventType}` };
}
function manageCustomerSubscriptionSelfAction(params) {
  const sub = ensureUserSubscription(params.uid, params.userEmail);
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  if (params.action === "cancel") {
    if (sub.planId === "plan_free" && sub.status === "free") {
      throw new SubscriptionPolicyError("Free plan does not require cancellation.", 400, "FREE_PLAN");
    }
    const prevStatus = sub.status;
    sub.status = "cancelled";
    sub.autoRenew = false;
    sub.updatedAt = nowIso;
    appendStatusHistory({
      userId: params.uid,
      userEmail: sub.userEmail,
      fromStatus: prevStatus,
      toStatus: "cancelled",
      planId: sub.planId,
      planName: sub.planName,
      source: sub.source ?? "free_default",
      actorType: "user",
      actorEmail: params.userEmail,
      reason: "Customer cancelled subscription from dashboard."
    });
    persistRuntimeState();
    return sub;
  }
  if (params.action === "toggle_auto_renew") {
    if (sub.status !== "active" || sub.planId === "plan_free") {
      throw new SubscriptionPolicyError(
        "Auto-renewal settings apply only to active paid subscriptions.",
        400,
        "NO_ACTIVE_PAID_SUB"
      );
    }
    sub.autoRenew = Boolean(params.autoRenew);
    sub.updatedAt = nowIso;
    persistRuntimeState();
    return sub;
  }
  if (params.action === "revert_to_free") {
    if (sub.status === "suspended") {
      throw new SubscriptionPolicyError(
        "Suspended subscriptions can only be restored by an administrator.",
        403,
        "SUBSCRIPTION_SUSPENDED"
      );
    }
    const freePlan = getServerPlanById("plan_free") ?? resolvePlanDefaults(DEFAULT_PRICING_PLANS[0]);
    const prevStatus = sub.status;
    sub.planId = freePlan.id;
    sub.planName = freePlan.name;
    sub.billingCycle = "manual";
    sub.status = "free";
    sub.source = "free_default";
    sub.expiryDate = "";
    sub.renewalDate = "";
    sub.autoRenew = false;
    sub.updatedAt = nowIso;
    appendStatusHistory({
      userId: params.uid,
      userEmail: sub.userEmail,
      fromStatus: prevStatus,
      toStatus: "free",
      planId: freePlan.id,
      planName: freePlan.name,
      source: "free_default",
      actorType: "user",
      actorEmail: params.userEmail,
      reason: "Reverted account to Free plan."
    });
    persistRuntimeState();
    return sub;
  }
  throw new SubscriptionPolicyError("Unsupported subscription action.", 400, "INVALID_ACTION");
}
function recordAdminPaymentRefundOnServer(params) {
  const state = getRuntimeState();
  const tx = state.paymentTransactions.find(
    (item) => item.id === params.txId || item.transactionId === params.txId
  );
  if (!tx) {
    throw new SubscriptionPolicyError("Payment transaction not found.", 404, "PAYMENT_NOT_FOUND");
  }
  if (tx.status !== "captured" && tx.status !== "partially_refunded") {
    throw new SubscriptionPolicyError(
      `Cannot record refund for transaction in status "${tx.status}".`,
      400,
      "INVALID_PAYMENT_STATUS"
    );
  }
  if (!Number.isFinite(params.refundAmountInr) || params.refundAmountInr <= 0 || params.refundAmountInr > tx.amountInr) {
    throw new SubscriptionPolicyError(
      `Refund amount must be between \u20B91 and \u20B9${tx.amountInr}.`,
      400,
      "INVALID_REFUND_AMOUNT"
    );
  }
  const cleanReason = params.refundReason.trim().slice(0, 500);
  if (!cleanReason) {
    throw new SubscriptionPolicyError("A refund reason is required.", 400, "REFUND_REASON_REQUIRED");
  }
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const nextStatus = params.refundAmountInr >= tx.amountInr ? "refunded" : "partially_refunded";
  tx.status = nextStatus;
  tx.refundAmountInr = params.refundAmountInr;
  tx.refundReason = cleanReason;
  tx.updatedAt = nowIso;
  let matchedInvoice;
  for (const inv of Object.values(state.invoices)) {
    if (inv.paymentId === tx.transactionId || tx.orderId && inv.orderId === tx.orderId) {
      inv.status = nextStatus;
      matchedInvoice = inv;
    }
  }
  appendServerAuditLog({
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    actorRole: params.actorRole,
    action: "payment.refund_recorded",
    targetType: "paymentTransaction",
    targetId: tx.id,
    summary: `Recorded ${nextStatus} of \u20B9${params.refundAmountInr} on ${tx.transactionId}. Reason: ${cleanReason}`,
    metadata: {
      transactionId: tx.transactionId,
      refundAmountInr: params.refundAmountInr,
      status: nextStatus
    }
  });
  persistRuntimeState();
  return { payment: tx, invoice: matchedInvoice };
}
var SubscriptionPolicyError, inFlightTotalByUserPeriod, inFlightToolByUserPeriod;
var init_subscriptionService = __esm({
  "src/server/subscriptions/subscriptionService.ts"() {
    init_subscriptionPlans();
    init_runtimeStore();
    init_logger();
    SubscriptionPolicyError = class extends Error {
      constructor(message, statusCode = 403, code = "SUBSCRIPTION_POLICY_ERROR") {
        super(message);
        this.name = "SubscriptionPolicyError";
        this.statusCode = statusCode;
        this.code = code;
      }
    };
    inFlightTotalByUserPeriod = /* @__PURE__ */ new Map();
    inFlightToolByUserPeriod = /* @__PURE__ */ new Map();
  }
});

// src/server/auth/authService.ts
import crypto3 from "node:crypto";
import fs3 from "node:fs";
import os2 from "node:os";
import path3 from "node:path";
function loadOrGenerateFallbackSecret() {
  try {
    if (fs3.existsSync(FALLBACK_SECRET_PATH)) {
      const existing = fs3.readFileSync(FALLBACK_SECRET_PATH, "utf8").trim();
      if (/^[a-f0-9]{64}$/i.test(existing)) {
        return existing;
      }
    }
  } catch {
  }
  const generated = crypto3.randomBytes(32).toString("hex");
  try {
    fs3.writeFileSync(FALLBACK_SECRET_PATH, generated, { encoding: "utf8", mode: 384 });
  } catch {
  }
  return generated;
}
function getConfiguredAllowedOrigins() {
  const allowed = /* @__PURE__ */ new Set();
  const rawList = [process.env.CORS_ALLOWED_ORIGINS, process.env.APP_URL].filter((v) => typeof v === "string" && v.trim().length > 0).join(",");
  for (const item of rawList.split(",")) {
    const trimmed = item.trim().replace(/\/+$/, "");
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        allowed.add(parsed.origin);
      }
    } catch {
    }
  }
  return allowed;
}
function createEmptyAuthState() {
  return {
    accounts: {},
    sessions: {},
    revokedSessionIds: [],
    revokedBeforeByUid: {},
    passwordResets: {},
    loginActivityLogs: [],
    cookieScans: {},
    cookieReports: {}
  };
}
function loadAuthState() {
  const fallback = createEmptyAuthState();
  try {
    if (!fs3.existsSync(AUTH_STATE_PATH)) return fallback;
    const raw = fs3.readFileSync(AUTH_STATE_PATH, "utf8");
    if (!raw.trim()) return fallback;
    const parsed = JSON.parse(raw);
    return {
      accounts: parsed.accounts && typeof parsed.accounts === "object" ? parsed.accounts : {},
      sessions: parsed.sessions && typeof parsed.sessions === "object" ? parsed.sessions : {},
      revokedSessionIds: Array.isArray(parsed.revokedSessionIds) ? parsed.revokedSessionIds.slice(-1e3) : [],
      revokedBeforeByUid: parsed.revokedBeforeByUid && typeof parsed.revokedBeforeByUid === "object" ? parsed.revokedBeforeByUid : {},
      passwordResets: parsed.passwordResets && typeof parsed.passwordResets === "object" ? parsed.passwordResets : {},
      loginActivityLogs: Array.isArray(parsed.loginActivityLogs) ? parsed.loginActivityLogs.slice(0, 1e3) : [],
      cookieScans: parsed.cookieScans && typeof parsed.cookieScans === "object" ? parsed.cookieScans : {},
      cookieReports: parsed.cookieReports && typeof parsed.cookieReports === "object" ? parsed.cookieReports : {}
    };
  } catch {
    return fallback;
  }
}
function persistAuthState() {
  const tmpPath = `${AUTH_STATE_PATH}.tmp`;
  try {
    fs3.writeFileSync(tmpPath, JSON.stringify(authState, null, 2), {
      encoding: "utf8",
      mode: 384
    });
    fs3.renameSync(tmpPath, AUTH_STATE_PATH);
  } catch {
  }
}
function getUserSigningSecret() {
  return process.env.USER_SESSION_SECRET?.trim() || process.env.ADMIN_SESSION_SECRET?.trim() || EPHEMERAL_USER_SECRET;
}
function normalizeEmail(email) {
  return email.trim().toLowerCase();
}
function isValidEmailFormat(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 320;
}
function validatePasswordStrength(password) {
  if (typeof password !== "string" || password.length < 8) {
    return "Password must be at least 8 characters long.";
  }
  if (password.length > 128) {
    return "Password must not exceed 128 characters.";
  }
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasDigit = /\d/.test(password);
  const hasSpecial = /[^A-Za-z0-9]/.test(password);
  if (!hasUpper || !hasLower || !hasDigit || !hasSpecial) {
    return "Password must include uppercase, lowercase, number, and special character.";
  }
  return null;
}
function hashPassword(password) {
  const salt = crypto3.randomBytes(16).toString("hex");
  const derived = crypto3.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}
function verifyPassword(password, storedHash) {
  if (!password || !storedHash || !storedHash.includes(":")) return false;
  const [salt, expectedHex] = storedHash.split(":");
  if (!salt || !expectedHex) return false;
  try {
    const actualBuf = crypto3.scryptSync(password, salt, 64);
    const expectedBuf = Buffer.from(expectedHex, "hex");
    if (actualBuf.length !== expectedBuf.length) return false;
    return crypto3.timingSafeEqual(actualBuf, expectedBuf);
  } catch {
    return false;
  }
}
function hashToken(rawToken) {
  return crypto3.createHash("sha256").update(rawToken).digest("hex");
}
function getClientIp(req) {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) {
    return forwarded.split(",")[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || "unknown";
}
function getClientUserAgent(req) {
  const ua = req.headers["user-agent"];
  return typeof ua === "string" ? ua.slice(0, 220) : "unknown";
}
function appendLoginActivityLog(entry) {
  const record = {
    id: `log_${Date.now()}_${crypto3.randomBytes(4).toString("hex")}`,
    ...entry,
    email: normalizeEmail(entry.email || "unknown"),
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  authState.loginActivityLogs.unshift(record);
  if (authState.loginActivityLogs.length > 1e3) {
    authState.loginActivityLogs = authState.loginActivityLogs.slice(0, 1e3);
  }
  persistAuthState();
}
function getLoginActivityLogs(limit = 250, filterUid) {
  const clamped = Math.max(1, Math.min(500, limit));
  const list = filterUid ? authState.loginActivityLogs.filter((l) => l.uid === filterUid) : authState.loginActivityLogs;
  return list.slice(0, clamped);
}
function checkAuthLockout(portal, email) {
  const key = `${portal}:${normalizeEmail(email)}`;
  const rec = authFailedAttempts.get(key);
  if (!rec) return null;
  if (rec.lockedUntil > Date.now()) {
    const secs = Math.ceil((rec.lockedUntil - Date.now()) / 1e3);
    return `Too many failed login attempts. Account temporarily locked for ${secs}s.`;
  }
  if (rec.lockedUntil !== 0 && rec.lockedUntil <= Date.now()) {
    authFailedAttempts.delete(key);
  }
  return null;
}
function recordAuthFailure(portal, email) {
  const key = `${portal}:${normalizeEmail(email)}`;
  const maxAllowed = Math.max(3, getRuntimeState().settings.maxFailedLogins || 5);
  const curr = authFailedAttempts.get(key) ?? { count: 0, lockedUntil: 0 };
  const next = curr.count + 1;
  authFailedAttempts.set(key, {
    count: next,
    lockedUntil: next >= maxAllowed ? Date.now() + 15 * 60 * 1e3 : 0
  });
}
function clearAuthFailures(portal, email) {
  authFailedAttempts.delete(`${portal}:${normalizeEmail(email)}`);
}
function findAccountByEmail(email) {
  const norm = normalizeEmail(email);
  return Object.values(authState.accounts).find((acc) => normalizeEmail(acc.email) === norm) ?? null;
}
function findAccountByUid(uid) {
  return authState.accounts[uid] ?? null;
}
function getAllAuthAccounts() {
  return Object.values(authState.accounts);
}
function getEffectiveAccountStatus(uid, account) {
  if (isUserDisabled(uid) || account?.status === "disabled") return "disabled";
  if (isUserSuspended(uid) || account?.status === "suspended") return "suspended";
  const op = getUserOperationalStatus(uid);
  return op;
}
function upsertGoogleAccount(params) {
  const normEmail = normalizeEmail(params.email);
  const existingByUid = authState.accounts[params.uid];
  const existingByEmail = findAccountByEmail(normEmail);
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const target = existingByUid || existingByEmail;
  if (target) {
    const oldUid = target.uid;
    target.email = normEmail;
    target.displayName = params.displayName || target.displayName;
    if (params.photoURL && !target.photoURL) {
      target.photoURL = params.photoURL;
    }
    target.emailVerified = target.emailVerified || params.emailVerified;
    target.lastLoginAt = now;
    target.updatedAt = now;
    if (oldUid !== params.uid && !existingByUid) {
      delete authState.accounts[oldUid];
      target.uid = params.uid;
      authState.accounts[params.uid] = target;
      if (authState.cookieScans[oldUid]) {
        const currentScans = authState.cookieScans[params.uid] ?? [];
        const seen = new Set(currentScans.map((s) => s.id));
        authState.cookieScans[params.uid] = [
          ...currentScans,
          ...authState.cookieScans[oldUid].filter((s) => !seen.has(s.id)).map((s) => ({ ...s, userId: params.uid }))
        ].slice(0, 150);
        delete authState.cookieScans[oldUid];
      }
      if (authState.cookieReports[oldUid]) {
        const currentReports = authState.cookieReports[params.uid] ?? [];
        const seen = new Set(currentReports.map((r) => r.id));
        authState.cookieReports[params.uid] = [
          ...currentReports,
          ...authState.cookieReports[oldUid].filter((r) => !seen.has(r.id)).map((r) => ({ ...r, userId: params.uid }))
        ].slice(0, 150);
        delete authState.cookieReports[oldUid];
      }
      for (const s of Object.values(authState.sessions)) {
        if (s.uid === oldUid) {
          s.uid = params.uid;
        }
      }
      if (authState.revokedBeforeByUid[oldUid]) {
        authState.revokedBeforeByUid[params.uid] = Math.max(
          authState.revokedBeforeByUid[params.uid] ?? 0,
          authState.revokedBeforeByUid[oldUid]
        );
        delete authState.revokedBeforeByUid[oldUid];
      }
      migrateUserBillingAndSubscriptionRecords(oldUid, params.uid, normEmail);
    }
    persistAuthState();
    return target;
  }
  const created = {
    uid: params.uid,
    email: normEmail,
    displayName: params.displayName || normEmail.split("@")[0],
    ...params.photoURL ? { photoURL: params.photoURL } : {},
    passwordHash: null,
    emailVerified: params.emailVerified,
    status: getUserOperationalStatus(params.uid),
    provider: "google",
    createdAt: now,
    updatedAt: now,
    lastLoginAt: now
  };
  authState.accounts[params.uid] = created;
  persistAuthState();
  return created;
}
function createPasswordAccount(params) {
  const normEmail = normalizeEmail(params.email);
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const uid = `usr_${crypto3.randomBytes(12).toString("hex")}`;
  const rawVerificationToken = params.requireEmailVerification ? crypto3.randomBytes(32).toString("hex") : null;
  const account = {
    uid,
    email: normEmail,
    displayName: params.displayName.trim() || normEmail.split("@")[0],
    passwordHash: hashPassword(params.password),
    emailVerified: !params.requireEmailVerification,
    verificationTokenHash: rawVerificationToken ? hashToken(rawVerificationToken) : null,
    verificationExpiresAt: rawVerificationToken ? new Date(Date.now() + 24 * 60 * 60 * 1e3).toISOString() : null,
    status: "active",
    provider: "password",
    createdAt: now,
    updatedAt: now,
    passwordUpdatedAt: now
  };
  authState.accounts[uid] = account;
  persistAuthState();
  return { account, rawVerificationToken };
}
function updateAccountStatus(uid, status) {
  const acc = authState.accounts[uid];
  if (acc) {
    acc.status = status;
    acc.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    if (status !== "active") {
      revokeAllSessionsForUid(uid);
    }
    persistAuthState();
  }
}
function verifyEmailByToken(rawToken) {
  if (!rawToken || rawToken.length < 16) {
    return { ok: false, error: "Invalid verification token." };
  }
  const tokenHash = hashToken(rawToken.trim());
  const account = Object.values(authState.accounts).find(
    (acc) => acc.verificationTokenHash === tokenHash
  );
  if (!account) {
    return { ok: false, error: "Verification link is invalid or has already been used." };
  }
  if (account.verificationExpiresAt && Date.parse(account.verificationExpiresAt) < Date.now()) {
    return { ok: false, error: "Verification link has expired. Please request a new one." };
  }
  account.emailVerified = true;
  account.verificationTokenHash = null;
  account.verificationExpiresAt = null;
  account.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
  persistAuthState();
  return { ok: true, email: account.email };
}
function issueNewVerificationToken(email) {
  const acc = findAccountByEmail(email);
  if (!acc) return null;
  const rawToken = crypto3.randomBytes(32).toString("hex");
  acc.verificationTokenHash = hashToken(rawToken);
  acc.verificationExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1e3).toISOString();
  acc.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
  persistAuthState();
  return { account: acc, rawToken };
}
function parseCookies(req) {
  const header = req.headers.cookie;
  if (!header) return {};
  const out = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}
function isSecureRequest(req) {
  const rawProto = req.headers["x-forwarded-proto"];
  const protoStr = Array.isArray(rawProto) ? rawProto[0] : rawProto;
  if (typeof protoStr === "string" && protoStr.split(",")[0].trim().toLowerCase() === "https") {
    return true;
  }
  return Boolean(req.secure);
}
function formatSetCookie(name, value, opts) {
  const parts = [`${name}=${encodeURIComponent(value)}`, "Path=/"];
  if (typeof opts.maxAgeSeconds === "number") {
    parts.push(`Max-Age=${Math.max(0, Math.floor(opts.maxAgeSeconds))}`);
  }
  if (opts.httpOnly) {
    parts.push("HttpOnly");
  }
  if (opts.secure) {
    parts.push("Secure", "SameSite=None", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  return parts.join("; ");
}
function appendCookieHeader(res, cookieValue) {
  const anyRes = res;
  if (typeof anyRes.append === "function") {
    anyRes.append("Set-Cookie", cookieValue);
    return;
  }
  const prev = anyRes.getHeader?.("Set-Cookie");
  const next = Array.isArray(prev) ? [...prev, cookieValue] : typeof prev === "string" && prev ? [prev, cookieValue] : [cookieValue];
  anyRes.setHeader?.("Set-Cookie", next);
}
function setAuthCookies(req, res, params) {
  const secure = isSecureRequest(req);
  appendCookieHeader(
    res,
    formatSetCookie(params.cookieName, params.token, {
      httpOnly: true,
      secure,
      maxAgeSeconds: params.maxAgeSeconds
    })
  );
  appendCookieHeader(
    res,
    formatSetCookie(CSRF_COOKIE, params.csrfToken, {
      httpOnly: false,
      secure,
      maxAgeSeconds: params.maxAgeSeconds
    })
  );
}
function clearAuthCookies(req, res, cookieNames) {
  const secure = isSecureRequest(req);
  for (const name of cookieNames) {
    appendCookieHeader(
      res,
      formatSetCookie(name, "", {
        httpOnly: name !== CSRF_COOKIE,
        secure,
        maxAgeSeconds: 0
      })
    );
  }
}
function signSessionToken(claims) {
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const sig = crypto3.createHmac("sha256", getUserSigningSecret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}
function verifySignedToken(token, expectedPortal) {
  if (!token || !token.includes(".")) return null;
  try {
    const [payload, sig] = token.split(".");
    if (!payload || !sig) return null;
    const expectedSig = crypto3.createHmac("sha256", getUserSigningSecret()).update(payload).digest("base64url");
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto3.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!parsed.sid || !parsed.uid || parsed.portal !== expectedPortal || !parsed.exp) {
      return null;
    }
    if (parsed.exp < Math.floor(Date.now() / 1e3)) return null;
    return parsed;
  } catch {
    return null;
  }
}
function createServerSession(params) {
  const settings = getRuntimeState().settings;
  const baseMinutes = Math.max(5, Math.min(1440, settings.sessionTimeoutMinutes || 120));
  const durationSeconds = params.rememberMe ? params.portal === "admin" ? 24 * 60 * 60 : 14 * 24 * 60 * 60 : baseMinutes * 60;
  const revokedBefore = Math.max(
    authState.revokedBeforeByUid[params.uid] ?? 0,
    authState.accounts[params.uid]?.revokedBefore ?? 0
  );
  const nowMs = Math.max(Date.now(), revokedBefore + 5);
  const expSec = Math.floor((nowMs + durationSeconds * 1e3) / 1e3);
  const sid = `sid_${crypto3.randomBytes(16).toString("hex")}`;
  const normalizedEmail = normalizeEmail(params.email);
  const createdAt = new Date(nowMs).toISOString();
  const session = {
    sid,
    uid: params.uid,
    email: normalizedEmail,
    displayName: params.displayName,
    portal: params.portal,
    role: params.role,
    provider: params.provider,
    rememberMe: params.rememberMe,
    createdAt,
    expiresAt: new Date(expSec * 1e3).toISOString(),
    lastActiveAt: createdAt,
    revoked: false,
    ip: getClientIp(params.req),
    userAgent: getClientUserAgent(params.req)
  };
  authState.sessions[sid] = session;
  const allSids = Object.keys(authState.sessions);
  if (allSids.length > 500) {
    for (const k of allSids) {
      const s = authState.sessions[k];
      if (s.revoked || Date.parse(s.expiresAt) < nowMs) {
        delete authState.sessions[k];
      }
    }
  }
  persistAuthState();
  return {
    session,
    cookieToken: signSessionToken({
      sid,
      uid: params.uid,
      portal: params.portal,
      email: normalizedEmail,
      displayName: params.displayName,
      role: params.role,
      provider: params.provider,
      rememberMe: params.rememberMe,
      createdAt,
      exp: expSec
    }),
    csrfToken: crypto3.randomBytes(24).toString("hex"),
    maxAgeSeconds: params.rememberMe ? durationSeconds : void 0
  };
}
function getUidRevokedBeforeMs(uid) {
  return Math.max(
    authState.revokedBeforeByUid[uid] ?? 0,
    authState.accounts[uid]?.revokedBefore ?? 0
  );
}
function resolveSessionFromCookie(req, portal) {
  const cookies = parseCookies(req);
  const cookieName = portal === "admin" ? ADMIN_SESSION_COOKIE : USER_SESSION_COOKIE;
  const rawToken = cookies[cookieName];
  if (!rawToken) return null;
  const parsed = verifySignedToken(rawToken, portal);
  if (!parsed) {
    return { session: null, expired: true };
  }
  if (authState.revokedSessionIds.includes(parsed.sid)) {
    return { session: null, expired: true };
  }
  const revokedBefore = getUidRevokedBeforeMs(parsed.uid);
  const issuedMs = Date.parse(parsed.createdAt || "");
  if (revokedBefore > 0 && (!Number.isFinite(issuedMs) || issuedMs <= revokedBefore)) {
    return { session: null, expired: true };
  }
  const stored = authState.sessions[parsed.sid];
  if (stored) {
    if (stored.revoked || Date.parse(stored.expiresAt) <= Date.now()) {
      return { session: null, expired: true };
    }
    return { session: stored, expired: false };
  }
  const hasStatelessSecret = Boolean(
    process.env.VERCEL || process.env.USER_SESSION_SECRET?.trim() || process.env.ADMIN_SESSION_SECRET?.trim()
  );
  if (hasStatelessSecret && parsed.email) {
    const reconstructed = {
      sid: parsed.sid,
      uid: parsed.uid,
      email: normalizeEmail(parsed.email),
      displayName: parsed.displayName || parsed.email.split("@")[0],
      portal: parsed.portal,
      role: parsed.role || (parsed.portal === "admin" ? "admin" : "user"),
      provider: parsed.provider || "password",
      rememberMe: Boolean(parsed.rememberMe),
      createdAt: parsed.createdAt || (/* @__PURE__ */ new Date()).toISOString(),
      expiresAt: new Date(parsed.exp * 1e3).toISOString(),
      lastActiveAt: (/* @__PURE__ */ new Date()).toISOString(),
      revoked: false,
      ip: getClientIp(req),
      userAgent: getClientUserAgent(req)
    };
    return { session: reconstructed, expired: false };
  }
  return { session: null, expired: true };
}
function revokeSessionById(sid) {
  const s = authState.sessions[sid];
  if (s) {
    s.revoked = true;
  }
  if (!authState.revokedSessionIds.includes(sid)) {
    authState.revokedSessionIds.push(sid);
    if (authState.revokedSessionIds.length > 1e3) {
      authState.revokedSessionIds = authState.revokedSessionIds.slice(-1e3);
    }
  }
  persistAuthState();
}
function revokeAllSessionsForUid(uid, portal) {
  const revokedAtMs = Date.now();
  let changed = false;
  if (!portal) {
    authState.revokedBeforeByUid[uid] = Math.max(authState.revokedBeforeByUid[uid] ?? 0, revokedAtMs);
    if (authState.accounts[uid]) {
      authState.accounts[uid].revokedBefore = authState.revokedBeforeByUid[uid];
    }
    changed = true;
  }
  for (const s of Object.values(authState.sessions)) {
    if (s.uid === uid && (!portal || s.portal === portal)) {
      s.revoked = true;
      if (!authState.revokedSessionIds.includes(s.sid)) {
        authState.revokedSessionIds.push(s.sid);
      }
      changed = true;
    }
  }
  if (changed) {
    if (authState.revokedSessionIds.length > 1e3) {
      authState.revokedSessionIds = authState.revokedSessionIds.slice(-1e3);
    }
    persistAuthState();
  }
  return revokedAtMs;
}
function ensureAccountRecordForIdentity(params) {
  const normEmail = normalizeEmail(params.email || "");
  const existing = authState.accounts[params.uid] || (normEmail ? findAccountByEmail(normEmail) : null);
  if (existing) {
    return existing;
  }
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const created = {
    uid: params.uid,
    email: normEmail,
    displayName: params.displayName?.trim() || normEmail.split("@")[0] || "MeshPilot User",
    passwordHash: null,
    emailVerified: Boolean(params.emailVerified),
    status: getUserOperationalStatus(params.uid),
    provider: params.provider === "google" ? "google" : "password",
    createdAt: now,
    updatedAt: now,
    lastLoginAt: now
  };
  authState.accounts[params.uid] = created;
  persistAuthState();
  return created;
}
function toUserProfileDetails(acc, role = "user") {
  return {
    uid: acc.uid,
    email: acc.email,
    displayName: acc.displayName,
    ...acc.photoURL ? { photoURL: acc.photoURL } : {},
    ...acc.phone ? { phone: acc.phone } : {},
    ...acc.companyName ? { companyName: acc.companyName } : {},
    ...acc.jobTitle ? { jobTitle: acc.jobTitle } : {},
    ...acc.country ? { country: acc.country } : {},
    ...acc.timezone ? { timezone: acc.timezone } : {},
    emailVerified: acc.emailVerified,
    provider: acc.provider,
    status: getEffectiveAccountStatus(acc.uid, acc),
    role,
    hasPassword: Boolean(acc.passwordHash),
    createdAt: acc.createdAt,
    updatedAt: acc.updatedAt,
    ...acc.lastLoginAt ? { lastLoginAt: acc.lastLoginAt } : {},
    ...acc.passwordUpdatedAt ? { passwordUpdatedAt: acc.passwordUpdatedAt } : {}
  };
}
function updateUserProfileAccount(params) {
  const acc = ensureAccountRecordForIdentity({
    uid: params.uid,
    email: params.email,
    displayName: params.displayName,
    emailVerified: params.emailVerified,
    provider: params.provider
  });
  if (params.patch.displayName !== void 0) {
    const cleanName = params.patch.displayName.trim();
    if (cleanName.length < 2 || cleanName.length > 128) {
      return { ok: false, statusCode: 400, error: "Display name must be between 2 and 128 characters." };
    }
    acc.displayName = cleanName;
  }
  if (params.patch.photoURL !== void 0) {
    const cleanPhoto = params.patch.photoURL.trim();
    if (cleanPhoto) {
      if (cleanPhoto.length > 512) {
        return { ok: false, statusCode: 400, error: "Avatar URL must not exceed 512 characters." };
      }
      try {
        const parsed = new URL(cleanPhoto);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          return { ok: false, statusCode: 400, error: "Avatar URL must use http or https." };
        }
      } catch {
        return { ok: false, statusCode: 400, error: "Avatar URL must be a valid web URL." };
      }
      acc.photoURL = cleanPhoto;
    } else {
      delete acc.photoURL;
    }
  }
  if (params.patch.phone !== void 0) {
    const cleanPhone = params.patch.phone.trim().slice(0, 32);
    if (cleanPhone) acc.phone = cleanPhone;
    else delete acc.phone;
  }
  if (params.patch.companyName !== void 0) {
    const cleanCompany = params.patch.companyName.trim().slice(0, 120);
    if (cleanCompany) acc.companyName = cleanCompany;
    else delete acc.companyName;
  }
  if (params.patch.jobTitle !== void 0) {
    const cleanTitle = params.patch.jobTitle.trim().slice(0, 120);
    if (cleanTitle) acc.jobTitle = cleanTitle;
    else delete acc.jobTitle;
  }
  if (params.patch.country !== void 0) {
    const cleanCountry = params.patch.country.trim().slice(0, 80);
    if (cleanCountry) acc.country = cleanCountry;
    else delete acc.country;
  }
  if (params.patch.timezone !== void 0) {
    const cleanTz = params.patch.timezone.trim().slice(0, 64);
    if (cleanTz) acc.timezone = cleanTz;
    else delete acc.timezone;
  }
  acc.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
  for (const s of Object.values(authState.sessions)) {
    if (s.uid === acc.uid) {
      s.displayName = acc.displayName;
    }
  }
  persistAuthState();
  return { ok: true, account: acc };
}
function changeUserAccountPassword(params) {
  const acc = findAccountByUid(params.uid) || findAccountByEmail(params.email);
  if (!acc || !acc.passwordHash) {
    return {
      ok: false,
      statusCode: 400,
      error: "Password updates are available for email/password accounts. Google accounts manage credentials through Google Account Security."
    };
  }
  if (!params.currentPassword || !verifyPassword(params.currentPassword, acc.passwordHash)) {
    return {
      ok: false,
      statusCode: 401,
      error: "Current password is incorrect."
    };
  }
  if (params.newPassword !== params.confirmPassword) {
    return {
      ok: false,
      statusCode: 400,
      error: "New password confirmation does not match."
    };
  }
  if (params.newPassword === params.currentPassword) {
    return {
      ok: false,
      statusCode: 400,
      error: "New password must be different from your current password."
    };
  }
  const strengthErr = validatePasswordStrength(params.newPassword);
  if (strengthErr) {
    return { ok: false, statusCode: 400, error: strengthErr };
  }
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  acc.passwordHash = hashPassword(params.newPassword);
  acc.passwordUpdatedAt = nowIso;
  acc.updatedAt = nowIso;
  revokeAllSessionsForUid(acc.uid);
  const rotated = createServerSession({
    uid: acc.uid,
    email: acc.email,
    displayName: acc.displayName,
    portal: "user",
    role: "user",
    provider: "password",
    rememberMe: true,
    req: params.req
  });
  return {
    ok: true,
    account: acc,
    cookieToken: rotated.cookieToken,
    csrfToken: rotated.csrfToken,
    maxAgeSeconds: rotated.maxAgeSeconds
  };
}
function toAuthSessionUser(session, acc) {
  const status = getEffectiveAccountStatus(session.uid, acc);
  return {
    uid: session.uid,
    email: session.email,
    displayName: acc?.displayName || session.displayName,
    ...acc?.photoURL ? { photoURL: acc.photoURL } : {},
    ...acc?.phone ? { phone: acc.phone } : {},
    ...acc?.companyName ? { companyName: acc.companyName } : {},
    ...acc?.jobTitle ? { jobTitle: acc.jobTitle } : {},
    ...acc?.country ? { country: acc.country } : {},
    ...acc?.timezone ? { timezone: acc.timezone } : {},
    role: session.role,
    provider: session.provider,
    emailVerified: acc?.emailVerified ?? true,
    status,
    expiresAt: session.expiresAt
  };
}
function toAuthSessionUserFromAccount(acc, role = "user", expiresAt) {
  const status = getEffectiveAccountStatus(acc.uid, acc);
  return {
    uid: acc.uid,
    email: acc.email,
    displayName: acc.displayName,
    ...acc.photoURL ? { photoURL: acc.photoURL } : {},
    ...acc.phone ? { phone: acc.phone } : {},
    ...acc.companyName ? { companyName: acc.companyName } : {},
    ...acc.jobTitle ? { jobTitle: acc.jobTitle } : {},
    ...acc.country ? { country: acc.country } : {},
    ...acc.timezone ? { timezone: acc.timezone } : {},
    role,
    provider: acc.provider,
    emailVerified: acc.emailVerified,
    status,
    expiresAt: expiresAt || new Date(Date.now() + 2 * 60 * 60 * 1e3).toISOString()
  };
}
function verifyCsrfMiddleware(req, res, next) {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") {
    next();
    return;
  }
  if (req.path === "/webhooks/razorpay" || req.originalUrl.startsWith("/api/webhooks/razorpay")) {
    next();
    return;
  }
  if (req.headers.authorization?.startsWith("Bearer ")) {
    next();
    return;
  }
  const cookies = parseCookies(req);
  const hasCookieSession = Boolean(cookies[USER_SESSION_COOKIE] || cookies[ADMIN_SESSION_COOKIE]);
  if (!hasCookieSession) {
    next();
    return;
  }
  const origin = req.headers.origin;
  const host = (req.headers["x-forwarded-host"] || req.headers.host || "").toString().split(",")[0].trim();
  const allowedOrigins = getConfiguredAllowedOrigins();
  if (origin && host) {
    try {
      const originUrl = new URL(origin);
      const isSameHost = originUrl.host === host;
      const isAllowedCorsOrigin = allowedOrigins.has(originUrl.origin);
      if (!isSameHost && !isAllowedCorsOrigin) {
        res.status(403).json({ ok: false, error: "Cross-site request blocked by CSRF protection." });
        return;
      }
    } catch {
      res.status(403).json({ ok: false, error: "Invalid request origin." });
      return;
    }
  }
  const csrfCookie = cookies[CSRF_COOKIE];
  const csrfHeader = typeof req.headers["x-csrf-token"] === "string" ? req.headers["x-csrf-token"].trim() : "";
  const requestedWith = req.headers["x-requested-with"];
  if (csrfCookie && csrfHeader && csrfCookie === csrfHeader) {
    next();
    return;
  }
  if (requestedWith === "MeshPilot") {
    next();
    return;
  }
  res.status(403).json({ ok: false, error: "CSRF validation token missing or invalid." });
}
function createPasswordResetRequest(params) {
  const normEmail = normalizeEmail(params.email);
  if (params.portal === "admin") {
    const acc2 = findAccountByEmail(normEmail);
    const adminRec = resolveAdminRoleRecord(acc2?.uid || `lookup:${normEmail}`, normEmail);
    if (!adminRec || adminRec.status !== "active") {
      return { matched: false };
    }
    const uid = adminRec.uid.startsWith("lookup:") && acc2 ? acc2.uid : adminRec.uid;
    const rawToken2 = crypto3.randomBytes(32).toString("hex");
    const tokenHash2 = hashToken(rawToken2);
    const expiresAt2 = new Date(Date.now() + 15 * 60 * 1e3).toISOString();
    authState.passwordResets[tokenHash2] = {
      tokenHash: tokenHash2,
      uid,
      email: normEmail,
      portal: "admin",
      expiresAt: expiresAt2,
      used: false,
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    persistAuthState();
    return { matched: true, uid, email: normEmail, rawToken: rawToken2, expiresAt: expiresAt2 };
  }
  const acc = findAccountByEmail(normEmail);
  if (!acc || getEffectiveAccountStatus(acc.uid, acc) !== "active") {
    return { matched: false };
  }
  const rawToken = crypto3.randomBytes(32).toString("hex");
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + 15 * 60 * 1e3).toISOString();
  authState.passwordResets[tokenHash] = {
    tokenHash,
    uid: acc.uid,
    email: normEmail,
    portal: "user",
    expiresAt,
    used: false,
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  persistAuthState();
  return { matched: true, uid: acc.uid, email: normEmail, rawToken, expiresAt };
}
function consumePasswordResetToken(params) {
  const token = (params.rawToken || "").trim();
  if (!token || token.length < 16) {
    return { ok: false, statusCode: 400, error: "Valid recovery token is required." };
  }
  if (params.newPassword !== params.confirmPassword) {
    return { ok: false, statusCode: 400, error: "Password confirmation does not match." };
  }
  const strengthErr = validatePasswordStrength(params.newPassword);
  if (strengthErr) {
    return { ok: false, statusCode: 400, error: strengthErr };
  }
  const tokenHash = hashToken(token);
  const rec = authState.passwordResets[tokenHash];
  if (!rec || rec.portal !== params.portal) {
    return { ok: false, statusCode: 400, error: "Password recovery token is invalid." };
  }
  if (rec.used) {
    return { ok: false, statusCode: 400, error: "Password recovery token has already been used." };
  }
  if (Date.parse(rec.expiresAt) < Date.now()) {
    return { ok: false, statusCode: 400, error: "Password recovery token has expired." };
  }
  const now = (/* @__PURE__ */ new Date()).toISOString();
  let acc = findAccountByUid(rec.uid) || findAccountByEmail(rec.email);
  if (!acc) {
    const newUid = rec.uid.startsWith("lookup:") ? `adm_${crypto3.randomBytes(10).toString("hex")}` : rec.uid;
    acc = {
      uid: newUid,
      email: rec.email,
      displayName: rec.email === ROOT_SUPER_ADMIN_EMAIL ? "Root Super Admin" : rec.email.split("@")[0],
      passwordHash: hashPassword(params.newPassword),
      emailVerified: true,
      status: "active",
      provider: "password",
      createdAt: now,
      updatedAt: now,
      passwordUpdatedAt: now
    };
    authState.accounts[newUid] = acc;
  } else {
    acc.passwordHash = hashPassword(params.newPassword);
    acc.passwordUpdatedAt = now;
    acc.updatedAt = now;
  }
  rec.used = true;
  revokeAllSessionsForUid(acc.uid);
  revokeAllSessionsForUid(rec.uid);
  persistAuthState();
  return { ok: true, statusCode: 200, email: rec.email, uid: acc.uid };
}
async function sendTransactionalAuthEmail(params) {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    return { delivered: false, configured: false };
  }
  const from = process.env.RESEND_FROM_EMAIL?.trim() || "MeshPilot Security <security@meshpilot.io>";
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        from,
        to: [params.to],
        subject: params.subject,
        text: params.text,
        html: params.html
      })
    });
    if (!res.ok) {
      logger.warn("Resend email delivery failed", { status: res.status });
      return { delivered: false, configured: true };
    }
    return { delivered: true, configured: true };
  } catch (err) {
    logger.warn("Email delivery request failed", {
      error: err instanceof Error ? err.message : "Unknown error"
    });
    return { delivered: false, configured: true };
  }
}
function getCookieUserWorkspace(uid) {
  return {
    scans: authState.cookieScans[uid] ?? [],
    reports: authState.cookieReports[uid] ?? []
  };
}
function saveCookieUserScan(uid, scan) {
  const existing = authState.cookieScans[uid] ?? [];
  authState.cookieScans[uid] = [scan, ...existing.filter((s) => s.id !== scan.id)].slice(0, 150);
  persistAuthState();
}
function deleteCookieUserScan(uid, scanId) {
  const existing = authState.cookieScans[uid] ?? [];
  authState.cookieScans[uid] = existing.filter((s) => s.id !== scanId);
  persistAuthState();
}
function saveCookieUserReport(uid, report) {
  const existing = authState.cookieReports[uid] ?? [];
  authState.cookieReports[uid] = [report, ...existing.filter((r) => r.id !== report.id)].slice(0, 150);
  persistAuthState();
}
function deleteCookieUserReport(uid, reportId) {
  const existing = authState.cookieReports[uid] ?? [];
  authState.cookieReports[uid] = existing.filter((r) => r.id !== reportId);
  persistAuthState();
}
function getAllCookieScansAdmin() {
  return Object.values(authState.cookieScans).flat();
}
function getAllCookieReportsAdmin() {
  return Object.values(authState.cookieReports).flat();
}
function deleteCookieScanAdmin(scanId) {
  let deleted = false;
  for (const [uid, list] of Object.entries(authState.cookieScans)) {
    const next = list.filter((s) => s.id !== scanId);
    if (next.length !== list.length) {
      authState.cookieScans[uid] = next;
      deleted = true;
    }
  }
  if (deleted) persistAuthState();
  return deleted;
}
function deleteCookieReportAdmin(reportId) {
  let deleted = false;
  for (const [uid, list] of Object.entries(authState.cookieReports)) {
    const next = list.filter((r) => r.id !== reportId);
    if (next.length !== list.length) {
      authState.cookieReports[uid] = next;
      deleted = true;
    }
  }
  if (deleted) persistAuthState();
  return deleted;
}
var AUTH_STATE_PATH, FALLBACK_SECRET_PATH, EPHEMERAL_USER_SECRET, USER_SESSION_COOKIE, ADMIN_SESSION_COOKIE, CSRF_COOKIE, authState, authFailedAttempts;
var init_authService = __esm({
  "src/server/auth/authService.ts"() {
    init_runtimeStore();
    init_subscriptionService();
    init_logger();
    AUTH_STATE_PATH = process.env.VERCEL ? path3.join(os2.tmpdir(), ".meshpilot-auth-state.json") : path3.resolve(process.cwd(), ".meshpilot-auth-state.json");
    FALLBACK_SECRET_PATH = process.env.VERCEL ? path3.join(os2.tmpdir(), ".meshpilot-session-secret") : path3.resolve(process.cwd(), ".meshpilot-session-secret");
    EPHEMERAL_USER_SECRET = loadOrGenerateFallbackSecret();
    USER_SESSION_COOKIE = "meshpilot_session";
    ADMIN_SESSION_COOKIE = "meshpilot_admin_session";
    CSRF_COOKIE = "meshpilot_csrf";
    authState = loadAuthState();
    authFailedAttempts = /* @__PURE__ */ new Map();
  }
});

// src/server/admin/adminAuth.ts
import crypto4 from "node:crypto";
import fs4 from "node:fs";
import os3 from "node:os";
import path4 from "node:path";
function loadOrGenerateAdminFallbackSecret() {
  try {
    if (fs4.existsSync(ADMIN_FALLBACK_SECRET_PATH)) {
      const existing = fs4.readFileSync(ADMIN_FALLBACK_SECRET_PATH, "utf8").trim();
      if (/^[a-f0-9]{64}$/i.test(existing)) {
        return existing;
      }
    }
  } catch {
  }
  const generated = crypto4.randomBytes(32).toString("hex");
  try {
    fs4.writeFileSync(ADMIN_FALLBACK_SECRET_PATH, generated, { encoding: "utf8", mode: 384 });
  } catch {
  }
  return generated;
}
function getSessionSecret() {
  return process.env.ADMIN_SESSION_SECRET?.trim() || EPHEMERAL_SESSION_SECRET;
}
function isPasscodeConfigured() {
  if (process.env.ADMIN_ACCESS_PASSCODE?.trim()) return true;
  return Boolean(getRuntimeState().passcodeHash);
}
function hashPasscode(passcode) {
  const salt = crypto4.randomBytes(16).toString("hex");
  const derived = crypto4.scryptSync(passcode, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}
function verifyAdminPasscode(inputPasscode) {
  const trimmed = inputPasscode.trim();
  if (!trimmed) return false;
  try {
    const envPasscode = process.env.ADMIN_ACCESS_PASSCODE?.trim();
    if (envPasscode) {
      const a = crypto4.createHash("sha256").update(trimmed).digest();
      const b = crypto4.createHash("sha256").update(envPasscode).digest();
      return crypto4.timingSafeEqual(a, b);
    }
    const stored = getRuntimeState().passcodeHash;
    if (!stored || !stored.includes(":")) return false;
    const [salt, expectedHex] = stored.split(":");
    if (!salt || !expectedHex) return false;
    const actualBuf = crypto4.scryptSync(trimmed, salt, 64);
    const expectedBuf = Buffer.from(expectedHex, "hex");
    if (actualBuf.length !== expectedBuf.length) return false;
    return crypto4.timingSafeEqual(actualBuf, expectedBuf);
  } catch (err) {
    logger.warn("Admin passcode verification failed safely", {
      errorType: err instanceof Error ? err.name : typeof err
    });
    return false;
  }
}
function setInitialAdminPasscode(passcode) {
  const state = getRuntimeState();
  if (isPasscodeConfigured()) {
    throw new Error("Admin passcode has already been initialized.");
  }
  if (passcode.trim().length < 8) {
    throw new Error("Initial admin password must be at least 8 characters long.");
  }
  state.passcodeHash = hashPasscode(passcode.trim());
  persistRuntimeState();
}
function rotateAdminPasscode(newPasscode) {
  if (process.env.ADMIN_ACCESS_PASSCODE?.trim()) {
    throw new Error(
      "ADMIN_ACCESS_PASSCODE is managed via server environment secrets and cannot be overwritten at runtime."
    );
  }
  if (newPasscode.trim().length < 8) {
    throw new Error("Admin passcode must be at least 8 characters long.");
  }
  const state = getRuntimeState();
  state.passcodeHash = hashPasscode(newPasscode.trim());
  persistRuntimeState();
}
function base32Encode(buf) {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of buf) {
    value = value << 8 | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[value >>> bits - 5 & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[value << 5 - bits & 31];
  }
  return output;
}
function base32Decode(input) {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = value << 5 | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push(value >>> bits - 8 & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}
function computeTotpAt(secretBase32, counter) {
  const key = base32Decode(secretBase32);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto4.createHmac("sha1", key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 15;
  const code = (hmac[offset] & 127) << 24 | (hmac[offset + 1] & 255) << 16 | (hmac[offset + 2] & 255) << 8 | hmac[offset + 3] & 255;
  return String(code % 1e6).padStart(6, "0");
}
function verifyTotpToken(secretBase32, token) {
  try {
    const clean = token.replace(/\s+/g, "");
    if (!/^\d{6}$/.test(clean)) return false;
    const nowStep = Math.floor(Date.now() / 1e3 / 30);
    for (let delta = -1; delta <= 1; delta += 1) {
      const expected = computeTotpAt(secretBase32, nowStep + delta);
      if (crypto4.timingSafeEqual(Buffer.from(clean), Buffer.from(expected))) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}
function generateTotpEnrollment(uid, email) {
  const secretBase32 = base32Encode(crypto4.randomBytes(20));
  const state = getRuntimeState();
  state.totpSecrets[uid] = {
    secretBase32,
    enabled: false
  };
  persistRuntimeState();
  const label = encodeURIComponent(`MeshPilot Admin:${email}`);
  const issuer = encodeURIComponent("MeshPilot");
  const otpAuthUri = `otpauth://totp/${label}?secret=${secretBase32}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
  return { secretBase32, otpAuthUri };
}
function confirmTotpEnrollment(uid, code) {
  const state = getRuntimeState();
  const entry = state.totpSecrets[uid];
  if (!entry) return false;
  if (!verifyTotpToken(entry.secretBase32, code)) return false;
  entry.enabled = true;
  entry.verifiedAt = (/* @__PURE__ */ new Date()).toISOString();
  persistRuntimeState();
  return true;
}
function resetAdminTotp(uid) {
  const state = getRuntimeState();
  delete state.totpSecrets[uid];
  persistRuntimeState();
}
function isAdminTotpEnabled(uid) {
  return Boolean(getRuntimeState().totpSecrets[uid]?.enabled);
}
function issueAdminSessionToken(payload, rememberMe = false) {
  const timeoutMins = Math.max(5, Math.min(1440, getRuntimeState().settings.sessionTimeoutMinutes || 120));
  const durationSeconds = rememberMe ? 24 * 60 * 60 : timeoutMins * 60;
  const iat = Math.floor(Date.now() / 1e3);
  const exp = iat + durationSeconds;
  const fullPayload = {
    uid: payload.uid,
    email: payload.email.toLowerCase(),
    role: payload.role,
    iat,
    exp
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString("base64url");
  const sig = crypto4.createHmac("sha256", getSessionSecret()).update(encoded).digest("base64url");
  return {
    token: `${encoded}.${sig}`,
    expiresAt: new Date(exp * 1e3).toISOString()
  };
}
function verifyAdminSessionToken(token) {
  if (!token || !token.includes(".")) return null;
  const [encoded, sig] = token.split(".");
  if (!encoded || !sig) return null;
  const expectedSig = crypto4.createHmac("sha256", getSessionSecret()).update(encoded).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto4.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (!parsed.uid || !parsed.email || !parsed.role || !parsed.exp) return null;
    if (parsed.exp < Math.floor(Date.now() / 1e3)) return null;
    const revokedBeforeMs = getUidRevokedBeforeMs(parsed.uid);
    if (revokedBeforeMs > 0 && (!parsed.iat || parsed.iat * 1e3 <= revokedBeforeMs)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
function authenticateAdminLogin(params) {
  const { uid, email, passcode, setupPasscode, totpCode, rememberMe, claimedInviteRole } = params;
  const normalizedEmail = normalizeEmail(email);
  const lockoutMsg = checkAuthLockout("admin", normalizedEmail);
  if (lockoutMsg) {
    return { ok: false, statusCode: 429, error: lockoutMsg };
  }
  const directoryEntry = resolveAdminRoleRecord(uid, normalizedEmail);
  if (!directoryEntry && claimedInviteRole && normalizedEmail !== ROOT_SUPER_ADMIN_EMAIL) {
    return {
      ok: false,
      statusCode: 403,
      error: "You do not have permission to access the admin panel."
    };
  }
  if (!directoryEntry) {
    recordAuthFailure("admin", normalizedEmail);
    return {
      ok: false,
      statusCode: 403,
      error: "You do not have permission to access the admin panel."
    };
  }
  const account = findAccountByUid(uid) || findAccountByEmail(normalizedEmail);
  const effectiveStatus = directoryEntry.status !== "active" ? directoryEntry.status : getEffectiveAccountStatus(uid, account);
  if (effectiveStatus === "suspended") {
    return { ok: false, statusCode: 403, error: "Account suspended." };
  }
  if (effectiveStatus === "disabled") {
    return { ok: false, statusCode: 403, error: "Account disabled." };
  }
  const personalPasswordMatches = account?.passwordHash ? verifyPassword(passcode, account.passwordHash) : false;
  if (!isPasscodeConfigured() && !account?.passwordHash) {
    if (normalizedEmail !== ROOT_SUPER_ADMIN_EMAIL) {
      return {
        ok: false,
        statusCode: 403,
        error: "Verification required. Root Super Admin must initialize portal credentials first."
      };
    }
    const candidate = (setupPasscode || passcode || "").trim();
    if (candidate.length < 8) {
      return {
        ok: false,
        statusCode: 400,
        needsInitialSetup: true,
        error: "Set an initial Super Admin password (minimum 8 characters) to initialize the portal."
      };
    }
    try {
      setInitialAdminPasscode(candidate);
    } catch (initErr) {
      if (!verifyAdminPasscode(candidate)) {
        return {
          ok: false,
          statusCode: 401,
          error: initErr instanceof Error && initErr.message.includes("at least 8") ? initErr.message : "Invalid email or password."
        };
      }
    }
    if (account) {
      account.passwordHash = hashPassword(candidate);
      account.passwordUpdatedAt = (/* @__PURE__ */ new Date()).toISOString();
    }
  } else if (!personalPasswordMatches && !verifyAdminPasscode(passcode)) {
    recordAuthFailure("admin", normalizedEmail);
    logger.warn("Failed admin credential verification", { uid, email: normalizedEmail });
    return {
      ok: false,
      statusCode: 401,
      error: "Invalid email or password."
    };
  }
  const totpState = getRuntimeState().totpSecrets[uid] || getRuntimeState().totpSecrets[directoryEntry.uid];
  if (totpState?.enabled) {
    if (!totpCode) {
      return {
        ok: false,
        statusCode: 401,
        requiresTotp: true,
        error: "Enter your 6-digit 2FA authenticator code to continue."
      };
    }
    if (!verifyTotpToken(totpState.secretBase32, totpCode)) {
      recordAuthFailure("admin", normalizedEmail);
      return {
        ok: false,
        statusCode: 401,
        requiresTotp: true,
        error: "Invalid 2FA verification code."
      };
    }
  }
  clearAuthFailures("admin", normalizedEmail);
  const { token, expiresAt } = issueAdminSessionToken(
    {
      uid,
      email: normalizedEmail,
      role: directoryEntry.role
    },
    Boolean(rememberMe)
  );
  return {
    ok: true,
    role: directoryEntry.role,
    sessionToken: token,
    expiresAt,
    twoFactorEnabled: Boolean(totpState?.enabled)
  };
}
function requireAdminRole(allowedRoles) {
  return (req, res, next) => {
    const callerUser = req.user;
    if (!callerUser || !callerUser.email) {
      res.status(401).json({ ok: false, error: "Authentication required." });
      return;
    }
    if (!callerUser.email_verified && getRuntimeState().settings.enforceEmailVerification) {
      res.status(403).json({ ok: false, error: "Verification required." });
      return;
    }
    const activeRecord = resolveAdminRoleRecord(callerUser.uid, callerUser.email);
    if (!activeRecord) {
      res.status(403).json({
        ok: false,
        error: "You do not have permission to access the admin panel."
      });
      return;
    }
    const sessionHeader = req.headers["x-admin-session"];
    const headerToken = typeof sessionHeader === "string" ? sessionHeader.trim() : "";
    let session = headerToken ? verifyAdminSessionToken(headerToken) : null;
    if (!session) {
      const cookieResolved = resolveSessionFromCookie(req, "admin");
      if (cookieResolved?.expired) {
        res.status(401).json({ ok: false, error: "Session expired. Please sign in again." });
        return;
      }
      if (cookieResolved?.session && (cookieResolved.session.role === "super_admin" || cookieResolved.session.role === "admin" || cookieResolved.session.role === "support_admin")) {
        session = {
          uid: cookieResolved.session.uid,
          email: cookieResolved.session.email,
          role: cookieResolved.session.role,
          iat: Math.floor(Date.parse(cookieResolved.session.createdAt) / 1e3),
          exp: Math.floor(Date.parse(cookieResolved.session.expiresAt) / 1e3)
        };
      }
    }
    if (!session) {
      res.status(401).json({
        ok: false,
        error: "Session expired. Please sign in again."
      });
      return;
    }
    if (session.uid !== callerUser.uid || session.email.toLowerCase() !== (callerUser.email || "").toLowerCase()) {
      res.status(403).json({
        ok: false,
        error: "You do not have permission to access the admin panel."
      });
      return;
    }
    if (activeRecord.status === "suspended") {
      res.status(403).json({ ok: false, error: "Account suspended." });
      return;
    }
    if (activeRecord.status === "disabled") {
      res.status(403).json({ ok: false, error: "Account disabled." });
      return;
    }
    if (!allowedRoles.includes(activeRecord.role)) {
      res.status(403).json({
        ok: false,
        error: `Access forbidden for role "${activeRecord.role}". Elevated permissions required.`
      });
      return;
    }
    req.adminSession = {
      ...session,
      role: activeRecord.role
    };
    next();
  };
}
var ADMIN_FALLBACK_SECRET_PATH, EPHEMERAL_SESSION_SECRET, BASE32_ALPHABET;
var init_adminAuth = __esm({
  "src/server/admin/adminAuth.ts"() {
    init_runtimeStore();
    init_authService();
    init_logger();
    ADMIN_FALLBACK_SECRET_PATH = process.env.VERCEL ? path4.join(os3.tmpdir(), ".meshpilot-admin-secret") : path4.resolve(process.cwd(), ".meshpilot-admin-secret");
    EPHEMERAL_SESSION_SECRET = loadOrGenerateAdminFallbackSecret();
    BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  }
});

// src/server/middleware/auth.ts
async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice("Bearer ".length).trim();
    if (!token) {
      res.status(401).json({
        ok: false,
        error: "Authentication token is empty."
      });
      return;
    }
    try {
      const decoded = await verifyFirebaseIdToken(token);
      if (!decoded.email_verified && getRuntimeState().settings.enforceEmailVerification) {
        res.status(403).json({
          ok: false,
          error: "Verification required."
        });
        return;
      }
      const acc2 = findAccountByUid(decoded.uid);
      const status2 = getEffectiveAccountStatus(decoded.uid, acc2);
      if (status2 === "suspended") {
        res.status(403).json({ ok: false, error: "Account suspended." });
        return;
      }
      if (status2 === "disabled") {
        res.status(403).json({ ok: false, error: "Account disabled." });
        return;
      }
      req.user = decoded;
      next();
      return;
    } catch (error) {
      const requestId = req.requestId;
      logger.warn("Firebase token verification failed", {
        requestId,
        path: req.path,
        errorType: error instanceof Error ? error.name : typeof error,
        reason: error instanceof Error ? error.message : "Unknown error"
      });
      res.status(401).json({
        ok: false,
        error: "Session expired. Please sign in again."
      });
      return;
    }
  }
  const isAdminPath = req.path.startsWith("/admin");
  const resolved = isAdminPath ? resolveSessionFromCookie(req, "admin") || resolveSessionFromCookie(req, "user") : resolveSessionFromCookie(req, "user") || resolveSessionFromCookie(req, "admin");
  if (!resolved) {
    const adminSessionHeader = req.headers["x-admin-session"];
    const rawHeaderToken = typeof adminSessionHeader === "string" ? adminSessionHeader.trim() : "";
    if (isAdminPath && rawHeaderToken) {
      const verified = verifyAdminSessionToken(rawHeaderToken);
      if (verified) {
        const record = resolveAdminRoleRecord(verified.uid, verified.email);
        const acc2 = findAccountByUid(verified.uid);
        const status2 = record && record.status !== "active" ? record.status : getEffectiveAccountStatus(verified.uid, acc2);
        if (status2 === "suspended") {
          res.status(403).json({ ok: false, error: "Account suspended." });
          return;
        }
        if (status2 === "disabled") {
          res.status(403).json({ ok: false, error: "Account disabled." });
          return;
        }
        if (!record) {
          res.status(403).json({
            ok: false,
            error: "You do not have permission to access the admin panel."
          });
          return;
        }
        req.user = {
          uid: verified.uid,
          email: verified.email,
          email_verified: true,
          name: record.displayName || verified.email.split("@")[0]
        };
        next();
        return;
      }
    }
    res.status(401).json({
      ok: false,
      error: "Authentication required. Please sign in to continue."
    });
    return;
  }
  if (resolved.expired || !resolved.session) {
    res.status(401).json({
      ok: false,
      error: "Session expired. Please sign in again."
    });
    return;
  }
  const sess = resolved.session;
  const acc = findAccountByUid(sess.uid);
  const status = getEffectiveAccountStatus(sess.uid, acc);
  if (status === "suspended") {
    res.status(403).json({ ok: false, error: "Account suspended." });
    return;
  }
  if (status === "disabled") {
    res.status(403).json({ ok: false, error: "Account disabled." });
    return;
  }
  if (acc && !acc.emailVerified && getRuntimeState().settings.enforceEmailVerification) {
    res.status(403).json({ ok: false, error: "Verification required." });
    return;
  }
  req.cookieSession = sess;
  req.user = {
    uid: sess.uid,
    email: sess.email,
    email_verified: acc ? acc.emailVerified : true,
    name: sess.displayName
  };
  next();
}
var init_auth = __esm({
  "src/server/middleware/auth.ts"() {
    init_firebaseAdmin();
    init_logger();
    init_authService();
    init_adminAuth();
    init_runtimeStore();
  }
});

// src/server/middleware/rateLimit.ts
function pruneAndCheck(key, limit, windowMs) {
  const now = Date.now();
  const cutoff = now - windowMs;
  const bucket = buckets.get(key) ?? { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);
  if (bucket.timestamps.length >= limit) {
    const oldest = bucket.timestamps[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1e3));
    buckets.set(key, bucket);
    return { allowed: false, retryAfterSec };
  }
  bucket.timestamps.push(now);
  buckets.set(key, bucket);
  return { allowed: true, retryAfterSec: 0 };
}
function createRateLimiter(kind) {
  const limit = kind === "openport" ? RATE_LIMIT_CONFIG.portScanPerMinute : kind === "ai" ? 15 : RATE_LIMIT_CONFIG.standardPerMinute;
  return (req, res, next) => {
    const actor = req.user?.uid ?? req.ip ?? "anonymous";
    const key = `${kind}:${actor}`;
    const result = pruneAndCheck(key, limit, RATE_LIMIT_CONFIG.windowMs);
    if (!result.allowed) {
      res.setHeader("Retry-After", String(result.retryAfterSec));
      res.status(429).json({
        ok: false,
        error: `Rate limit exceeded (${limit} requests/min for ${kind}). Retry in ${result.retryAfterSec}s.`
      });
      return;
    }
    next();
  };
}
var RATE_LIMIT_CONFIG, buckets;
var init_rateLimit = __esm({
  "src/server/middleware/rateLimit.ts"() {
    RATE_LIMIT_CONFIG = {
      standardPerMinute: 20,
      portScanPerMinute: 5,
      windowMs: 6e4
    };
    buckets = /* @__PURE__ */ new Map();
  }
});

// src/server/lib/geekflareClient.ts
import { AsyncLocalStorage } from "node:async_hooks";
import crypto5 from "node:crypto";
function runWithScanTelemetryContext(ctx, fn) {
  return scanTelemetryAls.run(ctx, fn);
}
function parseOptionalNumber(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}
function getActiveGeekflareApiKey() {
  if (runtimeGeekflareKeyOverride && runtimeGeekflareKeyOverride.trim()) {
    return runtimeGeekflareKeyOverride.trim();
  }
  const envKey = process.env.GEEKFLARE_API_KEY?.trim();
  return envKey || null;
}
function setRuntimeGeekflareApiKey(newKey) {
  const cleaned = newKey?.trim() || null;
  if (cleaned && cleaned.length < 8) {
    throw new Error("Geekflare API key appears invalid (too short).");
  }
  runtimeGeekflareKeyOverride = cleaned;
}
function getGeekflareConfigStatus() {
  if (runtimeGeekflareKeyOverride && runtimeGeekflareKeyOverride.trim()) {
    const k = runtimeGeekflareKeyOverride.trim();
    const suffix2 = k.length > 4 ? k.slice(-4) : "\u2022\u2022\u2022\u2022";
    return {
      configured: true,
      maskedKey: `\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022${suffix2}`,
      source: "runtime_override"
    };
  }
  const key = process.env.GEEKFLARE_API_KEY?.trim();
  if (!key) {
    return { configured: false, maskedKey: null, source: "unconfigured" };
  }
  const suffix = key.length > 4 ? key.slice(-4) : "\u2022\u2022\u2022\u2022";
  return {
    configured: true,
    maskedKey: `\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022${suffix}`,
    source: "env"
  };
}
function recordTelemetryLog(params) {
  const ctx = scanTelemetryAls.getStore();
  appendApiUsageLog({
    id: `gf_${Date.now()}_${crypto5.randomBytes(4).toString("hex")}`,
    userId: ctx?.userId || "system",
    userEmail: ctx?.userEmail,
    tool: ctx?.tool || ENDPOINT_TO_TOOL[params.endpoint] || "dns",
    endpoint: params.endpoint,
    target: (ctx?.target || params.targetHint || "unknown").slice(0, 255),
    status: params.status,
    httpStatus: params.httpStatus ?? null,
    upstreamStatus: params.upstreamStatus ?? null,
    durationMs: Math.max(0, Math.round(params.durationMs)),
    creditsUsed: Math.max(0, params.creditsUsed),
    creditsRemaining: params.creditsRemaining ?? null,
    ...params.errorMessage ? { errorMessage: params.errorMessage.slice(0, 500) } : {},
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  });
}
async function callGeekflareEndpoint(endpoint, payload, options) {
  const apiKey = getActiveGeekflareApiKey();
  const targetHint = typeof payload.url === "string" && payload.url || typeof payload.domain === "string" && payload.domain || typeof payload.host === "string" && payload.host || "unknown";
  if (!apiKey) {
    recordTelemetryLog({
      endpoint,
      targetHint,
      status: "failed",
      httpStatus: 503,
      durationMs: 0,
      creditsUsed: 0,
      errorMessage: "GEEKFLARE_API_KEY is not configured on the backend server."
    });
    throw new GeekflareApiError(
      "GEEKFLARE_API_KEY is not configured on the backend server. Configure it in Admin API Management or Server Secrets to run live scans.",
      503
    );
  }
  const configuredTimeout = getRuntimeState().settings.defaultApiTimeoutMs || DEFAULT_TIMEOUT_MS;
  const timeoutMs = options?.timeoutMs ?? configuredTimeout;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const start = Date.now();
  const fullUrl = `${GEEKFLARE_BASE_URL}${endpoint}`;
  try {
    const response = await fetch(fullUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        Accept: "application/json"
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    const durationMs = Date.now() - start;
    const rawText = await response.text();
    let parsedBody = {};
    try {
      parsedBody = rawText ? JSON.parse(rawText) : {};
    } catch {
      parsedBody = { rawText };
    }
    const headerCreditUsed = parseOptionalNumber(response.headers.get("x-credit-used")) ?? parseOptionalNumber(response.headers.get("x-credits-used")) ?? parseOptionalNumber(parsedBody.creditUsed) ?? parseOptionalNumber(parsedBody.creditsUsed);
    const headerCreditsRemaining = parseOptionalNumber(response.headers.get("x-credits-remaining")) ?? parseOptionalNumber(response.headers.get("x-credit-remaining")) ?? parseOptionalNumber(response.headers.get("x-ratelimit-remaining")) ?? parseOptionalNumber(parsedBody.creditsRemaining);
    const creditsUsed = headerCreditUsed ?? DEFAULT_CREDIT_COST[endpoint] ?? 1;
    if (!response.ok) {
      const upstreamMsg = typeof parsedBody.message === "string" && parsedBody.message || typeof parsedBody.error === "string" && parsedBody.error || `Geekflare API returned HTTP ${response.status}`;
      logger.warn("Geekflare upstream request failed", {
        endpoint,
        status: response.status,
        durationMs,
        message: upstreamMsg
      });
      recordTelemetryLog({
        endpoint,
        targetHint,
        status: "failed",
        httpStatus: response.status === 429 ? 429 : response.status >= 400 && response.status < 500 ? 400 : 502,
        upstreamStatus: response.status,
        durationMs,
        creditsUsed: 0,
        creditsRemaining: headerCreditsRemaining,
        errorMessage: upstreamMsg
      });
      if (response.status === 401 || response.status === 403) {
        throw new GeekflareApiError(
          "Geekflare API authentication failed. Verify your GEEKFLARE_API_KEY in server secrets.",
          502,
          response.status,
          parsedBody
        );
      }
      if (response.status === 429) {
        throw new GeekflareApiError(
          "Geekflare API rate limit or credit quota reached. Please wait before retrying.",
          429,
          429,
          parsedBody
        );
      }
      throw new GeekflareApiError(
        upstreamMsg,
        response.status >= 400 && response.status < 500 ? 400 : 502,
        response.status,
        parsedBody
      );
    }
    const apiStatus = typeof parsedBody.apiStatus === "string" && parsedBody.apiStatus || (parsedBody.success === true ? "success" : "ok");
    const apiCode = parseOptionalNumber(parsedBody.apiCode) ?? parseOptionalNumber(parsedBody.statusCode) ?? response.status;
    if (parsedBody.success === false || typeof parsedBody.apiStatus === "string" && parsedBody.apiStatus.toLowerCase() === "error") {
      const msg = typeof parsedBody.message === "string" && parsedBody.message || typeof parsedBody.error === "string" && parsedBody.error || "Geekflare scan returned an error status.";
      recordTelemetryLog({
        endpoint,
        targetHint,
        status: "failed",
        httpStatus: 400,
        upstreamStatus: apiCode,
        durationMs,
        creditsUsed: 0,
        creditsRemaining: headerCreditsRemaining,
        errorMessage: msg
      });
      throw new GeekflareApiError(msg, 400, apiCode, parsedBody);
    }
    const innerData = parsedBody.data && typeof parsedBody.data === "object" && !Array.isArray(parsedBody.data) ? parsedBody.data : parsedBody;
    recordTelemetryLog({
      endpoint,
      targetHint,
      status: "success",
      httpStatus: response.status,
      upstreamStatus: apiCode,
      durationMs,
      creditsUsed,
      creditsRemaining: headerCreditsRemaining
    });
    logger.info("Geekflare scan completed", {
      endpoint,
      apiStatus,
      apiCode,
      durationMs,
      creditsUsed
    });
    return {
      data: innerData,
      rawBody: parsedBody,
      apiStatus,
      apiCode,
      durationMs,
      creditsUsed,
      creditsRemaining: headerCreditsRemaining
    };
  } catch (error) {
    if (error instanceof GeekflareApiError) {
      throw error;
    }
    const durationMs = Date.now() - start;
    if (error instanceof Error && error.name === "AbortError") {
      logger.error("Geekflare request timed out", { endpoint, timeoutMs });
      recordTelemetryLog({
        endpoint,
        targetHint,
        status: "failed",
        httpStatus: 504,
        durationMs,
        creditsUsed: 0,
        errorMessage: `Timed out after ${Math.round(timeoutMs / 1e3)}s`
      });
      throw new GeekflareApiError(
        `Diagnostic scan timed out after ${Math.round(timeoutMs / 1e3)}s while waiting for Geekflare.`,
        504
      );
    }
    const msg = error instanceof Error ? `Upstream network error: ${error.message}` : "Upstream network error";
    logger.error("Geekflare network failure", {
      endpoint,
      reason: error instanceof Error ? error.message : "Unknown error"
    });
    recordTelemetryLog({
      endpoint,
      targetHint,
      status: "failed",
      httpStatus: 502,
      durationMs,
      creditsUsed: 0,
      errorMessage: msg
    });
    throw new GeekflareApiError(msg, 502);
  } finally {
    clearTimeout(timer);
  }
}
var GEEKFLARE_BASE_URL, DEFAULT_TIMEOUT_MS, runtimeGeekflareKeyOverride, scanTelemetryAls, ENDPOINT_TO_TOOL, GeekflareApiError, DEFAULT_CREDIT_COST;
var init_geekflareClient = __esm({
  "src/server/lib/geekflareClient.ts"() {
    init_runtimeStore();
    init_logger();
    GEEKFLARE_BASE_URL = "https://api.geekflare.com";
    DEFAULT_TIMEOUT_MS = 3e4;
    runtimeGeekflareKeyOverride = null;
    scanTelemetryAls = new AsyncLocalStorage();
    ENDPOINT_TO_TOOL = {
      "/dnsrecord": "dns",
      "/up": "status",
      "/redirectcheck": "redirect",
      "/brokenlink": "brokenlink",
      "/openport": "openport",
      "/tlsscan": "tls",
      "/ping": "ping",
      "/loadtime": "loadtime"
    };
    GeekflareApiError = class extends Error {
      constructor(message, statusCode = 502, upstreamStatus, details) {
        super(message);
        this.name = "GeekflareApiError";
        this.statusCode = statusCode;
        this.upstreamStatus = upstreamStatus;
        this.details = details;
      }
    };
    DEFAULT_CREDIT_COST = {
      "/dnsrecord": 1,
      "/up": 1,
      "/redirectcheck": 1,
      "/brokenlink": 2,
      "/openport": 2,
      "/tlsscan": 1,
      "/ping": 2,
      "/loadtime": 4
    };
  }
});

// src/server/security/ssrfGuard.ts
import dns from "node:dns/promises";
import net from "node:net";
function ipv4ToInt(ip) {
  const parts = ip.split(".").map((p) => Number(p));
  return (parts[0] << 24 >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3] >>> 0;
}
function inCidr4(ip, base, maskBits) {
  const ipNum = ipv4ToInt(ip);
  const baseNum = ipv4ToInt(base);
  const mask = maskBits === 0 ? 0 : ~((1 << 32 - maskBits) - 1) >>> 0;
  return (ipNum & mask) === (baseNum & mask);
}
function isPrivateOrReservedIp(rawIp) {
  const ip = rawIp.trim().toLowerCase();
  const cleaned = ip.split("%")[0];
  if (net.isIPv4(cleaned)) {
    return inCidr4(cleaned, "0.0.0.0", 8) || // Current network
    inCidr4(cleaned, "10.0.0.0", 8) || // Private RFC1918
    inCidr4(cleaned, "100.64.0.0", 10) || // Shared CGNAT RFC6598
    inCidr4(cleaned, "127.0.0.0", 8) || // Loopback
    inCidr4(cleaned, "169.254.0.0", 16) || // Link-local / Cloud Metadata
    inCidr4(cleaned, "172.16.0.0", 12) || // Private RFC1918
    inCidr4(cleaned, "192.0.0.0", 24) || // IETF protocol assignments
    inCidr4(cleaned, "192.0.2.0", 24) || // TEST-NET-1
    inCidr4(cleaned, "192.168.0.0", 16) || // Private RFC1918
    inCidr4(cleaned, "198.18.0.0", 15) || // Benchmarking
    inCidr4(cleaned, "198.51.100.0", 24) || // TEST-NET-2
    inCidr4(cleaned, "203.0.113.0", 24) || // TEST-NET-3
    inCidr4(cleaned, "224.0.0.0", 4) || // Multicast
    inCidr4(cleaned, "240.0.0.0", 4);
  }
  if (net.isIPv6(cleaned)) {
    if (cleaned === "::" || cleaned === "::1" || cleaned === "0:0:0:0:0:0:0:1" || cleaned === "0:0:0:0:0:0:0:0") {
      return true;
    }
    if (cleaned.startsWith("::ffff:")) {
      const mapped = cleaned.slice("::ffff:".length);
      if (net.isIPv4(mapped)) {
        return isPrivateOrReservedIp(mapped);
      }
    }
    const firstHextet = parseInt(cleaned.split(":")[0] || "0", 16);
    if ((firstHextet & 65024) === 64512) return true;
    if ((firstHextet & 65472) === 65152) return true;
    if ((firstHextet & 65280) === 65280) return true;
    return false;
  }
  return true;
}
function assertPublicHostname(hostname, allowIpLiteral) {
  const normalized = hostname.trim().toLowerCase().replace(/\.$/, "");
  if (!normalized || normalized.length > 253) {
    throw new TargetValidationError("Target hostname is empty or exceeds maximum length.");
  }
  if (BLOCKED_HOSTNAMES.has(normalized) || BLOCKED_SUFFIXES.some((s) => normalized.endsWith(s))) {
    throw new TargetValidationError(
      `Scanning internal, loopback, or reserved hostname "${normalized}" is blocked by SSRF policy.`,
      403
    );
  }
  const strippedIp = normalized.replace(/^\[|\]$/g, "");
  if (net.isIP(strippedIp) !== 0) {
    if (!allowIpLiteral) {
      throw new TargetValidationError("A valid public domain name is required for this diagnostic tool.");
    }
    if (isPrivateOrReservedIp(strippedIp)) {
      throw new TargetValidationError(
        `Scanning private, loopback, or reserved IP address "${strippedIp}" is blocked by SSRF policy.`,
        403
      );
    }
    return;
  }
  if (!DOMAIN_REGEX.test(normalized)) {
    throw new TargetValidationError(`"${hostname}" is not a valid public domain name or hostname.`);
  }
}
async function assertResolvedIpsArePublic(hostname) {
  const cleanHost = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (net.isIP(cleanHost) !== 0) {
    if (isPrivateOrReservedIp(cleanHost)) {
      throw new TargetValidationError(
        `Target IP "${cleanHost}" belongs to a private or restricted network range.`,
        403
      );
    }
    return;
  }
  try {
    const records = await dns.lookup(cleanHost, { all: true });
    for (const record of records) {
      if (isPrivateOrReservedIp(record.address)) {
        throw new TargetValidationError(
          `Target "${cleanHost}" resolves to a private or restricted network address (${record.address}) and is blocked.`,
          403
        );
      }
    }
  } catch (err) {
    if (err instanceof TargetValidationError) {
      throw err;
    }
  }
}
async function resolvePinnedPublicIp(hostname) {
  const cleanHost = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (net.isIP(cleanHost) !== 0) {
    if (isPrivateOrReservedIp(cleanHost)) {
      throw new TargetValidationError(
        `Target IP "${cleanHost}" belongs to a private or restricted network range.`,
        403
      );
    }
    return cleanHost;
  }
  try {
    const records = await dns.lookup(cleanHost, { all: true });
    for (const record of records) {
      if (isPrivateOrReservedIp(record.address)) {
        throw new TargetValidationError(
          `Target "${cleanHost}" resolves to a private or restricted network address (${record.address}) and is blocked.`,
          403
        );
      }
    }
    return records[0]?.address ?? null;
  } catch (err) {
    if (err instanceof TargetValidationError) {
      throw err;
    }
    return null;
  }
}
async function validateUrlTarget(input, options) {
  if (typeof input !== "string" || !input.trim()) {
    throw new TargetValidationError("Target URL is required.");
  }
  const trimmed = input.trim();
  if (trimmed.length > 512) {
    throw new TargetValidationError("Target URL exceeds maximum allowed length (512 characters).");
  }
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new TargetValidationError("Invalid URL format. Provide a valid http:// or https:// URL.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new TargetValidationError("Only http:// and https:// protocols are permitted.", 403);
  }
  if (parsed.username || parsed.password) {
    throw new TargetValidationError("URLs with embedded credentials are not permitted.", 403);
  }
  assertPublicHostname(parsed.hostname, options?.allowIp ?? false);
  await assertResolvedIpsArePublic(parsed.hostname);
  return {
    rawInput: trimmed,
    hostname: parsed.hostname.toLowerCase(),
    url: parsed.toString()
  };
}
async function validateHostOrDomainTarget(input, options) {
  if (typeof input !== "string" || !input.trim()) {
    throw new TargetValidationError("Target domain or host is required.");
  }
  let trimmed = input.trim();
  if (trimmed.length > 255) {
    throw new TargetValidationError("Target domain exceeds maximum length (255 characters).");
  }
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      trimmed = parsed.hostname;
    } catch {
      throw new TargetValidationError("Invalid domain or host format.");
    }
  } else {
    trimmed = trimmed.split("/")[0].split("?")[0].split("#")[0];
  }
  const allowIp = options?.allowIp ?? false;
  assertPublicHostname(trimmed, allowIp);
  await assertResolvedIpsArePublic(trimmed);
  const normalizedHost = trimmed.toLowerCase().replace(/^\[|\]$/g, "");
  return {
    rawInput: input.trim(),
    hostname: normalizedHost,
    url: `https://${normalizedHost}`
  };
}
var TargetValidationError, BLOCKED_HOSTNAMES, BLOCKED_SUFFIXES, DOMAIN_REGEX;
var init_ssrfGuard = __esm({
  "src/server/security/ssrfGuard.ts"() {
    TargetValidationError = class extends Error {
      constructor(message, statusCode = 400) {
        super(message);
        this.name = "TargetValidationError";
        this.statusCode = statusCode;
      }
    };
    BLOCKED_HOSTNAMES = /* @__PURE__ */ new Set([
      "localhost",
      "localhost.localdomain",
      "ip6-localhost",
      "ip6-loopback",
      "metadata.google.internal",
      "metadata",
      "instance-data"
    ]);
    BLOCKED_SUFFIXES = [
      ".local",
      ".internal",
      ".localhost",
      ".lan",
      ".home",
      ".corp",
      ".arpa",
      ".localdomain"
    ];
    DOMAIN_REGEX = /^(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$/;
  }
});

// src/server/services/dnsService.ts
import dns2 from "node:dns/promises";
import { Resolver } from "node:dns/promises";
import net2 from "node:net";
function asNumber(val) {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string" && val.trim() !== "" && Number.isFinite(Number(val))) {
    return Number(val);
  }
  return null;
}
function asString(val) {
  if (typeof val === "string") return val;
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  if (Array.isArray(val)) return val.map((v) => asString(v)).join(" ");
  if (val && typeof val === "object") return JSON.stringify(val);
  return "";
}
function extractRecordsFromPayload(domain, data) {
  const entries = [];
  const source = data.records && typeof data.records === "object" && !Array.isArray(data.records) ? data.records : data;
  const targetTypes = ["A", "AAAA", "CNAME", "MX", "TXT", "NS", "SOA", "PTR"];
  for (const recordType of targetTypes) {
    const rawList = source[recordType] ?? source[recordType.toLowerCase()];
    if (!rawList) continue;
    const list = Array.isArray(rawList) ? rawList : [rawList];
    for (const item of list) {
      if (typeof item === "string") {
        entries.push({ type: recordType, hostname: domain, value: item, ttl: null });
        continue;
      }
      if (!item || typeof item !== "object") continue;
      const obj = item;
      const ttl = asNumber(obj.ttl ?? obj.TTL);
      const hostname = asString(obj.name ?? obj.hostname ?? obj.host ?? domain) || domain;
      if (recordType === "MX") {
        const exchange = asString(obj.exchange ?? obj.value ?? obj.target ?? obj.server ?? obj.data);
        const priority = asNumber(obj.priority ?? obj.preference);
        entries.push({
          type: "MX",
          hostname,
          value: priority !== null ? `${priority} ${exchange}` : exchange,
          ttl,
          priority
        });
      } else if (recordType === "SOA") {
        const nsname = asString(obj.nsname ?? obj.mname ?? obj.primary ?? "");
        const hostmaster = asString(obj.hostmaster ?? obj.rname ?? "");
        const serial = asString(obj.serial ?? "");
        const summary = [nsname, hostmaster, serial ? `serial=${serial}` : ""].filter(Boolean).join(" \xB7 ");
        entries.push({
          type: "SOA",
          hostname,
          value: summary || JSON.stringify(obj),
          ttl
        });
      } else if (recordType === "TXT") {
        const val = asString(obj.entries ?? obj.value ?? obj.data ?? obj.txt ?? obj.address);
        entries.push({
          type: "TXT",
          hostname,
          value: val,
          ttl
        });
      } else {
        const val = asString(
          obj.address ?? obj.value ?? obj.server ?? obj.target ?? obj.cname ?? obj.ns ?? obj.data ?? obj.ptr
        );
        if (val) {
          entries.push({
            type: recordType,
            hostname,
            value: val,
            ttl
          });
        }
      }
    }
  }
  return entries;
}
async function resolveTxtSafe(hostname) {
  try {
    const chunks = await Promise.race([
      dns2.resolveTxt(hostname),
      new Promise((_, rej) => setTimeout(() => rej(new Error("DNS TXT timeout")), 3e3))
    ]);
    return chunks.map((parts) => parts.join(""));
  } catch {
    return [];
  }
}
async function runPropagationChecks(domain) {
  const resolvers = [
    { name: "Cloudflare DNS", ip: "1.1.1.1" },
    { name: "Google Public DNS", ip: "8.8.8.8" },
    { name: "Quad9 DNS", ip: "9.9.9.9" }
  ];
  return Promise.all(
    resolvers.map(async (r) => {
      const resolver = new Resolver();
      resolver.setServers([r.ip]);
      const start = Date.now();
      try {
        const ips = await Promise.race([
          resolver.resolve4(domain),
          new Promise((_, rej) => setTimeout(() => rej(new Error("Resolver timeout")), 3500))
        ]);
        return {
          resolver: r.name,
          resolverIp: r.ip,
          records: ips.filter((ip) => !isPrivateOrReservedIp(ip)),
          latencyMs: Date.now() - start,
          status: "ok"
        };
      } catch (err) {
        return {
          resolver: r.name,
          resolverIp: r.ip,
          records: [],
          latencyMs: Date.now() - start,
          status: "error",
          error: err instanceof Error ? err.message : "Query failed"
        };
      }
    })
  );
}
async function runDnsScan(targetInput, options) {
  const validated = await validateHostOrDomainTarget(targetInput, { allowIp: false });
  const gfResult = await callGeekflareEndpoint("/dnsrecord", {
    url: validated.hostname
  });
  const records = extractRecordsFromPayload(validated.hostname, gfResult.data);
  if (options?.checkPtr) {
    const ipsToCheck = records.filter((r) => (r.type === "A" || r.type === "AAAA") && net2.isIP(r.value) !== 0 && !isPrivateOrReservedIp(r.value)).slice(0, 4);
    await Promise.all(
      ipsToCheck.map(async (rec) => {
        try {
          const ptrs = await Promise.race([
            dns2.reverse(rec.value),
            new Promise((_, rej) => setTimeout(() => rej(new Error("PTR timeout")), 2500))
          ]);
          for (const ptr of ptrs) {
            records.push({
              type: "PTR",
              hostname: rec.value,
              value: ptr,
              ttl: null
            });
          }
        } catch {
        }
      })
    );
  }
  const dmarcHost = `_dmarc.${validated.hostname}`;
  const dmarcTxts = await resolveTxtSafe(dmarcHost);
  const dmarcMatch = dmarcTxts.find((t) => /v=DMARC1/i.test(t));
  if (dmarcMatch && !records.some((r) => r.hostname === dmarcHost && /v=DMARC1/i.test(r.value))) {
    records.push({
      type: "TXT",
      hostname: dmarcHost,
      value: dmarcMatch,
      ttl: null
    });
  }
  const selector = typeof options?.dkimSelector === "string" && /^[a-zA-Z0-9._-]{1,63}$/.test(options.dkimSelector.trim()) ? options.dkimSelector.trim() : "";
  let dkimRecord;
  if (selector) {
    const dkimHost = `${selector}._domainkey.${validated.hostname}`;
    const dkimTxts = await resolveTxtSafe(dkimHost);
    dkimRecord = dkimTxts.find((t) => /v=DKIM1|p=/i.test(t)) || dkimTxts[0];
    if (dkimRecord) {
      records.push({
        type: "TXT",
        hostname: dkimHost,
        value: dkimRecord,
        ttl: null
      });
    }
  }
  const propagationChecks = options?.checkPropagation ? await runPropagationChecks(validated.hostname) : void 0;
  const countsByType = {};
  const seenKeys = /* @__PURE__ */ new Set();
  let duplicateRecordsCount = 0;
  for (const r of records) {
    countsByType[r.type] = (countsByType[r.type] ?? 0) + 1;
    const key = `${r.type}|${r.hostname.toLowerCase()}|${r.value.trim()}`;
    if (seenKeys.has(key)) duplicateRecordsCount += 1;
    seenKeys.add(key);
  }
  const ttls = records.map((r) => r.ttl).filter((v) => typeof v === "number" && Number.isFinite(v) && v >= 0);
  const ttlSummary = {
    minTtl: ttls.length > 0 ? Math.min(...ttls) : null,
    maxTtl: ttls.length > 0 ? Math.max(...ttls) : null,
    avgTtl: ttls.length > 0 ? Math.round(ttls.reduce((a, b) => a + b, 0) / ttls.length) : null
  };
  const spfRecord = records.find((r) => r.type === "TXT" && /v=spf1/i.test(r.value))?.value;
  const dmarcPolicyMatch = dmarcMatch?.match(/\bp=([a-z]+)/i);
  const emailSecurity = {
    spfPresent: Boolean(spfRecord),
    ...spfRecord ? { spfRecord } : {},
    dmarcPresent: Boolean(dmarcMatch),
    ...dmarcMatch ? { dmarcRecord: dmarcMatch } : {},
    ...dmarcPolicyMatch ? { dmarcPolicy: dmarcPolicyMatch[1].toLowerCase() } : {},
    dkimChecked: Boolean(selector),
    ...selector ? { dkimSelector: selector, dkimPresent: Boolean(dkimRecord) } : {},
    ...dkimRecord ? { dkimRecord } : {},
    mxCount: countsByType.MX ?? 0
  };
  const nameservers = records.filter((r) => r.type === "NS").map((r) => r.value);
  const normalized = {
    kind: "dns",
    domain: validated.hostname,
    totalRecords: records.length,
    countsByType,
    records,
    nameservers,
    ttlSummary,
    emailSecurity,
    ...propagationChecks ? { propagationChecks } : {},
    duplicateRecordsCount
  };
  const issueCount = (records.length === 0 ? 1 : 0) + (!emailSecurity.spfPresent ? 1 : 0) + (!emailSecurity.dmarcPresent ? 1 : 0) + duplicateRecordsCount;
  return {
    ok: true,
    tool: "dns",
    target: validated.hostname,
    timestamp: (/* @__PURE__ */ new Date()).toISOString(),
    durationMs: gfResult.durationMs,
    creditsUsed: gfResult.creditsUsed,
    creditsRemaining: gfResult.creditsRemaining,
    httpStatus: gfResult.apiCode,
    apiStatus: gfResult.apiStatus,
    findingsCount: issueCount,
    summary: records.length > 0 ? `Retrieved ${records.length} DNS records across ${Object.keys(countsByType).length} record types for ${validated.hostname}.` : `No standard DNS records returned for ${validated.hostname}.`,
    normalized,
    raw: gfResult.rawBody
  };
}
var init_dnsService = __esm({
  "src/server/services/dnsService.ts"() {
    init_geekflareClient();
    init_ssrfGuard();
  }
});

// src/server/services/siteStatusService.ts
import tls from "node:tls";
function asNumber2(val) {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string" && val.trim() !== "" && Number.isFinite(Number(val))) {
    return Number(val);
  }
  return null;
}
async function probeHttpProtocol(url, protocol) {
  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5e3);
  try {
    const res = await fetch(url, {
      method: "HEAD",
      redirect: "manual",
      signal: controller.signal
    });
    clearTimeout(timer);
    return {
      protocol,
      url,
      available: res.status >= 200 && res.status < 500,
      httpStatus: res.status,
      responseTimeMs: Date.now() - start,
      redirectedTo: res.headers.get("location") || void 0
    };
  } catch (err) {
    clearTimeout(timer);
    return {
      protocol,
      url,
      available: false,
      httpStatus: null,
      responseTimeMs: Date.now() - start,
      error: err instanceof Error ? err.message : "Probe failed"
    };
  }
}
async function checkTlsPortReachable(hostname) {
  return new Promise((resolve) => {
    const socket = tls.connect(
      { host: hostname, port: 443, servername: hostname, rejectUnauthorized: false },
      () => {
        const auth = socket.authorized || Boolean(socket.getPeerCertificate()?.subject);
        socket.end();
        resolve(auth);
      }
    );
    socket.setTimeout(4e3, () => {
      socket.destroy();
      resolve(false);
    });
    socket.on("error", () => {
      socket.destroy();
      resolve(false);
    });
  });
}
async function fetchResponseHeaderSubset(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5e3);
  try {
    const res = await fetch(url, {
      method: "HEAD",
      redirect: "follow",
      signal: controller.signal
    });
    clearTimeout(timer);
    const keepKeys = [
      "server",
      "content-type",
      "cache-control",
      "strict-transport-security",
      "x-frame-options",
      "x-content-type-options",
      "content-security-policy"
    ];
    const headers = {};
    for (const key of keepKeys) {
      const val = res.headers.get(key);
      if (val) headers[key] = val;
    }
    return headers;
  } catch {
    clearTimeout(timer);
    return {};
  }
}
async function runSiteStatusScan(targetInput, options) {
  const validated = await validateUrlTarget(targetInput, { allowIp: true });
  const gfResult = await callGeekflareEndpoint("/up", {
    url: validated.url
  });
  const data = gfResult.data;
  const httpStatus = asNumber2(data.statusCode ?? data.status ?? data.httpStatus);
  const reachableRaw = data.reachable ?? data.up ?? data.isUp ?? data.status;
  let available = false;
  if (typeof reachableRaw === "boolean") {
    available = reachableRaw;
  } else if (typeof reachableRaw === "string") {
    available = ["yes", "up", "true", "online", "reachable"].includes(reachableRaw.toLowerCase());
  } else if (httpStatus !== null) {
    available = httpStatus >= 200 && httpStatus < 500;
  }
  const finalUrl = typeof data.finalUrl === "string" && data.finalUrl || typeof data.final_url === "string" && data.final_url || typeof data.url === "string" && data.url || validated.url;
  const reason = typeof data.reason === "string" && data.reason || typeof data.statusText === "string" && data.statusText || (available ? "Reachable" : "Unavailable");
  const responseTimeMs = asNumber2(data.responseTimeMs ?? data.responseTime ?? data.time ?? data.latency) ?? gfResult.durationMs;
  const errorDetails = typeof data.error === "string" ? data.error : typeof data.errorMessage === "string" ? data.errorMessage : !available && reason ? reason : void 0;
  const shouldInspectHeaders = options?.inspectHeaders !== false;
  const [responseHeaders, sslAvailable, protocolChecks] = await Promise.all([
    shouldInspectHeaders && available ? fetchResponseHeaderSubset(validated.url) : Promise.resolve({}),
    checkTlsPortReachable(validated.hostname),
    options?.checkBothProtocols ? Promise.all([
      probeHttpProtocol(`http://${validated.hostname}`, "http"),
      probeHttpProtocol(`https://${validated.hostname}`, "https")
    ]) : Promise.resolve(void 0)
  ]);
  const checkedAt = (/* @__PURE__ */ new Date()).toISOString();
  const redirectDetected = finalUrl.replace(/\/$/, "") !== validated.url.replace(/\/$/, "");
  const normalized = {
    kind: "status",
    url: validated.url,
    finalUrl,
    available,
    httpStatus,
    reason,
    responseTimeMs,
    checkedAt,
    redirectDetected,
    contentType: responseHeaders["content-type"] ?? null,
    serverHeader: responseHeaders["server"] ?? null,
    sslAvailable,
    ...Object.keys(responseHeaders).length > 0 ? { responseHeaders } : {},
    ...protocolChecks ? { protocolChecks } : {},
    ...errorDetails ? { errorDetails } : {}
  };
  const findingsCount = (!available ? 1 : 0) + (httpStatus !== null && httpStatus >= 400 ? 1 : 0) + (sslAvailable === false ? 1 : 0);
  return {
    ok: true,
    tool: "status",
    target: validated.url,
    timestamp: checkedAt,
    durationMs: gfResult.durationMs,
    creditsUsed: gfResult.creditsUsed,
    creditsRemaining: gfResult.creditsRemaining,
    httpStatus,
    apiStatus: gfResult.apiStatus,
    findingsCount,
    summary: available ? `${validated.hostname} is reachable (${httpStatus ?? "OK"} ${reason}) in ${responseTimeMs}ms.` : `${validated.hostname} appears unreachable (${httpStatus ?? "No HTTP status"} ${reason}).`,
    normalized,
    raw: gfResult.rawBody
  };
}
var init_siteStatusService = __esm({
  "src/server/services/siteStatusService.ts"() {
    init_geekflareClient();
    init_ssrfGuard();
  }
});

// src/server/services/redirectService.ts
function asNumber3(val) {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string" && val.trim() !== "" && Number.isFinite(Number(val))) {
    return Number(val);
  }
  return null;
}
async function traceVariantRedirects(startUrl, label) {
  const visited = /* @__PURE__ */ new Set();
  let current = startUrl;
  let hopCount = 0;
  let hasLoop = false;
  let finalStatus = null;
  for (let i = 0; i < 6; i += 1) {
    if (visited.has(current)) {
      hasLoop = true;
      break;
    }
    visited.add(current);
    try {
      await validateUrlTarget(current, { allowIp: true });
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      const res = await fetch(current, {
        method: "HEAD",
        redirect: "manual",
        signal: controller.signal
      });
      clearTimeout(timer);
      finalStatus = res.status;
      const location = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && location) {
        hopCount += 1;
        current = new URL(location, current).toString();
      } else {
        break;
      }
    } catch (err) {
      return {
        label,
        startUrl,
        finalUrl: current,
        hopCount,
        finalStatus,
        hasLoop,
        error: err instanceof Error ? err.message : "Probe error"
      };
    }
  }
  return {
    label,
    startUrl,
    finalUrl: current,
    hopCount,
    finalStatus,
    hasLoop
  };
}
async function runRedirectScan(targetInput, options) {
  const validated = await validateUrlTarget(targetInput, { allowIp: true });
  const gfResult = await callGeekflareEndpoint("/redirectcheck", {
    url: validated.url
  });
  const data = gfResult.data;
  const rawChain = Array.isArray(data.redirects) && data.redirects || Array.isArray(data.chain) && data.chain || Array.isArray(data.hops) && data.hops || Array.isArray(data.result) && data.result || [];
  const chain = rawChain.map((hop, idx) => {
    if (typeof hop === "string") {
      return { step: idx + 1, url: hop, statusCode: null };
    }
    const obj = hop && typeof hop === "object" ? hop : {};
    return {
      step: idx + 1,
      url: String(obj.url ?? obj.from ?? obj.location ?? ""),
      statusCode: asNumber3(obj.statusCode ?? obj.status ?? obj.code),
      location: typeof obj.location === "string" ? obj.location : typeof obj.to === "string" ? obj.to : void 0,
      durationMs: asNumber3(obj.duration ?? obj.time ?? obj.responseTime)
    };
  });
  const finalUrl = typeof data.finalUrl === "string" && data.finalUrl || typeof data.final_url === "string" && data.final_url || typeof data.destination === "string" && data.destination || (chain.length > 0 ? chain[chain.length - 1].location || chain[chain.length - 1].url : validated.url);
  const seenUrls = /* @__PURE__ */ new Set();
  let detectedLoop = Boolean(data.hasLoop || data.loopDetected || data.redirectLoop);
  for (const hop of chain) {
    if (hop.url && seenUrls.has(hop.url)) {
      detectedLoop = true;
    }
    if (hop.url) seenUrls.add(hop.url);
  }
  const redirectCount = asNumber3(data.redirectCount ?? data.totalRedirects) ?? Math.max(
    0,
    chain.filter((c) => (c.statusCode ?? 0) >= 300 && (c.statusCode ?? 0) < 400).length || (chain.length > 1 ? chain.length - 1 : 0)
  );
  const permanentCount = chain.filter((c) => c.statusCode === 301 || c.statusCode === 308).length;
  const temporaryCount = chain.filter((c) => c.statusCode === 302 || c.statusCode === 307).length;
  const httpToHttpsEnforced = validated.url.startsWith("http://") ? finalUrl.startsWith("https://") : finalUrl.startsWith("https://");
  const errorDetails = typeof data.error === "string" ? data.error : detectedLoop ? "Redirect loop detected in hop chain." : void 0;
  const finalHopStatus = chain.length > 0 ? chain[chain.length - 1].statusCode : asNumber3(data.statusCode);
  const totalDurationMs = asNumber3(data.totalTime ?? data.duration ?? data.responseTime) ?? gfResult.durationMs;
  let variantComparisons;
  let wwwConsistency;
  if (options?.compareVariants) {
    const bareHost = validated.hostname.replace(/^www\./i, "");
    const variants = [
      { label: "HTTP Apex", url: `http://${bareHost}` },
      { label: "HTTPS Apex", url: `https://${bareHost}` },
      { label: "HTTP WWW", url: `http://www.${bareHost}` },
      { label: "HTTPS WWW", url: `https://www.${bareHost}` }
    ];
    variantComparisons = await Promise.all(variants.map((v) => traceVariantRedirects(v.url, v.label)));
    const uniqueFinals = new Set(
      variantComparisons.filter((v) => !v.error).map((v) => v.finalUrl.replace(/\/$/, "").toLowerCase())
    );
    wwwConsistency = uniqueFinals.size <= 1 ? "All reachable variants converge to a single canonical URL." : `Variants diverge into ${uniqueFinals.size} distinct destinations.`;
  }
  const maxAllowedHops = typeof options?.maxHops === "number" && options.maxHops >= 1 ? options.maxHops : 2;
  const normalized = {
    kind: "redirect",
    originalUrl: validated.url,
    finalUrl,
    redirectCount,
    hasLoop: detectedLoop,
    totalDurationMs,
    httpToHttpsEnforced,
    permanentCount,
    temporaryCount,
    ...wwwConsistency ? { wwwConsistency } : {},
    ...variantComparisons ? { variantComparisons } : {},
    ...errorDetails ? { errorDetails } : {},
    chain
  };
  const findingsCount = (detectedLoop ? 1 : 0) + (redirectCount > maxAllowedHops ? 1 : 0) + (temporaryCount > 0 ? 1 : 0);
  return {
    ok: true,
    tool: "redirect",
    target: validated.url,
    timestamp: (/* @__PURE__ */ new Date()).toISOString(),
    durationMs: gfResult.durationMs,
    creditsUsed: gfResult.creditsUsed,
    creditsRemaining: gfResult.creditsRemaining,
    httpStatus: finalHopStatus,
    apiStatus: gfResult.apiStatus,
    findingsCount,
    summary: detectedLoop ? `Redirect loop detected while tracing ${validated.url} (${redirectCount} hops).` : `Traced ${redirectCount} redirect${redirectCount === 1 ? "" : "s"} from ${validated.url} to ${finalUrl}.`,
    normalized,
    raw: gfResult.rawBody
  };
}
var init_redirectService = __esm({
  "src/server/services/redirectService.ts"() {
    init_geekflareClient();
    init_ssrfGuard();
  }
});

// src/server/services/brokenLinkService.ts
function asNumber4(val) {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string" && val.trim() !== "" && Number.isFinite(Number(val))) {
    return Number(val);
  }
  return null;
}
function classifyScope(linkUrl, targetHost) {
  try {
    const u = new URL(linkUrl);
    const linkHost = u.hostname.toLowerCase().replace(/^www\./, "");
    const baseHost = targetHost.toLowerCase().replace(/^www\./, "");
    return linkHost === baseHost ? "internal" : "external";
  } catch {
    return linkUrl.startsWith("/") || linkUrl.startsWith("#") ? "internal" : "external";
  }
}
function classifyLinkError(statusCode, statusText, broken) {
  if (/timeout|timed out|etimedout/i.test(statusText) || statusCode === 408) return "timeout";
  if (statusCode !== null && statusCode >= 300 && statusCode < 400) return "redirect";
  if (statusCode === 404 || statusCode === 410) return "404";
  if (statusCode === 403 || statusCode === 401) return "403";
  if (statusCode !== null && statusCode >= 500) return "5xx";
  if (broken || statusCode === 0 || statusCode !== null && statusCode >= 400) return "unreachable";
  return "ok";
}
async function runBrokenLinkScan(targetInput, options) {
  const validated = await validateUrlTarget(targetInput, { allowIp: false });
  const gfResult = await callGeekflareEndpoint(
    "/brokenlink",
    { url: validated.url },
    { timeoutMs: 45e3 }
  );
  const data = gfResult.data;
  const rawLinks = Array.isArray(data.links) && data.links || Array.isArray(data.results) && data.results || Array.isArray(data.urls) && data.urls || [];
  const brokenListExplicit = Array.isArray(data.brokenLinks) ? data.brokenLinks : [];
  const workingListExplicit = Array.isArray(data.workingLinks) ? data.workingLinks : [];
  const combined = rawLinks.length > 0 ? rawLinks : [...brokenListExplicit, ...workingListExplicit];
  const links = combined.map((item) => {
    const obj = item && typeof item === "object" ? item : { url: String(item) };
    const statusCode = asNumber4(obj.statusCode ?? obj.status ?? obj.code);
    const statusText = String(
      obj.statusText ?? obj.reason ?? obj.message ?? (statusCode ? `HTTP ${statusCode}` : "Unknown")
    );
    const broken = typeof obj.broken === "boolean" ? obj.broken : statusCode !== null ? statusCode >= 400 || statusCode === 0 : Boolean(obj.error);
    const destUrl = String(obj.url ?? obj.link ?? obj.href ?? obj.destination ?? "");
    const errorCategory = classifyLinkError(statusCode, statusText, broken);
    const redirected = errorCategory === "redirect" || Boolean(obj.redirected);
    const timedOut = errorCategory === "timeout";
    return {
      url: destUrl,
      statusCode,
      statusText,
      broken,
      sourcePage: String(obj.source ?? obj.sourcePage ?? obj.referrer ?? validated.url),
      linkType: typeof obj.type === "string" ? obj.type : void 0,
      anchorText: typeof obj.anchorText === "string" ? obj.anchorText : typeof obj.text === "string" ? obj.text : void 0,
      scope: classifyScope(destUrl, validated.hostname),
      redirected,
      timedOut,
      errorCategory
    };
  });
  const totalLinks = asNumber4(data.totalLinks ?? data.total) ?? links.length;
  const brokenCount = typeof data.brokenCount === "number" ? data.brokenCount : links.filter((l) => l.broken).length;
  const workingCount = typeof data.workingCount === "number" ? data.workingCount : Math.max(0, totalLinks - brokenCount);
  const redirectedLinks = links.filter((l) => l.redirected).length;
  const inaccessibleLinks = links.filter((l) => l.timedOut || l.statusCode === 403 || l.statusCode === 0).length;
  const internalLinksCount = links.filter((l) => l.scope === "internal").length;
  const externalLinksCount = links.filter((l) => l.scope === "external").length;
  const errorDistribution = {};
  for (const link of links) {
    if (!link.broken && !link.redirected) continue;
    const cat = link.errorCategory || "other";
    errorDistribution[cat] = (errorDistribution[cat] ?? 0) + 1;
  }
  const crawlDepthNote = options?.crawlDepth && options.crawlDepth > 1 ? `Depth ${options.crawlDepth} requested; Geekflare /brokenlink inspects links discovered on the submitted target page.` : void 0;
  const normalized = {
    kind: "brokenlink",
    targetUrl: validated.url,
    totalLinks,
    workingLinks: workingCount,
    brokenLinks: brokenCount,
    redirectedLinks,
    inaccessibleLinks,
    internalLinksCount,
    externalLinksCount,
    errorDistribution,
    ...crawlDepthNote ? { crawlDepthNote } : {},
    links
  };
  return {
    ok: true,
    tool: "brokenlink",
    target: validated.url,
    timestamp: (/* @__PURE__ */ new Date()).toISOString(),
    durationMs: gfResult.durationMs,
    creditsUsed: gfResult.creditsUsed,
    creditsRemaining: gfResult.creditsRemaining,
    httpStatus: gfResult.apiCode,
    apiStatus: gfResult.apiStatus,
    findingsCount: brokenCount,
    summary: `Checked ${totalLinks} links on ${validated.hostname}: ${workingCount} working, ${brokenCount} broken.`,
    normalized,
    raw: gfResult.rawBody
  };
}
var init_brokenLinkService = __esm({
  "src/server/services/brokenLinkService.ts"() {
    init_geekflareClient();
    init_ssrfGuard();
  }
});

// src/server/services/portScannerService.ts
import net3 from "node:net";
function classifyPort(port) {
  if (WEB_PORTS.has(port)) {
    return {
      category: "Web",
      exposureLevel: port === 8080 ? "Elevated Caution" : "Standard Public"
    };
  }
  if (ADMIN_PORTS.has(port)) {
    return {
      category: "Remote Admin",
      exposureLevel: "Sensitive Administrative"
    };
  }
  if (DB_PORTS.has(port)) {
    return {
      category: "Database",
      exposureLevel: "Sensitive Administrative"
    };
  }
  if (MAIL_PORTS.has(port)) {
    return {
      category: "Mail",
      exposureLevel: ELEVATED_CAUTION_PORTS.has(port) ? "Elevated Caution" : "Standard Public"
    };
  }
  return {
    category: "Network / Other",
    exposureLevel: "Informational"
  };
}
function parseCustomPorts(raw) {
  if (!raw || typeof raw !== "string") return [];
  const seen = /* @__PURE__ */ new Set();
  const ports = [];
  for (const part of raw.split(/[\s,;]+/)) {
    if (!part) continue;
    if (!/^\d+$/.test(part)) continue;
    const num = Number(part);
    if (Number.isInteger(num) && num >= 1 && num <= 65535 && !seen.has(num)) {
      seen.add(num);
      ports.push(num);
      if (ports.length >= 15) break;
    }
  }
  return ports;
}
async function probeTcpPort(ip, port) {
  return new Promise((resolve) => {
    const socket = net3.createConnection({ host: ip, port });
    let settled = false;
    const finish = (state) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(state);
    };
    socket.setTimeout(1500, () => finish("filtered"));
    socket.on("connect", () => finish("open"));
    socket.on("error", (err) => {
      if (err.code === "ECONNREFUSED") {
        finish("closed");
      } else {
        finish("filtered");
      }
    });
  });
}
async function runPortScan(targetInput, authorizationConfirmed, options) {
  if (authorizationConfirmed !== true) {
    throw new TargetValidationError(
      "Explicit authorization confirmation is required before running an Open Port Scan. Only scan systems you own or have permission to test.",
      403
    );
  }
  const startedAt = Date.now();
  const validated = await validateHostOrDomainTarget(targetInput, { allowIp: true });
  const gfResult = await callGeekflareEndpoint("/openport", {
    url: validated.hostname
  });
  const data = gfResult.data;
  const rawOpenPorts = Array.isArray(data.openPorts) && data.openPorts || Array.isArray(data.ports) && data.ports || Array.isArray(data.open) && data.open || [];
  const openPorts = rawOpenPorts.map((entry) => {
    if (typeof entry === "number") {
      const cls = classifyPort(entry);
      return {
        port: entry,
        protocol: "TCP",
        service: WELL_KNOWN_PORTS[entry] ?? "Unknown",
        state: "open",
        ...cls
      };
    }
    if (typeof entry === "string" && /^\d+$/.test(entry.trim())) {
      const portNum = Number(entry.trim());
      const cls = classifyPort(portNum);
      return {
        port: portNum,
        protocol: "TCP",
        service: WELL_KNOWN_PORTS[portNum] ?? "Unknown",
        state: "open",
        ...cls
      };
    }
    if (entry && typeof entry === "object") {
      const obj = entry;
      const portNum = Number(obj.port ?? obj.portNumber);
      if (!Number.isFinite(portNum)) return null;
      const cls = classifyPort(portNum);
      return {
        port: portNum,
        protocol: String(obj.protocol ?? "TCP").toUpperCase(),
        service: String(obj.service ?? obj.name ?? WELL_KNOWN_PORTS[portNum] ?? "Unknown"),
        state: String(obj.state ?? obj.status ?? "open").toLowerCase(),
        ...cls
      };
    }
    return null;
  }).filter((p) => p !== null);
  const customPortList = parseCustomPorts(options?.customPorts);
  let customPortsChecked;
  const pinnedIp = await resolvePinnedPublicIp(validated.hostname);
  if (customPortList.length > 0 && pinnedIp) {
    const probed = await Promise.all(
      customPortList.map(async (portNum) => {
        const state = await probeTcpPort(pinnedIp, portNum);
        const cls = classifyPort(portNum);
        return {
          port: portNum,
          protocol: "TCP",
          service: WELL_KNOWN_PORTS[portNum] ?? "Custom Port",
          state,
          ...cls
        };
      })
    );
    customPortsChecked = probed;
    for (const p of probed) {
      if (p.state === "open" && !openPorts.some((existing) => existing.port === p.port)) {
        openPorts.push(p);
      }
    }
  }
  openPorts.sort((a, b) => a.port - b.port);
  const scannedPortsCount = typeof data.scannedPorts === "number" ? data.scannedPorts : typeof data.totalScanned === "number" ? data.totalScanned : customPortsChecked ? customPortsChecked.length : null;
  const sensitiveCount = openPorts.filter(
    (p) => p.exposureLevel === "Sensitive Administrative"
  ).length;
  const resolvedIp = typeof data.host === "string" && data.host || typeof data.ip === "string" && data.ip || pinnedIp || void 0;
  const scanDurationMs = Date.now() - startedAt;
  const hostReachable = Boolean(resolvedIp) || openPorts.length > 0;
  const normalized = {
    kind: "openport",
    target: validated.hostname,
    resolvedIp,
    scannedPortsCount,
    openPorts,
    ...customPortsChecked ? { customPortsChecked } : {},
    scanStatus: gfResult.apiStatus || "completed",
    scanDurationMs,
    hostReachable
  };
  return {
    ok: true,
    tool: "openport",
    target: validated.hostname,
    timestamp: (/* @__PURE__ */ new Date()).toISOString(),
    durationMs: gfResult.durationMs,
    creditsUsed: gfResult.creditsUsed,
    creditsRemaining: gfResult.creditsRemaining,
    httpStatus: gfResult.apiCode,
    apiStatus: gfResult.apiStatus,
    findingsCount: sensitiveCount > 0 ? sensitiveCount : openPorts.length,
    summary: `Detected ${openPorts.length} open TCP port${openPorts.length === 1 ? "" : "s"} on ${validated.hostname}${sensitiveCount > 0 ? ` (${sensitiveCount} administrative/database service port${sensitiveCount === 1 ? "" : "s"} reachable)` : ""}.`,
    normalized,
    raw: gfResult.rawBody
  };
}
var WELL_KNOWN_PORTS, WEB_PORTS, ADMIN_PORTS, DB_PORTS, MAIL_PORTS, ELEVATED_CAUTION_PORTS;
var init_portScannerService = __esm({
  "src/server/services/portScannerService.ts"() {
    init_geekflareClient();
    init_ssrfGuard();
    WELL_KNOWN_PORTS = {
      21: "FTP",
      22: "SSH",
      23: "Telnet",
      25: "SMTP",
      53: "DNS",
      80: "HTTP",
      110: "POP3",
      143: "IMAP",
      443: "HTTPS",
      465: "SMTPS",
      587: "SMTP Submission",
      993: "IMAPS",
      995: "POP3S",
      1433: "MSSQL",
      3306: "MySQL",
      3389: "RDP",
      5432: "PostgreSQL",
      5900: "VNC",
      6379: "Redis",
      8080: "HTTP Alt",
      8443: "HTTPS Alt",
      27017: "MongoDB"
    };
    WEB_PORTS = /* @__PURE__ */ new Set([80, 443, 8e3, 8080, 8443]);
    ADMIN_PORTS = /* @__PURE__ */ new Set([21, 22, 23, 3389, 5900]);
    DB_PORTS = /* @__PURE__ */ new Set([1433, 3306, 5432, 6379, 27017]);
    MAIL_PORTS = /* @__PURE__ */ new Set([25, 110, 143, 465, 587, 993, 995]);
    ELEVATED_CAUTION_PORTS = /* @__PURE__ */ new Set([21, 23, 25, 110, 143, 8080]);
  }
});

// src/server/services/tlsService.ts
import tls2 from "node:tls";
function extractTlsVersions(data) {
  const versions = [];
  const candidates = [
    data.protocols,
    data.tlsVersions,
    data.supportedProtocols,
    data.sslVersions,
    data.protocol
  ];
  for (const c of candidates) {
    if (Array.isArray(c)) {
      for (const item of c) {
        if (typeof item === "string" && !versions.includes(item)) {
          versions.push(item);
        } else if (item && typeof item === "object") {
          const obj = item;
          const name = String(obj.name ?? obj.version ?? obj.protocol ?? "");
          const supported = obj.supported ?? obj.enabled ?? true;
          if (name && supported && !versions.includes(name)) {
            versions.push(name);
          }
        }
      }
    } else if (c && typeof c === "object") {
      for (const [k, v] of Object.entries(c)) {
        if (v === true || v === "supported" || v === "enabled") {
          versions.push(k);
        }
      }
    }
  }
  return versions;
}
function matchesSanPattern(hostname, pattern) {
  const host = hostname.toLowerCase();
  const pat = pattern.toLowerCase().trim();
  if (host === pat) return true;
  if (pat.startsWith("*.")) {
    const suffix = pat.slice(2);
    const parts = host.split(".");
    if (parts.length >= 2) {
      const parent = parts.slice(1).join(".");
      return parent === suffix;
    }
  }
  return false;
}
async function inspectLiveTlsHandshake(pinnedIp, servername) {
  return new Promise((resolve) => {
    const socket = tls2.connect(
      {
        host: pinnedIp,
        port: 443,
        servername,
        rejectUnauthorized: false
      },
      () => {
        try {
          const peer = socket.getPeerCertificate(true);
          const cipher = socket.getCipher();
          const protocol = socket.getProtocol();
          const sanNames = [];
          if (peer && typeof peer.subjectaltname === "string") {
            for (const entry of peer.subjectaltname.split(",")) {
              const cleaned = entry.trim().replace(/^DNS:/i, "").replace(/^IP Address:/i, "").trim();
              if (cleaned && !sanNames.includes(cleaned)) {
                sanNames.push(cleaned);
              }
            }
          }
          let hostnameMatch = null;
          if (sanNames.length > 0) {
            hostnameMatch = sanNames.some((san) => matchesSanPattern(servername, san));
          } else if (peer?.subject?.CN) {
            const cn = Array.isArray(peer.subject.CN) ? peer.subject.CN[0] : peer.subject.CN;
            if (cn) hostnameMatch = matchesSanPattern(servername, String(cn));
          }
          const certificateChain = [];
          const visited = /* @__PURE__ */ new Set();
          let cursor = peer;
          let depth = 0;
          while (cursor && cursor.subject && depth < 6) {
            const fingerprint = cursor.fingerprint256 || cursor.fingerprint || `${depth}_${cursor.serialNumber}`;
            if (visited.has(fingerprint)) break;
            visited.add(fingerprint);
            const subj = cursor.subject.CN || cursor.subject.O || JSON.stringify(cursor.subject);
            const iss = cursor.issuer?.CN || cursor.issuer?.O || JSON.stringify(cursor.issuer || {});
            certificateChain.push({
              subject: Array.isArray(subj) ? subj.join(", ") : String(subj),
              issuer: Array.isArray(iss) ? iss.join(", ") : String(iss),
              validFrom: cursor.valid_from || null,
              validTo: cursor.valid_to || null
            });
            if (!cursor.issuerCertificate || cursor.issuerCertificate === cursor) {
              break;
            }
            cursor = cursor.issuerCertificate;
            depth += 1;
          }
          socket.end();
          resolve({
            sanNames,
            hostnameMatch,
            negotiatedCipher: cipher?.name ? `${cipher.name}${cipher.version ? ` (${cipher.version})` : ""}` : null,
            negotiatedProtocol: protocol || null,
            certificateChain
          });
        } catch {
          socket.destroy();
          resolve(null);
        }
      }
    );
    socket.setTimeout(4e3, () => {
      socket.destroy();
      resolve(null);
    });
    socket.on("error", () => {
      socket.destroy();
      resolve(null);
    });
  });
}
async function runTlsScan(targetInput, options) {
  const validated = await validateHostOrDomainTarget(targetInput, { allowIp: false });
  const gfResult = await callGeekflareEndpoint("/tlsscan", {
    url: validated.url
  });
  const data = gfResult.data;
  const cert = data.certificate && typeof data.certificate === "object" && !Array.isArray(data.certificate) ? data.certificate : data;
  const issuerRaw = cert.issuer ?? data.issuer;
  let issuer = null;
  if (typeof issuerRaw === "string") {
    issuer = issuerRaw;
  } else if (issuerRaw && typeof issuerRaw === "object") {
    const issObj = issuerRaw;
    issuer = String(issObj.O ?? issObj.CN ?? issObj.organization ?? issObj.commonName ?? "") || JSON.stringify(issObj);
  }
  const subjectRaw = cert.subject ?? data.subject;
  let subject = null;
  if (typeof subjectRaw === "string") {
    subject = subjectRaw;
  } else if (subjectRaw && typeof subjectRaw === "object") {
    const subObj = subjectRaw;
    subject = String(subObj.CN ?? subObj.commonName ?? validated.hostname);
  }
  const validFrom = typeof cert.valid_from === "string" ? cert.valid_from : typeof cert.validFrom === "string" ? cert.validFrom : typeof cert.notBefore === "string" ? cert.notBefore : null;
  const validTo = typeof cert.valid_to === "string" ? cert.valid_to : typeof cert.validTo === "string" ? cert.validTo : typeof cert.notAfter === "string" ? cert.notAfter : typeof cert.expiry === "string" ? cert.expiry : null;
  let daysRemaining = null;
  if (validTo) {
    const expMs = Date.parse(validTo);
    if (!Number.isNaN(expMs)) {
      daysRemaining = Math.floor((expMs - Date.now()) / (1e3 * 60 * 60 * 24));
    }
  }
  const validExplicit = typeof cert.valid === "boolean" ? cert.valid : typeof data.valid === "boolean" ? data.valid : typeof data.certificateValid === "boolean" ? data.certificateValid : daysRemaining !== null ? daysRemaining > 0 : null;
  const tlsVersions = extractTlsVersions(data);
  const findings = [];
  const warnings = [];
  let liveInspection = null;
  if (options?.inspectChain !== false) {
    const pinnedIp = await resolvePinnedPublicIp(validated.hostname);
    if (pinnedIp) {
      liveInspection = await inspectLiveTlsHandshake(pinnedIp, validated.hostname);
    }
  }
  if (liveInspection?.negotiatedProtocol && !tlsVersions.includes(liveInspection.negotiatedProtocol)) {
    tlsVersions.push(liveInspection.negotiatedProtocol);
  }
  const sanNamesFromApi = Array.isArray(cert.subjectaltname) ? cert.subjectaltname.map(String) : typeof cert.subjectaltname === "string" ? cert.subjectaltname.split(",").map((s) => s.trim().replace(/^DNS:/i, "")) : void 0;
  const sanNames = sanNamesFromApi?.length ? sanNamesFromApi : liveInspection?.sanNames;
  const hostnameMatch = typeof data.hostnameMatch === "boolean" ? data.hostnameMatch : liveInspection?.hostnameMatch ?? null;
  const negotiatedCipher = typeof data.cipher === "string" && data.cipher || typeof data.negotiatedCipher === "string" && data.negotiatedCipher || liveInspection?.negotiatedCipher || null;
  const certificateChain = liveInspection?.certificateChain;
  if (validExplicit === false) {
    findings.push({
      severity: "critical",
      title: "Invalid or Expired Certificate",
      detail: "The server presented a TLS certificate that failed validity checks."
    });
  }
  if (hostnameMatch === false) {
    const msg = `Presented certificate SAN list does not match ${validated.hostname}.`;
    warnings.push(msg);
    findings.push({
      severity: "critical",
      title: "Certificate Hostname Mismatch",
      detail: msg
    });
  }
  if (daysRemaining !== null && daysRemaining <= 14) {
    const msg = daysRemaining <= 0 ? `Certificate expired ${Math.abs(daysRemaining)} days ago.` : `Certificate expires in ${daysRemaining} day(s).`;
    warnings.push(msg);
    findings.push({
      severity: daysRemaining <= 0 ? "critical" : "warning",
      title: "Certificate Expiration Window",
      detail: msg
    });
  }
  const legacyVersions = tlsVersions.filter((v) => /ssl|1\.0|1\.1/i.test(v));
  if (legacyVersions.length > 0) {
    const msg = `Deprecated protocol(s) supported: ${legacyVersions.join(", ")}.`;
    warnings.push(msg);
    findings.push({
      severity: "warning",
      title: "Legacy TLS/SSL Protocols Enabled",
      detail: msg
    });
  }
  if (Array.isArray(data.vulnerabilities)) {
    for (const vuln of data.vulnerabilities) {
      if (typeof vuln === "string") {
        warnings.push(vuln);
        findings.push({ severity: "warning", title: vuln, detail: vuln });
      } else if (vuln && typeof vuln === "object") {
        const vObj = vuln;
        const vulnerable = vObj.vulnerable ?? vObj.detected ?? true;
        if (vulnerable) {
          const title = String(vObj.name ?? vObj.id ?? "TLS Vulnerability");
          const detail = String(vObj.description ?? vObj.detail ?? title);
          warnings.push(`${title}: ${detail}`);
          findings.push({ severity: "critical", title, detail });
        }
      }
    }
  }
  if (Array.isArray(data.warnings)) {
    for (const w of data.warnings) {
      if (typeof w === "string" && !warnings.includes(w)) {
        warnings.push(w);
      }
    }
  }
  const normalized = {
    kind: "tls",
    target: validated.hostname,
    valid: validExplicit,
    issuer,
    subject,
    validFrom,
    validTo,
    daysRemaining,
    ...hostnameMatch !== null ? { hostnameMatch } : {},
    ...sanNames && sanNames.length > 0 ? { sanNames } : {},
    ...negotiatedCipher ? { negotiatedCipher } : {},
    tlsVersions,
    ...certificateChain && certificateChain.length > 0 ? { certificateChain } : {},
    findings,
    warnings
  };
  return {
    ok: true,
    tool: "tls",
    target: validated.hostname,
    timestamp: (/* @__PURE__ */ new Date()).toISOString(),
    durationMs: gfResult.durationMs,
    creditsUsed: gfResult.creditsUsed,
    creditsRemaining: gfResult.creditsRemaining,
    httpStatus: gfResult.apiCode,
    apiStatus: gfResult.apiStatus,
    findingsCount: findings.length,
    summary: validExplicit === false ? `TLS certificate validation failed for ${validated.hostname} (${findings.length} finding(s)).` : `TLS scan completed for ${validated.hostname}${issuer ? ` \xB7 Issuer: ${issuer}` : ""}${daysRemaining !== null ? ` \xB7 ${daysRemaining}d remaining` : ""}.`,
    normalized,
    raw: gfResult.rawBody
  };
}
var init_tlsService = __esm({
  "src/server/services/tlsService.ts"() {
    init_geekflareClient();
    init_ssrfGuard();
  }
});

// src/server/services/pingService.ts
function parseMs(val) {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string") {
    const cleaned = val.replace(/ms$/i, "").replace(/%$/, "").trim();
    const num = Number(cleaned);
    if (cleaned !== "" && Number.isFinite(num)) return num;
  }
  return null;
}
function classifyLatency(reachable, avgLatencyMs) {
  if (!reachable || avgLatencyMs === null) return "Unavailable";
  if (avgLatencyMs < 50) return "Low";
  if (avgLatencyMs < 120) return "Moderate";
  if (avgLatencyMs < 250) return "Elevated";
  return "High";
}
function classifyStability(reachable, packetLossPercent, jitterMs) {
  if (!reachable) return "Unreachable";
  if (packetLossPercent !== null && packetLossPercent > 0 || jitterMs !== null && jitterMs > 80) {
    return "Degraded";
  }
  if (jitterMs !== null && jitterMs > 30) {
    return "Variable";
  }
  return "Stable";
}
async function runPingScan(targetInput, options) {
  const validated = await validateHostOrDomainTarget(targetInput, { allowIp: true });
  const gfBody = {
    url: validated.hostname
  };
  if (typeof options?.attempts === "number" && options.attempts >= 1 && options.attempts <= 10) {
    gfBody.count = Math.round(options.attempts);
  }
  const gfResult = await callGeekflareEndpoint("/ping", gfBody);
  const data = gfResult.data;
  const rtt = data.rtt && typeof data.rtt === "object" && !Array.isArray(data.rtt) ? data.rtt : {};
  const minLatencyMs = parseMs(rtt.min ?? data.min ?? data.minLatency);
  const avgLatencyMs = parseMs(rtt.avg ?? data.avg ?? data.avgLatency ?? data.latency);
  const maxLatencyMs = parseMs(rtt.max ?? data.max ?? data.maxLatency);
  const responseTimeMs = parseMs(data.responseTime ?? data.time) ?? avgLatencyMs;
  const jitterMs = minLatencyMs !== null && maxLatencyMs !== null ? Math.max(0, Math.round((maxLatencyMs - minLatencyMs) * 10) / 10) : null;
  const packetsSent = parseMs(data.packetsSent ?? data.transmitted ?? data.sent);
  const packetsReceived = parseMs(data.packetsReceived ?? data.received ?? data.successful);
  const explicitFailed = parseMs(data.packetsFailed ?? data.failed ?? data.lost);
  const packetLossPercent = parseMs(data.packetLoss ?? data.loss);
  const successfulResponses = packetsReceived;
  const failedResponses = explicitFailed !== null ? explicitFailed : packetsSent !== null && packetsReceived !== null ? Math.max(0, packetsSent - packetsReceived) : null;
  const reachable = typeof data.alive === "boolean" ? data.alive : typeof data.reachable === "boolean" ? data.reachable : successfulResponses !== null ? successfulResponses > 0 : avgLatencyMs !== null || responseTimeMs !== null;
  const resolvedIp = typeof data.ip === "string" ? data.ip : typeof data.numeric_host === "string" ? data.numeric_host : void 0;
  const latencyClassification = classifyLatency(reachable, avgLatencyMs ?? responseTimeMs);
  const stabilityClassification = classifyStability(reachable, packetLossPercent, jitterMs);
  const normalized = {
    kind: "ping",
    target: validated.hostname,
    ...resolvedIp ? { resolvedIp } : {},
    reachable,
    responseTimeMs,
    minLatencyMs,
    avgLatencyMs,
    maxLatencyMs,
    ...jitterMs !== null ? { jitterMs } : {},
    packetLossPercent,
    successfulResponses,
    failedResponses,
    packetsSent,
    latencyClassification,
    stabilityClassification
  };
  return {
    ok: true,
    tool: "ping",
    target: validated.hostname,
    timestamp: (/* @__PURE__ */ new Date()).toISOString(),
    durationMs: gfResult.durationMs,
    creditsUsed: gfResult.creditsUsed,
    creditsRemaining: gfResult.creditsRemaining,
    httpStatus: gfResult.apiCode,
    apiStatus: gfResult.apiStatus,
    findingsCount: (!reachable ? 1 : 0) + (packetLossPercent !== null && packetLossPercent > 0 ? 1 : 0),
    summary: reachable ? `Ping to ${validated.hostname} succeeded${avgLatencyMs !== null ? ` (avg ${avgLatencyMs}ms \xB7 ${latencyClassification})` : responseTimeMs !== null ? ` (${responseTimeMs}ms)` : ""}${packetLossPercent !== null ? ` \xB7 ${packetLossPercent}% loss` : ""}.` : `Ping to ${validated.hostname} reported host unreachable or 100% packet loss.`,
    normalized,
    raw: gfResult.rawBody
  };
}
var init_pingService = __esm({
  "src/server/services/pingService.ts"() {
    init_geekflareClient();
    init_ssrfGuard();
  }
});

// src/server/services/loadTimeService.ts
function asNumber5(val) {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string") {
    const cleaned = val.replace(/ms$/i, "").trim();
    if (cleaned !== "" && Number.isFinite(Number(cleaned))) return Number(cleaned);
  }
  return null;
}
async function runLoadTimeScan(targetInput, _options) {
  const validated = await validateUrlTarget(targetInput, { allowIp: false });
  const gfResult = await callGeekflareEndpoint(
    "/loadtime",
    { url: validated.url },
    { timeoutMs: 45e3 }
  );
  const data = gfResult.data;
  const timings = data.timings && typeof data.timings === "object" && !Array.isArray(data.timings) ? data.timings : data;
  const dnsLookupTimeMs = asNumber5(
    timings.dnsLookupMs ?? timings.dnsLookup ?? timings.dns ?? timings.namelookup_time
  );
  const connectionTimeMs = asNumber5(
    timings.tcpConnectionMs ?? timings.connectionTimeMs ?? timings.connect ?? timings.connect_time
  );
  const tlsHandshakeTimeMs = asNumber5(
    timings.tlsHandshakeMs ?? timings.sslTimeMs ?? timings.tls ?? timings.appconnect_time
  );
  const serverResponseTimeMs = asNumber5(
    timings.timeToFirstByteMs ?? timings.ttfb ?? timings.serverResponseTimeMs ?? timings.starttransfer_time
  );
  const downloadTimeMs = asNumber5(
    timings.contentDownloadMs ?? timings.downloadTimeMs ?? timings.download
  );
  const totalLoadTimeMs = asNumber5(
    data.loadTimeMs ?? data.totalLoadTimeMs ?? data.loadTime ?? data.total_time ?? timings.total
  );
  const pageSizeBytes = asNumber5(
    data.pageSizeBytes ?? data.size_download ?? data.contentLength ?? data.pageSize ?? timings.size_download
  );
  const resourceCount = asNumber5(
    data.resourceCount ?? data.requests ?? data.requestCount ?? data.totalRequests
  );
  const httpStatus = asNumber5(data.statusCode ?? data.httpStatus ?? data.http_code);
  const stageCandidates = [
    { name: "DNS Lookup", ms: dnsLookupTimeMs },
    { name: "TCP Connection", ms: connectionTimeMs },
    { name: "TLS Handshake", ms: tlsHandshakeTimeMs },
    { name: "Server Response (TTFB)", ms: serverResponseTimeMs },
    { name: "Content Download", ms: downloadTimeMs }
  ];
  let bottleneckStage = null;
  let maxPhaseMs = -1;
  for (const stage of stageCandidates) {
    if (stage.ms !== null && stage.ms > maxPhaseMs) {
      maxPhaseMs = stage.ms;
      bottleneckStage = `${stage.name} (${stage.ms} ms)`;
    }
  }
  let performanceSummary = "Load telemetry captured.";
  if (totalLoadTimeMs !== null) {
    if (totalLoadTimeMs < 1e3) {
      performanceSummary = `Fast load (${totalLoadTimeMs}ms total)`;
    } else if (totalLoadTimeMs < 2500) {
      performanceSummary = `Moderate load (${totalLoadTimeMs}ms total)`;
    } else {
      performanceSummary = `Slow load (${totalLoadTimeMs}ms total \u2014 optimization recommended)`;
    }
  }
  const normalized = {
    kind: "loadtime",
    url: validated.url,
    totalLoadTimeMs,
    dnsLookupTimeMs,
    connectionTimeMs,
    tlsHandshakeTimeMs,
    serverResponseTimeMs,
    downloadTimeMs,
    ...pageSizeBytes !== null ? { pageSizeBytes } : {},
    ...resourceCount !== null ? { resourceCount } : {},
    httpStatus,
    performanceSummary,
    ...bottleneckStage ? { bottleneckStage } : {}
  };
  return {
    ok: true,
    tool: "loadtime",
    target: validated.url,
    timestamp: (/* @__PURE__ */ new Date()).toISOString(),
    durationMs: gfResult.durationMs,
    creditsUsed: gfResult.creditsUsed,
    creditsRemaining: gfResult.creditsRemaining,
    httpStatus,
    apiStatus: gfResult.apiStatus,
    findingsCount: totalLoadTimeMs !== null && totalLoadTimeMs >= 2500 ? 1 : 0,
    summary: totalLoadTimeMs !== null ? `${validated.hostname} loaded in ${totalLoadTimeMs}ms${serverResponseTimeMs !== null ? ` (TTFB ${serverResponseTimeMs}ms)` : ""}.` : `Load time analysis completed for ${validated.hostname}.`,
    normalized,
    raw: gfResult.rawBody
  };
}
var init_loadTimeService = __esm({
  "src/server/services/loadTimeService.ts"() {
    init_geekflareClient();
    init_ssrfGuard();
  }
});

// src/server/services/geminiService.ts
async function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured in server secrets.");
  }
  const { GoogleGenAI } = await import("@google/genai");
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build"
      }
    }
  });
}
function isGeminiConfigured() {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}
async function analyzeScanWithGemini(params) {
  const [{ ThinkingLevel }, ai] = await Promise.all([
    import("@google/genai"),
    getGeminiClient()
  ]);
  const prompt = [
    `Analyze the following real MeshPilot diagnostic scan result:`,
    `Tool: ${params.tool}`,
    `Target: ${params.target}`,
    `Summary: ${params.summary}`,
    `Structured Telemetry:`,
    JSON.stringify(params.normalized, null, 2).slice(0, 12e3),
    ``,
    `Provide:`,
    `1. Security & reliability posture assessment based strictly on the observed telemetry above (do not invent unseen findings).`,
    `2. Specific risks or anomalies detected (if none, confirm clean baseline).`,
    `3. Concrete, prioritized remediation or verification steps for an infrastructure/security engineer.`
  ].join("\n");
  const response = await ai.models.generateContent({
    model: "gemini-4-hydrogen",
    contents: prompt,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
      systemInstruction: "You are a senior network and application security analyst inside MeshPilot. Ground every observation strictly in the provided scan JSON. Be concise, technical, and actionable without hallucinating metrics."
    }
  });
  return (response.text ?? "").trim() || "No analysis generated.";
}
async function quickTriageWithGemini(params) {
  const ai = await getGeminiClient();
  const prompt = `In one concise sentence (max 28 words), summarize the operational priority for this ${params.tool} scan on "${params.target}": ${params.summary} (findingsCount=${params.findingsCount}).`;
  const response = await ai.models.generateContent({
    model: "gemini-3.1-flash-lite",
    contents: prompt
  });
  return (response.text ?? "").trim() || params.summary;
}
var init_geminiService = __esm({
  "src/server/services/geminiService.ts"() {
  }
});

// src/shared/analysisEngine.ts
function computeAssessment(findings) {
  if (findings.some((f) => f.severity === "critical")) return "Critical Issues Detected";
  if (findings.some((f) => f.severity === "high")) return "Action Required";
  if (findings.some((f) => f.severity === "medium" || f.severity === "low")) {
    return "Attention Recommended";
  }
  if (findings.some((f) => f.category === "informational")) {
    return "Healthy / Nominal";
  }
  return "Healthy / Nominal";
}
function dedupeRecommendations(findings, fallback) {
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const f of findings) {
    if (f.recommendation && !seen.has(f.recommendation)) {
      seen.add(f.recommendation);
      out.push(f.recommendation);
    }
  }
  for (const rec of fallback) {
    if (!seen.has(rec)) {
      seen.add(rec);
      out.push(rec);
    }
  }
  return out;
}
function analyzeDns(data) {
  const findings = [];
  const records = Array.isArray(data.records) ? data.records : [];
  const counts = data.countsByType ?? {};
  const aCount = counts.A ?? 0;
  const aaaaCount = counts.AAAA ?? 0;
  const nsCount = counts.NS ?? 0;
  const mxCount = counts.MX ?? 0;
  const soaCount = counts.SOA ?? 0;
  if (records.length === 0) {
    findings.push({
      id: "dns-no-records",
      severity: "high",
      category: "confirmed",
      title: "No DNS records returned",
      explanation: `No standard A, AAAA, CNAME, MX, TXT, NS, or SOA records were returned for ${data.domain}.`,
      impact: "Domains without DNS records cannot resolve web traffic or route email.",
      recommendation: "Verify domain registration status and confirm authoritative nameservers are delegated cleanly.",
      evidence: `Total records returned: 0 for ${data.domain}`
    });
  } else {
    if (aCount === 0 && (counts.CNAME ?? 0) === 0) {
      findings.push({
        id: "dns-missing-a",
        severity: "medium",
        category: "concern",
        title: "No IPv4 A or CNAME record detected at apex",
        explanation: "Neither an A record nor a CNAME record was found in the DNS lookup output.",
        impact: "Visitors on IPv4-only networks may be unable to reach the root hostname unless served via an alias.",
        recommendation: "Add an A record (or ANAME/ALIAS if using managed DNS) pointing to your edge server IPv4 address.",
        evidence: `A=${aCount}, CNAME=${counts.CNAME ?? 0}`
      });
    }
    if (aaaaCount === 0) {
      findings.push({
        id: "dns-missing-aaaa",
        severity: "informational",
        category: "informational",
        title: "No IPv6 AAAA record configured",
        explanation: "The domain resolves over IPv4 without an advertised IPv6 AAAA record.",
        impact: "IPv6-native clients must traverse carrier NAT64/DNS64 translation rather than connecting natively.",
        recommendation: "If your hosting provider or CDN supports IPv6, publish an AAAA record alongside your A record.",
        evidence: `AAAA=0 (A=${aCount})`
      });
    }
    if (nsCount < 2) {
      findings.push({
        id: "dns-ns-redundancy",
        severity: nsCount === 0 ? "high" : "medium",
        category: "concern",
        title: "Insufficient authoritative nameserver redundancy",
        explanation: `Only ${nsCount} NS record(s) were returned for ${data.domain}.`,
        impact: "Relying on fewer than two diverse authoritative nameservers risks total domain resolution failure during maintenance or outage.",
        recommendation: "Configure at least two geographically separated authoritative NS records.",
        evidence: `NS count=${nsCount}`
      });
    }
    if (soaCount === 0) {
      findings.push({
        id: "dns-missing-soa",
        severity: "low",
        category: "concern",
        title: "SOA record not observed in response",
        explanation: "No Start of Authority (SOA) record appeared in the returned record set.",
        impact: "SOA defines zone serials and negative caching behavior for recursive resolvers.",
        recommendation: "Verify authoritative zone configuration if inspecting an apex domain rather than a subdomain.",
        evidence: `SOA count=${soaCount}`
      });
    }
  }
  const emailSec = data.emailSecurity;
  if (emailSec) {
    if (!emailSec.spfPresent) {
      findings.push({
        id: "dns-missing-spf",
        severity: "medium",
        category: "confirmed",
        title: "Missing SPF (Sender Policy Framework) TXT policy",
        explanation: `No valid v=spf1 TXT record was found on ${data.domain}.`,
        impact: "Mail receivers cannot verify which mail servers are authorized to send email on behalf of your domain, increasing spoofing exposure.",
        recommendation: 'Publish a TXT record starting with "v=spf1" listing only legitimate outbound mail senders (or "v=spf1 -all" if the domain sends no email).',
        evidence: `SPF record present: false (MX records: ${mxCount})`
      });
    } else if (emailSec.spfRecord && /\+all\b/i.test(emailSec.spfRecord)) {
      findings.push({
        id: "dns-permissive-spf",
        severity: "high",
        category: "confirmed",
        title: 'Overly permissive SPF "+all" qualifier detected',
        explanation: 'The published SPF record ends with "+all", authorizing every IP on the internet to send mail for this domain.',
        impact: "Neutralizes SPF spoofing protection completely.",
        recommendation: 'Replace "+all" with "~all" (softfail) or "-all" (hardfail) after verifying authorized senders.',
        evidence: emailSec.spfRecord
      });
    }
    if (!emailSec.dmarcPresent) {
      findings.push({
        id: "dns-missing-dmarc",
        severity: "medium",
        category: "confirmed",
        title: "Missing DMARC policy (_dmarc TXT)",
        explanation: `No _dmarc.${data.domain} TXT policy starting with v=DMARC1 was detected.`,
        impact: "Receivers lack policy guidance (none/quarantine/reject) and reporting instructions when SPF or DKIM alignment fails.",
        recommendation: 'Publish a _dmarc TXT record starting with "v=DMARC1; p=quarantine; rua=mailto:..." (or p=none initially for monitoring).',
        evidence: `DMARC present: false on _dmarc.${data.domain}`
      });
    } else if (emailSec.dmarcPolicy === "none") {
      findings.push({
        id: "dns-dmarc-monitoring-only",
        severity: "low",
        category: "concern",
        title: "DMARC policy is set to monitoring mode (p=none)",
        explanation: 'DMARC exists, but its enforcement policy is currently "p=none".',
        impact: "Unauthenticated messages are logged in aggregate reports rather than quarantined or rejected.",
        recommendation: "After reviewing DMARC aggregate reports for legitimate senders, transition gradually to p=quarantine and p=reject.",
        evidence: emailSec.dmarcRecord || "p=none"
      });
    }
    if (emailSec.dkimChecked && emailSec.dkimPresent === false) {
      findings.push({
        id: "dns-dkim-not-found",
        severity: "low",
        category: "concern",
        title: `DKIM record not found for selector "${emailSec.dkimSelector}"`,
        explanation: `No DKIM public key TXT record resolved at ${emailSec.dkimSelector}._domainkey.${data.domain}.`,
        impact: "If your mail provider uses this selector, outgoing mail will lack cryptographic DKIM signatures.",
        recommendation: "Confirm the active DKIM selector name in your mail provider settings and publish the corresponding TXT/CNAME key.",
        evidence: `Selector queried: ${emailSec.dkimSelector}._domainkey.${data.domain}`
      });
    }
  }
  if ((data.duplicateRecordsCount ?? 0) > 0) {
    findings.push({
      id: "dns-duplicate-records",
      severity: "low",
      category: "confirmed",
      title: `${data.duplicateRecordsCount} duplicate DNS record entry(s) observed`,
      explanation: "Identical type/hostname/value entries appeared more than once in the lookup response.",
      impact: "Duplicate TXT/SPF records can create ambiguity or exceed DNS lookup limits.",
      recommendation: "Consolidate duplicate entries in your authoritative DNS zone.",
      evidence: `Duplicate record entries detected: ${data.duplicateRecordsCount}`
    });
  }
  const spfCount = records.filter((r) => r.type === "TXT" && /v=spf1/i.test(r.value)).length;
  if (spfCount > 1) {
    findings.push({
      id: "dns-multiple-spf",
      severity: "high",
      category: "confirmed",
      title: "Multiple SPF TXT records detected (RFC 7208 conflict)",
      explanation: `Found ${spfCount} separate v=spf1 TXT records. RFC 7208 permits at most one SPF record per hostname.`,
      impact: "Receiving mail servers typically return a PermError and fail SPF evaluation.",
      recommendation: "Merge all authorized mechanisms into a single v=spf1 TXT record.",
      evidence: `Count of v=spf1 TXT records: ${spfCount}`
    });
  }
  if (data.ttlSummary?.minTtl !== null && data.ttlSummary?.minTtl !== void 0 && data.ttlSummary.minTtl < 60) {
    findings.push({
      id: "dns-low-ttl",
      severity: "informational",
      category: "informational",
      title: `Very low TTL detected (${data.ttlSummary.minTtl}s)`,
      explanation: "One or more DNS records have a TTL below 60 seconds.",
      impact: "Extremely low TTLs increase authoritative DNS query volume and client resolution latency, though useful right before a migration.",
      recommendation: "Raise TTL to 300s\u20133600s once migrations complete unless fast failover is intentionally required.",
      evidence: `Min TTL=${data.ttlSummary.minTtl}s, Max TTL=${data.ttlSummary.maxTtl ?? "\u2014"}s`
    });
  }
  const assessment = computeAssessment(findings);
  return {
    tool: "dns",
    target: data.domain,
    overallAssessment: assessment,
    executiveSummary: `DNS analysis inspected ${records.length} record(s) across ${Object.keys(counts).length} type(s) for ${data.domain}. Email authentication check: SPF ${emailSec?.spfPresent ? "present" : "missing"}, DMARC ${emailSec?.dmarcPresent ? "present" : "missing"}.`,
    findings,
    recommendations: dedupeRecommendations(findings, [
      "Maintain at least two diverse authoritative nameservers and periodically review TTL settings."
    ]),
    limitations: [
      "DKIM records use provider-specific selectors; absence of a default selector does not prove DKIM is unconfigured under another custom selector.",
      "PTR reverse lookups reflect the IPv4/IPv6 addresses returned during this lookup and depend on upstream ISP/cloud PTR delegation."
    ],
    confirmedCount: findings.filter((f) => f.category === "confirmed").length,
    concernCount: findings.filter((f) => f.category === "concern").length,
    technicalMetrics: [
      { label: "Total Records", value: String(data.totalRecords ?? records.length) },
      { label: "Nameservers (NS)", value: String(nsCount) },
      { label: "MX Records", value: String(mxCount) },
      { label: "SPF Policy", value: emailSec?.spfPresent ? "Present" : "Missing" },
      { label: "DMARC Policy", value: emailSec?.dmarcPresent ? emailSec.dmarcPolicy || "Present" : "Missing" }
    ]
  };
}
function analyzeSiteStatus(data) {
  const findings = [];
  if (!data.available) {
    findings.push({
      id: "status-unavailable",
      severity: "critical",
      category: "confirmed",
      title: "Website endpoint unavailable",
      explanation: `The target ${data.url} did not return a reachable healthy response (${data.httpStatus ?? "No HTTP code"} \xB7 ${data.reason}).`,
      impact: "Users and API consumers attempting to reach this endpoint are experiencing downtime or connection failures.",
      recommendation: "Check origin server health, reverse proxy logs, DNS resolution, and TLS listener configuration immediately.",
      evidence: data.errorDetails || `HTTP ${data.httpStatus ?? "N/A"} \xB7 ${data.reason}`
    });
  } else if (data.httpStatus !== null && data.httpStatus >= 400) {
    findings.push({
      id: "status-http-error",
      severity: data.httpStatus >= 500 ? "critical" : "high",
      category: "confirmed",
      title: `HTTP ${data.httpStatus} response returned`,
      explanation: `The server responded with HTTP ${data.httpStatus} (${data.reason}).`,
      impact: "Client or server error responses indicate broken routing, authorization denials, or application failures.",
      recommendation: "Inspect web server error logs and application routing rules for the requested URL.",
      evidence: `HTTP Status=${data.httpStatus}, Final URL=${data.finalUrl}`
    });
  }
  if (data.responseTimeMs !== null && data.responseTimeMs >= 2e3) {
    findings.push({
      id: "status-slow-response",
      severity: data.responseTimeMs >= 4e3 ? "high" : "medium",
      category: "confirmed",
      title: `Elevated server response time (${data.responseTimeMs} ms)`,
      explanation: `Initial availability check completed in ${data.responseTimeMs} ms.`,
      impact: "Slow initial HTTP responses degrade user experience and risk upstream health check timeouts.",
      recommendation: "Profile backend execution time, database queries, and edge caching headers; run Load Time for stage breakdown.",
      evidence: `Response time=${data.responseTimeMs} ms`
    });
  }
  if (data.sslAvailable === false) {
    findings.push({
      id: "status-no-ssl",
      severity: "high",
      category: "confirmed",
      title: "HTTPS / TLS listener unreachable or invalid on port 443",
      explanation: "Probing HTTPS connectivity indicated TLS is unavailable or failed handshake.",
      impact: "Visitors cannot establish encrypted connections, causing browser security warnings.",
      recommendation: "Install a valid TLS certificate and enable HTTPS on port 443; verify with TLS Scan.",
      evidence: "SSL availability probe returned false"
    });
  }
  if (data.redirectDetected && data.finalUrl !== data.url) {
    findings.push({
      id: "status-redirected",
      severity: "informational",
      category: "informational",
      title: "Endpoint redirected before serving final response",
      explanation: `Requested URL ${data.url} resolved to ${data.finalUrl}.`,
      impact: "Expected for HTTP-to-HTTPS or apex canonicalization, but unnecessary extra hops add latency.",
      recommendation: "Run Redirect Check if you want to inspect every hop and verify 301 canonical behavior.",
      evidence: `${data.url} -> ${data.finalUrl}`
    });
  }
  if (data.protocolChecks && data.protocolChecks.length > 1) {
    const httpCheck = data.protocolChecks.find((p) => p.protocol === "http");
    const httpsCheck = data.protocolChecks.find((p) => p.protocol === "https");
    if (httpCheck?.available && httpsCheck?.available && !(httpCheck.redirectedTo || "").startsWith("https://")) {
      findings.push({
        id: "status-http-no-redirect",
        severity: "medium",
        category: "concern",
        title: "Plain HTTP served without explicit redirect to HTTPS",
        explanation: `HTTP probe (${httpCheck.url}) returned ${httpCheck.httpStatus ?? "OK"} without a Location redirect to HTTPS.`,
        impact: "Users typing the bare domain over HTTP may remain on unencrypted traffic.",
        recommendation: "Configure a permanent 301/308 redirect from HTTP (port 80) to HTTPS (port 443).",
        evidence: `HTTP status=${httpCheck.httpStatus ?? "N/A"}, redirect target=${httpCheck.redirectedTo ?? "none"}`
      });
    }
  }
  const assessment = computeAssessment(findings);
  return {
    tool: "status",
    target: data.url,
    overallAssessment: assessment,
    executiveSummary: `${data.url} is currently ${data.available ? "reachable" : "unavailable"} (HTTP ${data.httpStatus ?? "N/A"}, ${data.responseTimeMs !== null ? `${data.responseTimeMs} ms` : "response time unmeasured"}).`,
    findings,
    recommendations: dedupeRecommendations(findings, [
      "Schedule periodic availability checks and verify HTTPS HSTS headers remain active."
    ]),
    limitations: [
      "Site Status captures a point-in-time probe from the diagnostic runner rather than continuous 24/7 distributed pings.",
      "Exposed Server and Content-Type headers depend on origin server header policies."
    ],
    confirmedCount: findings.filter((f) => f.category === "confirmed").length,
    concernCount: findings.filter((f) => f.category === "concern").length,
    technicalMetrics: [
      { label: "Availability", value: data.available ? "Reachable" : "Unavailable" },
      { label: "HTTP Status", value: data.httpStatus !== null ? String(data.httpStatus) : data.reason },
      { label: "Response Time", value: data.responseTimeMs !== null ? `${data.responseTimeMs} ms` : "\u2014" },
      { label: "Final URL", value: data.finalUrl }
    ]
  };
}
function analyzeRedirect(data) {
  const findings = [];
  const chain = Array.isArray(data.chain) ? data.chain : [];
  if (data.hasLoop) {
    findings.push({
      id: "redirect-loop",
      severity: "critical",
      category: "confirmed",
      title: "Infinite redirect loop detected",
      explanation: "A URL in the redirect chain repeated, creating a circular redirect loop.",
      impact: "Browsers and crawlers abort loading with ERR_TOO_MANY_REDIRECTS, causing total site failure.",
      recommendation: "Inspect reverse proxy, CDN SSL mode (e.g. Flexible vs Full Strict), and web server rewrite rules to break the cycle.",
      evidence: data.errorDetails || `Loop observed across ${chain.length} hops`
    });
  }
  if (data.redirectCount > 2) {
    findings.push({
      id: "redirect-long-chain",
      severity: "medium",
      category: "confirmed",
      title: `Multi-hop redirect chain (${data.redirectCount} redirects)`,
      explanation: `Resolving ${data.originalUrl} required ${data.redirectCount} sequential HTTP redirects before reaching ${data.finalUrl}.`,
      impact: "Each extra redirect introduces an additional TCP/TLS/HTTP round trip, slowing First Contentful Paint and diluting search crawl efficiency.",
      recommendation: "Collapse intermediate hops (e.g., redirect http://www directly to https://apex in a single 301 response).",
      evidence: `Redirect count=${data.redirectCount}; final=${data.finalUrl}`
    });
  }
  const tempHops = chain.filter((h) => h.statusCode === 302 || h.statusCode === 307);
  if (tempHops.length > 0) {
    findings.push({
      id: "redirect-temporary-codes",
      severity: "low",
      category: "concern",
      title: `Temporary redirect status (${tempHops.map((h) => h.statusCode).join(", ")}) used`,
      explanation: "One or more hops returned a temporary 302 or 307 redirect instead of permanent 301/308.",
      impact: "Search engines may continue indexing the non-canonical source URL rather than transferring link equity to the final URL.",
      recommendation: "Use HTTP 301 or 308 for permanent domain, HTTPS, and www canonicalization rules.",
      evidence: `Temporary hops: ${tempHops.map((h) => `#${h.step} (${h.statusCode})`).join(", ")}`
    });
  }
  if (data.originalUrl.startsWith("http://") && !data.finalUrl.startsWith("https://")) {
    findings.push({
      id: "redirect-no-https-upgrade",
      severity: "high",
      category: "confirmed",
      title: "HTTP request did not upgrade to HTTPS",
      explanation: `Tracing ${data.originalUrl} ended at ${data.finalUrl} without upgrading to HTTPS.`,
      impact: "Plaintext HTTP traffic exposes session cookies and content to passive interception.",
      recommendation: "Enforce automatic 301/308 redirection from all HTTP URLs to HTTPS.",
      evidence: `Original=${data.originalUrl} -> Final=${data.finalUrl}`
    });
  }
  if (data.variantComparisons && data.variantComparisons.length > 1) {
    const finals = new Set(data.variantComparisons.map((v) => v.finalUrl.replace(/\/$/, "").toLowerCase()));
    if (finals.size > 1) {
      findings.push({
        id: "redirect-inconsistent-canonical",
        severity: "medium",
        category: "concern",
        title: "Inconsistent canonical destinations across HTTP/HTTPS/WWW variants",
        explanation: "Different URL variants (apex vs www or http vs https) resolved to different final destinations.",
        impact: "Split canonical URLs cause duplicate indexing and inconsistent cookie scopes.",
        recommendation: "Standardize all domain variants (http, https, www, non-www) onto one canonical HTTPS destination.",
        evidence: Array.from(finals).join(" vs ")
      });
    }
  }
  const assessment = computeAssessment(findings);
  return {
    tool: "redirect",
    target: data.originalUrl,
    overallAssessment: assessment,
    executiveSummary: data.hasLoop ? `Redirect loop detected while tracing ${data.originalUrl} (${data.redirectCount} hop(s)).` : `Traced ${data.redirectCount} redirect(s) from ${data.originalUrl} to ${data.finalUrl}.`,
    findings,
    recommendations: dedupeRecommendations(findings, [
      "Keep canonical redirects to a single 301/308 hop directly to your final HTTPS URL."
    ]),
    limitations: [
      "Redirect Check evaluates server-side HTTP Location headers; client-side JavaScript or HTML meta-refresh redirects are not HTTP redirect hops."
    ],
    confirmedCount: findings.filter((f) => f.category === "confirmed").length,
    concernCount: findings.filter((f) => f.category === "concern").length,
    technicalMetrics: [
      { label: "Original URL", value: data.originalUrl },
      { label: "Final Destination", value: data.finalUrl },
      { label: "Total Redirects", value: String(data.redirectCount) },
      { label: "Loop Detected", value: data.hasLoop ? "Yes" : "No" }
    ]
  };
}
function analyzeBrokenLinks(data) {
  const findings = [];
  const links = Array.isArray(data.links) ? data.links : [];
  const broken = links.filter((l) => l.broken);
  const notFound = broken.filter((l) => l.statusCode === 404);
  const forbidden = broken.filter((l) => l.statusCode === 403);
  const serverErr = broken.filter((l) => l.statusCode !== null && l.statusCode >= 500);
  const timeouts = broken.filter((l) => l.timedOut || l.errorCategory === "timeout" || l.statusCode === 0);
  if (notFound.length > 0) {
    findings.push({
      id: "brokenlink-404",
      severity: notFound.length >= 5 ? "high" : "medium",
      category: "confirmed",
      title: `${notFound.length} link(s) returning HTTP 404 Not Found`,
      explanation: "Target pages linked from the scanned page do not exist at the referenced URL.",
      impact: "Dead links frustrate visitors, break user journeys, and waste search engine crawl equity.",
      recommendation: "Update broken href targets to valid destinations or add 301 redirects for moved content.",
      evidence: notFound.slice(0, 5).map((l) => l.url).join(", ")
    });
  }
  if (serverErr.length > 0) {
    findings.push({
      id: "brokenlink-5xx",
      severity: "high",
      category: "confirmed",
      title: `${serverErr.length} link(s) returning 5xx server errors`,
      explanation: "Destination URLs responded with HTTP 500-series server errors.",
      impact: "Linked internal endpoints or upstream integrations are failing under request.",
      recommendation: "Prioritize investigating internal 5xx endpoints before external links.",
      evidence: serverErr.slice(0, 5).map((l) => `${l.url} (${l.statusCode})`).join(", ")
    });
  }
  if (forbidden.length > 0) {
    findings.push({
      id: "brokenlink-403",
      severity: "low",
      category: "concern",
      title: `${forbidden.length} link(s) returned HTTP 403 Forbidden`,
      explanation: "Destination servers rejected automated HTTP checks with 403 Forbidden.",
      impact: "Could indicate either genuinely restricted access or anti-bot WAF rules blocking automated link checkers.",
      recommendation: "Manually verify 403 external links in a browser and replace any that genuinely deny public access.",
      evidence: forbidden.slice(0, 5).map((l) => l.url).join(", ")
    });
  }
  if (timeouts.length > 0) {
    findings.push({
      id: "brokenlink-timeout",
      severity: "medium",
      category: "concern",
      title: `${timeouts.length} link(s) timed out or failed network connection`,
      explanation: "Automated link requests did not receive a timely HTTP response.",
      impact: "Visitors clicking these links may experience indefinite hangs or unreachable external domains.",
      recommendation: "Remove or replace stale third-party domains that no longer resolve or respond.",
      evidence: timeouts.slice(0, 5).map((l) => l.url).join(", ")
    });
  }
  if (broken.length === 0 && data.brokenLinks > 0) {
    findings.push({
      id: "brokenlink-summary-count",
      severity: "medium",
      category: "confirmed",
      title: `${data.brokenLinks} broken link(s) reported`,
      explanation: `Broken link probe flagged ${data.brokenLinks} non-working link(s) out of ${data.totalLinks}.`,
      impact: "Dead links degrade user trust and navigation integrity.",
      recommendation: "Inspect the detailed link table and repair or remove failing destinations.",
      evidence: `brokenLinks=${data.brokenLinks} / totalLinks=${data.totalLinks}`
    });
  }
  const assessment = computeAssessment(findings);
  return {
    tool: "brokenlink",
    target: data.targetUrl,
    overallAssessment: assessment,
    executiveSummary: `Audited ${data.totalLinks} link(s) on ${data.targetUrl}: ${data.workingLinks} working and ${data.brokenLinks} broken.`,
    findings,
    recommendations: dedupeRecommendations(findings, [
      "Re-run link audits after documentation updates, navigation edits, or CMS migrations."
    ]),
    limitations: [
      "Some external sites return 403 or block automated HEAD/GET link checkers despite loading normally in interactive browsers.",
      "Coverage reflects links discovered by the Geekflare broken-link crawl on the target page."
    ],
    confirmedCount: findings.filter((f) => f.category === "confirmed").length,
    concernCount: findings.filter((f) => f.category === "concern").length,
    technicalMetrics: [
      { label: "Total Links Scanned", value: String(data.totalLinks) },
      { label: "Working Links", value: String(data.workingLinks) },
      { label: "Broken Links", value: String(data.brokenLinks) },
      { label: "Internal / External", value: `${data.internalLinksCount ?? "\u2014"} / ${data.externalLinksCount ?? "\u2014"}` }
    ]
  };
}
function analyzeOpenPorts(data) {
  const findings = [];
  const openPorts = Array.isArray(data.openPorts) ? data.openPorts : [];
  const adminDb = openPorts.filter((p) => SENSITIVE_ADMIN_OR_DB_PORTS.has(p.port));
  const legacyPlain = openPorts.filter((p) => LEGACY_PLAINTEXT_PORTS.has(p.port));
  if (adminDb.length > 0) {
    findings.push({
      id: "openport-sensitive-exposure",
      severity: "medium",
      category: "concern",
      title: `Sensitive administrative or database port(s) reachable publicly (${adminDb.map((p) => p.port).join(", ")})`,
      explanation: `TCP probe observed open responses on port(s) commonly associated with remote management or database services (${adminDb.map((p) => `${p.port}/${p.service}`).join(", ")}). Note: an open port alone confirms network reachability, not a software vulnerability.`,
      impact: "Exposing management or database ports to the entire public internet increases brute-force and credential-stuffing surface if not strictly firewall-restricted.",
      recommendation: "Restrict administrative/database ports via VPN, SSH bastion, or IP allowlists rather than leaving them open to 0.0.0.0/0.",
      evidence: adminDb.map((p) => `Port ${p.port} (${p.protocol}) \xB7 ${p.service} \xB7 ${p.state}`).join("; ")
    });
  }
  if (legacyPlain.length > 0) {
    findings.push({
      id: "openport-plaintext-services",
      severity: "low",
      category: "concern",
      title: `Legacy or unencrypted service port(s) open (${legacyPlain.map((p) => p.port).join(", ")})`,
      explanation: `Ports commonly assigned to plaintext protocols (${legacyPlain.map((p) => `${p.port}/${p.service}`).join(", ")}) accepted connections.`,
      impact: "Plaintext protocols such as Telnet (23) or unencrypted FTP (21) risk credential exposure if used without TLS/SSH replacements.",
      recommendation: "Verify whether these ports are intentionally required; disable unused services or migrate to encrypted alternatives (SFTP/SSH/STARTTLS).",
      evidence: legacyPlain.map((p) => `Port ${p.port} \xB7 ${p.service}`).join("; ")
    });
  }
  if (openPorts.length > 0 && adminDb.length === 0 && legacyPlain.length === 0) {
    findings.push({
      id: "openport-standard-web",
      severity: "informational",
      category: "informational",
      title: `Standard public service port(s) open (${openPorts.map((p) => p.port).join(", ")})`,
      explanation: "Detected open ports align with expected public-facing services (such as HTTP/HTTPS).",
      impact: "Public web ports are expected for websites; keep underlying server software and TLS configurations patched.",
      recommendation: "Periodically verify firewall rules match only intended public services.",
      evidence: openPorts.map((p) => `${p.port}/${p.service}`).join(", ")
    });
  }
  const assessment = computeAssessment(findings);
  return {
    tool: "openport",
    target: data.target,
    overallAssessment: assessment,
    executiveSummary: `Authorized port scan for ${data.target} identified ${openPorts.length} open port(s)${data.resolvedIp ? ` on IP ${data.resolvedIp}` : ""}. Open port visibility reflects network reachability only and does not claim confirmed service vulnerabilities.`,
    findings,
    recommendations: dedupeRecommendations(findings, [
      "Apply least-privilege firewall rules and restrict remote administration ports to trusted operator IPs or VPNs."
    ]),
    limitations: [
      "An open TCP port indicates network reachability only; this tool never asserts a service is vulnerable solely because a port responds.",
      "Firewalls or rate-limiters may cause ports to report as filtered or timeout even when running internally."
    ],
    confirmedCount: findings.filter((f) => f.category === "confirmed").length,
    concernCount: findings.filter((f) => f.category === "concern").length,
    technicalMetrics: [
      { label: "Target", value: data.resolvedIp ? `${data.target} (${data.resolvedIp})` : data.target },
      { label: "Open Ports", value: String(openPorts.length) },
      { label: "Scan Status", value: data.scanStatus },
      { label: "Custom Ports Checked", value: String(data.customPortsChecked?.length ?? 0) }
    ]
  };
}
function analyzeTls(data) {
  const findings = [];
  if (data.valid === false) {
    findings.push({
      id: "tls-invalid-cert",
      severity: "critical",
      category: "confirmed",
      title: "TLS certificate validation failed",
      explanation: "The certificate presented by the server failed validity or trust verification.",
      impact: "Modern browsers block access with full-page security warnings, breaking visitor trust and API clients.",
      recommendation: "Renew or reissue a trusted certificate from a recognized Certificate Authority and deploy the full intermediate chain.",
      evidence: `valid=false \xB7 issuer=${data.issuer ?? "unknown"}`
    });
  }
  if (data.hostnameMatch === false) {
    findings.push({
      id: "tls-hostname-mismatch",
      severity: "critical",
      category: "confirmed",
      title: "Certificate Subject Alternative Name (SAN) does not match hostname",
      explanation: `The presented certificate SAN/CN does not cover ${data.target}.`,
      impact: "TLS clients reject connections when the requested hostname is missing from the certificate SAN list.",
      recommendation: `Reissue the certificate ensuring "${data.target}" is explicitly listed in the Subject Alternative Names.`,
      evidence: `Requested=${data.target}; Subject=${data.subject ?? "N/A"}; SANs=${(data.sanNames ?? []).join(", ") || "none"}`
    });
  }
  if (data.daysRemaining !== null) {
    if (data.daysRemaining <= 0) {
      findings.push({
        id: "tls-expired",
        severity: "critical",
        category: "confirmed",
        title: `Certificate expired ${Math.abs(data.daysRemaining)} day(s) ago`,
        explanation: `Certificate validity ended on ${data.validTo}.`,
        impact: "All HTTPS connections fail strict certificate expiration checks immediately.",
        recommendation: "Renew and install an active certificate immediately and automate renewal monitoring.",
        evidence: `validTo=${data.validTo} (${data.daysRemaining}d remaining)`
      });
    } else if (data.daysRemaining <= 14) {
      findings.push({
        id: "tls-expiring-soon",
        severity: "high",
        category: "confirmed",
        title: `Certificate expiring in ${data.daysRemaining} day(s)`,
        explanation: `The active TLS certificate expires on ${data.validTo}.`,
        impact: "Risk of imminent HTTPS outage if automated renewal (ACME/Certbot/managed SSL) stalls.",
        recommendation: "Verify automatic renewal jobs or manually renew before the 14-day threshold.",
        evidence: `daysRemaining=${data.daysRemaining}`
      });
    } else if (data.daysRemaining <= 30) {
      findings.push({
        id: "tls-expiring-30d",
        severity: "medium",
        category: "concern",
        title: `Certificate expires within 30 days (${data.daysRemaining}d left)`,
        explanation: "The certificate renewal window is approaching within one month.",
        impact: "Worth confirming automated renewal is healthy ahead of expiry.",
        recommendation: "Confirm auto-renewal hooks are active.",
        evidence: `daysRemaining=${data.daysRemaining}`
      });
    }
  }
  const versions = Array.isArray(data.tlsVersions) ? data.tlsVersions : [];
  const legacy = versions.filter((v) => /ssl|1\.0|1\.1/i.test(v));
  if (legacy.length > 0) {
    findings.push({
      id: "tls-deprecated-protocols",
      severity: "high",
      category: "confirmed",
      title: `Deprecated TLS/SSL protocol(s) enabled (${legacy.join(", ")})`,
      explanation: `Server supports legacy protocol version(s): ${legacy.join(", ")}.`,
      impact: "TLS 1.0, TLS 1.1, and SSLv3 suffer from known cryptographic weaknesses and fail modern compliance baselines.",
      recommendation: "Disable SSLv3, TLS 1.0, and TLS 1.1 on your load balancer or web server; serve only TLS 1.2 and TLS 1.3.",
      evidence: `Supported protocols: ${versions.join(", ")}`
    });
  }
  if (versions.length > 0 && !versions.some((v) => /1\.3/.test(v))) {
    findings.push({
      id: "tls-no-13",
      severity: "informational",
      category: "informational",
      title: "TLS 1.3 not detected in supported protocol list",
      explanation: "TLS 1.2 appears supported without TLS 1.3.",
      impact: "TLS 1.3 reduces handshake round trips and removes legacy cipher negotiation overhead.",
      recommendation: "Enable TLS 1.3 alongside TLS 1.2 on your CDN or origin TLS terminator.",
      evidence: `Protocols observed: ${versions.join(", ")}`
    });
  }
  for (const f of data.findings ?? []) {
    if (!findings.some((existing) => existing.title.toLowerCase() === f.title.toLowerCase())) {
      findings.push({
        id: `tls-api-${findings.length}`,
        severity: f.severity === "critical" ? "critical" : f.severity === "warning" ? "medium" : "informational",
        category: f.severity === "info" ? "informational" : "confirmed",
        title: f.title,
        explanation: f.detail,
        impact: "Reported directly by TLS inspection.",
        recommendation: "Review server TLS cipher suites and certificate configuration.",
        evidence: f.detail
      });
    }
  }
  const assessment = computeAssessment(findings);
  return {
    tool: "tls",
    target: data.target,
    overallAssessment: assessment,
    executiveSummary: `TLS inspection for ${data.target}: certificate ${data.valid === true ? "valid" : data.valid === false ? "invalid" : "checked"}${data.issuer ? ` (Issuer: ${data.issuer})` : ""}${data.daysRemaining !== null ? `, ${data.daysRemaining} day(s) remaining` : ""}.`,
    findings,
    recommendations: dedupeRecommendations(findings, [
      "Enforce TLS 1.2 and TLS 1.3 exclusively and automate certificate renewal checks."
    ]),
    limitations: [
      "Cipher enumeration and intermediate chain visibility depend on fields returned by the upstream TLS endpoint and direct TLS handshake inspection."
    ],
    confirmedCount: findings.filter((f) => f.category === "confirmed").length,
    concernCount: findings.filter((f) => f.category === "concern").length,
    technicalMetrics: [
      { label: "Certificate Valid", value: data.valid === true ? "Valid" : data.valid === false ? "Invalid" : "Unknown" },
      { label: "Issuer", value: data.issuer || "Not reported" },
      { label: "Days Remaining", value: data.daysRemaining !== null ? `${data.daysRemaining}d` : "\u2014" },
      { label: "TLS Protocols", value: versions.join(", ") || "Not reported" }
    ]
  };
}
function analyzePing(data) {
  const findings = [];
  if (!data.reachable) {
    findings.push({
      id: "ping-unreachable",
      severity: "critical",
      category: "confirmed",
      title: "Target host unreachable via Ping probe",
      explanation: `${data.target} did not respond to network ping probes.`,
      impact: "Host may be offline, routing may be disrupted, or upstream firewall policies drop ICMP packets.",
      recommendation: "Verify host uptime via Site Status (HTTP) and inspect firewall ICMP rules if ping monitoring is expected.",
      evidence: `reachable=false, packetLoss=${data.packetLossPercent ?? "100"}%`
    });
  } else {
    if (data.packetLossPercent !== null && data.packetLossPercent > 0) {
      findings.push({
        id: "ping-packet-loss",
        severity: data.packetLossPercent >= 20 ? "high" : "medium",
        category: "confirmed",
        title: `Packet loss observed (${data.packetLossPercent}%)`,
        explanation: `${data.packetLossPercent}% of transmitted probe packets failed to return a response.`,
        impact: "Packet loss causes TCP retransmissions, degraded page loads, and dropped API connections.",
        recommendation: "Monitor over repeated intervals to distinguish transient routing congestion from persistent link loss.",
        evidence: `Loss=${data.packetLossPercent}%, successful=${data.successfulResponses ?? "\u2014"}, failed=${data.failedResponses ?? "\u2014"}`
      });
    }
    const avg = data.avgLatencyMs ?? data.responseTimeMs;
    if (avg !== null && avg >= 200) {
      findings.push({
        id: "ping-high-latency",
        severity: avg >= 400 ? "high" : "medium",
        category: "concern",
        title: `Elevated network round-trip latency (${avg} ms avg)`,
        explanation: `Average measured ping latency was ${avg} ms.`,
        impact: "High baseline RTT amplifies TLS handshake and multi-request loading delays for distant users.",
        recommendation: "Evaluate regional CDN edge caching or multi-region hosting closer to primary traffic.",
        evidence: `avg=${avg}ms, min=${data.minLatencyMs ?? "\u2014"}ms, max=${data.maxLatencyMs ?? "\u2014"}ms`
      });
    }
    if (data.jitterMs !== null && data.jitterMs !== void 0 && data.jitterMs > 50) {
      findings.push({
        id: "ping-high-jitter",
        severity: "low",
        category: "concern",
        title: `Latency variance / jitter detected (${data.jitterMs} ms spread)`,
        explanation: `Difference between min (${data.minLatencyMs} ms) and max (${data.maxLatencyMs} ms) RTT exceeded 50 ms.`,
        impact: "Inconsistent network paths can cause unpredictable response times.",
        recommendation: "Run follow-up Ping checks and compare historical latency stability.",
        evidence: `min=${data.minLatencyMs}ms, max=${data.maxLatencyMs}ms, spread=${data.jitterMs}ms`
      });
    }
  }
  const assessment = computeAssessment(findings);
  return {
    tool: "ping",
    target: data.target,
    overallAssessment: assessment,
    executiveSummary: data.reachable ? `${data.target} is reachable${data.avgLatencyMs !== null ? ` with ${data.avgLatencyMs} ms average RTT` : ""}${data.packetLossPercent !== null ? ` and ${data.packetLossPercent}% packet loss` : ""}.` : `${data.target} did not return ICMP ping responses during this diagnostic check.`,
    findings,
    recommendations: dedupeRecommendations(findings, [
      "Compare Ping checks across multiple timestamps to establish baseline network stability."
    ]),
    limitations: [
      "Many cloud firewalls and CDNs drop ICMP echo requests while still serving HTTPS traffic normally; verify with Site Status if Ping fails."
    ],
    confirmedCount: findings.filter((f) => f.category === "confirmed").length,
    concernCount: findings.filter((f) => f.category === "concern").length,
    technicalMetrics: [
      { label: "Reachability", value: data.reachable ? "Reachable" : "Unreachable" },
      { label: "Avg Latency", value: data.avgLatencyMs !== null ? `${data.avgLatencyMs} ms` : data.responseTimeMs !== null ? `${data.responseTimeMs} ms` : "\u2014" },
      { label: "Packet Loss", value: data.packetLossPercent !== null ? `${data.packetLossPercent}%` : "\u2014" },
      { label: "Classification", value: data.latencyClassification || "Measured" }
    ]
  };
}
function analyzeLoadTime(data) {
  const findings = [];
  if (data.totalLoadTimeMs !== null && data.totalLoadTimeMs >= 2500) {
    findings.push({
      id: "loadtime-slow-total",
      severity: data.totalLoadTimeMs >= 4500 ? "high" : "medium",
      category: "confirmed",
      title: `Slow total page load (${data.totalLoadTimeMs} ms)`,
      explanation: `Total measured load duration for ${data.url} reached ${data.totalLoadTimeMs} ms.`,
      impact: "Page loads exceeding 2.5 seconds measurably increase user bounce rates and degrade Core Web Vitals.",
      recommendation: "Optimize the slowest measured phase (backend TTFB, asset compression, or CDN edge caching).",
      evidence: `totalLoadTimeMs=${data.totalLoadTimeMs}`
    });
  }
  if (data.serverResponseTimeMs !== null && data.serverResponseTimeMs >= 800) {
    findings.push({
      id: "loadtime-slow-ttfb",
      severity: data.serverResponseTimeMs >= 1500 ? "high" : "medium",
      category: "confirmed",
      title: `High Server Response Time / TTFB (${data.serverResponseTimeMs} ms)`,
      explanation: `Origin server took ${data.serverResponseTimeMs} ms before transmitting the first response byte.`,
      impact: "Every downstream HTML, CSS, and script fetch is delayed until TTFB completes.",
      recommendation: "Enable full-page/edge caching where appropriate, optimize database queries, and keep server runtimes warm.",
      evidence: `serverResponseTimeMs=${data.serverResponseTimeMs}`
    });
  }
  if (data.dnsLookupTimeMs !== null && data.dnsLookupTimeMs >= 200) {
    findings.push({
      id: "loadtime-slow-dns",
      severity: "low",
      category: "concern",
      title: `Elevated DNS resolution phase (${data.dnsLookupTimeMs} ms)`,
      explanation: `DNS lookup contributed ${data.dnsLookupTimeMs} ms to initial connection setup.`,
      impact: "Slow DNS resolution adds latency on first-time visits before TCP/TLS even begins.",
      recommendation: "Use an anycast managed DNS provider and maintain reasonable record TTLs.",
      evidence: `dnsLookupTimeMs=${data.dnsLookupTimeMs}`
    });
  }
  if (data.tlsHandshakeTimeMs !== null && data.tlsHandshakeTimeMs >= 300) {
    findings.push({
      id: "loadtime-slow-tls",
      severity: "low",
      category: "concern",
      title: `Slow TLS handshake duration (${data.tlsHandshakeTimeMs} ms)`,
      explanation: `TLS negotiation required ${data.tlsHandshakeTimeMs} ms.`,
      impact: "Slow TLS handshakes delay secure channel setup, particularly on mobile networks.",
      recommendation: "Enable TLS 1.3 (1-RTT), OCSP stapling, and edge TLS termination near visitors.",
      evidence: `tlsHandshakeTimeMs=${data.tlsHandshakeTimeMs}`
    });
  }
  if (data.httpStatus !== null && data.httpStatus >= 400) {
    findings.push({
      id: "loadtime-http-error",
      severity: data.httpStatus >= 500 ? "high" : "medium",
      category: "confirmed",
      title: `Load test returned HTTP ${data.httpStatus}`,
      explanation: `Page load measurement received HTTP status ${data.httpStatus}.`,
      impact: "Timing reflects an error response rather than healthy document delivery.",
      recommendation: "Verify the URL path returns HTTP 200 OK before benchmarking optimizations.",
      evidence: `httpStatus=${data.httpStatus}`
    });
  }
  const assessment = computeAssessment(findings);
  return {
    tool: "loadtime",
    target: data.url,
    overallAssessment: assessment,
    executiveSummary: `${data.performanceSummary}${data.bottleneckStage ? ` Primary measured stage: ${data.bottleneckStage}.` : ""}`,
    findings,
    recommendations: dedupeRecommendations(findings, [
      "Compare Load Time scans before and after caching or asset optimization changes."
    ]),
    limitations: [
      "Individual waterfall phases (DNS, TCP, TLS, TTFB, download) and page size are displayed strictly when returned by the upstream telemetry provider."
    ],
    confirmedCount: findings.filter((f) => f.category === "confirmed").length,
    concernCount: findings.filter((f) => f.category === "concern").length,
    technicalMetrics: [
      { label: "Total Load Time", value: data.totalLoadTimeMs !== null ? `${data.totalLoadTimeMs} ms` : "\u2014" },
      { label: "Server TTFB", value: data.serverResponseTimeMs !== null ? `${data.serverResponseTimeMs} ms` : "\u2014" },
      { label: "HTTP Status", value: data.httpStatus !== null ? String(data.httpStatus) : "\u2014" },
      { label: "Primary Stage", value: data.bottleneckStage || "Evaluated" }
    ]
  };
}
function analyzeScanResult(tool, normalized) {
  switch (normalized.kind) {
    case "dns":
      return analyzeDns(normalized);
    case "status":
      return analyzeSiteStatus(normalized);
    case "redirect":
      return analyzeRedirect(normalized);
    case "brokenlink":
      return analyzeBrokenLinks(normalized);
    case "openport":
      return analyzeOpenPorts(normalized);
    case "tls":
      return analyzeTls(normalized);
    case "ping":
      return analyzePing(normalized);
    case "loadtime":
      return analyzeLoadTime(normalized);
    default:
      return {
        tool,
        target: "unknown",
        overallAssessment: "Informational",
        executiveSummary: "Scan completed.",
        findings: [],
        recommendations: [],
        limitations: [],
        confirmedCount: 0,
        concernCount: 0,
        technicalMetrics: []
      };
  }
}
var SENSITIVE_ADMIN_OR_DB_PORTS, LEGACY_PLAINTEXT_PORTS;
var init_analysisEngine = __esm({
  "src/shared/analysisEngine.ts"() {
    SENSITIVE_ADMIN_OR_DB_PORTS = /* @__PURE__ */ new Set([21, 22, 23, 3306, 3389, 5432, 6379, 27017, 1433, 5900]);
    LEGACY_PLAINTEXT_PORTS = /* @__PURE__ */ new Set([21, 23, 25, 110, 143]);
  }
});

// src/server/reports/reportGenerator.ts
import fs5 from "node:fs";
import path5 from "node:path";
function sanitizeFileSlug(input) {
  return input.toLowerCase().replace(/^https?:\/\//, "").replace(/[^a-z0-9.-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "target";
}
function buildReportFileName(tool, target, format) {
  const datePart = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  return `meshpilot-${tool}-${sanitizeFileSlug(target)}-${datePart}.${format}`;
}
function csvEscape(val) {
  let s = val === null || val === void 0 ? "" : String(val);
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}
function toCsvRow(cells) {
  return cells.map(csvEscape).join(",");
}
function buildCsvReport(input, analysis) {
  const lines = [];
  const toolTitle = input.toolTitle || TOOL_TITLES[input.tool];
  lines.push(toCsvRow(["MeshPilot Diagnostic Report", toolTitle]));
  lines.push(toCsvRow(["Scan Reference ID", input.scanId]));
  lines.push(toCsvRow(["Target", input.target]));
  lines.push(toCsvRow(["Scan Timestamp", input.scanTimestamp]));
  lines.push(toCsvRow(["Duration (ms)", input.durationMs]));
  lines.push(toCsvRow(["Overall Assessment", analysis.overallAssessment]));
  lines.push(toCsvRow(["Executive Summary", analysis.executiveSummary]));
  lines.push("");
  const norm = input.normalized;
  if (norm.kind === "dns") {
    const dns3 = norm;
    lines.push(toCsvRow(["Type", "Hostname", "Value", "TTL (s)", "Priority"]));
    for (const r of dns3.records) {
      lines.push(toCsvRow([r.type, r.hostname, r.value, r.ttl ?? "", r.priority ?? ""]));
    }
    if (dns3.propagationChecks && dns3.propagationChecks.length > 0) {
      lines.push("");
      lines.push(toCsvRow(["Resolver", "Resolver IP", "Status", "Latency (ms)", "Resolved IPs"]));
      for (const p of dns3.propagationChecks) {
        lines.push(toCsvRow([p.resolver, p.resolverIp, p.status, p.latencyMs, p.records.join(" | ")]));
      }
    }
  } else if (norm.kind === "status") {
    const st = norm;
    lines.push(toCsvRow(["Metric", "Value"]));
    lines.push(toCsvRow(["URL", st.url]));
    lines.push(toCsvRow(["Final URL", st.finalUrl]));
    lines.push(toCsvRow(["Available", st.available ? "Yes" : "No"]));
    lines.push(toCsvRow(["HTTP Status", st.httpStatus ?? st.reason]));
    lines.push(toCsvRow(["Response Time (ms)", st.responseTimeMs ?? ""]));
    lines.push(toCsvRow(["SSL Available", st.sslAvailable === null || st.sslAvailable === void 0 ? "" : String(st.sslAvailable)]));
    lines.push(toCsvRow(["Server Header", st.serverHeader ?? ""]));
    lines.push(toCsvRow(["Content Type", st.contentType ?? ""]));
    if (st.protocolChecks && st.protocolChecks.length > 0) {
      lines.push("");
      lines.push(toCsvRow(["Protocol", "URL", "Available", "HTTP Status", "Response Time (ms)", "Redirect Target"]));
      for (const pc of st.protocolChecks) {
        lines.push(toCsvRow([pc.protocol.toUpperCase(), pc.url, pc.available ? "Yes" : "No", pc.httpStatus ?? "", pc.responseTimeMs ?? "", pc.redirectedTo ?? ""]));
      }
    }
  } else if (norm.kind === "redirect") {
    const rd = norm;
    lines.push(toCsvRow(["Step", "Status Code", "URL", "Location Header", "Duration (ms)"]));
    for (const hop of rd.chain) {
      lines.push(toCsvRow([hop.step, hop.statusCode ?? "", hop.url, hop.location ?? "Final", hop.durationMs ?? ""]));
    }
    if (rd.variantComparisons && rd.variantComparisons.length > 0) {
      lines.push("");
      lines.push(toCsvRow(["Variant", "Start URL", "Final URL", "Hops", "Final Status", "Loop"]));
      for (const v of rd.variantComparisons) {
        lines.push(toCsvRow([v.label, v.startUrl, v.finalUrl, v.hopCount, v.finalStatus ?? "", v.hasLoop ? "Yes" : "No"]));
      }
    }
  } else if (norm.kind === "brokenlink") {
    const bl = norm;
    lines.push(toCsvRow(["Status Code", "Broken", "Scope", "Category", "Destination URL", "Anchor Text", "Source Page"]));
    for (const l of bl.links) {
      lines.push(
        toCsvRow([
          l.statusCode ?? "ERR",
          l.broken ? "Broken" : "OK",
          l.scope ?? "",
          l.errorCategory ?? "",
          l.url,
          l.anchorText ?? "",
          l.sourcePage
        ])
      );
    }
  } else if (norm.kind === "openport") {
    const op = norm;
    lines.push(toCsvRow(["Port", "Protocol", "Service", "Category", "Exposure Level", "State"]));
    for (const p of op.openPorts) {
      lines.push(toCsvRow([p.port, p.protocol, p.service, p.category ?? "", p.exposureLevel ?? "", p.state]));
    }
    if (op.customPortsChecked && op.customPortsChecked.length > 0) {
      lines.push("");
      lines.push(toCsvRow(["Custom Port", "Protocol", "Service", "State"]));
      for (const cp of op.customPortsChecked) {
        lines.push(toCsvRow([cp.port, cp.protocol, cp.service, cp.state]));
      }
    }
  } else if (norm.kind === "tls") {
    const tls3 = norm;
    lines.push(toCsvRow(["Property", "Value"]));
    lines.push(toCsvRow(["Target", tls3.target]));
    lines.push(toCsvRow(["Valid", tls3.valid === null ? "Unknown" : tls3.valid ? "Valid" : "Invalid"]));
    lines.push(toCsvRow(["Issuer", tls3.issuer ?? ""]));
    lines.push(toCsvRow(["Subject", tls3.subject ?? ""]));
    lines.push(toCsvRow(["Valid From", tls3.validFrom ?? ""]));
    lines.push(toCsvRow(["Valid To", tls3.validTo ?? ""]));
    lines.push(toCsvRow(["Days Remaining", tls3.daysRemaining ?? ""]));
    lines.push(toCsvRow(["Hostname Match", tls3.hostnameMatch === null || tls3.hostnameMatch === void 0 ? "" : String(tls3.hostnameMatch)]));
    lines.push(toCsvRow(["Negotiated Cipher", tls3.negotiatedCipher ?? ""]));
    lines.push(toCsvRow(["TLS Versions", tls3.tlsVersions.join(" | ")]));
    lines.push(toCsvRow(["SAN Names", (tls3.sanNames ?? []).join(" | ")]));
  } else if (norm.kind === "ping") {
    const ping = norm;
    lines.push(toCsvRow(["Metric", "Value"]));
    lines.push(toCsvRow(["Target", ping.target]));
    lines.push(toCsvRow(["Resolved IP", ping.resolvedIp ?? ""]));
    lines.push(toCsvRow(["Reachable", ping.reachable ? "Yes" : "No"]));
    lines.push(toCsvRow(["Min Latency (ms)", ping.minLatencyMs ?? ""]));
    lines.push(toCsvRow(["Avg Latency (ms)", ping.avgLatencyMs ?? ping.responseTimeMs ?? ""]));
    lines.push(toCsvRow(["Max Latency (ms)", ping.maxLatencyMs ?? ""]));
    lines.push(toCsvRow(["Jitter Spread (ms)", ping.jitterMs ?? ""]));
    lines.push(toCsvRow(["Packet Loss (%)", ping.packetLossPercent ?? ""]));
    lines.push(toCsvRow(["Latency Classification", ping.latencyClassification ?? ""]));
    lines.push(toCsvRow(["Stability Classification", ping.stabilityClassification ?? ""]));
  } else if (norm.kind === "loadtime") {
    const lt = norm;
    lines.push(toCsvRow(["Phase", "Duration (ms) / Value"]));
    lines.push(toCsvRow(["Total Load Time (ms)", lt.totalLoadTimeMs ?? ""]));
    lines.push(toCsvRow(["DNS Lookup (ms)", lt.dnsLookupTimeMs ?? ""]));
    lines.push(toCsvRow(["TCP Connection (ms)", lt.connectionTimeMs ?? ""]));
    lines.push(toCsvRow(["TLS Handshake (ms)", lt.tlsHandshakeTimeMs ?? ""]));
    lines.push(toCsvRow(["Server TTFB (ms)", lt.serverResponseTimeMs ?? ""]));
    lines.push(toCsvRow(["Content Download (ms)", lt.downloadTimeMs ?? ""]));
    lines.push(toCsvRow(["Bottleneck Stage", lt.bottleneckStage ?? ""]));
    if (lt.pageSizeBytes !== null && lt.pageSizeBytes !== void 0) {
      lines.push(toCsvRow(["Page Size (bytes)", lt.pageSizeBytes]));
    }
    if (lt.resourceCount !== null && lt.resourceCount !== void 0) {
      lines.push(toCsvRow(["Resource Count", lt.resourceCount]));
    }
  }
  lines.push("");
  lines.push(toCsvRow(["Severity", "Classification", "Finding Title", "Evidence", "Recommendation"]));
  for (const f of analysis.findings) {
    lines.push(toCsvRow([f.severity.toUpperCase(), f.category, f.title, f.evidence, f.recommendation]));
  }
  return {
    buffer: Buffer.from(lines.join("\r\n"), "utf8"),
    mimeType: "text/csv; charset=utf-8",
    fileName: buildReportFileName(input.tool, input.target, "csv"),
    analysis
  };
}
function buildJsonReport(input, analysis) {
  const payload = {
    platform: "MeshPilot",
    tagline: "Monitor. Secure. Optimize.",
    reportVersion: "2.0",
    generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
    scanReferenceId: input.scanId,
    tool: input.tool,
    toolTitle: input.toolTitle || TOOL_TITLES[input.tool],
    target: input.target,
    scanTimestamp: input.scanTimestamp,
    durationMs: input.durationMs,
    summary: input.summary,
    analysis,
    ...input.aiAnalysis ? { aiPostureNotes: input.aiAnalysis } : {},
    telemetry: input.normalized
  };
  return {
    buffer: Buffer.from(JSON.stringify(payload, null, 2), "utf8"),
    mimeType: "application/json; charset=utf-8",
    fileName: buildReportFileName(input.tool, input.target, "json"),
    analysis
  };
}
function severityColor(severity) {
  switch (severity) {
    case "critical":
      return "#DC2626";
    case "high":
      return "#EA580C";
    case "medium":
      return "#D97706";
    case "low":
      return "#2563EB";
    default:
      return "#059669";
  }
}
function assessmentColor(assessment) {
  switch (assessment) {
    case "Critical Issues Detected":
      return "#DC2626";
    case "Action Required":
      return "#EA580C";
    case "Attention Recommended":
      return "#D97706";
    default:
      return "#059669";
  }
}
async function buildPdfReport(input, analysis) {
  const { default: PDFDocument } = await import("pdfkit");
  const doc = new PDFDocument({
    size: "A4",
    margin: 44,
    bufferPages: true,
    info: {
      Title: `MeshPilot ${input.toolTitle || TOOL_TITLES[input.tool]} Report - ${input.target}`,
      Author: "MeshPilot Security & Network Diagnostics",
      Subject: `Diagnostic scan report for ${input.target}`
    }
  });
  const chunks = [];
  doc.on("data", (chunk) => chunks.push(chunk));
  const donePromise = new Promise((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const leftX = doc.page.margins.left;
  const bottomLimit = doc.page.height - doc.page.margins.bottom - 24;
  const ensureSpace = (neededHeight) => {
    if (doc.y + neededHeight > bottomLimit) {
      doc.addPage();
    }
  };
  const drawSectionTitle = (title) => {
    ensureSpace(34);
    doc.moveDown(0.4);
    const y = doc.y;
    doc.rect(leftX, y, 3, 14).fill("#10B981");
    doc.fillColor("#0F172A").font("Helvetica-Bold").fontSize(12).text(title, leftX + 10, y + 1, { width: pageWidth - 10 });
    doc.moveDown(0.5);
  };
  const drawKeyValueGrid = (rows) => {
    const colWidth = (pageWidth - 12) / 2;
    for (let i = 0; i < rows.length; i += 2) {
      ensureSpace(40);
      const y = doc.y;
      const pair = rows.slice(i, i + 2);
      pair.forEach((cell, idx) => {
        const x = leftX + idx * (colWidth + 12);
        doc.roundedRect(x, y, colWidth, 34, 4).fillAndStroke("#F8FAFC", "#E2E8F0");
        doc.fillColor("#64748B").font("Helvetica").fontSize(7.5).text(cell.label.toUpperCase(), x + 8, y + 6, { width: colWidth - 16, lineBreak: false });
        doc.fillColor("#0F172A").font("Helvetica-Bold").fontSize(9.5).text(cell.value || "\u2014", x + 8, y + 17, { width: colWidth - 16, ellipsis: true, lineBreak: false });
      });
      doc.y = y + 40;
    }
  };
  const drawHorizontalBarChart = (title, items) => {
    if (items.length === 0) return;
    ensureSpace(26 + items.length * 22);
    doc.fillColor("#334155").font("Helvetica-Bold").fontSize(9.5).text(title, leftX, doc.y);
    doc.moveDown(0.3);
    const maxVal = Math.max(...items.map((i) => i.value), 1);
    const labelW = 135;
    const valueW = 72;
    const barTrackW = pageWidth - labelW - valueW - 12;
    for (const item of items) {
      ensureSpace(22);
      const y = doc.y;
      doc.fillColor("#334155").font("Helvetica").fontSize(8.5).text(item.label, leftX, y + 2, { width: labelW, ellipsis: true, lineBreak: false });
      const trackX = leftX + labelW + 6;
      doc.roundedRect(trackX, y + 2, barTrackW, 10, 3).fill("#E2E8F0");
      const fillW = item.value > 0 ? Math.max(6, Math.round(item.value / maxVal * barTrackW)) : 0;
      if (fillW > 0) {
        doc.roundedRect(trackX, y + 2, fillW, 10, 3).fill(item.color || "#10B981");
      }
      doc.fillColor("#0F172A").font("Helvetica-Bold").fontSize(8.5).text(item.display, trackX + barTrackW + 6, y + 2, {
        width: valueW,
        align: "right",
        lineBreak: false
      });
      doc.y = y + 18;
    }
    doc.moveDown(0.3);
  };
  const drawSimpleTable = (headers, colWidths, rows) => {
    if (rows.length === 0) return;
    const renderHeader = () => {
      ensureSpace(24);
      const y = doc.y;
      doc.rect(leftX, y, pageWidth, 20).fill("#0F172A");
      let x = leftX;
      headers.forEach((h, idx) => {
        doc.fillColor("#F8FAFC").font("Helvetica-Bold").fontSize(8).text(h, x + 6, y + 6, { width: colWidths[idx] - 12, lineBreak: false, ellipsis: true });
        x += colWidths[idx];
      });
      doc.y = y + 22;
    };
    renderHeader();
    rows.slice(0, 60).forEach((row, rIdx) => {
      const rowHeight = 20;
      if (doc.y + rowHeight > bottomLimit) {
        doc.addPage();
        renderHeader();
      }
      const y = doc.y;
      doc.rect(leftX, y, pageWidth, rowHeight).fill(rIdx % 2 === 0 ? "#FFFFFF" : "#F8FAFC");
      doc.moveTo(leftX, y + rowHeight).lineTo(leftX + pageWidth, y + rowHeight).strokeColor("#E2E8F0").lineWidth(0.5).stroke();
      let x = leftX;
      row.forEach((cell, idx) => {
        doc.fillColor("#1E293B").font("Helvetica").fontSize(7.8).text(cell || "\u2014", x + 6, y + 6, {
          width: colWidths[idx] - 12,
          lineBreak: false,
          ellipsis: true
        });
        x += colWidths[idx];
      });
      doc.y = y + rowHeight;
    });
    if (rows.length > 60) {
      doc.moveDown(0.3);
      doc.fillColor("#64748B").font("Helvetica-Oblique").fontSize(8).text(`Showing first 60 of ${rows.length} entries. Export CSV or JSON for complete row archive.`);
    }
    doc.moveDown(0.5);
  };
  const headerY = doc.y;
  doc.roundedRect(leftX, headerY, pageWidth, 68, 6).fill("#090E1A");
  const logoPath = path5.resolve(process.cwd(), "public/assets/aistudio/logo-128_8b9eedd3.png");
  let textOffsetX = leftX + 14;
  if (fs5.existsSync(logoPath)) {
    try {
      doc.image(logoPath, leftX + 14, headerY + 14, { width: 40, height: 40 });
      textOffsetX = leftX + 64;
    } catch {
    }
  }
  doc.fillColor("#10B981").font("Helvetica-Bold").fontSize(9).text("MESHPILOT \xB7 MONITOR. SECURE. OPTIMIZE.", textOffsetX, headerY + 14);
  doc.fillColor("#F8FAFC").font("Helvetica-Bold").fontSize(16).text(`${input.toolTitle || TOOL_TITLES[input.tool]} Diagnostic Report`, textOffsetX, headerY + 27);
  doc.fillColor("#94A3B8").font("Helvetica").fontSize(8.5).text(`Target: ${input.target}   |   Ref: ${input.scanId}`, textOffsetX, headerY + 47, {
    width: pageWidth - (textOffsetX - leftX) - 12,
    ellipsis: true,
    lineBreak: false
  });
  doc.y = headerY + 80;
  drawKeyValueGrid([
    { label: "Target Asset", value: input.target },
    { label: "Scan Reference ID", value: input.scanId },
    { label: "Scan Timestamp", value: new Date(input.scanTimestamp).toLocaleString() },
    { label: "Execution Duration", value: `${input.durationMs} ms` }
  ]);
  ensureSpace(34);
  const badgeY = doc.y;
  const assessColor = assessmentColor(analysis.overallAssessment);
  doc.roundedRect(leftX, badgeY, pageWidth, 26, 4).fill("#F1F5F9");
  doc.rect(leftX, badgeY, 5, 26).fill(assessColor);
  doc.fillColor("#334155").font("Helvetica-Bold").fontSize(9).text("OVERALL ASSESSMENT:", leftX + 12, badgeY + 8, { continued: true }).fillColor(assessColor).text(`  ${analysis.overallAssessment.toUpperCase()}`, { continued: true }).fillColor("#475569").font("Helvetica").text(`   (${analysis.confirmedCount} confirmed \xB7 ${analysis.concernCount} review item(s))`);
  doc.y = badgeY + 34;
  drawSectionTitle("1. Executive Summary");
  doc.fillColor("#1E293B").font("Helvetica").fontSize(9.5).text(analysis.executiveSummary, leftX, doc.y, { width: pageWidth, lineGap: 3 });
  if (input.aiAnalysis) {
    doc.moveDown(0.5);
    ensureSpace(45);
    doc.fillColor("#0F172A").font("Helvetica-Bold").fontSize(9.5).text("Security Posture Commentary:");
    doc.fillColor("#334155").font("Helvetica").fontSize(8.8).text(input.aiAnalysis, leftX, doc.y + 2, { width: pageWidth, lineGap: 2.5 });
  }
  drawSectionTitle("2. Technical Results & Telemetry");
  drawKeyValueGrid(analysis.technicalMetrics);
  const norm = input.normalized;
  if (norm.kind === "dns") {
    const dns3 = norm;
    const typeItems = Object.entries(dns3.countsByType).map(([type, count]) => ({
      label: `${type} Records`,
      value: count,
      display: String(count),
      color: "#10B981"
    }));
    drawHorizontalBarChart("DNS Record Distribution by Type", typeItems);
    if (dns3.emailSecurity) {
      drawKeyValueGrid([
        { label: "SPF Policy", value: dns3.emailSecurity.spfPresent ? "Configured" : "Missing" },
        {
          label: "DMARC Policy",
          value: dns3.emailSecurity.dmarcPresent ? `Present (${dns3.emailSecurity.dmarcPolicy || "configured"})` : "Missing"
        },
        {
          label: "TTL Range (Min / Max)",
          value: dns3.ttlSummary?.minTtl !== null && dns3.ttlSummary?.minTtl !== void 0 ? `${dns3.ttlSummary.minTtl}s / ${dns3.ttlSummary.maxTtl ?? "\u2014"}s` : "Not reported"
        },
        { label: "Nameservers Count", value: String(dns3.nameservers?.length ?? 0) }
      ]);
    }
    drawSimpleTable(
      ["Type", "Hostname", "Record Value", "TTL"],
      [54, 130, pageWidth - 234, 50],
      dns3.records.map((r) => [
        r.type,
        r.hostname,
        r.value,
        r.ttl !== null && r.ttl !== void 0 ? `${r.ttl}s` : "\u2014"
      ])
    );
    if (dns3.propagationChecks && dns3.propagationChecks.length > 0) {
      drawSimpleTable(
        ["Resolver", "Resolver IP", "Status", "Resolved Addresses"],
        [120, 85, 65, pageWidth - 270],
        dns3.propagationChecks.map((p) => [
          p.resolver,
          p.resolverIp,
          p.status === "ok" ? `${p.latencyMs}ms` : "Error",
          p.records.join(", ") || p.error || "\u2014"
        ])
      );
    }
  } else if (norm.kind === "status") {
    const st = norm;
    if (st.protocolChecks && st.protocolChecks.length > 0) {
      drawSimpleTable(
        ["Protocol", "URL", "Status", "Latency", "Redirect Location"],
        [60, 145, 70, 65, pageWidth - 340],
        st.protocolChecks.map((p) => [
          p.protocol.toUpperCase(),
          p.url,
          p.httpStatus ? String(p.httpStatus) : p.error || "Failed",
          p.responseTimeMs !== null ? `${p.responseTimeMs}ms` : "\u2014",
          p.redirectedTo || "None"
        ])
      );
    }
    if (st.responseHeaders && Object.keys(st.responseHeaders).length > 0) {
      drawSimpleTable(
        ["Response Header", "Observed Value"],
        [160, pageWidth - 160],
        Object.entries(st.responseHeaders).map(([k, v]) => [k, v])
      );
    }
  } else if (norm.kind === "redirect") {
    const rd = norm;
    drawHorizontalBarChart("Redirect Hop Code Breakdown", [
      { label: "Permanent (301/308)", value: rd.permanentCount ?? 0, display: String(rd.permanentCount ?? 0), color: "#10B981" },
      { label: "Temporary (302/307)", value: rd.temporaryCount ?? 0, display: String(rd.temporaryCount ?? 0), color: "#D97706" },
      { label: "Total Redirect Hops", value: rd.redirectCount, display: String(rd.redirectCount), color: "#3B82F6" }
    ]);
    drawSimpleTable(
      ["Hop", "Status", "URL", "Location Header"],
      [42, 56, (pageWidth - 98) / 2, (pageWidth - 98) / 2],
      rd.chain.map((h) => [
        `#${h.step}`,
        h.statusCode ? String(h.statusCode) : "\u2014",
        h.url,
        h.location || "Final Destination"
      ])
    );
    if (rd.variantComparisons && rd.variantComparisons.length > 0) {
      drawSimpleTable(
        ["Variant", "Hops", "Status", "Final Destination"],
        [95, 45, 55, pageWidth - 195],
        rd.variantComparisons.map((v) => [
          v.label,
          String(v.hopCount),
          v.finalStatus ? String(v.finalStatus) : v.error || "ERR",
          v.finalUrl
        ])
      );
    }
  } else if (norm.kind === "brokenlink") {
    const bl = norm;
    drawHorizontalBarChart("Link Health Distribution", [
      { label: "Working Links", value: bl.workingLinks, display: String(bl.workingLinks), color: "#10B981" },
      { label: "Broken Links", value: bl.brokenLinks, display: String(bl.brokenLinks), color: "#DC2626" },
      { label: "Redirected Links", value: bl.redirectedLinks ?? 0, display: String(bl.redirectedLinks ?? 0), color: "#D97706" }
    ]);
    const brokenFirst = [...bl.links].sort((a, b) => Number(b.broken) - Number(a.broken));
    drawSimpleTable(
      ["Status", "Scope", "Destination URL", "Anchor / Source"],
      [60, 62, pageWidth - 262, 140],
      brokenFirst.map((l) => [
        `${l.statusCode ?? "ERR"} ${l.broken ? "Fail" : "OK"}`,
        l.scope || "\u2014",
        l.url,
        l.anchorText || l.sourcePage
      ])
    );
  } else if (norm.kind === "openport") {
    const op = norm;
    drawSimpleTable(
      ["Port", "Proto", "Service", "Category", "Exposure Note", "State"],
      [48, 46, 100, 95, pageWidth - 344, 55],
      op.openPorts.map((p) => [
        String(p.port),
        p.protocol,
        p.service,
        p.category || "Network",
        p.exposureLevel || "Informational",
        p.state.toUpperCase()
      ])
    );
    if (op.customPortsChecked && op.customPortsChecked.length > 0) {
      drawSimpleTable(
        ["Custom Port", "Protocol", "Service", "Probed State"],
        [90, 80, pageWidth - 270, 100],
        op.customPortsChecked.map((cp) => [
          String(cp.port),
          cp.protocol,
          cp.service,
          cp.state.toUpperCase()
        ])
      );
    }
  } else if (norm.kind === "tls") {
    const tls3 = norm;
    drawKeyValueGrid([
      {
        label: "Hostname / SAN Match",
        value: tls3.hostnameMatch === true ? "Verified Match" : tls3.hostnameMatch === false ? "Mismatch Detected" : "Not Reported"
      },
      { label: "Negotiated Cipher", value: tls3.negotiatedCipher || "Not reported" },
      { label: "Valid From", value: tls3.validFrom || "\u2014" },
      { label: "Valid To", value: tls3.validTo || "\u2014" }
    ]);
    if (tls3.certificateChain && tls3.certificateChain.length > 0) {
      drawSimpleTable(
        ["Chain Subject", "Issuer", "Valid To"],
        [165, 165, pageWidth - 330],
        tls3.certificateChain.map((c) => [c.subject, c.issuer, c.validTo || "\u2014"])
      );
    }
  } else if (norm.kind === "ping") {
    const ping = norm;
    const rttBars = [];
    if (ping.minLatencyMs !== null) {
      rttBars.push({ label: "Minimum RTT", value: ping.minLatencyMs, display: `${ping.minLatencyMs} ms`, color: "#10B981" });
    }
    if (ping.avgLatencyMs !== null) {
      rttBars.push({ label: "Average RTT", value: ping.avgLatencyMs, display: `${ping.avgLatencyMs} ms`, color: "#3B82F6" });
    }
    if (ping.maxLatencyMs !== null) {
      rttBars.push({ label: "Maximum RTT", value: ping.maxLatencyMs, display: `${ping.maxLatencyMs} ms`, color: "#D97706" });
    }
    drawHorizontalBarChart("Round-Trip Latency Profile (ms)", rttBars);
  } else if (norm.kind === "loadtime") {
    const lt = norm;
    const phaseBars = [
      { label: "DNS Lookup", value: lt.dnsLookupTimeMs, color: "#3B82F6" },
      { label: "TCP Connect", value: lt.connectionTimeMs, color: "#0EA5E9" },
      { label: "TLS Handshake", value: lt.tlsHandshakeTimeMs, color: "#6366F1" },
      { label: "Server TTFB", value: lt.serverResponseTimeMs, color: "#10B981" },
      { label: "Content Download", value: lt.downloadTimeMs, color: "#14B8A6" }
    ].filter((p) => p.value !== null && p.value !== void 0).map((p) => ({ label: p.label, value: p.value, display: `${p.value} ms`, color: p.color }));
    drawHorizontalBarChart("Page Load Timing Breakdown (ms)", phaseBars);
  }
  drawSectionTitle("3. Identified Issues & Diagnostic Findings");
  if (analysis.findings.length === 0) {
    doc.fillColor("#059669").font("Helvetica").fontSize(9.5).text("No issues or configuration warnings were flagged for this diagnostic scan.");
    doc.moveDown(0.4);
  } else {
    for (const finding of analysis.findings) {
      ensureSpace(64);
      const y = doc.y;
      const col = severityColor(finding.severity);
      doc.roundedRect(leftX, y, pageWidth, 56, 4).fillAndStroke("#F8FAFC", "#E2E8F0");
      doc.rect(leftX, y, 4, 56).fill(col);
      doc.fillColor(col).font("Helvetica-Bold").fontSize(8).text(
        `${finding.severity.toUpperCase()}  \xB7  ${finding.category === "confirmed" ? "CONFIRMED" : finding.category === "concern" ? "POTENTIAL CONCERN" : "INFORMATIONAL"}`,
        leftX + 12,
        y + 7,
        { lineBreak: false }
      );
      doc.fillColor("#0F172A").font("Helvetica-Bold").fontSize(9.5).text(finding.title, leftX + 12, y + 18, { width: pageWidth - 24, ellipsis: true, lineBreak: false });
      doc.fillColor("#334155").font("Helvetica").fontSize(8.2).text(`${finding.explanation} Evidence: ${finding.evidence}`, leftX + 12, y + 32, {
        width: pageWidth - 24,
        height: 20,
        ellipsis: true
      });
      doc.y = y + 62;
    }
  }
  drawSectionTitle("4. Recommended Remediation & Next Steps");
  analysis.recommendations.forEach((rec, idx) => {
    ensureSpace(24);
    doc.fillColor("#0F172A").font("Helvetica-Bold").fontSize(8.8).text(`${idx + 1}. `, leftX, doc.y, { continued: true }).font("Helvetica").fillColor("#334155").text(rec, { width: pageWidth - 16, lineGap: 2 });
    doc.moveDown(0.25);
  });
  drawSectionTitle("5. Technical Scope & Limitations");
  analysis.limitations.forEach((lim) => {
    ensureSpace(22);
    doc.fillColor("#475569").font("Helvetica").fontSize(8.3).text(`\u2022 ${lim}`, leftX, doc.y, { width: pageWidth, lineGap: 2 });
    doc.moveDown(0.2);
  });
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i += 1) {
    doc.switchToPage(i);
    const footerY = doc.page.height - 28;
    doc.moveTo(leftX, footerY - 6).lineTo(leftX + pageWidth, footerY - 6).strokeColor("#CBD5E1").lineWidth(0.5).stroke();
    doc.fillColor("#64748B").font("Helvetica").fontSize(7.5).text(
      `MeshPilot Security Core  \xB7  Ref: ${input.scanId}  \xB7  Generated ${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}`,
      leftX,
      footerY,
      { width: pageWidth - 80, lineBreak: false }
    );
    doc.fillColor("#475569").font("Helvetica-Bold").fontSize(7.5).text(`Page ${i + 1} of ${range.count}`, leftX + pageWidth - 80, footerY, {
      width: 80,
      align: "right",
      lineBreak: false
    });
  }
  doc.end();
  const buffer = await donePromise;
  return {
    buffer,
    mimeType: "application/pdf",
    fileName: buildReportFileName(input.tool, input.target, "pdf"),
    analysis
  };
}
async function generateReportArtifact(input, format) {
  const analysis = analyzeScanResult(input.tool, input.normalized);
  if (format === "csv") {
    return buildCsvReport(input, analysis);
  }
  if (format === "json") {
    return buildJsonReport(input, analysis);
  }
  return buildPdfReport(input, analysis);
}
var TOOL_TITLES;
var init_reportGenerator = __esm({
  "src/server/reports/reportGenerator.ts"() {
    init_analysisEngine();
    TOOL_TITLES = {
      dns: "DNS Records",
      status: "Site Status",
      redirect: "Redirect Check",
      brokenlink: "Broken Link Check",
      openport: "Open Port Scanner",
      tls: "TLS Scan",
      ping: "Ping",
      loadtime: "Load Time"
    };
  }
});

// src/server/reports/reportJobManager.ts
import crypto6 from "node:crypto";
function pruneExpiredJobs() {
  const now = Date.now();
  for (const [id, job] of jobs.entries()) {
    if (job.expiresAtMs <= now) {
      jobs.delete(id);
    }
  }
  if (jobs.size > MAX_STORED_JOBS) {
    const sorted = [...jobs.values()].sort((a, b) => a.expiresAtMs - b.expiresAtMs);
    for (const stale of sorted.slice(0, jobs.size - MAX_STORED_JOBS)) {
      jobs.delete(stale.jobId);
    }
  }
}
function toPublicJobStatus(job) {
  return {
    jobId: job.jobId,
    status: job.status,
    format: job.format,
    tool: job.tool,
    target: job.target,
    fileName: job.fileName,
    ...job.fileSizeBytes !== void 0 ? { fileSizeBytes: job.fileSizeBytes } : {},
    ...job.error ? { error: job.error } : {},
    createdAt: job.createdAt
  };
}
function enqueueReportJob(userId, input, format) {
  pruneExpiredJobs();
  const jobId = `job_${Date.now()}_${crypto6.randomBytes(6).toString("hex")}`;
  const fileName = buildReportFileName(input.tool, input.target, format);
  const job = {
    jobId,
    userId,
    format,
    status: "queued",
    tool: input.tool,
    target: input.target,
    fileName,
    mimeType: format === "pdf" ? "application/pdf" : format === "csv" ? "text/csv; charset=utf-8" : "application/json; charset=utf-8",
    createdAt: (/* @__PURE__ */ new Date()).toISOString(),
    expiresAtMs: Date.now() + JOB_TTL_MS
  };
  jobs.set(jobId, job);
  setImmediate(async () => {
    const existing = jobs.get(jobId);
    if (!existing) return;
    existing.status = "processing";
    try {
      const artifact = await generateReportArtifact(input, format);
      existing.buffer = artifact.buffer;
      existing.mimeType = artifact.mimeType;
      existing.fileName = artifact.fileName;
      existing.fileSizeBytes = artifact.buffer.byteLength;
      existing.status = "completed";
    } catch (err) {
      existing.status = "failed";
      existing.error = err instanceof Error ? err.message : "Report generation failed.";
    }
  });
  return toPublicJobStatus(job);
}
function getOwnedReportJobStatus(userId, jobId) {
  pruneExpiredJobs();
  const job = jobs.get(jobId);
  if (!job || job.userId !== userId) return null;
  return toPublicJobStatus(job);
}
function getOwnedReportJobDownload(userId, jobId) {
  pruneExpiredJobs();
  const job = jobs.get(jobId);
  if (!job || job.userId !== userId || job.status !== "completed" || !job.buffer) {
    return null;
  }
  return {
    fileName: job.fileName,
    mimeType: job.mimeType,
    buffer: job.buffer
  };
}
function deleteOwnedReportJob(userId, jobId) {
  const job = jobs.get(jobId);
  if (!job || job.userId !== userId) return false;
  return jobs.delete(jobId);
}
function getReportEngineMetrics() {
  pruneExpiredJobs();
  let activeJobs = 0;
  let completedJobsInMemory = 0;
  for (const job of jobs.values()) {
    if (job.status === "queued" || job.status === "processing") {
      activeJobs += 1;
    } else if (job.status === "completed") {
      completedJobsInMemory += 1;
    }
  }
  return { activeJobs, completedJobsInMemory };
}
var JOB_TTL_MS, MAX_STORED_JOBS, jobs;
var init_reportJobManager = __esm({
  "src/server/reports/reportJobManager.ts"() {
    init_reportGenerator();
    JOB_TTL_MS = 30 * 60 * 1e3;
    MAX_STORED_JOBS = 200;
    jobs = /* @__PURE__ */ new Map();
  }
});

// src/server/cms/cmsService.ts
import crypto7 from "node:crypto";
import fs6 from "node:fs";
import os4 from "node:os";
import path6 from "node:path";
function getUploadsRootDir() {
  const custom = process.env.MESHPILOT_UPLOADS_DIR?.trim();
  if (custom) {
    return path6.resolve(custom);
  }
  return process.env.VERCEL ? path6.join(os4.tmpdir(), ".meshpilot-uploads") : path6.resolve(process.cwd(), ".meshpilot-uploads");
}
function slugifyText(input) {
  return input.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 96);
}
function checkPublicCmsRateLimit(req, bucketKey, maxRequests = 10, windowMs = 15 * 60 * 1e3) {
  const ip = getClientIp(req);
  const key = `${bucketKey}:${ip}`;
  const now = Date.now();
  const cutoff = now - windowMs;
  const recent = (PUBLIC_FORM_IP_HITS.get(key) ?? []).filter((ts) => ts > cutoff);
  if (recent.length >= maxRequests) {
    const retryAfterSeconds = Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1e3));
    PUBLIC_FORM_IP_HITS.set(key, recent);
    return { allowed: false, retryAfterSeconds };
  }
  recent.push(now);
  PUBLIC_FORM_IP_HITS.set(key, recent);
  return { allowed: true };
}
function isHoneypotTriggered(body) {
  if (!body || typeof body !== "object") return false;
  const obj = body;
  const trap = obj.website_hp ?? obj.hpField ?? obj._gotcha;
  return typeof trap === "string" && trap.trim().length > 0;
}
function hasCmsPermission(role, uid, email, permission) {
  const record = resolveAdminRoleRecord(uid, email);
  const effective = resolveEffectiveCmsPermissions(role, record?.cmsPermissions);
  return effective.includes(permission);
}
function getAdminAllowedCmsSections(role, uid, email) {
  const record = resolveAdminRoleRecord(uid, email);
  return resolveEffectiveCmsPermissions(role, record?.cmsPermissions);
}
function isBlogPostPubliclyVisible(post, nowMs = Date.now()) {
  if (post.status === "published") return true;
  if (post.status === "scheduled" && post.scheduledAt) {
    const ms = Date.parse(post.scheduledAt);
    return Number.isFinite(ms) && ms <= nowMs;
  }
  return false;
}
function detectMagicType(buf) {
  if (buf.length >= 5 && buf.subarray(0, 5).toString("ascii") === "%PDF-") {
    return "pdf";
  }
  if (buf.length >= 8 && buf[0] === 208 && buf[1] === 207 && buf[2] === 17 && buf[3] === 224 && buf[4] === 161 && buf[5] === 177 && buf[6] === 26 && buf[7] === 225) {
    return "doc";
  }
  if (buf.length >= 4 && buf[0] === 80 && buf[1] === 75 && buf[2] === 3 && buf[3] === 4) {
    return "zip";
  }
  if (buf.length >= 8 && buf[0] === 137 && buf[1] === 80 && buf[2] === 78 && buf[3] === 71 && buf[4] === 13 && buf[5] === 10 && buf[6] === 26 && buf[7] === 10) {
    return "png";
  }
  if (buf.length >= 3 && buf[0] === 255 && buf[1] === 216 && buf[2] === 255) {
    return "jpeg";
  }
  if (buf.length >= 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") {
    return "webp";
  }
  return "other";
}
function isMostlyUtf8Text(buf) {
  const sample = buf.subarray(0, Math.min(buf.length, 4096));
  for (let i = 0; i < sample.length; i += 1) {
    const b = sample[i];
    if (b === 0) return false;
  }
  return true;
}
function sanitizeSafeExtension(ext) {
  const cleaned = ext.toLowerCase().replace(/[^.a-z0-9]/g, "");
  return cleaned.startsWith(".") ? cleaned : `.${cleaned}`;
}
function saveUploadedFile(payload, category) {
  const rawName = typeof payload.fileName === "string" ? path6.basename(payload.fileName.trim()) : "";
  const rawBase64 = typeof payload.contentBase64 === "string" ? payload.contentBase64.trim() : "";
  if (!rawName || !rawBase64) {
    return { ok: false, error: "Uploaded file name and content are required." };
  }
  const ext = sanitizeSafeExtension(path6.extname(rawName));
  const maxBytes = category === "cms_media" ? 3 * 1024 * 1024 : 5 * 1024 * 1024;
  const maxMbLabel = category === "cms_media" ? "3 MB" : "5 MB";
  if (category === "resume" && !RESUME_EXTENSIONS.has(ext)) {
    return { ok: false, error: "Resumes must be .pdf, .doc, or .docx files." };
  }
  if (category === "security_attachment" && !SECURITY_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      error: "Attachments must be .pdf, .txt, .log, .json, .png, .jpg, .jpeg, or .webp files."
    };
  }
  if (category === "cms_media" && !MEDIA_EXTENSIONS.has(ext)) {
    return { ok: false, error: "Images must be .png, .jpg, .jpeg, or .webp files." };
  }
  const normalizedB64 = rawBase64.includes(",") ? rawBase64.split(",").pop() || "" : rawBase64;
  if (!/^[A-Za-z0-9+/=\s]+$/.test(normalizedB64)) {
    return { ok: false, error: "Uploaded file encoding is invalid." };
  }
  const buffer = Buffer.from(normalizedB64, "base64");
  if (buffer.byteLength === 0) {
    return { ok: false, error: "Uploaded file is empty." };
  }
  if (buffer.byteLength > maxBytes) {
    return { ok: false, error: `Uploaded file exceeds the ${maxMbLabel} limit.` };
  }
  const magic = detectMagicType(buffer);
  let verifiedMime = "application/octet-stream";
  if (ext === ".pdf") {
    if (magic !== "pdf") return { ok: false, error: "File contents do not match PDF signature." };
    verifiedMime = "application/pdf";
  } else if (ext === ".doc") {
    if (magic !== "doc") return { ok: false, error: "File contents do not match DOC signature." };
    verifiedMime = "application/msword";
  } else if (ext === ".docx") {
    if (magic !== "zip") return { ok: false, error: "File contents do not match DOCX archive signature." };
    verifiedMime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  } else if (ext === ".png") {
    if (magic !== "png") return { ok: false, error: "File contents do not match PNG signature." };
    verifiedMime = "image/png";
  } else if (ext === ".jpg" || ext === ".jpeg") {
    if (magic !== "jpeg") return { ok: false, error: "File contents do not match JPEG signature." };
    verifiedMime = "image/jpeg";
  } else if (ext === ".webp") {
    if (magic !== "webp") return { ok: false, error: "File contents do not match WEBP signature." };
    verifiedMime = "image/webp";
  } else if (ext === ".txt" || ext === ".log" || ext === ".json") {
    if (!isMostlyUtf8Text(buffer)) {
      return { ok: false, error: "Text attachments cannot contain binary bytes." };
    }
    if (ext === ".json") {
      try {
        JSON.parse(buffer.toString("utf8"));
      } catch {
        return { ok: false, error: "JSON attachment does not contain valid JSON." };
      }
      verifiedMime = "application/json";
    } else {
      verifiedMime = "text/plain; charset=utf-8";
    }
  }
  const root = getUploadsRootDir();
  fs6.mkdirSync(root, { recursive: true, mode: 448 });
  const fileId = `fil_${Date.now()}_${crypto7.randomBytes(6).toString("hex")}`;
  const storageKey = `${fileId}${ext}`;
  const targetPath = path6.resolve(root, storageKey);
  if (!targetPath.startsWith(root + path6.sep)) {
    return { ok: false, error: "Invalid upload storage path." };
  }
  fs6.writeFileSync(targetPath, buffer, { mode: 384 });
  const meta = {
    id: fileId,
    storageKey,
    originalName: rawName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120),
    mimeType: verifiedMime,
    sizeBytes: buffer.byteLength,
    category,
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  const state = getRuntimeState();
  state.cms.uploadedFiles[fileId] = meta;
  persistRuntimeState();
  return { ok: true, meta };
}
function readUploadedFileBuffer(fileId) {
  const state = getRuntimeState();
  const meta = state.cms.uploadedFiles[fileId];
  if (!meta) return null;
  const root = getUploadsRootDir();
  const targetPath = path6.resolve(root, path6.basename(meta.storageKey));
  if (!targetPath.startsWith(root + path6.sep)) return null;
  if (!fs6.existsSync(targetPath)) return null;
  try {
    const buffer = fs6.readFileSync(targetPath);
    return { meta, buffer };
  } catch {
    return null;
  }
}
function computePublicPlatformHealthStatus() {
  const state = getRuntimeState();
  const gfConfigured = Boolean(getActiveGeekflareApiKey());
  const razorpayConfigured = Boolean(process.env.RAZORPAY_KEY_ID?.trim());
  const emailConfigured = Boolean(process.env.RESEND_API_KEY?.trim());
  const geminiConfigured = isGeminiConfigured();
  const reportStats = getReportEngineMetrics();
  const maintenanceMode = Boolean(state.settings.maintenanceMode);
  const components = [
    {
      id: "api-core",
      name: "API Gateway & Authentication",
      state: maintenanceMode ? "Maintenance" : "Operational",
      detail: maintenanceMode ? "Platform maintenance mode is active." : "Server sessions, RBAC enforcement, and profile APIs are responding normally."
    },
    {
      id: "diagnostic-engine",
      name: "8-Tool Diagnostic Engine",
      state: maintenanceMode ? "Maintenance" : gfConfigured ? "Operational" : "Configuration Required",
      detail: maintenanceMode ? "Live user scans are paused during scheduled maintenance." : gfConfigured ? "Geekflare diagnostic integration key is loaded and ready for authenticated scans." : "Upstream Geekflare API key is not currently configured on this runtime."
    },
    {
      id: "report-engine",
      name: "Report Export Engine (PDF / CSV / JSON)",
      state: maintenanceMode ? "Maintenance" : "Operational",
      detail: `Server worker ready (${reportStats.activeJobs} active job(s), ${state.settings.reportRetentionDays}-day retention setting).`
    },
    {
      id: "billing-gateway",
      name: "Billing & Subscription Entitlements",
      state: razorpayConfigured ? "Operational" : "Configuration Required",
      detail: razorpayConfigured ? "Razorpay checkout verification and entitlement engine are configured." : "Razorpay credentials are not currently configured on this deployment."
    },
    {
      id: "ai-posture-assistant",
      name: "Server-Side AI Analysis Integration",
      state: geminiConfigured ? "Operational" : "Configuration Required",
      detail: geminiConfigured ? "Server-side AI summary service is configured." : "Optional AI summary API key is not configured on this runtime."
    },
    {
      id: "transactional-email",
      name: "Transactional Email Delivery",
      state: emailConfigured ? "Operational" : "Configuration Required",
      detail: emailConfigured ? "Transactional email provider is configured for verification and password recovery." : "RESEND_API_KEY is not configured; verification & password recovery links require configuration."
    }
  ];
  const hasConfigRequired = components.some((c) => c.state === "Configuration Required");
  const overallState = maintenanceMode ? "Maintenance Mode" : hasConfigRequired ? "Partial Configuration" : "Operational";
  return {
    overallState,
    checkedAt: (/* @__PURE__ */ new Date()).toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    maintenanceMode,
    maintenanceMessage: state.settings.maintenanceMessage,
    registrationEnabled: Boolean(state.settings.registrationEnabled),
    components
  };
}
function escapeXml(val) {
  return val.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
function buildSitemapXml(origin) {
  const cleanOrigin = origin.replace(/\/+$/, "");
  const state = getRuntimeState();
  const nowDate = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  const staticPaths = [
    { path: "/", priority: "1.0", changefreq: "weekly" },
    { path: "/features", priority: "0.9", changefreq: "weekly" },
    { path: "/solutions", priority: "0.9", changefreq: "weekly" },
    { path: "/pricing", priority: "0.9", changefreq: "weekly" },
    { path: "/documentation", priority: "0.8", changefreq: "weekly" },
    { path: "/resources", priority: "0.8", changefreq: "weekly" },
    { path: "/guides", priority: "0.8", changefreq: "weekly" },
    { path: "/blog", priority: "0.8", changefreq: "daily" },
    { path: "/help", priority: "0.8", changefreq: "weekly" },
    { path: "/changelog", priority: "0.7", changefreq: "weekly" },
    { path: "/status", priority: "0.7", changefreq: "always" },
    { path: "/about", priority: "0.7", changefreq: "monthly" },
    { path: "/careers", priority: "0.6", changefreq: "weekly" },
    { path: "/partners", priority: "0.7", changefreq: "monthly" },
    { path: "/security", priority: "0.8", changefreq: "monthly" },
    { path: "/security/report", priority: "0.6", changefreq: "monthly" },
    { path: "/contact", priority: "0.7", changefreq: "monthly" },
    { path: "/privacy", priority: "0.4", changefreq: "monthly" },
    { path: "/terms", priority: "0.4", changefreq: "monthly" },
    { path: "/cookies", priority: "0.4", changefreq: "monthly" },
    { path: "/acceptable-use", priority: "0.4", changefreq: "monthly" },
    { path: "/data-processing", priority: "0.4", changefreq: "monthly" }
  ];
  const urlNodes = staticPaths.map(
    (entry) => `  <url>
    <loc>${escapeXml(`${cleanOrigin}${entry.path}`)}</loc>
    <lastmod>${nowDate}</lastmod>
    <changefreq>${entry.changefreq}</changefreq>
    <priority>${entry.priority}</priority>
  </url>`
  );
  for (const cat of BLOG_CATEGORIES) {
    urlNodes.push(`  <url>
    <loc>${escapeXml(`${cleanOrigin}/blog/category/${encodeURIComponent(slugifyText(cat))}`)}</loc>
    <lastmod>${nowDate}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.6</priority>
  </url>`);
  }
  for (const post of state.cms.blogPosts) {
    if (!isBlogPostPubliclyVisible(post)) continue;
    const modDate = (post.updatedAt || post.publishedAt || nowDate).slice(0, 10);
    urlNodes.push(`  <url>
    <loc>${escapeXml(`${cleanOrigin}/blog/${encodeURIComponent(post.slug)}`)}</loc>
    <lastmod>${escapeXml(modDate)}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.7</priority>
  </url>`);
  }
  for (const guide of state.cms.guides) {
    if (!guide.published) continue;
    const modDate = (guide.updatedAt || nowDate).slice(0, 10);
    urlNodes.push(`  <url>
    <loc>${escapeXml(`${cleanOrigin}/guides/${encodeURIComponent(guide.slug)}`)}</loc>
    <lastmod>${escapeXml(modDate)}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.7</priority>
  </url>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urlNodes.join("\n")}
</urlset>
`;
}
function buildRobotsTxt(origin) {
  const cleanOrigin = origin.replace(/\/+$/, "");
  return `User-agent: *
Allow: /
Disallow: /dashboard
Disallow: /admin/
Disallow: /api/

Sitemap: ${cleanOrigin}/sitemap.xml
`;
}
var PUBLIC_FORM_IP_HITS, RESUME_EXTENSIONS, SECURITY_EXTENSIONS, MEDIA_EXTENSIONS;
var init_cmsService = __esm({
  "src/server/cms/cmsService.ts"() {
    init_geekflareClient();
    init_geminiService();
    init_reportJobManager();
    init_runtimeStore();
    init_authService();
    init_cmsDefaults();
    PUBLIC_FORM_IP_HITS = /* @__PURE__ */ new Map();
    RESUME_EXTENSIONS = /* @__PURE__ */ new Set([".pdf", ".doc", ".docx"]);
    SECURITY_EXTENSIONS = /* @__PURE__ */ new Set([".pdf", ".txt", ".log", ".json", ".png", ".jpg", ".jpeg", ".webp"]);
    MEDIA_EXTENSIONS = /* @__PURE__ */ new Set([".png", ".jpg", ".jpeg", ".webp"]);
  }
});

// src/server/admin/adminRoutes.ts
import crypto8 from "node:crypto";
import express from "express";
async function probeGeekflareLive() {
  const key = getActiveGeekflareApiKey();
  if (!key) {
    return {
      reachable: false,
      message: "GEEKFLARE_API_KEY is not configured in server secrets or runtime key override.",
      latencyMs: null
    };
  }
  const start = Date.now();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8e3);
    const res = await fetch("https://api.geekflare.com/dnsrecord", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": key
      },
      body: JSON.stringify({ url: "example.com" }),
      signal: controller.signal
    });
    clearTimeout(timer);
    const latencyMs = Date.now() - start;
    return {
      reachable: res.ok,
      message: res.ok ? `Live Geekflare API connection verified (${latencyMs} ms).` : `Geekflare returned HTTP ${res.status}. Verify API key validity and credit quota.`,
      latencyMs
    };
  } catch (err) {
    return {
      reachable: false,
      message: err instanceof Error ? `Probe failed: ${err.message}` : "Connection probe failed.",
      latencyMs: Date.now() - start
    };
  }
}
function createAdminAndPlatformRouter() {
  const router = express.Router();
  router.get("/public/status", (_req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.json({
      ok: true,
      status: getPublicSystemStatus()
    });
  });
  const validContactCategories = new Set(CONTACT_INQUIRY_CATEGORIES);
  router.post("/public/contact", (req, res) => {
    const rate = checkPublicCmsRateLimit(req, "public_contact", 10, 15 * 60 * 1e3);
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfterSeconds));
      res.status(429).json({
        ok: false,
        error: `Too many requests. Please wait ${rate.retryAfterSeconds} seconds before trying again.`
      });
      return;
    }
    if (isHoneypotTriggered(req.body)) {
      res.status(400).json({ ok: false, error: "Submission validation failed." });
      return;
    }
    const name = typeof req.body?.name === "string" ? req.body.name.trim().slice(0, 120) : "";
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase().slice(0, 320) : "";
    const subject = typeof req.body?.subject === "string" ? req.body.subject.trim().slice(0, 200) : "";
    const message = typeof req.body?.message === "string" ? req.body.message.trim().slice(0, 4e3) : "";
    const rawCategory = typeof req.body?.category === "string" ? req.body.category.trim() : "";
    const category = validContactCategories.has(rawCategory) ? rawCategory : void 0;
    if (!name || !VALID_EMAIL_RE.test(email) || !subject || !message) {
      res.status(400).json({
        ok: false,
        error: "Valid name, email address, subject, and message are required."
      });
      return;
    }
    const state = getRuntimeState();
    const entry = {
      id: `cnt_${Date.now()}_${crypto8.randomBytes(4).toString("hex")}`,
      name,
      email,
      ...category ? { category } : {},
      subject,
      message,
      status: "new",
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    state.contactSubmissions.unshift(entry);
    if (state.contactSubmissions.length > 500) {
      state.contactSubmissions = state.contactSubmissions.slice(0, 500);
    }
    persistRuntimeState();
    res.status(201).json({ ok: true, id: entry.id, submission: entry });
  });
  router.post("/coupons/validate", requireAuth, (req, res) => {
    const code = typeof req.body?.code === "string" ? req.body.code.trim().toUpperCase() : "";
    const planId = typeof req.body?.planId === "string" ? req.body.planId.trim() : "";
    const purchaseAmountInr = Number(req.body?.purchaseAmountInr ?? 0);
    if (!code) {
      res.status(400).json({ ok: false, error: "Coupon code is required." });
      return;
    }
    const coupon = Object.values(getRuntimeState().coupons).find(
      (c) => c.code.toUpperCase() === code
    );
    if (!coupon) {
      res.status(404).json({ ok: false, error: "Coupon code not found." });
      return;
    }
    if (!coupon.active) {
      res.status(400).json({ ok: false, error: "Coupon code is currently inactive." });
      return;
    }
    if (coupon.expiresAt && Date.parse(coupon.expiresAt) < Date.now()) {
      res.status(400).json({ ok: false, error: "Coupon code has expired." });
      return;
    }
    if (coupon.redemptionCount >= coupon.maxRedemptions) {
      res.status(400).json({ ok: false, error: "Coupon redemption limit has been reached." });
      return;
    }
    if (coupon.applicablePlanIds.length > 0 && planId && !coupon.applicablePlanIds.includes(planId)) {
      res.status(400).json({ ok: false, error: "Coupon is not valid for the selected plan." });
      return;
    }
    if (Number.isFinite(purchaseAmountInr) && purchaseAmountInr < coupon.minPurchaseInr) {
      res.status(400).json({
        ok: false,
        error: `Minimum purchase of \u20B9${coupon.minPurchaseInr} required for this coupon.`
      });
      return;
    }
    const discountAmountInr = coupon.discountType === "percentage" ? Math.round(Math.max(0, purchaseAmountInr) * coupon.discountValue / 100) : Math.min(Math.max(0, purchaseAmountInr), coupon.discountValue);
    res.json({
      ok: true,
      valid: true,
      coupon: {
        id: coupon.id,
        code: coupon.code,
        discountType: coupon.discountType,
        discountValue: coupon.discountValue
      },
      discountAmountInr,
      finalAmountInr: Math.max(0, purchaseAmountInr - discountAmountInr)
    });
  });
  router.post("/webhooks/razorpay", (req, res) => {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
    if (!secret) {
      res.status(503).json({
        ok: false,
        error: "RAZORPAY_WEBHOOK_SECRET is not configured on this server."
      });
      return;
    }
    const signature = req.headers["x-razorpay-signature"];
    if (typeof signature !== "string" || !signature.trim()) {
      res.status(401).json({ ok: false, error: "Missing x-razorpay-signature header." });
      return;
    }
    const rawBody = typeof req.rawBody === "string" ? req.rawBody : JSON.stringify(req.body ?? {});
    const expectedSig = crypto8.createHmac("sha256", secret).update(rawBody).digest("hex");
    const providedBuf = Buffer.from(signature.trim());
    const expectedBuf = Buffer.from(expectedSig);
    if (providedBuf.length !== expectedBuf.length || !crypto8.timingSafeEqual(providedBuf, expectedBuf)) {
      logger.warn("Rejected Razorpay webhook with invalid HMAC signature");
      res.status(401).json({ ok: false, error: "Invalid webhook signature." });
      return;
    }
    const eventIdHeader = req.headers["x-razorpay-event-id"];
    const eventId = typeof eventIdHeader === "string" && eventIdHeader.trim() ? eventIdHeader.trim() : crypto8.createHash("sha256").update(rawBody).digest("hex");
    if (!recordProcessedWebhookEvent(eventId)) {
      res.json({ ok: true, idempotentDuplicate: true, eventId });
      return;
    }
    const eventType = typeof req.body?.event === "string" ? req.body.event : "unknown";
    const outcome = processVerifiedRazorpayWebhookEvent(req.body ?? {});
    logger.info("Verified Razorpay webhook event processed", {
      eventId,
      eventType,
      handled: outcome.handled,
      action: outcome.action
    });
    res.json({ ok: true, verified: true, eventId, eventType, ...outcome });
  });
  router.get("/admin/auth/status", requireAuth, (req, res, next) => {
    try {
      const user = req.user;
      const email = (user.email || "").toLowerCase();
      const record = resolveAdminRoleRecord(user.uid, email);
      const pendingInvite = getRuntimeState().adminInvites.find(
        (i) => i.email.toLowerCase() === email && i.status === "pending"
      );
      const authorized = Boolean(record && record.status === "active" || pendingInvite);
      const role = record?.role ?? pendingInvite?.role ?? null;
      const cmsPermissions = role ? resolveEffectiveCmsPermissions(role, record?.cmsPermissions ?? pendingInvite?.cmsPermissions) : [];
      res.json({
        ok: true,
        authorized,
        uid: user.uid,
        email,
        role,
        cmsPermissions,
        accountStatus: record?.status ?? (pendingInvite ? "active" : "unauthorized"),
        passcodeConfigured: isPasscodeConfigured(),
        isRootSuperAdmin: email === ROOT_SUPER_ADMIN_EMAIL,
        twoFactorEnabled: isAdminTotpEnabled(user.uid),
        twoFactorRequired: Boolean(getRuntimeState().settings.requireAdmin2FA),
        hasPendingInvite: Boolean(pendingInvite)
      });
    } catch (err) {
      next(err);
    }
  });
  router.post("/admin/auth/session", requireAuth, (req, res, next) => {
    try {
      const user = req.user;
      const email = (user.email || "").toLowerCase();
      const passcode = typeof req.body?.passcode === "string" ? req.body.passcode : "";
      const setupPasscode = typeof req.body?.setupPasscode === "string" ? req.body.setupPasscode : void 0;
      const totpCode = typeof req.body?.totpCode === "string" ? req.body.totpCode : void 0;
      const rememberMe = Boolean(req.body?.rememberMe);
      const ip = getClientIp(req);
      const ua = getClientUserAgent(req);
      const state = getRuntimeState();
      const invite = state.adminInvites.find(
        (i) => i.email.toLowerCase() === email && i.status === "pending"
      );
      if (invite && !resolveAdminRoleRecord(user.uid, email)) {
        upsertAdminDirectoryEntry({
          uid: user.uid,
          email,
          displayName: invite.displayName || user.name || email.split("@")[0],
          role: invite.role,
          status: "active",
          assignedUserIds: invite.assignedUserIds,
          ...invite.cmsPermissions ? { cmsPermissions: invite.cmsPermissions } : {}
        });
        invite.status = "claimed";
        invite.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
        persistRuntimeState();
      }
      const result = authenticateAdminLogin({
        uid: user.uid,
        email,
        passcode,
        setupPasscode,
        totpCode,
        rememberMe
      });
      if (!result.ok) {
        appendLoginActivityLog({
          uid: user.uid,
          email,
          portal: "admin",
          role: "unknown",
          method: "google",
          outcome: "failure",
          reason: result.error,
          ip,
          userAgent: ua
        });
        res.status(result.statusCode).json({
          ok: false,
          error: result.error,
          requiresTotp: result.requiresTotp ?? false,
          needsInitialSetup: result.needsInitialSetup ?? false
        });
        return;
      }
      upsertGoogleAccount({
        uid: user.uid,
        email,
        displayName: user.name || email.split("@")[0],
        emailVerified: Boolean(user.email_verified)
      });
      const { cookieToken, csrfToken, maxAgeSeconds } = createServerSession({
        uid: user.uid,
        email,
        displayName: user.name || email.split("@")[0],
        portal: "admin",
        role: result.role,
        provider: "google",
        rememberMe,
        req
      });
      setAuthCookies(req, res, {
        cookieName: ADMIN_SESSION_COOKIE,
        token: cookieToken,
        csrfToken,
        maxAgeSeconds
      });
      appendLoginActivityLog({
        uid: user.uid,
        email,
        portal: "admin",
        role: result.role,
        method: "google",
        outcome: "success",
        ip,
        userAgent: ua
      });
      const activeAdminRec = resolveAdminRoleRecord(user.uid, email);
      res.json({
        ok: true,
        authenticated: true,
        sessionToken: result.sessionToken,
        role: result.role,
        cmsPermissions: resolveEffectiveCmsPermissions(result.role, activeAdminRec?.cmsPermissions),
        email,
        uid: user.uid,
        displayName: user.name || email.split("@")[0],
        passcodeConfigured: true,
        twoFactorRequired: Boolean(getRuntimeState().settings.requireAdmin2FA),
        twoFactorEnabled: result.twoFactorEnabled,
        expiresAt: result.expiresAt
      });
    } catch (err) {
      next(err);
    }
  });
  router.post(
    "/admin/auth/2fa/enroll",
    requireAuth,
    requireAdminRole(["super_admin", "admin", "support_admin"]),
    (req, res, next) => {
      try {
        const uid = req.user.uid;
        const email = req.user.email || "admin@meshpilot.io";
        const enrollment = generateTotpEnrollment(uid, email);
        res.json({
          ok: true,
          secretBase32: enrollment.secretBase32,
          otpAuthUri: enrollment.otpAuthUri
        });
      } catch (err) {
        next(err);
      }
    }
  );
  router.post(
    "/admin/auth/2fa/verify",
    requireAuth,
    requireAdminRole(["super_admin", "admin", "support_admin"]),
    (req, res, next) => {
      try {
        const code = typeof req.body?.code === "string" ? req.body.code : "";
        const verified = confirmTotpEnrollment(req.user.uid, code);
        if (!verified) {
          res.status(400).json({ ok: false, error: "Invalid 6-digit authenticator code." });
          return;
        }
        res.json({ ok: true, twoFactorEnabled: true });
      } catch (err) {
        next(err);
      }
    }
  );
  router.post(
    "/admin/auth/2fa/reset",
    requireAuth,
    requireAdminRole(["super_admin"]),
    (req, res, next) => {
      try {
        const targetUid = typeof req.body?.targetUid === "string" ? req.body.targetUid.trim() : "";
        if (!targetUid) {
          res.status(400).json({ ok: false, error: "targetUid is required." });
          return;
        }
        resetAdminTotp(targetUid);
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );
  router.post(
    "/admin/auth/passcode/rotate",
    requireAuth,
    requireAdminRole(["super_admin"]),
    (req, res) => {
      const newPasscode = typeof req.body?.newPasscode === "string" ? req.body.newPasscode : "";
      try {
        rotateAdminPasscode(newPasscode);
        res.json({ ok: true });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : "Unable to rotate passcode."
        });
      }
    }
  );
  router.post(
    "/admin/directory/sync",
    requireAuth,
    requireAdminRole(["super_admin"]),
    (req, res) => {
      const action = typeof req.body?.action === "string" ? req.body.action : "upsert";
      const uid = typeof req.body?.uid === "string" ? req.body.uid.trim() : "";
      const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
      const displayName = typeof req.body?.displayName === "string" ? req.body.displayName.trim() : "Admin";
      const role = req.body?.role;
      const status = req.body?.status === "suspended" ? "suspended" : "active";
      const assignedUserIds = Array.isArray(req.body?.assignedUserIds) ? req.body.assignedUserIds.filter((v) => typeof v === "string") : [];
      const cmsPermissions = sanitizeCmsPermissions(req.body?.cmsPermissions);
      if (!uid) {
        res.status(400).json({ ok: false, error: "Admin UID is required." });
        return;
      }
      if (action === "remove") {
        if (uid === req.user.uid) {
          res.status(400).json({ ok: false, error: "Cannot remove your own active admin record." });
          return;
        }
        removeAdminDirectoryEntry(uid);
        res.json({ ok: true });
        return;
      }
      if (!email || !["super_admin", "admin", "support_admin"].includes(role)) {
        res.status(400).json({ ok: false, error: "Valid email and RBAC role are required." });
        return;
      }
      upsertAdminDirectoryEntry({
        uid,
        email,
        displayName,
        role,
        status,
        assignedUserIds: assignedUserIds.slice(0, 100),
        cmsPermissions: resolveEffectiveCmsPermissions(role, cmsPermissions)
      });
      res.json({ ok: true });
    }
  );
  router.post(
    "/admin/directory/invites",
    requireAuth,
    requireAdminRole(["super_admin"]),
    (req, res) => {
      const action = typeof req.body?.action === "string" ? req.body.action : "upsert";
      const inviteId = typeof req.body?.id === "string" ? req.body.id.trim() : "";
      const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
      const displayName = typeof req.body?.displayName === "string" ? req.body.displayName.trim().slice(0, 120) : "Administrator";
      const role = req.body?.role;
      const assignedUserIds = Array.isArray(req.body?.assignedUserIds) ? req.body.assignedUserIds.filter((v) => typeof v === "string") : [];
      const cmsPermissions = sanitizeCmsPermissions(req.body?.cmsPermissions);
      const state = getRuntimeState();
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      if (action === "revoke") {
        const target = state.adminInvites.find(
          (i) => inviteId && i.id === inviteId || email && i.email.toLowerCase() === email
        );
        if (!target) {
          res.status(404).json({ ok: false, error: "Admin invite not found." });
          return;
        }
        target.status = "revoked";
        target.updatedAt = nowIso;
        appendServerAuditLog({
          actorUid: req.user.uid,
          actorEmail: req.user.email || ROOT_SUPER_ADMIN_EMAIL,
          actorRole: "super_admin",
          action: "admin_invite.revoked",
          targetType: "adminInvite",
          targetId: target.id,
          summary: `Revoked administrator invitation for ${target.email}.`
        });
        persistRuntimeState();
        res.json({ ok: true, invite: target });
        return;
      }
      if (!email || !VALID_EMAIL_RE.test(email)) {
        res.status(400).json({ ok: false, error: "Valid invite email is required." });
        return;
      }
      if (!["super_admin", "admin", "support_admin"].includes(role)) {
        res.status(400).json({ ok: false, error: "Invalid admin role." });
        return;
      }
      const effectivePerms = resolveEffectiveCmsPermissions(role, cmsPermissions);
      const existing = state.adminInvites.find(
        (i) => i.email.toLowerCase() === email && i.status === "pending"
      );
      if (existing) {
        existing.displayName = displayName || existing.displayName;
        existing.role = role;
        existing.assignedUserIds = assignedUserIds.slice(0, 100);
        existing.cmsPermissions = effectivePerms;
        existing.updatedAt = nowIso;
        persistRuntimeState();
        res.json({ ok: true, invite: existing });
        return;
      }
      const record = {
        id: inviteId || `inv_${Date.now()}_${crypto8.randomBytes(4).toString("hex")}`,
        email,
        displayName,
        role,
        assignedUserIds: assignedUserIds.slice(0, 100),
        cmsPermissions: effectivePerms,
        status: "pending",
        invitedByUid: req.user.uid,
        invitedByEmail: req.user.email || ROOT_SUPER_ADMIN_EMAIL,
        createdAt: nowIso,
        updatedAt: nowIso
      };
      state.adminInvites.unshift(record);
      if (state.adminInvites.length > 200) {
        state.adminInvites = state.adminInvites.slice(0, 200);
      }
      appendServerAuditLog({
        actorUid: req.user.uid,
        actorEmail: req.user.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: "super_admin",
        action: "admin_invite.created",
        targetType: "adminInvite",
        targetId: record.id,
        summary: `Invited ${email} as ${role}.`
      });
      persistRuntimeState();
      res.json({ ok: true, invite: record });
    }
  );
  router.get(
    "/admin/api-config/status",
    requireAuth,
    requireAdminRole(["super_admin"]),
    (_req, res) => {
      const gf = getGeekflareConfigStatus();
      const logs = getApiUsageLogs(250);
      const totalCalls = logs.length;
      const failedCalls = logs.filter((l) => l.status === "failed").length;
      const totalCreditsUsed = logs.reduce((acc, l) => acc + (l.creditsUsed || 0), 0);
      const avgLatencyMs = totalCalls > 0 ? Math.round(logs.reduce((acc, l) => acc + (l.durationMs || 0), 0) / totalCalls) : 0;
      const latestWithBalance = logs.find((l) => typeof l.creditsRemaining === "number");
      res.json({
        ok: true,
        geekflareConfigured: gf.configured,
        geekflareMaskedKey: gf.maskedKey,
        geekflareSource: gf.source,
        summary: {
          totalCalls,
          successfulCalls: totalCalls - failedCalls,
          failedCalls,
          totalCreditsUsed,
          avgLatencyMs,
          lastCreditsRemaining: latestWithBalance?.creditsRemaining ?? null
        },
        logs
      });
    }
  );
  router.post(
    "/admin/api-config/key",
    requireAuth,
    requireAdminRole(["super_admin"]),
    (req, res) => {
      const apiKey = typeof req.body?.apiKey === "string" ? req.body.apiKey.trim() : null;
      const clearOverride = req.body?.clearOverride === true;
      try {
        setRuntimeGeekflareApiKey(clearOverride ? null : apiKey);
        const status = getGeekflareConfigStatus();
        logger.info("Super Admin updated runtime Geekflare API key configuration", {
          by: req.user?.email,
          source: status.source
        });
        res.json({
          ok: true,
          geekflareConfigured: status.configured,
          geekflareMaskedKey: status.maskedKey,
          geekflareSource: status.source
        });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : "Invalid API key format."
        });
      }
    }
  );
  router.post(
    "/admin/api-config/test",
    requireAuth,
    requireAdminRole(["super_admin"]),
    async (_req, res) => {
      const probe = await probeGeekflareLive();
      res.json({
        ok: true,
        reachable: probe.reachable,
        message: probe.message,
        latencyMs: probe.latencyMs
      });
    }
  );
  router.get(
    "/admin/users/directory",
    requireAuth,
    requireAdminRole(["super_admin", "admin", "support_admin"]),
    (req, res) => {
      const role = req.adminSession.role;
      const callerRecord = resolveAdminRoleRecord(req.user.uid, req.user.email);
      const state = getRuntimeState();
      const all = getAllAuthAccounts().map((acc) => {
        const meta = state.customerMetadata[acc.uid];
        return {
          uid: acc.uid,
          email: acc.email,
          displayName: acc.displayName,
          status: getEffectiveAccountStatus(acc.uid, acc),
          emailVerified: acc.emailVerified,
          ...meta?.internalNotes ? { internalNotes: meta.internalNotes } : {},
          ...meta?.assignedAdminId ? { assignedAdminId: meta.assignedAdminId } : {},
          createdAt: acc.createdAt,
          updatedAt: acc.updatedAt
        };
      });
      if (role === "admin") {
        const allowed = new Set(callerRecord?.assignedUserIds ?? []);
        res.json({ ok: true, users: all.filter((u) => allowed.has(u.uid)) });
        return;
      }
      res.json({ ok: true, users: all });
    }
  );
  router.post(
    "/admin/users/:uid/suspension",
    requireAuth,
    requireAdminRole(["super_admin", "admin"]),
    (req, res) => {
      const targetUid = String(req.params.uid || "").trim();
      const explicitStatus = req.body?.status;
      const suspended = explicitStatus !== void 0 ? explicitStatus === "suspended" : Boolean(req.body?.suspended);
      const disabled = explicitStatus === "disabled";
      if (!targetUid) {
        res.status(400).json({ ok: false, error: "Target user UID is required." });
        return;
      }
      if (targetUid === req.user.uid && (suspended || disabled)) {
        res.status(400).json({ ok: false, error: "Administrators cannot suspend or disable themselves." });
        return;
      }
      const role = req.adminSession.role;
      if (role === "admin") {
        const record = resolveAdminRoleRecord(req.user.uid, req.user.email);
        if (!record || !record.assignedUserIds.includes(targetUid)) {
          res.status(403).json({
            ok: false,
            error: "Admins may only suspend or reactivate explicitly assigned users."
          });
          return;
        }
      }
      const nextStatus = disabled ? "disabled" : suspended ? "suspended" : "active";
      setUserSuspendedState(targetUid, suspended);
      setUserDisabledState(targetUid, disabled);
      updateAccountStatus(targetUid, nextStatus);
      if (nextStatus !== "active") {
        revokeAllSessionsForUid(targetUid);
      }
      res.json({ ok: true, uid: targetUid, suspended, status: nextStatus });
    }
  );
  router.post(
    "/admin/plans/sync",
    requireAuth,
    requireAdminRole(["super_admin"]),
    (req, res) => {
      const plans = Array.isArray(req.body?.plans) ? req.body.plans : [];
      const state = getRuntimeState();
      const nextMap = {};
      for (const p of plans) {
        if (p && typeof p.id === "string") {
          nextMap[p.id] = resolvePlanDefaults(p);
        }
      }
      state.plans = nextMap;
      persistRuntimeState();
      res.json({ ok: true, count: Object.keys(nextMap).length });
    }
  );
  router.post(
    "/admin/subscriptions/sync",
    requireAuth,
    requireAdminRole(["super_admin", "admin"]),
    (req, res) => {
      const userId = typeof req.body?.userId === "string" ? req.body.userId.trim() : "";
      const userEmail = typeof req.body?.userEmail === "string" ? req.body.userEmail.trim() : void 0;
      const planId = typeof req.body?.planId === "string" ? req.body.planId.trim() : "";
      const status = req.body?.status;
      const renewalDate = typeof req.body?.renewalDate === "string" ? req.body.renewalDate : void 0;
      if (!userId || !planId || !status) {
        res.status(400).json({ ok: false, error: "userId, planId, and status are required." });
        return;
      }
      if (req.adminSession.role === "admin") {
        const record = resolveAdminRoleRecord(req.user.uid, req.user.email);
        if (!record || !record.assignedUserIds.includes(userId)) {
          res.status(403).json({
            ok: false,
            error: "Admins may only manage subscriptions for assigned users."
          });
          return;
        }
      }
      if (typeof req.body?.plan === "object" && req.body.plan) {
        upsertServerPlan(req.body.plan);
      }
      const result = assignSubscriptionByAdmin({
        actorUid: req.user.uid,
        actorEmail: req.user.email || "admin@meshpilot.io",
        actorRole: req.adminSession.role,
        targetUserId: userId,
        targetUserEmail: userEmail,
        actionType: "assign",
        planId,
        billingCycle: req.body?.billingCycle === "monthly" || req.body?.billingCycle === "annual" ? req.body.billingCycle : "manual",
        startDate: typeof req.body?.startDate === "string" ? req.body.startDate : void 0,
        expiryDate: renewalDate,
        status,
        autoRenew: typeof req.body?.autoRenew === "boolean" ? req.body.autoRenew : false,
        reason: typeof req.body?.reason === "string" && req.body.reason.trim() ? req.body.reason.trim() : "Synced via Admin Console",
        adminNotes: typeof req.body?.notes === "string" ? req.body.notes : void 0
      });
      res.json({ ok: true, subscription: result.subscription });
    }
  );
  router.post(
    "/admin/coupons/sync",
    requireAuth,
    requireAdminRole(["super_admin"]),
    (req, res) => {
      const coupons = Array.isArray(req.body?.coupons) ? req.body.coupons : [];
      const state = getRuntimeState();
      const nextMap = {};
      for (const c of coupons) {
        if (c && typeof c.id === "string") {
          nextMap[c.id] = c;
        }
      }
      state.coupons = nextMap;
      persistRuntimeState();
      res.json({ ok: true, count: Object.keys(nextMap).length });
    }
  );
  router.get(
    "/admin/settings",
    requireAuth,
    requireAdminRole(["super_admin"]),
    (_req, res) => {
      res.json({ ok: true, settings: getRuntimeState().settings });
    }
  );
  router.put(
    "/admin/settings",
    requireAuth,
    requireAdminRole(["super_admin"]),
    (req, res) => {
      const body = req.body ?? {};
      let maintenanceStartAtPatch = {};
      if (typeof body.maintenanceStartAt === "string") {
        const raw = body.maintenanceStartAt.trim().slice(0, 64);
        if (raw && Number.isNaN(Date.parse(raw))) {
          res.status(400).json({ ok: false, error: "Invalid maintenance start date/time." });
          return;
        }
        maintenanceStartAtPatch = {
          maintenanceStartAt: raw ? new Date(Date.parse(raw)).toISOString() : ""
        };
      }
      let maintenanceEndAtPatch = {};
      if (typeof body.maintenanceEndAt === "string") {
        const raw = body.maintenanceEndAt.trim().slice(0, 64);
        if (raw && Number.isNaN(Date.parse(raw))) {
          res.status(400).json({ ok: false, error: "Invalid expected completion date/time." });
          return;
        }
        maintenanceEndAtPatch = {
          maintenanceEndAt: raw ? new Date(Date.parse(raw)).toISOString() : ""
        };
      }
      let maintenanceSupportUrlPatch = {};
      if (typeof body.maintenanceSupportUrl === "string") {
        const raw = body.maintenanceSupportUrl.trim();
        if (!raw) {
          maintenanceSupportUrlPatch = { maintenanceSupportUrl: "" };
        } else {
          const sanitized = sanitizeMaintenanceSupportUrl(raw);
          if (!sanitized) {
            res.status(400).json({
              ok: false,
              error: "Maintenance support link must be an internal path (/contact), mailto:, or http(s):// URL."
            });
            return;
          }
          maintenanceSupportUrlPatch = { maintenanceSupportUrl: sanitized };
        }
      }
      let maintenanceProgressPatch = {};
      if (body.maintenanceProgressPercent === null || body.maintenanceProgressPercent === "") {
        maintenanceProgressPatch = { maintenanceProgressPercent: null };
      } else if (typeof body.maintenanceProgressPercent === "number" && Number.isFinite(body.maintenanceProgressPercent)) {
        maintenanceProgressPatch = {
          maintenanceProgressPercent: Math.max(
            0,
            Math.min(100, Math.round(body.maintenanceProgressPercent))
          )
        };
      }
      const updated = updateSystemSettingsRuntime(
        {
          ...typeof body.platformName === "string" ? { platformName: body.platformName.slice(0, 64) } : {},
          ...typeof body.supportEmail === "string" ? { supportEmail: body.supportEmail.slice(0, 320) } : {},
          ...typeof body.brandTagline === "string" ? { brandTagline: body.brandTagline.slice(0, 160) } : {},
          ...typeof body.registrationEnabled === "boolean" ? { registrationEnabled: body.registrationEnabled } : {},
          ...typeof body.maintenanceMode === "boolean" ? { maintenanceMode: body.maintenanceMode } : {},
          ...typeof body.maintenanceHeading === "string" ? { maintenanceHeading: body.maintenanceHeading.trim().slice(0, 160) } : {},
          ...typeof body.maintenanceMessage === "string" ? { maintenanceMessage: body.maintenanceMessage.slice(0, 500) } : {},
          ...typeof body.maintenanceReason === "string" ? { maintenanceReason: body.maintenanceReason.trim().slice(0, 500) } : {},
          ...maintenanceStartAtPatch,
          ...maintenanceEndAtPatch,
          ...typeof body.maintenanceLatestUpdate === "string" ? { maintenanceLatestUpdate: body.maintenanceLatestUpdate.trim().slice(0, 1e3) } : {},
          ...maintenanceProgressPatch,
          ...typeof body.maintenanceRetryLater === "boolean" ? { maintenanceRetryLater: body.maintenanceRetryLater } : {},
          ...maintenanceSupportUrlPatch,
          ...body.maintenanceServiceStatuses && typeof body.maintenanceServiceStatuses === "object" ? {
            maintenanceServiceStatuses: sanitizeMaintenanceServiceStatuses(
              body.maintenanceServiceStatuses
            )
          } : {},
          ...typeof body.enforceEmailVerification === "boolean" ? { enforceEmailVerification: body.enforceEmailVerification } : {},
          ...typeof body.requireAdmin2FA === "boolean" ? { requireAdmin2FA: body.requireAdmin2FA } : {},
          ...typeof body.sessionTimeoutMinutes === "number" ? { sessionTimeoutMinutes: Math.max(5, Math.min(1440, Math.round(body.sessionTimeoutMinutes))) } : {},
          ...typeof body.maxFailedLogins === "number" ? { maxFailedLogins: Math.max(3, Math.min(20, Math.round(body.maxFailedLogins))) } : {},
          ...typeof body.defaultApiTimeoutMs === "number" ? { defaultApiTimeoutMs: Math.max(5e3, Math.min(12e4, Math.round(body.defaultApiTimeoutMs))) } : {},
          ...typeof body.reportRetentionDays === "number" ? { reportRetentionDays: Math.max(7, Math.min(3650, Math.round(body.reportRetentionDays))) } : {},
          ...Array.isArray(body.defaultReportFormats) ? {
            defaultReportFormats: body.defaultReportFormats.filter(
              (f) => f === "pdf" || f === "csv" || f === "json"
            )
          } : {},
          ...typeof body.emailAlertsEnabled === "boolean" ? { emailAlertsEnabled: body.emailAlertsEnabled } : {},
          ...typeof body.downtimeAlertsEnabled === "boolean" ? { downtimeAlertsEnabled: body.downtimeAlertsEnabled } : {},
          ...typeof body.tlsExpiryWarningDays === "number" ? { tlsExpiryWarningDays: Math.max(1, Math.min(180, Math.round(body.tlsExpiryWarningDays))) } : {},
          ...typeof body.dnsChangeAlertsEnabled === "boolean" ? { dnsChangeAlertsEnabled: body.dnsChangeAlertsEnabled } : {},
          ...typeof body.brokenLinkAlertsEnabled === "boolean" ? { brokenLinkAlertsEnabled: body.brokenLinkAlertsEnabled } : {},
          ...typeof body.scanFailureAlertsEnabled === "boolean" ? { scanFailureAlertsEnabled: body.scanFailureAlertsEnabled } : {},
          ...typeof body.scheduledScanAlertsEnabled === "boolean" ? { scheduledScanAlertsEnabled: body.scheduledScanAlertsEnabled } : {}
        },
        req.user.email || ROOT_SUPER_ADMIN_EMAIL
      );
      res.json({ ok: true, settings: updated });
    }
  );
  router.get(
    "/admin/health",
    requireAuth,
    requireAdminRole(["super_admin", "admin"]),
    async (req, res) => {
      const gf = getGeekflareConfigStatus();
      const mem = process.memoryUsage();
      const state = getRuntimeState();
      const reportStats = getReportEngineMetrics();
      let geekflareReachable = null;
      let geekflareReachabilityMessage = null;
      if (req.query.probe === "true") {
        const probe = await probeGeekflareLive();
        geekflareReachable = probe.reachable;
        geekflareReachabilityMessage = probe.message;
      }
      const recentApiErrors = getApiUsageLogs(100).filter((l) => l.status === "failed").slice(0, 15);
      const snapshot = {
        backendHealthy: true,
        uptimeSeconds: Math.round(process.uptime()),
        nodeVersion: process.version,
        memoryRssMb: Math.round(mem.rss / (1024 * 1024)),
        heapUsedMb: Math.round(mem.heapUsed / (1024 * 1024)),
        geekflareConfigured: gf.configured,
        geekflareMaskedKey: gf.maskedKey,
        geekflareSource: gf.source,
        geekflareReachable,
        geekflareReachabilityMessage,
        geminiConfigured: isGeminiConfigured(),
        razorpayConfigured: Boolean(process.env.RAZORPAY_KEY_ID?.trim()),
        razorpayWebhookConfigured: Boolean(process.env.RAZORPAY_WEBHOOK_SECRET?.trim()),
        reportEngine: {
          status: "healthy",
          activeJobs: reportStats.activeJobs,
          completedJobsInMemory: reportStats.completedJobsInMemory,
          retentionDays: state.settings.reportRetentionDays
        },
        maintenanceMode: Boolean(state.settings.maintenanceMode),
        registrationEnabled: Boolean(state.settings.registrationEnabled),
        recentApiErrors,
        serverTimestamp: (/* @__PURE__ */ new Date()).toISOString()
      };
      res.json({ ok: true, health: snapshot });
    }
  );
  router.post(
    "/admin/scans/retry",
    requireAuth,
    requireAdminRole(["super_admin", "admin"]),
    async (req, res, next) => {
      try {
        const tool = req.body?.tool;
        const target = typeof req.body?.target === "string" ? req.body.target.trim() : "";
        const ownerUserId = typeof req.body?.userId === "string" ? req.body.userId.trim() : "";
        const authorizationConfirmed = req.body?.authorizationConfirmed === true;
        const options = req.body?.options ?? {};
        if (!VALID_TOOLS.has(tool) || !target || !ownerUserId) {
          res.status(400).json({
            ok: false,
            error: "Valid tool, target, and owning userId are required to retry a scan."
          });
          return;
        }
        if (req.adminSession.role === "admin") {
          const record = resolveAdminRoleRecord(req.user.uid, req.user.email);
          if (!record || !record.assignedUserIds.includes(ownerUserId)) {
            res.status(403).json({
              ok: false,
              error: "Admins may only retry scans belonging to assigned users."
            });
            return;
          }
        }
        const executeRetry = () => {
          switch (tool) {
            case "dns":
              return runDnsScan(target, options);
            case "status":
              return runSiteStatusScan(target, options);
            case "redirect":
              return runRedirectScan(target, options);
            case "brokenlink":
              return runBrokenLinkScan(target, options);
            case "openport":
              return runPortScan(target, authorizationConfirmed, options);
            case "tls":
              return runTlsScan(target, options);
            case "ping":
              return runPingScan(target, options);
            case "loadtime":
              return runLoadTimeScan(target, options);
          }
        };
        const result = await runWithScanTelemetryContext(
          {
            userId: ownerUserId,
            userEmail: req.user.email,
            tool,
            target
          },
          executeRetry
        );
        res.json({ ok: true, result });
      } catch (err) {
        next(err);
      }
    }
  );
  router.post(
    "/admin/reports/download",
    requireAuth,
    requireAdminRole(["super_admin", "admin"]),
    async (req, res, next) => {
      try {
        const body = req.body ?? {};
        const scanId = typeof body.scanId === "string" ? body.scanId.trim() : "";
        const tool = body.tool;
        const target = typeof body.target === "string" ? body.target.trim() : "";
        const summary = typeof body.summary === "string" ? body.summary : "";
        const durationMs = typeof body.durationMs === "number" ? body.durationMs : 0;
        const scanTimestamp = typeof body.scanTimestamp === "string" ? body.scanTimestamp : (/* @__PURE__ */ new Date()).toISOString();
        const format = typeof body.format === "string" ? body.format.toLowerCase() : "pdf";
        const normalized = body.normalized;
        const aiAnalysis = typeof body.aiAnalysis === "string" ? body.aiAnalysis : void 0;
        if (!scanId || !VALID_TOOLS.has(tool) || !target || !normalized || normalized.kind !== tool) {
          res.status(400).json({ ok: false, error: "Invalid report payload." });
          return;
        }
        if (format !== "pdf" && format !== "csv" && format !== "json") {
          res.status(400).json({ ok: false, error: "Invalid report format." });
          return;
        }
        const artifact = await generateReportArtifact(
          {
            scanId,
            tool,
            toolTitle: tool.toUpperCase(),
            target,
            summary,
            durationMs,
            scanTimestamp,
            normalized,
            aiAnalysis
          },
          format
        );
        res.setHeader("Content-Type", artifact.mimeType);
        res.setHeader("Content-Disposition", `attachment; filename="${artifact.fileName}"`);
        res.setHeader("Content-Length", String(artifact.buffer.byteLength));
        res.send(artifact.buffer);
      } catch (err) {
        next(err);
      }
    }
  );
  router.get(
    "/admin/workspace/overview",
    requireAuth,
    requireAdminRole(["super_admin", "admin", "support_admin"]),
    (req, res) => {
      const role = req.adminSession.role;
      const callerRecord = resolveAdminRoleRecord(req.user.uid, req.user.email);
      const allowedSet = new Set(callerRecord?.assignedUserIds ?? []);
      const state = getRuntimeState();
      const adminMap = /* @__PURE__ */ new Map();
      for (const entry of Object.values(state.adminDirectory)) {
        adminMap.set(entry.uid, {
          uid: entry.uid,
          email: entry.email,
          displayName: entry.displayName,
          role: entry.role,
          status: entry.status,
          assignedUserIds: entry.assignedUserIds ?? [],
          cmsPermissions: resolveEffectiveCmsPermissions(entry.role, entry.cmsPermissions),
          twoFactorEnabled: isAdminTotpEnabled(entry.uid),
          createdAt: "",
          updatedAt: ""
        });
      }
      if ((req.user.email || "").toLowerCase() === ROOT_SUPER_ADMIN_EMAIL && !adminMap.has(req.user.uid)) {
        adminMap.set(req.user.uid, {
          uid: req.user.uid,
          email: ROOT_SUPER_ADMIN_EMAIL,
          displayName: req.user.name || "Root Super Admin",
          role: "super_admin",
          status: "active",
          assignedUserIds: callerRecord?.assignedUserIds ?? [],
          cmsPermissions: resolveEffectiveCmsPermissions("super_admin"),
          twoFactorEnabled: isAdminTotpEnabled(req.user.uid),
          createdAt: "",
          updatedAt: ""
        });
      }
      const admins = Array.from(adminMap.values());
      const usageByUser = /* @__PURE__ */ new Map();
      for (const uRec of Object.values(state.usageRecords)) {
        const existing = usageByUser.get(uRec.userId);
        if (!existing) {
          usageByUser.set(uRec.userId, {
            userId: uRec.userId,
            totalScans: uRec.totalScans,
            totalCreditsUsed: uRec.totalScans,
            lastTool: "dns",
            updatedAt: uRec.updatedAt
          });
        } else {
          existing.totalScans += uRec.totalScans;
          existing.totalCreditsUsed += uRec.totalScans;
        }
      }
      for (const log of state.apiUsageLogs) {
        const current = usageByUser.get(log.userId) ?? {
          userId: log.userId,
          totalScans: 0,
          totalCreditsUsed: 0,
          lastTool: log.tool,
          updatedAt: log.createdAt
        };
        if (current.lastCreditsRemaining === void 0 && typeof log.creditsRemaining === "number") {
          current.lastCreditsRemaining = log.creditsRemaining;
          current.lastTool = log.tool;
          current.updatedAt = log.createdAt;
        }
        usageByUser.set(log.userId, current);
      }
      const allScans = getAllCookieScansAdmin();
      const allReports = getAllCookieReportsAdmin();
      const allWebsites = Object.values(state.monitoredWebsites).flat();
      const allApiUsageSummaries = Array.from(usageByUser.values());
      const scans = role === "super_admin" ? allScans : role === "admin" ? allScans.filter((s) => allowedSet.has(s.userId)) : [];
      const reports = role === "super_admin" ? allReports : role === "admin" ? allReports.filter((r) => allowedSet.has(r.userId)) : [];
      const websites = role === "super_admin" ? allWebsites : role === "admin" ? allWebsites.filter((w) => allowedSet.has(w.userId)) : [];
      const notificationLogs = role === "super_admin" ? state.notificationLogs : role === "admin" ? state.notificationLogs.filter((n) => allowedSet.has(n.userId)) : [];
      const apiUsageSummaries = role === "super_admin" ? allApiUsageSummaries : role === "admin" ? allApiUsageSummaries.filter((u) => allowedSet.has(u.userId)) : [];
      res.json({
        ok: true,
        admins,
        invites: role === "super_admin" ? state.adminInvites : [],
        scans,
        reports,
        websites,
        notificationLogs,
        apiUsageSummaries,
        coupons: role === "super_admin" ? Object.values(state.coupons) : [],
        couponRedemptions: role === "super_admin" ? state.couponRedemptions : [],
        tickets: state.supportTickets,
        inquiries: state.contactSubmissions,
        announcements: state.announcements,
        auditLogs: role === "super_admin" ? state.adminAuditLogs : []
      });
    }
  );
  router.post(
    "/admin/audit-logs",
    requireAuth,
    requireAdminRole(["super_admin", "admin", "support_admin"]),
    (req, res) => {
      const action = typeof req.body?.action === "string" ? req.body.action.trim().slice(0, 120) : "";
      const targetType = typeof req.body?.targetType === "string" ? req.body.targetType.trim().slice(0, 80) : "";
      const targetId = typeof req.body?.targetId === "string" ? req.body.targetId.trim().slice(0, 120) : "";
      const summary = typeof req.body?.summary === "string" ? req.body.summary.trim().slice(0, 500) : "";
      const metadata = req.body?.metadata && typeof req.body.metadata === "object" ? req.body.metadata : void 0;
      if (!action || !targetType || !summary) {
        res.status(400).json({ ok: false, error: "action, targetType, and summary are required." });
        return;
      }
      appendServerAuditLog({
        actorUid: req.user.uid,
        actorEmail: req.user.email || "admin@meshpilot.io",
        actorRole: req.adminSession.role,
        action,
        targetType,
        targetId: targetId || "global",
        summary,
        metadata
      });
      persistRuntimeState();
      res.json({ ok: true });
    }
  );
  router.patch(
    "/admin/users/:uid/profile",
    requireAuth,
    requireAdminRole(["super_admin", "admin"]),
    (req, res) => {
      const targetUid = String(req.params.uid || "").trim();
      if (!targetUid) {
        res.status(400).json({ ok: false, error: "User UID is required." });
        return;
      }
      if (req.adminSession.role === "admin") {
        const caller = resolveAdminRoleRecord(req.user.uid, req.user.email);
        if (!caller || !caller.assignedUserIds.includes(targetUid)) {
          res.status(403).json({
            ok: false,
            error: "Admins may only update notes for assigned customers."
          });
          return;
        }
      }
      const state = getRuntimeState();
      const current = state.customerMetadata[targetUid] ?? {};
      if (typeof req.body?.internalNotes === "string") {
        current.internalNotes = req.body.internalNotes.slice(0, 2e3);
      }
      if (req.adminSession.role === "super_admin" && typeof req.body?.assignedAdminId === "string") {
        current.assignedAdminId = req.body.assignedAdminId.trim().slice(0, 128);
      }
      current.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      state.customerMetadata[targetUid] = current;
      persistRuntimeState();
      res.json({ ok: true, metadata: current });
    }
  );
  router.post(
    "/admin/payments/:txId/refund",
    requireAuth,
    requireAdminRole(["super_admin"]),
    (req, res, next) => {
      try {
        const txId = String(req.params.txId || "").trim();
        const refundAmountInr = Number(req.body?.refundAmountInr ?? 0);
        const refundReason = typeof req.body?.refundReason === "string" ? req.body.refundReason : "";
        const result = recordAdminPaymentRefundOnServer({
          txId,
          refundAmountInr,
          refundReason,
          actorUid: req.user.uid,
          actorEmail: req.user.email || ROOT_SUPER_ADMIN_EMAIL,
          actorRole: "super_admin"
        });
        res.json({ ok: true, ...result });
      } catch (err) {
        if (err instanceof SubscriptionPolicyError) {
          res.status(err.statusCode).json({ ok: false, code: err.code, error: err.message });
          return;
        }
        next(err);
      }
    }
  );
  router.delete(
    "/admin/scans/:scanId",
    requireAuth,
    requireAdminRole(["super_admin"]),
    (req, res) => {
      const scanId = String(req.params.scanId || "").trim();
      if (!scanId) {
        res.status(400).json({ ok: false, error: "scanId is required." });
        return;
      }
      const deleted = deleteCookieScanAdmin(scanId);
      if (deleted) {
        appendServerAuditLog({
          actorUid: req.user.uid,
          actorEmail: req.user.email || ROOT_SUPER_ADMIN_EMAIL,
          actorRole: "super_admin",
          action: "scan.deleted",
          targetType: "scan",
          targetId: scanId,
          summary: `Deleted scan record ${scanId}.`
        });
        persistRuntimeState();
      }
      res.json({ ok: true, deleted });
    }
  );
  router.delete(
    "/admin/reports/:reportId",
    requireAuth,
    requireAdminRole(["super_admin"]),
    (req, res) => {
      const reportId = String(req.params.reportId || "").trim();
      if (!reportId) {
        res.status(400).json({ ok: false, error: "reportId is required." });
        return;
      }
      const deleted = deleteCookieReportAdmin(reportId);
      if (deleted) {
        appendServerAuditLog({
          actorUid: req.user.uid,
          actorEmail: req.user.email || ROOT_SUPER_ADMIN_EMAIL,
          actorRole: "super_admin",
          action: "report.deleted",
          targetType: "report",
          targetId: reportId,
          summary: `Deleted report artifact ${reportId}.`
        });
        persistRuntimeState();
      }
      res.json({ ok: true, deleted });
    }
  );
  router.patch(
    "/admin/websites/:siteId",
    requireAuth,
    requireAdminRole(["super_admin", "admin"]),
    (req, res) => {
      const siteId = String(req.params.siteId || "").trim();
      const state = getRuntimeState();
      let foundSite = null;
      for (const list of Object.values(state.monitoredWebsites)) {
        const match = list.find((s) => s.id === siteId);
        if (match) {
          foundSite = match;
          break;
        }
      }
      if (!foundSite) {
        res.status(404).json({ ok: false, error: "Monitored website not found." });
        return;
      }
      if (req.adminSession.role === "admin") {
        const caller = resolveAdminRoleRecord(req.user.uid, req.user.email);
        if (!caller || !caller.assignedUserIds.includes(foundSite.userId)) {
          res.status(403).json({
            ok: false,
            error: "Admins may only update monitored websites for assigned users."
          });
          return;
        }
      }
      const nextStatus = req.body?.status;
      if (nextStatus === "active" || nextStatus === "paused" || nextStatus === "suspended") {
        foundSite.status = nextStatus;
      }
      const nextFreq = req.body?.scheduleFrequency;
      if (nextFreq === "manual" || nextFreq === "hourly" || nextFreq === "daily" || nextFreq === "weekly") {
        foundSite.scheduleFrequency = nextFreq;
      }
      foundSite.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      appendServerAuditLog({
        actorUid: req.user.uid,
        actorEmail: req.user.email || "admin@meshpilot.io",
        actorRole: req.adminSession.role,
        action: "website.updated",
        targetType: "monitoredWebsite",
        targetId: foundSite.id,
        summary: `Updated monitored website ${foundSite.domain} (status: ${foundSite.status}, schedule: ${foundSite.scheduleFrequency}).`
      });
      persistRuntimeState();
      res.json({ ok: true, website: foundSite });
    }
  );
  router.post(
    "/admin/coupons",
    requireAuth,
    requireAdminRole(["super_admin"]),
    (req, res) => {
      const body = req.body ?? {};
      const code = typeof body.code === "string" ? body.code.trim().toUpperCase().slice(0, 40) : "";
      const discountType = body.discountType === "fixed" ? "fixed" : "percentage";
      const discountValue = Number(body.discountValue ?? 0);
      const minPurchaseInr = Math.max(0, Number(body.minPurchaseInr ?? 0) || 0);
      const maxRedemptions = Math.max(1, Math.round(Number(body.maxRedemptions ?? 100) || 100));
      const expiresAt = typeof body.expiresAt === "string" ? body.expiresAt.trim() : "";
      if (!code || !Number.isFinite(discountValue) || discountValue <= 0) {
        res.status(400).json({ ok: false, error: "Valid coupon code and positive discount value are required." });
        return;
      }
      if (discountType === "percentage" && discountValue > 90) {
        res.status(400).json({ ok: false, error: "Percentage discount cannot exceed 90%." });
        return;
      }
      const state = getRuntimeState();
      const id = typeof body.id === "string" && body.id.trim() ? body.id.trim() : `cpn_${Date.now()}_${crypto8.randomBytes(3).toString("hex")}`;
      const existing = state.coupons[id];
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      const record = {
        id,
        code,
        discountType,
        discountValue,
        minPurchaseInr,
        maxRedemptions,
        redemptionCount: existing?.redemptionCount ?? Number(body.redemptionCount ?? 0) ?? 0,
        applicablePlanIds: Array.isArray(body.applicablePlanIds) ? body.applicablePlanIds.filter((v) => typeof v === "string") : [],
        expiresAt,
        active: typeof body.active === "boolean" ? body.active : existing?.active ?? true,
        createdByUid: existing?.createdByUid ?? req.user.uid,
        createdAt: existing?.createdAt ?? nowIso,
        updatedAt: nowIso
      };
      state.coupons[id] = record;
      appendServerAuditLog({
        actorUid: req.user.uid,
        actorEmail: req.user.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: "super_admin",
        action: existing ? "coupon.updated" : "coupon.created",
        targetType: "coupon",
        targetId: record.id,
        summary: `${existing ? "Updated" : "Created"} coupon ${record.code} (active: ${record.active}).`
      });
      persistRuntimeState();
      res.json({ ok: true, coupon: record });
    }
  );
  router.delete(
    "/admin/coupons/:couponId",
    requireAuth,
    requireAdminRole(["super_admin"]),
    (req, res) => {
      const couponId = String(req.params.couponId || "").trim();
      const state = getRuntimeState();
      const existing = state.coupons[couponId];
      if (!existing) {
        res.status(404).json({ ok: false, error: "Coupon not found." });
        return;
      }
      delete state.coupons[couponId];
      appendServerAuditLog({
        actorUid: req.user.uid,
        actorEmail: req.user.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: "super_admin",
        action: "coupon.deleted",
        targetType: "coupon",
        targetId: couponId,
        summary: `Deleted coupon ${existing.code}.`
      });
      persistRuntimeState();
      res.json({ ok: true });
    }
  );
  router.post(
    "/admin/announcements",
    requireAuth,
    requireAdminRole(["super_admin", "admin", "support_admin"]),
    (req, res) => {
      const body = req.body ?? {};
      const title = typeof body.title === "string" ? body.title.trim().slice(0, 160) : "";
      const message = typeof body.message === "string" ? body.message.trim().slice(0, 2e3) : "";
      const severity = body.severity === "warning" || body.severity === "critical" ? body.severity : "info";
      const targetType = body.targetType === "plans" || body.targetType === "users" ? body.targetType : "all";
      const status = body.status === "draft" || body.status === "scheduled" || body.status === "published" || body.status === "expired" ? body.status : "published";
      if (!title || !message) {
        res.status(400).json({ ok: false, error: "Announcement title and message are required." });
        return;
      }
      const state = getRuntimeState();
      const id = typeof body.id === "string" && body.id.trim() ? body.id.trim() : `ann_${Date.now()}_${crypto8.randomBytes(3).toString("hex")}`;
      const existingIdx = state.announcements.findIndex((a) => a.id === id);
      const existing = existingIdx >= 0 ? state.announcements[existingIdx] : void 0;
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      const record = {
        id,
        title,
        message,
        severity,
        targetType,
        targetPlanIds: Array.isArray(body.targetPlanIds) ? body.targetPlanIds.filter((v) => typeof v === "string") : [],
        targetUserIds: Array.isArray(body.targetUserIds) ? body.targetUserIds.filter((v) => typeof v === "string") : [],
        ...typeof body.scheduledAt === "string" && body.scheduledAt ? { scheduledAt: body.scheduledAt } : {},
        ...typeof body.expiresAt === "string" && body.expiresAt ? { expiresAt: body.expiresAt } : {},
        status,
        createdByUid: existing?.createdByUid ?? req.user.uid,
        createdByEmail: existing?.createdByEmail ?? (req.user.email || "admin@meshpilot.io"),
        createdAt: existing?.createdAt ?? nowIso,
        updatedAt: nowIso
      };
      if (existingIdx >= 0) {
        state.announcements[existingIdx] = record;
      } else {
        state.announcements.unshift(record);
        if (state.announcements.length > 200) {
          state.announcements = state.announcements.slice(0, 200);
        }
      }
      appendServerAuditLog({
        actorUid: req.user.uid,
        actorEmail: req.user.email || "admin@meshpilot.io",
        actorRole: req.adminSession.role,
        action: existing ? "announcement.updated" : "announcement.created",
        targetType: "announcement",
        targetId: record.id,
        summary: `${existing ? "Updated" : "Published"} announcement "${record.title}" (${record.status}).`
      });
      persistRuntimeState();
      res.json({ ok: true, announcement: record });
    }
  );
  router.delete(
    "/admin/announcements/:id",
    requireAuth,
    requireAdminRole(["super_admin", "admin", "support_admin"]),
    (req, res) => {
      const id = String(req.params.id || "").trim();
      const state = getRuntimeState();
      const existing = state.announcements.find((a) => a.id === id);
      if (!existing) {
        res.status(404).json({ ok: false, error: "Announcement not found." });
        return;
      }
      state.announcements = state.announcements.filter((a) => a.id !== id);
      appendServerAuditLog({
        actorUid: req.user.uid,
        actorEmail: req.user.email || "admin@meshpilot.io",
        actorRole: req.adminSession.role,
        action: "announcement.deleted",
        targetType: "announcement",
        targetId: id,
        summary: `Deleted announcement "${existing.title}".`
      });
      persistRuntimeState();
      res.json({ ok: true });
    }
  );
  router.patch(
    "/admin/contact/:id",
    requireAuth,
    requireAdminRole(["super_admin", "admin", "support_admin"]),
    (req, res) => {
      const id = String(req.params.id || "").trim();
      const nextStatus = req.body?.status === "reviewed" ? "reviewed" : req.body?.status === "new" ? "new" : null;
      if (!nextStatus) {
        res.status(400).json({ ok: false, error: 'Valid inquiry status ("new" | "reviewed") is required.' });
        return;
      }
      const state = getRuntimeState();
      const item = state.contactSubmissions.find((c) => c.id === id);
      if (!item) {
        res.status(404).json({ ok: false, error: "Contact submission not found." });
        return;
      }
      item.status = nextStatus;
      appendServerAuditLog({
        actorUid: req.user.uid,
        actorEmail: req.user.email || "admin@meshpilot.io",
        actorRole: req.adminSession.role,
        action: "contact_inquiry.updated",
        targetType: "contactSubmission",
        targetId: item.id,
        summary: `Marked contact inquiry "${item.subject}" as ${nextStatus}.`
      });
      persistRuntimeState();
      res.json({ ok: true, submission: item });
    }
  );
  router.patch(
    "/admin/tickets/:ticketId",
    requireAuth,
    requireAdminRole(["super_admin", "admin", "support_admin"]),
    (req, res) => {
      const ticketId = String(req.params.ticketId || "").trim();
      const state = getRuntimeState();
      const ticket = state.supportTickets.find((t) => t.id === ticketId);
      if (!ticket) {
        res.status(404).json({ ok: false, error: "Support ticket not found." });
        return;
      }
      if (typeof req.body?.status === "string" && VALID_TICKET_STATUSES.has(req.body.status)) {
        ticket.status = req.body.status;
      }
      if (typeof req.body?.priority === "string" && VALID_TICKET_PRIORITIES.has(req.body.priority)) {
        ticket.priority = req.body.priority;
      }
      if (typeof req.body?.assignedAdminUid === "string") {
        ticket.assignedAdminUid = req.body.assignedAdminUid.trim() || void 0;
      }
      if (typeof req.body?.assignedAdminEmail === "string") {
        ticket.assignedAdminEmail = req.body.assignedAdminEmail.trim() || void 0;
      }
      if (typeof req.body?.internalNotes === "string") {
        ticket.internalNotes = req.body.internalNotes.slice(0, 2e3);
      }
      ticket.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      appendServerAuditLog({
        actorUid: req.user.uid,
        actorEmail: req.user.email || "admin@meshpilot.io",
        actorRole: req.adminSession.role,
        action: "ticket.updated",
        targetType: "supportTicket",
        targetId: ticket.id,
        summary: `Updated ticket "${ticket.subject}" (status: ${ticket.status}, priority: ${ticket.priority}).`
      });
      persistRuntimeState();
      res.json({ ok: true, ticket });
    }
  );
  router.get(
    "/admin/tickets/:ticketId/replies",
    requireAuth,
    requireAdminRole(["super_admin", "admin", "support_admin"]),
    (req, res) => {
      const ticketId = String(req.params.ticketId || "").trim();
      const state = getRuntimeState();
      const ticket = state.supportTickets.find((t) => t.id === ticketId);
      if (!ticket) {
        res.status(404).json({ ok: false, error: "Support ticket not found." });
        return;
      }
      res.json({ ok: true, replies: state.ticketReplies[ticketId] ?? [] });
    }
  );
  router.post(
    "/admin/tickets/:ticketId/replies",
    requireAuth,
    requireAdminRole(["super_admin", "admin", "support_admin"]),
    (req, res) => {
      const ticketId = String(req.params.ticketId || "").trim();
      const message = typeof req.body?.message === "string" ? req.body.message.trim().slice(0, 4e3) : "";
      const isInternal = req.body?.isInternal === true;
      const nextStatus = req.body?.nextStatus;
      if (!message) {
        res.status(400).json({ ok: false, error: "Reply message is required." });
        return;
      }
      const state = getRuntimeState();
      const ticket = state.supportTickets.find((t) => t.id === ticketId);
      if (!ticket) {
        res.status(404).json({ ok: false, error: "Support ticket not found." });
        return;
      }
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      const reply = {
        id: `rep_${Date.now()}_${crypto8.randomBytes(4).toString("hex")}`,
        ticketId,
        authorUid: req.user.uid,
        authorEmail: req.user.email || "admin@meshpilot.io",
        authorName: req.user.name || req.user.email || "Administrator",
        authorRole: req.adminSession.role,
        message,
        isInternal,
        createdAt: nowIso
      };
      if (!state.ticketReplies[ticketId]) {
        state.ticketReplies[ticketId] = [];
      }
      state.ticketReplies[ticketId].push(reply);
      ticket.lastReplyAt = nowIso;
      ticket.updatedAt = nowIso;
      if (typeof nextStatus === "string" && VALID_TICKET_STATUSES.has(nextStatus)) {
        ticket.status = nextStatus;
      }
      appendServerAuditLog({
        actorUid: req.user.uid,
        actorEmail: req.user.email || "admin@meshpilot.io",
        actorRole: req.adminSession.role,
        action: isInternal ? "ticket.internal_note" : "ticket.replied",
        targetType: "supportTicket",
        targetId: ticketId,
        summary: `${isInternal ? "Added internal note" : "Sent reply"} on ticket "${ticket.subject}".`
      });
      persistRuntimeState();
      res.status(201).json({ ok: true, reply, ticket });
    }
  );
  router.get("/user/tickets", requireAuth, (req, res) => {
    const uid = req.user.uid;
    const tickets = getRuntimeState().supportTickets.filter((t) => t.userId === uid);
    res.json({ ok: true, tickets });
  });
  router.post("/user/tickets", requireAuth, (req, res) => {
    const subject = typeof req.body?.subject === "string" ? req.body.subject.trim().slice(0, 200) : "";
    const category = VALID_TICKET_CATEGORIES.has(req.body?.category) ? req.body.category : "Technical";
    const priority = VALID_TICKET_PRIORITIES.has(req.body?.priority) ? req.body.priority : "Medium";
    const description = typeof req.body?.description === "string" ? req.body.description.trim().slice(0, 4e3) : "";
    if (!subject || !description) {
      res.status(400).json({ ok: false, error: "Ticket subject and description are required." });
      return;
    }
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const state = getRuntimeState();
    const ticket = {
      id: `tkt_${Date.now()}_${crypto8.randomBytes(4).toString("hex")}`,
      userId: req.user.uid,
      userEmail: (req.user.email || "").toLowerCase(),
      userName: req.user.name || req.user.email || "Customer",
      subject,
      category,
      description,
      status: "Open",
      priority,
      lastReplyAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso
    };
    state.supportTickets.unshift(ticket);
    if (state.supportTickets.length > 500) {
      state.supportTickets = state.supportTickets.slice(0, 500);
    }
    persistRuntimeState();
    res.status(201).json({ ok: true, id: ticket.id, ticket });
  });
  router.patch("/user/tickets/:ticketId", requireAuth, (req, res) => {
    const ticketId = String(req.params.ticketId || "").trim();
    const state = getRuntimeState();
    const ticket = state.supportTickets.find((t) => t.id === ticketId);
    if (!ticket) {
      res.status(404).json({ ok: false, error: "Support ticket not found." });
      return;
    }
    if (ticket.userId !== req.user.uid) {
      res.status(403).json({ ok: false, error: "Access denied to this support ticket." });
      return;
    }
    const nextStatus = req.body?.status;
    if (nextStatus !== "Open" && nextStatus !== "Closed") {
      res.status(400).json({ ok: false, error: "Customers may only set ticket status to Open or Closed." });
      return;
    }
    ticket.status = nextStatus;
    ticket.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    persistRuntimeState();
    res.json({ ok: true, ticket });
  });
  router.get("/user/tickets/:ticketId/replies", requireAuth, (req, res) => {
    const ticketId = String(req.params.ticketId || "").trim();
    const state = getRuntimeState();
    const ticket = state.supportTickets.find((t) => t.id === ticketId);
    if (!ticket) {
      res.status(404).json({ ok: false, error: "Support ticket not found." });
      return;
    }
    if (ticket.userId !== req.user.uid) {
      res.status(403).json({ ok: false, error: "Access denied to this support ticket." });
      return;
    }
    const replies = (state.ticketReplies[ticketId] ?? []).filter((r) => !r.isInternal);
    res.json({ ok: true, replies });
  });
  router.post("/user/tickets/:ticketId/replies", requireAuth, (req, res) => {
    const ticketId = String(req.params.ticketId || "").trim();
    const message = typeof req.body?.message === "string" ? req.body.message.trim().slice(0, 4e3) : "";
    if (!message) {
      res.status(400).json({ ok: false, error: "Reply message is required." });
      return;
    }
    const state = getRuntimeState();
    const ticket = state.supportTickets.find((t) => t.id === ticketId);
    if (!ticket) {
      res.status(404).json({ ok: false, error: "Support ticket not found." });
      return;
    }
    if (ticket.userId !== req.user.uid) {
      res.status(403).json({ ok: false, error: "Access denied to this support ticket." });
      return;
    }
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const reply = {
      id: `rep_${Date.now()}_${crypto8.randomBytes(4).toString("hex")}`,
      ticketId,
      authorUid: req.user.uid,
      authorEmail: (req.user.email || "").toLowerCase(),
      authorName: req.user.name || req.user.email || "Customer",
      authorRole: "customer",
      message,
      isInternal: false,
      createdAt: nowIso
    };
    if (!state.ticketReplies[ticketId]) {
      state.ticketReplies[ticketId] = [];
    }
    state.ticketReplies[ticketId].push(reply);
    ticket.lastReplyAt = nowIso;
    ticket.updatedAt = nowIso;
    if (ticket.status === "Closed" || ticket.status === "Waiting for Customer") {
      ticket.status = "Open";
    }
    persistRuntimeState();
    res.status(201).json({ ok: true, reply, ticket });
  });
  router.get("/user/announcements", requireAuth, (req, res) => {
    const uid = req.user.uid;
    const sub = ensureUserSubscription(uid, req.user?.email || "");
    const nowMs = Date.now();
    const visible = getRuntimeState().announcements.filter((a) => {
      if (a.status !== "published") return false;
      if (a.expiresAt && Date.parse(a.expiresAt) < nowMs) return false;
      if (a.targetType === "all") return true;
      if (a.targetType === "plans") {
        return a.targetPlanIds.length === 0 || a.targetPlanIds.includes(sub.planId);
      }
      if (a.targetType === "users") {
        return a.targetUserIds.includes(uid);
      }
      return false;
    });
    res.json({ ok: true, announcements: visible });
  });
  return router;
}
var VALID_EMAIL_RE, VALID_TICKET_CATEGORIES, VALID_TICKET_PRIORITIES, VALID_TICKET_STATUSES, VALID_TOOLS;
var init_adminRoutes = __esm({
  "src/server/admin/adminRoutes.ts"() {
    init_auth();
    init_adminAuth();
    init_runtimeStore();
    init_cmsService();
    init_cmsDefaults();
    init_authService();
    init_geekflareClient();
    init_geminiService();
    init_reportJobManager();
    init_reportGenerator();
    init_dnsService();
    init_siteStatusService();
    init_redirectService();
    init_brokenLinkService();
    init_portScannerService();
    init_tlsService();
    init_pingService();
    init_loadTimeService();
    init_logger();
    init_subscriptionService();
    init_subscriptionPlans();
    VALID_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    VALID_TICKET_CATEGORIES = /* @__PURE__ */ new Set([
      "Technical",
      "Billing",
      "Security",
      "API",
      "Account"
    ]);
    VALID_TICKET_PRIORITIES = /* @__PURE__ */ new Set(["Low", "Medium", "High", "Urgent"]);
    VALID_TICKET_STATUSES = /* @__PURE__ */ new Set([
      "Open",
      "In Progress",
      "Waiting for Customer",
      "Resolved",
      "Closed"
    ]);
    VALID_TOOLS = /* @__PURE__ */ new Set([
      "dns",
      "status",
      "redirect",
      "brokenlink",
      "openport",
      "tls",
      "ping",
      "loadtime"
    ]);
  }
});

// src/server/auth/authRoutes.ts
import crypto9 from "node:crypto";
import express2 from "express";
function authRateLimit(maxRequests = 30, windowMs = 15 * 60 * 1e3) {
  return (req, res, next) => {
    const ip = getClientIp(req);
    const now = Date.now();
    const cutoff = now - windowMs;
    const prev = (authIpHits.get(ip) ?? []).filter((ts) => ts > cutoff);
    if (prev.length >= maxRequests) {
      const retryAfter = Math.max(1, Math.ceil((prev[0] + windowMs - now) / 1e3));
      res.setHeader("Retry-After", String(retryAfter));
      res.status(429).json({
        ok: false,
        error: `Too many authentication requests. Please wait ${retryAfter}s and try again.`
      });
      return;
    }
    prev.push(now);
    authIpHits.set(ip, prev);
    next();
  };
}
function firstHeader(val) {
  const raw = Array.isArray(val) ? val[0] : val;
  return typeof raw === "string" ? raw.split(",")[0].trim() : "";
}
function getAppOrigin(req) {
  const configured = process.env.APP_URL?.trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, "");
  }
  const proto = (firstHeader(req.headers["x-forwarded-proto"]) || req.protocol || "http").toLowerCase();
  const host = firstHeader(req.headers["x-forwarded-host"]) || firstHeader(req.headers.host) || "localhost:3000";
  return `${proto}://${host}`;
}
function createAuthStageTracer(req, portal, method) {
  const requestId = req.requestId || "unknown";
  let currentStage = "AUTH_REQUEST_RECEIVED";
  const logStage = (stage, extra) => {
    currentStage = stage;
    logger.info(stage, {
      requestId,
      portal,
      method,
      endpoint: req.originalUrl || req.path,
      stage,
      stageTimestamp: (/* @__PURE__ */ new Date()).toISOString(),
      ...extra ?? {}
    });
  };
  const logFailure = (err) => {
    logger.error("Auth route failed at stage", {
      requestId,
      portal,
      method,
      endpoint: req.originalUrl || req.path,
      failedStage: currentStage,
      errorName: err instanceof Error ? err.name : typeof err,
      errorMessage: err instanceof Error ? err.message : String(err),
      stack: err instanceof Error ? err.stack : void 0,
      failureTimestamp: (/* @__PURE__ */ new Date()).toISOString()
    });
  };
  return { requestId, logStage, logFailure };
}
function safeRoute(handler2) {
  return (req, res, next) => {
    try {
      const result = handler2(req, res, next);
      if (result && typeof result.catch === "function") {
        result.catch(next);
      }
    } catch (err) {
      next(err);
    }
  };
}
function createAuthRouter() {
  const router = express2.Router();
  const strictLimiter = authRateLimit(30, 15 * 60 * 1e3);
  router.get("/auth/session", safeRoute((req, res) => {
    const userRes = resolveSessionFromCookie(req, "user");
    const adminRes = resolveSessionFromCookie(req, "admin");
    let sessionExpired = false;
    if (userRes?.expired) {
      clearAuthCookies(req, res, [USER_SESSION_COOKIE]);
      sessionExpired = true;
    }
    if (adminRes?.expired) {
      clearAuthCookies(req, res, [ADMIN_SESSION_COOKIE]);
      sessionExpired = true;
    }
    let user = null;
    if (userRes && !userRes.expired && userRes.session) {
      const acc = findAccountByUid(userRes.session.uid);
      const status = getEffectiveAccountStatus(userRes.session.uid, acc);
      if (status === "active") {
        ensureUserSubscription(userRes.session.uid, userRes.session.email);
        user = toAuthSessionUser(userRes.session, acc);
      } else {
        revokeSessionById(userRes.session.sid);
        clearAuthCookies(req, res, [USER_SESSION_COOKIE]);
      }
    }
    let adminSession = null;
    if (adminRes && !adminRes.expired && adminRes.session) {
      const adm = adminRes.session;
      const record = resolveAdminRoleRecord(adm.uid, adm.email);
      const acc = findAccountByUid(adm.uid);
      const status = record && record.status !== "active" ? record.status : getEffectiveAccountStatus(adm.uid, acc);
      if (record && status === "active") {
        adminSession = {
          authenticated: true,
          role: record.role,
          cmsPermissions: resolveEffectiveCmsPermissions(record.role, record.cmsPermissions),
          email: adm.email,
          uid: adm.uid,
          displayName: record.displayName || adm.displayName,
          passcodeConfigured: isPasscodeConfigured(),
          twoFactorRequired: Boolean(getRuntimeState().settings.requireAdmin2FA),
          twoFactorEnabled: isAdminTotpEnabled(adm.uid),
          expiresAt: adm.expiresAt
        };
      } else {
        revokeSessionById(adm.sid);
        clearAuthCookies(req, res, [ADMIN_SESSION_COOKIE]);
      }
    }
    res.json({
      ok: true,
      user,
      adminSession,
      sessionExpired,
      emailDeliveryConfigured: Boolean(process.env.RESEND_API_KEY?.trim())
    });
  }));
  router.post("/auth/register", strictLimiter, safeRoute(async (req, res, next) => {
    const trace = createAuthStageTracer(req, "user", "register");
    try {
      trace.logStage("AUTH_REQUEST_RECEIVED");
      const settings = getRuntimeState().settings;
      if (settings.maintenanceMode) {
        res.status(503).json({
          ok: false,
          maintenanceMode: true,
          error: settings.maintenanceMessage || "MeshPilot is currently undergoing scheduled maintenance. Please try again shortly.",
          requestId: trace.requestId
        });
        return;
      }
      if (!settings.registrationEnabled) {
        res.status(403).json({
          ok: false,
          error: "New workspace registrations are currently paused by the administrator.",
          requestId: trace.requestId
        });
        return;
      }
      const displayName = typeof req.body?.displayName === "string" ? req.body.displayName.trim() : "";
      const email = typeof req.body?.email === "string" ? normalizeEmail(req.body.email) : "";
      const password = typeof req.body?.password === "string" ? req.body.password : "";
      const confirmPassword = typeof req.body?.confirmPassword === "string" ? req.body.confirmPassword : "";
      const rememberMe = Boolean(req.body?.rememberMe);
      if (!displayName || displayName.length < 2 || displayName.length > 128) {
        res.status(400).json({ ok: false, error: "Please provide your name (2-128 characters).", requestId: trace.requestId });
        return;
      }
      if (!isValidEmailFormat(email)) {
        res.status(400).json({ ok: false, error: "Please enter a valid email address.", requestId: trace.requestId });
        return;
      }
      if (password !== confirmPassword) {
        res.status(400).json({ ok: false, error: "Password confirmation does not match.", requestId: trace.requestId });
        return;
      }
      const strengthErr = validatePasswordStrength(password);
      if (strengthErr) {
        res.status(400).json({ ok: false, error: strengthErr, requestId: trace.requestId });
        return;
      }
      trace.logStage("AUTH_INPUT_VALIDATED");
      trace.logStage("AUTH_DATABASE_CONNECTED", { store: "authState+runtimeStore" });
      const existing = findAccountByEmail(email);
      trace.logStage("AUTH_ACCOUNT_LOOKUP_COMPLETED", { found: Boolean(existing) });
      if (existing) {
        res.status(409).json({
          ok: false,
          error: "An account with this email already exists. Please sign in instead.",
          requestId: trace.requestId
        });
        return;
      }
      const emailProviderConfigured = Boolean(process.env.RESEND_API_KEY?.trim());
      const requireVerification = Boolean(settings.enforceEmailVerification && emailProviderConfigured);
      const { account, rawVerificationToken } = createPasswordAccount({
        email,
        displayName,
        password,
        requireEmailVerification: requireVerification
      });
      ensureUserSubscription(account.uid, account.email);
      trace.logStage("AUTH_PASSWORD_VERIFICATION_COMPLETED", { mode: "password_hash_created" });
      if (requireVerification && rawVerificationToken) {
        const verifyUrl = `${getAppOrigin(req)}/login?verifyToken=${encodeURIComponent(rawVerificationToken)}`;
        await sendTransactionalAuthEmail({
          to: email,
          subject: "Verify your MeshPilot account",
          text: `Welcome to MeshPilot.

Verify your email address by opening:
${verifyUrl}

This link expires in 24 hours.`,
          html: `<p>Welcome to <strong>MeshPilot</strong>.</p><p>Verify your email address to activate your workspace:</p><p><a href="${verifyUrl}">Verify MeshPilot Email</a></p><p>This link expires in 24 hours.</p>`
        });
        appendLoginActivityLog({
          uid: account.uid,
          email,
          portal: "user",
          role: "user",
          method: "email_verify",
          outcome: "success",
          reason: "Account created; verification email dispatched.",
          ip: getClientIp(req),
          userAgent: getClientUserAgent(req)
        });
        trace.logStage("AUTH_RESPONSE_SENT", { outcome: "verification_required" });
        res.status(201).json({
          ok: true,
          requiresVerification: true,
          message: "Verification required. Please check your email inbox to verify your account before signing in."
        });
        return;
      }
      const { session, cookieToken, csrfToken, maxAgeSeconds } = createServerSession({
        uid: account.uid,
        email: account.email,
        displayName: account.displayName,
        portal: "user",
        role: "user",
        provider: "password",
        rememberMe,
        req
      });
      trace.logStage("AUTH_SESSION_CREATED", { uid: account.uid });
      setAuthCookies(req, res, {
        cookieName: USER_SESSION_COOKIE,
        token: cookieToken,
        csrfToken,
        maxAgeSeconds
      });
      appendLoginActivityLog({
        uid: account.uid,
        email,
        portal: "user",
        role: "user",
        method: "password",
        outcome: "success",
        reason: "Customer registered and signed in.",
        ip: getClientIp(req),
        userAgent: getClientUserAgent(req)
      });
      trace.logStage("AUTH_RESPONSE_SENT", { outcome: "authenticated" });
      res.status(201).json({
        ok: true,
        requiresVerification: false,
        user: toAuthSessionUser(session, account)
      });
    } catch (err) {
      trace.logFailure(err);
      next(err);
    }
  }));
  router.post("/auth/login", strictLimiter, safeRoute((req, res, next) => {
    const trace = createAuthStageTracer(req, "user", "password_login");
    try {
      trace.logStage("AUTH_REQUEST_RECEIVED");
      const email = typeof req.body?.email === "string" ? normalizeEmail(req.body.email) : "";
      const password = typeof req.body?.password === "string" ? req.body.password : "";
      const rememberMe = Boolean(req.body?.rememberMe);
      const ip = getClientIp(req);
      const ua = getClientUserAgent(req);
      if (!isValidEmailFormat(email) || !password) {
        res.status(400).json({ ok: false, error: "Email address and password are required.", requestId: trace.requestId });
        return;
      }
      trace.logStage("AUTH_INPUT_VALIDATED");
      const lockout = checkAuthLockout("user", email);
      if (lockout) {
        appendLoginActivityLog({
          email,
          portal: "user",
          role: "user",
          method: "password",
          outcome: "failure",
          reason: "Brute-force lockout triggered.",
          ip,
          userAgent: ua
        });
        res.status(429).json({ ok: false, error: lockout, requestId: trace.requestId });
        return;
      }
      const runtimeState2 = getRuntimeState();
      trace.logStage("AUTH_DATABASE_CONNECTED", { store: "authState+runtimeStore" });
      const account = findAccountByEmail(email);
      trace.logStage("AUTH_ACCOUNT_LOOKUP_COMPLETED", { found: Boolean(account) });
      const passwordMatches = Boolean(
        account && account.passwordHash && verifyPassword(password, account.passwordHash)
      );
      trace.logStage("AUTH_PASSWORD_VERIFICATION_COMPLETED", { verified: passwordMatches });
      if (!account || !passwordMatches) {
        recordAuthFailure("user", email);
        appendLoginActivityLog({
          uid: account?.uid,
          email,
          portal: "user",
          role: "user",
          method: "password",
          outcome: "failure",
          reason: "Invalid email or password.",
          ip,
          userAgent: ua
        });
        res.status(401).json({ ok: false, error: "Invalid email or password.", requestId: trace.requestId });
        return;
      }
      const status = getEffectiveAccountStatus(account.uid, account);
      if (status === "suspended") {
        appendLoginActivityLog({
          uid: account.uid,
          email,
          portal: "user",
          role: "user",
          method: "password",
          outcome: "failure",
          reason: "Account suspended.",
          ip,
          userAgent: ua
        });
        res.status(403).json({ ok: false, error: "Account suspended.", requestId: trace.requestId });
        return;
      }
      if (status === "disabled") {
        appendLoginActivityLog({
          uid: account.uid,
          email,
          portal: "user",
          role: "user",
          method: "password",
          outcome: "failure",
          reason: "Account disabled.",
          ip,
          userAgent: ua
        });
        res.status(403).json({ ok: false, error: "Account disabled.", requestId: trace.requestId });
        return;
      }
      if (!account.emailVerified && runtimeState2.settings.enforceEmailVerification) {
        appendLoginActivityLog({
          uid: account.uid,
          email,
          portal: "user",
          role: "user",
          method: "password",
          outcome: "failure",
          reason: "Verification required.",
          ip,
          userAgent: ua
        });
        res.status(403).json({
          ok: false,
          requiresVerification: true,
          error: "Verification required. Please verify your email address before signing in.",
          requestId: trace.requestId
        });
        return;
      }
      if (runtimeState2.settings.maintenanceMode && !resolveAdminRoleRecord(account.uid, account.email)) {
        res.status(503).json({
          ok: false,
          maintenanceMode: true,
          error: runtimeState2.settings.maintenanceMessage || "MeshPilot is currently undergoing scheduled maintenance. Please try again later.",
          requestId: trace.requestId
        });
        return;
      }
      clearAuthFailures("user", email);
      account.lastLoginAt = (/* @__PURE__ */ new Date()).toISOString();
      account.updatedAt = account.lastLoginAt;
      persistAuthState();
      ensureUserSubscription(account.uid, account.email);
      const { session, cookieToken, csrfToken, maxAgeSeconds } = createServerSession({
        uid: account.uid,
        email: account.email,
        displayName: account.displayName,
        portal: "user",
        role: "user",
        provider: "password",
        rememberMe,
        req
      });
      trace.logStage("AUTH_SESSION_CREATED", { uid: account.uid });
      setAuthCookies(req, res, {
        cookieName: USER_SESSION_COOKIE,
        token: cookieToken,
        csrfToken,
        maxAgeSeconds
      });
      appendLoginActivityLog({
        uid: account.uid,
        email: account.email,
        portal: "user",
        role: "user",
        method: "password",
        outcome: "success",
        ip,
        userAgent: ua
      });
      trace.logStage("AUTH_RESPONSE_SENT", { outcome: "authenticated" });
      res.json({
        ok: true,
        user: toAuthSessionUser(session, account)
      });
    } catch (err) {
      trace.logFailure(err);
      next(err);
    }
  }));
  router.post("/auth/session/google", strictLimiter, safeRoute(async (req, res, next) => {
    const trace = createAuthStageTracer(req, "user", "google_session");
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith("Bearer ") ? authHeader.slice("Bearer ".length).trim() : "";
    const rememberMe = Boolean(req.body?.rememberMe);
    const ip = getClientIp(req);
    const ua = getClientUserAgent(req);
    const requestId = trace.requestId;
    trace.logStage("AUTH_REQUEST_RECEIVED");
    if (!token) {
      res.status(401).json({ ok: false, error: "Firebase ID token is required.", requestId });
      return;
    }
    trace.logStage("AUTH_INPUT_VALIDATED");
    let decoded;
    try {
      decoded = await verifyFirebaseIdToken(token);
    } catch (err) {
      const code = typeof err?.code === "string" ? err.code : "";
      logger.warn("Google sign-in token verification rejected", {
        requestId,
        endpoint: req.originalUrl,
        errorCode: code || "unknown",
        errorType: err instanceof Error ? err.name : typeof err
      });
      if (code === "auth/user-disabled") {
        res.status(403).json({ ok: false, error: "Account disabled.", requestId });
        return;
      }
      if (code === "auth/network-request-failed") {
        res.status(503).json({
          ok: false,
          error: "Authentication provider is temporarily unreachable. Please try again.",
          requestId
        });
        return;
      }
      if (code.startsWith("auth/")) {
        res.status(401).json({ ok: false, error: "Authentication failed. Please sign in again.", requestId });
        return;
      }
      trace.logFailure(err);
      res.status(401).json({ ok: false, error: "Authentication failed. Please sign in again.", requestId });
      return;
    }
    trace.logStage("AUTH_PASSWORD_VERIFICATION_COMPLETED", { mode: "firebase_id_token" });
    try {
      const email = normalizeEmail(decoded.email || "");
      if (!email) {
        res.status(400).json({ ok: false, error: "Google account email is unavailable.", requestId });
        return;
      }
      if (!decoded.email_verified && getRuntimeState().settings.enforceEmailVerification) {
        res.status(403).json({ ok: false, error: "Verification required.", requestId });
        return;
      }
      trace.logStage("AUTH_DATABASE_CONNECTED", { store: "authState+runtimeStore" });
      const existing = findAccountByUid(decoded.uid) || findAccountByEmail(email);
      trace.logStage("AUTH_ACCOUNT_LOOKUP_COMPLETED", { found: Boolean(existing) });
      const status = getEffectiveAccountStatus(decoded.uid, existing);
      if (status === "suspended") {
        appendLoginActivityLog({
          uid: decoded.uid,
          email,
          portal: "user",
          role: "user",
          method: "google",
          outcome: "failure",
          reason: "Account suspended.",
          ip,
          userAgent: ua
        });
        res.status(403).json({ ok: false, error: "Account suspended.", requestId });
        return;
      }
      if (status === "disabled") {
        appendLoginActivityLog({
          uid: decoded.uid,
          email,
          portal: "user",
          role: "user",
          method: "google",
          outcome: "failure",
          reason: "Account disabled.",
          ip,
          userAgent: ua
        });
        res.status(403).json({ ok: false, error: "Account disabled.", requestId });
        return;
      }
      const account = upsertGoogleAccount({
        uid: decoded.uid,
        email,
        displayName: decoded.name || email.split("@")[0],
        emailVerified: Boolean(decoded.email_verified),
        photoURL: typeof decoded.picture === "string" ? decoded.picture : void 0
      });
      ensureUserSubscription(account.uid, account.email);
      const { session, cookieToken, csrfToken, maxAgeSeconds } = createServerSession({
        uid: account.uid,
        email: account.email,
        displayName: account.displayName,
        portal: "user",
        role: "user",
        provider: "google",
        rememberMe,
        req
      });
      trace.logStage("AUTH_SESSION_CREATED", { uid: account.uid });
      setAuthCookies(req, res, {
        cookieName: USER_SESSION_COOKIE,
        token: cookieToken,
        csrfToken,
        maxAgeSeconds
      });
      appendLoginActivityLog({
        uid: account.uid,
        email: account.email,
        portal: "user",
        role: "user",
        method: "google",
        outcome: "success",
        ip,
        userAgent: ua
      });
      trace.logStage("AUTH_RESPONSE_SENT", { outcome: "authenticated" });
      res.json({ ok: true, user: toAuthSessionUser(session, account) });
    } catch (err) {
      trace.logFailure(err);
      next(err);
    }
  }));
  router.post("/auth/verify-email", strictLimiter, safeRoute((req, res) => {
    const token = typeof req.body?.token === "string" ? req.body.token : "";
    const result = verifyEmailByToken(token);
    if (!result.ok) {
      res.status(400).json({ ok: false, error: result.error });
      return;
    }
    appendLoginActivityLog({
      email: result.email || "unknown",
      portal: "user",
      role: "user",
      method: "email_verify",
      outcome: "success",
      ip: getClientIp(req),
      userAgent: getClientUserAgent(req)
    });
    res.json({ ok: true, email: result.email, message: "Email verified successfully. You may now sign in." });
  }));
  router.post("/auth/resend-verification", strictLimiter, safeRoute(async (req, res) => {
    const email = typeof req.body?.email === "string" ? normalizeEmail(req.body.email) : "";
    if (isValidEmailFormat(email)) {
      const issued = issueNewVerificationToken(email);
      if (issued && !issued.account.emailVerified) {
        const verifyUrl = `${getAppOrigin(req)}/login?verifyToken=${encodeURIComponent(issued.rawToken)}`;
        await sendTransactionalAuthEmail({
          to: issued.account.email,
          subject: "Verify your MeshPilot account",
          text: `Verify your MeshPilot email address: ${verifyUrl}`,
          html: `<p>Verify your MeshPilot email address:</p><p><a href="${verifyUrl}">Verify Email</a></p>`
        });
      }
    }
    res.json({
      ok: true,
      emailDeliveryConfigured: Boolean(process.env.RESEND_API_KEY?.trim()),
      message: "If an unverified account matches that email, a fresh verification link has been sent."
    });
  }));
  router.post("/auth/logout", safeRoute((req, res) => {
    const resolved = resolveSessionFromCookie(req, "user");
    if (resolved?.session) {
      revokeSessionById(resolved.session.sid);
      appendLoginActivityLog({
        uid: resolved.session.uid,
        email: resolved.session.email,
        portal: "user",
        role: resolved.session.role,
        method: "logout",
        outcome: "success",
        ip: getClientIp(req),
        userAgent: getClientUserAgent(req)
      });
    }
    clearAuthCookies(req, res, [USER_SESSION_COOKIE]);
    res.json({ ok: true });
  }));
  router.post("/auth/logout-all", requireAuth, safeRoute((req, res) => {
    const uid = req.user.uid;
    const email = req.user?.email || "";
    const adminRec = resolveAdminRoleRecord(uid, email);
    revokeAllSessionsForUid(uid);
    appendLoginActivityLog({
      uid,
      email: email || "unknown",
      portal: "user",
      role: adminRec?.role || "user",
      method: "logout",
      outcome: "success",
      reason: "Signed out from all active sessions.",
      ip: getClientIp(req),
      userAgent: getClientUserAgent(req)
    });
    clearAuthCookies(req, res, [USER_SESSION_COOKIE, ADMIN_SESSION_COOKIE]);
    res.json({ ok: true, message: "All active sessions have been signed out." });
  }));
  router.post("/auth/forgot-password", strictLimiter, safeRoute(async (req, res) => {
    const email = typeof req.body?.email === "string" ? normalizeEmail(req.body.email) : "";
    if (!isValidEmailFormat(email)) {
      res.status(400).json({ ok: false, error: "Please enter a valid email address." });
      return;
    }
    const reqResult = createPasswordResetRequest({ email, portal: "user" });
    let delivered = false;
    const configured = Boolean(process.env.RESEND_API_KEY?.trim());
    if (reqResult.matched && reqResult.rawToken && reqResult.email) {
      const resetUrl = `${getAppOrigin(req)}/forgot-password?token=${encodeURIComponent(reqResult.rawToken)}`;
      const sendRes = await sendTransactionalAuthEmail({
        to: reqResult.email,
        subject: "MeshPilot Password Recovery",
        text: `Reset your MeshPilot password using this single-use link (expires in 15 minutes):
${resetUrl}`,
        html: `<p>Reset your <strong>MeshPilot</strong> password using this single-use link (valid for 15 minutes):</p><p><a href="${resetUrl}">Reset MeshPilot Password</a></p>`
      });
      delivered = sendRes.delivered;
      appendLoginActivityLog({
        uid: reqResult.uid,
        email: reqResult.email,
        portal: "user",
        role: "user",
        method: "password_reset",
        outcome: "success",
        reason: delivered ? "Recovery email dispatched." : "Recovery token issued.",
        ip: getClientIp(req),
        userAgent: getClientUserAgent(req)
      });
    }
    res.json({
      ok: true,
      emailDeliveryConfigured: configured,
      message: "If an account matches that email address, password recovery instructions have been issued."
    });
  }));
  router.post("/auth/reset-password", strictLimiter, safeRoute((req, res) => {
    const token = typeof req.body?.token === "string" ? req.body.token : "";
    const newPassword = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";
    const confirmPassword = typeof req.body?.confirmPassword === "string" ? req.body.confirmPassword : "";
    const result = consumePasswordResetToken({
      rawToken: token,
      newPassword,
      confirmPassword,
      portal: "user"
    });
    if (!result.ok) {
      res.status(result.statusCode).json({ ok: false, error: result.error });
      return;
    }
    clearAuthCookies(req, res, [USER_SESSION_COOKIE]);
    appendLoginActivityLog({
      uid: result.uid,
      email: result.email || "unknown",
      portal: "user",
      role: "user",
      method: "password_reset",
      outcome: "success",
      reason: "Password updated and existing user sessions invalidated.",
      ip: getClientIp(req),
      userAgent: getClientUserAgent(req)
    });
    res.json({
      ok: true,
      message: "Password updated and all active sessions invalidated. You may now sign in."
    });
  }));
  router.post("/admin/auth/login", strictLimiter, safeRoute((req, res, next) => {
    const trace = createAuthStageTracer(req, "admin", "admin_login");
    try {
      trace.logStage("AUTH_REQUEST_RECEIVED");
      const email = typeof req.body?.email === "string" ? normalizeEmail(req.body.email) : "";
      const password = typeof req.body?.password === "string" ? req.body.password : "";
      const setupPasscode = typeof req.body?.setupPasscode === "string" ? req.body.setupPasscode : void 0;
      const totpCode = typeof req.body?.totpCode === "string" ? req.body.totpCode : void 0;
      const rememberMe = Boolean(req.body?.rememberMe);
      const ip = getClientIp(req);
      const ua = getClientUserAgent(req);
      if (!isValidEmailFormat(email) || !password && !setupPasscode) {
        res.status(400).json({ ok: false, error: "Administrator email and password are required.", requestId: trace.requestId });
        return;
      }
      trace.logStage("AUTH_INPUT_VALIDATED");
      const lockout = checkAuthLockout("admin", email);
      if (lockout) {
        appendLoginActivityLog({
          email,
          portal: "admin",
          role: "unknown",
          method: "password",
          outcome: "failure",
          reason: "Brute-force lockout triggered.",
          ip,
          userAgent: ua
        });
        res.status(429).json({ ok: false, error: lockout, requestId: trace.requestId });
        return;
      }
      const runtimeState2 = getRuntimeState();
      trace.logStage("AUTH_DATABASE_CONNECTED", { store: "authState+runtimeStore" });
      const existingAccount = findAccountByEmail(email);
      const lookupUid = existingAccount?.uid || `adm_${crypto9.createHash("sha256").update(email).digest("hex").slice(0, 16)}`;
      const adminRecord = resolveAdminRoleRecord(lookupUid, email);
      trace.logStage("AUTH_ACCOUNT_LOOKUP_COMPLETED", {
        accountFound: Boolean(existingAccount),
        adminRoleResolved: Boolean(adminRecord)
      });
      if (!adminRecord) {
        recordAuthFailure("admin", email);
        appendLoginActivityLog({
          uid: existingAccount?.uid,
          email,
          portal: "admin",
          role: existingAccount ? "user" : "unknown",
          method: "password",
          outcome: "failure",
          reason: "Unauthorized administrator access.",
          ip,
          userAgent: ua
        });
        res.status(403).json({
          ok: false,
          error: "You do not have permission to access the admin panel.",
          requestId: trace.requestId
        });
        return;
      }
      const resolvedUid = adminRecord.uid || lookupUid;
      const status = adminRecord.status !== "active" ? adminRecord.status : getEffectiveAccountStatus(resolvedUid, existingAccount);
      if (status === "suspended") {
        appendLoginActivityLog({
          uid: resolvedUid,
          email,
          portal: "admin",
          role: adminRecord.role,
          method: "password",
          outcome: "failure",
          reason: "Account suspended.",
          ip,
          userAgent: ua
        });
        res.status(403).json({ ok: false, error: "Account suspended.", requestId: trace.requestId });
        return;
      }
      if (status === "disabled") {
        appendLoginActivityLog({
          uid: resolvedUid,
          email,
          portal: "admin",
          role: adminRecord.role,
          method: "password",
          outcome: "failure",
          reason: "Account disabled.",
          ip,
          userAgent: ua
        });
        res.status(403).json({ ok: false, error: "Account disabled.", requestId: trace.requestId });
        return;
      }
      if (existingAccount && !existingAccount.emailVerified && runtimeState2.settings.enforceEmailVerification) {
        appendLoginActivityLog({
          uid: resolvedUid,
          email,
          portal: "admin",
          role: adminRecord.role,
          method: "password",
          outcome: "failure",
          reason: "Verification required.",
          ip,
          userAgent: ua
        });
        res.status(403).json({ ok: false, error: "Verification required.", requestId: trace.requestId });
        return;
      }
      const authResult = authenticateAdminLogin({
        uid: resolvedUid,
        email,
        passcode: password,
        setupPasscode,
        totpCode,
        rememberMe
      });
      trace.logStage("AUTH_PASSWORD_VERIFICATION_COMPLETED", { verified: authResult.ok });
      if (!authResult.ok) {
        appendLoginActivityLog({
          uid: resolvedUid,
          email,
          portal: "admin",
          role: adminRecord.role,
          method: "password",
          outcome: "failure",
          reason: authResult.error,
          ip,
          userAgent: ua
        });
        res.status(authResult.statusCode).json({
          ok: false,
          error: authResult.error,
          requiresTotp: authResult.requiresTotp ?? false,
          needsInitialSetup: authResult.needsInitialSetup ?? false,
          requestId: trace.requestId
        });
        return;
      }
      if (!existingAccount && (setupPasscode || password)) {
        const now = (/* @__PURE__ */ new Date()).toISOString();
        const targetPassword = (setupPasscode || password).trim();
        upsertGoogleAccount({
          uid: resolvedUid,
          email,
          displayName: adminRecord.displayName || (email === ROOT_SUPER_ADMIN_EMAIL ? "Root Super Admin" : "Administrator"),
          emailVerified: true
        });
        const created = findAccountByUid(resolvedUid);
        if (created && !created.passwordHash && setupPasscode) {
          created.passwordHash = hashPassword(targetPassword);
          created.provider = "password";
          created.passwordUpdatedAt = now;
          persistAuthState();
        }
      }
      const { cookieToken, csrfToken, maxAgeSeconds } = createServerSession({
        uid: resolvedUid,
        email,
        displayName: adminRecord.displayName || existingAccount?.displayName || "Administrator",
        portal: "admin",
        role: authResult.role,
        provider: "password",
        rememberMe,
        req
      });
      trace.logStage("AUTH_SESSION_CREATED", { uid: resolvedUid, role: authResult.role });
      setAuthCookies(req, res, {
        cookieName: ADMIN_SESSION_COOKIE,
        token: cookieToken,
        csrfToken,
        maxAgeSeconds
      });
      appendLoginActivityLog({
        uid: resolvedUid,
        email,
        portal: "admin",
        role: authResult.role,
        method: "password",
        outcome: "success",
        ip,
        userAgent: ua
      });
      trace.logStage("AUTH_RESPONSE_SENT", { outcome: "authenticated", role: authResult.role });
      res.json({
        ok: true,
        authenticated: true,
        sessionToken: authResult.sessionToken,
        role: authResult.role,
        cmsPermissions: resolveEffectiveCmsPermissions(authResult.role, adminRecord.cmsPermissions),
        email,
        uid: resolvedUid,
        displayName: adminRecord.displayName,
        passcodeConfigured: true,
        twoFactorRequired: Boolean(runtimeState2.settings.requireAdmin2FA),
        twoFactorEnabled: authResult.twoFactorEnabled,
        expiresAt: authResult.expiresAt
      });
    } catch (err) {
      trace.logFailure(err);
      next(err);
    }
  }));
  router.post("/admin/auth/logout", safeRoute((req, res) => {
    const resolved = resolveSessionFromCookie(req, "admin");
    if (resolved?.session) {
      revokeSessionById(resolved.session.sid);
      appendLoginActivityLog({
        uid: resolved.session.uid,
        email: resolved.session.email,
        portal: "admin",
        role: resolved.session.role,
        method: "logout",
        outcome: "success",
        ip: getClientIp(req),
        userAgent: getClientUserAgent(req)
      });
    }
    clearAuthCookies(req, res, [ADMIN_SESSION_COOKIE]);
    res.json({ ok: true });
  }));
  router.post("/admin/auth/forgot-password", strictLimiter, safeRoute(async (req, res) => {
    const email = typeof req.body?.email === "string" ? normalizeEmail(req.body.email) : "";
    if (!isValidEmailFormat(email)) {
      res.status(400).json({ ok: false, error: "Please enter a valid administrator email address." });
      return;
    }
    const reqResult = createPasswordResetRequest({ email, portal: "admin" });
    const configured = Boolean(process.env.RESEND_API_KEY?.trim());
    if (reqResult.matched && reqResult.rawToken && reqResult.email) {
      const resetUrl = `${getAppOrigin(req)}/admin/forgot-password?token=${encodeURIComponent(reqResult.rawToken)}`;
      await sendTransactionalAuthEmail({
        to: reqResult.email,
        subject: "MeshPilot Administrator Password Recovery",
        text: `Reset your MeshPilot Administrator password using this single-use link (expires in 15 minutes):
${resetUrl}`,
        html: `<p>Reset your <strong>MeshPilot Administrator</strong> password using this single-use link (valid for 15 minutes):</p><p><a href="${resetUrl}">Reset Administrator Password</a></p>`
      });
      appendLoginActivityLog({
        uid: reqResult.uid,
        email: reqResult.email,
        portal: "admin",
        role: "unknown",
        method: "password_reset",
        outcome: "success",
        reason: "Admin password recovery requested.",
        ip: getClientIp(req),
        userAgent: getClientUserAgent(req)
      });
    }
    res.json({
      ok: true,
      emailDeliveryConfigured: configured,
      message: "If an active administrator account matches that email, recovery instructions have been issued."
    });
  }));
  router.post("/admin/auth/reset-password", strictLimiter, safeRoute((req, res) => {
    const token = typeof req.body?.token === "string" ? req.body.token : "";
    const newPassword = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";
    const confirmPassword = typeof req.body?.confirmPassword === "string" ? req.body.confirmPassword : "";
    const result = consumePasswordResetToken({
      rawToken: token,
      newPassword,
      confirmPassword,
      portal: "admin"
    });
    if (!result.ok) {
      res.status(result.statusCode).json({ ok: false, error: result.error });
      return;
    }
    clearAuthCookies(req, res, [ADMIN_SESSION_COOKIE]);
    appendLoginActivityLog({
      uid: result.uid,
      email: result.email || "unknown",
      portal: "admin",
      role: "unknown",
      method: "password_reset",
      outcome: "success",
      reason: "Administrator password updated and sessions invalidated.",
      ip: getClientIp(req),
      userAgent: getClientUserAgent(req)
    });
    res.json({
      ok: true,
      message: "Administrator password updated and active sessions invalidated."
    });
  }));
  router.get("/auth/login-logs", requireAuth, safeRoute((req, res) => {
    res.json({ ok: true, logs: getLoginActivityLogs(50, req.user.uid) });
  }));
  router.get(
    "/admin/auth/login-logs",
    requireAuth,
    requireAdminRole(["super_admin", "admin"]),
    safeRoute((req, res) => {
      const logs = getLoginActivityLogs(250);
      if (req.adminSession.role === "admin") {
        const record = resolveAdminRoleRecord(req.user.uid, req.user.email);
        const allowed = /* @__PURE__ */ new Set([...record?.assignedUserIds ?? [], req.user.uid]);
        res.json({
          ok: true,
          logs: logs.filter((l) => l.uid ? allowed.has(l.uid) : false)
        });
        return;
      }
      res.json({ ok: true, logs });
    })
  );
  router.get("/user/profile", requireAuth, safeRoute((req, res) => {
    const uid = req.user.uid;
    const email = req.user?.email || "";
    const acc = ensureAccountRecordForIdentity({
      uid,
      email,
      displayName: req.user?.name,
      emailVerified: Boolean(req.user?.email_verified),
      provider: req.cookieSession ? req.cookieSession.provider : "google"
    });
    const adminRec = resolveAdminRoleRecord(uid, email);
    const role = adminRec && adminRec.status === "active" ? adminRec.role : "user";
    const entitlement = resolveEntitlementSnapshot(uid, email);
    res.json({
      ok: true,
      profile: toUserProfileDetails(acc, role),
      user: toAuthSessionUserFromAccount(acc, role),
      entitlement
    });
  }));
  router.patch("/user/profile", requireAuth, safeRoute((req, res) => {
    const body = req.body ?? {};
    const forbiddenFields = [
      "uid",
      "role",
      "planId",
      "plan",
      "planName",
      "status",
      "accountStatus",
      "subscriptionStatus",
      "badge",
      "paymentStatus",
      "assignedAdminId",
      "internalNotes",
      "source",
      "expiryDate",
      "renewalDate",
      "isPremium",
      "emailVerified",
      "passwordHash"
    ];
    for (const field of forbiddenFields) {
      if (field in body) {
        res.status(403).json({
          ok: false,
          code: "PRIVILEGE_ESCALATION_BLOCKED",
          error: `Field "${field}" cannot be modified by user profile updates.`
        });
        return;
      }
    }
    if ("email" in body) {
      const reqEmail = typeof body.email === "string" ? normalizeEmail(body.email) : "";
      const selfEmail = normalizeEmail(req.user?.email || "");
      if (reqEmail !== selfEmail) {
        res.status(403).json({
          ok: false,
          code: "PRIVILEGE_ESCALATION_BLOCKED",
          error: "Email address cannot be modified directly via profile settings."
        });
        return;
      }
    }
    const result = updateUserProfileAccount({
      uid: req.user.uid,
      email: req.user?.email || "",
      displayName: req.user?.name,
      emailVerified: Boolean(req.user?.email_verified),
      provider: req.cookieSession ? req.cookieSession.provider : "google",
      patch: {
        ...body.displayName !== void 0 ? { displayName: String(body.displayName) } : {},
        ...body.photoURL !== void 0 ? { photoURL: String(body.photoURL ?? "") } : {},
        ...body.phone !== void 0 ? { phone: String(body.phone ?? "") } : {},
        ...body.companyName !== void 0 ? { companyName: String(body.companyName ?? "") } : {},
        ...body.jobTitle !== void 0 ? { jobTitle: String(body.jobTitle ?? "") } : {},
        ...body.country !== void 0 ? { country: String(body.country ?? "") } : {},
        ...body.timezone !== void 0 ? { timezone: String(body.timezone ?? "") } : {}
      }
    });
    if (!result.ok) {
      res.status(result.statusCode).json({ ok: false, error: result.error });
      return;
    }
    const adminRec = resolveAdminRoleRecord(req.user.uid, req.user?.email);
    const role = adminRec && adminRec.status === "active" ? adminRec.role : "user";
    res.json({
      ok: true,
      profile: toUserProfileDetails(result.account, role),
      user: toAuthSessionUserFromAccount(result.account, role)
    });
  }));
  router.post(
    "/user/change-password",
    strictLimiter,
    requireAuth,
    safeRoute((req, res) => {
      const body = req.body ?? {};
      const currentPassword = typeof body.currentPassword === "string" ? body.currentPassword : "";
      const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";
      const confirmPassword = typeof body.confirmPassword === "string" ? body.confirmPassword : "";
      const result = changeUserAccountPassword({
        uid: req.user.uid,
        email: req.user?.email || "",
        currentPassword,
        newPassword,
        confirmPassword,
        req
      });
      if (!result.ok) {
        res.status(result.statusCode).json({ ok: false, error: result.error });
        return;
      }
      if (req.cookieSession) {
        setAuthCookies(req, res, {
          cookieName: USER_SESSION_COOKIE,
          token: result.cookieToken,
          csrfToken: result.csrfToken,
          maxAgeSeconds: result.maxAgeSeconds
        });
      }
      appendLoginActivityLog({
        uid: result.account.uid,
        email: result.account.email,
        portal: "user",
        role: "user",
        method: "password_reset",
        outcome: "success",
        reason: "Password updated from profile settings; prior sessions revoked.",
        ip: getClientIp(req),
        userAgent: getClientUserAgent(req)
      });
      const adminRec = resolveAdminRoleRecord(req.user.uid, req.user?.email);
      const role = adminRec && adminRec.status === "active" ? adminRec.role : "user";
      res.json({
        ok: true,
        message: "Password updated successfully. Other active sessions have been signed out.",
        profile: toUserProfileDetails(result.account, role),
        user: toAuthSessionUserFromAccount(result.account, role)
      });
    })
  );
  router.get("/user/workspace", requireAuth, safeRoute((req, res) => {
    const ws = getCookieUserWorkspace(req.user.uid);
    const entitlement = resolveEntitlementSnapshot(req.user.uid, req.user?.email || "");
    const nowMs = Date.now();
    const scanCutoffMs = nowMs - Math.max(1, entitlement.features.scanHistoryDays) * 24 * 60 * 60 * 1e3;
    const reportRetention = entitlement.features.reportRetentionDays;
    const reportCutoffMs = reportRetention > 0 ? nowMs - reportRetention * 24 * 60 * 60 * 1e3 : Number.POSITIVE_INFINITY;
    const retainedScans = ws.scans.filter((s) => {
      const ms = typeof s.createdAt === "string" ? Date.parse(s.createdAt) : Number(s.createdAt) || 0;
      return !ms || ms >= scanCutoffMs;
    });
    const retainedReports = entitlement.features.reportsCenterEnabled && reportRetention > 0 ? ws.reports.filter((r) => {
      const ms = typeof r.createdAt === "string" ? Date.parse(r.createdAt) : Number(r.createdAt) || 0;
      return !ms || ms >= reportCutoffMs;
    }) : [];
    res.json({
      ok: true,
      scans: retainedScans,
      reports: retainedReports,
      retention: {
        scanHistoryDays: entitlement.features.scanHistoryDays,
        reportRetentionDays: reportRetention,
        hiddenScansCount: Math.max(0, ws.scans.length - retainedScans.length)
      }
    });
  }));
  router.post("/user/scans", requireAuth, safeRoute((req, res) => {
    const scan = req.body?.scan;
    if (!scan || typeof scan.id !== "string" || !scan.tool || !scan.target) {
      res.status(400).json({ ok: false, error: "Valid scan payload is required." });
      return;
    }
    saveCookieUserScan(req.user.uid, {
      ...scan,
      userId: req.user.uid,
      createdAt: scan.createdAt || (/* @__PURE__ */ new Date()).toISOString()
    });
    res.json({ ok: true });
  }));
  router.delete("/user/scans/:scanId", requireAuth, safeRoute((req, res) => {
    deleteCookieUserScan(req.user.uid, String(req.params.scanId || ""));
    res.json({ ok: true });
  }));
  router.post("/user/reports", requireAuth, safeRoute((req, res) => {
    const entitlement = resolveEntitlementSnapshot(req.user.uid, req.user?.email || "");
    if (!entitlement.features.reportsCenterEnabled) {
      res.status(403).json({
        ok: false,
        code: "REPORTS_LOCKED",
        error: `Report archiving is not permitted on the "${entitlement.plan.name}" plan.`
      });
      return;
    }
    const report = req.body?.report;
    if (!report || typeof report.id !== "string" || !report.tool || !report.target) {
      res.status(400).json({ ok: false, error: "Valid report payload is required." });
      return;
    }
    saveCookieUserReport(req.user.uid, {
      ...report,
      userId: req.user.uid,
      createdAt: report.createdAt || (/* @__PURE__ */ new Date()).toISOString()
    });
    res.json({ ok: true });
  }));
  router.delete("/user/reports/:reportId", requireAuth, safeRoute((req, res) => {
    deleteCookieUserReport(req.user.uid, String(req.params.reportId || ""));
    res.json({ ok: true });
  }));
  return router;
}
var authIpHits;
var init_authRoutes = __esm({
  "src/server/auth/authRoutes.ts"() {
    init_firebaseAdmin();
    init_logger();
    init_auth();
    init_adminAuth();
    init_runtimeStore();
    init_authService();
    init_subscriptionService();
    authIpHits = /* @__PURE__ */ new Map();
  }
});

// src/server/cms/cmsRoutes.ts
import crypto10 from "node:crypto";
import express3 from "express";
function isValidHttpUrl(val) {
  if (!val) return false;
  try {
    const parsed = new URL(val);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}
function generatePartnerReferralCode(businessName) {
  const prefix = businessName.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4).padEnd(2, "X");
  return `MP-${prefix}-${crypto10.randomBytes(2).toString("hex").toUpperCase()}`;
}
function requireCmsSection(section) {
  return (req, res, next) => {
    const role = req.adminSession?.role;
    const uid = req.user?.uid;
    const email = req.user?.email;
    if (!role || !uid) {
      res.status(401).json({ ok: false, error: "Administrator session is required." });
      return;
    }
    if (!hasCmsPermission(role, uid, email, section)) {
      res.status(403).json({
        ok: false,
        error: `Your administrator role does not have permission to manage the "${section}" CMS section.`
      });
      return;
    }
    next();
  };
}
function createCmsRouter() {
  const router = express3.Router();
  const uploadJsonParser = express3.json({
    limit: "8mb",
    verify: (req, _res, buf) => {
      req.rawBody = buf.toString("utf8");
    }
  });
  const parseUploadBody = (req, res, next) => {
    const ctxReq = req;
    if (ctxReq._body || req.readableEnded) {
      next();
      return;
    }
    uploadJsonParser(req, res, next);
  };
  router.get("/cms/blog", (req, res) => {
    const state = getRuntimeState();
    const nowMs = Date.now();
    const categoryQuery = typeof req.query.category === "string" ? req.query.category.trim().toLowerCase() : "";
    const searchQuery = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";
    const page = Math.max(1, Math.round(Number(req.query.page ?? 1) || 1));
    const limit = Math.max(1, Math.min(50, Math.round(Number(req.query.limit ?? 12) || 12)));
    const published = state.cms.blogPosts.filter((p) => isBlogPostPubliclyVisible(p, nowMs)).sort((a, b) => {
      const aTime = Date.parse(a.publishedAt || a.scheduledAt || a.createdAt) || 0;
      const bTime = Date.parse(b.publishedAt || b.scheduledAt || b.createdAt) || 0;
      return bTime - aTime;
    });
    const featured = published.find((p) => p.featured) ?? published[0] ?? null;
    const filtered = published.filter((post) => {
      if (categoryQuery) {
        const catSlug = slugifyText(post.category);
        if (post.category.toLowerCase() !== categoryQuery && catSlug !== categoryQuery) {
          return false;
        }
      }
      if (searchQuery) {
        const haystack = [post.title, post.excerpt, post.category, ...post.tags].join(" ").toLowerCase();
        if (!haystack.includes(searchQuery)) return false;
      }
      return true;
    });
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const items = filtered.slice((safePage - 1) * limit, safePage * limit);
    res.json({
      ok: true,
      items,
      featured,
      total,
      page: safePage,
      totalPages,
      categories: BLOG_CATEGORIES
    });
  });
  router.get("/cms/blog/:slug", (req, res) => {
    const slug = String(req.params.slug || "").trim().toLowerCase();
    const state = getRuntimeState();
    const nowMs = Date.now();
    const published = state.cms.blogPosts.filter((p) => isBlogPostPubliclyVisible(p, nowMs));
    const post = published.find((p) => p.slug.toLowerCase() === slug);
    if (!post) {
      res.status(404).json({ ok: false, error: "Article not found." });
      return;
    }
    const related = published.filter((p) => p.id !== post.id && (p.category === post.category || p.tags.some((t) => post.tags.includes(t)))).slice(0, 3);
    res.json({ ok: true, post, related });
  });
  router.get("/cms/careers", (_req, res) => {
    const state = getRuntimeState();
    const jobs2 = state.cms.jobListings.filter((j) => j.status === "published");
    res.json({ ok: true, jobs: jobs2 });
  });
  router.post("/cms/careers/apply", parseUploadBody, (req, res) => {
    const rate = checkPublicCmsRateLimit(req, "careers_apply", 8, 15 * 60 * 1e3);
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfterSeconds));
      res.status(429).json({
        ok: false,
        error: `Too many submissions. Please wait ${rate.retryAfterSeconds} seconds and try again.`
      });
      return;
    }
    if (isHoneypotTriggered(req.body)) {
      res.status(400).json({ ok: false, error: "Submission validation failed." });
      return;
    }
    const body = req.body ?? {};
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 120) : "";
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase().slice(0, 320) : "";
    const roleTitle = typeof body.roleTitle === "string" ? body.roleTitle.trim().slice(0, 140) : "";
    const jobId = typeof body.jobId === "string" ? body.jobId.trim().slice(0, 100) : void 0;
    const portfolioUrl = typeof body.portfolioUrl === "string" ? body.portfolioUrl.trim().slice(0, 500) : "";
    const introduction = typeof body.introduction === "string" ? body.introduction.trim().slice(0, 4e3) : "";
    const resumeFile = body.resumeFile;
    if (!name || !VALID_EMAIL_RE2.test(email) || !roleTitle || !introduction) {
      res.status(400).json({
        ok: false,
        error: "Name, valid email address, position or area of interest, and introduction are required."
      });
      return;
    }
    if (portfolioUrl && !isValidHttpUrl(portfolioUrl)) {
      res.status(400).json({ ok: false, error: "LinkedIn / portfolio URL must start with http:// or https://." });
      return;
    }
    if (!resumeFile || typeof resumeFile.fileName !== "string" || typeof resumeFile.contentBase64 !== "string") {
      res.status(400).json({ ok: false, error: "Please upload a valid resume (.pdf, .doc, or .docx)." });
      return;
    }
    const saved = saveUploadedFile(
      {
        fileName: resumeFile.fileName,
        mimeType: resumeFile.mimeType || "",
        contentBase64: resumeFile.contentBase64
      },
      "resume"
    );
    if (!saved.ok) {
      res.status(400).json({ ok: false, error: saved.error });
      return;
    }
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const record = {
      id: `jobapp_${Date.now()}_${crypto10.randomBytes(4).toString("hex")}`,
      name,
      email,
      roleTitle,
      ...jobId ? { jobId } : {},
      ...portfolioUrl ? { portfolioUrl } : {},
      introduction,
      resumeFileId: saved.meta.id,
      resumeFileName: saved.meta.originalName,
      resumeMimeType: saved.meta.mimeType,
      resumeSizeBytes: saved.meta.sizeBytes,
      status: "New",
      createdAt: nowIso,
      updatedAt: nowIso
    };
    const state = getRuntimeState();
    state.cms.jobApplications.unshift(record);
    if (state.cms.jobApplications.length > 500) {
      state.cms.jobApplications = state.cms.jobApplications.slice(0, 500);
    }
    persistRuntimeState();
    res.status(201).json({
      ok: true,
      id: record.id,
      message: "Application received. Our team reviews candidate submissions as openings arise."
    });
  });
  router.post("/cms/partners/apply", (req, res) => {
    const rate = checkPublicCmsRateLimit(req, "partners_apply", 8, 15 * 60 * 1e3);
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfterSeconds));
      res.status(429).json({
        ok: false,
        error: `Too many requests. Please wait ${rate.retryAfterSeconds} seconds before trying again.`
      });
      return;
    }
    if (isHoneypotTriggered(req.body)) {
      res.status(400).json({ ok: false, error: "Submission validation failed." });
      return;
    }
    const body = req.body ?? {};
    const fullName = typeof body.fullName === "string" ? body.fullName.trim().slice(0, 120) : "";
    const businessName = typeof body.businessName === "string" ? body.businessName.trim().slice(0, 160) : "";
    const workEmail = typeof body.workEmail === "string" ? body.workEmail.trim().toLowerCase().slice(0, 320) : "";
    const websiteUrl = typeof body.websiteUrl === "string" ? body.websiteUrl.trim().slice(0, 320) : "";
    const country = typeof body.country === "string" ? body.country.trim().slice(0, 100) : "";
    const partnershipType = body.partnershipType;
    const estimatedCustomers = typeof body.estimatedCustomers === "string" ? body.estimatedCustomers.trim().slice(0, 100) : "";
    const shortDescription = typeof body.shortDescription === "string" ? body.shortDescription.trim().slice(0, 3e3) : "";
    const additionalInfo = typeof body.additionalInfo === "string" ? body.additionalInfo.trim().slice(0, 2e3) : "";
    if (!fullName || !businessName || !VALID_EMAIL_RE2.test(workEmail) || !isValidHttpUrl(websiteUrl) || !country || !VALID_PARTNER_CATEGORIES.has(partnershipType) || !estimatedCustomers || !shortDescription) {
      res.status(400).json({
        ok: false,
        error: "All required partner application fields and a valid http(s) website URL are required."
      });
      return;
    }
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const record = {
      id: `ptnapp_${Date.now()}_${crypto10.randomBytes(4).toString("hex")}`,
      fullName,
      businessName,
      workEmail,
      websiteUrl,
      country,
      partnershipType,
      estimatedCustomers,
      shortDescription,
      ...additionalInfo ? { additionalInfo } : {},
      status: "New",
      createdAt: nowIso,
      updatedAt: nowIso
    };
    const state = getRuntimeState();
    state.cms.partnerApplications.unshift(record);
    if (state.cms.partnerApplications.length > 500) {
      state.cms.partnerApplications = state.cms.partnerApplications.slice(0, 500);
    }
    persistRuntimeState();
    res.status(201).json({
      ok: true,
      id: record.id,
      message: "Partner application submitted for team review."
    });
  });
  router.post("/cms/security/report", parseUploadBody, (req, res) => {
    const rate = checkPublicCmsRateLimit(req, "security_report", 8, 15 * 60 * 1e3);
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfterSeconds));
      res.status(429).json({
        ok: false,
        error: `Rate limit reached. Please wait ${rate.retryAfterSeconds} seconds before submitting another report.`
      });
      return;
    }
    if (isHoneypotTriggered(req.body)) {
      res.status(400).json({ ok: false, error: "Submission validation failed." });
      return;
    }
    const body = req.body ?? {};
    const reporterName = typeof body.reporterName === "string" ? body.reporterName.trim().slice(0, 120) : void 0;
    const reporterEmail = typeof body.reporterEmail === "string" ? body.reporterEmail.trim().toLowerCase().slice(0, 320) : "";
    const category = body.category;
    const affectedUrlOrComponent = typeof body.affectedUrlOrComponent === "string" ? body.affectedUrlOrComponent.trim().slice(0, 300) : "";
    const description = typeof body.description === "string" ? body.description.trim().slice(0, 5e3) : "";
    const stepsToReproduce = typeof body.stepsToReproduce === "string" ? body.stepsToReproduce.trim().slice(0, 5e3) : "";
    if (!VALID_EMAIL_RE2.test(reporterEmail) || !VALID_SECURITY_CATEGORIES.has(category) || !affectedUrlOrComponent || !description || !stepsToReproduce) {
      res.status(400).json({
        ok: false,
        error: "Valid email, category, affected component/URL, description, and reproduction steps are required."
      });
      return;
    }
    let attachmentMeta;
    const attachmentFile = body.attachmentFile;
    if (attachmentFile && attachmentFile.fileName && attachmentFile.contentBase64) {
      const saved = saveUploadedFile(
        {
          fileName: attachmentFile.fileName,
          mimeType: attachmentFile.mimeType || "",
          contentBase64: attachmentFile.contentBase64
        },
        "security_attachment"
      );
      if (!saved.ok) {
        res.status(400).json({ ok: false, error: saved.error });
        return;
      }
      attachmentMeta = saved.meta;
    }
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const report = {
      id: `sec_${Date.now()}_${crypto10.randomBytes(4).toString("hex")}`,
      ...reporterName ? { reporterName } : {},
      reporterEmail,
      category,
      affectedUrlOrComponent,
      description,
      stepsToReproduce,
      ...attachmentMeta ? {
        attachmentFileId: attachmentMeta.id,
        attachmentFileName: attachmentMeta.originalName,
        attachmentMimeType: attachmentMeta.mimeType,
        attachmentSizeBytes: attachmentMeta.sizeBytes
      } : {},
      status: "New",
      severity: "Unassigned",
      createdAt: nowIso,
      updatedAt: nowIso
    };
    const state = getRuntimeState();
    state.cms.securityReports.unshift(report);
    if (state.cms.securityReports.length > 500) {
      state.cms.securityReports = state.cms.securityReports.slice(0, 500);
    }
    persistRuntimeState();
    res.status(201).json({
      ok: true,
      id: report.id,
      message: "Responsible disclosure report recorded for security review."
    });
  });
  router.get("/cms/guides", (_req, res) => {
    const items = getRuntimeState().cms.guides.filter((g) => g.published).sort((a, b) => a.sortOrder - b.sortOrder);
    res.json({ ok: true, items });
  });
  router.get("/cms/guides/:slug", (req, res) => {
    const slug = String(req.params.slug || "").trim().toLowerCase();
    const state = getRuntimeState();
    const published = state.cms.guides.filter((g) => g.published);
    const guide = published.find((g) => g.slug.toLowerCase() === slug);
    if (!guide) {
      res.status(404).json({ ok: false, error: "Guide not found." });
      return;
    }
    const nowMs = Date.now();
    const relatedPosts = state.cms.blogPosts.filter((p) => isBlogPostPubliclyVisible(p, nowMs) && guide.relatedBlogSlugs.includes(p.slug)).slice(0, 3);
    res.json({ ok: true, guide, relatedPosts });
  });
  router.get("/cms/faqs", (_req, res) => {
    const items = getRuntimeState().cms.faqs.filter((f) => f.published).sort((a, b) => a.sortOrder - b.sortOrder);
    res.json({ ok: true, items, topics: FAQ_TOPICS });
  });
  router.get("/cms/changelog", (_req, res) => {
    const items = getRuntimeState().cms.changelogEntries.filter((c) => c.published).sort((a, b) => Date.parse(b.releaseDate) - Date.parse(a.releaseDate));
    res.json({ ok: true, items });
  });
  router.get("/cms/legal/:slug", (req, res) => {
    const slug = String(req.params.slug || "").trim().toLowerCase();
    if (!VALID_LEGAL_SLUGS.has(slug)) {
      res.status(404).json({ ok: false, error: "Legal document not found." });
      return;
    }
    const doc = getRuntimeState().cms.legalDocuments[slug];
    if (!doc) {
      res.status(404).json({ ok: false, error: "Legal document not found." });
      return;
    }
    res.json({ ok: true, document: doc });
  });
  router.get("/cms/status", (_req, res) => {
    res.json({ ok: true, status: computePublicPlatformHealthStatus() });
  });
  router.post("/cms/newsletter/subscribe", (req, res) => {
    const rate = checkPublicCmsRateLimit(req, "newsletter_sub", 10, 15 * 60 * 1e3);
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfterSeconds));
      res.status(429).json({ ok: false, error: "Too many requests. Please try again later." });
      return;
    }
    if (isHoneypotTriggered(req.body)) {
      res.status(400).json({ ok: false, error: "Validation failed." });
      return;
    }
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase().slice(0, 320) : "";
    const source = typeof req.body?.source === "string" ? req.body.source.trim().slice(0, 60) : "blog";
    if (!VALID_EMAIL_RE2.test(email)) {
      res.status(400).json({ ok: false, error: "Please enter a valid email address." });
      return;
    }
    const state = getRuntimeState();
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const existing = state.cms.newsletterSubscribers.find((n) => n.email === email);
    if (existing) {
      existing.status = "subscribed";
      existing.source = source || existing.source;
      existing.updatedAt = nowIso;
      persistRuntimeState();
      res.json({ ok: true, subscribed: true, message: "Subscription confirmed." });
      return;
    }
    const record = {
      id: `nws_${Date.now()}_${crypto10.randomBytes(3).toString("hex")}`,
      email,
      status: "subscribed",
      source: source || "blog",
      createdAt: nowIso,
      updatedAt: nowIso
    };
    state.cms.newsletterSubscribers.unshift(record);
    persistRuntimeState();
    res.status(201).json({ ok: true, subscribed: true, message: "Subscribed to MeshPilot product updates." });
  });
  router.get("/cms/media/:fileId", (req, res) => {
    const fileId = String(req.params.fileId || "").trim();
    const loaded = readUploadedFileBuffer(fileId);
    if (!loaded || loaded.meta.category !== "cms_media") {
      res.status(404).json({ ok: false, error: "Media asset not found." });
      return;
    }
    res.setHeader("Content-Type", loaded.meta.mimeType);
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(loaded.buffer);
  });
  router.get(
    "/admin/cms/overview",
    requireAuth,
    requireAdminRole(["super_admin", "admin", "support_admin"]),
    (req, res) => {
      const role = req.adminSession.role;
      const allowedSections = getAdminAllowedCmsSections(role, req.user.uid, req.user.email);
      const allowed = new Set(allowedSections);
      const state = getRuntimeState();
      res.json({
        ok: true,
        allowedSections,
        blogPosts: allowed.has("blog") ? state.cms.blogPosts : [],
        guides: allowed.has("guides") ? state.cms.guides : [],
        faqs: allowed.has("help") ? state.cms.faqs : [],
        changelogEntries: allowed.has("changelog") ? state.cms.changelogEntries : [],
        legalDocuments: allowed.has("legal") ? state.cms.legalDocuments : {},
        jobListings: allowed.has("careers") ? state.cms.jobListings : [],
        jobApplications: allowed.has("careers") ? state.cms.jobApplications : [],
        partnerApplications: allowed.has("partners") ? state.cms.partnerApplications : [],
        partners: allowed.has("partners") ? state.cms.partners : [],
        securityReports: allowed.has("security") ? state.cms.securityReports : [],
        contactSubmissions: allowed.has("contact") ? state.contactSubmissions : [],
        newsletterSubscribers: allowed.has("newsletter") ? state.cms.newsletterSubscribers : []
      });
    }
  );
  router.post(
    "/admin/cms/blog",
    requireAuth,
    requireAdminRole(["super_admin", "admin", "support_admin"]),
    requireCmsSection("blog"),
    (req, res) => {
      const body = req.body ?? {};
      const title = typeof body.title === "string" ? body.title.trim().slice(0, 180) : "";
      const rawSlug = typeof body.slug === "string" && body.slug.trim() ? body.slug : title;
      const slug = slugifyText(rawSlug);
      const excerpt = typeof body.excerpt === "string" ? body.excerpt.trim().slice(0, 500) : "";
      const content = typeof body.content === "string" ? body.content.trim().slice(0, 5e4) : "";
      const category = VALID_BLOG_CATEGORIES.has(body.category) ? body.category : "Website Security";
      const status = body.status === "draft" || body.status === "scheduled" || body.status === "published" ? body.status : "draft";
      const authorName = typeof body.authorName === "string" && body.authorName.trim() ? body.authorName.trim().slice(0, 100) : "MeshPilot Editorial Team";
      const tags = Array.isArray(body.tags) ? body.tags.filter((t) => typeof t === "string" && Boolean(t.trim())).slice(0, 10) : [];
      const readMinutes = Math.max(1, Math.min(60, Math.round(Number(body.readMinutes ?? 5) || 5)));
      if (!title || !slug || !excerpt || !content) {
        res.status(400).json({ ok: false, error: "Title, slug, excerpt, and article content are required." });
        return;
      }
      const state = getRuntimeState();
      const id = typeof body.id === "string" && body.id.trim() ? body.id.trim() : `blog_${Date.now()}_${crypto10.randomBytes(3).toString("hex")}`;
      const existingIdx = state.cms.blogPosts.findIndex((p) => p.id === id);
      const existing = existingIdx >= 0 ? state.cms.blogPosts[existingIdx] : void 0;
      const duplicateSlug = state.cms.blogPosts.find(
        (p) => p.slug.toLowerCase() === slug.toLowerCase() && p.id !== id
      );
      if (duplicateSlug) {
        res.status(409).json({ ok: false, error: "Another blog post already uses that URL slug." });
        return;
      }
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      const record = {
        id,
        title,
        slug,
        excerpt,
        content,
        category,
        tags,
        ...typeof body.coverImageUrl === "string" && body.coverImageUrl.trim() ? { coverImageUrl: body.coverImageUrl.trim().slice(0, 400) } : {},
        authorName,
        status,
        featured: Boolean(body.featured),
        readMinutes,
        publishedAt: status === "published" ? typeof body.publishedAt === "string" && body.publishedAt.trim() ? body.publishedAt : existing?.publishedAt || nowIso : body.publishedAt || existing?.publishedAt,
        ...status === "scheduled" && typeof body.scheduledAt === "string" && body.scheduledAt ? { scheduledAt: body.scheduledAt } : {},
        ...typeof body.seoTitle === "string" && body.seoTitle.trim() ? { seoTitle: body.seoTitle.trim().slice(0, 160) } : {},
        ...typeof body.seoDescription === "string" && body.seoDescription.trim() ? { seoDescription: body.seoDescription.trim().slice(0, 320) } : {},
        createdAt: existing?.createdAt ?? nowIso,
        updatedAt: nowIso
      };
      if (record.featured) {
        state.cms.blogPosts = state.cms.blogPosts.map(
          (p) => p.id === record.id ? p : { ...p, featured: false }
        );
      }
      if (existingIdx >= 0) {
        state.cms.blogPosts[existingIdx] = record;
      } else {
        state.cms.blogPosts.unshift(record);
      }
      appendServerAuditLog({
        actorUid: req.user.uid,
        actorEmail: req.user.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession.role,
        action: existing ? "cms.blog.updated" : "cms.blog.created",
        targetType: "blogPost",
        targetId: record.id,
        summary: `${existing ? "Updated" : "Created"} blog post "${record.title}" (${record.status}).`
      });
      persistRuntimeState();
      res.json({ ok: true, post: record });
    }
  );
  router.delete(
    "/admin/cms/blog/:id",
    requireAuth,
    requireAdminRole(["super_admin", "admin", "support_admin"]),
    requireCmsSection("blog"),
    (req, res) => {
      const id = String(req.params.id || "").trim();
      const state = getRuntimeState();
      const existing = state.cms.blogPosts.find((p) => p.id === id);
      if (!existing) {
        res.status(404).json({ ok: false, error: "Blog post not found." });
        return;
      }
      state.cms.blogPosts = state.cms.blogPosts.filter((p) => p.id !== id);
      appendServerAuditLog({
        actorUid: req.user.uid,
        actorEmail: req.user.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession.role,
        action: "cms.blog.deleted",
        targetType: "blogPost",
        targetId: id,
        summary: `Deleted blog post "${existing.title}".`
      });
      persistRuntimeState();
      res.json({ ok: true });
    }
  );
  router.post(
    "/admin/cms/careers/jobs",
    requireAuth,
    requireAdminRole(["super_admin", "admin", "support_admin"]),
    requireCmsSection("careers"),
    (req, res) => {
      const body = req.body ?? {};
      const title = typeof body.title === "string" ? body.title.trim().slice(0, 140) : "";
      const department = typeof body.department === "string" ? body.department.trim().slice(0, 100) : "";
      const locationType = body.locationType === "Hybrid" || body.locationType === "On-Site" ? body.locationType : "Remote";
      const employmentType = body.employmentType === "Part-Time" || body.employmentType === "Contract" ? body.employmentType : "Full-Time";
      const summary = typeof body.summary === "string" ? body.summary.trim().slice(0, 2e3) : "";
      const status = body.status === "published" || body.status === "closed" ? body.status : "draft";
      const responsibilities = Array.isArray(body.responsibilities) ? body.responsibilities.filter((r) => typeof r === "string" && Boolean(r.trim())).slice(0, 20) : [];
      const requirements = Array.isArray(body.requirements) ? body.requirements.filter((r) => typeof r === "string" && Boolean(r.trim())).slice(0, 20) : [];
      if (!title || !department || !summary) {
        res.status(400).json({ ok: false, error: "Role title, department, and summary are required." });
        return;
      }
      const state = getRuntimeState();
      const id = typeof body.id === "string" && body.id.trim() ? body.id.trim() : `job_${Date.now()}_${crypto10.randomBytes(3).toString("hex")}`;
      const existingIdx = state.cms.jobListings.findIndex((j) => j.id === id);
      const existing = existingIdx >= 0 ? state.cms.jobListings[existingIdx] : void 0;
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      const record = {
        id,
        title,
        department,
        locationType,
        employmentType,
        summary,
        responsibilities,
        requirements,
        status,
        publishedAt: status === "published" ? existing?.publishedAt || nowIso : existing?.publishedAt,
        createdAt: existing?.createdAt ?? nowIso,
        updatedAt: nowIso
      };
      if (existingIdx >= 0) {
        state.cms.jobListings[existingIdx] = record;
      } else {
        state.cms.jobListings.unshift(record);
      }
      appendServerAuditLog({
        actorUid: req.user.uid,
        actorEmail: req.user.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession.role,
        action: existing ? "cms.job.updated" : "cms.job.created",
        targetType: "jobListing",
        targetId: record.id,
        summary: `${existing ? "Updated" : "Created"} job listing "${record.title}" (${record.status}).`
      });
      persistRuntimeState();
      res.json({ ok: true, job: record });
    }
  );
  router.delete(
    "/admin/cms/careers/jobs/:id",
    requireAuth,
    requireAdminRole(["super_admin", "admin", "support_admin"]),
    requireCmsSection("careers"),
    (req, res) => {
      const id = String(req.params.id || "").trim();
      const state = getRuntimeState();
      const existing = state.cms.jobListings.find((j) => j.id === id);
      if (!existing) {
        res.status(404).json({ ok: false, error: "Job listing not found." });
        return;
      }
      state.cms.jobListings = state.cms.jobListings.filter((j) => j.id !== id);
      appendServerAuditLog({
        actorUid: req.user.uid,
        actorEmail: req.user.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession.role,
        action: "cms.job.deleted",
        targetType: "jobListing",
        targetId: id,
        summary: `Deleted job listing "${existing.title}".`
      });
      persistRuntimeState();
      res.json({ ok: true });
    }
  );
  router.patch(
    "/admin/cms/careers/applications/:id",
    requireAuth,
    requireAdminRole(["super_admin", "admin", "support_admin"]),
    requireCmsSection("careers"),
    (req, res) => {
      const id = String(req.params.id || "").trim();
      const state = getRuntimeState();
      const app = state.cms.jobApplications.find((a) => a.id === id);
      if (!app) {
        res.status(404).json({ ok: false, error: "Job application not found." });
        return;
      }
      const nextStatus = req.body?.status;
      if (nextStatus === "New" || nextStatus === "In Review" || nextStatus === "Shortlisted" || nextStatus === "Rejected" || nextStatus === "Archived") {
        app.status = nextStatus;
      }
      if (typeof req.body?.adminNotes === "string") {
        app.adminNotes = req.body.adminNotes.slice(0, 2e3);
      }
      app.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      appendServerAuditLog({
        actorUid: req.user.uid,
        actorEmail: req.user.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession.role,
        action: "cms.job_application.updated",
        targetType: "jobApplication",
        targetId: app.id,
        summary: `Updated job application for ${app.name} (${app.status}).`
      });
      persistRuntimeState();
      res.json({ ok: true, application: app });
    }
  );
  router.patch(
    "/admin/cms/partners/applications/:id",
    requireAuth,
    requireAdminRole(["super_admin", "admin", "support_admin"]),
    requireCmsSection("partners"),
    (req, res) => {
      const id = String(req.params.id || "").trim();
      const state = getRuntimeState();
      const application = state.cms.partnerApplications.find((a) => a.id === id);
      if (!application) {
        res.status(404).json({ ok: false, error: "Partner application not found." });
        return;
      }
      const nextStatus = req.body?.status;
      if (nextStatus === "New" || nextStatus === "In Review" || nextStatus === "Approved" || nextStatus === "Rejected") {
        application.status = nextStatus;
      }
      if (typeof req.body?.adminNotes === "string") {
        application.adminNotes = req.body.adminNotes.slice(0, 2e3);
      }
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      application.updatedAt = nowIso;
      let partnerAccount;
      if (application.status === "Approved") {
        const existingPartner = state.cms.partners.find(
          (p) => p.applicationId === application.id || p.workEmail.toLowerCase() === application.workEmail.toLowerCase()
        );
        if (existingPartner) {
          existingPartner.status = "Active";
          existingPartner.updatedAt = nowIso;
          partnerAccount = existingPartner;
        } else {
          partnerAccount = {
            id: `ptn_${Date.now()}_${crypto10.randomBytes(3).toString("hex")}`,
            applicationId: application.id,
            fullName: application.fullName,
            businessName: application.businessName,
            workEmail: application.workEmail,
            websiteUrl: application.websiteUrl,
            country: application.country,
            partnershipType: application.partnershipType,
            referralCode: generatePartnerReferralCode(application.businessName),
            status: "Active",
            commissionNote: typeof req.body?.commissionNote === "string" ? req.body.commissionNote.trim().slice(0, 300) : "Configured individually per signed partnership terms.",
            approvedAt: nowIso,
            updatedAt: nowIso
          };
          state.cms.partners.unshift(partnerAccount);
        }
      }
      appendServerAuditLog({
        actorUid: req.user.uid,
        actorEmail: req.user.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession.role,
        action: "cms.partner_application.updated",
        targetType: "partnerApplication",
        targetId: application.id,
        summary: `Updated partner application for ${application.businessName} (${application.status}).`
      });
      persistRuntimeState();
      res.json({ ok: true, application, partner: partnerAccount });
    }
  );
  router.post(
    "/admin/cms/partners",
    requireAuth,
    requireAdminRole(["super_admin", "admin", "support_admin"]),
    requireCmsSection("partners"),
    (req, res) => {
      const body = req.body ?? {};
      const fullName = typeof body.fullName === "string" ? body.fullName.trim().slice(0, 120) : "";
      const businessName = typeof body.businessName === "string" ? body.businessName.trim().slice(0, 160) : "";
      const workEmail = typeof body.workEmail === "string" ? body.workEmail.trim().toLowerCase().slice(0, 320) : "";
      const websiteUrl = typeof body.websiteUrl === "string" ? body.websiteUrl.trim().slice(0, 320) : "";
      const country = typeof body.country === "string" ? body.country.trim().slice(0, 100) : "";
      const partnershipType = VALID_PARTNER_CATEGORIES.has(body.partnershipType) ? body.partnershipType : "Agency Partner";
      const status = body.status === "Paused" || body.status === "Revoked" ? body.status : "Active";
      if (!fullName || !businessName || !VALID_EMAIL_RE2.test(workEmail)) {
        res.status(400).json({ ok: false, error: "Partner name, business name, and valid email are required." });
        return;
      }
      const state = getRuntimeState();
      const id = typeof body.id === "string" && body.id.trim() ? body.id.trim() : `ptn_${Date.now()}_${crypto10.randomBytes(3).toString("hex")}`;
      const existingIdx = state.cms.partners.findIndex((p) => p.id === id);
      const existing = existingIdx >= 0 ? state.cms.partners[existingIdx] : void 0;
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      const record = {
        id,
        ...existing?.applicationId ? { applicationId: existing.applicationId } : {},
        fullName,
        businessName,
        workEmail,
        websiteUrl: websiteUrl || existing?.websiteUrl || "https://example.com",
        country: country || existing?.country || "Unspecified",
        partnershipType,
        referralCode: typeof body.referralCode === "string" && body.referralCode.trim() ? body.referralCode.trim().toUpperCase().slice(0, 32) : existing?.referralCode || generatePartnerReferralCode(businessName),
        status,
        ...typeof body.commissionNote === "string" ? { commissionNote: body.commissionNote.trim().slice(0, 300) } : {},
        ...typeof body.adminNotes === "string" ? { adminNotes: body.adminNotes.slice(0, 2e3) } : {},
        approvedAt: existing?.approvedAt ?? nowIso,
        updatedAt: nowIso
      };
      if (existingIdx >= 0) {
        state.cms.partners[existingIdx] = record;
      } else {
        state.cms.partners.unshift(record);
      }
      appendServerAuditLog({
        actorUid: req.user.uid,
        actorEmail: req.user.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession.role,
        action: existing ? "cms.partner.updated" : "cms.partner.created",
        targetType: "partnerAccount",
        targetId: record.id,
        summary: `${existing ? "Updated" : "Created"} partner record ${record.businessName} (${record.status}).`
      });
      persistRuntimeState();
      res.json({ ok: true, partner: record });
    }
  );
  router.patch(
    "/admin/cms/security/reports/:id",
    requireAuth,
    requireAdminRole(["super_admin", "admin", "support_admin"]),
    requireCmsSection("security"),
    (req, res) => {
      const id = String(req.params.id || "").trim();
      const state = getRuntimeState();
      const report = state.cms.securityReports.find((r) => r.id === id);
      if (!report) {
        res.status(404).json({ ok: false, error: "Security report not found." });
        return;
      }
      const nextStatus = req.body?.status;
      if (nextStatus === "New" || nextStatus === "Triaging" || nextStatus === "Validated" || nextStatus === "Resolved" || nextStatus === "Informational") {
        report.status = nextStatus;
      }
      const nextSeverity = req.body?.severity;
      if (nextSeverity === "Low" || nextSeverity === "Medium" || nextSeverity === "High" || nextSeverity === "Critical" || nextSeverity === "Unassigned") {
        report.severity = nextSeverity;
      }
      if (typeof req.body?.adminNotes === "string") {
        report.adminNotes = req.body.adminNotes.slice(0, 4e3);
      }
      report.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      appendServerAuditLog({
        actorUid: req.user.uid,
        actorEmail: req.user.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession.role,
        action: "cms.security_report.updated",
        targetType: "securityReport",
        targetId: report.id,
        summary: `Updated security disclosure ${report.id} (${report.status}, ${report.severity}).`
      });
      persistRuntimeState();
      res.json({ ok: true, report });
    }
  );
  router.post(
    "/admin/cms/faqs",
    requireAuth,
    requireAdminRole(["super_admin", "admin", "support_admin"]),
    requireCmsSection("help"),
    (req, res) => {
      const body = req.body ?? {};
      const topic = VALID_FAQ_TOPICS.has(body.topic) ? body.topic : "Getting Started";
      const question = typeof body.question === "string" ? body.question.trim().slice(0, 300) : "";
      const answer = typeof body.answer === "string" ? body.answer.trim().slice(0, 4e3) : "";
      const sortOrder = Math.max(1, Math.min(999, Math.round(Number(body.sortOrder ?? 10) || 10)));
      const published = typeof body.published === "boolean" ? body.published : true;
      if (!question || !answer) {
        res.status(400).json({ ok: false, error: "Question and answer are required." });
        return;
      }
      const state = getRuntimeState();
      const id = typeof body.id === "string" && body.id.trim() ? body.id.trim() : `faq_${Date.now()}_${crypto10.randomBytes(3).toString("hex")}`;
      const existingIdx = state.cms.faqs.findIndex((f) => f.id === id);
      const existing = existingIdx >= 0 ? state.cms.faqs[existingIdx] : void 0;
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      const record = {
        id,
        topic,
        question,
        answer,
        sortOrder,
        published,
        createdAt: existing?.createdAt ?? nowIso,
        updatedAt: nowIso
      };
      if (existingIdx >= 0) {
        state.cms.faqs[existingIdx] = record;
      } else {
        state.cms.faqs.push(record);
      }
      appendServerAuditLog({
        actorUid: req.user.uid,
        actorEmail: req.user.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession.role,
        action: existing ? "cms.faq.updated" : "cms.faq.created",
        targetType: "faqItem",
        targetId: record.id,
        summary: `${existing ? "Updated" : "Created"} FAQ "${record.question.slice(0, 60)}".`
      });
      persistRuntimeState();
      res.json({ ok: true, faq: record });
    }
  );
  router.delete(
    "/admin/cms/faqs/:id",
    requireAuth,
    requireAdminRole(["super_admin", "admin", "support_admin"]),
    requireCmsSection("help"),
    (req, res) => {
      const id = String(req.params.id || "").trim();
      const state = getRuntimeState();
      const existing = state.cms.faqs.find((f) => f.id === id);
      if (!existing) {
        res.status(404).json({ ok: false, error: "FAQ not found." });
        return;
      }
      state.cms.faqs = state.cms.faqs.filter((f) => f.id !== id);
      appendServerAuditLog({
        actorUid: req.user.uid,
        actorEmail: req.user.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession.role,
        action: "cms.faq.deleted",
        targetType: "faqItem",
        targetId: id,
        summary: `Deleted FAQ "${existing.question.slice(0, 60)}".`
      });
      persistRuntimeState();
      res.json({ ok: true });
    }
  );
  router.post(
    "/admin/cms/guides",
    requireAuth,
    requireAdminRole(["super_admin", "admin", "support_admin"]),
    requireCmsSection("guides"),
    (req, res) => {
      const body = req.body ?? {};
      const title = typeof body.title === "string" ? body.title.trim().slice(0, 180) : "";
      const rawSlug = typeof body.slug === "string" && body.slug.trim() ? body.slug : title;
      const slug = slugifyText(rawSlug);
      const category = typeof body.category === "string" ? body.category.trim().slice(0, 80) : "Diagnostics";
      const summary = typeof body.summary === "string" ? body.summary.trim().slice(0, 500) : "";
      const diagramKey = VALID_GUIDE_DIAGRAMS.has(body.diagramKey) ? body.diagramKey : "dns-records";
      const relatedToolId = VALID_TOOL_IDS.has(body.relatedToolId) ? body.relatedToolId : void 0;
      const published = typeof body.published === "boolean" ? body.published : true;
      const sortOrder = Math.max(1, Math.min(999, Math.round(Number(body.sortOrder ?? 10) || 10)));
      const sections = Array.isArray(body.sections) ? body.sections.filter(
        (s) => s && typeof s.heading === "string" && s.heading.trim() && typeof s.body === "string" && s.body.trim()
      ).map((s) => ({
        heading: s.heading.trim().slice(0, 160),
        body: s.body.trim().slice(0, 6e3),
        ...Array.isArray(s.steps) ? {
          steps: s.steps.filter((st) => typeof st === "string" && Boolean(st.trim())).slice(0, 15)
        } : {}
      })) : [];
      const relatedBlogSlugs = Array.isArray(body.relatedBlogSlugs) ? body.relatedBlogSlugs.filter((s) => typeof s === "string" && Boolean(s.trim())).slice(0, 5) : [];
      if (!title || !slug || !summary || sections.length === 0) {
        res.status(400).json({ ok: false, error: "Title, slug, summary, and at least one guide section are required." });
        return;
      }
      const state = getRuntimeState();
      const id = typeof body.id === "string" && body.id.trim() ? body.id.trim() : `guide_${Date.now()}_${crypto10.randomBytes(3).toString("hex")}`;
      const existingIdx = state.cms.guides.findIndex((g) => g.id === id);
      const existing = existingIdx >= 0 ? state.cms.guides[existingIdx] : void 0;
      const duplicateSlug = state.cms.guides.find(
        (g) => g.slug.toLowerCase() === slug.toLowerCase() && g.id !== id
      );
      if (duplicateSlug) {
        res.status(409).json({ ok: false, error: "Another guide already uses that slug." });
        return;
      }
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      const record = {
        id,
        title,
        slug,
        category,
        summary,
        sections,
        diagramKey,
        ...relatedToolId ? { relatedToolId } : {},
        relatedBlogSlugs,
        published,
        sortOrder,
        createdAt: existing?.createdAt ?? nowIso,
        updatedAt: nowIso
      };
      if (existingIdx >= 0) {
        state.cms.guides[existingIdx] = record;
      } else {
        state.cms.guides.push(record);
      }
      appendServerAuditLog({
        actorUid: req.user.uid,
        actorEmail: req.user.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession.role,
        action: existing ? "cms.guide.updated" : "cms.guide.created",
        targetType: "guideArticle",
        targetId: record.id,
        summary: `${existing ? "Updated" : "Created"} guide "${record.title}".`
      });
      persistRuntimeState();
      res.json({ ok: true, guide: record });
    }
  );
  router.delete(
    "/admin/cms/guides/:id",
    requireAuth,
    requireAdminRole(["super_admin", "admin", "support_admin"]),
    requireCmsSection("guides"),
    (req, res) => {
      const id = String(req.params.id || "").trim();
      const state = getRuntimeState();
      const existing = state.cms.guides.find((g) => g.id === id);
      if (!existing) {
        res.status(404).json({ ok: false, error: "Guide not found." });
        return;
      }
      state.cms.guides = state.cms.guides.filter((g) => g.id !== id);
      appendServerAuditLog({
        actorUid: req.user.uid,
        actorEmail: req.user.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession.role,
        action: "cms.guide.deleted",
        targetType: "guideArticle",
        targetId: id,
        summary: `Deleted guide "${existing.title}".`
      });
      persistRuntimeState();
      res.json({ ok: true });
    }
  );
  router.post(
    "/admin/cms/changelog",
    requireAuth,
    requireAdminRole(["super_admin", "admin", "support_admin"]),
    requireCmsSection("changelog"),
    (req, res) => {
      const body = req.body ?? {};
      const version = typeof body.version === "string" ? body.version.trim().slice(0, 40) : "";
      const title = typeof body.title === "string" ? body.title.trim().slice(0, 180) : "";
      const category = VALID_CHANGELOG_CATEGORIES.has(body.category) ? body.category : "Feature";
      const releaseDate = typeof body.releaseDate === "string" && body.releaseDate.trim() ? body.releaseDate.trim().slice(0, 30) : (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
      const summary = typeof body.summary === "string" ? body.summary.trim().slice(0, 1500) : "";
      const items = Array.isArray(body.items) ? body.items.filter((i) => typeof i === "string" && Boolean(i.trim())).slice(0, 20) : [];
      const published = typeof body.published === "boolean" ? body.published : true;
      if (!version || !title || !summary) {
        res.status(400).json({ ok: false, error: "Version, title, and summary are required." });
        return;
      }
      const state = getRuntimeState();
      const id = typeof body.id === "string" && body.id.trim() ? body.id.trim() : `chg_${Date.now()}_${crypto10.randomBytes(3).toString("hex")}`;
      const existingIdx = state.cms.changelogEntries.findIndex((c) => c.id === id);
      const existing = existingIdx >= 0 ? state.cms.changelogEntries[existingIdx] : void 0;
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      const record = {
        id,
        version,
        title,
        category,
        releaseDate,
        summary,
        items,
        published,
        createdAt: existing?.createdAt ?? nowIso,
        updatedAt: nowIso
      };
      if (existingIdx >= 0) {
        state.cms.changelogEntries[existingIdx] = record;
      } else {
        state.cms.changelogEntries.unshift(record);
      }
      appendServerAuditLog({
        actorUid: req.user.uid,
        actorEmail: req.user.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession.role,
        action: existing ? "cms.changelog.updated" : "cms.changelog.created",
        targetType: "changelogEntry",
        targetId: record.id,
        summary: `${existing ? "Updated" : "Created"} changelog entry ${record.version} "${record.title}".`
      });
      persistRuntimeState();
      res.json({ ok: true, entry: record });
    }
  );
  router.delete(
    "/admin/cms/changelog/:id",
    requireAuth,
    requireAdminRole(["super_admin", "admin", "support_admin"]),
    requireCmsSection("changelog"),
    (req, res) => {
      const id = String(req.params.id || "").trim();
      const state = getRuntimeState();
      const existing = state.cms.changelogEntries.find((c) => c.id === id);
      if (!existing) {
        res.status(404).json({ ok: false, error: "Changelog entry not found." });
        return;
      }
      state.cms.changelogEntries = state.cms.changelogEntries.filter((c) => c.id !== id);
      appendServerAuditLog({
        actorUid: req.user.uid,
        actorEmail: req.user.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession.role,
        action: "cms.changelog.deleted",
        targetType: "changelogEntry",
        targetId: id,
        summary: `Deleted changelog entry ${existing.version}.`
      });
      persistRuntimeState();
      res.json({ ok: true });
    }
  );
  router.put(
    "/admin/cms/legal/:slug",
    requireAuth,
    requireAdminRole(["super_admin", "admin", "support_admin"]),
    requireCmsSection("legal"),
    (req, res) => {
      const slug = String(req.params.slug || "").trim().toLowerCase();
      if (!VALID_LEGAL_SLUGS.has(slug)) {
        res.status(404).json({ ok: false, error: "Invalid legal document slug." });
        return;
      }
      const body = req.body ?? {};
      const title = typeof body.title === "string" ? body.title.trim().slice(0, 120) : "";
      const subtitle = typeof body.subtitle === "string" ? body.subtitle.trim().slice(0, 400) : "";
      const draftNotice = typeof body.draftNotice === "string" ? body.draftNotice.trim().slice(0, 160) : "";
      const lastUpdated = typeof body.lastUpdated === "string" && body.lastUpdated.trim() ? body.lastUpdated.trim().slice(0, 40) : (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
      const sections = Array.isArray(body.sections) ? body.sections.filter(
        (s) => s && typeof s.heading === "string" && s.heading.trim() && typeof s.body === "string" && s.body.trim()
      ).map((s) => ({
        heading: s.heading.trim().slice(0, 160),
        body: s.body.trim().slice(0, 8e3)
      })) : [];
      if (!title || !subtitle || sections.length === 0) {
        res.status(400).json({ ok: false, error: "Title, subtitle, and at least one policy section are required." });
        return;
      }
      const state = getRuntimeState();
      const updated = {
        slug,
        title,
        subtitle,
        draftNotice: draftNotice || "Draft Policy \xB7 Pending Formal Legal Review",
        lastUpdated,
        sections,
        updatedByEmail: req.user.email || ROOT_SUPER_ADMIN_EMAIL
      };
      state.cms.legalDocuments[slug] = updated;
      appendServerAuditLog({
        actorUid: req.user.uid,
        actorEmail: req.user.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession.role,
        action: "cms.legal.updated",
        targetType: "legalDocument",
        targetId: slug,
        summary: `Updated legal document "${updated.title}".`
      });
      persistRuntimeState();
      res.json({ ok: true, document: updated });
    }
  );
  router.delete(
    "/admin/cms/newsletter/:id",
    requireAuth,
    requireAdminRole(["super_admin", "admin", "support_admin"]),
    requireCmsSection("newsletter"),
    (req, res) => {
      const id = String(req.params.id || "").trim();
      const state = getRuntimeState();
      const existing = state.cms.newsletterSubscribers.find((n) => n.id === id);
      if (!existing) {
        res.status(404).json({ ok: false, error: "Subscriber not found." });
        return;
      }
      state.cms.newsletterSubscribers = state.cms.newsletterSubscribers.filter((n) => n.id !== id);
      appendServerAuditLog({
        actorUid: req.user.uid,
        actorEmail: req.user.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession.role,
        action: "cms.newsletter.removed",
        targetType: "newsletterSubscriber",
        targetId: id,
        summary: `Removed newsletter subscriber ${existing.email}.`
      });
      persistRuntimeState();
      res.json({ ok: true });
    }
  );
  router.post(
    "/admin/cms/media",
    parseUploadBody,
    requireAuth,
    requireAdminRole(["super_admin", "admin", "support_admin"]),
    requireCmsSection("blog"),
    (req, res) => {
      const body = req.body ?? {};
      if (!body.fileName || !body.contentBase64) {
        res.status(400).json({ ok: false, error: "Image fileName and contentBase64 are required." });
        return;
      }
      const saved = saveUploadedFile(
        {
          fileName: body.fileName,
          mimeType: body.mimeType || "",
          contentBase64: body.contentBase64
        },
        "cms_media"
      );
      if (!saved.ok) {
        res.status(400).json({ ok: false, error: saved.error });
        return;
      }
      appendServerAuditLog({
        actorUid: req.user.uid,
        actorEmail: req.user.email || ROOT_SUPER_ADMIN_EMAIL,
        actorRole: req.adminSession.role,
        action: "cms.media.uploaded",
        targetType: "uploadedFile",
        targetId: saved.meta.id,
        summary: `Uploaded CMS media asset ${saved.meta.originalName}.`
      });
      res.status(201).json({
        ok: true,
        file: saved.meta,
        url: `/api/cms/media/${encodeURIComponent(saved.meta.id)}`
      });
    }
  );
  router.get(
    "/admin/cms/files/:fileId",
    requireAuth,
    requireAdminRole(["super_admin", "admin", "support_admin"]),
    (req, res) => {
      const fileId = String(req.params.fileId || "").trim();
      const loaded = readUploadedFileBuffer(fileId);
      if (!loaded) {
        res.status(404).json({ ok: false, error: "Requested file not found." });
        return;
      }
      const { meta, buffer } = loaded;
      const role = req.adminSession.role;
      const uid = req.user.uid;
      const email = req.user.email;
      if (meta.category === "resume" && !hasCmsPermission(role, uid, email, "careers")) {
        res.status(403).json({ ok: false, error: "Careers CMS permission required to download resumes." });
        return;
      }
      if (meta.category === "security_attachment" && !hasCmsPermission(role, uid, email, "security")) {
        res.status(403).json({
          ok: false,
          error: "Security Disclosures CMS permission required to download attachments."
        });
        return;
      }
      res.setHeader("Content-Type", meta.mimeType);
      res.setHeader("Content-Disposition", `attachment; filename="${meta.originalName}"`);
      res.setHeader("Content-Length", String(buffer.byteLength));
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.send(buffer);
    }
  );
  return router;
}
var VALID_EMAIL_RE2, VALID_BLOG_CATEGORIES, VALID_FAQ_TOPICS, VALID_PARTNER_CATEGORIES, VALID_SECURITY_CATEGORIES, VALID_LEGAL_SLUGS, VALID_TOOL_IDS, VALID_GUIDE_DIAGRAMS, VALID_CHANGELOG_CATEGORIES;
var init_cmsRoutes = __esm({
  "src/server/cms/cmsRoutes.ts"() {
    init_auth();
    init_adminAuth();
    init_runtimeStore();
    init_subscriptionService();
    init_cmsDefaults();
    init_cmsService();
    VALID_EMAIL_RE2 = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    VALID_BLOG_CATEGORIES = new Set(BLOG_CATEGORIES);
    VALID_FAQ_TOPICS = new Set(FAQ_TOPICS);
    VALID_PARTNER_CATEGORIES = new Set(PARTNER_CATEGORIES);
    VALID_SECURITY_CATEGORIES = new Set(SECURITY_REPORT_CATEGORIES);
    VALID_LEGAL_SLUGS = /* @__PURE__ */ new Set([
      "privacy",
      "terms",
      "cookies",
      "acceptable-use",
      "data-processing"
    ]);
    VALID_TOOL_IDS = /* @__PURE__ */ new Set([
      "dns",
      "status",
      "redirect",
      "brokenlink",
      "openport",
      "tls",
      "ping",
      "loadtime"
    ]);
    VALID_GUIDE_DIAGRAMS = /* @__PURE__ */ new Set([
      "dns-records",
      "dns-propagation",
      "http-status",
      "redirects",
      "broken-links",
      "open-ports",
      "tls-handshake",
      "network-ping",
      "load-waterfall",
      "security-hygiene"
    ]);
    VALID_CHANGELOG_CATEGORIES = /* @__PURE__ */ new Set([
      "Feature",
      "Improvement",
      "Security Fix",
      "Platform Update"
    ]);
  }
});

// src/shared/comparisonEngine.ts
function toTimestampMs(val) {
  if (!val) return 0;
  if (typeof val === "number") return val;
  if (typeof val === "string") return Date.parse(val) || 0;
  if (typeof val === "object") {
    const obj = val;
    if (typeof obj.toMillis === "function") return obj.toMillis();
    if (typeof obj.seconds === "number") return obj.seconds * 1e3;
  }
  return 0;
}
function numericDiff(label, prev, curr, unit, lowerIsBetter) {
  if (prev === null || prev === void 0 || curr === null || curr === void 0) return null;
  const delta = Math.round((curr - prev) * 10) / 10;
  let direction = "unchanged";
  if (delta !== 0) {
    if (lowerIsBetter) direction = delta < 0 ? "improved" : "regressed";
    else direction = delta > 0 ? "improved" : "regressed";
  }
  const sign = delta > 0 ? "+" : "";
  return {
    field: label,
    previous: `${prev}${unit}`,
    current: `${curr}${unit} (${sign}${delta}${unit})`,
    direction
  };
}
function compareScanRecords(olderScan, newerScan) {
  const prevNorm = olderScan.results?.normalized;
  const currNorm = newerScan.results?.normalized;
  if (!prevNorm || !currNorm || prevNorm.kind !== currNorm.kind) {
    return null;
  }
  const prevAnalysis = analyzeScanResult(olderScan.tool, prevNorm);
  const currAnalysis = analyzeScanResult(newerScan.tool, currNorm);
  const prevIssueIds = new Set(prevAnalysis.findings.filter((f) => f.category !== "informational").map((f) => f.id));
  const currIssueIds = new Set(currAnalysis.findings.filter((f) => f.category !== "informational").map((f) => f.id));
  const newlyDetectedIssues = currAnalysis.findings.filter(
    (f) => f.category !== "informational" && !prevIssueIds.has(f.id)
  );
  const resolvedIssues = prevAnalysis.findings.filter(
    (f) => f.category !== "informational" && !currIssueIds.has(f.id)
  );
  const fieldChanges = [];
  if (prevNorm.kind === "dns" && currNorm.kind === "dns") {
    const p = prevNorm;
    const c = currNorm;
    const countDiff = numericDiff("Total DNS Records", p.totalRecords, c.totalRecords, "", false);
    if (countDiff) fieldChanges.push(countDiff);
    const pSet = new Set(p.records.map((r) => `${r.type}|${r.hostname}|${r.value}`));
    const cSet = new Set(c.records.map((r) => `${r.type}|${r.hostname}|${r.value}`));
    const added = c.records.filter((r) => !pSet.has(`${r.type}|${r.hostname}|${r.value}`));
    const removed = p.records.filter((r) => !cSet.has(`${r.type}|${r.hostname}|${r.value}`));
    if (added.length > 0 || removed.length > 0) {
      fieldChanges.push({
        field: "Changed DNS Records",
        previous: `${removed.length} removed`,
        current: `${added.length} added`,
        direction: "changed"
      });
    } else {
      fieldChanges.push({
        field: "DNS Record Set",
        previous: `${p.records.length} records`,
        current: `${c.records.length} records (identical)`,
        direction: "unchanged"
      });
    }
  } else if (prevNorm.kind === "status" && currNorm.kind === "status") {
    const p = prevNorm;
    const c = currNorm;
    fieldChanges.push({
      field: "Website Availability",
      previous: p.available ? "Reachable" : "Unavailable",
      current: c.available ? "Reachable" : "Unavailable",
      direction: p.available === c.available ? "unchanged" : c.available ? "improved" : "regressed"
    });
    if (p.httpStatus !== null && c.httpStatus !== null) {
      fieldChanges.push({
        field: "HTTP Status Code",
        previous: String(p.httpStatus),
        current: String(c.httpStatus),
        direction: p.httpStatus === c.httpStatus ? "unchanged" : c.httpStatus < 400 && p.httpStatus >= 400 ? "improved" : c.httpStatus >= 400 && p.httpStatus < 400 ? "regressed" : "changed"
      });
    }
    const rt = numericDiff("Response Time", p.responseTimeMs, c.responseTimeMs, " ms", true);
    if (rt) fieldChanges.push(rt);
  } else if (prevNorm.kind === "redirect" && currNorm.kind === "redirect") {
    const p = prevNorm;
    const c = currNorm;
    const hops = numericDiff("Redirect Count", p.redirectCount, c.redirectCount, " hop(s)", true);
    if (hops) fieldChanges.push(hops);
    fieldChanges.push({
      field: "Final Destination URL",
      previous: p.finalUrl,
      current: c.finalUrl,
      direction: p.finalUrl === c.finalUrl ? "unchanged" : "changed"
    });
    fieldChanges.push({
      field: "Redirect Loop",
      previous: p.hasLoop ? "Detected" : "None",
      current: c.hasLoop ? "Detected" : "None",
      direction: p.hasLoop === c.hasLoop ? "unchanged" : c.hasLoop ? "regressed" : "improved"
    });
  } else if (prevNorm.kind === "brokenlink" && currNorm.kind === "brokenlink") {
    const p = prevNorm;
    const c = currNorm;
    const tot = numericDiff("Total Links Audited", p.totalLinks, c.totalLinks, "", false);
    if (tot) fieldChanges.push(tot);
    const brk = numericDiff("Broken Links", p.brokenLinks, c.brokenLinks, "", true);
    if (brk) fieldChanges.push(brk);
    const prevBrokenSet = new Set(p.links.filter((l) => l.broken).map((l) => l.url));
    const currBrokenSet = new Set(c.links.filter((l) => l.broken).map((l) => l.url));
    const newlyBroken = [...currBrokenSet].filter((u) => !prevBrokenSet.has(u));
    const fixedLinks = [...prevBrokenSet].filter((u) => !currBrokenSet.has(u));
    if (newlyBroken.length > 0 || fixedLinks.length > 0) {
      fieldChanges.push({
        field: "Changed Broken URLs",
        previous: `${fixedLinks.length} fixed`,
        current: `${newlyBroken.length} newly broken`,
        direction: newlyBroken.length > fixedLinks.length ? "regressed" : "improved"
      });
    }
  } else if (prevNorm.kind === "openport" && currNorm.kind === "openport") {
    const p = prevNorm;
    const c = currNorm;
    const pSet = new Set(p.openPorts.map((x) => `${x.port}/${x.protocol}`));
    const cSet = new Set(c.openPorts.map((x) => `${x.port}/${x.protocol}`));
    const opened = [...cSet].filter((x) => !pSet.has(x));
    const closed = [...pSet].filter((x) => !cSet.has(x));
    const cnt = numericDiff("Open Ports Count", p.openPorts.length, c.openPorts.length, "", true);
    if (cnt) fieldChanges.push(cnt);
    fieldChanges.push({
      field: "Exposed Port Changes",
      previous: closed.length > 0 ? `Closed: ${closed.join(", ")}` : "None closed",
      current: opened.length > 0 ? `Newly open: ${opened.join(", ")}` : "None added",
      direction: opened.length === 0 && closed.length === 0 ? "unchanged" : "changed"
    });
  } else if (prevNorm.kind === "tls" && currNorm.kind === "tls") {
    const p = prevNorm;
    const c = currNorm;
    if (p.valid !== null && c.valid !== null) {
      fieldChanges.push({
        field: "Certificate Validity",
        previous: p.valid ? "Valid" : "Invalid",
        current: c.valid ? "Valid" : "Invalid",
        direction: p.valid === c.valid ? "unchanged" : c.valid ? "improved" : "regressed"
      });
    }
    if (p.issuer && c.issuer) {
      fieldChanges.push({
        field: "Certificate Issuer",
        previous: p.issuer,
        current: c.issuer,
        direction: p.issuer === c.issuer ? "unchanged" : "changed"
      });
    }
    const exp = numericDiff("Days Until Expiry", p.daysRemaining, c.daysRemaining, "d", false);
    if (exp) fieldChanges.push(exp);
  } else if (prevNorm.kind === "ping" && currNorm.kind === "ping") {
    const p = prevNorm;
    const c = currNorm;
    fieldChanges.push({
      field: "Host Reachability",
      previous: p.reachable ? "Reachable" : "Unreachable",
      current: c.reachable ? "Reachable" : "Unreachable",
      direction: p.reachable === c.reachable ? "unchanged" : c.reachable ? "improved" : "regressed"
    });
    const avg = numericDiff("Average Latency", p.avgLatencyMs ?? p.responseTimeMs, c.avgLatencyMs ?? c.responseTimeMs, " ms", true);
    if (avg) fieldChanges.push(avg);
    const loss = numericDiff("Packet Loss", p.packetLossPercent, c.packetLossPercent, "%", true);
    if (loss) fieldChanges.push(loss);
  } else if (prevNorm.kind === "loadtime" && currNorm.kind === "loadtime") {
    const p = prevNorm;
    const c = currNorm;
    const tot = numericDiff("Total Load Time", p.totalLoadTimeMs, c.totalLoadTimeMs, " ms", true);
    if (tot) fieldChanges.push(tot);
    const dns3 = numericDiff("DNS Lookup Time", p.dnsLookupTimeMs, c.dnsLookupTimeMs, " ms", true);
    if (dns3) fieldChanges.push(dns3);
    const ttfb = numericDiff("Server Response (TTFB)", p.serverResponseTimeMs, c.serverResponseTimeMs, " ms", true);
    if (ttfb) fieldChanges.push(ttfb);
    const dl = numericDiff("Download Time", p.downloadTimeMs, c.downloadTimeMs, " ms", true);
    if (dl) fieldChanges.push(dl);
  }
  return {
    tool: newerScan.tool,
    target: newerScan.target,
    previousScanId: olderScan.id,
    currentScanId: newerScan.id,
    previousTimestamp: toTimestampMs(olderScan.createdAt),
    currentTimestamp: toTimestampMs(newerScan.createdAt),
    newlyDetectedIssues,
    resolvedIssues,
    fieldChanges,
    summaryNote: `Compared ${fieldChanges.length} shared metric(s): ${newlyDetectedIssues.length} newly detected issue(s), ${resolvedIssues.length} resolved issue(s).`
  };
}
var init_comparisonEngine = __esm({
  "src/shared/comparisonEngine.ts"() {
    init_analysisEngine();
  }
});

// src/server/subscriptions/subscriptionRoutes.ts
import express4 from "express";
function escapeHtml(raw) {
  return raw.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}
function handlePolicyError(err, res, next) {
  if (err instanceof SubscriptionPolicyError) {
    res.status(err.statusCode).json({
      ok: false,
      code: err.code,
      error: err.message
    });
    return;
  }
  next(err);
}
function rejectIfMaintenanceNonAdmin(req, res) {
  const settings = getRuntimeState().settings;
  if (!settings.maintenanceMode) return false;
  const uid = req.user?.uid;
  const email = req.user?.email;
  if (uid && resolveAdminRoleRecord(uid, email)) {
    return false;
  }
  res.status(503).json({
    ok: false,
    maintenanceMode: true,
    error: settings.maintenanceMessage || "MeshPilot is currently undergoing scheduled maintenance."
  });
  return true;
}
function createSubscriptionRouter() {
  const router = express4.Router();
  router.get("/plans", (_req, res) => {
    const plans = getActiveServerPlans();
    const rz = getRazorpayPublicConfig();
    res.json({
      ok: true,
      plans,
      razorpayConfigured: rz.configured,
      razorpayKeyId: rz.keyId
    });
  });
  router.get("/subscription/me", requireAuth, (req, res, next) => {
    try {
      const entitlement = resolveEntitlementSnapshot(req.user.uid, req.user?.email || "");
      res.json({ ok: true, entitlement });
    } catch (err) {
      handlePolicyError(err, res, next);
    }
  });
  router.post(
    "/subscriptions/checkout/order",
    requireAuth,
    async (req, res, next) => {
      try {
        if (rejectIfMaintenanceNonAdmin(req, res)) return;
        const body = req.body ?? {};
        const planId = typeof body.planId === "string" ? body.planId.trim() : "";
        const billingCycle = body.billingCycle === "annual" ? "annual" : "monthly";
        const couponCode = typeof body.couponCode === "string" ? body.couponCode.trim() : void 0;
        if (!planId) {
          res.status(400).json({ ok: false, error: "planId is required." });
          return;
        }
        const result = await createRazorpayOrderForUser({
          uid: req.user.uid,
          userEmail: req.user?.email || "",
          planId,
          billingCycle,
          couponCode
        });
        res.status(201).json({
          ok: true,
          order: result.order,
          razorpayKeyId: result.razorpayKeyId,
          amountPaise: result.amountPaise
        });
      } catch (err) {
        handlePolicyError(err, res, next);
      }
    }
  );
  router.post(
    "/subscriptions/checkout/verify",
    requireAuth,
    async (req, res, next) => {
      try {
        if (rejectIfMaintenanceNonAdmin(req, res)) return;
        const body = req.body ?? {};
        if ("status" in body || "planId" in body || "expiryDate" in body || "source" in body || "isPremium" in body) {
          res.status(403).json({
            ok: false,
            error: "Client-supplied subscription plan or status overrides are forbidden."
          });
          return;
        }
        const orderId = typeof body.razorpay_order_id === "string" ? body.razorpay_order_id.trim() : "";
        const paymentId = typeof body.razorpay_payment_id === "string" ? body.razorpay_payment_id.trim() : "";
        const signature = typeof body.razorpay_signature === "string" ? body.razorpay_signature.trim() : "";
        const result = await verifyRazorpayCheckoutPayment({
          uid: req.user.uid,
          userEmail: req.user?.email || "",
          orderId,
          paymentId,
          signature
        });
        const entitlement = resolveEntitlementSnapshot(req.user.uid, req.user?.email || "");
        res.json({
          ok: true,
          verified: true,
          subscription: result.subscription,
          payment: result.payment,
          invoice: result.invoice,
          entitlement
        });
      } catch (err) {
        handlePolicyError(err, res, next);
      }
    }
  );
  router.post(
    "/subscriptions/manage",
    requireAuth,
    (req, res, next) => {
      try {
        if (rejectIfMaintenanceNonAdmin(req, res)) return;
        const body = req.body ?? {};
        if ("planId" in body || "status" in body || "expiryDate" in body || "source" in body) {
          res.status(403).json({
            ok: false,
            error: "Direct plan or status modification is prohibited. Complete checkout or contact support."
          });
          return;
        }
        const action = typeof body.action === "string" ? body.action.trim() : "";
        if (action !== "cancel" && action !== "toggle_auto_renew" && action !== "revert_to_free") {
          res.status(400).json({
            ok: false,
            error: "Invalid subscription action. Allowed: cancel, toggle_auto_renew, revert_to_free."
          });
          return;
        }
        manageCustomerSubscriptionSelfAction({
          uid: req.user.uid,
          userEmail: req.user?.email || "",
          action,
          autoRenew: typeof body.autoRenew === "boolean" ? body.autoRenew : void 0
        });
        const entitlement = resolveEntitlementSnapshot(req.user.uid, req.user?.email || "");
        res.json({ ok: true, entitlement });
      } catch (err) {
        handlePolicyError(err, res, next);
      }
    }
  );
  router.get(
    "/subscription/invoices/:invoiceId/download",
    requireAuth,
    (req, res) => {
      const invoiceId = String(req.params.invoiceId || "").trim();
      const state = getRuntimeState();
      const invoice = state.invoices[invoiceId] ?? Object.values(state.invoices).find((i) => i.invoiceNumber === invoiceId);
      if (!invoice) {
        res.status(404).json({ ok: false, error: "Invoice not found." });
        return;
      }
      const adminRec = resolveAdminRoleRecord(req.user.uid, req.user?.email);
      const isSuperAdmin = Boolean(adminRec && adminRec.status === "active" && adminRec.role === "super_admin");
      if (invoice.userId !== req.user.uid && !isSuperAdmin) {
        res.status(403).json({ ok: false, error: "Access denied for this invoice." });
        return;
      }
      if (req.query.format === "json") {
        res.setHeader("Content-Type", "application/json");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="${invoice.invoiceNumber}.json"`
        );
        res.send(JSON.stringify(invoice, null, 2));
        return;
      }
      const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>MeshPilot Invoice ${escapeHtml(invoice.invoiceNumber)}</title>
<style>
  body { font-family: ui-sans-serif, system-ui, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 32px; }
  .card { max-width: 720px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 32px; }
  .row { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
  h1 { margin: 0; font-size: 22px; }
  .muted { color: #64748b; font-size: 13px; }
  table { width: 100%; border-collapse: collapse; margin-top: 24px; font-size: 14px; }
  th, td { text-align: left; padding: 12px 8px; border-bottom: 1px solid #e2e8f0; }
  .right { text-align: right; font-family: ui-monospace, monospace; }
  .total { font-weight: 700; font-size: 16px; }
</style>
</head>
<body>
  <div class="card">
    <div class="row">
      <div>
        <h1>MeshPilot Tax Invoice / Receipt</h1>
        <div class="muted">Monitor. Secure. Optimize.</div>
      </div>
      <div class="right">
        <div><strong>${escapeHtml(invoice.invoiceNumber)}</strong></div>
        <div class="muted">Issued: ${escapeHtml(invoice.issuedAt.slice(0, 10))}</div>
      </div>
    </div>
    <hr style="border:none;border-top:1px solid #e2e8f0;margin:20px 0;" />
    <div class="row">
      <div>
        <div class="muted">Billed To</div>
        <div><strong>${escapeHtml(invoice.userEmail || invoice.userId)}</strong></div>
      </div>
      <div class="right">
        <div class="muted">Payment Reference</div>
        <div>${escapeHtml(invoice.paymentId)}</div>
        <div class="muted">Order: ${escapeHtml(invoice.orderId)}</div>
      </div>
    </div>
    <table>
      <thead>
        <tr>
          <th>Description</th>
          <th>Billing Cycle</th>
          <th>Service Window</th>
          <th class="right">Amount (INR)</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>MeshPilot ${escapeHtml(invoice.planName)} Plan</td>
          <td>${escapeHtml(invoice.billingCycle)}</td>
          <td>${escapeHtml(invoice.periodStart.slice(0, 10))} to ${escapeHtml(invoice.periodEnd.slice(0, 10))}</td>
          <td class="right">INR ${invoice.subtotalInr}</td>
        </tr>
        ${invoice.discountInr > 0 ? `<tr><td colspan="3">Coupon Discount (${escapeHtml(invoice.couponCode || "")})</td><td class="right">-INR ${invoice.discountInr}</td></tr>` : ""}
        <tr class="total">
          <td colspan="3">Total Paid (${escapeHtml(invoice.status.toUpperCase())})</td>
          <td class="right">INR ${invoice.totalInr}</td>
        </tr>
      </tbody>
    </table>
  </div>
</body>
</html>`;
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${invoice.invoiceNumber}.html"`
      );
      res.send(html);
    }
  );
  router.get("/user/monitoring/websites", requireAuth, (req, res) => {
    const entitlement = resolveEntitlementSnapshot(req.user.uid, req.user?.email || "");
    const websites = listMonitoredWebsitesForUser(req.user.uid);
    res.json({
      ok: true,
      websites,
      limit: entitlement.features.monitoredWebsitesLimit,
      monitoringEnabled: entitlement.features.monitoringEnabled
    });
  });
  router.post(
    "/user/monitoring/websites",
    requireAuth,
    (req, res, next) => {
      try {
        if (rejectIfMaintenanceNonAdmin(req, res)) return;
        const body = req.body ?? {};
        const domain = typeof body.domain === "string" ? body.domain : "";
        const label = typeof body.label === "string" ? body.label : domain;
        const scheduleFrequency = body.scheduleFrequency === "hourly" || body.scheduleFrequency === "daily" || body.scheduleFrequency === "weekly" || body.scheduleFrequency === "manual" ? body.scheduleFrequency : "daily";
        const site = addMonitoredWebsiteForUser({
          uid: req.user.uid,
          userEmail: req.user?.email || "",
          domain,
          label,
          scheduleFrequency
        });
        res.status(201).json({ ok: true, website: site });
      } catch (err) {
        handlePolicyError(err, res, next);
      }
    }
  );
  router.delete("/user/monitoring/websites/:siteId", requireAuth, (req, res) => {
    const removed = removeMonitoredWebsiteForUser(req.user.uid, String(req.params.siteId || ""));
    if (!removed) {
      res.status(404).json({ ok: false, error: "Monitored website not found." });
      return;
    }
    res.json({ ok: true });
  });
  router.post(
    "/scans/compare",
    requireAuth,
    (req, res, next) => {
      try {
        if (rejectIfMaintenanceNonAdmin(req, res)) return;
        assertHistoricalComparisonAccess(req.user.uid, req.user?.email);
        const body = req.body ?? {};
        const previous = body.previous;
        const current = body.current;
        if (!previous || !current || !previous.tool || !current.tool) {
          res.status(400).json({ ok: false, error: "Both previous and current scans are required." });
          return;
        }
        if (previous.userId && previous.userId !== req.user.uid || current.userId && current.userId !== req.user.uid) {
          res.status(403).json({ ok: false, error: "Cannot compare scans outside your account." });
          return;
        }
        const comparison = compareScanRecords(previous, current);
        res.json({ ok: true, comparison });
      } catch (err) {
        handlePolicyError(err, res, next);
      }
    }
  );
  router.get(
    "/admin/subscriptions/overview",
    requireAuth,
    requireAdminRole(["super_admin", "admin", "support_admin"]),
    (req, res) => {
      const state = getRuntimeState();
      const role = req.adminSession.role;
      const callerRecord = resolveAdminRoleRecord(req.user.uid, req.user.email);
      const assignedSet = new Set(callerRecord?.assignedUserIds ?? []);
      for (const acc of getAllAuthAccounts()) {
        ensureUserSubscription(acc.uid, acc.email);
      }
      for (const uid of Object.keys(state.userSubscriptions)) {
        ensureUserSubscription(uid, state.userSubscriptions[uid]?.userEmail || "");
      }
      const plans = getAllServerPlans();
      const planMap = new Map(plans.map((p) => [p.id, p]));
      const allSubs = Object.values(state.userSubscriptions).filter((sub) => {
        if (role === "admin") {
          return assignedSet.has(sub.userId);
        }
        return true;
      });
      const enrichedSubscriptions = allSubs.map((sub) => {
        const plan = planMap.get(sub.planId) ?? null;
        const accStatus = getEffectiveAccountStatus(sub.userId);
        const usage = getOrCreateUsageRecord(sub.userId);
        const badge = getPremiumBadgeInfo({
          subscription: sub,
          plan,
          accountStatus: accStatus
        });
        return {
          ...sub,
          accountStatus: accStatus,
          badge,
          usage
        };
      }).sort((a, b) => Date.parse(String(b.updatedAt || 0)) - Date.parse(String(a.updatedAt || 0)));
      const verifiedPayments = role === "super_admin" ? state.paymentTransactions : role === "admin" ? state.paymentTransactions.filter((p) => assignedSet.has(p.userId)) : [];
      const invoices = role === "super_admin" ? Object.values(state.invoices) : role === "admin" ? Object.values(state.invoices).filter((i) => assignedSet.has(i.userId)) : [];
      const assignmentHistory = role === "admin" ? state.assignmentHistory.filter((h) => assignedSet.has(h.userId)) : state.assignmentHistory;
      const statusHistory = role === "admin" ? state.statusHistory.filter((h) => assignedSet.has(h.userId)) : state.statusHistory;
      const totalPaidRevenueInr = verifiedPayments.filter((p) => p.status === "captured" || p.status === "partially_refunded").reduce((sum, p) => sum + Math.max(0, (p.amountInr || 0) - (p.refundAmountInr || 0)), 0);
      const metrics = {
        totalSubscriptions: allSubs.length,
        freeSubscriptions: allSubs.filter((s) => s.status === "free").length,
        activePaidSubscriptions: enrichedSubscriptions.filter((s) => Boolean(s.badge)).length,
        expiredSubscriptions: allSubs.filter((s) => s.status === "expired").length,
        cancelledSubscriptions: allSubs.filter((s) => s.status === "cancelled").length,
        pendingOrFailedCount: allSubs.filter(
          (s) => s.status === "pending_payment" || s.status === "payment_failed"
        ).length,
        suspendedSubscriptions: allSubs.filter((s) => s.status === "suspended").length,
        manuallyAssignedCount: allSubs.filter((s) => s.source === "admin_assigned").length,
        verifiedPaymentRevenueInr: totalPaidRevenueInr
      };
      res.json({
        ok: true,
        metrics,
        plans,
        subscriptions: enrichedSubscriptions,
        payments: verifiedPayments.slice(0, 200),
        invoices: invoices.slice(0, 200),
        assignmentHistory: assignmentHistory.slice(0, 200),
        statusHistory: statusHistory.slice(0, 200)
      });
    }
  );
  router.post(
    "/admin/subscriptions/assign",
    requireAuth,
    requireAdminRole(["super_admin", "admin"]),
    (req, res, next) => {
      try {
        const body = req.body ?? {};
        const targetUserId = typeof body.userId === "string" ? body.userId.trim() : "";
        const targetUserEmail = typeof body.userEmail === "string" ? body.userEmail.trim() : void 0;
        const planId = typeof body.planId === "string" ? body.planId.trim() : "";
        const actionType = typeof body.actionType === "string" ? body.actionType.trim() : "assign";
        const billingCycle = body.billingCycle === "monthly" || body.billingCycle === "annual" || body.billingCycle === "manual" ? body.billingCycle : "manual";
        const reason = typeof body.reason === "string" ? body.reason : "";
        if (!targetUserId || !planId) {
          res.status(400).json({ ok: false, error: "userId and planId are required." });
          return;
        }
        const result = assignSubscriptionByAdmin({
          actorUid: req.user.uid,
          actorEmail: req.user.email || "admin@meshpilot.io",
          actorRole: req.adminSession.role,
          targetUserId,
          targetUserEmail,
          actionType,
          planId,
          billingCycle,
          startDate: typeof body.startDate === "string" ? body.startDate : void 0,
          expiryDate: typeof body.expiryDate === "string" ? body.expiryDate : void 0,
          extendDays: typeof body.extendDays === "number" ? body.extendDays : void 0,
          status: typeof body.status === "string" ? body.status : void 0,
          autoRenew: typeof body.autoRenew === "boolean" ? body.autoRenew : void 0,
          reason,
          adminNotes: typeof body.adminNotes === "string" ? body.adminNotes : void 0
        });
        const assignedPlan = getAllServerPlans().find((p) => p.id === result.subscription.planId) ?? null;
        const badge = getPremiumBadgeInfo({
          subscription: result.subscription,
          plan: assignedPlan,
          accountStatus: getEffectiveAccountStatus(targetUserId)
        });
        res.json({
          ok: true,
          subscription: result.subscription,
          badge,
          assignment: result.assignment,
          assignmentEntry: result.assignment
        });
      } catch (err) {
        handlePolicyError(err, res, next);
      }
    }
  );
  router.get(
    "/admin/plans",
    requireAuth,
    requireAdminRole(["super_admin", "admin", "support_admin"]),
    (_req, res) => {
      res.json({ ok: true, plans: getAllServerPlans() });
    }
  );
  router.post(
    "/admin/plans",
    requireAuth,
    requireAdminRole(["super_admin"]),
    (req, res, next) => {
      try {
        const body = req.body ?? {};
        if (!body.id || !body.name) {
          res.status(400).json({ ok: false, error: "Plan id and name are required." });
          return;
        }
        const saved = upsertServerPlan({ ...body, id: body.id.trim() });
        res.status(201).json({ ok: true, plan: saved });
      } catch (err) {
        handlePolicyError(err, res, next);
      }
    }
  );
  router.put(
    "/admin/plans/:planId",
    requireAuth,
    requireAdminRole(["super_admin"]),
    (req, res, next) => {
      try {
        const planId = String(req.params.planId || "").trim();
        const body = req.body ?? {};
        if (!planId) {
          res.status(400).json({ ok: false, error: "Valid planId parameter is required." });
          return;
        }
        const saved = upsertServerPlan({ ...body, id: planId });
        res.json({ ok: true, plan: saved });
      } catch (err) {
        handlePolicyError(err, res, next);
      }
    }
  );
  router.delete(
    "/admin/plans/:planId",
    requireAuth,
    requireAdminRole(["super_admin"]),
    (req, res, next) => {
      try {
        const planId = String(req.params.planId || "").trim();
        const deleted = deleteServerPlan(planId);
        if (!deleted) {
          res.status(404).json({ ok: false, error: "Plan not found." });
          return;
        }
        res.json({ ok: true });
      } catch (err) {
        handlePolicyError(err, res, next);
      }
    }
  );
  return router;
}
var init_subscriptionRoutes = __esm({
  "src/server/subscriptions/subscriptionRoutes.ts"() {
    init_auth();
    init_adminAuth();
    init_authService();
    init_runtimeStore();
    init_subscriptionPlans();
    init_comparisonEngine();
    init_subscriptionService();
  }
});

// src/server/app.ts
var app_exports = {};
__export(app_exports, {
  createApiApp: () => createApiApp
});
import crypto11 from "node:crypto";
import express5 from "express";
function firstHeaderValue(val) {
  const raw = Array.isArray(val) ? val[0] : val;
  return typeof raw === "string" ? raw.split(",")[0].trim() : "";
}
function enforcePlatformPolicy(tool) {
  return (req, res, next) => {
    const state = getRuntimeState();
    const uid = req.user?.uid;
    const email = req.user?.email;
    if (uid) {
      const status = getEffectiveAccountStatus(uid, findAccountByUid(uid));
      if (status === "suspended") {
        res.status(403).json({
          ok: false,
          code: "ACCOUNT_SUSPENDED",
          error: "Account suspended."
        });
        return;
      }
      if (status === "disabled") {
        res.status(403).json({
          ok: false,
          code: "ACCOUNT_DISABLED",
          error: "Account disabled."
        });
        return;
      }
    }
    if (state.settings.maintenanceMode) {
      const isAdminCaller = uid ? Boolean(resolveAdminRoleRecord(uid, email)) : false;
      if (!isAdminCaller) {
        res.status(503).json({
          ok: false,
          maintenanceMode: true,
          error: state.settings.maintenanceMessage || "MeshPilot is currently undergoing scheduled maintenance."
        });
        return;
      }
    }
    if (tool && uid) {
      try {
        const reservation = reserveScanQuota(uid, email, tool);
        res.locals.scanReservation = reservation;
        res.on("close", () => {
          releaseScanReservation(reservation);
        });
      } catch (err) {
        if (err instanceof SubscriptionPolicyError) {
          res.status(err.statusCode).json({
            ok: false,
            code: err.code,
            error: err.message
          });
          return;
        }
        next(err);
        return;
      }
    }
    next();
  };
}
function resolveRequestHostOrigin(req) {
  const host = firstHeaderValue(req.headers["x-forwarded-host"]) || firstHeaderValue(req.headers.host);
  if (!host) return null;
  const proto = (firstHeaderValue(req.headers["x-forwarded-proto"]) || req.protocol || "https").toLowerCase();
  return `${proto}://${host}`;
}
function createApiApp() {
  const app = express5();
  app.set("trust proxy", 1);
  app.use((req, res, next) => {
    const incomingId = firstHeaderValue(req.headers["x-request-id"]);
    const requestId = incomingId && /^[a-zA-Z0-9_-]{8,64}$/.test(incomingId) ? incomingId : crypto11.randomUUID();
    req.requestId = requestId;
    res.setHeader("X-Request-Id", requestId);
    next();
  });
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-DNS-Prefetch-Control", "off");
    next();
  });
  app.use("/api", (req, res, next) => {
    const originHeader = typeof req.headers.origin === "string" ? req.headers.origin.trim() : "";
    if (originHeader) {
      const sameOrigin = resolveRequestHostOrigin(req);
      const allowedOrigins = getConfiguredAllowedOrigins();
      const isAllowed = originHeader === sameOrigin || allowedOrigins.has(originHeader);
      if (!isAllowed) {
        if (req.method === "OPTIONS") {
          res.status(403).json({
            ok: false,
            error: "Origin not permitted by CORS policy."
          });
          return;
        }
        next();
        return;
      }
      res.setHeader("Access-Control-Allow-Origin", originHeader);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
      res.setHeader(
        "Access-Control-Allow-Headers",
        "Content-Type, Authorization, X-CSRF-Token, X-Admin-Session, X-Requested-With, X-Request-Id"
      );
      res.setHeader("Access-Control-Expose-Headers", "X-Request-Id");
      if (req.method === "OPTIONS") {
        res.status(204).end();
        return;
      }
    } else if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
  });
  const assignWritableBody = (req, value) => {
    const descriptor = Object.getOwnPropertyDescriptor(req, "body");
    if (descriptor && (typeof descriptor.get === "function" || descriptor.writable === false)) {
      Object.defineProperty(req, "body", {
        value,
        writable: true,
        configurable: true,
        enumerable: true
      });
      return;
    }
    try {
      req.body = value;
    } catch {
      Object.defineProperty(req, "body", {
        value,
        writable: true,
        configurable: true,
        enumerable: true
      });
    }
  };
  app.use((req, res, next) => {
    const ctxReq = req;
    if (req.body !== void 0) {
      if (Buffer.isBuffer(req.body) || typeof req.body === "string") {
        const rawText = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : req.body;
        ctxReq.rawBody = rawText;
        if (!rawText.trim()) {
          assignWritableBody(req, {});
          ctxReq._body = true;
          next();
          return;
        }
        try {
          assignWritableBody(req, JSON.parse(rawText));
        } catch {
          res.status(400).json({
            ok: false,
            error: "Invalid JSON request body.",
            requestId: ctxReq.requestId
          });
          return;
        }
      } else {
        assignWritableBody(req, req.body);
      }
      ctxReq._body = true;
    } else if (req.readableEnded) {
      assignWritableBody(req, {});
      ctxReq._body = true;
    }
    next();
  });
  const jsonBodyParser = express5.json({
    limit: "2mb",
    verify: (req, _res, buf) => {
      req.rawBody = buf.toString("utf8");
    }
  });
  const UPLOAD_ROUTE_PATHS = /* @__PURE__ */ new Set([
    "/api/cms/careers/apply",
    "/api/cms/security/report",
    "/api/admin/cms/media"
  ]);
  app.use((req, res, next) => {
    const ctxReq = req;
    if (ctxReq._body || req.readableEnded || UPLOAD_ROUTE_PATHS.has(req.path)) {
      next();
      return;
    }
    jsonBodyParser(req, res, next);
  });
  const resolveSeoOrigin = (req) => {
    const configured = process.env.APP_URL?.trim();
    if (configured && /^https?:\/\//i.test(configured)) {
      return configured.replace(/\/+$/, "");
    }
    return resolveRequestHostOrigin(req) || "https://meshpilot.vercel.app";
  };
  app.get("/sitemap.xml", (req, res) => {
    res.setHeader("Content-Type", "application/xml; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=300");
    res.send(buildSitemapXml(resolveSeoOrigin(req)));
  });
  app.get("/robots.txt", (req, res) => {
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=300");
    res.send(buildRobotsTxt(resolveSeoOrigin(req)));
  });
  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      service: "MeshPilot Core",
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    });
  });
  app.use("/api", verifyCsrfMiddleware);
  app.use("/api", createAuthRouter());
  app.use("/api", createSubscriptionRouter());
  app.use("/api", createCmsRouter());
  app.use("/api", createAdminAndPlatformRouter());
  app.get("/api/settings/status", requireAuth, async (req, res) => {
    const gf = getGeekflareConfigStatus();
    let geekflareEndpointReachable = null;
    let geekflareReachabilityMessage = null;
    if (req.query.probe === "true") {
      const activeKey = getActiveGeekflareApiKey();
      if (!activeKey) {
        geekflareEndpointReachable = false;
        geekflareReachabilityMessage = "GEEKFLARE_API_KEY is not configured in server secrets.";
      } else {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 8e3);
          const probeRes = await fetch("https://api.geekflare.com/dnsrecord", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-api-key": activeKey
            },
            body: JSON.stringify({ url: "example.com" }),
            signal: controller.signal
          });
          clearTimeout(timer);
          geekflareEndpointReachable = probeRes.ok;
          geekflareReachabilityMessage = probeRes.ok ? "Live Geekflare API connection verified." : `Geekflare returned HTTP ${probeRes.status}. Check API key or credit balance.`;
        } catch (err) {
          geekflareEndpointReachable = false;
          geekflareReachabilityMessage = err instanceof Error ? `Connection probe failed: ${err.message}` : "Connection probe failed.";
        }
      }
    }
    const payload = {
      backendHealthy: true,
      geekflareConfigured: gf.configured,
      geekflareMaskedKey: gf.maskedKey,
      geekflareEndpointReachable,
      geekflareReachabilityMessage,
      geminiConfigured: isGeminiConfigured(),
      rateLimits: {
        standardPerMinute: RATE_LIMIT_CONFIG.standardPerMinute,
        portScanPerMinute: RATE_LIMIT_CONFIG.portScanPerMinute,
        requestTimeoutMs: getRuntimeState().settings.defaultApiTimeoutMs || DEFAULT_TIMEOUT_MS
      },
      securityControls: {
        ssrfProtection: true,
        privateIpBlocking: true,
        firebaseTokenVerification: true,
        portScanAuthorizationGate: true
      },
      serverTimestamp: (/* @__PURE__ */ new Date()).toISOString()
    };
    res.json(payload);
  });
  const standardLimiter = createRateLimiter("standard");
  const openportLimiter = createRateLimiter("openport");
  const aiLimiter = createRateLimiter("ai");
  app.post(
    "/api/scan/dns",
    requireAuth,
    enforcePlatformPolicy("dns"),
    standardLimiter,
    async (req, res, next) => {
      const reservation = res.locals.scanReservation;
      try {
        const result = await runWithScanTelemetryContext(
          {
            userId: req.user.uid,
            userEmail: req.user?.email,
            tool: "dns",
            target: String(req.body?.target || "")
          },
          () => runDnsScan(req.body?.target, req.body?.options)
        );
        if (reservation) commitScanReservation(reservation);
        res.json(result);
      } catch (err) {
        if (reservation) releaseScanReservation(reservation);
        next(err);
      }
    }
  );
  app.post(
    "/api/scan/status",
    requireAuth,
    enforcePlatformPolicy("status"),
    standardLimiter,
    async (req, res, next) => {
      const reservation = res.locals.scanReservation;
      try {
        const result = await runWithScanTelemetryContext(
          {
            userId: req.user.uid,
            userEmail: req.user?.email,
            tool: "status",
            target: String(req.body?.target || "")
          },
          () => runSiteStatusScan(req.body?.target, req.body?.options)
        );
        if (reservation) commitScanReservation(reservation);
        res.json(result);
      } catch (err) {
        if (reservation) releaseScanReservation(reservation);
        next(err);
      }
    }
  );
  app.post(
    "/api/scan/redirect",
    requireAuth,
    enforcePlatformPolicy("redirect"),
    standardLimiter,
    async (req, res, next) => {
      const reservation = res.locals.scanReservation;
      try {
        const result = await runWithScanTelemetryContext(
          {
            userId: req.user.uid,
            userEmail: req.user?.email,
            tool: "redirect",
            target: String(req.body?.target || "")
          },
          () => runRedirectScan(req.body?.target, req.body?.options)
        );
        if (reservation) commitScanReservation(reservation);
        res.json(result);
      } catch (err) {
        if (reservation) releaseScanReservation(reservation);
        next(err);
      }
    }
  );
  app.post(
    "/api/scan/brokenlink",
    requireAuth,
    enforcePlatformPolicy("brokenlink"),
    standardLimiter,
    async (req, res, next) => {
      const reservation = res.locals.scanReservation;
      try {
        const result = await runWithScanTelemetryContext(
          {
            userId: req.user.uid,
            userEmail: req.user?.email,
            tool: "brokenlink",
            target: String(req.body?.target || "")
          },
          () => runBrokenLinkScan(req.body?.target, req.body?.options)
        );
        if (reservation) commitScanReservation(reservation);
        res.json(result);
      } catch (err) {
        if (reservation) releaseScanReservation(reservation);
        next(err);
      }
    }
  );
  app.post(
    "/api/scan/openport",
    requireAuth,
    enforcePlatformPolicy("openport"),
    openportLimiter,
    async (req, res, next) => {
      const reservation = res.locals.scanReservation;
      try {
        const result = await runWithScanTelemetryContext(
          {
            userId: req.user.uid,
            userEmail: req.user?.email,
            tool: "openport",
            target: String(req.body?.target || "")
          },
          () => runPortScan(req.body?.target, req.body?.authorizationConfirmed, req.body?.options)
        );
        if (reservation) commitScanReservation(reservation);
        res.json(result);
      } catch (err) {
        if (reservation) releaseScanReservation(reservation);
        next(err);
      }
    }
  );
  app.post(
    "/api/scan/tls",
    requireAuth,
    enforcePlatformPolicy("tls"),
    standardLimiter,
    async (req, res, next) => {
      const reservation = res.locals.scanReservation;
      try {
        const result = await runWithScanTelemetryContext(
          {
            userId: req.user.uid,
            userEmail: req.user?.email,
            tool: "tls",
            target: String(req.body?.target || "")
          },
          () => runTlsScan(req.body?.target, req.body?.options)
        );
        if (reservation) commitScanReservation(reservation);
        res.json(result);
      } catch (err) {
        if (reservation) releaseScanReservation(reservation);
        next(err);
      }
    }
  );
  app.post(
    "/api/scan/ping",
    requireAuth,
    enforcePlatformPolicy("ping"),
    standardLimiter,
    async (req, res, next) => {
      const reservation = res.locals.scanReservation;
      try {
        const result = await runWithScanTelemetryContext(
          {
            userId: req.user.uid,
            userEmail: req.user?.email,
            tool: "ping",
            target: String(req.body?.target || "")
          },
          () => runPingScan(req.body?.target, req.body?.options)
        );
        if (reservation) commitScanReservation(reservation);
        res.json(result);
      } catch (err) {
        if (reservation) releaseScanReservation(reservation);
        next(err);
      }
    }
  );
  app.post(
    "/api/scan/loadtime",
    requireAuth,
    enforcePlatformPolicy("loadtime"),
    standardLimiter,
    async (req, res, next) => {
      const reservation = res.locals.scanReservation;
      try {
        const result = await runWithScanTelemetryContext(
          {
            userId: req.user.uid,
            userEmail: req.user?.email,
            tool: "loadtime",
            target: String(req.body?.target || "")
          },
          () => runLoadTimeScan(req.body?.target, req.body?.options)
        );
        if (reservation) commitScanReservation(reservation);
        res.json(result);
      } catch (err) {
        if (reservation) releaseScanReservation(reservation);
        next(err);
      }
    }
  );
  app.post(
    "/api/reports/jobs",
    requireAuth,
    enforcePlatformPolicy(),
    standardLimiter,
    (req, res) => {
      const uid = req.user?.uid;
      if (!uid) {
        res.status(401).json({ ok: false, error: "Authentication required." });
        return;
      }
      const body = req.body ?? {};
      const scanId = typeof body.scanId === "string" ? body.scanId.trim() : "";
      const tool = body.tool;
      const target = typeof body.target === "string" ? body.target.trim() : "";
      const summary = typeof body.summary === "string" ? body.summary : "";
      const durationMs = typeof body.durationMs === "number" && Number.isFinite(body.durationMs) ? body.durationMs : 0;
      const scanTimestamp = typeof body.scanTimestamp === "string" && body.scanTimestamp ? body.scanTimestamp : (/* @__PURE__ */ new Date()).toISOString();
      const format = typeof body.format === "string" ? body.format.toLowerCase() : "pdf";
      const normalized = body.normalized;
      const aiAnalysis = typeof body.aiAnalysis === "string" ? body.aiAnalysis : void 0;
      if (!scanId || !VALID_TOOLS2.has(tool) || !target || !VALID_REPORT_FORMATS.has(format) || !normalized || typeof normalized !== "object" || normalized.kind !== tool) {
        res.status(400).json({
          ok: false,
          error: "Invalid report job payload. Valid scanId, tool, target, format, and normalized telemetry are required."
        });
        return;
      }
      try {
        assertAndConsumeReportQuota(uid, req.user?.email, format);
      } catch (err) {
        if (err instanceof SubscriptionPolicyError) {
          res.status(err.statusCode).json({ ok: false, code: err.code, error: err.message });
          return;
        }
        throw err;
      }
      const jobStatus = enqueueReportJob(
        uid,
        {
          scanId,
          tool,
          toolTitle: TOOL_TITLES2[tool],
          target,
          summary,
          durationMs,
          scanTimestamp,
          normalized,
          aiAnalysis
        },
        format
      );
      res.status(202).json({ ok: true, job: jobStatus });
    }
  );
  app.get("/api/reports/jobs/:jobId", requireAuth, (req, res) => {
    const uid = req.user?.uid;
    const jobId = String(req.params.jobId || "");
    if (!uid) {
      res.status(401).json({ ok: false, error: "Authentication required." });
      return;
    }
    const status = getOwnedReportJobStatus(uid, jobId);
    if (!status) {
      res.status(404).json({ ok: false, error: "Report job not found or expired." });
      return;
    }
    res.json({ ok: true, job: status });
  });
  app.get("/api/reports/jobs/:jobId/download", requireAuth, (req, res) => {
    const uid = req.user?.uid;
    const jobId = String(req.params.jobId || "");
    if (!uid) {
      res.status(401).json({ ok: false, error: "Authentication required." });
      return;
    }
    const file = getOwnedReportJobDownload(uid, jobId);
    if (!file) {
      res.status(404).json({ ok: false, error: "Report artifact not ready, not found, or expired." });
      return;
    }
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader("Content-Disposition", `attachment; filename="${file.fileName}"`);
    res.setHeader("Content-Length", String(file.buffer.byteLength));
    res.send(file.buffer);
  });
  app.delete("/api/reports/jobs/:jobId", requireAuth, (req, res) => {
    const uid = req.user?.uid;
    const jobId = String(req.params.jobId || "");
    if (!uid) {
      res.status(401).json({ ok: false, error: "Authentication required." });
      return;
    }
    const deleted = deleteOwnedReportJob(uid, jobId);
    if (!deleted) {
      res.status(404).json({ ok: false, error: "Report job not found." });
      return;
    }
    res.json({ ok: true });
  });
  app.post(
    "/api/ai/analyze",
    requireAuth,
    enforcePlatformPolicy(),
    aiLimiter,
    async (req, res, next) => {
      try {
        assertAiAnalysisAccess(req.user.uid, req.user?.email);
        const { tool, target, normalized, summary } = req.body ?? {};
        if (!VALID_TOOLS2.has(tool) || typeof target !== "string" || !normalized || typeof summary !== "string") {
          res.status(400).json({ ok: false, error: "Invalid scan payload for AI analysis." });
          return;
        }
        const analysis = await analyzeScanWithGemini({ tool, target, normalized, summary });
        res.json({ ok: true, analysis });
      } catch (err) {
        next(err);
      }
    }
  );
  app.post(
    "/api/ai/triage",
    requireAuth,
    enforcePlatformPolicy(),
    aiLimiter,
    async (req, res, next) => {
      try {
        assertAiAnalysisAccess(req.user.uid, req.user?.email);
        const { tool, target, summary, findingsCount } = req.body ?? {};
        if (!VALID_TOOLS2.has(tool) || typeof target !== "string" || typeof summary !== "string") {
          res.status(400).json({ ok: false, error: "Invalid scan payload for triage." });
          return;
        }
        const triage = await quickTriageWithGemini({
          tool,
          target,
          summary,
          findingsCount: typeof findingsCount === "number" ? findingsCount : 0
        });
        res.json({ ok: true, triage });
      } catch (err) {
        next(err);
      }
    }
  );
  app.all("/api/*", (req, res) => {
    const requestId = req.requestId;
    res.status(404).json({ ok: false, error: "API endpoint not found.", requestId });
  });
  app.use((err, req, res, _next) => {
    const requestId = req.requestId || "unknown";
    const endpoint = req.originalUrl || req.path;
    if (err instanceof SubscriptionPolicyError) {
      res.status(err.statusCode).json({
        ok: false,
        code: err.code,
        error: err.message,
        requestId
      });
      return;
    }
    if (err instanceof TargetValidationError) {
      res.status(err.statusCode).json({ ok: false, error: err.message, requestId });
      return;
    }
    if (err instanceof GeekflareApiError) {
      res.status(err.statusCode).json({
        ok: false,
        error: err.message,
        upstreamStatus: err.upstreamStatus,
        requestId
      });
      return;
    }
    const errMeta = err;
    if (err instanceof SyntaxError && errMeta.type === "entity.parse.failed" || errMeta.status === 400 || errMeta.statusCode === 400) {
      logger.warn("Malformed request payload", {
        requestId,
        method: req.method,
        endpoint,
        errorType: "InvalidJsonBody"
      });
      res.status(400).json({
        ok: false,
        error: "Invalid JSON request body.",
        requestId
      });
      return;
    }
    if (errMeta.type === "entity.too.large" || errMeta.status === 413 || errMeta.statusCode === 413) {
      logger.warn("Request payload exceeded limit", {
        requestId,
        method: req.method,
        endpoint,
        errorType: "PayloadTooLarge"
      });
      res.status(413).json({
        ok: false,
        error: "Request payload is too large.",
        requestId
      });
      return;
    }
    logger.error("Unhandled backend error", {
      requestId,
      method: req.method,
      endpoint,
      errorType: err instanceof Error ? err.name : typeof err,
      errorMessage: err instanceof Error ? err.message : String(err),
      stack: err instanceof Error ? err.stack : void 0
    });
    if (res.headersSent) {
      return;
    }
    res.status(500).json({
      ok: false,
      error: "An unexpected server error occurred. Please try again.",
      requestId
    });
  });
  return app;
}
var VALID_TOOLS2, VALID_REPORT_FORMATS, TOOL_TITLES2;
var init_app = __esm({
  "src/server/app.ts"() {
    init_auth();
    init_rateLimit();
    init_geekflareClient();
    init_logger();
    init_ssrfGuard();
    init_dnsService();
    init_siteStatusService();
    init_redirectService();
    init_brokenLinkService();
    init_portScannerService();
    init_tlsService();
    init_pingService();
    init_loadTimeService();
    init_geminiService();
    init_reportJobManager();
    init_adminRoutes();
    init_authRoutes();
    init_cmsRoutes();
    init_cmsService();
    init_subscriptionRoutes();
    init_subscriptionService();
    init_authService();
    init_runtimeStore();
    VALID_TOOLS2 = /* @__PURE__ */ new Set([
      "dns",
      "status",
      "redirect",
      "brokenlink",
      "openport",
      "tls",
      "ping",
      "loadtime"
    ]);
    VALID_REPORT_FORMATS = /* @__PURE__ */ new Set(["pdf", "csv", "json"]);
    TOOL_TITLES2 = {
      dns: "DNS Records",
      status: "Site Status",
      redirect: "Redirect Check",
      brokenlink: "Broken Link Check",
      openport: "Open Port Scanner",
      tls: "TLS Scan",
      ping: "Ping",
      loadtime: "Load Time"
    };
  }
});

// src/server/vercelHandler.ts
import crypto12 from "node:crypto";
var cachedApp = null;
async function getApp() {
  if (cachedApp) return cachedApp;
  const { createApiApp: createApiApp2 } = await Promise.resolve().then(() => (init_app(), app_exports));
  cachedApp = createApiApp2();
  return cachedApp;
}
function resolveEffectiveUrl(req) {
  const rawUrl = typeof req.url === "string" && req.url.trim() ? req.url : "/";
  const [pathname, search = ""] = rawUrl.split("?");
  if (pathname !== "/api/index" && pathname !== "/api") {
    return rawUrl;
  }
  const candidateHeaders = [
    req.headers["x-forwarded-uri"],
    req.headers["x-vercel-original-url"],
    req.headers["x-invoke-path"],
    req.headers["x-matched-path"]
  ];
  for (const h of candidateHeaders) {
    const val = Array.isArray(h) ? h[0] : h;
    if (typeof val === "string") {
      const clean = val.trim();
      if (clean.startsWith("/api/") && clean !== "/api/index" || clean === "/sitemap.xml" || clean === "/robots.txt") {
        return search && !clean.includes("?") ? `${clean}?${search}` : clean;
      }
    }
  }
  return rawUrl;
}
async function handler(req, res) {
  const rawHeaderId = req.headers["x-request-id"];
  const headerId = Array.isArray(rawHeaderId) ? rawHeaderId[0] : rawHeaderId;
  const requestId = typeof headerId === "string" && /^[a-zA-Z0-9_-]{8,64}$/.test(headerId.trim()) ? headerId.trim() : crypto12.randomUUID();
  if (!req.headers["x-request-id"]) {
    req.headers["x-request-id"] = requestId;
  }
  const normalizedUrl = resolveEffectiveUrl(req);
  if (normalizedUrl !== req.url) {
    req.url = normalizedUrl;
  }
  try {
    const app = await getApp();
    await new Promise((resolve, reject) => {
      let settled = false;
      const finish = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };
      const emitter = res;
      if (typeof emitter.once === "function") {
        emitter.once("finish", finish);
        emitter.once("close", finish);
        emitter.once("error", (err) => {
          if (!settled) {
            settled = true;
            reject(err);
          }
        });
      }
      app(req, res, (err) => {
        if (err && !res.headersSent) {
          if (!settled) {
            settled = true;
            reject(err);
          }
        } else if (!res.headersSent) {
          res.statusCode = 404;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.setHeader("X-Request-Id", requestId);
          res.end(JSON.stringify({ ok: false, error: "API endpoint not found.", requestId }));
          finish();
        } else {
          finish();
        }
      });
    });
  } catch (err) {
    const errorObj = err instanceof Error ? err : new Error(String(err));
    console.error(
      JSON.stringify({
        timestamp: (/* @__PURE__ */ new Date()).toISOString(),
        level: "error",
        service: "mesh-pilot",
        message: "Serverless request dispatch failed",
        meta: {
          requestId,
          failedStage: cachedApp ? "SERVERLESS_DISPATCH" : "SERVERLESS_APP_INIT",
          method: req.method,
          endpoint: req.url?.split("?")[0],
          errorName: errorObj.name,
          errorMessage: errorObj.message,
          stack: errorObj.stack
        }
      })
    );
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("X-Request-Id", requestId);
      res.end(
        JSON.stringify({
          ok: false,
          error: "An unexpected server error occurred. Please try again.",
          requestId
        })
      );
    }
  }
}
export {
  handler as default
};
