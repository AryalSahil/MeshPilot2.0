import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Loader2, X } from 'lucide-react';
import { useGsapModal } from '../../lib/gsapAnimations.ts';

type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'inverted';
type ButtonSize = 'xs' | 'sm' | 'md' | 'lg';

interface MpButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  fullWidth?: boolean;
}

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'bg-black text-white hover:bg-[#222222] active:bg-black border border-black shadow-[0_1px_2px_rgba(0,0,0,0.08)]',
  secondary:
    'bg-[#F7F7F7] text-[#111111] hover:bg-[#EDEDED] border border-[#E5E5E5]',
  outline:
    'bg-white text-[#111111] hover:bg-[#F7F7F7] border border-[#E5E5E5] hover:border-[#CCCCCC]',
  ghost:
    'bg-transparent text-[#666666] hover:text-[#111111] hover:bg-[#F7F7F7] border border-transparent',
  inverted:
    'bg-white text-black hover:bg-[#EDEDED] border border-white',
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
      className={`inline-flex items-center justify-center gap-2 font-medium rounded-lg transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black focus-visible:ring-offset-2 focus-visible:ring-offset-white ${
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
  interactive?: boolean;
}

export function MpCard({
  soft = false,
  interactive = false,
  className = '',
  children,
  ...rest
}: MpCardProps) {
  return (
    <div
      className={`rounded-xl border border-[#E5E5E5] ${
        soft ? 'bg-[#F7F7F7]' : 'bg-white'
      } ${
        interactive
          ? 'transition-all duration-150 hover:border-[#BDBDBD] hover:shadow-[0_6px_20px_rgba(0,0,0,0.04)]'
          : ''
      } ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}

export const MP_INPUT_CLASS =
  'w-full px-3.5 py-2.5 text-sm bg-white border border-[#E5E5E5] rounded-lg text-[#111111] placeholder:text-[#888888] transition-colors duration-150 focus:outline-none focus:border-black focus:ring-1 focus:ring-black disabled:bg-[#F7F7F7] disabled:text-[#888888] disabled:cursor-not-allowed';

export const MP_SELECT_CLASS =
  'px-3 py-2 text-sm bg-white border border-[#E5E5E5] rounded-lg text-[#111111] transition-colors duration-150 focus:outline-none focus:border-black focus:ring-1 focus:ring-black disabled:bg-[#F7F7F7] disabled:text-[#888888]';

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

type BadgeTone = 'black' | 'soft' | 'outline' | 'dark' | 'inverted';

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
    black: 'bg-black text-white border-black',
    dark: 'bg-[#111111] text-white border-[#111111]',
    soft: 'bg-[#F7F7F7] text-[#111111] border-[#E5E5E5]',
    outline: 'bg-white text-[#666666] border-[#E5E5E5]',
    inverted: 'bg-white text-black border-white',
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md border text-[11px] font-medium whitespace-nowrap shrink-0 ${tones[tone]} ${className}`}
    >
      {children}
    </span>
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
      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#E5E5E5] bg-white hover:bg-[#F7F7F7] text-[#111111] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black ${className}`}
    >
      {copied ? (
        <>
          <Check className="w-3.5 h-3.5 text-black" />
          <span>Copied</span>
        </>
      ) : (
        <>
          <Copy className="w-3.5 h-3.5 text-[#666666]" />
          <span>{label}</span>
        </>
      )}
    </button>
  );
}

export function MpSkeleton({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" className={`mp-skeleton rounded-lg border border-[#EFEFEF] ${className}`} />;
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
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        className={`bg-white border border-[#E5E5E5] rounded-2xl shadow-[0_24px_60px_rgba(0,0,0,0.18)] w-full ${maxWidthClass} max-h-[88vh] flex flex-col overflow-hidden text-[#111111]`}
        onClick={(e) => e.stopPropagation()}
      >
        {(title || subtitle) && (
          <div className="px-6 py-4 border-b border-[#E5E5E5] flex items-center justify-between gap-4 shrink-0">
            <div className="min-w-0">
              {subtitle && <div className="text-xs text-[#666666] truncate">{subtitle}</div>}
              {title && (
                <div className="text-base font-semibold text-[#111111] truncate mt-0.5">{title}</div>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="p-2 rounded-lg text-[#666666] hover:text-black hover:bg-[#F7F7F7] transition-colors cursor-pointer"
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
