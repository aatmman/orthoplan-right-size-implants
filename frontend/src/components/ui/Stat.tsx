import React from "react";
import { Info } from "lucide-react";
import { Tooltip } from "./Tooltip";

export interface StatProps {
  label: string;
  value: React.ReactNode;
  unit?: string;
  helper?: string;
  tooltip?: string;
  tone?: "default" | "primary" | "accent" | "success" | "warning" | "danger";
  className?: string;
  icon?: React.ReactNode;
}

const TONE_MAP: Record<NonNullable<StatProps["tone"]>, string> = {
  default: "text-primary",
  primary: "text-primary",
  accent: "text-accent",
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
};

export const Stat: React.FC<StatProps> = ({
  label,
  value,
  unit,
  helper,
  tooltip,
  tone = "default",
  className = "",
  icon,
}) => {
  return (
    <div
      className={`card-interactive p-4 sm:p-5 ${className}`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-secondary">{label}</span>
        <div className="flex items-center gap-1">
          {icon}
          {tooltip && (
            <Tooltip content={tooltip}>
              <button
                type="button"
                aria-label={`More info about ${label}`}
                className="inline-flex h-5 w-5 items-center justify-center rounded-full text-muted transition-colors hover:bg-hover hover:text-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                <Info className="h-3.5 w-3.5" />
              </button>
            </Tooltip>
          )}
        </div>
      </div>
      <div
        className={`mt-2 flex items-baseline gap-1.5 font-mono text-3xl font-bold tracking-tight tabular-nums ${TONE_MAP[tone]}`}
      >
        <span>{value}</span>
        {unit && <span className="text-sm font-medium text-muted">{unit}</span>}
      </div>
      {helper && <div className="mt-1.5 text-sm leading-relaxed text-secondary">{helper}</div>}
    </div>
  );
};