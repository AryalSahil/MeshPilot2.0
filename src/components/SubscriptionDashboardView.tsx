import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  CreditCard,
  Download,
  History,
  Info,
  Loader2,
  Receipt,
  RefreshCw,
  Shield,
  ShieldAlert,
  Tag,
  XCircle,
} from 'lucide-react';
import { validateCouponCodeOnServer } from '../lib/adminApiClient.ts';
import {
  createCheckoutOrder,
  downloadInvoiceFile,
  fetchPublicPlans,
  manageMySubscription,
  verifyCheckoutPayment,
} from '../lib/apiClient.ts';
import {
  ALL_SCAN_TOOLS,
  TOOL_ID_TO_NAME,
  formatSubscriptionSourceLabel,
  formatSubscriptionStatusLabel,
} from '../shared/subscriptionPlans.ts';
import type {
  EntitlementSnapshot,
  PricingPlan,
  SubscriptionStatus,
} from '../shared/types.ts';
import { PremiumBadge } from './PremiumBadge.tsx';
import {
  MP_INPUT_CLASS,
  MpBadge,
  MpButton,
  MpCard,
  MpEmptyState,
  MpModal,
  MpPagination,
  MpSkeleton,
  SemanticBadge,
  type SemanticTone,
} from './ui/MonochromePrimitives.tsx';

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
      on: (event: string, cb: (payload: unknown) => void) => void;
    };
  }
}

interface SubscriptionDashboardViewProps {
  entitlement: EntitlementSnapshot | null;
  loading: boolean;
  userEmail?: string | null;
  userName?: string | null;
  initialSection?: 'subscription' | 'billing';
  onRefreshEntitlement: () => Promise<void>;
}

const INVOICES_PER_PAGE = 10;

function formatInr(amount: number): string {
  return `₹${new Intl.NumberFormat('en-IN').format(Math.max(0, Math.round(amount)))}`;
}

function getStatusSemanticTone(status: SubscriptionStatus): SemanticTone {
  switch (status) {
    case 'active':
      return 'operational';
    case 'pending_payment':
      return 'warning';
    case 'expired':
    case 'cancelled':
    case 'payment_failed':
    case 'suspended':
      return 'critical';
    case 'free':
    default:
      return 'neutral';
  }
}

function loadRazorpayCheckoutScript(): Promise<boolean> {
  if (typeof window !== 'undefined' && window.Razorpay) {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean(window.Razorpay)), { once: true });
      existing.addEventListener('error', () => resolve(false), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export function SubscriptionDashboardView({
  entitlement,
  loading,
  userEmail,
  userName,
  initialSection = 'subscription',
  onRefreshEntitlement,
}: SubscriptionDashboardViewProps) {
  const billingRef = useRef<HTMLDivElement>(null);
  const [plans, setPlans] = useState<PricingPlan[]>([]);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [selectedPlanId, setSelectedPlanId] = useState<string>('plan_pro');
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    discountAmountInr: number;
    finalAmountInr: number;
  } | null>(null);
  const [couponStatus, setCouponStatus] = useState<string | null>(null);
  const [validatingCoupon, setValidatingCoupon] = useState(false);

  const [paying, setPaying] = useState(false);
  const [managingAction, setManagingAction] = useState<string | null>(null);
  const [downloadingInvoiceId, setDownloadingInvoiceId] = useState<string | null>(null);
  const [invoicePage, setInvoicePage] = useState(1);
  const [bannerMsg, setBannerMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(
    null
  );

  useEffect(() => {
    if (initialSection === 'billing' && billingRef.current) {
      billingRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [initialSection]);

  useEffect(() => {
    let active = true;
    void fetchPublicPlans()
      .then((res) => {
        if (!active) return;
        setPlans(res.plans);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const paidPlans = useMemo(
    () => plans.filter((p) => p.active && (p.monthlyPriceInr > 0 || p.annualPriceInr > 0)),
    [plans]
  );

  const selectedPlan = useMemo(
    () => paidPlans.find((p) => p.id === selectedPlanId) ?? paidPlans[0] ?? null,
    [paidPlans, selectedPlanId]
  );

  const basePriceInr = useMemo(() => {
    if (!selectedPlan) return 0;
    return billingCycle === 'annual'
      ? selectedPlan.annualPriceInr * 12
      : selectedPlan.monthlyPriceInr;
  }, [selectedPlan, billingCycle]);

  useEffect(() => {
    setAppliedCoupon(null);
    setCouponStatus(null);
  }, [selectedPlanId, billingCycle]);

  const handleOpenUpgrade = (preferredPlanId?: string) => {
    setBannerMsg(null);
    if (preferredPlanId && paidPlans.some((p) => p.id === preferredPlanId)) {
      setSelectedPlanId(preferredPlanId);
    } else if (paidPlans.length > 0 && !paidPlans.some((p) => p.id === selectedPlanId)) {
      setSelectedPlanId(paidPlans[0].id);
    }
    setCheckoutOpen(true);
  };

  const handleValidateCoupon = async () => {
    if (!selectedPlan || !couponInput.trim()) return;
    setValidatingCoupon(true);
    setCouponStatus(null);
    try {
      const res = await validateCouponCodeOnServer({
        code: couponInput.trim().toUpperCase(),
        planId: selectedPlan.id,
        purchaseAmountInr: basePriceInr,
      });
      setAppliedCoupon({
        code: res.coupon.code,
        discountAmountInr: res.discountAmountInr,
        finalAmountInr: res.finalAmountInr,
      });
      setCouponStatus(
        `Applied ${res.coupon.code}: -${formatInr(res.discountAmountInr)} discount.`
      );
    } catch (err) {
      setAppliedCoupon(null);
      setCouponStatus(err instanceof Error ? err.message : 'Invalid coupon code.');
    } finally {
      setValidatingCoupon(false);
    }
  };

  const handleStartCheckout = async () => {
    if (!selectedPlan || !entitlement) return;
    if (!entitlement.razorpayConfigured) {
      setBannerMsg({
        tone: 'error',
        text: 'Online Razorpay checkout is not configured on this server. Ask an administrator to configure Razorpay API credentials.',
      });
      return;
    }

    setPaying(true);
    setBannerMsg(null);
    try {
      const scriptReady = await loadRazorpayCheckoutScript();
      if (!scriptReady || !window.Razorpay) {
        throw new Error('Failed to load Razorpay Checkout SDK.');
      }

      const orderRes = await createCheckoutOrder({
        planId: selectedPlan.id,
        billingCycle,
        couponCode: appliedCoupon?.code,
      });

      const rz = new window.Razorpay({
        key: orderRes.razorpayKeyId,
        amount: orderRes.amountPaise,
        currency: 'INR',
        name: 'MeshPilot',
        description: `${selectedPlan.name} Plan (${billingCycle})`,
        order_id: orderRes.order.orderId,
        prefill: {
          name: userName || undefined,
          email: userEmail || undefined,
        },
        theme: { color: '#7C3AED' },
        handler: async (response: Record<string, unknown>) => {
          try {
            await verifyCheckoutPayment({
              razorpay_order_id: String(response.razorpay_order_id || ''),
              razorpay_payment_id: String(response.razorpay_payment_id || ''),
              razorpay_signature: String(response.razorpay_signature || ''),
            });
            await onRefreshEntitlement();
            setCheckoutOpen(false);
            setBannerMsg({
              tone: 'success',
              text: `Payment verified. Your ${selectedPlan.name} subscription is now active.`,
            });
          } catch (verifyErr) {
            setBannerMsg({
              tone: 'error',
              text:
                verifyErr instanceof Error
                  ? verifyErr.message
                  : 'Payment signature verification failed.',
            });
          } finally {
            setPaying(false);
          }
        },
        modal: {
          ondismiss: () => {
            setPaying(false);
          },
        },
      });

      rz.on('payment.failed', (errPayload: unknown) => {
        const desc =
          typeof errPayload === 'object' &&
          errPayload &&
          'error' in errPayload &&
          typeof (errPayload as { error?: { description?: string } }).error?.description ===
            'string'
            ? (errPayload as { error: { description: string } }).error.description
            : 'Payment failed at gateway.';
        setBannerMsg({ tone: 'error', text: desc });
        setPaying(false);
      });

      rz.open();
    } catch (err) {
      setBannerMsg({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to initiate Razorpay checkout.',
      });
      setPaying(false);
    }
  };

  const handleLifecycleAction = async (
    action: 'cancel' | 'toggle_auto_renew' | 'revert_to_free',
    autoRenew?: boolean
  ) => {
    setManagingAction(action);
    setBannerMsg(null);
    try {
      await manageMySubscription({ action, autoRenew });
      await onRefreshEntitlement();
      setBannerMsg({
        tone: 'success',
        text:
          action === 'cancel'
            ? 'Subscription cancelled. Premium access has been revoked.'
            : action === 'revert_to_free'
            ? 'Reverted subscription to Free tier.'
            : 'Updated auto-renewal preference.',
      });
    } catch (err) {
      setBannerMsg({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to update subscription.',
      });
    } finally {
      setManagingAction(null);
    }
  };

  const handleDownloadInvoice = async (
    invoiceId: string,
    invoiceNumber: string,
    format: 'html' | 'json'
  ) => {
    setDownloadingInvoiceId(`${invoiceId}_${format}`);
    try {
      await downloadInvoiceFile(invoiceId, invoiceNumber, format);
    } catch (err) {
      setBannerMsg({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed to download invoice.',
      });
    } finally {
      setDownloadingInvoiceId(null);
    }
  };

  if (loading && !entitlement) {
    return (
      <div className="space-y-4">
        <MpSkeleton className="h-36" />
        <MpSkeleton className="h-64" />
      </div>
    );
  }

  if (!entitlement) {
    return (
      <MpCard className="p-6 text-sm text-[#172033] dark:text-[#F8FAFC] flex items-center justify-between gap-4">
        <span>Unable to load subscription entitlement state.</span>
        <MpButton type="button" variant="primary" size="xs" onClick={() => void onRefreshEntitlement()}>
          Retry
        </MpButton>
      </MpCard>
    );
  }

  const { subscription, plan, badge, usage, features, daysRemaining } = entitlement;
  const source = subscription.source || 'free_default';

  const scanPct = Math.min(
    100,
    Math.round((usage.totalScans / Math.max(1, features.monthlyScanLimit)) * 100)
  );
  const reportPct =
    features.reportGenerationLimit > 0
      ? Math.min(
          100,
          Math.round((usage.reportsGenerated / features.reportGenerationLimit) * 100)
        )
      : 0;
  const monitorPct =
    features.monitoredWebsitesLimit > 0
      ? Math.min(
          100,
          Math.round(
            (entitlement.monitoredWebsitesCount / features.monitoredWebsitesLimit) * 100
          )
        )
      : 0;

  const totalInvoicePages = Math.max(1, Math.ceil(entitlement.invoices.length / INVOICES_PER_PAGE));
  const safeInvoicePage = Math.min(invoicePage, totalInvoicePages);
  const pagedInvoices = entitlement.invoices.slice(
    (safeInvoicePage - 1) * INVOICES_PER_PAGE,
    safeInvoicePage * INVOICES_PER_PAGE
  );

  return (
    <div className="space-y-6">
      {bannerMsg && (
        <div
          role="status"
          className={`rounded-xl border p-4 text-xs flex items-center gap-2.5 ${
            bannerMsg.tone === 'success'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300 font-medium'
          }`}
        >
          {bannerMsg.tone === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{bannerMsg.text}</span>
        </div>
      )}

      {/* Current Subscription Summary Card */}
      <MpCard className="p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-xl font-bold text-[#172033] dark:text-[#F8FAFC] tracking-tight">
                {plan.name} Plan
              </h2>
              <PremiumBadge badge={badge} size="md" showVerifiedSubtext />
              <SemanticBadge
                tone={getStatusSemanticTone(subscription.status)}
                label={formatSubscriptionStatusLabel(subscription.status)}
                className="font-mono uppercase"
              />
              <MpBadge tone="outline" className="font-mono">
                {formatSubscriptionSourceLabel(source)}
              </MpBadge>
            </div>
            <p className="text-xs text-[#596579] dark:text-[#A7B1C5]">
              {plan.description || plan.audience}
              {subscription.assignmentReason && source === 'admin_assigned' && (
                <span className="text-[#172033] dark:text-[#F8FAFC] font-medium">
                  {' '}
                  · Assignment note: {subscription.assignmentReason}
                </span>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <MpButton
              type="button"
              variant="outline"
              size="xs"
              onClick={() => void onRefreshEntitlement()}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Sync Entitlement</span>
            </MpButton>
            <MpButton
              type="button"
              variant="primary"
              size="xs"
              onClick={() => handleOpenUpgrade()}
            >
              <ArrowUpRight className="w-3.5 h-3.5" />
              <span>
                {subscription.planId === 'plan_free' || subscription.status !== 'active'
                  ? 'Upgrade Plan'
                  : 'Change / Renew Plan'}
              </span>
            </MpButton>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs pt-3 border-t border-[#E4E8F0] dark:border-[#293650]">
          <div className="p-3.5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
            <div className="text-[#596579] dark:text-[#A7B1C5]">Plan Pricing (INR)</div>
            <div className="mt-1 font-mono text-[#172033] dark:text-[#F8FAFC] font-semibold tabular-nums">
              {plan.monthlyPriceInr === 0 && plan.annualPriceInr === 0
                ? '₹0 / Free'
                : `${formatInr(plan.monthlyPriceInr)}/mo · ${formatInr(plan.annualPriceInr)}/mo yr`}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
            <div className="text-[#596579] dark:text-[#A7B1C5] flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-[#8791A3] dark:text-[#75819A]" />
              <span>Start Date</span>
            </div>
            <div className="mt-1 font-mono text-[#172033] dark:text-[#F8FAFC] tabular-nums">
              {(subscription.startDate || '').slice(0, 10) || '—'}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
            <div className="text-[#596579] dark:text-[#A7B1C5] flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-[#8791A3] dark:text-[#75819A]" />
              <span>Expiry / Renewal Date</span>
            </div>
            <div className="mt-1 font-mono text-[#172033] dark:text-[#F8FAFC] tabular-nums">
              {(subscription.expiryDate || subscription.renewalDate || '').slice(0, 10) || '—'}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
            <div className="text-[#596579] dark:text-[#A7B1C5]">Days Remaining</div>
            <div
              className={`mt-1 font-mono font-semibold tabular-nums ${
                daysRemaining === null
                  ? 'text-[#8791A3] dark:text-[#75819A]'
                  : daysRemaining <= 3
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-[#172033] dark:text-[#F8FAFC]'
              }`}
            >
              {daysRemaining === null ? '—' : `${daysRemaining} day(s)`}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650]">
            <div className="text-[#596579] dark:text-[#A7B1C5]">Billing Cycle & Auto-Renew</div>
            <div className="mt-1 font-mono text-[#172033] dark:text-[#F8FAFC]">
              {subscription.billingCycle} ·{' '}
              <span
                className={
                  subscription.autoRenew
                    ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                    : 'text-[#596579] dark:text-[#A7B1C5]'
                }
              >
                {subscription.autoRenew ? 'Auto-Renew On' : 'Auto-Renew Off'}
              </span>
            </div>
          </div>
        </div>

        {source === 'admin_assigned' && entitlement.invoices.length === 0 && (
          <div className="p-3.5 rounded-xl bg-[#0284C7]/8 dark:bg-[#38BDF8]/10 border border-[#0284C7]/25 dark:border-[#38BDF8]/25 text-xs text-[#172033] dark:text-[#F8FAFC] flex items-center gap-2.5">
            <Info className="w-4 h-4 text-[#0284C7] dark:text-[#38BDF8] shrink-0" />
            <span>
              Admin Assigned — No payment invoice generated. Access is authorized directly by an
              administrator
              {subscription.assignedByAdminEmail
                ? ` (${subscription.assignedByAdminEmail})`
                : ''}
              .
            </span>
          </div>
        )}

        {(subscription.status === 'expired' ||
          subscription.status === 'suspended' ||
          subscription.status === 'cancelled' ||
          subscription.status === 'payment_failed') && (
          <div className="p-4 rounded-xl bg-rose-500/8 dark:bg-rose-500/12 border border-rose-500/30 text-xs text-[#172033] dark:text-[#F8FAFC] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold text-rose-700 dark:text-rose-300">
                  Subscription Status: {formatSubscriptionStatusLabel(subscription.status)}
                </div>
                <div className="text-[#596579] dark:text-[#A7B1C5] mt-0.5">
                  {subscription.status === 'suspended'
                    ? 'Your subscription is currently suspended by an administrator. Contact support or wait for reactivation.'
                    : 'Premium scanners and report exports are locked until you renew or revert to the Free tier.'}
                </div>
              </div>
            </div>
            {subscription.status !== 'suspended' && (
              <div className="flex items-center gap-2">
                <MpButton
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={managingAction !== null}
                  onClick={() => void handleLifecycleAction('revert_to_free')}
                >
                  Revert to Free Plan
                </MpButton>
                <MpButton
                  type="button"
                  variant="primary"
                  size="xs"
                  onClick={() => handleOpenUpgrade(subscription.planId)}
                >
                  Renew Now
                </MpButton>
              </div>
            )}
          </div>
        )}

        {subscription.status === 'active' && subscription.planId !== 'plan_free' && (
          <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-[#E4E8F0] dark:border-[#293650] text-xs">
            {source === 'payment' && (
              <MpButton
                type="button"
                variant="outline"
                size="xs"
                disabled={managingAction !== null}
                onClick={() =>
                  void handleLifecycleAction('toggle_auto_renew', !subscription.autoRenew)
                }
              >
                {subscription.autoRenew ? 'Disable Auto-Renew' : 'Enable Auto-Renew'}
              </MpButton>
            )}
            <MpButton
              type="button"
              variant="secondary"
              size="xs"
              disabled={managingAction !== null}
              onClick={() => void handleLifecycleAction('cancel')}
            >
              {managingAction === 'cancel' ? 'Cancelling...' : 'Cancel Subscription'}
            </MpButton>
          </div>
        )}
      </MpCard>

      {/* Usage Quotas & Feature Entitlements */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <MpCard className="p-6 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
                Monthly Usage & Remaining Quotas
              </h3>
              <p className="text-xs text-[#596579] dark:text-[#A7B1C5] font-mono">
                Billing period: {usage.periodKey}
              </p>
            </div>
          </div>

          <div className="space-y-4 text-xs">
            <div className="space-y-1.5">
              <div className="flex justify-between">
                <span className="text-[#596579] dark:text-[#A7B1C5]">Monthly Total Scans</span>
                <span
                  className={`font-mono tabular-nums ${
                    scanPct >= 90
                      ? 'text-amber-600 dark:text-amber-400 font-semibold'
                      : 'text-[#172033] dark:text-[#F8FAFC]'
                  }`}
                >
                  {usage.totalScans} / {features.monthlyScanLimit} (
                  {Math.max(0, features.monthlyScanLimit - usage.totalScans)} remaining)
                </span>
              </div>
              <div className="h-2 rounded-full bg-[#F0F2FA] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#7C3AED] to-[#38BDF8] transition-all duration-300 rounded-full"
                  style={{ width: `${scanPct}%` }}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between">
                <span className="text-[#596579] dark:text-[#A7B1C5]">Monthly Reports Generated</span>
                <span className="font-mono text-[#172033] dark:text-[#F8FAFC] tabular-nums">
                  {usage.reportsGenerated} / {features.reportGenerationLimit}
                </span>
              </div>
              <div className="h-2 rounded-full bg-[#F0F2FA] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] overflow-hidden">
                <div
                  className="h-full bg-[#0284C7] dark:bg-[#38BDF8] transition-all duration-300 rounded-full"
                  style={{ width: `${reportPct}%` }}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between">
                <span className="text-[#596579] dark:text-[#A7B1C5]">Monitored Websites</span>
                <span className="font-mono text-[#172033] dark:text-[#F8FAFC] tabular-nums">
                  {entitlement.monitoredWebsitesCount} / {features.monitoredWebsitesLimit}
                </span>
              </div>
              <div className="h-2 rounded-full bg-[#F0F2FA] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] overflow-hidden">
                <div
                  className="h-full bg-emerald-500 dark:bg-emerald-400 transition-all duration-300 rounded-full"
                  style={{ width: `${monitorPct}%` }}
                />
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-[#E4E8F0] dark:border-[#293650] space-y-2">
            <div className="text-xs font-semibold text-[#172033] dark:text-[#F8FAFC]">
              Per-Tool Monthly Allowances
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              {ALL_SCAN_TOOLS.map((toolId) => {
                const allowed = entitlement.toolsAllowed.includes(toolId);
                const used = usage.perToolScans[toolId] ?? 0;
                const limit = features.perToolScanLimits[toolId] ?? 0;
                return (
                  <div
                    key={toolId}
                    className={`p-2.5 rounded-lg border flex items-center justify-between gap-2 ${
                      allowed
                        ? 'bg-[#F7F8FC] dark:bg-[#10182B] border-[#E4E8F0] dark:border-[#293650] text-[#172033] dark:text-[#F8FAFC]'
                        : 'bg-white dark:bg-[#151F35] border-[#E4E8F0]/70 dark:border-[#293650]/70 text-[#8791A3] dark:text-[#75819A]'
                    }`}
                  >
                    <span className="truncate">{TOOL_ID_TO_NAME[toolId]}</span>
                    <span className="font-mono tabular-nums shrink-0">
                      {allowed ? `${used}/${limit}` : 'Locked'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </MpCard>

        <MpCard className="p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#7C3AED] dark:text-[#8B5CF6]" />
            <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
              Plan Feature Access Matrix
            </h3>
          </div>
          <div className="divide-y divide-[#E4E8F0] dark:divide-[#293650] text-xs">
            {[
              {
                label: 'Diagnostic Scanners Included',
                enabled: entitlement.toolsAllowed.length > 0,
                detail: `${entitlement.toolsAllowed.length} of 8 tools`,
              },
              {
                label: 'AI Security Posture Analysis',
                enabled: features.advancedAnalysisEnabled,
                detail: features.advancedAnalysisEnabled ? 'Enabled' : 'Pro+ Plans',
              },
              {
                label: 'Reports & Export Center',
                enabled: features.reportsCenterEnabled,
                detail:
                  features.allowedReportFormats.length > 0
                    ? features.allowedReportFormats.map((f) => f.toUpperCase()).join(', ')
                    : 'Locked on Free',
              },
              {
                label: 'Historical Scan Comparison',
                enabled: features.historicalComparisonEnabled,
                detail: features.historicalComparisonEnabled ? 'Enabled' : 'Starter+ Plans',
              },
              {
                label: 'Automated Website Monitoring',
                enabled: features.monitoringEnabled,
                detail: features.monitoringEnabled
                  ? `Up to ${features.monitoredWebsitesLimit} targets`
                  : 'Starter+ Plans',
              },
              {
                label: 'API Access & Team Allocation',
                enabled: features.apiAccessEnabled,
                detail: features.apiAccessEnabled
                  ? `${features.apiRequestLimit} req/mo · ${features.teamMembersLimit} seat(s)`
                  : `${features.teamMembersLimit} seat`,
              },
              {
                label: 'Scan History & Report Retention',
                enabled: true,
                detail: `${features.scanHistoryDays}d scans · ${features.reportRetentionDays}d reports`,
              },
            ].map((row) => (
              <div key={row.label} className="py-2.5 flex items-center justify-between gap-4">
                <div className="flex items-center gap-2 text-[#172033] dark:text-[#F8FAFC]">
                  {row.enabled ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 text-[#8791A3] dark:text-[#75819A] shrink-0" />
                  )}
                  <span
                    className={
                      row.enabled
                        ? 'text-[#172033] dark:text-[#F8FAFC]'
                        : 'text-[#8791A3] dark:text-[#75819A]'
                    }
                  >
                    {row.label}
                  </span>
                </div>
                <span className="font-mono text-[#596579] dark:text-[#A7B1C5] tabular-nums">
                  {row.detail}
                </span>
              </div>
            ))}
          </div>
        </MpCard>
      </div>

      {/* Available Plans Catalog */}
      {plans.filter((p) => p.active).length > 0 && (
        <MpCard className="p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
                Available Subscription Plans
              </h3>
              <p className="text-xs text-[#596579] dark:text-[#A7B1C5] mt-0.5">
                Compare database-configured plan limits and upgrade or switch billing cycles.
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F0F2FA] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] text-xs">
              <button
                type="button"
                onClick={() => setBillingCycle('monthly')}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                  billingCycle === 'monthly'
                    ? 'bg-[#7C3AED] dark:bg-[#8B5CF6] text-white'
                    : 'text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC]'
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle('annual')}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                  billingCycle === 'annual'
                    ? 'bg-[#7C3AED] dark:bg-[#8B5CF6] text-white'
                    : 'text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC]'
                }`}
              >
                Annual
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3 text-xs">
            {plans
              .filter((p) => p.active)
              .sort((a, b) => a.monthlyPriceInr - b.monthlyPriceInr)
              .map((p) => {
                const isCurrent = p.id === plan.id && subscription.status === 'active';
                const priceInr =
                  billingCycle === 'annual' ? p.annualPriceInr : p.monthlyPriceInr;
                const isFreeTier = p.monthlyPriceInr === 0 && p.annualPriceInr === 0;
                return (
                  <div
                    key={p.id}
                    className={`p-4 rounded-xl border flex flex-col justify-between gap-4 transition-colors ${
                      isCurrent
                        ? 'bg-[#7C3AED]/8 dark:bg-[#8B5CF6]/12 border-[#7C3AED] dark:border-[#8B5CF6] ring-1 ring-[#7C3AED] dark:ring-[#8B5CF6]'
                        : 'bg-[#F7F8FC] dark:bg-[#10182B] border-[#E4E8F0] dark:border-[#293650] hover:border-[#7C3AED]/45 dark:hover:border-[#8B5CF6]/45'
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-sm text-[#172033] dark:text-[#F8FAFC]">
                          {p.name}
                        </span>
                        {isCurrent && (
                          <MpBadge tone="black" className="font-mono uppercase text-[10px]">
                            Current
                          </MpBadge>
                        )}
                      </div>
                      <div className="font-mono text-lg font-bold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
                        {isFreeTier ? 'Free' : formatInr(priceInr)}
                        {!isFreeTier && (
                          <span className="text-[11px] font-normal text-[#596579] dark:text-[#A7B1C5]">
                            /mo
                          </span>
                        )}
                      </div>
                      <div className="text-[#596579] dark:text-[#A7B1C5] leading-relaxed line-clamp-2">
                        {p.audience || p.description}
                      </div>
                      <ul className="space-y-1 pt-2 border-t border-[#E4E8F0] dark:border-[#293650] text-[#596579] dark:text-[#A7B1C5]">
                        <li>{p.toolsIncluded.length}/8 Diagnostic Tools</li>
                        <li>{p.monthlyScanLimit} scans / month</li>
                        <li>{p.monitoredWebsitesLimit} monitored targets</li>
                        <li>{p.reportGenerationLimit} reports / month</li>
                      </ul>
                    </div>

                    {isCurrent ? (
                      <div className="text-center py-2 rounded-lg bg-white dark:bg-[#151F35] text-[#7C3AED] dark:text-[#C4B5FD] font-semibold border border-[#7C3AED]/40 dark:border-[#8B5CF6]/40">
                        Active Plan
                      </div>
                    ) : isFreeTier ? (
                      subscription.planId !== 'plan_free' && subscription.status !== 'suspended' ? (
                        <MpButton
                          type="button"
                          variant="outline"
                          size="xs"
                          fullWidth
                          disabled={managingAction !== null}
                          onClick={() => void handleLifecycleAction('revert_to_free')}
                        >
                          Switch to Free
                        </MpButton>
                      ) : (
                        <div className="text-center py-2 rounded-lg bg-white dark:bg-[#151F35] text-[#596579] dark:text-[#A7B1C5] border border-[#E4E8F0] dark:border-[#293650]">
                          Baseline Tier
                        </div>
                      )
                    ) : (
                      <MpButton
                        type="button"
                        variant="primary"
                        size="xs"
                        fullWidth
                        onClick={() => handleOpenUpgrade(p.id)}
                      >
                        Select {p.name}
                      </MpButton>
                    )}
                  </div>
                );
              })}
          </div>
        </MpCard>
      )}

      {/* Verified Invoices & Payment History */}
      <div id="billing-invoices-section" ref={billingRef}>
        <MpCard className="overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E4E8F0] dark:border-[#293650] flex items-center justify-between gap-2 bg-[#F7F8FC]/60 dark:bg-[#10182B]/70">
            <div className="flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-[#7C3AED] dark:text-[#8B5CF6]" />
              <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
                Invoices & Verified Razorpay Payments ({entitlement.invoices.length})
              </h3>
            </div>
          </div>

          {entitlement.invoices.length === 0 ? (
            <div className="p-6">
              <MpEmptyState
                icon={<Receipt className="w-5 h-5" />}
                title={
                  source === 'admin_assigned'
                    ? 'Admin-Assigned Plan Active'
                    : 'No billing invoices yet'
                }
                description={
                  source === 'admin_assigned'
                    ? 'Admin Assigned — No payment invoice generated. Admin-assigned subscriptions authorize access directly without billing receipts.'
                    : 'Verified payment receipts and downloadable invoices will appear here after your first subscription upgrade.'
                }
              />
            </div>
          ) : (
            <div className="space-y-3 p-4 sm:p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#E4E8F0] dark:border-[#293650] bg-[#F7F8FC] dark:bg-[#10182B] text-[#596579] dark:text-[#A7B1C5]">
                      <th className="py-3 px-4 font-semibold">Invoice #</th>
                      <th className="py-3 px-4 font-semibold">Plan</th>
                      <th className="py-3 px-4 font-semibold">Cycle</th>
                      <th className="py-3 px-4 font-semibold">Payment ID</th>
                      <th className="py-3 px-4 font-semibold text-right">Amount</th>
                      <th className="py-3 px-4 font-semibold text-right">Issued</th>
                      <th className="py-3 px-4 font-semibold text-right">Download</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E8F0] dark:divide-[#293650]">
                    {pagedInvoices.map((inv) => (
                      <tr
                        key={inv.id}
                        className="hover:bg-[#F7F8FC] dark:hover:bg-[#1B2740]/50 transition-colors"
                      >
                        <td className="py-3 px-4 font-mono text-[#172033] dark:text-[#F8FAFC]">
                          {inv.invoiceNumber}
                        </td>
                        <td className="py-3 px-4 text-[#172033] dark:text-[#F8FAFC]">{inv.planName}</td>
                        <td className="py-3 px-4 font-mono text-[#596579] dark:text-[#A7B1C5]">
                          {inv.billingCycle}
                        </td>
                        <td className="py-3 px-4 font-mono text-[#596579] dark:text-[#A7B1C5]">
                          {inv.paymentId}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-[#172033] dark:text-[#F8FAFC] font-semibold">
                          {formatInr(inv.totalInr)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-[#596579] dark:text-[#A7B1C5]">
                          {inv.issuedAt.slice(0, 10)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <MpButton
                              type="button"
                              variant="outline"
                              size="xs"
                              disabled={downloadingInvoiceId !== null}
                              onClick={() =>
                                void handleDownloadInvoice(inv.id, inv.invoiceNumber, 'html')
                              }
                            >
                              {downloadingInvoiceId === `${inv.id}_html` ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Download className="w-3 h-3" />
                              )}
                              <span>HTML</span>
                            </MpButton>
                            <MpButton
                              type="button"
                              variant="secondary"
                              size="xs"
                              disabled={downloadingInvoiceId !== null}
                              onClick={() =>
                                void handleDownloadInvoice(inv.id, inv.invoiceNumber, 'json')
                              }
                            >
                              <span className="font-mono">JSON</span>
                            </MpButton>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {totalInvoicePages > 1 && (
                <div className="px-4 pb-4">
                  <MpPagination
                    page={safeInvoicePage}
                    totalPages={totalInvoicePages}
                    totalItems={entitlement.invoices.length}
                    onPageChange={setInvoicePage}
                  />
                </div>
              )}
            </div>
          )}
        </MpCard>
      </div>

      {/* Subscription Status & Assignment Timeline */}
      {entitlement.statusHistory.length > 0 && (
        <MpCard className="p-6 space-y-4">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#0284C7] dark:text-[#38BDF8]" />
            <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">
              Subscription Activity Timeline
            </h3>
          </div>
          <div className="divide-y divide-[#E4E8F0] dark:divide-[#293650] text-xs">
            {entitlement.statusHistory.slice(0, 12).map((evt) => (
              <div key={evt.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="text-[#172033] dark:text-[#F8FAFC] font-medium">
                    {evt.planName} ·{' '}
                    {evt.fromStatus
                      ? `${formatSubscriptionStatusLabel(evt.fromStatus)} → ${formatSubscriptionStatusLabel(
                          evt.toStatus
                        )}`
                      : formatSubscriptionStatusLabel(evt.toStatus)}
                  </div>
                  <div className="text-[#596579] dark:text-[#A7B1C5]">
                    {evt.reason} ({formatSubscriptionSourceLabel(evt.source)})
                  </div>
                </div>
                <div className="font-mono text-[#8791A3] dark:text-[#75819A] tabular-nums">
                  {new Date(evt.createdAt).toLocaleString()}
                </div>
              </div>
            ))}
          </div>
        </MpCard>
      )}

      {/* Upgrade / Checkout Modal */}
      <MpModal
        open={checkoutOpen}
        onClose={() => !paying && setCheckoutOpen(false)}
        title="Upgrade or Renew MeshPilot Plan"
        subtitle="Server-verified Razorpay checkout in INR. Premium access activates only after gateway signature confirmation."
        maxWidthClass="max-w-2xl"
      >
        <div className="p-6 space-y-5 text-xs">
          {!entitlement.razorpayConfigured && (
            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[#172033] dark:text-[#F8FAFC] flex items-start gap-2.5">
              <Info className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div>
                Online Razorpay payment keys (<span className="font-mono">RAZORPAY_KEY_ID</span> /{' '}
                <span className="font-mono">RAZORPAY_KEY_SECRET</span>) are not configured on this
                server. Super Admins can still assign plans manually from the Admin Panel.
              </div>
            </div>
          )}

          <div className="flex items-center gap-1.5 p-1 rounded-xl bg-[#F0F2FA] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] w-fit">
            <button
              type="button"
              onClick={() => setBillingCycle('monthly')}
              className={`px-3.5 py-1.5 rounded-lg font-medium cursor-pointer transition-colors ${
                billingCycle === 'monthly'
                  ? 'bg-[#7C3AED] dark:bg-[#8B5CF6] text-white'
                  : 'text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC]'
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle('annual')}
              className={`px-3.5 py-1.5 rounded-lg font-medium cursor-pointer transition-colors ${
                billingCycle === 'annual'
                  ? 'bg-[#7C3AED] dark:bg-[#8B5CF6] text-white'
                  : 'text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC]'
              }`}
            >
              Annual (Save ~17%)
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {paidPlans.map((p) => {
              const isSelected = selectedPlan?.id === p.id;
              const displayAmt =
                billingCycle === 'annual' ? p.annualPriceInr * 12 : p.monthlyPriceInr;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedPlanId(p.id)}
                  className={`text-left p-4 rounded-xl border transition-all space-y-1.5 cursor-pointer ${
                    isSelected
                      ? 'bg-[#7C3AED]/8 dark:bg-[#8B5CF6]/15 border-[#7C3AED] dark:border-[#8B5CF6] ring-1 ring-[#7C3AED] dark:ring-[#8B5CF6]'
                      : 'bg-[#F7F8FC] dark:bg-[#10182B] border-[#E4E8F0] dark:border-[#293650] hover:border-[#7C3AED]/45'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm text-[#172033] dark:text-[#F8FAFC]">
                      {p.name}
                    </span>
                    <span className="font-mono font-bold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
                      {formatInr(displayAmt)}
                      <span className="text-[11px] font-normal text-[#596579] dark:text-[#A7B1C5]">
                        {billingCycle === 'annual' ? '/yr' : '/mo'}
                      </span>
                    </span>
                  </div>
                  <div className="text-[#596579] dark:text-[#A7B1C5]">
                    {p.toolsIncluded.length}/8 tools · {p.monthlyScanLimit} scans/mo ·{' '}
                    {p.monitoredWebsitesLimit} monitors
                  </div>
                </button>
              );
            })}
          </div>

          {/* Coupon Code */}
          <div className="space-y-2">
            <label className="block text-[#172033] dark:text-[#F8FAFC] font-medium">
              Promo / Coupon Code
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Tag className="w-3.5 h-3.5 text-[#8791A3] dark:text-[#75819A] absolute left-3 top-3" />
                <input
                  type="text"
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                  placeholder="Optional coupon code"
                  className={`${MP_INPUT_CLASS} pl-8 font-mono`}
                />
              </div>
              <MpButton
                type="button"
                variant="outline"
                size="sm"
                disabled={validatingCoupon || !couponInput.trim() || !selectedPlan}
                onClick={() => void handleValidateCoupon()}
              >
                {validatingCoupon ? 'Checking...' : 'Apply'}
              </MpButton>
            </div>
            {couponStatus && (
              <div
                className={
                  appliedCoupon
                    ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                    : 'text-[#596579] dark:text-[#A7B1C5]'
                }
              >
                {couponStatus}
              </div>
            )}
          </div>

          {selectedPlan && (
            <div className="p-4 rounded-xl bg-[#F7F8FC] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] space-y-2">
              <div className="flex justify-between text-[#596579] dark:text-[#A7B1C5]">
                <span>
                  {selectedPlan.name} ({billingCycle})
                </span>
                <span className="font-mono tabular-nums text-[#172033] dark:text-[#F8FAFC]">
                  {formatInr(basePriceInr)}
                </span>
              </div>
              {appliedCoupon && (
                <div className="flex justify-between text-emerald-600 dark:text-emerald-400 font-medium">
                  <span>Discount ({appliedCoupon.code})</span>
                  <span className="font-mono tabular-nums">
                    -{formatInr(appliedCoupon.discountAmountInr)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-sm font-semibold text-[#172033] dark:text-[#F8FAFC] pt-2 border-t border-[#E4E8F0] dark:border-[#293650]">
                <span>Total Payable (INR)</span>
                <span className="font-mono tabular-nums">
                  {formatInr(appliedCoupon ? appliedCoupon.finalAmountInr : basePriceInr)}
                </span>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-[#E4E8F0] dark:border-[#293650]">
            <MpButton
              type="button"
              variant="outline"
              size="sm"
              disabled={paying}
              onClick={() => setCheckoutOpen(false)}
            >
              Close
            </MpButton>
            <MpButton
              type="button"
              variant="primary"
              size="sm"
              loading={paying}
              disabled={!selectedPlan || !entitlement.razorpayConfigured}
              onClick={() => void handleStartCheckout()}
            >
              Proceed to Razorpay Checkout
            </MpButton>
          </div>
        </div>
      </MpModal>
    </div>
  );
}
