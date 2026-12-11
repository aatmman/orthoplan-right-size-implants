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
import {
  appendStaticEvent,
  generateQrDataUrlLocal,
  measureFemurLocal,
  parseCatalogCsv,
  parseStlToMeshPayload,
  parseUsageCsv,
  predictImplantSizeLocal,
  readStaticEvents,
  readStaticSimulations,
  recommendHospitalKitLocal,
  runStaticCopilotFallback,
  saveStaticSimulation,
  simulateImplantFitLocal,
  type UsageRow,
} from "./utils/localCompute";

const BASE_URL = import.meta.env.BASE_URL || "/";
const DEMO_BASE = `${BASE_URL.replace(/\/$/, "")}/demo-data`;

export const STATIC_AI_MODELS: AIModelInfo[] = [
  {
    id: "medgemma",
    label: "Google MedGemma 4B (Medical-Trained · HF API)",
    provider: "Hugging Face HAI-DEF",
    envVar: "HF_TOKEN",
    role: "Radiology & orthopaedic clinical reasoning",
    configured: false,
  },
  {
    id: "groq_llama",
    label: "Meta Llama 3.3 70B (Open-Weights · Groq Fast API)",
    provider: "Groq Cloud LPU",
    envVar: "GROQ_API_KEY",
    role: "Real-time simulation & kit optimization guidance",
    configured: false,
  },
  {
    id: "gemini",
    label: "Gemini 2.5 Flash / BioMistral-7B (Multimodal Fallback)",
    provider: "Google AI / HF Biomedical",
    envVar: "GEMINI_API_KEY",
    role: "Multimodal fallback & structured surgical checklists",
    configured: false,
  },
];

export type RuntimeMode = "live_api" | "static_pages";

interface StaticCache {
  cases: CaseMeta[];
  catalog: CatalogItem[];
  usage: UsageRow[];
  meshes: Map<string, MeshPayload>;
  measurements: Map<string, FemurMeasurements>;
}

const staticCache: StaticCache = {
  cases: [],
  catalog: [],
  usage: [],
  meshes: new Map(),
  measurements: new Map(),
};

let detectedMode: RuntimeMode | null = null;

export async function detectRuntimeMode(): Promise<{
  mode: RuntimeMode;
  dbHealth: { engine: string; saved_simulations: number; tracking_events: number };
  aiModels: AIModelInfo[];
}> {
  if (detectedMode === "static_pages") {
    return {
      mode: "static_pages",
      dbHealth: {
        engine: "Browser localStorage (GitHub Pages Static Mode)",
        saved_simulations: 0,
        tracking_events: readStaticEvents().length,
      },
      aiModels: STATIC_AI_MODELS,
    };
  }

  try {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 1200);
    const resp = await fetch("/api/health", { signal: ctrl.signal });
    window.clearTimeout(timer);
    if (resp.ok) {
      const data = await resp.json();
      if (data.gateway === "ok" && data.geometry_service?.status === "ok") {
        detectedMode = "live_api";
        return {
          mode: "live_api",
          dbHealth: data.database,
          aiModels: data.ai_models || STATIC_AI_MODELS,
        };
      }
    }
  } catch {
    // Fall through to static GitHub Pages mode
  }

  detectedMode = "static_pages";
  return {
    mode: "static_pages",
    dbHealth: {
      engine: "Browser localStorage (GitHub Pages Static Mode)",
      saved_simulations: 0,
      tracking_events: readStaticEvents().length,
    },
    aiModels: STATIC_AI_MODELS,
  };
}

export function getMediaUrl(filename: string, mode: RuntimeMode): string {
  return mode === "live_api" ? `/api/precomputed-media/${filename}` : `${DEMO_BASE}/${filename}`;
}

async function ensureStaticAssetsLoaded(): Promise<StaticCache> {
  if (staticCache.cases.length > 0 && staticCache.catalog.length > 0) return staticCache;

  const [clinMetaResp, xrayMetaResp, ctMetaResp, catResp, useResp] = await Promise.all([
    fetch(`${DEMO_BASE}/clinical_xray_biplanar_femur.json`),
    fetch(`${DEMO_BASE}/sample_xray_biplanar_femur.json`),
    fetch(`${DEMO_BASE}/sample_ct_totalseg_femur.json`),
    fetch(`${DEMO_BASE}/implant_catalog.csv`),
    fetch(`${DEMO_BASE}/hospital_usage.csv`),
  ]);

  const xrayMeta: CaseMeta = await xrayMetaResp.json();
  xrayMeta.has_ap_preview = true;
  const ctMeta: CaseMeta = await ctMetaResp.json();
  ctMeta.has_ap_preview = false;

  const extra: CaseMeta[] = [];
  if (clinMetaResp.ok) {
    const clinMeta: CaseMeta = await clinMetaResp.json();
    clinMeta.has_ap_preview = true;
    extra.push(clinMeta);
  }
  staticCache.cases = [...extra, xrayMeta, ctMeta];
  staticCache.catalog = parseCatalogCsv(await catResp.text());
  staticCache.usage = parseUsageCsv(await useResp.text());
  return staticCache;
}

export async function fetchInitialWorkspaceData(mode: RuntimeMode): Promise<{
  cases: CaseMeta[];
  catalog: CatalogItem[];
  hospitals: string[];
}> {
  if (mode === "live_api") {
    const [casesResp, catResp, hospResp] = await Promise.all([
      fetch("/api/cases"),
      fetch("/api/catalog"),
      fetch("/api/hospitals"),
    ]);
    const casesData = await casesResp.json();
    const catData = await catResp.json();
    const hospData = await hospResp.json();
    return {
      cases: casesData.cases || [],
      catalog: catData.catalog || [],
      hospitals: hospData.hospitals || [],
    };
  }

  const sc = await ensureStaticAssetsLoaded();
  const hospitals = [...new Set(sc.usage.map((u) => u.hospital))].sort();
  return { cases: sc.cases, catalog: sc.catalog, hospitals };
}

export async function fetchCaseBundle(
  caseId: string,
  mode: RuntimeMode
): Promise<{
  meta: CaseMeta;
  mesh: MeshPayload;
  measurements: FemurMeasurements;
  prediction: SizePrediction;
  saved_simulations: SavedSimulationRecord[];
}> {
  if (mode === "live_api") {
    const resp = await fetch(`/api/cases/${encodeURIComponent(caseId)}/bundle`);
    const data = await resp.json();
    if (!resp.ok) throw new Error(data.error || "Failed to load case bundle.");
    return data;
  }

  const sc = await ensureStaticAssetsLoaded();
  const meta = sc.cases.find((c) => c.case_id === caseId) || sc.cases[0];
  let mesh = sc.meshes.get(meta.case_id);
  let measurements = sc.measurements.get(meta.case_id);
  if (!mesh || !measurements) {
    const stlResp = await fetch(`${DEMO_BASE}/${meta.case_id}.stl`);
    const buf = await stlResp.arrayBuffer();
    mesh = parseStlToMeshPayload(buf);
    // Prefer measurements made offline by core/measure.py (stored in the case JSON); the browser
    // fallback is only for cases without them.
    const stored = (meta as unknown as { measurements?: FemurMeasurements }).measurements;
    measurements = stored && stored.head_center ? stored : measureFemurLocal(mesh);
    sc.meshes.set(meta.case_id, mesh);
    sc.measurements.set(meta.case_id, measurements);
  }
  const prediction = predictImplantSizeLocal(measurements, sc.catalog, 1);
  return {
    meta,
    mesh,
    measurements,
    prediction,
    saved_simulations: readStaticSimulations(meta.case_id),
  };
}

export async function uploadStlBundle(
  file: File,
  mode: RuntimeMode
): Promise<{
  meta: CaseMeta;
  mesh: MeshPayload;
  measurements: FemurMeasurements;
  prediction: SizePrediction;
  saved_simulations: SavedSimulationRecord[];
}> {
  if (mode === "live_api") {
    const form = new FormData();
    form.append("file", file);
    const resp = await fetch("/api/cases/upload-stl", { method: "POST", body: form });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data.error || data.detail || "Upload failed");
    return data;
  }

  const sc = await ensureStaticAssetsLoaded();
  const buf = await file.arrayBuffer();
  const mesh = parseStlToMeshPayload(buf);
  const measurements = measureFemurLocal(mesh);
  const prediction = predictImplantSizeLocal(measurements, sc.catalog, 1);
  const caseId = file.name.replace(/\.stl$/i, "");
  sc.meshes.set(caseId, mesh);
  sc.measurements.set(caseId, measurements);
  return {
    meta: {
      schema_version: "1.0",
      case_id: caseId,
      anatomy: "hip_femur",
      modality: "uploaded_stl",
      source_views: ["3D_mesh"],
      model_name: "Browser STL Parser (Static Mode)",
      units: "mm",
      is_synthetic: false,
      has_ap_preview: false,
    },
    mesh,
    measurements,
    prediction,
    saved_simulations: readStaticSimulations(caseId),
  };
}

export async function runSimulationApi(
  mode: RuntimeMode,
  args: {
    caseId: string;
    stlB64: string | null;
    mesh: MeshPayload | null;
    measurements: FemurMeasurements | null;
    catalog: CatalogItem[];
    params: SimulationParamsState;
  }
): Promise<SimulationResult | null> {
  if (mode === "live_api") {
    const resp = await fetch("/api/simulations/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        case_id: args.stlB64 ? null : args.caseId,
        stl_base64: args.stlB64,
        ...args.params,
      }),
    });
    const data = await resp.json();
    return resp.ok ? data.simulation : null;
  }

  if (!args.mesh || !args.measurements) return null;
  const row = args.catalog.find((c) => c.size_id === args.params.size_id) || args.catalog[0];
  return simulateImplantFitLocal(args.mesh, args.measurements, row, args.params);
}

export async function saveSimulationApi(
  mode: RuntimeMode,
  payload: Record<string, unknown>
): Promise<SavedSimulationRecord[]> {
  if (mode === "live_api") {
    const resp = await fetch("/api/simulations/save", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await resp.json();
    return resp.ok ? data.history || [] : [];
  }
  return saveStaticSimulation(payload);
}

export async function fetchKitAndEventsApi(
  mode: RuntimeMode,
  hospital: string,
  includeLiveEvents: boolean,
  caseId: string
): Promise<{
  recommendation: KitRecommendation | null;
  liveEventsCount: number;
  events: TrackingEventRecord[];
  qrDataUrl: string | null;
  dbHealth?: { engine: string; saved_simulations: number; tracking_events: number };
}> {
  if (mode === "live_api") {
    const [kitResp, evResp, healthResp] = await Promise.all([
      fetch("/api/kits/optimize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hospital, target_coverage: 0.95, margin: 1, include_live_events: includeLiveEvents }),
      }),
      fetch(`/api/tracking/events?hospital=${encodeURIComponent(hospital)}`),
      fetch("/api/health"),
    ]);
    const kitData = await kitResp.json();
    const evData = await evResp.json();
    const hData = await healthResp.json();
    let qrDataUrl: string | null = null;
    if (kitResp.ok && kitData.recommendation) {
      const qrResp = await fetch("/api/tracking/qr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          case_id: caseId,
          hospital,
          recommended_sizes: kitData.recommendation.recommended_sizes,
          is_synthetic: true,
        }),
      });
      const qrJson = await qrResp.json();
      qrDataUrl = qrJson.qr_data_url || null;
    }
    return {
      recommendation: kitData.recommendation || null,
      liveEventsCount: kitData.live_events_incorporated || 0,
      events: evData.events || [],
      qrDataUrl,
      dbHealth: hData.database,
    };
  }

  const sc = await ensureStaticAssetsLoaded();
  const hospEvents = readStaticEvents(hospital);
  const usedSizes = includeLiveEvents
    ? hospEvents.filter((e) => e.event_type === "used").map((e) => e.implant_size)
    : [];
  const rec = recommendHospitalKitLocal(sc.usage, hospital, sc.catalog, usedSizes, 0.95, 1);
  const qrDataUrl = await generateQrDataUrlLocal({
    case_id: caseId,
    hospital,
    recommended_sizes: rec.recommended_sizes,
    is_synthetic: true,
  });

  return {
    recommendation: rec,
    liveEventsCount: usedSizes.length,
    events: hospEvents,
    qrDataUrl,
    dbHealth: {
      engine: "Browser localStorage (GitHub Pages Static Mode)",
      saved_simulations: 0,
      tracking_events: readStaticEvents().length,
    },
  };
}

export async function logTrackingEventApi(
  mode: RuntimeMode,
  payload: {
    case_id: string;
    hospital: string;
    implant_size: number;
    event_type: "issued" | "used" | "returned";
    notes: string;
  }
): Promise<void> {
  if (mode === "live_api") {
    await fetch("/api/tracking/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return;
  }
  appendStaticEvent(payload);
}

export async function runCopilotApi(
  mode: RuntimeMode,
  args: {
    model: string;
    message: string;
    history: { role: "user" | "assistant"; content: string }[];
    contextSnapshot: Record<string, unknown>;
  }
): Promise<{ reply: string; modelUsed: string; providerMode: string }> {
  if (mode === "live_api") {
    const resp = await fetch("/api/ai/copilot", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(args),
    });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data.error || "Copilot error");
    return data;
  }

  return runStaticCopilotFallback(args.model, args.message, args.contextSnapshot);
}
