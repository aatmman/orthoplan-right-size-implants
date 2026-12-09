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

const TONE_STYLE: Record<NonNullable<ToastItem["tone"]>, { ring: string; icon: React.ReactNode }> = {
  success: {
    ring: "border-success/25 bg-surface",
    icon: <CheckCircle2 className="h-4 w-4 text-success" />,
  },
  info: {
    ring: "border-primary/25 bg-surface",
    icon: <Info className="h-4 w-4 text-primary" />,
  },
  warning: {
    ring: "border-warning/25 bg-surface",
    icon: <AlertCircle className="h-4 w-4 text-warning" />,
  },
  danger: {
    ring: "border-danger/25 bg-surface",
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
            className={`pointer-events-auto flex items-start gap-3 rounded-card border p-3.5 shadow-elevated ${style.ring}`}
          >
            <div className="mt-0.5 shrink-0">{style.icon}</div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-ink">{t.title}</div>
              {t.description && <div className="mt-0.5 text-xs text-ink-secondary">{t.description}</div>}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="Dismiss notification"
              className="rounded p-1 text-ink-muted hover:bg-subtle hover:text-ink"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
