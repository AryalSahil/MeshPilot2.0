import React from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { MP_INPUT_CLASS, MpButton, MpCard, MpModal } from '../ui/MonochromePrimitives.tsx';

export function formatInr(amount: number): string {
  return `₹${new Intl.NumberFormat('en-IN').format(Math.round(amount || 0))}`;
}

export function formatDateTime(ms: number): string {
  if (!ms) return '—';
  return new Date(ms).toLocaleString();
}

export interface ConfirmationModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'warning' | 'primary';
  requireTypedText?: string;
  typedValue?: string;
  onTypedChange?: (val: string) => void;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmationModal({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'danger',
  requireTypedText,
  typedValue = '',
  onTypedChange,
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmationModalProps) {
  const confirmDisabled =
    busy || (requireTypedText ? typedValue.trim() !== requireTypedText : false);

  return (
    <MpModal open={open} onClose={onCancel} maxWidthClass="max-w-md">
      <div className="p-6 space-y-4 text-[#172033] dark:text-[#F8FAFC]">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${
                tone === 'danger'
                  ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30'
                  : 'bg-[#F0F2FA] dark:bg-[#1B2740] text-[#7C3AED] dark:text-[#8B5CF6] border-[#E4E8F0] dark:border-[#293650]'
              }`}
            >
              <AlertTriangle className="w-4 h-4 shrink-0" />
            </div>
            <h3 className="text-base font-semibold text-[#172033] dark:text-[#F8FAFC]">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close confirmation"
            className="p-1.5 rounded-lg text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC] hover:bg-[#F0F2FA] dark:hover:bg-[#1B2740] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-[#596579] dark:text-[#A7B1C5] leading-relaxed">{description}</p>

        {requireTypedText && onTypedChange && (
          <div className="space-y-1.5">
            <label className="block text-xs text-[#596579] dark:text-[#A7B1C5]">
              Type <span className="font-mono font-semibold text-[#172033] dark:text-[#F8FAFC]">{requireTypedText}</span> to confirm:
            </label>
            <input
              type="text"
              value={typedValue}
              onChange={(e) => onTypedChange(e.target.value)}
              placeholder={requireTypedText}
              className={`${MP_INPUT_CLASS} py-2 text-xs font-mono`}
            />
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E4E8F0] dark:border-[#293650]">
          <MpButton variant="secondary" size="sm" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </MpButton>
          <MpButton
            variant={tone === 'danger' ? 'danger' : 'primary'}
            size="sm"
            loading={busy}
            disabled={confirmDisabled}
            onClick={onConfirm}
          >
            {confirmLabel}
          </MpButton>
        </div>
      </div>
    </MpModal>
  );
}

export function AdminEmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <MpCard className="p-10 text-center space-y-3">
      <div className="w-10 h-10 rounded-xl bg-[#7C3AED]/10 dark:bg-[#8B5CF6]/15 border border-[#7C3AED]/20 dark:border-[#8B5CF6]/25 flex items-center justify-center mx-auto">
        <Info className="w-4 h-4 text-[#7C3AED] dark:text-[#8B5CF6]" />
      </div>
      <div className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">{title}</div>
      <p className="text-xs text-[#596579] dark:text-[#A7B1C5] max-w-md mx-auto leading-relaxed">{description}</p>
      {action && <div className="pt-1">{action}</div>}
    </MpCard>
  );
}

export function HorizontalDistributionChart({
  title,
  subtitle,
  items,
  valueFormatter = (v) => String(v),
  accent = 'emerald',
}: {
  title: string;
  subtitle?: string;
  items: Array<{ label: string; value: number; secondary?: string }>;
  valueFormatter?: (v: number) => string;
  accent?: 'emerald' | 'blue' | 'amber';
}) {
  const maxVal = Math.max(1, ...items.map((i) => i.value));
  const barColor =
    accent === 'blue'
      ? 'bg-gradient-to-r from-[#0284C7] to-[#38BDF8]'
      : accent === 'amber'
        ? 'bg-gradient-to-r from-amber-500 to-amber-400'
        : 'bg-gradient-to-r from-[#7C3AED] to-[#38BDF8]';

  return (
    <MpCard className="p-5 space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">{title}</h3>
        {subtitle && <p className="text-xs text-[#596579] dark:text-[#A7B1C5] mt-0.5">{subtitle}</p>}
      </div>

      {items.length === 0 ? (
        <div className="py-6 text-center text-xs text-[#8791A3] dark:text-[#75819A]">
          No persisted records available for this distribution yet.
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const pct = Math.max(2, Math.round((item.value / maxVal) * 100));
            return (
              <div key={item.label} className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#172033] dark:text-[#F8FAFC] font-medium truncate">{item.label}</span>
                  <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums">
                    {item.secondary && (
                      <span className="text-[#8791A3] dark:text-[#75819A]">{item.secondary}</span>
                    )}
                    <span className="text-[#172033] dark:text-[#F8FAFC] font-semibold">
                      {valueFormatter(item.value)}
                    </span>
                  </div>
                </div>
                <div className="h-2 rounded-full bg-[#F0F2FA] dark:bg-[#10182B] overflow-hidden border border-[#E4E8F0] dark:border-[#293650]">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${barColor}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </MpCard>
  );
}

export function TimelineColumnChart({
  title,
  subtitle,
  buckets,
  valueFormatter = (v) => String(v),
  barColor = '#7C3AED',
}: {
  title: string;
  subtitle?: string;
  buckets: Array<{ label: string; value: number }>;
  valueFormatter?: (v: number) => string;
  barColor?: string;
}) {
  const maxVal = Math.max(1, ...buckets.map((b) => b.value));
  const total = buckets.reduce((acc, b) => acc + b.value, 0);
  const resolvedBarColor = barColor.startsWith('#') ? barColor : '#7C3AED';

  return (
    <MpCard className="p-5 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[#172033] dark:text-[#F8FAFC]">{title}</h3>
          {subtitle && <p className="text-xs text-[#596579] dark:text-[#A7B1C5] mt-0.5">{subtitle}</p>}
        </div>
        <span className="font-mono text-xs font-medium text-[#172033] dark:text-[#F8FAFC] tabular-nums shrink-0">
          Total: {valueFormatter(total)}
        </span>
      </div>

      {buckets.length === 0 ? (
        <div className="h-36 flex items-center justify-center text-xs text-[#8791A3] dark:text-[#75819A]">
          No historical points recorded yet.
        </div>
      ) : (
        <div className="h-36 flex items-end gap-2 pt-4 border-b border-[#E4E8F0] dark:border-[#293650] pb-2">
          {buckets.map((b) => {
            const hPct = b.value === 0 ? 4 : Math.max(8, Math.round((b.value / maxVal) * 100));
            return (
              <div
                key={b.label}
                className="flex-1 flex flex-col items-center justify-end gap-1.5 h-full min-w-0"
                title={`${b.label}: ${valueFormatter(b.value)}`}
              >
                <span className="text-[10px] font-mono text-[#596579] dark:text-[#A7B1C5] tabular-nums truncate">
                  {b.value > 0 ? valueFormatter(b.value) : '0'}
                </span>
                <div className="w-full flex-1 flex items-end justify-center">
                  <div
                    className={`w-full max-w-[32px] rounded-t-md transition-all duration-300 ${
                      b.value > 0 ? '' : 'bg-[#E4E8F0] dark:bg-[#1B2740]'
                    }`}
                    style={{
                      height: `${hPct}%`,
                      ...(b.value > 0 ? { backgroundColor: resolvedBarColor } : {}),
                    }}
                  />
                </div>
                <span className="text-[10px] font-mono text-[#8791A3] dark:text-[#75819A] truncate w-full text-center">
                  {b.label}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </MpCard>
  );
}

export interface AdminToast {
  id: number;
  tone: 'success' | 'error';
  message: string;
}

export function ToastStack({
  toasts,
  onDismiss,
}: {
  toasts: AdminToast[];
  onDismiss: (id: number) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-4 right-4 z-50 space-y-2 max-w-sm w-full px-4 sm:px-0">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`p-3.5 rounded-xl border text-xs flex items-start justify-between gap-3 shadow-[0_14px_34px_rgba(0,0,0,0.2)] backdrop-blur-md ${
            t.tone === 'success'
              ? 'bg-white dark:bg-[#151F35] border-emerald-500/35 text-[#172033] dark:text-[#F8FAFC]'
              : 'bg-white dark:bg-[#151F35] border-rose-500/40 text-[#172033] dark:text-[#F8FAFC]'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {t.tone === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-500 dark:text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-500 dark:text-rose-400 shrink-0 mt-0.5" />
            )}
            <span className="leading-relaxed font-medium">{t.message}</span>
          </div>
          <button
            type="button"
            onClick={() => onDismiss(t.id)}
            aria-label="Dismiss notification"
            className="shrink-0 p-0.5 rounded transition-colors cursor-pointer text-[#596579] dark:text-[#A7B1C5] hover:text-[#172033] dark:hover:text-[#F8FAFC]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
