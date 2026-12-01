import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase.ts';
import { timestampToMillis } from './firestoreStore.ts';
import { DEFAULT_PRICING_PLANS } from './publicStore.ts';
import type {
  AdminInviteRecord,
  AdminRole,
  AdminUserRecord,
  AnnouncementRecord,
  ApiUsageSummary,
  AuditLogRecord,
  ContactSubmission,
  CouponCodeRecord,
  CouponRedemptionRecord,
  CustomerProfileRecord,
  MonitoredWebsiteRecord,
  NotificationLogRecord,
  PaymentTransactionRecord,
  PricingPlan,
  ReportRecord,
  ScanRecord,
  ScanToolId,
  SubscriptionStatus,
  SupportTicketRecord,
  SupportTicketReplyRecord,
  SystemSettingsConfig,
  TicketPriority,
  TicketStatus,
  UserSubscriptionRecord,
} from '../shared/types.ts';

function genId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${Date.now()}_${rand}`;
}

function trunc(val: string, max: number): string {
  return val.length <= max ? val : val.slice(0, max);
}

// --- Audit Logging (Append-Only) ---
export async function appendAuditLog(params: {
  actorUid: string;
  actorEmail: string;
  actorRole: AdminRole;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const id = genId('audit');
  const path = `auditLogs/${id}`;
  try {
    await setDoc(doc(db, 'auditLogs', id), {
      id,
      actorUid: params.actorUid,
      actorEmail: trunc(params.actorEmail, 320),
      actorRole: params.actorRole,
      action: trunc(params.action, 80),
      targetType: trunc(params.targetType, 64),
      targetId: trunc(params.targetId, 128),
      summary: trunc(params.summary, 1000),
      ...(params.metadata ? { metadata: params.metadata } : {}),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchAllAuditLogs(limitCount = 250): Promise<AuditLogRecord[]> {
  const path = 'auditLogs';
  try {
    const snap = await getDocs(query(collection(db, path), limit(limitCount)));
    return snap.docs
      .map((d) => d.data() as AuditLogRecord)
      .sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// --- Admin Identity Bootstrap & Invite Claiming ---
export async function ensureAdminFirestoreRecord(user: User): Promise<AdminUserRecord | null> {
  const uid = user.uid;
  const email = (user.email || '').trim().toLowerCase();
  const ref = doc(db, 'adminUsers', uid);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as AdminUserRecord;
      if (data.status === 'active') {
        await updateDoc(ref, {
          lastLoginAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      return data;
    }

    // Root Super Admin self-bootstrap
    if (email === 'sahil265064@gmail.com' && user.emailVerified) {
      const payload = {
        uid,
        email,
        displayName: trunc(user.displayName || 'Super Admin', 128),
        role: 'super_admin' as const,
        status: 'active' as const,
        assignedUserIds: [] as string[],
        twoFactorEnabled: false,
        lastLoginAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, payload);
      return payload as AdminUserRecord;
    }

    // Check if there is a pending verified invite for this email
    const invitesQ = query(collection(db, 'adminInvites'), where('email', '==', email));
    const inviteSnap = await getDocs(invitesQ);
    const pendingDoc = inviteSnap.docs.find((d) => (d.data() as AdminInviteRecord).status === 'pending');
    if (pendingDoc) {
      const invite = pendingDoc.data() as AdminInviteRecord;
      const batch = writeBatch(db);
      const adminPayload = {
        uid,
        email,
        displayName: trunc(user.displayName || invite.displayName || 'Administrator', 128),
        role: invite.role,
        status: 'active' as const,
        assignedUserIds: invite.assignedUserIds || [],
        twoFactorEnabled: false,
        inviteId: invite.id,
        createdByUid: invite.invitedByUid,
        lastLoginAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      batch.set(ref, adminPayload);
      batch.update(doc(db, 'adminInvites', invite.id), {
        status: 'claimed',
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      return adminPayload as AdminUserRecord;
    }

    return null;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `adminUsers/${uid}`);
  }
}

export async function fetchAllAdminUsers(): Promise<AdminUserRecord[]> {
  const path = 'adminUsers';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => d.data() as AdminUserRecord)
      .sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateAdminUserRecord(
  uid: string,
  patch: Partial<Pick<AdminUserRecord, 'displayName' | 'role' | 'status' | 'assignedUserIds' | 'twoFactorEnabled'>>
): Promise<void> {
  const path = `adminUsers/${uid}`;
  try {
    await updateDoc(doc(db, 'adminUsers', uid), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAdminUserRecord(uid: string): Promise<void> {
  const path = `adminUsers/${uid}`;
  try {
    await deleteDoc(doc(db, 'adminUsers', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchAllAdminInvites(): Promise<AdminInviteRecord[]> {
  const path = 'adminInvites';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => d.data() as AdminInviteRecord)
      .sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createAdminInvite(params: {
  email: string;
  displayName: string;
  role: AdminRole;
  assignedUserIds: string[];
  invitedByUid: string;
  invitedByEmail: string;
}): Promise<AdminInviteRecord> {
  const id = genId('inv');
  const path = `adminInvites/${id}`;
  const payload = {
    id,
    email: trunc(params.email.trim().toLowerCase(), 320),
    displayName: trunc(params.displayName.trim() || 'Administrator', 128),
    role: params.role,
    assignedUserIds: params.assignedUserIds.slice(0, 100),
    status: 'pending' as const,
    invitedByUid: params.invitedByUid,
    invitedByEmail: trunc(params.invitedByEmail, 320),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'adminInvites', id), payload);
    return payload as unknown as AdminInviteRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function revokeAdminInvite(inviteId: string): Promise<void> {
  const path = `adminInvites/${inviteId}`;
  try {
    await updateDoc(doc(db, 'adminInvites', inviteId), {
      status: 'revoked',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// --- Customer Users Management ---
export async function fetchAllCustomerProfiles(): Promise<CustomerProfileRecord[]> {
  const path = 'users';
  try {
    const snap = await getDocs(query(collection(db, path), limit(500)));
    return snap.docs
      .map((d) => d.data() as CustomerProfileRecord)
      .sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateCustomerAdminFields(
  uid: string,
  patch: Partial<Pick<CustomerProfileRecord, 'status' | 'internalNotes' | 'assignedAdminId' | 'planId'>>
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCustomerProfileRecord(uid: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    await deleteDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Scans, Reports, API Usage ---
export async function fetchAllScansAdmin(limitCount = 300): Promise<ScanRecord[]> {
  const path = 'scans';
  try {
    const snap = await getDocs(query(collection(db, path), limit(limitCount)));
    return snap.docs
      .map((d) => d.data() as ScanRecord)
      .sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteScanAsAdmin(scanId: string): Promise<void> {
  const path = `scans/${scanId}`;
  try {
    await deleteDoc(doc(db, 'scans', scanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchAllReportsAdmin(limitCount = 300): Promise<ReportRecord[]> {
  const path = 'reports';
  try {
    const snap = await getDocs(query(collection(db, path), limit(limitCount)));
    return snap.docs
      .map((d) => d.data() as ReportRecord)
      .sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteReportAsAdmin(reportId: string): Promise<void> {
  const path = `reports/${reportId}`;
  try {
    await deleteDoc(doc(db, 'reports', reportId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchAllApiUsageSummaries(): Promise<ApiUsageSummary[]> {
  const path = 'apiUsage';
  try {
    const snap = await getDocs(query(collection(db, path), limit(500)));
    return snap.docs.map((d) => d.data() as ApiUsageSummary);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// --- Plans & Pricing ---
export async function fetchAllPlansAdmin(): Promise<PricingPlan[]> {
  const path = 'pricingPlans';
  try {
    const snap = await getDocs(collection(db, path));
    if (snap.empty) return [];
    return snap.docs
      .map((d) => d.data() as PricingPlan)
      .sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function seedCompletePricingPlansAdmin(): Promise<PricingPlan[]> {
  const path = 'pricingPlans';
  const extended: PricingPlan[] = DEFAULT_PRICING_PLANS.map((p, idx) => ({
    ...p,
    description: p.audience,
    reportGenerationLimit: idx === 0 ? 10 : idx === 1 ? 100 : idx === 2 ? 500 : idx === 3 ? 2000 : 10000,
    teamMembersLimit: idx <= 1 ? 1 : idx === 2 ? 3 : idx === 3 ? 10 : 25,
    apiAccessEnabled: idx >= 3,
    status: 'active',
  }));
  try {
    await Promise.all(
      extended.map((p) =>
        setDoc(doc(db, path, p.id), {
          ...p,
          updatedAt: serverTimestamp(),
        })
      )
    );
    return extended;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function savePlanAdmin(plan: PricingPlan): Promise<void> {
  const path = `pricingPlans/${plan.id}`;
  try {
    const payload = {
      ...plan,
      active: plan.status ? plan.status === 'active' : plan.active,
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'pricingPlans', plan.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deletePlanAdmin(planId: string): Promise<void> {
  const path = `pricingPlans/${planId}`;
  try {
    await deleteDoc(doc(db, 'pricingPlans', planId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Subscriptions ---
export async function fetchAllSubscriptionsAdmin(): Promise<UserSubscriptionRecord[]> {
  const path = 'subscriptions';
  try {
    const snap = await getDocs(query(collection(db, path), limit(500)));
    return snap.docs
      .map((d) => d.data() as UserSubscriptionRecord)
      .sort((a, b) => timestampToMillis(b.updatedAt) - timestampToMillis(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertUserSubscriptionAdmin(params: {
  existingId?: string;
  userId: string;
  userEmail: string;
  planId: string;
  planName: string;
  billingCycle: 'monthly' | 'annual' | 'manual';
  status: SubscriptionStatus;
  startDate: string;
  renewalDate: string;
  autoRenew: boolean;
  notes?: string;
  updatedByEmail: string;
}): Promise<string> {
  const id = params.existingId || genId('sub');
  const path = `subscriptions/${id}`;
  try {
    if (params.existingId) {
      await updateDoc(doc(db, 'subscriptions', id), {
        planId: params.planId,
        planName: trunc(params.planName, 64),
        billingCycle: params.billingCycle,
        status: params.status,
        startDate: params.startDate,
        renewalDate: params.renewalDate,
        autoRenew: params.autoRenew,
        ...(params.notes !== undefined ? { notes: trunc(params.notes, 1000) } : {}),
        updatedByEmail: trunc(params.updatedByEmail, 320),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'subscriptions', id), {
        id,
        userId: params.userId,
        userEmail: trunc(params.userEmail, 320),
        planId: params.planId,
        planName: trunc(params.planName, 64),
        billingCycle: params.billingCycle,
        status: params.status,
        startDate: params.startDate,
        renewalDate: params.renewalDate,
        autoRenew: params.autoRenew,
        ...(params.notes ? { notes: trunc(params.notes, 1000) } : {}),
        updatedByEmail: trunc(params.updatedByEmail, 320),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeMySubscription(
  uid: string,
  onData: (sub: UserSubscriptionRecord | null) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'subscriptions'), where('userId', '==', uid), limit(5));
  return onSnapshot(
    q,
    (snap) => {
      if (snap.empty) {
        onData(null);
        return;
      }
      const list = snap.docs
        .map((d) => d.data() as UserSubscriptionRecord)
        .sort((a, b) => timestampToMillis(b.updatedAt) - timestampToMillis(a.updatedAt));
      onData(list[0] ?? null);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'subscriptions');
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

// --- Payment Transactions (Super Admin Read + Refund Metadata Only) ---
export async function fetchAllPaymentsAdmin(): Promise<PaymentTransactionRecord[]> {
  const path = 'paymentTransactions';
  try {
    const snap = await getDocs(query(collection(db, path), limit(500)));
    return snap.docs
      .map((d) => d.data() as PaymentTransactionRecord)
      .sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function recordRefundOnPaymentAdmin(params: {
  txId: string;
  originalAmountInr: number;
  refundAmountInr: number;
  refundReason: string;
}): Promise<void> {
  const path = `paymentTransactions/${params.txId}`;
  const isFull = params.refundAmountInr >= params.originalAmountInr;
  try {
    await updateDoc(doc(db, 'paymentTransactions', params.txId), {
      status: isFull ? 'refunded' : 'partially_refunded',
      refundAmountInr: Math.max(0, Math.min(params.originalAmountInr, params.refundAmountInr)),
      refundReason: trunc(params.refundReason.trim() || 'Admin issued refund', 500),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// --- Monitored Websites ---
export async function fetchAllMonitoredWebsitesAdmin(): Promise<MonitoredWebsiteRecord[]> {
  const path = 'monitoredWebsites';
  try {
    const snap = await getDocs(query(collection(db, path), limit(500)));
    return snap.docs
      .map((d) => d.data() as MonitoredWebsiteRecord)
      .sort((a, b) => timestampToMillis(b.updatedAt) - timestampToMillis(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateMonitoredWebsiteAdmin(
  siteId: string,
  patch: Partial<
    Pick<
      MonitoredWebsiteRecord,
      'label' | 'status' | 'scheduleFrequency' | 'associatedTools' | 'lastScanAt' | 'nextScanAt' | 'lastHealthStatus' | 'lastResponseMs'
    >
  >
): Promise<void> {
  const path = `monitoredWebsites/${siteId}`;
  try {
    await updateDoc(doc(db, 'monitoredWebsites', siteId), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createMonitoredWebsiteRecord(params: {
  userId: string;
  userEmail?: string;
  domain: string;
  label: string;
  scheduleFrequency: 'manual' | 'hourly' | 'daily' | 'weekly';
  associatedTools: ScanToolId[];
}): Promise<string> {
  const id = genId('site');
  const path = `monitoredWebsites/${id}`;
  try {
    await setDoc(doc(db, 'monitoredWebsites', id), {
      id,
      userId: params.userId,
      ...(params.userEmail ? { userEmail: trunc(params.userEmail, 320) } : {}),
      domain: trunc(params.domain.trim().toLowerCase(), 255),
      label: trunc(params.label.trim() || params.domain, 120),
      status: 'active',
      scheduleFrequency: params.scheduleFrequency,
      associatedTools: params.associatedTools.length ? params.associatedTools.slice(0, 8) : ['status', 'tls'],
      lastHealthStatus: 'unknown',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteMonitoredWebsiteRecord(siteId: string): Promise<void> {
  const path = `monitoredWebsites/${siteId}`;
  try {
    await deleteDoc(doc(db, 'monitoredWebsites', siteId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeMyMonitoredWebsites(
  uid: string,
  onData: (sites: MonitoredWebsiteRecord[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'monitoredWebsites'), where('userId', '==', uid), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as MonitoredWebsiteRecord)
        .sort((a, b) => timestampToMillis(b.updatedAt) - timestampToMillis(a.updatedAt));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'monitoredWebsites');
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

// --- Notification Logs ---
export async function fetchAllNotificationLogsAdmin(): Promise<NotificationLogRecord[]> {
  const path = 'notificationLogs';
  try {
    const snap = await getDocs(query(collection(db, path), limit(300)));
    return snap.docs
      .map((d) => d.data() as NotificationLogRecord)
      .sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createNotificationLogAdmin(
  entry: Omit<NotificationLogRecord, 'id' | 'createdAt'>
): Promise<void> {
  const id = genId('notif');
  const path = `notificationLogs/${id}`;
  try {
    await setDoc(doc(db, 'notificationLogs', id), {
      ...entry,
      id,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// --- Support Tickets & Replies ---
export async function createSupportTicket(params: {
  userId: string;
  userEmail: string;
  userName: string;
  subject: string;
  category: SupportTicketRecord['category'];
  priority: TicketPriority;
  description: string;
}): Promise<string> {
  const id = genId('tkt');
  const path = `supportTickets/${id}`;
  try {
    await setDoc(doc(db, 'supportTickets', id), {
      id,
      userId: params.userId,
      userEmail: trunc(params.userEmail, 320),
      userName: trunc(params.userName || 'Customer', 128),
      subject: trunc(params.subject.trim(), 200),
      category: params.category,
      description: trunc(params.description.trim(), 4000),
      status: 'Open',
      priority: params.priority,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeMySupportTickets(
  uid: string,
  onData: (tickets: SupportTicketRecord[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'supportTickets'), where('userId', '==', uid), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as SupportTicketRecord)
        .sort((a, b) => timestampToMillis(b.updatedAt) - timestampToMillis(a.updatedAt));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'supportTickets');
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function fetchAllSupportTicketsAdmin(): Promise<SupportTicketRecord[]> {
  const path = 'supportTickets';
  try {
    const snap = await getDocs(query(collection(db, path), limit(300)));
    return snap.docs
      .map((d) => d.data() as SupportTicketRecord)
      .sort((a, b) => timestampToMillis(b.updatedAt) - timestampToMillis(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateSupportTicketAdmin(
  ticketId: string,
  patch: Partial<
    Pick<
      SupportTicketRecord,
      'status' | 'priority' | 'assignedAdminUid' | 'assignedAdminEmail' | 'internalNotes'
    >
  >
): Promise<void> {
  const path = `supportTickets/${ticketId}`;
  try {
    await updateDoc(doc(db, 'supportTickets', ticketId), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchTicketReplies(
  ticketId: string,
  publicOnly: boolean
): Promise<SupportTicketReplyRecord[]> {
  const path = `supportTickets/${ticketId}/replies`;
  try {
    const colRef = collection(db, 'supportTickets', ticketId, 'replies');
    const q = publicOnly ? query(colRef, where('isInternal', '==', false)) : colRef;
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as SupportTicketReplyRecord)
      .sort((a, b) => timestampToMillis(a.createdAt) - timestampToMillis(b.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addTicketReply(params: {
  ticketId: string;
  authorUid: string;
  authorEmail: string;
  authorName: string;
  authorRole: 'customer' | AdminRole;
  message: string;
  isInternal: boolean;
  nextStatus?: TicketStatus;
}): Promise<void> {
  const replyId = genId('rep');
  const path = `supportTickets/${params.ticketId}/replies/${replyId}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'supportTickets', params.ticketId, 'replies', replyId), {
      id: replyId,
      ticketId: params.ticketId,
      authorUid: params.authorUid,
      authorEmail: trunc(params.authorEmail, 320),
      authorName: trunc(params.authorName || 'User', 128),
      authorRole: params.authorRole,
      message: trunc(params.message.trim(), 4000),
      isInternal: params.isInternal,
      createdAt: serverTimestamp(),
    });
    const ticketPatch: Record<string, unknown> = {
      lastReplyAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (params.nextStatus) {
      ticketPatch.status = params.nextStatus;
    }
    batch.update(doc(db, 'supportTickets', params.ticketId), ticketPatch);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// --- Coupons ---
export async function fetchAllCouponsAdmin(): Promise<CouponCodeRecord[]> {
  const path = 'coupons';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => d.data() as CouponCodeRecord)
      .sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCouponAdmin(
  coupon: Omit<CouponCodeRecord, 'createdAt' | 'updatedAt'> & { isNew?: boolean }
): Promise<void> {
  const path = `coupons/${coupon.id}`;
  try {
    if (coupon.isNew) {
      await setDoc(doc(db, 'coupons', coupon.id), {
        id: coupon.id,
        code: coupon.code.trim().toUpperCase(),
        discountType: coupon.discountType,
        discountValue: coupon.discountValue,
        minPurchaseInr: coupon.minPurchaseInr,
        maxRedemptions: coupon.maxRedemptions,
        redemptionCount: 0,
        applicablePlanIds: coupon.applicablePlanIds,
        expiresAt: coupon.expiresAt,
        active: coupon.active,
        createdByUid: coupon.createdByUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'coupons', coupon.id), {
        discountType: coupon.discountType,
        discountValue: coupon.discountValue,
        minPurchaseInr: coupon.minPurchaseInr,
        maxRedemptions: coupon.maxRedemptions,
        applicablePlanIds: coupon.applicablePlanIds,
        expiresAt: coupon.expiresAt,
        active: coupon.active,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCouponAdmin(couponId: string): Promise<void> {
  const path = `coupons/${couponId}`;
  try {
    await deleteDoc(doc(db, 'coupons', couponId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchCouponRedemptionsAdmin(): Promise<CouponRedemptionRecord[]> {
  const path = 'couponRedemptions';
  try {
    const snap = await getDocs(query(collection(db, path), limit(200)));
    return snap.docs
      .map((d) => d.data() as CouponRedemptionRecord)
      .sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// --- Announcements ---
export async function fetchAllAnnouncementsAdmin(): Promise<AnnouncementRecord[]> {
  const path = 'announcements';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => d.data() as AnnouncementRecord)
      .sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveAnnouncementAdmin(
  ann: Omit<AnnouncementRecord, 'createdAt' | 'updatedAt'> & { isNew?: boolean }
): Promise<void> {
  const path = `announcements/${ann.id}`;
  try {
    if (ann.isNew) {
      await setDoc(doc(db, 'announcements', ann.id), {
        id: ann.id,
        title: trunc(ann.title.trim(), 160),
        message: trunc(ann.message.trim(), 2000),
        severity: ann.severity,
        targetType: ann.targetType,
        targetPlanIds: ann.targetPlanIds,
        targetUserIds: ann.targetUserIds,
        ...(ann.scheduledAt ? { scheduledAt: ann.scheduledAt } : {}),
        ...(ann.expiresAt ? { expiresAt: ann.expiresAt } : {}),
        status: ann.status,
        createdByUid: ann.createdByUid,
        createdByEmail: ann.createdByEmail,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'announcements', ann.id), {
        title: trunc(ann.title.trim(), 160),
        message: trunc(ann.message.trim(), 2000),
        severity: ann.severity,
        targetType: ann.targetType,
        targetPlanIds: ann.targetPlanIds,
        targetUserIds: ann.targetUserIds,
        ...(ann.scheduledAt ? { scheduledAt: ann.scheduledAt } : {}),
        ...(ann.expiresAt ? { expiresAt: ann.expiresAt } : {}),
        status: ann.status,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteAnnouncementAdmin(id: string): Promise<void> {
  const path = `announcements/${id}`;
  try {
    await deleteDoc(doc(db, 'announcements', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribePublishedAnnouncements(
  onData: (items: AnnouncementRecord[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'announcements'), where('status', '==', 'published'), limit(20));
  return onSnapshot(
    q,
    (snap) => {
      const now = Date.now();
      const list = snap.docs
        .map((d) => d.data() as AnnouncementRecord)
        .filter((a) => !a.expiresAt || Date.parse(a.expiresAt) > now)
        .sort((a, b) => timestampToMillis(b.updatedAt) - timestampToMillis(a.updatedAt));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'announcements');
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

// --- Global System Settings in Firestore (Super Admin only) ---
export async function fetchSystemSettingsFirestore(): Promise<SystemSettingsConfig | null> {
  const path = 'systemSettings/global';
  try {
    const snap = await getDoc(doc(db, 'systemSettings', 'global'));
    return snap.exists() ? (snap.data() as SystemSettingsConfig) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveSystemSettingsFirestore(
  config: SystemSettingsConfig
): Promise<void> {
  const path = 'systemSettings/global';
  try {
    await setDoc(doc(db, 'systemSettings', 'global'), {
      ...config,
      id: 'global',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// --- Contact Submissions ---
export async function fetchAllContactSubmissionsAdmin(): Promise<ContactSubmission[]> {
  const path = 'contactSubmissions';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => d.data() as ContactSubmission)
      .sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateContactSubmissionStatusAdmin(
  id: string,
  status: 'new' | 'reviewed'
): Promise<void> {
  const path = `contactSubmissions/${id}`;
  try {
    await updateDoc(doc(db, 'contactSubmissions', id), { status });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
