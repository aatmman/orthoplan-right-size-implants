"""Validate core/measure.py's neck-shaft angle (NSA). Writes ml/results_nsa.json.

A. Synthetic voxel femurs with a known 3D NSA (115-150 deg), random anteversion 0-25 deg, random
   orientation, full length and cropped to 128 / 100 mm proximal windows.
B. CT femurs long enough (>=180 mm) to define the shaft well: NSA on the full femur is the reference;
   the same femur cropped to the 128 mm / 100 mm proximal windows must agree with it.
C. Left vs right femur of the same CT patient (bilateral NSA differs little in healthy adults).
D. X-ray reconstructions (4-model ensemble on held-out DRRs) vs the CT femur in the same 128 mm window.
"Old" = previous contact-loop method (the fallback inside measure.py)."""
import sys, glob, json, os, warnings, time; warnings.filterwarnings('ignore')
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]; sys.path.insert(0, str(ROOT)); 
import numpy as np, trimesh
from scipy import ndimage as ndi
from skimage import measure as skm
import core.measure as CM

_sec = CM._neck_shaft_angle_sections
def nsa(mesh, old=False):
    CM._neck_shaft_angle_sections = (lambda *a, **k: None) if old else _sec
    try:
        m = CM.FemurHipMeasurer().measure(mesh, None); return float(m.neck_shaft_angle_deg), m.neck_shaft_angle_confidence
    except Exception: return float('nan'), 'error'
    finally: CM._neck_shaft_angle_sections = _sec

def mask_mesh(m, spacing=(1, 1, 1)):
    m = ndi.binary_fill_holes(np.pad(m.astype(bool), 2))
    v, f, *_ = skm.marching_cubes(ndi.gaussian_filter(m.astype(np.float32), 0.8), 0.5, spacing=spacing)
    t = trimesh.Trimesh(v, f, process=True); t.update_faces(t.nondegenerate_faces()) if hasattr(t, 'nondegenerate_faces') else None
    trimesh.smoothing.filter_taubin(t, iterations=10); return t

def stats(d):
    d = np.asarray(d, float); ok = np.isfinite(d)
    return dict(n=int(ok.sum()), n_fail=int((~ok).sum()), mean=round(float(np.mean(d[ok])), 2) if ok.any() else None,
                mae=round(float(np.mean(np.abs(d[ok]))), 2) if ok.any() else None, p90_abs=round(float(np.percentile(np.abs(d[ok]), 90)), 2) if ok.any() else None,
                max_abs=round(float(np.max(np.abs(d[ok]))), 2) if ok.any() else None)

def _seg_dist(P, a, b):
    ab = b - a; t = np.clip(((P - a) @ ab) / (ab @ ab), 0, 1); return np.linalg.norm(P - (a + t[:, None] * ab), axis=1), t

def synth_femur(nsa_deg, antev_deg, rng, crop_mm=None, rot=None):
    """Voxel femur (1 mm) with a known 3D neck-shaft angle; returns (mesh, true_nsa)."""
    Rh = rng.uniform(20, 25); rs = rng.uniform(11, 14); rn = Rh * rng.uniform(0.62, 0.72); L = rng.uniform(42, 52)
    a = np.radians(180 - nsa_deg); av = np.radians(antev_deg)
    d = np.array([np.sin(a) * np.cos(av), np.sin(a) * np.sin(av), np.cos(a)])      # neck: junction -> head
    J = np.array([0, 0, 190.0]); H = J + L * d
    top = H[2] + Rh; z0 = 0.0 if crop_mm is None else top - crop_mm
    lo = np.array([-60, -60, z0 - 2]); hi = np.array([H[0] + Rh + 4, 60, top + 4])
    if rot is None: rot = np.eye(3)
    ctr = (lo + hi) / 2; half = np.linalg.norm(hi - lo) / 2 + 2
    g = np.arange(-half, half + 1e-9, 1.0)
    X, Y, Z = np.meshgrid(g, g, g, indexing='ij'); Q = np.stack([X.ravel(), Y.ravel(), Z.ravel()], 1)
    P = Q @ rot + ctr                                   # canonical coords of each output voxel
    inside = np.zeros(len(P), bool)
    zc = np.clip(P[:, 2], 0, None)
    r_shaft = rs * (1 + 0.45 * np.clip((P[:, 2] - 150) / 45, 0, 1) ** 2)        # metaphyseal flare
    inside |= (np.hypot(P[:, 0], P[:, 1]) <= r_shaft) & (P[:, 2] >= 0) & (P[:, 2] <= 205)
    dn, t = _seg_dist(P, J - 6 * d, H); inside |= dn <= rn * (1 + 0.35 * (1 - t) ** 2)
    inside |= np.linalg.norm(P - H, axis=1) <= Rh
    gt = np.array([-rs * 0.9, 0, 200.0]); inside |= np.sum(((P - gt) / np.array([14, 15, 20])) ** 2, 1) <= 1   # greater trochanter
    lt = np.array([rs * 0.5, -rs * 0.7, 165.0]); inside |= np.sum(((P - lt) / np.array([8, 8, 10])) ** 2, 1) <= 1  # lesser trochanter
    inside &= P[:, 2] >= max(z0, 0)
    vol = inside.reshape(X.shape)
    return mask_mesh(vol), float(nsa_deg)

def part_a():
    rng = np.random.default_rng(0); rows = []
    for true in range(115, 151, 5):
        for variant, crop in [('full', None), ('w128', 128.0), ('w100', 100.0)]:
            av = rng.uniform(0, 25)
            rot = trimesh.transformations.random_rotation_matrix(rng.random(3))[:3, :3]
            m, _ = synth_femur(true, av, rng, crop, rot)
            new, meth = nsa(m); old, _ = nsa(m, old=True)
            rows.append(dict(true=true, antev=round(av, 1), variant=variant, new=round(new, 2), old=round(old, 2), confidence=meth)); print('synth', rows[-1], flush=True)
    return rows

def ct_femurs():
    import nibabel as nib
    for s in sorted(glob.glob(str(ROOT / 'ml/data/totalseg/s*'))):
        for side in ['left', 'right']:
            f = f'{s}/segmentations/femur_{side}.nii.gz'
            if not os.path.exists(f): continue
            im = nib.as_closest_canonical(nib.load(f)); m = np.asarray(im.dataobj) > 0
            if m.sum() < 5000: continue
            sp = np.array(im.header.get_zooms()[:3], float)
            idx = np.argwhere(m); lo, hi = idx.min(0), idx.max(0) + 1; m = m[lo[0]:hi[0], lo[1]:hi[1], lo[2]:hi[2]]
            m = ndi.zoom(m.astype(np.float32), sp, order=1) > 0.5           # 1 mm isotropic
            yield Path(s).name, side, m, (1.0, 1.0, 1.0)

def crop_top(m, sp, mm):
    z = np.where(m.any((0, 1)))[0]; top = z.max(); n = int(round(mm / sp[2]))
    out = np.zeros_like(m); out[:, :, max(0, top - n + 1):top + 1] = m[:, :, max(0, top - n + 1):top + 1]; return out

def part_bc():
    long_rows, bil = [], {}
    for sid, side, m, sp in ct_femurs():
        z = np.where(m.any((0, 1)))[0]; length = (z.max() - z.min() + 1) * sp[2]
        if length < 60: continue
        try:
            mesh = mask_mesh(m, sp)
        except Exception:
            continue
        full, meth = nsa(mesh); full_old = nsa(mesh, old=True)[0] if length >= 180 else float('nan')
        bil.setdefault(sid, {})[side] = dict(new=full, old=full_old, conf=meth, length=round(length))
        print('ct', sid, side, round(length), round(full, 1), meth, round(full_old, 1), flush=True)
        if length >= 180:
            r = dict(id=f'{sid}_{side}', length=round(length), ref=round(full, 2), ref_conf=meth, ref_old=round(full_old, 2))
            for w in (128, 100):
                try:
                    cm = mask_mesh(crop_top(m, sp, w), sp); v, c = nsa(cm); vo = nsa(cm, old=True)[0]
                except Exception:
                    v, c, vo = float('nan'), 'error', float('nan')
                r[f'w{w}'] = round(v, 2); r[f'w{w}_conf'] = c; r[f'w{w}_old'] = round(vo, 2)
            long_rows.append(r); print('long', r, flush=True)
    return long_rows, bil

ENS = ['TwoDPermuteConcat__dice', 'TwoDPermuteConcatModel__acc', 'UNet__dice', 'AttentionUnet__dice']
def part_d():
    rows = []
    for f in sorted(glob.glob(str(ROOT / 'ml/cache/s*_inp.npz'))):
        key = Path(f).name.replace('_inp.npz', '')
        gt = np.load(f)['msk'] > 0
        probs = [np.load(p).astype(np.float32) / 255 for e in ENS for p in glob.glob(str(ROOT / f'ml/cache/{key}__{e}=*.npy'))]
        if len(probs) != 4: continue
        pred = np.mean(probs, 0) > 0.5
        lab, n = ndi.label(pred); pred = lab == (np.argmax(np.bincount(lab.ravel())[1:]) + 1) if n else pred
        try:
            g, gc = nsa(mask_mesh(gt)); p, pc = nsa(mask_mesh(pred))
        except Exception:
            continue
        rows.append(dict(id=key, ct=round(g, 2), ct_conf=gc, recon=round(p, 2), recon_conf=pc)); print('recon', rows[-1], flush=True)
    return rows

if __name__ == '__main__':
    t0 = time.time(); out = {}
    prev = ROOT / 'ml/results_nsa.json'
    a = json.load(open(prev))['synthetic'] if prev.exists() and 'synthetic' in json.load(open(prev)) else part_a()
    out['synthetic'] = a
    out['synthetic_summary'] = {f'{k}_{v}': stats([r[k] - r['true'] for r in a if r['variant'] == v]) for k in ('new', 'old') for v in ('full', 'w128', 'w100')}
    out['synthetic_summary'].update({f'new_{v}_measured_only': dict(stats([r['new'] - r['true'] for r in a if r['variant'] == v and r['confidence'] == 'measured']),
                                     n_flagged=sum(1 for r in a if r['variant'] == v and r['confidence'] != 'measured')) for v in ('full', 'w128', 'w100')})
    print('A', json.dumps(out['synthetic_summary']), flush=True); json.dump(out, open(ROOT / 'ml/results_nsa.json', 'w'), indent=1, default=float)
    d = part_d(); out['recon'] = d; out['recon_summary'] = stats([r['recon'] - r['ct'] for r in d])
    out['recon_summary_both_measured'] = stats([r['recon'] - r['ct'] for r in d if r['ct_conf'] == 'measured' and r['recon_conf'] == 'measured'])
    print('D', json.dumps(out['recon_summary']))
    json.dump(out, open(ROOT / 'ml/results_nsa.json', 'w'), indent=1, default=float)
    long_rows, bil = part_bc(); out['ct_long'] = long_rows
    out['ct_long_summary'] = {f'{w}{o}': stats([r[f'w{w}{o}'] - r['ref' + o] for r in long_rows]) for w in (128, 100) for o in ('', '_old')}
    out['ct_long_summary'].update({f'{w}_measured_only': dict(stats([r[f'w{w}'] - r['ref'] for r in long_rows if r[f'w{w}_conf'] == 'measured']),
                                   n_flagged=sum(1 for r in long_rows if r[f'w{w}_conf'] != 'measured')) for w in (128, 100)})
    pairs = [v for v in bil.values() if 'left' in v and 'right' in v]
    out['bilateral_summary'] = {'new_all': stats([p['left']['new'] - p['right']['new'] for p in pairs])}
    mp = [p for p in pairs if p['left']['conf'] == 'measured' and p['right']['conf'] == 'measured']
    out['bilateral_summary']['new_both_measured'] = dict(stats([p['left']['new'] - p['right']['new'] for p in mp]), n_pairs_total=len(pairs))
    out['ct_confidence_counts'] = {c: sum(1 for v in bil.values() for sd in v.values() if sd['conf'] == c) for c in ('measured', 'low_short_shaft', 'unavailable')}
    allv = [v[s]['new'] for v in bil.values() for s in v if v[s]['conf'] == 'measured']; allo = [v[s]['old'] for v in bil.values() for s in v]
    out['ct_distribution'] = dict(new_measured=dict(n=len(allv), mean=round(float(np.nanmean(allv)), 1), sd=round(float(np.nanstd(allv)), 1)))
    out['ct_all'] = bil
    print('B', json.dumps(out['ct_long_summary']), '\nC', json.dumps(out['bilateral_summary']), json.dumps(out['ct_distribution']), flush=True)
    out['runtime_s'] = round(time.time() - t0)
    json.dump(out, open(ROOT / 'ml/results_nsa.json', 'w'), indent=1, default=float)
