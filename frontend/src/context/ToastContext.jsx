import { createContext, useCallback, useContext, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

const ToastContext = createContext(null);

const STYLES = {
  success: {
    box: 'border-emerald-200 bg-white text-[#0b1f16]',
    icon: <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />,
  },
  error: {
    box: 'border-[#f8c6c6] bg-white text-[#0b1f16]',
    icon: <AlertCircle className="h-5 w-5 text-[#dc2626] shrink-0" />,
  },
  info: {
    box: 'border-emerald-950/15 bg-white text-[#0b1f16]',
    icon: <Info className="h-5 w-5 text-emerald-700 shrink-0" />,
  },
};

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    ({ type = 'info', title, message, actionLabel, onAction, durationMs = 4500 }) => {
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [
        ...prev.slice(-3),
        { id, type, title, message, actionLabel, onAction },
      ]);
      if (durationMs > 0) {
        setTimeout(() => dismissToast(id), durationMs);
      }
      return id;
    },
    [dismissToast]
  );

  return (
    <ToastContext.Provider value={{ showToast, dismissToast }}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-4 z-50 mx-auto flex max-w-md flex-col gap-2 px-4">
        {toasts.map((toast) => {
          const style = STYLES[toast.type] || STYLES.info;
          return (
            <div
              key={toast.id}
              className={`pointer-events-auto flex items-start gap-3 rounded-2xl border p-3.5 shadow-lg shadow-emerald-950/10 transition-all ${style.box}`}
              role="status"
            >
              {style.icon}
              <div className="min-w-0 flex-1">
                {toast.title && <p className="text-sm font-semibold">{toast.title}</p>}
                {toast.message && <p className="text-xs text-slate-600">{toast.message}</p>}
              </div>
              {toast.actionLabel && typeof toast.onAction === 'function' && (
                <button
                  type="button"
                  onClick={() => {
                    toast.onAction();
                    dismissToast(toast.id);
                  }}
                  className="shrink-0 rounded-xl bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  {toast.actionLabel}
                </button>
              )}
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                className="rounded-lg p-1 text-slate-400 hover:bg-[#f2f7f4] hover:text-[#0b1f16]"
                aria-label="Dismiss notification"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within ToastProvider');
  }
  return ctx;
}
