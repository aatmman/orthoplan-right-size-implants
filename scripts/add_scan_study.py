"""Put a CT/MRI result from ml/scan_to_3d.py into the app as a 3D templating study (hip: femur + pelvis).

The study is made through the app's own API (signed in as the surgeon), then the two STL files and their
measurements are attached in the LOCAL database (data/platform.db), the same way an X-ray build stores them.
Needs the local app running (scripts/run_local.sh, backend on port 4100).

    .venv-ml/bin/python scripts/add_scan_study.py mri_s0284 --modality mri --side left --label "DEMO-MRI-1"

Password comes from the OP_PASSWORD environment variable (demo default: the seeded demo password).
"""
import argparse
import json
import os
import sqlite3
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PRE = ROOT / "data/precomputed"


def call(url, body=None, token=None):
    req = urllib.request.Request(url, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Content-Type": "application/json", **({"Authorization": f"Bearer {token}"} if token else {})},
                                 method="POST" if body is not None else "GET")
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("case", help="case id prefix from scan_to_3d.py, e.g. mri_s0284")
    ap.add_argument("--modality", choices=["ct", "mri"], required=True)
    ap.add_argument("--side", choices=["left", "right"], default="left")
    ap.add_argument("--label", default=None)
    ap.add_argument("--api", default="http://127.0.0.1:4100/api/v1")
    ap.add_argument("--email", default="surgeon@metro.demo")
    a = ap.parse_args()

    parts = {}
    for p in ("femur", "pelvis"):
        cid = f"{a.case}_{p}"
        if (PRE / f"{cid}.json").exists():
            parts[p] = (cid, json.loads((PRE / f"{cid}.json").read_text()), (PRE / f"{cid}.stl").read_bytes())
    if "femur" not in parts:
        raise SystemExit(f"No {a.case}_femur in data/precomputed. Run ml/scan_to_3d.py first.")

    token = call(f"{a.api}/auth/login", {"email": a.email, "password": os.environ.get("OP_PASSWORD", "Demo@1234")})["token"]
    label = a.label or f"{a.modality.upper()} {a.case}"
    case = call(f"{a.api}/patients", {"kind": "study", "patient_ref": label, "anatomy": "hip", "side": a.side}, token)["case"]

    t = time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime())
    recon = {"made_at": t, "scan_modality": a.modality,
             "source": f"TotalSegmentator on a {a.modality.upper()} scan (ml/scan_to_3d.py)"}
    db = sqlite3.connect(ROOT / "data/platform.db")
    for p, (cid, meta, stl) in parts.items():
        db.execute("INSERT OR REPLACE INTO case_files (case_id, name, mime, data, created_at) VALUES (?,?,?,?,?)",
                   (case["id"], f"{cid}.stl", "model/stl", stl, t))
        recon[p] = {"case_id": cid, "meta": meta, "files": [f"{cid}.stl"], "seconds": meta.get("reconstruction_qa", {}).get("segmentation_seconds")}
    imaging = json.loads(db.execute("SELECT imaging_json FROM patient_cases WHERE id = ?", (case["id"],)).fetchone()[0] or "{}")
    imaging["recon"] = recon
    db.execute("UPDATE patient_cases SET imaging_json = ?, updated_at = ? WHERE id = ?", (json.dumps(imaging), t, case["id"]))
    db.commit()
    print(f"Made study {case['id']} ({label}) with {', '.join(parts)} from the {a.modality.upper()} scan.")


if __name__ == "__main__":
    main()
