import React from "react";

export type BadgeTone = "neutral" | "primary" | "accent" | "success" | "warning" | "danger";

export interface BadgeProps {
  tone?: BadgeTone;
  children: React.ReactNode;
  className?: string;
  icon?: React.ReactNode;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: "border-line bg-subtle text-ink-secondary",
  primary: "border-primary/20 bg-primary-soft text-primary",
  accent: "border-accent/25 bg-accent-soft text-accent",
  success: "border-success/25 bg-success-soft text-success",
  warning: "border-warning/25 bg-warning-soft text-warning",
  danger: "border-danger/25 bg-danger-soft text-danger",
};

export const Badge: React.FC<BadgeProps> = ({ tone = "neutral", children, className = "", icon }) => {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold leading-none ${TONE_CLASSES[tone]} ${className}`}
    >
      {icon}
      {children}
    </span>
  );
};

export interface StatusPillProps {
  tone?: BadgeTone;
  label: string;
  pulse?: boolean;
  className?: string;
}

const DOT_CLASSES: Record<BadgeTone, string> = {
  neutral: "bg-ink-muted",
  primary: "bg-primary",
  accent: "bg-accent",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
};

export const StatusPill: React.FC<StatusPillProps> = ({
  tone = "neutral",
  label,
  pulse = false,
  className = "",
}) => {
  return (
    <Badge tone={tone} className={className}>
      <span className="relative flex h-2 w-2">
        {pulse && (
          <span
            className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${DOT_CLASSES[tone]}`}
          />
        )}
        <span className={`relative inline-flex h-2 w-2 rounded-full ${DOT_CLASSES[tone]}`} />
      </span>
      <span>{label}</span>
    </Badge>
  );
};
