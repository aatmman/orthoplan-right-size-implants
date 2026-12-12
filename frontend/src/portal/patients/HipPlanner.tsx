import React, { useEffect, useMemo, useState } from "react";
import * as THREE from "three";
import { ArrowRight, CheckCircle2, ChevronDown, ExternalLink, Loader2, Maximize2, Minimize2, RotateCcw, Save, Sparkles, Wand2 } from "lucide-react";
import { AnatomyViewer3D, type ViewPreset } from "../../components/AnatomyViewer3D";
import { AcetabularCup, BoneScrew, HipStem, MATERIALS, stemHeadLocal } from "../../components/ImplantMeshes";
import { navigate } from "../router";
import { cx, ErrorNote, Loading } from "../ui";
import { AskAssistant } from "./AskAssistant";
import { DEMO_RECON, demoUrl, loadCsv, type PatientCase } from "./data";
import { reconOf, useCaseFileUrls } from "./recon";
import { byId, CUP_FAMILIES, type Family, HEAD_FAMILIES, pickHip, STEM_FAMILIES } from "./implants";

// The cup size is not measured on the pelvis: it comes from the femoral head measured on the 3D femur
// + cartilage/reaming allowance (assumption, stated on screen; confirm on the AP pelvis template).
const SOCKET_ALLOWANCE_MM = 4;
const NSA_DRAWN = 135; // SIGNATURE neck angle not published; AVATAR NX brochure gives 135°
// Lewinnek "safe zone" centre values
const RULES = { incl: 40, antev: 15, version: 0, seat: 0, medialise: 0, raise: 0 };
type Align = typeof RULES;

interface StemRow { size: string; length: number; offset: number; width: number }
interface CupRow { od: number; liners: number[] }
const v = (a: number[]) => new THREE.Vector3(a[0], a[1], a[2]);
const deg = Math.PI / 180;

export function HipPlanner({ c, save, onNext, readOnly }: { c: PatientCase; save: (p: Partial<PatientCase>) => Promise<PatientCase>; onNext?: () => void; readOnly?: boolean }) {
  const saved0 = c.plan?.hip;
  const pick = useMemo(() => pickHip(c), [c]);
  const [femur, setFemur] = useState<any>(null);
  const [pelvis, setPelvis] = useState<any>(null);
  const recon = reconOf(c);
  const own = { femur: recon?.femur?.meta || null, pelvis: recon?.pelvis?.meta || null };
  const ownUrls = useCaseFileUrls(c.id, [...(recon?.femur?.files || []), ...(recon?.pelvis?.files || [])]);
  const [stemCsv, setStemCsv] = useState<Record<string, string>[]>([]);
  const [cupCsv, setCupCsv] = useState<Record<string, string>[]>([]);
  const [widths, setWidths] = useState<Record<string, number>>({});
  const [err, setErr] = useState("");
  const [view, setView] = useState<"femur" | "pelvis">("femur");
  const [preset, setPreset] = useState<ViewPreset>("ap");
  const [full, setFull] = useState(false);
  const [translucent, setTranslucent] = useState(true);
  const [showImpl, setShowImpl] = useState(true);
  const [stemFam, setStemFam] = useState<string>(saved0?.stem_family || pick.stem.id);
  const [cupFam, setCupFam] = useState<string>(saved0?.cup_family || pick.cup.id);
  const [headFam, setHeadFam] = useState<string>(saved0?.head_family || pick.head.id);
  const [stem, setStem] = useState<string>(saved0?.stem || "");
  const [cup, setCup] = useState<number>(saved0?.cup_od || 0);
  const [head, setHead] = useState<number>(saved0?.head_mm || 0);
  const [neck, setNeck] = useState<number | null>(saved0?.neck_adj ?? null);
  const [al, setAl] = useState<Align>(saved0?.align || RULES);
  const [openAlign, setOpenAlign] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(!!saved0);
  const SF = byId(STEM_FAMILIES, stemFam);
  const CF = byId(CUP_FAMILIES, cupFam);
  const HF = byId(HEAD_FAMILIES, headFam);
  const side: "left" | "right" = c.side === "right" ? "right" : "left";

  useEffect(() => {
    Promise.all([fetch(demoUrl(`${DEMO_RECON.femur}.json`)).then((r) => r.json()), fetch(demoUrl(`${DEMO_RECON.pelvis}.json`)).then((r) => r.json()), loadCsv("hip_stems.csv"), loadCsv("hip_cups_liners.csv"), loadCsv("implant_catalog.csv")])
      .then(([f, p, st, cp, cat]) => {
        setFemur(own.femur || f);
        setPelvis(own.pelvis || p);
        setStemCsv(st);
        setCupCsv(cp);
        setWidths(Object.fromEntries(cat.filter((r) => r.size_label?.startsWith("SIGNATURE")).map((r) => [r.size_label.replace("SIGNATURE ", ""), Number(r.canal_width_mm)])));
      })
      .catch(() => setErr("Could not load the hip reconstructions."));
  }, []);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      if (e.key === "f" || e.key === "F") setFull((x) => !x);
      if (e.key === "Escape") setFull(false);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  const tables = useMemo(() => {
    if (!stemCsv.length || !cupCsv.length) return null;
    const sigOffset = (s: number) => Number(stemCsv.find((r) => r.family === "SIGNATURE" && Number(r.size) === Math.round(s))?.head_offset_mm || 41);
    const w = (s: string) => widths[String(Math.round(parseFloat(s)))] ?? 9 + parseFloat(s);
    const stems: StemRow[] = stemCsv
      .filter((r) => r.family === (SF.sizeTable || "SIGNATURE"))
      .map((r) => ({ size: r.size.replace(" (on request)", ""), length: Number(r.stem_length_mm), offset: Number(r.head_offset_mm) || sigOffset(parseFloat(r.size)), width: w(r.size) - (SF.fixation === "cemented" ? 4 : 0) }));
    const cups: CupRow[] = cupCsv
      .filter((r) => r.family === CF.sizeTable)
      .map((r) => ({ od: Number(r.cup_od_mm), liners: Array.from(new Set(`${r.neutral_liner_id_mm}/${r.hooded20_liner_id_mm}`.split("/").map(Number))).filter(Boolean).sort((a, b) => a - b) }));
    return { stems, cups };
  }, [stemCsv, cupCsv, widths, SF, CF]);

  const auto = useMemo(() => {
    if (!femur || !tables) return null;
    const m = femur.measurements;
    const target = SF.fixation === "cemented" ? m.canal_width_mm - 4 : m.canal_width_mm; // cemented: leave ~2 mm cement each side
    const st = tables.stems.reduce((a, b) => (Math.abs(b.width - target) < Math.abs(a.width - target) ? b : a));
    const socket = m.head_diameter_mm + SOCKET_ALLOWANCE_MM;
    const cp = tables.cups.find((x) => x.od >= socket) || tables.cups[tables.cups.length - 1];
    return { stem: st.size, cup: cp.od, socket };
  }, [femur, tables, SF]);
  useEffect(() => {
    if (!auto || !tables) return;
    setStem((x) => (x && tables.stems.some((s) => s.size === x) ? x : auto.stem));
    setCup((x) => (x && tables.cups.some((s) => s.od === x) ? x : auto.cup));
  }, [auto, tables]);

  const headSizes = HF.id === "ceramic" ? [28, 32, 36] : [22.2, 28, 32, 36];
  const neckOpts = HF.id === "ceramic" ? [-4, 0, 4] : [-4, 0, 4, 8];
  const cupRow = tables?.cups.find((x) => x.od === cup);
  const headChoices = CF.dual ? [22.2, 28].filter((h) => headSizes.includes(h)) : (cupRow?.liners || []).filter((h) => headSizes.includes(h));
  useEffect(() => {
    if (headChoices.length && !headChoices.includes(head)) setHead(headChoices[headChoices.length - 1]);
  }, [headChoices.join(","), head]); // eslint-disable-line react-hooks/exhaustive-deps

  const g = useMemo(() => {
    if (!femur || !pelvis || !tables || !auto) return null;
    const st = tables.stems.find((x) => x.size === stem);
    if (!st || !cupRow) return null;
    const m = femur.measurements;
    const A = femur.auto_align;
    const H = v(m.head_center);
    const S = v(m.shaft_axis_start);
    const u = v(A.shaft_up).normalize();
    let med = v(A.medial).normalize();
    med = med.applyAxisAngle(u, al.version * deg);
    const yAx = new THREE.Vector3().crossVectors(u, med);
    const R = new THREE.Matrix4().makeBasis(med, yAx, u);
    const q = new THREE.Quaternion().setFromRotationMatrix(R);
    // neck length: pick the option that best restores offset (auto) unless the surgeon chose one
    const offOf = (adj: number) => stemHeadLocal(st.offset, NSA_DRAWN, adj).x - A.native_offset_mm;
    const bestNeck = neckOpts.reduce((a, b) => (Math.abs(offOf(b)) < Math.abs(offOf(a)) ? b : a));
    const nAdj = neck ?? bestNeck;
    const hl = stemHeadLocal(st.offset, NSA_DRAWN, nAdj);
    const onAxis = S.clone().add(u.clone().multiplyScalar(H.clone().sub(S).dot(u)));
    const O = onAxis.clone().sub(u.clone().multiplyScalar(hl.z)).add(u.clone().multiplyScalar(al.seat));
    const newHead = O.clone().add(med.clone().multiplyScalar(hl.x)).add(u.clone().multiplyScalar(hl.z));
    const LT = v(A.lesser_trochanter);
    // Neck cut: where the neck axis leaves the stem's medial (calcar) edge — matches the drawn stem body
    // (medial edge ≈ 1.76 × distal width from the axis). Measured up from the top of the lesser trochanter.
    const beta = ((180 - NSA_DRAWN) * Math.PI) / 180;
    const medEdge = 1.76 * st.width;
    const cutAboveLT = O.clone().sub(LT).dot(u) + medEdge / Math.tan(beta);
    const fill = (st.width / m.canal_width_mm) * 100;
    // pelvis
    const P = pelvis.auto_align[side];
    const lat = new THREE.Vector3(side === "right" ? 1 : -1, 0, 0);
    const I = al.incl * deg;
    const Av = al.antev * deg;
    const n = new THREE.Vector3(lat.x * Math.sin(I) * Math.cos(Av), Math.sin(Av), -Math.cos(I) * Math.cos(Av)).normalize();
    const cc = v(P.socket_centre).add(lat.clone().multiplyScalar(-al.medialise)).add(new THREE.Vector3(0, 0, al.raise));
    const qc = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), n);
    const Rc = cup / 2;
    const screws = CF.fixation === "cemented"
      ? []
      : (P.screw_paths as { name: string; dir: number[]; bone_profile: string }[]).slice(0, 2).map((s) => {
          const prof = s.bone_profile;
          let i = Math.ceil(Rc + al.medialise);
          let gap = 0;
          let bone = 0;
          for (; i < prof.length; i++) {
            if (prof[i] === "1") {
              bone += 1 + gap;
              gap = 0;
            } else if (bone > 0 && ++gap >= 3) break;
          }
          const len = Math.min(40, Math.floor((bone - 5) / 5) * 5);
          return { name: s.name, dir: v(s.dir).normalize(), len: len >= 15 ? len : 0, bone };
        });
    return { st, H, newHead, O, q, u, med, nAdj, bestNeck, cutAboveLT, fill, legLength: newHead.clone().sub(H).dot(u), offsetChange: offOf(nAdj), n, cc, qc, screws, Rc, P };
  }, [femur, pelvis, tables, auto, stem, cupRow, cup, al, neck, side, CF, neckOpts.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  if (err) return <ErrorNote>{err}</ErrorNote>;
  if (!femur || !pelvis || !tables || !auto || !g || !cupRow || ((own.femur || own.pelvis) && !Object.keys(ownUrls).length)) return <Loading label="Loading 3D hip…" />;

  const runAuto = () => {
    setAl(RULES);
    setStem(auto.stem);
    setCup(auto.cup);
    setNeck(null);
    setSaved(false);
  };
  const setA = (k: keyof Align, x: number) => {
    setAl((a) => ({ ...a, [k]: x }));
    setView(k === "seat" || k === "version" ? "femur" : "pelvis");
    setSaved(false);
  };
  const si = tables.stems.findIndex((x) => x.size === stem);
  const ci = tables.cups.findIndex((x) => x.od === cup);
  const kitStems = tables.stems.slice(Math.max(0, si - 1), si + 2).map((x) => x.size);
  const kitCups = tables.cups.slice(Math.max(0, ci - 1), ci + 2).map((x) => x.od);
  const flags = c.analysis?.risk_flags || [];
  const m = femur.measurements;
  const notes: { tone: "good" | "warn" | "bad"; text: string }[] = [];
  (femur.plausibility_warnings || []).forEach((t: string) => notes.push({ tone: "bad", text: `3D check: ${t}` }));
  if (SF.fixation === "cemented") notes.push({ tone: g.st.width <= m.canal_width_mm - 3.5 ? "good" : "warn", text: `Cemented stem ${stem}: about ${g.st.width.toFixed(0)} mm wide in a ${m.canal_width_mm.toFixed(1)} mm canal → ~${((m.canal_width_mm - g.st.width) / 2).toFixed(1)} mm cement each side (aim ≥ 2 mm).` });
  else notes.push({ tone: g.fill >= 80 ? "good" : "warn", text: `Stem ${stem}: about ${g.st.width.toFixed(0)} mm wide in a ${m.canal_width_mm.toFixed(1)} mm canal (${g.fill.toFixed(0)}% fill; aim 80–95% for press-fit). Widths per size are estimates until Orthovasive shares them.` });
  notes.push({ tone: Math.abs(g.legLength) <= 3 ? "good" : "warn", text: `Leg length ${g.legLength >= 0 ? "+" : ""}${g.legLength.toFixed(1)} mm, offset ${g.offsetChange >= 0 ? "+" : ""}${g.offsetChange.toFixed(1)} mm vs the native hip (head neck ${g.nAdj >= 0 ? "+" : ""}${g.nAdj} mm).` });
  if (g.offsetChange < -4) notes.push({ tone: "warn", text: "Offset drops more than 4 mm: the hip may be loose and limp (weak abductors). Try a longer neck or a high-offset option." });
  notes.push({ tone: "warn", text: `Cup ${cup} mm comes from the head (${m.head_diameter_mm.toFixed(1)} mm) + ${SOCKET_ALLOWANCE_MM} mm. Socket centre found on the 3D pelvis by a sphere search; confirm size and position on the AP pelvis X-ray.` });
  if (CF.dual) notes.push({ tone: "good", text: "Dual mobility: the small head moves inside a big mobile liner — much lower dislocation risk." });
  if (al.incl < 30 || al.incl > 50 || al.antev < 5 || al.antev > 25) notes.push({ tone: "bad", text: `Cup ${al.incl}°/${al.antev}° is outside the Lewinnek safe zone (40 ± 10° tilt, 15 ± 10° forward). Dislocation risk rises.` });
  g.screws.forEach((s) => notes.push(s.len ? { tone: "good", text: `Screw ${s.name}: ${s.len} mm (bone along this path ≈ ${s.bone} mm). Safe zone: back-upper quarter of the cup.` } : { tone: "warn", text: `Screw ${s.name}: not enough bone along this path — skip it.` }));
  if (flags.some((f) => /osteopor|weak bone/i.test(f.text)) && SF.fixation === "uncemented") notes.push({ tone: "bad", text: "Weak bone in the history but the stem is uncemented: risk of fracture or sinking. Consider the cemented AVATAR NXT." });
  if (flags.some((f) => /metal allergy/i.test(f.text)) && HF.id === "cocr_head") notes.push({ tone: "bad", text: "Metal allergy in the history: use the ceramic head instead of CoCr." });
  notes.push({ tone: "warn", text: "Neck-shaft angle is reference only; the stem is drawn at 135°." });

  const numbers = {
    neck_cut_above_lesser_trochanter_mm: +g.cutAboveLT.toFixed(1),
    leg_length_change_mm: +g.legLength.toFixed(1),
    offset_change_mm: +g.offsetChange.toFixed(1),
    head_neck_adjust_mm: g.nAdj,
    stem_version_change_deg: al.version,
    canal_fill_pct: +g.fill.toFixed(0),
    cup_inclination_deg: al.incl,
    cup_anteversion_deg: al.antev,
    cup_centre_shift_mm: { medial: al.medialise, up: al.raise },
    ream_to_mm: CF.fixation === "cemented" ? cup + 2 : cup - 1,
    screws: g.screws.filter((s) => s.len).map((s) => ({ path: s.name, length_mm: s.len })),
  };
  const savePlan = async () => {
    setSaving(true);
    await save({
      status: c.plan?.kit_request ? "kit_requested" : "planned",
      plan: { brief: null,
        hip: {
          stem_family: stemFam, stem_family_name: SF.name, cup_family: cupFam, cup_family_name: CF.name, head_family: headFam, head_family_name: HF.name,
          stem_fixation: SF.fixation, cup_fixation: CF.fixation, stem, cup_od: cup, head_mm: head, neck_adj: g.nAdj,
          kit_stems: kitStems, kit_cups: kitCups, align: al, numbers, femur_case: femur.case_id, pelvis_case: pelvis.case_id, saved_at: new Date().toISOString(),
        },
      },
    } as any);
    setSaving(false);
    setSaved(true);
  };

  const op = translucent ? 0.4 : 1;
  const isOwn = view === "femur" ? !!own.femur : !!own.pelvis;
  const meshUrl = (m: any, mine: boolean) => (mine ? ownUrls[`${m.case_id}.stl`] : demoUrl(`${m.case_id}.stl`));
  const parts = view === "femur" ? [{ key: "femur", url: meshUrl(femur, !!own.femur), color: "#E9DFC9", label: "Femur", opacity: op }] : [{ key: "pelvis", url: meshUrl(pelvis, !!own.pelvis), color: "#E9DFC9", label: "Pelvis", opacity: op }];
  const scene = !showImpl ? null : view === "femur" ? (
    <group position={g.O} quaternion={g.q}>
      <HipStem length={g.st.length} offset={g.st.offset} neckAngle={NSA_DRAWN} distalWidth={g.st.width} material={SF.material} headD={head} headMaterial={HF.material} neckAdj={g.nAdj} />
    </group>
  ) : (
    <>
      <group position={g.cc} quaternion={g.qc}>
        <AcetabularCup od={cup} headD={head} cupMaterial={CF.material} headMaterial={HF.material} dual={!!CF.dual} linerMaterial={CF.material === "pe" ? "pe" : "pe"} />
      </group>
      {g.screws.filter((s) => s.len).map((s) => (
        <BoneScrew key={s.name} from={g.cc.clone().add(s.dir.clone().multiplyScalar(g.Rc - 2))} dir={s.dir} length={s.len} />
      ))}
    </>
  );

  const famSelect = (label: string, list: Family[], value: string, set: (x: string) => void, pk: { id: string; why: string[] }) => {
    const f = byId(list, value);
    return (
      <div className="rounded-lg border border-line p-2.5">
        <div className="mb-1 flex items-center justify-between text-[11.5px] font-semibold text-ink-secondary">
          {label}
          {value === pk.id ? <span className="rounded-full bg-[#F1F5FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1E40AF]">Assistant pick</span> : <button className="text-[11px] font-medium text-[#1E40AF] hover:underline" onClick={() => set(pk.id)}>Use assistant pick</button>}
        </div>
        <select
          className="input h-9 w-full text-[13px]"
          value={value}
          onChange={(e) => {
            set(e.target.value);
            setSaved(false);
          }}
        >
          {list.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name} — {x.fixation}
            </option>
          ))}
        </select>
        <div className="mt-1.5 flex items-start gap-1.5 text-[11px] text-ink-secondary">
          <span className="mt-0.5 h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black/10" style={{ background: MATERIALS[f.material].color }} />
          <span>
            {f.materialText}. {f.design}. Good for: {f.goodFor.join("; ")}.
          </span>
        </div>
        {value === pk.id && <div className="mt-1 rounded-md bg-[#F7F9FD] px-2 py-1 text-[11px] text-ink">Why: {pk.why.join(" · ")}</div>}
        {f.sizeNote && <div className="mt-1 text-[10.5px] text-[#9A6B00]">{f.sizeNote}</div>}
      </div>
    );
  };
  const slider = (label: string, k: keyof Align, min: number, max: number, step: number, unit: string, hint: string) => (
    <label className="block" title={hint}>
      <div className="flex items-baseline justify-between text-[11.5px]">
        <span className="font-medium text-ink-secondary">{label}</span>
        <span className="font-mono text-ink">
          {al[k]}
          {unit} <span className="text-ink-muted">(rule {RULES[k]}{unit})</span>
        </span>
      </div>
      <input type="range" min={min} max={max} step={step} value={al[k]} onChange={(e) => setA(k, Number(e.target.value))} className="w-full accent-[#1E40AF]" />
    </label>
  );
  const chip = (on: boolean, inKit: boolean) => cx("h-8 min-w-8 rounded-md border px-2 font-mono text-[12.5px]", on ? "border-[#1E40AF] bg-[#1E40AF] text-white" : inKit ? "border-[#BFD0F5] bg-[#F1F5FF] text-[#1E40AF]" : "border-line text-ink-secondary");

  return (
    <div className={cx(full ? "fixed inset-0 z-50 bg-white" : "h-[calc(100vh-150px)] min-h-[560px]", "grid grid-cols-[minmax(0,1fr)_380px] overflow-hidden rounded-[12px] border border-line")}>
      <div className="relative min-h-0">
        <AnatomyViewer3D
          front={1}
          key={view}
          parts={parts}
          preset={preset}
          scene={scene}
          caption={
            <>
              <span className="flex items-center gap-1.5 rounded-md border border-white bg-white/85 px-2 py-1 text-[11.5px] text-ink-secondary shadow-sm">
                <span className="h-2.5 w-2.5 rounded-full ring-1 ring-black/10" style={{ background: MATERIALS[view === "femur" ? SF.material : CF.material].color }} /> {MATERIALS[view === "femur" ? SF.material : CF.material].label}
              </span>
              <span className="flex items-center gap-1.5 rounded-md border border-white bg-white/85 px-2 py-1 text-[11.5px] text-ink-secondary shadow-sm">
                <span className="h-2.5 w-2.5 rounded-full ring-1 ring-black/10" style={{ background: MATERIALS[HF.material].color }} /> {HF.name} {head} mm
              </span>
              <span className="ml-auto rounded-md border border-white bg-white/85 px-2 py-1 text-[11px] text-ink-muted shadow-sm">{isOwn ? "Built from this patient's front + side X-rays · approximate, demo-grade" : `Demo reconstruction · ${view === "femur" ? "real hip films (femur model)" : pelvis.input_note}`}</span>
            </>
          }
        >
          <div className="absolute left-3 top-3 flex max-w-[34%] flex-wrap gap-1.5">
            {(["iso", "ap", "lat", "axial"] as ViewPreset[]).map((x) => (
              <button key={x} onClick={() => setPreset(x)} className={cx("rounded-md border px-2 py-1 text-[11.5px] font-medium shadow-sm", preset === x ? "border-[#1E40AF] bg-[#1E40AF] text-white" : "border-white bg-white/90 text-ink-secondary")}>
                {x === "iso" ? "3/4" : x === "ap" ? "Front" : x === "lat" ? "Side" : "Top"}
              </button>
            ))}
            <button onClick={() => setTranslucent((x) => !x)} className="rounded-md border border-white bg-white/90 px-2 py-1 text-[11.5px] font-medium text-ink-secondary shadow-sm">
              {translucent ? "Solid bone" : "See-through bone"}
            </button>
            <button onClick={() => setShowImpl((x) => !x)} className="rounded-md border border-white bg-white/90 px-2 py-1 text-[11.5px] font-medium text-ink-secondary shadow-sm">
              {showImpl ? "Hide implants" : "Show implants"}
            </button>
          </div>
          <div className="absolute left-1/2 top-3 flex -translate-x-1/2 gap-1 rounded-xl border border-white bg-white/90 p-1 shadow-md">
            {(["femur", "pelvis"] as const).map((x) => (
              <button key={x} onClick={() => setView(x)} className={cx("rounded-lg px-4 py-1.5 text-left transition", view === x ? "bg-[#1E40AF] text-white shadow-sm" : "text-ink-secondary hover:bg-[#F1F5FF]")}>
                <div className="text-[13px] font-semibold leading-tight">{x === "femur" ? "Femur" : "Pelvis"}</div>
                <div className={cx("text-[10.5px] leading-tight", view === x ? "text-white/80" : "text-ink-muted")}>{x === "femur" ? "stem + head" : "cup + liner + screws"}</div>
              </button>
            ))}
          </div>
          <button onClick={() => setFull((x) => !x)} className="absolute right-3 top-3 flex items-center gap-1 rounded-md bg-[#1E40AF] px-2 py-1 text-[11.5px] font-medium text-white shadow-sm" title="Fullscreen (F)">
            {full ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />} {full ? "Exit" : "Fullscreen"}
          </button>
          <div className="absolute bottom-12 left-3 rounded-md border border-white bg-white/85 px-2 py-1 text-[11px] text-ink-secondary shadow-sm">
            {view === "pelvis" ? `Pelvis model test accuracy: Dice ${pelvis.accuracy_reference.simulated_films_translator_ensemble_dice_pct}% on 40 simulated films · ${side} socket` : "Approximate, demo-grade"}
          </div>
        </AnatomyViewer3D>
      </div>
      <aside className="flex min-h-0 flex-col border-l border-line bg-white">
        <div className="flex-1 space-y-3.5 overflow-y-auto p-4">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <div className="text-[11.5px] font-medium uppercase tracking-wide text-ink-muted">Total hip · {side}</div>
              <div className="mt-0.5 font-display text-[17px] font-semibold leading-tight text-ink">
                Stem {stem} · Cup {cup} · Head {head}
                {g.nAdj ? ` (${g.nAdj > 0 ? "+" : ""}${g.nAdj})` : ""}
              </div>
              <div className="text-[11.5px] text-ink-muted">
                3D femur: head Ø {m.head_diameter_mm.toFixed(1)} mm, canal {m.canal_width_mm.toFixed(1)} mm
              </div>
            </div>
            <button className="btn btn-secondary btn-sm shrink-0" onClick={runAuto}>
              <Wand2 className="h-4 w-4" /> Auto-align
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#F1F5FF] p-1">
            {(["femur", "pelvis"] as const).map((x) => (
              <button key={x} onClick={() => setView(x)} className={cx("rounded-md py-1.5 text-[12px] font-semibold", view === x ? "bg-white text-[#1E40AF] shadow-sm" : "text-ink-secondary")}>
                {x === "femur" ? "Femur · stem" : "Pelvis · cup"}
              </button>
            ))}
          </div>
          <div onClickCapture={() => setView("femur")}>{famSelect("Stem type", STEM_FAMILIES, stemFam, setStemFam, pick.stem)}</div>
          <div>
            <div className="mb-1 text-[11.5px] font-medium text-ink-secondary">Stem size {SF.fixation === "cemented" ? "(canal − 4 mm for cement)" : "(by canal width)"}</div>
            <div className="flex flex-wrap gap-1">
              {tables.stems.map((x) => (
                <button key={x.size} onClick={() => (setStem(x.size), setView("femur"), setSaved(false))} className={chip(stem === x.size, kitStems.includes(x.size))}>
                  {x.size}
                </button>
              ))}
            </div>
            <div className="mt-1 text-[11px] text-ink-muted">
              Length {g.st.length} mm · offset {g.st.offset} mm (brochure) · width ~{g.st.width.toFixed(0)} mm (estimate)
            </div>
          </div>
          <div onClickCapture={() => setView("pelvis")}>{famSelect("Cup type", CUP_FAMILIES, cupFam, setCupFam, pick.cup)}</div>
          <div>
            <div className="mb-1 text-[11.5px] font-medium text-ink-secondary">Cup outer size (mm)</div>
            <div className="flex flex-wrap gap-1">
              {tables.cups.map((x) => (
                <button key={x.od} onClick={() => (setCup(x.od), setView("pelvis"), setSaved(false))} className={chip(cup === x.od, kitCups.includes(x.od))}>
                  {x.od}
                </button>
              ))}
            </div>
          </div>
          {famSelect("Head material", HEAD_FAMILIES, headFam, setHeadFam, pick.head)}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="mb-1 text-[11.5px] font-medium text-ink-secondary">Head size</div>
              <div className="flex flex-wrap gap-1">
                {headChoices.map((h) => (
                  <button key={h} onClick={() => (setHead(h), setSaved(false))} className={chip(head === h, false)}>
                    {h}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="mb-1 text-[11.5px] font-medium text-ink-secondary">Neck length</div>
              <div className="flex flex-wrap gap-1">
                {neckOpts.map((x) => (
                  <button key={x} onClick={() => (setNeck(x), setSaved(false))} className={chip(g.nAdj === x, x === g.bestNeck)}>
                    {x > 0 ? `+${x}` : x}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-line">
            <button className="flex w-full items-center justify-between px-3 py-2 text-[11.5px] font-semibold text-ink-secondary" onClick={() => setOpenAlign((x) => !x)}>
              Alignment (rules: restore hip centre, Lewinnek safe zone)
              <ChevronDown className={cx("h-4 w-4 transition", openAlign && "rotate-180")} />
            </button>
            {openAlign && (
              <div className="space-y-2 border-t border-line px-3 py-2.5">
                {slider("Cup tilt (inclination)", "incl", 25, 55, 1, "°", "40 ± 10° safe zone")}
                {slider("Cup forward tilt (anteversion)", "antev", 0, 35, 1, "°", "15 ± 10° safe zone")}
                {slider("Cup inward shift", "medialise", -4, 8, 1, " mm", "Medialising a little is common; keep the medial wall")}
                {slider("Cup up / down", "raise", -6, 6, 1, " mm", "0 = native hip centre")}
                {slider("Stem seating (+ = sits higher)", "seat", -8, 8, 1, " mm", "Changes leg length one-for-one")}
                {slider("Stem version change", "version", -15, 15, 1, "°", "0 = native femoral version; combined version with the cup ~25–35°")}
                <div className="flex justify-end">
                  <button className="flex items-center gap-1 text-[11px] font-medium text-[#1E40AF] hover:underline" onClick={() => setAl(RULES)}>
                    <RotateCcw className="h-3 w-3" /> Reset to rules
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-lg border border-line">
            <div className="border-b border-line px-3 py-1.5 text-[11.5px] font-semibold text-ink-secondary">Numbers for the theatre</div>
            <table className="w-full text-[12px]">
              <tbody>
                {[
                  ["Neck cut", `${numbers.neck_cut_above_lesser_trochanter_mm} mm above lesser trochanter`, numbers.neck_cut_above_lesser_trochanter_mm > 0],
                  ["Leg length", `${numbers.leg_length_change_mm >= 0 ? "+" : ""}${numbers.leg_length_change_mm} mm`, Math.abs(numbers.leg_length_change_mm) <= 3],
                  ["Offset", `${numbers.offset_change_mm >= 0 ? "+" : ""}${numbers.offset_change_mm} mm`, Math.abs(numbers.offset_change_mm) <= 4],
                  ["Cup angles", `${al.incl}° tilt · ${al.antev}° forward`, al.incl >= 30 && al.incl <= 50 && al.antev >= 5 && al.antev <= 25],
                  ["Ream to", `${numbers.ream_to_mm} mm ${CF.fixation === "cemented" ? "(cement mantle)" : "(1 mm under-ream, press-fit)"}`, true],
                  ["Screws", numbers.screws.length ? numbers.screws.map((s) => `${s.length_mm} mm`).join(" + ") + " · 6.5 mm" : CF.fixation === "cemented" ? "none (cemented)" : "none", true],
                ].map(([l, val, ok]) => (
                  <tr key={l as string} className="border-b border-line/60 last:border-0">
                    <td className="px-3 py-1.5 text-ink-secondary">{l}</td>
                    <td className={cx("px-3 py-1.5 text-right font-mono", ok ? "text-ink" : "text-[#B45309]")}>{val}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="px-3 pb-2 text-[10.5px] text-ink-muted">From the 3D models. Femur and pelvis are separate demo reconstructions (different people). Approximate, demo-grade.</div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#1E40AF]">
              <Sparkles className="h-3.5 w-3.5" /> Assistant notes
            </div>
            {notes.map((x, i) => (
              <div key={i} className={cx("rounded-lg border px-2.5 py-1.5 text-[12px] text-ink", x.tone === "good" ? "border-[#CFEBDD] bg-[#F3FBF7]" : x.tone === "warn" ? "border-[#F3E0B5] bg-[#FFFAEE]" : "border-[#F5C9C9] bg-[#FFF5F5]")}>
                {x.text}
              </div>
            ))}
          </div>
          <div className="rounded-lg border border-line p-3 text-[12.5px]">
            <div className="text-[11.5px] font-semibold text-ink-secondary">Right-size kit (±1)</div>
            <div className="mt-1 text-ink">
              Stems {kitStems.join(", ")} · Cups {kitCups.join(", ")} mm · Heads {headChoices.join("/")} mm ({neckOpts.map((x) => (x > 0 ? `+${x}` : x)).join("/")})
            </div>
            <div className="mt-1 text-[11px] text-ink-muted">Full tray: {tables.stems.length} stems + {tables.cups.length} cups.</div>
          </div>
          <button className="btn btn-secondary btn-sm w-full" onClick={() => navigate("/app/plan", { tab: "simulator", case: femur.case_id })}>
            <ExternalLink className="h-4 w-4" /> Open stem fit studio (clearance, canal fill)
          </button>
          <AskAssistant
            context={{ activeView: "hip_planner", case: { procedure: c.procedure, side, age: c.age, risk_flags: flags.map((f) => f.text) }, measurements: m, hip: { stem: { family: SF.name, size: stem, fixation: SF.fixation }, cup: { family: CF.name, od: cup }, head: { material: HF.name, mm: head, neck: g.nAdj }, numbers, kit_stems: kitStems, kit_cups: kitCups } }}
            suggestions={["Is stem " + stem + " right?", "Why this cup angle?", "What can go wrong here?"]}
          />
          <p className="text-[10.5px] leading-snug text-ink-muted">Decision-support prototype, not for clinical use. Approximate, demo-grade. 3D from two X-rays (front + side).</p>
        </div>
        <div className="border-t border-line p-3">
          {readOnly ? (
            <div className="grid grid-cols-[1fr_auto] items-center gap-2">
              <span className="text-[12px] text-ink-secondary">View only — the surgeon edits and saves this plan.</span>
              {onNext && saved && (
                <button className="btn btn-primary btn-sm" onClick={onNext}>
                  Surgery plan <ArrowRight className="h-4 w-4" />
                </button>
              )}
            </div>
          ) : saved && onNext ? (
            <div className="grid grid-cols-[auto_1fr] gap-2">
              <button className="btn btn-secondary" onClick={savePlan} disabled={saving} title="Save again">
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4 text-success" />} Saved
              </button>
              <button className="btn btn-primary" onClick={onNext}>
                Next: surgery plan & kit <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <button className="btn btn-primary w-full" disabled={saving} onClick={savePlan}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save plan · Stem {stem} / Cup {cup}
            </button>
          )}
        </div>
      </aside>
    </div>
  );
}
