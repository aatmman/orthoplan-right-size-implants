import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, Bot, Box, FileImage, Layers, Menu, PackageCheck, X } from "lucide-react";
import { CopilotDrawer } from "./components/CopilotDrawer";
import { CaseImagingView } from "./views/CaseImagingView";
import { SimulatorView } from "./views/SimulatorView";
import { SizingMatrixView } from "./views/SizingMatrixView";
import { KitTrackingView } from "./views/KitTrackingView";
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

type TabId = "case" | "simulator" | "sizing" | "kits";

const NAV_ITEMS: { id: TabId; code: string; label: string; icon: React.FC<{ className?: string }> }[] = [
  { id: "case", code: "01", label: "Case & Imaging", icon: FileImage },
  { id: "simulator", code: "02", label: "3D Pre-Op Simulator", icon: Box },
  { id: "sizing", code: "03", label: "Sizing & Morphometry", icon: Layers },
  { id: "kits", code: "04", label: "Kits, DB & QR Ledger", icon: PackageCheck },
];

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>("case");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);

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

  const simDebounceRef = useRef<number | null>(null);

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
        setErrorBanner(err instanceof Error ? err.message : "Failed to load case.");
      } finally {
        setLoadingCase(false);
      }
    },
    [runtimeMode, catalog, runSimulation]
  );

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
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "STL upload failed");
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
          await loadCaseBundle(init.cases[0].case_id, detected.mode, init.catalog);
        }
        if (init.hospitals.length > 0) {
          setSelectedHospital(init.hospitals[0]);
        }
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : "Failed to initialize workstation.");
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
  };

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

  return (
    <div className="flex min-h-screen flex-col bg-[#090D16] text-slate-100">
      {/* Clinical Workstation Header */}
      <header className="sticky top-0 z-30 flex h-13 items-center justify-between border-b border-slate-800 bg-[#0D1320]/95 px-4 py-2.5 backdrop-blur">
        <div className="flex items-center gap-3">
          <button
            onClick={() => setMobileNavOpen(!mobileNavOpen)}
            className="rounded border border-slate-700 p-1.5 text-slate-300 lg:hidden"
            aria-label="Toggle Navigation"
          >
            {mobileNavOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-sky-400" />
            <span className="font-mono text-xs font-semibold tracking-wider text-slate-100 sm:text-sm">
              ORTHOPLAN <span className="text-slate-500">//</span>{" "}
              <span className="text-sky-400">RIGHT-SIZE KITS</span>
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <span className="hidden rounded border border-slate-800 bg-[#111827] px-2 py-1 font-mono text-[10px] text-slate-400 md:inline">
            {runtimeMode === "live_api" ? "API: NODE + FASTAPI" : "STATIC PAGES MODE"}
          </span>
          {activeMeta && (
            <div className="hidden items-center gap-2 rounded border border-slate-800 bg-[#111827] px-2.5 py-1 font-mono text-[11px] sm:flex">
              <span className="text-slate-400">CASE:</span>
              <span className="text-slate-100">{activeMeta.case_id}</span>
              <span className="text-teal-400">· {activeMeta.modality.toUpperCase()}</span>
            </div>
          )}
          <button
            onClick={() => setCopilotOpen(true)}
            className="inline-flex items-center gap-1.5 rounded border border-sky-500/40 bg-sky-950/50 px-3 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-900/60"
          >
            <Bot className="h-3.5 w-3.5" />
            <span>OrthoCopilot</span>
          </button>
        </div>
      </header>

      <div className="flex flex-1">
        {/* Left Surgical Navigation Rail */}
        <aside
          className={`${
            mobileNavOpen ? "fixed inset-y-0 left-0 z-40 block pt-14" : "hidden"
          } w-56 shrink-0 border-r border-slate-800 bg-[#0D1320] p-3 lg:static lg:block lg:pt-3`}
        >
          <div className="mb-2 px-2 font-mono text-[10px] uppercase tracking-widest text-slate-500">
            Workflow Stages
          </div>
          <nav className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileNavOpen(false);
                  }}
                  className={`flex w-full items-center gap-2.5 rounded border px-3 py-2 text-left text-xs transition ${
                    active
                      ? "border-sky-500/50 bg-sky-950/40 font-medium text-sky-300"
                      : "border-transparent text-slate-400 hover:bg-[#111827] hover:text-slate-200"
                  }`}
                >
                  <span className="font-mono text-[10px] text-slate-500">{item.code}</span>
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="mt-6 rounded border border-slate-800 bg-[#111827] p-3 text-[11px] leading-relaxed text-slate-400">
            <div className="mb-1 font-mono text-[10px] font-semibold uppercase text-slate-300">
              System Guardrails
            </div>
            Biplanar X-ray (AP + Lat) or CT/MRI required. No single-X-ray 3D claims.
          </div>
        </aside>

        {/* Main Clinical Workspace */}
        <main className="min-w-0 flex-1 p-4 sm:p-5">
          {errorBanner && (
            <div className="mb-4 rounded border border-red-500/40 bg-red-950/30 px-4 py-2.5 text-xs text-red-300">
              {errorBanner}
            </div>
          )}

          {activeTab === "case" && (
            <CaseImagingView
              cases={cases}
              activeMeta={activeMeta}
              apPreviewUrl={getMediaUrl("sample_xray_ap.png", runtimeMode)}
              latPreviewUrl={getMediaUrl("sample_xray_lat.png", runtimeMode)}
              onSelectCase={(cid) => loadCaseBundle(cid)}
              onUploadStl={handleUploadStl}
              onProceedToSimulator={() => setActiveTab("simulator")}
              loading={loadingCase}
            />
          )}

          {activeTab === "simulator" && activeMeta && mesh && measurements && prediction && (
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
            />
          )}

          {activeTab === "sizing" && measurements && prediction && (
            <SizingMatrixView measurements={measurements} prediction={prediction} catalog={catalog} />
          )}

          {activeTab === "kits" && prediction && (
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
        </main>
      </div>

      {/* Persistent Clinical Disclaimer Footer */}
      <footer className="border-t border-slate-800 bg-[#0D1320] px-4 py-2.5 text-center font-mono text-[11px] text-slate-400">
        <strong className="text-slate-200">Decision-support prototype, not for clinical use</strong> · All synthetic
        catalogs, hospital histories, and sample reconstructions are explicitly labeled synthetic.
      </footer>

      <CopilotDrawer
        open={copilotOpen}
        onClose={() => setCopilotOpen(false)}
        models={aiModels}
        contextSnapshot={copilotContext}
        runtimeMode={runtimeMode}
      />
    </div>
  );
}

export default App;

