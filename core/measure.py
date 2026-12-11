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
    #: True when the medullary canal was measured directly from the endosteal
    #: wall; False when it was inferred from outer cortical diameter.
    canal_measured_directly: bool = False
    #: "measured": section method with >= NSA_MIN_SHAFT_MM of straight shaft in view;
    #: "low_short_shaft": section method on a shorter shaft; "unavailable": not measurable
    #: (value is the old contact-loop estimate and must not be used).
    neck_shaft_angle_confidence: str = "measured"
    #: Length of straight shaft (mm) the NSA shaft axis was fitted on.
    nsa_shaft_length_mm: float = 0.0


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


def _refine_sphere_trimmed(
    points: np.ndarray,
    center: np.ndarray,
    radius: float,
    keep_fraction: float = 0.70,
    iterations: int = 12,
) -> tuple[np.ndarray, float, float]:
    """
    Refine a sphere estimate with a trimmed (robust) least-squares fit.

    A rough head estimate is close enough that the femoral head's surface
    vertices form a clearly separated cluster in residual space. We repeatedly
    keep the best-fitting `keep_fraction` of the points and re-fit an
    algebraic sphere to them. This converges onto the head even though the
    neck and trochanters are in the same point cloud.

    Returns (center, radius, rmse over the retained inliers).
    """
    n = len(points)
    if n < 12:
        return center, radius, float("inf")

    center = np.asarray(center, dtype=np.float64).copy()
    radius = float(radius)
    n_keep = max(8, int(keep_fraction * n))

    for _ in range(iterations):
        dists = np.linalg.norm(points - center, axis=1)
        residuals = np.abs(dists - radius)
        keep = np.argsort(residuals)[:n_keep]
        try:
            new_center, new_radius = _fit_sphere_least_squares(points[keep])
        except (ValueError, np.linalg.LinAlgError):
            break
        if not np.all(np.isfinite(new_center)) or new_radius <= 0:
            break
        converged = (
            float(np.linalg.norm(new_center - center)) < 1e-4
            and abs(new_radius - radius) < 1e-4
        )
        center, radius = new_center, new_radius
        if converged:
            break

    dists = np.linalg.norm(points - center, axis=1)
    residuals = np.abs(dists - radius)
    keep = np.argsort(residuals)[:n_keep]
    rmse = float(np.sqrt(np.mean((dists[keep] - radius) ** 2)))
    return center, radius, rmse


def _fit_sphere_dominant(
    points: np.ndarray, iterations: int = 5, keep_fraction: float = 0.55
) -> tuple[np.ndarray, float, float]:
    """
    Robustly fit the *dominant* sphere in a point cloud.

    The proximal femur contains one dominant sphere (the femoral head) plus
    concave surfaces (neck, trochanters) that bias a plain least-squares fit.
    We fit, discard the worst-fitting fraction of points, and refit - converging
    onto the spherical head.
    """
    if len(points) < 12:
        return _fit_sphere_trimmed(points)

    working = points
    center = np.zeros(3)
    radius = 0.0
    for _ in range(iterations):
        center, radius = _fit_sphere_least_squares(working)
        dists = np.linalg.norm(working - center, axis=1)
        residuals = np.abs(dists - radius)
        n_keep = max(12, int(keep_fraction * len(working)))
        # Keep the best-fitting points (smallest radial residual).
        order = np.argsort(residuals)
        working = working[order[:n_keep]]
        if len(working) <= 12:
            break

    center, radius = _fit_sphere_least_squares(working)
    dists = np.linalg.norm(working - center, axis=1)
    rmse = float(np.sqrt(np.mean((dists - radius) ** 2)))
    return center, radius, rmse


def head_radius_scale(prox_pts: np.ndarray, anchor: np.ndarray) -> float:
    """Rough characteristic radius of the proximal region, used to set search windows."""
    if len(prox_pts) < 2:
        return 20.0
    spread = float(np.percentile(np.linalg.norm(prox_pts - anchor, axis=1), 90))
    return max(8.0, spread)


def _fit_sphere_along_axis(
    anchor: np.ndarray,
    axis: np.ndarray,
    points: np.ndarray,
    r_min: float = 4.0,
    r_max: float = 40.0,
    samples: int = 260,
    tol: float = 1.1,
) -> tuple[np.ndarray, float, float]:
    """
    Find the sphere that touches `anchor` and is centred along `axis`.

    The femoral head is the most medial surface of the proximal femur, so its
    sphere centre lies exactly `R` millimetres back along the medial axis from
    that extreme point. We therefore do a 1-D search over the radius and score
    each hypothesis by how many mesh vertices land on it. This is far more
    stable than a generic sphere fit, which happily locks onto the locally
    spherical trochanteric bumps instead.
    """
    axis = axis / max(1e-9, float(np.linalg.norm(axis)))
    best = (-1.0, np.zeros(3), 0.0)

    for r in np.linspace(r_min, r_max, samples):
        center = anchor - axis * r
        dists = np.linalg.norm(points - center, axis=1)
        count = int(np.sum(np.abs(dists - r) <= tol))
        # Prefer more support, then a larger (more anatomical) head.
        score = count + 0.35 * r
        if score > best[0]:
            best = (score, center, float(r))

    _, center, radius = best
    dists = np.linalg.norm(points - center, axis=1)
    inliers = points[np.abs(dists - radius) <= tol * 2.0]
    if len(inliers) >= 12:
        center, radius, rmse = _fit_sphere_trimmed(inliers)
    else:
        rmse = float(
            np.sqrt(np.mean((np.abs(dists - radius) <= tol) ** 2))
        ) if len(dists) else 0.0
    return center, radius, rmse


def _fit_sphere_ransac(
    points: np.ndarray,
    tol: float = 1.0,
    r_min: float | None = None,
    r_max: float | None = None,
    iterations: int = 600,
    seed: int = 12345,
) -> tuple[np.ndarray, float, float]:
    """
    RANSAC sphere fit that isolates the dominant spherical landmark.

    A plain least-squares fit on the proximal femur is dragged off-centre by
    the concave neck and trochanter surfaces. RANSAC instead hypothesises
    spheres from minimal 4-point sets and keeps the hypothesis with the most
    inliers, which reliably locks onto the femoral head. `r_min`/`r_max` bound
    the plausible anatomical radius.
    """
    n = len(points)
    if n < 12:
        return _fit_sphere_trimmed(points)

    rng = np.random.default_rng(seed)
    best_center = np.zeros(3)
    best_radius = 0.0
    best_inliers = np.zeros(n, dtype=bool)
    best_score = -1.0

    for _ in range(iterations):
        idx = rng.choice(n, size=4, replace=False)
        try:
            center, radius = _fit_sphere_least_squares(points[idx])
        except (ValueError, np.linalg.LinAlgError):
            continue
        if not np.isfinite(radius) or radius <= 0:
            continue
        if r_min is not None and radius < r_min:
            continue
        if r_max is not None and radius > r_max:
            continue

        dists = np.linalg.norm(points - center, axis=1)
        inliers = np.abs(dists - radius) <= tol
        count = int(np.sum(inliers))
        if count < 12:
            continue

        # Prefer hypotheses with more support; break ties toward a larger
        # (more anatomical) head.
        score = count + 0.6 * radius

        if score > best_score:
            best_score = score
            best_center = center
            best_radius = radius
            best_inliers = inliers

    if best_score < 0:
        return _fit_sphere_dominant(points)

    # Refine the centre only, holding the radius fixed.
    #
    # Re-solving for centre *and* radius on a partial spherical cap is badly
    # conditioned and can diverge to a huge sphere, so we instead move the
    # centre to the mean of the implied surface directions. This is stable.
    inlier_pts = points[best_inliers]
    if len(inlier_pts) >= 6:
        vecs = inlier_pts - best_center
        norms = np.linalg.norm(vecs, axis=1)
        good = norms > 1e-6
        if np.any(good):
            unit = vecs[good] / norms[good][:, None]
            refined = best_center + best_radius * np.mean(unit, axis=0)
            if np.all(np.isfinite(refined)):
                best_center = refined

    dists = np.linalg.norm(points - best_center, axis=1)
    residuals = np.abs(dists - best_radius)
    rmse = float(np.sqrt(np.mean(residuals[best_inliers] ** 2))) if np.any(best_inliers) else 0.0

    return best_center, best_radius, rmse


def _section_wall_radii(
    section_polygons: list, tol: float = 1.5
) -> tuple[float, float] | None:
    """
    Extract (inner_radius, outer_radius) from cross-section polygons.

    A plane cut through a cortical shell produces an annular region: the
    exterior ring is the periosteal (outer) surface and the interior ring is
    the endosteal (canal) surface. Working from the polygon topology is far
    more reliable than histogram-ing the raw section vertices, which mixes
    the two walls together.

    Returns (inner_radius, outer_radius) or None for a solid cross-section.
    """
    best: tuple[float, float] | None = None

    for poly in section_polygons:
        try:
            exterior = poly.exterior
            if exterior is None:
                continue
            outer_area = float(exterior.area)
            if outer_area <= 0:
                continue
            outer_r = float(np.sqrt(outer_area / np.pi))

            interiors = list(poly.interiors)
            if not interiors:
                continue
            # The canal is the largest interior ring.
            hole = max(interiors, key=lambda ring: float(ring.area))
            hole_area = float(hole.area)
            if hole_area <= 0:
                continue
            inner_r = float(np.sqrt(hole_area / np.pi))
            if outer_r <= inner_r * 1.15:
                continue
            candidate = (inner_r, outer_r)
            if best is None or (candidate[1] - candidate[0]) > (best[1] - best[0]):
                best = candidate
        except Exception:
            continue

    return best


def _split_wall_radii(radii: np.ndarray) -> tuple[float, float] | None:
    """
    Split cross-section radii into (inner, outer) wall radii for a hollow bone.

    A plane cut through a cortical shell produces two concentric rings: the
    endosteal (canal) wall at small radius and the periosteal (outer) wall at
    large radius. Returns None when the section looks solid (single ring).
    """
    if len(radii) < 12:
        return None

    srt = np.sort(radii)
    # Look for a sustained gap in the sorted radii that separates two rings.
    diffs = np.diff(srt)
    n = len(diffs)
    # Ignore the outermost 10% (the flat cut faces) and innermost 5%.
    lo_i, hi_i = int(n * 0.05), int(n * 0.90)
    window = diffs[lo_i:hi_i]
    if len(window) == 0:
        return None

    gap_idx = int(np.argmax(window))
    gap = float(window[gap_idx])
    gap_pos = lo_i + gap_idx

    span = float(srt[-1] - srt[0])
    if span <= 1e-6:
        return None
    # Require the gap to be a meaningful fraction of the radial span.
    if gap < 0.16 * span:
        return None

    inner = srt[: gap_pos + 1]
    outer = srt[gap_pos + 1 :]
    if len(inner) < 4 or len(outer) < 4:
        return None

    inner_r = float(np.median(inner))
    # The outer wall is often only partially captured by the section (boolean
    # meshes split the cut into several rings), so a median would understate
    # it. Use a high percentile of the whole section instead.
    outer_r = float(np.percentile(radii, 95))
    if outer_r <= inner_r * 1.15:
        return None
    return inner_r, outer_r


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


def _radius_profile(vertices: np.ndarray, origin: np.ndarray, axis: np.ndarray, n_bins: int = 48):
    """Cross-sectional radius profile along the long axis."""
    proj = _dot_rows(vertices - origin, axis)
    lo, hi = float(proj.min()), float(proj.max())
    edges = np.linspace(lo, hi, n_bins + 1)
    radii = np.full(n_bins, np.nan)
    for i in range(n_bins):
        upper = proj <= edges[i + 1] if i == n_bins - 1 else proj < edges[i + 1]
        sel = vertices[(proj >= edges[i]) & upper]
        if len(sel) < 8:
            continue
        c = np.mean(sel, axis=0)
        rel = sel - c
        perp = rel - np.outer(_dot_rows(rel, axis), axis)
        radii[i] = float(np.median(np.linalg.norm(perp, axis=1)))
    return proj, edges, radii


def _longest_slim_run(radii: np.ndarray, factor: float = 1.55, pad: float = 1.0) -> np.ndarray:
    """Indices of the longest contiguous run of bins with radius <= threshold."""
    finite = radii[np.isfinite(radii)]
    if len(finite) < 6:
        return np.array([], dtype=int)
    base = float(np.nanpercentile(radii, 30))
    thr = base * factor + pad
    runs, cur = [], []
    for i, r in enumerate(radii):
        if not np.isfinite(r):
            cur.append(i)
            continue
        if r <= thr:
            cur.append(i)
        else:
            if cur:
                runs.append(cur)
            cur = []
    if cur:
        runs.append(cur)
    if not runs:
        return np.array([], dtype=int)
    return np.array(max(runs, key=len), dtype=int)


def _bulky_runs(radii: np.ndarray, thr: float) -> list[list[int]]:
    """Contiguous runs of bins with radius > threshold (flare regions)."""
    runs, cur = [], []
    for i, r in enumerate(radii):
        if np.isfinite(r) and r > thr:
            cur.append(i)
        else:
            if cur:
                runs.append(cur)
            cur = []
    if cur:
        runs.append(cur)
    return runs


def _estimate_shaft_axis(
    vertices: np.ndarray, n_bins: int = 48, iterations: int = 6
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    Robustly estimate the femoral shaft axis and the proximal region mask.

    Finding the shaft is harder than it looks. The proximal femur contains the
    femoral head - a large sphere offset medially by roughly half the neck
    shaft angle - which skews a naive principal-axis fit badly. Nor is
    "narrowest end" a safe cue: the very top of the femoral head is itself a
    narrow cap.

    Strategy:
    1. Iterative refinement: profile cross-sectional radius along the long axis;
       the diaphysis is a long, near-constant-radius tube, so the shaft is the
       contiguous run of slim bins starting at the distal end. Refit the axis by
       PCA on the shaft band, repeat.
    2. Proximal region = everything beyond the bulky flare at the metaphyseal
       end of the shaft band (not a fixed percentile). This cleanly includes the
       neck and head while excluding the diaphysis.
    """
    _, axis = _fit_line_pca(vertices)
    origin = np.mean(vertices, axis=0)

    for _ in range(iterations):
        proj, edges, radii = _radius_profile(vertices, origin, axis, n_bins)
        sb = _longest_slim_run(radii)
        if len(sb) == 0:
            break
        lo_b, hi_b = edges[sb.min()], edges[sb.max() + 1]
        band = vertices[(proj >= lo_b) & (proj <= hi_b)]
        if len(band) < 40:
            break
        new_origin, new_axis = _fit_line_pca(band)
        new_axis = new_axis / np.linalg.norm(new_axis)
        if float(np.dot(new_axis, axis)) < 0:
            new_axis = -new_axis
        shift = float(np.linalg.norm(new_axis - axis))
        origin, axis = new_origin, new_axis
        if shift < 1e-4:
            break

    # Orient axis from distal to proximal (high projection = proximal).
    proj = _dot_rows(vertices - origin, axis)
    s_min, s_max = float(proj.min()), float(proj.max())

    # Proximal mask: flare-based (bulky bins adjacent to the shaft band).
    proj2, edges2, radii2 = _radius_profile(vertices, origin, axis, n_bins)
    shaft_r = float(np.nanpercentile(radii2, 30))
    thr = shaft_r * 1.45

    # Decide which end is proximal by comparing bulk.
    quarter = max(1, len(vertices) // 4)
    order = np.argsort(proj2)
    low, high = order[:quarter], order[-quarter:]

    def _spread(idx):
        sel = vertices[idx]
        rel = sel - np.mean(sel, axis=0)
        perp = rel - np.outer(_dot_rows(rel, axis), axis)
        return float(np.percentile(np.linalg.norm(perp, axis=1), 90))

    proximal_is_high = _spread(high) > _spread(low)
    if not proximal_is_high:
        axis = -axis
        proj = -proj
        proj2, edges2, radii2 = _radius_profile(vertices, origin, axis, n_bins)
        s_min, s_max = float(proj.min()), float(proj.max())

    runs = _bulky_runs(radii2, thr)
    if not runs:
        prox_mask = proj2 >= s_min + 0.65 * (s_max - s_min)
        return origin, axis, prox_mask

    run = max(runs, key=lambda rr: rr[-1])
    s_cut = edges2[run[0]]
    prox_mask = proj2 >= s_cut

    # Fallback if the mask is tiny.
    if int(np.sum(prox_mask)) < 60:
        prox_mask = proj2 >= s_min + 0.65 * (s_max - s_min)

    return origin, axis, prox_mask


def _fit_sphere_along_axis(
    anchor: np.ndarray,
    axis: np.ndarray,
    points: np.ndarray,
    r_min: float = 4.0,
    r_max: float = 40.0,
    samples: int = 300,
    tol: float = 1.0,
) -> tuple[np.ndarray, float, float, int]:
    """
    Find the sphere that touches `anchor` and is centred along `axis`.

    Returns (center, radius, rmse, support).
    """
    axis = axis / max(1e-9, float(np.linalg.norm(axis)))
    best = (-1.0, np.zeros(3), 0.0, 0)

    for r in np.linspace(r_min, r_max, samples):
        center = anchor - axis * r
        dists = np.linalg.norm(points - center, axis=1)
        count = int(np.sum(np.abs(dists - r) <= tol))
        # Prefer more support; break ties toward a larger (more anatomical) head.
        score = count + 0.25 * r
        if score > best[0]:
            best = (score, center, float(r), count)

    _, center, radius, support = best
    dists = np.linalg.norm(points - center, axis=1)
    inliers = np.abs(dists - radius) <= tol * 2.0
    if np.any(inliers):
        # Stable refinement: move the centre to the mean implied surface point,
        # holding the radius fixed (re-solving both is ill-conditioned).
        vecs = points[inliers] - center
        norms = np.linalg.norm(vecs, axis=1)
        good = norms > 1e-6
        if np.any(good):
            unit = vecs[good] / norms[good][:, None]
            refined = center + radius * np.mean(unit, axis=0)
            if np.all(np.isfinite(refined)):
                center = refined
        dists = np.linalg.norm(points - center, axis=1)
        rmse = float(np.sqrt(np.mean((dists[inliers] - radius) ** 2)))
    else:
        rmse = float("inf")

    return center, radius, rmse, support


def _detect_femoral_head(
    prox_pts: np.ndarray,
    shaft_dir: np.ndarray,
    mesh_longest: float,
) -> tuple[np.ndarray, float, float]:
    """
    Locate the femoral head sphere in the proximal region.

    Strategy:
      1. Decompose the proximal region into the two axes perpendicular to the
         shaft. The medial-lateral axis is the one with the larger spread
         (the head and the greater trochanter sit on opposite sides of it);
         the anterior-posterior axis is the tighter one.
      2. For each of the four candidate medial directions, take the extreme
         point along it and run a 1-D radius search for the sphere centred
         back along that direction.
      3. Keep the hypothesis with the most support.
      4. Polish the winning hypothesis with a trimmed (robust) least-squares
         refit. The coarse search is accurate to a couple of millimetres; the
         trimmed refit snaps onto the head's true sphere.

    Returns (center, radius, rmse).
    """
    if len(prox_pts) < 12:
        raise ValueError("Insufficient proximal vertices to identify femoral head.")

    # Perpendicular PCA decomposition of the proximal region.
    rel = prox_pts - np.mean(prox_pts, axis=0)
    perp = rel - np.outer(_dot_rows(rel, shaft_dir), shaft_dir)
    _, _, vt = np.linalg.svd(np.ascontiguousarray(perp), full_matrices=False)
    e1 = vt[0]
    e2 = vt[1]

    spread1 = float(np.percentile(np.abs(_dot_rows(perp, e1)), 95))
    spread2 = float(np.percentile(np.abs(_dot_rows(perp, e2)), 95))
    # The medial-lateral axis is the wider one.
    ml_axis = e1 if spread1 >= spread2 else e2

    r_lo = max(6.0, 0.09 * mesh_longest)
    r_hi = max(r_lo + 2.0, 0.28 * mesh_longest)

    best = None
    for axis in (ml_axis, -ml_axis, e2, -e2):
        proj = _dot_rows(perp, axis)
        anchor = prox_pts[int(np.argmax(proj))]
        center, radius, rmse, support = _fit_sphere_along_axis(
            anchor, axis, prox_pts, r_min=r_lo, r_max=r_hi, tol=0.9
        )
        if support < 40:
            continue
        # Prefer support, then a tighter fit.
        score = support - 40.0 * rmse
        if best is None or score > best[0]:
            best = (score, center, radius, rmse)

    if best is None:
        center, radius, rmse = _fit_sphere_ransac(
            prox_pts, tol=max(0.6, 0.005 * mesh_longest)
        )
    else:
        _, center, radius, rmse = best

    # Polish with a trimmed least-squares refit. Restrict it to a shell around the coarse
    # sphere first: on real (non-synthetic) proximal femurs the head is often < 30% of the
    # proximal points, and trimming the whole region drifts onto neck + trochanter.
    shell = prox_pts[np.abs(np.linalg.norm(prox_pts - center, axis=1) - radius) <= max(2.0, 0.25 * radius)]
    pts = shell if len(shell) >= 30 else prox_pts
    return _refine_sphere_trimmed(pts, center, radius, keep_fraction=0.70)


def _detect_head_by_normals(
    mesh: trimesh.Trimesh,
    region: np.ndarray,
    r_min: float = 12.0,
    r_max: float = 36.0,
    r_step: float = 0.5,
    bin_mm: float = 2.0,
):
    """
    Femoral head by normal voting (a Hough transform for spheres).

    Every surface patch of a sphere of radius r has its centre at p - r*n (n = outward
    normal). For each trial radius, all proximal patches vote for that point; only the
    femoral head is a true sphere, so its votes pile into one tight peak, whereas the
    neck (saddle), trochanters and shaft (cylinder) smear theirs over lines and planes.
    The peak is then refined by least squares on patches that both lie on the sphere
    and face away from its centre, which keeps trochanter / neck points out of the fit.

    `region`: boolean mask over faces to search (proximal part of the bone).
    Returns (center, radius, rmse, support_area_fraction) or None if no clear head.
    """
    from scipy import ndimage as ndi

    V = np.asarray(mesh.vertices, dtype=np.float64)
    F = np.asarray(mesh.faces)
    cent = V[F].mean(axis=1)
    nrm = np.asarray(mesh.face_normals, dtype=np.float64)
    area = np.asarray(mesh.area_faces, dtype=np.float64)
    # Outward normals: decide orientation from the mesh itself (works for meshes that are not
    # exactly watertight, where trimesh's signed volume is unreliable).
    if float(np.sum(np.einsum("ij,ij->i", cent - np.average(cent, axis=0, weights=area), nrm) * area)) < 0:
        nrm = -nrm
    # Voting uses area-weighted vertex normals: smoother than face normals on voxel-derived
    # (marching-cubes) meshes, whose staircase noise would scatter the votes.
    vn = np.zeros_like(V)
    np.add.at(vn, F.ravel(), np.repeat(nrm * area[:, None], 3, axis=0))
    vn /= np.maximum(np.linalg.norm(vn, axis=1, keepdims=True), 1e-12)
    va = np.zeros(len(V)); np.add.at(va, F.ravel(), np.repeat(area / 3.0, 3))
    vsel = np.zeros(len(V), dtype=bool); vsel[F[region].ravel()] = True
    p, n, w = V[vsel], vn[vsel], va[vsel]
    if len(p) < 50:
        return None

    lo = p.min(axis=0) - r_max - 2 * bin_mm
    shape = np.ceil((p.max(axis=0) + r_max + 2 * bin_mm - lo) / bin_mm).astype(int)
    k = 5                                                # neighbourhood = 5 bins (10 mm) for normal noise
    cands = []    # (voted area, centre, radius): the strongest peak per trial radius
    for r in np.arange(r_min, r_max + 1e-9, r_step):
        idx = np.floor((p - r * n - lo) / bin_mm).astype(int)
        ok = np.all((idx >= 0) & (idx < shape), axis=1)
        H = np.zeros(shape)
        np.add.at(H, tuple(idx[ok].T), w[ok])
        S = ndi.uniform_filter(H, size=k, mode="constant") * k ** 3
        j = np.unravel_index(int(np.argmax(S)), S.shape)
        cands.append((float(S[j]), lo + (np.array(j) + 0.5) * bin_mm, float(r)))
    cands.sort(key=lambda c: -c[0])

    def gate(C, R):
        d_vec = cent - C
        d = np.linalg.norm(d_vec, axis=1)
        facing = np.einsum("ij,ij->i", d_vec, nrm) / np.maximum(d, 1e-9)
        return d, (np.abs(d - R) <= max(1.0, 0.08 * R)) & (facing >= 0.9)

    def refine(C, R):
        # Least squares on faces that lie on the sphere AND face away from its centre: keeps
        # neck / trochanter surfaces and sharp-edge normal artefacts out of the fit.
        for _ in range(8):
            _, inl = gate(C, R)
            if inl.sum() < 12:
                break
            try:
                C2, R2 = _fit_sphere_least_squares(cent[inl])
            except (ValueError, np.linalg.LinAlgError):
                break
            if not np.all(np.isfinite(C2)) or not (0.7 * R <= R2 <= 1.3 * R) or not (r_min <= R2 <= r_max):
                break
            moved = float(np.linalg.norm(C2 - C)) + abs(R2 - R)
            C, R = C2, R2
            if moved < 1e-3:
                break
        d, inl = gate(C, R)
        return C, float(R), d, inl

    best = None
    seen: list[tuple[np.ndarray, float]] = []
    for tot, C0, R0 in cands:
        if len(seen) >= 16:                              # shaft/neck line peaks can crowd out the head
            break
        if any(np.linalg.norm(C0 - c) < 4.0 and abs(R0 - r) < 3.0 for c, r in seen):
            continue                                     # same peak at a neighbouring radius
        seen.append((C0, R0))
        C, R, d, inl = refine(C0, R0)
        supp = float(area[inl].sum())                    # surface area that truly lies on this sphere
        if supp / (4.0 * np.pi * R * R) < 0.15:          # less than 15% of a sphere: not a head
            continue
        if best is None or supp > best[0]:
            rmse = float(np.sqrt(np.average((d[inl] - R) ** 2, weights=area[inl])))
            best = (supp, C, R, rmse, supp / (4.0 * np.pi * R * R))
    if best is None:
        return None
    return best[1], best[2], best[3], best[4]


def _refine_head_inliers(vertices: np.ndarray, c: np.ndarray, r: float, iters: int = 3):
    """Refine head sphere on inliers from the full mesh."""
    for _ in range(iters):
        d = np.linalg.norm(vertices - c, axis=1)
        inl = np.abs(d - r) <= max(0.8, 0.05 * r)
        if np.sum(inl) < 40:
            break
        c2, r2 = _fit_sphere_least_squares(vertices[inl])
        if not np.all(np.isfinite(c2)) or r2 <= 0:
            break
        if np.linalg.norm(c2 - c) < 1e-4 and abs(r2 - r) < 1e-4:
            c, r = c2, r2
            break
        c, r = c2, r2
    d = np.linalg.norm(vertices - c, axis=1)
    inl = np.abs(d - r) <= max(0.8, 0.05 * r)
    rmse = float(np.sqrt(np.mean((d[inl] - r) ** 2))) if np.any(inl) else float("nan")
    return c, r, rmse, int(inl.sum())


def _head_neck_contact_loop(mesh: trimesh.Trimesh, C: np.ndarray, R: float, margin: float = 0.35):
    """Vertices of the loop where the head patch meets the rest of the bone."""
    V = np.asarray(mesh.vertices)
    F = np.asarray(mesh.faces)
    d = np.linalg.norm(V - C, axis=1)
    head_v = d <= R + margin
    head_f = head_v[F].all(axis=1)

    adj = np.asarray(mesh.face_adjacency)
    diff = head_f[adj[:, 0]] != head_f[adj[:, 1]]
    edges = adj[diff]

    pts = []
    for a, b in edges:
        shared = np.intersect1d(F[a], F[b])
        pts.extend(V[shared])
    return np.unique(np.asarray(pts, dtype=np.float64), axis=0)


def _ransac_plane(points: np.ndarray, iterations: int = 800, tol: float = 0.6, seed: int = 7):
    """RANSAC plane fit returning (centre, normal, inlier_mask)."""
    rng = np.random.default_rng(seed)
    n = len(points)
    best = None
    for _ in range(iterations):
        idx = rng.choice(n, size=3, replace=False)
        p0, p1, p2 = points[idx]
        nvec = np.cross(p1 - p0, p2 - p0)
        norm = np.linalg.norm(nvec)
        if norm < 1e-9:
            continue
        nvec = nvec / norm
        dist = np.abs(_dot_rows(points - p0, nvec))
        inl = dist <= tol
        count = int(inl.sum())
        if best is None or count > best[0]:
            best = (count, nvec, inl)
    if best is None:
        return None, None, None
    _, nvec, inl = best
    # Refine with SVD on the inliers.
    P = points[inl]
    centre = P.mean(axis=0)
    _, _, vt = np.linalg.svd(P - centre, full_matrices=False)
    nvec = vt[2] / np.linalg.norm(vt[2])
    dist = np.abs(_dot_rows(points - centre, nvec))
    inl = dist <= tol
    return centre, nvec, inl


def _neck_directions(C: np.ndarray, origin: np.ndarray, axis: np.ndarray, angles: np.ndarray):
    """Unit neck directions in the plane spanned by the shaft axis and head centre."""
    rel = C - origin
    axial = float(rel @ axis)
    perp = rel - axial * axis
    u = perp / np.linalg.norm(perp)
    out = []
    for th in angles:
        n = np.cos(th) * u + np.sin(th) * axis
        out.append(n / np.linalg.norm(n))
    return out



# --- Neck-shaft angle from cross-sections --------------------------------------------------------
# Shaft axis: line through the centroids of shaft cross-sections (distal end upwards, stopping where the
# section stops being a single tube: lesser trochanter / metaphyseal flare). Neck axis: line from the
# head centre through the centroid of the narrowest neck cross-section, found by searching the cutting
# plane's orientation. Neither step uses a whole-mesh PCA, which tilts badly on short proximal windows.

def _nsa_frame(n):
    n = n / np.linalg.norm(n)
    ref = np.array([1.0, 0, 0]) if abs(n[0]) < 0.9 else np.array([0, 1.0, 0])
    u = np.cross(n, ref); u /= np.linalg.norm(u); v = np.cross(n, u)
    return u, v


def _nsa_loops(segs):
    """Chain 2D segments (n,2,2) into closed loops; return [(area, centroid)] (outer loops only, holes subtracted)."""
    key = lambda p: (round(float(p[0]), 4), round(float(p[1]), 4))
    adj = {}
    for i, (a, b) in enumerate(segs):
        adj.setdefault(key(a), []).append((i, 1)); adj.setdefault(key(b), []).append((i, 0))
    used = np.zeros(len(segs), bool); loops = []
    for i0 in range(len(segs)):
        if used[i0]: continue
        used[i0] = True; pts = [segs[i0][0], segs[i0][1]]; cur = key(segs[i0][1]); start = key(segs[i0][0])
        while cur != start:
            nxt = None
            for j, end in adj.get(cur, []):
                if not used[j]: nxt = (j, end); break
            if nxt is None: break
            j, end = nxt; used[j] = True
            p = segs[j][end]; pts.append(p); cur = key(p)
        if cur == start and len(pts) >= 4:
            P = np.asarray(pts[:-1]); x, y = P[:, 0], P[:, 1]; x1, y1 = np.roll(x, -1), np.roll(y, -1)
            cr = x * y1 - x1 * y; A = cr.sum() / 2
            if abs(A) < 1e-9: continue
            cx = ((x + x1) * cr).sum() / (6 * A); cy = ((y + y1) * cr).sum() / (6 * A)
            loops.append((abs(A), np.array([cx, cy]), P))
    # nest: a loop inside another is a hole (canal); subtract and drop it
    out = []
    for k, (A, c, P) in enumerate(loops):
        inside = any(A2 > A and _nsa_pip(c, P2) for m, (A2, c2, P2) in enumerate(loops) if m != k)
        if not inside: out.append([A, c * A, P])
    for k, (A, c, P) in enumerate(loops):
        for o in out:
            if o[0] > A and o[2] is not P and _nsa_pip(c, o[2]):
                o[1] = o[1] - c * A; o[0] = o[0] - A; break
    return [(o[0], o[1] / o[0], o[2]) for o in out if o[0] > 0]


def _nsa_pip(pt, P):
    x, y = pt; xs, ys = P[:, 0], P[:, 1]; xs1, ys1 = np.roll(xs, -1), np.roll(ys, -1)
    c = ((ys > y) != (ys1 > y)) & (x < (xs1 - xs) * (y - ys) / (ys1 - ys + 1e-12) + xs)
    return bool(c.sum() % 2)


def _nsa_sections(mesh, origin, normal, heights):
    """For each height along normal: list of (area, centroid3d) of filled loops."""
    u, v = _nsa_frame(normal)
    lines, to3d, _ = trimesh.intersections.mesh_multiplane(mesh, origin, normal, heights)
    out = []
    for segs, h in zip(lines, heights):
        res = []
        if len(segs):
            res = [t for t in _nsa_loops(np.asarray(segs)) if t[0] > 1.0]
        out.append(res)
    return out, to3d


def _nsa_to3(T, c2):
    return (T @ np.array([c2[0], c2[1], 0.0, 1.0]))[:3]


def _nsa_shaft_axis(mesh, C, R, iters=5):
    """Shaft axis = line through centroids of cross-sections, from the distal end of the bone up to
    where the section stops being one tube (lesser trochanter / flare). Centroids of oblique cuts
    through a tube still lie on its axis, so a rough start converges."""
    V = np.asarray(mesh.vertices)
    far = V[np.linalg.norm(V - C, axis=1) > 2.4 * R]
    if len(far) < 100: far = V
    o = far.mean(0); _, _, vt = np.linalg.svd(far - o, full_matrices=False); a = vt[0]
    if np.dot(C - o, a) < 0: a = -a          # a points proximal (towards head)
    n_keep = 0
    for _ in range(iters):
        s = (V - o) @ a; lo = s.min(); hC = float((C - o) @ a)
        hs = np.arange(lo + 1.5, hC - 0.8 * R, 1.5)
        if len(hs) < 6: break
        secs, T = _nsa_sections(mesh, o, a, hs)
        rows = []
        for (h, sec, Ti) in zip(hs, secs, T):
            if not sec: rows.append(None); continue
            sec = sorted(sec, key=lambda t: -t[0])
            big = sec[0]; n_big = sum(1 for t in sec if t[0] > 0.1 * big[0])
            rows.append((h, big[0], _nsa_to3(Ti, big[1]), n_big))
        rows = [r for r in rows if r is not None]
        if len(rows) < 6: break
        areas = np.array([r[1] for r in rows])
        ref = float(np.median(areas[: max(6, len(areas) // 3)]))
        k0 = 0                                   # skip partial sections at the cut end of the window
        while k0 < len(rows) - 6 and areas[k0] < 0.9 * ref: k0 += 1
        base = float(np.median(areas[k0:k0 + 5]))
        keep = []
        for r in rows[k0:]:
            if r[1] > 1.3 * base or r[3] > 1: break
            if len(keep) >= 6:
                P = np.array(keep); po = P.mean(0); _, _, vv = np.linalg.svd(P - po, full_matrices=False); ad = vv[0]
                off = r[2] - po
                if np.linalg.norm(off - (off @ ad) * ad) > 1.5: break
            keep.append(r[2])
        if len(keep) < 4: break
        P = np.array(keep); o2 = P.mean(0); _, _, vt = np.linalg.svd(P - o2, full_matrices=False); a2 = vt[0]
        if np.dot(a2, a) < 0: a2 = -a2
        moved = float(np.linalg.norm(a2 - a)); o, a, n_keep = o2, a2, len(keep)
        if moved < 1e-4: break
    return o, a, n_keep * 1.5


def _nsa_neck_axis(mesh, C, R, shaft_o, shaft_a):
    # initial guess: from head centre towards the shaft axis point ~1.3R below the head along the shaft
    foot = shaft_o + (float((C - shaft_o) @ shaft_a) - 1.0 * R) * shaft_a
    n = foot - C; n /= np.linalg.norm(n)        # n points from head into neck
    ds = np.linspace(1.0 * R, 1.75 * R, 8)

    def score(nv):
        nv = nv / np.linalg.norm(nv)
        secs, T = _nsa_sections(mesh, C, nv, ds)
        best = None
        for d, sec, Ti in zip(ds, secs, T):
            if not sec: continue
            target = C + d * nv
            t2 = (np.linalg.inv(Ti) @ np.append(target, 1.0))[:2]
            cand = [(a, _nsa_to3(Ti, c)) for a, c, P in sec if a > 0.15 * R * R and _nsa_pip(t2, P)]
            if not cand: continue
            a, c3 = cand[0]
            if best is None or a < best[0]: best = (a, c3, d)
        return best
    # coarse cone search then refine
    u, v = _nsa_frame(n); bestv, bests = n, score(n)
    for rad, steps in [(np.radians(30), 9), (np.radians(10), 7), (np.radians(3), 7)]:
        cu, cv = _nsa_frame(bestv); cand = []
        for i in np.linspace(-rad, rad, steps):
            for j in np.linspace(-rad, rad, steps):
                nv = bestv + np.tan(i) * cu + np.tan(j) * cv
                cand.append(nv / np.linalg.norm(nv))
        for nv in cand:
            sc = score(nv)
            if sc is not None and (bests is None or sc[0] < bests[0]): bestv, bests = nv, sc
    iso = bests[1]
    na = iso - C; na /= np.linalg.norm(na)          # neck axis: head centre -> isthmus centroid
    return na, iso, bests[0], bestv




def _neck_shaft_angle_sections(mesh: trimesh.Trimesh, C: np.ndarray, R: float):
    """Return (nsa_deg, shaft_mm_used, shaft_origin, shaft_dir, neck_dir, isthmus) or None."""
    try:
        so, sa, shaft_mm = _nsa_shaft_axis(mesh, C, R)
        na, iso, _, _ = _nsa_neck_axis(mesh, C, R, so, sa)
    except Exception:
        return None
    ang = float(np.degrees(np.arccos(np.clip(np.dot(na, sa), -1.0, 1.0))))
    if not np.isfinite(ang) or not (90.0 <= ang <= 170.0):
        return None
    return ang, float(shaft_mm), so, sa, na, iso

#: Minimum straight shaft (mm) the shaft axis must be fitted on for the NSA to count as measured.
#: Below this the field of view stops at / above the lesser trochanter (see ml/results_nsa.json).
NSA_MIN_SHAFT_MM = 30.0


class FemurHipMeasurer(BaseAnatomyMeasurer):
    """Approximate, demo-grade geometric measurer for proximal/full femur meshes."""

    anatomy = "hip_femur"
    ENDOSTEAL_TO_CORTICAL_RATIO = 0.55

    def measure(self, mesh: trimesh.Trimesh, quality: MeshQualityReport) -> FemurMeasurements:
        vertices = np.ascontiguousarray(mesh.vertices, dtype=np.float64)

        # --- Shaft axis + proximal region (flare-based) -------------------
        shaft_origin, shaft_dir, prox_mask = _estimate_shaft_axis(vertices)
        prox_pts = vertices[prox_mask]
        if len(prox_pts) < 30:
            raise ValueError("Insufficient proximal vertices to identify femoral head.")

        s_proj = _dot_rows(vertices - shaft_origin, shaft_dir)
        s_min, s_max = float(s_proj.min()), float(s_proj.max())
        s_span = s_max - s_min

        # --- Femoral head detection (coarse on proximal 34%, then refine on full mesh) ---
        mesh_longest = float(np.linalg.norm(vertices.max(axis=0) - vertices.min(axis=0)))
        top_mask = s_proj >= s_max - 0.34 * s_span
        # Primary: normal-voting sphere detector over the whole bone. It does not rely on the
        # shaft axis, which is unreliable on short proximal windows (128 mm reconstructions):
        # the head is the largest truly spherical surface, so it wins on voted area.
        hough = _detect_head_by_normals(mesh, np.ones(len(mesh.faces), dtype=bool))
        if hough is not None:
            head_center, head_radius, sphere_rmse, _ = hough
        else:
            # Fallback: earlier geometric search (fine on idealised synthetic meshes).
            head_center, head_radius, sphere_rmse = _detect_femoral_head(
                vertices[top_mask], shaft_dir, mesh_longest
            )
            head_center, head_radius, sphere_rmse, _ = _refine_head_inliers(vertices, head_center, head_radius)
        head_diameter_mm = float(2.0 * head_radius)

        # Medial direction: from the shaft axis towards the femoral head.
        head_rel = head_center - shaft_origin
        head_perp = head_rel - float(head_rel @ shaft_dir) * shaft_dir
        if float(np.linalg.norm(head_perp)) > 1e-6:
            medial_dir = head_perp / np.linalg.norm(head_perp)
        else:
            medial_dir = np.array([0.0, 0.0, 0.0])

        # --- Neck-shaft angle: head–neck contact plane ---
        # The femoral head is a spherical cap; the boundary loop where the
        # head patch meets the neck is a circle whose plane is perpendicular
        # to the neck axis. We find that loop via face adjacency, fit a plane,
        # and optionally constrain the normal to the shaft/head plane.
        nsa_deg = 0.0
        neck_junction = shaft_origin + (s_max - 0.7 * s_span) * shaft_dir  # fallback

        pts = _head_neck_contact_loop(mesh, head_center, head_radius, margin=0.35)
        if len(pts) >= 10:
            centre, nvec, inl = _ransac_plane(pts)
            if nvec is not None:
                # Orient normal consistently with shaft (pointing from head to shaft).
                if float(np.dot(nvec, shaft_dir)) < 0:
                    nvec = -nvec
                # NSA from the plane normal (angle between -shaft_dir and neck normal).
                cos_angle = float(np.clip(np.dot(-shaft_dir, nvec), -1.0, 1.0))
                nsa_plane = float(np.degrees(np.arccos(cos_angle)))

                # 1-D constrained search in the shaft/head plane for robustness.
                sel = pts[inl]
                angles = np.radians(np.linspace(20.0, 80.0, 1201))
                dirs = _neck_directions(head_center, shaft_origin, shaft_dir, angles)
                best = None
                for th, n in zip(angles, dirs):
                    a = (sel - head_center) @ n
                    var = float(np.var(a))
                    if best is None or var < best[0]:
                        best = (var, n)
                n2 = best[1]
                cos_angle2 = float(np.clip(np.dot(-shaft_dir, n2), -1.0, 1.0))
                nsa_deg = float(np.degrees(np.arccos(cos_angle2)))

                # Neck junction: project back along the constrained neck centerline to the shaft axis
                s_head = float(np.dot(head_center - shaft_origin, shaft_dir))
                r_head = float(np.linalg.norm(head_perp))
                alpha_rad = np.radians(np.clip(180.0 - nsa_deg, 15.0, 80.0))
                t = s_head - (r_head / float(np.tan(alpha_rad)))
                t_lo = s_min + 0.35 * s_span
                t_hi = min(s_max, s_head - 0.15 * head_radius)
                if np.isfinite(t):
                    t_clamped = float(np.clip(t, min(t_lo, t_hi), max(t_lo, t_hi)))
                    neck_junction = shaft_origin + t_clamped * shaft_dir

        # Section-based NSA replaces the contact-loop estimate when it succeeds (validated in
        # ml/nsa_check.py); the contact-loop value above is kept only as a fallback.
        sec = _neck_shaft_angle_sections(mesh, np.asarray(head_center, dtype=np.float64), float(head_radius))
        nsa_shaft_mm = 0.0
        if sec is not None and sec[1] >= NSA_MIN_SHAFT_MM:
            nsa_deg, nsa_shaft_mm = sec[0], sec[1]
            nsa_confidence = "measured"
        elif sec is not None:
            nsa_deg, nsa_shaft_mm = sec[0], sec[1]
            nsa_confidence = "low_short_shaft"
        else:
            # The contact-loop estimate is unreliable (old method); keep it only as a flagged value.
            nsa_confidence = "unavailable"

        # --- Canal width: cross-sectional analysis across the 15% - 45% shaft region ---
        slice_fracs = np.linspace(0.15, 0.45, 5)
        outer_radii: list[float] = []
        inner_radii: list[float] = []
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

                split = None
                if section is not None:
                    try:
                        polygons, _ = section.to_2D()
                        # trimesh >= 5 returns a Path2D here; older versions
                        # return a plain list of polygons.
                        if hasattr(polygons, "polygons_full"):
                            polygons = polygons.polygons_full
                        elif not isinstance(polygons, (list, tuple)):
                            polygons = [polygons]
                        split = _section_wall_radii(list(polygons))
                    except Exception:
                        split = None
                if split is None:
                    split = _split_wall_radii(radii)

                if split is not None:
                    inner_r, outer_r = split
                    inner_radii.append(inner_r)
                    outer_radii.append(outer_r)
                else:
                    outer_radii.append(float(np.median(radii)))

        if not outer_radii:
            raise ValueError("Failed to sample diaphyseal cross-sections for canal width.")

        cortical_outer_mm = float(2.0 * np.median(outer_radii))
        if inner_radii:
            # True medullary canal measured from the endosteal wall.
            canal_width_mm = float(2.0 * np.median(inner_radii))
            canal_measured_directly = True
        else:
            canal_width_mm = float(cortical_outer_mm * self.ENDOSTEAL_TO_CORTICAL_RATIO)
            canal_measured_directly = False

        axis_start = shaft_origin + s_min * shaft_dir
        axis_end = shaft_origin + (s_min + 0.72 * s_span) * shaft_dir

        return FemurMeasurements(
            head_diameter_mm=round(head_diameter_mm, 2),
            neck_shaft_angle_deg=round(nsa_deg, 2),
            canal_width_mm=round(canal_width_mm, 2),
            cortical_outer_diameter_mm=round(cortical_outer_mm, 2),
            sphere_fit_rmse_mm=round(sphere_rmse, 3),
            head_center=tuple(round(float(v), 3) for v in head_center),
            shaft_axis_start=tuple(round(float(v), 3) for v in axis_start),
            shaft_axis_end=tuple(round(float(v), 3) for v in axis_end),
            neck_junction=tuple(round(float(v), 3) for v in neck_junction),
            quality=quality,
            label=DEMO_MEASUREMENT_LABEL,
            canal_measured_directly=canal_measured_directly,
            neck_shaft_angle_confidence=nsa_confidence,
            nsa_shaft_length_mm=round(nsa_shaft_mm, 1),
        )


def measure_femur(source: MeshSource, file_type: str = "stl") -> FemurMeasurements:
    """Convenience entry point: load/clean a mesh and compute femur measurements."""
    mesh, quality = load_mesh(source, file_type=file_type)
    return FemurHipMeasurer().measure(mesh, quality)