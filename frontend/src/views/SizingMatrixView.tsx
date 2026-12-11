import React, { useState } from "react";
import { ArrowLeftRight, TrendingDown, Zap, Search, Target } from "lucide-react";
import { RecommendationHero } from "../components/RecommendationHero";
import { Badge, Card } from "../components/ui";
import type { CatalogItem, FemurMeasurements, SizePrediction } from "../types";
import { sizeNo } from "../utils/sizes";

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
      Math.min(Math.max(...catalog.map((c) => c.size_id)), prediction.predicted_size_id + 1)
  );

  const selectedItem = catalog.find((c) => c.size_id === selectedSizeId) ?? prediction.catalog_match;
  const itemA = catalog.find((c) => c.size_id === compareSizeA) ?? prediction.catalog_match;
  const itemB = catalog.find((c) => c.size_id === compareSizeB) ?? prediction.catalog_match;

  // Normalized chart metrics comparing Patient vs Selected Catalog Size
  // Real catalogs (SIGNATURE) use separate heads that fit every stem, so the patient's head size does not
  // pick the stem and is not compared with it.
  const headModular = catalog.length > 0 && catalog.every((c) => c.head_modular);
  const chartMetrics = [
    ...(headModular
      ? []
      : [
          {
            label: "Head diameter (mm)",
            patient: measurements.head_diameter_mm,
            catalog: selectedItem.head_diameter_mm,
            max: 60,
            unit: "mm",
          },
        ]),
    ...(measurements.neck_shaft_angle_confidence === "measured"
      ? [
          {
            label: "Neck-shaft angle (°) · reference",
            patient: measurements.neck_shaft_angle_deg,
            catalog: selectedItem.neck_shaft_angle_deg,
            max: 150,
            unit: "°",
          },
        ]
      : []),
    {
      label: "Canal width (mm)",
      patient: measurements.canal_width_mm,
      catalog: selectedItem.canal_width_mm,
      max: 24,
      unit: "mm",
    },
  ];

  // Canal width curve across the catalog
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

  const inBracket = (sizeId: number) => prediction.margin_sizes.includes(sizeId);

  return (
    <div className="space-y-5">
      {/* Recommendation Hero - Enhanced */}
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
        {/* Patient vs Catalog SVG Chart - Enhanced */}
        <Card className="lg:col-span-7 shadow-card-hover">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="tile h-8 w-8">
                <Target className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-ink">Patient vs. catalog morphometry</h2>
                <p className="text-sm text-ink-secondary">
                  Comparing patient anatomy against <strong className="text-ink">{selectedItem.size_label}</strong> ({selectedItem.is_synthetic ? "synthetic catalog" : "Orthovasive catalog; stem width estimated"})
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 text-sm">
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
              const isGoodFit = Math.abs(delta) < (m.max * 0.05);
              return (
                <div key={m.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium text-ink">{m.label}</span>
                    <span className={`flex items-center gap-1.5 font-mono tabular-nums ${isGoodFit ? "text-accent" : "text-ink-secondary"}`}>
                      <span>Patient {m.patient.toFixed(1)} {m.unit}</span>
                      <span className="text-primary font-bold">vs</span>
                      <span>{m.catalog.toFixed(1)} {m.unit}</span>
                      <span className={delta >= 0 ? "text-warning" : "text-primary"}>
                        (Δ {delta >= 0 ? "+" : ""}{delta.toFixed(1)} {m.unit})
                      </span>
                    </span>
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 h-2.5">
                      <div className="flex-1 overflow-hidden rounded-full bg-subtle">
                        <div className="h-full rounded-full bg-primary transition-all duration-300" style={{ width: `${pPct}%` }} />
                      </div>
                      <span className="w-20 text-right text-xs font-mono text-primary">Patient</span>
                    </div>
                    <div className="flex items-center gap-2 h-2.5">
                      <div className="flex-1 overflow-hidden rounded-full bg-subtle">
                        <div className="h-full rounded-full bg-accent transition-all duration-300" style={{ width: `${cPct}%` }} />
                      </div>
                      <span className="w-20 text-right text-xs font-mono text-accent">Catalog</span>
                    </div>
                  </div>
                </div>
              );
            })}
            {headModular && (
              <p className="rounded-lg bg-subtle px-3 py-2 text-xs text-ink-secondary">
                <span className="font-medium text-ink">Femoral head: separate part.</span> Patient head{" "}
                <span className="font-mono">{measurements.head_diameter_mm.toFixed(1)} mm</span>. SIGNATURE heads (28 / 32 / 36 mm)
                fit every stem size, so the head is chosen with the cup, not by this stem size.
              </p>
            )}
          </div>

          {/* Canal width curve */}
          {catalog.length > 0 && (
            <div className="mt-5 border-t border-line pt-4">
              <div className="mb-2 flex items-center justify-between text-sm">
                <span className="flex items-center gap-1.5 font-medium text-ink">
                  <Zap className="h-3.5 w-3.5 text-accent" />
                  Canal width across SIGNATURE sizes 0–8
                </span>
                <span className="font-mono tabular-nums text-primary">
                  Patient: {measurements.canal_width_mm.toFixed(1)} mm
                </span>
              </div>
              <div className="relative rounded-lg border border-line bg-subtle/40 overflow-hidden">
                <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-auto overflow-visible">
                  {/* Patient reference line */}
                  <line
                    x1={padX}
                    x2={svgW - padX}
                    y1={patientY}
                    y2={patientY}
                    stroke="var(--color-primary)"
                    strokeDasharray="4 4"
                    strokeWidth="1.5"
                  />
                  {/* Catalog curve */}
                  <polyline fill="none" stroke="var(--color-accent)" strokeWidth="2.5" points={curvePoints} />
                  {/* Recommended size marker */}
                  {recIdx >= 0 && (
                    <>
                      <circle
                        cx={toX(recIdx)}
                        cy={toY(catalog[recIdx].canal_width_mm)}
                        r="6"
                        fill="var(--color-accent)"
                        stroke="#ffffff"
                        strokeWidth="2"
                      />
                      <text
                        x={toX(recIdx)}
                        y={toY(catalog[recIdx].canal_width_mm) - 12}
                        textAnchor="middle"
                        className="text-xs font-bold text-accent"
                      >
                        ★ AI Pick
                      </text>
                    </>
                  )}
                  {/* Selected size marker */}
                  {selIdx >= 0 && selIdx !== recIdx && (
                    <circle
                      cx={toX(selIdx)}
                      cy={toY(catalog[selIdx].canal_width_mm)}
                      r="6"
                      fill="var(--color-primary)"
                      stroke="#ffffff"
                      strokeWidth="2"
                    />
                  )}
                  {/* Patient horizontal line label */}
                  <text
                    x={padX + 4}
                    y={patientY - 4}
                    className="text-xs font-medium text-primary"
                  >
                    Patient canal width
                  </text>
                </svg>
                {/* Size index labels at bottom */}
                <div className="flex justify-between px-2 text-xs text-ink-muted font-mono">
                  {catalog.map((c) => (
                    <span key={c.size_id}>{sizeNo(c.size_id)}</span>
                  ))}
                </div>
              </div>
            </div>
          )}
        </Card>

        {/* Compare Two Sizes Side Panel - Enhanced */}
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
              <label className="mb-1.5 block text-sm font-medium text-ink-secondary">Size A (baseline)</label>
              <select
                value={compareSizeA}
                onChange={(e) => setCompareSizeA(Number(e.target.value))}
                className="w-full rounded-lg border border-line bg-surface px-3 py-2.5 text-sm font-medium text-ink focus:border-primary focus:outline-none"
              >
                {catalog.map((c) => (
                  <option key={c.size_id} value={c.size_id}>
                    {c.size_label} {c.size_id === prediction.predicted_size_id ? "★" : ""}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium text-ink-secondary">Size B (candidate)</label>
              <select
                value={compareSizeB}
                onChange={(e) => setCompareSizeB(Number(e.target.value))}
                className="w-full rounded-lg border border-line bg-surface px-3 py-2.5 text-sm font-medium text-ink focus:border-primary focus:outline-none"
              >
                {catalog.map((c) => (
                  <option key={c.size_id} value={c.size_id}>
                    {c.size_label} {c.size_id === prediction.predicted_size_id ? "★" : ""}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="overflow-hidden rounded-lg border border-line bg-subtle/40">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-subtle text-xs font-semibold uppercase tracking-wide text-ink-secondary">
                <tr>
                  <th className="px-3 py-2">Dimension</th>
                  <th className="px-3 py-2 text-center">{itemA.size_label}</th>
                  <th className="px-3 py-2 text-center">{itemB.size_label}</th>
                  <th className="px-3 py-2 text-center">Diff</th>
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
                  const isSignificant = Math.abs(diff) > 1;
                  return (
                    <tr key={r.label} className={isSignificant ? "bg-primary-soft/30" : ""}>
                      <td className="px-3 py-2 font-sans font-medium text-ink">{r.label}</td>
                      <td className="px-3 py-2 text-center text-ink">{r.a}{r.unit}</td>
                      <td className="px-3 py-2 text-center text-primary font-medium">{r.b}{r.unit}</td>
                      <td className="px-3 py-2 text-center text-ink-secondary font-medium">
                        {diff >= 0 ? "+" : ""}
                        {diff.toFixed(1)}
                        {r.unit}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      {/* Catalog table */}
      <Card className="shadow-card-hover">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="tile tile-accent h-8 w-8">
              <Search className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-ink">Orthovasive SIGNATURE stem sizes (length and offset real; width estimated)</h2>
              <p className="text-sm text-ink-secondary">Reference — expand to browse all sizes; clicking a row loads it into the comparison above</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge tone="primary">±1 bracket highlighted</Badge>
            <Badge tone="accent">AI recommended ★</Badge>
          </div>
        </div>
        <details className="group">
        <summary className="cursor-pointer list-none text-sm font-medium text-primary hover:underline">
          <span className="group-open:hidden">Show all 9 sizes</span>
          <span className="hidden group-open:inline">Hide catalog</span>
        </summary>
        <div className="mt-3 max-h-72 overflow-auto rounded-lg border border-line">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 border-b border-line bg-subtle text-xs font-semibold uppercase tracking-wide text-ink-secondary">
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
                const isAIRecommended = row.size_id === prediction.predicted_size_id;
                return (
                  <tr
                    key={row.size_id}
                    onClick={() => {
                      setSelectedSizeId(row.size_id);
                      setCompareSizeB(row.size_id);
                    }}
                    className={`cursor-pointer transition-all duration-150 ${
                      isSelected
                        ? "bg-primary-soft font-semibold text-primary"
                        : inSet
                        ? "bg-accent-soft/60 text-ink hover:bg-accent-soft"
                        : "text-ink-secondary hover:bg-subtle/60"
                    }`}
                  >
                    <td className="px-3 py-2 font-semibold text-ink">
                      {row.size_label} {isAIRecommended && <span className="ml-1 text-amber-500">★</span>}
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
        </details>
      </Card>
    </div>
  );
};