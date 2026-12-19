import React, { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { ArrowRight, CheckCircle2, ChevronDown, Compass, Loader2, RotateCcw, Save, Sparkles, Wand2 } from "lucide-react";
import { AnatomyViewer3D, exportViewerPng, type BoneDisplay, type Section, type ViewPreset } from "../../components/AnatomyViewer3D";
import { AcetabularCup, BoneScrew, CutPlane, HipStem, MATERIALS, stemHeadLocal, stemSection } from "../../components/ImplantMeshes";
import { AxisLine, Callout, FIT, FitLegend, FitStatus, gapColor, MetricsBar, PartCard, SavedVersions, useBonePositions, useFullscreenKeys, useTour, ViewerCorner, ViewerToolbar, WireSphere, type Metric, type PartInfo, type PlanVersion, type Tone } from "../../components/PlannerKit";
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
const RULES = { incl: 40, antev: 15, version: 0, seat: 0, medialise: 0, raise: 0, lat: 0, ap: 0 };
type Align = typeof RULES;

interface StemRow { size: string; length: number; offset: number; width: number }
interface CupRow { od: number; liners: number[] }
const v = (a: number[]) => new THREE.Vector3(a[0], a[1], a[2]);
const deg = Math.PI / 180;

export function HipPlanner({ c, save, onNext, readOnly, nextLabel }: { c: PatientCase; save: (p: Partial<PatientCase>) => Promise<PatientCase>; onNext?: () => void; readOnly?: boolean; nextLabel?: string }) {
  const saved0 = c.plan?.hip;
  const pick = useMemo(() => pickHip(c), [c]);
  const [femur, setFemur] = useState<any>(null);
  const [pelvis, setPelvis] = useState<any>(null);
  const recon = reconOf(c);
  const own = { femur: recon?.femur?.meta || null, pelvis: recon?.pelvis?.meta || null };
  const oneHip = !!own.femur && !own.pelvis; // built from films that show one hip: no patient pelvis
  // 3D bones read from a CT or MRI scan (ml/scan_to_3d.py) instead of two X-rays
  const scan: string | null = (recon as any)?.scan_modality ? String((recon as any).scan_modality).toUpperCase() : null;
  const builtFrom = scan ? `this patient's ${scan} scan` : "this patient's front + side X-rays";
  const ownUrls = useCaseFileUrls(c.id, [...(recon?.femur?.files || []), ...(recon?.pelvis?.files || [])]);
  const [stemCsv, setStemCsv] = useState<Record<string, string>[]>([]);
  const [cupCsv, setCupCsv] = useState<Record<string, string>[]>([]);
  const [widths, setWidths] = useState<Record<string, number>>({});
  const [err, setErr] = useState("");
  const [view, setView] = useState<"femur" | "pelvis">("femur");
  const [preset, setPreset] = useState<ViewPreset>("ap");
  const [full, setFull] = useState(false);
  const [display, setDisplay] = useState<BoneDisplay>("see");
  const [section, setSection] = useState<Section>({ axis: "coronal", pct: 0 });
  const [explode, setExplode] = useState(0);
  const [resetKey, setResetKey] = useState(0);
  const [hidePanel, setHidePanel] = useState(false);
  const [layer, setLayer] = useState({ implants: true, fit: false, cuts: true, labels: true, axes: false, nativeHead: false });
  const [sel, setSel] = useState<string | null>(null);
  const [openMeas, setOpenMeas] = useState(false);
  const [stemFam, setStemFam] = useState<string>(saved0?.stem_family || pick.stem.id);
  const [cupFam, setCupFam] = useState<string>(saved0?.cup_family || pick.cup.id);
  const [headFam, setHeadFam] = useState<string>(saved0?.head_family || pick.head.id);
  const [stem, setStem] = useState<string>(saved0?.stem || "");
  const [cup, setCup] = useState<number>(saved0?.cup_od || 0);
  const [head, setHead] = useState<number>(saved0?.head_mm || 0);
  const [neck, setNeck] = useState<number | null>(saved0?.neck_adj ?? null);
  const [al, setAl] = useState<Align>({ ...RULES, ...(saved0?.align || {}) });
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
  useFullscreenKeys(setFull);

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
    const offOf = (adj: number) => stemHeadLocal(st.offset, NSA_DRAWN, adj).x - al.lat - A.native_offset_mm; // a lateral stem shift lowers offset one-for-one
    const bestNeck = neckOpts.reduce((a, b) => (Math.abs(offOf(b)) < Math.abs(offOf(a)) ? b : a));
    const nAdj = neck ?? bestNeck;
    const hl = stemHeadLocal(st.offset, NSA_DRAWN, nAdj);
    const onAxis = S.clone().add(u.clone().multiplyScalar(H.clone().sub(S).dot(u)));
    const O = onAxis.clone().sub(u.clone().multiplyScalar(hl.z)).add(u.clone().multiplyScalar(al.seat)).add(med.clone().multiplyScalar(-al.lat)).add(yAx.clone().multiplyScalar(al.ap));
    const newHead = O.clone().add(med.clone().multiplyScalar(hl.x)).add(u.clone().multiplyScalar(hl.z));
    const LT = v(A.lesser_trochanter);
    // Neck cut: where the neck axis leaves the stem's medial (calcar) edge — matches the drawn stem body
    // (medial edge ≈ 1.76 × distal width from the axis). Measured up from the top of the lesser trochanter.
    const beta = ((180 - NSA_DRAWN) * Math.PI) / 180;
    const s0 = stemSection(0, st.length, st.width);
    const medEdge = s0.cx + s0.ml / 2;
    const cutAboveLT = O.clone().sub(LT).dot(u) + medEdge / Math.tan(beta);
    // the cut plane: square to the drawn neck axis, through the calcar point at that height
    const neckDir = med.clone().multiplyScalar(Math.sin(beta)).add(u.clone().multiplyScalar(Math.cos(beta))).normalize();
    const C = O.clone().add(u.clone().multiplyScalar(medEdge / Math.tan(beta))).add(med.clone().multiplyScalar(medEdge));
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
    return { st, H, S, onAxis, newHead, O, q, u, med, nAdj, bestNeck, cutAboveLT, neckDir, C, fill, legLength: newHead.clone().sub(H).dot(u), offsetChange: offOf(nAdj), n, cc, qc, screws, Rc, P };
  }, [femur, pelvis, tables, auto, stem, cupRow, cup, al, neck, side, CF, neckOpts.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- fit maps: colour each bone vertex by how much bone is left around the implant (or purple if cut away)
  const femurUrl = femur ? (own.femur ? ownUrls[`${femur.case_id}.stl`] : demoUrl(`${femur.case_id}.stl`)) : undefined;
  const pelvisUrl = pelvis ? (own.pelvis ? ownUrls[`${pelvis.case_id}.stl`] : demoUrl(`${pelvis.case_id}.stl`)) : undefined;
  const femPos = useBonePositions(femurUrl);
  const pelPos = useBonePositions(pelvisUrl);
  const fitFemur = useMemo(() => {
    if (!g || !femPos) return null;
    const nv = femPos.length / 3;
    const col = new Float32Array(nv * 3);
    const { O, med, u, C, neckDir } = g;
    const y = new THREE.Vector3().crossVectors(u, med);
    const L = g.st.length;
    const secs = Array.from({ length: 41 }, (_, i) => stemSection(i / 40, L, g.st.width));
    let minGap = Infinity;
    let outside = 0;
    for (let i = 0; i < nv; i++) {
      const x = femPos[3 * i], yy = femPos[3 * i + 1], z = femPos[3 * i + 2];
      const px = x - O.x, py = yy - O.y, pz = z - O.z;
      const lx = px * med.x + py * med.y + pz * med.z;
      const ly = px * y.x + py * y.y + pz * y.z;
      const lz = px * u.x + py * u.y + pz * u.z;
      const cx_ = x - C.x, cy = yy - C.y, cz = z - C.z;
      let c = FIT.bone;
      if (cx_ * neckDir.x + cy * neckDir.y + cz * neckDir.z > 0 && cx_ * u.x + cy * u.y + cz * u.z > -40) c = FIT.removed;
      else if (lz <= 0 && lz >= -L) {
        const f = -lz / L;
        const s = secs[Math.round(f * 40)];
        const dx = lx - s.cx;
        const rr = Math.hypot(dx / (s.ml / 2), ly / (s.ap / 2));
        const rad = Math.hypot(dx, ly);
        const gap = rr > 1e-6 ? rad * (1 - 1 / rr) : -s.ml / 2;
        c = gapColor(gap);
        if (f > 0.04 && f < 0.95) {
          if (gap < minGap) minGap = gap;
          if (gap < 0) outside++;
        }
      }
      col[3 * i] = c.r;
      col[3 * i + 1] = c.g;
      col[3 * i + 2] = c.b;
    }
    return { col, minGap, outside };
  }, [g, femPos]);
  /** Centre the stem in the bone, as broaching along the canal does: small rotation (version), sideways and
   *  front/back moves that keep the drawn stem farthest from the outer cortex. Seating (leg length) is not moved. */
  const findCentre = (): Pick<Align, "version" | "lat" | "ap"> | null => {
    if (!g || !femPos) return null;
    const L = g.st.length;
    const secs = Array.from({ length: 41 }, (_, i) => stemSection(i / 40, L, g.st.width));
    const yNow = new THREE.Vector3().crossVectors(g.u, g.med);
    const O0 = g.O.clone().sub(g.med.clone().multiplyScalar(-al.lat)).sub(yNow.clone().multiplyScalar(al.ap));
    const med0 = g.med.clone().applyAxisAngle(g.u, -al.version * deg);
    // bone points in the stem's height band, below the neck cut (cut moves little with these small shifts)
    const pts: number[] = [];
    for (let i = 0; i < femPos.length; i += 3) {
      const dx = femPos[i] - O0.x, dy = femPos[i + 1] - O0.y, dz = femPos[i + 2] - O0.z;
      const lz = dx * g.u.x + dy * g.u.y + dz * g.u.z;
      const cx_ = femPos[i] - g.C.x, cy = femPos[i + 1] - g.C.y, cz = femPos[i + 2] - g.C.z;
      const aboveCut = cx_ * g.neckDir.x + cy * g.neckDir.y + cz * g.neckDir.z > 0 && cx_ * g.u.x + cy * g.u.y + cz * g.u.z > -40;
      if (!aboveCut && lz <= -0.04 * L && lz >= -0.95 * L) pts.push(dx, dy, dz, lz);
    }
    let best = { version: 0, lat: 0, ap: 0 };
    let bestScore = Infinity;
    for (let ver = -10; ver <= 10; ver += 5)
      for (let lat = 0; lat <= 6; lat += 2)
        for (let ap = -4; ap <= 4; ap += 2) {
          const med = med0.clone().applyAxisAngle(g.u, ver * deg);
          const yy = new THREE.Vector3().crossVectors(g.u, med);
          const sx = -lat * 1, sy = ap; // shift of the stem in (med, y)
          let out = 0;
          let mn = Infinity;
          for (let k = 0; k < pts.length; k += 4) {
            const lx = pts[k] * med.x + pts[k + 1] * med.y + pts[k + 2] * med.z - sx;
            const ly = pts[k] * yy.x + pts[k + 1] * yy.y + pts[k + 2] * yy.z - sy;
            const sc = secs[Math.round((-pts[k + 3] / L) * 40)];
            const dx = lx - sc.cx;
            const rr = Math.hypot(dx / (sc.ml / 2), ly / (sc.ap / 2));
            const gap = Math.hypot(dx, ly) * (1 - 1 / Math.max(rr, 1e-6));
            if (gap < 0) out++;
            if (gap < mn) mn = gap;
          }
          // fewest points through the cortex, then the widest margin; small preference for small moves
          const score = out * 1000 - Math.min(mn, 4) * 10 + Math.abs(ver) * 0.2 + lat * 0.3 + Math.abs(ap) * 0.3;
          if (score < bestScore) {
            bestScore = score;
            best = { version: ver, lat, ap };
          }
        }
    return best;
  };
  const centred = useRef(!!saved0?.align);
  const [ctr, setCtr] = useState<Pick<Align, "version" | "lat" | "ap"> | null>(null);
  useEffect(() => {
    // a new plan starts centred in the bone; a saved plan keeps the surgeon's values
    if (centred.current || !g || !femPos) return;
    centred.current = true;
    const c0 = findCentre();
    if (c0) {
      setCtr(c0);
      setAl((a) => ({ ...a, ...c0 }));
    }
  }, [g, femPos]); // eslint-disable-line react-hooks/exhaustive-deps
  const fitPelvis = useMemo(() => {
    if (!g || !pelPos) return null;
    const nv = pelPos.length / 3;
    const col = new Float32Array(nv * 3);
    const { cc, n } = g;
    const R = g.Rc;
    let minWall = Infinity;
    for (let i = 0; i < nv; i++) {
      const dx = pelPos[3 * i] - cc.x, dy = pelPos[3 * i + 1] - cc.y, dz = pelPos[3 * i + 2] - cc.z;
      const r = Math.hypot(dx, dy, dz);
      const dn = dx * n.x + dy * n.y + dz * n.z;
      let c = FIT.bone;
      if (r < R && dn < R * 0.15) c = FIT.removed;
      else if (dn < 0 && r < R + 15) {
        c = gapColor(r - R);
        if (dn < -0.5 * R && r - R < minWall) minWall = r - R;
      }
      col[3 * i] = c.r;
      col[3 * i + 1] = c.g;
      col[3 * i + 2] = c.b;
    }
    return { col, minWall };
  }, [g, pelPos]);
  const femHeat = useMemo(() => (fitFemur ? () => fitFemur.col : null), [fitFemur]);
  const pelHeat = useMemo(() => (fitPelvis ? () => fitPelvis.col : null), [fitPelvis]);

  // ---- parts that can be clicked, and the guided tour through them
  const partInfo = useMemo<Record<string, PartInfo>>(() => {
    if (!g || !femur || !pelvis) return {};
    const m = femur.measurements;
    const mineF = !!own.femur, mineP = !!own.pelvis;
    return {
      femur: { id: "femur", view: "femur", preset: "ap", title: scan ? `Femur — 3D from ${scan} scan` : "Femur — 3D from two X-rays", lines: [mineF ? `Built from ${builtFrom}.` : "Demo femur built from real hip films (front + side).", `Head ${m.head_diameter_mm.toFixed(1)} mm, canal ${m.canal_width_mm.toFixed(1)} mm (measured on the 3D bone).`, scan ? `Bone found by TotalSegmentator: ${femur.reconstruction_qa?.femur_dice_vs_hand_masks ?? "?"} Dice vs the scan's hand outlines.${femur.anatomy_note ? " " + femur.anatomy_note : ""}` : "Femur model: 92.95% Dice on simulated test films (4-model ensemble). Real films are not scored yet.", "Turn on Fit map (Tools → Layers) to see the bone left around the stem."] },
      stem: { id: "stem", view: "femur", preset: "ap", title: `${SF.name} stem · size ${stem}`, lines: [`${SF.materialText}, ${SF.fixation}.`, `Length ${g.st.length} mm, offset ${g.st.offset} mm (brochure); width about ${g.st.width.toFixed(0)} mm (estimate).`, `Canal fill about ${g.fill.toFixed(0)}% of a ${m.canal_width_mm.toFixed(1)} mm canal.`, "Size is picked by canal width; the kit carries one size each side."] },
      head: { id: "head", view: "femur", preset: "iso", title: `${HF.name} head · ${head} mm`, lines: [`Neck length ${g.nAdj >= 0 ? "+" : ""}${g.nAdj} mm (chosen to restore offset).`, `Leg length ${g.legLength >= 0 ? "+" : ""}${g.legLength.toFixed(1)} mm, offset ${g.offsetChange >= 0 ? "+" : ""}${g.offsetChange.toFixed(1)} mm vs the native hip.`, "The blue wire ball (Layers → Native head) is the patient's own head for comparison."] },
      neckcut: { id: "neckcut", view: "femur", preset: "ap", title: "Neck cut", lines: [`${g.cutAboveLT.toFixed(1)} mm above the top of the lesser trochanter.`, "About 45° to the shaft, square to the stem's neck.", "Purple on the fit map = bone removed by this cut."] },
      pelvis: { id: "pelvis", view: "pelvis", preset: "ap", title: scan ? `Pelvis — 3D from ${scan} scan` : "Pelvis — 3D from two X-rays", lines: [mineP ? `Built from ${builtFrom}.` : oneHip ? "This patient's films show one hip only, so no pelvis was built. This is the demo pelvis, for showing the cup only." : `Demo pelvis: ${pelvis.input_note}.`, scan ? `Bone found by TotalSegmentator: ${pelvis.reconstruction_qa?.pelvis_dice_vs_hand_masks ?? "?"} Dice vs the scan's hand outlines.` : `Pelvis model: ${pelvis.accuracy_reference?.simulated_films_translator_ensemble_dice_pct ?? "?"}% Dice on 40 simulated test films.`, "Fit map: purple = bone reamed away; colours behind the cup = bone left."] },
      cup: { id: "cup", view: "pelvis", preset: "ap", title: `${CF.name} cup · ${cup} mm`, lines: [`${CF.materialText}, ${CF.fixation}.`, `Tilt ${al.incl}°, forward ${al.antev}° (safe zone 40 ± 10° / 15 ± 10°).`, `Ream to ${CF.fixation === "cemented" ? cup + 2 : cup - 1} mm.`, `Size from head ${m.head_diameter_mm.toFixed(1)} mm + ${SOCKET_ALLOWANCE_MM} mm — an estimate; confirm on the AP X-ray.`] },
      ...(g.screws.some((x) => x.len) ? { screws: { id: "screws", view: "pelvis", preset: "lat", title: "Cup screws", lines: [...g.screws.filter((x) => x.len).map((x) => `${x.name}: ${x.len} mm, 6.5 mm cancellous (bone along the path ≈ ${x.bone} mm).`), "Only in the back-upper quarter of the cup (safe zone)."] } } : {}),
    };
  }, [g, femur, pelvis, SF, CF, HF, stem, cup, head, al, scan]); // eslint-disable-line react-hooks/exhaustive-deps
  const tourSteps = useMemo(() => ["femur", "stem", "head", "neckcut", "pelvis", "cup", "screws"].map((k) => partInfo[k]).filter(Boolean), [partInfo]);
  const tour = useTour(tourSteps, (p) => {
    if (p.view) setView(p.view as "femur" | "pelvis");
    if (p.preset) setPreset(p.preset);
    if (p.id === "neckcut") setLayer((l) => ({ ...l, cuts: true }));
    setSel(null);
  });

  if (err) return <ErrorNote>{err}</ErrorNote>;
  if (!femur || !pelvis || !tables || !auto || !g || !cupRow || ((own.femur || own.pelvis) && !Object.keys(ownUrls).length)) return <Loading label="Loading 3D hip…" />;

  const runAuto = () => {
    const c0 = findCentre();
    if (c0) setCtr(c0);
    setAl({ ...RULES, ...(c0 || {}) });
    setStem(auto.stem);
    setCup(auto.cup);
    setNeck(null);
    setSaved(false);
  };
  const setA = (k: keyof Align, x: number) => {
    setAl((a) => ({ ...a, [k]: x }));
    setView(k === "seat" || k === "version" || k === "lat" || k === "ap" ? "femur" : "pelvis");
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
  const femurLen = Math.max(...((femur.extents_mm as number[]) || [999]));
  if (scan && femurLen < 150) notes.push({ tone: "bad", text: `This 3D femur is only ${femurLen.toFixed(0)} mm long (the scan stops high on the thigh). Stem size and position cannot be checked on it; use the head size and the cup only.` });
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
    bone_around_stem_min_mm: fitFemur ? +fitFemur.minGap.toFixed(1) : null,
    cup_inclination_deg: al.incl,
    cup_anteversion_deg: al.antev,
    cup_centre_shift_mm: { medial: al.medialise, up: al.raise },
    ream_to_mm: CF.fixation === "cemented" ? cup + 2 : cup - 1,
    screws: g.screws.filter((s) => s.len).map((s) => ({ path: s.name, length_mm: s.len })),
  };
  const history: PlanVersion[] = (saved0?.history as PlanVersion[]) || [];
  const savePlan = async () => {
    setSaving(true);
    const prev: PlanVersion[] = saved0
      ? [{ saved_at: saved0.saved_at, summary: `Stem ${saved0.stem} · Cup ${saved0.cup_od} · Head ${saved0.head_mm}`, data: { stem_family: saved0.stem_family, cup_family: saved0.cup_family, head_family: saved0.head_family, stem: saved0.stem, cup_od: saved0.cup_od, head_mm: saved0.head_mm, neck_adj: saved0.neck_adj, align: saved0.align } }, ...history].slice(0, 5)
      : [];
    await save({
      status: c.plan?.kit_request ? "kit_requested" : "planned",
      plan: { brief: null,
        hip: {
          stem_family: stemFam, stem_family_name: SF.name, cup_family: cupFam, cup_family_name: CF.name, head_family: headFam, head_family_name: HF.name,
          stem_fixation: SF.fixation, cup_fixation: CF.fixation, stem, cup_od: cup, head_mm: head, neck_adj: g.nAdj,
          kit_stems: kitStems, kit_cups: kitCups, align: al, numbers, femur_case: femur.case_id, pelvis_case: pelvis.case_id, saved_at: new Date().toISOString(),
          history: prev,
        },
      },
    } as any);
    setSaving(false);
    setSaved(true);
  };
  const loadVersion = (vv: PlanVersion) => {
    const d = vv.data;
    if (d.stem_family) setStemFam(d.stem_family);
    if (d.cup_family) setCupFam(d.cup_family);
    if (d.head_family) setHeadFam(d.head_family);
    if (d.stem) setStem(d.stem);
    if (d.cup_od) setCup(d.cup_od);
    if (d.head_mm) setHead(d.head_mm);
    setNeck(d.neck_adj ?? null);
    if (d.align) setAl(d.align);
    setSaved(false);
  };

  // ---- live fit numbers for the view on screen
  const tn = (ok: boolean, warn: boolean): Tone => (ok ? "good" : warn ? "warn" : "bad");
  const metrics: Metric[] =
    view === "femur"
      ? [
          fitFemur
            ? { label: "Bone around stem", value: fitFemur.minGap < -1 ? `${(-fitFemur.minGap).toFixed(1)} mm through` : `${Math.max(0, fitFemur.minGap).toFixed(1)} mm`, tone: tn(fitFemur.minGap >= 2, fitFemur.minGap >= -1), hint: fitFemur.minGap < -1 ? "stem passes the outer surface: move or downsize" : "thinnest bone left, to outer surface" }
            : { label: "Bone around stem", value: "…", tone: "good", hint: "measuring" },
          SF.fixation === "cemented"
            ? { label: "Cement mantle", value: `${((m.canal_width_mm - g.st.width) / 2).toFixed(1)} mm`, tone: tn((m.canal_width_mm - g.st.width) / 2 >= 2, (m.canal_width_mm - g.st.width) / 2 >= 1), hint: "each side, aim ≥ 2 mm" }
            : { label: "Canal fill", value: `${g.fill.toFixed(0)}%`, tone: tn(g.fill >= 80 && g.fill <= 100, g.fill >= 70 && g.fill <= 108), hint: "aim 80–95% press-fit" },
          { label: "Leg length", value: `${g.legLength >= 0 ? "+" : ""}${g.legLength.toFixed(1)} mm`, tone: tn(Math.abs(g.legLength) <= 3, Math.abs(g.legLength) <= 6), hint: "aim within ±3 mm" },
          { label: "Offset", value: `${g.offsetChange >= 0 ? "+" : ""}${g.offsetChange.toFixed(1)} mm`, tone: tn(Math.abs(g.offsetChange) <= 4, Math.abs(g.offsetChange) <= 7), hint: "aim within ±4 mm" },
        ]
      : [
          { label: "Cup tilt", value: `${al.incl}°`, tone: tn(al.incl >= 30 && al.incl <= 50, false), hint: "safe zone 30–50°" },
          { label: "Cup forward", value: `${al.antev}°`, tone: tn(al.antev >= 5 && al.antev <= 25, false), hint: "safe zone 5–25°" },
          fitPelvis && Number.isFinite(fitPelvis.minWall)
            ? { label: "Bone behind cup", value: `${fitPelvis.minWall.toFixed(1)} mm`, tone: tn(fitPelvis.minWall >= 4, fitPelvis.minWall >= 2), hint: "thinnest wall left" }
            : { label: "Bone behind cup", value: "…", tone: "good", hint: "measuring" },
          { label: "Screws", value: CF.fixation === "cemented" ? "none" : numbers.screws.length ? numbers.screws.map((s) => `${s.length_mm}`).join(" + ") + " mm" : "skip", tone: CF.fixation === "cemented" || numbers.screws.length ? "good" : "warn", hint: "back-upper quarter only" },
        ];

  const isOwn = view === "femur" ? !!own.femur : !!own.pelvis;
  const e = (explode / 100) * 40; // exploded view distance, mm
  const parts =
    view === "femur"
      ? [{ key: "femur", url: femurUrl!, color: "#E9DFC9", label: "Femur", opacity: 0.4, heat: layer.fit ? femHeat : null }]
      : [{ key: "pelvis", url: pelvisUrl!, color: "#E9DFC9", label: "Pelvis", opacity: 0.4, heat: layer.fit ? pelHeat : null }];
  const pickPart = (id: string) => (ev: any) => {
    ev.stopPropagation();
    tour.stop();
    setSel(id);
  };
  const stemPos = g.O.clone().add(g.u.clone().multiplyScalar(e));
  const cupPos = g.cc.clone().add(g.n.clone().multiplyScalar(e));
  const scene =
    view === "femur" ? (
      <>
        {layer.implants && (
          <group position={stemPos} quaternion={g.q} onClick={pickPart("stem")}>
            <HipStem length={g.st.length} offset={g.st.offset} neckAngle={NSA_DRAWN} distalWidth={g.st.width} material={SF.material} headD={head} headMaterial={HF.material} neckAdj={g.nAdj} headLift={e * 0.6} />
          </group>
        )}
        {layer.cuts && (
          <group onClick={pickPart("neckcut")}>
            <CutPlane point={g.C} normal={g.neckDir} size={58} color="#7C3AED" />
          </group>
        )}
        {layer.axes && (
          <>
            <AxisLine a={g.S.clone().sub(g.u.clone().multiplyScalar(20))} b={g.onAxis.clone().add(g.u.clone().multiplyScalar(30))} />
            <AxisLine a={g.onAxis} b={g.H} color="#0EA5E9" />
          </>
        )}
        {layer.nativeHead && <WireSphere at={g.H} r={m.head_diameter_mm / 2} />}
        {layer.labels && (
          <>
            {layer.implants && <Callout at={stemPos.clone().sub(g.u.clone().multiplyScalar(g.st.length * 0.55)).sub(g.med.clone().multiplyScalar(26))} text={`Stem ${stem}`} />}
            {layer.implants && <Callout at={g.newHead.clone().add(g.u.clone().multiplyScalar(head / 2 + 9 + e))} text={`Head ${head}${g.nAdj ? ` (${g.nAdj > 0 ? "+" : ""}${g.nAdj})` : ""}`} />}
            {layer.cuts && <Callout at={g.C.clone().add(g.med.clone().multiplyScalar(22))} text={`Neck cut ${g.cutAboveLT.toFixed(0)} mm ↑ LT`} tone="violet" />}
          </>
        )}
      </>
    ) : (
      <>
        {layer.implants && (
          <>
            <group position={cupPos} quaternion={g.qc} onClick={pickPart("cup")}>
              <AcetabularCup od={cup} headD={head} cupMaterial={CF.material} headMaterial={HF.material} dual={!!CF.dual} linerMaterial="pe" />
            </group>
            {g.screws.filter((s) => s.len).map((s) => (
              <group key={s.name} onClick={pickPart("screws")}>
                <BoneScrew from={cupPos.clone().add(s.dir.clone().multiplyScalar(g.Rc - 2))} dir={s.dir} length={s.len} />
              </group>
            ))}
          </>
        )}
        {layer.axes && <AxisLine a={g.cc} b={g.cc.clone().add(g.n.clone().multiplyScalar(70))} />}
        {layer.labels && layer.implants && (
          <>
            <Callout at={cupPos.clone().add(g.n.clone().multiplyScalar(g.Rc + 14))} text={`Cup ${cup} · ${al.incl}°/${al.antev}°`} />
            {g.screws.filter((s) => s.len).map((s) => (
              <Callout key={s.name} at={cupPos.clone().add(s.dir.clone().multiplyScalar(g.Rc + s.len + 4))} text={`${s.len} mm`} />
            ))}
          </>
        )}
      </>
    );
  const info = tour.info || (sel ? partInfo[sel] : null);

  const famSelect = (label: string, list: Family[], value: string, set: (x: string) => void, pk: { id: string; why: string[] }) => {
    const f = byId(list, value);
    return (
      <div className="rounded-lg border border-line p-2.5">
        <div className="mb-1 flex items-center justify-between text-[11.5px] font-semibold text-ink-secondary">
          {label}
          {value === pk.id ? <span className="rounded-full bg-[#F1F5FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1E40AF]">Assistant pick</span> : <button className="text-[11px] font-medium text-[#1E40AF] hover:underline" onClick={() => set(pk.id)}>Use assistant pick</button>}
        </div>
        <select
          className="input h-9 w-full py-0 text-[13px]"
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
          {unit} <span className="text-ink-muted">{ctr && (k === "version" || k === "lat" || k === "ap") ? `(centred ${ctr[k]}${unit})` : `(rule ${RULES[k]}${unit})`}</span>
        </span>
      </div>
      <input type="range" min={min} max={max} step={step} value={al[k]} onChange={(e) => setA(k, Number(e.target.value))} className="w-full accent-[#1E40AF]" />
    </label>
  );
  const chip = (on: boolean, inKit: boolean) => cx("h-8 min-w-8 rounded-md border px-2 font-mono text-[12.5px]", on ? "border-[#1E40AF] bg-[#1E40AF] text-white" : inKit ? "border-[#BFD0F5] bg-[#F1F5FF] text-[#1E40AF]" : "border-line text-ink-secondary");

  return (
    <div className={cx(full ? "fixed inset-0 z-50 bg-white" : "h-[calc(100vh-150px)] min-h-[560px]", "grid overflow-hidden rounded-[12px] border border-line", hidePanel ? "grid-cols-1" : "grid-cols-[minmax(0,1fr)_380px]")}>
      <div className="relative min-h-0">
        <AnatomyViewer3D
          front={1}
          key={view}
          parts={parts}
          preset={preset}
          scene={scene}
          display={display}
          section={section}
          resetKey={resetKey}
          onPick={(k) => (tour.stop(), setSel(k))}
          caption={
            <>
              <span className="flex items-center gap-1.5 rounded-md border border-white bg-white/85 px-2 py-1 text-[11.5px] text-ink-secondary shadow-sm">
                <span className="h-2.5 w-2.5 rounded-full ring-1 ring-black/10" style={{ background: MATERIALS[view === "femur" ? SF.material : CF.material].color }} /> {MATERIALS[view === "femur" ? SF.material : CF.material].label}
              </span>
              <span className="flex items-center gap-1.5 rounded-md border border-white bg-white/85 px-2 py-1 text-[11.5px] text-ink-secondary shadow-sm">
                <span className="h-2.5 w-2.5 rounded-full ring-1 ring-black/10" style={{ background: MATERIALS[HF.material].color }} /> {HF.name} {head} mm
              </span>
              {layer.fit && <FitLegend removedLabel={view === "femur" ? "Removed by neck cut" : "Reamed away"} />}
              <span className="ml-auto rounded-md border border-white bg-white/85 px-2 py-1 text-[11px] text-ink-muted shadow-sm">{isOwn ? `Built from ${builtFrom} · approximate, demo-grade` : view === "pelvis" && oneHip ? "Demo pelvis · this patient's films show one hip only" : `Demo reconstruction · ${view === "femur" ? "real hip films (femur model)" : pelvis.input_note}`}</span>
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
              { key: "implants", label: "Implants", on: layer.implants, toggle: () => setLayer((l) => ({ ...l, implants: !l.implants })) },
              { key: "fit", label: "Fit map", on: layer.fit, toggle: () => setLayer((l) => ({ ...l, fit: !l.fit })) },
              { key: "cuts", label: "Neck cut", on: layer.cuts, toggle: () => setLayer((l) => ({ ...l, cuts: !l.cuts })) },
              { key: "labels", label: "Labels", on: layer.labels, toggle: () => setLayer((l) => ({ ...l, labels: !l.labels })) },
              { key: "axes", label: "Axes", on: layer.axes, toggle: () => setLayer((l) => ({ ...l, axes: !l.axes })) },
              { key: "nativeHead", label: "Native head", on: layer.nativeHead, toggle: () => setLayer((l) => ({ ...l, nativeHead: !l.nativeHead })) },
            ]}
          />
          <div className="absolute left-1/2 top-12 z-10 hidden -translate-x-1/2 flex-col items-center gap-1.5 xl:flex">
            <div className="flex gap-1 rounded-xl border border-white bg-white/90 p-1 shadow-md">
              {(["femur", "pelvis"] as const).map((x) => (
                <button key={x} onClick={() => setView(x)} className={cx("rounded-lg px-4 py-1.5 text-left transition", view === x ? "bg-[#1E40AF] text-white shadow-sm" : "text-ink-secondary hover:bg-[#F1F5FF]")}>
                  <div className="text-[13px] font-semibold leading-tight">{x === "femur" ? "Femur" : "Pelvis"}</div>
                  <div className={cx("text-[10.5px] leading-tight", view === x ? "text-white/80" : "text-ink-muted")}>{x === "femur" ? "stem + head" : "cup + liner + screws"}</div>
                </button>
              ))}
            </div>
            <FitStatus items={metrics} />
          </div>
          <ViewerCorner onReset={() => setResetKey((k) => k + 1)} onPng={() => exportViewerPng(`${c.id}_hip_${view}`)} panelHidden={hidePanel} togglePanel={() => setHidePanel((x) => !x)} full={full} toggleFull={() => setFull((x) => !x)} />
          {info && <PartCard info={info} onClose={() => (tour.stop(), setSel(null))} tour={tour.ctl} />}
          <MetricsBar items={metrics} />
        </AnatomyViewer3D>
      </div>
      <aside className={cx("min-h-0 flex-col border-l border-line bg-white", hidePanel ? "hidden" : "flex")}>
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
            <div className="flex shrink-0 flex-col gap-1">
              <button className="btn btn-secondary btn-sm" onClick={runAuto} title="Size and align by the surgical rules">
                <Wand2 className="h-4 w-4" /> Auto-align
              </button>
              <button className="btn btn-secondary btn-sm" onClick={() => (tour.active ? tour.stop() : tour.start())} title="Walk through each part of the plan">
                <Compass className="h-4 w-4" /> {tour.active ? "Stop tour" : "Guided tour"}
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-line">
            <button className="flex w-full items-center justify-between px-3 py-2 text-[11.5px] font-semibold text-ink-secondary" onClick={() => setOpenMeas((x) => !x)}>
              3D bone measurements
              <ChevronDown className={cx("h-4 w-4 transition", openMeas && "rotate-180")} />
            </button>
            {openMeas && (
              <table className="w-full border-t border-line text-[12px]">
                <tbody>
                  {[
                    ["Femoral head Ø", `${m.head_diameter_mm.toFixed(1)} mm`, "sphere fit; drives head and cup"],
                    ["Canal width", `${m.canal_width_mm.toFixed(1)} mm`, "picks the stem size"],
                    ...(m.cortical_outer_diameter_mm ? [["Shaft outer Ø", `${Number(m.cortical_outer_diameter_mm).toFixed(1)} mm`, "outer cortex"]] : []),
                    ...(m.sphere_fit_rmse_mm != null ? [["Head sphere fit error", `${Number(m.sphere_fit_rmse_mm).toFixed(2)} mm`, "lower = rounder head"]] : []),
                    ["Neck-shaft angle", m.neck_shaft_angle_deg != null && Number.isFinite(m.neck_shaft_angle_deg) ? `${Number(m.neck_shaft_angle_deg).toFixed(0)}°` : "not measured", "reference only — not used for sizing"],
                    ["Native offset", `${femur.auto_align.native_offset_mm.toFixed(1)} mm`, "head centre to shaft axis"],
                  ].map(([l, val, h]) => (
                    <tr key={l} className="border-b border-line/60 last:border-0" title={h}>
                      <td className="px-3 py-1.5 text-ink-secondary">{l}</td>
                      <td className="px-3 py-1.5 text-right font-mono text-ink">{val}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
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
              Predicted from the canal: <b className="text-ink">{auto.stem}</b> · shaded = kit ±1 · length {g.st.length} mm · offset {g.st.offset} mm (brochure) · width ~{g.st.width.toFixed(0)} mm (estimate)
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
            <div className="mt-1 text-[11px] text-ink-muted">
              Predicted: <b className="text-ink">{auto.cup}</b> mm (head {m.head_diameter_mm.toFixed(1)} + {SOCKET_ALLOWANCE_MM} mm = {auto.socket.toFixed(1)} mm socket, estimate)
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
                {slider("Stem sideways (+ = toward lateral)", "lat", -4, 8, 1, " mm", "Auto-align centres the stem in the bone; a lateral move lowers offset one-for-one")}
                {slider("Stem front / back (+ = forward)", "ap", -6, 6, 1, " mm", "Auto-align centres the stem front-to-back in the upper femur")}
                <div className="flex justify-end">
                  <button className="flex items-center gap-1 text-[11px] font-medium text-[#1E40AF] hover:underline" onClick={() => setAl({ ...RULES, ...(ctr || {}) })}>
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
            <div className="px-3 pb-2 text-[10.5px] text-ink-muted">From the 3D models. {own.femur && own.pelvis ? `Femur and pelvis both built from ${builtFrom}.` : own.femur ? "Femur from this patient; pelvis is a demo reconstruction (a different person)." : "Femur and pelvis are separate demo reconstructions (different people)."} Approximate, demo-grade.</div>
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
          <SavedVersions items={history} onLoad={loadVersion} />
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
                {nextLabel || "Next: surgery plan & kit"} <ArrowRight className="h-4 w-4" />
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
