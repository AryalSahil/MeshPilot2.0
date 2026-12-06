import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Info,
  Loader2,
  Moon,
  RefreshCw,
  Sun,
  X,
} from 'lucide-react';
import { useGsapModal } from '../../lib/gsapAnimations.ts';
import { useTheme } from '../../lib/themeContext.tsx';

type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'inverted' | 'danger';
type ButtonSize = 'xs' | 'sm' | 'md' | 'lg';

interface MpButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  fullWidth?: boolean;
}

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'bg-[#7C3AED] text-white hover:bg-[#6D28D9] active:bg-[#5B21B6] border border-[#7C3AED] dark:bg-[#8B5CF6] dark:hover:bg-[#7C3AED] dark:border-[#8B5CF6] shadow-[0_2px_10px_rgba(124,58,237,0.25)] dark:shadow-[0_4px_16px_rgba(139,92,246,0.28)]',
  secondary:
    'bg-[#F0F2FA] text-[#172033] hover:bg-[#E4E8F0] border border-[#E4E8F0] dark:bg-[#1B2740] dark:text-[#F8FAFC] dark:hover:bg-[#233252] dark:border-[#293650]',
  outline:
    'bg-white text-[#172033] hover:bg-[#F7F8FC] border border-[#E4E8F0] hover:border-[#CBD5E1] dark:bg-[#151F35] dark:text-[#F8FAFC] dark:hover:bg-[#1B2740] dark:border-[#293650] dark:hover:border-[#3B4C6E]',
  ghost:
    'bg-transparent text-[#596579] hover:text-[#172033] hover:bg-[#F0F2FA] border border-transparent dark:text-[#A7B1C5] dark:hover:text-[#F8FAFC] dark:hover:bg-[#1B2740]',
  inverted:
    'bg-[#172033] text-white hover:bg-[#0B1020] border border-[#172033] dark:bg-[#F8FAFC] dark:text-[#0B1020] dark:hover:bg-[#E4E8F0] dark:border-[#F8FAFC]',
  danger:
    'bg-rose-600 text-white hover:bg-rose-700 border border-rose-600 dark:bg-rose-500 dark:hover:bg-rose-600 dark:border-rose-500 shadow-sm',
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  xs: 'px-2.5 py-1.5 text-xs',
  sm: 'px-3.5 py-2 text-xs',
  md: 'px-4 py-2.5 text-sm',
  lg: 'px-6 py-3 text-sm',
};

export function MpButton({
  variant = 'primary',
  size = 'md',
  loading = false,
  fullWidth = false,
  disabled,
  className = '',
  children,
  type = 'button',
  ...rest
}: MpButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 font-medium rounded-lg transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED] dark:focus-visible:ring-[#8B5CF6] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F7F8FC] dark:focus-visible:ring-offset-[#0B1020] ${
        BUTTON_VARIANTS[variant]
      } ${BUTTON_SIZES[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...rest}
    >
      {loading && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
      {children}
    </button>
  );
}

interface MpCardProps extends React.HTMLAttributes<HTMLDivElement> {
  soft?: boolean;
  elevated?: boolean;
  interactive?: boolean;
}

export function MpCard({
  soft = false,
  elevated = false,
  interactive = false,
  className = '',
  children,
  ...rest
}: MpCardProps) {
  const bgClass = elevated
    ? 'bg-[#F0F2FA] dark:bg-[#1B2740]'
    : soft
    ? 'bg-[#F7F8FC] dark:bg-[#10182B]'
    : 'bg-white dark:bg-[#151F35]';

  return (
    <div
      className={`rounded-xl border border-[#E4E8F0] dark:border-[#293650] ${bgClass} ${
        interactive
          ? 'transition-all duration-150 hover:border-[#7C3AED]/40 dark:hover:border-[#8B5CF6]/45 hover:shadow-[0_10px_28px_rgba(124,58,237,0.08)] dark:hover:shadow-[0_14px_34px_rgba(0,0,0,0.4)]'
          : ''
      } ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}

export const MP_INPUT_CLASS =
  'w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] rounded-lg text-[#172033] dark:text-[#F8FAFC] placeholder:text-[#8791A3] dark:placeholder:text-[#75819A] transition-colors duration-150 focus:outline-none focus:border-[#7C3AED] dark:focus:border-[#8B5CF6] focus:ring-2 focus:ring-[#7C3AED]/20 dark:focus:ring-[#8B5CF6]/25 disabled:bg-[#F0F2FA] dark:disabled:bg-[#151F35] disabled:text-[#8791A3] dark:disabled:text-[#75819A] disabled:cursor-not-allowed';

export const MP_SELECT_CLASS =
  'px-3 py-2 text-sm bg-white dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] rounded-lg text-[#172033] dark:text-[#F8FAFC] transition-colors duration-150 focus:outline-none focus:border-[#7C3AED] dark:focus:border-[#8B5CF6] focus:ring-2 focus:ring-[#7C3AED]/20 dark:focus:ring-[#8B5CF6]/25 disabled:bg-[#F0F2FA] dark:disabled:bg-[#151F35] disabled:text-[#8791A3] dark:disabled:text-[#75819A]';

export function MpInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  const { className = '', ...rest } = props;
  return <input className={`${MP_INPUT_CLASS} ${className}`} {...rest} />;
}

export function MpTextarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const { className = '', ...rest } = props;
  return <textarea className={`${MP_INPUT_CLASS} ${className}`} {...rest} />;
}

export function MpSelect({
  className = '',
  children,
  ...rest
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={`${MP_SELECT_CLASS} ${className}`} {...rest}>
      {children}
    </select>
  );
}

type BadgeTone = 'black' | 'soft' | 'outline' | 'dark' | 'inverted' | 'accent' | 'cyan';

export function MpBadge({
  tone = 'soft',
  className = '',
  children,
}: {
  tone?: BadgeTone;
  className?: string;
  children: React.ReactNode;
}) {
  const tones: Record<BadgeTone, string> = {
    black:
      'bg-[#7C3AED] text-white border-[#7C3AED] dark:bg-[#8B5CF6] dark:text-white dark:border-[#8B5CF6]',
    dark:
      'bg-[#172033] text-white border-[#172033] dark:bg-[#1B2740] dark:text-[#F8FAFC] dark:border-[#293650]',
    soft:
      'bg-[#F0F2FA] text-[#172033] border-[#E4E8F0] dark:bg-[#1B2740] dark:text-[#F8FAFC] dark:border-[#293650]',
    outline:
      'bg-white text-[#596579] border-[#E4E8F0] dark:bg-[#151F35] dark:text-[#A7B1C5] dark:border-[#293650]',
    inverted:
      'bg-white text-[#172033] border-white dark:bg-[#F8FAFC] dark:text-[#0B1020] dark:border-[#F8FAFC]',
    accent:
      'bg-[#7C3AED]/10 text-[#6D28D9] border-[#7C3AED]/25 dark:bg-[#8B5CF6]/15 dark:text-[#C4B5FD] dark:border-[#8B5CF6]/30',
    cyan:
      'bg-[#0284C7]/10 text-[#0369A1] border-[#0284C7]/25 dark:bg-[#38BDF8]/15 dark:text-[#7DD3FC] dark:border-[#38BDF8]/30',
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md border text-[11px] font-medium whitespace-nowrap shrink-0 ${tones[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export type SemanticTone = 'operational' | 'warning' | 'critical' | 'info' | 'neutral';

export function SemanticBadge({
  tone,
  label,
  showIcon = true,
  className = '',
}: {
  tone: SemanticTone;
  label: React.ReactNode;
  showIcon?: boolean;
  className?: string;
}) {
  const styles: Record<SemanticTone, string> = {
    operational:
      'bg-emerald-500/10 text-emerald-700 border-emerald-500/25 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
    warning:
      'bg-amber-500/10 text-amber-700 border-amber-500/25 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
    critical:
      'bg-rose-500/10 text-rose-700 border-rose-500/25 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
    info:
      'bg-[#0284C7]/10 text-[#0369A1] border-[#0284C7]/25 dark:bg-[#38BDF8]/15 dark:text-[#7DD3FC] dark:border-[#38BDF8]/30',
    neutral:
      'bg-slate-500/10 text-slate-700 border-slate-500/20 dark:bg-slate-400/10 dark:text-[#A7B1C5] dark:border-[#293650]',
  };

  const Icon =
    tone === 'operational'
      ? CheckCircle2
      : tone === 'warning'
      ? AlertTriangle
      : tone === 'critical'
      ? AlertCircle
      : Info;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md border text-[11px] font-medium whitespace-nowrap shrink-0 ${styles[tone]} ${className}`}
    >
      {showIcon && <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />}
      <span>{label}</span>
    </span>
  );
}

export function ThemeToggleButton({
  compact = true,
  className = '',
}: {
  compact?: boolean;
  className?: string;
}) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
      title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E4E8F0] dark:border-[#293650] bg-white dark:bg-[#151F35] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED] dark:focus-visible:ring-[#8B5CF6] ${
        compact ? 'w-9 h-9' : 'px-3 py-1.5 text-xs font-medium'
      } ${className}`}
    >
      {isDark ? (
        <Sun className="w-4 h-4 text-[#38BDF8]" aria-hidden="true" />
      ) : (
        <Moon className="w-4 h-4 text-[#7C3AED]" aria-hidden="true" />
      )}
      {!compact && <span>{isDark ? 'Light' : 'Dark'}</span>}
    </button>
  );
}

export function MpCopyButton({
  value,
  label = 'Copy',
  className = '',
}: {
  value: string;
  label?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#E4E8F0] dark:border-[#293650] bg-white dark:bg-[#151F35] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] text-[#172033] dark:text-[#F8FAFC] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED] dark:focus-visible:ring-[#8B5CF6] ${className}`}
    >
      {copied ? (
        <>
          <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
          <span>Copied</span>
        </>
      ) : (
        <>
          <Copy className="w-3.5 h-3.5 text-[#596579] dark:text-[#A7B1C5]" />
          <span>{label}</span>
        </>
      )}
    </button>
  );
}

export function MpSkeleton({ className = '' }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`mp-skeleton rounded-lg border border-[#E4E8F0] dark:border-[#293650] ${className}`}
    />
  );
}

interface MpModalProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  maxWidthClass?: string;
  children: React.ReactNode;
}

export function MpModal({
  open,
  onClose,
  title,
  subtitle,
  maxWidthClass = 'max-w-2xl',
  children,
}: MpModalProps) {
  const backdropRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useGsapModal(open, backdropRef, dialogRef);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      ref={backdropRef}
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-[#0B1020]/70 backdrop-blur-[3px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        className={`bg-white dark:bg-[#151F35] border border-[#E4E8F0] dark:border-[#293650] rounded-2xl shadow-[0_24px_60px_rgba(11,16,32,0.28)] dark:shadow-[0_28px_72px_rgba(0,0,0,0.65)] w-full ${maxWidthClass} max-h-[88vh] flex flex-col overflow-hidden text-[#172033] dark:text-[#F8FAFC]`}
        onClick={(e) => e.stopPropagation()}
      >
        {(title || subtitle) && (
          <div className="px-6 py-4 border-b border-[#E4E8F0] dark:border-[#293650] flex items-center justify-between gap-4 shrink-0 bg-[#F7F8FC]/60 dark:bg-[#10182B]/70">
            <div className="min-w-0">
              {subtitle && (
                <div className="text-xs text-[#596579] dark:text-[#A7B1C5] truncate">{subtitle}</div>
              )}
              {title && (
                <div className="text-base font-semibold text-[#172033] dark:text-[#F8FAFC] truncate mt-0.5">
                  {title}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="p-2 rounded-lg text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        <div className="overflow-y-auto flex-1">{children}</div>
      </div>
    </div>
  );
}

export interface MpTabItem {
  id: string;
  label: React.ReactNode;
  badge?: React.ReactNode;
}

export function MpTabs({
  tabs,
  activeId,
  onChange,
  className = '',
}: {
  tabs: ReadonlyArray<MpTabItem>;
  activeId: string;
  onChange: (id: string) => void;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      className={`inline-flex items-center gap-1 p-1 rounded-xl bg-[#F0F2FA] dark:bg-[#10182B] border border-[#E4E8F0] dark:border-[#293650] overflow-x-auto max-w-full ${className}`}
    >
      {tabs.map((tab) => {
        const active = tab.id === activeId;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.id)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
              active
                ? 'bg-white dark:bg-[#1B2740] text-[#172033] dark:text-[#F8FAFC] shadow-xs border border-[#E4E8F0] dark:border-[#293650]'
                : 'text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] border border-transparent'
            }`}
          >
            <span>{tab.label}</span>
            {tab.badge}
          </button>
        );
      })}
    </div>
  );
}

export function MpDropdown({
  trigger,
  open,
  onOpenChange,
  align = 'right',
  widthClass = 'w-64',
  children,
}: {
  trigger: React.ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  align?: 'left' | 'right';
  widthClass?: string;
  children: React.ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointer = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        onOpenChange(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onOpenChange(false);
    };
    document.addEventListener('mousedown', handlePointer);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointer);
      window.removeEventListener('keydown', handleKey);
    };
  }, [open, onOpenChange]);

  return (
    <div ref={rootRef} className="relative inline-flex">
      {trigger}
      {open && (
        <div
          className={`mp-dropdown-enter absolute top-full mt-2 z-50 ${
            align === 'right' ? 'right-0' : 'left-0'
          } ${widthClass} bg-white dark:bg-[#151F35] border border-[#E4E8F0] dark:border-[#293650] rounded-xl shadow-[0_18px_40px_rgba(11,16,32,0.14)] dark:shadow-[0_22px_48px_rgba(0,0,0,0.55)] overflow-hidden`}
        >
          {children}
        </div>
      )}
    </div>
  );
}

export function MpTooltip({
  text,
  children,
}: {
  text: string;
  children: React.ReactNode;
}) {
  return (
    <span className="relative inline-flex group">
      {children}
      <span
        role="tooltip"
        className="pointer-events-none opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-150 absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 z-40 px-2.5 py-1 rounded-md bg-[#172033] dark:bg-[#1B2740] border border-[#293650] text-[11px] font-medium text-[#F8FAFC] whitespace-nowrap shadow-md"
      >
        {text}
      </span>
    </span>
  );
}

export function MpEmptyState({
  icon,
  title,
  description,
  action,
  className = '',
}: {
  icon?: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-xl border border-dashed border-[#E4E8F0] dark:border-[#293650] bg-[#F7F8FC]/60 dark:bg-[#10182B]/60 p-10 text-center space-y-3 ${className}`}
    >
      {icon && (
        <div className="w-11 h-11 rounded-xl bg-white dark:bg-[#151F35] border border-[#E4E8F0] dark:border-[#293650] flex items-center justify-center mx-auto text-[#7C3AED] dark:text-[#8B5CF6]">
          {icon}
        </div>
      )}
      <div className="space-y-1 max-w-md mx-auto">
        <p className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">{title}</p>
        <p className="text-xs text-[#596579] dark:text-[#A7B1C5] leading-relaxed">{description}</p>
      </div>
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}

export function MpErrorState({
  title = 'Unable to load workspace data',
  message,
  onRetry,
  className = '',
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={`rounded-xl border border-rose-500/25 bg-rose-500/8 dark:bg-rose-500/12 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${className}`}
    >
      <div className="flex items-start gap-3">
        <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
        <div>
          <p className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">{title}</p>
          <p className="text-xs text-[#596579] dark:text-[#A7B1C5] mt-0.5">{message}</p>
        </div>
      </div>
      {onRetry && (
        <MpButton variant="outline" size="sm" onClick={onRetry}>
          <RefreshCw className="w-3.5 h-3.5" />
          Retry
        </MpButton>
      )}
    </div>
  );
}

export function MpPagination({
  page,
  totalPages,
  totalItems,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  totalItems: number;
  onPageChange: (nextPage: number) => void;
}) {
  if (totalPages <= 1) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-xs text-[#596579] dark:text-[#A7B1C5]">
      <span className="tabular-nums">
        Page <strong className="text-[#172033] dark:text-[#F8FAFC]">{page}</strong> of{' '}
        <strong className="text-[#172033] dark:text-[#F8FAFC]">{totalPages}</strong> · {totalItems}{' '}
        total
      </span>
      <div className="inline-flex items-center gap-1.5">
        <MpButton
          variant="outline"
          size="xs"
          disabled={page <= 1}
          onClick={() => onPageChange(Math.max(1, page - 1))}
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          Previous
        </MpButton>
        <MpButton
          variant="outline"
          size="xs"
          disabled={page >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
        >
          Next
          <ChevronRight className="w-3.5 h-3.5" />
        </MpButton>
      </div>
    </div>
  );
}
