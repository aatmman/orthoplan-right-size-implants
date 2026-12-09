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
}

const TONE_MAP: Record<NonNullable<StatProps["tone"]>, string> = {
  default: "text-ink",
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
}) => {
  return (
    <div className={`rounded-card border border-line bg-surface p-4 shadow-card ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-ink-secondary">{label}</span>
        {tooltip && (
          <Tooltip content={tooltip}>
            <button
              type="button"
              aria-label={`More info about ${label}`}
              className="inline-flex h-5 w-5 items-center justify-center rounded-full text-ink-muted hover:bg-subtle hover:text-ink-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              <Info className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
        )}
      </div>
      <div className={`mt-1.5 flex items-baseline gap-1.5 font-mono text-2xl font-semibold tabular-nums ${TONE_MAP[tone]}`}>
        <span>{value}</span>
        {unit && <span className="text-xs font-medium text-ink-muted">{unit}</span>}
      </div>
      {helper && <div className="mt-1 text-xs text-ink-secondary">{helper}</div>}
    </div>
  );
};
