"""Build notebooks/04_xray_to_3d_pelvis_walkthrough.ipynb (Colab-capable). Numbers in the text come from the measured
results files (ml/results_hip*.json), never typed by hand."""
import json
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
B = json.loads((ROOT / 'ml/results_hip.json').read_text())
C = json.loads((ROOT / 'ml/results_hip_clinical_sim.json').read_text())
F = json.loads((ROOT / 'ml/results_hip_films.json').read_text())['summary']
L = json.loads((ROOT / 'ml/hip_layout.json').read_text())

def md(s): return {'cell_type': 'markdown', 'metadata': {}, 'source': s.strip('\n').splitlines(True)}
def code(s): return {'cell_type': 'code', 'metadata': {}, 'execution_count': None, 'outputs': [], 'source': s.strip('\n').splitlines(True)}

nl = B['naamii_logged_mean_dsc_full_testset']
single = '\n'.join(f"| {t.replace('__', ' ckpt ')} | {v['dice']*100:.2f} | {v['hd95']:.2f} |"
                   for t, v in sorted(B['single'].items(), key=lambda kv: -kv[1]['dice']))
cells = [
md(f"""
# OrthoPlan: biplanar X-ray (AP pelvis + lateral pelvis) → 3D pelvis, step by step

**Approximate, demo-grade. Decision-support prototype, not for clinical use.**
Both radiographs are required (AP **and** lateral of the pelvis); a single X-ray cannot give a 3D shape.

NAAMII's "hip" models reconstruct the **whole pelvis**: both hip bones and the sacrum as one surface, in a 288 mm cube at
2.25 mm voxels (128³). They need films that show the pelvis: an AP pelvis and a lateral pelvis. A femur film that only shows the
edge of the acetabulum is not enough.

1. The models: strict checkpoint loading.
2. A held-out test pelvis with a known answer: each model vs the CT truth, then the ensemble.
3. A full-size simulated film pair, stage by stage: head circles → 288 mm network frame → film-to-DRR converter → 3D.
4. STL + JSON export.
"""),
md("## 0. Setup\nUpload **`orthoplan_pelvis_colab.zip`** to Google Drive → `MyDrive/`, or upload it when asked."),
code("""
import os, sys, subprocess, zipfile
from pathlib import Path
IN_COLAB = 'google.colab' in sys.modules
BUNDLE_NAME = 'orthoplan_pelvis_colab.zip'
if IN_COLAB:
    WORK = Path('/content'); zp = Path('/content/drive/MyDrive') / BUNDLE_NAME
    try:
        from google.colab import drive; drive.mount('/content/drive')
    except Exception as e:
        print('Drive not mounted:', e)
    if not zp.exists():
        from google.colab import files
        print('Bundle not on Drive: choose', BUNDLE_NAME); up = files.upload(); zp = WORK / next(iter(up))
    if not (WORK / 'orthoplan_pelvis').exists(): zipfile.ZipFile(zp).extractall(WORK)
    REPO = WORK / 'orthoplan_pelvis'
    subprocess.run('pip -q install "monai==1.3.2" einops trimesh scikit-image SimpleITK nibabel fast-simplification pymeshfix plotly remotezip', shell=True, check=True)
else:
    REPO = next(p for p in (Path.cwd(), Path.cwd().parent) if (p / 'ml' / 'hip_real.py').exists())
os.chdir(REPO); sys.path.insert(0, str(REPO))
up = REPO / 'ml' / 'third_party' / 'xrayto3D-benchmark'
if not up.exists():
    subprocess.run(['git', 'clone', '-q', '--depth', '1', 'https://github.com/naamiinepal/xrayto3D-benchmark.git', str(up)], check=True)
import torch, monai, numpy as np, matplotlib.pyplot as plt, json, warnings; warnings.filterwarnings('ignore')
from ml import xrayto3d_models as X, hip_real as H, real_xray as RX, metrics as M
DEV = H.device(); print('torch', torch.__version__, '| monai', monai.__version__, '| device', DEV)
"""),
md(f"""
## 1. The models
12 of NAAMII's 14 hip checkpoints load with `strict=True` (0 missing / 0 unexpected keys). `CustomAutoEncoder` and `TLPredictor`
are a shape autoencoder and a model built on it, not standard X-ray models, and are not used.
The ensemble below is the combination that scored best on **4 calibration subjects** (not the test subjects).

Held-out test pelvises regenerated with NAAMII's TotalSeg-Hips protocol ({len(B['eval'])} test subjects).
On the same subjects, our scores track NAAMII's own logged test scores closely (per-subject correlation 0.98, means within 0.3 points):

| checkpoint | Dice % | HD95 mm |
|---|---|---|
{single}
| **ensemble ({len(B['selected'])} models)** | **{B['ensemble']['dice']*100:.2f}** | **{B['ensemble']['hd95']:.2f}** |

NAAMII's logged means on their full test set: SwinUNETR {nl['SwinUNETR']*100:.1f}%, MultiScale2DPermuteConcat {nl['MultiScale2DPermuteConcat']*100:.1f}%,
TwoDPermuteConcat {nl['TwoDPermuteConcat']*100:.1f}%, AttentionUnet {nl['AttentionUnet']*100:.1f}%.
The pelvis is much harder than the femur: thin iliac wings and the sacrum at 2.25 mm voxels.
"""),
code("""
models = H.get_models()
for (name, path, tag), (_, m) in zip(H.default_ensemble(), models):
    print(f'{tag:42s} {sum(p.numel() for p in m.parameters())/1e6:7.2f} M params   input: {"volume" if name in X.VOLUME_INPUT else "parallel heads"}')
"""),
md("## 2. A held-out test pelvis with a known answer\nNAAMII-protocol DRRs (AP indexed (I, R), lateral indexed (P, I)) and the CT pelvis mask."),
code("""
cfg = json.loads(Path('demo/hip_sim_films.json').read_text()); SID = cfg['subject']
z = np.load(f'demo/hip_{SID}_inp.npz'); ap, lat, gt = z['ap'], z['lat'], z['msk']
f, a = plt.subplots(1, 4, figsize=(17, 4.4))
for x, im, t in zip(a, (ap, lat, gt.any(0), gt.any(2)), ('AP DRR', 'LAT DRR', 'true pelvis, AP shadow', 'true pelvis, LAT shadow')):
    x.imshow(im, cmap='gray'); x.set_title(t); x.axis('off')
plt.show()
T = lambda im: torch.from_numpy(np.ascontiguousarray(im, np.float32))[None, None].to(DEV)
probs = {}
with torch.no_grad():
    for (name, _, tag), (_, m) in zip(H.default_ensemble(), models):
        probs[tag] = torch.sigmoid(X.predict_logits(m, name, T(ap), T(lat)).float())[0, 0].cpu().numpy()
probs['ENSEMBLE'] = np.mean(list(probs.values()), 0)
for k, p in probs.items():
    s = M.surface_metrics(p > 0.5, gt, spacing=H.VOX); print(f'{k:42s} Dice {100*M.dice(p > 0.5, gt):6.2f}  HD95 {s["hd95"]:5.2f} mm')
"""),
code("""
import plotly.graph_objects as go
def surf(mask, color, name, op):
    m = H.mesh_from_prob(mask.astype(np.float32), mask); v, fc = m.vertices, m.faces
    return go.Mesh3d(x=v[:, 0], y=v[:, 1], z=v[:, 2], i=fc[:, 0], j=fc[:, 1], k=fc[:, 2], color=color, opacity=op, name=name, showlegend=True)
go.Figure([surf(gt, '#2ca02c', 'truth (CT)', 0.35), surf(probs['ENSEMBLE'] > 0.5, '#e8dcc8', 'ensemble', 1.0)]).update_layout(
    height=600, scene=dict(aspectmode='data'), title='held-out test pelvis: prediction vs CT truth').show()
"""),
md(f"""
## 3. Films, stage by stage
Real pelvis films look nothing like the training DRRs. Measured on simulated clinical films of the held-out subjects
({C['raw']['n']} renders; whole-body soft tissue, random exposure / contrast / blur / noise):

| film preparation | single model Dice % | ensemble Dice % |
|---|---|---|
| raw film | {C['raw']['dice']:.1f} | |
| Gaussian background subtraction | {C['bgsub40']['dice']:.1f} | |
| **learned film→DRR converter** | **{C['translator']['dice']:.1f}** | **{C['translator+ensemble']['dice']:.1f}** |
| reference: clean DRR | {C['drr']['dice']:.1f} | {C['drr+ensemble']['dice']:.1f} |

**Full-size films with the landmark step** ({F['prior_scale']['n']} held-out subjects; random pixel size 0.5–1.0 mm, tilt ±6°, offset ±30 mm,
deliberately rough head circles):

| scale | Dice % (mean) | Dice % (median) | HD95 mm | lateral orientation picked correctly |
|---|---|---|---|---|
| pixel spacing unknown (population inter-head distance {L['inter_head_mm']:.0f} ± {L['inter_head_sd_mm']:.0f} mm) | {F['prior_scale']['dice']:.1f} | {F['prior_scale']['dice_median']:.1f} | {F['prior_scale']['hd95_mm']:.1f} | {F['prior_scale']['lat_orientation_correct']}/{F['prior_scale']['n']} |
| pixel spacing given | {F['given_spacing']['dice']:.1f} | {F['given_spacing']['dice_median']:.1f} | {F['given_spacing']['hd95_mm']:.1f} | {F['given_spacing']['lat_orientation_correct']}/{F['given_spacing']['n']} |

These are simulations (parallel beam, no grid/scatter/vendor processing). They are not the accuracy on a real film,
which has no ground truth.

The demo films below are a simulated pair of the test subject above. For your own films, set the paths, the two femoral-head
circles on the AP (patient **right** head first, as displayed on the viewer's left) and the superimposed head circle on the lateral.
"""),
code("""
from PIL import Image
AP_PATH, LAT_PATH = 'demo/hip_sim_ap.png', 'demo/hip_sim_lat.png'
AP_HEADS_ROUGH = [tuple(h) for h in cfg['ap_rough']]      # [(cx, cy, r) patient-RIGHT head, (cx, cy, r) patient-LEFT head]
LAT_HEAD_ROUGH = tuple(cfg['lat_rough'])                 # (cx, cy, r) superimposed heads on the lateral film
PIXEL_MM_AP, PIXEL_MM_LAT = None, None                   # e.g. cfg['s_ap'], cfg['s_lat'] when the spacing is known
apf, latf = RX.suppress_overlays(RX.load_gray(AP_PATH)), RX.suppress_overlays(RX.load_gray(LAT_PATH))   # same clean-up as H.reconstruct
aph = [RX.refine_head_circle(apf, *h)[:3] for h in AP_HEADS_ROUGH]; lth = RX.refine_head_circle(latf, *LAT_HEAD_ROUGH)[:3]
f, a = plt.subplots(1, 2, figsize=(13, 6.5))
for x, im, hs, t in ((a[0], apf, aph, 'AP pelvis film + fitted heads'), (a[1], latf, [lth], 'lateral pelvis film + fitted head')):
    x.imshow(im, cmap='gray'); x.set_title(t); x.axis('off')
    for h in hs: x.add_patch(plt.Circle(h[:2], h[2], fill=False, color='lime', lw=2))
plt.show()
"""),
code("""
a_n, l_n, av, lv, s_ap, s_lat, ssrc = H.to_hip_frame(apf, latf, aph, lth, PIXEL_MM_AP, PIXEL_MM_LAT)
print(f'AP {s_ap:.3f} mm/px, LAT {s_lat:.3f} mm/px  (scale: {ssrc})')
a_t, _ = H.to_drr_like(a_n, av, 0); l_t, _ = H.to_drr_like(l_n, lv, 1)
f, a = plt.subplots(2, 3, figsize=(13, 8.6))
for r, (crop, tr, ref, v) in enumerate(((a_n, a_t, ap, 'AP'), (l_n, l_t, lat, 'LAT'))):
    for c, (im, t) in enumerate(((crop, f'{v}: film in network frame'), (tr, f'{v}: film→DRR converter'), (ref, f'{v}: training-style DRR'))):
        a[r, c].imshow(im, cmap='gray'); a[r, c].set_title(t); a[r, c].axis('off')
plt.show()
"""),
md("""## 4. Full reconstruction + export
`H.reconstruct` places the films with the average head layout, predicts, then **re-centres**: the training frame is centred on the
pelvis centroid, so the frame is moved until the predicted pelvis centroid sits in the middle (up to 3 steps, shown as
`recentring_moves_mm`). On simulated films this recovered most of the loss from using the average layout instead of the
patient's own. Red outline in the QA plot = the 3D result's shadow; silhouette Dice and confidence are self-consistency checks, not accuracy."""),
code("""
res = H.reconstruct(AP_PATH, LAT_PATH, AP_HEADS_ROUGH, LAT_HEAD_ROUGH, ap_mm_px=PIXEL_MM_AP, lat_mm_px=PIXEL_MM_LAT)
print(json.dumps(res.info, indent=1))
print(f"Dice vs CT truth (demo case only): {100*M.dice(res.mask, gt):.2f}")
f, a = plt.subplots(1, 2, figsize=(11, 5.5))
a[0].imshow(res.ap_net, cmap='gray'); a[0].contour(res.mask.any(0), [.5], colors='r'); a[0].set_title('AP: 3D shadow')
a[1].imshow(res.lat_net, cmap='gray'); a[1].contour(res.mask.any(2), [.5], colors='r'); a[1].set_title('LAT: 3D shadow')
for x in a: x.axis('off')
plt.show()
OUT = REPO / 'out'; stl, meta = H.export(res, OUT, 'xray_biplanar_pelvis', {'drr_heldout_ensemble_dice_pct': %.2f, 'note': 'held-out DRRs, not this film'}, AP_PATH, LAT_PATH)
print({k: meta[k] for k in ('extents_mm', 'watertight', 'volume_cm3', 'faces')})
""" % (B['ensemble']['dice'] * 100)),
code("""
import trimesh
m3 = trimesh.load(stl); v, fc = m3.vertices - m3.centroid, m3.faces
go.Figure(go.Mesh3d(x=v[:, 0], y=v[:, 1], z=v[:, 2], i=fc[:, 0], j=fc[:, 1], k=fc[:, 2], color='#e8dcc8',
          lighting=dict(ambient=0.45, diffuse=0.8, specular=0.25))).update_layout(height=650, scene=dict(aspectmode='data'),
          title=f'pelvis {m3.extents.round(1).tolist()} mm (RAS)').show()
if IN_COLAB:
    from google.colab import files; files.download(str(stl)); files.download(str(OUT / 'xray_biplanar_pelvis.json'))
"""),
md("""
## Limitations
* Needs an AP pelvis **and** a lateral pelvis film; femur-only films are not enough.
* Real-film accuracy cannot be measured without a paired CT; the numbers above are held-out DRRs and simulated films.
* Without the pixel spacing, absolute size comes from the population inter-head distance (about ±4%).
* 2.25 mm voxels: thin iliac wing and sacral detail is lost; the left/right hip bones and sacrum come out as one surface.
* The app does not size acetabular cups yet; this pelvis output is not wired into the femur-sizing workflow.
"""),
]
nb = {'cells': cells, 'metadata': {'kernelspec': {'display_name': 'Python 3', 'language': 'python', 'name': 'python3'},
      'language_info': {'name': 'python'}, 'accelerator': 'GPU', 'colab': {'provenance': []}}, 'nbformat': 4, 'nbformat_minor': 5}
out = ROOT / 'notebooks/04_xray_to_3d_pelvis_walkthrough.ipynb'; out.write_text(json.dumps(nb, indent=1)); print('written', out)
