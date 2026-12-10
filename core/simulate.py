"""Pre-operative 3D implant-on-bone surgical simulation engine (approximate, demo-grade).

Generates a parametric 3D femoral stem + modular head mesh, aligns it inside
the patient femur coordinate frame according to surgeon controls, and computes
cortical wall clearance, canal fill %, leg-length/offset deltas, and breach risks.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
import trimesh
from scipy.spatial import cKDTree

from core import DEMO_MEASUREMENT_LABEL
from core.measure import FemurMeasurements


@dataclass(frozen=True)
class SimulationParams:
    """Surgeon-controlled pre-op positioning and implant configuration."""

    size_id: int
    varus_valgus_deg: float = 0.0
    anteversion_deg: float = 12.0
    seating_offset_mm: float = 0.0
    osteotomy_height_mm: float = 0.0
    neck_offset_mode: str = "standard"  # "standard" or "high" (+4 mm)


@dataclass(frozen=True)
class SimulationResult:
    """Numerical fit telemetry + 3D mesh buffers for Three.js rendering."""

    size_id: int
    size_label: str
    status: str  # OPTIMAL_FIT | TIGHT_PRESS_FIT | CORTICAL_BREACH_RISK | UNDERSIZED_LOOSE
    min_outer_wall_mm: float
    min_endosteal_clearance_mm: float
    canal_fill_pct: float
    leg_length_delta_mm: float
    femoral_offset_delta_mm: float
    simulated_head_center: tuple[float, float, float]
    osteotomy_origin: tuple[float, float, float]
    osteotomy_normal: tuple[float, float, float]
    stem_vertices: list[list[float]]
    stem_faces: list[list[int]]
    clearance_warnings: tuple[str, ...]
    stem_parts: dict[str, dict[str, Any]] | None = None
    label: str = DEMO_MEASUREMENT_LABEL


def _normalize(v: np.ndarray) -> np.ndarray:
    n = float(np.linalg.norm(v))
    if n < 1e-8:
        raise ValueError("Cannot normalize zero-length vector.")
    return v / n


def _build_local_stem_mesh(
    head_diameter_mm: float,
    neck_shaft_angle_deg: float,
    canal_width_mm: float,
    stem_length_mm: float,
    proximal_width_mm: float,
    distal_width_mm: float,
    offset_mm: float,
) -> tuple[dict[str, trimesh.Trimesh], np.ndarray, np.ndarray]:
    """Build parametric tapered femoral stem + neck + modular head in local coords.

    Local frame:
    - Origin (0,0,0): neck-shaft osteotomy reference junction
    - +Z: proximal shaft direction (stem extends toward -Z)
    - +X: medial direction toward femoral head
    - +Y: anterior-posterior axis
    Returns (stem_mesh, stem_body_sample_points, local_head_center).
    """
    n_seg = 24
    angles = np.linspace(0.0, 2.0 * np.pi, n_seg, endpoint=False)
    rings: list[tuple[float, float, float, float]] = []

    # Tapered stem body from z = +8 mm (shoulder) down to -stem_length_mm
    z_vals = np.linspace(-stem_length_mm, 6.0, 18)
    for idx, z in enumerate(z_vals):
        t = idx / (len(z_vals) - 1)  # 0 distal tip -> 1 proximal shoulder
        rx = 0.5 * ((1.0 - t) * distal_width_mm + t * proximal_width_mm)
        ry = rx * 0.78
        cx = -0.15 * proximal_width_mm * (1.0 - t) * 0.2
        rings.append((cx, z, rx, ry))

    verts: list[np.ndarray] = []
    faces: list[list[int]] = []
    body_samples: list[np.ndarray] = []

    for cx, z, rx, ry in rings:
        for ang in angles:
            pt = np.array([cx + rx * np.cos(ang), ry * np.sin(ang), z], dtype=np.float64)
            verts.append(pt)
            if z <= -4.0:
                body_samples.append(pt)

    for r_idx in range(len(rings) - 1):
        b0, b1 = r_idx * n_seg, (r_idx + 1) * n_seg
        for j in range(n_seg):
            jn = (j + 1) % n_seg
            faces.append([b0 + j, b1 + j, b1 + jn])
            faces.append([b0 + j, b1 + jn, b0 + jn])

    # Cap distal tip & proximal shoulder
    tip_idx = len(verts)
    verts.append(np.array([rings[0][0], 0.0, -stem_length_mm - 2.5]))
    for j in range(n_seg):
        faces.append([tip_idx, (j + 1) % n_seg, j])

    top_idx = len(verts)
    verts.append(np.array([rings[-1][0], 0.0, 7.0]))
    last_b = (len(rings) - 1) * n_seg
    for j in range(n_seg):
        faces.append([top_idx, last_b + j, last_b + (j + 1) % n_seg])

    stem_body = trimesh.Trimesh(vertices=np.array(verts), faces=np.array(faces), process=True)

    # Neck trunnion + modular femoral head
    alpha = np.radians(180.0 - neck_shaft_angle_deg)
    neck_dir = np.array([np.sin(alpha), 0.0, np.cos(alpha)], dtype=np.float64)
    neck_len = max(24.0, offset_mm / max(float(np.sin(alpha)), 0.35))
    neck_start = np.array([0.0, 0.0, 0.0], dtype=np.float64)
    local_head_center = neck_start + neck_len * neck_dir

    neck_cyl = trimesh.creation.cylinder(radius=max(5.5, canal_width_mm * 0.38), height=neck_len, sections=20)
    neck_rot = trimesh.geometry.align_vectors([0.0, 0.0, 1.0], neck_dir)
    neck_cyl.apply_transform(neck_rot)
    neck_cyl.apply_translation(neck_start + 0.5 * neck_len * neck_dir)

    # Use modular head diameter scaled cleanly (real THR heads are typically 28-36mm,
    # or bipolar/hemiarthroplasty heads match patient head diameter)
    head_sphere = trimesh.creation.icosphere(subdivisions=2, radius=head_diameter_mm / 2.0)
    head_sphere.apply_translation(local_head_center)

    parts = {
        "stem_body": stem_body,
        "neck_trunnion": neck_cyl,
        "femoral_head": head_sphere,
    }
    return parts, np.array(body_samples, dtype=np.float64), local_head_center


def simulate_implant_fit(
    mesh: trimesh.Trimesh,
    measurements: FemurMeasurements,
    catalog_row: dict[str, Any],
    params: SimulationParams,
) -> SimulationResult:
    """Place a 3D femoral stem inside the patient bone and evaluate cortical fit."""
    shaft_start = np.array(measurements.shaft_axis_start, dtype=np.float64)
    shaft_end = np.array(measurements.shaft_axis_end, dtype=np.float64)
    neck_junc = np.array(measurements.neck_junction, dtype=np.float64)
    patient_head = np.array(measurements.head_center, dtype=np.float64)

    z_axis = _normalize(shaft_end - shaft_start)
    neck_raw = patient_head - neck_junc
    x_proj = neck_raw - np.dot(neck_raw, z_axis) * z_axis
    x_axis = _normalize(x_proj)
    y_axis = _normalize(np.cross(z_axis, x_axis))

    stem_length = float(catalog_row.get("stem_length_mm", 125.0))
    # Keep distal stem seated cleanly within cropped proximal femur specimens
    avail_distal_mm = max(48.0, float(np.dot(neck_junc - shaft_start, z_axis)) - 3.0)
    render_stem_length = min(stem_length, avail_distal_mm)
    prox_width = float(catalog_row.get("proximal_width_mm", float(catalog_row["canal_width_mm"]) * 1.18))
    dist_width = float(catalog_row.get("distal_width_mm", float(catalog_row["canal_width_mm"]) * 0.68))
    base_offset = float(catalog_row.get("offset_mm", 40.0))
    if params.neck_offset_mode == "high":
        base_offset += 4.0

    local_parts, body_samples, local_head = _build_local_stem_mesh(
        head_diameter_mm=float(catalog_row["head_diameter_mm"]),
        neck_shaft_angle_deg=float(catalog_row["neck_shaft_angle_deg"]),
        canal_width_mm=float(catalog_row["canal_width_mm"]),
        stem_length_mm=render_stem_length,
        proximal_width_mm=prox_width,
        distal_width_mm=dist_width,
        offset_mm=base_offset,
    )

    # Local surgical adjustments: x_axis already encodes natural ~12 deg femoral anteversion
    ante_delta_deg = float(params.anteversion_deg) - 12.0
    rot_ante = trimesh.transformations.rotation_matrix(np.radians(ante_delta_deg), [0.0, 0.0, 1.0])
    rot_vv = trimesh.transformations.rotation_matrix(np.radians(params.varus_valgus_deg), [0.0, 1.0, 0.0])
    trans_seat = trimesh.transformations.translation_matrix([0.0, 0.0, params.seating_offset_mm])

    # Patient frame transform (local X,Y,Z -> patient x_axis, y_axis, z_axis at neck_junc)
    world_basis = np.eye(4, dtype=np.float64)
    world_basis[:3, 0] = x_axis
    world_basis[:3, 1] = y_axis
    world_basis[:3, 2] = z_axis
    world_basis[:3, 3] = neck_junc

    full_transform = world_basis @ trans_seat @ rot_vv @ rot_ante
    for part_mesh in local_parts.values():
        part_mesh.apply_transform(full_transform)
    local_stem = trimesh.util.concatenate(
        [local_parts["stem_body"], local_parts["neck_trunnion"], local_parts["femoral_head"]]
    )

    # Transform body sample points and head center into patient coordinates
    body_h = np.column_stack([body_samples, np.ones(len(body_samples))])
    world_body = (full_transform @ body_h.T).T[:, :3]
    sim_head = (full_transform @ np.append(local_head, 1.0))[:3]

    # Compute radial outer-wall depth relative to the diaphyseal shaft centerline
    # (invariant to inward/outward STL face winding).
    bone_verts = np.asarray(mesh.vertices, dtype=np.float64)
    bone_s = np.sum((bone_verts - shaft_start) * z_axis, axis=1)
    s_min_bone = float(bone_s.min()) + 4.0
    s_junc_bone = float(np.dot(neck_junc - shaft_start, z_axis)) - 6.0

    side_bone_mask = (bone_s >= s_min_bone) & (bone_s <= s_junc_bone)
    cortex_verts = bone_verts[side_bone_mask] if np.sum(side_bone_mask) >= 30 else bone_verts

    body_s = np.sum((world_body - shaft_start) * z_axis, axis=1)
    active_body_mask = (body_s >= s_min_bone) & (body_s <= s_junc_bone)
    eval_body = world_body[active_body_mask] if np.sum(active_body_mask) >= 12 else world_body

    tree = cKDTree(cortex_verts)
    _, nn_idx = tree.query(eval_body)
    nearest_pts = cortex_verts[nn_idx]

    # Outward radial direction from shaft axis at each nearest cortex point
    nearest_s = np.sum((nearest_pts - shaft_start) * z_axis, axis=1)
    axis_pts = shaft_start + np.outer(nearest_s, z_axis)
    radial_vecs = nearest_pts - axis_pts
    radial_norms = np.maximum(np.linalg.norm(radial_vecs, axis=1, keepdims=True), 1e-6)
    r_out = radial_vecs / radial_norms

    # Positive value = stem sample lies inside outer bone cortex by this many mm
    outer_wall_depths = np.sum((nearest_pts - eval_body) * r_out, axis=1)
    min_outer_wall_mm = float(np.percentile(outer_wall_depths, 2))
    nominal_cortex_thickness_mm = 3.0
    min_endosteal_clearance_mm = min_outer_wall_mm - nominal_cortex_thickness_mm

    effective_canal = max(1.0, measurements.canal_width_mm)
    canal_fill_pct = float(np.clip((float(catalog_row["canal_width_mm"]) / effective_canal) * 92.0, 35.0, 130.0))

    delta_vec = sim_head - patient_head
    leg_length_delta_mm = float(np.dot(delta_vec, z_axis))
    femoral_offset_delta_mm = float(np.dot(delta_vec, x_axis))

    warnings: list[str] = []
    if min_outer_wall_mm < 1.5 or min_endosteal_clearance_mm < -0.5:
        status = "CORTICAL_BREACH_RISK"
        warnings.append(
            f"Stem contacts/breaches estimated endosteal cortex (outer wall {min_outer_wall_mm:.1f} mm). "
            "Consider downsizing by 1 size or reducing varus/valgus tilt."
        )
    elif min_endosteal_clearance_mm < 0.8:
        status = "TIGHT_PRESS_FIT"
        warnings.append("Minimal endosteal margin (<0.8 mm); monitor hoop stress during broaching.")
    elif canal_fill_pct < 72.0:
        status = "UNDERSIZED_LOOSE"
        warnings.append(f"Low canal fill ({canal_fill_pct:.0f}%); risk of axial subsidence/micromotion.")
    else:
        status = "OPTIMAL_FIT"

    if abs(leg_length_delta_mm) > 5.0:
        warnings.append(f"Leg-length shift {leg_length_delta_mm:+.1f} mm exceeds ±5 mm target window.")
    if abs(femoral_offset_delta_mm) > 6.0:
        warnings.append(f"Femoral offset shift {femoral_offset_delta_mm:+.1f} mm may alter abductor tension.")

    # Osteotomy plane at neck base (angled ~45 deg across femoral neck)
    ost_origin = neck_junc + (6.0 + params.osteotomy_height_mm) * z_axis + 10.0 * x_axis
    ost_normal = _normalize(0.707 * z_axis + 0.707 * x_axis)

    serialized_parts = {
        name: {
            "vertices": np.round(part_mesh.vertices, 3).tolist(),
            "faces": part_mesh.faces.astype(int).tolist(),
        }
        for name, part_mesh in local_parts.items()
    }

    return SimulationResult(
        size_id=int(catalog_row["size_id"]),
        size_label=str(catalog_row["size_label"]),
        status=status,
        min_outer_wall_mm=round(min_outer_wall_mm, 2),
        min_endosteal_clearance_mm=round(min_endosteal_clearance_mm, 2),
        canal_fill_pct=round(canal_fill_pct, 1),
        leg_length_delta_mm=round(leg_length_delta_mm, 2),
        femoral_offset_delta_mm=round(femoral_offset_delta_mm, 2),
        simulated_head_center=tuple(round(float(v), 2) for v in sim_head),
        osteotomy_origin=tuple(round(float(v), 2) for v in ost_origin),
        osteotomy_normal=tuple(round(float(v), 4) for v in ost_normal),
        stem_vertices=np.round(local_stem.vertices, 3).tolist(),
        stem_faces=local_stem.faces.astype(int).tolist(),
        stem_parts=serialized_parts,
        clearance_warnings=tuple(warnings),
    )
