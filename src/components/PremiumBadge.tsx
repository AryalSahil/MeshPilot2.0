import React from 'react';
import { Award, ShieldCheck } from 'lucide-react';
import type { PremiumBadgeInfo } from '../shared/types.ts';

interface PremiumBadgeProps {
  badge: PremiumBadgeInfo | null | undefined;
  size?: 'sm' | 'md';
  showVerifiedSubtext?: boolean;
}

const TIER_STYLES: Record<
  PremiumBadgeInfo['tier'],
  { container: string; icon: string }
> = {
  starter: {
    container:
      'bg-[#F0F2FA] text-[#172033] border-[#E4E8F0] dark:bg-[#1B2740] dark:text-[#F8FAFC] dark:border-[#293650]',
    icon: 'text-[#7C3AED] dark:text-[#38BDF8]',
  },
  pro: {
    container:
      'bg-[#7C3AED]/12 text-[#6D28D9] border-[#7C3AED]/30 dark:bg-[#8B5CF6]/20 dark:text-[#C4B5FD] dark:border-[#8B5CF6]/35',
    icon: 'text-[#7C3AED] dark:text-[#C4B5FD]',
  },
  business: {
    container:
      'bg-[#0284C7]/12 text-[#0369A1] border-[#0284C7]/30 dark:bg-[#38BDF8]/15 dark:text-[#7DD3FC] dark:border-[#38BDF8]/35',
    icon: 'text-[#0284C7] dark:text-[#38BDF8]',
  },
  agency: {
    container:
      'bg-[#7C3AED] text-white border-[#7C3AED] dark:bg-[#8B5CF6] dark:text-white dark:border-[#8B5CF6] shadow-[0_2px_10px_rgba(124,58,237,0.28)]',
    icon: 'text-white',
  },
};

export function PremiumBadge({
  badge,
  size = 'sm',
  showVerifiedSubtext = false,
}: PremiumBadgeProps) {
  if (!badge || !badge.verified) {
    return null;
  }

  const tone = TIER_STYLES[badge.tier] || TIER_STYLES.starter;
  const Icon = badge.tier === 'agency' || badge.tier === 'business' ? Award : ShieldCheck;

  return (
    <span
      title={`Verified ${badge.label} (${badge.planName} Plan)`}
      className={`inline-flex items-center gap-1.5 rounded-md border font-medium whitespace-nowrap shrink-0 ${
        tone.container
      } ${size === 'md' ? 'px-2.5 py-1 text-xs' : 'px-2 py-0.5 text-[11px]'}`}
    >
      <Icon className={`${size === 'md' ? 'w-3.5 h-3.5' : 'w-3 h-3'} shrink-0 ${tone.icon}`} />
      <span>{badge.label}</span>
      {showVerifiedSubtext && (
        <span className="text-[10px] opacity-80 font-mono">Verified</span>
      )}
    </span>
  );
}
