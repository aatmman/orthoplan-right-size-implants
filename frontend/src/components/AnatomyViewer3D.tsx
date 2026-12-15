import React, { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { Grid, Html, OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";

export interface ViewerPart {
  key: string;
  url: string;
  color: string;
  label: string;
  visible?: boolean;
  opacity?: number;
  /** move the whole bone (exploded view) */
  position?: [number, number, number];
  /** per-vertex colours (r,g,b 0..1, 3 per vertex) from the bone's vertex positions — the "fit map" */
  heat?: ((pos: ArrayLike<number>) => Float32Array) | null;
}

/** Simple implant footprint drawn on the bone: a translucent rounded box (knee femur / tibial tray). */
export interface ViewerOverlay {
  key: string;
  kind: "box";
  center: [number, number, number];
  size: [number, number, number];
  color: string;
  label?: string;
}

export type ViewPreset = "iso" | "ap" | "lat" | "axial";
export type BoneDisplay = "see" | "solid" | "wire";
export interface Section {
  axis: "coronal" | "axial";
  /** 0 = no cut, 100 = everything cut away */
  pct: number;
}

const loader = new STLLoader();
const cache = new Map<string, Promise<THREE.BufferGeometry>>();
export function loadGeom(url: string) {
  if (!cache.has(url)) {
    cache.set(
      url,
      fetch(url)
        .then((r) => {
          if (!r.ok) throw new Error(`${r.status}`);
          return r.arrayBuffer();
        })
        .then((b) => {
          const g = loader.parse(b);
          g.computeVertexNormals();
          return g;
        }),
    );
  }
  return cache.get(url)!;
}

function Part({
  part,
  display,
  clip,
  onLoaded,
  onPick,
}: {
  part: ViewerPart;
  display: BoneDisplay;
  clip: THREE.Plane | null;
  onLoaded: (k: string, b: THREE.Box3) => void;
  onPick?: (key: string) => void;
}) {
  const [geom, setGeom] = useState<THREE.BufferGeometry | null>(null);
  useEffect(() => {
    let live = true;
    loadGeom(part.url)
      .then((g) => {
        if (!live) return;
        // own copy: the fit map writes vertex colours, and the same file can be open twice
        const mine = g.clone();
        mine.computeBoundingBox();
        setGeom(mine);
        onLoaded(part.key, mine.boundingBox!.clone());
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [part.url]); // eslint-disable-line react-hooks/exhaustive-deps
  const hasHeat = useMemo(() => {
    if (!geom) return false;
    if (!part.heat) {
      geom.deleteAttribute("color");
      return false;
    }
    const pos = geom.getAttribute("position").array as ArrayLike<number>;
    geom.setAttribute("color", new THREE.BufferAttribute(part.heat(pos), 3));
    return true;
  }, [geom, part.heat]);
  if (!geom || part.visible === false) return null;
  const op = display === "solid" || hasHeat ? 1 : part.opacity ?? 1;
  return (
    <mesh
      geometry={geom}
      position={part.position || [0, 0, 0]}
      castShadow
      receiveShadow
      onClick={
        onPick
          ? (e) => {
              e.stopPropagation();
              onPick(part.key);
            }
          : undefined
      }
    >
      <meshStandardMaterial
        key={`${hasHeat}-${display}`}
        color={hasHeat ? "#ffffff" : part.color}
        vertexColors={hasHeat}
        roughness={0.62}
        metalness={0.04}
        wireframe={display === "wire"}
        transparent={op < 1}
        opacity={op}
        depthWrite={op >= 1}
        side={THREE.DoubleSide}
        clippingPlanes={clip ? [clip] : []}
      />
    </mesh>
  );
}

function Framer({ box, preset, front = -1, resetKey = 0 }: { box: THREE.Box3 | null; preset: ViewPreset; front?: 1 | -1; resetKey?: number }) {
  const { camera, controls } = useThree() as unknown as { camera: THREE.PerspectiveCamera; controls: any };
  useEffect(() => {
    if (!box) return;
    const c = box.getCenter(new THREE.Vector3());
    const r = box.getSize(new THREE.Vector3()).length() / 2;
    const d = (r / Math.sin(((camera.fov || 40) * Math.PI) / 360)) * 1.05;
    const dir =
      preset === "ap" ? new THREE.Vector3(0, front, 0) : preset === "lat" ? new THREE.Vector3(1, 0, 0) : preset === "axial" ? new THREE.Vector3(0, 0.05 * front, 1) : new THREE.Vector3(0.75 * -front, front, 0.45);
    camera.position.copy(c.clone().add(dir.normalize().multiplyScalar(d)));
    camera.up.set(0, 0, 1);
    camera.near = 1;
    camera.far = d * 10;
    camera.updateProjectionMatrix();
    if (controls) {
      controls.target.copy(c);
      controls.update();
    } else camera.lookAt(c);
  }, [box, preset, camera, controls, front, resetKey]);
  return null;
}

function LocalClipping() {
  const { gl } = useThree();
  useEffect(() => {
    gl.localClippingEnabled = true;
  }, [gl]);
  return null;
}

/** Save what the 3D view shows as a PNG (the canvas keeps its drawing buffer for this). */
export function exportViewerPng(name: string) {
  const canvas = document.querySelector<HTMLCanvasElement>("[data-viewer3d] canvas");
  if (!canvas) return;
  const a = document.createElement("a");
  a.href = canvas.toDataURL("image/png");
  a.download = `${name}.png`;
  a.click();
}

export function AnatomyViewer3D({
  parts,
  overlays = [],
  preset = "iso",
  height = "100%",
  caption,
  children,
  scene,
  frameKeys,
  front,
  display = "see",
  section,
  resetKey,
  onPick,
}: {
  parts: ViewerPart[];
  overlays?: ViewerOverlay[];
  preset?: ViewPreset;
  height?: string | number;
  caption?: React.ReactNode;
  children?: React.ReactNode;
  /** extra three.js content (implants, cut planes) drawn in the same scene and frame as the bones */
  scene?: React.ReactNode;
  /** only these parts set the camera framing (default: all) */
  frameKeys?: string[];
  /** Which way is the patient's front: -1 = -y (default, older cases), 1 = +y (RAS meshes: knee, pelvis, clinical femur). */
  front?: 1 | -1;
  /** see-through, solid or wireframe bone */
  display?: BoneDisplay;
  /** cut the bone away (front-to-back or top-down) to see the implant inside; implants are never cut */
  section?: Section;
  /** change to put the camera back */
  resetKey?: number;
  /** a bone was clicked */
  onPick?: (key: string) => void;
}) {
  const [boxes, setBoxes] = useState<Record<string, THREE.Box3>>({});
  const onLoaded = useRef((k: string, b: THREE.Box3) => setBoxes((p) => ({ ...p, [k]: b }))).current;
  const box = useMemo(() => {
    const vals = Object.entries(boxes)
      .filter(([k]) => !frameKeys || frameKeys.includes(k))
      .map(([, v]) => v);
    if (!vals.length) return null;
    const b = vals[0].clone();
    vals.slice(1).forEach((v) => b.union(v));
    return b;
  }, [boxes, frameKeys]);
  const clip = useMemo(() => {
    if (!box || !section || section.pct <= 0) return null;
    const f = Math.min(section.pct, 99.5) / 100;
    if (section.axis === "axial") {
      const cut = box.max.z - f * (box.max.z - box.min.z);
      return new THREE.Plane(new THREE.Vector3(0, 0, -1), cut); // keep z <= cut
    }
    const fr = front ?? -1;
    if (fr === 1) {
      const cut = box.max.y - f * (box.max.y - box.min.y);
      return new THREE.Plane(new THREE.Vector3(0, -1, 0), cut); // front is +y: keep y <= cut
    }
    const cut = box.min.y + f * (box.max.y - box.min.y);
    return new THREE.Plane(new THREE.Vector3(0, 1, 0), -cut); // front is -y: keep y >= cut
  }, [box, section?.axis, section?.pct, front]); // eslint-disable-line react-hooks/exhaustive-deps
  const loading = Object.keys(boxes).length < parts.length;
  return (
    <div data-viewer3d className="relative h-full w-full overflow-hidden bg-[#EEF2F8]" style={{ height }}>
      <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(120% 95% at 50% 0%, #FFFFFF 0%, #EEF2F8 48%, #D9E1EC 100%)" }} />
      <Canvas camera={{ fov: 38, up: [0, 0, 1], position: [200, -260, 140] }} dpr={[1, 2]} gl={{ alpha: true, preserveDrawingBuffer: true }} shadows>
        <LocalClipping />
        <ambientLight intensity={0.55} />
        <hemisphereLight args={["#ffffff", "#b9c4d6", 0.55]} />
        <directionalLight position={[160, -220, 260]} intensity={1.15} castShadow />
        <directionalLight position={[-180, 160, 80]} intensity={0.35} />
        {parts.map((p) => (
          <Part key={p.key} part={p} display={display} clip={clip} onLoaded={onLoaded} onPick={onPick} />
        ))}
        {overlays.map((o) => (
          <group key={o.key} position={o.center}>
            <mesh>
              <boxGeometry args={o.size} />
              <meshStandardMaterial color={o.color} transparent opacity={0.28} depthWrite={false} />
            </mesh>
            <lineSegments>
              <edgesGeometry args={[new THREE.BoxGeometry(...o.size)]} />
              <lineBasicMaterial color={o.color} />
            </lineSegments>
            {o.label && (
              <Html position={[o.size[0] / 2 + 6, 0, 0]} center={false}>
                <div className="whitespace-nowrap rounded-md border border-[#1E40AF]/25 bg-white/90 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-[#1E40AF] shadow-sm">{o.label}</div>
              </Html>
            )}
          </group>
        ))}
        {scene}
        {box && <Grid position={[0, 0, box.min.z - 1]} rotation={[Math.PI / 2, 0, 0]} args={[400, 400]} cellSize={10} sectionSize={50} cellColor="#d5dce8" sectionColor="#c2cbdb" fadeDistance={420} infiniteGrid />}
        <Framer box={box} preset={preset} front={front} resetKey={resetKey} />
        <OrbitControls makeDefault enableDamping dampingFactor={0.08} />
      </Canvas>
      {loading && <div className="absolute inset-0 flex items-center justify-center text-sm text-ink-muted">Loading 3D model…</div>}
      {caption && <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex flex-wrap gap-2">{caption}</div>}
      {children}
    </div>
  );
}
