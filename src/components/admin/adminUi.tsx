import React from 'react';
import { AlertTriangle, CheckCircle2, Info, Loader2, X } from 'lucide-react';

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
  if (!open) return null;
  const confirmDisabled =
    busy || (requireTypedText ? typedValue.trim() !== requireTypedText : false);

  const btnStyle =
    tone === 'danger'
      ? 'bg-red-600 hover:bg-red-500 text-white'
      : tone === 'warning'
      ? 'bg-amber-600 hover:bg-amber-500 text-white'
      : 'bg-emerald-600 hover:bg-emerald-500 text-white';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onCancel}
    >
      <div
        className="max-w-md w-full bg-[#111827] border border-slate-800 rounded-xl p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <AlertTriangle
              className={`w-5 h-5 shrink-0 ${
                tone === 'danger'
                  ? 'text-red-400'
                  : tone === 'warning'
                  ? 'text-amber-400'
                  : 'text-emerald-400'
              }`}
            />
            <h3 className="text-base font-semibold text-slate-100">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close confirmation"
            className="text-slate-400 hover:text-slate-200 p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-slate-300 leading-relaxed">{description}</p>

        {requireTypedText && onTypedChange && (
          <div className="space-y-1.5">
            <label className="block text-xs text-slate-400">
              Type <span className="font-mono text-slate-200">{requireTypedText}</span> to confirm:
            </label>
            <input
              type="text"
              value={typedValue}
              onChange={(e) => onTypedChange(e.target.value)}
              placeholder={requireTypedText}
              className="w-full px-3 py-2 text-xs font-mono bg-[#090E1A] border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-red-500"
            />
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800/80">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={confirmDisabled}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg disabled:opacity-50 transition-colors ${btnStyle}`}
          >
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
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
    <div className="p-8 rounded-xl bg-[#111827] border border-slate-800/80 text-center space-y-3">
      <div className="w-9 h-9 rounded-lg bg-[#090E1A] border border-slate-800 flex items-center justify-center mx-auto">
        <Info className="w-4 h-4 text-slate-400" />
      </div>
      <div className="text-sm font-semibold text-slate-200">{title}</div>
      <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">{description}</p>
      {action && <div className="pt-1">{action}</div>}
    </div>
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
    accent === 'blue' ? 'bg-blue-500' : accent === 'amber' ? 'bg-amber-500' : 'bg-emerald-500';

  return (
    <section className="bg-[#111827] border border-slate-800/80 rounded-xl p-5 space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-slate-100">{title}</h3>
        {subtitle && <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>}
      </div>

      {items.length === 0 ? (
        <div className="py-6 text-center text-xs text-slate-500">
          No persisted records available for this distribution yet.
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const pct = Math.max(2, Math.round((item.value / maxVal) * 100));
            return (
              <div key={item.label} className="space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-300 truncate">{item.label}</span>
                  <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums">
                    {item.secondary && <span className="text-slate-500">{item.secondary}</span>}
                    <span className="text-slate-100 font-medium">{valueFormatter(item.value)}</span>
                  </div>
                </div>
                <div className="h-2 rounded-full bg-[#090E1A] overflow-hidden border border-slate-800/60">
                  <div className={`h-full rounded-full ${barColor}`} style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function TimelineColumnChart({
  title,
  subtitle,
  buckets,
  valueFormatter = (v) => String(v),
  barColor = '#10B981',
}: {
  title: string;
  subtitle?: string;
  buckets: Array<{ label: string; value: number }>;
  valueFormatter?: (v: number) => string;
  barColor?: string;
}) {
  const maxVal = Math.max(1, ...buckets.map((b) => b.value));
  const total = buckets.reduce((acc, b) => acc + b.value, 0);

  return (
    <section className="bg-[#111827] border border-slate-800/80 rounded-xl p-5 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">{title}</h3>
          {subtitle && <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>}
        </div>
        <span className="font-mono text-xs text-slate-300 tabular-nums shrink-0">
          Total: {valueFormatter(total)}
        </span>
      </div>

      {buckets.length === 0 ? (
        <div className="h-36 flex items-center justify-center text-xs text-slate-500">
          No historical points recorded yet.
        </div>
      ) : (
        <div className="h-36 flex items-end gap-2 pt-4 border-b border-slate-800/80 pb-2">
          {buckets.map((b) => {
            const hPct = b.value === 0 ? 4 : Math.max(8, Math.round((b.value / maxVal) * 100));
            return (
              <div
                key={b.label}
                className="flex-1 flex flex-col items-center justify-end gap-1.5 h-full min-w-0"
                title={`${b.label}: ${valueFormatter(b.value)}`}
              >
                <span className="text-[10px] font-mono text-slate-400 tabular-nums truncate">
                  {b.value > 0 ? valueFormatter(b.value) : '0'}
                </span>
                <div className="w-full flex-1 flex items-end justify-center">
                  <div
                    className="w-full max-w-[32px] rounded-t-md transition-all"
                    style={{
                      height: `${hPct}%`,
                      backgroundColor: b.value > 0 ? barColor : '#1E293B',
                    }}
                  />
                </div>
                <span className="text-[10px] font-mono text-slate-500 truncate w-full text-center">
                  {b.label}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </section>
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
          className={`p-3.5 rounded-xl border text-xs flex items-start justify-between gap-3 shadow-lg ${
            t.tone === 'success'
              ? 'bg-[#0C1322] border-emerald-500/50 text-emerald-200'
              : 'bg-[#0C1322] border-red-500/50 text-red-200'
          }`}
        >
          <div className="flex items-start gap-2">
            {t.tone === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            )}
            <span className="leading-relaxed">{t.message}</span>
          </div>
          <button
            type="button"
            onClick={() => onDismiss(t.id)}
            aria-label="Dismiss notification"
            className="text-slate-400 hover:text-slate-200 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
