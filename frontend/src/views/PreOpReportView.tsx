import React from "react";
import { Activity, Printer, CheckCircle2, ShieldCheck, Download, AlertTriangle } from "lucide-react";
import { Badge, Card, InfoBanner, Stat } from "../components/ui";
import type { CaseMeta, FemurMeasurements, SimulationParamsState, SimulationResult, SizePrediction } from "../types";

interface Props {
  meta: CaseMeta;
  measurements: FemurMeasurements;
  prediction: SizePrediction;
  simulation: SimulationResult | null;
  simParams: SimulationParamsState;
  snapshotDataUrl: string | null;
}

export const PreOpReportView: React.FC<Props> = ({
  meta,
  measurements,
  prediction,
  simulation,
  simParams,
  snapshotDataUrl,
}) => {
  const today = new Date().toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });

  const formatDate = (d: Date) => d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="no-print flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-4 rounded-xl border border-line bg-surface/80 shadow-card">
        <div>
          <h2 className="text-lg font-semibold text-ink">Pre-operative planning summary</h2>
          <p className="text-sm text-ink-secondary">
            Formatted for single-page clinical review or PDF export · Generated {formatDate(new Date())}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
          >
            <Printer className="h-4 w-4" /> Print / Save PDF
          </button>
        </div>
      </div>

      {/* Report Card - Enhanced */}
      <Card className="print-only-page mx-auto max-w-4xl space-y-6 p-6 sm:p-8 bg-gradient-to-br from-surface via-surface to-primary-soft/20 border-primary/20 shadow-card-hover">
        {/* Report Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line/50 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-soft text-primary">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-ink">OrthoPlan · Pre-Op Summary Report</h1>
              <p className="text-sm text-ink-secondary">Right-Size Hip Femoral Stem Planning · Generated {today}</p>
            </div>
          </div>
          <div className="text-right text-sm">
            <div className="font-mono font-semibold text-ink">{meta.case_id}</div>
            <div className="mt-1 flex items-center justify-end gap-1.5 text-ink-secondary">
              <Badge tone="primary">{meta.modality.replace("_", " ")}</Badge>
              <Badge tone={meta.is_synthetic ? "warning" : "success"}>
                {meta.is_synthetic ? "Synthetic demo" : "User STL"}
              </Badge>
            </div>
          </div>
        </div>

        {/* Recommended Size & Fit Status - Enhanced */}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="relative rounded-xl border border-primary/20 bg-primary-soft/30 p-4 shadow-sm">
            <div className="absolute -top-2 -right-2 flex h-6 w-6 items-center justify-center rounded-full bg-primary text-white">
              <CheckCircle2 className="h-3.5 w-3.5" />
            </div>
            <div className="text-sm font-semibold text-primary">Recommended implant</div>
            <div className="mt-1 text-3xl font-bold tracking-tight text-ink">{prediction.predicted_label}</div>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
              <span className="text-ink-secondary">±1 Surgical bracket:</span>
              <span className="font-mono font-medium text-ink">
                {prediction.margin_sizes.map((s) => `S${String(s).padStart(2, "0")}`).join(" · ")}
              </span>
            </div>
            <div className="mt-2 flex items-center gap-2 text-xs">
              <span className="text-ink-secondary">Fit score:</span>
              <span className="font-mono font-semibold text-accent">{prediction.fit_score_pct.toFixed(1)}%</span>
              <Badge tone="primary">{prediction.confidence_band}</Badge>
            </div>
          </div>

          <div className="relative rounded-xl border border-line bg-subtle/40 p-4">
            <div className="absolute -top-2 -right-2 flex h-6 w-6 items-center justify-center rounded-full bg-accent-soft text-accent">
              <ShieldCheck className="h-3.5 w-3.5" />
            </div>
            <div className="text-sm font-semibold text-ink-secondary">3D simulation fit status</div>
            <div className="mt-1.5">
              <Badge
                tone={
                  simulation?.status === "OPTIMAL_FIT"
                    ? "success"
                    : simulation?.status === "CORTICAL_BREACH_RISK"
                    ? "danger"
                    : "warning"
                }
              >
                {simulation?.status.replace(/_/g, " ") ?? "Pending"}
              </Badge>
            </div>
            <div className="mt-2 font-mono text-sm text-ink-secondary">
              VV {simParams.varus_valgus_deg.toFixed(1)}° · Ant {simParams.anteversion_deg.toFixed(0)}° · Seat{" "}
              {simParams.seating_offset_mm.toFixed(1)} mm
              {simParams.neck_offset_mode === "high" && " · High offset"}
            </div>
            {simulation && (
              <div className="mt-2 flex flex-wrap gap-2">
                <div className="flex items-center gap-1.5 rounded-lg border border-accent/30 bg-accent-soft px-2.5 py-1.5 text-xs font-mono font-semibold text-accent">
                  <span>Clearance</span>
                  <span className={simulation.min_endosteal_clearance_mm < 0.8 ? "text-warning" : "font-semibold"}>
                    {simulation.min_endosteal_clearance_mm.toFixed(2)} mm
                  </span>
                </div>
                <div className="flex items-center gap-1.5 rounded-lg border border-primary/30 bg-primary-soft px-2.5 py-1.5 text-xs font-mono font-semibold text-primary">
                  <span>Canal fill</span>
                  <span className={simulation.canal_fill_pct < 72 ? "text-warning" : "font-semibold"}>
                    {simulation.canal_fill_pct.toFixed(1)}%
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Patient Measurements + 3D Snapshot - Enhanced */}
        <div className="grid gap-5 sm:grid-cols-12">
          <div className="sm:col-span-7">
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary-soft text-primary">
                <ShieldCheck className="h-3.5 w-3.5" />
              </div>
              Patient morphometry (approximate, demo-grade)
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <Stat
                label="Femoral head diameter"
                value={measurements.head_diameter_mm.toFixed(2)}
                unit="mm"
              />
              <Stat
                label="Neck-shaft angle"
                value={measurements.neck_shaft_angle_deg.toFixed(2)}
                unit="°"
              />
              <Stat
                label="Endosteal canal width"
                value={measurements.canal_width_mm.toFixed(2)}
                unit="mm"
                tone="primary"
              />
              <Stat
                label="Cortical outer diameter"
                value={measurements.cortical_outer_diameter_mm.toFixed(2)}
                unit="mm"
              />
              {simulation && (
                <>
                  <Stat
                    label="Predicted leg length Δ"
                    value={`${simulation.leg_length_delta_mm >= 0 ? "+" : ""}${simulation.leg_length_delta_mm.toFixed(2)}`}
                    unit="mm"
                    tone={Math.abs(simulation.leg_length_delta_mm) > 5 ? "warning" : "default"}
                    helper="Target: ±5.0 mm"
                  />
                  <Stat
                    label="Predicted femoral offset Δ"
                    value={`${simulation.femoral_offset_delta_mm >= 0 ? "+" : ""}${simulation.femoral_offset_delta_mm.toFixed(2)}`}
                    unit="mm"
                    tone={Math.abs(simulation.femoral_offset_delta_mm) > 6 ? "warning" : "default"}
                    helper="Target: ±6.0 mm"
                  />
                </>
              )}
            </div>
          </div>

          <div className="sm:col-span-5">
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent-soft text-accent">
                <Activity className="h-3.5 w-3.5" />
              </div>
              3D viewport snapshot
            </h3>
            {snapshotDataUrl ? (
              <div className="relative overflow-hidden rounded-xl border border-line bg-ink shadow-sm">
                <img
                  src={snapshotDataUrl}
                  alt="3D Pre-Op Viewport Snapshot"
                  className="w-full object-contain"
                />
                <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-ink/80 to-transparent p-2.5 text-xs text-white">
                  3D Pre-Op Simulator snapshot · Drag/orbit/zoom captured at {formatDate(new Date())}
                </div>
              </div>
            ) : (
              <div className="flex h-56 items-center justify-center rounded-xl border-2 border-dashed border-line-strong bg-subtle/40 p-4 text-center text-sm text-ink-secondary">
                <div className="flex flex-col items-center gap-2">
                  <Activity className="h-8 w-8 text-ink-muted" />
                  <span>Visit the 3D Pre-Op Simulator to capture a live 3D snapshot for this report.</span>
                  <span className="text-xs font-mono text-ink-muted">Press "Export PNG" in the viewport toolbar</span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Simulation Details - Enhanced */}
        {simulation && (
          <div className="rounded-xl border border-line bg-subtle/40 p-4">
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-100 text-emerald-600">
                <Download className="h-3.5 w-3.5" />
              </div>
              Simulation parameters & clearance metrics
            </h3>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="flex items-center gap-2 rounded-lg border border-line bg-surface p-3">
                <AlertTriangle className="h-4 w-4 text-warning" />
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-ink-secondary">Min endosteal clearance</div>
                  <div className="font-mono text-base font-semibold text-ink">{simulation.min_endosteal_clearance_mm.toFixed(2)} mm</div>
                  <div className="text-xs text-ink-secondary">Healthy: ≥ 0.8 mm</div>
                </div>
              </div>
              <div className="flex items-center gap-2 rounded-lg border border-line bg-surface p-3">
                <Download className="h-4 w-4 text-primary" />
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-ink-secondary">Canal fill percentage</div>
                  <div className="font-mono text-base font-semibold text-primary">{simulation.canal_fill_pct.toFixed(1)}%</div>
                  <div className="text-xs text-ink-secondary">Healthy: 72–95%</div>
                </div>
              </div>
              <div className="flex items-center gap-2 rounded-lg border border-line bg-surface p-3">
                <ShieldCheck className="h-4 w-4 text-accent" />
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-ink-secondary">Outer wall margin</div>
                  <div className="font-mono text-base font-semibold text-accent">{simulation.min_outer_wall_mm.toFixed(2)} mm</div>
                  <div className="text-xs text-ink-secondary">Cortical thickness buffer</div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Clinical Disclaimer - Enhanced */}
        <InfoBanner
          tone="info"
          title="Clinical disclaimer:"
          className="bg-gradient-to-r from-surface via-surface to-rose-50/50 border-rose-100"
        >
          Decision-support prototype, not for clinical use. Synthetic catalogs, hospital histories, and sample
          reconstructions are for research and educational demonstration only.
        </InfoBanner>

        {/* Footer */}
        <div className="border-t border-line/50 pt-4 text-center text-sm text-ink-secondary">
          <p className="font-mono">OrthoPlan Right-Size Implants — Pre-operative Planning Workstation</p>
          <p className="mt-1">Report generated for {meta.case_id} on {today} · All data synthetic for demonstration</p>
        </div>
      </Card>
    </div>
  );
};