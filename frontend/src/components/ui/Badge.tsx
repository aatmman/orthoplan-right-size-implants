import React from "react";

export type BadgeTone = "neutral" | "primary" | "accent" | "success" | "warning" | "danger";

export interface BadgeProps {
  tone?: BadgeTone;
  children: React.ReactNode;
  className?: string;
  icon?: React.ReactNode;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: "badge-neutral",
  primary: "badge-primary",
  accent: "badge-accent",
  success: "badge-success",
  warning: "badge-warning",
  danger: "badge-danger",
};

export const Badge: React.FC<BadgeProps> = ({ tone = "neutral", children, className = "", icon }) => {
  return (
    <span
      className={`inline-flex items-center gap-1.5 ${TONE_CLASSES[tone]} ${className}`}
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
  neutral: "bg-muted",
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
          <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${DOT_CLASSES[tone]}`} />
        )}
        <span className={`relative inline-flex h-2 w-2 rounded-full ${DOT_CLASSES[tone]}`} />
      </span>
      <span>{label}</span>
    </Badge>
  );
};