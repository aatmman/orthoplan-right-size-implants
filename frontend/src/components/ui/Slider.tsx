import React, { useId } from "react";

export interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  ticks?: number[];
  formatValue?: (val: number) => string;
  onChange: (val: number) => void;
  helper?: string;
  className?: string;
}

export const Slider: React.FC<SliderProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  unit = "",
  ticks,
  formatValue,
  onChange,
  helper,
  className = "",
}) => {
  const id = useId();
  const pct = max === min ? 0 : Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));
  const formatted = formatValue ? formatValue(value) : `${value}`;
  const defaultTicks = ticks ?? [min, (min + max) / 2, max];

  return (
    <div className={`space-y-2 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-sm font-semibold text-ink">
          {label}
        </label>
        <span className="inline-flex items-center rounded-lg border border-primary/20 bg-primary-soft px-2.5 py-1 font-mono text-sm font-bold tabular-nums text-primary">
          {formatted}
          {unit ? ` ${unit}` : ""}
        </span>
      </div>

      <div className="relative pt-1">
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          style={{
            background: `linear-gradient(to right, var(--color-primary) 0%, var(--color-primary) ${pct}%, var(--border-default) ${pct}%, var(--border-default) 100%)`,
          }}
          className="clinical-slider w-full"
        />
      </div>

      <div className="flex items-center justify-between font-mono text-xs tabular-nums text-ink-muted">
        {defaultTicks.map((t, idx) => (
          <span key={idx}>
            {Number.isInteger(t) ? t : t.toFixed(1)}
            {unit ? unit : ""}
          </span>
        ))}
      </div>

      {helper && <p className="text-sm leading-relaxed text-ink-secondary">{helper}</p>}
    </div>
  );
};
