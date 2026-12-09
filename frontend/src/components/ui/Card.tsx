import React from "react";

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  padding?: "none" | "sm" | "md" | "lg";
  interactive?: boolean;
}

const PADDING_MAP = {
  none: "",
  sm: "p-4",
  md: "p-5",
  lg: "p-6",
};

export const Card: React.FC<CardProps> = ({
  padding = "md",
  interactive = false,
  className = "",
  children,
  ...rest
}) => {
  return (
    <div
      className={`rounded-card border border-line bg-surface shadow-card ${
        interactive ? "transition-shadow duration-150 hover:shadow-card-hover" : ""
      } ${PADDING_MAP[padding]} ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
};
