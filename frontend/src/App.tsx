import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  Bot,
  Box,
  Check,
  ChevronRight,
  Command,
  FileImage,
  FileText,
  Layers,
  Lock,
  PackageCheck,
  Presentation,
} from "lucide-react";
import { CommandPalette } from "./components/CommandPalette";
import { CopilotDrawer } from "./components/CopilotDrawer";
import { OnboardingTour } from "./components/OnboardingTour";
import { Badge, EmptyState, InfoBanner, Skeleton, StatusPill, ToastContainer, type ToastItem } from "./components/ui";
import { CaseImagingView } from "./views/CaseImagingView";
import { LandingView } from "./views/LandingView";
import { SimulatorView } from "./views/SimulatorView";
import { SizingMatrixView } from "./views/SizingMatrixView";
import { KitTrackingView } from "./views/KitTrackingView";
import { PreOpReportView } from "./views/PreOpReportView";
import { ImagingStep } from "./portal/plan/ImagingStep";
import {
  detectRuntimeMode,
  fetchCaseBundle,
  fetchInitialWorkspaceData,
  fetchKitAndEventsApi,
  getMediaUrl,
  logTrackingEventApi,
  runSimulationApi,
  saveSimulationApi,
  uploadStlBundle,
  type RuntimeMode,
} from "./apiClient";
import type {
  AIModelInfo,
  CaseMeta,
  CatalogItem,
  FemurMeasurements,
  KitRecommendation,
  MeshPayload,
  SavedSimulationRecord,
  SimulationParamsState,
  SimulationResult,
  SizePrediction,
  TrackingEventRecord,
} from "./types";
import { sizeName } from "./utils/sizes";

export type TabId = "landing" | "case" | "simulator" | "sizing" | "kits" | "report";
export type WorkstationTab = Exclude<TabId, "landing">;

export interface KitStepContext {
  caseMeta: CaseMeta;
  measurements: FemurMeasurements;
  prediction: SizePrediction;
}

interface AppProps {
  /** "landing": public home page. "workstation": the surgeon planning tool inside the signed-in portal. */
  mode?: "landing" | "workstation";
  tab?: WorkstationTab;
  onTabChange?: (tab: WorkstationTab) => void;
  /** Landing CTAs call this instead of switching tabs (the portal requires sign-in). */
  onEnterPortal?: (tab: WorkstationTab) => void;
  /** Replaces the demo kit-optimizer step with the real kit request flow. */
  renderKitStep?: (ctx: KitStepContext) => React.ReactNode;
  initialCaseId?: string;
}

const WORKFLOW_STEPS: {
  id: TabId;
  shortLabel: string;
  label: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  { id: "case", shortLabel: "Case", label: "Case & Imaging", icon: FileImage },
  { id: "simulator", shortLabel: "Simulate", label: "3D Pre-Op Simulator", icon: Box },
  { id: "sizing", shortLabel: "Size", label: "Sizing & Morphometry", icon: Layers },
  { id: "kits", shortLabel: "Kits", label: "Kits & Traceability", icon: PackageCheck },
];

// Planning order: check the imaging, measure and pick a size, template it in 3D, then order the kit and file the report.
const WORKSTATION_STEPS: { id: WorkstationTab; label: string; hint: string }[] = [
  { id: "case", label: "Imaging", hint: "Choose the case and check the source imaging" },
  { id: "sizing", label: "Measure & size", hint: "Review measurements and the recommended size" },
  { id: "simulator", label: "3D templating", hint: "Fit the stem in 3D and approve the plan" },
  { id: "kits", label: "Kit request", hint: "Send the right-size kit request" },
  { id: "report", label: "Report", hint: "Print or save the pre-op report" },
];

function friendlyErrorMessage(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  const msg = err.message.toLowerCase();
  if (msg.includes("network") || msg.includes("fetch") || msg.includes("econnrefused")) {
    return "Could not reach the local planning service. Try reloading or switching to a demo case.";
  }
  if (msg.includes("stl")) {
    return "The uploaded file could not be parsed as a valid millimeter-scale .stl femur mesh.";
  }
  return fallback;
}

export function App({ mode = "landing", tab, onTabChange, onEnterPortal, renderKitStep, initialCaseId }: AppProps = {}) {
  const isWorkstation = mode === "workstation";
  const [activeTab, setActiveTab] = useState<TabId>(isWorkstation ? tab || "case" : "landing");
  useEffect(() => {
    if (isWorkstation && tab) setActiveTab(tab);
  }, [isWorkstation, tab]);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(() => {
    if (!isWorkstation) return false;
    try {
      return localStorage.getItem("orthoplan_onboarded_v1") !== "1";
    } catch {
      return false;
    }
  });
  const [reportSnapshotUrl, setReportSnapshotUrl] = useState<string | null>(null);
  const [presentationMode, setPresentationMode] = useState(false);

  const [cases, setCases] = useState<CaseMeta[]>([]);
  const [activeMeta, setActiveMeta] = useState<CaseMeta | null>(null);
  const [mesh, setMesh] = useState<MeshPayload | null>(null);
  const [measurements, setMeasurements] = useState<FemurMeasurements | null>(null);
  const [prediction, setPrediction] = useState<SizePrediction | null>(null);
  const [uploadedStlB64, setUploadedStlB64] = useState<string | null>(null);

  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [simParams, setSimParams] = useState<SimulationParamsState>({
    size_id: 15,
    varus_valgus_deg: 0,
    anteversion_deg: 12,
    seating_offset_mm: 0,
    osteotomy_height_mm: 0,
    neck_offset_mode: "standard",
  });
  const [simulation, setSimulation] = useState<SimulationResult | null>(null);
  const [savedSimulations, setSavedSimulations] = useState<SavedSimulationRecord[]>([]);
  const [simLoading, setSimLoading] = useState(false);

  const [hospitals, setHospitals] = useState<string[]>([]);
  const [selectedHospital, setSelectedHospital] = useState<string>("District General Hospital");
  const [kitRec, setKitRec] = useState<KitRecommendation | null>(null);
  const [includeLiveEvents, setIncludeLiveEvents] = useState(false);
  const [liveEventsCount, setLiveEventsCount] = useState(0);
  const [events, setEvents] = useState<TrackingEventRecord[]>([]);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  const [aiModels, setAiModels] = useState<AIModelInfo[]>([]);
  const [runtimeMode, setRuntimeMode] = useState<RuntimeMode>("live_api");
  const [dbHealth, setDbHealth] = useState<{ engine?: string; saved_simulations?: number; tracking_events?: number } | null>(null);
  const [loadingCase, setLoadingCase] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const simDebounceRef = useRef<number | null>(null);

  const pushToast = useCallback((toast: Omit<ToastItem, "id">) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3500);
  }, []);

  const dismissOnboarding = () => {
    setOnboardingOpen(false);
    try {
      localStorage.setItem("orthoplan_onboarded_v1", "1");
    } catch {
      // ignore storage errors
    }
  };

  const navigateToTab = useCallback(
    (nextTab: TabId) => {
      if (!isWorkstation && nextTab !== "landing") {
        onEnterPortal?.(nextTab);
        return;
      }
      if (isWorkstation && nextTab === "landing") return;
      if (nextTab === "report" && activeTab === "simulator") {
        const canvas = document.querySelector("canvas");
        if (canvas instanceof HTMLCanvasElement) {
          try {
            setReportSnapshotUrl(canvas.toDataURL("image/png"));
          } catch {
            // ignore WebGL readback issues
          }
        }
      }
      setActiveTab(nextTab);
      if (isWorkstation) onTabChange?.(nextTab as WorkstationTab);
    },
    [activeTab, isWorkstation, onEnterPortal, onTabChange]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((p) => !p);
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (!isWorkstation) return;
      if (e.key === "1") navigateToTab("case");
      else if (e.key === "2") navigateToTab("simulator");
      else if (e.key === "3") navigateToTab("sizing");
      else if (e.key === "4") navigateToTab("kits");
      else if (e.key === "5") navigateToTab("report");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navigateToTab, isWorkstation]);

  const runSimulation = useCallback(
    async (
      params: SimulationParamsState,
      caseId: string | undefined,
      stlB64: string | null,
      modeOverride?: RuntimeMode,
      meshOverride?: MeshPayload | null,
      measOverride?: FemurMeasurements | null,
      catOverride?: CatalogItem[]
    ) => {
      const m = modeOverride ?? runtimeMode;
      if (!caseId && !stlB64 && !(meshOverride ?? mesh)) return;
      setSimLoading(true);
      try {
        const sim = await runSimulationApi(m, {
          caseId: caseId || "",
          stlB64,
          mesh: meshOverride ?? mesh,
          measurements: measOverride ?? measurements,
          catalog: catOverride ?? catalog,
          params,
        });
        if (sim) setSimulation(sim);
      } finally {
        setSimLoading(false);
      }
    },
    [runtimeMode, mesh, measurements, catalog]
  );

  const loadCaseBundle = useCallback(
    async (caseId: string, modeOverride?: RuntimeMode, catOverride?: CatalogItem[]) => {
      const m = modeOverride ?? runtimeMode;
      setLoadingCase(true);
      setErrorBanner(null);
      try {
        const data = await fetchCaseBundle(caseId, m);
        setUploadedStlB64(null);
        setActiveMeta(data.meta);
        setMesh(data.mesh);
        setMeasurements(data.measurements);
        setPrediction(data.prediction);
        setSavedSimulations(data.saved_simulations || []);

        const initParams: SimulationParamsState = {
          size_id: data.prediction.predicted_size_id,
          varus_valgus_deg: 0,
          anteversion_deg: 12,
          seating_offset_mm: 0,
          osteotomy_height_mm: 0,
          neck_offset_mode: "standard",
        };
        setSimParams(initParams);
        await runSimulation(
          initParams,
          data.meta.case_id,
          null,
          m,
          data.mesh,
          data.measurements,
          catOverride ?? catalog
        );
      } catch (err) {
        setErrorBanner(friendlyErrorMessage(err, "Unable to load the selected case. Please try again."));
      } finally {
        setLoadingCase(false);
      }
    },
    [runtimeMode, catalog, runSimulation]
  );

  const handleLoadDemoCase = useCallback(async () => {
    const targetCaseId = cases[0]?.case_id || "sample_xray_biplanar_femur";
    await loadCaseBundle(targetCaseId);
    pushToast({
      title: "Demo case loaded",
      description: `Ready for 3D simulation (${targetCaseId}).`,
      tone: "success",
    });
  }, [cases, loadCaseBundle, pushToast]);

  const handleUploadStl = async (file: File) => {
    setLoadingCase(true);
    setErrorBanner(null);
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = "";
      for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
      const b64 = btoa(binary);

      const data = await uploadStlBundle(file, runtimeMode);
      setUploadedStlB64(b64);
      setActiveMeta(data.meta);
      setMesh(data.mesh);
      setMeasurements(data.measurements);
      setPrediction(data.prediction);
      setSavedSimulations(data.saved_simulations || []);

      const initParams: SimulationParamsState = {
        size_id: data.prediction.predicted_size_id,
        varus_valgus_deg: 0,
        anteversion_deg: 12,
        seating_offset_mm: 0,
        osteotomy_height_mm: 0,
        neck_offset_mode: "standard",
      };
      setSimParams(initParams);
      await runSimulation(initParams, undefined, b64, runtimeMode, data.mesh, data.measurements, catalog);
      pushToast({
        title: "3D mesh imported",
        description: `${file.name} measured and ready for simulation.`,
        tone: "success",
      });
    } catch (err) {
      setErrorBanner(friendlyErrorMessage(err, "Could not process the uploaded STL file."));
    } finally {
      setLoadingCase(false);
    }
  };

  const refreshKitAndEvents = useCallback(
    async (hospital: string, live: boolean, modeOverride?: RuntimeMode) => {
      const m = modeOverride ?? runtimeMode;
      const res = await fetchKitAndEventsApi(m, hospital, live, activeMeta?.case_id || "DEMO-CASE");
      if (res.recommendation) {
        setKitRec(res.recommendation);
        setLiveEventsCount(res.liveEventsCount);
        setQrDataUrl(res.qrDataUrl);
      }
      setEvents(res.events);
      if (res.dbHealth) setDbHealth(res.dbHealth);
    },
    [runtimeMode, activeMeta?.case_id]
  );

  useEffect(() => {
    const bootstrap = async () => {
      try {
        const detected = await detectRuntimeMode();
        setRuntimeMode(detected.mode);
        setDbHealth(detected.dbHealth);
        setAiModels(detected.aiModels);

        const init = await fetchInitialWorkspaceData(detected.mode);
        setCases(init.cases);
        setCatalog(init.catalog);
        setHospitals(init.hospitals);

        if (init.cases.length > 0) {
          await loadCaseBundle((initialCaseId && init.cases.some((c) => c.case_id === initialCaseId) ? initialCaseId : init.cases[0].case_id), detected.mode, init.catalog);
        }
        if (init.hospitals.length > 0) {
          setSelectedHospital(init.hospitals[0]);
        }
      } catch (err) {
        setErrorBanner(friendlyErrorMessage(err, "Could not initialize the workstation. Please refresh the page."));
      }
    };
    bootstrap();
  }, []);

  useEffect(() => {
    if (selectedHospital) {
      refreshKitAndEvents(selectedHospital, includeLiveEvents);
    }
  }, [selectedHospital, includeLiveEvents, refreshKitAndEvents]);

  const handleSimParamsChange = (next: SimulationParamsState) => {
    setSimParams(next);
    if (simDebounceRef.current) window.clearTimeout(simDebounceRef.current);
    simDebounceRef.current = window.setTimeout(() => {
      runSimulation(next, activeMeta?.case_id, uploadedStlB64);
    }, 110);
  };

  const handleSaveSimulation = async (approved: boolean) => {
    if (!activeMeta || !simulation) return;
    const history = await saveSimulationApi(runtimeMode, {
      case_id: activeMeta.case_id,
      implant_size_id: simParams.size_id,
      varus_valgus_deg: simParams.varus_valgus_deg,
      anteversion_deg: simParams.anteversion_deg,
      seating_offset_mm: simParams.seating_offset_mm,
      osteotomy_height_mm: simParams.osteotomy_height_mm,
      neck_offset_mode: simParams.neck_offset_mode,
      min_outer_wall_mm: simulation.min_outer_wall_mm,
      min_endosteal_clearance_mm: simulation.min_endosteal_clearance_mm,
      canal_fill_pct: simulation.canal_fill_pct,
      fit_status: simulation.status,
      surgeon_approved: approved,
    });
    setSavedSimulations(history);
    refreshKitAndEvents(selectedHospital, includeLiveEvents);
    pushToast({
      title: "Pre-op plan saved",
      description: `${sizeName(simParams.size_id)} recorded for ${activeMeta.case_id}.`,
      tone: "success",
    });
  };

  const handleLogEvent = async (payload: {
    case_id: string;
    hospital: string;
    implant_size: number;
    event_type: "issued" | "used" | "returned";
    notes: string;
  }) => {
    await logTrackingEventApi(runtimeMode, payload);
    await refreshKitAndEvents(selectedHospital, includeLiveEvents);
    pushToast({
      title: "Implant event logged",
      description: `${sizeName(payload.implant_size)} marked as ${payload.event_type}.`,
      tone: "info",
    });
  };

  const hasLoadedCase = Boolean(activeMeta && mesh && measurements && prediction);

  const copilotContext = useMemo(
    () => ({
      activeView: activeTab,
      caseId: activeMeta?.case_id,
      modality: activeMeta?.modality,
      measurements: measurements
        ? {
            head_diameter_mm: measurements.head_diameter_mm,
            neck_shaft_angle_deg: measurements.neck_shaft_angle_deg,
            canal_width_mm: measurements.canal_width_mm,
            sphere_fit_rmse_mm: measurements.sphere_fit_rmse_mm,
            label: measurements.label,
          }
        : null,
      prediction: prediction
        ? {
            predicted_label: prediction.predicted_label,
            margin_sizes: prediction.margin_sizes,
            confidence_band: prediction.confidence_band,
            fit_score_pct: prediction.fit_score_pct,
          }
        : null,
      simulation: simulation
        ? {
            size_id: simulation.size_id,
            status: simulation.status,
            min_outer_wall_mm: simulation.min_outer_wall_mm,
            min_endosteal_clearance_mm: simulation.min_endosteal_clearance_mm,
            canal_fill_pct: simulation.canal_fill_pct,
            leg_length_delta_mm: simulation.leg_length_delta_mm,
            femoral_offset_delta_mm: simulation.femoral_offset_delta_mm,
            varus_valgus_deg: simParams.varus_valgus_deg,
            anteversion_deg: simParams.anteversion_deg,
            seating_offset_mm: simParams.seating_offset_mm,
          }
        : null,
      kit: kitRec
        ? {
            hospital: kitRec.hospital,
            total_historical_cases: kitRec.total_historical_cases,
            sizes_shipped_before: kitRec.sizes_shipped_before,
            sizes_shipped_after: kitRec.sizes_shipped_after,
            size_reduction_pct: kitRec.size_reduction_pct,
            buffered_coverage_achieved: kitRec.buffered_coverage_achieved,
            resterilisations_saved_total: kitRec.resterilisations_saved_total,
            transport_trips_saved: kitRec.transport_trips_saved,
          }
        : null,
    }),
    [activeTab, activeMeta, measurements, prediction, simulation, simParams, kitRec]
  );

  const getStepState = (stepId: TabId): "completed" | "active" | "available" | "locked" => {
    if (stepId === activeTab) return "active";
    if (!hasLoadedCase && stepId !== "case") return "locked";
    if (stepId === "case" && hasLoadedCase) return "completed";
    if (stepId === "simulator" && savedSimulations.length > 0) return "completed";
    return "available";
  };

  // Planning steps live inside the portal's single top bar (#shell-header-slot) instead of a second header row.
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (isWorkstation) setHeaderSlot(document.getElementById("shell-header-slot"));
  }, [isWorkstation]);
  const curIdx = WORKSTATION_STEPS.findIndex((s) => s.id === activeTab);
  const stepNav = isWorkstation ? (
    <div className="no-print flex min-w-0 flex-1 items-center gap-3">
      <nav className="flex min-w-0 items-center gap-0.5 overflow-x-auto rounded-xl bg-[#F1F4F9] p-1" aria-label="Planning steps">
        {WORKSTATION_STEPS.map((s, i) => {
          const active = activeTab === s.id;
          const done = hasLoadedCase && i < curIdx;
          const locked = !hasLoadedCase && s.id !== "case";
          return (
            <button
              key={s.id}
              type="button"
              disabled={locked}
              onClick={() => navigateToTab(s.id)}
              aria-current={active ? "page" : undefined}
              title={s.hint}
              className={`flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[12.5px] font-medium transition-all ${
                active
                  ? "bg-white text-[#1E40AF] shadow-[0_1px_2px_rgba(16,24,40,0.08),0_0_0_1px_rgba(30,64,175,0.12)]"
                  : locked
                    ? "cursor-not-allowed text-ink-muted opacity-60"
                    : "text-ink-secondary hover:text-ink"
              }`}
            >
              <span
                className={`flex h-[18px] w-[18px] items-center justify-center rounded-full text-[10px] font-semibold ${
                  active ? "bg-[#1E40AF] text-white" : done ? "bg-[#DCF5EA] text-[#0E8A5F]" : "bg-white text-ink-muted ring-1 ring-[#E1E6EF]"
                }`}
              >
                {done ? "✓" : i + 1}
              </span>
              {s.label}
            </button>
          );
        })}
      </nav>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        {activeMeta && (
          <span className="hidden max-w-[220px] truncate rounded-md bg-[#F1F4F9] px-2 py-1 font-mono text-[11.5px] text-ink-secondary xl:inline" title={activeMeta.case_id}>
            {activeMeta.case_id}
          </span>
        )}
        <button
          type="button"
          onClick={() => setCopilotOpen(true)}
          className="flex h-8 items-center gap-1.5 rounded-lg bg-[#1E40AF] px-3 text-[12.5px] font-medium text-white shadow-[0_4px_12px_-4px_rgba(30,64,175,0.6)] hover:brightness-110"
        >
          <Bot className="h-4 w-4" />
          <span className="hidden md:inline">Copilot</span>
        </button>
      </div>
    </div>
  ) : null;
  const workstationBar = stepNav ? (headerSlot ? createPortal(stepNav, headerSlot) : <div className="flex h-[52px] items-center border-b border-line bg-white px-4">{stepNav}</div>) : null;

  const stepIdx = WORKSTATION_STEPS.findIndex((s) => s.id === activeTab);
  const prevStep = stepIdx > 0 ? WORKSTATION_STEPS[stepIdx - 1] : null;
  const nextStep = stepIdx >= 0 && stepIdx < WORKSTATION_STEPS.length - 1 ? WORKSTATION_STEPS[stepIdx + 1] : null;
  const workstationFooter = isWorkstation ? (
    <div className="no-print sticky bottom-0 z-20 flex items-center justify-between gap-3 border-t border-[#E8ECF3] bg-white/85 px-5 py-2 backdrop-blur-xl">
      <div className="min-w-0 text-[12.5px] text-ink-secondary">
        <span className="font-medium text-ink">Step {stepIdx + 1} of {WORKSTATION_STEPS.length}</span>
        <span className="hidden sm:inline"> · {WORKSTATION_STEPS[stepIdx]?.hint}</span>
      </div>
      <div className="flex gap-2">
        {prevStep && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigateToTab(prevStep.id)}>
            Back
          </button>
        )}
        {nextStep && (
          <button type="button" className="btn btn-primary btn-sm" disabled={!hasLoadedCase} onClick={() => navigateToTab(nextStep.id)}>
            Continue to {nextStep.label.replace(/^\w/, (c) => c.toLowerCase())}
          </button>
        )}
      </div>
    </div>
  ) : null;

  return (
    <div className={isWorkstation ? "min-h-full" : "app-ambient min-h-screen p-3 sm:p-5 lg:p-7"}>
      <div className={isWorkstation ? "flex min-h-full flex-col" : "app-canvas mx-auto flex min-h-[calc(100dvh-1.5rem)] max-w-[1560px] flex-col sm:min-h-[calc(100dvh-2.5rem)] lg:min-h-[calc(100dvh-3.5rem)]"}>
      {workstationBar}
      {/* Unified Light Clinical Header */}
      {!isWorkstation && <header className="sticky top-0 z-40 border-b border-black/[0.05] bg-[#f4f6f9]/85 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-10">
          <button
            type="button"
            onClick={() => navigateToTab("landing")}
            className="flex items-center gap-3 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 hover:bg-hover p-1"
            aria-label="OrthoPlan Home"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-white">
              <svg viewBox="0 0 32 32" className="h-[18px] w-[18px]" fill="none" aria-hidden="true">
                <path d="M11.2 5.6a11 11 0 0 0 0 20.8" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
                <circle cx="20.6" cy="16" r="5.2" stroke="currentColor" strokeWidth="2.6" />
              </svg>
            </div>
            <span className="font-display text-lg font-semibold tracking-[-0.02em] text-primary">
              OrthoPlan
            </span>
          </button>

          {activeTab === "landing" ? (
            <div className="flex items-center gap-5">
              <nav className="hidden items-center gap-6 text-sm font-medium text-secondary md:flex" aria-label="Main navigation">
                <a href="#impact" className="transition-colors hover:text-primary">
                  Impact
                </a>
                <a href="#workflow" className="transition-colors hover:text-primary">
                  Workflow
                </a>
                <a href="#technology" className="transition-colors hover:text-primary">
                  Technology
                </a>
                <button
                  type="button"
                  onClick={() => navigateToTab("simulator")}
                  className="text-accent transition-colors hover:text-accent-hover font-semibold"
                >
                  3D Simulator
                </button>
              </nav>
              <button
                type="button"
                onClick={() => navigateToTab("case")}
                className="inline-flex items-center gap-1.5 rounded-full bg-primary px-5 py-2 text-sm font-semibold text-white shadow-[0_8px_20px_-10px_rgba(30,64,175,0.7)] transition-colors hover:bg-primary-hover"
              >
                <span>Open Workstation</span>
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2.5">
              {activeMeta && (
                <div className="hidden items-center gap-2.5 rounded-full border border-border-default bg-subtle px-3.5 py-1.5 text-sm md:flex">
                  <span className="text-secondary">Case</span>
                  <span className="font-mono font-semibold text-primary">{activeMeta.case_id}</span>
                  <Badge tone="accent">{activeMeta.modality.replace("_", " ")}</Badge>
                </div>
              )}

              <StatusPill
                tone={runtimeMode === "live_api" ? "success" : "neutral"}
                label={runtimeMode === "live_api" ? "Live API" : "Static demo mode"}
                className="hidden lg:inline-flex"
              />

              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                title="Command palette (Ctrl+K)"
                className="hidden items-center gap-1.5 rounded-lg border border-border-default bg-surface px-3 py-2 text-sm font-medium text-secondary hover:bg-hover hover:text-primary sm:inline-flex"
              >
                <Command className="h-4 w-4" />
                <span>Ctrl+K</span>
              </button>

              <button
                type="button"
                onClick={() => navigateToTab("report")}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
                  activeTab === "report"
                    ? "border-primary bg-primary text-white"
                    : "border-border-default bg-surface text-secondary hover:bg-hover hover:text-primary"
                }`}
              >
                <FileText className="h-4 w-4" />
                <span className="hidden sm:inline">Pre-op report</span>
              </button>

              <button
                type="button"
                onClick={() => setPresentationMode((p) => !p)}
                title="Presentation mode - enlarge the 3D viewport for booth demos"
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
                  presentationMode
                    ? "border-accent-border bg-accent-soft text-accent"
                    : "border-border-default bg-surface text-secondary hover:bg-hover hover:text-primary"
                }`}
              >
                <Presentation className="h-4 w-4" />
                <span className="hidden md:inline">
                  {presentationMode ? "Exit presentation" : "Presentation"}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setCopilotOpen(true)}
                className="btn btn-primary"
              >
                <Bot className="h-4 w-4" />
                <span>OrthoCopilot</span>
              </button>
            </div>
          )}
        </div>

        {/* Horizontal 4-Step Workflow Stepper (Portal Mode Only) */}
        {activeTab !== "landing" && (
          <div className="border-t border-border-default bg-surface">
            <nav
              aria-label="Surgical planning workflow"
              className="mx-auto flex max-w-[1440px] items-center gap-1 overflow-x-auto px-4 py-2.5 sm:px-6"
            >
              {WORKFLOW_STEPS.map((step, idx) => {
                const Icon = step.icon;
                const state = getStepState(step.id);
                const isActive = state === "active";
                const isCompleted = state === "completed";
                const isLocked = state === "locked";

                return (
                  <React.Fragment key={step.id}>
                    <button
                      type="button"
                      onClick={() => navigateToTab(step.id)}
                      aria-current={isActive ? "step" : undefined}
                      className={`inline-flex shrink-0 items-center gap-2.5 rounded-xl px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                        isActive
                          ? "bg-primary text-white shadow-sm"
                          : isCompleted
                            ? "bg-accent-soft text-accent hover:bg-accent/15"
                            : isLocked
                              ? "text-muted hover:bg-hover hover:text-secondary"
                              : "text-secondary hover:bg-hover hover:text-primary"
                      }`}
                    >
                      <span
                        className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${
                          isActive
                            ? "bg-white/20 text-white"
                            : isCompleted
                              ? "bg-accent text-white"
                              : "bg-hover text-secondary"
                        }`}
                      >
                        {isCompleted ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : isLocked ? (
                          <Lock className="h-3.5 w-3.5" />
                        ) : (
                          idx + 1
                        )}
                      </span>
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="hidden sm:inline">{step.label}</span>
                      <span className="sm:hidden">{step.shortLabel}</span>
                    </button>
                    {idx < WORKFLOW_STEPS.length - 1 && (
                      <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                    )}
                  </React.Fragment>
                );
              })}
            </nav>
          </div>
        )}
      </header>}

      {/* Main Workspace */}
      <main
        className={
          activeTab === "landing"
            ? "w-full flex-1"
            : isWorkstation
              ? "w-full flex-1 space-y-5 px-4 py-4 sm:px-5"
              : "mx-auto w-full max-w-[1440px] flex-1 space-y-6 px-4 py-6 sm:px-6 sm:py-8"
        }
      >
        {activeTab !== "landing" && !isWorkstation && (
          <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-default bg-subtle/80 px-4 py-2.5 text-sm text-secondary shadow-sm">
            <span>
              <strong className="font-semibold text-primary">Decision-support prototype</strong> · Synthetic / demo data for
              pre-operative planning research (not for clinical use).
            </span>
            <button
              type="button"
              onClick={() => navigateToTab("landing")}
              className="font-semibold text-primary hover:underline"
            >
              Back to Exhibition Showcase →
            </button>
          </div>
        )}

        {errorBanner && (
          <InfoBanner tone="danger" title="Unable to complete request:">
            {errorBanner}
          </InfoBanner>
        )}

        {loadingCase && activeTab !== "case" && activeTab !== "landing" && (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-4">
              <Skeleton className="h-24" />
              <Skeleton className="h-24" />
              <Skeleton className="h-24" />
              <Skeleton className="h-24" />
            </div>
            <Skeleton className="h-96" />
          </div>
        )}

        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
          >
            {activeTab === "landing" && (
              <LandingView
                activeMeta={activeMeta}
                mesh={mesh}
                measurements={measurements}
                prediction={prediction}
                simulation={simulation}
                kitRec={kitRec}
                catalog={catalog}
                onStartWorkflow={(tab) => navigateToTab(tab)}
              />
            )}

            {activeTab === "case" && isWorkstation && (
              <ImagingStep
                cases={cases}
                activeMeta={activeMeta}
                apUrl={getMediaUrl(activeMeta?.ap_preview || "", runtimeMode)}
                latUrl={getMediaUrl(activeMeta?.lat_preview || "", runtimeMode)}
                measurements={measurements}
                loading={loadingCase}
                onSelectCase={(cid) => loadCaseBundle(cid)}
                onUploadStl={handleUploadStl}
              />
            )}

            {activeTab === "case" && !isWorkstation && (
              <CaseImagingView
                cases={cases}
                activeMeta={activeMeta}
                apPreviewUrl={getMediaUrl(activeMeta?.ap_preview || "sample_xray_ap.png", runtimeMode)}
                latPreviewUrl={getMediaUrl(activeMeta?.lat_preview || "sample_xray_lat.png", runtimeMode)}
                onSelectCase={(cid) => loadCaseBundle(cid)}
                onUploadStl={handleUploadStl}
                onProceedToSimulator={() => navigateToTab("simulator")}
                loading={loadingCase}
              />
            )}

            {activeTab !== "case" && activeTab !== "landing" && !loadingCase && !hasLoadedCase && (
              <EmptyState
                icon={<FileImage className="h-6 w-6" />}
                title="No surgical case loaded yet"
                description="Load a precomputed biplanar X-ray or CT femur demo case, or upload your own 3D STL mesh to unlock the simulator, sizing matrix, kits, and pre-op report."
                actionLabel="Load demo case"
                onAction={handleLoadDemoCase}
                secondaryLabel="Go to Case & Imaging"
                onSecondary={() => navigateToTab("case")}
              />
            )}

            {activeTab === "simulator" && !loadingCase && activeMeta && mesh && measurements && prediction && (
              <SimulatorView
                caseId={activeMeta.case_id}
                mesh={mesh}
                measurements={measurements}
                prediction={prediction}
                catalog={catalog}
                simParams={simParams}
                simulation={simulation}
                savedSimulations={savedSimulations}
                onChangeParams={handleSimParamsChange}
                onSaveSimulation={handleSaveSimulation}
                simLoading={simLoading}
                presentationMode={presentationMode}
              />
            )}

            {activeTab === "sizing" && !loadingCase && measurements && prediction && (
              <SizingMatrixView measurements={measurements} prediction={prediction} catalog={catalog} />
            )}

            {activeTab === "kits" && !loadingCase && prediction && renderKitStep && activeMeta && measurements &&
              renderKitStep({ caseMeta: activeMeta, measurements, prediction })}

            {activeTab === "kits" && !loadingCase && prediction && !renderKitStep && (
              <KitTrackingView
                caseId={activeMeta?.case_id || "DEMO-CASE"}
                hospitals={hospitals}
                selectedHospital={selectedHospital}
                onSelectHospital={setSelectedHospital}
                kitRec={kitRec}
                liveEventsCount={liveEventsCount}
                includeLiveEvents={includeLiveEvents}
                onToggleLiveEvents={setIncludeLiveEvents}
                events={events}
                qrDataUrl={qrDataUrl}
                prediction={prediction}
                onLogEvent={handleLogEvent}
                dbHealth={dbHealth}
              />
            )}

            {activeTab === "report" && !loadingCase && activeMeta && measurements && prediction && (
              <PreOpReportView
                meta={activeMeta}
                measurements={measurements}
                prediction={prediction}
                simulation={simulation}
                simParams={simParams}
                snapshotDataUrl={reportSnapshotUrl}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </main>
      {workstationFooter}

      <ToastContainer toasts={toasts} onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))} />

      <CopilotDrawer
        open={copilotOpen}
        onClose={() => setCopilotOpen(false)}
        models={aiModels}
        contextSnapshot={copilotContext}
        runtimeMode={runtimeMode}
      />

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onNavigate={navigateToTab}
        onLoadDemo={handleLoadDemoCase}
        onOpenCopilot={() => setCopilotOpen(true)}
        onReplayTour={() => setOnboardingOpen(true)}
      />

      <OnboardingTour open={onboardingOpen} onClose={dismissOnboarding} />
      </div>
    </div>
  );
}

export default App;