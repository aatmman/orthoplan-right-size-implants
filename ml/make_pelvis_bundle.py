"""Pack dist/orthoplan_pelvis_colab.zip (root folder orthoplan_pelvis/) for notebooks/04_xray_to_3d_pelvis_walkthrough.ipynb.
Checkpoints are stored as weights only (optimizer state dropped; the weights are bit-identical), which shrinks SwinUNETR
from 719 MB to ~250 MB. Demo: one held-out test pelvis (DRRs + CT mask) and a simulated AP + lateral pelvis film pair of it."""
import io, sys, zipfile, subprocess
from pathlib import Path
import torch
ROOT = Path(__file__).resolve().parents[1]; sys.path.insert(0, str(ROOT))
from ml import hip_real as H

DEMO = ROOT / 'ml/out/hip_demo'
if not (DEMO / 'hip_sim_films.json').exists():
    sid = H.json.loads((ROOT / 'ml/results_hip_films.json').read_text())['demo_subject']
    subprocess.run([sys.executable, str(ROOT / 'ml/eval_hip_films.py'), 'export', sid, str(DEMO)], check=True)

files = {f'ml/{p.name}': p for p in sorted((ROOT / 'ml').glob('*.py'))}
for n in ('translator_hip.pt', 'hip_layout.json', 'results_hip.json', 'results_hip_clinical_sim.json', 'results_hip_films.json'):
    files[f'ml/{n}'] = ROOT / 'ml' / n
files['core/__init__.py'] = ROOT / 'core/__init__.py'
for p in DEMO.iterdir(): files[f'demo/{p.name}'] = p
files['04_xray_to_3d_pelvis_walkthrough.ipynb'] = ROOT / 'notebooks/04_xray_to_3d_pelvis_walkthrough.ipynb'
readme = """OrthoPlan biplanar X-ray -> 3D pelvis: Colab bundle
Approximate, demo-grade. Decision-support prototype, not for clinical use. Needs BOTH an AP pelvis and a lateral pelvis film.
1. Put this zip in Google Drive -> MyDrive/ (keep the name orthoplan_pelvis_colab.zip), or upload it when asked.
2. Open 04_xray_to_3d_pelvis_walkthrough.ipynb in Colab (File -> Upload notebook), Runtime -> Run all.
Checkpoints: NAAMII xrayto3D-benchmark hip models (https://github.com/naamiinepal/xrayto3D-benchmark), weights only.
Demo case: derived from a TotalSegmentator v1 test subject (CC BY 4.0); the films are simulated from its CT.
"""
out = ROOT / 'dist/orthoplan_pelvis_colab.zip'; out.parent.mkdir(exist_ok=True)
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
    for arc, src in files.items(): z.write(src, f'orthoplan_pelvis/{arc}')
    z.writestr('orthoplan_pelvis/README.txt', readme)
    for name, path, tag in H.default_ensemble():
        ck = torch.load(str(path), map_location='cpu', weights_only=False)
        buf = io.BytesIO(); torch.save({'state_dict': ck['state_dict'] if 'state_dict' in ck else ck}, buf)
        z.writestr(f'orthoplan_pelvis/experiment_log_dir/hip/{Path(path).relative_to(H.CKPT_DIR)}', buf.getvalue())
print(out, f'{out.stat().st_size / 1e6:.1f} MB')
