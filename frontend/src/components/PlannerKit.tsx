/**
 * Shared pieces of the 3D planners (hip and knee), so both have the same tools in the same places:
 * view buttons, bone display, cut-away, exploded view, layers, camera reset, PNG, hide panel, fullscreen,
 * live fit numbers along the bottom, click-a-part explanations with a guided tour, and the fit-map colours.
 */
import React, { useEffect, useState } from "react";
import * as THREE from "three";
import { Html, Line } from "@react-three/drei";
import { Camera, ChevronLeft, ChevronRight, Eye, EyeOff, Maximize2, Minimize2, PanelRightClose, PanelRightOpen, Pause, Play, RotateCcw, Scissors, SlidersHorizontal, X } from "lucide-react";
import { loadGeom, type BoneDisplay, type Section, type ViewPreset } from "./AnatomyViewer3D";
import { cx } from "../portal/ui";

export type Tone = "good" | "warn" | "bad";

/* ------------------------------------------------------------------ fit map colours */
const C = (hex: string) => new THREE.Color(hex);
export const FIT = {
  removed: C("#A78BFA"), // bone the saw / reamer takes off
  bad: C("#EF4444"),
  warn: C("#F59E0B"),
  good: C("#22C55E"),
  bone: C("#E9DFC9"),
};
/** Thin bone → red, medium → amber, thick → green (mm of bone left between implant and outer surface). */
export function gapColor(mm: number, thin = 2, ok = 4): THREE.Color {
  if (mm < thin) return FIT.bad;
  if (mm < ok) return FIT.warn;
  return FIT.good;
}
export function FitLegend({ thin = 2, ok = 4, removedLabel = "Removed by the cut", removedOnly = false }: { thin?: number; ok?: number; removedLabel?: string; removedOnly?: boolean }) {
  const item = (c: THREE.Color, t: string) => (
    <span className="flex items-center gap-1">
      <span className="h-2.5 w-2.5 rounded-sm" style={{ background: `#${c.getHexString()}` }} /> {t}
    </span>
  );
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-white bg-white/90 px-2 py-1 text-[10.5px] text-ink-secondary shadow-sm">
      <span className="font-semibold text-ink">Fit map</span>
      {item(FIT.removed, removedLabel)}
      {!removedOnly && item(FIT.bad, `< ${thin} mm bone`)}
      {!removedOnly && item(FIT.warn, `${thin}–${ok} mm`)}
      {!removedOnly && item(FIT.good, `≥ ${ok} mm`)}
    </div>
  );
}

/** Vertex positions of a bone mesh (same order as the viewer's copy), for fit maps and fit numbers. */
export function useBonePositions(url: string | undefined) {
  const [pos, setPos] = useState<ArrayLike<number> | null>(null);
  useEffect(() => {
    if (!url) return;
    let live = true;
    loadGeom(url)
      .then((g) => live && setPos(g.getAttribute("position").array as ArrayLike<number>))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [url]);
  return pos;
}

/* ------------------------------------------------------------------ toolbar (top-left) */
export interface Layer {
  key: string;
  label: string;
  on: boolean;
  toggle: () => void;
}
export function ViewerToolbar({
  preset,
  setPreset,
  display,
  setDisplay,
  section,
  setSection,
  explode,
  setExplode,
  layers,
}: {
  preset: ViewPreset;
  setPreset: (p: ViewPreset) => void;
  display: BoneDisplay;
  setDisplay: (d: BoneDisplay) => void;
  section: Section;
  setSection: (s: Section) => void;
  explode: number;
  setExplode: (n: number) => void;
  layers: Layer[];
}) {
  const [open, setOpen] = useState(false);
  const btn = (on: boolean) => cx("rounded-md px-2 py-1 text-[11.5px] font-medium transition", on ? "bg-[#1E40AF] text-white shadow-sm" : "text-ink-secondary hover:bg-[#F1F5FF]");
  return (
    <div className="absolute left-3 top-3 z-10 flex max-w-[calc(50%-112px)] flex-col items-start gap-1.5">
      <div className="flex flex-wrap items-center gap-1 rounded-lg border border-white bg-white/90 p-1 shadow-sm">
        {(["iso", "ap", "lat", "axial"] as ViewPreset[]).map((x) => (
          <button key={x} onClick={() => setPreset(x)} className={btn(preset === x)}>
            {x === "iso" ? "3/4" : x === "ap" ? "Front" : x === "lat" ? "Side" : "Top"}
          </button>
        ))}
        <span className="mx-0.5 h-4 w-px bg-line" />
        {(["see", "solid", "wire"] as BoneDisplay[]).map((x) => (
          <button key={x} onClick={() => setDisplay(x)} className={btn(display === x)} title="How the bone is drawn">
            {x === "see" ? "See-through" : x === "solid" ? "Solid" : "Wire"}
          </button>
        ))}
        <span className="mx-0.5 h-4 w-px bg-line" />
        <button onClick={() => setOpen((o) => !o)} className={cx(btn(open || section.pct > 0 || explode > 0), "flex items-center gap-1")} title="Cut-away, exploded view and layers">
          <SlidersHorizontal className="h-3.5 w-3.5" /> Tools
        </button>
      </div>
      {open && (
        <div className="w-[270px] space-y-2.5 rounded-lg border border-white bg-white/95 p-2.5 text-[11.5px] shadow-md">
          <div>
            <div className="mb-1 flex items-center justify-between font-semibold text-ink-secondary">
              <span className="flex items-center gap-1">
                <Scissors className="h-3.5 w-3.5" /> Cut-away bone
              </span>
              <span className="font-mono text-ink">{section.pct}%</span>
            </div>
            <div className="mb-1 grid grid-cols-2 gap-1 rounded-md bg-[#F1F5FF] p-0.5">
              {(["coronal", "axial"] as const).map((a) => (
                <button key={a} onClick={() => setSection({ ...section, axis: a })} className={cx("rounded py-0.5 text-[11px] font-medium", section.axis === a ? "bg-white text-[#1E40AF] shadow-sm" : "text-ink-secondary")}>
                  {a === "coronal" ? "Front → back" : "Top → down"}
                </button>
              ))}
            </div>
            <input type="range" min={0} max={90} step={1} value={section.pct} onChange={(e) => setSection({ ...section, pct: Number(e.target.value) })} className="w-full accent-[#1E40AF]" />
            <div className="text-[10.5px] text-ink-muted">Cuts the bone only, so you can see the implant inside it.</div>
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between font-semibold text-ink-secondary">
              Exploded view <span className="font-mono text-ink">{explode}%</span>
            </div>
            <input type="range" min={0} max={100} step={1} value={explode} onChange={(e) => setExplode(Number(e.target.value))} className="w-full accent-[#1E40AF]" />
          </div>
          <div>
            <div className="mb-1 font-semibold text-ink-secondary">Layers</div>
            <div className="flex flex-wrap gap-1">
              {layers.map((l) => (
                <button key={l.key} onClick={l.toggle} className={cx("flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px]", l.on ? "border-[#BFD0F5] bg-[#F1F5FF] text-[#1E40AF]" : "border-line text-ink-muted")}>
                  {l.on ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />} {l.label}
                </button>
              ))}
            </div>
          </div>
          {(section.pct > 0 || explode > 0) && (
            <button className="flex items-center gap-1 text-[11px] font-medium text-[#1E40AF] hover:underline" onClick={() => (setSection({ ...section, pct: 0 }), setExplode(0))}>
              <RotateCcw className="h-3 w-3" /> Clear cut-away and exploded view
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ corner buttons (top-right) */
export function ViewerCorner({ onReset, onPng, panelHidden, togglePanel, full, toggleFull }: { onReset: () => void; onPng: () => void; panelHidden: boolean; togglePanel: () => void; full: boolean; toggleFull: () => void }) {
  const b = "flex h-7 items-center gap-1 rounded-md border border-white bg-white/90 px-2 text-[11.5px] font-medium text-ink-secondary shadow-sm hover:bg-white";
  return (
    <div className="absolute right-3 top-3 z-10 flex gap-1.5">
      <button className={b} onClick={onReset} title="Put the camera back">
        <RotateCcw className="h-3.5 w-3.5" />
      </button>
      <button className={b} onClick={onPng} title="Save the 3D view as a picture">
        <Camera className="h-3.5 w-3.5" /> PNG
      </button>
      <button className={b} onClick={togglePanel} title={panelHidden ? "Show the control panel" : "Hide the control panel"}>
        {panelHidden ? <PanelRightOpen className="h-3.5 w-3.5" /> : <PanelRightClose className="h-3.5 w-3.5" />} {panelHidden ? "Panel" : "Hide panel"}
      </button>
      <button onClick={toggleFull} className="flex h-7 items-center gap-1 rounded-md bg-[#1E40AF] px-2 text-[11.5px] font-medium text-white shadow-sm" title="Fullscreen (F) · Esc to leave">
        {full ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />} {full ? "Exit" : "Fullscreen"}
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ live numbers (bottom) */
export interface Metric {
  label: string;
  value: string;
  tone: Tone;
  hint: string;
}
const dot = (t: Tone) => (t === "good" ? "bg-[#22C55E]" : t === "warn" ? "bg-[#F59E0B]" : "bg-[#EF4444]");
export function MetricsBar({ items }: { items: Metric[] }) {
  return (
    <div className="pointer-events-auto absolute bottom-12 left-1/2 z-10 flex -translate-x-1/2 gap-1 rounded-xl border border-white bg-white/92 p-1 shadow-md">
      {items.map((m) => (
        <div key={m.label} className="min-w-[96px] rounded-lg px-2.5 py-1" title={m.hint}>
          <div className="flex items-center gap-1.5 text-[10.5px] font-medium text-ink-muted">
            <span className={cx("h-2 w-2 rounded-full", dot(m.tone))} /> {m.label}
          </div>
          <div className="font-mono text-[13px] font-semibold text-ink">{m.value}</div>
          <div className="text-[9.5px] leading-tight text-ink-muted">{m.hint}</div>
        </div>
      ))}
    </div>
  );
}
/** One line under the top switch: is everything in range, or what to look at first. */
export function FitStatus({ items }: { items: Metric[] }) {
  const bad = items.find((m) => m.tone === "bad");
  const warn = items.find((m) => m.tone === "warn");
  const t: Tone = bad ? "bad" : warn ? "warn" : "good";
  const text = bad ? `Check ${bad.label.toLowerCase()}: ${bad.value} (${bad.hint})` : warn ? `Look at ${warn.label.toLowerCase()}: ${warn.value} (${warn.hint})` : "All fit checks in range";
  return (
    <div className={cx("flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11.5px] font-medium shadow-sm", t === "good" ? "border-[#CFEBDD] bg-[#F3FBF7] text-[#166534]" : t === "warn" ? "border-[#F3E0B5] bg-[#FFFAEE] text-[#92400E]" : "border-[#F5C9C9] bg-[#FFF5F5] text-[#991B1B]")}>
      <span className={cx("h-2 w-2 rounded-full", dot(t))} /> {text}
    </div>
  );
}

/* ------------------------------------------------------------------ click-a-part card + guided tour */
export interface PartInfo {
  id: string;
  title: string;
  lines: string[];
  /** camera view that shows this part best */
  preset?: ViewPreset;
  /** for the hip: which 3D view the part is in */
  view?: string;
}
export function PartCard({ info, onClose, tour }: { info: PartInfo; onClose: () => void; tour?: { i: number; n: number; playing: boolean; toggle: () => void; prev: () => void; next: () => void } }) {
  return (
    <div className="absolute right-3 top-14 z-20 w-[300px] rounded-xl border border-line bg-white/97 p-3 shadow-lg">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          {tour && <div className="text-[10.5px] font-semibold uppercase tracking-wide text-[#1E40AF]">Guided tour · {tour.i + 1} of {tour.n}</div>}
          <div className="font-display text-[14.5px] font-semibold text-ink">{info.title}</div>
        </div>
        <button onClick={onClose} className="rounded p-0.5 text-ink-muted hover:bg-[#F1F5FF]" title="Close">
          <X className="h-4 w-4" />
        </button>
      </div>
      <ul className="mt-1.5 space-y-1 text-[12px] leading-snug text-ink-secondary">
        {info.lines.map((l, i) => (
          <li key={i}>• {l}</li>
        ))}
      </ul>
      {tour && (
        <div className="mt-2 flex items-center justify-between">
          <button className="btn btn-secondary btn-sm" onClick={tour.prev}>
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button className="btn btn-secondary btn-sm" onClick={tour.toggle}>
            {tour.playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />} {tour.playing ? "Pause" : "Play"}
          </button>
          <button className="btn btn-secondary btn-sm" onClick={tour.next}>
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}
      {!tour && <div className="mt-1.5 text-[10.5px] text-ink-muted">Click another part to explain it. Approximate, demo-grade.</div>}
    </div>
  );
}

/** Steps through parts; auto-advances every 5 s while playing. */
export function useTour(steps: PartInfo[], onStep: (p: PartInfo) => void) {
  const [i, setI] = useState<number | null>(null);
  const [playing, setPlaying] = useState(true);
  useEffect(() => {
    if (i === null || !playing) return;
    const t = setTimeout(() => setI((x) => (x === null ? null : (x + 1) % steps.length)), 5000);
    return () => clearTimeout(t);
  }, [i, playing, steps.length]);
  useEffect(() => {
    if (i !== null && steps[i]) onStep(steps[i]);
  }, [i]); // eslint-disable-line react-hooks/exhaustive-deps
  return {
    active: i !== null,
    info: i !== null ? steps[i] : null,
    start: () => (setPlaying(true), setI(0)),
    stop: () => setI(null),
    ctl: i === null ? undefined : { i, n: steps.length, playing, toggle: () => setPlaying((p) => !p), prev: () => setI((x) => ((x ?? 0) - 1 + steps.length) % steps.length), next: () => setI((x) => ((x ?? 0) + 1) % steps.length) },
  };
}

/* ------------------------------------------------------------------ 3D helpers */
export function Callout({ at, text, tone = "blue" }: { at: THREE.Vector3; text: string; tone?: "blue" | "red" | "violet" }) {
  const c = tone === "red" ? "border-[#DC2626]/30 text-[#B91C1C]" : tone === "violet" ? "border-[#7C3AED]/30 text-[#6D28D9]" : "border-[#1E40AF]/25 text-[#1E40AF]";
  return (
    <Html position={at} center zIndexRange={[5, 0]}>
      <div className={cx("pointer-events-none whitespace-nowrap rounded-md border bg-white/92 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold shadow-sm", c)}>{text}</div>
    </Html>
  );
}
export function AxisLine({ a, b, color = "#1E40AF", dashed = true }: { a: THREE.Vector3; b: THREE.Vector3; color?: string; dashed?: boolean }) {
  return <Line points={[a, b]} color={color} lineWidth={1.6} dashed={dashed} dashSize={4} gapSize={3} />;
}
export function WireSphere({ at, r, color = "#0EA5E9" }: { at: THREE.Vector3; r: number; color?: string }) {
  return (
    <mesh position={at}>
      <sphereGeometry args={[r, 24, 16]} />
      <meshBasicMaterial color={color} wireframe transparent opacity={0.55} />
    </mesh>
  );
}

/* ------------------------------------------------------------------ saved versions */
export interface PlanVersion {
  saved_at: string;
  summary: string;
  data: Record<string, any>;
}
export function SavedVersions({ items, onLoad }: { items: PlanVersion[]; onLoad: (v: PlanVersion) => void }) {
  if (!items.length) return null;
  return (
    <div className="rounded-lg border border-line">
      <div className="border-b border-line px-3 py-1.5 text-[11.5px] font-semibold text-ink-secondary">Saved versions</div>
      {items.map((v, i) => (
        <div key={v.saved_at + i} className="flex items-center gap-2 border-b border-line/60 px-3 py-1.5 text-[12px] last:border-0">
          <div className="min-w-0 flex-1">
            <div className="truncate text-ink">{v.summary}</div>
            <div className="text-[10.5px] text-ink-muted">{new Date(v.saved_at).toLocaleString()}</div>
          </div>
          <button className="text-[11px] font-medium text-[#1E40AF] hover:underline" onClick={() => onLoad(v)}>
            Load
          </button>
        </div>
      ))}
    </div>
  );
}

/** F toggles fullscreen, Esc leaves it (not while typing). */
export function useFullscreenKeys(setFull: React.Dispatch<React.SetStateAction<boolean>>) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "f" || e.key === "F") setFull((x) => !x);
      if (e.key === "Escape") setFull(false);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [setFull]);
}
