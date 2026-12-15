"""Assemble the model-server folder at dist/model-service (git-ignored), ready to copy to the server.

Copies only the code and model weights the service needs. NAAMII checkpoints are slimmed to their weights
(optimizer state removed), keeping their file names because the hip code picks models by name.

Run: .venv-ml/bin/python deploy/model-service/build_bundle.py
"""
import json
import shutil
import sys
from pathlib import Path

import torch

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
OUT = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOT / "dist" / "model-service"
sys.path.insert(0, str(ROOT))

ML_FILES = ["__init__.py", "xray_to_stl.py", "real_xray.py", "preprocess.py", "shaft.py", "xrayto3d_models.py",
            "train_translator.py", "sim_clinical.py", "drr.py", "hip_real.py", "knee_real.py", "knee_train.py",
            "knee_eval.py", "metrics.py", "make_knee_case.py", "implant_landmarks.py",
            "hip_layout.json", "results_hip.json", "results_knee.json", "accuracy_reference.json",
            "translator_femur.pt", "translator_hip.pt", "models/knee_attunet_96.pt",
            "xray_classifier.py", "models/xray_view_classifier.pt"]
DATA_FILES = ["data/orthovasive/knee_femoral.csv", "data/orthovasive/knee_tibial.csv",
              "data/orthovasive/knee_compatibility_ouro.csv", "data/orthovasive/nppa_knee_ceiling_prices.csv"]


def slim(src: Path, dst: Path):
    ck = torch.load(src, map_location="cpu", weights_only=False)
    sd = ck["state_dict"] if "state_dict" in ck else ck
    dst.parent.mkdir(parents=True, exist_ok=True)
    torch.save({"state_dict": {k: v.float().contiguous() for k, v in sd.items()}}, dst)


def main():
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)
    for f in ("app.py", "Dockerfile", "requirements.txt", "README.md", "docker-compose.yml", "Caddyfile", "setup_server.sh"):
        shutil.copy2(HERE / f, OUT / f)
    for f in ML_FILES:
        dst = OUT / "ml" / f
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(ROOT / "ml" / f, dst)
    for f in DATA_FILES:
        dst = OUT / f
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(ROOT / f, dst)
    shutil.copytree(ROOT / "core", OUT / "core", ignore=shutil.ignore_patterns("__pycache__", "api.py", "tracking.py"))
    up = ROOT / "ml/third_party/xrayto3D-benchmark"
    for sub in ("XrayTo3DShape/architectures", "XrayTo3DShape/utils"):
        shutil.copytree(up / sub, OUT / "ml/third_party/xrayto3D-benchmark" / sub, ignore=shutil.ignore_patterns("__pycache__"))
    shutil.copy2(up / "LICENSE", OUT / "ml/third_party/xrayto3D-benchmark/LICENSE")
    (OUT / "ml/third_party/xrayto3D-benchmark/XrayTo3DShape/__init__.py").write_text("")

    from ml import xray_to_stl as XS, hip_real as H
    for _, rel in XS.DEFAULT_ENSEMBLE:
        slim(XS.CKPT_DIR / rel, OUT / "experiment_log_dir/femur" / rel)
    for _, path, _ in H.default_ensemble():
        slim(path, OUT / "experiment_log_dir/hip" / path.relative_to(H.CKPT_DIR))

    demo = lambda c: json.loads((ROOT / "data/precomputed" / f"{c}.json").read_text())
    refs = {"femur": demo("clinical_xray_biplanar_femur")["accuracy_reference"],
            "pelvis": demo("sim_xray_biplanar_pelvis")["accuracy_reference"],
            "knee_films": json.loads((ROOT / "ml/results_knee_films.json").read_text())["summary"]}
    (OUT / "refs.json").write_text(json.dumps(refs, indent=1))
    total = sum(p.stat().st_size for p in OUT.rglob("*") if p.is_file())
    (OUT / "setup_server.sh").chmod(0o755)
    print(f"built {OUT}  ({total / 1e6:.0f} MB)")


if __name__ == "__main__":
    main()
