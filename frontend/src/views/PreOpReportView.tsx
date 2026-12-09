import React from "react";
import { Activity, Printer } from "lucide-react";
import { Badge, Card, InfoBanner } from "../components/ui";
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

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">Pre-operative planning summary</h2>
          <p className="text-xs text-ink-secondary">
            Formatted for single-page clinical review or PDF export
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        >
          <Printer className="h-4 w-4" /> Print / Save PDF
        </button>
      </div>

      <Card className="print-only-page mx-auto max-w-4xl space-y-6 p-6 sm:p-8">
        {/* Report Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-soft text-primary">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-ink">OrthoPlan · Pre-Op Summary Report</h1>
              <p className="text-xs text-ink-secondary">Right-Size Hip Femoral Stem Planning · Generated {today}</p>
            </div>
          </div>
          <div className="text-right text-xs">
            <div className="font-mono font-semibold text-ink">{meta.case_id}</div>
            <div className="mt-1 text-ink-secondary">
              {meta.modality.replace("_", " ")} · {meta.is_synthetic ? "Synthetic demo" : "User STL"}
            </div>
          </div>
        </div>

        {/* Recommended Size & Fit Status */}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-lg border border-line bg-subtle/40 p-4">
            <div className="text-xs font-medium text-ink-secondary">Recommended implant</div>
            <div className="mt-1 text-2xl font-bold text-primary">{prediction.predicted_label}</div>
            <div className="mt-1 text-xs text-ink-secondary">
              ±1 Surgical bracket:{" "}
              <span className="font-mono font-medium text-ink">
                {prediction.margin_sizes.map((s) => `S${String(s).padStart(2, "0")}`).join(" · ")}
              </span>
            </div>
            <div className="mt-1 text-xs text-ink-secondary">
              Fit score: <span className="font-mono font-semibold text-accent">{prediction.fit_score_pct.toFixed(1)}%</span>{" "}
              ({prediction.confidence_band})
            </div>
          </div>

          <div className="rounded-lg border border-line bg-subtle/40 p-4">
            <div className="text-xs font-medium text-ink-secondary">3D simulation fit status</div>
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
            <div className="mt-2 font-mono text-xs text-ink-secondary">
              VV {simParams.varus_valgus_deg.toFixed(1)}° · Ant {simParams.anteversion_deg.toFixed(0)}° · Seat{" "}
              {simParams.seating_offset_mm.toFixed(1)} mm
            </div>
            {simulation && (
              <div className="mt-1 font-mono text-xs text-ink">
                Clearance {simulation.min_endosteal_clearance_mm.toFixed(2)} mm · Fill {simulation.canal_fill_pct.toFixed(1)}%
              </div>
            )}
          </div>
        </div>

        {/* Patient Measurements + 3D Snapshot */}
        <div className="grid gap-5 sm:grid-cols-12">
          <div className="sm:col-span-7">
            <h3 className="mb-2 text-sm font-semibold text-ink">Patient morphometry (approximate, demo-grade)</h3>
            <table className="w-full rounded-lg border border-line text-left text-xs">
              <tbody className="divide-y divide-line">
                <tr>
                  <td className="px-3 py-2 text-ink-secondary">Femoral head diameter</td>
                  <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-ink">
                    {measurements.head_diameter_mm.toFixed(2)} mm
                  </td>
                </tr>
                <tr>
                  <td className="px-3 py-2 text-ink-secondary">Neck-shaft angle</td>
                  <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-ink">
                    {measurements.neck_shaft_angle_deg.toFixed(2)}°
                  </td>
                </tr>
                <tr>
                  <td className="px-3 py-2 text-ink-secondary">Endosteal canal width</td>
                  <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-ink">
                    {measurements.canal_width_mm.toFixed(2)} mm
                  </td>
                </tr>
                <tr>
                  <td className="px-3 py-2 text-ink-secondary">Cortical outer diameter</td>
                  <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-ink">
                    {measurements.cortical_outer_diameter_mm.toFixed(2)} mm
                  </td>
                </tr>
                {simulation && (
                  <>
                    <tr>
                      <td className="px-3 py-2 text-ink-secondary">Predicted leg length Δ</td>
                      <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-ink">
                        {simulation.leg_length_delta_mm >= 0 ? "+" : ""}
                        {simulation.leg_length_delta_mm.toFixed(2)} mm
                      </td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 text-ink-secondary">Predicted femoral offset Δ</td>
                      <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-ink">
                        {simulation.femoral_offset_delta_mm >= 0 ? "+" : ""}
                        {simulation.femoral_offset_delta_mm.toFixed(2)} mm
                      </td>
                    </tr>
                  </>
                )}
              </tbody>
            </table>
          </div>

          <div className="sm:col-span-5">
            <h3 className="mb-2 text-sm font-semibold text-ink">3D viewport snapshot</h3>
            {snapshotDataUrl ? (
              <img
                src={snapshotDataUrl}
                alt="3D Pre-Op Viewport Snapshot"
                className="w-full rounded-lg border border-line bg-[#F6F8FB] object-contain"
              />
            ) : (
              <div className="flex h-40 items-center justify-center rounded-lg border border-dashed border-line-strong bg-subtle/40 p-4 text-center text-xs text-ink-secondary">
                Visit the 3D Pre-Op Simulator to capture a live 3D snapshot for this report.
              </div>
            )}
          </div>
        </div>

        <InfoBanner tone="info" title="Clinical disclaimer:">
          Decision-support prototype, not for clinical use. Synthetic catalogs, hospital histories, and sample
          reconstructions are for research and educational demonstration only.
        </InfoBanner>
      </Card>
    </div>
  );
};
