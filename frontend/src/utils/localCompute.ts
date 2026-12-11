import * as THREE from "three";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import QRCode from "qrcode";
import type {
  CatalogItem,
  FemurMeasurements,
  KitRecommendation,
  MeshPayload,
  SimulationParamsState,
  SimulationResult,
  SizePrediction,
  TrackingEventRecord,
} from "../types";
import { sizeName } from "./sizes";

export function parseCsv(text: string): Record<string, string>[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];
  const headers = lines[0].split(",").map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const vals = line.split(",");
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      row[h] = (vals[idx] ?? "").trim();
    });
    return row;
  });
}

export function parseCatalogCsv(text: string): CatalogItem[] {
  return parseCsv(text).map((r) => ({
    size_id: Number(r.size_id),
    size_label: r.size_label,
    head_diameter_mm: Number(r.head_diameter_mm),
    neck_shaft_angle_deg: Number(r.neck_shaft_angle_deg),
    canal_width_mm: Number(r.canal_width_mm),
    stem_length_mm: Number(r.stem_length_mm || 125),
    proximal_width_mm: Number(r.proximal_width_mm || Number(r.canal_width_mm) * 1.15),
    distal_width_mm: Number(r.distal_width_mm || Number(r.canal_width_mm) * 0.66),
    offset_mm: Number(r.offset_mm || 40),
    unit_cost_usd: Number(r.unit_cost_usd || 500),
    head_modular: r.head_modular === "True",
    is_synthetic: r.is_synthetic !== "False",
    synthetic_note: r.synthetic_note || "SYNTHETIC CATALOG - DEMO ONLY",
  }));
}

export interface UsageRow {
  case_id: string;
  hospital: string;
  size_id: number;
  is_synthetic: boolean;
}

export function parseUsageCsv(text: string): UsageRow[] {
  return parseCsv(text).map((r) => ({
    case_id: r.case_id,
    hospital: r.hospital,
    size_id: Number(r.size_id),
    is_synthetic: r.is_synthetic !== "False",
  }));
}

export function parseStlToMeshPayload(buffer: ArrayBuffer): MeshPayload {
  const loader = new STLLoader();
  const geom = loader.parse(buffer);
  const posAttr = geom.getAttribute("position");
  const rawCount = posAttr.count;

  // Deduplicate vertices cleanly for fast browser computation and compact buffers
  const vertMap = new Map<string, number>();
  const vertices: number[][] = [];
  const faces: number[][] = [];

  const bmin = [Infinity, Infinity, Infinity];
  const bmax = [-Infinity, -Infinity, -Infinity];

  const getIdx = (x: number, y: number, z: number): number => {
    const key = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
    const found = vertMap.get(key);
    if (found !== undefined) return found;
    const idx = vertices.length;
    vertices.push([x, y, z]);
    vertMap.set(key, idx);
    if (x < bmin[0]) bmin[0] = x;
    if (y < bmin[1]) bmin[1] = y;
    if (z < bmin[2]) bmin[2] = z;
    if (x > bmax[0]) bmax[0] = x;
    if (y > bmax[1]) bmax[1] = y;
    if (z > bmax[2]) bmax[2] = z;
    return idx;
  };

  for (let i = 0; i + 2 < rawCount; i += 3) {
    const i0 = getIdx(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i));
    const i1 = getIdx(posAttr.getX(i + 1), posAttr.getY(i + 1), posAttr.getZ(i + 1));
    const i2 = getIdx(posAttr.getX(i + 2), posAttr.getY(i + 2), posAttr.getZ(i + 2));
    if (i0 !== i1 && i1 !== i2 && i0 !== i2) {
      faces.push([i0, i1, i2]);
    }
  }

  // Auto-scale meters to mm if bounding box max extent < 5
  const maxExt = Math.max(bmax[0] - bmin[0], bmax[1] - bmin[1], bmax[2] - bmin[2]);
  if (maxExt > 0 && maxExt < 5.0) {
    for (let i = 0; i < vertices.length; i++) {
      vertices[i][0] *= 1000;
      vertices[i][1] *= 1000;
      vertices[i][2] *= 1000;
    }
    for (let k = 0; k < 3; k++) {
      bmin[k] *= 1000;
      bmax[k] *= 1000;
    }
  }

  return { vertices, faces, bounds: [bmin, bmax] };
}

function solveLinear4x4(A: number[][], b: number[]): number[] | null {
  const M = A.map((row, i) => [...row, b[i]]);
  const n = 4;
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    }
    if (Math.abs(M[pivot][col]) < 1e-10) return null;
    [M[col], M[pivot]] = [M[pivot], M[col]];
    const div = M[col][col];
    for (let j = col; j <= n; j++) M[col][j] /= div;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let j = col; j <= n; j++) M[r][j] -= factor * M[col][j];
    }
  }
  return M.map((row) => row[n]);
}

function fitSphereLeastSquares(pts: THREE.Vector3[]): { center: THREE.Vector3; radius: number; rmse: number } {
  // Normal equations A^T A x = A^T rhs where row = [2x, 2y, 2z, 1], rhs = x^2+y^2+z^2
  const ATA = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
  const ATb = [0, 0, 0, 0];
  for (const p of pts) {
    const row = [2 * p.x, 2 * p.y, 2 * p.z, 1];
    const rhs = p.x * p.x + p.y * p.y + p.z * p.z;
    for (let i = 0; i < 4; i++) {
      ATb[i] += row[i] * rhs;
      for (let j = 0; j < 4; j++) {
        ATA[i][j] += row[i] * row[j];
      }
    }
  }
  const sol = solveLinear4x4(ATA, ATb);
  if (!sol) {
    const c = new THREE.Vector3();
    pts.forEach((p) => c.add(p));
    c.divideScalar(Math.max(1, pts.length));
    return { center: c, radius: 22.0, rmse: 0.5 };
  }
  const center = new THREE.Vector3(sol[0], sol[1], sol[2]);
  const radius = Math.sqrt(Math.max(1, sol[3] + center.lengthSq()));
  let sq = 0;
  for (const p of pts) {
    const e = p.distanceTo(center) - radius;
    sq += e * e;
  }
  return { center, radius, rmse: Math.sqrt(sq / Math.max(1, pts.length)) };
}

export function measureFemurLocal(mesh: MeshPayload): FemurMeasurements {
  const pts = mesh.vertices.map((v) => new THREE.Vector3(v[0], v[1], v[2]));
  const [bmin, bmax] = mesh.bounds;

  // Determine longitudinal Z-like axis via greatest bounding extent
  const ext = [bmax[0] - bmin[0], bmax[1] - bmin[1], bmax[2] - bmin[2]];
  const axisIdx = ext[2] >= ext[0] && ext[2] >= ext[1] ? 2 : ext[1] >= ext[0] ? 1 : 0;
  const axisVec = new THREE.Vector3(axisIdx === 0 ? 1 : 0, axisIdx === 1 ? 1 : 0, axisIdx === 2 ? 1 : 0);

  const proj = pts.map((p) => p.dot(axisVec));
  const pMin = Math.min(...proj);
  const pMax = Math.max(...proj);
  const span = Math.max(1, pMax - pMin);

  const spreadAt = (ptsSub: THREE.Vector3[]): number => {
    if (ptsSub.length < 4) return 0;
    const mean = new THREE.Vector3();
    ptsSub.forEach((p) => mean.add(p));
    mean.divideScalar(ptsSub.length);
    let maxR = 0;
    for (const p of ptsSub) {
      const d = p.clone().sub(mean);
      d.addScaledVector(axisVec, -d.dot(axisVec));
      if (d.length() > maxR) maxR = d.length();
    }
    return maxR;
  };

  const lowPts = pts.filter((_, i) => proj[i] <= pMin + 0.25 * span);
  const highPts = pts.filter((_, i) => proj[i] >= pMax - 0.25 * span);
  const shaftDir = spreadAt(lowPts) > spreadAt(highPts) ? axisVec.clone().negate() : axisVec.clone();

  // Fit shaft line on 10%-42% band from distal end
  const sProj = pts.map((p) => p.dot(shaftDir));
  const sMin = Math.min(...sProj);
  const sMax = Math.max(...sProj);
  const sSpan = Math.max(1, sMax - sMin);
  const shaftBand = pts.filter((_, i) => sProj[i] >= sMin + 0.1 * sSpan && sProj[i] <= sMin + 0.42 * sSpan);

  // Refine shaft direction from slice centroids at 15% and 40%
  const sliceCentroid = (frac: number): THREE.Vector3 => {
    const target = sMin + frac * sSpan;
    const slab = pts.filter((_, i) => Math.abs(sProj[i] - target) <= 0.04 * sSpan);
    const out = new THREE.Vector3();
    (slab.length ? slab : shaftBand).forEach((p) => out.add(p));
    return out.divideScalar(Math.max(1, slab.length || shaftBand.length));
  };
  const c15 = sliceCentroid(0.15);
  const c40 = sliceCentroid(0.4);
  const refinedDir = c40.clone().sub(c15).normalize();
  if (refinedDir.lengthSq() > 0.5) shaftDir.copy(refinedDir);

  const s2 = pts.map((p) => p.clone().sub(c15).dot(shaftDir));
  const s2Min = Math.min(...s2);
  const s2Max = Math.max(...s2);
  const s2Span = Math.max(1, s2Max - s2Min);

  // Proximal region & medial vector
  const proxPts = pts.filter((_, i) => s2[i] >= s2Min + 0.6 * s2Span);
  const medialRaw = new THREE.Vector3();
  for (const p of proxPts) {
    const rel = p.clone().sub(c15);
    rel.addScaledVector(shaftDir, -rel.dot(shaftDir));
    medialRaw.add(rel);
  }
  const medialDir = medialRaw.normalize();

  const mProjs = proxPts.map((p) => p.clone().sub(c15).dot(medialDir));
  const sortedM = [...mProjs].sort((a, b) => a - b);
  const mThresh = sortedM[Math.floor(0.68 * sortedM.length)] ?? 0;
  const headPts = proxPts.filter((_, i) => mProjs[i] >= mThresh);
  const sphere = fitSphereLeastSquares(headPts.length >= 10 ? headPts : proxPts);

  // Neck saddle centroid
  const sHead = sphere.center.clone().sub(c15).dot(shaftDir);
  const coarseJunc = c15.clone().addScaledVector(shaftDir, sHead - 0.9 * sphere.radius);
  const uCoarse = sphere.center.clone().sub(coarseJunc).normalize();
  const neckPts = proxPts.filter((p) => {
    const rel = sphere.center.clone().sub(p);
    const back = rel.dot(uCoarse);
    const perp = rel.clone().addScaledVector(uCoarse, -back).length();
    return back >= 0.9 * sphere.radius && back <= 1.45 * sphere.radius && perp <= 0.95 * sphere.radius;
  });

  let neckJunction = coarseJunc;
  if (neckPts.length >= 6) {
    const nc = new THREE.Vector3();
    neckPts.forEach((p) => nc.add(p));
    nc.divideScalar(neckPts.length);
    const neckDir = sphere.center.clone().sub(nc).normalize();
    // Closest point on shaft line (c15 + t * shaftDir) to (sphere.center + u * neckDir)
    const w0 = c15.clone().sub(sphere.center);
    const a = 1;
    const b = shaftDir.dot(neckDir);
    const c = 1;
    const d = shaftDir.dot(w0);
    const e = neckDir.dot(w0);
    const denom = a * c - b * b;
    if (Math.abs(denom) > 1e-6) {
      const t = (b * e - c * d) / denom;
      if (t >= s2Min + 0.45 * s2Span && t <= s2Min + 0.92 * s2Span) {
        neckJunction = c15.clone().addScaledVector(shaftDir, t);
      }
    }
  }

  const neckVec = sphere.center.clone().sub(neckJunction).normalize();
  const distalShaft = shaftDir.clone().negate();
  const nsaDeg = THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(distalShaft.dot(neckVec), -1, 1)));

  // Recompute neckJunction cleanly via trigonometric shaft projection so stem & head stay aligned
  const rHeadPerp = sphere.center.clone().sub(c15).addScaledVector(shaftDir, -sHead).length();
  const alphaTrig = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(180 - nsaDeg, 15, 80));
  const tTrig = THREE.MathUtils.clamp(
    sHead - rHeadPerp / Math.tan(alphaTrig),
    s2Min + 0.35 * s2Span,
    sHead - 0.15 * sphere.radius
  );
  neckJunction = c15.clone().addScaledVector(shaftDir, tTrig);

  // Canal width from 5 diaphyseal slabs
  const diams: number[] = [];
  for (const frac of [0.15, 0.22, 0.3, 0.37, 0.45]) {
    const sVal = s2Min + frac * s2Span;
    const slab = pts.filter((_, i) => Math.abs(s2[i] - sVal) <= Math.max(2.5, 0.03 * s2Span));
    if (slab.length >= 6) {
      const mean = new THREE.Vector3();
      slab.forEach((p) => mean.add(p));
      mean.divideScalar(slab.length);
      const radii = slab
        .map((p) => {
          const r = p.clone().sub(mean);
          r.addScaledVector(shaftDir, -r.dot(shaftDir));
          return r.length();
        })
        .sort((a, b) => a - b);
      diams.push(2 * radii[Math.floor(radii.length / 2)]);
    }
  }
  diams.sort((a, b) => a - b);
  const corticalOuter = diams.length ? diams[Math.floor(diams.length / 2)] : 26.0;
  const canalWidth = corticalOuter * 0.55;

  const axisStart = c15.clone().addScaledVector(shaftDir, s2Min);
  const axisEnd = c15.clone().addScaledVector(shaftDir, s2Min + 0.72 * s2Span);

  return {
    head_diameter_mm: Number((2 * sphere.radius).toFixed(2)),
    neck_shaft_angle_deg: Number(nsaDeg.toFixed(2)),
    // The in-browser estimate is the old, unvalidated method: never present it as measured.
    neck_shaft_angle_confidence: "unavailable",
    nsa_shaft_length_mm: 0,
    canal_width_mm: Number(canalWidth.toFixed(2)),
    cortical_outer_diameter_mm: Number(corticalOuter.toFixed(2)),
    sphere_fit_rmse_mm: Number(sphere.rmse.toFixed(3)),
    head_center: [
      Number(sphere.center.x.toFixed(3)),
      Number(sphere.center.y.toFixed(3)),
      Number(sphere.center.z.toFixed(3)),
    ],
    shaft_axis_start: [
      Number(axisStart.x.toFixed(3)),
      Number(axisStart.y.toFixed(3)),
      Number(axisStart.z.toFixed(3)),
    ],
    shaft_axis_end: [Number(axisEnd.x.toFixed(3)), Number(axisEnd.y.toFixed(3)), Number(axisEnd.z.toFixed(3))],
    neck_junction: [
      Number(neckJunction.x.toFixed(3)),
      Number(neckJunction.y.toFixed(3)),
      Number(neckJunction.z.toFixed(3)),
    ],
    label: "approximate, demo-grade",
    quality: {
      vertex_count: mesh.vertices.length,
      face_count: mesh.faces.length,
      components_found: 1,
      unit_scaled_from_meters: false,
      is_watertight: true,
      sha256: "browser-static-compute",
    },
  };
}

export function predictImplantSizeLocal(
  measurements: FemurMeasurements,
  catalog: CatalogItem[],
  margin = 1
): SizePrediction {
  const tol = [2.0, 4.0, 1.2];
  // NSA weight 0 until its measurement is validated. Modular-head catalogs (SIGNATURE) match on canal only.
  // Mirrors core/sizing.py.
  const w = catalog.length && catalog.every((c) => c.head_modular) ? [0, 0, 1] : [0.4667, 0, 0.5333];
  const p = [measurements.head_diameter_mm, measurements.neck_shaft_angle_deg, measurements.canal_width_mm];

  const scored = catalog
    .map((row) => {
      const c = [row.head_diameter_mm, row.neck_shaft_angle_deg, row.canal_width_mm];
      let d2 = 0;
      for (let i = 0; i < 3; i++) {
        const diff = (c[i] - p[i]) / tol[i];
        d2 += w[i] * diff * diff;
      }
      return { row, dist: Math.sqrt(d2) };
    })
    .sort((a, b) => a.dist - b.dist);

  const best = scored[0];
  const second = scored[1] ?? best;
  const minId = Math.min(...catalog.map((c) => c.size_id));
  const maxId = Math.max(...catalog.map((c) => c.size_id));

  const marginSizes: number[] = [];
  for (let s = best.row.size_id - margin; s <= best.row.size_id + margin; s++) {
    if (s >= minId && s <= maxId) marginSizes.push(s);
  }
  const alternates = marginSizes.filter((s) => s !== best.row.size_id);

  const fitScore = Number((100 * Math.exp(-0.38 * best.dist)).toFixed(1));
  const sepRatio = (second.dist - best.dist) / Math.max(best.dist, 0.25);
  const confidence =
    best.dist <= 0.7 || (best.dist <= 1.05 && sepRatio >= 0.12)
      ? "High"
      : best.dist <= 2.2
        ? "Medium"
        : "Low";

  return {
    predicted_size_id: best.row.size_id,
    predicted_label: best.row.size_label,
    margin_sizes: marginSizes,
    alternates,
    confidence_band: confidence,
    fit_score_pct: fitScore,
    residual_distance: Number(best.dist.toFixed(3)),
    catalog_match: best.row,
    is_synthetic: catalog.every((c) => c.is_synthetic),
  };
}

export function simulateImplantFitLocal(
  mesh: MeshPayload,
  measurements: FemurMeasurements,
  catalogRow: CatalogItem,
  params: SimulationParamsState
): SimulationResult {
  const shaftStart = new THREE.Vector3(...measurements.shaft_axis_start);
  const shaftEnd = new THREE.Vector3(...measurements.shaft_axis_end);
  const neckJunc = new THREE.Vector3(...measurements.neck_junction);
  const patientHead = new THREE.Vector3(...measurements.head_center);

  const zAxis = shaftEnd.clone().sub(shaftStart).normalize();
  const neckRaw = patientHead.clone().sub(neckJunc);
  const xAxis = neckRaw.clone().addScaledVector(zAxis, -neckRaw.dot(zAxis)).normalize();
  const yAxis = new THREE.Vector3().crossVectors(zAxis, xAxis).normalize();

  const availDistal = Math.max(48, neckJunc.clone().sub(shaftStart).dot(zAxis) - 3);
  const stemLen = Math.min(catalogRow.stem_length_mm, availDistal);
  const proxW = catalogRow.proximal_width_mm;
  const distW = catalogRow.distal_width_mm;
  const baseOffset = catalogRow.offset_mm + (params.neck_offset_mode === "high" ? 4.0 : 0.0);

  // Build local tapered stem + neck + head geometry
  const nSeg = 20;
  const stemVerts: THREE.Vector3[] = [];
  const stemFaces: number[][] = [];
  const bodySamples: THREE.Vector3[] = [];
  const rings = 14;

  for (let r = 0; r < rings; r++) {
    const t = r / (rings - 1);
    const z = -stemLen + t * (stemLen + 6);
    const rx = 0.5 * ((1 - t) * distW + t * proxW);
    const ry = rx * 0.78;
    const cx = -0.15 * proxW * (1 - t) * 0.2;
    for (let j = 0; j < nSeg; j++) {
      const ang = (j / nSeg) * Math.PI * 2;
      const pt = new THREE.Vector3(cx + rx * Math.cos(ang), ry * Math.sin(ang), z);
      stemVerts.push(pt);
      if (z <= -4) bodySamples.push(pt.clone());
    }
  }
  for (let r = 0; r < rings - 1; r++) {
    const b0 = r * nSeg;
    const b1 = (r + 1) * nSeg;
    for (let j = 0; j < nSeg; j++) {
      const jn = (j + 1) % nSeg;
      stemFaces.push([b0 + j, b1 + j, b1 + jn]);
      stemFaces.push([b0 + j, b1 + jn, b0 + jn]);
    }
  }

  const alpha = THREE.MathUtils.degToRad(180 - catalogRow.neck_shaft_angle_deg);
  const neckDir = new THREE.Vector3(Math.sin(alpha), 0, Math.cos(alpha));
  const neckLen = Math.max(24, baseOffset / Math.max(Math.sin(alpha), 0.35));
  const localHeadCenter = neckDir.clone().multiplyScalar(neckLen);

  // Neck cylinder + head sphere merged into stemVerts/stemFaces
  const neckGeom = new THREE.CylinderGeometry(
    Math.max(5.5, catalogRow.canal_width_mm * 0.38),
    Math.max(5.5, catalogRow.canal_width_mm * 0.38),
    neckLen,
    16
  );
  neckGeom.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), neckDir));
  neckGeom.translate(localHeadCenter.x * 0.5, localHeadCenter.y * 0.5, localHeadCenter.z * 0.5);

  const headGeom = new THREE.SphereGeometry(catalogRow.head_diameter_mm / 2, 16, 12);
  headGeom.translate(localHeadCenter.x, localHeadCenter.y, localHeadCenter.z);

  const appendGeom = (g: THREE.BufferGeometry): { verts: THREE.Vector3[]; faces: number[][] } => {
    const partVerts: THREE.Vector3[] = [];
    const partFaces: number[][] = [];
    const baseIdx = stemVerts.length;
    const pos = g.getAttribute("position");
    const idx = g.getIndex();
    for (let i = 0; i < pos.count; i++) {
      const v = new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i));
      stemVerts.push(v.clone());
      partVerts.push(v);
    }
    if (idx) {
      for (let i = 0; i + 2 < idx.count; i += 3) {
        const a = idx.getX(i);
        const b = idx.getX(i + 1);
        const c = idx.getX(i + 2);
        stemFaces.push([baseIdx + a, baseIdx + b, baseIdx + c]);
        partFaces.push([a, b, c]);
      }
    }
    return { verts: partVerts, faces: partFaces };
  };
  const bodyVertsOnly = stemVerts.map((v) => v.clone());
  const bodyFacesOnly = stemFaces.map((f) => [...f]);
  const neckPart = appendGeom(neckGeom);
  const headPart = appendGeom(headGeom);

  const worldBasis = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis);
  worldBasis.setPosition(neckJunc);

  const rotAnte = new THREE.Matrix4().makeRotationZ(THREE.MathUtils.degToRad(params.anteversion_deg - 12));
  const rotVV = new THREE.Matrix4().makeRotationY(THREE.MathUtils.degToRad(params.varus_valgus_deg));
  const transSeat = new THREE.Matrix4().makeTranslation(0, 0, params.seating_offset_mm);

  const fullTransform = worldBasis.clone().multiply(transSeat).multiply(rotVV).multiply(rotAnte);
  stemVerts.forEach((v) => v.applyMatrix4(fullTransform));
  bodyVertsOnly.forEach((v) => v.applyMatrix4(fullTransform));
  neckPart.verts.forEach((v) => v.applyMatrix4(fullTransform));
  headPart.verts.forEach((v) => v.applyMatrix4(fullTransform));
  const worldBody = bodySamples.map((v) => v.clone().applyMatrix4(fullTransform));
  const simHead = localHeadCenter.clone().applyMatrix4(fullTransform);

  // Radial outer-wall clearance against side cortex vertices
  const bonePts = mesh.vertices.map((v) => new THREE.Vector3(v[0], v[1], v[2]));
  const boneS = bonePts.map((p) => p.clone().sub(shaftStart).dot(zAxis));
  const sMinBone = Math.min(...boneS) + 4.0;
  const sJuncBone = neckJunc.clone().sub(shaftStart).dot(zAxis) - 6.0;
  const cortexPts = bonePts.filter((_, i) => boneS[i] >= sMinBone && boneS[i] <= sJuncBone);
  const refPts = cortexPts.length >= 20 ? cortexPts : bonePts;

  const evalBody = worldBody.filter((p) => {
    const s = p.clone().sub(shaftStart).dot(zAxis);
    return s >= sMinBone && s <= sJuncBone;
  });
  const activeEval = evalBody.length >= 8 ? evalBody : worldBody;

  const depths: number[] = [];
  for (const sp of activeEval) {
    let bestD2 = Infinity;
    let nearest = refPts[0];
    for (let i = 0; i < refPts.length; i += 2) {
      const d2 = sp.distanceToSquared(refPts[i]);
      if (d2 < bestD2) {
        bestD2 = d2;
        nearest = refPts[i];
      }
    }
    const ns = nearest.clone().sub(shaftStart).dot(zAxis);
    const axisPt = shaftStart.clone().addScaledVector(zAxis, ns);
    const rOut = nearest.clone().sub(axisPt).normalize();
    depths.push(nearest.clone().sub(sp).dot(rOut));
  }
  depths.sort((a, b) => a - b);
  const minOuterWall = depths[Math.floor(0.02 * depths.length)] ?? 4.0;
  const minEndosteal = minOuterWall - 3.0;

  const canalFill = THREE.MathUtils.clamp((catalogRow.canal_width_mm / Math.max(1, measurements.canal_width_mm)) * 92, 35, 130);
  const deltaVec = simHead.clone().sub(patientHead);
  const legDelta = deltaVec.dot(zAxis);
  const offsetDelta = deltaVec.dot(xAxis);

  const warnings: string[] = [];
  let status: SimulationResult["status"] = "OPTIMAL_FIT";
  if (minOuterWall < 1.5 || minEndosteal < -0.5) {
    status = "CORTICAL_BREACH_RISK";
    warnings.push(
      `Stem contacts/breaches estimated endosteal cortex (outer wall ${minOuterWall.toFixed(1)} mm). Consider downsizing by 1 size or reducing varus/valgus tilt.`
    );
  } else if (minEndosteal < 0.8) {
    status = "TIGHT_PRESS_FIT";
    warnings.push("Minimal endosteal margin (<0.8 mm); monitor hoop stress during broaching.");
  } else if (canalFill < 72) {
    status = "UNDERSIZED_LOOSE";
    warnings.push(`Low canal fill (${canalFill.toFixed(0)}%); risk of axial subsidence/micromotion.`);
  }

  if (Math.abs(legDelta) > 5) {
    warnings.push(`Leg-length shift ${legDelta >= 0 ? "+" : ""}${legDelta.toFixed(1)} mm exceeds ±5 mm target window.`);
  }
  if (Math.abs(offsetDelta) > 6) {
    warnings.push(`Femoral offset shift ${offsetDelta >= 0 ? "+" : ""}${offsetDelta.toFixed(1)} mm may alter abductor tension.`);
  }

  const ostOrigin = neckJunc.clone().addScaledVector(zAxis, 6 + params.osteotomy_height_mm).addScaledVector(xAxis, 10);
  const ostNormal = zAxis.clone().multiplyScalar(0.707).addScaledVector(xAxis, 0.707).normalize();

  return {
    size_id: catalogRow.size_id,
    size_label: catalogRow.size_label,
    status,
    min_outer_wall_mm: Number(minOuterWall.toFixed(2)),
    min_endosteal_clearance_mm: Number(minEndosteal.toFixed(2)),
    canal_fill_pct: Number(canalFill.toFixed(1)),
    leg_length_delta_mm: Number(legDelta.toFixed(2)),
    femoral_offset_delta_mm: Number(offsetDelta.toFixed(2)),
    simulated_head_center: [Number(simHead.x.toFixed(2)), Number(simHead.y.toFixed(2)), Number(simHead.z.toFixed(2))],
    osteotomy_origin: [Number(ostOrigin.x.toFixed(2)), Number(ostOrigin.y.toFixed(2)), Number(ostOrigin.z.toFixed(2))],
    osteotomy_normal: [Number(ostNormal.x.toFixed(4)), Number(ostNormal.y.toFixed(4)), Number(ostNormal.z.toFixed(4))],
    stem_vertices: stemVerts.map((v) => [Number(v.x.toFixed(3)), Number(v.y.toFixed(3)), Number(v.z.toFixed(3))]),
    stem_faces: stemFaces,
    stem_parts: {
      stem_body: {
        vertices: bodyVertsOnly.map((v) => [Number(v.x.toFixed(3)), Number(v.y.toFixed(3)), Number(v.z.toFixed(3))]),
        faces: bodyFacesOnly,
      },
      neck_trunnion: {
        vertices: neckPart.verts.map((v) => [Number(v.x.toFixed(3)), Number(v.y.toFixed(3)), Number(v.z.toFixed(3))]),
        faces: neckPart.faces,
      },
      femoral_head: {
        vertices: headPart.verts.map((v) => [Number(v.x.toFixed(3)), Number(v.y.toFixed(3)), Number(v.z.toFixed(3))]),
        faces: headPart.faces,
      },
    },
    clearance_warnings: warnings,
    label: "approximate, demo-grade",
  };
}

export function recommendHospitalKitLocal(
  usageRows: UsageRow[],
  hospitalName: string,
  catalog: CatalogItem[],
  extraUsedSizes: number[] = [],
  targetCoverage = 0.95,
  margin = 1
): KitRecommendation {
  const baseRows = usageRows.filter((u) => u.hospital === hospitalName);
  const allSizes = [
    ...baseRows.map((r) => r.size_id),
    ...extraUsedSizes,
  ];
  const totalCases = allSizes.length;
  const fullKit = catalog.length;
  const minSize = Math.min(...catalog.map((c) => c.size_id));
  const maxSize = Math.max(...catalog.map((c) => c.size_id));

  const sortedSizes = [...allSizes].sort((a, b) => a - b);
  const medianSize = sortedSizes[Math.floor(sortedSizes.length / 2)] ?? 15;

  const counts = new Map<number, number>();
  for (const s of allSizes) counts.set(s, (counts.get(s) ?? 0) + 1);

  const ranked = [...counts.entries()].sort((a, b) => {
    if (b[1] !== a[1]) return b[1] - a[1];
    const da = Math.abs(a[0] - medianSize);
    const db = Math.abs(b[0] - medianSize);
    if (da !== db) return da - db;
    return a[0] - b[0];
  });

  const core: number[] = [];
  let cum = 0;
  for (const [sid, cnt] of ranked) {
    core.push(sid);
    cum += cnt;
    if (cum / Math.max(1, totalCases) >= targetCoverage) break;
  }

  const bufferedSet = new Set<number>();
  for (const s of core) {
    for (let off = -margin; off <= margin; off++) {
      const c = s + off;
      if (c >= minSize && c <= maxSize) bufferedSet.add(c);
    }
  }
  const recommended = [...bufferedSet].sort((a, b) => a - b);
  const bufferedHits = allSizes.filter((s) => bufferedSet.has(s)).length;

  const sizesAfter = recommended.length;
  const savedPerCase = Math.max(0, fullKit - sizesAfter);
  const avgUsed = 2.5;
  const traysBefore = Math.ceil(fullKit / 10);
  const traysAfter = Math.max(1, Math.ceil(sizesAfter / 10));

  return {
    hospital: hospitalName,
    total_historical_cases: totalCases,
    core_sizes: [...core].sort((a, b) => a - b),
    recommended_sizes: recommended,
    core_coverage_achieved: Number((cum / Math.max(1, totalCases)).toFixed(4)),
    buffered_coverage_achieved: Number((bufferedHits / Math.max(1, totalCases)).toFixed(4)),
    target_coverage: targetCoverage,
    margin_applied: margin,
    sizes_shipped_before: fullKit,
    sizes_shipped_after: sizesAfter,
    size_reduction_pct: Number(((savedPerCase / fullKit) * 100).toFixed(1)),
    idle_units_per_case_before: Number(Math.max(0, fullKit - avgUsed).toFixed(1)),
    idle_units_per_case_after: Number(Math.max(0, sizesAfter - avgUsed).toFixed(1)),
    transport_trips_before: totalCases * traysBefore,
    transport_trips_after: totalCases * traysAfter,
    transport_trips_saved: Math.max(0, totalCases * (traysBefore - traysAfter)),
    resterilisations_saved_per_case: savedPerCase,
    resterilisations_saved_total: savedPerCase * totalCases,
    is_synthetic: true,
  };
}

export async function generateQrDataUrlLocal(payload: Record<string, unknown>): Promise<string> {
  return QRCode.toDataURL(JSON.stringify({ schema_version: "1.0", ...payload }), {
    width: 240,
    margin: 2,
    color: { dark: "#090D16", light: "#FFFFFF" },
  });
}

const SIM_STORAGE_KEY = "orthoplan_static_simulations_v1";
const EVENTS_STORAGE_KEY = "orthoplan_static_events_v1";

export function readStaticEvents(hospital?: string): TrackingEventRecord[] {
  try {
    const raw = localStorage.getItem(EVENTS_STORAGE_KEY);
    const list: TrackingEventRecord[] = raw ? JSON.parse(raw) : [];
    return hospital ? list.filter((e) => e.hospital === hospital) : list;
  } catch {
    return [];
  }
}

export function appendStaticEvent(payload: {
  case_id: string;
  hospital: string;
  implant_size: number;
  event_type: "issued" | "used" | "returned";
  notes: string;
}): TrackingEventRecord {
  const all = readStaticEvents();
  const created: TrackingEventRecord = {
    id: (all[0]?.id ?? 0) + 1,
    timestamp: new Date().toISOString().replace("T", " ").slice(0, 19) + " UTC",
    ...payload,
  };
  localStorage.setItem(EVENTS_STORAGE_KEY, JSON.stringify([created, ...all].slice(0, 200)));
  return created;
}

export function readStaticSimulations(caseId: string) {
  try {
    const raw = localStorage.getItem(SIM_STORAGE_KEY);
    const all = raw ? JSON.parse(raw) : [];
    return all.filter((s: { case_id: string }) => s.case_id === caseId);
  } catch {
    return [];
  }
}

export function saveStaticSimulation(record: Record<string, unknown>) {
  try {
    const raw = localStorage.getItem(SIM_STORAGE_KEY);
    const all = raw ? JSON.parse(raw) : [];
    const created = {
      id: (all[0]?.id ?? 0) + 1,
      created_at: new Date().toISOString(),
      ...record,
    };
    const next = [created, ...all].slice(0, 100);
    localStorage.setItem(SIM_STORAGE_KEY, JSON.stringify(next));
    return next.filter((s: { case_id: string }) => s.case_id === record.case_id);
  } catch {
    return [];
  }
}

export function runStaticCopilotFallback(
  model: string,
  message: string,
  contextSnapshot: Record<string, unknown>
): { reply: string; modelUsed: string; providerMode: string } {
  const m = (contextSnapshot?.measurements || {}) as Record<string, unknown>;
  const pred = (contextSnapshot?.prediction || {}) as Record<string, unknown>;
  const sim = (contextSnapshot?.simulation || {}) as Record<string, unknown>;
  const kit = (contextSnapshot?.kit || {}) as Record<string, unknown>;
  const view = String(contextSnapshot?.activeView || "workstation");
  const q = message.toLowerCase();

  const lines: string[] = [
    `**[Static Browser Rules Mode — GitHub Pages Demo]** _(Active view: ${view})_`,
  ];

  if (sim.size_id) {
    lines.push("");
    lines.push("**3D Pre-Op Simulation Assessment (approximate, demo-grade):**");
    lines.push(
      `- Active Implant: **${sizeName(Number(sim.size_id))}** | Status: **${sim.status}** | Canal Fill: **${sim.canal_fill_pct}%**`
    );
    lines.push(
      `- Cortical Margin: Outer wall **${sim.min_outer_wall_mm} mm**, Est. Endosteal clearance **${sim.min_endosteal_clearance_mm} mm**`
    );
    lines.push(
      `- Biomechanics Delta: Leg Length **${Number(sim.leg_length_delta_mm) >= 0 ? "+" : ""}${sim.leg_length_delta_mm} mm**, Femoral Offset **${Number(sim.femoral_offset_delta_mm) >= 0 ? "+" : ""}${sim.femoral_offset_delta_mm} mm**`
    );
  } else if (m.head_diameter_mm) {
    lines.push(
      `- Patient Geometry: Head Ø **${m.head_diameter_mm} mm**, NSA **${m.neck_shaft_angle_confidence === "measured" ? m.neck_shaft_angle_deg + "° (reference only)" : "not reliably measurable"}**, Canal **${m.canal_width_mm} mm**.`
    );
    if (pred.predicted_label) {
      lines.push(`- Recommended Primary Stem: **${pred.predicted_label}** (${pred.confidence_band}).`);
    }
  }

  if ((q.includes("kit") || q.includes("hospital") || q.includes("steril") || q.includes("roi")) && kit.hospital) {
    lines.push("");
    lines.push(`**Hospital Kit ROI (${kit.hospital} — Synthetic):**`);
    lines.push(
      `- Ships **${kit.sizes_shipped_after} sizes** vs. **${kit.sizes_shipped_before}** standard (**-${kit.size_reduction_pct}%**), covering **${Math.round(Number(kit.buffered_coverage_achieved || 0) * 100)}%** of cases.`
    );
    lines.push(
      `- Savings: **${kit.resterilisations_saved_total}** re-sterilisation cycles and **${kit.transport_trips_saved}** tray trips avoided.`
    );
  }

  lines.push("");
  lines.push(
    `_Running in GitHub Pages static mode. For live ${model} API inference, run the Node.js + FastAPI backend locally with your .env keys._`
  );

  return {
    reply: lines.join("\n"),
    modelUsed: "browser-surgical-rules-v2",
    providerMode: "static_pages_fallback",
  };
}
