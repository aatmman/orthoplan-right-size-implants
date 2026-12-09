"""Trimesh-based anatomical bone measurement module (approximate, demo-grade).

Implements a clean anatomy strategy interface (`BaseAnatomyMeasurer`) with
`FemurHipMeasurer` for hip/femur replacement sizing, ready for extension to
knee and other joint systems.
"""

from __future__ import annotations

import hashlib
import io
from abc import ABC, abstractmethod
from dataclasses import dataclass
from pathlib import Path
from typing import BinaryIO, Union

import numpy as np
import trimesh

from core import DEMO_MEASUREMENT_LABEL

MeshSource = Union[str, Path, bytes, BinaryIO, trimesh.Trimesh]


@dataclass(frozen=True)
class MeshQualityReport:
    """Validation and preprocessing summary for an ingested 3D bone mesh."""

    vertex_count: int
    face_count: int
    components_found: int
    unit_scaled_from_meters: bool
    is_watertight: bool
    sha256: str


@dataclass(frozen=True)
class FemurMeasurements:
    """Approximate, demo-grade anatomical measurements for a femur/hip mesh."""

    head_diameter_mm: float
    neck_shaft_angle_deg: float
    canal_width_mm: float
    cortical_outer_diameter_mm: float
    sphere_fit_rmse_mm: float
    head_center: tuple[float, float, float]
    shaft_axis_start: tuple[float, float, float]
    shaft_axis_end: tuple[float, float, float]
    neck_junction: tuple[float, float, float]
    quality: MeshQualityReport
    label: str = DEMO_MEASUREMENT_LABEL


class BaseAnatomyMeasurer(ABC):
    """Strategy interface for anatomy-specific 3D bone measurements."""

    anatomy: str

    @abstractmethod
    def measure(self, mesh: trimesh.Trimesh, quality: MeshQualityReport) -> object:
        """Compute anatomical measurements from a cleaned 3D mesh."""


def _dot_rows(mat: np.ndarray, vec: np.ndarray) -> np.ndarray:
    """Compute row-wise dot product without triggering BLAS matmul warnings."""
    return np.sum(mat * vec, axis=1)


def _compute_mesh_sha256(mesh: trimesh.Trimesh) -> str:
    hasher = hashlib.sha256()
    hasher.update(np.ascontiguousarray(mesh.vertices, dtype=np.float64).tobytes())
    hasher.update(np.ascontiguousarray(mesh.faces, dtype=np.int64).tobytes())
    return hasher.hexdigest()


def _bounds_overlap(b1: np.ndarray, b2: np.ndarray, pad: float = 1.0) -> bool:
    return bool(np.all(b1[0] <= b2[1] + pad) and np.all(b2[0] <= b1[1] + pad))


def load_mesh(source: MeshSource, file_type: str = "stl") -> tuple[trimesh.Trimesh, MeshQualityReport]:
    """Load, validate, and clean a 3D bone mesh into millimeter space.

    Discards small isolated floating voxel islands while keeping the primary
    bone anatomy (and any overlapping anatomical shells) intact.
    """
    if isinstance(source, trimesh.Trimesh):
        loaded = source.copy()
    elif isinstance(source, (str, Path)):
        path = Path(source)
        if not path.exists():
            raise FileNotFoundError(f"Mesh file not found: {path}")
        loaded = trimesh.load(str(path), force="mesh")
    elif isinstance(source, (bytes, bytearray)):
        loaded = trimesh.load(io.BytesIO(bytes(source)), file_type=file_type, force="mesh")
    elif hasattr(source, "read"):
        raw = source.read()
        if hasattr(source, "seek"):
            source.seek(0)
        loaded = trimesh.load(io.BytesIO(raw), file_type=file_type, force="mesh")
    else:
        raise TypeError(f"Unsupported mesh source type: {type(source)!r}")

    if isinstance(loaded, trimesh.Scene):
        geometries = list(loaded.geometry.values())
        if not geometries:
            raise ValueError("Loaded 3D scene contains no geometry.")
        loaded = trimesh.util.concatenate(geometries)

    if not isinstance(loaded, trimesh.Trimesh) or len(loaded.vertices) == 0 or len(loaded.faces) == 0:
        raise ValueError("Loaded mesh is empty or invalid.")

    components = loaded.split(only_watertight=False)
    components_found = len(components) if components else 1
    if components and len(components) > 1:
        primary = max(components, key=lambda comp: len(comp.vertices))
        max_verts = len(primary.vertices)
        kept = [
            comp
            for comp in components
            if len(comp.vertices) >= max(20, int(0.15 * max_verts))
            or _bounds_overlap(comp.bounds, primary.bounds)
        ]
        mesh = trimesh.util.concatenate(kept) if len(kept) > 1 else primary.copy()
    else:
        mesh = loaded.copy()

    valid_faces = mesh.nondegenerate_faces()
    mesh.update_faces(valid_faces)
    mesh.remove_unreferenced_vertices()

    if len(mesh.vertices) < 20 or len(mesh.faces) < 20:
        raise ValueError("Mesh has too few valid vertices/faces for anatomical measurement.")

    extents = mesh.bounds[1] - mesh.bounds[0]
    unit_scaled_from_meters = False
    if float(np.max(extents)) < 5.0:
        mesh.apply_scale(1000.0)
        unit_scaled_from_meters = True

    quality = MeshQualityReport(
        vertex_count=int(len(mesh.vertices)),
        face_count=int(len(mesh.faces)),
        components_found=int(components_found),
        unit_scaled_from_meters=unit_scaled_from_meters,
        is_watertight=bool(mesh.is_watertight),
        sha256=_compute_mesh_sha256(mesh),
    )
    return mesh, quality


def _fit_sphere_least_squares(points: np.ndarray) -> tuple[np.ndarray, float]:
    """Algebraic least-squares 3D sphere fit returning (center, radius)."""
    if len(points) < 6:
        raise ValueError("At least 6 points are required for 3D sphere fitting.")
    design = np.column_stack([2.0 * points, np.ones(len(points), dtype=np.float64)])
    rhs = np.sum(points * points, axis=1)
    sol, _, _, _ = np.linalg.lstsq(design, rhs, rcond=None)
    center = sol[:3]
    radius_sq = float(sol[3] + np.dot(center, center))
    if radius_sq <= 0.0:
        raise ValueError("Degenerate sphere fit encountered (non-positive radius squared).")
    return center, float(np.sqrt(radius_sq))


def _fit_sphere_trimmed(points: np.ndarray) -> tuple[np.ndarray, float, float]:
    """2-pass MAD-trimmed least-squares sphere fit resistant to mesh outliers."""
    center, radius = _fit_sphere_least_squares(points)
    dists = np.linalg.norm(points - center, axis=1)
    residuals = np.abs(dists - radius)
    med = float(np.median(residuals))
    mad = float(np.median(np.abs(residuals - med)))
    threshold = max(1.2, med + 2.0 * 1.4826 * mad)
    inliers = points[residuals <= threshold]

    if len(inliers) >= max(12, int(0.4 * len(points))):
        center, radius = _fit_sphere_least_squares(inliers)
        inlier_res = np.abs(np.linalg.norm(inliers - center, axis=1) - radius)
    else:
        inlier_res = residuals

    rmse = float(np.sqrt(np.mean(inlier_res ** 2)))
    return center, radius, rmse


def _fit_line_pca(points: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Fit a 3D line (origin, unit_direction) using PCA."""
    origin = np.mean(points, axis=0)
    centered = np.ascontiguousarray(points - origin, dtype=np.float64)
    _, _, vt = np.linalg.svd(centered, full_matrices=False)
    direction = vt[0] / np.linalg.norm(vt[0])
    return origin, direction


def _closest_point_between_lines(
    p1: np.ndarray, d1: np.ndarray, p2: np.ndarray, d2: np.ndarray
) -> tuple[np.ndarray, np.ndarray]:
    """Compute closest points on two 3D lines (p1 + t1*d1, p2 + t2*d2)."""
    w0 = p1 - p2
    a = float(np.dot(d1, d1))
    b = float(np.dot(d1, d2))
    c = float(np.dot(d2, d2))
    d = float(np.dot(d1, w0))
    e = float(np.dot(d2, w0))
    denom = a * c - b * b
    if abs(denom) < 1e-8:
        return p1, p2
    t1 = (b * e - c * d) / denom
    t2 = (a * e - b * d) / denom
    return p1 + t1 * d1, p2 + t2 * d2


class FemurHipMeasurer(BaseAnatomyMeasurer):
    """Approximate, demo-grade geometric measurer for proximal/full femur meshes."""

    anatomy = "hip_femur"
    ENDOSTEAL_TO_CORTICAL_RATIO = 0.55

    def measure(self, mesh: trimesh.Trimesh, quality: MeshQualityReport) -> FemurMeasurements:
        vertices = np.ascontiguousarray(mesh.vertices, dtype=np.float64)
        _, pc1 = _fit_line_pca(vertices)

        proj = _dot_rows(vertices, pc1)
        span = float(proj.max() - proj.min())
        if span <= 1e-6:
            raise ValueError("Mesh has zero longitudinal extent.")

        # Determine which end of pc1 is proximal vs distal shaft.
        # The distal shaft end has a narrower cross-sectional spread perpendicular
        # to pc1 than the proximal head + trochanter flare.
        low_pts = vertices[proj <= proj.min() + 0.28 * span]
        high_pts = vertices[proj >= proj.max() - 0.28 * span]

        def _perp_spread(pts: np.ndarray) -> float:
            if len(pts) < 6:
                return 0.0
            rel = pts - np.mean(pts, axis=0)
            perp = rel - np.outer(_dot_rows(rel, pc1), pc1)
            return float(np.percentile(np.linalg.norm(perp, axis=1), 90))

        shaft_dir = pc1.copy()
        if _perp_spread(low_pts) > _perp_spread(high_pts):
            shaft_dir = -shaft_dir

        # Fit initial shaft line on the narrower 10%-42% distal shaft band
        d_proj = _dot_rows(vertices, shaft_dir)
        d_min, d_span = float(d_proj.min()), float(d_proj.max() - d_proj.min())
        shaft_band = (d_proj >= d_min + 0.08 * d_span) & (d_proj <= d_min + 0.42 * d_span)
        shaft_pts = vertices[shaft_band] if np.sum(shaft_band) >= 20 else low_pts
        shaft_origin, refined_dir = _fit_line_pca(shaft_pts)
        if np.dot(refined_dir, shaft_dir) < 0:
            refined_dir = -refined_dir
        shaft_dir = refined_dir

        # One refinement pass along the cleaner shaft_dir
        s_proj = _dot_rows(vertices - shaft_origin, shaft_dir)
        s_min, s_max = float(s_proj.min()), float(s_proj.max())
        s_span = s_max - s_min
        shaft_band = (s_proj >= s_min + 0.08 * s_span) & (s_proj <= s_min + 0.42 * s_span)
        if np.sum(shaft_band) >= 20:
            shaft_origin, refined_dir = _fit_line_pca(vertices[shaft_band])
            if np.dot(refined_dir, shaft_dir) < 0:
                refined_dir = -refined_dir
            shaft_dir = refined_dir

        s_proj = _dot_rows(vertices - shaft_origin, shaft_dir)
        s_min, s_max = float(s_proj.min()), float(s_proj.max())
        s_span = s_max - s_min

        # Proximal region (top 40% along shaft axis)
        prox_mask = s_proj >= s_min + 0.60 * s_span
        prox_pts = vertices[prox_mask]
        if len(prox_pts) < 30:
            raise ValueError("Insufficient proximal vertices to identify femoral head.")

        # Medial direction: vector from shaft axis to centroid of proximal asymmetry
        prox_rel = prox_pts - shaft_origin
        prox_perp = prox_rel - np.outer(_dot_rows(prox_rel, shaft_dir), shaft_dir)
        medial_raw = np.mean(prox_perp, axis=0)
        if np.linalg.norm(medial_raw) < 1e-6:
            _, medial_raw = _fit_line_pca(prox_perp)
        medial_dir = medial_raw / np.linalg.norm(medial_raw)

        # Isolate femoral head region: vertices far in +medial_dir within proximal region
        m_proj = _dot_rows(prox_perp, medial_dir)
        m_thresh = float(np.quantile(m_proj, 0.68))
        head_candidates = prox_pts[m_proj >= m_thresh]
        if len(head_candidates) < 20:
            head_candidates = prox_pts[m_proj >= float(np.median(m_proj))]

        head_center, head_radius, sphere_rmse = _fit_sphere_trimmed(head_candidates)
        head_diameter_mm = float(2.0 * head_radius)

        # Neck-shaft angle: locate the symmetric neck saddle cross-section
        # perpendicular to the coarse head-to-shaft vector.
        s_head = float(np.dot(head_center - shaft_origin, shaft_dir))
        coarse_junc = shaft_origin + (s_head - 0.90 * head_radius) * shaft_dir
        u_coarse = head_center - coarse_junc
        u_coarse = u_coarse / max(float(np.linalg.norm(u_coarse)), 1e-6)

        back_along = _dot_rows(head_center - prox_pts, u_coarse)
        perp_to_neck = np.linalg.norm(
            (head_center - prox_pts) - np.outer(back_along, u_coarse),
            axis=1,
        )
        neck_mask = (
            (back_along >= 0.90 * head_radius)
            & (back_along <= 1.45 * head_radius)
            & (perp_to_neck <= 0.95 * head_radius)
        )
        neck_pts = prox_pts[neck_mask]

        if len(neck_pts) >= 10:
            neck_centroid = np.mean(neck_pts, axis=0)
            neck_vec_raw = head_center - neck_centroid
            neck_norm = float(np.linalg.norm(neck_vec_raw))
            if neck_norm > 1e-6:
                neck_dir = neck_vec_raw / neck_norm
                shaft_pt, _ = _closest_point_between_lines(shaft_origin, shaft_dir, head_center, neck_dir)
                s_junc = float(np.dot(shaft_pt - shaft_origin, shaft_dir))
                if not (s_min + 0.45 * s_span <= s_junc <= s_min + 0.92 * s_span):
                    s_junc = float(np.dot(neck_centroid - shaft_origin, shaft_dir)) - 0.35 * head_radius
                    shaft_pt = shaft_origin + s_junc * shaft_dir
                neck_vec = head_center - shaft_pt
            else:
                shaft_pt = coarse_junc
                neck_vec = head_center - shaft_pt
        else:
            shaft_pt = coarse_junc
            neck_vec = head_center - shaft_pt

        neck_unit = neck_vec / np.linalg.norm(neck_vec)
        distal_shaft_unit = -shaft_dir
        cos_angle = float(np.clip(np.dot(distal_shaft_unit, neck_unit), -1.0, 1.0))
        neck_shaft_angle_deg = float(np.degrees(np.arccos(cos_angle)))

        # Canal width: multi-slice cortical span across 15% - 45% shaft region
        slice_fracs = np.linspace(0.15, 0.45, 5)
        cortical_diams: list[float] = []
        slab_half = max(2.0, 0.025 * s_span)

        for frac in slice_fracs:
            s_val = s_min + float(frac) * s_span
            plane_origin = shaft_origin + s_val * shaft_dir
            slice_pts: np.ndarray | None = None

            section = mesh.section(plane_origin=plane_origin, plane_normal=shaft_dir)
            if section is not None and len(section.vertices) >= 8:
                slice_pts = np.asarray(section.vertices, dtype=np.float64)
            else:
                slab_mask = np.abs(s_proj - s_val) <= slab_half
                if np.sum(slab_mask) >= 8:
                    slice_pts = vertices[slab_mask]

            if slice_pts is not None:
                rel = slice_pts - np.mean(slice_pts, axis=0)
                perp = rel - np.outer(_dot_rows(rel, shaft_dir), shaft_dir)
                radii = np.linalg.norm(perp, axis=1)
                cortical_diams.append(float(2.0 * np.median(radii)))

        if not cortical_diams:
            raise ValueError("Failed to sample diaphyseal cross-sections for canal width.")

        cortical_outer_mm = float(np.median(cortical_diams))
        canal_width_mm = float(cortical_outer_mm * self.ENDOSTEAL_TO_CORTICAL_RATIO)

        axis_start = shaft_origin + s_min * shaft_dir
        axis_end = shaft_origin + (s_min + 0.72 * s_span) * shaft_dir

        return FemurMeasurements(
            head_diameter_mm=round(head_diameter_mm, 2),
            neck_shaft_angle_deg=round(neck_shaft_angle_deg, 2),
            canal_width_mm=round(canal_width_mm, 2),
            cortical_outer_diameter_mm=round(cortical_outer_mm, 2),
            sphere_fit_rmse_mm=round(sphere_rmse, 3),
            head_center=tuple(round(float(v), 3) for v in head_center),
            shaft_axis_start=tuple(round(float(v), 3) for v in axis_start),
            shaft_axis_end=tuple(round(float(v), 3) for v in axis_end),
            neck_junction=tuple(round(float(v), 3) for v in shaft_pt),
            quality=quality,
            label=DEMO_MEASUREMENT_LABEL,
        )


def measure_femur(source: MeshSource, file_type: str = "stl") -> FemurMeasurements:
    """Convenience entry point: load/clean a mesh and compute femur measurements."""
    mesh, quality = load_mesh(source, file_type=file_type)
    return FemurHipMeasurer().measure(mesh, quality)
