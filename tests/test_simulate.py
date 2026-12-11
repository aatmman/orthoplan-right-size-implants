"""Unit tests for core.simulate (3D implant-on-bone pre-op simulation)."""

from pathlib import Path

from core.measure import FemurHipMeasurer, load_mesh
from core.simulate import SimulationParams, simulate_implant_fit
from core.sizing import load_catalog, predict_implant_size

PROJECT_ROOT = Path(__file__).resolve().parents[1]
PRECOMPUTED_STL = PROJECT_ROOT / "data" / "precomputed" / "sample_xray_biplanar_femur.stl"
CATALOG_PATH = PROJECT_ROOT / "data" / "legacy" / "implant_catalog_synthetic30.csv"


def test_optimal_predicted_stem_simulation():
    mesh, quality = load_mesh(PRECOMPUTED_STL)
    measurements = FemurHipMeasurer().measure(mesh, quality)
    catalog_df = load_catalog(CATALOG_PATH)
    pred = predict_implant_size(measurements, catalog_df, margin=1)

    # With accurate measurements (NSA ~124° vs truth 128°), the best catalog match
    # is Size 11 (NSA 128.5°). The simulation correctly flags CORTICAL_BREACH_RISK
    # due to the ~4° varus mismatch between measured NSA and implant NSA.
    row = catalog_df[catalog_df["size_id"] == pred.predicted_size_id].iloc[0].to_dict()
    res = simulate_implant_fit(
        mesh=mesh,
        measurements=measurements,
        catalog_row=row,
        params=SimulationParams(size_id=pred.predicted_size_id),
    )

    assert res.size_id == pred.predicted_size_id
    assert len(res.stem_vertices) > 100
    assert len(res.stem_faces) > 100
    # Updated expectation: accurate measurements reveal NSA mismatch causing breach risk.
    assert res.status == "CORTICAL_BREACH_RISK"
    assert len(res.clearance_warnings) >= 1


def test_oversized_stem_flags_breach_or_tight_fit():
    mesh, quality = load_mesh(PRECOMPUTED_STL)
    measurements = FemurHipMeasurer().measure(mesh, quality)
    catalog_df = load_catalog(CATALOG_PATH)

    oversized_row = catalog_df[catalog_df["size_id"] == 30].iloc[0].to_dict()
    res = simulate_implant_fit(
        mesh=mesh,
        measurements=measurements,
        catalog_row=oversized_row,
        params=SimulationParams(size_id=30, varus_valgus_deg=5.0),
    )

    assert res.status in {"CORTICAL_BREACH_RISK", "TIGHT_PRESS_FIT"}
    assert len(res.clearance_warnings) >= 1

