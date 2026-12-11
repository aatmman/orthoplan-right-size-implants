"""Tests for the real Orthovasive SIGNATURE catalog (default in the app)."""
from pathlib import Path

import pandas as pd

from core.kit import load_hospital_usage, recommend_hospital_kit
from core.measure import FemurMeasurements, MeshQualityReport
from core.sizing import load_catalog, predict_implant_size

ROOT = Path(__file__).resolve().parents[1]
CATALOG = ROOT / "data" / "implant_catalog.csv"
USAGE = ROOT / "data" / "hospital_usage.csv"


def _m(head: float, canal: float) -> FemurMeasurements:
    return FemurMeasurements(
        head_diameter_mm=head, neck_shaft_angle_deg=130.0, canal_width_mm=canal,
        cortical_outer_diameter_mm=round(canal / 0.55, 2), sphere_fit_rmse_mm=0.5,
        head_center=(30.0, 0.0, 150.0), shaft_axis_start=(0.0, 0.0, 0.0), shaft_axis_end=(0.0, 0.0, 120.0),
        neck_junction=(10.0, 0.0, 120.0),
        quality=MeshQualityReport(vertex_count=1000, face_count=2000, components_found=1,
                                  unit_scaled_from_meters=False, is_watertight=True, sha256="0" * 64),
    )


def test_signature_has_9_real_sizes_from_brochure():
    df = load_catalog(CATALOG)
    assert list(df["size_label"]) == [f"SIGNATURE {i}" for i in range(9)]
    assert list(df["stem_length_mm"]) == [115, 130, 140, 146, 150, 154, 161, 166, 170]
    assert list(df["offset_mm"]) == [38, 39, 39, 41, 41, 42, 42, 43, 44]


def test_head_size_does_not_change_the_stem():
    df = load_catalog(CATALOG)
    a = predict_implant_size(_m(40.0, 13.0), df)
    b = predict_implant_size(_m(52.0, 13.0), df)
    assert a.predicted_size_id == b.predicted_size_id == 5  # SIGNATURE 4
    assert a.margin_sizes == (4, 5, 6)
    assert not a.is_synthetic


def test_kit_uses_9_size_tray():
    df = load_catalog(CATALOG)
    usage = load_hospital_usage(USAGE)
    for hospital in usage["hospital"].unique():
        rec = recommend_hospital_kit(usage, hospital, df)
        assert rec.sizes_shipped_before == 9
        assert rec.sizes_shipped_after < 9
