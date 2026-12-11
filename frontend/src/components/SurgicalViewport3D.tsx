import React, { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ContactShadows, Grid, Html, Line, OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import type { CatalogItem, FemurMeasurements, MeshPayload, SimulationResult } from "../types";

export type BoneRenderMode = "translucent" | "solid" | "wireframe";
export type CameraPreset = "default" | "ap" | "lateral" | "axial";
export type AnatomyPartId = "head" | "neck" | "stem" | "bone" | "osteotomy";

interface Props {
  mesh: MeshPayload;
  measurements: FemurMeasurements;
  simulation: SimulationResult | null;
  catalogRow?: CatalogItem;
  boneMode: BoneRenderMode;
  showBone: boolean;
  showImplant: boolean;
  showAxes: boolean;
  showSphere: boolean;
  showOsteotomy: boolean;
  showCallouts: boolean;
  showMeasurements: boolean;
  showClearanceHeatmap: boolean;
  explodePct: number;
  separateBone: boolean;
  crossSectionPct: number;
  selectedPart: AnatomyPartId | null;
  hoveredPart: AnatomyPartId | null;
  onSelectPart: (part: AnatomyPartId | null) => void;
  onHoverPart: (part: AnatomyPartId | null) => void;
  cameraPreset: CameraPreset;
  presetNonce: number;
  /** Hide the built-in legend and frame (host renders its own HUD). */
  chromeless?: boolean;
  screenshotNonce: number;
}

function buildBufferGeometry(
  vertices: number[][],
  faces: number[][],
  offset: THREE.Vector3
): THREE.BufferGeometry {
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

function computeCentroid(vertices: number[][], offset: THREE.Vector3): [number, number, number] {
  if (vertices.length === 0) return [0, 0, 0];
  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (let i = 0; i < vertices.length; i++) {
    sx += vertices[i][0] - offset.x;
    sy += vertices[i][1] - offset.y;
    sz += vertices[i][2] - offset.z;
  }
  return [sx / vertices.length, sy / vertices.length, sz / vertices.length];
}

function buildClearanceStemGeometry(
  vertices: number[][],
  faces: number[][],
  offset: THREE.Vector3,
  boneVertices: number[][],
  shaftStart: THREE.Vector3,
  shaftDir: THREE.Vector3
): THREE.BufferGeometry {
  const geom = buildBufferGeometry(vertices, faces, offset);
  if (boneVertices.length === 0 || vertices.length === 0) return geom;

  // Subsample bone vertices for fast per-vertex radial clearance estimation
  const step = Math.max(1, Math.floor(boneVertices.length / 450));
  const sampledBone: THREE.Vector3[] = [];
  for (let i = 0; i < boneVertices.length; i += step) {
    sampledBone.push(new THREE.Vector3(boneVertices[i][0], boneVertices[i][1], boneVertices[i][2]));
  }

  const colors = new Float32Array(vertices.length * 3);
  const cGreen = new THREE.Color("#059669");
  const cAmber = new THREE.Color("#D97706");
  const cRed = new THREE.Color("#DC2626");
  const tmpColor = new THREE.Color();

  for (let i = 0; i < vertices.length; i++) {
    const v = new THREE.Vector3(vertices[i][0], vertices[i][1], vertices[i][2]);
    let bestD2 = Infinity;
    let nearest = sampledBone[0];
    for (let j = 0; j < sampledBone.length; j++) {
      const d2 = v.distanceToSquared(sampledBone[j]);
      if (d2 < bestD2) {
        bestD2 = d2;
        nearest = sampledBone[j];
      }
    }
    const ns = nearest.clone().sub(shaftStart).dot(shaftDir);
    const axisPt = shaftStart.clone().addScaledVector(shaftDir, ns);
    const rOut = nearest.clone().sub(axisPt).normalize();
    const outerWall = nearest.clone().sub(v).dot(rOut);
    const endostealClearance = outerWall - 3.0;

    if (endostealClearance < 0.0) {
      tmpColor.copy(cRed);
    } else if (endostealClearance < 0.8) {
      const t = endostealClearance / 0.8;
      tmpColor.copy(cAmber).lerp(cGreen, t * 0.45);
    } else {
      const t = Math.min(1, (endostealClearance - 0.8) / 2.2);
      tmpColor.copy(cAmber).lerp(cGreen, 0.5 + 0.5 * t);
    }

    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }

  geom.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geom;
}

const SceneContent: React.FC<Props> = ({
  mesh,
  measurements,
  simulation,
  catalogRow,
  boneMode,
  showBone,
  showImplant,
  showAxes,
  showSphere,
  showOsteotomy,
  showCallouts,
  showMeasurements,
  showClearanceHeatmap,
  explodePct,
  separateBone,
  crossSectionPct,
  selectedPart,
  hoveredPart,
  onSelectPart,
  onHoverPart,
  cameraPreset,
  presetNonce,
  screenshotNonce,
}) => {
  const { gl } = useThree();
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const headGroupRef = useRef<THREE.Group>(null);
  const neckGroupRef = useRef<THREE.Group>(null);
  const stemGroupRef = useRef<THREE.Group>(null);
  const boneGroupRef = useRef<THREE.Group>(null);
  const animRef = useRef(0);

  const centerOffset = useMemo(() => {
    const [bmin, bmax] = mesh.bounds;
    return new THREE.Vector3(
      (bmin[0] + bmax[0]) / 2,
      (bmin[1] + bmax[1]) / 2,
      (bmin[2] + bmax[2]) / 2
    );
  }, [mesh.bounds]);

  const shiftPt = (pt: [number, number, number]): [number, number, number] => [
    pt[0] - centerOffset.x,
    pt[1] - centerOffset.y,
    pt[2] - centerOffset.z,
  ];

  const shaftStartV = useMemo(() => new THREE.Vector3(...measurements.shaft_axis_start), [measurements.shaft_axis_start]);
  const shaftEndV = useMemo(() => new THREE.Vector3(...measurements.shaft_axis_end), [measurements.shaft_axis_end]);
  const shaftDir = useMemo(() => shaftEndV.clone().sub(shaftStartV).normalize(), [shaftStartV, shaftEndV]);
  const neckJuncV = useMemo(() => new THREE.Vector3(...measurements.neck_junction), [measurements.neck_junction]);
  const headV = useMemo(
    () => new THREE.Vector3(...(simulation?.simulated_head_center ?? measurements.head_center)),
    [simulation?.simulated_head_center, measurements.head_center]
  );
  const neckDir = useMemo(() => headV.clone().sub(neckJuncV).normalize(), [headV, neckJuncV]);
  const lateralDir = useMemo(() => {
    const proj = neckDir.clone().addScaledVector(shaftDir, -neckDir.dot(shaftDir));
    return proj.lengthSq() > 1e-5 ? proj.normalize() : new THREE.Vector3(1, 0, 0);
  }, [neckDir, shaftDir]);

  const boneGeometry = useMemo(
    () => buildBufferGeometry(mesh.vertices, mesh.faces, centerOffset),
    [mesh.vertices, mesh.faces, centerOffset]
  );

  const partsGeometries = useMemo(() => {
    if (!simulation) return null;
    if (simulation.stem_parts) {
      return {
        stemBody: showClearanceHeatmap
          ? buildClearanceStemGeometry(
              simulation.stem_parts.stem_body.vertices,
              simulation.stem_parts.stem_body.faces,
              centerOffset,
              mesh.vertices,
              shaftStartV,
              shaftDir
            )
          : buildBufferGeometry(
              simulation.stem_parts.stem_body.vertices,
              simulation.stem_parts.stem_body.faces,
              centerOffset
            ),
        neckTrunnion: buildBufferGeometry(
          simulation.stem_parts.neck_trunnion.vertices,
          simulation.stem_parts.neck_trunnion.faces,
          centerOffset
        ),
        femoralHead: buildBufferGeometry(
          simulation.stem_parts.femoral_head.vertices,
          simulation.stem_parts.femoral_head.faces,
          centerOffset
        ),
        headCentroid: computeCentroid(simulation.stem_parts.femoral_head.vertices, centerOffset),
        neckCentroid: computeCentroid(simulation.stem_parts.neck_trunnion.vertices, centerOffset),
        stemCentroid: computeCentroid(simulation.stem_parts.stem_body.vertices, centerOffset),
      };
    }
    // Fallback if backend did not return stem_parts
    const fallback = buildBufferGeometry(simulation.stem_vertices, simulation.stem_faces, centerOffset);
    return {
      stemBody: fallback,
      neckTrunnion: null,
      femoralHead: null,
      headCentroid: shiftPt(simulation.simulated_head_center),
      neckCentroid: shiftPt(measurements.neck_junction),
      stemCentroid: [0, 0, -25] as [number, number, number],
    };
  }, [simulation, centerOffset, showClearanceHeatmap, mesh.vertices, shaftStartV, shaftDir, measurements.neck_junction]);

  // Cross-section clipping plane along Z (0% = no cut, 100% = full cut down shaft)
  const clippingPlane = useMemo(() => {
    if (crossSectionPct <= 0) return null;
    const [bmin, bmax] = mesh.bounds;
    const zMin = bmin[2] - centerOffset.z;
    const zMax = bmax[2] - centerOffset.z;
    const cutZ = zMax - (crossSectionPct / 100) * (zMax - zMin);
    return new THREE.Plane(new THREE.Vector3(0, 0, -1), cutZ);
  }, [crossSectionPct, mesh.bounds, centerOffset]);

  // Camera presets
  useEffect(() => {
    const ctrl = controlsRef.current;
    if (!ctrl) return;
    const cam = ctrl.object;
    // Scale the preset distance to the mesh so long reconstructions (extended shafts) fit the frame.
    const [bmin, bmax] = mesh.bounds;
    const extent = Math.max(bmax[0] - bmin[0], bmax[1] - bmin[1], bmax[2] - bmin[2]);
    const k = Math.max(1, (extent * 1.3) / 2 / Math.tan((21 * Math.PI) / 180) / 245);
    ctrl.maxDistance = Math.max(480, 520 * k);
    const tz = 12 / k;
    ctrl.target.set(0, 0, tz);
    if (cameraPreset === "ap") {
      cam.position.set(0, -240 * k, tz);
    } else if (cameraPreset === "lateral") {
      cam.position.set(240 * k, 0, tz);
    } else if (cameraPreset === "axial") {
      cam.position.set(0, -10, 250 * k);
    } else {
      cam.position.set(150 * k, -185 * k, 98 * k);
    }
    cam.up.set(0, 0, 1);
    ctrl.update();
  }, [cameraPreset, presetNonce, mesh.bounds]);

  // Screenshot export
  useEffect(() => {
    if (screenshotNonce === 0) return;
    const dataUrl = gl.domElement.toDataURL("image/png");
    const link = document.createElement("a");
    link.href = dataUrl;
    link.download = `orthoplan_3d_${simulation?.size_label?.replace(/\s+/g, "_") || "viewport"}.png`;
    link.click();
  }, [screenshotNonce, gl, simulation?.size_label]);

  // Eased explode animation
  const targetExplode = explodePct / 100;
  useFrame((_, delta) => {
    const diff = targetExplode - animRef.current;
    if (Math.abs(diff) > 0.001) {
      animRef.current += diff * Math.min(1, delta * 7.5);
    } else {
      animRef.current = targetExplode;
    }
    const e = 1 - Math.pow(1 - animRef.current, 3); // cubic ease-out

    if (headGroupRef.current) {
      headGroupRef.current.position.copy(neckDir).multiplyScalar(e * 48);
    }
    if (neckGroupRef.current) {
      neckGroupRef.current.position.copy(neckDir).multiplyScalar(e * 20);
    }
    if (stemGroupRef.current) {
      stemGroupRef.current.position.copy(shaftDir).multiplyScalar(-e * 38);
    }
    if (boneGroupRef.current) {
      const boneShift = separateBone ? -e * 36 : 0;
      boneGroupRef.current.position.copy(lateralDir).multiplyScalar(boneShift);
    }
  });

  const activeHighlight = hoveredPart ?? selectedPart;
  const getPartOpacity = (part: AnatomyPartId, baseOpacity = 1) => {
    if (!activeHighlight) return baseOpacity;
    return activeHighlight === part ? baseOpacity : Math.min(baseOpacity, 0.25);
  };

  const osteotomyQuat = useMemo(() => {
    if (!simulation) return new THREE.Quaternion();
    const normal = new THREE.Vector3(...simulation.osteotomy_normal).normalize();
    return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
  }, [simulation]);

  const headPos = shiftPt(measurements.head_center);
  const shaftStart = shiftPt(measurements.shaft_axis_start);
  const shaftEnd = shiftPt(measurements.shaft_axis_end);
  const neckJunc = shiftPt(measurements.neck_junction);
  const ostOrigin = simulation ? shiftPt(simulation.osteotomy_origin) : ([0, 0, 0] as [number, number, number]);

  const eStatic = 1 - Math.pow(1 - targetExplode, 3);
  const headOffset = neckDir.clone().multiplyScalar(eStatic * 48);
  const neckOffset = neckDir.clone().multiplyScalar(eStatic * 20);
  const stemOffset = shaftDir.clone().multiplyScalar(-eStatic * 38);

  return (
    <>
      {/* Studio Lighting */}
      <ambientLight intensity={0.75} />
      <hemisphereLight args={["#FFFFFF", "#E2E8F0", 0.65]} />
      <directionalLight position={[180, -220, 260]} intensity={1.15} castShadow />
      <directionalLight position={[-180, 160, -100]} intensity={0.45} color="#EFF6FF" />

      <ContactShadows position={[0, 0, -94]} opacity={0.28} scale={280} blur={2.4} far={220} color="#0F172A" />

      <Grid
        position={[0, 0, -95]}
        rotation={[Math.PI / 2, 0, 0]}
        args={[320, 320]}
        cellSize={20}
        cellThickness={0.5}
        cellColor="#C9D3E1"
        sectionSize={100}
        sectionThickness={0.9}
        sectionColor="#A9B7CB"
        fadeDistance={420}
      />

      {/* Patient Femur Cortex */}
      {showBone && (
        <group ref={boneGroupRef}>
          <mesh
            geometry={boneGeometry}
            onClick={(e) => {
              e.stopPropagation();
              onSelectPart("bone");
            }}
            onPointerOver={(e) => {
              e.stopPropagation();
              onHoverPart("bone");
            }}
            onPointerOut={() => onHoverPart(null)}
          >
            {boneMode === "wireframe" ? (
              <meshBasicMaterial
                color="#64748B"
                wireframe
                transparent
                opacity={getPartOpacity("bone", 0.45)}
                clippingPlanes={clippingPlane ? [clippingPlane] : []}
              />
            ) : boneMode === "solid" ? (
              <meshStandardMaterial
                color={activeHighlight === "bone" ? "#F3E5AB" : "#EAE3D2"}
                roughness={0.58}
                metalness={0.04}
                transparent={Boolean(activeHighlight && activeHighlight !== "bone")}
                opacity={getPartOpacity("bone", 1)}
                clippingPlanes={clippingPlane ? [clippingPlane] : []}
                side={THREE.DoubleSide}
              />
            ) : (
              <meshPhysicalMaterial
                color={activeHighlight === "bone" ? "#F3E5AB" : "#EAE3D2"}
                transparent
                opacity={getPartOpacity("bone", 0.42)}
                roughness={0.35}
                metalness={0.04}
                depthWrite={false}
                side={THREE.DoubleSide}
                clippingPlanes={clippingPlane ? [clippingPlane] : []}
              />
            )}
          </mesh>
        </group>
      )}

      {/* Split Implant Parts: Stem Body, Neck Trunnion, Femoral Head */}
      {showImplant && partsGeometries && (
        <>
          <group ref={stemGroupRef}>
            <mesh
              geometry={partsGeometries.stemBody}
              onClick={(e) => {
                e.stopPropagation();
                onSelectPart("stem");
              }}
              onPointerOver={(e) => {
                e.stopPropagation();
                onHoverPart("stem");
              }}
              onPointerOut={() => onHoverPart(null)}
            >
              <meshStandardMaterial
                color={
                  showClearanceHeatmap
                    ? "#FFFFFF"
                    : activeHighlight === "stem"
                      ? "#2563EB"
                      : "#94A3B8"
                }
                vertexColors={showClearanceHeatmap}
                roughness={0.28}
                metalness={showClearanceHeatmap ? 0.25 : 0.72}
                transparent={Boolean(activeHighlight && activeHighlight !== "stem")}
                opacity={getPartOpacity("stem", 1)}
              />
            </mesh>
            {showCallouts && (
              <Html
                position={[
                  partsGeometries.stemCentroid[0] - 28,
                  partsGeometries.stemCentroid[1],
                  partsGeometries.stemCentroid[2],
                ]}
                center
              >
                <button
                  type="button"
                  onClick={() => onSelectPart("stem")}
                  className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold shadow-sm transition-all ${
                    activeHighlight === "stem"
                      ? "border-primary bg-primary text-white"
                      : "border-white bg-white/90 text-ink shadow-sm hover:border-primary"
                  }`}
                >
                  3 · Stem
                </button>
              </Html>
            )}
          </group>

          {partsGeometries.neckTrunnion && (
            <group ref={neckGroupRef}>
              <mesh
                geometry={partsGeometries.neckTrunnion}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectPart("neck");
                }}
                onPointerOver={(e) => {
                  e.stopPropagation();
                  onHoverPart("neck");
                }}
                onPointerOut={() => onHoverPart(null)}
              >
                <meshStandardMaterial
                  color={activeHighlight === "neck" ? "#2563EB" : "#64748B"}
                  roughness={0.26}
                  metalness={0.75}
                  transparent={Boolean(activeHighlight && activeHighlight !== "neck")}
                  opacity={getPartOpacity("neck", 1)}
                />
              </mesh>
              {showCallouts && (
                <Html
                  position={[
                    partsGeometries.neckCentroid[0] + 18,
                    partsGeometries.neckCentroid[1],
                    partsGeometries.neckCentroid[2] + 12,
                  ]}
                  center
                >
                  <button
                    type="button"
                    onClick={() => onSelectPart("neck")}
                    className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold shadow-sm transition-all ${
                      activeHighlight === "neck"
                        ? "border-primary bg-primary text-white"
                        : "border-white bg-white/90 text-ink shadow-sm hover:border-primary"
                    }`}
                  >
                    2 · Neck
                  </button>
                </Html>
              )}
            </group>
          )}

          {partsGeometries.femoralHead && (
            <group ref={headGroupRef}>
              <mesh
                geometry={partsGeometries.femoralHead}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectPart("head");
                }}
                onPointerOver={(e) => {
                  e.stopPropagation();
                  onHoverPart("head");
                }}
                onPointerOut={() => onHoverPart(null)}
              >
                <meshStandardMaterial
                  color={activeHighlight === "head" ? "#2563EB" : "#CBD5E1"}
                  roughness={0.18}
                  metalness={0.82}
                  transparent={Boolean(activeHighlight && activeHighlight !== "head")}
                  opacity={getPartOpacity("head", 1)}
                />
              </mesh>
              {showCallouts && (
                <Html
                  position={[
                    partsGeometries.headCentroid[0] + 24,
                    partsGeometries.headCentroid[1],
                    partsGeometries.headCentroid[2] + 18,
                  ]}
                  center
                >
                  <button
                    type="button"
                    onClick={() => onSelectPart("head")}
                    className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold shadow-sm transition-all ${
                      activeHighlight === "head"
                        ? "border-primary bg-primary text-white"
                        : "border-white bg-white/90 text-ink shadow-sm hover:border-primary"
                    }`}
                  >
                    1 · Head
                  </button>
                </Html>
              )}
            </group>
          )}

          {/* Dashed leader lines when exploded */}
          {explodePct > 1 && (
            <>
              <Line
                points={[
                  partsGeometries.headCentroid,
                  [
                    partsGeometries.headCentroid[0] + headOffset.x,
                    partsGeometries.headCentroid[1] + headOffset.y,
                    partsGeometries.headCentroid[2] + headOffset.z,
                  ],
                ]}
                color="#2563EB"
                lineWidth={1.5}
                dashed
                dashSize={4}
                gapSize={2.5}
              />
              <Line
                points={[
                  partsGeometries.neckCentroid,
                  [
                    partsGeometries.neckCentroid[0] + neckOffset.x,
                    partsGeometries.neckCentroid[1] + neckOffset.y,
                    partsGeometries.neckCentroid[2] + neckOffset.z,
                  ],
                ]}
                color="#0D9488"
                lineWidth={1.5}
                dashed
                dashSize={4}
                gapSize={2.5}
              />
              <Line
                points={[
                  partsGeometries.stemCentroid,
                  [
                    partsGeometries.stemCentroid[0] + stemOffset.x,
                    partsGeometries.stemCentroid[1] + stemOffset.y,
                    partsGeometries.stemCentroid[2] + stemOffset.z,
                  ],
                ]}
                color="#64748B"
                lineWidth={1.5}
                dashed
                dashSize={4}
                gapSize={2.5}
              />
            </>
          )}
        </>
      )}

      {/* Callouts for Femur Cortex (4) and Osteotomy Plane (5) */}
      {showCallouts && showBone && (
        <Html position={[shaftStart[0] - 32, shaftStart[1], shaftStart[2] + 40]} center>
          <button
            type="button"
            onClick={() => onSelectPart("bone")}
            className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold shadow-sm transition-all ${
              activeHighlight === "bone"
                ? "border-primary bg-primary text-white"
                : "border-line bg-surface/95 text-ink hover:border-primary"
            }`}
          >
            4 · Femur cortex
          </button>
        </Html>
      )}

      {/* Osteotomy Neck Resection Plane */}
      {showOsteotomy && simulation && (
        <group>
          <mesh
            position={ostOrigin}
            quaternion={osteotomyQuat}
            onClick={(e) => {
              e.stopPropagation();
              onSelectPart("osteotomy");
            }}
            onPointerOver={(e) => {
              e.stopPropagation();
              onHoverPart("osteotomy");
            }}
            onPointerOut={() => onHoverPart(null)}
          >
            <cylinderGeometry args={[21, 21, 0.8, 36]} />
            <meshBasicMaterial
              color={activeHighlight === "osteotomy" ? "#2563EB" : "#0D9488"}
              transparent
              opacity={getPartOpacity("osteotomy", 0.34)}
              side={THREE.DoubleSide}
              depthWrite={false}
            />
          </mesh>
          {showCallouts && (
            <Html position={[ostOrigin[0] + 28, ostOrigin[1], ostOrigin[2] - 12]} center>
              <button
                type="button"
                onClick={() => onSelectPart("osteotomy")}
                className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold shadow-sm transition-all ${
                  activeHighlight === "osteotomy"
                    ? "border-primary bg-primary text-white"
                    : "border-white bg-white/90 text-ink shadow-sm hover:border-primary"
                }`}
              >
                5 · Osteotomy plane
              </button>
            </Html>
          )}
        </group>
      )}

      {/* Femoral Head Sphere Fit Overlay */}
      {showSphere && (
        <mesh position={headPos}>
          <sphereGeometry args={[measurements.head_diameter_mm / 2, 24, 24]} />
          <meshBasicMaterial color="#2563EB" wireframe transparent opacity={0.3} />
        </mesh>
      )}

      {/* Shaft & Neck Axis Vectors */}
      {showAxes && (
        <>
          <Line points={[shaftStart, shaftEnd]} color="#0D9488" lineWidth={2} />
          <Line points={[neckJunc, headPos]} color="#D97706" lineWidth={2} />
        </>
      )}

      {/* Measurement Overlay (mm dimension lines) */}
      {showMeasurements && (
        <>
          <Line
            points={[
              [headPos[0] - measurements.head_diameter_mm / 2, headPos[1], headPos[2] + measurements.head_diameter_mm / 2 + 6],
              [headPos[0] + measurements.head_diameter_mm / 2, headPos[1], headPos[2] + measurements.head_diameter_mm / 2 + 6],
            ]}
            color="#2563EB"
            lineWidth={2}
          />
          <Html position={[headPos[0], headPos[1], headPos[2] + measurements.head_diameter_mm / 2 + 13]} center>
            <div className="whitespace-nowrap rounded-md border border-primary/30 bg-white/90 px-2 py-0.5 font-mono text-xs font-semibold text-primary shadow-sm">
              Head Ø {measurements.head_diameter_mm.toFixed(1)} mm
            </div>
          </Html>
          {catalogRow && (
            <Html position={[neckJunc[0] + 20, neckJunc[1], neckJunc[2] - catalogRow.stem_length_mm * 0.45]} center>
              <div className="whitespace-nowrap rounded-md border border-accent/30 bg-white/90 px-2 py-0.5 font-mono text-xs font-semibold text-accent shadow-sm">
                Stem {catalogRow.stem_length_mm} mm · Canal {catalogRow.canal_width_mm} mm
              </div>
            </Html>
          )}
        </>
      )}

      <OrbitControls ref={controlsRef} enableDamping dampingFactor={0.08} minDistance={70} maxDistance={480} />
    </>
  );
};

export const SurgicalViewport3D: React.FC<Props> = (props) => {
  return (
    <div className={props.chromeless ? "relative h-full w-full overflow-hidden bg-[#EEF2F8]" : "relative h-full w-full overflow-hidden rounded-card border border-[#E3E8F0] bg-[#EEF2F8] shadow-card"}>
      {/* Light studio backdrop: cool grey so the ivory bone and titanium stem keep contrast */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{ background: "radial-gradient(120% 95% at 50% 0%, #FFFFFF 0%, #EEF2F8 48%, #D9E1EC 100%)" }}
      />
      <Canvas
        camera={{ position: [150, -185, 98], fov: 42, near: 1, far: 1500, up: [0, 0, 1] }}
        dpr={[1, 2]}
        gl={{ alpha: true, preserveDrawingBuffer: true, localClippingEnabled: true }}
        onPointerMissed={() => props.onSelectPart(null)}
      >
        <SceneContent {...props} />
      </Canvas>

      {/* Bottom Legend & Clearance Heatmap Scale */}
      {!props.chromeless && <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-3 rounded-lg border border-white bg-white/80 px-3 py-1.5 text-xs font-medium text-ink-secondary shadow-sm backdrop-blur">
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#EAE3D2] ring-1 ring-line-strong" /> Femur cortex
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-slate-500" /> Brushed titanium
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-accent" /> Osteotomy / shaft
          </span>
        </div>

        {props.showClearanceHeatmap && (
          <div className="flex items-center gap-2 rounded-lg border border-white bg-white/85 px-3 py-1.5 text-xs font-medium text-ink shadow-sm backdrop-blur">
            <span className="text-ink-muted">Clearance:</span>
            <span className="flex items-center gap-1 text-danger">
              <span className="h-2.5 w-2.5 rounded-full bg-danger" /> &lt;0 mm
            </span>
            <span className="flex items-center gap-1 text-warning">
              <span className="h-2.5 w-2.5 rounded-full bg-warning" /> 0–0.8 mm
            </span>
            <span className="flex items-center gap-1 text-success">
              <span className="h-2.5 w-2.5 rounded-full bg-success" /> ≥0.8 mm
            </span>
          </div>
        )}
      </div>}
    </div>
  );
};
