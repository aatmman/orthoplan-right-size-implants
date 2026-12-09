import React from "react";
import { AlertTriangle, CheckCircle2, Info, ShieldAlert } from "lucide-react";

export interface InfoBannerProps {
  tone?: "info" | "success" | "warning" | "danger";
  title?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}

const BANNER_STYLES: Record<
  NonNullable<InfoBannerProps["tone"]>,
  { wrapper: string; icon: React.ReactNode }
> = {
  info: {
    wrapper: "border-primary-border bg-primary-soft text-primary",
    icon: <Info className="h-4 w-4 shrink-0 text-primary" />,
  },
  success: {
    wrapper: "border-success-border bg-success-soft text-primary",
    icon: <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />,
  },
  warning: {
    wrapper: "border-warning-border bg-warning-soft text-primary",
    icon: <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />,
  },
  danger: {
    wrapper: "border-danger-border bg-danger-soft text-primary",
    icon: <ShieldAlert className="h-4 w-4 shrink-0 text-danger" />,
  },
};

export const InfoBanner: React.FC<InfoBannerProps> = ({
  tone = "info",
  title,
  children,
  action,
  className = "",
}) => {
  const s = BANNER_STYLES[tone];
  return (
    <div
      className={`flex flex-col gap-3 rounded-xl border px-4 py-3.5 text-sm sm:flex-row sm:items-center sm:justify-between sm:px-5 ${s.wrapper} ${className}`}
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5">{s.icon}</div>
        <div className="text-base leading-relaxed text-secondary">
          {title && <span className="font-semibold text-primary">{title} </span>}
          {children}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
};