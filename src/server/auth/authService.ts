import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import type {
  AccountStatus,
  AdminRole,
  AuthSessionUser,
  LoginActivityLogEntry,
  ReportRecord,
  ScanRecord,
} from '../../shared/types.ts';
import {
  getRuntimeState,
  getUserOperationalStatus,
  isUserDisabled,
  isUserSuspended,
  resolveAdminRoleRecord,
  ROOT_SUPER_ADMIN_EMAIL,
} from '../admin/runtimeStore.ts';
import { logger } from '../lib/logger.ts';

const AUTH_STATE_PATH = process.env.VERCEL
  ? path.join(os.tmpdir(), '.meshpilot-auth-state.json')
  : path.resolve(process.cwd(), '.meshpilot-auth-state.json');
const EPHEMERAL_USER_SECRET = crypto.randomBytes(32).toString('hex');

export const USER_SESSION_COOKIE = 'meshpilot_session';
export const ADMIN_SESSION_COOKIE = 'meshpilot_admin_session';
export const CSRF_COOKIE = 'meshpilot_csrf';

export function getConfiguredAllowedOrigins(): Set<string> {
  const allowed = new Set<string>();
  const rawList = [process.env.CORS_ALLOWED_ORIGINS, process.env.APP_URL]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .join(',');
  for (const item of rawList.split(',')) {
    const trimmed = item.trim().replace(/\/+$/, '');
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        allowed.add(parsed.origin);
      }
    } catch {
      // Ignore malformed origin entries
    }
  }
  return allowed;
}

export interface ServerAuthAccount {
  uid: string;
  email: string;
  displayName: string;
  passwordHash: string | null;
  emailVerified: boolean;
  verificationTokenHash?: string | null;
  verificationExpiresAt?: string | null;
  status: AccountStatus;
  provider: 'password' | 'google';
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
  passwordUpdatedAt?: string;
}

export interface ServerSessionRecord {
  sid: string;
  uid: string;
  email: string;
  displayName: string;
  portal: 'user' | 'admin';
  role: 'user' | AdminRole;
  provider: 'password' | 'google';
  rememberMe: boolean;
  createdAt: string;
  expiresAt: string;
  lastActiveAt: string;
  revoked: boolean;
  ip: string;
  userAgent: string;
}

export interface PasswordResetRecord {
  tokenHash: string;
  uid: string;
  email: string;
  portal: 'user' | 'admin';
  expiresAt: string;
  used: boolean;
  createdAt: string;
}

interface PersistedAuthState {
  accounts: Record<string, ServerAuthAccount>;
  sessions: Record<string, ServerSessionRecord>;
  revokedSessionIds: string[];
  passwordResets: Record<string, PasswordResetRecord>;
  loginActivityLogs: LoginActivityLogEntry[];
  cookieScans: Record<string, ScanRecord[]>;
  cookieReports: Record<string, ReportRecord[]>;
}

function createEmptyAuthState(): PersistedAuthState {
  return {
    accounts: {},
    sessions: {},
    revokedSessionIds: [],
    passwordResets: {},
    loginActivityLogs: [],
    cookieScans: {},
    cookieReports: {},
  };
}

function loadAuthState(): PersistedAuthState {
  const fallback = createEmptyAuthState();
  try {
    if (!fs.existsSync(AUTH_STATE_PATH)) return fallback;
    const raw = fs.readFileSync(AUTH_STATE_PATH, 'utf8');
    if (!raw.trim()) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedAuthState>;
    return {
      accounts: parsed.accounts && typeof parsed.accounts === 'object' ? parsed.accounts : {},
      sessions: parsed.sessions && typeof parsed.sessions === 'object' ? parsed.sessions : {},
      revokedSessionIds: Array.isArray(parsed.revokedSessionIds)
        ? parsed.revokedSessionIds.slice(-1000)
        : [],
      passwordResets:
        parsed.passwordResets && typeof parsed.passwordResets === 'object' ? parsed.passwordResets : {},
      loginActivityLogs: Array.isArray(parsed.loginActivityLogs)
        ? parsed.loginActivityLogs.slice(0, 1000)
        : [],
      cookieScans:
        parsed.cookieScans && typeof parsed.cookieScans === 'object' ? parsed.cookieScans : {},
      cookieReports:
        parsed.cookieReports && typeof parsed.cookieReports === 'object' ? parsed.cookieReports : {},
    };
  } catch {
    return fallback;
  }
}

const authState: PersistedAuthState = loadAuthState();

export function persistAuthState(): void {
  const tmpPath = `${AUTH_STATE_PATH}.tmp`;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(authState, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
    fs.renameSync(tmpPath, AUTH_STATE_PATH);
  } catch {
    // Keep operating cleanly in memory if filesystem write fails
  }
}

function getUserSigningSecret(): string {
  return (
    process.env.USER_SESSION_SECRET?.trim() ||
    process.env.ADMIN_SESSION_SECRET?.trim() ||
    EPHEMERAL_USER_SECRET
  );
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmailFormat(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 320;
}

export function validatePasswordStrength(password: string): string | null {
  if (typeof password !== 'string' || password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (password.length > 128) {
    return 'Password must not exceed 128 characters.';
  }
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasDigit = /\d/.test(password);
  const hasSpecial = /[^A-Za-z0-9]/.test(password);
  if (!hasUpper || !hasLower || !hasDigit || !hasSpecial) {
    return 'Password must include uppercase, lowercase, number, and special character.';
  }
  return null;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null | undefined): boolean {
  if (!password || !storedHash || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  try {
    const actualBuf = crypto.scryptSync(password, salt, 64);
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    if (actualBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(actualBuf, expectedBuf);
  } catch {
    return false;
  }
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

export function getClientUserAgent(req: Request): string {
  const ua = req.headers['user-agent'];
  return typeof ua === 'string' ? ua.slice(0, 220) : 'unknown';
}

export function appendLoginActivityLog(entry: Omit<LoginActivityLogEntry, 'id' | 'createdAt'>): void {
  const record: LoginActivityLogEntry = {
    id: `log_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    ...entry,
    email: normalizeEmail(entry.email || 'unknown'),
    createdAt: new Date().toISOString(),
  };
  authState.loginActivityLogs.unshift(record);
  if (authState.loginActivityLogs.length > 1000) {
    authState.loginActivityLogs = authState.loginActivityLogs.slice(0, 1000);
  }
  persistAuthState();
}

export function getLoginActivityLogs(limit = 250, filterUid?: string): LoginActivityLogEntry[] {
  const clamped = Math.max(1, Math.min(500, limit));
  const list = filterUid
    ? authState.loginActivityLogs.filter((l) => l.uid === filterUid)
    : authState.loginActivityLogs;
  return list.slice(0, clamped);
}

// --- Brute Force Lockout & Rate Limiting ---
const authFailedAttempts = new Map<string, { count: number; lockedUntil: number }>();

export function checkAuthLockout(portal: 'user' | 'admin', email: string): string | null {
  const key = `${portal}:${normalizeEmail(email)}`;
  const rec = authFailedAttempts.get(key);
  if (!rec) return null;
  if (rec.lockedUntil > Date.now()) {
    const secs = Math.ceil((rec.lockedUntil - Date.now()) / 1000);
    return `Too many failed login attempts. Account temporarily locked for ${secs}s.`;
  }
  if (rec.lockedUntil !== 0 && rec.lockedUntil <= Date.now()) {
    authFailedAttempts.delete(key);
  }
  return null;
}

export function recordAuthFailure(portal: 'user' | 'admin', email: string): void {
  const key = `${portal}:${normalizeEmail(email)}`;
  const maxAllowed = Math.max(3, getRuntimeState().settings.maxFailedLogins || 5);
  const curr = authFailedAttempts.get(key) ?? { count: 0, lockedUntil: 0 };
  const next = curr.count + 1;
  authFailedAttempts.set(key, {
    count: next,
    lockedUntil: next >= maxAllowed ? Date.now() + 15 * 60 * 1000 : 0,
  });
}

export function clearAuthFailures(portal: 'user' | 'admin', email: string): void {
  authFailedAttempts.delete(`${portal}:${normalizeEmail(email)}`);
}

// --- Account Lookup & Synchronization (Zero Duplicates) ---
export function findAccountByEmail(email: string): ServerAuthAccount | null {
  const norm = normalizeEmail(email);
  return (
    Object.values(authState.accounts).find((acc) => normalizeEmail(acc.email) === norm) ?? null
  );
}

export function findAccountByUid(uid: string): ServerAuthAccount | null {
  return authState.accounts[uid] ?? null;
}

export function getAllAuthAccounts(): ServerAuthAccount[] {
  return Object.values(authState.accounts);
}

export function getEffectiveAccountStatus(uid: string, account?: ServerAuthAccount | null): AccountStatus {
  if (isUserDisabled(uid) || account?.status === 'disabled') return 'disabled';
  if (isUserSuspended(uid) || account?.status === 'suspended') return 'suspended';
  const op = getUserOperationalStatus(uid);
  return op;
}

export function upsertGoogleAccount(params: {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
}): ServerAuthAccount {
  const normEmail = normalizeEmail(params.email);
  const existingByUid = authState.accounts[params.uid];
  const existingByEmail = findAccountByEmail(normEmail);
  const now = new Date().toISOString();

  // Merge safely if an account existed for the same verified email under a local uid
  const target = existingByUid || existingByEmail;
  if (target) {
    target.email = normEmail;
    target.displayName = params.displayName || target.displayName;
    target.emailVerified = target.emailVerified || params.emailVerified;
    target.lastLoginAt = now;
    target.updatedAt = now;
    if (target.uid !== params.uid && !existingByUid) {
      // Keep alias reference clean without duplicating rows
      delete authState.accounts[target.uid];
      target.uid = params.uid;
      authState.accounts[params.uid] = target;
    }
    persistAuthState();
    return target;
  }

  const created: ServerAuthAccount = {
    uid: params.uid,
    email: normEmail,
    displayName: params.displayName || normEmail.split('@')[0],
    passwordHash: null,
    emailVerified: params.emailVerified,
    status: getUserOperationalStatus(params.uid),
    provider: 'google',
    createdAt: now,
    updatedAt: now,
    lastLoginAt: now,
  };
  authState.accounts[params.uid] = created;
  persistAuthState();
  return created;
}

export function createPasswordAccount(params: {
  email: string;
  displayName: string;
  password: string;
  requireEmailVerification: boolean;
}): { account: ServerAuthAccount; rawVerificationToken: string | null } {
  const normEmail = normalizeEmail(params.email);
  const now = new Date().toISOString();
  const uid = `usr_${crypto.randomBytes(12).toString('hex')}`;
  const rawVerificationToken = params.requireEmailVerification
    ? crypto.randomBytes(32).toString('hex')
    : null;

  const account: ServerAuthAccount = {
    uid,
    email: normEmail,
    displayName: params.displayName.trim() || normEmail.split('@')[0],
    passwordHash: hashPassword(params.password),
    emailVerified: !params.requireEmailVerification,
    verificationTokenHash: rawVerificationToken ? hashToken(rawVerificationToken) : null,
    verificationExpiresAt: rawVerificationToken
      ? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
      : null,
    status: 'active',
    provider: 'password',
    createdAt: now,
    updatedAt: now,
    passwordUpdatedAt: now,
  };
  authState.accounts[uid] = account;
  persistAuthState();
  return { account, rawVerificationToken };
}

export function updateAccountStatus(uid: string, status: AccountStatus): void {
  const acc = authState.accounts[uid];
  if (acc) {
    acc.status = status;
    acc.updatedAt = new Date().toISOString();
    if (status !== 'active') {
      revokeAllSessionsForUid(uid);
    }
    persistAuthState();
  }
}

export function verifyEmailByToken(rawToken: string): { ok: boolean; email?: string; error?: string } {
  if (!rawToken || rawToken.length < 16) {
    return { ok: false, error: 'Invalid verification token.' };
  }
  const tokenHash = hashToken(rawToken.trim());
  const account = Object.values(authState.accounts).find(
    (acc) => acc.verificationTokenHash === tokenHash
  );
  if (!account) {
    return { ok: false, error: 'Verification link is invalid or has already been used.' };
  }
  if (account.verificationExpiresAt && Date.parse(account.verificationExpiresAt) < Date.now()) {
    return { ok: false, error: 'Verification link has expired. Please request a new one.' };
  }
  account.emailVerified = true;
  account.verificationTokenHash = null;
  account.verificationExpiresAt = null;
  account.updatedAt = new Date().toISOString();
  persistAuthState();
  return { ok: true, email: account.email };
}

export function issueNewVerificationToken(email: string): {
  account: ServerAuthAccount;
  rawToken: string;
} | null {
  const acc = findAccountByEmail(email);
  if (!acc) return null;
  const rawToken = crypto.randomBytes(32).toString('hex');
  acc.verificationTokenHash = hashToken(rawToken);
  acc.verificationExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  acc.updatedAt = new Date().toISOString();
  persistAuthState();
  return { account: acc, rawToken };
}

// --- Cookie Parsing & Secure Emission ---
export function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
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

function isSecureRequest(req: Request): boolean {
  const rawProto = req.headers['x-forwarded-proto'];
  const protoStr = Array.isArray(rawProto) ? rawProto[0] : rawProto;
  if (typeof protoStr === 'string' && protoStr.split(',')[0].trim().toLowerCase() === 'https') {
    return true;
  }
  return Boolean(req.secure);
}

function formatSetCookie(
  name: string,
  value: string,
  opts: {
    httpOnly: boolean;
    secure: boolean;
    maxAgeSeconds?: number;
  }
): string {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/'];
  if (typeof opts.maxAgeSeconds === 'number') {
    parts.push(`Max-Age=${Math.max(0, Math.floor(opts.maxAgeSeconds))}`);
  }
  if (opts.httpOnly) {
    parts.push('HttpOnly');
  }
  if (opts.secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

export function setAuthCookies(
  req: Request,
  res: Response,
  params: {
    cookieName: string;
    token: string;
    csrfToken: string;
    maxAgeSeconds?: number;
  }
): void {
  const secure = isSecureRequest(req);
  res.append(
    'Set-Cookie',
    formatSetCookie(params.cookieName, params.token, {
      httpOnly: true,
      secure,
      maxAgeSeconds: params.maxAgeSeconds,
    })
  );
  res.append(
    'Set-Cookie',
    formatSetCookie(CSRF_COOKIE, params.csrfToken, {
      httpOnly: false,
      secure,
      maxAgeSeconds: params.maxAgeSeconds,
    })
  );
}

export function clearAuthCookies(req: Request, res: Response, cookieNames: string[]): void {
  const secure = isSecureRequest(req);
  for (const name of cookieNames) {
    res.append(
      'Set-Cookie',
      formatSetCookie(name, '', {
        httpOnly: name !== CSRF_COOKIE,
        secure,
        maxAgeSeconds: 0,
      })
    );
  }
}

// --- Session Creation, Signing, Verification, & Revocation ---
interface SignedSessionClaims {
  sid: string;
  uid: string;
  portal: 'user' | 'admin';
  email: string;
  displayName: string;
  role: 'user' | AdminRole;
  provider: 'password' | 'google';
  rememberMe: boolean;
  createdAt: string;
  exp: number;
}

function signSessionToken(claims: SignedSessionClaims): string {
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getUserSigningSecret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifySignedToken(
  token: string,
  expectedPortal: 'user' | 'admin'
): SignedSessionClaims | null {
  if (!token || !token.includes('.')) return null;
  try {
    const [payload, sig] = token.split('.');
    if (!payload || !sig) return null;

    const expectedSig = crypto
      .createHmac('sha256', getUserSigningSecret())
      .update(payload)
      .digest('base64url');

    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }

    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as SignedSessionClaims;
    if (!parsed.sid || !parsed.uid || parsed.portal !== expectedPortal || !parsed.exp) {
      return null;
    }
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function createServerSession(params: {
  uid: string;
  email: string;
  displayName: string;
  portal: 'user' | 'admin';
  role: 'user' | AdminRole;
  provider: 'password' | 'google';
  rememberMe: boolean;
  req: Request;
}): {
  session: ServerSessionRecord;
  cookieToken: string;
  csrfToken: string;
  maxAgeSeconds?: number;
} {
  const settings = getRuntimeState().settings;
  const baseMinutes = Math.max(5, Math.min(1440, settings.sessionTimeoutMinutes || 120));
  const durationSeconds = params.rememberMe
    ? params.portal === 'admin'
      ? 24 * 60 * 60
      : 14 * 24 * 60 * 60
    : baseMinutes * 60;

  const nowMs = Date.now();
  const expSec = Math.floor((nowMs + durationSeconds * 1000) / 1000);
  const sid = `sid_${crypto.randomBytes(16).toString('hex')}`;
  const normalizedEmail = normalizeEmail(params.email);
  const createdAt = new Date(nowMs).toISOString();

  const session: ServerSessionRecord = {
    sid,
    uid: params.uid,
    email: normalizedEmail,
    displayName: params.displayName,
    portal: params.portal,
    role: params.role,
    provider: params.provider,
    rememberMe: params.rememberMe,
    createdAt,
    expiresAt: new Date(expSec * 1000).toISOString(),
    lastActiveAt: createdAt,
    revoked: false,
    ip: getClientIp(params.req),
    userAgent: getClientUserAgent(params.req),
  };

  authState.sessions[sid] = session;

  // Prune old expired/revoked sessions to keep state bounded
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
      exp: expSec,
    }),
    csrfToken: crypto.randomBytes(24).toString('hex'),
    maxAgeSeconds: params.rememberMe ? durationSeconds : undefined,
  };
}

export function resolveSessionFromCookie(
  req: Request,
  portal: 'user' | 'admin'
): { session: ServerSessionRecord; expired: boolean } | null {
  const cookies = parseCookies(req);
  const cookieName = portal === 'admin' ? ADMIN_SESSION_COOKIE : USER_SESSION_COOKIE;
  const rawToken = cookies[cookieName];
  if (!rawToken) return null;

  const parsed = verifySignedToken(rawToken, portal);
  if (!parsed) {
    return { session: null as unknown as ServerSessionRecord, expired: true };
  }

  if (authState.revokedSessionIds.includes(parsed.sid)) {
    return { session: null as unknown as ServerSessionRecord, expired: true };
  }

  const stored = authState.sessions[parsed.sid];
  if (stored) {
    if (stored.revoked || Date.parse(stored.expiresAt) <= Date.now()) {
      return { session: null as unknown as ServerSessionRecord, expired: true };
    }
    return { session: stored, expired: false };
  }

  // On Vercel multi-instance serverless or when persistent HMAC secrets are configured,
  // verify the HMAC-signed token claims directly so cold starts / separate instances keep continuity.
  const hasStatelessSecret = Boolean(
    process.env.VERCEL ||
      process.env.USER_SESSION_SECRET?.trim() ||
      process.env.ADMIN_SESSION_SECRET?.trim()
  );
  if (hasStatelessSecret && parsed.email) {
    const reconstructed: ServerSessionRecord = {
      sid: parsed.sid,
      uid: parsed.uid,
      email: normalizeEmail(parsed.email),
      displayName: parsed.displayName || parsed.email.split('@')[0],
      portal: parsed.portal,
      role: parsed.role || (parsed.portal === 'admin' ? 'admin' : 'user'),
      provider: parsed.provider || 'password',
      rememberMe: Boolean(parsed.rememberMe),
      createdAt: parsed.createdAt || new Date().toISOString(),
      expiresAt: new Date(parsed.exp * 1000).toISOString(),
      lastActiveAt: new Date().toISOString(),
      revoked: false,
      ip: getClientIp(req),
      userAgent: getClientUserAgent(req),
    };
    return { session: reconstructed, expired: false };
  }

  return { session: null as unknown as ServerSessionRecord, expired: true };
}

export function revokeSessionById(sid: string): void {
  const s = authState.sessions[sid];
  if (s) {
    s.revoked = true;
  }
  if (!authState.revokedSessionIds.includes(sid)) {
    authState.revokedSessionIds.push(sid);
    if (authState.revokedSessionIds.length > 1000) {
      authState.revokedSessionIds = authState.revokedSessionIds.slice(-1000);
    }
  }
  persistAuthState();
}

export function revokeAllSessionsForUid(uid: string, portal?: 'user' | 'admin'): void {
  let changed = false;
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
    if (authState.revokedSessionIds.length > 1000) {
      authState.revokedSessionIds = authState.revokedSessionIds.slice(-1000);
    }
    persistAuthState();
  }
}

export function toAuthSessionUser(session: ServerSessionRecord, acc?: ServerAuthAccount | null): AuthSessionUser {
  const status = getEffectiveAccountStatus(session.uid, acc);
  return {
    uid: session.uid,
    email: session.email,
    displayName: acc?.displayName || session.displayName,
    role: session.role,
    provider: session.provider,
    emailVerified: acc?.emailVerified ?? true,
    status,
    expiresAt: session.expiresAt,
  };
}

// --- CSRF Protection for Cookie-Authenticated Mutations ---
export function verifyCsrfMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }
  // Requests carrying an explicit Bearer token are immune to passive CSRF
  if (req.headers.authorization?.startsWith('Bearer ')) {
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
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').toString().split(',')[0].trim();
  const allowedOrigins = getConfiguredAllowedOrigins();
  if (origin && host) {
    try {
      const originUrl = new URL(origin);
      const isSameHost = originUrl.host === host;
      const isAllowedCorsOrigin = allowedOrigins.has(originUrl.origin);
      if (!isSameHost && !isAllowedCorsOrigin) {
        res.status(403).json({ ok: false, error: 'Cross-site request blocked by CSRF protection.' });
        return;
      }
    } catch {
      res.status(403).json({ ok: false, error: 'Invalid request origin.' });
      return;
    }
  }

  const csrfCookie = cookies[CSRF_COOKIE];
  const csrfHeader = typeof req.headers['x-csrf-token'] === 'string' ? req.headers['x-csrf-token'].trim() : '';
  const requestedWith = req.headers['x-requested-with'];

  if (csrfCookie && csrfHeader && csrfCookie === csrfHeader) {
    next();
    return;
  }
  if (requestedWith === 'MeshPilot') {
    next();
    return;
  }

  res.status(403).json({ ok: false, error: 'CSRF validation token missing or invalid.' });
}

// --- Password Reset Token Management ---
export function createPasswordResetRequest(params: {
  email: string;
  portal: 'user' | 'admin';
}): {
  matched: boolean;
  uid?: string;
  email?: string;
  rawToken?: string;
  expiresAt?: string;
} {
  const normEmail = normalizeEmail(params.email);

  if (params.portal === 'admin') {
    const acc = findAccountByEmail(normEmail);
    const adminRec = resolveAdminRoleRecord(acc?.uid || `lookup:${normEmail}`, normEmail);
    if (!adminRec || adminRec.status !== 'active') {
      return { matched: false };
    }
    const uid = adminRec.uid.startsWith('lookup:') && acc ? acc.uid : adminRec.uid;
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    authState.passwordResets[tokenHash] = {
      tokenHash,
      uid,
      email: normEmail,
      portal: 'admin',
      expiresAt,
      used: false,
      createdAt: new Date().toISOString(),
    };
    persistAuthState();
    return { matched: true, uid, email: normEmail, rawToken, expiresAt };
  }

  const acc = findAccountByEmail(normEmail);
  if (!acc || getEffectiveAccountStatus(acc.uid, acc) !== 'active') {
    return { matched: false };
  }
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  authState.passwordResets[tokenHash] = {
    tokenHash,
    uid: acc.uid,
    email: normEmail,
    portal: 'user',
    expiresAt,
    used: false,
    createdAt: new Date().toISOString(),
  };
  persistAuthState();
  return { matched: true, uid: acc.uid, email: normEmail, rawToken, expiresAt };
}

export function consumePasswordResetToken(params: {
  rawToken: string;
  newPassword: string;
  confirmPassword: string;
  portal: 'user' | 'admin';
}): { ok: boolean; statusCode: number; error?: string; email?: string; uid?: string } {
  const token = (params.rawToken || '').trim();
  if (!token || token.length < 16) {
    return { ok: false, statusCode: 400, error: 'Valid recovery token is required.' };
  }
  if (params.newPassword !== params.confirmPassword) {
    return { ok: false, statusCode: 400, error: 'Password confirmation does not match.' };
  }
  const strengthErr = validatePasswordStrength(params.newPassword);
  if (strengthErr) {
    return { ok: false, statusCode: 400, error: strengthErr };
  }

  const tokenHash = hashToken(token);
  const rec = authState.passwordResets[tokenHash];
  if (!rec || rec.portal !== params.portal) {
    return { ok: false, statusCode: 400, error: 'Password recovery token is invalid.' };
  }
  if (rec.used) {
    return { ok: false, statusCode: 400, error: 'Password recovery token has already been used.' };
  }
  if (Date.parse(rec.expiresAt) < Date.now()) {
    return { ok: false, statusCode: 400, error: 'Password recovery token has expired.' };
  }

  const now = new Date().toISOString();
  let acc = findAccountByUid(rec.uid) || findAccountByEmail(rec.email);
  if (!acc) {
    // Provision credential record cleanly for an invited/root admin setting a password via recovery
    const newUid = rec.uid.startsWith('lookup:')
      ? `adm_${crypto.randomBytes(10).toString('hex')}`
      : rec.uid;
    acc = {
      uid: newUid,
      email: rec.email,
      displayName: rec.email === ROOT_SUPER_ADMIN_EMAIL ? 'Root Super Admin' : rec.email.split('@')[0],
      passwordHash: hashPassword(params.newPassword),
      emailVerified: true,
      status: 'active',
      provider: 'password',
      createdAt: now,
      updatedAt: now,
      passwordUpdatedAt: now,
    };
    authState.accounts[newUid] = acc;
  } else {
    acc.passwordHash = hashPassword(params.newPassword);
    acc.passwordUpdatedAt = now;
    acc.updatedAt = now;
  }

  rec.used = true;
  // Invalidate all active sessions for security after password change
  revokeAllSessionsForUid(acc.uid);
  revokeAllSessionsForUid(rec.uid);
  persistAuthState();

  return { ok: true, statusCode: 200, email: rec.email, uid: acc.uid };
}

// --- Transactional Email Delivery (Resend HTTPS API when configured) ---
export async function sendTransactionalAuthEmail(params: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<{ delivered: boolean; configured: boolean }> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    return { delivered: false, configured: false };
  }
  const from =
    process.env.RESEND_FROM_EMAIL?.trim() || 'MeshPilot Security <security@meshpilot.io>';

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        from,
        to: [params.to],
        subject: params.subject,
        text: params.text,
        html: params.html,
      }),
    });
    if (!res.ok) {
      logger.warn('Resend email delivery failed', { status: res.status });
      return { delivered: false, configured: true };
    }
    return { delivered: true, configured: true };
  } catch (err) {
    logger.warn('Email delivery request failed', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return { delivered: false, configured: true };
  }
}

// --- Cookie-Session Workspace Persistence Bridge (for Email/Password accounts without Firebase client auth) ---
export function getCookieUserWorkspace(uid: string): {
  scans: ScanRecord[];
  reports: ReportRecord[];
} {
  return {
    scans: authState.cookieScans[uid] ?? [],
    reports: authState.cookieReports[uid] ?? [],
  };
}

export function saveCookieUserScan(uid: string, scan: ScanRecord): void {
  const existing = authState.cookieScans[uid] ?? [];
  authState.cookieScans[uid] = [scan, ...existing.filter((s) => s.id !== scan.id)].slice(0, 150);
  persistAuthState();
}

export function deleteCookieUserScan(uid: string, scanId: string): void {
  const existing = authState.cookieScans[uid] ?? [];
  authState.cookieScans[uid] = existing.filter((s) => s.id !== scanId);
  persistAuthState();
}

export function saveCookieUserReport(uid: string, report: ReportRecord): void {
  const existing = authState.cookieReports[uid] ?? [];
  authState.cookieReports[uid] = [report, ...existing.filter((r) => r.id !== report.id)].slice(0, 150);
  persistAuthState();
}

export function deleteCookieUserReport(uid: string, reportId: string): void {
  const existing = authState.cookieReports[uid] ?? [];
  authState.cookieReports[uid] = existing.filter((r) => r.id !== reportId);
  persistAuthState();
}
