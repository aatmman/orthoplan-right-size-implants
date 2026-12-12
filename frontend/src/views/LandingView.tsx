import React, { Suspense, lazy, useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Bone,
  Bot,
  Building2,
  ClipboardList,
  Factory,
  MapPinned,
  Stethoscope,
  Truck,
  Wand2,
  Box,
  CheckCircle2,
  Cpu,
  FileImage,
  Flame,
  Gauge,
  Layers,
  Maximize2,
  PackageCheck,
  QrCode,
  ScanLine,
  Search,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  XCircle,
} from "lucide-react";
import type { BoneRenderMode } from "../components/SurgicalViewport3D";
import type {
  CaseMeta,
  CatalogItem,
  FemurMeasurements,
  KitRecommendation,
  MeshPayload,
  SimulationResult,
  SizePrediction,
} from "../types";
import { sizeNo } from "../utils/sizes";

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
  catalog: CatalogItem[];
  onStartWorkflow: (tab: "case" | "simulator" | "sizing" | "kits") => void;
}

const FIT_STATUS_META: Record<SimulationResult["status"], { label: string; className: string }> = {
  OPTIMAL_FIT: { label: "Optimal fit", className: "border-success bg-success-soft text-success" },
  TIGHT_PRESS_FIT: { label: "Tight press-fit", className: "border-warning bg-warning-soft text-warning" },
  CORTICAL_BREACH_RISK: { label: "Cortical breach risk", className: "border-danger bg-danger-soft text-danger" },
  UNDERSIZED_LOOSE: { label: "Undersized / loose", className: "border-primary bg-primary-soft text-primary" },
};

export const LandingView: React.FC<Props> = ({
  activeMeta,
  mesh,
  measurements,
  prediction,
  simulation,
  kitRec,
  catalog,
  onStartWorkflow,
}) => {
  const [heroBoneMode, setHeroBoneMode] = useState<BoneRenderMode>("translucent");
  const [heroExplode, setHeroExplode] = useState<number>(0);
  const [heroHeatmap, setHeroHeatmap] = useState<boolean>(false);

  const hasLiveCase = Boolean(mesh && measurements && prediction);

  // ---- Scroll reveal + progress bar (no re-renders: classes and styles set directly) ----
  const rootRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const els = Array.from(root.querySelectorAll<HTMLElement>("[data-reveal]"));
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          if (e.isIntersecting) {
            const el = e.target as HTMLElement;
            el.classList.add("is-in");
            io.unobserve(el);
            // Hand control back to the element's own hover styles once the reveal has finished.
            const delay = parseInt(el.style.getPropertyValue("--rd") || "0", 10) || 0;
            window.setTimeout(() => {
              el.removeAttribute("data-reveal");
              el.classList.remove("is-in");
            }, delay + 900);
          }
        }),
      { threshold: 0.01, rootMargin: "0px 0px -6% 0px" }
    );
    els.forEach((el) => io.observe(el));
    const onScroll = (ev: Event) => {
      const t = ev.target instanceof HTMLElement ? ev.target : document.documentElement;
      const max = t.scrollHeight - t.clientHeight;
      if (barRef.current && max > 0 && t.contains(root)) barRef.current.style.transform = `scaleX(${Math.min(1, t.scrollTop / max)})`;
    };
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => {
      io.disconnect();
      document.removeEventListener("scroll", onScroll, { capture: true } as EventListenerOptions);
    };
  }, []);

  // ---- Workstation showcase derived data (real repo values only) ----
  const bracketSizes = prediction
    ? Array.from(new Set([prediction.predicted_size_id, ...prediction.margin_sizes])).sort((a, b) => a - b)
    : [];

  const windowRows = (() => {
    if (!prediction || catalog.length === 0) return [] as CatalogItem[];
    const sorted = [...catalog].sort((a, b) => a.size_id - b.size_id);
    const idx = sorted.findIndex((c) => c.size_id === prediction.predicted_size_id);
    if (idx === -1) return sorted.slice(0, 7);
    return sorted.slice(Math.max(0, idx - 3), Math.min(sorted.length, idx + 4));
  })();

  const showCurve = Boolean(measurements && catalog.length > 0);
  const curveSvgW = 520;
  const curveSvgH = 132;
  const curvePadX = 24;
  const curvePadY = 16;
  const canalVals = showCurve
    ? catalog.map((c) => c.canal_width_mm).concat(measurements ? measurements.canal_width_mm : 0)
    : [0];
  const minCanal = Math.min(...canalVals) - 1;
  const maxCanal = Math.max(...canalVals) + 1;
  const toX = (i: number) => curvePadX + (i / Math.max(1, catalog.length - 1)) * (curveSvgW - curvePadX * 2);
  const toY = (v: number) =>
    curveSvgH - curvePadY - ((v - minCanal) / Math.max(0.1, maxCanal - minCanal)) * (curveSvgH - curvePadY * 2);
  const curvePoints = showCurve
    ? catalog.map((c, i) => `${toX(i).toFixed(1)},${toY(c.canal_width_mm).toFixed(1)}`).join(" ")
    : "";
  const patientY = showCurve && measurements ? toY(measurements.canal_width_mm) : 0;
  const pickIdx =
    showCurve && prediction ? catalog.findIndex((c) => c.size_id === prediction.predicted_size_id) : -1;

  return (
    <div ref={rootRef} className="text-primary">
      <div ref={barRef} aria-hidden="true" className="pointer-events-none fixed inset-x-0 top-0 z-[70] h-[3px] origin-left bg-[#1E40AF]" style={{ transform: "scaleX(0)" }} />
      {/* ============================================================
          1. SPLIT HERO — precision right-sizing pitch + 3D showcase
          ============================================================ */}
      <section className="relative px-4 pt-12 sm:px-8 sm:pt-16 lg:px-14 lg:pt-20">
        <div className="mx-auto grid max-w-[1360px] items-center gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.06fr)] lg:gap-14">
          {/* Left: headline, value prop, credibility badge, CTA */}
          <div className="animate-slide-up">
            {/* Coverage badge */}
            <div className="flex flex-wrap items-center gap-2.5">
              {[
                { icon: Bone, label: "Femur" },
                { icon: Layers, label: "Pelvis" },
                { icon: Activity, label: "Knee" },
              ].map(({ icon: Icon, label }) => (
                <span key={label} className="inline-flex items-center gap-1.5 rounded-full border border-[#D9E3F7] bg-white px-3 py-1.5 text-xs font-semibold text-[#1E40AF] shadow-sm">
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </span>
              ))}
              <span className="hidden h-6 w-px bg-line-strong sm:block" />
              <span className="inline-flex items-center gap-2 rounded-full border border-border-default bg-white px-3.5 py-1.5 text-xs font-semibold text-secondary shadow-sm">
                <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                History → X-rays → 3D plan → Right-size kit
              </span>
            </div>

            {/* Headline — two-weight contrast (bolder lead + softer follow-up) */}
            <h1 className="mt-7 font-display text-[2.6rem] font-semibold leading-[1.03] tracking-[-0.035em] text-ink sm:text-5xl lg:text-[3.9rem]">
              Right-size every hip &amp; knee implant
              <br />
              <span className="font-light text-ink-secondary">before the first incision.</span>
            </h1>

            <p className="mt-6 max-w-xl text-base leading-relaxed text-ink-secondary sm:text-lg">
              OrthoPlan turns a front and a side X-ray into a 3D femur, pelvis or knee, sizes real Orthovasive implants
              against it, writes the step-by-step surgery plan with an AI assistant surgeon, and replaces a 15–30 size tray
              with a <strong className="font-semibold text-ink">±1 right-size kit</strong> that is tracked from warehouse to
              patient.
            </p>

            {/* CTAs */}
            <div className="mt-9 flex flex-wrap items-center gap-4">
              <button type="button" onClick={() => onStartWorkflow("case")} className="cta-pill">
                <span>Open Clinical Workstation</span>
                <span className="cta-disc" aria-hidden="true">
                  <ArrowUpRight className="h-5 w-5" />
                </span>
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

            {/* Trust chips */}
            <div className="mt-10 grid grid-cols-1 gap-3 sm:grid-cols-3">
              {[
                { icon: ScanLine, label: "2 X-rays → 3D" },
                { icon: PackageCheck, label: "Orthovasive sizes" },
                { icon: ShieldCheck, label: "AI with guardrails" },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.label}
                    className="flex items-center gap-2.5 rounded-xl border border-border-default bg-white px-3.5 py-2.5 text-sm font-medium text-secondary shadow-sm transition-colors hover:border-primary-border hover:bg-primary-soft/50"
                  >
                    <Icon className="h-4 w-4 shrink-0 text-accent" />
                    <span className="truncate">{item.label}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right: 3D implant showcase + floating insight callouts */}
          <div className="animate-slide-up stagger-2 relative" data-reveal="scale">
            <div className="relative overflow-hidden rounded-[26px] border border-white/70 bg-[#0B0F17] shadow-[0_45px_90px_-45px_rgba(20,48,100,0.7)]">
              {/* Viewport header */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-3 text-sm">
                <div className="flex items-center gap-2.5">
                  <span className="relative flex h-2.5 w-2.5">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-75" />
                    <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-accent" />
                  </span>
                  <span className="font-mono font-semibold text-slate-100">
                    {activeMeta ? activeMeta.case_id : "LIVE_FEMUR_3D"}
                  </span>
                  <span className="rounded bg-white/10 px-2 py-1 font-mono text-xs font-medium text-slate-300">
                    Interactive WebGL
                  </span>
                </div>
                <span className="font-mono font-bold text-teal-300">
                  {prediction
                    ? `${prediction.predicted_label} · ${prediction.fit_score_pct.toFixed(0)}% Fit`
                    : "Initializing 3D…"}
                </span>
              </div>

              {/* 3D viewport canvas */}
              <div className="relative h-[400px] w-full bg-[#0B0F17] sm:h-[460px] lg:h-[540px]">
                {mesh && measurements ? (
                  <Suspense
                    fallback={
                      <div className="flex h-full items-center justify-center text-sm text-slate-400">
                        Loading 3D surgical viewport…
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
                  <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
                    <Box className="h-7 w-7 text-slate-500" />
                    <p className="text-sm text-slate-400">
                      Interactive 3D femur &amp; implant preview appears once a case is loaded.
                    </p>
                    <button
                      type="button"
                      onClick={() => onStartWorkflow("case")}
                      className="mt-1 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-200 transition-colors hover:bg-white/10"
                    >
                      Load demo case
                    </button>
                  </div>
                )}

                {/* Floating insight callout — AI prediction */}
                <div className="float-card pointer-events-none absolute left-4 top-5 w-[168px] p-3.5 sm:left-6 sm:top-6">
                  <div className="flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary-soft text-primary">
                      <Layers className="h-3.5 w-3.5" />
                    </span>
                    <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
                      AI Prediction
                    </span>
                  </div>
                  <div className="mt-2.5 font-mono text-2xl font-bold tracking-tight text-ink">
                    {prediction ? prediction.predicted_label : "Size 15"}
                  </div>
                  <div className="text-xs text-secondary">
                    {hasLiveCase ? "From live case mesh" : "Demo placeholder"}
                  </div>
                </div>

                {/* Floating insight callout — safety bracket / clearance */}
                <div className="float-card pointer-events-none absolute bottom-24 right-4 w-[176px] p-3.5 sm:right-6">
                  <div className="flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-accent-soft text-accent">
                      <ShieldCheck className="h-3.5 w-3.5" />
                    </span>
                    <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
                      Safety bracket
                    </span>
                  </div>
                  <div className="mt-2.5 font-mono text-2xl font-bold tracking-tight text-ink">
                    ±1
                  </div>
                  <div className="text-xs text-secondary">
                    {prediction
                      ? prediction.margin_sizes.map((s) => `S${sizeNo(s)}`).join(" · ")
                      : "S14 · S15 · S16"}
                  </div>
                </div>

                {/* Bottom control overlay */}
                <div className="absolute inset-x-3 bottom-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-[#0E1520]/85 px-3 py-2 backdrop-blur-md sm:inset-x-4">
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { id: "translucent", label: "Translucent" },
                        { id: "wireframe", label: "Wireframe" },
                        { id: "solid", label: "Solid" },
                      ] as const
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setHeroBoneMode(mode.id)}
                        className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                          heroBoneMode === mode.id
                            ? "bg-white text-[#0B0F17]"
                            : "text-slate-300 hover:bg-white/10 hover:text-white"
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setHeroExplode((e) => (e > 0 ? 0 : 28))}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                        heroExplode > 0
                          ? "bg-teal-400/20 text-teal-200"
                          : "text-slate-300 hover:bg-white/10 hover:text-white"
                      }`}
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                      <span>{heroExplode > 0 ? "Exploded" : "Seated"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setHeroHeatmap((h) => !h)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                        heroHeatmap
                          ? "bg-amber-400/20 text-amber-200"
                          : "text-slate-300 hover:bg-white/10 hover:text-white"
                      }`}
                    >
                      <Flame className="h-3.5 w-3.5" />
                      <span>Clearance</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ============================================================
          2. CAPABILITY GRID — 4 varied surfaces (dark / ink / soft / light)
          ============================================================ */}
      <section id="workflow" className="px-4 py-16 sm:px-8 sm:py-20 lg:px-14">
        <div className="mx-auto max-w-[1360px]">
          <div className="mb-10 max-w-2xl" data-reveal>
            <span className="eyebrow">End-to-end right-sizing</span>
            <h2 className="mt-3 font-display text-3xl font-semibold leading-[1.08] tracking-[-0.032em] text-ink sm:text-4xl">
              Four connected capabilities,
              <br />
              <span className="font-light text-ink-secondary">one continuous surgical plan.</span>
            </h2>
            <p className="mt-3 text-base leading-relaxed text-ink-secondary">
              From the patient's history to the implant in theatre: one plan for hip and knee, shared by the surgeon,
              the hospital, the distributor and the manufacturer.
            </p>
          </div>

          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {/* Card 1 — deep dark: femur / canal measurement */}
            <button type="button" onClick={() => onStartWorkflow("case")} className="cap-card cap-card-dark group text-left" data-reveal style={{ "--rd": "0ms" } as React.CSSProperties}>
              <div className="flex items-center justify-between">
                <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/10 text-teal-300">
                  <ScanLine className="h-5 w-5" />
                </span>
                <span className="font-mono text-sm font-bold text-[#9db0c9]">01</span>
              </div>
              <h3 className="mt-6 font-display text-xl font-semibold tracking-[-0.02em] text-white">
                Femur, pelvis &amp; knee in 3D
              </h3>
              <p className="cap-muted mt-2.5 text-sm leading-relaxed">
                Deep-learning models rebuild the bone from a front and a side X-ray, then measure head size, canal width
                and knee bone sizes.
              </p>
              <div className="mt-5 inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 font-mono text-sm text-teal-300">
                <span className="tabular-nums">
                  {measurements ? `${measurements.canal_width_mm.toFixed(1)} mm canal` : "— canal"}
                </span>
              </div>
              <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-teal-300">
                Open module
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </span>
            </button>

            {/* Card 2 — rich dark-accent: weighted size prediction + ±1 bracket */}
            <button
              type="button"
              onClick={() => onStartWorkflow("sizing")}
              className="cap-card cap-card-ink group text-left"
              data-reveal
              style={{ "--rd": "90ms" } as React.CSSProperties}
            >
              <div className="flex items-center justify-between">
                <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/10 text-primary-soft">
                  <Layers className="h-5 w-5" />
                </span>
                <span className="font-mono text-sm font-bold text-[#9db0c9]">02</span>
              </div>
              <h3 className="mt-6 font-display text-xl font-semibold tracking-[-0.02em] text-white">
                Real implant sizes
              </h3>
              <p className="cap-muted mt-2.5 text-sm leading-relaxed">
                Matched to Orthovasive's own ranges: SIGNATURE stems 0–8, acetabular cups, and OURO knee femurs A–H with
                tibial trays 1–7, each with a ±1 bracket.
              </p>
              <div className="mt-5 inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 font-mono text-sm text-primary-soft">
                <span className="tabular-nums">
                  {prediction ? `${prediction.predicted_label} · ±1` : "— · ±1"}
                </span>
              </div>
              <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-primary-soft">
                Open module
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </span>
            </button>

            {/* Card 3 — soft sky/cyan gradient: 3D press-fit / clearance simulation */}
            <button
              type="button"
              onClick={() => onStartWorkflow("simulator")}
              className="cap-card cap-card-soft group text-left"
              data-reveal
              style={{ "--rd": "180ms" } as React.CSSProperties}
            >
              <div className="flex items-center justify-between">
                <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-white text-primary shadow-sm">
                  <Box className="h-5 w-5" />
                </span>
                <span className="font-mono text-sm font-bold text-[#4a6b8a]">03</span>
              </div>
              <h3 className="mt-6 font-display text-xl font-semibold tracking-[-0.02em] text-ink">
                3D templating &amp; auto-align
              </h3>
              <p className="cap-muted mt-2.5 text-sm leading-relaxed">
                Place stem, cup or knee parts in 3D, choose type and material, and let one click align them by standard
                surgical rules.
              </p>
              <div className="mt-5 inline-flex items-center gap-2 rounded-lg border border-[#cfe6f3] bg-white/70 px-2.5 py-1.5 font-mono text-sm text-primary">
                <span className="tabular-nums">
                  {simulation ? `${simulation.canal_fill_pct.toFixed(0)}% fill` : "— fill"}
                </span>
              </div>
              <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
                Open module
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </span>
            </button>

            {/* Card 4 — clean light: hospital kit optimization */}
            <button type="button" onClick={() => onStartWorkflow("kits")} className="cap-card group text-left" data-reveal style={{ "--rd": "270ms" } as React.CSSProperties}>
              <div className="flex items-center justify-between">
                <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-accent-soft text-accent">
                  <PackageCheck className="h-5 w-5" />
                </span>
                <span className="font-mono text-sm font-bold text-ink-muted">04</span>
              </div>
              <h3 className="mt-6 font-display text-xl font-semibold tracking-[-0.02em] text-ink">
                Right-size kits &amp; tracking
              </h3>
              <p className="cap-muted mt-2.5 text-sm leading-relaxed">
                The surgeon requests a small kit; the distributor packs it; every unit is scanned in, used or returned, and
                billed only if implanted.
              </p>
              <div className="mt-5 inline-flex items-center gap-2 rounded-lg border border-accent-border bg-accent-soft px-2.5 py-1.5 font-mono text-sm text-accent">
                <span className="tabular-nums">
                  {kitRec ? `${kitRec.sizes_shipped_before} → ${kitRec.sizes_shipped_after} sizes` : "9-size tray"}
                </span>
              </div>
              <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
                Open module
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* ============================================================
          3. FRAMED TABLET — interactive sizing & simulation workspace
          ============================================================ */}
      <section className="px-4 pb-4 sm:px-8 lg:px-14">
        <div className="mx-auto max-w-[1360px]">
          <div className="mb-10 max-w-2xl" data-reveal>
            <span className="eyebrow">Clinical workstation</span>
            <h2 className="mt-3 font-display text-3xl font-semibold leading-[1.08] tracking-[-0.032em] text-ink sm:text-4xl">
              A planning console,
              <br />
              <span className="font-light text-ink-secondary">built around the patient's bone.</span>
            </h2>
            <p className="mt-3 text-base leading-relaxed text-ink-secondary">
              The femoral stem fit study below runs live on the demo case: canal fill, clearance and the size match on
              one screen. Every figure is computed from the loaded case, never typed in.
            </p>
          </div>

          <div data-reveal="scale" className="mx-auto max-w-[1180px] rounded-[34px] border border-[#141c2c] bg-[#0a0d14] p-2.5 shadow-[0_60px_120px_-50px_rgba(10,13,20,0.75)] sm:p-3">
            <div className="overflow-hidden rounded-[26px] bg-[#f4f6f9]">
              {/* Screen top bar */}
              <div className="flex flex-wrap items-center gap-3 border-b border-line bg-white/85 px-4 py-3">
                <div className="hidden items-center gap-1.5 sm:flex">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#ff5f57]" />
                  <span className="h-2.5 w-2.5 rounded-full bg-[#febc2e]" />
                  <span className="h-2.5 w-2.5 rounded-full bg-[#28c840]" />
                </div>
                <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-line bg-subtle px-3 py-1.5 text-sm text-ink-muted">
                  <Search className="h-4 w-4 shrink-0" />
                  <span className="truncate">Search cases, catalog sizes, kit manifests…</span>
                </div>
                <span className="hidden rounded-full border border-line bg-white px-3 py-1 font-mono text-xs font-semibold text-primary md:inline-flex">
                  {activeMeta ? activeMeta.case_id : "DEMO-CASE"}
                </span>
                <span
                  className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                    simulation
                      ? FIT_STATUS_META[simulation.status].className
                      : "border-line bg-subtle text-ink-secondary"
                  }`}
                >
                  {simulation ? FIT_STATUS_META[simulation.status].label : "Awaiting case"}
                </span>
              </div>

              <div className="flex">
                {/* Left tool rail */}
                <aside className="hidden w-[74px] shrink-0 flex-col items-center gap-1.5 border-r border-line bg-white/70 py-4 sm:flex">
                  {(
                    [
                      { icon: FileImage, label: "Imaging", tab: "case" },
                      { icon: Box, label: "Simulate", tab: "simulator" },
                      { icon: Layers, label: "Size", tab: "sizing" },
                      { icon: PackageCheck, label: "Kits", tab: "kits" },
                    ] as const
                  ).map((tool) => {
                    const Icon = tool.icon;
                    const isActive = tool.tab === "sizing";
                    return (
                      <button
                        key={tool.label}
                        type="button"
                        onClick={() => onStartWorkflow(tool.tab)}
                        className={`flex w-[58px] flex-col items-center gap-1 rounded-xl px-1 py-2 text-[10px] font-semibold uppercase tracking-wide transition-colors ${
                          isActive ? "bg-primary text-white" : "text-ink-muted hover:bg-subtle hover:text-ink"
                        }`}
                      >
                        <Icon className="h-[18px] w-[18px]" />
                        {tool.label}
                      </button>
                    );
                  })}
                </aside>

                {/* Screen content */}
                <div className="min-w-0 flex-1 space-y-3.5 p-3.5 sm:p-5">
                  {/* Fit gauges */}
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="card p-4">
                      <div className="flex items-center justify-between">
                        <span className="medical-label">Predicted size</span>
                        <Layers className="h-4 w-4 text-primary" />
                      </div>
                      <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-ink">
                        {prediction ? prediction.predicted_label : "—"}
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-subtle">
                        <div
                          className="h-full rounded-full bg-primary"
                          style={{ width: `${prediction ? Math.min(100, prediction.fit_score_pct) : 0}%` }}
                        />
                      </div>
                      <div className="mt-1.5 text-xs text-ink-secondary">
                        {prediction
                          ? `${prediction.fit_score_pct.toFixed(0)}% fit score · ${prediction.confidence_band.toLowerCase()}`
                          : "load a case"}
                      </div>
                    </div>

                    <div className="card p-4">
                      <div className="flex items-center justify-between">
                        <span className="medical-label">Canal fill</span>
                        <Gauge className="h-4 w-4 text-accent" />
                      </div>
                      <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-ink">
                        {simulation ? `${simulation.canal_fill_pct.toFixed(0)}%` : "—"}
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-subtle">
                        <div
                          className="h-full rounded-full bg-accent"
                          style={{ width: `${simulation ? Math.min(100, simulation.canal_fill_pct) : 0}%` }}
                        />
                      </div>
                      <div className="mt-1.5 text-xs text-ink-secondary">
                        {simulation ? `size ${sizeNo(simulation.size_id)} seated` : "run simulation"}
                      </div>
                    </div>

                    <div className="card p-4">
                      <div className="flex items-center justify-between">
                        <span className="medical-label">Endosteal clearance</span>
                        <ShieldCheck className="h-4 w-4 text-success" />
                      </div>
                      <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-ink">
                        {simulation ? simulation.min_endosteal_clearance_mm.toFixed(2) : "—"}
                        <span className="ml-1 text-sm font-medium text-ink-muted">mm</span>
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-subtle">
                        <div
                          className={`h-full rounded-full ${
                            simulation && simulation.min_endosteal_clearance_mm < 0.8 ? "bg-danger" : "bg-success"
                          }`}
                          style={{
                            width: `${simulation ? Math.min(100, simulation.min_endosteal_clearance_mm * 100) : 0}%`,
                          }}
                        />
                      </div>
                      <div className="mt-1.5 text-xs text-ink-secondary">≥ 0.80 mm target wall</div>
                    </div>
                  </div>

                  {/* Curve + bracket */}
                  <div className="grid gap-3 lg:grid-cols-5">
                    <div className="card p-4 lg:col-span-3">
                      <div className="mb-2 flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-ink">Canal width across the stem catalog</h3>
                        {prediction && (
                          <span className="font-mono text-xs font-semibold text-accent">
                            ★ {prediction.predicted_label}
                          </span>
                        )}
                      </div>
                      <div className="rounded-lg border border-line bg-white">
                        {showCurve ? (
                          <svg viewBox={`0 0 ${curveSvgW} ${curveSvgH}`} className="h-auto w-full overflow-visible">
                            <line
                              x1={curvePadX}
                              x2={curveSvgW - curvePadX}
                              y1={patientY}
                              y2={patientY}
                              stroke="var(--color-primary)"
                              strokeDasharray="4 4"
                              strokeWidth="1.5"
                            />
                            <polyline fill="none" stroke="var(--color-accent)" strokeWidth="2.5" points={curvePoints} />
                            {pickIdx >= 0 && (
                              <circle
                                cx={toX(pickIdx)}
                                cy={toY(catalog[pickIdx].canal_width_mm)}
                                r="6"
                                fill="var(--color-accent)"
                                stroke="#ffffff"
                                strokeWidth="2"
                              />
                            )}
                            <text x={curvePadX + 4} y={patientY - 5} className="fill-primary text-[10px] font-medium">
                              Patient canal width
                            </text>
                          </svg>
                        ) : (
                          <div className="flex h-[132px] items-center justify-center text-sm text-ink-muted">
                            Sizing curve appears once a case and catalog are loaded.
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="card p-4 lg:col-span-2">
                      <h3 className="text-sm font-semibold text-ink">±1 safety bracket</h3>
                      <p className="mt-1 text-xs text-ink-secondary">
                        Recommended sterile kit for {activeMeta ? activeMeta.case_id : "the loaded case"}.
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {bracketSizes.length > 0 ? (
                          bracketSizes.map((sid) => (
                            <span
                              key={sid}
                              className={`rounded-lg border px-3 py-1.5 font-mono text-sm font-semibold tabular-nums ${
                                prediction && sid === prediction.predicted_size_id
                                  ? "border-primary bg-primary text-white"
                                  : "border-line bg-subtle text-ink-secondary"
                              }`}
                            >
                              Size {sizeNo(sid)}
                            </span>
                          ))
                        ) : (
                          <span className="text-sm text-ink-muted">—</span>
                        )}
                      </div>
                      <div className="mt-4 space-y-2 border-t border-line pt-3 text-xs text-ink-secondary">
                        <div className="flex items-center justify-between">
                          <span>Residual distance</span>
                          <span className="font-mono tabular-nums text-ink">
                            {prediction ? prediction.residual_distance.toFixed(3) : "—"}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span>Fit status</span>
                          <span className="font-mono">
                            {simulation
                              ? FIT_STATUS_META[simulation.status].label
                              : prediction
                                ? prediction.confidence_band
                                : "—"}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Sizing table */}
                  <div className="overflow-hidden rounded-xl border border-line bg-white">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-line bg-subtle text-xs font-semibold uppercase tracking-wide text-ink-secondary">
                        <tr>
                          <th className="px-4 py-2.5">Size</th>
                          <th className="px-3 py-2.5">Head Ø</th>
                          <th className="px-3 py-2.5">NSA</th>
                          <th className="px-3 py-2.5">Canal</th>
                          <th className="hidden px-3 py-2.5 sm:table-cell">Δ canal</th>
                          <th className="px-4 py-2.5 text-right">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line font-mono tabular-nums">
                        {windowRows.length > 0 ? (
                          windowRows.map((row) => {
                            const isPick = prediction ? row.size_id === prediction.predicted_size_id : false;
                            const inBracket = bracketSizes.includes(row.size_id);
                            const delta = measurements ? row.canal_width_mm - measurements.canal_width_mm : null;
                            return (
                              <tr
                                key={row.size_id}
                                className={
                                  isPick ? "bg-primary-soft font-semibold" : inBracket ? "bg-accent-soft/50" : ""
                                }
                              >
                                <td className="px-4 py-2.5 font-semibold text-ink">
                                  {row.size_label}
                                  {isPick && <span className="ml-1.5 text-primary">★</span>}
                                </td>
                                <td className="px-3 py-2.5 text-ink-secondary">{row.head_diameter_mm} mm</td>
                                <td className="px-3 py-2.5 text-ink-secondary">{row.neck_shaft_angle_deg}°</td>
                                <td className="px-3 py-2.5 text-ink-secondary">{row.canal_width_mm} mm</td>
                                <td className="hidden px-3 py-2.5 text-ink-secondary sm:table-cell">
                                  {delta === null ? "—" : `${delta >= 0 ? "+" : ""}${delta.toFixed(1)}`}
                                </td>
                                <td className="px-4 py-2.5 text-right">
                                  {isPick ? (
                                    <span
                                      className={`inline-flex rounded-md border px-2 py-0.5 font-sans text-[11px] font-semibold ${
                                        simulation
                                          ? FIT_STATUS_META[simulation.status].className
                                          : "border-primary bg-primary-soft text-primary"
                                      }`}
                                    >
                                      {simulation ? FIT_STATUS_META[simulation.status].label : "AI pick"}
                                    </span>
                                  ) : inBracket ? (
                                    <span className="inline-flex rounded-md border border-accent bg-accent-soft px-2 py-0.5 font-sans text-[11px] font-semibold text-accent">
                                      ±1 bracket
                                    </span>
                                  ) : (
                                    <span className="font-sans text-[11px] text-ink-muted">catalog</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })
                        ) : (
                          <tr>
                            <td colSpan={6} className="px-4 py-6 text-center font-sans text-sm text-ink-muted">
                              Load a case to view the sizing matrix.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <p className="mt-4 text-center text-xs text-ink-muted">
            Live preview of the right-sizing workstation · synthetic catalog and sample cases are clearly labeled.
          </p>
        </div>
      </section>

      {/* ============================================================
          4. IMPACT METRICS STRIP
          ============================================================ */}
      <section id="impact" className="px-4 pb-4 sm:px-8 lg:px-14">
        <div className="mx-auto max-w-[1360px]">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                icon: PackageCheck,
                value: kitRec ? `${kitRec.sizes_shipped_before} → ${kitRec.sizes_shipped_after}` : "—",
                live: Boolean(kitRec),
                label: "Sizes shipped per case",
                sub: "Covers ≥95% demand + ±1 safety margin",
                badgeBg: "bg-primary-soft text-primary border-primary-border",
              },
              {
                icon: TrendingDown,
                value: kitRec ? `-${kitRec.size_reduction_pct}%` : "—",
                live: Boolean(kitRec),
                label: "Sterile tray footprint",
                sub: "Fewer unused implants re-sterilised",
                badgeBg: "bg-accent-soft text-accent border-accent-border",
              },
              {
                icon: ShieldCheck,
                value: "3",
                live: true,
                label: "Areas rebuilt in 3D",
                sub: "Femur, pelvis and knee, from two X-rays",
                badgeBg: "bg-success-soft text-success border-success-border",
              },
              {
                icon: Activity,
                value: "5 steps",
                live: true,
                label: "History to theatre",
                sub: "History · AI review · X-rays · 3D plan · surgery plan & kit",
                badgeBg: "bg-subtle text-secondary border-border-default",
              },
            ].map((stat, i) => {
              const Icon = stat.icon;
              return (
                <div key={stat.label} className="card p-6 transition-shadow hover:shadow-[0_18px_40px_-24px_rgba(30,64,175,0.45)]" data-reveal style={{ "--rd": `${i * 80}ms` } as React.CSSProperties}>
                  <div className="flex items-center justify-between">
                    <div className={`flex h-11 w-11 items-center justify-center rounded-xl border ${stat.badgeBg}`}>
                      <Icon className="h-5 w-5" />
                    </div>
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wide ${
                        stat.live ? "bg-accent-soft text-accent" : "bg-subtle text-ink-muted"
                      }`}
                    >
                      {stat.live ? "Verified" : "Demo"}
                    </span>
                  </div>
                  <div className="mt-5 font-mono text-4xl font-bold tracking-tight text-ink">{stat.value}</div>
                  <div className="mt-1.5 text-base font-semibold text-ink">{stat.label}</div>
                  <div className="mt-1 text-sm leading-relaxed text-secondary">{stat.sub}</div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ============================================================
          4. PROBLEM VS SOLUTION
          ============================================================ */}
      <section id="problem" className="section mx-auto max-w-[1360px] px-4 sm:px-8 lg:px-14">
        <div className="mx-auto mb-12 max-w-3xl text-center" data-reveal>
          <span className="eyebrow-accent eyebrow">Clinical Challenge &amp; Solution</span>
          <h2 className="mt-4 font-display text-3xl font-semibold tracking-[-0.02em] text-ink sm:text-4xl">
            Why full trays waste money — and how OrthoPlan fixes it
          </h2>
          <p className="mt-3 text-base leading-relaxed text-ink-secondary sm:text-lg">
            Hip and knee implants reach the hospital in sets of 15–30 sizes, yet one surgery uses 2 or 3. The rest travel
            back unused, tie up stock and go through re-sterilisation.
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          {/* Traditional */}
          <div className="card border border-danger-border bg-danger-soft/30 p-7 sm:p-8" data-reveal="left">
            <div className="flex items-center justify-between gap-3">
              <span className="rounded-full border border-danger-border bg-danger-soft px-3 py-1 text-sm font-semibold text-danger">
                Legacy Workflow
              </span>
              <span className="font-mono text-sm text-secondary">2D Acetate / Guesswork</span>
            </div>
            <h3 className="mt-5 font-display text-2xl font-bold text-ink">Traditional Pre-Op Templating</h3>
            <ul className="mt-6 space-y-4 text-base leading-relaxed text-secondary">
              {[
                "Full trays of 15–30 sizes are shipped for every case; most units come back unused.",
                "Each round trip means transport, re-sterilisation and stock locked up in the field.",
                "Sizing from flat 2D templates gives surprises in theatre.",
                "Little feedback on which sizes each hospital and region really uses.",
              ].map((point) => (
                <li key={point} className="flex items-start gap-3">
                  <XCircle className="mt-1 h-5 w-5 shrink-0 text-danger" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* OrthoPlan */}
          <div className="card card-elevated border border-primary-border p-7 sm:p-8" data-reveal="right">
            <div className="flex items-center justify-between gap-3">
              <span className="rounded-full bg-primary px-3 py-1 text-sm font-semibold text-white">
                OrthoPlan 3D
              </span>
              <span className="font-mono text-sm font-semibold text-primary">±1 Size Precision</span>
            </div>
            <h3 className="mt-5 font-display text-2xl font-bold text-ink">Right-Sized 3D Surgical Planning</h3>
            <ul className="mt-6 space-y-4 text-base leading-relaxed text-ink">
              {[
                "Builds the femur, pelvis or knee in 3D from a front and a side X-ray.",
                "Picks the Orthovasive size with a ±1 bracket and ships only that small kit.",
                "Auto-aligns implants in 3D and writes the surgery plan with this patient's numbers.",
                "Tracks every unit by QR and feeds use back into a demand map and forecast.",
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

      {/* ============================================================
          4b. FOUR PORTALS
          ============================================================ */}
      <section id="portals" className="px-4 pb-16 sm:px-8 sm:pb-20 lg:px-14">
        <div className="mx-auto max-w-[1360px]">
          <div className="mb-10 max-w-2xl" data-reveal>
            <span className="eyebrow">One platform, four portals</span>
            <h2 className="mt-3 font-display text-3xl font-semibold leading-[1.08] tracking-[-0.032em] text-ink sm:text-4xl">
              Everyone in the implant chain,
              <br />
              <span className="font-light text-ink-secondary">working from the same plan.</span>
            </h2>
          </div>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { icon: Stethoscope, who: "Surgeon", points: ["Patient history with AI review", "3D plan for hip or knee", "Surgery plan and kit request"] },
              { icon: Building2, who: "Hospital OT", points: ["Kit check-in 48 h before surgery", "Record used and returned units", "Approve or dispute invoices"] },
              { icon: Truck, who: "Distributor", points: ["Accept, pack and dispatch kits", "Stock, expiry and reprocess limits", "Demand map and reorder plan"] },
              { icon: Factory, who: "Manufacturer", points: ["Use by size, hospital and region", "3-month forecast and build plan", "Lot trace and recall"] },
            ].map(({ icon: Icon, who, points }, i) => (
              <div key={who} className="card group p-6 transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_22px_44px_-26px_rgba(30,64,175,0.5)]" data-reveal style={{ "--rd": `${i * 90}ms` } as React.CSSProperties}>
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#EEF3FC] text-[#1E40AF] transition-colors group-hover:bg-[#1E40AF] group-hover:text-white">
                  <Icon className="h-5 w-5" />
                </span>
                <h3 className="mt-5 font-display text-lg font-semibold tracking-[-0.02em] text-ink">{who}</h3>
                <ul className="mt-3 space-y-2 text-sm text-secondary">
                  {points.map((pt) => (
                    <li key={pt} className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                      <span>{pt}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ============================================================
          5. TECHNOLOGY BENTO
          ============================================================ */}
      <section id="technology" className="band">
        <div className="mx-auto max-w-[1360px] px-4 py-16 sm:px-8 sm:py-20 lg:px-14">
          <div className="mb-12 max-w-3xl" data-reveal>
            <span className="eyebrow">System Architecture</span>
            <h2 className="mt-3 font-display text-3xl font-semibold tracking-[-0.02em] text-ink sm:text-4xl">
              Built for accuracy, safety, and hospital scale
            </h2>
            <p className="mt-3 text-base leading-relaxed text-ink-secondary sm:text-lg">
              From the 3D models to the stock forecast, every number is labelled with where it came from, and estimates
              are marked as estimates.
            </p>
          </div>

          <div className="grid gap-5 md:grid-cols-12">
            <div className="card p-7 md:col-span-7" data-reveal>
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary-soft text-primary">
                <ScanLine className="h-5 w-5" />
              </div>
              <h3 className="mt-5 font-display text-xl font-bold text-ink">
                Two X-rays in, 3D bone out
              </h3>
              <p className="mt-3 text-base leading-relaxed text-secondary">
                Encoder-decoder networks (built on the open NAAMII xrayto3D benchmark) rebuild the femur, the pelvis and the
                knee (femur, tibia, kneecap) from one front and one side X-ray. A single X-ray is never enough, so both are
                required. Accuracy is reported on held-out test scans.
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                {["Femur", "Pelvis", "Knee", "Watertight STL", "Head & canal measures"].map((tag) => (
                  <span
                    key={tag}
                    className="rounded-lg border border-border-default bg-white px-3 py-1.5 text-sm font-medium text-secondary"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>

            <div className="card p-7 md:col-span-5" data-reveal style={{ "--rd": "90ms" } as React.CSSProperties}>
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent-soft text-accent">
                <Wand2 className="h-5 w-5" />
              </div>
              <h3 className="mt-5 font-display text-xl font-bold text-ink">Auto-align by surgical rules</h3>
              <p className="mt-3 text-base leading-relaxed text-secondary">
                Cup angle and version, stem seating, knee cuts, rotation and slope are set from standard targets in one
                click. Every value stays editable, and live checks warn about notching, poor canal fill or thin bone.
              </p>
            </div>

            <div className="card p-7 md:col-span-5" data-reveal>
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary-soft text-primary">
                <MapPinned className="h-5 w-5" />
              </div>
              <h3 className="mt-5 font-display text-xl font-bold text-ink">QR tracking, demand map &amp; forecast</h3>
              <p className="mt-3 text-base leading-relaxed text-secondary">
                Every unit is scanned when packed, used and returned. That use builds a map of which sizes each region and
                hospital needs, and a 3-month forecast of what to make or reorder.
              </p>
            </div>

            <div className="card p-7 md:col-span-7" data-reveal style={{ "--rd": "90ms" } as React.CSSProperties}>
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-success-soft text-success">
                <Bot className="h-5 w-5" />
              </div>
              <h3 className="mt-5 font-display text-xl font-bold text-ink">AI assistant surgeon, with guardrails</h3>
              <p className="mt-3 text-base leading-relaxed text-secondary">
                Reads the patient history, flags risks, and writes a pre-op briefing from the saved plan only. Names are
                removed before anything is sent, and any number that is not in the plan is taken out automatically. The
                surgeon always decides.
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                {["History review", "Surgery plan steps", "Pre-op briefing", "Number check"].map((tag) => (
                  <span
                    key={tag}
                    className="rounded-lg border border-border-default bg-white px-3 py-1.5 text-sm font-medium text-secondary"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ============================================================
          6. CLOSING CTA — centered two-weight banner
          ============================================================ */}
      <section className="px-4 py-16 sm:px-8 sm:py-20 lg:px-14">
        <div className="mx-auto max-w-[1180px]">
          <div data-reveal="scale" className="relative overflow-hidden rounded-[30px] bg-primary px-6 py-14 text-center text-white shadow-[0_45px_90px_-45px_rgba(20,48,100,0.7)] sm:px-12">
            <div className="relative z-10 mx-auto flex max-w-3xl flex-col items-center">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-sm font-semibold text-white">
                <Sparkles className="h-4 w-4" />
                <span>Interactive live demo ready</span>
              </div>
              <h2 className="mt-5 font-display text-3xl font-semibold leading-[1.05] tracking-[-0.035em] sm:text-5xl">
                Right-size the next hip or knee
                <br />
                <span className="font-light text-white/70">before it reaches the OR.</span>
              </h2>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-white/80">
                Open the workstation with demo hip and knee cases already built from X-rays, or start a new patient case
                from the history.
              </p>
              <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
                <button type="button" onClick={() => onStartWorkflow("simulator")} className="cta-pill">
                  <span>Launch 3D Simulator</span>
                  <span className="cta-disc" aria-hidden="true">
                    <ArrowUpRight className="h-5 w-5" />
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onStartWorkflow("kits")}
                  className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-transparent px-6 py-3.5 text-base font-semibold text-white transition-colors hover:bg-white/10"
                >
                  <PackageCheck className="h-4 w-4" />
                  <span>View Kit Savings</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ============================================================
          7. STRUCTURED FOOTER
          ============================================================ */}
      <footer className="border-t border-border-default bg-white/60 backdrop-blur">
        <div className="mx-auto max-w-[1360px] px-4 py-12 sm:px-8 lg:px-14">
          <div className="grid gap-10 md:grid-cols-12">
            <div className="md:col-span-5">
              <div className="flex items-center gap-3">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-white">
                  <svg viewBox="0 0 32 32" className="h-[18px] w-[18px]" fill="none" aria-hidden="true">
                    <path d="M11.2 5.6a11 11 0 0 0 0 20.8" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
                    <circle cx="20.6" cy="16" r="5.2" stroke="currentColor" strokeWidth="2.6" />
                  </svg>
                </div>
                <span className="font-display text-lg font-semibold tracking-[-0.02em] text-ink">OrthoPlan</span>
              </div>
              <p className="mt-4 max-w-sm text-sm leading-relaxed text-secondary">
                Pre-operative decision-support prototype for right-size hip and knee implant planning. Implant sizes come
                from Orthovasive's published catalogues; hospitals, usage history and prices in the demo are synthetic and
                labelled so.
              </p>
            </div>

            {[
              { title: "Planning", links: ["Patient history", "Femur & pelvis (hip)", "Knee", "Surgery plan"] },
              { title: "Portals", links: ["Surgeon", "Hospital OT", "Distributor", "Manufacturer"] },
              { title: "Resources", links: ["Documentation", "Validation Notes", "Contact", "GitHub"] },
            ].map((col) => (
              <div key={col.title} className="md:col-span-2">
                <h4 className="text-xs font-bold uppercase tracking-[0.1em] text-ink-muted">{col.title}</h4>
                <ul className="mt-4 space-y-2.5 text-sm">
                  {col.links.map((link) => (
                    <li key={link}>
                      <span className="cursor-default text-secondary transition-colors hover:text-ink">{link}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>

          <div className="mt-10 flex flex-col gap-3 border-t border-border-default pt-6 text-sm text-ink-muted sm:flex-row sm:items-center sm:justify-between">
            <span>© {new Date().getFullYear()} OrthoPlan Research Team · Not for clinical use.</span>
            <span>Decision-support prototype · Synthetic &amp; demo data only.</span>
          </div>
        </div>
      </footer>
    </div>
  );
};
