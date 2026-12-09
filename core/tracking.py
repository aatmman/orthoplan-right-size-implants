"""SQLite implant event tracking, QR generation, and closed-loop kit re-optimization."""

from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

import pandas as pd
import qrcode
from PIL import Image

from core import SCHEMA_VERSION
from core.kit import KitRecommendation, recommend_hospital_kit

VALID_EVENT_TYPES = ("issued", "used", "returned")


@dataclass(frozen=True)
class TrackingEvent:
    """Single immutable implant lifecycle event stored in SQLite."""

    case_id: str
    hospital: str
    implant_size: int
    event_type: str
    timestamp: str
    notes: str = ""


@contextmanager
def _connect(db_path: str | Path) -> Iterator[sqlite3.Connection]:
    path = Path(db_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=10.0)
    try:
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA foreign_keys=ON;")
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db(db_path: str | Path) -> None:
    """Initialize SQLite schema and indexes idempotently."""
    with _connect(db_path) as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS implant_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp TEXT NOT NULL,
                case_id TEXT NOT NULL,
                hospital TEXT NOT NULL,
                implant_size INTEGER NOT NULL,
                event_type TEXT NOT NULL CHECK (event_type IN ('issued', 'used', 'returned')),
                notes TEXT NOT NULL DEFAULT ''
            );
            """
        )
        conn.execute(
            """
            CREATE INDEX IF NOT EXISTS idx_events_hospital_time
            ON implant_events (hospital, timestamp DESC);
            """
        )
        conn.execute(
            """
            CREATE INDEX IF NOT EXISTS idx_events_case
            ON implant_events (case_id);
            """
        )


def log_event(
    db_path: str | Path,
    case_id: str,
    hospital: str,
    implant_size: int,
    event_type: str,
    notes: str = "",
) -> TrackingEvent:
    """Validate and insert an implant lifecycle event into SQLite."""
    normalized_type = event_type.strip().lower()
    if normalized_type not in VALID_EVENT_TYPES:
        raise ValueError(f"event_type must be one of {VALID_EVENT_TYPES}, got {event_type!r}")
    if not case_id.strip():
        raise ValueError("case_id cannot be empty.")
    if not hospital.strip():
        raise ValueError("hospital cannot be empty.")

    init_db(db_path)
    ts = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")

    with _connect(db_path) as conn:
        conn.execute(
            """
            INSERT INTO implant_events (timestamp, case_id, hospital, implant_size, event_type, notes)
            VALUES (?, ?, ?, ?, ?, ?);
            """,
            (ts, case_id.strip(), hospital.strip(), int(implant_size), normalized_type, notes.strip()),
        )

    return TrackingEvent(
        case_id=case_id.strip(),
        hospital=hospital.strip(),
        implant_size=int(implant_size),
        event_type=normalized_type,
        timestamp=ts,
        notes=notes.strip(),
    )


def get_events(
    db_path: str | Path,
    hospital: str | None = None,
    limit: int = 200,
) -> pd.DataFrame:
    """Fetch recent implant tracking events as a DataFrame."""
    init_db(db_path)
    with _connect(db_path) as conn:
        if hospital:
            query = """
                SELECT id, timestamp, case_id, hospital, implant_size, event_type, notes
                FROM implant_events
                WHERE hospital = ?
                ORDER BY id DESC
                LIMIT ?;
            """
            df = pd.read_sql_query(query, conn, params=(hospital, int(limit)))
        else:
            query = """
                SELECT id, timestamp, case_id, hospital, implant_size, event_type, notes
                FROM implant_events
                ORDER BY id DESC
                LIMIT ?;
            """
            df = pd.read_sql_query(query, conn, params=(int(limit),))
    return df


def generate_qr_image(payload: dict[str, Any]) -> Image.Image:
    """Generate a scannable PIL QR code image encoding a versioned tracking payload."""
    enriched = {"schema_version": SCHEMA_VERSION, **payload}
    encoded = json.dumps(enriched, separators=(",", ":"), sort_keys=True)
    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=8,
        border=3,
    )
    qr.add_data(encoded)
    qr.make(fit=True)
    return qr.make_image(fill_color="#0F172A", back_color="#FFFFFF").convert("RGB")


def rerun_kit_with_events(
    usage_df: pd.DataFrame,
    db_path: str | Path,
    hospital_name: str,
    catalog_df: pd.DataFrame,
    target_coverage: float = 0.95,
    margin: int = 1,
) -> tuple[KitRecommendation, int]:
    """Append live SQLite 'used' events to baseline hospital history and re-run kit optimization."""
    events_df = get_events(db_path, hospital=hospital_name, limit=5000)
    used_df = events_df[events_df["event_type"] == "used"] if not events_df.empty else pd.DataFrame()

    if used_df.empty:
        rec = recommend_hospital_kit(
            usage_df=usage_df,
            hospital_name=hospital_name,
            catalog_df=catalog_df,
            target_coverage=target_coverage,
            margin=margin,
        )
        return rec, 0

    live_rows = pd.DataFrame(
        {
            "case_id": used_df["case_id"].astype(str),
            "hospital": used_df["hospital"].astype(str),
            "size_id": used_df["implant_size"].astype(int),
            "is_synthetic": True,
        }
    )
    combined = pd.concat([usage_df[["case_id", "hospital", "size_id", "is_synthetic"]], live_rows], ignore_index=True)
    rec = recommend_hospital_kit(
        usage_df=combined,
        hospital_name=hospital_name,
        catalog_df=catalog_df,
        target_coverage=target_coverage,
        margin=margin,
    )
    return rec, int(len(live_rows))
