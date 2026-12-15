import React, { useMemo } from "react";
import * as THREE from "three";

/**
 * Simple 3D shapes of knee and hip implants, built from the catalogue sizes (ML width, AP depth, stem length,
 * offset, cup diameter). They are drawings for planning, not the manufacturer's CAD: the outer sizes follow the
 * brochure; the inner cut box, thicknesses and the stem's flare are typical values.
 */

export type MaterialKey = "tinbn" | "cocr" | "ti" | "ti_porous" | "ti_ha" | "ss" | "pe" | "ceramic";
export const MATERIALS: Record<MaterialKey, { color: string; metalness: number; roughness: number; label: string }> = {
  tinbn: { color: "#E2B85A", metalness: 0.55, roughness: 0.32, label: "TiNbN gold coating" },
  cocr: { color: "#D3D8DF", metalness: 0.6, roughness: 0.28, label: "Cobalt-chrome (CoCrMo)" },
  ti: { color: "#AEB5BF", metalness: 0.5, roughness: 0.45, label: "Titanium alloy (Ti6Al4V)" },
  ti_porous: { color: "#8F969F", metalness: 0.45, roughness: 0.9, label: "Porous / trabecular titanium" },
  ti_ha: { color: "#BDB6A6", metalness: 0.3, roughness: 0.8, label: "Titanium + HA coating" },
  ss: { color: "#D0D5DB", metalness: 0.6, roughness: 0.2, label: "Polished stainless steel (HNSS)" },
  pe: { color: "#F4F1E8", metalness: 0, roughness: 0.72, label: "Polyethylene (UHMWPE / XLPE)" },
  ceramic: { color: "#F0CBBE", metalness: 0.05, roughness: 0.18, label: "BIOLOX delta ceramic" },
};

function Mat({ m, opacity = 1 }: { m: MaterialKey; opacity?: number }) {
  const s = MATERIALS[m];
  return <meshStandardMaterial color={s.color} metalness={s.metalness} roughness={s.roughness} envMapIntensity={1} transparent={opacity < 1} opacity={opacity} side={THREE.DoubleSide} />;
}

// (u, v, w) of an extruded 2D shape -> (x = w, y = u, z = v): the profile is drawn in the sagittal plane (AP, up)
const SAGITTAL = new THREE.Matrix4().set(0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1);

/** Femoral component. Local frame: x = side-to-side (centred), y = front-back (0 = back of the condyles, +y forward), z = up (0 = lowest outer surface). */
export function FemoralComponent({ ml, ap, material, ps = false, opacity = 1, distalT = 9, posteriorT = 8, anteriorT = 6 }: { ml: number; ap: number; material: MaterialKey; ps?: boolean; opacity?: number; distalT?: number; posteriorT?: number; anteriorT?: number }) {
  const geom = useMemo(() => {
    const R = 0.36 * ap; // single-radius condyle
    const Ra = 0.2 * ap;
    const hp = 0.56 * ap; // top of posterior condyles
    const hf = 0.66 * ap; // top of anterior flange
    const out: [number, number][] = [];
    out.push([1.5, hp]);
    for (let i = 0; i <= 14; i++) {
      const f = (i / 14) * (Math.PI / 2);
      out.push([R - R * Math.cos(f), R - R * Math.sin(f)]);
    }
    for (let i = 0; i <= 10; i++) {
      const f = -Math.PI / 2 + (i / 10) * (Math.PI / 2);
      out.push([ap - Ra + Ra * Math.cos(f), Ra + Ra * Math.sin(f)]);
    }
    out.push([ap - 3, hf]);
    const inner: [number, number][] = [
      [ap - anteriorT - 2, hf],
      [ap - anteriorT, distalT + 14],
      [ap - anteriorT - 12, distalT],
      [posteriorT + 12, distalT],
      [posteriorT, distalT + 12],
      [posteriorT, hp],
    ];
    const shape = new THREE.Shape();
    shape.moveTo(out[0][0], out[0][1]);
    [...out.slice(1), ...inner].forEach(([u, v]) => shape.lineTo(u, v));
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth: ml, bevelEnabled: true, bevelThickness: 1.2, bevelSize: 1, bevelSegments: 2, curveSegments: 6 });
    g.applyMatrix4(SAGITTAL);
    g.translate(-ml / 2, 0, 0);
    g.computeVertexNormals();
    return g;
  }, [ml, ap, distalT, posteriorT, anteriorT]);
  return (
    <group>
      <mesh geometry={geom} castShadow>
        <Mat m={material} opacity={opacity} />
      </mesh>
      {/* intercondylar notch, drawn as a dark slot; PS designs have a closed box for the cam */}
      <mesh position={[0, ap * 0.22, distalT / 2 + (ps ? 9 : 0)]}>
        <boxGeometry args={[ml * 0.2, ap * 0.44, ps ? 18 : distalT + 0.6]} />
        <meshStandardMaterial color={ps ? MATERIALS[material].color : "#3B4252"} metalness={ps ? MATERIALS[material].metalness : 0.2} roughness={0.5} transparent={opacity < 1} opacity={opacity} />
      </mesh>
    </group>
  );
}

function trayOutline(ml: number, ap: number, pclNotch: boolean) {
  const a = ml / 2;
  const b = ap / 2;
  const n = 2.6;
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i < 64; i++) {
    const t = (i / 64) * Math.PI * 2;
    const c = Math.cos(t);
    const s = Math.sin(t);
    let x = a * Math.sign(c) * Math.abs(c) ** (2 / n);
    let y = b * Math.sign(s) * Math.abs(s) ** (2 / n);
    if (pclNotch && y < -b * 0.7 && Math.abs(x) < 9) y = -b + 9;
    pts.push(new THREE.Vector2(x, y));
  }
  return new THREE.Shape(pts);
}

/** Tibial tray. Local frame: top surface at z = 0, centred in x and y, +y forward. Keel goes down. */
export function TibialTray({ ml, ap, material, pclNotch = true, thickness = 3, opacity = 1, stemLength = 0 }: { ml: number; ap: number; material: MaterialKey; pclNotch?: boolean; thickness?: number; opacity?: number; stemLength?: number }) {
  const geom = useMemo(() => {
    const g = new THREE.ExtrudeGeometry(trayOutline(ml, ap, pclNotch), { depth: thickness, bevelEnabled: false, curveSegments: 4 });
    g.translate(0, 0, -thickness);
    g.computeVertexNormals();
    return g;
  }, [ml, ap, pclNotch, thickness]);
  const keelL = 38 + stemLength;
  return (
    <group>
      <mesh geometry={geom} castShadow>
        <Mat m={material} opacity={opacity} />
      </mesh>
      <mesh position={[0, 3, -thickness - keelL / 2]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[7.5, 5, keelL, 24]} />
        <Mat m={material} opacity={opacity} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * ml * 0.16, 3, -thickness - 9]} rotation={[0, s * 0.35, 0]}>
          <boxGeometry args={[ml * 0.22, 2, 16]} />
          <Mat m={material} opacity={opacity} />
        </mesh>
      ))}
    </group>
  );
}

/** Plastic insert sitting on the tray (z from 0 up to `thickness`). */
export function TibialInsert({ ml, ap, thickness, pclNotch = true, ps = false, opacity = 1 }: { ml: number; ap: number; thickness: number; pclNotch?: boolean; ps?: boolean; opacity?: number }) {
  const geom = useMemo(() => {
    const g = new THREE.ExtrudeGeometry(trayOutline(ml * 0.97, ap * 0.97, pclNotch), { depth: Math.max(2, thickness), bevelEnabled: true, bevelThickness: 0.8, bevelSize: 0.8, bevelSegments: 2, curveSegments: 4 });
    g.computeVertexNormals();
    return g;
  }, [ml, ap, thickness, pclNotch]);
  return (
    <group>
      <mesh geometry={geom} castShadow>
        <Mat m="pe" opacity={opacity} />
      </mesh>
      {ps && (
        <mesh position={[0, -2, thickness + 9]}>
          <boxGeometry args={[ml * 0.16, ap * 0.3, 18]} />
          <Mat m="pe" opacity={opacity} />
        </mesh>
      )}
    </group>
  );
}

/** Dome patella button: base on z = 0, dome rising towards +z. */
export function PatellaButton({ diameter, height, opacity = 1 }: { diameter: number; height: number; opacity?: number }) {
  const r = diameter / 2;
  const Rs = (r * r + height * height) / (2 * height);
  const theta = Math.asin(Math.min(1, r / Rs));
  return (
    <group>
      <mesh position={[0, 0, -(Rs - height)]} rotation={[Math.PI / 2, 0, 0]}>
        <sphereGeometry args={[Rs, 40, 16, 0, Math.PI * 2, 0, theta]} />
        <Mat m="pe" opacity={opacity} />
      </mesh>
      {[0, 1, 2].map((i) => (
        <mesh key={i} position={[Math.cos((i * 2 * Math.PI) / 3) * r * 0.45, Math.sin((i * 2 * Math.PI) / 3) * r * 0.45, -3]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[2.5, 2.5, 6, 12]} />
          <Mat m="pe" opacity={opacity} />
        </mesh>
      ))}
    </group>
  );
}

/** Loft a tapered stem body through cross-sections (rounded rectangles) at heights z, each {ml, ap, cx}. */
function loft(levels: { z: number; ml: number; ap: number; cx: number }[]) {
  const seg = 20;
  const pos: number[] = [];
  const ring = (L: (typeof levels)[number]) =>
    Array.from({ length: seg }, (_, i) => {
      const t = (i / seg) * Math.PI * 2;
      const c = Math.cos(t);
      const s = Math.sin(t);
      return [L.cx + (L.ml / 2) * Math.sign(c) * Math.abs(c) ** 0.6, (L.ap / 2) * Math.sign(s) * Math.abs(s) ** 0.6, L.z];
    });
  const rings = levels.map(ring);
  for (let k = 0; k < rings.length - 1; k++) {
    for (let i = 0; i < seg; i++) {
      const a = rings[k][i];
      const b = rings[k][(i + 1) % seg];
      const c = rings[k + 1][i];
      const d = rings[k + 1][(i + 1) % seg];
      pos.push(...a, ...c, ...b, ...b, ...c, ...d);
    }
  }
  // caps
  for (const [k, flip] of [
    [0, false],
    [rings.length - 1, true],
  ] as const) {
    const r = rings[k];
    const ctr = [levels[k].cx, 0, levels[k].z];
    for (let i = 0; i < seg; i++) {
      const a = r[i];
      const b = r[(i + 1) % seg];
      if (flip) pos.push(...ctr, ...a, ...b);
      else pos.push(...ctr, ...b, ...a);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * Femoral stem + modular head. Local frame: origin O on the stem axis at shoulder height, +z up the axis,
 * +x towards the head (medial). Neck at `neckAngle` to the shaft; head centre at horizontal distance
 * `offset` from the axis (+ head neck-length adjustment).
 */
/** Stem body cross-section at fraction f (0 = shoulder, 1 = tip) of its length: centre shift towards the head (cx), ML and AP width. */
/** Proximal (shoulder) width ÷ distal width of the drawn stem. Orthovasive does not publish stem widths: estimate. */
export const STEM_FLARE = 2.2;

export function stemSection(f: number, length: number, distalWidth: number) {
  const prox = distalWidth * STEM_FLARE;
  const w = prox + (distalWidth - prox) * Math.min(1, f / 0.55) ** 0.8;
  const tip = f > 0.8 ? 1 - 0.3 * ((f - 0.8) / 0.2) : 1;
  return { z: -f * length, ml: (f >= 0.55 ? distalWidth + (1 - f) * 2 : w) * tip, ap: ((f >= 0.55 ? distalWidth * 0.9 : w * 0.55) + 2) * tip, cx: f >= 0.55 ? 0 : ((w - distalWidth) / 2) * 0.8 };
}

export function HipStem({ length, offset, neckAngle, distalWidth, material, headD, headMaterial, neckAdj = 0, opacity = 1, headLift = 0 }: { length: number; offset: number; neckAngle: number; distalWidth: number; material: MaterialKey; headD: number; headMaterial: MaterialKey; neckAdj?: number; opacity?: number; headLift?: number }) {
  const beta = ((180 - neckAngle) * Math.PI) / 180;
  const dir = new THREE.Vector3(Math.sin(beta), 0, Math.cos(beta));
  const t = offset / Math.sin(beta) + neckAdj;
  const head = dir.clone().multiplyScalar(t + headLift);
  const geom = useMemo(() => {
    const prox = distalWidth * STEM_FLARE;
    const levels = [0, 0.12, 0.3, 0.55, 0.8, 1].map((f) => {
      const w = prox + (distalWidth - prox) * Math.min(1, f / 0.55) ** 0.8;
      return { z: -f * length, ml: f >= 0.55 ? distalWidth + (1 - f) * 2 : w, ap: (f >= 0.55 ? distalWidth * 0.9 : w * 0.55) + 2, cx: f >= 0.55 ? 0 : ((w - distalWidth) / 2) * 0.8 };
    });
    levels[levels.length - 1].ml *= 0.7;
    levels[levels.length - 1].ap *= 0.7;
    return loft(levels);
  }, [length, distalWidth]);
  const neckLen = t - headD / 2 + 4;
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  const mid = dir.clone().multiplyScalar(neckLen / 2);
  return (
    <group>
      <mesh geometry={geom} castShadow>
        <Mat m={material} opacity={opacity} />
      </mesh>
      <mesh position={mid} quaternion={q}>
        <cylinderGeometry args={[5.2, 6.8, neckLen, 20]} />
        <Mat m={material === "ti_ha" ? "ti" : material} opacity={opacity} />
      </mesh>
      <mesh position={head}>
        <sphereGeometry args={[headD / 2, 40, 28]} />
        <Mat m={headMaterial} opacity={opacity} />
      </mesh>
    </group>
  );
}

/** Head-centre position of HipStem in its local frame (for alignment maths). */
export function stemHeadLocal(offset: number, neckAngle: number, neckAdj = 0) {
  const beta = ((180 - neckAngle) * Math.PI) / 180;
  const t = offset / Math.sin(beta) + neckAdj;
  return new THREE.Vector3(Math.sin(beta) * t, 0, Math.cos(beta) * t);
}

/** Acetabular cup + liner + head. Local frame: centre at origin, opening faces -y (rotate to the cup axis). */
export function AcetabularCup({ od, headD, cupMaterial, linerMaterial = "pe", headMaterial, dual = false, opacity = 1 }: { od: number; headD: number; cupMaterial: MaterialKey; linerMaterial?: MaterialKey; headMaterial: MaterialKey; dual?: boolean; opacity?: number }) {
  const R = od / 2;
  return (
    <group>
      <mesh castShadow>
        <sphereGeometry args={[R, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <Mat m={cupMaterial} opacity={opacity} />
      </mesh>
      <mesh>
        <sphereGeometry args={[R - 3.2, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <Mat m={linerMaterial} opacity={opacity} />
      </mesh>
      {dual && (
        <mesh>
          <sphereGeometry args={[R - 4, 40, 24]} />
          <Mat m="pe" opacity={Math.min(opacity, 0.85)} />
        </mesh>
      )}
      <mesh>
        <sphereGeometry args={[headD / 2, 40, 28]} />
        <Mat m={headMaterial} opacity={opacity} />
      </mesh>
    </group>
  );
}

/** Bone screw from `from` along unit `dir`, `length` mm, 6.5 mm cancellous. */
export function BoneScrew({ from, dir, length }: { from: THREE.Vector3; dir: THREE.Vector3; length: number }) {
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  const mid = from.clone().add(dir.clone().multiplyScalar(length / 2));
  return (
    <mesh position={mid} quaternion={q}>
      <cylinderGeometry args={[3.25, 2.6, length, 14]} />
      <meshStandardMaterial color="#9AA3AF" metalness={0.8} roughness={0.35} />
    </mesh>
  );
}

/** A square cut plane (translucent) through `point` with normal `normal`. */
export function CutPlane({ point, normal, size = 100, color = "#DC2626", label }: { point: THREE.Vector3; normal: THREE.Vector3; size?: number; color?: string; label?: string }) {
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal.clone().normalize());
  return (
    <group position={point} quaternion={q}>
      <mesh>
        <planeGeometry args={[size, size]} />
        <meshBasicMaterial color={color} transparent opacity={0.16} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <lineSegments>
        <edgesGeometry args={[new THREE.PlaneGeometry(size, size)]} />
        <lineBasicMaterial color={color} />
      </lineSegments>
      {label ? null : null}
    </group>
  );
}
