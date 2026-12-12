"""Python FastAPI Geometry & Optimization Microservice wrapping /core."""

from __future__ import annotations

import base64
import json
from dataclasses import asdict
from pathlib import Path
from typing import Any

import numpy as np
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from core import BIPLANAR_REQUIREMENT_NOTICE, CLINICAL_DISCLAIMER
from core.kit import load_hospital_usage, recommend_hospital_kit
from core.measure import FemurHipMeasurer, FemurMeasurements, load_mesh
from core.simulate import SimulationParams, simulate_implant_fit
from core.sizing import load_catalog, predict_implant_size

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = PROJECT_ROOT / "data"
PRECOMPUTED_DIR = DATA_DIR / "precomputed"
CATALOG_PATH = DATA_DIR / "implant_catalog.csv"
USAGE_PATH = DATA_DIR / "hospital_usage.csv"

app = FastAPI(title="Right-Size Implant Kits — Geometry & Simulation Service", version="2.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class SimulateRequest(BaseModel):
    case_id: str | None = None
    stl_base64: str | None = None
    size_id: int
    varus_valgus_deg: float = 0.0
    anteversion_deg: float = 12.0
    seating_offset_mm: float = 0.0
    osteotomy_height_mm: float = 0.0
    neck_offset_mode: str = "standard"


class KitOptimizeRequest(BaseModel):
    hospital: str
    target_coverage: float = 0.95
    margin: int = 1
    extra_used_sizes: list[int] = []


def _load_case_bytes(case_id: str) -> tuple[bytes, dict[str, Any]]:
    meta_path = PRECOMPUTED_DIR / f"{case_id}.json"
    stl_path = PRECOMPUTED_DIR / f"{case_id}.stl"
    if not stl_path.exists() or not meta_path.exists():
        raise HTTPException(status_code=404, detail=f"Precomputed case '{case_id}' not found.")
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    return stl_path.read_bytes(), meta


def _serialize_mesh_and_measure(stl_bytes: bytes) -> tuple[dict[str, Any], Any, FemurMeasurements]:
    mesh, quality = load_mesh(stl_bytes, file_type="stl")
    measurements = FemurHipMeasurer().measure(mesh, quality)
    return (
        {
            "vertices": np.round(mesh.vertices, 3).tolist(),
            "faces": mesh.faces.astype(int).tolist(),
            "bounds": np.round(mesh.bounds, 2).tolist(),
        },
        mesh,
        measurements,
    )


@app.get("/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": "python-geometry-simulation",
        "disclaimer": CLINICAL_DISCLAIMER,
        "biplanar_notice": BIPLANAR_REQUIREMENT_NOTICE,
    }


@app.get("/cases")
def list_cases() -> dict[str, Any]:
    cases: list[dict[str, Any]] = []
    for jpath in sorted(PRECOMPUTED_DIR.glob("*.json")):
        meta = json.loads(jpath.read_text(encoding="utf-8"))
        cid = meta.get("case_id", jpath.stem)
        if meta.get("anatomy") in ("pelvis", "knee"):
            continue  # femur-stem workstation cases only; pelvis/knee are served as files to their own planners
        if (PRECOMPUTED_DIR / f"{cid}.stl").exists():
            meta["has_ap_preview"] = (PRECOMPUTED_DIR / "sample_xray_ap.png").exists() and meta.get("modality") == "biplanar_xray"
            cases.append(meta)
    # Prioritize biplanar_xray sample first
    cases.sort(key=lambda c: (0 if c.get("modality") == "biplanar_xray" else 1, c.get("case_id", "")))
    return {"cases": cases}


@app.get("/cases/{case_id}/bundle")
def get_case_bundle(case_id: str) -> dict[str, Any]:
    stl_bytes, meta = _load_case_bytes(case_id)
    meta["has_ap_preview"] = (PRECOMPUTED_DIR / "sample_xray_ap.png").exists() and meta.get("modality") == "biplanar_xray"
    mesh_payload, _, measurements = _serialize_mesh_and_measure(stl_bytes)
    catalog_df = load_catalog(CATALOG_PATH)
    prediction = predict_implant_size(measurements, catalog_df, margin=1)
    return {
        "meta": meta,
        "mesh": mesh_payload,
        "measurements": asdict(measurements),
        "prediction": asdict(prediction),
    }


@app.post("/upload-stl")
async def upload_stl_bundle(file: UploadFile = File(...)) -> dict[str, Any]:
    if not file.filename or not file.filename.lower().endswith(".stl"):
        raise HTTPException(status_code=400, detail="Only .stl 3D mesh files are supported.")
    stl_bytes = await file.read()
    if not stl_bytes:
        raise HTTPException(status_code=400, detail="Uploaded STL file is empty.")
    mesh_payload, _, measurements = _serialize_mesh_and_measure(stl_bytes)
    catalog_df = load_catalog(CATALOG_PATH)
    prediction = predict_implant_size(measurements, catalog_df, margin=1)
    return {
        "meta": {
            "schema_version": "1.0",
            "case_id": Path(file.filename).stem,
            "anatomy": "hip_femur",
            "modality": "uploaded_stl",
            "source_views": ["3D_mesh"],
            "model_name": "Uploaded Precomputed Mesh",
            "units": "mm",
            "is_synthetic": False,
        },
        "mesh": mesh_payload,
        "measurements": asdict(measurements),
        "prediction": asdict(prediction),
    }


@app.get("/catalog")
def get_catalog() -> dict[str, Any]:
    df = load_catalog(CATALOG_PATH)
    return {"catalog": df.to_dict(orient="records")}


@app.post("/simulate")
def run_simulation(req: SimulateRequest) -> dict[str, Any]:
    if req.stl_base64:
        stl_bytes = base64.b64decode(req.stl_base64)
    elif req.case_id:
        stl_bytes, _ = _load_case_bytes(req.case_id)
    else:
        raise HTTPException(status_code=400, detail="Provide case_id or stl_base64.")

    _, mesh, measurements = _serialize_mesh_and_measure(stl_bytes)
    catalog_df = load_catalog(CATALOG_PATH)
    row_df = catalog_df[catalog_df["size_id"] == int(req.size_id)]
    if row_df.empty:
        raise HTTPException(status_code=404, detail=f"Implant size_id={req.size_id} not found.")
    catalog_row = row_df.iloc[0].to_dict()

    sim_result = simulate_implant_fit(
        mesh=mesh,
        measurements=measurements,
        catalog_row=catalog_row,
        params=SimulationParams(
            size_id=req.size_id,
            varus_valgus_deg=req.varus_valgus_deg,
            anteversion_deg=req.anteversion_deg,
            seating_offset_mm=req.seating_offset_mm,
            osteotomy_height_mm=req.osteotomy_height_mm,
            neck_offset_mode=req.neck_offset_mode,
        ),
    )
    return {"simulation": asdict(sim_result)}


@app.get("/hospitals")
def list_hospitals() -> dict[str, Any]:
    df = load_hospital_usage(USAGE_PATH)
    return {"hospitals": sorted(df["hospital"].unique().tolist())}


@app.post("/kits/optimize")
def optimize_kit(req: KitOptimizeRequest) -> dict[str, Any]:
    catalog_df = load_catalog(CATALOG_PATH)
    usage_df = load_hospital_usage(USAGE_PATH)
    if req.extra_used_sizes:
        import pandas as pd

        live_rows = pd.DataFrame(
            {
                "case_id": [f"LIVE-{i}" for i in range(len(req.extra_used_sizes))],
                "hospital": [req.hospital] * len(req.extra_used_sizes),
                "size_id": [int(s) for s in req.extra_used_sizes],
                "is_synthetic": [True] * len(req.extra_used_sizes),
            }
        )
        usage_df = pd.concat([usage_df, live_rows], ignore_index=True)

    rec = recommend_hospital_kit(
        usage_df=usage_df,
        hospital_name=req.hospital,
        catalog_df=catalog_df,
        target_coverage=req.target_coverage,
        margin=req.margin,
    )
    return {"recommendation": asdict(rec), "live_events_incorporated": len(req.extra_used_sizes)}
