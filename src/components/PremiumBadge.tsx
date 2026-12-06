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
    container: 'bg-[#F7F7F7] text-[#111111] border-[#CCCCCC]',
    icon: 'text-[#111111]',
  },
  pro: {
    container: 'bg-[#111111] text-white border-[#111111]',
    icon: 'text-white',
  },
  business: {
    container: 'bg-black text-white border-black',
    icon: 'text-white',
  },
  agency: {
    container: 'bg-black text-white border-[#333333] ring-1 ring-black/15',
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
        <span className="text-[10px] opacity-75 font-mono">Verified</span>
      )}
    </span>
  );
}
