"""Check core/measure.py's femoral-head reading.
CT set: 48 femur masks (TotalSeg test subjects, 1 mm, 128 mm proximal window) -> marching-cubes mesh -> measure.py,
compared with a sphere fitted directly to the mask (ml/layout.head_sphere). Also re-reads every *.stl in
ml/out/head_fit_check (patient alignment sweep) to check stability. Writes ml/results_head_fit.json."""
import sys, glob, json, warnings; warnings.filterwarnings('ignore')
from pathlib import Path; sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import numpy as np, trimesh
from skimage import measure as skm
from scipy import ndimage as ndi
from ml import layout as LY
from core.measure import FemurHipMeasurer, load_mesh
ROOT = Path(__file__).resolve().parents[1]

def ct_mesh(m):
    m = ndi.binary_fill_holes(np.pad(m.astype(bool), 2))
    v, f, *_ = skm.marching_cubes(ndi.gaussian_filter(m.astype(np.float32), 0.8), 0.5)
    t = trimesh.Trimesh(v - 2, f, process=True); trimesh.smoothing.filter_taubin(t, iterations=10); return t

def read(mesh):
    try: return float(FemurHipMeasurer().measure(mesh, None).head_diameter_mm)
    except Exception as e: return float('nan')

if __name__ == '__main__':
    out = {'ct': {}, 'patient': {}}
    for f in sorted(glob.glob(str(ROOT / 'ml/cache/*_inp.npz'))):
        m = np.load(f)['msk'] > 0; ref = 2 * float(LY.head_sphere(m)[1])
        out['ct'][Path(f).stem] = dict(ref=round(ref, 2), measure=round(read(ct_mesh(m)), 2))
    d = np.array([v['measure'] - v['ref'] for v in out['ct'].values()])
    out['ct_summary'] = dict(n=len(d), mean_err=round(float(np.nanmean(d)), 2), mae=round(float(np.nanmean(np.abs(d))), 2),
                             max_abs=round(float(np.nanmax(np.abs(d))), 2), n_over_3mm=int(np.sum(np.abs(d) > 3)), n_fail=int(np.isnan(d).sum()))
    vh = ROOT / 'ml/out/head_fit_check/patient_volume_head.json'
    vh = json.load(open(vh)) if vh.exists() else {}
    for f in sorted(glob.glob(str(ROOT / 'ml/out/head_fit_check/*.stl'))):
        mesh, _ = load_mesh(f); out['patient'][Path(f).stem] = dict(ref=vh.get(Path(f).stem), measure=round(read(mesh), 2))
    for f in sorted(glob.glob(str(ROOT / 'data/precomputed/*.stl'))):
        mesh, _ = load_mesh(f); out.setdefault('app_samples', {})[Path(f).stem] = round(read(mesh), 2)
    json.dump(out, open(ROOT / 'ml/results_head_fit.json', 'w'), indent=1)
    print(json.dumps(out['ct_summary']))
    for k, v in out['ct'].items():
        if abs(v['measure'] - v['ref']) > 3 or v['measure'] != v['measure']: print('CT bad', k, v)
    for k, v in out['patient'].items(): print('patient', k, v)
    print('app samples', out.get('app_samples'))
