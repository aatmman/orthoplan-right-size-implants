import React from "react";

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  padding?: "none" | "sm" | "md" | "lg";
  interactive?: boolean;
  elevated?: boolean;
}

const PADDING_MAP = {
  none: "",
  sm: "p-4 sm:p-5",
  md: "p-5 sm:p-6",
  lg: "p-6 sm:p-8",
};

export const Card: React.FC<CardProps> = ({
  padding = "md",
  interactive = false,
  elevated = false,
  className = "",
  children,
  ...rest
}) => {
  return (
    <div
      className={`rounded-card border border-line/90 bg-surface transition-all duration-200 ${
        elevated ? "shadow-elevated" : "shadow-card"
      } ${
        interactive ? "hover:-translate-y-0.5 hover:border-line-strong hover:shadow-card-hover" : ""
      } ${PADDING_MAP[padding]} ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
};
