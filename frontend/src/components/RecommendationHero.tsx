import React from "react";
import { CheckCircle2, Sparkles } from "lucide-react";
import { Badge, Card } from "./ui";
import type { CatalogItem, FemurMeasurements, SizePrediction } from "../types";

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

  const whyText = `Based on the patient's measured femoral head diameter (${measurements.head_diameter_mm.toFixed(
    1
  )} mm, Δ ${headDelta >= 0 ? "+" : ""}${headDelta.toFixed(
    1
  )} mm), neck-shaft angle (${measurements.neck_shaft_angle_deg.toFixed(
    1
  )}°, Δ ${nsaDelta >= 0 ? "+" : ""}${nsaDelta.toFixed(
    1
  )}°), and endosteal canal width (${measurements.canal_width_mm.toFixed(
    1
  )} mm, Δ ${canalDelta >= 0 ? "+" : ""}${canalDelta.toFixed(
    1
  )} mm), ${prediction.predicted_label} provides the closest anatomical match with a ${score.toFixed(
    1
  )}% fit score.`;

  const bracketSizes = [...prediction.margin_sizes].sort((a, b) => a - b);

  const getBracketRole = (sid: number) => {
    if (sid < prediction.predicted_size_id) return { label: "Undersized", tone: "neutral" as const };
    if (sid > prediction.predicted_size_id) return { label: "Oversized", tone: "warning" as const };
    return { label: "Ideal match", tone: "accent" as const };
  };

  return (
    <Card className="border-primary/20 bg-gradient-to-br from-surface via-surface to-primary-soft/50">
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
              <span className="font-mono text-lg font-bold tabular-nums text-ink">{score.toFixed(0)}%</span>
              <span className="text-xs text-ink-secondary">Fit</span>
            </div>
          </div>

          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="primary" icon={<Sparkles className="h-3.5 w-3.5" />}>
                Recommended implant
              </Badge>
              <Badge tone="accent">{prediction.confidence_band}</Badge>
            </div>
            <h2 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
              Recommended: {prediction.predicted_label}
            </h2>
            <p className="text-sm leading-relaxed text-ink-secondary">
              <strong className="font-semibold text-ink">Why this size?</strong> {whyText}
            </p>
          </div>
        </div>

        {/* Right: ±1 Neighbour Visual Fit Scale */}
        <div className="rounded-card border border-line bg-surface p-4 shadow-sm lg:col-span-5">
          <div className="mb-3 flex items-center justify-between text-xs">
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
                      S{String(sid).padStart(2, "0")}
                    </span>
                    {isIdeal && <CheckCircle2 className="h-4 w-4 text-accent" />}
                  </div>
                  <span
                    className={`mt-1 text-xs font-medium ${
                      isIdeal ? "text-accent" : role.tone === "warning" ? "text-warning" : "text-ink-secondary"
                    }`}
                  >
                    {role.label}
                  </span>
                  {row && (
                    <span className="mt-1 font-mono text-xs tabular-nums text-ink-muted">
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
