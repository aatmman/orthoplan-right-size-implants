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
  const [heroExplode, setHeroExplode] = useState<number>(0);
  const [heroHeatmap, setHeroHeatmap] = useState<boolean>(false);

  return (
    <div className="bg-app text-primary">
      {/* 1. PREMIUM LIGHT HERO SECTION */}
      <section className="relative overflow-hidden bg-app py-16 sm:py-24 lg:py-32">
        {/* Subtle background grid */}
        <div className="bg-clinical-grid pointer-events-none absolute inset-0 opacity-50" />

        <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid lg:grid-cols-12 gap-12 lg:gap-16 items-start">
            {/* Left Column: Pitch & CTAs */}
            <div className="lg:col-span-6 animate-slide-up">
              <span className="eyebrow">
                <Sparkles className="h-3.5 w-3.5 text-accent" />
                AI-Driven Pre-Operative Orthopedic Planning
              </span>

              <h1 className="mt-6 font-display text-4xl font-extrabold leading-[1.08] tracking-tight text-primary sm:text-5xl lg:text-6xl">
                Right-size femoral implants
                <br />
                <span className="text-accent">before entering the OR.</span>
              </h1>

              <p className="mt-6 max-w-2xl text-lg leading-relaxed text-secondary">
                OrthoPlan reconstructs 3D proximal femur anatomy from biplanar X-rays or CT/MRI, simulates cortical
                clearance in real time, and shrinks 30-size hospital trays into a verified
                <strong className="font-semibold text-primary">±1 sterile surgical kit</strong>.
              </p>

              {/* Primary & Secondary CTAs */}
              <div className="mt-8 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() => onStartWorkflow("case")}
                  className="btn btn-primary btn-lg"
                >
                  <span>Open Clinical Workstation</span>
                  <ArrowRight className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() => onStartWorkflow("simulator")}
                  className="btn btn-secondary btn-lg"
                >
                  <Box className="h-5 w-5 text-accent" />
                  <span>Launch 3D Simulator</span>
                </button>
              </div>

              {/* Trust / Technical Highlights */}
              <div className="mt-10 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {[
                  { icon: ScanLine, label: "Biplanar AP+Lat & CT" },
                  { icon: ShieldCheck, label: "Cortical Breach Guard" },
                  { icon: Cpu, label: "100% Offline Edge Ready" },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.label}
                      className="flex items-center gap-2.5 rounded-xl border border-border-default bg-surface px-3.5 py-2.5 text-sm font-medium text-secondary transition-colors hover:border-primary-border hover:bg-primary-soft/50"
                    >
                      <Icon className="h-4 w-4 shrink-0 text-accent" />
                      <span className="truncate">{item.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Right Column: Live Interactive 3D Surgical Viewport */}
            <div className="lg:col-span-6 animate-slide-up stagger-2">
              <div className="overflow-hidden rounded-2xl border border-border-default bg-surface shadow-lg">
                {/* Monitor Top Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-subtle/50 px-4 py-3 text-sm">
                  <div className="flex items-center gap-2.5">
                    <span className="relative flex h-2.5 w-2.5">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-75" />
                      <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-accent" />
                    </span>
                    <span className="font-mono font-semibold text-primary">
                      {activeMeta ? activeMeta.case_id : "LIVE_FEMUR_3D"}
                    </span>
                    <span className="rounded bg-subtle px-2 py-1 font-mono text-xs font-medium text-secondary">
                      Interactive WebGL
                    </span>
                  </div>
                  <span className="font-mono font-bold text-accent">
                    {prediction
                      ? `${prediction.predicted_label} · ${prediction.fit_score_pct.toFixed(0)}% Fit`
                      : "Initializing 3D..."}
                  </span>
                </div>

                {/* Quick Interactive Controls Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-subtle/30 px-4 py-3 text-sm">
                  <div className="flex items-center gap-1.5">
                    <span className="mr-1 font-medium text-secondary">View:</span>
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
                            ? "bg-primary text-white shadow-sm"
                            : "bg-transparent text-secondary hover:bg-hover hover:text-primary"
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
                          ? "bg-accent-soft text-accent ring-1 ring-accent-border"
                          : "bg-transparent text-secondary hover:bg-hover hover:text-primary"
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
                          ? "bg-warning-soft text-warning ring-1 ring-warning-border"
                          : "bg-transparent text-secondary hover:bg-hover hover:text-primary"
                      }`}
                    >
                      <Flame className="h-3.5 w-3.5" />
                      <span>Clearance</span>
                    </button>
                  </div>
                </div>

                {/* 3D Viewport Canvas */}
                <div className="relative h-[360px] w-full bg-subtle sm:h-[400px] lg:h-[440px]">
                  {mesh && measurements ? (
                    <Suspense
                      fallback={
                        <div className="flex h-full items-center justify-center bg-subtle text-sm text-secondary">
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
                    <div className="flex h-full items-center justify-center bg-subtle text-sm text-secondary">
                      Preparing interactive 3D femur & implant preview...
                    </div>
                  )}

                  {/* Floating Drag Hint */}
                  <div className="pointer-events-none absolute bottom-3 left-3 rounded-lg bg-surface/95 border border-border-default px-3.5 py-2 text-sm font-medium text-secondary backdrop-blur-sm shadow-md">
                    Drag to orbit · Scroll to zoom
                  </div>
                </div>

                {/* Monitor Bottom Telemetry Strip */}
                <div className="grid grid-cols-3 divide-x divide-border-subtle border-t border-border-subtle bg-subtle/50 px-2 py-4 text-center">
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wide text-secondary">AI Prediction</div>
                    <div className="mt-1 font-mono text-lg font-bold text-primary">
                      {prediction ? prediction.predicted_label : "Size 15"}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wide text-secondary">Safety Bracket</div>
                    <div className="mt-1 font-mono text-lg font-bold text-accent">
                      {prediction
                        ? prediction.margin_sizes.map((s) => `S${String(s).padStart(2, "0")}`).join(" · ")
                        : "S14 · S15 · S16"}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wide text-secondary">Tray Reduction</div>
                    <div className="mt-1 font-mono text-lg font-bold text-accent">
                      {kitRec ? `-${kitRec.size_reduction_pct}%` : "-73.3%"}
                    </div>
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
              badgeBg: "bg-primary-soft text-primary border-primary-border",
            },
            {
              icon: TrendingDown,
              value: kitRec ? `-${kitRec.size_reduction_pct}%` : "-73.3%",
              label: "Sterile tray footprint",
              sub: "Fewer unused implants re-sterilised",
              badgeBg: "bg-accent-soft text-accent border-accent-border",
            },
            {
              icon: ShieldCheck,
              value: "≥ 0.8 mm",
              label: "Endosteal clearance check",
              sub: "Real-time cortical breach warning",
              badgeBg: "bg-success-soft text-success border-success-border",
            },
            {
              icon: Activity,
              value: "4 Stages",
              label: "Imaging to OR tray QR",
              sub: "Printable one-page pre-op summary",
              badgeBg: "bg-subtle text-secondary border-border-default",
            },
          ].map((stat) => {
            const Icon = stat.icon;
            return (
              <div
                key={stat.label}
                className="card-interactive p-6"
              >
                <div className="flex items-center justify-between">
                  <div className={`flex h-11 w-11 items-center justify-center rounded-xl border ${stat.badgeBg}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                  <span className="rounded-full bg-subtle px-3 py-1.5 text-sm font-semibold uppercase tracking-wide text-secondary">
                    Verified
                  </span>
                </div>
                <div className="mt-5 font-mono text-4xl font-bold tracking-tight text-primary">{stat.value}</div>
                <div className="mt-1.5 text-base font-semibold text-primary">{stat.label}</div>
                <div className="mt-1 text-sm leading-relaxed text-secondary">{stat.sub}</div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. PROBLEM VS SOLUTION COMPARISON */}
      <section id="problem" className="section mx-auto max-w-7xl px-4 sm:px-6">
        <div className="mx-auto mb-12 max-w-3xl text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-primary-border bg-primary-soft px-3.5 py-1.5 text-sm font-semibold text-primary">
            Clinical Challenge & Solution
          </span>
          <h2 className="mt-4 font-display text-3xl font-bold tracking-tight text-primary sm:text-4xl">
            Why 2D templating fails — and how OrthoPlan fixes it
          </h2>
          <p className="mt-3 text-base leading-relaxed text-secondary sm:text-lg">
            Hospitals ship entire 30-size implant racks for every hip arthroplasty because 2D X-ray overlays cannot
            guarantee 3D canal fit.
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          {/* Traditional Approach */}
          <div className="card p-7 sm:p-8 border border-danger-border bg-danger-soft/30">
            <div className="flex items-center justify-between gap-3">
              <span className="rounded-full bg-danger-soft px-3 py-1 text-sm font-semibold text-danger border border-danger-border">
                Legacy Workflow
              </span>
              <span className="font-mono text-sm text-secondary">2D Acetate / Guesswork</span>
            </div>
            <h3 className="mt-5 font-display text-2xl font-bold text-primary">Traditional Pre-Op Templating</h3>
            <ul className="mt-6 space-y-4 text-base leading-relaxed text-secondary">
              {[
                "Ships 25–30 implant sizes per surgery, leaving 90%+ unused in the OR.",
                "Expensive autoclave re-sterilisation cycles & heavy logistics overhead.",
                "Magnification errors in single-plane 2D X-rays lead to intraoperative surprises.",
                "No quantitative endosteal wall clearance or cortical breach alert.",
              ].map((point) => (
                <li key={point} className="flex items-start gap-3">
                  <XCircle className="mt-1 h-5 w-5 shrink-0 text-danger" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* OrthoPlan Approach */}
          <div className="card card-elevated p-7 sm:p-8 border border-primary-border">
            <div className="flex items-center justify-between gap-3">
              <span className="rounded-full bg-primary px-3 py-1 text-sm font-semibold text-white">
                OrthoPlan 3D AI
              </span>
              <span className="font-mono text-sm font-semibold text-primary">±1 Size Precision</span>
            </div>
            <h3 className="mt-5 font-display text-2xl font-bold text-primary">Right-Sized 3D Surgical Planning</h3>
            <ul className="mt-6 space-y-4 text-base leading-relaxed text-primary">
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
      <section id="workflow" className="section border-y border-border-default bg-surface">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="mb-12 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
            <div className="max-w-2xl">
              <span className="text-sm font-bold uppercase tracking-wider text-primary">End-to-End Pipeline</span>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-primary sm:text-4xl">
                Four connected clinical modules
              </h2>
              <p className="mt-3 text-base leading-relaxed text-secondary sm:text-lg">
                Move seamlessly from patient imaging to 3D stem placement, catalog morphometry, and hospital kit
                logistics.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onStartWorkflow("case")}
              className="btn btn-secondary self-start"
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
                  className="card-interactive flex flex-col justify-between p-6 text-left"
                >
                  <div>
                    <div className="mb-5 flex items-center justify-between">
                      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary-soft text-primary transition-colors group-hover:bg-primary group-hover:text-white">
                        <Icon className="h-5 w-5" />
                      </div>
                      <span className="font-mono text-sm font-bold text-secondary">STEP {item.step}</span>
                    </div>
                    <span className="inline-block rounded-lg bg-subtle px-3 py-1.5 text-sm font-semibold uppercase tracking-wide text-secondary">
                      {item.tag}
                    </span>
                    <h3 className="mt-3 font-display text-xl font-bold text-primary">{item.title}</h3>
                    <p className="mt-2.5 text-sm leading-relaxed text-secondary">{item.desc}</p>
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
      <section id="technology" className="section mx-auto max-w-7xl px-4 sm:px-6">
        <div className="mb-12 max-w-3xl">
          <span className="text-sm font-bold uppercase tracking-wider text-accent">System Architecture</span>
          <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-primary sm:text-4xl">
            Built for accuracy, safety, and hospital scale
          </h2>
          <p className="mt-3 text-base leading-relaxed text-secondary sm:text-lg">
            Every layer of OrthoPlan is engineered for clinical confidence — from 3D reconstruction accuracy to
            hospital-scale logistics intelligence.
          </p>
        </div>

        <div className="grid gap-5 md:grid-cols-12">
          <div className="card p-7 md:col-span-7">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary-soft text-primary">
              <ScanLine className="h-5 w-5" />
            </div>
            <h3 className="mt-5 font-display text-xl font-bold text-primary">
              Biplanar X-Ray & TotalSegmentator 3D Pipeline
            </h3>
            <p className="mt-3 text-base leading-relaxed text-secondary">
              Extracts femoral head diameter, neck-shaft angle, and intramedullary canal width automatically from
              millimeter-scale 3D meshes — supporting both low-dose biplanar AP+Lateral radiographs and CT/MRI
              segmentations.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              {["Sphere-Fit RMSE", "Anatomical Axes", "STL Mesh Parser", "Zero Cloud Dependency"].map((tag) => (
                <span
                  key={tag}
                  className="rounded-lg border border-border-default bg-subtle px-3 py-1.5 text-sm font-medium text-secondary"
                >
                  {tag}
                </span>
              ))}
            </div>
          </div>

          <div className="card p-7 md:col-span-5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent-soft text-accent">
              <Flame className="h-5 w-5" />
            </div>
            <h3 className="mt-5 font-display text-xl font-bold text-primary">Cortical Clearance Heatmap</h3>
            <p className="mt-3 text-base leading-relaxed text-secondary">
              Evaluates endosteal wall margin (&ge; 0.8 mm target) and canal fill percentage in real time as surgeons
              adjust varus/valgus tilt, anteversion, and seating depth.
            </p>
          </div>

          <div className="card p-7 md:col-span-5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <QrCode className="h-5 w-5" />
            </div>
            <h3 className="mt-5 font-display text-xl font-bold text-primary">Sterile QR Tray Manifests</h3>
            <p className="mt-3 text-base leading-relaxed text-secondary">
              Generates scannable QR manifests for right-sized surgical kits and logs issued, implanted, and returned
              units for closed-loop hospital inventory control.
            </p>
          </div>

          <div className="card p-6 md:col-span-7">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-success-soft text-success">
              <Bot className="h-5 w-5" />
            </div>
            <h3 className="mt-5 font-display text-xl font-bold text-primary">OrthoCopilot Clinical Assistant</h3>
            <p className="mt-3 text-base leading-relaxed text-secondary">
              Context-aware AI assistant that reads live case measurements, simulation clearance metrics, and hospital
              kit statistics to answer surgical planning questions instantaneously.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              {["Live Case Context", "Breach Diagnostics", "Kit Savings Breakdown"].map((tag) => (
                <span
                  key={tag}
                  className="rounded-lg border border-border-default bg-subtle px-3 py-1.5 text-sm font-medium text-secondary"
                >
                  {tag}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 6. EXHIBITION DEMO CALLOUT BANNER */}
      <section className="section mx-auto max-w-7xl px-4 sm:px-6">
        <div className="relative overflow-hidden rounded-2xl bg-primary p-8 text-white shadow-lg sm:p-12">
          <div className="relative z-10 flex flex-col items-start justify-between gap-7 lg:flex-row lg:items-center">
            <div className="max-w-2xl">
              <div className="inline-flex items-center gap-1.5 rounded-md bg-white/15 px-3 py-1 text-sm font-semibold text-white">
                <Sparkles className="h-4 w-4" />
                <span>Interactive Live Demo Ready</span>
              </div>
              <h2 className="mt-4 font-display text-3xl font-bold sm:text-4xl">
                Ready to inspect a patient femur in 3D?
              </h2>
              <p className="mt-3 text-base leading-relaxed text-white/80">
                Jump directly into the 3D Pre-Op Simulator with preloaded biplanar X-ray and CT reconstructions, or
                upload your own millimeter-scale .stl mesh.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => onStartWorkflow("simulator")}
                className="inline-flex items-center gap-2 rounded-xl bg-accent px-6 py-3.5 text-base font-semibold text-primary shadow-lg transition-colors hover:bg-accent-hover"
              >
                <Box className="h-4 w-4" />
                <span>Launch 3D Simulator</span>
              </button>
              <button
                type="button"
                onClick={() => onStartWorkflow("kits")}
                className="btn btn-secondary btn-lg border-white/20 bg-transparent text-white hover:bg-white/10"
              >
                <PackageCheck className="h-4 w-4" />
                <span>View Kit Savings</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 7. CLEAN FOOTER */}
      <footer className="border-t border-border-default bg-surface">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-8 text-sm text-secondary sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-2.5">
            <Activity className="h-4 w-4 text-primary" />
            <span>
              <strong className="font-semibold text-primary">OrthoPlan — Right-Size Implants</strong> · Pre-operative
              decision-support prototype, not for clinical use.
            </span>
          </div>
          <div>All implant catalogs, hospital histories, and sample reconstructions are labeled synthetic.</div>
        </div>
      </footer>
    </div>
  );
};