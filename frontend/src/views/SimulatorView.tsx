import React, { Suspense, lazy, useEffect, useRef, useState } from "react";
import {
  AlertOctagon,
  Camera,
  ChevronDown,
  Maximize2,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
  Ruler,
  CheckCircle2,
  Compass,
  Layers,
  MoveVertical,
  Play,
  RotateCcw,
  Save,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { ImplantExplainPanel, TOUR_STEPS } from "../components/ImplantExplainPanel";
import type { AnatomyPartId, BoneRenderMode, CameraPreset } from "../components/SurgicalViewport3D";
import { Skeleton } from "../components/ui";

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
import { sizeName, sizeNo } from "../utils/sizes";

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
    // Only an optimal canal fit with leg length and offset inside their windows counts as approved.
    await onSaveSimulation(Boolean(simulation && simulation.status === "OPTIMAL_FIT" && alignmentIssues.length === 0));
    setSaveMessage(`Plan saved for ${caseId} (${sizeName(simParams.size_id)})`);
    setTimeout(() => setSaveMessage(null), 3500);
  };

  // Canal fit (status) and leg length / offset are separate checks: never show a green banner while either is out of window.
  const alignmentIssues: string[] = [];
  if (simulation && Math.abs(simulation.leg_length_delta_mm) > 5)
    alignmentIssues.push(`leg length ${simulation.leg_length_delta_mm >= 0 ? "+" : ""}${simulation.leg_length_delta_mm.toFixed(1)} mm is outside ±5 mm`);
  if (simulation && Math.abs(simulation.femoral_offset_delta_mm) > 6)
    alignmentIssues.push(`femoral offset ${simulation.femoral_offset_delta_mm >= 0 ? "+" : ""}${simulation.femoral_offset_delta_mm.toFixed(1)} mm is outside ±6 mm`);
  const baseMeta = simulation ? STATUS_BANNER[simulation.status] : null;
  const statusMeta =
    baseMeta && alignmentIssues.length
      ? {
          title: simulation!.status === "OPTIMAL_FIT" ? "Canal fit is good, but reconstruction is off target:" : baseMeta.title,
          summary: `${simulation!.status === "OPTIMAL_FIT" ? "" : baseMeta.summary + " Also, "}${alignmentIssues.join(" and ")}. Adjust seating depth, neck offset or size.`,
          tone: baseMeta.tone === "danger" ? ("danger" as const) : ("warning" as const),
        }
      : baseMeta;
  const activeExplainPart = selectedPart ?? hoveredPart;

  // Fullscreen: CSS overlay (works inside iframes too) plus the browser Fullscreen API when available.
  const [fullscreen, setFullscreen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(true);
  const studioRef = useRef<HTMLDivElement>(null);
  const toggleFullscreen = () => {
    setFullscreen((f) => {
      const next = !f;
      try {
        if (next && studioRef.current?.requestFullscreen) studioRef.current.requestFullscreen().catch(() => {});
        else if (!next && document.fullscreenElement) document.exitFullscreen().catch(() => {});
      } catch {
        /* CSS overlay still applies */
      }
      return next;
    });
  };
  useEffect(() => {
    const onFs = () => {
      if (!document.fullscreenElement) setFullscreen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFullscreen(false);
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "SELECT" || t.tagName === "TEXTAREA")) return;
      if (e.key === "f" || e.key === "F") toggleFullscreen();
    };
    document.addEventListener("fullscreenchange", onFs);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("fullscreenchange", onFs);
      window.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (presentationMode) setPanelOpen(false);
  }, [presentationMode]);

  const layers = [
    { label: "Bone", checked: showBone, set: setShowBone },
    { label: "Implant", checked: showImplant, set: setShowImplant },
    { label: "Callouts", checked: showCallouts, set: setShowCallouts },
    { label: "Clearance map", checked: showClearanceHeatmap, set: setShowClearanceHeatmap },
    { label: "mm overlay", checked: showMeasurements, set: setShowMeasurements },
    { label: "Osteotomy", checked: showOsteotomy, set: setShowOsteotomy },
    { label: "Head sphere", checked: showSphere, set: setShowSphere },
    { label: "Axes", checked: showAxes, set: setShowAxes },
  ];

  const toneDot = (tone: "ok" | "warn" | "bad") =>
    tone === "ok" ? "bg-emerald-500" : tone === "warn" ? "bg-amber-500" : "bg-rose-500";
  const metrics = simulation
    ? [
        {
          label: "Clearance",
          value: `${simulation.min_endosteal_clearance_mm.toFixed(2)} mm`,
          target: "≥ 0.8 mm",
          tone: (simulation.min_endosteal_clearance_mm < 0 ? "bad" : simulation.min_endosteal_clearance_mm < 0.8 ? "warn" : "ok") as "ok" | "warn" | "bad",
          tip: "Minimum radial gap between stem and estimated inner cortex. Negative means breach risk.",
        },
        {
          label: "Canal fill",
          value: `${simulation.canal_fill_pct.toFixed(1)}%`,
          target: "72–95%",
          tone: (simulation.canal_fill_pct < 72 || simulation.canal_fill_pct > 95 ? "warn" : "ok") as "ok" | "warn" | "bad",
          tip: "Share of the canal width filled by the stem.",
        },
        {
          label: "Leg length Δ",
          value: `${simulation.leg_length_delta_mm >= 0 ? "+" : ""}${simulation.leg_length_delta_mm.toFixed(1)} mm`,
          target: "±5 mm",
          tone: (Math.abs(simulation.leg_length_delta_mm) > 5 ? "warn" : "ok") as "ok" | "warn" | "bad",
          tip: "Change in leg length along the shaft axis versus the native head centre.",
        },
        {
          label: "Offset Δ",
          value: `${simulation.femoral_offset_delta_mm >= 0 ? "+" : ""}${simulation.femoral_offset_delta_mm.toFixed(1)} mm`,
          target: "±6 mm",
          tone: (Math.abs(simulation.femoral_offset_delta_mm) > 6 ? "warn" : "ok") as "ok" | "warn" | "bad",
          tip: "Medial-lateral shift of the head centre; affects abductor tension.",
        },
      ]
    : [];

  const statusChip = statusMeta
    ? statusMeta.tone === "success"
      ? "border-emerald-200 bg-emerald-50/95 text-emerald-800"
      : statusMeta.tone === "danger"
        ? "border-rose-200 bg-rose-50/95 text-rose-800"
        : "border-amber-200 bg-amber-50/95 text-amber-900"
    : "";
  const StatusIcon = statusMeta?.tone === "success" ? CheckCircle2 : statusMeta?.tone === "danger" ? XCircle : ShieldAlert;

  const iconBtn =
    "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-medium text-ink-secondary transition-colors hover:bg-[#EFF3FA] hover:text-[#1E40AF]";
  const seg = (active: boolean) =>
    `h-7 rounded-md px-2.5 text-[12px] font-medium transition-colors ${active ? "bg-white text-[#1E40AF] shadow-sm ring-1 ring-[#E3E8F4]" : "text-ink-secondary hover:text-ink"}`;

  const sizeLabel = (sid: number) => sizeNo(sid);

  return (
    <div
      ref={studioRef}
      className={
        fullscreen
          ? "fixed inset-0 z-[60] flex gap-3 bg-[#F5F7FB] p-3"
          : "flex h-[calc(100dvh-160px)] min-h-[600px] gap-4"
      }
    >
      {/* ── Viewport (left, takes all remaining width) ─────────────────── */}
      <div className="relative min-w-0 flex-1 overflow-hidden rounded-2xl border border-[#E3E8F1] bg-[#EEF2F8] shadow-[0_1px_2px_rgba(16,24,40,0.04),0_8px_24px_-12px_rgba(16,24,40,0.12)]">
        <Suspense fallback={<Skeleton className="h-full w-full rounded-2xl" />}>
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
            chromeless
          />
        </Suspense>

        {/* Floating top toolbar */}
        <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex flex-wrap items-start justify-between gap-2">
          <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-white/70 bg-white/85 p-1 shadow-sm backdrop-blur-xl">
            <div className="flex items-center gap-0.5 rounded-lg bg-[#F1F4F9] p-0.5">
              {(
                [
                  ["default", "3/4"],
                  ["ap", "AP"],
                  ["lateral", "Lateral"],
                  ["axial", "Axial"],
                ] as [CameraPreset, string][]
              ).map(([v, l]) => (
                <button key={v} type="button" className={seg(cameraPreset === v)} onClick={() => selectPreset(v)}>
                  {l}
                </button>
              ))}
            </div>
            <button type="button" title="Reset camera" className={iconBtn} onClick={() => selectPreset("default")}>
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            <span className="mx-0.5 h-5 w-px bg-[#E3E8F1]" />
            <div className="flex items-center gap-0.5 rounded-lg bg-[#F1F4F9] p-0.5">
              {(
                [
                  ["translucent", "Translucent"],
                  ["solid", "Solid"],
                  ["wireframe", "Wire"],
                ] as [BoneRenderMode, string][]
              ).map(([v, l]) => (
                <button key={v} type="button" className={seg(boneMode === v)} onClick={() => setBoneMode(v)}>
                  {l}
                </button>
              ))}
            </div>
          </div>

          <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-white/70 bg-white/85 p-1 shadow-sm backdrop-blur-xl">
            <button type="button" title="Export PNG" className={iconBtn} onClick={() => setScreenshotNonce((n) => n + 1)}>
              <Camera className="h-3.5 w-3.5" /> <span className="hidden xl:inline">PNG</span>
            </button>
            <button
              type="button"
              title={panelOpen ? "Hide controls" : "Show controls"}
              className={iconBtn}
              onClick={() => setPanelOpen((v) => !v)}
            >
              {panelOpen ? <PanelRightClose className="h-3.5 w-3.5" /> : <PanelRightOpen className="h-3.5 w-3.5" />}
              <span className="hidden xl:inline">{panelOpen ? "Hide panel" : "Controls"}</span>
            </button>
            <button
              type="button"
              title={fullscreen ? "Exit fullscreen (Esc)" : "Fullscreen (F)"}
              onClick={toggleFullscreen}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#1E40AF] px-3 text-[12.5px] font-semibold text-white shadow-sm hover:opacity-95"
            >
              {fullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
              {fullscreen ? "Exit" : "Fullscreen"}
            </button>
          </div>
        </div>

        {/* Status pill */}
        {statusMeta && (
          <div className="pointer-events-none absolute left-3 top-[60px] z-10 max-w-[min(560px,calc(100%-24px))]">
            <div className={`pointer-events-auto flex items-start gap-2 rounded-xl border px-3 py-2 text-[12.5px] leading-snug shadow-sm backdrop-blur-xl ${statusChip}`}>
              <StatusIcon className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                <span className="font-semibold">{statusMeta.title}</span> {statusMeta.summary}
              </span>
            </div>
          </div>
        )}

        {/* Explain panel floats over the viewport */}
        {activeExplainPart && (
          <div className="absolute bottom-[84px] left-3 z-20 w-[min(380px,calc(100%-24px))] max-h-[55%] overflow-y-auto rounded-2xl shadow-xl">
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
          </div>
        )}

        {/* Bottom HUD: live fit metrics */}
        <div className="pointer-events-none absolute inset-x-3 bottom-3 z-10 flex flex-wrap items-end justify-between gap-2">
          <div className="pointer-events-auto flex flex-wrap items-stretch gap-1.5 rounded-xl border border-white/70 bg-white/85 p-1.5 shadow-sm backdrop-blur-xl">
            {simulation ? (
              metrics.map((m) => (
                <div key={m.label} title={m.tip} className="min-w-[104px] rounded-lg px-2.5 py-1.5">
                  <div className="flex items-center gap-1.5 text-[10.5px] font-medium uppercase tracking-wide text-ink-muted">
                    <span className={`h-1.5 w-1.5 rounded-full ${toneDot(m.tone)}`} />
                    {m.label}
                  </div>
                  <div className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums text-ink">{m.value}</div>
                  <div className="text-[10.5px] text-ink-muted">target {m.target}</div>
                </div>
              ))
            ) : (
              <div className="px-2.5 py-1.5 text-[12.5px] text-ink-secondary">
                Head Ø {measurements.head_diameter_mm.toFixed(1)} mm · canal {measurements.canal_width_mm.toFixed(1)} mm · approximate, demo-grade
              </div>
            )}
          </div>
          <div className="flex flex-col items-end gap-1.5">
          {showClearanceHeatmap && (
            <div className="pointer-events-auto flex items-center gap-2 rounded-lg border border-white/70 bg-white/85 px-2.5 py-1 text-[11.5px] backdrop-blur-xl">
              <span className="text-ink-muted">Clearance</span>
              <span className="flex items-center gap-1 text-rose-600"><span className="h-2 w-2 rounded-full bg-rose-500" />&lt;0</span>
              <span className="flex items-center gap-1 text-amber-600"><span className="h-2 w-2 rounded-full bg-amber-500" />0–0.8</span>
              <span className="flex items-center gap-1 text-emerald-600"><span className="h-2 w-2 rounded-full bg-emerald-500" />≥0.8 mm</span>
            </div>
          )}
          <div className="pointer-events-auto rounded-lg border border-white/70 bg-white/80 px-2.5 py-1 text-[11.5px] text-ink-muted backdrop-blur-xl">
            Drag to orbit · scroll to zoom · click a part to explain · <kbd className="font-mono">F</kbd> fullscreen
          </div>
          </div>
        </div>
      </div>

      {/* ── Control panel (right, fixed width) ──────────────────────────── */}
      {panelOpen && (
        <aside className="flex w-[340px] shrink-0 flex-col overflow-hidden rounded-2xl border border-[#E3E8F1] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04),0_8px_24px_-12px_rgba(16,24,40,0.12)] xl:w-[360px]">
          <div className="flex items-center justify-between border-b border-[#EEF1F6] px-4 py-3">
            <div>
              <div className="text-[13.5px] font-semibold text-ink">Templating controls</div>
              <div className="text-[11.5px] text-ink-muted">{caseId} · approximate, demo-grade</div>
            </div>
            <button
              type="button"
              onClick={resetAlignment}
              className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[12px] font-medium text-[#1E40AF] hover:bg-[#EFF3FA]"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset
            </button>
          </div>

          <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-4 py-3">
            {/* Size */}
            <PanelSection icon={<Ruler className="h-3.5 w-3.5" />} title="Stem size">
              <div className="grid grid-cols-3 gap-1.5">
                {prediction.margin_sizes.map((sid) => {
                  const active = simParams.size_id === sid;
                  const isPrimary = sid === prediction.predicted_size_id;
                  return (
                    <button
                      key={sid}
                      type="button"
                      onClick={() => onChangeParams({ ...simParams, size_id: sid })}
                      className={`relative rounded-xl border px-2 py-2 text-center transition-all ${
                        active
                          ? "border-transparent bg-[#1E40AF] text-white shadow-md"
                          : "border-[#E3E8F1] bg-white text-ink hover:border-[#C7D4EE] hover:bg-[#F5F8FD]"
                      }`}
                    >
                      <div className={`text-[10px] font-medium uppercase tracking-wide ${active ? "text-white/80" : "text-ink-muted"}`}>
                        {isPrimary ? "Predicted" : sid < prediction.predicted_size_id ? "−1" : "+1"}
                      </div>
                      <div className="font-mono text-[17px] font-semibold tabular-nums">{sizeLabel(sid)}</div>
                    </button>
                  );
                })}
              </div>
              <div className="mt-2 grid grid-cols-2 gap-1.5">
                <select
                  aria-label="Implant stem size"
                  value={simParams.size_id}
                  onChange={(e) => onChangeParams({ ...simParams, size_id: Number(e.target.value) })}
                  className="h-8 rounded-lg border border-[#E3E8F1] bg-white px-2 text-[12.5px] text-ink focus:border-[#1E40AF] focus:outline-none"
                >
                  {catalog.map((c) => (
                    <option key={c.size_id} value={c.size_id}>
                      {c.size_label} · {c.canal_width_mm} mm
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Neck offset mode"
                  value={simParams.neck_offset_mode}
                  onChange={(e) => onChangeParams({ ...simParams, neck_offset_mode: e.target.value as "standard" | "high" })}
                  className="h-8 rounded-lg border border-[#E3E8F1] bg-white px-2 text-[12.5px] text-ink focus:border-[#1E40AF] focus:outline-none"
                >
                  <option value="standard">Standard offset</option>
                  <option value="high">High offset +4</option>
                </select>
              </div>
            </PanelSection>

            <PanelSection icon={<Compass className="h-3.5 w-3.5" />} title="Alignment">
              <MiniSlider label="Varus / valgus" value={simParams.varus_valgus_deg} min={-6} max={6} step={0.5} unit="°" fmt={(v) => v.toFixed(1)}
                onChange={(val) => onChangeParams({ ...simParams, varus_valgus_deg: val })} />
              <MiniSlider label="Anteversion" value={simParams.anteversion_deg} min={-10} max={30} step={1} unit="°" fmt={(v) => v.toFixed(0)}
                onChange={(val) => onChangeParams({ ...simParams, anteversion_deg: val })} />
            </PanelSection>

            <PanelSection icon={<MoveVertical className="h-3.5 w-3.5" />} title="Placement">
              <MiniSlider label="Seating depth" value={simParams.seating_offset_mm} min={-8} max={8} step={0.5} unit="mm" fmt={(v) => v.toFixed(1)}
                onChange={(val) => onChangeParams({ ...simParams, seating_offset_mm: val })} />
              <MiniSlider label="Osteotomy height" value={simParams.osteotomy_height_mm} min={-6} max={6} step={0.5} unit="mm" fmt={(v) => v.toFixed(1)}
                onChange={(val) => onChangeParams({ ...simParams, osteotomy_height_mm: val })} />
            </PanelSection>

            <PanelSection icon={<Layers className="h-3.5 w-3.5" />} title="View" defaultOpen={false}>
              <div className="flex flex-wrap gap-1.5">
                {layers.map((t) => (
                  <button
                    key={t.label}
                    type="button"
                    onClick={() => t.set(!t.checked)}
                    className={`h-7 rounded-full border px-2.5 text-[12px] font-medium transition-colors ${
                      t.checked ? "border-[#C7D4EE] bg-[#EFF3FA] text-[#1E40AF]" : "border-[#E3E8F1] bg-white text-ink-muted hover:text-ink"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <MiniSlider label="Exploded view" value={explodePct} min={0} max={100} step={1} unit="%" fmt={(v) => v.toFixed(0)} onChange={setExplodePct} />
              <label className="flex cursor-pointer items-center gap-2 text-[12px] text-ink-secondary">
                <input type="checkbox" checked={separateBone} onChange={(e) => setSeparateBone(e.target.checked)} className="h-3.5 w-3.5 rounded border-line-strong text-primary" />
                Slide cortex aside when exploded
              </label>
              <MiniSlider label="Cross-section" value={crossSectionPct} min={0} max={100} step={1} unit="%" fmt={(v) => v.toFixed(0)} onChange={setCrossSectionPct} />
              <div className="flex gap-1.5">
                <button type="button" onClick={startGuidedTour} className="inline-flex h-7 flex-1 items-center justify-center gap-1 rounded-lg bg-[#EFF3FA] text-[12px] font-medium text-[#1E40AF] hover:bg-[#E3EAF7]">
                  <Play className="h-3.5 w-3.5" /> Guided tour
                </button>
                <button type="button" onClick={handleAssemble} className="h-7 flex-1 rounded-lg border border-[#E3E8F1] text-[12px] font-medium text-ink-secondary hover:text-ink">
                  Assemble
                </button>
              </div>
            </PanelSection>

            {simulation && simulation.clearance_warnings.length > 0 && (
              <div className="space-y-1.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[12px] leading-relaxed text-ink">
                {simulation.clearance_warnings.map((w, i) => (
                  <div key={i} className="flex items-start gap-1.5">
                    {simulation.status === "CORTICAL_BREACH_RISK" ? (
                      <AlertOctagon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger" />
                    ) : (
                      <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
                    )}
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}

            {savedSimulations.length > 0 && (
              <PanelSection icon={<Save className="h-3.5 w-3.5" />} title={`Saved plans (${savedSimulations.length})`} defaultOpen={false}>
                <div className="space-y-1">
                  {savedSimulations.map((s) => (
                    <div key={s.id} className="flex items-center justify-between rounded-lg bg-[#F7F9FC] px-2.5 py-1.5 text-[12px]">
                      <span className="font-mono text-ink">
                        {sizeLabel(s.implant_size_id)} · VV {s.varus_valgus_deg}° · Ant {s.anteversion_deg}°
                      </span>
                      <span className="text-[11px] font-medium text-[#1E40AF]">{s.fit_status.replace(/_/g, " ").toLowerCase()}</span>
                    </div>
                  ))}
                </div>
              </PanelSection>
            )}
          </div>

          {/* Sticky save */}
          <div className="border-t border-[#EEF1F6] bg-white/95 px-4 py-3">
            {saveMessage && (
              <div className="mb-2 flex items-center gap-1.5 text-[12px] font-medium text-success">
                <CheckCircle2 className="h-3.5 w-3.5" /> {saveMessage}
              </div>
            )}
            <button
              type="button"
              onClick={handleSave}
              disabled={simLoading || !simulation}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#1E40AF] text-[13.5px] font-semibold text-white shadow-md transition-opacity hover:opacity-95 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              Verify &amp; save plan · Size {sizeLabel(simParams.size_id)}
            </button>
          </div>
        </aside>
      )}
    </div>
  );
};

const PanelSection: React.FC<{ icon: React.ReactNode; title: string; defaultOpen?: boolean; children: React.ReactNode }> = ({
  icon,
  title,
  defaultOpen = true,
  children,
}) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="border-b border-[#F0F2F7] py-2.5 last:border-b-0">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-between py-1 text-left">
        <span className="flex items-center gap-2 text-[12.5px] font-semibold text-ink">
          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#EFF3FA] text-[#1E40AF]">{icon}</span>
          {title}
        </span>
        <ChevronDown className={`h-4 w-4 text-ink-muted transition-transform ${open ? "" : "-rotate-90"}`} />
      </button>
      {open && <div className="mt-2 space-y-3">{children}</div>}
    </section>
  );
};

const MiniSlider: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  fmt: (v: number) => string;
  onChange: (v: number) => void;
}> = ({ label, value, min, max, step, unit, fmt, onChange }) => {
  const pct = Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <span className="text-[12px] text-ink-secondary">{label}</span>
        <span className="rounded-md bg-[#F1F4F9] px-1.5 py-0.5 font-mono text-[12px] font-semibold tabular-nums text-ink">
          {fmt(value)} {unit}
        </span>
      </div>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ background: `linear-gradient(to right, #1E40AF 0%, #1E40AF ${pct}%, #E3E8F1 ${pct}%, #E3E8F1 100%)` }}
        className="clinical-slider w-full"
      />
      <div className="mt-0.5 flex justify-between font-mono text-[10px] text-ink-muted">
        <span>
          {min}
          {unit}
        </span>
        <span>
          {max}
          {unit}
        </span>
      </div>
    </div>
  );
};
