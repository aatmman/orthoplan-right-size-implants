"""Hospital implant kit optimization engine (synthetic hospital history)."""

from __future__ import annotations

import math
from dataclasses import dataclass
from pathlib import Path

import pandas as pd

REQUIRED_USAGE_COLUMNS = {"case_id", "hospital", "size_id", "is_synthetic"}


@dataclass(frozen=True)
class KitRecommendation:
    """Right-sized hospital kit recommendation with before/after operational ROI."""

    hospital: str
    total_historical_cases: int
    core_sizes: tuple[int, ...]
    recommended_sizes: tuple[int, ...]
    core_coverage_achieved: float
    buffered_coverage_achieved: float
    target_coverage: float
    margin_applied: int
    sizes_shipped_before: int
    sizes_shipped_after: int
    size_reduction_pct: float
    idle_units_per_case_before: float
    idle_units_per_case_after: float
    transport_trips_before: int
    transport_trips_after: int
    transport_trips_saved: int
    resterilisations_saved_per_case: int
    resterilisations_saved_total: int
    is_synthetic: bool = True
    synthetic_notice: str = "SYNTHETIC HOSPITAL HISTORY - DEMO ONLY"


def load_hospital_usage(csv_path: str | Path) -> pd.DataFrame:
    """Load and validate synthetic historical implant usage across hospitals."""
    path = Path(csv_path)
    if not path.exists():
        raise FileNotFoundError(f"Hospital usage CSV not found: {path}")
    df = pd.read_csv(path)
    missing = REQUIRED_USAGE_COLUMNS - set(df.columns)
    if missing:
        raise ValueError(f"Hospital usage CSV missing required columns: {sorted(missing)}")
    if df.empty:
        raise ValueError("Hospital usage CSV is empty.")
    return df


def recommend_hospital_kit(
    usage_df: pd.DataFrame,
    hospital_name: str,
    catalog_df: pd.DataFrame,
    target_coverage: float = 0.95,
    margin: int = 1,
    avg_used_per_case: float = 2.5,
    max_sizes_per_tray: int = 10,
) -> KitRecommendation:
    """Compute the smallest size set covering >= target_coverage + safety margin."""
    if not (0.0 < target_coverage <= 1.0):
        raise ValueError("target_coverage must be in (0, 1].")
    if margin < 0:
        raise ValueError("margin must be non-negative.")

    hosp_df = usage_df[usage_df["hospital"] == hospital_name]
    if hosp_df.empty:
        raise ValueError(f"No usage records found for hospital: {hospital_name}")

    min_size = int(catalog_df["size_id"].min())
    max_size = int(catalog_df["size_id"].max())
    full_kit_size = int(len(catalog_df))
    total_cases = int(len(hosp_df))

    counts = hosp_df["size_id"].astype(int).value_counts()
    median_size = float(hosp_df["size_id"].median())
    ranked = sorted(
        counts.items(),
        key=lambda kv: (-int(kv[1]), abs(int(kv[0]) - median_size), int(kv[0])),
    )

    core_sizes: list[int] = []
    cum_cases = 0
    for size_id, count in ranked:
        core_sizes.append(int(size_id))
        cum_cases += int(count)
        if (cum_cases / total_cases) >= target_coverage:
            break

    core_coverage = cum_cases / total_cases

    buffered_set: set[int] = set()
    for s in core_sizes:
        for offset in range(-margin, margin + 1):
            candidate = s + offset
            if min_size <= candidate <= max_size:
                buffered_set.add(candidate)

    recommended_sizes = tuple(sorted(buffered_set))
    core_sorted = tuple(sorted(core_sizes))

    buffered_hits = int(hosp_df["size_id"].astype(int).isin(buffered_set).sum())
    buffered_coverage = buffered_hits / total_cases

    sizes_after = len(recommended_sizes)
    sizes_saved_per_case = max(0, full_kit_size - sizes_after)
    reduction_pct = round((sizes_saved_per_case / full_kit_size) * 100.0, 1)

    idle_before = round(max(0.0, full_kit_size - avg_used_per_case), 1)
    idle_after = round(max(0.0, sizes_after - avg_used_per_case), 1)

    trays_before = math.ceil(full_kit_size / max_sizes_per_tray)
    trays_after = max(1, math.ceil(sizes_after / max_sizes_per_tray))
    trips_before = total_cases * trays_before
    trips_after = total_cases * trays_after
    trips_saved = max(0, trips_before - trips_after)

    resterilisations_saved_total = sizes_saved_per_case * total_cases

    return KitRecommendation(
        hospital=hospital_name,
        total_historical_cases=total_cases,
        core_sizes=core_sorted,
        recommended_sizes=recommended_sizes,
        core_coverage_achieved=round(core_coverage, 4),
        buffered_coverage_achieved=round(buffered_coverage, 4),
        target_coverage=target_coverage,
        margin_applied=margin,
        sizes_shipped_before=full_kit_size,
        sizes_shipped_after=sizes_after,
        size_reduction_pct=reduction_pct,
        idle_units_per_case_before=idle_before,
        idle_units_per_case_after=idle_after,
        transport_trips_before=trips_before,
        transport_trips_after=trips_after,
        transport_trips_saved=trips_saved,
        resterilisations_saved_per_case=sizes_saved_per_case,
        resterilisations_saved_total=resterilisations_saved_total,
        is_synthetic=True,
    )
