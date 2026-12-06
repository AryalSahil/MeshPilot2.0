import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import { requireAdminRole, type AdminAuthRequest } from '../admin/adminAuth.ts';
import {
  getAllAuthAccounts,
  getEffectiveAccountStatus,
} from '../auth/authService.ts';
import {
  getRuntimeState,
  resolveAdminRoleRecord,
} from '../admin/runtimeStore.ts';
import { getPremiumBadgeInfo } from '../../shared/subscriptionPlans.ts';
import { compareScanRecords } from '../../shared/comparisonEngine.ts';
import type {
  PricingPlan,
  ScanRecord,
  SubscriptionAssignmentHistoryEntry,
  SubscriptionStatus,
} from '../../shared/types.ts';
import {
  SubscriptionPolicyError,
  addMonitoredWebsiteForUser,
  assertHistoricalComparisonAccess,
  assignSubscriptionByAdmin,
  createRazorpayOrderForUser,
  deleteServerPlan,
  ensureUserSubscription,
  getActiveServerPlans,
  getAllServerPlans,
  getOrCreateUsageRecord,
  getRazorpayPublicConfig,
  listMonitoredWebsitesForUser,
  manageCustomerSubscriptionSelfAction,
  removeMonitoredWebsiteForUser,
  resolveEntitlementSnapshot,
  upsertServerPlan,
  verifyRazorpayCheckoutPayment,
} from './subscriptionService.ts';

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function handlePolicyError(err: unknown, res: Response, next: NextFunction): void {
  if (err instanceof SubscriptionPolicyError) {
    res.status(err.statusCode).json({
      ok: false,
      code: err.code,
      error: err.message,
    });
    return;
  }
  next(err);
}

function rejectIfMaintenanceNonAdmin(req: AuthRequest, res: Response): boolean {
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
    error: settings.maintenanceMessage || 'MeshPilot is currently undergoing scheduled maintenance.',
  });
  return true;
}

export function createSubscriptionRouter(): Router {
  const router = express.Router();

  // --- Public Plans Catalog + Safe Razorpay Publishable Status ---
  router.get('/plans', (_req: Request, res: Response) => {
    const plans = getActiveServerPlans();
    const rz = getRazorpayPublicConfig();
    res.json({
      ok: true,
      plans,
      razorpayConfigured: rz.configured,
      razorpayKeyId: rz.keyId,
    });
  });

  // --- Authenticated Customer Entitlement & Subscription Snapshot ---
  router.get('/subscription/me', requireAuth, (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const entitlement = resolveEntitlementSnapshot(req.user!.uid, req.user?.email || '');
      res.json({ ok: true, entitlement });
    } catch (err) {
      handlePolicyError(err, res, next);
    }
  });

  // --- Razorpay Checkout Order Creation (Server-Authoritative Pricing) ---
  router.post(
    '/subscriptions/checkout/order',
    requireAuth,
    async (req: AuthRequest, res: Response, next: NextFunction) => {
      try {
        if (rejectIfMaintenanceNonAdmin(req, res)) return;
        const body = (req.body ?? {}) as Record<string, unknown>;
        const planId = typeof body.planId === 'string' ? body.planId.trim() : '';
        const billingCycle = body.billingCycle === 'annual' ? 'annual' : 'monthly';
        const couponCode = typeof body.couponCode === 'string' ? body.couponCode.trim() : undefined;

        if (!planId) {
          res.status(400).json({ ok: false, error: 'planId is required.' });
          return;
        }

        const result = await createRazorpayOrderForUser({
          uid: req.user!.uid,
          userEmail: req.user?.email || '',
          planId,
          billingCycle,
          couponCode,
        });

        res.status(201).json({
          ok: true,
          order: result.order,
          razorpayKeyId: result.razorpayKeyId,
          amountPaise: result.amountPaise,
        });
      } catch (err) {
        handlePolicyError(err, res, next);
      }
    }
  );

  // --- Razorpay Checkout Payment Signature + Gateway Verification ---
  router.post(
    '/subscriptions/checkout/verify',
    requireAuth,
    async (req: AuthRequest, res: Response, next: NextFunction) => {
      try {
        if (rejectIfMaintenanceNonAdmin(req, res)) return;
        const body = (req.body ?? {}) as Record<string, unknown>;
        // Reject explicit client attempts to spoof planId/status/expiryDate
        if (
          'status' in body ||
          'planId' in body ||
          'expiryDate' in body ||
          'source' in body ||
          'isPremium' in body
        ) {
          res.status(403).json({
            ok: false,
            error: 'Client-supplied subscription plan or status overrides are forbidden.',
          });
          return;
        }

        const orderId =
          typeof body.razorpay_order_id === 'string' ? body.razorpay_order_id.trim() : '';
        const paymentId =
          typeof body.razorpay_payment_id === 'string' ? body.razorpay_payment_id.trim() : '';
        const signature =
          typeof body.razorpay_signature === 'string' ? body.razorpay_signature.trim() : '';

        const result = await verifyRazorpayCheckoutPayment({
          uid: req.user!.uid,
          userEmail: req.user?.email || '',
          orderId,
          paymentId,
          signature,
        });

        const entitlement = resolveEntitlementSnapshot(req.user!.uid, req.user?.email || '');
        res.json({
          ok: true,
          verified: true,
          subscription: result.subscription,
          payment: result.payment,
          invoice: result.invoice,
          entitlement,
        });
      } catch (err) {
        handlePolicyError(err, res, next);
      }
    }
  );

  // --- Customer Self-Service Safe Lifecycle Actions (Cancel / Auto-Renew / Revert to Free) ---
  router.post(
    '/subscriptions/manage',
    requireAuth,
    (req: AuthRequest, res: Response, next: NextFunction) => {
      try {
        if (rejectIfMaintenanceNonAdmin(req, res)) return;
        const body = (req.body ?? {}) as Record<string, unknown>;
        if ('planId' in body || 'status' in body || 'expiryDate' in body || 'source' in body) {
          res.status(403).json({
            ok: false,
            error: 'Direct plan or status modification is prohibited. Complete checkout or contact support.',
          });
          return;
        }

        const action = typeof body.action === 'string' ? body.action.trim() : '';
        if (action !== 'cancel' && action !== 'toggle_auto_renew' && action !== 'revert_to_free') {
          res.status(400).json({
            ok: false,
            error: 'Invalid subscription action. Allowed: cancel, toggle_auto_renew, revert_to_free.',
          });
          return;
        }

        manageCustomerSubscriptionSelfAction({
          uid: req.user!.uid,
          userEmail: req.user?.email || '',
          action,
          autoRenew: typeof body.autoRenew === 'boolean' ? body.autoRenew : undefined,
        });

        const entitlement = resolveEntitlementSnapshot(req.user!.uid, req.user?.email || '');
        res.json({ ok: true, entitlement });
      } catch (err) {
        handlePolicyError(err, res, next);
      }
    }
  );

  // --- Owner / Super Admin Invoice Download ---
  router.get(
    '/subscription/invoices/:invoiceId/download',
    requireAuth,
    (req: AuthRequest, res: Response) => {
      const invoiceId = String(req.params.invoiceId || '').trim();
      const state = getRuntimeState();
      const invoice =
        state.invoices[invoiceId] ??
        Object.values(state.invoices).find((i) => i.invoiceNumber === invoiceId);

      if (!invoice) {
        res.status(404).json({ ok: false, error: 'Invoice not found.' });
        return;
      }

      const adminRec = resolveAdminRoleRecord(req.user!.uid, req.user?.email);
      const isSuperAdmin = Boolean(adminRec && adminRec.status === 'active' && adminRec.role === 'super_admin');
      if (invoice.userId !== req.user!.uid && !isSuperAdmin) {
        res.status(403).json({ ok: false, error: 'Access denied for this invoice.' });
        return;
      }

      if (req.query.format === 'json') {
        res.setHeader('Content-Type', 'application/json');
        res.setHeader(
          'Content-Disposition',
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
        ${
          invoice.discountInr > 0
            ? `<tr><td colspan="3">Coupon Discount (${escapeHtml(invoice.couponCode || '')})</td><td class="right">-INR ${invoice.discountInr}</td></tr>`
            : ''
        }
        <tr class="total">
          <td colspan="3">Total Paid (${escapeHtml(invoice.status.toUpperCase())})</td>
          <td class="right">INR ${invoice.totalInr}</td>
        </tr>
      </tbody>
    </table>
  </div>
</body>
</html>`;

      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${invoice.invoiceNumber}.html"`
      );
      res.send(html);
    }
  );

  // --- Monitored Websites (Backend Quota-Enforced for ALL Auth Modes) ---
  router.get('/user/monitoring/websites', requireAuth, (req: AuthRequest, res: Response) => {
    const entitlement = resolveEntitlementSnapshot(req.user!.uid, req.user?.email || '');
    const websites = listMonitoredWebsitesForUser(req.user!.uid);
    res.json({
      ok: true,
      websites,
      limit: entitlement.features.monitoredWebsitesLimit,
      monitoringEnabled: entitlement.features.monitoringEnabled,
    });
  });

  router.post(
    '/user/monitoring/websites',
    requireAuth,
    (req: AuthRequest, res: Response, next: NextFunction) => {
      try {
        if (rejectIfMaintenanceNonAdmin(req, res)) return;
        const body = (req.body ?? {}) as Record<string, unknown>;
        const domain = typeof body.domain === 'string' ? body.domain : '';
        const label = typeof body.label === 'string' ? body.label : domain;
        const scheduleFrequency =
          body.scheduleFrequency === 'hourly' ||
          body.scheduleFrequency === 'daily' ||
          body.scheduleFrequency === 'weekly' ||
          body.scheduleFrequency === 'manual'
            ? body.scheduleFrequency
            : 'daily';

        const site = addMonitoredWebsiteForUser({
          uid: req.user!.uid,
          userEmail: req.user?.email || '',
          domain,
          label,
          scheduleFrequency,
        });
        res.status(201).json({ ok: true, website: site });
      } catch (err) {
        handlePolicyError(err, res, next);
      }
    }
  );

  router.delete('/user/monitoring/websites/:siteId', requireAuth, (req: AuthRequest, res: Response) => {
    const removed = removeMonitoredWebsiteForUser(req.user!.uid, String(req.params.siteId || ''));
    if (!removed) {
      res.status(404).json({ ok: false, error: 'Monitored website not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // --- Plan-Gated Scan Comparison API ---
  router.post(
    '/scans/compare',
    requireAuth,
    (req: AuthRequest, res: Response, next: NextFunction) => {
      try {
        if (rejectIfMaintenanceNonAdmin(req, res)) return;
        assertHistoricalComparisonAccess(req.user!.uid, req.user?.email);
        const body = (req.body ?? {}) as Record<string, unknown>;
        const previous = body.previous as ScanRecord | undefined;
        const current = body.current as ScanRecord | undefined;
        if (!previous || !current || !previous.tool || !current.tool) {
          res.status(400).json({ ok: false, error: 'Both previous and current scans are required.' });
          return;
        }
        if (
          (previous.userId && previous.userId !== req.user!.uid) ||
          (current.userId && current.userId !== req.user!.uid)
        ) {
          res.status(403).json({ ok: false, error: 'Cannot compare scans outside your account.' });
          return;
        }
        const comparison = compareScanRecords(previous, current);
        res.json({ ok: true, comparison });
      } catch (err) {
        handlePolicyError(err, res, next);
      }
    }
  );

  // --- Admin Subscription Overview, Assignment, and Super Admin Plan Management ---
  router.get(
    '/admin/subscriptions/overview',
    requireAuth,
    requireAdminRole(['super_admin', 'admin', 'support_admin']),
    (req: AdminAuthRequest, res: Response) => {
      const state = getRuntimeState();
      const role = req.adminSession!.role;
      const callerRecord = resolveAdminRoleRecord(req.user!.uid, req.user!.email);
      const assignedSet = new Set(callerRecord?.assignedUserIds ?? []);

      // Ensure every registered auth account has an evaluated subscription entry
      for (const acc of getAllAuthAccounts()) {
        ensureUserSubscription(acc.uid, acc.email);
      }
      // Re-evaluate all existing subscription records (triggers automatic expiry if past expiryDate)
      for (const uid of Object.keys(state.userSubscriptions)) {
        ensureUserSubscription(uid, state.userSubscriptions[uid]?.userEmail || '');
      }

      const plans = getAllServerPlans();
      const planMap = new Map(plans.map((p) => [p.id, p]));

      const allSubs = Object.values(state.userSubscriptions).filter((sub) => {
        if (role === 'admin') {
          return assignedSet.has(sub.userId);
        }
        return true;
      });

      const enrichedSubscriptions = allSubs
        .map((sub) => {
          const plan = planMap.get(sub.planId) ?? null;
          const accStatus = getEffectiveAccountStatus(sub.userId);
          const usage = getOrCreateUsageRecord(sub.userId);
          const badge = getPremiumBadgeInfo({
            subscription: sub,
            plan,
            accountStatus: accStatus,
          });
          return {
            ...sub,
            accountStatus: accStatus,
            badge,
            usage,
          };
        })
        .sort((a, b) => Date.parse(String(b.updatedAt || 0)) - Date.parse(String(a.updatedAt || 0)));

      const verifiedPayments =
        role === 'super_admin'
          ? state.paymentTransactions
          : role === 'admin'
          ? state.paymentTransactions.filter((p) => assignedSet.has(p.userId))
          : [];

      const invoices =
        role === 'super_admin'
          ? Object.values(state.invoices)
          : role === 'admin'
          ? Object.values(state.invoices).filter((i) => assignedSet.has(i.userId))
          : [];

      const assignmentHistory =
        role === 'admin'
          ? state.assignmentHistory.filter((h) => assignedSet.has(h.userId))
          : state.assignmentHistory;

      const statusHistory =
        role === 'admin'
          ? state.statusHistory.filter((h) => assignedSet.has(h.userId))
          : state.statusHistory;

      const totalPaidRevenueInr = verifiedPayments
        .filter((p) => p.status === 'captured' || p.status === 'partially_refunded')
        .reduce((sum, p) => sum + Math.max(0, (p.amountInr || 0) - (p.refundAmountInr || 0)), 0);

      const metrics = {
        totalSubscriptions: allSubs.length,
        freeSubscriptions: allSubs.filter((s) => s.status === 'free').length,
        activePaidSubscriptions: enrichedSubscriptions.filter((s) => Boolean(s.badge)).length,
        expiredSubscriptions: allSubs.filter((s) => s.status === 'expired').length,
        cancelledSubscriptions: allSubs.filter((s) => s.status === 'cancelled').length,
        pendingOrFailedCount: allSubs.filter(
          (s) => s.status === 'pending_payment' || s.status === 'payment_failed'
        ).length,
        suspendedSubscriptions: allSubs.filter((s) => s.status === 'suspended').length,
        manuallyAssignedCount: allSubs.filter((s) => s.source === 'admin_assigned').length,
        verifiedPaymentRevenueInr: totalPaidRevenueInr,
      };

      res.json({
        ok: true,
        metrics,
        plans,
        subscriptions: enrichedSubscriptions,
        payments: verifiedPayments.slice(0, 200),
        invoices: invoices.slice(0, 200),
        assignmentHistory: assignmentHistory.slice(0, 200),
        statusHistory: statusHistory.slice(0, 200),
      });
    }
  );

  router.post(
    '/admin/subscriptions/assign',
    requireAuth,
    requireAdminRole(['super_admin', 'admin']),
    (req: AdminAuthRequest, res: Response, next: NextFunction) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const targetUserId = typeof body.userId === 'string' ? body.userId.trim() : '';
        const targetUserEmail = typeof body.userEmail === 'string' ? body.userEmail.trim() : undefined;
        const planId = typeof body.planId === 'string' ? body.planId.trim() : '';
        const actionType = (
          typeof body.actionType === 'string' ? body.actionType.trim() : 'assign'
        ) as SubscriptionAssignmentHistoryEntry['actionType'];
        const billingCycle =
          body.billingCycle === 'monthly' || body.billingCycle === 'annual' || body.billingCycle === 'manual'
            ? body.billingCycle
            : 'manual';
        const reason = typeof body.reason === 'string' ? body.reason : '';

        if (!targetUserId || !planId) {
          res.status(400).json({ ok: false, error: 'userId and planId are required.' });
          return;
        }

        const result = assignSubscriptionByAdmin({
          actorUid: req.user!.uid,
          actorEmail: req.user!.email || 'admin@meshpilot.io',
          actorRole: req.adminSession!.role as 'super_admin' | 'admin',
          targetUserId,
          targetUserEmail,
          actionType,
          planId,
          billingCycle,
          startDate: typeof body.startDate === 'string' ? body.startDate : undefined,
          expiryDate: typeof body.expiryDate === 'string' ? body.expiryDate : undefined,
          extendDays: typeof body.extendDays === 'number' ? body.extendDays : undefined,
          status: typeof body.status === 'string' ? (body.status as SubscriptionStatus) : undefined,
          autoRenew: typeof body.autoRenew === 'boolean' ? body.autoRenew : undefined,
          reason,
          adminNotes: typeof body.adminNotes === 'string' ? body.adminNotes : undefined,
        });

        const assignedPlan =
          getAllServerPlans().find((p) => p.id === result.subscription.planId) ?? null;
        const badge = getPremiumBadgeInfo({
          subscription: result.subscription,
          plan: assignedPlan,
          accountStatus: getEffectiveAccountStatus(targetUserId),
        });

        res.json({
          ok: true,
          subscription: result.subscription,
          badge,
          assignment: result.assignment,
          assignmentEntry: result.assignment,
        });
      } catch (err) {
        handlePolicyError(err, res, next);
      }
    }
  );

  router.get(
    '/admin/plans',
    requireAuth,
    requireAdminRole(['super_admin', 'admin', 'support_admin']),
    (_req: AdminAuthRequest, res: Response) => {
      res.json({ ok: true, plans: getAllServerPlans() });
    }
  );

  router.post(
    '/admin/plans',
    requireAuth,
    requireAdminRole(['super_admin']),
    (req: AdminAuthRequest, res: Response, next: NextFunction) => {
      try {
        const body = (req.body ?? {}) as Partial<PricingPlan>;
        if (!body.id || !body.name) {
          res.status(400).json({ ok: false, error: 'Plan id and name are required.' });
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
    '/admin/plans/:planId',
    requireAuth,
    requireAdminRole(['super_admin']),
    (req: AdminAuthRequest, res: Response, next: NextFunction) => {
      try {
        const planId = String(req.params.planId || '').trim();
        const body = (req.body ?? {}) as Partial<PricingPlan>;
        if (!planId) {
          res.status(400).json({ ok: false, error: 'Valid planId parameter is required.' });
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
    '/admin/plans/:planId',
    requireAuth,
    requireAdminRole(['super_admin']),
    (req: AdminAuthRequest, res: Response, next: NextFunction) => {
      try {
        const planId = String(req.params.planId || '').trim();
        const deleted = deleteServerPlan(planId);
        if (!deleted) {
          res.status(404).json({ ok: false, error: 'Plan not found.' });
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
