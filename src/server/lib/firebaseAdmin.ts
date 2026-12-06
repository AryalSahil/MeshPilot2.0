import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Auth, DecodedIdToken } from 'firebase-admin/auth';
import { logger } from './logger.ts';

const DEFAULT_FIREBASE_PROJECT_ID = 'buoyant-sol-mmvz5';
const GOOGLE_SECURE_TOKEN_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: { keys: Record<string, string>; expiresAtMs: number } | null = null;

function resolveFirebaseProjectId(): string {
  const envProjectId =
    process.env.FIREBASE_PROJECT_ID?.trim() ||
    process.env.GOOGLE_CLOUD_PROJECT?.trim() ||
    process.env.GCLOUD_PROJECT?.trim() ||
    process.env.VITE_FIREBASE_PROJECT_ID?.trim();
  if (envProjectId) return envProjectId;

  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(__dirname, '../../../firebase-applet-config.json'),
    path.resolve(__dirname, '../firebase-applet-config.json'),
    path.resolve(__dirname, '../../firebase-applet-config.json'),
  ];

  for (const candidate of candidates) {
    try {
      if (!fs.existsSync(candidate)) continue;
      const raw = fs.readFileSync(candidate, 'utf8');
      const parsed = JSON.parse(raw) as { projectId?: unknown };
      if (typeof parsed.projectId === 'string' && parsed.projectId.trim()) {
        return parsed.projectId.trim();
      }
    } catch {
      // Try next candidate path
    }
  }

  return DEFAULT_FIREBASE_PROJECT_ID;
}

let cachedAuth: Auth | null = null;

export async function getFirebaseAdminAuth(): Promise<Auth> {
  if (cachedAuth) return cachedAuth;
  const [{ getApp, getApps, initializeApp }, { getAuth }] = await Promise.all([
    import('firebase-admin/app'),
    import('firebase-admin/auth'),
  ]);
  const projectId = resolveFirebaseProjectId();
  const app = getApps().length ? getApp() : initializeApp({ projectId });
  cachedAuth = getAuth(app);
  return cachedAuth;
}

function createAuthError(code: string, message: string): Error & { code: string } {
  const err = new Error(message) as Error & { code: string };
  err.code = code;
  return err;
}

async function fetchGoogleSecureTokenCerts(): Promise<Record<string, string>> {
  if (cachedCerts && Date.now() < cachedCerts.expiresAtMs) {
    return cachedCerts.keys;
  }

  let response: globalThis.Response;
  try {
    response = await fetch(GOOGLE_SECURE_TOKEN_CERTS_URL);
  } catch (err) {
    throw createAuthError(
      'auth/network-request-failed',
      err instanceof Error ? `Failed to fetch Google signing certificates: ${err.message}` : 'Failed to fetch Google signing certificates.'
    );
  }

  if (!response.ok) {
    throw createAuthError(
      'auth/network-request-failed',
      `Google signing certificate endpoint returned HTTP ${response.status}.`
    );
  }

  const keys = (await response.json()) as Record<string, string>;
  const cacheControl = response.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Math.min(86400, Number(maxAgeMatch[1]))) : 3600;
  cachedCerts = {
    keys,
    expiresAtMs: Date.now() + maxAgeSec * 1000,
  };
  return keys;
}

async function verifyIdTokenViaGoogleCerts(token: string, projectId: string): Promise<DecodedIdToken> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw createAuthError('auth/argument-error', 'Decoding Firebase ID token failed.');
  }

  const [headerB64, payloadB64, sigB64] = parts;
  let header: { alg?: string; kid?: string };
  let payload: Record<string, unknown>;
  try {
    header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >;
  } catch {
    throw createAuthError('auth/argument-error', 'Decoding Firebase ID token payload failed.');
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw createAuthError('auth/invalid-id-token', 'Unsupported or unsigned Firebase ID token.');
  }

  const certs = await fetchGoogleSecureTokenCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw createAuthError('auth/invalid-id-token', 'Firebase ID token signing key not recognized.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const sigBuf = Buffer.from(sigB64, 'base64url');
  const signatureValid = verifier.verify(certPem, sigBuf);
  if (!signatureValid) {
    throw createAuthError('auth/invalid-id-token', 'Firebase ID token signature verification failed.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const exp = typeof payload.exp === 'number' ? payload.exp : 0;
  const iat = typeof payload.iat === 'number' ? payload.iat : 0;
  const authTime = typeof payload.auth_time === 'number' ? payload.auth_time : iat;
  const aud = typeof payload.aud === 'string' ? payload.aud : '';
  const iss = typeof payload.iss === 'string' ? payload.iss : '';
  const sub = typeof payload.sub === 'string' ? payload.sub : '';

  if (!exp || exp <= nowSec) {
    throw createAuthError('auth/id-token-expired', 'Firebase ID token has expired.');
  }
  if (iat > nowSec + 300 || authTime > nowSec + 300) {
    throw createAuthError('auth/invalid-id-token', 'Firebase ID token issued-at timestamp is invalid.');
  }
  if (aud !== projectId || iss !== `https://securetoken.google.com/${projectId}`) {
    throw createAuthError('auth/invalid-id-token', 'Firebase ID token audience or issuer mismatch.');
  }
  if (!sub || sub.length > 128) {
    throw createAuthError('auth/invalid-id-token', 'Firebase ID token subject is missing.');
  }

  return {
    ...(payload as unknown as DecodedIdToken),
    uid: sub,
    sub,
    aud,
    iss,
    exp,
    iat,
    auth_time: authTime,
  };
}

export async function verifyFirebaseIdToken(token: string): Promise<DecodedIdToken> {
  const cleanToken = typeof token === 'string' ? token.trim() : '';
  if (!cleanToken || cleanToken.split('.').length !== 3) {
    throw createAuthError('auth/argument-error', 'Invalid Firebase ID token format.');
  }

  const projectId = resolveFirebaseProjectId();

  try {
    const auth = await getFirebaseAdminAuth();
    return await auth.verifyIdToken(cleanToken);
  } catch (err) {
    const code = typeof (err as { code?: unknown })?.code === 'string' ? (err as { code: string }).code : '';
    if (code.startsWith('auth/')) {
      logger.warn('Firebase ID token verification rejected', {
        errorCode: code,
        errorType: err instanceof Error ? err.name : typeof err,
      });
      throw err;
    }

    // Fallback to pure Node RSA-SHA256 verification against Google's X.509 certificates
    // when firebase-admin cannot run cleanly in restricted serverless environments.
    logger.warn('firebase-admin verifyIdToken failed with non-auth error; trying X.509 fallback', {
      errorCode: code || 'unknown',
      errorType: err instanceof Error ? err.name : typeof err,
      errorMessage: err instanceof Error ? err.message : String(err),
    });
    return await verifyIdTokenViaGoogleCerts(cleanToken, projectId);
  }
}
