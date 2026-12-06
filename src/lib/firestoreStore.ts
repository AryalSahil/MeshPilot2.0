import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  deleteCookieReport,
  deleteCookieScan,
  saveCookieReport,
  saveCookieScan,
} from './authApiClient.ts';
import { auth, db, handleFirestoreError, OperationType } from './firebase.ts';

const cookieWorkspaceListeners = new Set<() => void>();

export function subscribeCookieWorkspaceRefresh(listener: () => void): () => void {
  cookieWorkspaceListeners.add(listener);
  return () => {
    cookieWorkspaceListeners.delete(listener);
  };
}

export function notifyCookieWorkspaceRefresh(): void {
  for (const listener of cookieWorkspaceListeners) {
    try {
      listener();
    } catch {
      // ignore listener errors
    }
  }
}
import type {
  ApiUsageSummary,
  AuthorizedTarget,
  ReportFormat,
  ReportRecord,
  ReportSnapshotPayload,
  ReportStatus,
  ScanExecutionResponse,
  ScanRecord,
  ScanToolId,
} from '../shared/types.ts';

function generateSafeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${Date.now()}_${rand}`;
}

function truncate(val: string, maxLen: number): string {
  if (val.length <= maxLen) return val;
  return val.slice(0, maxLen);
}

/**
 * Recursively strips `undefined` values so Firestore setDoc never rejects nested maps.
 */
function sanitizeForFirestore(value: unknown): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    if (typeof value === 'number' && !Number.isFinite(value)) return null;
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 250).map((item) => sanitizeForFirestore(item));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = sanitizeForFirestore(v);
      }
    }
    return out;
  }
  return String(value);
}

export function timestampToMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'string') return Date.parse(ts) || 0;
  if (typeof ts === 'object') {
    const maybe = ts as { toMillis?: () => number; seconds?: number };
    if (typeof maybe.toMillis === 'function') return maybe.toMillis();
    if (typeof maybe.seconds === 'number') return maybe.seconds * 1000;
  }
  return 0;
}

export async function syncUserProfile(user: User): Promise<void> {
  if (!user.emailVerified || !auth.currentUser) return;
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const existing = await getDoc(ref);
    const displayName = truncate(user.displayName || user.email?.split('@')[0] || 'Operator', 128);
    const email = truncate(user.email || '', 320);

    if (!existing.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        email,
        displayName,
        ...(user.photoURL ? { photoURL: truncate(user.photoURL, 512) } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingData = existing.data() as Record<string, unknown> | undefined;
      const updatePayload: Record<string, unknown> = {
        email,
        updatedAt: serverTimestamp(),
      };
      if (!existingData?.displayName && displayName) {
        updatePayload.displayName = displayName;
      }
      if (!existingData?.photoURL && user.photoURL) {
        updatePayload.photoURL = truncate(user.photoURL, 512);
      }
      await updateDoc(ref, updatePayload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchOwnFirestoreProfile(uid: string): Promise<{
  displayName?: string;
  photoURL?: string;
  phone?: string;
  companyName?: string;
  jobTitle?: string;
  country?: string;
  timezone?: string;
} | null> {
  if (!auth.currentUser || auth.currentUser.uid !== uid || !auth.currentUser.emailVerified) {
    return null;
  }
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    return {
      displayName: typeof data.displayName === 'string' ? data.displayName : undefined,
      photoURL: typeof data.photoURL === 'string' ? data.photoURL : undefined,
      phone: typeof data.phone === 'string' ? data.phone : undefined,
      companyName: typeof data.companyName === 'string' ? data.companyName : undefined,
      jobTitle: typeof data.jobTitle === 'string' ? data.jobTitle : undefined,
      country: typeof data.country === 'string' ? data.country : undefined,
      timezone: typeof data.timezone === 'string' ? data.timezone : undefined,
    };
  } catch {
    return null;
  }
}

export async function updateOwnFirestoreProfile(
  uid: string,
  patch: {
    displayName?: string;
    photoURL?: string;
    phone?: string;
    companyName?: string;
    jobTitle?: string;
    country?: string;
    timezone?: string;
  }
): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== uid || !auth.currentUser.emailVerified) {
    return;
  }
  const ref = doc(db, 'users', uid);
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (patch.displayName !== undefined) payload.displayName = truncate(patch.displayName.trim(), 128);
  if (patch.photoURL !== undefined) payload.photoURL = truncate(patch.photoURL.trim(), 512);
  if (patch.phone !== undefined) payload.phone = truncate(patch.phone.trim(), 32);
  if (patch.companyName !== undefined) payload.companyName = truncate(patch.companyName.trim(), 120);
  if (patch.jobTitle !== undefined) payload.jobTitle = truncate(patch.jobTitle.trim(), 120);
  if (patch.country !== undefined) payload.country = truncate(patch.country.trim(), 80);
  if (patch.timezone !== undefined) payload.timezone = truncate(patch.timezone.trim(), 64);

  const existing = await getDoc(ref);
  if (!existing.exists()) {
    await setDoc(ref, {
      uid,
      email: truncate(auth.currentUser.email || '', 320),
      displayName: truncate(
        (patch.displayName ?? auth.currentUser.displayName ?? auth.currentUser.email?.split('@')[0]) ||
          'Operator',
        128
      ),
      ...payload,
      createdAt: serverTimestamp(),
    });
  } else {
    await updateDoc(ref, payload);
  }
}

export function subscribeScans(
  uid: string,
  onData: (scans: ScanRecord[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  if (!auth.currentUser) {
    onData([]);
    return () => {};
  }
  const path = 'scans';
  const q = query(collection(db, path), where('userId', '==', uid), limit(150));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: ScanRecord[] = snapshot.docs.map((d) => d.data() as ScanRecord);
      items.sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function saveSuccessfulScan(
  uid: string,
  execution: ScanExecutionResponse
): Promise<string> {
  const id = generateSafeId('scan');
  const path = `scans/${id}`;

  const payload: Record<string, unknown> = {
    id,
    userId: uid,
    tool: execution.tool,
    target: truncate(execution.target, 512),
    status: 'success',
    durationMs: Math.max(0, Math.round(execution.durationMs)),
    creditsUsed: Math.max(0, Number(execution.creditsUsed) || 0),
    findingsCount: Math.max(0, Math.round(execution.findingsCount)),
    summary: truncate(execution.summary, 1000),
    results: sanitizeForFirestore({
      normalized: execution.normalized,
      raw: execution.raw,
    }) as Record<string, unknown>,
    createdAt: serverTimestamp(),
  };

  if (typeof execution.httpStatus === 'number' && Number.isFinite(execution.httpStatus)) {
    payload.httpStatus = Math.max(0, Math.min(999, Math.round(execution.httpStatus)));
  }

  if (!auth.currentUser) {
    await saveCookieScan({
      id,
      userId: uid,
      tool: execution.tool,
      target: truncate(execution.target, 512),
      status: 'success',
      durationMs: Math.max(0, Math.round(execution.durationMs)),
      creditsUsed: Math.max(0, Number(execution.creditsUsed) || 0),
      findingsCount: Math.max(0, Math.round(execution.findingsCount)),
      summary: truncate(execution.summary, 1000),
      ...(typeof execution.httpStatus === 'number' && Number.isFinite(execution.httpStatus)
        ? { httpStatus: Math.max(0, Math.min(999, Math.round(execution.httpStatus))) }
        : {}),
      results: {
        normalized: execution.normalized,
        raw: execution.raw,
      },
      createdAt: new Date().toISOString(),
    });
    notifyCookieWorkspaceRefresh();
    return id;
  }

  try {
    await setDoc(doc(db, 'scans', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  await updateApiUsageCounters(
    uid,
    execution.tool,
    execution.creditsUsed,
    execution.creditsRemaining
  );

  return id;
}

export async function saveFailedScan(
  uid: string,
  tool: ScanToolId,
  target: string,
  durationMs: number,
  errorMessage: string
): Promise<string> {
  const id = generateSafeId('scan');
  const path = `scans/${id}`;
  const cleanTarget = truncate(target.trim() || 'unknown-target', 512);
  const cleanErr = truncate(errorMessage || 'Scan failed', 1000);

  const payload = {
    id,
    userId: uid,
    tool,
    target: cleanTarget,
    status: 'failed',
    durationMs: Math.max(0, Math.round(durationMs)),
    creditsUsed: 0,
    findingsCount: 0,
    summary: truncate(`Failed ${tool} scan for ${cleanTarget}: ${cleanErr}`, 1000),
    errorMessage: cleanErr,
    results: {},
    createdAt: serverTimestamp(),
  };

  if (!auth.currentUser) {
    await saveCookieScan({
      id,
      userId: uid,
      tool,
      target: cleanTarget,
      status: 'failed',
      durationMs: Math.max(0, Math.round(durationMs)),
      creditsUsed: 0,
      findingsCount: 0,
      summary: truncate(`Failed ${tool} scan for ${cleanTarget}: ${cleanErr}`, 1000),
      errorMessage: cleanErr,
      results: {},
      createdAt: new Date().toISOString(),
    });
    notifyCookieWorkspaceRefresh();
    return id;
  }

  try {
    await setDoc(doc(db, 'scans', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  await updateApiUsageCounters(uid, tool, 0, null);
  return id;
}

export async function attachAiAnalysisToScan(scanId: string, analysis: string): Promise<void> {
  if (!auth.currentUser) {
    return;
  }
  const path = `scans/${scanId}`;
  try {
    await updateDoc(doc(db, 'scans', scanId), {
      aiAnalysis: truncate(analysis, 8000),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteScanRecord(scanId: string): Promise<void> {
  if (!auth.currentUser) {
    await deleteCookieScan(scanId);
    notifyCookieWorkspaceRefresh();
    return;
  }
  const path = `scans/${scanId}`;
  try {
    await deleteDoc(doc(db, 'scans', scanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

async function updateApiUsageCounters(
  uid: string,
  lastTool: ScanToolId,
  creditsDelta: number,
  creditsRemaining: number | null
): Promise<void> {
  if (!auth.currentUser || !auth.currentUser.emailVerified) return;
  const path = `apiUsage/${uid}`;
  const ref = doc(db, 'apiUsage', uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        userId: uid,
        totalScans: 1,
        totalCreditsUsed: Math.max(0, creditsDelta),
        ...(creditsRemaining !== null ? { lastCreditsRemaining: Math.max(0, creditsRemaining) } : {}),
        lastTool,
        updatedAt: serverTimestamp(),
      });
    } else {
      const current = snap.data() as ApiUsageSummary;
      await updateDoc(ref, {
        totalScans: (current.totalScans || 0) + 1,
        totalCreditsUsed: (current.totalCreditsUsed || 0) + Math.max(0, creditsDelta),
        ...(creditsRemaining !== null ? { lastCreditsRemaining: Math.max(0, creditsRemaining) } : {}),
        lastTool,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeApiUsage(
  uid: string,
  onData: (usage: ApiUsageSummary | null) => void,
  onError: (err: Error) => void
): Unsubscribe {
  if (!auth.currentUser) {
    onData(null);
    return () => {};
  }
  const path = `apiUsage/${uid}`;
  return onSnapshot(
    doc(db, 'apiUsage', uid),
    (snapshot) => {
      onData(snapshot.exists() ? (snapshot.data() as ApiUsageSummary) : null);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeAuthorizedTargets(
  uid: string,
  onData: (targets: AuthorizedTarget[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  if (!auth.currentUser) {
    onData([]);
    return () => {};
  }
  const path = 'authorizedTargets';
  const q = query(collection(db, path), where('userId', '==', uid), limit(100));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => d.data() as AuthorizedTarget);
      list.sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function addAuthorizedTarget(
  uid: string,
  target: string,
  label: string
): Promise<string> {
  if (!auth.currentUser || !auth.currentUser.emailVerified) {
    throw new Error('Authorized target registry requires a verified Google/Firebase sign-in.');
  }
  const id = generateSafeId('target');
  const path = `authorizedTargets/${id}`;
  try {
    await setDoc(doc(db, 'authorizedTargets', id), {
      id,
      userId: uid,
      target: truncate(target.trim().toLowerCase(), 255),
      label: truncate(label.trim() || target.trim(), 120),
      attestation: true,
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeAuthorizedTarget(targetId: string): Promise<void> {
  if (!auth.currentUser) return;
  const path = `authorizedTargets/${targetId}`;
  try {
    await deleteDoc(doc(db, 'authorizedTargets', targetId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeReports(
  uid: string,
  onData: (reports: ReportRecord[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  if (!auth.currentUser) {
    onData([]);
    return () => {};
  }
  const path = 'reports';
  const q = query(collection(db, path), where('userId', '==', uid), limit(150));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: ReportRecord[] = snapshot.docs.map((d) => d.data() as ReportRecord);
      items.sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function saveReportRecord(
  uid: string,
  params: {
    scanId: string;
    tool: ScanToolId;
    target: string;
    format: ReportFormat;
    status: ReportStatus;
    storageLocation: string;
    overallAssessment: string;
    findingsCount: number;
    fileSizeBytes?: number;
    reportData: ReportSnapshotPayload;
  }
): Promise<string> {
  const id = generateSafeId('rep');
  const path = `reports/${id}`;

  const payload: Record<string, unknown> = {
    id,
    scanId: truncate(params.scanId, 128),
    userId: uid,
    tool: params.tool,
    target: truncate(params.target, 512),
    format: params.format,
    status: params.status,
    storageLocation: truncate(params.storageLocation || `reports/${id}.${params.format}`, 256),
    overallAssessment: truncate(params.overallAssessment || 'Informational', 120),
    findingsCount: Math.max(0, Math.round(params.findingsCount)),
    reportData: sanitizeForFirestore(params.reportData) as Record<string, unknown>,
    createdAt: serverTimestamp(),
  };

  if (typeof params.fileSizeBytes === 'number' && Number.isFinite(params.fileSizeBytes)) {
    payload.fileSizeBytes = Math.max(0, Math.round(params.fileSizeBytes));
  }

  if (!auth.currentUser) {
    await saveCookieReport({
      id,
      scanId: truncate(params.scanId, 128),
      userId: uid,
      tool: params.tool,
      target: truncate(params.target, 512),
      format: params.format,
      status: params.status,
      storageLocation: truncate(params.storageLocation || `reports/${id}.${params.format}`, 256),
      overallAssessment: truncate(params.overallAssessment || 'Informational', 120),
      findingsCount: Math.max(0, Math.round(params.findingsCount)),
      ...(typeof params.fileSizeBytes === 'number' && Number.isFinite(params.fileSizeBytes)
        ? { fileSizeBytes: Math.max(0, Math.round(params.fileSizeBytes)) }
        : {}),
      reportData: params.reportData,
      createdAt: new Date().toISOString(),
    });
    notifyCookieWorkspaceRefresh();
    return id;
  }

  try {
    await setDoc(doc(db, 'reports', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteReportRecord(reportId: string): Promise<void> {
  if (!auth.currentUser) {
    await deleteCookieReport(reportId);
    notifyCookieWorkspaceRefresh();
    return;
  }
  const path = `reports/${reportId}`;
  try {
    await deleteDoc(doc(db, 'reports', reportId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function purgeExpiredReports(
  reports: ReportRecord[],
  olderThanDays: number
): Promise<number> {
  const cutoffMs = Date.now() - Math.max(1, olderThanDays) * 24 * 60 * 60 * 1000;
  const expired = reports.filter((r) => {
    const ms = timestampToMillis(r.createdAt);
    return ms > 0 && ms < cutoffMs;
  });

  let deletedCount = 0;
  for (const item of expired) {
    await deleteReportRecord(item.id);
    deletedCount += 1;
  }
  return deletedCount;
}

