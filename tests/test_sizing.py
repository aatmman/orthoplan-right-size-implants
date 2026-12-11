"""Unit tests for core.sizing (30-size synthetic catalog & +/-1 safety margin)."""

from pathlib import Path

from core.measure import FemurMeasurements, MeshQualityReport
from core.sizing import load_catalog, predict_implant_size

PROJECT_ROOT = Path(__file__).resolve().parents[1]
CATALOG_PATH = PROJECT_ROOT / "data" / "legacy" / "implant_catalog_synthetic30.csv"


def _dummy_measurements(head_mm: float, nsa_deg: float, canal_mm: float) -> FemurMeasurements:
    return FemurMeasurements(
        head_diameter_mm=head_mm,
        neck_shaft_angle_deg=nsa_deg,
        canal_width_mm=canal_mm,
        cortical_outer_diameter_mm=round(canal_mm / 0.55, 2),
        sphere_fit_rmse_mm=0.4,
        head_center=(30.0, 0.0, 150.0),
        shaft_axis_start=(0.0, 0.0, 0.0),
        shaft_axis_end=(0.0, 0.0, 120.0),
        neck_junction=(0.0, 0.0, 120.0),
        quality=MeshQualityReport(
            vertex_count=1000,
            face_count=2000,
            components_found=1,
            unit_scaled_from_meters=False,
            is_watertight=True,
            sha256="0" * 64,
        ),
    )


def test_catalog_has_30_synthetic_sizes():
    df = load_catalog(CATALOG_PATH)
    assert len(df) == 30
    assert list(df["size_id"]) == list(range(1, 31))
    assert bool(df["is_synthetic"].all())


def test_exact_match_and_margin_prediction():
    df = load_catalog(CATALOG_PATH)
    target = df.loc[df["size_id"] == 15].iloc[0]
    m = _dummy_measurements(
        float(target["head_diameter_mm"]),
        float(target["neck_shaft_angle_deg"]),
        float(target["canal_width_mm"]),
    )
    pred = predict_implant_size(m, df, margin=1)

    assert pred.predicted_size_id == 15
    assert pred.margin_sizes == (14, 15, 16)
    assert pred.alternates == (14, 16)
    assert pred.confidence_band == "High"
    assert pred.fit_score_pct >= 95.0
    assert pred.is_synthetic is True


def test_margin_clamping_at_catalog_bounds():
    df = load_catalog(CATALOG_PATH)

    first = df.loc[df["size_id"] == 1].iloc[0]
    m_low = _dummy_measurements(
        float(first["head_diameter_mm"]) - 2.0,
        float(first["neck_shaft_angle_deg"]),
        float(first["canal_width_mm"]) - 1.0,
    )
    pred_low = predict_implant_size(m_low, df, margin=1)
    assert pred_low.predicted_size_id == 1
    assert pred_low.margin_sizes == (1, 2)

    last = df.loc[df["size_id"] == 30].iloc[0]
    m_high = _dummy_measurements(
        float(last["head_diameter_mm"]) + 2.0,
        float(last["neck_shaft_angle_deg"]),
        float(last["canal_width_mm"]) + 1.0,
    )
    pred_high = predict_implant_size(m_high, df, margin=1)
    assert pred_high.predicted_size_id == 30
    assert pred_high.margin_sizes == (29, 30)
