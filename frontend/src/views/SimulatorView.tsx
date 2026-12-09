import React, { useState } from "react";
import { AlertOctagon, CheckCircle2, RotateCcw, Save, ShieldAlert } from "lucide-react";
import {
  type BoneRenderMode,
  type CameraPreset,
  SurgicalViewport3D,
} from "../components/SurgicalViewport3D";
import type {
  CatalogItem,
  FemurMeasurements,
  MeshPayload,
  SavedSimulationRecord,
  SimulationParamsState,
  SimulationResult,
  SizePrediction,
} from "../types";

interface Props {
  caseId: string;
  mesh: MeshPayload;
  measurements: FemurMeasurements;
  prediction: SizePrediction;
  catalog: CatalogItem[];
  simParams: SimulationParamsState;
  simulation: SimulationResult | null;
  savedSimulations: SavedSimulationRecord[];
  onChangeParams: (next: SimulationParamsState) => void;
  onSaveSimulation: (approved: boolean) => Promise<void>;
  simLoading: boolean;
}

const STATUS_BADGE: Record<SimulationResult["status"], { label: string; cls: string }> = {
  OPTIMAL_FIT: {
    label: "OPTIMAL PRESS-FIT",
    cls: "border-teal-500/40 bg-teal-950/50 text-teal-300",
  },
  TIGHT_PRESS_FIT: {
    label: "TIGHT PRESS-FIT",
    cls: "border-amber-500/40 bg-amber-950/50 text-amber-300",
  },
  CORTICAL_BREACH_RISK: {
    label: "CORTICAL BREACH RISK",
    cls: "border-red-500/50 bg-red-950/60 text-red-300",
  },
  UNDERSIZED_LOOSE: {
    label: "UNDERSIZED / LOW FILL",
    cls: "border-amber-500/40 bg-amber-950/50 text-amber-300",
  },
};

export const SimulatorView: React.FC<Props> = ({
  caseId,
  mesh,
  measurements,
  prediction,
  catalog,
  simParams,
  simulation,
  savedSimulations,
  onChangeParams,
  onSaveSimulation,
  simLoading,
}) => {
  const [boneMode, setBoneMode] = useState<BoneRenderMode>("translucent");
  const [showAxes, setShowAxes] = useState(true);
  const [showSphere, setShowSphere] = useState(true);
  const [showOsteotomy, setShowOsteotomy] = useState(true);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>("default");
  const [presetNonce, setPresetNonce] = useState(0);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const selectPreset = (preset: CameraPreset) => {
    setCameraPreset(preset);
    setPresetNonce((n) => n + 1);
  };

  const resetAlignment = () => {
    onChangeParams({
      size_id: prediction.predicted_size_id,
      varus_valgus_deg: 0,
      anteversion_deg: 12,
      seating_offset_mm: 0,
      osteotomy_height_mm: 0,
      neck_offset_mode: "standard",
    });
  };

  const handleSave = async () => {
    await onSaveSimulation(simulation?.status === "OPTIMAL_FIT");
    setSaveMessage(`Plan saved for ${caseId} (Size ${String(simParams.size_id).padStart(2, "0")})`);
    setTimeout(() => setSaveMessage(null), 3500);
  };

  const badge = simulation ? STATUS_BADGE[simulation.status] : null;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded border border-slate-800 bg-[#111827] px-3.5 py-2.5">
          <div className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
            Femoral Head Ø (approx., demo-grade)
          </div>
          <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-slate-100">
            {measurements.head_diameter_mm.toFixed(1)} <span className="text-xs text-slate-400">mm</span>
          </div>
        </div>
        <div className="rounded border border-slate-800 bg-[#111827] px-3.5 py-2.5">
          <div className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
            Neck-Shaft Angle (approx., demo-grade)
          </div>
          <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-slate-100">
            {measurements.neck_shaft_angle_deg.toFixed(1)}°
          </div>
        </div>
        <div className="rounded border border-slate-800 bg-[#111827] px-3.5 py-2.5">
          <div className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
            Canal Width (approx., demo-grade)
          </div>
          <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-slate-100">
            {measurements.canal_width_mm.toFixed(1)} <span className="text-xs text-slate-400">mm</span>
          </div>
        </div>
        <div className="rounded border border-slate-800 bg-[#111827] px-3.5 py-2.5">
          <div className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
            Sphere Fit RMSE / Vertices
          </div>
          <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-sky-300">
            {measurements.sphere_fit_rmse_mm.toFixed(2)} mm{" "}
            <span className="text-xs text-slate-400">({measurements.quality.vertex_count}v)</span>
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        {/* 3D Viewport Column */}
        <div className="flex flex-col space-y-2.5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800 bg-[#111827] px-3 py-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(["default", "ap", "lateral", "axial"] as CameraPreset[]).map((p) => (
                <button
                  key={p}
                  onClick={() => selectPreset(p)}
                  className={`rounded border px-2 py-1 font-mono text-[11px] uppercase ${
                    cameraPreset === p
                      ? "border-sky-500 bg-sky-950/50 text-sky-300"
                      : "border-slate-700 bg-[#0B101B] text-slate-300 hover:border-slate-600"
                  }`}
                >
                  {p === "default" ? "3/4 View" : p}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(["translucent", "solid", "wireframe"] as BoneRenderMode[]).map((m) => (
                <button
                  key={m}
                  onClick={() => setBoneMode(m)}
                  className={`rounded border px-2 py-1 font-mono text-[11px] capitalize ${
                    boneMode === m
                      ? "border-teal-500 bg-teal-950/50 text-teal-300"
                      : "border-slate-700 bg-[#0B101B] text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <div className="h-[420px] sm:h-[500px]">
            <SurgicalViewport3D
              mesh={mesh}
              measurements={measurements}
              simulation={simulation}
              boneMode={boneMode}
              showAxes={showAxes}
              showSphere={showSphere}
              showOsteotomy={showOsteotomy}
              cameraPreset={cameraPreset}
              presetNonce={presetNonce}
            />
          </div>

          <div className="flex flex-wrap items-center gap-4 rounded border border-slate-800 bg-[#111827] px-3.5 py-2 text-xs text-slate-300">
            <label className="flex cursor-pointer items-center gap-1.5">
              <input type="checkbox" checked={showOsteotomy} onChange={(e) => setShowOsteotomy(e.target.checked)} />
              Osteotomy Cut Plane
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input type="checkbox" checked={showSphere} onChange={(e) => setShowSphere(e.target.checked)} />
              Femoral Head Sphere Fit
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input type="checkbox" checked={showAxes} onChange={(e) => setShowAxes(e.target.checked)} />
              Shaft & Neck Axes
            </label>
          </div>
        </div>

        {/* Surgical Simulator Inspector */}
        <div className="space-y-3 lg:col-span-5">
          <div className="rounded border border-slate-800 bg-[#111827] p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-100">Pre-Op Implant Fit Simulator</h2>
                <div className="text-[11px] text-slate-400">
                  Eliminates manual OR sizing trials · Approximate, demo-grade
                </div>
              </div>
              {badge && (
                <span className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${badge.cls}`}>
                  {badge.label}
                </span>
              )}
            </div>

            {/* Predicted ±1 Quick Selector + Full Catalog Dropdown */}
            <div className="mb-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">Predicted ±1 Surgical Bracket</span>
                <button
                  onClick={resetAlignment}
                  className="inline-flex items-center gap-1 font-mono text-[11px] text-sky-400 hover:text-sky-300"
                >
                  <RotateCcw className="h-3 w-3" /> Reset
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {prediction.margin_sizes.map((sid) => {
                  const active = simParams.size_id === sid;
                  const isPrimary = sid === prediction.predicted_size_id;
                  return (
                    <button
                      key={sid}
                      onClick={() => onChangeParams({ ...simParams, size_id: sid })}
                      className={`rounded border px-2 py-1.5 font-mono text-xs ${
                        active
                          ? "border-sky-500 bg-sky-950/50 font-semibold text-sky-300"
                          : "border-slate-700 bg-[#0B101B] text-slate-300 hover:border-slate-600"
                      }`}
                    >
                      Size {String(sid).padStart(2, "0")} {isPrimary ? "★" : ""}
                    </button>
                  );
                })}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={simParams.size_id}
                  onChange={(e) => onChangeParams({ ...simParams, size_id: Number(e.target.value) })}
                  className="rounded border border-slate-700 bg-[#0B101B] px-2.5 py-1.5 font-mono text-xs text-slate-100"
                >
                  {catalog.map((c) => (
                    <option key={c.size_id} value={c.size_id}>
                      {c.size_label} (Canal {c.canal_width_mm}mm)
                    </option>
                  ))}
                </select>
                <select
                  value={simParams.neck_offset_mode}
                  onChange={(e) =>
                    onChangeParams({ ...simParams, neck_offset_mode: e.target.value as "standard" | "high" })
                  }
                  className="rounded border border-slate-700 bg-[#0B101B] px-2.5 py-1.5 font-mono text-xs text-slate-100"
                >
                  <option value="standard">Standard Neck Offset</option>
                  <option value="high">High Offset (+4 mm)</option>
                </select>
              </div>
            </div>

            {/* Alignment Sliders */}
            <div className="space-y-2.5 border-t border-slate-800 pt-3 text-xs">
              <div>
                <div className="mb-1 flex justify-between font-mono text-[11px]">
                  <span className="text-slate-300">Varus / Valgus Tilt</span>
                  <span className="tabular-nums text-sky-300">{simParams.varus_valgus_deg.toFixed(1)}°</span>
                </div>
                <input
                  type="range"
                  min={-6}
                  max={6}
                  step={0.5}
                  value={simParams.varus_valgus_deg}
                  onChange={(e) => onChangeParams({ ...simParams, varus_valgus_deg: Number(e.target.value) })}
                  className="surgical-slider w-full"
                />
              </div>
              <div>
                <div className="mb-1 flex justify-between font-mono text-[11px]">
                  <span className="text-slate-300">Femoral Anteversion</span>
                  <span className="tabular-nums text-sky-300">{simParams.anteversion_deg.toFixed(0)}°</span>
                </div>
                <input
                  type="range"
                  min={-10}
                  max={30}
                  step={1}
                  value={simParams.anteversion_deg}
                  onChange={(e) => onChangeParams({ ...simParams, anteversion_deg: Number(e.target.value) })}
                  className="surgical-slider w-full"
                />
              </div>
              <div>
                <div className="mb-1 flex justify-between font-mono text-[11px]">
                  <span className="text-slate-300">Axial Seating Depth</span>
                  <span className="tabular-nums text-sky-300">{simParams.seating_offset_mm.toFixed(1)} mm</span>
                </div>
                <input
                  type="range"
                  min={-8}
                  max={8}
                  step={0.5}
                  value={simParams.seating_offset_mm}
                  onChange={(e) => onChangeParams({ ...simParams, seating_offset_mm: Number(e.target.value) })}
                  className="surgical-slider w-full"
                />
              </div>
              <div>
                <div className="mb-1 flex justify-between font-mono text-[11px]">
                  <span className="text-slate-300">Osteotomy Resection Height</span>
                  <span className="tabular-nums text-teal-300">{simParams.osteotomy_height_mm.toFixed(1)} mm</span>
                </div>
                <input
                  type="range"
                  min={-6}
                  max={6}
                  step={0.5}
                  value={simParams.osteotomy_height_mm}
                  onChange={(e) => onChangeParams({ ...simParams, osteotomy_height_mm: Number(e.target.value) })}
                  className="surgical-slider w-full"
                />
              </div>
            </div>

            {/* Real-time Fit Telemetry */}
            {simulation && (
              <div className="mt-3 space-y-2 border-t border-slate-800 pt-3">
                <div className="grid grid-cols-2 gap-2 font-mono text-xs">
                  <div className="rounded border border-slate-800 bg-[#0B101B] p-2">
                    <div className="text-[10px] text-slate-400">Min Endosteal Clearance</div>
                    <div
                      className={`text-sm font-semibold tabular-nums ${
                        simulation.min_endosteal_clearance_mm < 0 ? "text-red-400" : "text-teal-300"
                      }`}
                    >
                      {simulation.min_endosteal_clearance_mm.toFixed(2)} mm
                    </div>
                  </div>
                  <div className="rounded border border-slate-800 bg-[#0B101B] p-2">
                    <div className="text-[10px] text-slate-400">Canal Fill %</div>
                    <div className="text-sm font-semibold tabular-nums text-sky-300">
                      {simulation.canal_fill_pct.toFixed(1)}%
                    </div>
                  </div>
                  <div className="rounded border border-slate-800 bg-[#0B101B] p-2">
                    <div className="text-[10px] text-slate-400">Leg Length Δ</div>
                    <div className="text-sm font-semibold tabular-nums text-slate-200">
                      {simulation.leg_length_delta_mm >= 0 ? "+" : ""}
                      {simulation.leg_length_delta_mm.toFixed(1)} mm
                    </div>
                  </div>
                  <div className="rounded border border-slate-800 bg-[#0B101B] p-2">
                    <div className="text-[10px] text-slate-400">Femoral Offset Δ</div>
                    <div className="text-sm font-semibold tabular-nums text-slate-200">
                      {simulation.femoral_offset_delta_mm >= 0 ? "+" : ""}
                      {simulation.femoral_offset_delta_mm.toFixed(1)} mm
                    </div>
                  </div>
                </div>

                {simulation.clearance_warnings.length > 0 && (
                  <div className="space-y-1 rounded border border-amber-500/35 bg-amber-950/25 p-2.5 text-[11px] text-amber-200">
                    {simulation.clearance_warnings.map((w, i) => (
                      <div key={i} className="flex items-start gap-1.5">
                        {simulation.status === "CORTICAL_BREACH_RISK" ? (
                          <AlertOctagon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
                        ) : (
                          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                        )}
                        <span>{w}</span>
                      </div>
                    ))}
                  </div>
                )}

                <button
                  onClick={handleSave}
                  disabled={simLoading}
                  className="flex w-full items-center justify-center gap-2 rounded bg-teal-600 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-500 disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  Verify & Save Pre-Op Plan to Database
                </button>
                {saveMessage && (
                  <div className="flex items-center gap-1.5 text-[11px] text-teal-300">
                    <CheckCircle2 className="h-3.5 w-3.5" /> {saveMessage}
                  </div>
                )}
              </div>
            )}
          </div>

          {savedSimulations.length > 0 && (
            <div className="rounded border border-slate-800 bg-[#111827] p-3">
              <div className="mb-2 text-xs font-semibold text-slate-200">Saved Pre-Op Simulation Plans (SQLite WAL)</div>
              <div className="max-h-36 space-y-1.5 overflow-y-auto font-mono text-[11px]">
                {savedSimulations.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between rounded border border-slate-800 bg-[#0B101B] px-2.5 py-1.5"
                  >
                    <span className="text-slate-200">
                      Size {String(s.implant_size_id).padStart(2, "0")} · VV {s.varus_valgus_deg}° · Ant {s.anteversion_deg}°
                    </span>
                    <span className="text-sky-300">{s.fit_status}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

