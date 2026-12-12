"""OrthoPlan X-ray to 3D service (Hugging Face Space).

Takes a front (AP) and a side (lateral) X-ray of the same patient plus a few marks made by the user, and returns
the 3D bone as STL files with the measurements and landmarks the OrthoPlan planners use.

    femur   NAAMII xrayto3D ensemble (4 models) + film->DRR translator.   Marks: femoral head circle on each film.
    pelvis  NAAMII xrayto3D hip ensemble (4 models) + translator.        Marks: both femoral heads (AP), one (lateral).
    knee    AttentionUnet trained on VSD knees (non-commercial licence).  Marks: joint-line centre on each film,
                                                                         condyle edges on the AP (for scale).

Both films are always required: one X-ray cannot give a 3D shape.
Approximate, demo-grade. Decision-support prototype, not for clinical use.
"""
from __future__ import annotations

import base64
import json
import os
import sys
import tempfile
import threading
import time
import traceback
from dataclasses import asdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
os.environ.setdefault("XRAYTO3D_REPO", str(ROOT / "ml" / "third_party" / "xrayto3D-benchmark"))

import torch  # noqa: E402
from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile  # noqa: E402

torch.set_num_threads(max(1, os.cpu_count() or 1))
API_KEY = os.environ.get("SPACE_API_KEY", "")
REFS = json.loads((ROOT / "refs.json").read_text())
LOCK = threading.Lock()          # one reconstruction at a time: the free CPU has 2 cores

app = FastAPI(title="OrthoPlan X-ray to 3D", version="1.0")
DISCLAIMER = "Approximate, demo-grade. Decision-support prototype, not for clinical use."
BIPLANAR = "3D needs two X-rays of the same patient: a front (AP) and a side (lateral) view."


def _nums(text: str | None, n: int, what: str):
    if text is None or text == "":
        raise HTTPException(400, f"Missing marks: {what}.")
    try:
        v = [float(x) for x in str(text).replace(";", ",").split(",")]
    except ValueError:
        raise HTTPException(400, f"Marks for {what} must be numbers.")
    if len(v) != n:
        raise HTTPException(400, f"{what}: expected {n} numbers, got {len(v)}.")
    return v


def _opt(x):
    try:
        return float(x) if x not in (None, "", "null") else None
    except ValueError:
        raise HTTPException(400, "Pixel spacing must be a number (mm per pixel).")


def _clean(x):
    """JSON cannot hold NaN/inf: a measurement that failed becomes null ("not measured")."""
    if isinstance(x, float):
        return x if x == x and abs(x) != float("inf") else None
    if isinstance(x, dict):
        return {k: _clean(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [_clean(v) for v in x]
    if hasattr(x, "item") and getattr(x, "ndim", 1) == 0:
        return _clean(x.item())
    return x


def _files(out_dir: Path, names):
    return {n: base64.b64encode((out_dir / n).read_bytes()).decode() for n in names if (out_dir / n).exists()}


@app.get("/")
def root():
    return {"service": "OrthoPlan X-ray to 3D", "status": "ok", "endpoints": ["/health", "POST /reconstruct"],
            "notice": BIPLANAR, "disclaimer": DISCLAIMER}


@app.get("/health")
def health():
    return {"status": "ok", "kinds": ["femur", "pelvis", "knee"], "busy": LOCK.locked(),
            "threads": torch.get_num_threads(), "notice": BIPLANAR, "disclaimer": DISCLAIMER}


@app.post("/reconstruct")
async def reconstruct(
    kind: str = Form(...),
    ap: UploadFile = File(...),
    lat: UploadFile = File(...),
    marks: str = Form("{}"),
    side: str = Form("left"),
    case_id: str = Form("recon"),
    ap_mm_px: str = Form(""),
    lat_mm_px: str = Form(""),
    x_api_key: str | None = Header(default=None),
):
    if API_KEY and x_api_key != API_KEY:
        raise HTTPException(401, "Wrong or missing API key.")
    kind = kind.lower()
    if kind not in ("femur", "pelvis", "knee"):
        raise HTTPException(400, "kind must be femur, pelvis or knee.")
    if side not in ("left", "right"):
        raise HTTPException(400, "side must be left or right.")
    try:
        mk = json.loads(marks or "{}")
    except json.JSONDecodeError:
        raise HTTPException(400, "marks must be JSON.")
    case_id = "".join(ch for ch in case_id if ch.isalnum() or ch in "-_")[:60] or "recon"
    s_ap, s_lat = _opt(ap_mm_px), _opt(lat_mm_px)

    with tempfile.TemporaryDirectory() as td:
        td = Path(td)
        ap_path, lat_path = td / "in_ap.png", td / "in_lat.png"
        for up, dst in ((ap, ap_path), (lat, lat_path)):
            data = await up.read()
            if not data:
                raise HTTPException(400, "Both X-ray files are required (front and side).")
            if len(data) > 15_000_000:
                raise HTTPException(413, "X-ray file too large (max 15 MB).")
            from PIL import Image
            import io
            try:
                Image.open(io.BytesIO(data)).convert("L").save(dst)
            except Exception:
                raise HTTPException(400, "Could not read an X-ray image. Use PNG or JPG.")
        out = td / "out"
        t0 = time.time()
        if not LOCK.acquire(timeout=240):
            raise HTTPException(503, "The 3D service is busy. Try again in a minute.")
        try:
            if kind == "femur":
                result = _femur(ap_path, lat_path, mk, side, case_id, s_ap, s_lat, out)
            elif kind == "pelvis":
                result = _pelvis(ap_path, lat_path, mk, case_id, s_ap, s_lat, out)
            else:
                result = _knee(ap_path, lat_path, mk, side, case_id, s_ap, s_lat, out)
        except HTTPException:
            raise
        except (ValueError, RuntimeError, AssertionError) as e:
            traceback.print_exc()
            raise HTTPException(422, f"Could not build 3D from these films: {e}")
        finally:
            LOCK.release()
        result["meta"] = _clean(result["meta"])
        result["seconds"] = round(time.time() - t0, 1)
        result["notice"], result["disclaimer"] = BIPLANAR, DISCLAIMER
        return result


def _femur(ap_path, lat_path, mk, side, case_id, s_ap, s_lat, out):
    from core.measure import FemurHipMeasurer, load_mesh
    from ml import implant_landmarks as L
    from ml import xray_to_stl as XS
    aph = _nums(mk.get("ap_head"), 3, "femoral head on the front film (x, y, radius)")
    lth = _nums(mk.get("lat_head"), 3, "femoral head on the side film (x, y, radius)")
    res = XS.reconstruct(str(ap_path), str(lat_path), tuple(aph), tuple(lth), side=side, ap_mm_px=s_ap, lat_mm_px=s_lat)
    stl, meta = XS.export(res, out, case_id, REFS.get("femur"), None, None)
    mesh, q = load_mesh(stl)
    meta["measurements"] = asdict(FemurHipMeasurer().measure(mesh, q))
    (out / f"{case_id}.json").write_text(json.dumps(meta))
    meta["auto_align"] = L.femur_hip(case_id, base=out)[1]
    meta["input_note"] = "uploaded front + side films (femur model)"
    m = meta["measurements"]
    # Adult ranges (femoral head 36-58 mm, canal 8-24 mm). Outside them the 3D is not trustworthy: say so, don't hide it.
    checks = [("head_diameter_mm", 36, 58, "femoral head size"), ("canal_width_mm", 8, 24, "canal width")]
    meta["plausibility_warnings"] = [
        f"{label} {m.get(k):.1f} mm is outside the usual adult range ({lo}-{hi} mm); check the head marks and use films centred on the hip."
        for k, lo, hi, label in checks if isinstance(m.get(k), (int, float)) and not lo <= m[k] <= hi]
    return {"kind": "femur", "case_id": case_id, "meta": meta, "files": _files(out, [f"{case_id}.stl"])}


def _pelvis(ap_path, lat_path, mk, case_id, s_ap, s_lat, out):
    from ml import hip_real as H
    from ml import implant_landmarks as L
    r = _nums(mk.get("ap_head_right"), 3, "patient's RIGHT femoral head on the front film (x, y, radius)")
    l = _nums(mk.get("ap_head_left"), 3, "patient's LEFT femoral head on the front film (x, y, radius)")
    lt = _nums(mk.get("lat_head"), 3, "femoral head on the side film (x, y, radius)")
    res = H.reconstruct(str(ap_path), str(lat_path), (tuple(r), tuple(l)), tuple(lt), ap_mm_px=s_ap, lat_mm_px=s_lat)
    stl, meta = H.export(res, out, case_id, REFS.get("pelvis"), None, None)
    meta["auto_align"] = L.pelvis(case_id, base=out)[1]
    meta["input_note"] = "uploaded front + side pelvis films"
    meta["labels"] = ["approximate, demo-grade", "Decision-support prototype, not for clinical use"]
    return {"kind": "pelvis", "case_id": case_id, "meta": meta, "files": _files(out, [f"{case_id}.stl"])}


def _knee(ap_path, lat_path, mk, side, case_id, s_ap, s_lat, out):
    from ml import implant_landmarks as L
    from ml import knee_real as K
    from ml.make_knee_case import build_bundle
    apj = _nums(mk.get("ap_joint"), 2, "joint-line centre on the front film (x, y)")
    ltj = _nums(mk.get("lat_joint"), 2, "joint-line centre on the side film (x, y)")
    cond = mk.get("ap_condyles")
    cond = _nums(cond, 4, "condyle edges on the front film (x1, y1, x2, y2)") if cond not in (None, "") else None
    if cond is None and not s_ap:
        raise HTTPException(400, "Mark the two condyle edges on the front film, or give the pixel spacing.")
    r = K.reconstruct(str(ap_path), str(lat_path), tuple(apj), tuple(ltj), side=side,
                      ap_condyles=((cond[0], cond[1]), (cond[2], cond[3])) if cond else None,
                      ap_mm_px=s_ap, lat_mm_px=s_lat, ap_mirrored=bool(mk.get("ap_mirrored")))
    meta = build_bundle(r["labels"], r["ap_net"], r["lat_net"], case_id, side, [out],
                        input_note="uploaded front + side knee films (knee model; trained on simulated films only)",
                        is_synthetic=False, qa=r["qa"])
    meta["accuracy_reference"] = {**meta.get("accuracy_reference", {}), "simulated_films_end_to_end": REFS.get("knee_films")}
    (out / f"{case_id}.json").write_text(json.dumps(meta))
    meta["auto_align"] = L.knee(case_id, base=out)[1]
    names = [f"{case_id}_{n}.stl" for n in ("femur", "tibia", "patella")]
    return {"kind": "knee", "case_id": case_id, "meta": meta, "files": _files(out, names)}
