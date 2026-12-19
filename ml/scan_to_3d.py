"""CT or MRI scan (NIfTI) -> 3D femur + pelvis, in the same bundle format as the X-ray builds.

Step 1 finds the bones with TotalSegmentator (CT: task "total", MRI: task "total_mr"). It runs from its own
Python folder (.venv-seg) so the X-ray models' packages are never touched. Step 2 turns the masks into meshes in
the scanner's RAS millimetres. Step 3 measures them and finds the implant landmarks (core.measure,
ml/implant_landmarks), exactly like an X-ray build.

    .venv-ml/bin/python ml/scan_to_3d.py SCAN.nii.gz --modality mri --side left --case-id mri_demo_s0284 \
        [--truth DIR_WITH_femur_left.nii.gz...] [--out data/precomputed frontend/public/demo-data]

--truth gives hand-made bone masks for the same scan; the script then reports Dice against them.
Approximate, demo-grade. Decision-support prototype, not for clinical use.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
import time
from dataclasses import asdict
from pathlib import Path

import nibabel as nib
import numpy as np
import trimesh
from scipy import ndimage as ndi
from skimage.measure import marching_cubes

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
SEG_PY = ROOT / ".venv-seg/bin/python"
ROIS = ["femur_left", "femur_right", "hip_left", "hip_right"]
LABELS = ["approximate, demo-grade", "Decision-support prototype, not for clinical use"]


def segment(scan: Path, modality: str, out: Path, device: str = "cpu") -> float:
    """Run TotalSegmentator in its own venv; writes one mask per bone into out/. Returns seconds."""
    if not SEG_PY.exists():
        raise SystemExit("TotalSegmentator is not installed: create .venv-seg (see docs) first.")
    task = "total" if modality == "ct" else "total_mr"
    code = ("import sys; from totalsegmentator.python_api import totalsegmentator as t; "
            f"t(sys.argv[1], sys.argv[2], task='{task}', roi_subset={ROIS!r}, device='{device}', quiet=True)")
    t0 = time.time()
    subprocess.run([str(SEG_PY), "-c", code, str(scan), str(out)], check=True)
    return time.time() - t0


def load_mask(d: Path, names):
    m, aff = None, None
    for n in names:
        p = d / f"{n}.nii.gz"
        if not p.exists():
            continue
        img = nib.load(str(p))
        a = np.asarray(img.dataobj) > 0
        m = a if m is None else (m | a)
        aff = img.affine
    return m, aff


def to_mesh(mask: np.ndarray, affine: np.ndarray, smooth: int = 10) -> trimesh.Trimesh:
    cc, n = ndi.label(mask)
    if n > 1:  # drop specks; keep every big piece (left and right hip bones are separate pieces)
        sizes = np.asarray(ndi.sum(mask, cc, range(1, n + 1)))
        mask = np.isin(cc, 1 + np.flatnonzero(sizes >= 0.2 * sizes.max()))
    mask = ndi.binary_fill_holes(mask)
    # Resample to ~1 mm cubes and blur slightly before the surface is cut: thick slices (3-5 mm MRI) otherwise give
    # a stair-stepped bone. The blur (sigma 1 mm) keeps the bone's size: the surface is cut at the 50% level.
    spacing = np.linalg.norm(affine[:3, :3], axis=0)
    zoom = spacing / 1.0
    vol = ndi.zoom(np.pad(mask, 2).astype(np.float32), zoom, order=1)
    vol = ndi.gaussian_filter(vol, 1.0)
    v, f, _, _ = marching_cubes(vol, 0.5)
    v = nib.affines.apply_affine(affine, v / zoom - 2)              # voxel -> scanner RAS mm
    m = trimesh.Trimesh(v, f, process=True)
    if np.linalg.det(affine[:3, :3]) < 0:                           # mirrored voxel grid flips the faces
        m.invert()
    trimesh.smoothing.filter_taubin(m, iterations=smooth)
    if len(m.faces) > 120_000:  # keep the file small for the browser
        m = m.simplify_quadric_decimation(face_count=120_000)
    m.fix_normals()
    return m


def dice(a, b):
    return float(2 * (a & b).sum() / (a.sum() + b.sum() + 1e-8))


def export(mesh: trimesh.Trimesh, out_dirs, case_id, meta):
    m = mesh.copy()
    m.vertices -= [m.centroid[0], m.centroid[1], m.bounds[0, 2]]  # same origin rule as the X-ray builds
    first = Path(out_dirs[0]); first.mkdir(parents=True, exist_ok=True)
    stl = first / f"{case_id}.stl"
    m.export(stl)
    meta.update({"case_id": case_id, "extents_mm": [round(float(e), 1) for e in m.extents],
                 "watertight": bool(m.is_watertight), "faces": int(len(m.faces)),
                 "sha256": hashlib.sha256(stl.read_bytes()).hexdigest()})
    (first / f"{case_id}.json").write_text(json.dumps(meta, indent=2))
    return stl


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("scan", type=Path)
    ap.add_argument("--modality", choices=["ct", "mri"], required=True)
    ap.add_argument("--side", choices=["left", "right"], default="left", help="which femur to plan")
    ap.add_argument("--case-id", required=True)
    ap.add_argument("--masks", type=Path, help="use these bone masks instead of running TotalSegmentator")
    ap.add_argument("--truth", type=Path, help="hand-made masks for this scan, to report Dice")
    ap.add_argument("--device", default="cpu")
    ap.add_argument("--out", nargs="+", default=[str(ROOT / "data/precomputed"), str(ROOT / "frontend/public/demo-data")])
    a = ap.parse_args()

    work = Path(tempfile.mkdtemp(prefix="scan3d_"))
    seconds = None
    if a.masks:
        seg_dir, source = a.masks, "given masks"
    else:
        seg_dir = work / "seg"
        seconds = segment(a.scan, a.modality, seg_dir, a.device)
        source = f"TotalSegmentator ({'total' if a.modality == 'ct' else 'total_mr'})"

    femur, aff = load_mask(seg_dir, [f"femur_{a.side}"])
    pelvis, aff_p = load_mask(seg_dir, ["hip_left", "hip_right"])
    if femur is None or not femur.any():
        raise SystemExit(f"No {a.side} femur found in the scan.")

    qa = {"segmentation": source, "segmentation_seconds": round(seconds, 1) if seconds else None}
    zooms = [round(float(z), 2) for z in nib.load(str(a.scan)).header.get_zooms()[:3]]
    qa["voxel_mm"] = zooms
    if a.truth:
        for name, pred, names in (("femur", femur, [f"femur_{a.side}"]), ("pelvis", pelvis, ["hip_left", "hip_right"])):
            t, _ = load_mask(a.truth, names)
            if t is not None and pred is not None and t.any():
                qa[f"{name}_dice_vs_hand_masks"] = round(dice(pred, t), 4)

    common = {"schema_version": "1.0", "modality": a.modality, "source_views": ["3D scan"],
              "model_name": source, "units": "mm",
              "coordinate_frame": "RAS (x=Right, y=Anterior, z=Superior), z=0 at the most inferior vertex",
              "is_synthetic": False, "fallback_mode": False, "side": a.side, "labels": LABELS,
              "reconstruction_qa": qa,
              "notes": "Approximate, demo-grade. Decision-support prototype, not for clinical use. "
                       f"3D bones segmented from a {a.modality.upper()} scan; no X-ray step."}

    from core.measure import FemurHipMeasurer, load_mesh
    from ml import implant_landmarks as L
    fid, pid = f"{a.case_id}_femur", f"{a.case_id}_pelvis"
    stl = export(to_mesh(femur, aff), a.out, fid, {**common, "anatomy": "hip_femur"})
    mesh, q = load_mesh(stl)
    fm = json.loads((Path(a.out[0]) / f"{fid}.json").read_text())
    fm["measurements"] = asdict(FemurHipMeasurer().measure(mesh, q))
    (Path(a.out[0]) / f"{fid}.json").write_text(json.dumps(fm, indent=2))
    fm["auto_align"] = L.femur_hip(fid, base=Path(a.out[0]))[1]
    (Path(a.out[0]) / f"{fid}.json").write_text(json.dumps(fm, indent=2))
    out = {"femur": fm}
    if pelvis is not None and pelvis.any():
        export(to_mesh(pelvis, aff_p), a.out, pid, {**common, "anatomy": "pelvis"})
        pm = json.loads((Path(a.out[0]) / f"{pid}.json").read_text())
        try:
            pm["auto_align"] = L.pelvis(pid, base=Path(a.out[0]))[1]
        except Exception as e:  # a pelvis cut off by the scan's field of view
            pm["auto_align_error"] = str(e)
        (Path(a.out[0]) / f"{pid}.json").write_text(json.dumps(pm, indent=2))
        out["pelvis"] = pm
    for d in a.out[1:]:
        Path(d).mkdir(parents=True, exist_ok=True)
        for cid in [fid] + ([pid] if "pelvis" in out else []):
            for ext in ("stl", "json"):
                shutil.copy(Path(a.out[0]) / f"{cid}.{ext}", Path(d) / f"{cid}.{ext}")
    m = fm["measurements"]
    print(json.dumps({"qa": qa, "head_diameter_mm": m.get("head_diameter_mm"), "neck_shaft_angle_deg": m.get("neck_shaft_angle_deg"),
                      "canal_width_mm": m.get("canal_width_mm"), "femur_extents_mm": fm["extents_mm"],
                      "pelvis_extents_mm": out.get("pelvis", {}).get("extents_mm")}, indent=1))


if __name__ == "__main__":
    main()
