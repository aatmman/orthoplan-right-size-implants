import React, { useEffect, useMemo, useState } from "react";
import * as THREE from "three";
import { ArrowRight, CheckCircle2, ChevronDown, Eye, EyeOff, Loader2, Maximize2, Minimize2, RotateCcw, Save, Sparkles, Wand2 } from "lucide-react";
import { AnatomyViewer3D, type ViewPreset } from "../../components/AnatomyViewer3D";
import { CutPlane, FemoralComponent, MATERIALS, PatellaButton, TibialInsert, TibialTray } from "../../components/ImplantMeshes";
import { cx, ErrorNote, fmtINR, Loading } from "../ui";
import { AskAssistant } from "./AskAssistant";
import { DEMO_RECON, demoUrl, loadCsv, type PatientCase } from "./data";
import { reconOf, useCaseFileUrls } from "./recon";
import { byId, KNEE_FAMILIES, pickKnee } from "./implants";

type V3 = [number, number, number];
interface KneeCase {
  case_id: string;
  side: string;
  input_note: string;
  licence: string;
  parts: Record<"femur" | "tibia" | "patella", string>;
  measurements: { femur_ap_mm: number; femur_ml_mm: number; tibia_ml_mm: number; tibia_ap_mm: number; patella_width_mm: number | null };
  landmarks: { femur_distal_30mm: { min: number[]; max: number[] }; tibia_top_5_15mm: { min: number[]; max: number[] } };
  nppa_ceiling_prices_inr: Record<string, number | string>;
  accuracy_reference: { dice: Record<string, number>; femur_size_same: string; femur_size_within_1: string; tibia_size_same: string; tibia_size_within_1: string; note: string };
  auto_align: {
    medial_x_sign: number;
    femur: Record<"distal_medial" | "distal_lateral" | "posterior_medial" | "posterior_lateral" | "epicondyle_medial" | "epicondyle_lateral" | "anterior_cortex" | "axis_dir", V3> & { axis_note: string };
    tibia: Record<"plateau_medial" | "plateau_lateral" | "tubercle" | "pcl_centre" | "axis_dir", V3>;
    patella: { posterior_point: V3; centre: V3; thickness_mm: number };
  };
}
interface Row { size: string; ml: number; ap: number }

const BONE = { femur: "#E9DFC9", tibia: "#D7E2F2", patella: "#EBC9C0" };
// Typical values (textbook TKA technique). Orthovasive's own technique guide values are not public.
const DISTAL_T = 9;
const POST_T = 8;
const ANT_T = 6;
const TRAY_T = 3;
const RULES = { valgus: 6, extRot: 3, flexion: 0, distalAdj: 0, apShift: 0, tibVarus: 0, slopeCR: 3, slopePS: 0, tibRes: 10, trayRot: 0 };
type Align = { valgus: number; extRot: number; flexion: number; distalAdj: number; apShift: number; tibVarus: number; slope: number; tibRes: number; trayRot: number };

const v = (a: V3 | number[]) => new THREE.Vector3(a[0], a[1], a[2]);
const deg = Math.PI / 180;
const parseTrays = (s: string) =>
  s
    .split(",")
    .flatMap((p) => {
      const [a, b] = p.split("-").map(Number);
      return b ? Array.from({ length: b - a + 1 }, (_, i) => a + i) : [a];
    })
    .filter(Boolean);

function frame(R: THREE.Matrix4) {
  const ex = new THREE.Vector3(),
    ey = new THREE.Vector3(),
    ez = new THREE.Vector3();
  R.extractBasis(ex, ey, ez);
  return { ex, ey, ez };
}

export function KneePlanner({ c, save, onNext, readOnly }: { c: PatientCase; save: (p: Partial<PatientCase>) => Promise<PatientCase>; onNext?: () => void; readOnly?: boolean }) {
  const saved0 = c.plan?.knee;
  const pick = useMemo(() => pickKnee(c), [c]);
  const [k, setK] = useState<KneeCase | null>(null);
  const ownKnee = reconOf(c)?.knee || null;
  const ownUrls = useCaseFileUrls(c.id, ownKnee?.files);
  const [femRows, setFemRows] = useState<Record<string, Row[]>>({});
  const [trays, setTrays] = useState<Row[]>([]);
  const [inserts, setInserts] = useState<number[]>([7, 8, 9, 10, 11, 13, 15, 17]);
  const [patellas, setPatellas] = useState<{ d: number; h: number }[]>([]);
  const [compat, setCompat] = useState<Record<string, number[]>>({});
  const [err, setErr] = useState("");
  const [family, setFamily] = useState<string>(saved0?.family || pick.id);
  const [fem, setFem] = useState<string>(saved0?.femur || "");
  const [tray, setTray] = useState<string>(saved0?.tray || "");
  const [insert, setInsert] = useState<number>(saved0?.insert_mm || 0);
  const [patella, setPatella] = useState<boolean>(saved0?.patella ?? true);
  const [patD, setPatD] = useState<number>(saved0?.patella_mm || 0);
  const [al, setAl] = useState<Align>(saved0?.align || { ...RULES, slope: RULES.slopeCR });
  const [show, setShow] = useState({ femur: true, tibia: true, patella: true, implants: true, cuts: false });
  const [translucent, setTranslucent] = useState(true);
  const [preset, setPreset] = useState<ViewPreset>("iso");
  const [full, setFull] = useState(false);
  const [openAlign, setOpenAlign] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(!!saved0);
  const fam = byId(KNEE_FAMILIES, family);

  useEffect(() => {
    Promise.all([fetch(demoUrl(`${DEMO_RECON.knee}.json`)).then((r) => r.json()), loadCsv("knee_femoral.csv"), loadCsv("knee_tibial.csv"), loadCsv("knee_compatibility_ouro.csv")])
      .then(([j, fr, tr, cp]) => {
        setK(ownKnee?.meta || j);
        const byFam: Record<string, Row[]> = {};
        fr.filter((r) => r.ml_mm && r.ap_mm).forEach((r) => (byFam[r.family] ||= []).push({ size: r.size, ml: Number(r.ml_mm), ap: Number(r.ap_mm) }));
        setFemRows(byFam);
        setTrays(tr.filter((r) => r.component.startsWith("tibial tray")).map((r) => ({ size: r.size, ml: Number(r.ml_mm), ap: Number(r.ap_mm) })));
        const ins = tr.find((r) => r.component.startsWith("tibial insert"));
        if (ins) setInserts(ins.size.replace(/[^\d,]/g, "").split(",").map(Number).filter(Boolean));
        setPatellas(tr.filter((r) => r.component.startsWith("patella")).map((r) => ({ d: Number(r.ml_mm), h: Number((r.notes.match(/([\d.]+) mm/) || [])[1] || 8) })));
        setCompat(Object.fromEntries(cp.map((r) => [r.femur_size, parseTrays(r.allowed_trays)])));
      })
      .catch(() => setErr("Could not load the knee reconstruction."));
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

  const femTable = femRows[fam.sizeTable || ""] || femRows["OURO CR (CoCrMo, TiNbN coated)"] || [];

  /** Sizing + alignment by the rules (what "Auto-align" does). */
  const auto = useMemo(() => {
    if (!k || !femTable.length || !trays.length || !patellas.length) return null;
    const m = k.measurements;
    const f = femTable.reduce((a, b) => (Math.abs(b.ap - m.femur_ap_mm) < Math.abs(a.ap - m.femur_ap_mm) ? b : a));
    const allowed = compat[f.size] || [];
    const noOver = trays.filter((t) => t.ml <= m.tibia_ml_mm + 1 && (!allowed.length || allowed.includes(Number(t.size))));
    const t = noOver.length ? noOver[noOver.length - 1] : trays.find((x) => allowed.includes(Number(x.size))) || trays[0];
    const pw = (m.patella_width_mm || 40) * 0.75;
    const p = [...patellas].reverse().find((x) => x.d <= pw) || patellas[0];
    return { femur: f.size, tray: t.size, patella: p.d, align: { ...RULES, slope: fam.ps ? RULES.slopePS : RULES.slopeCR } as Align };
  }, [k, femTable, trays, patellas, compat, fam.ps]);

  useEffect(() => {
    if (!auto) return;
    setFem((x) => (x && femTable.some((r) => r.size === x) ? x : auto.femur));
    setTray((x) => x || auto.tray);
    setPatD((x) => x || auto.patella);
  }, [auto]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- geometry: place implants by the alignment, measure the cuts
  const g = useMemo(() => {
    if (!k || !auto) return null;
    const fr = femTable.find((r) => r.size === fem);
    const tr = trays.find((r) => r.size === tray);
    if (!fr || !tr) return null;
    const A = k.auto_align;
    const ms = A.medial_x_sign;
    const F = A.femur;
    const T = A.tibia;
    // femoral component: valgus about AP axis, flexion about ML axis, rotation about the long axis (posterior condylar axis + external rotation)
    let u = v(F.posterior_medial).sub(v(F.posterior_lateral));
    if (ms < 0) u = u.negate();
    const pca = Math.atan2(u.y, u.x);
    const Rf = new THREE.Matrix4()
      .makeRotationZ(pca + ms * al.extRot * deg)
      .multiply(new THREE.Matrix4().makeRotationY(ms * al.valgus * deg))
      .multiply(new THREE.Matrix4().makeRotationX(-al.flexion * deg));
    const f = frame(Rf);
    const ctr = v(F.epicondyle_medial).add(v(F.epicondyle_lateral)).multiplyScalar(0.5);
    const dmin = Math.min(v(F.distal_medial).dot(f.ez), v(F.distal_lateral).dot(f.ez));
    const pmin = Math.min(v(F.posterior_medial).dot(f.ey), v(F.posterior_lateral).dot(f.ey));
    const pf = f.ex.clone().multiplyScalar(ctr.dot(f.ex)).add(f.ey.clone().multiplyScalar(pmin + al.apShift)).add(f.ez.clone().multiplyScalar(dmin + al.distalAdj));
    const loc = (p: V3, axis: THREE.Vector3) => v(p).sub(pf).dot(axis);
    const cuts = {
      distalMed: DISTAL_T - loc(F.distal_medial, f.ez),
      distalLat: DISTAL_T - loc(F.distal_lateral, f.ez),
      postMed: POST_T - loc(F.posterior_medial, f.ey),
      postLat: POST_T - loc(F.posterior_lateral, f.ey),
      anterior: loc(F.anterior_cortex, f.ey) - (fr.ap - ANT_T), // > 0: saw would cut into the front of the shaft (notching)
    };
    // tibia
    const ref = v(T.plateau_medial).z >= v(T.plateau_lateral).z ? "lateral_or_medial_high" : "";
    const hi = v(T.plateau_medial).z >= v(T.plateau_lateral).z ? v(T.plateau_medial) : v(T.plateau_lateral);
    const lo = v(T.plateau_medial).z >= v(T.plateau_lateral).z ? v(T.plateau_lateral) : v(T.plateau_medial);
    const hiName = v(T.plateau_medial).z >= v(T.plateau_lateral).z ? "medial" : "lateral";
    const tub = v(T.tubercle).add(new THREE.Vector3(ms * 5, 0, 0)); // medial third of the tubercle
    const ax = tub.clone().sub(v(T.pcl_centre));
    const rot = Math.atan2(-ax.x, ax.y);
    const Rt = new THREE.Matrix4()
      .makeRotationZ(rot + al.trayRot * deg)
      .multiply(new THREE.Matrix4().makeRotationY(ms * al.tibVarus * deg))
      .multiply(new THREE.Matrix4().makeRotationX(al.slope * deg));
    const t = frame(Rt);
    const tb = k.landmarks.tibia_top_5_15mm;
    const pt = new THREE.Vector3((tb.min[0] + tb.max[0]) / 2, (tb.min[1] + tb.max[1]) / 2, hi.z - al.tibRes);
    const tibHi = hi.clone().sub(pt).dot(t.ez);
    const tibLo = lo.clone().sub(pt).dot(t.ez);
    const sugInsert = inserts.find((x) => x >= tibHi - 0.5) || inserts[inserts.length - 1];
    const ins = insert || sugInsert;
    // patella
    const pat = patellas.find((x) => x.d === patD) || patellas[0];
    const P = k.auto_align.patella;
    const patRemain = P.thickness_mm - pat.h;
    const ppos = new THREE.Vector3(P.centre[0], P.posterior_point[1] + pat.h, P.centre[2]);
    const fit = { femurAP: fr.ap - k.measurements.femur_ap_mm, femurML: fr.ml - k.measurements.femur_ml_mm, tibiaML: tr.ml - k.measurements.tibia_ml_mm, tibiaAP: tr.ap - k.measurements.tibia_ap_mm };
    const allowed = compat[fem] || [];
    const compatible = !allowed.length || allowed.includes(Number(tray));
    const qf = new THREE.Quaternion().setFromRotationMatrix(Rf);
    const qt = new THREE.Quaternion().setFromRotationMatrix(Rt);
    return {
      fr, tr, f, pf, qf, t, pt, qt, cuts, tibHi, tibLo, hiName, ref, sugInsert, ins, pat, patRemain, ppos, fit, compatible, allowed,
      jointLine: ins - tibHi,
      extGap: Math.max(cuts.distalMed, cuts.distalLat) + tibHi - (DISTAL_T + ins),
      flexGap: Math.max(cuts.postMed, cuts.postLat) + tibHi - (POST_T + ins),
    };
  }, [k, auto, femTable, trays, fem, tray, al, inserts, insert, patellas, patD, compat]);

  if (err) return <ErrorNote>{err}</ErrorNote>;
  if (!k || !auto || !g || (ownKnee && !Object.keys(ownUrls).length)) return <Loading label="Loading 3D knee…" />;

  const runAuto = () => {
    let a = { ...auto.align };
    // rule: posterior referencing; if that would notch the front of the femur, shift forward (anterior referencing) up to 4 mm
    if (g.cuts.anterior > 0.5) a = { ...a, apShift: Math.min(4, Math.round(g.cuts.anterior * 2) / 2) };
    setAl(a);
    setFem(auto.femur);
    setTray(auto.tray);
    setInsert(0);
    setPatD(auto.patella);
    setSaved(false);
  };
  const setA = (key: keyof Align, val: number) => {
    setAl((x) => ({ ...x, [key]: val }));
    setSaved(false);
  };

  const flags = c.analysis?.risk_flags || [];
  const notes: { tone: "good" | "warn" | "bad"; text: string }[] = [];
  const biggest = femTable[femTable.length - 1];
  if (k.measurements.femur_ap_mm > biggest.ap) notes.push({ tone: "warn", text: `Bone front-back depth ${k.measurements.femur_ap_mm} mm is more than the biggest ${fam.name.split(" (")[0]} femur (${biggest.size}, ${biggest.ap} mm). Check it on the side X-ray before surgery.` });
  if (!g.compatible) notes.push({ tone: "bad", text: `Femur ${fem} does not pair with tray ${tray}. Allowed trays: ${g.allowed.join(", ")}.` });
  else notes.push({ tone: "good", text: `Femur ${fem} and tray ${tray} are a valid pair.` });
  if (g.cuts.anterior > 0.5) notes.push({ tone: "bad", text: `Front of the femur: the cut would go ${g.cuts.anterior.toFixed(1)} mm into the shaft (notching weakens the bone). Shift the part forward, or size up.` });
  if (al.apShift > 0) notes.push({ tone: "warn", text: `Part shifted ${al.apShift} mm forward: ${al.apShift} mm more bone comes off the back condyles, so the knee may be looser bent than straight. Check with trial inserts.` });
  if (Math.abs(g.extGap - g.flexGap) > 2) notes.push({ tone: "warn", text: `Straight and bent gaps differ by ${Math.abs(g.extGap - g.flexGap).toFixed(1)} mm (bone only; ligaments not modelled). Balance with the trial insert.` });
  if (g.fit.tibiaML > 2) notes.push({ tone: "bad", text: `Tray overhangs ${g.fit.tibiaML.toFixed(1)} mm side-to-side. Overhang can irritate soft tissue — go one size down.` });
  if (g.patRemain < 12) notes.push({ tone: "bad", text: `Kneecap would be left ${g.patRemain.toFixed(1)} mm thick (aim ≥ 12 mm to avoid fracture). Use a smaller button or don't resurface.` });
  if (flags.some((f) => /metal allergy/i.test(f.text)) && fam.material === "cocr") notes.push({ tone: "bad", text: "Metal allergy in the history but this design is cobalt-chrome. Prefer the gold TiNbN-coated OURO range." });
  if (flags.some((f) => /osteopor|osteopen/i.test(f.text)) && fam.fixation === "uncemented") notes.push({ tone: "bad", text: "Weak bone in the history: an uncemented knee may not grip. Prefer a cemented design." });
  notes.push({ tone: "good", text: `Model accuracy on 11 test knees: femur size same ${k.accuracy_reference.femur_size_same}, within one ${k.accuracy_reference.femur_size_within_1}; tray same ${k.accuracy_reference.tibia_size_same}, within one ${k.accuracy_reference.tibia_size_within_1}. That is why the kit carries ±1.` });

  // kit (±1) and value at NPPA ceiling prices
  const fi = femTable.findIndex((r) => r.size === fem);
  const ti = trays.findIndex((r) => r.size === tray);
  const kitFem = femTable.slice(Math.max(0, fi - 1), fi + 2).map((r) => r.size);
  const kitTray = trays.slice(Math.max(0, ti - 1), ti + 2).map((r) => r.size);
  const ii = inserts.indexOf(g.ins);
  const kitIns = inserts.slice(Math.max(0, ii - 1), ii + 3);
  const p = k.nppa_ceiling_prices_inr as Record<string, number>;
  const unitF = fam.material === "cocr" ? p.femoral_component_cocr : p.femoral_component_ti_coated;
  const kitValue = kitFem.length * unitF + kitTray.length * p.tibial_tray_cocr + kitIns.length * p.insert + (patella ? p.patella : 0);
  const fullValue = femTable.length * unitF + trays.length * p.tibial_tray_cocr + inserts.length * p.insert + p.patella;

  const numbers = {
    distal_femur_cut_mm: { medial: +g.cuts.distalMed.toFixed(1), lateral: +g.cuts.distalLat.toFixed(1) },
    posterior_femur_cut_mm: { medial: +g.cuts.postMed.toFixed(1), lateral: +g.cuts.postLat.toFixed(1) },
    anterior_notch_mm: +Math.max(0, g.cuts.anterior).toFixed(1),
    tibial_cut_mm: { [g.hiName]: +g.tibHi.toFixed(1), [g.hiName === "medial" ? "lateral" : "medial"]: +g.tibLo.toFixed(1) },
    tibial_cut_reference: `${g.hiName} plateau (the higher, less worn side)`,
    patella_cut_mm: g.pat.h,
    patella_left_mm: +g.patRemain.toFixed(1),
    joint_line_change_mm: +g.jointLine.toFixed(1),
    extension_gap_vs_implant_mm: +g.extGap.toFixed(1),
    flexion_gap_vs_implant_mm: +g.flexGap.toFixed(1),
    assumed_thickness_mm: { femur_distal: DISTAL_T, femur_posterior: POST_T, femur_anterior: ANT_T, tray: TRAY_T },
  };

  const savePlan = async () => {
    setSaving(true);
    await save({
      status: c.plan?.kit_request ? "kit_requested" : "planned",
      plan: { brief: null,
        knee: {
          family, family_name: fam.name, material: fam.materialText, fixation: fam.fixation, femur: fem, tray, insert_mm: g.ins, patella, patella_mm: g.pat.d,
          kit_femur: kitFem, kit_tray: kitTray, kit_inserts: kitIns, kit_value_inr: Math.round(kitValue), full_tray_value_inr: Math.round(fullValue),
          align: al, numbers, recon_case: k.case_id, saved_at: new Date().toISOString(),
        },
      },
    } as any);
    setSaving(false);
    setSaved(true);
  };

  const op = translucent ? 0.42 : 1;
  const parts = (["femur", "tibia", "patella"] as const).map((n) => ({ key: n, url: ownKnee ? ownUrls[k.parts[n]] : demoUrl(k.parts[n]), color: BONE[n], label: n, visible: show[n], opacity: op }));
  const sceneNodes = show.implants ? (
    <>
      <group position={g.pf} quaternion={g.qf}>
        <FemoralComponent ml={g.fr.ml} ap={g.fr.ap} material={fam.material === "ti_porous" ? "ti_porous" : fam.material} ps={!!fam.ps} distalT={DISTAL_T} posteriorT={POST_T} anteriorT={ANT_T} />
      </group>
      <group position={g.pt} quaternion={g.qt}>
        <TibialTray ml={g.tr.ml} ap={g.tr.ap} material={fam.material === "tinbn" ? "tinbn" : fam.material === "ti_porous" ? "ti_porous" : "cocr"} pclNotch={!fam.ps} thickness={TRAY_T} />
        <TibialInsert ml={g.tr.ml} ap={g.tr.ap} thickness={g.ins - TRAY_T} pclNotch={!fam.ps} ps={!!fam.ps} />
      </group>
      {patella && show.patella && (
        <group position={g.ppos} rotation={[Math.PI / 2, 0, 0]}>
          <PatellaButton diameter={g.pat.d} height={g.pat.h} />
        </group>
      )}
      {show.cuts && (
        <>
          <CutPlane point={g.pf.clone().add(g.f.ez.clone().multiplyScalar(DISTAL_T))} normal={g.f.ez} size={95} />
          <CutPlane point={g.pt} normal={g.t.ez} size={95} color="#2563EB" />
        </>
      )}
    </>
  ) : null;

  const viewer = (
    <AnatomyViewer3D
          front={1}
      parts={parts}
      preset={preset}
      scene={sceneNodes}
      caption={
        <>
          <span className="flex items-center gap-1.5 rounded-md border border-white bg-white/85 px-2 py-1 text-[11.5px] text-ink-secondary shadow-sm">
            <span className="h-2.5 w-2.5 rounded-full ring-1 ring-black/10" style={{ background: MATERIALS[fam.material].color }} /> {MATERIALS[fam.material].label}
          </span>
          <span className="flex items-center gap-1.5 rounded-md border border-white bg-white/85 px-2 py-1 text-[11.5px] text-ink-secondary shadow-sm">
            <span className="h-2.5 w-2.5 rounded-full ring-1 ring-black/10" style={{ background: MATERIALS.pe.color }} /> Plastic insert / button
          </span>
          {show.cuts && <span className="rounded-md border border-white bg-white/85 px-2 py-1 text-[11.5px] text-ink-secondary shadow-sm"><span className="text-[#DC2626]">■</span> femur cut · <span className="text-[#2563EB]">■</span> tibia cut</span>}
          <span className="ml-auto rounded-md border border-white bg-white/85 px-2 py-1 text-[11px] text-ink-muted shadow-sm">{ownKnee ? "Built from this patient's front + side X-rays · approximate, demo-grade" : `Demo reconstruction · ${k.input_note}`}</span>
        </>
      }
    >
      <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
        {(["iso", "ap", "lat", "axial"] as ViewPreset[]).map((x) => (
          <button key={x} onClick={() => setPreset(x)} className={cx("rounded-md border px-2 py-1 text-[11.5px] font-medium shadow-sm", preset === x ? "border-[#1E40AF] bg-[#1E40AF] text-white" : "border-white bg-white/90 text-ink-secondary hover:bg-white")}>
            {x === "iso" ? "3/4" : x === "ap" ? "Front" : x === "lat" ? "Side" : "Top"}
          </button>
        ))}
        <button onClick={() => setTranslucent((x) => !x)} className="rounded-md border border-white bg-white/90 px-2 py-1 text-[11.5px] font-medium text-ink-secondary shadow-sm hover:bg-white">
          {translucent ? "Solid bone" : "See-through bone"}
        </button>
        <button onClick={() => setShow((s) => ({ ...s, cuts: !s.cuts }))} className={cx("rounded-md border px-2 py-1 text-[11.5px] font-medium shadow-sm", show.cuts ? "border-[#DC2626] bg-[#FEF2F2] text-[#B91C1C]" : "border-white bg-white/90 text-ink-secondary")}>
          Bone cuts
        </button>
      </div>
      <button onClick={() => setFull((x) => !x)} className="absolute right-3 top-3 flex items-center gap-1 rounded-md bg-[#1E40AF] px-2 py-1 text-[11.5px] font-medium text-white shadow-sm" title="Fullscreen (F)">
        {full ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />} {full ? "Exit" : "Fullscreen"}
      </button>
    </AnatomyViewer3D>
  );

  const chips = (label: string, value: string | number, opts: (string | number)[], onChange: (x: any) => void, bracket: (string | number)[] = [], unit = "") => (
    <div>
      <div className="mb-1 text-[11.5px] font-medium text-ink-secondary">{label}</div>
      <div className="flex flex-wrap gap-1">
        {opts.map((o) => (
          <button
            key={o}
            onClick={() => {
              onChange(o);
              setSaved(false);
            }}
            className={cx(
              "h-8 min-w-8 rounded-md border px-2 font-mono text-[12.5px]",
              value === o ? "border-[#1E40AF] bg-[#1E40AF] text-white" : bracket.includes(o) ? "border-[#BFD0F5] bg-[#F1F5FF] text-[#1E40AF]" : "border-line bg-white text-ink-secondary hover:border-[#BFD0F5]",
            )}
          >
            {o}
            {unit}
          </button>
        ))}
      </div>
    </div>
  );
  const slider = (label: string, key: keyof Align, min: number, max: number, step: number, unit: string, rule: number, hint: string) => (
    <label className="block">
      <div className="flex items-baseline justify-between text-[11.5px]">
        <span className="font-medium text-ink-secondary" title={hint}>
          {label}
        </span>
        <span className="font-mono text-ink">
          {al[key] > 0 && key !== "tibRes" && key !== "valgus" && key !== "slope" && key !== "extRot" ? "+" : ""}
          {al[key]}
          {unit} <span className="text-ink-muted">(rule {rule}{unit})</span>
        </span>
      </div>
      <input type="range" min={min} max={max} step={step} value={al[key]} onChange={(e) => setA(key, Number(e.target.value))} className="w-full accent-[#1E40AF]" />
    </label>
  );
  const ruleSlope = fam.ps ? RULES.slopePS : RULES.slopeCR;
  const n = numbers;

  return (
    <div className={cx(full ? "fixed inset-0 z-50 bg-white" : "h-[calc(100vh-150px)] min-h-[560px]", "grid grid-cols-[minmax(0,1fr)_380px] overflow-hidden rounded-[12px] border border-line")}>
      <div className="relative min-h-0">{viewer}</div>
      <aside className="flex min-h-0 flex-col border-l border-line bg-white">
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <div className="text-[11.5px] font-medium uppercase tracking-wide text-ink-muted">Total knee · {c.side || k.side}</div>
              <div className="mt-0.5 font-display text-[17px] font-semibold leading-tight text-ink">
                {fam.name.split(" (")[0]} · {fem} / Tray {tray} · {g.ins} mm{patella ? ` · Patella ${g.pat.d}` : ""}
              </div>
            </div>
            <button className="btn btn-secondary btn-sm shrink-0" onClick={runAuto} title="Size and align by the surgical rules">
              <Wand2 className="h-4 w-4" /> Auto-align
            </button>
          </div>

          {/* implant type */}
          <div className="rounded-lg border border-line p-3">
            <div className="mb-1.5 flex items-center justify-between text-[11.5px] font-semibold text-ink-secondary">
              Implant type
              {family === pick.id ? <span className="rounded-full bg-[#F1F5FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1E40AF]">Assistant pick</span> : <button className="text-[11px] font-medium text-[#1E40AF] hover:underline" onClick={() => setFamily(pick.id)}>Use assistant pick</button>}
            </div>
            <select
              className="input h-9 w-full text-[13px]"
              value={family}
              onChange={(e) => {
                setFamily(e.target.value);
                const nf = byId(KNEE_FAMILIES, e.target.value);
                setAl((x) => ({ ...x, slope: nf.ps ? RULES.slopePS : RULES.slopeCR }));
                setSaved(false);
              }}
            >
              {KNEE_FAMILIES.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name} — {f.fixation}
                </option>
              ))}
            </select>
            <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
              <span className="flex items-center gap-1 rounded-full border border-line px-2 py-0.5">
                <span className="h-2 w-2 rounded-full" style={{ background: MATERIALS[fam.material].color }} /> {fam.materialText}
              </span>
              <span className="rounded-full border border-line px-2 py-0.5 capitalize">{fam.fixation}</span>
              <span className="rounded-full border border-line px-2 py-0.5">{fam.ps ? "Posterior-stabilised" : "Cruciate-retaining"}</span>
            </div>
            <div className="mt-1.5 text-[11.5px] text-ink-secondary">{fam.design}. Good for: {fam.goodFor.join("; ")}.</div>
            {family === pick.id && <div className="mt-1.5 rounded-md bg-[#F7F9FD] px-2 py-1.5 text-[11.5px] text-ink">Why: {pick.why.join(" · ")}</div>}
            {fam.sizeNote && <div className="mt-1.5 text-[11px] text-[#9A6B00]">{fam.sizeNote}</div>}
          </div>

          {chips("Femoral part (by front-back depth)", fem, femTable.map((r) => r.size), setFem, kitFem)}
          {chips("Tibial tray (by side-to-side width)", tray, trays.map((r) => r.size), setTray, kitTray)}
          {chips("Insert thickness (tray + plastic)", g.ins, inserts, (x) => setInsert(x), kitIns, " mm")}
          <div className="-mt-2 text-[11px] text-ink-muted">Suggested {g.sugInsert} mm = bone taken off the higher plateau ({g.tibHi.toFixed(1)} mm). Final choice after trial balancing.</div>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 text-[12.5px] text-ink">
              <input type="checkbox" className="accent-[#1E40AF]" checked={patella} onChange={(e) => setPatella(e.target.checked)} /> Resurface kneecap
            </label>
            {patella && (
              <div className="flex flex-wrap gap-1">
                {patellas.map((x) => (
                  <button key={x.d} onClick={() => setPatD(x.d)} className={cx("h-7 rounded-md border px-1.5 font-mono text-[11.5px]", g.pat.d === x.d ? "border-[#1E40AF] bg-[#1E40AF] text-white" : "border-line text-ink-secondary")}>
                    {x.d}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* alignment */}
          <div className="rounded-lg border border-line">
            <button className="flex w-full items-center justify-between px-3 py-2 text-[11.5px] font-semibold text-ink-secondary" onClick={() => setOpenAlign((x) => !x)}>
              Alignment (rules: mechanical alignment, measured resection)
              <ChevronDown className={cx("h-4 w-4 transition", openAlign && "rotate-180")} />
            </button>
            {openAlign && (
              <div className="space-y-2 border-t border-line px-3 py-2.5">
                {slider("Femur valgus (vs shaft)", "valgus", 3, 9, 0.5, "°", RULES.valgus, "Distal cut square to the mechanical axis: usually 5–7° valgus to the shaft")}
                {slider("Femur outward rotation", "extRot", 0, 7, 0.5, "°", RULES.extRot, "3° external to the posterior condyles ≈ parallel to the epicondylar axis")}
                {slider("Femur flexion", "flexion", -3, 5, 0.5, "°", RULES.flexion, "Small flexion avoids notching")}
                {slider("Extra distal cut", "distalAdj", -2, 4, 0.5, " mm", RULES.distalAdj, "Cut more to open a tight straight knee (raises the joint line)")}
                {slider("Front-back shift (+ = forward)", "apShift", -3, 5, 0.5, " mm", RULES.apShift, "Forward avoids notching but loosens the bent knee")}
                {slider("Tibia varus / valgus", "tibVarus", -3, 3, 0.5, "°", RULES.tibVarus, "0° = square to the tibial shaft")}
                {slider("Tibia back slope", "slope", 0, 7, 0.5, "°", ruleSlope, "Typical: CR 3°, PS 0–3°; follow the system's guide")}
                {slider("Tibial cut below higher plateau", "tibRes", 6, 14, 0.5, " mm", RULES.tibRes, "Measured resection: about 10 mm off the less worn side")}
                {slider("Tray rotation", "trayRot", -10, 10, 1, "°", RULES.trayRot, "0° = pointing at the medial third of the tibial tubercle")}
                <div className="flex justify-end">
                  <button className="flex items-center gap-1 text-[11px] font-medium text-[#1E40AF] hover:underline" onClick={() => setAl({ ...auto.align })}>
                    <RotateCcw className="h-3 w-3" /> Reset to rules
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* cuts */}
          <div className="rounded-lg border border-line">
            <div className="border-b border-line px-3 py-1.5 text-[11.5px] font-semibold text-ink-secondary">Bone cuts from this plan</div>
            <table className="w-full text-[12px]">
              <tbody>
                {[
                  ["Distal femur", `med ${n.distal_femur_cut_mm.medial} · lat ${n.distal_femur_cut_mm.lateral} mm`, Math.abs(n.distal_femur_cut_mm.medial - DISTAL_T) <= 2.5],
                  ["Back of femur", `med ${n.posterior_femur_cut_mm.medial} · lat ${n.posterior_femur_cut_mm.lateral} mm`, true],
                  ["Front of femur", n.anterior_notch_mm > 0 ? `notch ${n.anterior_notch_mm} mm` : "no notching", n.anterior_notch_mm <= 0.5],
                  ["Tibia", `${g.hiName} ${g.tibHi.toFixed(1)} · ${g.hiName === "medial" ? "lat" : "med"} ${g.tibLo.toFixed(1)} mm`, g.tibLo >= 1],
                  ...(patella ? [["Kneecap", `cut ${g.pat.h} mm, leaves ${g.patRemain.toFixed(1)} mm`, g.patRemain >= 12] as const] : []),
                  ["Joint line", `${g.jointLine > 0 ? "+" : ""}${g.jointLine.toFixed(1)} mm`, Math.abs(g.jointLine) <= 2],
                  ["Gaps (straight / bent)", `${g.extGap > 0 ? "+" : ""}${g.extGap.toFixed(1)} / ${g.flexGap > 0 ? "+" : ""}${g.flexGap.toFixed(1)} mm`, Math.abs(g.extGap - g.flexGap) <= 2],
                ].map(([l, val, ok]) => (
                  <tr key={l as string} className="border-b border-line/60 last:border-0">
                    <td className="px-3 py-1.5 text-ink-secondary">{l}</td>
                    <td className={cx("px-3 py-1.5 text-right font-mono", ok ? "text-ink" : "text-[#B45309]")}>{val}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="px-3 pb-2 text-[10.5px] text-ink-muted">
              Bone removed, read off the 3D model. Implant thicknesses assumed: femur {DISTAL_T}/{POST_T}/{ANT_T} mm (distal/back/front), tray {TRAY_T} mm — OURO's own values are not public. Gap = bone removed − implant put back (ligaments not modelled). Approximate, demo-grade.
            </div>
          </div>

          <div className="rounded-lg border border-line">
            <div className="border-b border-line px-3 py-1.5 text-[11.5px] font-semibold text-ink-secondary">Fit on the 3D bone</div>
            <table className="w-full text-[12px]">
              <tbody>
                {[
                  ["Femur front-back", k.measurements.femur_ap_mm, g.fr.ap, g.fit.femurAP],
                  ["Femur side-side", k.measurements.femur_ml_mm, g.fr.ml, g.fit.femurML],
                  ["Tibia side-side", k.measurements.tibia_ml_mm, g.tr.ml, g.fit.tibiaML],
                  ["Tibia front-back", k.measurements.tibia_ap_mm, g.tr.ap, g.fit.tibiaAP],
                ].map(([l, b, im, d]) => (
                  <tr key={l as string} className="border-b border-line/60 last:border-0">
                    <td className="px-3 py-1.5 text-ink-secondary">{l}</td>
                    <td className="px-1 py-1.5 font-mono">{(b as number).toFixed(0)}</td>
                    <td className="px-1 py-1.5 font-mono text-ink-muted">{(im as number).toFixed(1)}</td>
                    <td className={cx("px-3 py-1.5 text-right font-mono", l === "Femur side-side" ? "text-ink-muted" : Math.abs(d as number) <= 3 ? "text-success" : Math.abs(d as number) <= 6 ? "text-warning" : "text-danger")}>
                      {(d as number) > 0 ? "+" : ""}
                      {(d as number).toFixed(1)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="px-3 pb-2 text-[10.5px] text-ink-muted">bone · implant · difference (+ = implant bigger). Femur side-side is reference only (bone width includes the epicondyles).</div>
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

          <div className="rounded-lg border border-line p-3">
            <div className="text-[11.5px] font-semibold text-ink-secondary">Right-size kit (±1)</div>
            <div className="mt-1 text-[12.5px] text-ink">
              Femurs {kitFem.join(", ")} · Trays {kitTray.join(", ")} · Inserts {kitIns.join(", ")} mm{patella ? ` · Patella ${g.pat.d}` : ""}
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2 text-[12px]">
              <div>
                <div className="text-ink-muted">Kit value</div>
                <div className="font-mono font-semibold text-ink">{fmtINR(Math.round(kitValue))}</div>
              </div>
              <div>
                <div className="text-ink-muted">Full tray value</div>
                <div className="font-mono text-ink-secondary">{fmtINR(Math.round(fullValue))}</div>
              </div>
            </div>
            <div className="mt-1 text-[10.5px] text-ink-muted">At NPPA ceiling prices ({String(k.nppa_ceiling_prices_inr.source)}).</div>
          </div>

          <div className="flex flex-wrap gap-1.5 text-[11.5px]">
            {(["femur", "tibia", "patella", "implants"] as const).map((x) => (
              <button key={x} onClick={() => setShow({ ...show, [x]: !show[x] })} className={cx("flex items-center gap-1 rounded-md border px-2 py-1", show[x] ? "border-[#BFD0F5] bg-[#F1F5FF] text-[#1E40AF]" : "border-line text-ink-muted")}>
                {show[x] ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />} {x === "implants" ? "Implants" : x === "patella" ? "Kneecap" : x[0].toUpperCase() + x.slice(1)}
              </button>
            ))}
          </div>

          <AskAssistant
            context={{ activeView: "knee_planner", case: { procedure: c.procedure, side: c.side, age: c.age, risk_flags: flags.map((f) => f.text) }, knee: { implant: { family: fam.name, material: fam.materialText, fixation: fam.fixation }, bone: k.measurements, chosen: { femur: fem, tray, insert_mm: g.ins, patella: patella ? g.pat.d : null }, alignment: al, cuts: numbers, fit_mm: g.fit, compatible: g.compatible, accuracy: k.accuracy_reference } }}
            suggestions={["Is this tray size right?", "Why this insert thickness?", "What can go wrong with these cuts?"]}
          />
          <p className="text-[10.5px] leading-snug text-ink-muted">Decision-support prototype, not for clinical use. 3D from two X-rays (front + side). {k.licence}.</p>
        </div>
        <div className="space-y-2 border-t border-line p-3">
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
            <button className="btn btn-primary w-full" disabled={saving || !g.compatible} onClick={savePlan}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save plan · {fam.name.split(" (")[0]} {fem} / {tray}
            </button>
          )}
        </div>
      </aside>
    </div>
  );
}
