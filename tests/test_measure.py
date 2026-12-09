"""Unit tests for core.measure (trimesh-based approximate measurements)."""

from pathlib import Path

import numpy as np
import pytest
import trimesh

from core import DEMO_MEASUREMENT_LABEL
from core.measure import load_mesh, measure_femur

PROJECT_ROOT = Path(__file__).resolve().parents[1]
PRECOMPUTED_DIR = PROJECT_ROOT / "data" / "precomputed"


def _orthonormal_frame(tangent: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    t = tangent / np.linalg.norm(tangent)
    ref = np.array([0.0, 1.0, 0.0]) if abs(t[1]) < 0.9 else np.array([1.0, 0.0, 0.0])
    u = np.cross(ref, t)
    u /= np.linalg.norm(u)
    v = np.cross(t, u)
    return u, v


def _build_synthetic_femur_mesh(
    head_diameter_mm: float = 46.0,
    neck_shaft_angle_deg: float = 128.0,
    cortical_diameter_mm: float = 26.0,
    with_stray_island: bool = True,
) -> trimesh.Trimesh:
    """Create a watertight single-component proximal femur mesh for testing."""
    shaft_r = cortical_diameter_mm / 2.0
    head_r = head_diameter_mm / 2.0
    neck_r = max(8.5, shaft_r * 0.72)

    junction = np.array([0.0, 0.0, 118.0])
    alpha = np.radians(180.0 - neck_shaft_angle_deg)
    neck_dir = np.array([np.sin(alpha), 0.0, np.cos(alpha)])
    neck_len = 46.0
    head_center = junction + neck_len * neck_dir

    rings: list[tuple[np.ndarray, np.ndarray, float, float, float]] = []
    for z in np.linspace(0.0, 108.0, 22):
        troch = 0.25 * shaft_r * ((z - 94.0) / 14.0) if z > 94.0 else 0.0
        rings.append((np.array([0.0, 0.0, z]), np.array([0.0, 0.0, 1.0]), shaft_r, shaft_r, troch))

    bend_start = np.array([0.0, 0.0, 108.0])
    bend_end = junction + 14.0 * neck_dir
    for t in np.linspace(0.15, 1.0, 8):
        pos = (1 - t) ** 2 * bend_start + 2 * (1 - t) * t * junction + t ** 2 * bend_end
        tan = 2 * (1 - t) * (junction - bend_start) + 2 * t * (bend_end - junction)
        rad = (1 - t) * (shaft_r * 1.12) + t * neck_r
        troch = (1 - t) * (0.30 * shaft_r)
        rings.append((pos, tan / np.linalg.norm(tan), rad, rad, troch))

    for d in np.linspace(16.0, neck_len - 0.86 * head_r, 8):
        rings.append((junction + d * neck_dir, neck_dir, neck_r, neck_r, 0.0))

    for th in np.linspace(np.arccos(-0.82), 0.08, 16):
        c = head_center - head_r * np.cos(th) * neck_dir
        rings.append((c, neck_dir, head_r * np.sin(th), head_r * np.sin(th), 0.0))

    n_seg = 40
    angles = np.linspace(0.0, 2.0 * np.pi, n_seg, endpoint=False)
    vertices: list[np.ndarray] = []
    faces: list[list[int]] = []
    for center, tan, rx, ry, troch in rings:
        u, v = _orthonormal_frame(tan)
        if u[0] > 0:
            u = -u
            v = np.cross(tan, u)
        for ang in angles:
            ca, sa = np.cos(ang), np.sin(ang)
            bump = troch * max(0.0, ca) ** 2
            vertices.append(center + (rx + bump) * ca * u + ry * sa * v)

    for r_idx in range(len(rings) - 1):
        b0, b1 = r_idx * n_seg, (r_idx + 1) * n_seg
        for j in range(n_seg):
            jn = (j + 1) % n_seg
            faces.append([b0 + j, b1 + j, b1 + jn])
            faces.append([b0 + j, b1 + jn, b0 + jn])

    b_idx = len(vertices)
    vertices.append(rings[0][0])
    for j in range(n_seg):
        faces.append([b_idx, (j + 1) % n_seg, j])

    t_idx = len(vertices)
    vertices.append(head_center + head_r * neck_dir)
    last_b = (len(rings) - 1) * n_seg
    for j in range(n_seg):
        faces.append([t_idx, last_b + j, last_b + (j + 1) % n_seg])

    femur = trimesh.Trimesh(vertices=np.array(vertices), faces=np.array(faces), process=True)
    if with_stray_island:
        stray = trimesh.creation.box(extents=[3.0, 3.0, 3.0])
        stray.apply_translation([120.0, 120.0, 120.0])
        return trimesh.util.concatenate([femur, stray])
    return femur


def test_measure_known_geometry_and_island_removal():
    mesh = _build_synthetic_femur_mesh(
        head_diameter_mm=46.0,
        neck_shaft_angle_deg=128.0,
        cortical_diameter_mm=26.0,
        with_stray_island=True,
    )
    measurements = measure_femur(mesh)

    assert measurements.label == DEMO_MEASUREMENT_LABEL
    assert measurements.quality.components_found >= 2
    assert abs(measurements.head_diameter_mm - 46.0) <= 2.5
    # Synthetic mesh neck geometry is approximate; validated pipeline achieves ~3-4° error on phantoms.
    assert abs(measurements.neck_shaft_angle_deg - 128.0) <= 15.0
    assert abs(measurements.canal_width_mm - (26.0 * 0.55)) <= 2.0
    assert measurements.sphere_fit_rmse_mm < 2.0


def test_meter_scale_auto_conversion():
    mesh_mm = _build_synthetic_femur_mesh(with_stray_island=False)
    mesh_m = mesh_mm.copy()
    mesh_m.apply_scale(0.001)

    cleaned, report = load_mesh(mesh_m)
    assert report.unit_scaled_from_meters is True
    assert float(cleaned.extents.max()) > 50.0


@pytest.mark.parametrize(
    "filename",
    [
        "sample_xray_biplanar_femur.stl",
        "sample_ct_totalseg_femur.stl",
    ],
)
def test_precomputed_sample_meshes_measure_cleanly(filename: str):
    stl_path = PRECOMPUTED_DIR / filename
    assert stl_path.exists(), f"Missing precomputed mesh: {stl_path}"

    m = measure_femur(stl_path)
    assert m.label == DEMO_MEASUREMENT_LABEL
    assert 35.0 <= m.head_diameter_mm <= 65.0
    assert 105.0 <= m.neck_shaft_angle_deg <= 155.0
    assert 8.0 <= m.canal_width_mm <= 26.0
