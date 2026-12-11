"""Implant sizing engine: maps approximate bone measurements to the implant catalog.

Default catalog: Orthovasive SIGNATURE uncemented stem, 9 real sizes (0-8). A legacy synthetic
30-size catalog is kept in data/legacy/ for the tests.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from core.measure import FemurMeasurements

REQUIRED_CATALOG_COLUMNS = {
    "size_id",
    "size_label",
    "head_diameter_mm",
    "neck_shaft_angle_deg",
    "canal_width_mm",
    "unit_cost_usd",
    "is_synthetic",
}


@dataclass(frozen=True)
class SizePrediction:
    """Predicted implant size with +/- margin alternates and calibrated confidence."""

    predicted_size_id: int
    predicted_label: str
    margin_sizes: tuple[int, ...]
    alternates: tuple[int, ...]
    confidence_band: str
    fit_score_pct: float
    residual_distance: float
    catalog_match: dict[str, Any]
    is_synthetic: bool = True
    synthetic_notice: str = "SYNTHETIC CATALOG - DEMO ONLY"


def load_catalog(csv_path: str | Path) -> pd.DataFrame:
    """Load and validate an implant catalog CSV."""
    path = Path(csv_path)
    if not path.exists():
        raise FileNotFoundError(f"Implant catalog CSV not found: {path}")
    df = pd.read_csv(path)
    missing = REQUIRED_CATALOG_COLUMNS - set(df.columns)
    if missing:
        raise ValueError(f"Catalog CSV missing required columns: {sorted(missing)}")
    if df.empty:
        raise ValueError("Implant catalog CSV is empty.")
    df = df.sort_values("size_id").reset_index(drop=True)
    return df


def predict_implant_size(
    measurements: FemurMeasurements,
    catalog_df: pd.DataFrame,
    margin: int = 1,
) -> SizePrediction:
    """Predict nearest implant size with a +/- safety margin and confidence band."""
    if margin < 0:
        raise ValueError("Safety margin must be non-negative.")
    if catalog_df.empty:
        raise ValueError("Catalog DataFrame cannot be empty.")

    # Feature tolerances (denominator scales) & clinical matching weights
    tolerances = np.array([2.0, 4.0, 1.2], dtype=np.float64)
    # Neck-shaft angle weight is 0 until its measurement is validated: on 48 CT femurs the shaft-axis
    # estimate it depends on is unreliable for 128 mm proximal windows. Head and canal keep their 0.35:0.40 ratio.
    weights = np.array([0.4667, 0.0, 0.5333], dtype=np.float64)
    # Real catalogs with modular heads (e.g. SIGNATURE: 28/32/36 mm heads fit every stem): the femoral
    # head size does not pick the stem, so the stem is matched on canal width alone.
    if "head_modular" in catalog_df.columns and bool(catalog_df["head_modular"].astype(str).str.lower().isin(["true", "1"]).all()):
        weights = np.array([0.0, 0.0, 1.0], dtype=np.float64)

    patient_vec = np.array(
        [
            measurements.head_diameter_mm,
            measurements.neck_shaft_angle_deg,
            measurements.canal_width_mm,
        ],
        dtype=np.float64,
    )
    catalog_mat = catalog_df[
        ["head_diameter_mm", "neck_shaft_angle_deg", "canal_width_mm"]
    ].to_numpy(dtype=np.float64)

    scaled_diff = (catalog_mat - patient_vec) / tolerances
    distances = np.sqrt(np.sum(weights * (scaled_diff ** 2), axis=1))

    order = np.argsort(distances)
    best_idx = int(order[0])
    d_best = float(distances[best_idx])
    d_second = float(distances[order[1]]) if len(order) > 1 else d_best

    best_row = catalog_df.iloc[best_idx]
    best_size_id = int(best_row["size_id"])
    min_size_id = int(catalog_df["size_id"].min())
    max_size_id = int(catalog_df["size_id"].max())

    margin_sizes = tuple(
        s for s in range(best_size_id - margin, best_size_id + margin + 1)
        if min_size_id <= s <= max_size_id
    )
    alternates = tuple(s for s in margin_sizes if s != best_size_id)

    fit_score_pct = round(100.0 * math.exp(-0.38 * d_best), 1)
    sep_ratio = (d_second - d_best) / max(d_best, 0.25)

    if d_best <= 0.70 or (d_best <= 1.05 and sep_ratio >= 0.12):
        confidence_band = "High"
    elif d_best <= 2.20:
        confidence_band = "Medium"
    else:
        confidence_band = "Low"

    return SizePrediction(
        predicted_size_id=best_size_id,
        predicted_label=str(best_row["size_label"]),
        margin_sizes=margin_sizes,
        alternates=alternates,
        confidence_band=confidence_band,
        fit_score_pct=fit_score_pct,
        residual_distance=round(d_best, 3),
        catalog_match={
            "size_id": best_size_id,
            "size_label": str(best_row["size_label"]),
            "head_diameter_mm": float(best_row["head_diameter_mm"]),
            "neck_shaft_angle_deg": float(best_row["neck_shaft_angle_deg"]),
            "canal_width_mm": float(best_row["canal_width_mm"]),
            "stem_length_mm": float(best_row["stem_length_mm"]) if "stem_length_mm" in best_row else 125.0,
            "proximal_width_mm": float(best_row["proximal_width_mm"]) if "proximal_width_mm" in best_row else 16.0,
            "distal_width_mm": float(best_row["distal_width_mm"]) if "distal_width_mm" in best_row else 9.5,
            "offset_mm": float(best_row["offset_mm"]) if "offset_mm" in best_row else 40.0,
            "unit_cost_usd": float(best_row["unit_cost_usd"]),
            "head_modular": bool(str(best_row.get("head_modular", False)).lower() in ("true", "1")),
        },
        is_synthetic=bool(catalog_df["is_synthetic"].astype(str).str.lower().isin(["true", "1"]).all()),
        synthetic_notice=(
            "SYNTHETIC CATALOG - DEMO ONLY"
            if bool(catalog_df["is_synthetic"].astype(str).str.lower().isin(["true", "1"]).all())
            else "Orthovasive SIGNATURE sizes; stem widths and price are estimates"
        ),
    )
