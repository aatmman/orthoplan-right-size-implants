import React, { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Loader2, RotateCcw, Undo2, Wand2 } from "lucide-react";
import { useSession } from "../session";
import { cx, ErrorNote } from "../ui";
import type { PatientCase, XrayImage } from "./data";

/** 3D made from this patient's films by the Hugging Face model service (backend: reconstruct.js). */
export interface ReconPart {
  case_id: string;
  meta: any;
  files: string[];
  seconds?: number;
}
export interface Recon {
  made_at: string;
  source: string;
  femur?: ReconPart;
  pelvis?: ReconPart;
  knee?: ReconPart;
}
export const reconOf = (c: PatientCase): Recon | null => ((c.imaging as any)?.recon as Recon) || null;

/** Fetch this case's STL files (they need the sign-in token) and hand back blob: URLs for the 3D viewer. */
export function useCaseFileUrls(caseId: string, files: string[] | undefined) {
  const { token } = useSession();
  const [urls, setUrls] = useState<Record<string, string>>({});
  const key = (files || []).join("|");
  useEffect(() => {
    if (!files?.length) return;
    let alive = true;
    const made: string[] = [];
    Promise.all(
      files.map(async (n) => {
        const r = await fetch(`/api/v1/patients/${caseId}/files/${encodeURIComponent(n)}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
        if (!r.ok) throw new Error(`file ${n}: ${r.status}`);
        const u = URL.createObjectURL(await r.blob());
        made.push(u);
        return [n, u] as const;
      })
    )
      .then((pairs) => alive && setUrls(Object.fromEntries(pairs)))
      .catch(() => alive && setUrls({}));
    return () => {
      alive = false;
      made.forEach((u) => URL.revokeObjectURL(u));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caseId, key, token]);
  return urls;
}

// ---------------------------------------------------------------- marking the films

type Pt = [number, number];
type Circle = [number, number, number];
interface Step {
  key: string;
  film: "ap" | "lat";
  kind: "point" | "circle";
  label: string;
  hint: string;
}

function stepsFor(joint: "hip" | "knee"): Step[] {
  if (joint === "knee")
    return [
      { key: "cond1", film: "ap", kind: "point", label: "Condyle edge 1", hint: "Front film: click the outer edge of one femoral condyle (widest point near the joint)." },
      { key: "cond2", film: "ap", kind: "point", label: "Condyle edge 2", hint: "Front film: click the outer edge of the other condyle. This sets the scale." },
      { key: "ap_joint", film: "ap", kind: "point", label: "Joint centre (front)", hint: "Front film: click the centre of the joint line, between femur and tibia." },
      { key: "lat_joint", film: "lat", kind: "point", label: "Joint centre (side)", hint: "Side film: click the centre of the joint line, between femur and tibia." },
    ];
  return [
    { key: "ap_head_right", film: "ap", kind: "circle", label: "Right femoral head (front)", hint: "Front film: click the centre of the patient's RIGHT femoral head (usually on the viewer's left), then click its edge." },
    { key: "ap_head_left", film: "ap", kind: "circle", label: "Left femoral head (front)", hint: "Front film: click the centre of the patient's LEFT femoral head, then its edge." },
    { key: "lat_head", film: "lat", kind: "circle", label: "Femoral head (side)", hint: "Side film: click the centre of the femoral head, then its edge." },
  ];
}

function Film({ img, film, steps, marks, active, onClick }: { img: XrayImage; film: "ap" | "lat"; steps: Step[]; marks: Record<string, any>; active?: Step; onClick: (p: Pt) => void }) {
  const ref = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState<[number, number] | null>(null);
  useEffect(() => {
    const i = new Image();
    i.onload = () => setSize([i.naturalWidth, i.naturalHeight]);
    i.src = img.dataUrl;
  }, [img.dataUrl]);
  const click = (e: React.MouseEvent) => {
    const svg = ref.current;
    if (!svg || !size || active?.film !== film) return;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    onClick([Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10]);
  };
  if (!size) return <div className="flex h-72 items-center justify-center rounded-lg bg-black text-xs text-white/60">Loading film…</div>;
  const s = Math.max(size[0], size[1]) / 400; // marker scale in image pixels
  return (
    <div className={cx("relative overflow-hidden rounded-lg bg-black", active?.film === film ? "ring-2 ring-[#1E40AF]" : "opacity-80")}>
      <img src={img.dataUrl} alt={film} className="block h-auto w-full select-none" draggable={false} />
      <svg ref={ref} viewBox={`0 0 ${size[0]} ${size[1]}`} className={cx("absolute inset-0 h-full w-full", active?.film === film ? "cursor-crosshair" : "")} onClick={click}>
        {steps
          .filter((st) => st.film === film && marks[st.key])
          .map((st) => {
            const m = marks[st.key];
            const done = st.kind === "point" || m.length === 3;
            return (
              <g key={st.key}>
                {st.kind === "circle" && m.length === 3 && <circle cx={m[0]} cy={m[1]} r={m[2]} fill="none" stroke="#38E8B0" strokeWidth={2 * s} />}
                <circle cx={m[0]} cy={m[1]} r={4 * s} fill={done ? "#38E8B0" : "#FBBF24"} stroke="#0B1220" strokeWidth={1 * s} />
                <text x={m[0] + 7 * s} y={m[1] - 7 * s} fill="#fff" fontSize={12 * s} stroke="#0B1220" strokeWidth={3 * s} paintOrder="stroke">
                  {st.label}
                </text>
              </g>
            );
          })}
        {film === "ap" && marks.cond1 && marks.cond2 && <line x1={marks.cond1[0]} y1={marks.cond1[1]} x2={marks.cond2[0]} y2={marks.cond2[1]} stroke="#38E8B0" strokeWidth={1.5 * s} strokeDasharray={`${6 * s} ${4 * s}`} />}
      </svg>
    </div>
  );
}

/**
 * Surgeon marks a few landmarks on the two films, then the backend sends films + marks to the model service.
 * Hip: both femoral heads on the front film + the head on the side film (one set of marks gives femur AND pelvis).
 * Knee: condyle edges (scale) + joint centre on the front film, joint centre on the side film.
 */
export function BuildFrom3D({ c, ap, lat, saveFilms, onCase }: { c: PatientCase; ap: XrayImage; lat: XrayImage; saveFilms: () => Promise<PatientCase>; onCase: (c: PatientCase) => void }) {
  const { api } = useSession();
  const joint = c.anatomy === "knee" ? "knee" : "hip";
  const steps = useMemo(() => stepsFor(joint), [joint]);
  const [marks, setMarks] = useState<Record<string, any>>({});
  const [pending, setPending] = useState<Pt | null>(null); // circle centre waiting for its edge click
  const [side, setSide] = useState<"left" | "right">(c.side === "right" ? "right" : "left");
  const [spacing, setSpacing] = useState({ ap: "", lat: "" });
  const [job, setJob] = useState<any>(null);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const active = steps.find((st) => !(marks[st.key] && (st.kind === "point" || marks[st.key].length === 3)));
  const allDone = !active;

  useEffect(() => {
    api<any>(`/patients/${c.id}/reconstruct`)
      .then((s) => {
        setConfigured(s.configured);
        if (s.job?.state === "running") setJob(s.job);
      })
      .catch(() => setConfigured(false));
  }, [api, c.id]);

  useEffect(() => {
    if (job?.state !== "running") return;
    const t = setInterval(async () => {
      try {
        const s = await api<any>(`/patients/${c.id}/reconstruct`);
        setJob(s.job);
        if (s.job?.state === "done") {
          const fresh = await api<{ case: PatientCase }>(`/patients/${c.id}`);
          onCase(fresh.case);
        }
      } catch {
        /* keep polling */
      }
    }, 3000);
    return () => clearInterval(t);
  }, [job?.state, api, c.id, onCase]);

  const place = (p: Pt) => {
    if (!active) return;
    if (active.kind === "point") setMarks((m) => ({ ...m, [active.key]: p }));
    else if (!pending) {
      setPending(p);
      setMarks((m) => ({ ...m, [active.key]: p }));
    } else {
      const r = Math.round(Math.hypot(p[0] - pending[0], p[1] - pending[1]) * 10) / 10;
      if (r < 3) return;
      setMarks((m) => ({ ...m, [active.key]: [pending[0], pending[1], r] as Circle }));
      setPending(null);
    }
  };
  const undo = () => {
    const done = steps.filter((st) => marks[st.key]);
    const last = done[done.length - 1];
    if (!last) return;
    setPending(null);
    setMarks((m) => {
      const n = { ...m };
      delete n[last.key];
      return n;
    });
  };
  const build = async () => {
    setErr(null);
    try {
      await saveFilms();
      const body: any = { side, ap_mm_px: Number(spacing.ap) || undefined, lat_mm_px: Number(spacing.lat) || undefined };
      body.marks = joint === "knee" ? { ap_condyles: [marks.cond1, marks.cond2], ap_joint: marks.ap_joint, lat_joint: marks.lat_joint } : { ap_head_right: marks.ap_head_right, ap_head_left: marks.ap_head_left, lat_head: marks.lat_head };
      const r = await api<any>(`/patients/${c.id}/reconstruct`, body);
      setJob(r.job);
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  if (configured === false)
    return (
      <div className="rounded-xl border border-line bg-white p-4 text-sm text-ink-secondary">
        The 3D model service is not connected on this server yet, so the planner will use the demo reconstruction. (Set <span className="font-mono">HF_SPACE_URL</span> on the backend.)
      </div>
    );
  const running = job?.state === "running";
  const recon = reconOf(c);

  return (
    <div className="rounded-xl border border-[#D9E3F7] bg-white p-4">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-ink">
          <Wand2 className="h-4 w-4 text-[#1E40AF]" /> Build 3D from these two films
        </div>
        <div className="ml-auto flex items-center gap-1 rounded-lg border border-line p-0.5 text-xs">
          {(["left", "right"] as const).map((s) => (
            <button key={s} className={cx("rounded-md px-2.5 py-1 font-medium", side === s ? "bg-[#1E40AF] text-white" : "text-ink-secondary hover:bg-subtle")} onClick={() => setSide(s)}>
              {s === "left" ? "Left" : "Right"} {joint}
            </button>
          ))}
        </div>
      </div>

      <div className="mb-3 flex flex-wrap gap-1.5">
        {steps.map((st, i) => {
          const done = marks[st.key] && (st.kind === "point" || marks[st.key].length === 3);
          return (
            <span key={st.key} className={cx("inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11.5px]", done ? "border-[#BFE8D6] bg-[#EEFBF5] text-[#0E7A52]" : active?.key === st.key ? "border-[#1E40AF] bg-[#EEF3FC] font-semibold text-[#1E40AF]" : "border-line text-ink-muted")}>
              {done ? <CheckCircle2 className="h-3.5 w-3.5" /> : <span className="font-mono">{i + 1}</span>} {st.label}
            </span>
          );
        })}
      </div>
      <div className="mb-3 rounded-lg bg-[#F7F9FD] px-3 py-2 text-[12.5px] text-ink">
        {active ? (pending ? "Now click the edge of the same head." : active.hint) : "All marks placed. Check them on the films, then build."}
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <div className="mb-1 text-[11.5px] font-semibold uppercase tracking-wide text-ink-muted">Front (AP)</div>
          <Film img={ap} film="ap" steps={steps} marks={marks} active={active} onClick={place} />
        </div>
        <div>
          <div className="mb-1 text-[11.5px] font-semibold uppercase tracking-wide text-ink-muted">Side (lateral)</div>
          <Film img={lat} film="lat" steps={steps} marks={marks} active={active} onClick={place} />
        </div>
      </div>

      <details className="mt-3 text-[12.5px] text-ink-secondary">
        <summary className="cursor-pointer">Pixel spacing (optional, improves the size)</summary>
        <div className="mt-2 grid max-w-md grid-cols-2 gap-2">
          <label>
            Front film, mm per pixel
            <input className="input mt-1 !py-1.5 !text-sm" inputMode="decimal" value={spacing.ap} onChange={(e) => setSpacing((s) => ({ ...s, ap: e.target.value }))} placeholder="e.g. 0.14" />
          </label>
          <label>
            Side film, mm per pixel
            <input className="input mt-1 !py-1.5 !text-sm" inputMode="decimal" value={spacing.lat} onChange={(e) => setSpacing((s) => ({ ...s, lat: e.target.value }))} placeholder="same as front" />
          </label>
        </div>
        <p className="mt-1.5 text-[11.5px] text-ink-muted">
          Without it, the scale is estimated from {joint === "knee" ? "the marked condyle width (adult average 85.9 mm)" : "an average femoral head size"}. Use the spacing of the image you uploaded (it may have been resized).
        </p>
      </details>

      <ErrorNote>{err || (job?.state === "error" ? job.error : null)}</ErrorNote>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button className="btn btn-ghost btn-sm" onClick={undo} disabled={running || !Object.keys(marks).length}>
          <Undo2 className="h-4 w-4" /> Undo
        </button>
        <button className="btn btn-ghost btn-sm" onClick={() => (setMarks({}), setPending(null))} disabled={running || !Object.keys(marks).length}>
          <RotateCcw className="h-4 w-4" /> Clear
        </button>
        <span className="ml-auto text-[12px] text-ink-muted">
          {running ? `Building ${job.step}… on the free server this can take 1–3 minutes (longer if it was asleep).` : job?.state === "done" || recon ? `3D ready${recon?.made_at ? ` · made ${new Date(recon.made_at).toLocaleString()}` : ""}` : ""}
        </span>
        <button className="btn btn-primary btn-sm" onClick={build} disabled={!allDone || running}>
          {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />} {recon ? "Build again" : "Build 3D"}
        </button>
      </div>
      <p className="mt-2 text-[11px] text-ink-muted">Two films are required: 3D cannot be built from one X-ray. Approximate, demo-grade. Decision-support prototype, not for clinical use.</p>
    </div>
  );
}
