import React, { useMemo, useRef } from "react";
import { Canvas } from "@react-three/fiber";
import { Grid, Line, OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import type { FemurMeasurements, MeshPayload, SimulationResult } from "../types";

export type BoneRenderMode = "translucent" | "solid" | "wireframe";
export type CameraPreset = "default" | "ap" | "lateral" | "axial";

interface Props {
  mesh: MeshPayload;
  measurements: FemurMeasurements;
  simulation: SimulationResult | null;
  boneMode: BoneRenderMode;
  showAxes: boolean;
  showSphere: boolean;
  showOsteotomy: boolean;
  cameraPreset: CameraPreset;
  presetNonce: number;
}

function buildBufferGeometry(vertices: number[][], faces: number[][], offset: THREE.Vector3): THREE.BufferGeometry {
  const geom = new THREE.BufferGeometry();
  const pos = new Float32Array(vertices.length * 3);
  for (let i = 0; i < vertices.length; i++) {
    pos[i * 3] = vertices[i][0] - offset.x;
    pos[i * 3 + 1] = vertices[i][1] - offset.y;
    pos[i * 3 + 2] = vertices[i][2] - offset.z;
  }
  const idx = new Uint32Array(faces.length * 3);
  for (let i = 0; i < faces.length; i++) {
    idx[i * 3] = faces[i][0];
    idx[i * 3 + 1] = faces[i][1];
    idx[i * 3 + 2] = faces[i][2];
  }
  geom.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geom.setIndex(new THREE.BufferAttribute(idx, 1));
  geom.computeVertexNormals();
  return geom;
}

const SceneContent: React.FC<Props> = ({
  mesh,
  measurements,
  simulation,
  boneMode,
  showAxes,
  showSphere,
  showOsteotomy,
  cameraPreset,
  presetNonce,
}) => {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);

  const centerOffset = useMemo(() => {
    const [bmin, bmax] = mesh.bounds;
    return new THREE.Vector3(
      (bmin[0] + bmax[0]) / 2,
      (bmin[1] + bmax[1]) / 2,
      (bmin[2] + bmax[2]) / 2
    );
  }, [mesh.bounds]);

  const boneGeometry = useMemo(
    () => buildBufferGeometry(mesh.vertices, mesh.faces, centerOffset),
    [mesh.vertices, mesh.faces, centerOffset]
  );

  const stemGeometry = useMemo(() => {
    if (!simulation) return null;
    return buildBufferGeometry(simulation.stem_vertices, simulation.stem_faces, centerOffset);
  }, [simulation, centerOffset]);

  React.useEffect(() => {
    const ctrl = controlsRef.current;
    if (!ctrl) return;
    const cam = ctrl.object;
    ctrl.target.set(0, 0, 12);
    if (cameraPreset === "ap") {
      cam.position.set(0, -230, 12);
    } else if (cameraPreset === "lateral") {
      cam.position.set(230, 0, 12);
    } else if (cameraPreset === "axial") {
      cam.position.set(0, -10, 240);
    } else {
      cam.position.set(145, -180, 95);
    }
    cam.up.set(0, 0, 1);
    ctrl.update();
  }, [cameraPreset, presetNonce]);

  const shiftPt = (pt: [number, number, number]): [number, number, number] => [
    pt[0] - centerOffset.x,
    pt[1] - centerOffset.y,
    pt[2] - centerOffset.z,
  ];

  const stemColor = useMemo(() => {
    if (!simulation) return "#94A3B8";
    if (simulation.status === "CORTICAL_BREACH_RISK") return "#EF4444";
    if (simulation.status === "TIGHT_PRESS_FIT" || simulation.status === "UNDERSIZED_LOOSE") return "#F59E0B";
    return "#38BDF8";
  }, [simulation]);

  const osteotomyQuat = useMemo(() => {
    if (!simulation) return new THREE.Quaternion();
    const normal = new THREE.Vector3(...simulation.osteotomy_normal).normalize();
    return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
  }, [simulation]);

  const headPos = shiftPt(measurements.head_center);
  const shaftStart = shiftPt(measurements.shaft_axis_start);
  const shaftEnd = shiftPt(measurements.shaft_axis_end);
  const neckJunc = shiftPt(measurements.neck_junction);

  return (
    <>
      <color attach="background" args={["#070B12"]} />
      <ambientLight intensity={0.65} />
      <directionalLight position={[180, -220, 240]} intensity={1.1} />
      <directionalLight position={[-180, 160, -120]} intensity={0.45} color="#7DD3FC" />

      <Grid
        position={[0, 0, -95]}
        rotation={[Math.PI / 2, 0, 0]}
        args={[320, 320]}
        cellSize={20}
        cellThickness={0.5}
        cellColor="#172033"
        sectionSize={100}
        sectionThickness={0.9}
        sectionColor="#26334D"
        fadeDistance={420}
      />

      {/* Patient Femur Cortex */}
      <mesh geometry={boneGeometry}>
        {boneMode === "wireframe" ? (
          <meshBasicMaterial color="#94A3B8" wireframe transparent opacity={0.45} />
        ) : boneMode === "solid" ? (
          <meshStandardMaterial color="#D6CFC2" roughness={0.62} metalness={0.05} />
        ) : (
          <meshPhysicalMaterial
            color="#CBD5E1"
            transparent
            opacity={0.32}
            roughness={0.35}
            metalness={0.05}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        )}
      </mesh>

      {/* Parametric Simulated Femoral Stem + Modular Head */}
      {stemGeometry && (
        <mesh geometry={stemGeometry}>
          <meshStandardMaterial
            color={stemColor}
            roughness={0.28}
            metalness={0.68}
            emissive={simulation?.status === "CORTICAL_BREACH_RISK" ? "#7F1D1D" : "#000000"}
            emissiveIntensity={0.45}
          />
        </mesh>
      )}

      {/* Osteotomy Neck Resection Plane */}
      {showOsteotomy && simulation && (
        <mesh position={shiftPt(simulation.osteotomy_origin)} quaternion={osteotomyQuat}>
          <cylinderGeometry args={[34, 34, 0.8, 36]} />
          <meshBasicMaterial color="#14B8A6" transparent opacity={0.28} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
      )}

      {/* Femoral Head Sphere Fit Overlay */}
      {showSphere && (
        <mesh position={headPos}>
          <sphereGeometry args={[measurements.head_diameter_mm / 2, 24, 24]} />
          <meshBasicMaterial color="#0EA5E9" wireframe transparent opacity={0.35} />
        </mesh>
      )}

      {/* Shaft & Neck Axis Vectors */}
      {showAxes && (
        <>
          <Line points={[shaftStart, shaftEnd]} color="#14B8A6" lineWidth={2} />
          <Line points={[neckJunc, headPos]} color="#F97316" lineWidth={2} />
        </>
      )}

      <OrbitControls ref={controlsRef} enableDamping dampingFactor={0.08} minDistance={80} maxDistance={460} />
    </>
  );
};

export const SurgicalViewport3D: React.FC<Props> = (props) => {
  return (
    <div className="relative h-full w-full overflow-hidden rounded border border-slate-800 bg-[#070B12]">
      <Canvas
        camera={{ position: [145, -180, 95], fov: 42, near: 1, far: 1500, up: [0, 0, 1] }}
        dpr={[1, 2]}
      >
        <SceneContent {...props} />
      </Canvas>
      <div className="pointer-events-none absolute bottom-2.5 left-3 flex flex-wrap gap-3 text-[11px] font-mono text-slate-400">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-slate-300/60" /> Cortex Mesh
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-sky-400" /> Simulated Stem
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-teal-400" /> Osteotomy / Shaft
        </span>
      </div>
    </div>
  );
};

