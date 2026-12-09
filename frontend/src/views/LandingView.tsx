import React, { Suspense, lazy, useState } from "react";
import {
  Activity,
  ArrowRight,
  Bot,
  Box,
  CheckCircle2,
  Cpu,
  FileImage,
  Flame,
  Layers,
  Maximize2,
  PackageCheck,
  QrCode,
  ScanLine,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  XCircle,
} from "lucide-react";
import type { BoneRenderMode } from "../components/SurgicalViewport3D";
import type {
  CaseMeta,
  FemurMeasurements,
  KitRecommendation,
  MeshPayload,
  SimulationResult,
  SizePrediction,
} from "../types";

const LazySurgicalViewport3D = lazy(() =>
  import("../components/SurgicalViewport3D").then((m) => ({ default: m.SurgicalViewport3D }))
);

interface Props {
  activeMeta: CaseMeta | null;
  mesh: MeshPayload | null;
  measurements: FemurMeasurements | null;
  prediction: SizePrediction | null;
  simulation: SimulationResult | null;
  kitRec: KitRecommendation | null;
  onStartWorkflow: (tab: "case" | "simulator" | "sizing" | "kits") => void;
}

export const LandingView: React.FC<Props> = ({
  activeMeta,
  mesh,
  measurements,
  prediction,
  simulation,
  kitRec,
  onStartWorkflow,
}) => {
  const [heroBoneMode, setHeroBoneMode] = useState<BoneRenderMode>("translucent");
  const [heroExplode, setHeroExplode] = useState<number>(18);
  const [heroHeatmap, setHeroHeatmap] = useState<boolean>(false);

  return (
    <div className="bg-app text-ink">
      {/* 1. EXHIBITION-GRADE DARK SURGICAL HERO */}
      <section className="relative overflow-hidden bg-[#060D1A] text-white">
        {/* Background Glow & Medical Grid */}
        <div className="bg-med-grid-dark pointer-events-none absolute inset-0 opacity-60" />
        <div
          className="pointer-events-none absolute -left-32 -top-32 h-[480px] w-[480px] rounded-full opacity-25 blur-3xl"
          style={{ background: "radial-gradient(circle, #2563EB 0%, transparent 70%)" }}
        />
        <div
          className="pointer-events-none absolute -bottom-32 right-0 h-[520px] w-[520px] rounded-full opacity-20 blur-3xl"
          style={{ background: "radial-gradient(circle, #0D9488 0%, transparent 70%)" }}
        />

        <div className="relative mx-auto grid max-w-7xl gap-10 px-4 pb-20 pt-12 sm:px-6 lg:grid-cols-12 lg:items-center lg:pb-24 lg:pt-16">
          {/* Left Column: Pitch & CTAs */}
          <div className="space-y-6 lg:col-span-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3.5 py-1.5 text-sm font-medium text-blue-200 backdrop-blur-md">
              <Sparkles className="h-4 w-4 text-teal-400" />
              <span>AI-Driven Pre-Operative Orthopedic Planning</span>
            </div>

            <h1 className="font-display text-[2.25rem] font-extrabold leading-[1.1] tracking-tight text-white sm:text-[2.75rem] lg:text-[3.5rem]">
              Right-size femoral implants{" "}
              <span className="bg-gradient-to-r from-blue-400 via-cyan-300 to-teal-400 bg-clip-text text-transparent">
                before entering the OR.
              </span>
            </h1>

            <p className="max-w-2xl text-lg leading-relaxed text-slate-300">
              OrthoPlan reconstructs 3D proximal femur anatomy from biplanar X-rays or CT/MRI, simulates cortical
              clearance in real time, and shrinks 30-size hospital trays into a verified{" "}
              <strong className="font-semibold text-white">±1 sterile surgical kit</strong>.
            </p>

            {/* Primary & Secondary CTAs */}
            <div className="flex flex-wrap items-center gap-3.5 pt-1">
              <button
                type="button"
                onClick={() => onStartWorkflow("case")}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-blue-500 px-6 py-3.5 text-base font-semibold text-white shadow-glow transition-all hover:from-blue-500 hover:to-blue-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
              >
                <span>Open Clinical Workstation</span>
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => onStartWorkflow("simulator")}
                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-6 py-3.5 text-base font-semibold text-white backdrop-blur-md transition-all hover:border-white/30 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30"
              >
                <Box className="h-4 w-4 text-teal-400" />
                <span>Launch 3D Simulator</span>
              </button>
            </div>

            {/* Trust / Technical Highlights */}
            <div className="grid grid-cols-2 gap-3 pt-3 sm:grid-cols-3">
              {[
                { icon: ScanLine, label: "Biplanar AP+Lat & CT" },
                { icon: ShieldCheck, label: "Cortical Breach Guard" },
                { icon: Cpu, label: "100% Offline Edge Ready" },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.label}
                    className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-sm font-medium text-slate-300"
                  >
                    <Icon className="h-4 w-4 shrink-0 text-teal-400" />
                    <span className="truncate">{item.label}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Column: Live Interactive 3D Surgical Monitor */}
          <div className="lg:col-span-6">
            <div className="overflow-hidden rounded-2xl border border-white/15 bg-[#0B1426] shadow-2xl">
              {/* Monitor Top Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-white/[0.04] px-4 py-3 text-sm">
                <div className="flex items-center gap-2.5">
                  <span className="relative flex h-2.5 w-2.5">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-teal-400 opacity-75" />
                    <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-teal-400" />
                  </span>
                  <span className="font-mono font-semibold text-white">
                    {activeMeta ? activeMeta.case_id : "LIVE_FEMUR_3D"}
                  </span>
                  <span className="rounded bg-white/10 px-2 py-1 font-mono text-xs font-medium text-slate-300">
                    Interactive WebGL
                  </span>
                </div>
                <span className="font-mono font-bold text-teal-300">
                  {prediction
                    ? `${prediction.predicted_label} · ${prediction.fit_score_pct.toFixed(0)}% Fit`
                    : "Initializing 3D..."}
                </span>
              </div>

              {/* Quick Interactive Controls Bar for Exhibition Demo */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#08101E] px-4 py-3 text-sm">
                <div className="flex items-center gap-1.5">
                  <span className="mr-1 font-medium text-slate-400">View:</span>
                  {(
                    [
                      { id: "translucent", label: "Translucent" },
                      { id: "wireframe", label: "Wireframe" },
                      { id: "solid", label: "Solid Bone" },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setHeroBoneMode(mode.id)}
                      className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                        heroBoneMode === mode.id
                          ? "bg-blue-600 text-white"
                          : "bg-white/5 text-slate-300 hover:bg-white/10"
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setHeroExplode((e) => (e > 0 ? 0 : 28))}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                      heroExplode > 0
                        ? "bg-teal-500/20 text-teal-300 ring-1 ring-teal-400/40"
                        : "bg-white/5 text-slate-300 hover:bg-white/10"
                    }`}
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                    <span>{heroExplode > 0 ? "Exploded" : "Seated"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setHeroHeatmap((h) => !h)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                      heroHeatmap
                        ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/40"
                        : "bg-white/5 text-slate-300 hover:bg-white/10"
                    }`}
                  >
                    <Flame className="h-3.5 w-3.5" />
                    <span>Clearance</span>
                  </button>
                </div>
              </div>

              {/* 3D Viewport Canvas */}
              <div className="relative h-[360px] w-full bg-[#F4F7FB] sm:h-[400px]">
                {mesh && measurements ? (
                  <Suspense
                    fallback={
                      <div className="flex h-full items-center justify-center bg-[#0B1426] text-sm text-slate-300">
                        Loading 3D surgical viewport...
                      </div>
                    }
                  >
                    <LazySurgicalViewport3D
                      mesh={mesh}
                      measurements={measurements}
                      simulation={simulation}
                      boneMode={heroBoneMode}
                      showBone={true}
                      showImplant={true}
                      showAxes={true}
                      showSphere={false}
                      showOsteotomy={true}
                      showCallouts={false}
                      showMeasurements={false}
                      showClearanceHeatmap={heroHeatmap}
                      explodePct={heroExplode}
                      separateBone={false}
                      crossSectionPct={0}
                      selectedPart={null}
                      hoveredPart={null}
                      onSelectPart={() => {}}
                      onHoverPart={() => {}}
                      cameraPreset="default"
                      presetNonce={0}
                      screenshotNonce={0}
                    />
                  </Suspense>
                ) : (
                  <div className="flex h-full items-center justify-center bg-[#0B1426] text-sm text-slate-400">
                    Preparing interactive 3D femur & implant preview...
                  </div>
                )}

                {/* Floating Drag Hint */}
                <div className="pointer-events-none absolute bottom-3 left-3 rounded-lg bg-slate-900/75 px-3.5 py-2 text-sm font-medium text-white backdrop-blur-sm">
                  Drag to orbit · Scroll to zoom
                </div>
              </div>

              {/* Monitor Bottom Telemetry Strip */}
              <div className="grid grid-cols-3 divide-x divide-white/10 border-t border-white/10 bg-[#08101E] px-2 py-4 text-center">
                <div>
                  <div className="text-sm font-semibold uppercase tracking-wide text-slate-300">AI Prediction</div>
                  <div className="mt-1 font-mono text-base font-bold text-white">
                    {prediction ? prediction.predicted_label : "Size 15"}
                  </div>
                </div>
                <div>
                  <div className="text-sm font-semibold uppercase tracking-wide text-slate-300">Safety Bracket</div>
                  <div className="mt-1 font-mono text-base font-bold text-blue-400">
                    {prediction
                      ? prediction.margin_sizes.map((s) => `S${String(s).padStart(2, "0")}`).join(" · ")
                      : "S14 · S15 · S16"}
                  </div>
                </div>
                <div>
                  <div className="text-sm font-semibold uppercase tracking-wide text-slate-300">Tray Reduction</div>
                  <div className="mt-1 font-mono text-base font-bold text-teal-400">
                    {kitRec ? `-${kitRec.size_reduction_pct}%` : "-73.3%"}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. ELEVATED CLINICAL IMPACT METRICS STRIP */}
      <section id="impact" className="relative z-10 mx-auto -mt-10 max-w-7xl px-4 sm:px-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              icon: PackageCheck,
              value: kitRec ? `${kitRec.sizes_shipped_before} → ${kitRec.sizes_shipped_after}` : "30 → 8",
              label: "Sizes shipped per case",
              sub: "Covers ≥95% demand + ±1 safety margin",
              tone: "text-ink",
              badgeBg: "bg-blue-50 text-blue-600",
            },
            {
              icon: TrendingDown,
              value: kitRec ? `-${kitRec.size_reduction_pct}%` : "-73.3%",
              label: "Sterile tray footprint",
              sub: "Fewer unused implants re-sterilised",
              tone: "text-accent",
              badgeBg: "bg-teal-50 text-teal-600",
            },
            {
              icon: ShieldCheck,
              value: "≥ 0.8 mm",
              label: "Endosteal clearance check",
              sub: "Real-time cortical breach warning",
              tone: "text-primary",
              badgeBg: "bg-indigo-50 text-indigo-600",
            },
            {
              icon: Activity,
              value: "4 Stages",
              label: "Imaging to OR tray QR",
              sub: "Printable one-page pre-op summary",
              tone: "text-ink",
              badgeBg: "bg-slate-100 text-slate-700",
            },
          ].map((stat) => {
            const Icon = stat.icon;
            return (
              <div
                key={stat.label}
                className="rounded-2xl border border-line bg-surface p-6 shadow-elevated transition-transform duration-200 hover:-translate-y-1"
              >
                <div className="flex items-center justify-between">
                  <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${stat.badgeBg}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                  <span className="rounded-full bg-subtle px-3 py-1.5 text-sm font-semibold uppercase tracking-wide text-ink-secondary">
                    Verified
                  </span>
                </div>
                <div className={`mt-5 font-mono text-4xl font-bold tracking-tight ${stat.tone}`}>{stat.value}</div>
                <div className="mt-1.5 text-base font-semibold text-ink">{stat.label}</div>
                <div className="mt-1 text-sm leading-relaxed text-ink-secondary">{stat.sub}</div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. PROBLEM VS SOLUTION COMPARISON (EXHIBITION PITCH SECTION) */}
      <section id="problem" className="mx-auto max-w-7xl px-4 py-20 sm:px-6">
        <div className="mx-auto mb-12 max-w-3xl text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-primary-soft px-3.5 py-1.5 text-sm font-semibold text-primary">
            Clinical Challenge & Solution
          </span>
          <h2 className="mt-4 font-display text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            Why 2D templating fails — and how OrthoPlan fixes it
          </h2>
          <p className="mt-3 text-base leading-relaxed text-ink-secondary sm:text-lg">
            Hospitals ship entire 30-size implant racks for every hip arthroplasty because 2D X-ray overlays cannot
            guarantee 3D canal fit.
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          {/* Traditional Approach */}
          <div className="rounded-2xl border border-rose-200/80 bg-surface p-7 shadow-card sm:p-8">
            <div className="flex items-center justify-between gap-3">
              <span className="rounded-full bg-rose-50 px-3 py-1 text-sm font-semibold text-rose-600">
                Legacy Workflow
              </span>
              <span className="font-mono text-sm text-ink-muted">2D Acetate / Guesswork</span>
            </div>
            <h3 className="mt-5 font-display text-2xl font-bold text-ink">Traditional Pre-Op Templating</h3>
            <ul className="mt-6 space-y-4 text-base leading-relaxed text-ink-secondary">
              {[
                "Ships 25–30 implant sizes per surgery, leaving 90%+ unused in the OR.",
                "Expensive autoclave re-sterilisation cycles & heavy logistics overhead.",
                "Magnification errors in single-plane 2D X-rays lead to intraoperative surprises.",
                "No quantitative endosteal wall clearance or cortical breach alert.",
              ].map((point) => (
                <li key={point} className="flex items-start gap-3">
                  <XCircle className="mt-1 h-5 w-5 shrink-0 text-rose-500" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* OrthoPlan Approach */}
          <div className="relative overflow-hidden rounded-2xl border border-primary/30 bg-gradient-to-br from-surface via-surface to-primary-soft/60 p-7 shadow-card-hover sm:p-8">
            <div className="flex items-center justify-between gap-3">
              <span className="rounded-full bg-primary px-3 py-1 text-sm font-semibold text-white">
                OrthoPlan 3D AI
              </span>
              <span className="font-mono text-sm font-semibold text-primary">±1 Size Precision</span>
            </div>
            <h3 className="mt-5 font-display text-2xl font-bold text-ink">Right-Sized 3D Surgical Planning</h3>
            <ul className="mt-6 space-y-4 text-base leading-relaxed text-ink">
              {[
                "Reconstructs 3D proximal femur geometry from biplanar X-ray or CT/MRI.",
                "Predicts optimal stem size + ±1 safety bracket, cutting tray size by 73%.",
                "Real-time 3D press-fit simulator with varus/valgus, anteversion & clearance heatmap.",
                "Generates sterile QR tray manifests and closed-loop OR traceability logs.",
              ].map((point) => (
                <li key={point} className="flex items-start gap-3">
                  <CheckCircle2 className="mt-1 h-5 w-5 shrink-0 text-accent" />
                  <span className="font-medium">{point}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* 4. 4-STAGE PLATFORM ARCHITECTURE */}
      <section id="workflow" className="border-y border-line bg-surface py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="mb-12 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
            <div className="max-w-2xl">
              <span className="text-sm font-bold uppercase tracking-wider text-primary">End-to-End Pipeline</span>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-ink sm:text-4xl">
                Four connected clinical modules
              </h2>
              <p className="mt-3 text-base leading-relaxed text-ink-secondary sm:text-lg">
                Move seamlessly from patient imaging to 3D stem placement, catalog morphometry, and hospital kit
                logistics.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onStartWorkflow("case")}
              className="inline-flex items-center gap-2 self-start rounded-xl border border-line bg-subtle px-5 py-2.5 text-sm font-semibold text-ink transition-colors hover:border-primary/40 hover:bg-primary-soft hover:text-primary"
            >
              <span>Start Step 01</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                step: "01",
                tab: "case" as const,
                icon: FileImage,
                title: "Case & Imaging",
                tag: "Input & 3D Mesh",
                desc: "Load biplanar AP + Lateral X-rays, CT reconstructions, or drag-and-drop a millimeter-scale .stl mesh.",
              },
              {
                step: "02",
                tab: "simulator" as const,
                icon: Box,
                title: "3D Pre-Op Simulator",
                tag: "Interactive WebGL",
                desc: "Explode head, neck, and stem along anatomical axes, inspect clearance heatmaps, and slice the canal.",
              },
              {
                step: "03",
                tab: "sizing" as const,
                icon: Layers,
                title: "Sizing & Morphometry",
                tag: "30-Size Matrix",
                desc: "Compare patient head Ø, neck-shaft angle, and canal width against the 30-size catalog side by side.",
              },
              {
                step: "04",
                tab: "kits" as const,
                icon: PackageCheck,
                title: "Kits & Traceability",
                tag: "QR & Audit Log",
                desc: "Optimize hospital tray manifests, generate sterile QR tags, and log closed-loop OR implant events.",
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.step}
                  type="button"
                  onClick={() => onStartWorkflow(item.tab)}
                  className="group relative flex flex-col justify-between rounded-2xl border border-line bg-app/50 p-6 text-left shadow-card transition-all duration-200 hover:-translate-y-1 hover:border-primary/40 hover:bg-surface hover:shadow-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                >
                  <div>
                    <div className="mb-5 flex items-center justify-between">
                      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary-soft text-primary transition-colors group-hover:bg-primary group-hover:text-white">
                        <Icon className="h-5 w-5" />
                      </div>
                      <span className="font-mono text-sm font-bold text-ink-muted">STEP {item.step}</span>
                    </div>
                    <span className="inline-block rounded-lg bg-subtle px-3 py-1.5 text-sm font-semibold uppercase tracking-wide text-ink-secondary">
                      {item.tag}
                    </span>
                    <h3 className="mt-3 font-display text-xl font-bold text-ink">{item.title}</h3>
                    <p className="mt-2.5 text-sm leading-relaxed text-ink-secondary">{item.desc}</p>
                  </div>
                  <div className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
                    <span>Open module</span>
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 5. CORE TECHNOLOGY BENTO GRID */}
      <section id="technology" className="mx-auto max-w-7xl px-4 py-20 sm:px-6">
        <div className="mb-12 max-w-3xl">
          <span className="text-sm font-bold uppercase tracking-wider text-accent">System Architecture</span>
          <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            Built for accuracy, safety, and hospital scale
          </h2>
          <p className="mt-3 text-base leading-relaxed text-ink-secondary sm:text-lg">
            Every layer of OrthoPlan is engineered for clinical confidence — from 3D reconstruction accuracy to
            hospital-scale logistics intelligence.
          </p>
        </div>

        <div className="grid gap-5 md:grid-cols-12">
          <div className="rounded-2xl border border-line bg-surface p-7 shadow-card md:col-span-7">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <ScanLine className="h-5 w-5" />
            </div>
            <h3 className="mt-5 font-display text-xl font-bold text-ink">
              Biplanar X-Ray & TotalSegmentator 3D Pipeline
            </h3>
            <p className="mt-3 text-base leading-relaxed text-ink-secondary">
              Extracts femoral head diameter, neck-shaft angle, and intramedullary canal width automatically from
              millimeter-scale 3D meshes — supporting both low-dose biplanar AP+Lateral radiographs and CT/MRI
              segmentations.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              {["Sphere-Fit RMSE", "Anatomical Axes", "STL Mesh Parser", "Zero Cloud Dependency"].map((tag) => (
                <span
                  key={tag}
                  className="rounded-lg border border-line bg-subtle px-3 py-1.5 text-sm font-medium text-ink-secondary"
                >
                  {tag}
                </span>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-line bg-surface p-7 shadow-card md:col-span-5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-50 text-teal-600">
              <Flame className="h-5 w-5" />
            </div>
            <h3 className="mt-5 font-display text-xl font-bold text-ink">Cortical Clearance Heatmap</h3>
            <p className="mt-3 text-base leading-relaxed text-ink-secondary">
              Evaluates endosteal wall margin (&ge; 0.8 mm target) and canal fill percentage in real time as surgeons
              adjust varus/valgus tilt, anteversion, and seating depth.
            </p>
          </div>

          <div className="rounded-2xl border border-line bg-surface p-7 shadow-card md:col-span-5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <QrCode className="h-5 w-5" />
            </div>
            <h3 className="mt-5 font-display text-xl font-bold text-ink">Sterile QR Tray Manifests</h3>
            <p className="mt-3 text-base leading-relaxed text-ink-secondary">
              Generates scannable QR manifests for right-sized surgical kits and logs issued, implanted, and returned
              units for closed-loop hospital inventory control.
            </p>
          </div>

          <div className="rounded-2xl border border-line bg-surface p-6 shadow-card md:col-span-7">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <Bot className="h-5 w-5" />
            </div>
            <h3 className="mt-5 font-display text-xl font-bold text-ink">OrthoCopilot Clinical Assistant</h3>
            <p className="mt-3 text-base leading-relaxed text-ink-secondary">
              Context-aware AI assistant that reads live case measurements, simulation clearance metrics, and hospital
              kit statistics to answer surgical planning questions instantaneously.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              {["Live Case Context", "Breach Diagnostics", "Kit Savings Breakdown"].map((tag) => (
                <span
                  key={tag}
                  className="rounded-lg border border-line bg-subtle px-3 py-1.5 text-sm font-medium text-ink-secondary"
                >
                  {tag}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 6. EXHIBITION DEMO CALLOUT BANNER */}
      <section className="mx-auto max-w-7xl px-4 pb-20 sm:px-6">
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#0B1426] via-[#0F1E38] to-[#0D2B3E] p-8 text-white shadow-elevated sm:p-12">
          <div
            className="pointer-events-none absolute -right-20 -top-20 h-72 w-72 rounded-full opacity-20 blur-3xl"
            style={{ background: "radial-gradient(circle, #14B8A6 0%, transparent 70%)" }}
          />
          <div className="relative z-10 flex flex-col items-start justify-between gap-7 lg:flex-row lg:items-center">
            <div className="max-w-2xl">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3.5 py-1.5 text-sm font-semibold text-teal-300">
                <Sparkles className="h-4 w-4" />
                <span>Interactive Live Demo Ready</span>
              </div>
              <h2 className="mt-4 font-display text-3xl font-bold sm:text-4xl">
                Ready to inspect a patient femur in 3D?
              </h2>
              <p className="mt-3 text-base leading-relaxed text-slate-300">
                Jump directly into the 3D Pre-Op Simulator with preloaded biplanar X-ray and CT reconstructions, or
                upload your own millimeter-scale .stl mesh.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => onStartWorkflow("simulator")}
                className="inline-flex items-center gap-2 rounded-xl bg-teal-500 px-6 py-3.5 text-base font-semibold text-slate-950 shadow-glow-teal transition-colors hover:bg-teal-400"
              >
                <Box className="h-4 w-4" />
                <span>Launch 3D Simulator</span>
              </button>
              <button
                type="button"
                onClick={() => onStartWorkflow("kits")}
                className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-6 py-3.5 text-base font-semibold text-white transition-colors hover:bg-white/20"
              >
                <PackageCheck className="h-4 w-4" />
                <span>View Kit Savings</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 7. CLEAN FOOTER */}
      <footer className="border-t border-line bg-surface">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-8 text-sm text-ink-secondary sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-2.5">
            <Activity className="h-4 w-4 text-primary" />
            <span>
              <strong className="font-semibold text-ink">OrthoPlan — Right-Size Implants</strong> · Pre-operative
              decision-support prototype, not for clinical use.
            </span>
          </div>
          <div>All implant catalogs, hospital histories, and sample reconstructions are labeled synthetic.</div>
        </div>
      </footer>
    </div>
  );
};
