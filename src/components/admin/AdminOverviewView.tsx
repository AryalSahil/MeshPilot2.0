import React, { useMemo } from 'react';
import type { AdminSubscriptionOverviewResponse } from '../../lib/adminApiClient.ts';
import { timestampToMillis } from '../../lib/firestoreStore.ts';
import { useGsapCountUp } from '../../lib/gsapAnimations.ts';
import type {
  AdminRole,
  ApiUsageLogEntry,
  ApiUsageSummary,
  CustomerProfileRecord,
  MonitoredWebsiteRecord,
  PaymentTransactionRecord,
  PricingPlan,
  ReportRecord,
  ScanRecord,
  SupportTicketRecord,
  UserSubscriptionRecord,
} from '../../shared/types.ts';
import { TOOL_SPECS } from '../navigationConfig.ts';
import { MpCard } from '../ui/MonochromePrimitives.tsx';
import type { AdminSectionId } from './adminNavConfig.ts';
import {
  formatInr,
  HorizontalDistributionChart,
  TimelineColumnChart,
} from './adminUi.tsx';

interface AdminOverviewViewProps {
  role: AdminRole;
  users: CustomerProfileRecord[];
  scans: ScanRecord[];
  reports: ReportRecord[];
  subscriptions: UserSubscriptionRecord[];
  plans: PricingPlan[];
  payments: PaymentTransactionRecord[];
  websites: MonitoredWebsiteRecord[];
  tickets: SupportTicketRecord[];
  apiUsageSummaries: ApiUsageSummary[];
  apiLogs: ApiUsageLogEntry[];
  lastCreditsRemaining: number | null;
  adminSubMetrics?: AdminSubscriptionOverviewResponse['metrics'] | null;
  onNavigate: (section: AdminSectionId) => void;
}

function buildLast7DaysBuckets<T>(
  items: T[],
  getMs: (item: T) => number,
  getValue: (item: T) => number = () => 1
): Array<{ label: string; value: number }> {
  const buckets: Array<{ label: string; startMs: number; endMs: number; value: number }> = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  for (let i = 6; i >= 0; i -= 1) {
    const start = new Date(today.getTime() - i * 86_400_000);
    const end = new Date(start.getTime() + 86_400_000);
    const label = start.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    buckets.push({
      label,
      startMs: start.getTime(),
      endMs: end.getTime(),
      value: 0,
    });
  }

  for (const item of items) {
    const ms = getMs(item);
    if (!ms) continue;
    const target = buckets.find((b) => ms >= b.startMs && ms < b.endMs);
    if (target) {
      target.value += getValue(item);
    }
  }

  return buckets.map(({ label, value }) => ({ label, value }));
}

export function AdminOverviewView({
  role,
  users,
  scans,
  reports,
  subscriptions,
  plans,
  payments,
  websites,
  tickets,
  apiUsageSummaries,
  apiLogs,
  lastCreditsRemaining,
  adminSubMetrics = null,
  onNavigate,
}: AdminOverviewViewProps) {
  const isSuper = role === 'super_admin';
  const isSupportOnly = role === 'support_admin';

  const metrics = useMemo(() => {
    const now = Date.now();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayMs = startOfToday.getTime();

    const startOfMonth = new Date();
    startOfMonth.setDate(1);
    startOfMonth.setHours(0, 0, 0, 0);
    const monthMs = startOfMonth.getTime();

    const activeUsers = users.filter((u) => u.status !== 'suspended' && u.status !== 'disabled').length;
    const activeSubscriptions = subscriptions.filter((s) => s.status === 'active');
    const freeSubsFromList = subscriptions.filter((s) => {
      if (s.status === 'free') return true;
      const p = plans.find((pl) => pl.id === s.planId);
      return s.status === 'active' && (!p || p.monthlyPriceInr === 0);
    }).length;
    const paidSubsFromList = activeSubscriptions.filter((s) => {
      const p = plans.find((pl) => pl.id === s.planId);
      return Boolean(p && p.monthlyPriceInr > 0);
    }).length;
    const freeSubs = adminSubMetrics ? adminSubMetrics.freeSubscriptions : freeSubsFromList;
    const paidSubs = adminSubMetrics ? adminSubMetrics.activePaidSubscriptions : paidSubsFromList;

    const scansToday = scans.filter((s) => timestampToMillis(s.createdAt) >= todayMs).length;
    const scansThisMonth = scans.filter((s) => timestampToMillis(s.createdAt) >= monthMs).length;
    const failedScans = scans.filter((s) => s.status === 'failed').length;
    const successScans = scans.filter((s) => s.status === 'success').length;
    const openTickets = tickets.filter(
      (t) => t.status === 'Open' || t.status === 'In Progress' || t.status === 'Waiting for Customer'
    ).length;

    const capturedPayments = payments.filter(
      (p) => p.status === 'captured' || p.status === 'partially_refunded' || p.status === 'refunded'
    );
    const grossCollected = capturedPayments.reduce((acc, p) => acc + (p.amountInr || 0), 0);
    const totalRefunds = payments.reduce((acc, p) => acc + (p.refundAmountInr || 0), 0);
    const netCollectedRevenue = Math.max(0, grossCollected - totalRefunds);

    const monthCaptured = capturedPayments
      .filter((p) => timestampToMillis(p.createdAt) >= monthMs)
      .reduce((acc, p) => acc + Math.max(0, (p.amountInr || 0) - (p.refundAmountInr || 0)), 0);

    const projectedMrr = activeSubscriptions.reduce((acc, sub) => {
      if (sub.status !== 'active') return acc;
      const plan = plans.find((p) => p.id === sub.planId);
      if (!plan) return acc;
      return acc + (sub.billingCycle === 'annual' ? plan.annualPriceInr : plan.monthlyPriceInr);
    }, 0);

    const totalCreditsFromDb = apiUsageSummaries.reduce(
      (acc, s) => acc + (s.totalCreditsUsed || 0),
      0
    );
    const totalApiCalls = Math.max(
      apiLogs.length,
      apiUsageSummaries.reduce((acc, s) => acc + (s.totalScans || 0), 0)
    );
    const apiFailures = apiLogs.filter((l) => l.status === 'failed').length;
    const avgApiLatencyMs =
      apiLogs.length > 0
        ? Math.round(apiLogs.reduce((acc, l) => acc + (l.durationMs || 0), 0) / apiLogs.length)
        : null;

    const toolCounts: Record<string, number> = {};
    for (const s of scans) {
      toolCounts[s.tool] = (toolCounts[s.tool] || 0) + 1;
    }
    const toolDistribution = Object.entries(toolCounts)
      .map(([tool, count]) => ({
        label: TOOL_SPECS[tool as keyof typeof TOOL_SPECS]?.title ?? tool,
        value: count,
        secondary: scans.length ? `${Math.round((count / scans.length) * 100)}%` : undefined,
      }))
      .sort((a, b) => b.value - a.value);

    const planDistMap: Record<string, number> = {};
    for (const sub of subscriptions) {
      planDistMap[sub.planName || sub.planId] = (planDistMap[sub.planName || sub.planId] || 0) + 1;
    }
    const planDistribution = Object.entries(planDistMap)
      .map(([name, count]) => ({ label: name, value: count }))
      .sort((a, b) => b.value - a.value);

    const apiCallsByToolMap: Record<string, number> = {};
    for (const l of apiLogs) {
      apiCallsByToolMap[l.tool] = (apiCallsByToolMap[l.tool] || 0) + (l.creditsUsed || 1);
    }
    const apiByToolDistribution = Object.entries(apiCallsByToolMap)
      .map(([tool, credits]) => ({
        label: TOOL_SPECS[tool as keyof typeof TOOL_SPECS]?.title ?? tool,
        value: credits,
        secondary: 'credits',
      }))
      .sort((a, b) => b.value - a.value);

    return {
      now,
      activeUsers,
      freeSubs,
      paidSubs,
      activeSubsCount: adminSubMetrics ? adminSubMetrics.totalSubscriptions : subscriptions.length,
      scansToday,
      scansThisMonth,
      failedScans,
      successScans,
      openTickets,
      netCollectedRevenue,
      monthCaptured,
      projectedMrr,
      totalCreditsFromDb,
      totalApiCalls,
      apiFailures,
      avgApiLatencyMs,
      toolDistribution,
      planDistribution,
      apiByToolDistribution,
    };
  }, [
    users,
    scans,
    subscriptions,
    plans,
    payments,
    tickets,
    apiUsageSummaries,
    apiLogs,
    adminSubMetrics,
  ]);

  const animatedUsers = useGsapCountUp(users.length);
  const animatedSubs = useGsapCountUp(metrics.activeSubsCount);
  const animatedScans = useGsapCountUp(scans.length);
  const animatedReports = useGsapCountUp(reports.length);
  const animatedTickets = useGsapCountUp(metrics.openTickets);

  const userGrowthBuckets = useMemo(
    () => buildLast7DaysBuckets(users, (u) => timestampToMillis(u.createdAt)),
    [users]
  );

  const scanVolumeBuckets = useMemo(
    () => buildLast7DaysBuckets(scans, (s) => timestampToMillis(s.createdAt)),
    [scans]
  );

  const revenueBuckets = useMemo(
    () =>
      buildLast7DaysBuckets(
        payments.filter((p) => p.status === 'captured' || p.status === 'partially_refunded'),
        (p) => timestampToMillis(p.createdAt),
        (p) => Math.max(0, (p.amountInr || 0) - (p.refundAmountInr || 0))
      ),
    [payments]
  );

  return (
    <div className="space-y-6">
      {/* Primary Platform KPIs */}
      <section aria-label="Platform KPIs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <button
            type="button"
            data-gsap="widget"
            onClick={() => onNavigate('users')}
            className="text-left bg-white dark:bg-[#151F35] hover:border-[#7C3AED]/45 dark:hover:border-[#8B5CF6]/55 hover:shadow-[0_10px_28px_rgba(124,58,237,0.08)] border border-[#E4E8F0] dark:border-[#293650] rounded-xl p-5 transition-all cursor-pointer"
          >
            <div className="text-xs font-medium text-[#596579] dark:text-[#A7B1C5]">Total Users</div>
            <div className="mt-2 font-mono text-2xl font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
              {animatedUsers}
            </div>
            <div className="mt-1.5 text-xs text-[#596579] dark:text-[#A7B1C5] tabular-nums">
              <span className="font-medium text-emerald-600 dark:text-emerald-400">
                {metrics.activeUsers} active
              </span>
              {' · '}
              <span>{users.length - metrics.activeUsers} suspended</span>
            </div>
          </button>

          <button
            type="button"
            data-gsap="widget"
            onClick={() => onNavigate('subscriptions')}
            className="text-left bg-white dark:bg-[#151F35] hover:border-[#7C3AED]/45 dark:hover:border-[#8B5CF6]/55 hover:shadow-[0_10px_28px_rgba(124,58,237,0.08)] border border-[#E4E8F0] dark:border-[#293650] rounded-xl p-5 transition-all cursor-pointer"
          >
            <div className="text-xs font-medium text-[#596579] dark:text-[#A7B1C5]">Subscriptions</div>
            <div className="mt-2 font-mono text-2xl font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
              {animatedSubs}
            </div>
            <div className="mt-1.5 text-xs text-[#596579] dark:text-[#A7B1C5] tabular-nums">
              <span className="font-medium text-[#7C3AED] dark:text-[#38BDF8]">
                {metrics.paidSubs} paid active
              </span>
              {' · '}
              <span>{metrics.freeSubs} free</span>
            </div>
          </button>

          {!isSupportOnly && (
            <button
              type="button"
              data-gsap="widget"
              onClick={() => onNavigate('scans')}
              className="text-left bg-white dark:bg-[#151F35] hover:border-[#7C3AED]/45 dark:hover:border-[#8B5CF6]/55 hover:shadow-[0_10px_28px_rgba(124,58,237,0.08)] border border-[#E4E8F0] dark:border-[#293650] rounded-xl p-5 transition-all cursor-pointer"
            >
              <div className="text-xs font-medium text-[#596579] dark:text-[#A7B1C5]">
                Total Scans Executed
              </div>
              <div className="mt-2 font-mono text-2xl font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
                {animatedScans}
              </div>
              <div className="mt-1.5 text-xs text-[#596579] dark:text-[#A7B1C5] tabular-nums">
                {metrics.scansToday} today · {metrics.scansThisMonth} this month ·{' '}
                <span
                  className={
                    metrics.failedScans > 0
                      ? 'font-semibold text-rose-600 dark:text-rose-400'
                      : 'text-[#8791A3] dark:text-[#75819A]'
                  }
                >
                  {metrics.failedScans} failed
                </span>
              </div>
            </button>
          )}

          {!isSupportOnly && (
            <button
              type="button"
              data-gsap="widget"
              onClick={() => onNavigate('reports')}
              className="text-left bg-white dark:bg-[#151F35] hover:border-[#7C3AED]/45 dark:hover:border-[#8B5CF6]/55 hover:shadow-[0_10px_28px_rgba(124,58,237,0.08)] border border-[#E4E8F0] dark:border-[#293650] rounded-xl p-5 transition-all cursor-pointer"
            >
              <div className="text-xs font-medium text-[#596579] dark:text-[#A7B1C5]">
                Generated Reports & Websites
              </div>
              <div className="mt-2 font-mono text-2xl font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
                {animatedReports}
              </div>
              <div className="mt-1.5 text-xs text-[#596579] dark:text-[#A7B1C5] tabular-nums">
                {websites.length} monitored websites tracked
              </div>
            </button>
          )}

          {isSuper && (
            <>
              <button
                type="button"
                data-gsap="widget"
                onClick={() => onNavigate('revenue')}
                className="text-left bg-white dark:bg-[#151F35] hover:border-[#7C3AED]/45 dark:hover:border-[#8B5CF6]/55 hover:shadow-[0_10px_28px_rgba(124,58,237,0.08)] border border-[#E4E8F0] dark:border-[#293650] rounded-xl p-5 transition-all cursor-pointer"
              >
                <div className="text-xs font-medium text-[#596579] dark:text-[#A7B1C5]">
                  Collected Net Revenue
                </div>
                <div className="mt-2 font-mono text-2xl font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {formatInr(metrics.netCollectedRevenue)}
                </div>
                <div className="mt-1.5 text-xs text-[#596579] dark:text-[#A7B1C5] tabular-nums">
                  This month: {formatInr(metrics.monthCaptured)} · Projected MRR:{' '}
                  {formatInr(metrics.projectedMrr)}
                </div>
              </button>

              <button
                type="button"
                data-gsap="widget"
                onClick={() => onNavigate('api')}
                className="text-left bg-white dark:bg-[#151F35] hover:border-[#7C3AED]/45 dark:hover:border-[#8B5CF6]/55 hover:shadow-[0_10px_28px_rgba(124,58,237,0.08)] border border-[#E4E8F0] dark:border-[#293650] rounded-xl p-5 transition-all cursor-pointer"
              >
                <div className="text-xs font-medium text-[#596579] dark:text-[#A7B1C5]">
                  Geekflare API Credits & Latency
                </div>
                <div className="mt-2 font-mono text-2xl font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
                  {metrics.totalCreditsFromDb} cr
                </div>
                <div className="mt-1.5 text-xs text-[#596579] dark:text-[#A7B1C5] tabular-nums">
                  {metrics.totalApiCalls} calls · {metrics.apiFailures} failed ·{' '}
                  {metrics.avgApiLatencyMs !== null ? `${metrics.avgApiLatencyMs} ms avg` : 'No recent calls'}
                </div>
              </button>

              <MpCard data-gsap="widget" className="p-5">
                <div className="text-xs font-medium text-[#596579] dark:text-[#A7B1C5]">
                  Provider Credit Balance Header
                </div>
                <div className="mt-2 font-mono text-2xl font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
                  {lastCreditsRemaining !== null ? lastCreditsRemaining : '—'}
                </div>
                <div className="mt-1.5 text-xs text-[#596579] dark:text-[#A7B1C5]">
                  {lastCreditsRemaining !== null
                    ? 'Reported by Geekflare response headers'
                    : 'Shown when provider returns remaining quota header'}
                </div>
              </MpCard>
            </>
          )}

          <button
            type="button"
            data-gsap="widget"
            onClick={() => onNavigate('tickets')}
            className="text-left bg-white dark:bg-[#151F35] hover:border-[#7C3AED]/45 dark:hover:border-[#8B5CF6]/55 hover:shadow-[0_10px_28px_rgba(124,58,237,0.08)] border border-[#E4E8F0] dark:border-[#293650] rounded-xl p-5 transition-all cursor-pointer"
          >
            <div className="text-xs font-medium text-[#596579] dark:text-[#A7B1C5]">
              Open Support Tickets
            </div>
            <div className="mt-2 font-mono text-2xl font-semibold text-[#172033] dark:text-[#F8FAFC] tabular-nums">
              {animatedTickets}
            </div>
            <div className="mt-1.5 text-xs text-[#596579] dark:text-[#A7B1C5] tabular-nums">
              {tickets.length} total tickets logged
            </div>
          </button>
        </div>
      </section>

      {/* Visual Analytics Charts */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <TimelineColumnChart
          title="User Registrations (Last 7 Days)"
          subtitle="New operator & customer accounts persisted in Firestore"
          buckets={userGrowthBuckets}
          barColor="#7C3AED"
        />

        {!isSupportOnly && (
          <TimelineColumnChart
            title="Diagnostic Scan Activity (Last 7 Days)"
            subtitle="Live Geekflare scan executions across all workspaces"
            buckets={scanVolumeBuckets}
            barColor="#38BDF8"
          />
        )}

        {isSuper && (
          <TimelineColumnChart
            title="Collected Revenue (Last 7 Days)"
            subtitle="Verified Razorpay captured transactions minus refunds (INR)"
            buckets={revenueBuckets}
            valueFormatter={formatInr}
            barColor="#10B981"
          />
        )}

        {!isSupportOnly && (
          <HorizontalDistributionChart
            title="Tool Usage Breakdown"
            subtitle="Distribution of executed scans across the 8 Geekflare modules"
            items={metrics.toolDistribution}
            accent="emerald"
          />
        )}

        <HorizontalDistributionChart
          title="Subscription Plan Distribution"
          subtitle="Active & historical plan assignments across customers"
          items={metrics.planDistribution}
          accent="blue"
        />

        {isSuper && (
          <HorizontalDistributionChart
            title="API Credits Consumed by Tool"
            subtitle="Runtime Geekflare API credit consumption telemetry"
            items={metrics.apiByToolDistribution}
            accent="amber"
          />
        )}
      </section>
    </div>
  );
}
