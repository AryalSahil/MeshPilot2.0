import crypto from 'node:crypto';
import type { NextFunction, Response } from 'express';
import type { AuthRequest } from '../middleware/auth.ts';
import type { AdminRole } from '../../shared/types.ts';
import {
  getRuntimeState,
  persistRuntimeState,
  resolveAdminRoleRecord,
  ROOT_SUPER_ADMIN_EMAIL,
} from './runtimeStore.ts';
import { logger } from '../lib/logger.ts';

const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  return process.env.ADMIN_SESSION_SECRET?.trim() || EPHEMERAL_SESSION_SECRET;
}

export interface AdminSessionPayload {
  uid: string;
  email: string;
  role: AdminRole;
  iat: number;
  exp: number;
}

export interface AdminAuthRequest extends AuthRequest {
  adminSession?: AdminSessionPayload;
}

const failedAttempts = new Map<string, { count: number; lockedUntil: number }>();

function checkLockout(uid: string): string | null {
  const rec = failedAttempts.get(uid);
  if (!rec) return null;
  if (rec.lockedUntil > Date.now()) {
    const secs = Math.ceil((rec.lockedUntil - Date.now()) / 1000);
    return `Too many failed administrator authentication attempts. Try again in ${secs}s.`;
  }
  if (rec.lockedUntil !== 0 && rec.lockedUntil <= Date.now()) {
    failedAttempts.delete(uid);
  }
  return null;
}

function recordFailedAttempt(uid: string): void {
  const maxAllowed = Math.max(3, getRuntimeState().settings.maxFailedLogins || 5);
  const curr = failedAttempts.get(uid) ?? { count: 0, lockedUntil: 0 };
  const nextCount = curr.count + 1;
  failedAttempts.set(uid, {
    count: nextCount,
    lockedUntil: nextCount >= maxAllowed ? Date.now() + 10 * 60 * 1000 : 0,
  });
}

function clearFailedAttempts(uid: string): void {
  failedAttempts.delete(uid);
}

export function isPasscodeConfigured(): boolean {
  if (process.env.ADMIN_ACCESS_PASSCODE?.trim()) return true;
  return Boolean(getRuntimeState().passcodeHash);
}

export function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyAdminPasscode(inputPasscode: string): boolean {
  const trimmed = inputPasscode.trim();
  if (!trimmed) return false;

  const envPasscode = process.env.ADMIN_ACCESS_PASSCODE?.trim();
  if (envPasscode) {
    const a = crypto.createHash('sha256').update(trimmed).digest();
    const b = crypto.createHash('sha256').update(envPasscode).digest();
    return crypto.timingSafeEqual(a, b);
  }

  const stored = getRuntimeState().passcodeHash;
  if (!stored || !stored.includes(':')) return false;
  const [salt, expectedHex] = stored.split(':');
  if (!salt || !expectedHex) return false;

  const actualBuf = crypto.scryptSync(trimmed, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function setInitialAdminPasscode(passcode: string): void {
  const state = getRuntimeState();
  if (isPasscodeConfigured()) {
    throw new Error('Admin passcode has already been initialized.');
  }
  if (passcode.trim().length < 8) {
    throw new Error('Initial admin passcode must be at least 8 characters long.');
  }
  state.passcodeHash = hashPasscode(passcode.trim());
  persistRuntimeState();
}

export function rotateAdminPasscode(newPasscode: string): void {
  if (process.env.ADMIN_ACCESS_PASSCODE?.trim()) {
    throw new Error(
      'ADMIN_ACCESS_PASSCODE is managed via server environment secrets and cannot be overwritten at runtime.'
    );
  }
  if (newPasscode.trim().length < 8) {
    throw new Error('Admin passcode must be at least 8 characters long.');
  }
  const state = getRuntimeState();
  state.passcodeHash = hashPasscode(newPasscode.trim());
  persistRuntimeState();
}

// --- RFC 6238 TOTP (HMAC-SHA1, 30s window, Base32) ---
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function computeTotpAt(secretBase32: string, counter: number): string {
  const key = base32Decode(secretBase32);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, '0');
}

export function verifyTotpToken(secretBase32: string, token: string): boolean {
  const clean = token.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(clean)) return false;
  const nowStep = Math.floor(Date.now() / 1000 / 30);
  for (let delta = -1; delta <= 1; delta += 1) {
    const expected = computeTotpAt(secretBase32, nowStep + delta);
    if (crypto.timingSafeEqual(Buffer.from(clean), Buffer.from(expected))) {
      return true;
    }
  }
  return false;
}

export function generateTotpEnrollment(uid: string, email: string): {
  secretBase32: string;
  otpAuthUri: string;
} {
  const secretBase32 = base32Encode(crypto.randomBytes(20));
  const state = getRuntimeState();
  state.totpSecrets[uid] = {
    secretBase32,
    enabled: false,
  };
  persistRuntimeState();
  const label = encodeURIComponent(`MeshPilot Admin:${email}`);
  const issuer = encodeURIComponent('MeshPilot');
  const otpAuthUri = `otpauth://totp/${label}?secret=${secretBase32}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
  return { secretBase32, otpAuthUri };
}

export function confirmTotpEnrollment(uid: string, code: string): boolean {
  const state = getRuntimeState();
  const entry = state.totpSecrets[uid];
  if (!entry) return false;
  if (!verifyTotpToken(entry.secretBase32, code)) return false;
  entry.enabled = true;
  entry.verifiedAt = new Date().toISOString();
  persistRuntimeState();
  return true;
}

export function resetAdminTotp(uid: string): void {
  const state = getRuntimeState();
  delete state.totpSecrets[uid];
  persistRuntimeState();
}

export function isAdminTotpEnabled(uid: string): boolean {
  return Boolean(getRuntimeState().totpSecrets[uid]?.enabled);
}

// --- Session Signing & Verification ---
export function issueAdminSessionToken(payload: {
  uid: string;
  email: string;
  role: AdminRole;
}): { token: string; expiresAt: string } {
  const timeoutMins = Math.max(5, Math.min(1440, getRuntimeState().settings.sessionTimeoutMinutes || 120));
  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + timeoutMins * 60;
  const fullPayload: AdminSessionPayload = {
    uid: payload.uid,
    email: payload.email.toLowerCase(),
    role: payload.role,
    iat,
    exp,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  return {
    token: `${encoded}.${sig}`,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}

export function verifyAdminSessionToken(token: string): AdminSessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as AdminSessionPayload;
    if (!parsed.uid || !parsed.email || !parsed.role || !parsed.exp) return null;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function authenticateAdminLogin(params: {
  uid: string;
  email: string;
  passcode: string;
  setupPasscode?: string;
  totpCode?: string;
  claimedInviteRole?: AdminRole;
}):
  | { ok: true; role: AdminRole; sessionToken: string; expiresAt: string; twoFactorEnabled: boolean }
  | { ok: false; statusCode: number; error: string; requiresTotp?: boolean; needsInitialSetup?: boolean } {
  const { uid, email, passcode, setupPasscode, totpCode, claimedInviteRole } = params;
  const normalizedEmail = email.trim().toLowerCase();

  const lockoutMsg = checkLockout(uid);
  if (lockoutMsg) {
    return { ok: false, statusCode: 429, error: lockoutMsg };
  }

  // Resolve authorized admin identity
  let directoryEntry = resolveAdminRoleRecord(uid, normalizedEmail);
  if (!directoryEntry && claimedInviteRole && normalizedEmail !== ROOT_SUPER_ADMIN_EMAIL) {
    // Allow backend session lookup only if already registered or root Super Admin;
    // newly invited admins are synced by Super Admin or verified invite flow.
    return {
      ok: false,
      statusCode: 403,
      error: 'Administrator privileges have not been provisioned for this account.',
    };
  }

  if (!directoryEntry) {
    recordFailedAttempt(uid);
    return {
      ok: false,
      statusCode: 403,
      error: 'Access denied. This account is not an authorized MeshPilot administrator.',
    };
  }

  if (directoryEntry.status !== 'active') {
    return {
      ok: false,
      statusCode: 403,
      error: 'Administrator account is currently suspended.',
    };
  }

  // First-run passcode initialization allowed strictly for verified Root Super Admin
  if (!isPasscodeConfigured()) {
    if (normalizedEmail !== ROOT_SUPER_ADMIN_EMAIL) {
      return {
        ok: false,
        statusCode: 403,
        error: 'Admin portal passcode must be initialized first by the Root Super Admin.',
      };
    }
    const candidate = (setupPasscode || passcode || '').trim();
    if (candidate.length < 8) {
      return {
        ok: false,
        statusCode: 400,
        needsInitialSetup: true,
        error: 'Set an initial Super Admin passcode (minimum 8 characters) to initialize the portal.',
      };
    }
    setInitialAdminPasscode(candidate);
  } else {
    if (!verifyAdminPasscode(passcode)) {
      recordFailedAttempt(uid);
      logger.warn('Failed admin passcode verification', { uid, email: normalizedEmail });
      return {
        ok: false,
        statusCode: 401,
        error: 'Invalid administrator access passcode.',
      };
    }
  }

  // Enforce TOTP if enabled for this admin or globally required when enrolled
  const totpState = getRuntimeState().totpSecrets[uid];
  if (totpState?.enabled) {
    if (!totpCode || !verifyTotpToken(totpState.secretBase32, totpCode)) {
      recordFailedAttempt(uid);
      return {
        ok: false,
        statusCode: 401,
        requiresTotp: true,
        error: 'Valid 6-digit 2FA authenticator code is required.',
      };
    }
  }

  clearFailedAttempts(uid);
  const { token, expiresAt } = issueAdminSessionToken({
    uid,
    email: normalizedEmail,
    role: directoryEntry.role,
  });

  return {
    ok: true,
    role: directoryEntry.role,
    sessionToken: token,
    expiresAt,
    twoFactorEnabled: Boolean(totpState?.enabled),
  };
}

export function requireAdminRole(allowedRoles: AdminRole[]) {
  return (req: AdminAuthRequest, res: Response, next: NextFunction): void => {
    const firebaseUser = req.user;
    if (!firebaseUser || !firebaseUser.email_verified) {
      res.status(401).json({ ok: false, error: 'Verified Firebase authentication required.' });
      return;
    }

    const sessionHeader = req.headers['x-admin-session'];
    const token = typeof sessionHeader === 'string' ? sessionHeader.trim() : '';
    const session = verifyAdminSessionToken(token);
    if (!session) {
      res.status(401).json({
        ok: false,
        error: 'Valid Admin Portal session required. Please re-authenticate in /admin/login.',
      });
      return;
    }

    if (
      session.uid !== firebaseUser.uid ||
      session.email.toLowerCase() !== (firebaseUser.email || '').toLowerCase()
    ) {
      res.status(403).json({
        ok: false,
        error: 'Admin session identity mismatch.',
      });
      return;
    }

    const activeRecord = resolveAdminRoleRecord(firebaseUser.uid, firebaseUser.email);
    if (!activeRecord || activeRecord.status !== 'active') {
      res.status(403).json({
        ok: false,
        error: 'Administrator privileges revoked or suspended.',
      });
      return;
    }

    if (!allowedRoles.includes(activeRecord.role)) {
      res.status(403).json({
        ok: false,
        error: `Access forbidden for role "${activeRecord.role}". Elevated permissions required.`,
      });
      return;
    }

    req.adminSession = {
      ...session,
      role: activeRecord.role,
    };
    next();
  };
}
