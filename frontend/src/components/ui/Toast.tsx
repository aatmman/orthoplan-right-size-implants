import React from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  tone?: "success" | "info" | "warning" | "danger";
}

export interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

const TONE_STYLE: Record<NonNullable<ToastItem["tone"]>, { ring: string; icon: React.ReactNode; bg: string }> = {
  success: {
    ring: "border-success-border",
    bg: "bg-success-soft",
    icon: <CheckCircle2 className="h-4 w-4 text-success" />,
  },
  info: {
    ring: "border-primary-border",
    bg: "bg-primary-soft",
    icon: <Info className="h-4 w-4 text-primary" />,
  },
  warning: {
    ring: "border-warning-border",
    bg: "bg-warning-soft",
    icon: <AlertCircle className="h-4 w-4 text-warning" />,
  },
  danger: {
    ring: "border-danger-border",
    bg: "bg-danger-soft",
    icon: <AlertCircle className="h-4 w-4 text-danger" />,
  },
};

export const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-5 right-5 z-50 flex w-full max-w-sm flex-col gap-2.5"
    >
      {toasts.map((t) => {
        const style = TONE_STYLE[t.tone ?? "info"];
        return (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-3 rounded-xl border p-3.5 shadow-lg ${style.ring} ${style.bg}`}
          >
            <div className="mt-0.5 shrink-0">{style.icon}</div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-primary">{t.title}</div>
              {t.description && <div className="mt-0.5 text-xs text-secondary">{t.description}</div>}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="Dismiss notification"
              className="rounded p-1 text-muted hover:bg-hover hover:text-primary"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};