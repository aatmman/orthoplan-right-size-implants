import React from "react";
import type { CatalogItem, FemurMeasurements, SizePrediction } from "../types";

interface Props {
  measurements: FemurMeasurements;
  prediction: SizePrediction;
  catalog: CatalogItem[];
}

export const SizingMatrixView: React.FC<Props> = ({ measurements, prediction, catalog }) => {
  const m = prediction.catalog_match;

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded border border-slate-800 bg-[#111827] p-4">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">Predicted Primary Implant</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-sky-300">{prediction.predicted_label}</div>
          <div className="mt-1 text-xs text-slate-400">
            Stem Length: <span className="font-mono text-slate-200">{m.stem_length_mm} mm</span> · Offset:{" "}
            <span className="font-mono text-slate-200">{m.offset_mm} mm</span>
          </div>
        </div>
        <div className="rounded border border-slate-800 bg-[#111827] p-4">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">Surgical Safety Bracket (±1)</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-slate-100">
            {prediction.margin_sizes.map((s) => `S${String(s).padStart(2, "0")}`).join(" · ")}
          </div>
          <div className="mt-1 text-xs text-slate-400">3 sizes shipped vs. 30 full-set standard</div>
        </div>
        <div className="rounded border border-slate-800 bg-[#111827] p-4">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">Fit Confidence Band</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-teal-300">
            {prediction.confidence_band} ({prediction.fit_score_pct.toFixed(1)}%)
          </div>
          <div className="mt-1 font-mono text-xs text-slate-400">
            Normalized Residual: {prediction.residual_distance.toFixed(3)}
          </div>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="rounded border border-slate-800 bg-[#111827] p-4 lg:col-span-7">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">Patient Geometry vs. Synthetic Catalog Match</h2>
            <span className="rounded border border-amber-500/30 bg-amber-950/40 px-2 py-0.5 font-mono text-[10px] text-amber-300">
              SYNTHETIC · FDA/INDIAN CALIBRATED
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 font-mono text-[11px] text-slate-400">
                <tr>
                  <th className="py-2 pr-3">Parameter</th>
                  <th className="py-2 pr-3">Patient (approx., demo-grade)</th>
                  <th className="py-2 pr-3">{prediction.predicted_label} (Synthetic)</th>
                  <th className="py-2">Delta</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 font-mono tabular-nums">
                <tr>
                  <td className="py-2.5 pr-3 font-sans text-slate-200">Femoral Head Diameter (mm)</td>
                  <td className="py-2.5 pr-3 text-slate-100">{measurements.head_diameter_mm.toFixed(2)}</td>
                  <td className="py-2.5 pr-3 text-sky-300">{m.head_diameter_mm.toFixed(2)}</td>
                  <td className="py-2.5 text-slate-300">
                    {(measurements.head_diameter_mm - m.head_diameter_mm).toFixed(2)}
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-3 font-sans text-slate-200">Neck-Shaft Angle (°)</td>
                  <td className="py-2.5 pr-3 text-slate-100">{measurements.neck_shaft_angle_deg.toFixed(2)}</td>
                  <td className="py-2.5 pr-3 text-sky-300">{m.neck_shaft_angle_deg.toFixed(2)}</td>
                  <td className="py-2.5 text-slate-300">
                    {(measurements.neck_shaft_angle_deg - m.neck_shaft_angle_deg).toFixed(2)}
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-3 font-sans text-slate-200">Endosteal Canal Width (mm)</td>
                  <td className="py-2.5 pr-3 text-slate-100">{measurements.canal_width_mm.toFixed(2)}</td>
                  <td className="py-2.5 pr-3 text-sky-300">{m.canal_width_mm.toFixed(2)}</td>
                  <td className="py-2.5 text-slate-300">
                    {(measurements.canal_width_mm - m.canal_width_mm).toFixed(2)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded border border-slate-800 bg-[#111827] p-4 lg:col-span-5">
          <h2 className="mb-2 text-sm font-semibold text-slate-100">Why Indian Morphometry Matters</h2>
          <div className="space-y-2 text-xs leading-relaxed text-slate-300">
            <p>
              Published Indian proximal femur morphometry studies report mean neck-shaft angles around{" "}
              <span className="font-mono text-sky-300">125°–126°</span> (range 105°–135°) and vertical femoral head
              diameters averaging <span className="font-mono text-sky-300">41–42 mm</span> (transverse 35–38 mm).
            </p>
            <p className="text-slate-400">
              Standard Western 30-size kits over-index on larger stems, increasing unused inventory, transport weight,
              and post-op re-sterilisation cycles in Indian hospitals. Calibrating kits per hospital solves this mismatch.
            </p>
          </div>
        </div>
      </div>

      <div className="rounded border border-slate-800 bg-[#111827] p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100">30-Size Parametric Stem Catalog (Synthetic)</h2>
          <span className="font-mono text-[11px] text-slate-400">Highlighted = Patient ±1 Bracket</span>
        </div>
        <div className="max-h-72 overflow-auto">
          <table className="w-full text-left font-mono text-xs tabular-nums">
            <thead className="sticky top-0 bg-[#0B101B] text-[11px] text-slate-400">
              <tr>
                <th className="px-2.5 py-2">Size</th>
                <th className="px-2.5 py-2">Head Ø</th>
                <th className="px-2.5 py-2">NSA</th>
                <th className="px-2.5 py-2">Canal</th>
                <th className="px-2.5 py-2">Stem Len</th>
                <th className="px-2.5 py-2">Prox / Dist</th>
                <th className="px-2.5 py-2">Offset</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {catalog.map((row) => {
                const inSet = prediction.margin_sizes.includes(row.size_id);
                return (
                  <tr key={row.size_id} className={inSet ? "bg-sky-950/35 text-sky-200" : "text-slate-300"}>
                    <td className="px-2.5 py-1.5 font-semibold">
                      {row.size_label} {row.size_id === prediction.predicted_size_id ? "★" : ""}
                    </td>
                    <td className="px-2.5 py-1.5">{row.head_diameter_mm} mm</td>
                    <td className="px-2.5 py-1.5">{row.neck_shaft_angle_deg}°</td>
                    <td className="px-2.5 py-1.5">{row.canal_width_mm} mm</td>
                    <td className="px-2.5 py-1.5">{row.stem_length_mm} mm</td>
                    <td className="px-2.5 py-1.5">
                      {row.proximal_width_mm} / {row.distal_width_mm} mm
                    </td>
                    <td className="px-2.5 py-1.5">{row.offset_mm} mm</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

