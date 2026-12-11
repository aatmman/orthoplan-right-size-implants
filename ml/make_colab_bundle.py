"""Pack everything the Colab walkthrough needs into dist/orthoplan_xray3d_colab.zip (root folder orthoplan_xray3d/).
Contents: pipeline code (ml/*.py, core/__init__.py + core/measure.py), the 4 ensemble checkpoints, the film->DRR translator,
measured results JSON, two held-out demo cases (DRRs + CT mask), the two clinical films, and the notebook.
The upstream architecture code is cloned at run time (GPL-3.0, not redistributed here)."""
import zipfile
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
import sys; sys.path.insert(0, str(ROOT))
from ml.xray_to_stl import DEFAULT_ENSEMBLE, CKPT_DIR

files = {}
for p in sorted((ROOT / 'ml').glob('*.py')): files[f'ml/{p.name}'] = p
for n in ('translator_femur.pt', 'accuracy_reference.json', 'results_single_models.json', 'results_ensemble.json', 'results_clinical_sim.json'):
    if (ROOT / 'ml' / n).exists(): files[f'ml/{n}'] = ROOT / 'ml' / n
files['core/__init__.py'] = ROOT / 'core/__init__.py'; files['core/measure.py'] = ROOT / 'core/measure.py'
for _, rel in DEFAULT_ENSEMBLE: files[f'experiment_log_dir/femur/{rel}'] = CKPT_DIR / rel
for cid in ('s0109_right', 's0095_left'): files[f'demo/{cid}_inp.npz'] = ROOT / f'ml/cache/{cid}_inp.npz'
files['demo/ap.png'] = ROOT / 'data/precomputed/clinical_xray_biplanar_femur_ap.png'
files['demo/lat.png'] = ROOT / 'data/precomputed/clinical_xray_biplanar_femur_lat.png'
files['03_xray_to_3d_colab_walkthrough.ipynb'] = ROOT / 'notebooks/03_xray_to_3d_colab_walkthrough.ipynb'
files['README.txt'] = None

readme = """OrthoPlan biplanar X-ray -> 3D femur: Colab bundle
Approximate, demo-grade. Decision-support prototype, not for clinical use. Needs BOTH an AP and a Lateral film.
1. Put this zip in Google Drive -> MyDrive/ (keep the name orthoplan_xray3d_colab.zip), or upload it when asked.
2. Open 03_xray_to_3d_colab_walkthrough.ipynb in Colab (File -> Upload notebook), Runtime -> Run all.
Checkpoints: NAAMII xrayto3D-benchmark (https://github.com/naamiinepal/xrayto3D-benchmark).
Demo cases: DRRs + femur masks derived from TotalSegmentator v1 test subjects (CC BY 4.0).
"""
out = ROOT / 'dist' / 'orthoplan_xray3d_colab.zip'; out.parent.mkdir(exist_ok=True)
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
    for arc, src in files.items():
        if src is None: z.writestr(f'orthoplan_xray3d/{arc}', readme)
        else: z.write(src, f'orthoplan_xray3d/{arc}')
print(out, f'{out.stat().st_size / 1e6:.1f} MB,', len(files), 'files')
