import React from "react";
import { CheckCircle2 } from "lucide-react";
import { Badge, Card } from "./ui";
import type { CatalogItem, FemurMeasurements, SizePrediction } from "../types";
import { sizeNo } from "../utils/sizes";

interface Props {
  measurements: FemurMeasurements;
  prediction: SizePrediction;
  catalog: CatalogItem[];
  selectedSizeId?: number;
  onSelectSize?: (sizeId: number) => void;
}

export const RecommendationHero: React.FC<Props> = ({
  measurements,
  prediction,
  catalog,
  selectedSizeId,
  onSelectSize,
}) => {
  const match = prediction.catalog_match;
  const score = Math.max(0, Math.min(100, prediction.fit_score_pct));
  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - score / 100);

  const headDelta = measurements.head_diameter_mm - match.head_diameter_mm;
  const nsaDelta = measurements.neck_shaft_angle_deg - match.neck_shaft_angle_deg;
  const canalDelta = measurements.canal_width_mm - match.canal_width_mm;

  const sign = (v: number) => (v >= 0 ? "+" : "");
  const headModular = match.head_modular === true;
  const matchedOn = headModular
    ? `Matched on endosteal canal width`
    : `Matched on femoral head diameter (${measurements.head_diameter_mm.toFixed(1)} mm, Δ ${sign(headDelta)}${headDelta.toFixed(1)} mm) and endosteal canal width`;
  const whyText = `${matchedOn} (${measurements.canal_width_mm.toFixed(1)} mm, Δ ${sign(canalDelta)}${canalDelta.toFixed(1)} mm): ${prediction.predicted_label} is the closest catalog match (${score.toFixed(1)}% fit score). ${headModular ? `The femoral head is a separate part (28 / 32 / 36 mm) that fits every SIGNATURE stem, so the patient's ${measurements.head_diameter_mm.toFixed(1)} mm head guides the cup and head choice, not the stem size. ` : ""}${measurements.neck_shaft_angle_confidence === "measured" ? `The neck-shaft angle (${measurements.neck_shaft_angle_deg.toFixed(0)}°, Δ ${sign(nsaDelta)}${nsaDelta.toFixed(0)}° from this stem) informs neck offset choice but does not change the stem size.` : "The neck-shaft angle could not be measured reliably on this mesh, so it is not used."}`;

  const bracketSizes = [...prediction.margin_sizes].sort((a, b) => a - b);

  const getBracketRole = (sid: number) => {
    if (sid < prediction.predicted_size_id) return { label: "Undersized", tone: "neutral" as const };
    if (sid > prediction.predicted_size_id) return { label: "Oversized", tone: "warning" as const };
    return { label: "Ideal match", tone: "accent" as const };
  };

  return (
    <Card className="border-primary/20 shadow-card-hover">
      <div className="grid gap-6 lg:grid-cols-12 lg:items-center">
        {/* Left: Primary Recommendation + Confidence Ring */}
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center lg:col-span-7">
          <div className="relative flex h-24 w-24 shrink-0 items-center justify-center">
            <svg className="h-24 w-24 -rotate-90" viewBox="0 0 96 96" aria-hidden="true">
              <circle
                cx="48"
                cy="48"
                r={radius}
                fill="none"
                stroke="var(--border-default)"
                strokeWidth="8"
              />
              <circle
                cx="48"
                cy="48"
                r={radius}
                fill="none"
                stroke="var(--color-accent)"
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="font-mono text-2xl font-bold tabular-nums text-ink">{score.toFixed(0)}%</span>
              <span className="text-sm text-ink-secondary">Fit</span>
            </div>
          </div>

          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="primary">Recommended implant</Badge>
              <Badge tone="accent">{prediction.confidence_band}</Badge>
            </div>
            <h2 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
              Recommended: {prediction.predicted_label}
            </h2>
            <p className="text-base leading-relaxed text-ink-secondary">
              <strong className="font-semibold text-ink">Why this size?</strong> {whyText}
            </p>
          </div>
        </div>

        {/* Right: ±1 Neighbour Visual Fit Scale */}
        <div className="rounded-card border border-line bg-surface p-5 shadow-sm lg:col-span-5">
          <div className="mb-3 flex items-center justify-between text-sm">
            <span className="font-semibold text-ink">±1 Surgical fit scale</span>
            <span className="text-ink-secondary">Undersized → Ideal → Oversized</span>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            {bracketSizes.map((sid) => {
              const role = getBracketRole(sid);
              const isIdeal = sid === prediction.predicted_size_id;
              const isSelected = selectedSizeId === sid;
              const row = catalog.find((c) => c.size_id === sid);
              return (
                <button
                  key={sid}
                  type="button"
                  onClick={() => onSelectSize?.(sid)}
                  className={`flex flex-col items-start rounded-lg border p-2.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                    isSelected
                      ? "border-primary bg-primary-soft ring-1 ring-primary/30"
                      : isIdeal
                        ? "border-accent/40 bg-accent-soft/60 hover:border-accent"
                        : "border-line bg-subtle/40 hover:border-line-strong"
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-1">
                    <span className="font-mono text-sm font-bold text-ink">
                      S{sizeNo(sid)}
                    </span>
                    {isIdeal && <CheckCircle2 className="h-4 w-4 text-accent" />}
                  </div>
                  <span
                    className={`mt-1.5 text-sm font-semibold ${
                      isIdeal ? "text-accent" : role.tone === "warning" ? "text-warning" : "text-ink-secondary"
                    }`}
                  >
                    {role.label}
                  </span>
                  {row && (
                    <span className="mt-1.5 font-mono text-sm tabular-nums text-ink-muted">
                      {row.canal_width_mm} mm
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </Card>
  );
};
