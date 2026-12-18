import React, { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { ArrowRight, CheckCircle2, ChevronDown, Compass, Loader2, RotateCcw, Save, Sparkles, Wand2 } from "lucide-react";
import { AnatomyViewer3D, exportViewerPng, type BoneDisplay, type Section, type ViewPreset } from "../../components/AnatomyViewer3D";
import { CutPlane, FemoralComponent, MATERIALS, PatellaButton, TibialInsert, TibialTray } from "../../components/ImplantMeshes";
import { AxisLine, Callout, FIT, FitLegend, FitStatus, MetricsBar, PartCard, SavedVersions, useBonePositions, useFullscreenKeys, useTour, ViewerCorner, ViewerToolbar, type Metric, type PartInfo, type PlanVersion, type Tone } from "../../components/PlannerKit";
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

export function KneePlanner({ c, save, onNext, readOnly, nextLabel }: { c: PatientCase; save: (p: Partial<PatientCase>) => Promise<PatientCase>; onNext?: () => void; readOnly?: boolean; nextLabel?: string }) {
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
  const [show, setShow] = useState({ femur: true, tibia: true, patella: true, implants: true, cuts: false, fit: false, labels: true, axes: false });
  const [display, setDisplay] = useState<BoneDisplay>("see");
  const [section, setSection] = useState<Section>({ axis: "coronal", pct: 0 });
  const [explode, setExplode] = useState(0);
  const [resetKey, setResetKey] = useState(0);
  const [hidePanel, setHidePanel] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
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
  useFullscreenKeys(setFull);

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

  // ---- fit map: purple = bone the saw takes off with this plan
  const boneUrl = (n: "femur" | "tibia" | "patella") => (k ? (ownKnee ? ownUrls[k.parts[n]] : demoUrl(k.parts[n])) : undefined);
  const femPos = useBonePositions(boneUrl("femur"));
  const tibPos = useBonePositions(boneUrl("tibia"));
  const patPos = useBonePositions(boneUrl("patella"));
  const heats = useMemo(() => {
    if (!g || !k) return null;
    const paint = (pos: ArrayLike<number> | null, cut: (x: number, y: number, z: number) => boolean) => {
      if (!pos) return null;
      const nv = pos.length / 3;
      const col = new Float32Array(nv * 3);
      let removed = 0;
      for (let i = 0; i < nv; i++) {
        const c = cut(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]) ? (removed++, FIT.removed) : FIT.bone;
        col[3 * i] = c.r;
        col[3 * i + 1] = c.g;
        col[3 * i + 2] = c.b;
      }
      return { col, removed };
    };
    const { pf, f, fr, pt, t, tr } = g;
    const femur = paint(femPos, (x, y, z) => {
      const dx = x - pf.x, dy = y - pf.y, dz = z - pf.z;
      const lx = dx * f.ex.x + dy * f.ex.y + dz * f.ex.z;
      const ly = dx * f.ey.x + dy * f.ey.y + dz * f.ey.z;
      const lz = dx * f.ez.x + dy * f.ez.y + dz * f.ez.z;
      if (Math.abs(lx) > fr.ml / 2 + 4 || lz < -25) return false;
      return lz < DISTAL_T || (ly < POST_T && lz < 40) || (ly > fr.ap - ANT_T && lz < 50);
    });
    const tibia = paint(tibPos, (x, y, z) => {
      const dx = x - pt.x, dy = y - pt.y, dz = z - pt.z;
      const lz = dx * t.ez.x + dy * t.ez.y + dz * t.ez.z;
      return lz > 0 && lz < 25 && Math.abs(dx * t.ex.x + dy * t.ex.y + dz * t.ex.z) < tr.ml / 2 + 8 && Math.abs(dx * t.ey.x + dy * t.ey.y + dz * t.ey.z) < tr.ap / 2 + 8;
    });
    const cutY = k.auto_align.patella.posterior_point[1] + g.pat.h;
    const pat = patella ? paint(patPos, (_x, y) => y < cutY) : null;
    return { femur, tibia, patella: pat };
  }, [g, k, femPos, tibPos, patPos, patella]);
  const heatFn = useMemo(
    () => ({
      femur: heats?.femur ? () => heats.femur!.col : null,
      tibia: heats?.tibia ? () => heats.tibia!.col : null,
      patella: heats?.patella ? () => heats.patella!.col : null,
    }),
    [heats],
  );

  // ---- clickable parts + guided tour
  const partInfo = useMemo<Record<string, PartInfo>>(() => {
    if (!g || !k) return {};
    const famShort = fam.name.split(" (")[0];
    return {
      femur: { id: "femur", preset: "ap", title: "Femur — 3D from two X-rays", lines: [ownKnee ? "Built from this patient's front + side X-rays." : `Demo knee: ${k.input_note}.`, `Front-back depth ${k.measurements.femur_ap_mm} mm picks the femoral part size.`, `Knee model test Dice: femur ${k.accuracy_reference.dice.femur ?? "—"} (simulated films).`] },
      tibia: { id: "tibia", preset: "ap", title: "Tibia — 3D from two X-rays", lines: [`Side-to-side width ${k.measurements.tibia_ml_mm} mm picks the tray.`, `Knee model test Dice: tibia ${k.accuracy_reference.dice.tibia ?? "—"} (simulated films).`] },
      patella: { id: "patella", preset: "lat", title: "Kneecap", lines: [`Thickness ${k.auto_align.patella.thickness_mm.toFixed(1)} mm${patella ? `; cut ${g.pat.h} mm leaves ${g.patRemain.toFixed(1)} mm (aim ≥ 12 mm)` : " (not resurfaced)"}.`] },
      femcomp: { id: "femcomp", preset: "iso", title: `${famShort} femoral part · size ${fem}`, lines: [`${fam.materialText}, ${fam.fixation}, ${fam.ps ? "posterior-stabilised" : "cruciate-retaining"}.`, `${g.fr.ap} mm front-back, ${g.fr.ml} mm side-to-side (catalogue).`, `Valgus ${al.valgus}°, outward rotation ${al.extRot}°.`] },
      tray: { id: "tray", preset: "axial", title: `Tibial tray · size ${tray}`, lines: [`${g.tr.ml} × ${g.tr.ap} mm (catalogue).`, `Overhang side-to-side ${g.fit.tibiaML > 0 ? "+" : ""}${g.fit.tibiaML.toFixed(1)} mm (aim ≤ 0).`, `Pointing at the medial third of the tubercle (rotation ${al.trayRot}°).`, g.compatible ? `Valid pair with femur ${fem}.` : `Does not pair with femur ${fem}.`] },
      insert: { id: "insert", preset: "lat", title: `Insert · ${g.ins} mm`, lines: [`Tray + plastic thickness. Suggested ${g.sugInsert} mm = bone off the higher plateau (${g.tibHi.toFixed(1)} mm).`, "Final choice after trial balancing (ligaments are not modelled)."] },
      ...(patella ? { button: { id: "button", preset: "lat", title: `Kneecap button · ${g.pat.d} mm`, lines: [`Plastic, ${g.pat.h} mm high.`, `Leaves ${g.patRemain.toFixed(1)} mm of kneecap.`] } } : {}),
      cuts: { id: "cuts", preset: "ap", title: "Bone cuts", lines: [`Distal femur: medial ${g.cuts.distalMed.toFixed(1)} · lateral ${g.cuts.distalLat.toFixed(1)} mm.`, `Tibia: ${g.hiName} ${g.tibHi.toFixed(1)} mm below the higher plateau.`, "Purple on the fit map = bone removed by these cuts."] },
    };
  }, [g, k, fam, fem, tray, al, patella, ownKnee]);
  const tourSteps = useMemo(() => ["femur", "tibia", "cuts", "femcomp", "tray", "insert", "patella", "button"].map((x) => partInfo[x]).filter(Boolean), [partInfo]);
  const tour = useTour(tourSteps, (p) => {
    if (p.preset) setPreset(p.preset);
    if (p.id === "cuts") setShow((s) => ({ ...s, cuts: true, fit: true }));
    setSel(null);
  });

  // A new plan opens the way Auto-align would place it: if posterior referencing notches the front of the femur,
  // shift forward (up to 4 mm). A saved plan keeps the surgeon's values.
  const startShift = useRef(!!saved0?.align);
  useEffect(() => {
    if (startShift.current || !g || !auto || fem !== auto.femur) return;
    startShift.current = true;
    const notch0 = g.cuts.anterior + al.apShift;
    if (notch0 > 0.5) setAl((a) => ({ ...a, apShift: Math.min(4, Math.round(notch0 * 2) / 2) }));
  }, [g, auto, fem]); // eslint-disable-line react-hooks/exhaustive-deps

  if (err) return <ErrorNote>{err}</ErrorNote>;
  if (!k || !auto || !g || (ownKnee && !Object.keys(ownUrls).length)) return <Loading label="Loading 3D knee…" />;

  const runAuto = () => {
    let a = { ...auto.align };
    // rule: posterior referencing; if that would notch the front of the femur, shift forward (anterior referencing) up to 4 mm
    // notch with no forward shift (the current view may already be shifted; pressing twice must give the same result)
    const notch0 = g.cuts.anterior + al.apShift;
    if (fem === auto.femur && notch0 > 0.5) a = { ...a, apShift: Math.min(4, Math.round(notch0 * 2) / 2) };
    else if (fem !== auto.femur && g.cuts.anterior > 0.5) a = { ...a, apShift: Math.min(4, Math.round(g.cuts.anterior * 2) / 2) };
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

  const history: PlanVersion[] = (saved0?.history as PlanVersion[]) || [];
  const savePlan = async () => {
    setSaving(true);
    const prev: PlanVersion[] = saved0
      ? [{ saved_at: saved0.saved_at, summary: `${String(saved0.family_name || "").split(" (")[0]} ${saved0.femur} / Tray ${saved0.tray} · ${saved0.insert_mm} mm`, data: { family: saved0.family, femur: saved0.femur, tray: saved0.tray, insert_mm: saved0.insert_mm, patella: saved0.patella, patella_mm: saved0.patella_mm, align: saved0.align } }, ...history].slice(0, 5)
      : [];
    await save({
      status: c.plan?.kit_request ? "kit_requested" : "planned",
      plan: { brief: null,
        knee: {
          family, family_name: fam.name, material: fam.materialText, fixation: fam.fixation, femur: fem, tray, insert_mm: g.ins, patella, patella_mm: g.pat.d,
          kit_femur: kitFem, kit_tray: kitTray, kit_inserts: kitIns, kit_value_inr: Math.round(kitValue), full_tray_value_inr: Math.round(fullValue),
          align: al, numbers, recon_case: k.case_id, saved_at: new Date().toISOString(), history: prev,
        },
      },
    } as any);
    setSaving(false);
    setSaved(true);
  };
  const loadVersion = (vv: PlanVersion) => {
    const d = vv.data;
    if (d.family) setFamily(d.family);
    if (d.femur) setFem(d.femur);
    if (d.tray) setTray(d.tray);
    setInsert(d.insert_mm || 0);
    if (d.patella != null) setPatella(d.patella);
    if (d.patella_mm) setPatD(d.patella_mm);
    if (d.align) setAl(d.align);
    setSaved(false);
  };
  const tn = (ok: boolean, warn: boolean): Tone => (ok ? "good" : warn ? "warn" : "bad");
  const notch = Math.max(0, g.cuts.anterior);
  const gapDiff = Math.abs(g.extGap - g.flexGap);
  const metrics: Metric[] = [
    { label: "Front notch", value: notch > 0.05 ? `${notch.toFixed(1)} mm` : "none", tone: tn(notch <= 0.5, notch <= 2), hint: "saw into the shaft front" },
    { label: "Tray overhang", value: g.fit.tibiaML > 0 ? `+${g.fit.tibiaML.toFixed(1)} mm` : "none", tone: tn(g.fit.tibiaML <= 0.5, g.fit.tibiaML <= 2), hint: "side-to-side, aim ≤ 0" },
    { label: "Gap balance", value: `${gapDiff.toFixed(1)} mm`, tone: tn(gapDiff <= 2, gapDiff <= 3), hint: "straight vs bent, bone only" },
    { label: "Joint line", value: `${g.jointLine > 0 ? "+" : ""}${g.jointLine.toFixed(1)} mm`, tone: tn(Math.abs(g.jointLine) <= 2, Math.abs(g.jointLine) <= 4), hint: "aim within ±2 mm" },
    ...(patella ? [{ label: "Kneecap left", value: `${g.patRemain.toFixed(1)} mm`, tone: tn(g.patRemain >= 12, g.patRemain >= 10), hint: "aim ≥ 12 mm" } as Metric] : []),
  ];

  const e = (explode / 100) * 40; // exploded view distance, mm
  const Z = (d: number) => new THREE.Vector3(0, 0, d);
  const offs: Record<"femur" | "tibia" | "patella", [number, number, number]> = { femur: [0, 0, e], tibia: [0, 0, -e], patella: [0, e, 0] };
  const parts = (["femur", "tibia", "patella"] as const).map((n) => ({ key: n, url: boneUrl(n)!, color: BONE[n], label: n, visible: show[n], opacity: 0.42, position: offs[n], heat: show.fit ? heatFn[n] : null }));
  const pickPart = (id: string) => (ev: any) => {
    ev.stopPropagation();
    tour.stop();
    setSel(id);
  };
  const fPos = g.pf.clone().add(Z(0.5 * e));
  const tPos = g.pt.clone().add(Z(-0.5 * e));
  const iPos = g.pt.clone().add(Z(-0.1 * e));
  const bPos = g.ppos.clone().add(new THREE.Vector3(0, 0.5 * e, 0));
  const sceneNodes = (
    <>
      {show.implants && (
        <>
          <group position={fPos} quaternion={g.qf} onClick={pickPart("femcomp")}>
            <FemoralComponent ml={g.fr.ml} ap={g.fr.ap} material={fam.material === "ti_porous" ? "ti_porous" : fam.material} ps={!!fam.ps} distalT={DISTAL_T} posteriorT={POST_T} anteriorT={ANT_T} />
          </group>
          <group position={tPos} quaternion={g.qt} onClick={pickPart("tray")}>
            <TibialTray ml={g.tr.ml} ap={g.tr.ap} material={fam.material === "tinbn" ? "tinbn" : fam.material === "ti_porous" ? "ti_porous" : "cocr"} pclNotch={!fam.ps} thickness={TRAY_T} />
          </group>
          <group position={iPos} quaternion={g.qt} onClick={pickPart("insert")}>
            <TibialInsert ml={g.tr.ml} ap={g.tr.ap} thickness={g.ins - TRAY_T} pclNotch={!fam.ps} ps={!!fam.ps} />
          </group>
          {patella && show.patella && (
            <group position={bPos} rotation={[Math.PI / 2, 0, 0]} onClick={pickPart("button")}>
              <PatellaButton diameter={g.pat.d} height={g.pat.h} />
            </group>
          )}
        </>
      )}
      {show.cuts && (
        <group onClick={pickPart("cuts")}>
          <CutPlane point={g.pf.clone().add(g.f.ez.clone().multiplyScalar(DISTAL_T)).add(Z(e))} normal={g.f.ez} size={95} />
          <CutPlane point={g.pt.clone().add(Z(-e))} normal={g.t.ez} size={95} color="#2563EB" />
        </group>
      )}
      {show.axes && (
        <>
          <AxisLine a={g.pf.clone().add(Z(e))} b={g.pf.clone().add(g.f.ez.clone().multiplyScalar(170)).add(Z(e))} />
          <AxisLine a={g.pt.clone().add(Z(-e))} b={g.pt.clone().sub(g.t.ez.clone().multiplyScalar(170)).add(Z(-e))} color="#0EA5E9" />
        </>
      )}
      {show.labels && show.implants && (
        <>
          <Callout at={fPos.clone().add(g.f.ez.clone().multiplyScalar(24)).add(g.f.ex.clone().multiplyScalar(g.fr.ml / 2 + 16))} text={`Femur ${fem}`} />
          <Callout at={tPos.clone().add(g.t.ex.clone().multiplyScalar(g.tr.ml / 2 + 16)).sub(Z(4))} text={`Tray ${tray}`} />
          <Callout at={iPos.clone().add(g.t.ez.clone().multiplyScalar(g.ins - 2)).sub(g.t.ex.clone().multiplyScalar(g.tr.ml / 2 + 18))} text={`Insert ${g.ins} mm`} />
          {patella && show.patella && <Callout at={bPos.clone().add(new THREE.Vector3(0, 14, 6))} text={`Button ${g.pat.d}`} />}
        </>
      )}
      {show.labels && show.cuts && (
        <>
          <Callout at={g.pf.clone().add(g.f.ez.clone().multiplyScalar(DISTAL_T)).add(g.f.ex.clone().multiplyScalar(-(g.fr.ml / 2 + 24))).add(Z(e))} text={`Distal cut ${g.cuts.distalMed.toFixed(0)}/${g.cuts.distalLat.toFixed(0)} mm`} tone="red" />
          <Callout at={g.pt.clone().add(g.t.ex.clone().multiplyScalar(-(g.tr.ml / 2 + 24))).add(Z(-e - 4))} text={`Tibial cut ${g.tibHi.toFixed(0)} mm`} />
        </>
      )}
    </>
  );
  const info = tour.info || (sel ? partInfo[sel] : null);

  const viewer = (
    <AnatomyViewer3D
      front={1}
      parts={parts}
      preset={preset}
      scene={sceneNodes}
      display={display}
      section={section}
      resetKey={resetKey}
      onPick={(key) => (tour.stop(), setSel(key))}
      caption={
        <>
          <span className="flex items-center gap-1.5 rounded-md border border-white bg-white/85 px-2 py-1 text-[11.5px] text-ink-secondary shadow-sm">
            <span className="h-2.5 w-2.5 rounded-full ring-1 ring-black/10" style={{ background: MATERIALS[fam.material].color }} /> {MATERIALS[fam.material].label}
          </span>
          <span className="flex items-center gap-1.5 rounded-md border border-white bg-white/85 px-2 py-1 text-[11.5px] text-ink-secondary shadow-sm">
            <span className="h-2.5 w-2.5 rounded-full ring-1 ring-black/10" style={{ background: MATERIALS.pe.color }} /> Plastic insert / button
          </span>
          {show.cuts && <span className="rounded-md border border-white bg-white/85 px-2 py-1 text-[11.5px] text-ink-secondary shadow-sm"><span className="text-[#DC2626]">■</span> femur cut · <span className="text-[#2563EB]">■</span> tibia cut</span>}
          {show.fit && <FitLegend removedOnly removedLabel="Bone removed by the cuts" />}
          <span className="ml-auto rounded-md border border-white bg-white/85 px-2 py-1 text-[11px] text-ink-muted shadow-sm">{ownKnee ? "Built from this patient's front + side X-rays · approximate, demo-grade" : `Demo reconstruction · ${k.input_note}`}</span>
        </>
      }
    >
      <ViewerToolbar
        preset={preset}
        setPreset={setPreset}
        display={display}
        setDisplay={setDisplay}
        section={section}
        setSection={setSection}
        explode={explode}
        setExplode={setExplode}
        layers={[
          { key: "femur", label: "Femur", on: show.femur, toggle: () => setShow((x) => ({ ...x, femur: !x.femur })) },
          { key: "tibia", label: "Tibia", on: show.tibia, toggle: () => setShow((x) => ({ ...x, tibia: !x.tibia })) },
          { key: "patella", label: "Kneecap", on: show.patella, toggle: () => setShow((x) => ({ ...x, patella: !x.patella })) },
          { key: "implants", label: "Implants", on: show.implants, toggle: () => setShow((x) => ({ ...x, implants: !x.implants })) },
          { key: "fit", label: "Fit map", on: show.fit, toggle: () => setShow((x) => ({ ...x, fit: !x.fit })) },
          { key: "cuts", label: "Bone cuts", on: show.cuts, toggle: () => setShow((x) => ({ ...x, cuts: !x.cuts })) },
          { key: "labels", label: "Labels", on: show.labels, toggle: () => setShow((x) => ({ ...x, labels: !x.labels })) },
          { key: "axes", label: "Axes", on: show.axes, toggle: () => setShow((x) => ({ ...x, axes: !x.axes })) },
        ]}
      />
      <div className="absolute left-1/2 top-12 z-10 hidden -translate-x-1/2 flex-col items-center gap-1.5 xl:flex">
        <div className="rounded-xl border border-white bg-white/90 px-4 py-1.5 text-center shadow-md">
          <div className="text-[13px] font-semibold leading-tight text-ink">Knee</div>
          <div className="text-[10.5px] leading-tight text-ink-muted">femur + tibia + kneecap</div>
        </div>
        <FitStatus items={metrics} />
      </div>
      <ViewerCorner onReset={() => setResetKey((x) => x + 1)} onPng={() => exportViewerPng(`${c.id}_knee`)} panelHidden={hidePanel} togglePanel={() => setHidePanel((x) => !x)} full={full} toggleFull={() => setFull((x) => !x)} />
      {info && <PartCard info={info} onClose={() => (tour.stop(), setSel(null))} tour={tour.ctl} />}
      <MetricsBar items={metrics} />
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
    <div className={cx(full ? "fixed inset-0 z-50 bg-white" : "h-[calc(100vh-150px)] min-h-[560px]", "grid overflow-hidden rounded-[12px] border border-line", hidePanel ? "grid-cols-1" : "grid-cols-[minmax(0,1fr)_380px]")}>
      <div className="relative min-h-0">{viewer}</div>
      <aside className={cx("min-h-0 flex-col border-l border-line bg-white", hidePanel ? "hidden" : "flex")}>
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <div className="text-[11.5px] font-medium uppercase tracking-wide text-ink-muted">Total knee · {c.side || k.side}</div>
              <div className="mt-0.5 font-display text-[17px] font-semibold leading-tight text-ink">
                {fam.name.split(" (")[0]} · {fem} / Tray {tray} · {g.ins} mm{patella ? ` · Patella ${g.pat.d}` : ""}
              </div>
            </div>
            <div className="flex shrink-0 flex-col gap-1">
              <button className="btn btn-secondary btn-sm" onClick={runAuto} title="Size and align by the surgical rules">
                <Wand2 className="h-4 w-4" /> Auto-align
              </button>
              <button className="btn btn-secondary btn-sm" onClick={() => (tour.active ? tour.stop() : tour.start())} title="Walk through each part of the plan">
                <Compass className="h-4 w-4" /> {tour.active ? "Stop tour" : "Guided tour"}
              </button>
            </div>
          </div>

          {/* implant type */}
          <div className="rounded-lg border border-line p-3">
            <div className="mb-1.5 flex items-center justify-between text-[11.5px] font-semibold text-ink-secondary">
              Implant type
              {family === pick.id ? <span className="rounded-full bg-[#F1F5FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1E40AF]">Assistant pick</span> : <button className="text-[11px] font-medium text-[#1E40AF] hover:underline" onClick={() => setFamily(pick.id)}>Use assistant pick</button>}
            </div>
            <select
              className="input h-9 w-full py-0 text-[13px]"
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
          <div className="-mt-2 text-[11px] text-ink-muted">Predicted from the 3D bone: <b className="text-ink">{auto.femur}</b> (depth {k.measurements.femur_ap_mm} mm) · shaded = kit ±1</div>
          {chips("Tibial tray (by side-to-side width)", tray, trays.map((r) => r.size), setTray, kitTray)}
          <div className="-mt-2 text-[11px] text-ink-muted">Predicted: <b className="text-ink">{auto.tray}</b> (width {k.measurements.tibia_ml_mm} mm, no overhang)</div>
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

          <SavedVersions items={history} onLoad={loadVersion} />
          <AskAssistant
            context={{ activeView: "knee_planner", case: { procedure: c.procedure, side: c.side, age: c.age, risk_flags: flags.map((f) => f.text) }, knee: { implant: { family: fam.name, material: fam.materialText, fixation: fam.fixation }, bone: k.measurements, chosen: { femur: fem, tray, insert_mm: g.ins, patella: patella ? g.pat.d : null }, alignment: al, cuts: numbers, fit_mm: g.fit, fit_mm_meaning: "implant size minus bone size; negative = implant smaller than the bone (no overhang), positive = implant bigger (overhang)", compatible: g.compatible, accuracy: k.accuracy_reference } }}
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
                {nextLabel || "Next: surgery plan & kit"} <ArrowRight className="h-4 w-4" />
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
