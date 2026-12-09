import React, { Suspense, lazy, useEffect, useState } from "react";
import {
  AlertOctagon,
  Camera,
  CheckCircle2,
  Compass,
  Layers,
  MoveVertical,
  Play,
  RotateCcw,
  Save,
  Scissors,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  TrendingDown,
  Zap,
  XCircle,
} from "lucide-react";
import { ImplantExplainPanel, TOUR_STEPS } from "../components/ImplantExplainPanel";
import type { AnatomyPartId, BoneRenderMode, CameraPreset } from "../components/SurgicalViewport3D";
import { Card, InfoBanner, SegmentedControl, Skeleton, Slider, Stat } from "../components/ui";

const LazySurgicalViewport3D = lazy(() =>
  import("../components/SurgicalViewport3D").then((m) => ({ default: m.SurgicalViewport3D }))
);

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
  /** Booth/presentation mode: full-bleed 3D viewport with the inspector rail hidden. */
  presentationMode?: boolean;
}

const STATUS_BANNER: Record<
  SimulationResult["status"],
  { title: string; summary: string; tone: "success" | "warning" | "danger" }
> = {
  OPTIMAL_FIT: {
    title: "Optimal press-fit:",
    summary: "Endosteal clearance and canal fill are within the target pre-op window.",
    tone: "success",
  },
  TIGHT_PRESS_FIT: {
    title: "Tight press-fit:",
    summary: "Minimal endosteal margin (<0.8 mm). Monitor hoop stress during broaching or consider downsizing.",
    tone: "warning",
  },
  CORTICAL_BREACH_RISK: {
    title: "Cortical breach risk:",
    summary: "Stem contacts or breaches estimated endosteal cortex. Downsize by 1 or adjust varus/valgus tilt.",
    tone: "danger",
  },
  UNDERSIZED_LOOSE: {
    title: "Undersized / loose fit:",
    summary: "Canal fill is below 72%, increasing risk of axial subsidence or micromotion.",
    tone: "warning",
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
  presentationMode = false,
}) => {
  const [boneMode, setBoneMode] = useState<BoneRenderMode>("translucent");
  const [showBone, setShowBone] = useState(true);
  const [showImplant, setShowImplant] = useState(true);
  const [showAxes, setShowAxes] = useState(true);
  const [showSphere, setShowSphere] = useState(true);
  const [showOsteotomy, setShowOsteotomy] = useState(true);
  const [showCallouts, setShowCallouts] = useState(true);
  const [showMeasurements, setShowMeasurements] = useState(false);
  const [showClearanceHeatmap, setShowClearanceHeatmap] = useState(false);

  const [explodePct, setExplodePct] = useState(0);
  const [separateBone, setSeparateBone] = useState(true);
  const [crossSectionPct, setCrossSectionPct] = useState(0);

  const [selectedPart, setSelectedPart] = useState<AnatomyPartId | null>(null);
  const [hoveredPart, setHoveredPart] = useState<AnatomyPartId | null>(null);
  const [tourActive, setTourActive] = useState(false);
  const [tourStepIdx, setTourStepIdx] = useState(0);
  const [tourPlaying, setTourPlaying] = useState(false);

  const [cameraPreset, setCameraPreset] = useState<CameraPreset>("default");
  const [presetNonce, setPresetNonce] = useState(0);
  const [screenshotNonce, setScreenshotNonce] = useState(0);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<"alignment" | "placement" | "layers">("alignment");
  const [inspectorOpen, setInspectorOpen] = useState(false);

  const activeCatalogRow = catalog.find((c) => c.size_id === simParams.size_id) ?? prediction.catalog_match;

  // Guided Tour auto-advance
  useEffect(() => {
    if (!tourActive || !tourPlaying) return;
    const timer = window.setInterval(() => {
      setTourStepIdx((prev) => {
        const next = (prev + 1) % TOUR_STEPS.length;
        setSelectedPart(TOUR_STEPS[next].id);
        return next;
      });
    }, 4500);
    return () => window.clearInterval(timer);
  }, [tourActive, tourPlaying]);

  const startGuidedTour = () => {
    setTourActive(true);
    setTourStepIdx(0);
    setSelectedPart(TOUR_STEPS[0].id);
    setExplodePct(75);
    setShowCallouts(true);
    setTourPlaying(true);
  };

  const handleAssemble = () => {
    setExplodePct(0);
    setTourActive(false);
    setTourPlaying(false);
  };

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

  const statusMeta = simulation ? STATUS_BANNER[simulation.status] : null;
  const activeExplainPart = selectedPart ?? hoveredPart;

  const renderSectionTab = (id: "alignment" | "placement" | "layers", label: string, icon: React.ReactNode) => (
    <button
      type="button"
      onClick={() => setActiveSection(id)}
      className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-semibold transition-all ${
        activeSection === id
          ? "bg-primary text-white shadow-sm"
          : "text-ink-secondary hover:bg-subtle hover:text-ink"
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );

  return (
    <div className="space-y-5">
      {/* Fit Status Banner with enhanced styling */}
      {statusMeta && (
        <InfoBanner
          tone={statusMeta.tone}
          title={statusMeta.title}
          className="bg-gradient-to-r from-surface via-surface to-blue-50/50 border-blue-100 shadow-card-hover"
        >
          {statusMeta.summary}
        </InfoBanner>
      )}

      {/* Four Fit Telemetry Metric Cards with Info Tooltips */}
      {simulation ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat
            label="Min endosteal clearance"
            value={simulation.min_endosteal_clearance_mm.toFixed(2)}
            unit="mm"
            tone={
              simulation.min_endosteal_clearance_mm < 0
                ? "danger"
                : simulation.min_endosteal_clearance_mm < 0.8
                ? "warning"
                : "accent"
            }
            helper="Healthy range: ≥ 0.8 mm"
            tooltip="Minimum radial distance between the stem body and the estimated inner cortical wall. Healthy range: ≥ 0.8 mm (negative indicates breach risk)."
          />
          <Stat
            label="Canal fill"
            value={simulation.canal_fill_pct.toFixed(1)}
            unit="%"
            tone={simulation.canal_fill_pct < 72 ? "warning" : "primary"}
            helper="Healthy range: 72% – 95%"
            tooltip="Percentage of the endosteal canal occupied by the stem width. Healthy range: 72% – 95% for stable press-fit without hoop fracture."
          />
          <Stat
            label="Leg length Δ"
            value={`${simulation.leg_length_delta_mm >= 0 ? "+" : ""}${simulation.leg_length_delta_mm.toFixed(1)}`}
            unit="mm"
            tone={Math.abs(simulation.leg_length_delta_mm) > 5 ? "warning" : "default"}
            helper="Target window: ±5.0 mm"
            tooltip="Predicted change in leg length along the femoral shaft axis compared to native head center. Target window: within ±5.0 mm."
          />
          <Stat
            label="Femoral offset Δ"
            value={`${simulation.femoral_offset_delta_mm >= 0 ? "+" : ""}${simulation.femoral_offset_delta_mm.toFixed(1)}`}
            unit="mm"
            tone={Math.abs(simulation.femoral_offset_delta_mm) > 6 ? "warning" : "default"}
            helper="Target window: ±6.0 mm"
            tooltip="Medial-lateral shift of the femoral head center relative to the shaft axis. Healthy range: within ±6.0 mm to preserve abductor tension."
          />
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Femoral head Ø" value={measurements.head_diameter_mm.toFixed(1)} unit="mm" helper="Approximate, demo-grade" />
          <Stat label="Neck-shaft angle" value={measurements.neck_shaft_angle_deg.toFixed(1)} unit="°" helper="Approximate, demo-grade" />
          <Stat label="Canal width" value={measurements.canal_width_mm.toFixed(1)} unit="mm" helper="Approximate, demo-grade" />
          <Stat label="Sphere fit RMSE" value={measurements.sphere_fit_rmse_mm.toFixed(2)} unit="mm" tone="primary" />
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-12">
        {/* 3D Viewport Column */}
        <div className={`flex flex-col space-y-3 ${presentationMode ? "lg:col-span-12" : "lg:col-span-7"}`}>
          {/* Camera & Render Toolbar - Enhanced */}
          <Card padding="sm" className="flex flex-wrap items-center justify-between gap-2 border-primary/15 bg-gradient-to-r from-surface to-primary-soft/30 shadow-card-hover">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-primary-soft px-2.5 py-1 text-xs font-bold uppercase tracking-wider text-primary">
                <Sparkles className="h-3.5 w-3.5" />
                3D Surgical Viewport
              </span>
              <SegmentedControl
                ariaLabel="Camera preset"
                value={cameraPreset}
                onChange={selectPreset}
                options={[
                  { value: "default", label: "3/4 View" },
                  { value: "ap", label: "AP" },
                  { value: "lateral", label: "Lateral" },
                  { value: "axial", label: "Axial" },
                ]}
              />
              <button
                type="button"
                onClick={() => selectPreset("default")}
                title="Reset camera"
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-sm font-medium text-ink-secondary hover:bg-subtle hover:text-ink"
              >
                <RotateCcw className="h-4 w-4" /> Reset
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <SegmentedControl
                ariaLabel="Bone render mode"
                value={boneMode}
                onChange={setBoneMode}
                options={[
                  { value: "translucent", label: "Translucent" },
                  { value: "solid", label: "Solid" },
                  { value: "wireframe", label: "Wireframe" },
                ]}
              />
              <button
                type="button"
                onClick={() => setScreenshotNonce((n) => n + 1)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-sm font-medium text-ink-secondary hover:border-primary/40 hover:text-primary hover:bg-primary-soft/30"
              >
                <Camera className="h-4 w-4" /> Export PNG
              </button>
            </div>
          </Card>

          {/* 3D Canvas (Lazy-loaded for fast initial bundle) */}
          <div
            className={`relative overflow-hidden rounded-2xl border border-line bg-ink shadow-elevated ${
              presentationMode ? "h-[min(78vh,900px)]" : "h-[520px]"
            }`}
          >
            <div className="absolute top-2 left-2 z-10 flex items-center gap-1.5 rounded-lg bg-slate-900/75 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-sm">
              Drag to orbit · Scroll to zoom
            </div>
            {presentationMode && (
              <button
                type="button"
                onClick={() => setInspectorOpen((v) => !v)}
                className="absolute top-2 right-2 z-20 inline-flex items-center gap-2 rounded-lg bg-slate-900/85 px-3.5 py-2 text-sm font-semibold text-white shadow-lg backdrop-blur-sm transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
              >
                <SlidersHorizontal className="h-4 w-4" />
                {inspectorOpen ? "Hide controls" : "Controls"}
              </button>
            )}
            <Suspense fallback={<Skeleton className="h-full w-full rounded-card" />}>
              <LazySurgicalViewport3D
                mesh={mesh}
                measurements={measurements}
                simulation={simulation}
                catalogRow={activeCatalogRow}
                boneMode={boneMode}
                showBone={showBone}
                showImplant={showImplant}
                showAxes={showAxes}
                showSphere={showSphere}
                showOsteotomy={showOsteotomy}
                showCallouts={showCallouts}
                showMeasurements={showMeasurements}
                showClearanceHeatmap={showClearanceHeatmap}
                explodePct={explodePct}
                separateBone={separateBone}
                crossSectionPct={crossSectionPct}
                selectedPart={selectedPart}
                hoveredPart={hoveredPart}
                onSelectPart={(p) => {
                  setTourActive(false);
                  setTourPlaying(false);
                  setSelectedPart((prev) => (prev === p ? null : p));
                }}
                onHoverPart={setHoveredPart}
                cameraPreset={cameraPreset}
                presetNonce={presetNonce}
                screenshotNonce={screenshotNonce}
              />
            </Suspense>
          </div>

          {/* Exploded View + Cross-Section + Guided Tour Controls */}
          <Card padding="sm" className="space-y-3 border-accent/15 bg-gradient-to-r from-surface to-accent-soft/30">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                    <Layers className="h-4 w-4 text-primary" /> Exploded view
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleAssemble}
                      className="rounded-lg border border-line bg-subtle px-2.5 py-1 text-sm font-medium text-ink-secondary hover:text-ink"
                    >
                      Assemble
                    </button>
                    <button
                      type="button"
                      onClick={startGuidedTour}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-primary-soft px-2.5 py-1 text-sm font-medium text-primary hover:bg-primary hover:text-white"
                    >
                      <Play className="h-3.5 w-3.5" /> Guided tour
                    </button>
                  </div>
                </div>
                <Slider
                  label="Separation"
                  value={explodePct}
                  min={0}
                  max={100}
                  step={1}
                  unit="%"
                  ticks={[0, 50, 100]}
                  onChange={setExplodePct}
                />
                <label className="flex cursor-pointer items-center gap-2 text-sm text-ink-secondary">
                  <input
                    type="checkbox"
                    checked={separateBone}
                    onChange={(e) => setSeparateBone(e.target.checked)}
                    className="h-4 w-4 rounded border-line-strong text-primary"
                  />
                  Slide femur cortex aside during explode
                </label>
              </div>

              <div className="space-y-2 border-t border-line pt-3 sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                    <Scissors className="h-4 w-4 text-accent" /> Canal cross-section
                  </span>
                  {crossSectionPct > 0 && (
                    <button
                      type="button"
                      onClick={() => setCrossSectionPct(0)}
                      className="text-sm font-medium text-primary hover:underline"
                    >
                      Full bone
                    </button>
                  )}
                </div>
                <Slider
                  label="Bone slice depth"
                  value={crossSectionPct}
                  min={0}
                  max={100}
                  step={1}
                  unit="%"
                  ticks={[0, 50, 100]}
                  onChange={setCrossSectionPct}
                />
              </div>
            </div>

            {/* Layer Toggles */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-3 text-sm font-medium text-ink-secondary">
              {[
                { label: "Bone", checked: showBone, set: setShowBone },
                { label: "Implant", checked: showImplant, set: setShowImplant },
                { label: "Callouts", checked: showCallouts, set: setShowCallouts },
                { label: "Clearance heatmap", checked: showClearanceHeatmap, set: setShowClearanceHeatmap },
                { label: "mm overlay", checked: showMeasurements, set: setShowMeasurements },
                { label: "Osteotomy plane", checked: showOsteotomy, set: setShowOsteotomy },
                { label: "Head sphere", checked: showSphere, set: setShowSphere },
                { label: "Axes", checked: showAxes, set: setShowAxes },
              ].map((t) => (
                <label key={t.label} className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={t.checked}
                    onChange={(e) => t.set(e.target.checked)}
                    className="h-4 w-4 rounded border-line-strong text-primary focus:ring-primary/40"
                  />
                  {t.label}
                </label>
              ))}
            </div>
          </Card>

          {/* Interactive Component Explain Panel & Guided Tour */}
          {activeExplainPart && (
            <ImplantExplainPanel
              part={activeExplainPart}
              catalogRow={activeCatalogRow}
              measurements={measurements}
              simulation={simulation}
              tourActive={tourActive}
              tourPlaying={tourPlaying}
              onToggleTourPlay={() => setTourPlaying((p) => !p)}
              onTourPrev={() => {
                const prev = (tourStepIdx - 1 + TOUR_STEPS.length) % TOUR_STEPS.length;
                setTourStepIdx(prev);
                setSelectedPart(TOUR_STEPS[prev].id);
              }}
              onTourNext={() => {
                const next = (tourStepIdx + 1) % TOUR_STEPS.length;
                setTourStepIdx(next);
                setSelectedPart(TOUR_STEPS[next].id);
              }}
              onClose={() => {
                setSelectedPart(null);
                setTourActive(false);
                setTourPlaying(false);
              }}
            />
          )}
        </div>

        {/* Surgical Simulator Inspector - Enhanced */}
        {presentationMode && inspectorOpen && (
          <button
            type="button"
            aria-label="Close controls"
            onClick={() => setInspectorOpen(false)}
            className="fixed inset-0 z-30 cursor-default bg-ink/40 backdrop-blur-sm"
          />
        )}
        <div
          className={`space-y-4 ${presentationMode ? "" : "lg:col-span-5"} ${
            presentationMode && inspectorOpen
              ? "fixed inset-y-0 right-0 z-40 w-full max-w-md overflow-y-auto border-l border-line bg-surface p-5 shadow-2xl lg:w-[420px]"
              : presentationMode
                ? "hidden"
                : ""
          }`}
        >
          <Card className="bg-gradient-to-br from-surface via-surface to-primary-soft/30 border-primary/20 shadow-card-hover">
            <div className="mb-4 flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-ink">Pre-op implant fit controls</h2>
                <div className="text-sm text-ink-secondary">Approximate, demo-grade · Adjust size, alignment &amp; placement</div>
              </div>
              <button
                type="button"
                onClick={resetAlignment}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm font-medium text-primary hover:bg-primary-soft"
              >
                <RotateCcw className="h-4 w-4" /> Reset
              </button>
            </div>

            {/* Predicted ±1 Quick Selector + Full Catalog Dropdown */}
            <div className="mb-4 space-y-2.5">
              <div className="text-xs font-medium text-ink-secondary">Predicted ±1 surgical bracket</div>
              <div className="grid grid-cols-3 gap-2">
                {prediction.margin_sizes.map((sid) => {
                  const active = simParams.size_id === sid;
                  const isPrimary = sid === prediction.predicted_size_id;
                  return (
                    <button
                      key={sid}
                      type="button"
                      onClick={() => onChangeParams({ ...simParams, size_id: sid })}
                      className={`rounded-lg border px-2.5 py-2.5 font-mono text-sm font-semibold transition-all ${
                        active
                          ? "border-primary bg-primary-soft font-bold text-primary shadow-sm"
                          : "border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink hover:bg-subtle"
                      }`}
                    >
                      Size {String(sid).padStart(2, "0")} {isPrimary ? "★" : ""}
                    </button>
                  );
                })}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  aria-label="Implant stem size"
                  value={simParams.size_id}
                  onChange={(e) => onChangeParams({ ...simParams, size_id: Number(e.target.value) })}
                  className="rounded-lg border border-line bg-surface px-3 py-2.5 text-sm text-ink focus:border-primary focus:outline-none"
                >
                  {catalog.map((c) => (
                    <option key={c.size_id} value={c.size_id}>
                      {c.size_label} (Canal {c.canal_width_mm}mm)
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Neck offset mode"
                  value={simParams.neck_offset_mode}
                  onChange={(e) =>
                    onChangeParams({ ...simParams, neck_offset_mode: e.target.value as "standard" | "high" })
                  }
                  className="rounded-lg border border-line bg-surface px-3 py-2.5 text-sm text-ink focus:border-primary focus:outline-none"
                >
                  <option value="standard">Standard neck offset</option>
                  <option value="high">High offset (+4 mm)</option>
                </select>
              </div>
            </div>

            {/* Section Tabs */}
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 bg-subtle p-1 rounded-xl">
              {renderSectionTab("alignment", "Alignment", <Compass className="h-3.5 w-3.5" />)}
              {renderSectionTab("placement", "Placement", <MoveVertical className="h-3.5 w-3.5" />)}
              {renderSectionTab("layers", "Visualization", <Layers className="h-3.5 w-3.5" />)}
            </div>

            {/* Grouped Sliders: Alignment */}
            {activeSection === "alignment" && (
              <div className="space-y-3.5 border-t border-line pt-4 animate-in fade-in slide-in-from-top-1 duration-200">
                <div className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                  <Compass className="h-3.5 w-3.5 text-primary" />
                  <span>Alignment</span>
                </div>
                <Slider
                  label="Varus / valgus tilt"
                  value={simParams.varus_valgus_deg}
                  min={-6}
                  max={6}
                  step={0.5}
                  unit="°"
                  ticks={[-6, 0, 6]}
                  formatValue={(v) => v.toFixed(1)}
                  onChange={(val) => onChangeParams({ ...simParams, varus_valgus_deg: val })}
                />
                <Slider
                  label="Femoral anteversion"
                  value={simParams.anteversion_deg}
                  min={-10}
                  max={30}
                  step={1}
                  unit="°"
                  ticks={[-10, 10, 30]}
                  formatValue={(v) => v.toFixed(0)}
                  onChange={(val) => onChangeParams({ ...simParams, anteversion_deg: val })}
                />
              </div>
            )}

            {/* Grouped Sliders: Placement */}
            {activeSection === "placement" && (
              <div className="mt-4 space-y-3.5 border-t border-line pt-4 animate-in fade-in slide-in-from-top-1 duration-200">
                <div className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                  <MoveVertical className="h-3.5 w-3.5 text-accent" />
                  <span>Placement</span>
                </div>
                <Slider
                  label="Axial seating depth"
                  value={simParams.seating_offset_mm}
                  min={-8}
                  max={8}
                  step={0.5}
                  unit="mm"
                  ticks={[-8, 0, 8]}
                  formatValue={(v) => v.toFixed(1)}
                  onChange={(val) => onChangeParams({ ...simParams, seating_offset_mm: val })}
                />
                <Slider
                  label="Osteotomy resection height"
                  value={simParams.osteotomy_height_mm}
                  min={-6}
                  max={6}
                  step={0.5}
                  unit="mm"
                  ticks={[-6, 0, 6]}
                  formatValue={(v) => v.toFixed(1)}
                  onChange={(val) => onChangeParams({ ...simParams, osteotomy_height_mm: val })}
                />
              </div>
            )}

            {/* Layers Visualization Controls */}
            {activeSection === "layers" && (
              <div className="mt-4 space-y-3 border-t border-line pt-4 animate-in fade-in slide-in-from-top-1 duration-200">
                <div className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                  <Layers className="h-3.5 w-3.5 text-primary" />
                  <span>Layer Visibility</span>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm font-medium text-ink-secondary">
                  {[
                    { label: "Bone", checked: showBone, set: setShowBone },
                    { label: "Implant", checked: showImplant, set: setShowImplant },
                    { label: "Callouts", checked: showCallouts, set: setShowCallouts },
                    { label: "Clearance heatmap", checked: showClearanceHeatmap, set: setShowClearanceHeatmap },
                    { label: "mm overlay", checked: showMeasurements, set: setShowMeasurements },
                    { label: "Osteotomy plane", checked: showOsteotomy, set: setShowOsteotomy },
                    { label: "Head sphere", checked: showSphere, set: setShowSphere },
                    { label: "Axes", checked: showAxes, set: setShowAxes },
                  ].map((t) => (
                    <label key={t.label} className="flex cursor-pointer items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={t.checked}
                        onChange={(e) => t.set(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-line-strong text-primary focus:ring-primary/40"
                      />
                      {t.label}
                    </label>
                  ))}
                </div>
              </div>
            )}

            {/* Warnings & Save CTA */}
            {simulation && (
              <div className="mt-4 space-y-3 border-t border-line pt-4">
                {simulation.clearance_warnings.length > 0 && (
                  <div className="space-y-2 rounded-lg border border-warning/30 bg-warning-soft p-3.5 text-sm leading-relaxed text-ink">
                    {simulation.clearance_warnings.map((w, i) => (
                      <div key={i} className="flex items-start gap-2">
                        {simulation.status === "CORTICAL_BREACH_RISK" ? (
                          <AlertOctagon className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
                        ) : (
                          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                        )}
                        <span>{w}</span>
                      </div>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleSave}
                  disabled={simLoading}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-accent to-teal-500 px-5 py-3 text-sm font-semibold text-white shadow-glow transition-all hover:from-teal-500 hover:to-accent disabled:opacity-50"
                >
                  <Save className="h-4 w-4" />
                  Verify &amp; save pre-op plan
                </button>
                {saveMessage && (
                  <div className="flex items-center gap-1.5 text-sm font-medium text-success">
                    <CheckCircle2 className="h-4 w-4" /> {saveMessage}
                  </div>
                )}
              </div>
            )}
          </Card>

          {savedSimulations.length > 0 && (
            <Card padding="sm" className="bg-gradient-to-br from-surface via-surface to-accent-soft/30 border-accent/20">
              <div className="mb-2 text-sm font-semibold text-ink">Saved pre-op simulation plans</div>
              <div className="max-h-36 space-y-1.5 overflow-y-auto font-mono text-sm">
                {savedSimulations.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between rounded-lg border border-line bg-subtle/50 px-3 py-1.5"
                  >
                    <span className="text-ink">
                      Size {String(s.implant_size_id).padStart(2, "0")} · VV {s.varus_valgus_deg}° · Ant{" "}
                      {s.anteversion_deg}°
                    </span>
                    <span className="font-sans text-sm font-medium text-primary">{s.fit_status}</span>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
};