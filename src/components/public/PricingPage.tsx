import React, { useEffect, useState } from 'react';
import { ArrowRight, Check, Info, Minus } from 'lucide-react';
import type { User } from 'firebase/auth';
import { DEFAULT_PRICING_PLANS, fetchPricingPlans } from '../../lib/publicStore.ts';
import { usePageSeo } from '../../lib/usePageSeo.ts';
import type { PricingPlan } from '../../shared/types.ts';
import type { PublicRoute } from './publicTypes.ts';

interface PricingPageProps {
  user: User | null;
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

  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');
  const [plans, setPlans] = useState<PricingPlan[]>(DEFAULT_PRICING_PLANS);
  const [planSource, setPlanSource] = useState<'database' | 'default'>('default');

  useEffect(() => {
    let active = true;
    void fetchPricingPlans().then((res) => {
      if (!active) return;
      setPlans(res.plans);
      setPlanSource(res.source);
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="bg-[#090E1A] text-slate-100 py-14 lg:py-20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-14">
        {/* Header + Billing Toggle */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="max-w-2xl space-y-4">
            <div className="text-xs font-mono uppercase tracking-wider text-emerald-400">
              Transparent Plans
            </div>
            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-slate-50">
              Predictable Plans for Every Infrastructure Stage
            </h1>
            <p className="text-base text-slate-300 leading-relaxed">
              Start free with core diagnostics or scale across multi-domain monitoring, longer scan
              history retention, and full tool coverage.
            </p>
          </div>

          <div className="inline-flex items-center p-1 rounded-xl bg-[#111827] border border-slate-800 self-start lg:self-auto">
            <button
              type="button"
              onClick={() => setBillingCycle('monthly')}
              className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                billingCycle === 'monthly'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Monthly Billing
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle('annual')}
              className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                billingCycle === 'annual'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Annual Billing (Save ~17%)
            </button>
          </div>
        </div>

        {/* Plan Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-4">
          {plans.map((plan) => {
            const price = billingCycle === 'monthly' ? plan.monthlyPriceInr : plan.annualPriceInr;
            return (
              <div
                key={plan.id}
                className={`rounded-2xl p-6 flex flex-col justify-between gap-6 border ${
                  plan.highlighted
                    ? 'bg-[#0C1322] border-emerald-500/60 shadow-lg shadow-emerald-950/30'
                    : 'bg-[#111827] border-slate-800/90'
                }`}
              >
                <div className="space-y-4">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-lg font-bold text-slate-100">{plan.name}</h2>
                      {plan.highlighted && (
                        <span className="text-[11px] font-mono text-emerald-400">Popular</span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 min-h-[32px]">{plan.audience}</p>
                  </div>

                  <div className="pt-1 border-t border-slate-800/80">
                    <div className="flex items-baseline gap-1">
                      <span className="font-mono text-3xl font-bold text-slate-50 tabular-nums">
                        ₹{formatInr(price)}
                      </span>
                      <span className="text-xs text-slate-400">/mo</span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1">
                      {price === 0
                        ? 'No payment card required'
                        : billingCycle === 'annual'
                          ? `Billed ₹${formatInr(price * 12)}/year`
                          : 'Billed monthly'}
                    </div>
                  </div>

                  <dl className="space-y-2.5 text-xs pt-2 border-t border-slate-800/80">
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-slate-400">Tools Available</dt>
                      <dd className="font-mono text-slate-100 tabular-nums">
                        {plan.toolsIncluded.length} / 8
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-slate-400">Monthly Scans</dt>
                      <dd className="font-mono text-slate-100 tabular-nums">
                        {formatInr(plan.monthlyScanLimit)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-slate-400">Monitored Sites</dt>
                      <dd className="font-mono text-slate-100 tabular-nums">
                        {formatInr(plan.monitoredWebsitesLimit)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-slate-400">Scan History</dt>
                      <dd className="font-mono text-slate-100 tabular-nums">
                        {plan.scanHistoryDays} days
                      </dd>
                    </div>
                  </dl>

                  <div className="space-y-1.5 text-xs pt-2 border-t border-slate-800/80">
                    <div className="text-slate-300 font-medium">{plan.reportAvailability}</div>
                    <div className="text-slate-500">{plan.supportLevel}</div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onNavigate(user ? '/dashboard' : '/register')}
                  className={`w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-lg transition-colors ${
                    plan.highlighted
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                      : 'bg-[#090E1A] hover:bg-slate-800 text-slate-100 border border-slate-700/80'
                  }`}
                >
                  <span>
                    {user
                      ? 'Open Dashboard'
                      : plan.monthlyPriceInr === 0
                        ? 'Get Started Free'
                        : `Get Started · ${plan.name}`}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>

        {/* Detailed Comparison Table */}
        <section className="rounded-2xl bg-[#111827] border border-slate-800/90 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-100">
              Full Plan Comparison Matrix
            </h2>
            <span className="text-xs font-mono text-slate-500">
              Catalog source: {planSource === 'database' ? 'Firestore Pricing Catalog' : 'Default Proposed Catalog'}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[780px]">
              <thead className="bg-[#0C1322] border-b border-slate-800/80 text-slate-400">
                <tr>
                  <th className="px-6 py-3.5 font-semibold">Capability / Limit</th>
                  {plans.map((p) => (
                    <th key={p.id} className="px-4 py-3.5 font-semibold text-slate-200">
                      {p.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                <tr>
                  <td className="px-6 py-3 text-slate-300 font-medium">Monthly Scan Limit</td>
                  {plans.map((p) => (
                    <td key={p.id} className="px-4 py-3 font-mono text-slate-200 tabular-nums">
                      {formatInr(p.monthlyScanLimit)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="px-6 py-3 text-slate-300 font-medium">Monitored Websites</td>
                  {plans.map((p) => (
                    <td key={p.id} className="px-4 py-3 font-mono text-slate-200 tabular-nums">
                      {formatInr(p.monitoredWebsitesLimit)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="px-6 py-3 text-slate-300 font-medium">Scan History Retention</td>
                  {plans.map((p) => (
                    <td key={p.id} className="px-4 py-3 font-mono text-slate-200 tabular-nums">
                      {p.scanHistoryDays} days
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="px-6 py-3 text-slate-300 font-medium">Report Availability</td>
                  {plans.map((p) => (
                    <td key={p.id} className="px-4 py-3 text-slate-400">
                      {p.reportAvailability}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="px-6 py-3 text-slate-300 font-medium">Support Level</td>
                  {plans.map((p) => (
                    <td key={p.id} className="px-4 py-3 text-slate-400">
                      {p.supportLevel}
                    </td>
                  ))}
                </tr>
                {ALL_TOOL_NAMES.map((toolName) => (
                  <tr key={toolName}>
                    <td className="px-6 py-3 text-slate-300">{toolName}</td>
                    {plans.map((p) => {
                      const included = p.toolsIncluded.includes(toolName);
                      return (
                        <td key={p.id} className="px-4 py-3">
                          {included ? (
                            <Check className="w-4 h-4 text-emerald-400" />
                          ) : (
                            <Minus className="w-4 h-4 text-slate-600" />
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

        {/* Configuration Notice */}
        <div className="p-4 rounded-xl bg-[#0C1322] border border-slate-800/80 flex items-start gap-3 text-xs text-slate-400">
          <Info className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            Displayed INR rates, scan quotas, and feature allocations represent initial proposed
            tiers and remain dynamically configurable through the MeshPilot database. Online payment
            processing is not enabled on this portal; selecting a plan routes you to workspace
            registration or your authenticated dashboard.
          </p>
        </div>
      </div>
    </div>
  );
}
