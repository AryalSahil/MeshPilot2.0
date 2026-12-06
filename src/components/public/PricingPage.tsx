import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Info, Minus } from 'lucide-react';
import { fetchPublicPlans } from '../../lib/apiClient.ts';
import { useGsapReveal } from '../../lib/gsapAnimations.ts';
import { DEFAULT_PRICING_PLANS, fetchPricingPlans } from '../../lib/publicStore.ts';
import { usePageSeo } from '../../lib/usePageSeo.ts';
import type { ActiveUserIdentity, PricingPlan } from '../../shared/types.ts';
import { MpBadge, MpButton } from '../ui/MonochromePrimitives.tsx';
import type { PublicRoute } from './publicTypes.ts';

interface PricingPageProps {
  user: ActiveUserIdentity | null;
  onNavigate: (route: PublicRoute) => void;
}

const ALL_TOOL_NAMES = [
  'DNS Records',
  'Site Status',
  'Redirect Check',
  'Broken Link Check',
  'Open Port Scanner',
  'TLS Scan',
  'Ping',
  'Load Time',
];

function formatInr(amount: number): string {
  return new Intl.NumberFormat('en-IN').format(amount);
}

export function PricingPage({ user, onNavigate }: PricingPageProps) {
  usePageSeo({
    title: 'Pricing – MeshPilot Plans & Limits',
    description:
      'Compare MeshPilot monitoring plans from Free to Agency. Configurable monthly and annual billing tiers in INR.',
  });

  const pageRef = useRef<HTMLDivElement>(null);
  useGsapReveal(pageRef, []);

  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');
  const [plans, setPlans] = useState<PricingPlan[]>(DEFAULT_PRICING_PLANS);
  const [planSource, setPlanSource] = useState<'api' | 'database' | 'default'>('default');
  const [razorpayConfigured, setRazorpayConfigured] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    void fetchPublicPlans()
      .then((res) => {
        if (!active) return;
        if (res.plans.length > 0) {
          setPlans(res.plans);
          setPlanSource('api');
        }
        setRazorpayConfigured(Boolean(res.razorpayConfigured));
      })
      .catch(() => {
        void fetchPricingPlans().then((res) => {
          if (!active) return;
          setPlans(res.plans);
          setPlanSource(res.source);
        });
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div ref={pageRef} className="bg-white text-[#111111] py-16 lg:py-24">
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 space-y-14">
        {/* Header + Billing Toggle */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="max-w-2xl space-y-4">
            <div
              data-gsap="hero-stagger"
              className="text-xs font-mono uppercase tracking-[0.14em] text-[#666666]"
            >
              Transparent Plans
            </div>
            <h1
              data-gsap="hero-stagger"
              className="text-3xl sm:text-4xl lg:text-[48px] font-bold tracking-[-0.03em] leading-[1.08] text-black"
            >
              Predictable Plans for Every Infrastructure Stage
            </h1>
            <p
              data-gsap="hero-stagger"
              className="text-base sm:text-lg text-[#666666] leading-relaxed"
            >
              Start free with core diagnostics or scale across multi-domain monitoring, longer scan
              history retention, and full tool coverage.
            </p>
          </div>

          <div
            data-gsap="hero-stagger"
            className="inline-flex items-center p-1 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] self-start lg:self-auto"
          >
            <button
              type="button"
              onClick={() => setBillingCycle('monthly')}
              className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                billingCycle === 'monthly'
                  ? 'bg-black text-white'
                  : 'text-[#666666] hover:text-black'
              }`}
            >
              Monthly Billing
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle('annual')}
              className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                billingCycle === 'annual'
                  ? 'bg-black text-white'
                  : 'text-[#666666] hover:text-black'
              }`}
            >
              Annual Billing (Save ~17%)
            </button>
          </div>
        </div>

        {/* Plan Cards */}
        <div
          data-gsap="stagger-group"
          className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-4"
        >
          {plans.map((plan) => {
            const price = billingCycle === 'monthly' ? plan.monthlyPriceInr : plan.annualPriceInr;
            const highlighted = Boolean(plan.highlighted);
            return (
              <div
                key={plan.id}
                data-gsap="stagger-item"
                className={`rounded-2xl p-6 flex flex-col justify-between gap-6 border transition-all duration-150 ${
                  highlighted
                    ? 'bg-[#111111] text-white border-black shadow-[0_16px_40px_rgba(0,0,0,0.14)]'
                    : 'bg-white text-[#111111] border-[#E5E5E5] hover:border-[#BDBDBD]'
                }`}
              >
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <h2
                        className={`text-lg font-bold tracking-tight ${
                          highlighted ? 'text-white' : 'text-black'
                        }`}
                      >
                        {plan.name}
                      </h2>
                      {highlighted && <MpBadge tone="inverted">Popular</MpBadge>}
                    </div>
                    <p
                      className={`text-xs min-h-[32px] ${
                        highlighted ? 'text-[#BBBBBB]' : 'text-[#666666]'
                      }`}
                    >
                      {plan.audience}
                    </p>
                  </div>

                  <div
                    className={`pt-3 border-t ${
                      highlighted ? 'border-[#2E2E2E]' : 'border-[#E5E5E5]'
                    }`}
                  >
                    <div className="flex items-baseline gap-1">
                      <span
                        className={`font-mono text-3xl font-bold tabular-nums ${
                          highlighted ? 'text-white' : 'text-black'
                        }`}
                      >
                        ₹{formatInr(price)}
                      </span>
                      <span
                        className={`text-xs ${highlighted ? 'text-[#AAAAAA]' : 'text-[#666666]'}`}
                      >
                        /mo
                      </span>
                    </div>
                    <div
                      className={`text-[11px] mt-1 ${
                        highlighted ? 'text-[#999999]' : 'text-[#888888]'
                      }`}
                    >
                      {price === 0
                        ? 'No payment card required'
                        : billingCycle === 'annual'
                          ? `Billed ₹${formatInr(price * 12)}/year`
                          : 'Billed monthly'}
                    </div>
                  </div>

                  <dl
                    className={`space-y-2.5 text-xs pt-3 border-t ${
                      highlighted ? 'border-[#2E2E2E]' : 'border-[#E5E5E5]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <dt className={highlighted ? 'text-[#BBBBBB]' : 'text-[#666666]'}>
                        Tools Available
                      </dt>
                      <dd
                        className={`font-mono font-medium tabular-nums ${
                          highlighted ? 'text-white' : 'text-black'
                        }`}
                      >
                        {plan.toolsIncluded.length} / 8
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className={highlighted ? 'text-[#BBBBBB]' : 'text-[#666666]'}>
                        Monthly Scans
                      </dt>
                      <dd
                        className={`font-mono font-medium tabular-nums ${
                          highlighted ? 'text-white' : 'text-black'
                        }`}
                      >
                        {formatInr(plan.monthlyScanLimit)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className={highlighted ? 'text-[#BBBBBB]' : 'text-[#666666]'}>
                        Monitored Sites
                      </dt>
                      <dd
                        className={`font-mono font-medium tabular-nums ${
                          highlighted ? 'text-white' : 'text-black'
                        }`}
                      >
                        {formatInr(plan.monitoredWebsitesLimit)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className={highlighted ? 'text-[#BBBBBB]' : 'text-[#666666]'}>
                        Scan History
                      </dt>
                      <dd
                        className={`font-mono font-medium tabular-nums ${
                          highlighted ? 'text-white' : 'text-black'
                        }`}
                      >
                        {plan.scanHistoryDays} days
                      </dd>
                    </div>
                  </dl>

                  <div
                    className={`space-y-1 text-xs pt-3 border-t ${
                      highlighted ? 'border-[#2E2E2E]' : 'border-[#E5E5E5]'
                    }`}
                  >
                    <div className={`font-medium ${highlighted ? 'text-white' : 'text-[#111111]'}`}>
                      {plan.reportAvailability}
                    </div>
                    <div className={highlighted ? 'text-[#999999]' : 'text-[#666666]'}>
                      {plan.supportLevel}
                    </div>
                  </div>
                </div>

                <MpButton
                  variant={highlighted ? 'inverted' : 'primary'}
                  size="sm"
                  fullWidth
                  onClick={() => onNavigate(user ? '/dashboard' : '/register')}
                >
                  <span>
                    {user
                      ? 'Open Dashboard'
                      : plan.monthlyPriceInr === 0
                        ? 'Get Started Free'
                        : `Get Started · ${plan.name}`}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </MpButton>
              </div>
            );
          })}
        </div>

        {/* Detailed Comparison Table */}
        <section
          data-gsap="fade-up"
          className="rounded-2xl bg-white border border-[#E5E5E5] overflow-hidden"
        >
          <div className="px-6 py-4 bg-[#F7F7F7] border-b border-[#E5E5E5] flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-black">
              Full Plan Comparison Matrix
            </h2>
            <span className="text-xs font-mono text-[#666666]">
              Catalog source:{' '}
              {planSource === 'api'
                ? 'Live Platform Plan Catalog'
                : planSource === 'database'
                  ? 'Firestore Pricing Catalog'
                  : 'Default Catalog'}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[780px]">
              <thead className="bg-white border-b border-[#E5E5E5] text-[#666666]">
                <tr>
                  <th className="px-6 py-3.5 font-semibold">Capability / Limit</th>
                  {plans.map((p) => (
                    <th key={p.id} className="px-4 py-3.5 font-semibold text-black">
                      {p.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E5E5]">
                <tr>
                  <td className="px-6 py-3 text-[#111111] font-medium">Monthly Scan Limit</td>
                  {plans.map((p) => (
                    <td key={p.id} className="px-4 py-3 font-mono text-black tabular-nums">
                      {formatInr(p.monthlyScanLimit)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="px-6 py-3 text-[#111111] font-medium">Monitored Websites</td>
                  {plans.map((p) => (
                    <td key={p.id} className="px-4 py-3 font-mono text-black tabular-nums">
                      {formatInr(p.monitoredWebsitesLimit)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="px-6 py-3 text-[#111111] font-medium">Scan History Retention</td>
                  {plans.map((p) => (
                    <td key={p.id} className="px-4 py-3 font-mono text-black tabular-nums">
                      {p.scanHistoryDays} days
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="px-6 py-3 text-[#111111] font-medium">Report Availability</td>
                  {plans.map((p) => (
                    <td key={p.id} className="px-4 py-3 text-[#555555]">
                      {p.reportAvailability}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="px-6 py-3 text-[#111111] font-medium">Support Level</td>
                  {plans.map((p) => (
                    <td key={p.id} className="px-4 py-3 text-[#555555]">
                      {p.supportLevel}
                    </td>
                  ))}
                </tr>
                {ALL_TOOL_NAMES.map((toolName) => (
                  <tr key={toolName}>
                    <td className="px-6 py-3 text-[#111111]">{toolName}</td>
                    {plans.map((p) => {
                      const included = p.toolsIncluded.includes(toolName);
                      return (
                        <td key={p.id} className="px-4 py-3">
                          {included ? (
                            <Check className="w-4 h-4 text-black" />
                          ) : (
                            <Minus className="w-4 h-4 text-[#CCCCCC]" />
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Billing & Entitlement Notice */}
        <div
          data-gsap="fade-up"
          className="p-5 rounded-xl bg-[#F7F7F7] border border-[#E5E5E5] flex items-start gap-3 text-xs text-[#555555]"
        >
          <Info className="w-4 h-4 text-black shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            New accounts start strictly on the Free tier with backend-enforced scan and feature
            limits. Plan prices, quotas, and capabilities are managed dynamically by Super Admins.{' '}
            {razorpayConfigured
              ? 'Live Razorpay online checkout and server-verified upgrades are available inside Subscription & Billing in your authenticated dashboard.'
              : 'Paid upgrades are provisioned by administrators or via Razorpay checkout inside Subscription & Billing once gateway credentials are active.'}
          </p>
        </div>
      </div>
    </div>
  );
}
