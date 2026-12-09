import React, { useState } from "react";
import { ArrowLeftRight } from "lucide-react";
import { RecommendationHero } from "../components/RecommendationHero";
import { Badge, Card } from "../components/ui";
import type { CatalogItem, FemurMeasurements, SizePrediction } from "../types";

interface Props {
  measurements: FemurMeasurements;
  prediction: SizePrediction;
  catalog: CatalogItem[];
}

export const SizingMatrixView: React.FC<Props> = ({ measurements, prediction, catalog }) => {
  const [selectedSizeId, setSelectedSizeId] = useState<number>(prediction.predicted_size_id);
  const [compareSizeA, setCompareSizeA] = useState<number>(prediction.predicted_size_id);
  const [compareSizeB, setCompareSizeB] = useState<number>(
    prediction.margin_sizes.find((s) => s !== prediction.predicted_size_id) ??
      Math.min(30, prediction.predicted_size_id + 1)
  );

  const selectedItem = catalog.find((c) => c.size_id === selectedSizeId) ?? prediction.catalog_match;
  const itemA = catalog.find((c) => c.size_id === compareSizeA) ?? prediction.catalog_match;
  const itemB = catalog.find((c) => c.size_id === compareSizeB) ?? prediction.catalog_match;

  // Normalized chart metrics comparing Patient vs Selected Catalog Size
  const chartMetrics = [
    {
      label: "Head diameter (mm)",
      patient: measurements.head_diameter_mm,
      catalog: selectedItem.head_diameter_mm,
      max: 60,
      unit: "mm",
    },
    {
      label: "Neck-shaft angle (°)",
      patient: measurements.neck_shaft_angle_deg,
      catalog: selectedItem.neck_shaft_angle_deg,
      max: 150,
      unit: "°",
    },
    {
      label: "Canal width (mm)",
      patient: measurements.canal_width_mm,
      catalog: selectedItem.canal_width_mm,
      max: 24,
      unit: "mm",
    },
  ];

  // Canal width curve across 30-size catalog
  const minCanal = Math.min(...catalog.map((c) => c.canal_width_mm), measurements.canal_width_mm) - 1;
  const maxCanal = Math.max(...catalog.map((c) => c.canal_width_mm), measurements.canal_width_mm) + 1;
  const svgW = 520;
  const svgH = 140;
  const padX = 28;
  const padY = 18;
  const toX = (idx: number) => padX + (idx / Math.max(1, catalog.length - 1)) * (svgW - padX * 2);
  const toY = (val: number) =>
    svgH - padY - ((val - minCanal) / Math.max(0.1, maxCanal - minCanal)) * (svgH - padY * 2);
  const curvePoints = catalog.map((c, i) => `${toX(i).toFixed(1)},${toY(c.canal_width_mm).toFixed(1)}`).join(" ");
  const patientY = toY(measurements.canal_width_mm);
  const recIdx = catalog.findIndex((c) => c.size_id === prediction.predicted_size_id);
  const selIdx = catalog.findIndex((c) => c.size_id === selectedSizeId);

  return (
    <div className="space-y-5">
      {/* Recommendation Hero */}
      <RecommendationHero
        measurements={measurements}
        prediction={prediction}
        catalog={catalog}
        selectedSizeId={selectedSizeId}
        onSelectSize={(sid) => {
          setSelectedSizeId(sid);
          setCompareSizeB(sid);
        }}
      />

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Patient vs Catalog SVG Chart */}
        <Card className="lg:col-span-7">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-ink">Patient vs. catalog morphometry</h2>
              <p className="text-xs text-ink-secondary">
                Comparing patient anatomy against {selectedItem.size_label} (synthetic catalog)
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <span className="flex items-center gap-1.5 text-ink-secondary">
                <span className="h-2.5 w-2.5 rounded-sm bg-primary" /> Patient
              </span>
              <span className="flex items-center gap-1.5 text-ink-secondary">
                <span className="h-2.5 w-2.5 rounded-sm bg-accent" /> {selectedItem.size_label}
              </span>
            </div>
          </div>

          <div className="space-y-4">
            {chartMetrics.map((m) => {
              const pPct = Math.min(100, (m.patient / m.max) * 100);
              const cPct = Math.min(100, (m.catalog / m.max) * 100);
              const delta = m.patient - m.catalog;
              return (
                <div key={m.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-ink">{m.label}</span>
                    <span className="font-mono tabular-nums text-ink-secondary">
                      Patient {m.patient.toFixed(1)}
                      {m.unit} vs {m.catalog.toFixed(1)}
                      {m.unit} (Δ {delta >= 0 ? "+" : ""}
                      {delta.toFixed(1)}
                      {m.unit})
                    </span>
                  </div>
                  <div className="space-y-1">
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-subtle">
                      <div className="h-full rounded-full bg-primary transition-all duration-300" style={{ width: `${pPct}%` }} />
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-subtle">
                      <div className="h-full rounded-full bg-accent transition-all duration-300" style={{ width: `${cPct}%` }} />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* 30-Size Canal Width Curve */}
          {catalog.length > 0 && (
            <div className="mt-5 border-t border-line pt-4">
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="font-medium text-ink">Canal width across 30-size catalog</span>
                <span className="font-mono tabular-nums text-primary">
                  Patient: {measurements.canal_width_mm.toFixed(1)} mm
                </span>
              </div>
              <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full overflow-visible rounded-lg bg-subtle/40">
                <line
                  x1={padX}
                  x2={svgW - padX}
                  y1={patientY}
                  y2={patientY}
                  stroke="var(--color-primary)"
                  strokeDasharray="4 4"
                  strokeWidth="1.5"
                />
                <polyline fill="none" stroke="var(--color-accent)" strokeWidth="2.5" points={curvePoints} />
                {recIdx >= 0 && (
                  <circle
                    cx={toX(recIdx)}
                    cy={toY(catalog[recIdx].canal_width_mm)}
                    r="5"
                    fill="var(--color-accent)"
                    stroke="#ffffff"
                    strokeWidth="2"
                  />
                )}
                {selIdx >= 0 && selIdx !== recIdx && (
                  <circle
                    cx={toX(selIdx)}
                    cy={toY(catalog[selIdx].canal_width_mm)}
                    r="5"
                    fill="var(--color-primary)"
                    stroke="#ffffff"
                    strokeWidth="2"
                  />
                )}
              </svg>
            </div>
          )}
        </Card>

        {/* Compare Two Sizes Side Panel */}
        <Card className="lg:col-span-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ArrowLeftRight className="h-4 w-4 text-primary" />
              <h2 className="text-base font-semibold text-ink">Compare two sizes</h2>
            </div>
            <Badge tone="neutral">Side-by-side</Badge>
          </div>

          <div className="mb-4 grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-medium text-ink-secondary">Size A (baseline)</label>
              <select
                value={compareSizeA}
                onChange={(e) => setCompareSizeA(Number(e.target.value))}
                className="w-full rounded-lg border border-line bg-surface px-2.5 py-2 text-xs font-medium text-ink focus:border-primary focus:outline-none"
              >
                {catalog.map((c) => (
                  <option key={c.size_id} value={c.size_id}>
                    {c.size_label} {c.size_id === prediction.predicted_size_id ? "★" : ""}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-ink-secondary">Size B (candidate)</label>
              <select
                value={compareSizeB}
                onChange={(e) => setCompareSizeB(Number(e.target.value))}
                className="w-full rounded-lg border border-line bg-surface px-2.5 py-2 text-xs font-medium text-ink focus:border-primary focus:outline-none"
              >
                {catalog.map((c) => (
                  <option key={c.size_id} value={c.size_id}>
                    {c.size_label} {c.size_id === prediction.predicted_size_id ? "★" : ""}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="overflow-hidden rounded-lg border border-line">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-line bg-subtle text-xs font-medium text-ink-secondary">
                <tr>
                  <th className="px-3 py-2">Dimension</th>
                  <th className="px-3 py-2">{itemA.size_label}</th>
                  <th className="px-3 py-2">{itemB.size_label}</th>
                  <th className="px-3 py-2">Diff</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line font-mono tabular-nums">
                {[
                  { label: "Head Ø", a: itemA.head_diameter_mm, b: itemB.head_diameter_mm, unit: "mm" },
                  { label: "NSA", a: itemA.neck_shaft_angle_deg, b: itemB.neck_shaft_angle_deg, unit: "°" },
                  { label: "Canal width", a: itemA.canal_width_mm, b: itemB.canal_width_mm, unit: "mm" },
                  { label: "Stem length", a: itemA.stem_length_mm, b: itemB.stem_length_mm, unit: "mm" },
                  { label: "Prox width", a: itemA.proximal_width_mm, b: itemB.proximal_width_mm, unit: "mm" },
                  { label: "Offset", a: itemA.offset_mm, b: itemB.offset_mm, unit: "mm" },
                ].map((r) => {
                  const diff = r.b - r.a;
                  return (
                    <tr key={r.label}>
                      <td className="px-3 py-2 font-sans font-medium text-ink">{r.label}</td>
                      <td className="px-3 py-2 text-ink">{r.a}{r.unit}</td>
                      <td className="px-3 py-2 text-primary">{r.b}{r.unit}</td>
                      <td className="px-3 py-2 text-ink-secondary">
                        {diff >= 0 ? "+" : ""}
                        {diff.toFixed(1)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      {/* Interactive 30-Size Catalog Table */}
      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-ink">30-size parametric stem catalog (synthetic)</h2>
            <p className="text-xs text-ink-secondary">Click any row to inspect it in the chart and comparison panel above</p>
          </div>
          <Badge tone="primary">±1 bracket highlighted</Badge>
        </div>
        <div className="max-h-72 overflow-auto rounded-lg border border-line">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 border-b border-line bg-subtle text-xs font-medium text-ink-secondary">
              <tr>
                <th className="px-3 py-2">Size</th>
                <th className="px-3 py-2">Head Ø</th>
                <th className="px-3 py-2">NSA</th>
                <th className="px-3 py-2">Canal</th>
                <th className="px-3 py-2">Stem len</th>
                <th className="px-3 py-2">Prox / Dist</th>
                <th className="px-3 py-2">Offset</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line font-mono tabular-nums">
              {catalog.map((row) => {
                const inSet = prediction.margin_sizes.includes(row.size_id);
                const isSelected = row.size_id === selectedSizeId;
                return (
                  <tr
                    key={row.size_id}
                    onClick={() => {
                      setSelectedSizeId(row.size_id);
                      setCompareSizeB(row.size_id);
                    }}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? "bg-primary-soft font-semibold text-primary"
                        : inSet
                          ? "bg-accent-soft/60 text-ink hover:bg-accent-soft"
                          : "text-ink-secondary hover:bg-subtle/60"
                    }`}
                  >
                    <td className="px-3 py-2 font-semibold text-ink">
                      {row.size_label} {row.size_id === prediction.predicted_size_id ? "★" : ""}
                    </td>
                    <td className="px-3 py-2">{row.head_diameter_mm} mm</td>
                    <td className="px-3 py-2">{row.neck_shaft_angle_deg}°</td>
                    <td className="px-3 py-2">{row.canal_width_mm} mm</td>
                    <td className="px-3 py-2">{row.stem_length_mm} mm</td>
                    <td className="px-3 py-2">
                      {row.proximal_width_mm} / {row.distal_width_mm} mm
                    </td>
                    <td className="px-3 py-2">{row.offset_mm} mm</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};
