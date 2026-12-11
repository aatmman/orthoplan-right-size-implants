"""Unit tests for core.kit and closed-loop tracking re-run."""

from pathlib import Path

from core.kit import load_hospital_usage, recommend_hospital_kit
from core.sizing import load_catalog
from core.tracking import init_db, log_event, rerun_kit_with_events

PROJECT_ROOT = Path(__file__).resolve().parents[1]
CATALOG_PATH = PROJECT_ROOT / "data" / "legacy" / "implant_catalog_synthetic30.csv"
USAGE_PATH = PROJECT_ROOT / "data" / "legacy" / "hospital_usage_synthetic30.csv"


def test_three_synthetic_hospitals_achieve_95_coverage_and_savings():
    catalog_df = load_catalog(CATALOG_PATH)
    usage_df = load_hospital_usage(USAGE_PATH)

    hospitals = sorted(usage_df["hospital"].unique())
    assert len(hospitals) == 3
    assert bool(usage_df["is_synthetic"].all())

    for hospital in hospitals:
        rec = recommend_hospital_kit(usage_df, hospital, catalog_df, target_coverage=0.95, margin=1)
        assert rec.core_coverage_achieved >= 0.95
        assert rec.buffered_coverage_achieved >= 0.95
        assert rec.sizes_shipped_before == 30
        assert rec.sizes_shipped_after < 30
        assert rec.idle_units_per_case_after < rec.idle_units_per_case_before
        assert rec.transport_trips_after < rec.transport_trips_before
        assert rec.resterilisations_saved_total > 0
        assert rec.is_synthetic is True


def test_closed_loop_tracking_updates_kit(tmp_path: Path):
    catalog_df = load_catalog(CATALOG_PATH)
    usage_df = load_hospital_usage(USAGE_PATH)
    hospital = sorted(usage_df["hospital"].unique())[0]
    db_path = tmp_path / "tracking.db"

    init_db(db_path)
    for idx in range(12):
        log_event(
            db_path=db_path,
            case_id=f"TEST-CASE-{idx}",
            hospital=hospital,
            implant_size=28,
            event_type="used",
            notes="Synthetic test event",
        )

    rec, new_used_count = rerun_kit_with_events(usage_df, db_path, hospital, catalog_df)
    assert new_used_count == 12
    assert 28 in rec.recommended_sizes
