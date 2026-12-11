"""Regenerate notebooks/02_xray_biplanar_inference.ipynb from the measured results (no hand-typed numbers)."""
import json
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
ref = json.loads((ROOT / 'ml/accuracy_reference.json').read_text())

def md(s): return {'cell_type': 'markdown', 'metadata': {}, 'source': s.strip('\n').splitlines(True)}
def code(s): return {'cell_type': 'code', 'metadata': {}, 'execution_count': None, 'outputs': [], 'source': s.strip('\n').splitlines(True)}

d, c = ref['drr_heldout'], ref['clinical_sim_heldout']
single = '\n'.join(f"| {k} | {v['dice']:.2f} | {v['hd95_mm']:.2f} | {v['asd_mm']:.2f} |" for k, v in d['single_models'].items())
cells = [
md(f"""
# 02 - Biplanar X-ray (AP + Lateral) -> 3D proximal femur STL

**OrthoPlan / Right-Size Implant Kits.** Approximate, demo-grade. Decision-support prototype, not for clinical use.
Two radiographs (AP **and** Lateral) are required. A single view cannot give a 3D shape.

### What this pipeline does
1. **Exact checkpoint loading.** The upstream `XrayTo3DShape` architectures are loaded directly (bypassing its broken package
   `__init__`), with strict loading: **0 missing / 0 unexpected keys** for all 14 femur checkpoints.
   AttentionUnet's merge-block activation is set to parameter-free ReLU: on held-out DRRs, ReLU gives
   {d['attunet_merge_variants']['relu']:.1f}% Dice vs {d['attunet_merge_variants']['prelu']:.1f}% (untrained PReLU) and {d['attunet_merge_variants']['identity']:.1f}% (identity).
2. **Film clean-up.** Burned-in text, the screenshot frame and flat collimator/shield regions are masked.
3. **Geometry.** The femoral head circle is fitted in both views. Each view is scaled to 1 mm/px and the head centre is placed at
   the training-frame position, so AP and LAT share the same superior-inferior axis (exact `PILReader` + `rotate(90)` frame).
4. **Domain bridge.** A learned 2D U-Net turns a clinical radiograph crop into the look of the NAAMII training DRR (trained only on
   CTs from NAAMII's *train* split, with simulated clinical rendering: full-body soft tissue, random kVp/LUT/blur/noise).
5. **Ensemble.** Probabilities from {', '.join(ref['ensemble_members'])} are averaged (members chosen on calibration subjects only).
6. **Mesh.** Largest component + hole filling, 0.5 mm marching cubes, Taubin smoothing, watertight output, ~90k faces.
   The shaft below the network's 128 mm field of view is built from the two silhouettes and labelled as such.

### Measured accuracy (held-out TotalSegmentator test subjects; *not* the accuracy on your film, which has no ground truth)
DRRs regenerated with NAAMII's femur protocol; {d['n_cases']} femurs from {d['n_subjects']} test subjects
(paper Table 1, full 140-case test set: AttentionUnet 93.66%).

| model (held-out DRR) | Dice % | HD95 mm | ASD mm |
|---|---|---|---|
{single}
| **ensemble** | **{d['ensemble']['dice']:.2f}** | **{d['ensemble']['hd95_mm']:.2f}** | **{d['ensemble']['asd_mm']:.2f}** |

Simulated clinical radiographs of the same held-out subjects ({c['n']} renders), AttentionUnet unless noted:

| input preparation | Dice % |
|---|---|
| raw clinical crop | {c['raw']:.2f} |
| previous notebook high-pass | {c.get('notebook_highpass', float('nan')):.2f} |
| Gaussian background subtraction (s=40) | {c['bgsub40']:.2f} |
| **learned translator** | **{c['translator']:.2f}** |
| **learned translator + ensemble** | **{c['translator+ensemble']:.2f}** (HD95 {c['translator+ensemble_hd95_mm']:.2f} mm) |
| reference: clean DRR + ensemble | {c['drr+ensemble']:.2f} |

Real films still differ from the simulation (scatter, grids, vendor processing, magnification), so treat
real-film output as qualitative. The QA cell reports self-consistency (silhouette agreement, confidence), not accuracy.
"""),
md("## 1. Setup\nRun from the repo root (local), or in Colab after uploading the repo's `ml/` folder, `core/`, and the `experiment_log_dir/femur` checkpoints."),
code("""
import os, sys, subprocess
from pathlib import Path
REPO = Path.cwd() if (Path.cwd() / 'ml').exists() else Path.cwd().parent       # notebooks/ -> repo root
sys.path.insert(0, str(REPO))
if 'google.colab' in sys.modules:
    subprocess.run('pip -q install monai trimesh scikit-image scipy nibabel SimpleITK einops fast-simplification pymeshfix plotly', shell=True)
up = REPO / 'ml' / 'third_party' / 'xrayto3D-benchmark'
if not up.exists():   # upstream architectures (GPL-3.0); not vendored in this repo
    subprocess.run(['git', 'clone', '--depth', '1', 'https://github.com/naamiinepal/xrayto3D-benchmark.git', str(up)], check=True)
print('repo:', REPO)
"""),
md("## 2. Inputs\nSet the two films and a **rough** femoral-head circle `(cx, cy, r)` in pixels for each (the next cell snaps it to the edge).\n`SIDE` is the femur side. Networks were trained on left femurs, so right femurs are mirrored in and back out.\n`PIXEL_MM = None` takes the scale from the head (population radius prior 23.3 mm). Give a calibrated value (e.g. from a 25 mm marker ball) when you have one."),
code("""
AP_PATH = str(REPO / 'data/precomputed/clinical_xray_biplanar_femur_ap.png')   # replace with your AP film\nLAT_PATH = str(REPO / 'data/precomputed/clinical_xray_biplanar_femur_lat.png')  # replace with your lateral film
AP_HEAD_ROUGH  = (75, 130, 45)     # (cx, cy, r) px, femoral head in the AP film
LAT_HEAD_ROUGH = (130, 108, 50)    # (cx, cy, r) px, femoral head in the lateral film
SIDE = 'left'                      # 'left' or 'right'
FLIP_LAT = 'auto'                  # lateral front/back: 'auto' picks the more self-consistent one
PIXEL_MM_AP, PIXEL_MM_LAT = None, None
CASE_ID, OUT = 'clinical_xray_biplanar_femur', REPO / 'ml' / 'out'
"""),
code("""
import matplotlib.pyplot as plt
from ml import real_xray as RX
fig, ax = plt.subplots(1, 2, figsize=(10, 6))
for a, p, rough, arc in ((ax[0], AP_PATH, AP_HEAD_ROUGH, (150, 390)), (ax[1], LAT_PATH, LAT_HEAD_ROUGH, (170, 370))):
    im = RX.suppress_overlays(RX.load_gray(p)); cx, cy, r, pts = RX.refine_head_circle(im, *rough, arc=arc)
    a.imshow(im, cmap='gray'); a.imshow(~RX.valid_mask(im), cmap='Reds', alpha=0.25)
    a.add_patch(plt.Circle((cx, cy), r, fill=False, color='lime')); a.plot(pts[:, 0], pts[:, 1], 'r.', ms=2)
    a.set_title(f'{p}: head r={r:.1f}px (red tint = masked)'); a.set_ylim(min(im.shape[0], cy + 4 * r), 0)
plt.show()
"""),
md("## 3. Checkpoints (strict load)"),
code("""
from ml import xray_to_stl as XS
models = XS.get_models()          # asserts 0 missing / 0 unexpected keys for every member
print([n for n, _ in models], 'on', XS.device())
"""),
md("## 4. Reconstruct + QA\nIn the QA figure, red = the 3D result's shadow on each DRR-like input. Silhouette Dice and confidence are self-consistency checks, not accuracy."),
code("""
from ml.run_real import qa_figure
res = XS.reconstruct(AP_PATH, LAT_PATH, AP_HEAD_ROUGH, LAT_HEAD_ROUGH, side=SIDE, flip_lat=FLIP_LAT,
                     ap_mm_px=PIXEL_MM_AP, lat_mm_px=PIXEL_MM_LAT)
OUT.mkdir(parents=True, exist_ok=True); qa_figure(res, AP_PATH, LAT_PATH, OUT / f'{CASE_ID}_qa.png')
from IPython.display import Image as _I; display(_I(str(OUT / f'{CASE_ID}_qa.png')))
res.info
"""),
md("## 5. Export STL + JSON (schema 1.0) and measure with `core.measure`"),
code("""
import json, dataclasses
ref = json.loads((REPO / 'ml' / 'accuracy_reference.json').read_text())
stl, meta = XS.export(res, OUT, CASE_ID, ref)
from core.measure import measure_femur
m = measure_femur(str(stl))
print(json.dumps({k: meta[k] for k in ('extents_mm', 'watertight', 'volume_cm3', 'faces')}))
print({k: getattr(m, k) for k in ('head_diameter_mm', 'neck_shaft_angle_deg', 'canal_width_mm', 'sphere_fit_rmse_mm', 'label')})
"""),
code("""
import trimesh, plotly.graph_objects as go
mm = trimesh.load(stl); v, f = mm.vertices - mm.centroid, mm.faces
go.Figure(go.Mesh3d(x=v[:, 0], y=v[:, 1], z=v[:, 2], i=f[:, 0], j=f[:, 1], k=f[:, 2], color='#e8dcc8',
          lighting=dict(ambient=0.45, diffuse=0.8, specular=0.25))).update_layout(
          height=600, scene=dict(aspectmode='data'), title=f'{CASE_ID} {mm.extents.round(1).tolist()} mm').show()
"""),
md("""
## 6. Reproduce the numbers (optional, CPU/GPU, about 1 hour)
```bash
python ml/fetch_totalseg_subset.py test 24      # range-fetches only CT + femur masks from TotalSegmentator v1 (Zenodo 6802614)
python ml/bench_drr.py                          # all checkpoints on NAAMII-protocol DRRs (+ AttentionUnet merge variants)
python ml/eval_ensemble.py                      # member selection on 4 calibration subjects, report on the rest
python ml/fetch_totalseg_subset.py train 45 && python ml/cache_translator_data.py train && python ml/cache_translator_data.py test
python ml/train_translator.py 5000 && python ml/eval_translator.py
python ml/make_accuracy_reference.py
```
**Limitations.** Real-film accuracy cannot be measured without paired CT. Absolute size depends on `PIXEL_MM` (otherwise a
population head-radius prior). The network field of view is a 128 mm cube; the extended shaft comes from silhouettes.
Neck-shaft angle from `core.measure` is not yet reliable on real-anatomy meshes.
"""),
]
nb = {'cells': cells, 'metadata': {'kernelspec': {'display_name': 'Python 3', 'language': 'python', 'name': 'python3'},
      'language_info': {'name': 'python'}, 'accelerator': 'GPU'}, 'nbformat': 4, 'nbformat_minor': 5}
(ROOT / 'notebooks/02_xray_biplanar_inference.ipynb').write_text(json.dumps(nb, indent=1))
print('written')
