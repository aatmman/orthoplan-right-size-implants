"""Build notebooks/03_xray_to_3d_colab_walkthrough.ipynb: a step-by-step Colab notebook that shows how the
biplanar X-ray -> 3D femur pipeline works. Runs from the bundle made by ml/make_colab_bundle.py.
Numbers in the text come from ml/accuracy_reference.json (measured), never typed by hand."""
import json
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
ref = json.loads((ROOT / 'ml/accuracy_reference.json').read_text())
d, c = ref['drr_heldout'], ref['clinical_sim_heldout']

def md(s): return {'cell_type': 'markdown', 'metadata': {}, 'source': s.strip('\n').splitlines(True)}
def code(s): return {'cell_type': 'code', 'metadata': {}, 'execution_count': None, 'outputs': [], 'source': s.strip('\n').splitlines(True)}

single = '\n'.join(f"| {k} | {v['dice']:.2f} | {v['hd95_mm']:.2f} |" for k, v in d['single_models'].items())
cells = [
md(f"""
# OrthoPlan: biplanar X-ray (AP + Lateral) → 3D femur, step by step

**Approximate, demo-grade. Decision-support prototype, not for clinical use.**
Both radiographs (AP **and** Lateral) are required; a single X-ray cannot give a 3D shape.

This notebook opens up the pipeline so you can watch each stage:

1. **The models.** NAAMII `xrayto3D-benchmark` checkpoints loaded with their exact upstream architectures (strict, 0 missing keys).
2. **What a network sees.** A held-out test case with a known 3D answer (CT-derived DRRs + CT femur mask).
3. **Each model vs the truth**, then the 4-model ensemble.
4. **A real film, stage by stage**: overlay masking → head-circle fit → 1 mm/px network frame → film-to-DRR translator.
5. **Full reconstruction** → watertight STL + JSON, measured with `core.measure`.

Runtime: *Runtime → Change runtime type → T4 GPU* is fastest, but CPU also works (about 1–2 min per reconstruction).
"""),
md("""
## 0. Setup
Upload **`orthoplan_xray3d_colab.zip`** (about 110 MB) to Google Drive → `MyDrive/`, or upload it when the cell asks.
The cell unzips it, installs the pinned libraries and clones the upstream NAAMII architecture code (GPL-3.0).
"""),
code("""
import os, sys, subprocess, zipfile
from pathlib import Path
IN_COLAB = 'google.colab' in sys.modules
BUNDLE_NAME = 'orthoplan_xray3d_colab.zip'
if IN_COLAB:
    WORK = Path('/content')
    zp = Path('/content/drive/MyDrive') / BUNDLE_NAME
    try:
        from google.colab import drive; drive.mount('/content/drive')
    except Exception as e:
        print('Drive not mounted:', e)
    if not zp.exists():
        from google.colab import files
        print('Bundle not on Drive: choose', BUNDLE_NAME); up = files.upload(); zp = WORK / next(iter(up))
    if not (WORK / 'orthoplan_xray3d').exists():
        zipfile.ZipFile(zp).extractall(WORK)
    REPO = WORK / 'orthoplan_xray3d'
    subprocess.run('pip -q install "monai==1.3.2" einops trimesh scikit-image SimpleITK fast-simplification pymeshfix plotly', shell=True, check=True)
else:   # local run: notebook opened from inside the unzipped bundle (or the repo's notebooks/ folder)
    REPO = next(p for p in (Path.cwd(), Path.cwd().parent) if (p / 'ml' / 'xray_to_stl.py').exists())
os.chdir(REPO); sys.path.insert(0, str(REPO))
up = REPO / 'ml' / 'third_party' / 'xrayto3D-benchmark'
if not up.exists():
    subprocess.run(['git', 'clone', '-q', '--depth', '1', 'https://github.com/naamiinepal/xrayto3D-benchmark.git', str(up)], check=True)
import torch, monai, numpy as np, matplotlib.pyplot as plt, json, warnings; warnings.filterwarnings('ignore')
from ml import xrayto3d_models as X, xray_to_stl as XS, real_xray as RX, preprocess as P, metrics as M
DEV = XS.device()
print('repo:', REPO, '| torch', torch.__version__, '| monai', monai.__version__, '| device', DEV)
"""),
md(f"""
## 1. The models
The ensemble uses the four checkpoints that scored best on **4 calibration subjects** (not the test subjects below).
Two kinds of network are involved:

* **Volume-input** (`UNet`, `AttentionUnet`): the AP image is repeated through depth and the lateral image across width,
  giving a 2-channel 128³ volume; a 3D U-Net outputs a 128³ femur probability.
* **Parallel-heads** (`TwoDPermuteConcat`): separate 2D encoders for AP and lateral, features permuted into 3D and fused.

Every checkpoint is loaded with `strict=True`. The original `AttentionUnet` needs a parameter-free **ReLU** in its merge blocks;
measured on held-out DRRs this matters a lot: ReLU {d['attunet_merge_variants']['relu']:.1f}% Dice vs PReLU
{d['attunet_merge_variants']['prelu']:.1f}% vs none {d['attunet_merge_variants']['identity']:.1f}%.
"""),
code("""
rows = []
for name, rel in XS.DEFAULT_ENSEMBLE:
    m, r = X.load(XS.CKPT_DIR / rel, name, DEV)
    rows.append((name, rel.split('/')[-1], sum(p.numel() for p in m.parameters()) / 1e6, len(r.missing_keys), len(r.unexpected_keys),
                 'volume-input' if name in X.VOLUME_INPUT else 'parallel-heads'))
print(f"{'model':20s} {'checkpoint':55s} {'params(M)':>9s} {'missing':>7s} {'unexpected':>10s}  input")
for r in rows: print(f'{r[0]:20s} {r[1]:55s} {r[2]:9.2f} {r[3]:7d} {r[4]:10d}  {r[5]}')
models = XS.get_models()      # cached copies used below
"""),
md(f"""
Measured on **{d['n_cases']} held-out femurs** ({d['n_subjects']} TotalSegmentator *test* subjects, DRRs regenerated with NAAMII's femur protocol).
The paper reports AttentionUnet 93.66% on its full test set.

| checkpoint | Dice % | HD95 mm |
|---|---|---|
{single}
| **4-model ensemble** | **{d['ensemble']['dice']:.2f}** | **{d['ensemble']['hd95_mm']:.2f}** |
"""),
md("""
## 2. What a network sees: a held-out test case with a known answer
`demo/s0109_right_inp.npz` holds NAAMII-protocol DRRs (AP, LAT) and the true femur mask from CT for test subject s0109
(right femur, mirrored to left like the training data). Its single-model Dice is near the median of the 40 test cases.

**Network frame (PIR).** The volume axes are (Posterior, Inferior, Right). The AP image is indexed (I, R), the lateral (P, I),
which is why the lateral looks rotated by 90°. This is exactly what upstream `PILReader` + `rotate(90)` produces in training;
feeding the image without that transpose was one cause of the earlier broken STLs.
"""),
code("""
CASE = 'demo/s0109_right_inp.npz'
z = np.load(CASE); ap, lat, gt = z['ap'], z['lat'], z['msk']
f, a = plt.subplots(1, 4, figsize=(17, 4.4))
a[0].imshow(ap, cmap='gray'); a[0].set_title('AP DRR, rows=I, cols=R')
a[1].imshow(lat, cmap='gray'); a[1].set_title('LAT DRR, rows=P, cols=I')
a[2].imshow(gt.any(0), cmap='gray'); a[2].set_title('true femur, AP shadow')
a[3].imshow(gt.any(2), cmap='gray'); a[3].set_title('true femur, LAT shadow')
for x in a: x.axis('off')
plt.show(); print('ground-truth femur voxels (1 mm³):', int(gt.sum()))
"""),
md("## 3. Each model vs the truth, then the ensemble"),
code("""
T = lambda im: torch.from_numpy(np.ascontiguousarray(im, np.float32))[None, None].to(DEV)
probs = {}
with torch.no_grad():
    for (name, rel), (_, m) in zip(XS.DEFAULT_ENSEMBLE, models):
        key = f"{name} ({rel.split('-')[-1].replace('.ckpt', '')})"
        probs[key] = torch.sigmoid(X.predict_logits(m, name, T(ap), T(lat)).float())[0, 0].cpu().numpy()
probs['ENSEMBLE (mean prob)'] = np.mean(list(probs.values()), 0)
print(f"{'model':40s} {'Dice %':>7s} {'HD95 mm':>8s} {'ASD mm':>7s}")
for k, p in probs.items():
    pm = XS.clean_mask(p) if k.startswith('ENS') else p > 0.5
    s = M.surface_metrics(pm, gt)
    print(f"{k:40s} {100 * M.dice(pm, gt):7.2f} {s['hd95']:8.2f} {s['asd']:7.2f}")
"""),
md("Slices through the femoral head: **green = truth, red = prediction**. Where they overlap the outline looks yellow."),
code("""
pe = XS.clean_mask(probs['ENSEMBLE (mean prob)'])
hi = int(np.argmax(gt.sum((0, 2))[:70]))         # inferior index with the widest head/neck section
mid_r = int(np.round(np.argwhere(gt[:, hi, :])[:, 1].mean())); mid_p = int(np.round(np.argwhere(gt[:, hi, :])[:, 0].mean()))
pp = probs['ENSEMBLE (mean prob)']
views = [(np.s_[:, hi, :], f'axial (I={hi})'), (np.s_[:, :, mid_r], f'sagittal (R={mid_r})'), (np.s_[mid_p], f'coronal (P={mid_p})')]
f, a = plt.subplots(1, 3, figsize=(15, 5))
for x, (sl, t) in zip(a, views):
    x.imshow(pp[sl], cmap='magma', vmin=0, vmax=1)
    x.contour(gt[sl], [.5], colors='lime'); x.contour(pe[sl], [.5], colors='red', linestyles='--'); x.set_title(t); x.axis('off')
plt.suptitle('ensemble probability (background) with truth (green) and prediction (red)'); plt.show()
"""),
code("""
import trimesh, plotly.graph_objects as go
def surf(mask, color, name, opacity):
    m = XS.mesh_from_prob(mask.astype(np.float32), mask, supersample=1, smooth_iters=10, target_faces=30000)
    v, fc = m.vertices, m.faces
    return go.Mesh3d(x=v[:, 0], y=v[:, 1], z=v[:, 2], i=fc[:, 0], j=fc[:, 1], k=fc[:, 2], color=color, opacity=opacity, name=name, showlegend=True)
go.Figure([surf(gt, '#2ca02c', 'truth (CT)', 0.35), surf(pe, '#e8dcc8', 'ensemble prediction', 1.0)]).update_layout(
    height=600, scene=dict(aspectmode='data'), title='held-out test femur: prediction vs CT truth').show()
"""),
md(f"""
## 4. A real film, stage by stage
Real radiographs look nothing like the training DRRs: soft tissue, the other bone structures, burned-in text, different contrast.
Measured on **simulated clinical films** of the same held-out subjects ({c['n']} renders):

| how the film is prepared before the network | Dice % |
|---|---|
| raw film crop | {c['raw']:.1f} |
| old notebook's high-pass filter | {c['notebook_highpass']:.1f} |
| Gaussian background subtraction | {c['bgsub40']:.1f} |
| **learned film→DRR translator** | **{c['translator']:.1f}** |
| **translator + ensemble (this pipeline)** | **{c['translator+ensemble']:.1f}** |

These are not the accuracy on your film: a real film has no ground truth.

Set your own films below. Give a **rough** femoral-head circle `(cx, cy, r)` in pixels for each film; it is snapped to the bone edge.
`PIXEL_MM = None` takes the scale from the head (population radius prior 23.3 mm); give the real spacing if you know it.
"""),
code("""
AP_PATH, LAT_PATH = 'demo/ap.png', 'demo/lat.png'     # replace with your own AP and lateral films
AP_HEAD_ROUGH, LAT_HEAD_ROUGH = (75, 130, 45), (130, 108, 50)
SIDE = 'left'                     # 'left' or 'right' femur
PIXEL_MM_AP, PIXEL_MM_LAT = None, None
if IN_COLAB and False:            # set True to upload your own films instead
    from google.colab import files; u = list(files.upload()); AP_PATH, LAT_PATH = u[0], u[1]
"""),
md("**4a. Clean-up and head fit.** Red tint = masked (text, frame, flat shield regions). Green = fitted head circle."),
code("""
raw = {v: RX.load_gray(p) for v, p in (('AP', AP_PATH), ('LAT', LAT_PATH))}
clean = {v: RX.suppress_overlays(im) for v, im in raw.items()}
heads = {'AP': RX.refine_head_circle(clean['AP'], *AP_HEAD_ROUGH, arc=(150, 390)),
         'LAT': RX.refine_head_circle(clean['LAT'], *LAT_HEAD_ROUGH, arc=(170, 370))}
f, a = plt.subplots(1, 4, figsize=(18, 5))
for i, v in enumerate(('AP', 'LAT')):
    a[2 * i].imshow(raw[v], cmap='gray'); a[2 * i].set_title(f'{v}: raw film')
    a[2 * i + 1].imshow(clean[v], cmap='gray'); a[2 * i + 1].imshow(~RX.valid_mask(clean[v]), cmap='Reds', alpha=0.25)
    cx, cy, r, pts = heads[v]; a[2 * i + 1].add_patch(plt.Circle((cx, cy), r, fill=False, color='lime', lw=2))
    a[2 * i + 1].plot(pts[:, 0], pts[:, 1], 'r.', ms=2); a[2 * i + 1].set_title(f'{v}: masked + head r={r:.1f}px')
for x in a: x.axis('off')
plt.show()
"""),
md("""**4b. Into the network frame, then film→DRR.** Each film is scaled to 1 mm/px and cropped so the head sits where it sat in
training. AP and LAT then share the superior-inferior axis. The translator (a small 2D U-Net trained only on NAAMII *train*-split CTs)
turns the film crop into DRR-like contrast. Gaussian background subtraction is shown for comparison."""),
code("""
aph, lth = heads['AP'][:3], heads['LAT'][:3]
ap_n, lat_n, apv, latv, s_ap, s_lat = RX.to_network_frame(clean['AP'], clean['LAT'], aph, lth, PIXEL_MM_AP, PIXEL_MM_LAT,
                                                          flip_lat=True, mirror=(SIDE == 'right'))
print(f'scale AP {s_ap:.3f} mm/px, LAT {s_lat:.3f} mm/px')
ap_t, _ = XS.to_drr_like(ap_n, apv, 0); lat_t, _ = XS.to_drr_like(lat_n, latv, 1)
ap_b, _ = XS.to_drr_like(ap_n, apv, 0, 'bgsub'); lat_b, _ = XS.to_drr_like(lat_n, latv, 1, 'bgsub')
f, a = plt.subplots(2, 4, figsize=(16, 8.4))
for r_, (crop, bg, tr, ref_, v) in enumerate(((ap_n, ap_b, ap_t, ap, 'AP'), (lat_n, lat_b, lat_t, lat, 'LAT'))):
    for c_, (im, t) in enumerate(((crop, f'{v}: film crop (1 mm/px)'), (bg, f'{v}: background subtraction'),
                                  (tr, f'{v}: learned translator'), (ref_, f'{v}: a real training-style DRR'))):
        a[r_, c_].imshow(im, cmap='gray'); a[r_, c_].set_title(t); a[r_, c_].axis('off')
plt.show()
"""),
md("**4c. What each model predicts from those inputs** (maximum-intensity projection of the probability; bright = bone)."),
code("""
pr = {}
with torch.no_grad():
    for (name, rel), (_, m) in zip(XS.DEFAULT_ENSEMBLE, models):
        pr[name + ' ' + rel.split('-')[-1][:-5]] = torch.sigmoid(X.predict_logits(m, name, T(ap_t), T(lat_t)).float())[0, 0].cpu().numpy()
pr['ENSEMBLE'] = np.mean(list(pr.values()), 0)
f, a = plt.subplots(2, len(pr), figsize=(4 * len(pr), 8))
for i, (k, p) in enumerate(pr.items()):
    a[0, i].imshow(p.max(0), cmap='magma', vmin=0, vmax=1); a[0, i].set_title(k, fontsize=9)
    a[1, i].imshow(p.max(2), cmap='magma', vmin=0, vmax=1)
for x in a.flat: x.axis('off')
plt.show()
"""),
md("""## 5. Full reconstruction
`XS.reconstruct` runs everything above, tries both lateral orientations and keeps the more self-consistent one, then builds the shaft
below the 128 mm network window from the two film silhouettes (labelled as such in the JSON). In the QA figure the red outline is the
3D result's shadow on each input. *Silhouette Dice* and *confidence* are self-consistency checks, not accuracy."""),
code("""
from ml.run_real import qa_figure
OUT = REPO / 'out'; OUT.mkdir(exist_ok=True); CASE_ID = 'clinical_xray_biplanar_femur'
res = XS.reconstruct(AP_PATH, LAT_PATH, AP_HEAD_ROUGH, LAT_HEAD_ROUGH, side=SIDE, ap_mm_px=PIXEL_MM_AP, lat_mm_px=PIXEL_MM_LAT)
qa_figure(res, AP_PATH, LAT_PATH, OUT / f'{CASE_ID}_qa.png')
from IPython.display import Image as _I, display; display(_I(str(OUT / f'{CASE_ID}_qa.png')))
print(json.dumps(res.info, indent=1))
"""),
code("""
ref = json.loads((REPO / 'ml' / 'accuracy_reference.json').read_text())
stl, meta = XS.export(res, OUT, CASE_ID, ref, AP_PATH, LAT_PATH)
from core.measure import measure_femur
mm = measure_femur(str(stl))
print(json.dumps({k: meta[k] for k in ('extents_mm', 'watertight', 'volume_cm3', 'faces')}))
print({k: getattr(mm, k) for k in ('head_diameter_mm', 'neck_shaft_angle_deg', 'canal_width_mm', 'sphere_fit_rmse_mm', 'label')})
print('NOTE: neck-shaft angle from core.measure is not yet reliable on real-anatomy meshes; treat it as unmeasured.')
"""),
code("""
m3 = trimesh.load(stl); v, fc = m3.vertices - m3.centroid, m3.faces
go.Figure(go.Mesh3d(x=v[:, 0], y=v[:, 1], z=v[:, 2], i=fc[:, 0], j=fc[:, 1], k=fc[:, 2], color='#e8dcc8',
          lighting=dict(ambient=0.45, diffuse=0.8, specular=0.25))).update_layout(
          height=650, scene=dict(aspectmode='data'), title=f'{CASE_ID}: {m3.extents.round(1).tolist()} mm (RAS)').show()
if IN_COLAB:
    from google.colab import files; files.download(str(stl)); files.download(str(OUT / f'{CASE_ID}.json'))
"""),
md("""
## Limitations
* Accuracy on a real film cannot be measured without a paired CT; the numbers above are held-out DRR and simulated-film results.
* Absolute size depends on `PIXEL_MM`; without it, a population femoral-head radius (23.3 mm) sets the scale.
* The head circle needs a rough manual guess per film.
* The networks see a 128 mm cube around the proximal femur; the shaft below it is built from the silhouettes, not predicted.
* Neck-shaft angle from `core.measure` is unreliable on real-anatomy meshes.
"""),
]
nb = {'cells': cells, 'metadata': {'kernelspec': {'display_name': 'Python 3', 'language': 'python', 'name': 'python3'},
      'language_info': {'name': 'python'}, 'accelerator': 'GPU', 'colab': {'provenance': []}}, 'nbformat': 4, 'nbformat_minor': 5}
out = ROOT / 'notebooks/03_xray_to_3d_colab_walkthrough.ipynb'
out.write_text(json.dumps(nb, indent=1)); print('written', out)
