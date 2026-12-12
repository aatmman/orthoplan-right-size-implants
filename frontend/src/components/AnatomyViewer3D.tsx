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

const loader = new STLLoader();
const cache = new Map<string, Promise<THREE.BufferGeometry>>();
function loadGeom(url: string) {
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

function Part({ part, onLoaded }: { part: ViewerPart; onLoaded: (k: string, b: THREE.Box3) => void }) {
  const [geom, setGeom] = useState<THREE.BufferGeometry | null>(null);
  useEffect(() => {
    let live = true;
    loadGeom(part.url)
      .then((g) => {
        if (!live) return;
        setGeom(g);
        g.computeBoundingBox();
        onLoaded(part.key, g.boundingBox!.clone());
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [part.url]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!geom || part.visible === false) return null;
  const op = part.opacity ?? 1;
  return (
    <mesh geometry={geom} castShadow receiveShadow>
      <meshStandardMaterial color={part.color} roughness={0.62} metalness={0.04} transparent={op < 1} opacity={op} depthWrite={op >= 1} side={THREE.DoubleSide} />
    </mesh>
  );
}

function Framer({ box, preset, front = -1 }: { box: THREE.Box3 | null; preset: ViewPreset; front?: 1 | -1 }) {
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
  }, [box, preset, camera, controls, front]);
  return null;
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
  const loading = Object.keys(boxes).length < parts.length;
  return (
    <div className="relative h-full w-full overflow-hidden bg-[#EEF2F8]" style={{ height }}>
      <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(120% 95% at 50% 0%, #FFFFFF 0%, #EEF2F8 48%, #D9E1EC 100%)" }} />
      <Canvas camera={{ fov: 38, up: [0, 0, 1], position: [200, -260, 140] }} dpr={[1, 2]} gl={{ alpha: true, preserveDrawingBuffer: true }} shadows>
        <ambientLight intensity={0.55} />
        <hemisphereLight args={["#ffffff", "#b9c4d6", 0.55]} />
        <directionalLight position={[160, -220, 260]} intensity={1.15} castShadow />
        <directionalLight position={[-180, 160, 80]} intensity={0.35} />
        {parts.map((p) => (
          <Part key={p.key} part={p} onLoaded={onLoaded} />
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
        <Framer box={box} preset={preset} front={front} />
        <OrbitControls makeDefault enableDamping dampingFactor={0.08} />
      </Canvas>
      {loading && <div className="absolute inset-0 flex items-center justify-center text-sm text-ink-muted">Loading 3D model…</div>}
      {caption && <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex flex-wrap gap-2">{caption}</div>}
      {children}
    </div>
  );
}
