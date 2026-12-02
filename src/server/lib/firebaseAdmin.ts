import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Auth, DecodedIdToken } from 'firebase-admin/auth';
import { logger } from './logger.ts';

function resolveFirebaseProjectId(): string | undefined {
  const envProjectId =
    process.env.FIREBASE_PROJECT_ID?.trim() ||
    process.env.GOOGLE_CLOUD_PROJECT?.trim() ||
    process.env.GCLOUD_PROJECT?.trim();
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

  return undefined;
}

let cachedAuth: Auth | null = null;

export async function getFirebaseAdminAuth(): Promise<Auth> {
  if (cachedAuth) return cachedAuth;
  const [{ getApp, getApps, initializeApp }, { getAuth }] = await Promise.all([
    import('firebase-admin/app'),
    import('firebase-admin/auth'),
  ]);
  const projectId = resolveFirebaseProjectId();
  const app = getApps().length
    ? getApp()
    : projectId
      ? initializeApp({ projectId })
      : initializeApp();
  cachedAuth = getAuth(app);
  return cachedAuth;
}

export async function verifyFirebaseIdToken(token: string): Promise<DecodedIdToken> {
  try {
    const auth = await getFirebaseAdminAuth();
    return await auth.verifyIdToken(token);
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    logger.warn('Firebase ID token verification failed', {
      errorCode: code || 'unknown',
      errorType: err instanceof Error ? err.name : typeof err,
      errorMessage: err instanceof Error ? err.message : String(err),
    });
    throw err;
  }
}
