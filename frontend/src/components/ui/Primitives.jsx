import { X } from 'lucide-react';

const BUTTON_VARIANTS = {
  primary:
    'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-sm shadow-emerald-600/20 hover:from-emerald-700 hover:to-teal-700 active:from-emerald-800 active:to-teal-800 disabled:from-emerald-300 disabled:to-teal-300',
  secondary:
    'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 active:bg-emerald-200 disabled:bg-slate-100 disabled:text-slate-400',
  outline:
    'border border-emerald-200 bg-white text-emerald-800 hover:bg-emerald-50/70 active:bg-emerald-100 disabled:border-slate-200 disabled:text-slate-400',
  danger:
    'bg-[#fde8e8] text-[#b91c1c] border border-[#f8c6c6] hover:bg-[#fbd5d5] active:bg-[#f8b4b4] disabled:opacity-50',
  ghost: 'text-slate-600 hover:bg-emerald-50/70 hover:text-emerald-800',
};

const BUTTON_SIZES = {
  sm: 'h-9 px-3.5 text-xs rounded-xl',
  md: 'h-11 px-4 text-sm rounded-2xl',
  lg: 'h-12 px-5 text-sm rounded-2xl',
};

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  className = '',
  loading = false,
  disabled = false,
  type = 'button',
  ...props
}) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed ${
        BUTTON_VARIANTS[variant] || BUTTON_VARIANTS.primary
      } ${BUTTON_SIZES[size] || BUTTON_SIZES.md} ${className}`}
      {...props}
    >
      {loading && (
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
      )}
      {children}
    </button>
  );
}

export function Card({ children, className = '' }) {
  return (
    <div
      className={`min-w-0 overflow-hidden rounded-3xl border border-emerald-950/10 bg-white p-4 shadow-[0_2px_14px_-4px_rgba(11,31,22,0.07)] ${className}`}
    >
      {children}
    </div>
  );
}

const BADGE_TONES = {
  green: 'bg-emerald-50 text-emerald-800 border-emerald-200/80',
  orange: 'bg-emerald-50 text-emerald-800 border-emerald-200/80',
  blue: 'bg-emerald-50 text-emerald-800 border-emerald-200/80',
  emerald: 'bg-emerald-600 text-white border-emerald-600',
  teal: 'bg-teal-50 text-teal-800 border-teal-200/80',
  amber: 'bg-amber-50 text-amber-800 border-amber-200/80',
  rose: 'bg-[#fde8e8] text-[#b91c1c] border-[#f8c6c6]',
  slate: 'bg-[#f2f7f4] text-slate-600 border-emerald-950/10',
};

export function Badge({ children, tone = 'slate', className = '' }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
        BADGE_TONES[tone] || BADGE_TONES.slate
      } ${className}`}
    >
      {children}
    </span>
  );
}

export function Modal({ open, onClose, title, subtitle, children }) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[1200] flex items-end justify-center bg-[#0b1f16]/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4">
      <div
        className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl"
        role="dialog"
        aria-modal="true"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            {title && <h2 className="text-lg font-bold text-[#0b1f16]">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-slate-400 hover:bg-[#f2f7f4] hover:text-[#0b1f16]"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function EmptyState({ icon, title, description, action }) {
  return (
    <Card className="flex flex-col items-center py-8 text-center">
      {icon && (
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
          {icon}
        </div>
      )}
      <h3 className="text-sm font-bold text-[#0b1f16]">{title}</h3>
      {description && <p className="mt-1 max-w-xs text-xs text-slate-500">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </Card>
  );
}
