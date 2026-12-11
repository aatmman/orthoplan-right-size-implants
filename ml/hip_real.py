"""Biplanar pelvis radiographs (AP pelvis + lateral pelvis) -> NAAMII TotalSeg-Hips network frame -> 3D pelvis STL.

Network frame (identical to training): 128^3 voxels of 2.25 mm (288 mm cube), PIR, centred on the centroid of the
hip_left + hip_right + sacrum label. AP_net[I, R] = fliplr(AP view), LAT_net[P, I] = transpose(LAT view), exactly as
upstream PILReader(reverse_indexing) + Image.rotate(90) + Resize(align_corners) produce from the training PNGs.

Landmarks: the two femoral-head centres on the AP film fix position, in-plane tilt and (if the pixel spacing is unknown)
scale, using the mean training-frame positions in ml/hip_layout.json. On the lateral film the two heads superimpose; their
common centre fixes position, and the head radius relative to the AP film fixes the scale.
Absolute size without a given pixel spacing comes from the population inter-head distance: an ASSUMPTION.
  python ml/hip_real.py layout     # compute ml/hip_layout.json from hip TRAIN-split CTs with femur masks
"""
from __future__ import annotations
import json, sys
from dataclasses import dataclass, field
from pathlib import Path
import numpy as np, torch
from scipy import ndimage as ndi
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ml import drr, real_xray as RX, preprocess as P, xrayto3d_models as X

ROOT = Path(__file__).resolve().parents[1]
CKPT_DIR = ROOT / 'experiment_log_dir' / 'hip'
LAYOUT_PATH = ROOT / 'ml' / 'hip_layout.json'
VOX = drr.HIP_RES; N = drr.HIP_NET

# ---------------------------------------------------------------- training-frame layout
def _head_centres_mm(ct_path, seg_paths, femur_paths):
    """Femoral-head centres (P, I, R) in net voxels for [patient-right, patient-left] femurs, radius in mm."""
    import SimpleITK as sitk
    from ml.layout import head_sphere
    ct = drr.read_image(ct_path); seg = drr.hip_label(seg_paths)
    f = sitk.LabelShapeStatisticsImageFilter(); f.Execute(seg); centre = np.array(f.GetCentroid(1))
    out = []
    for fp in femur_paths:
        fm = drr._lcc(drr.read_image(fp, sitk.sitkUInt8))
        _, m = drr.pir_grid(ct, fm, centre, drr.HIP_FOV, 1.0)         # 1 mm grid, same centre as the network frame
        c, r = head_sphere(m > 0)
        out.append(((c - (drr.HIP_FOV - 1) / 2) / VOX + (N - 1) / 2, r))
    return out

def compute_layout():
    from ml.fetch_hip_subset import hip_split, OUT
    rows = []
    for s in hip_split('train'):
        d = OUT / s; segs = [d / f'segmentations/{g}.nii.gz' for g in ('hip_left', 'hip_right', 'sacrum')]
        fems = [d / 'segmentations/femur_right.nii.gz', d / 'segmentations/femur_left.nii.gz']
        if not all(p.exists() for p in [d / 'ct.nii.gz'] + segs + fems): continue
        try:
            (cr, rr), (cl, rl) = _head_centres_mm(d / 'ct.nii.gz', segs, fems)
        except Exception as e:
            print('skip', s, e); continue
        rows.append(dict(s=s, right=cr.tolist(), left=cl.tolist(), r_mm=[rr, rl], dist_mm=float(np.linalg.norm(cr - cl) * VOX)))
        print(s, np.round(cr, 1), np.round(cl, 1), round(rows[-1]['dist_mm'], 1), flush=True)
    R, L = np.array([r['right'] for r in rows]), np.array([r['left'] for r in rows])
    D = np.array([r['dist_mm'] for r in rows]); rad = np.array([r['r_mm'] for r in rows]).ravel()
    lay = dict(n=len(rows), head_right_PIR=R.mean(0).tolist(), head_left_PIR=L.mean(0).tolist(),
               head_right_sd=R.std(0).tolist(), head_left_sd=L.std(0).tolist(),
               inter_head_mm=float(D.mean()), inter_head_sd_mm=float(D.std()), head_radius_mm=float(rad.mean()),
               voxel_mm=VOX, subjects=[r['s'] for r in rows])
    LAYOUT_PATH.write_text(json.dumps(lay, indent=1)); print(json.dumps({k: v for k, v in lay.items() if k != 'subjects'}, indent=1))
    return lay

def layout():
    return json.loads(LAYOUT_PATH.read_text())

# ---------------------------------------------------------------- film -> network frame
def hip_valid_mask(im, margin=3, sat=0.98, dark=0.02, min_area=500):
    """True where the film has anatomy. Unlike the femur-screenshot mask (real_xray.valid_mask), smooth bright regions
    are KEPT: on a pelvis film the soft tissue / bone centre is bright and flat. Removed: black padding / collimation and
    truly saturated (>= 98%) blocks, each only where it is connected to the film edge, and a small frame margin."""
    v = np.zeros_like(im, bool); v[margin:-margin, margin:-margin] = True
    edge = np.zeros_like(im, bool); edge[[0, -1], :] = True; edge[:, [0, -1]] = True
    for bad in (ndi.binary_opening(im <= dark, iterations=1), ndi.binary_opening(im >= sat, iterations=2)):
        lab, n = ndi.label(bad)
        if n:
            keep = [i for i in np.unique(lab[edge & bad]) if i and (lab == i).sum() >= min_area]
            v &= ~ndi.binary_dilation(np.isin(lab, keep), iterations=3)
    return v

def _sample(im, rows_src, cols_src, blur_px):
    src = ndi.gaussian_filter(im, blur_px) if blur_px > 0.3 else im
    out = ndi.map_coordinates(src, [rows_src, cols_src], order=1, mode='nearest')
    valid = (rows_src >= 0) & (rows_src <= im.shape[0] - 1) & (cols_src >= 0) & (cols_src <= im.shape[1] - 1)
    return out.astype(np.float32), valid

def to_hip_frame(ap_img, lat_img, ap_heads, lat_head, ap_mm_px=None, lat_mm_px=None, flip_lat=False, ap_valid=None, lat_valid=None,
                 shift=(0.0, 0.0, 0.0)):
    """ap_heads: ((cx, cy, r) patient-RIGHT head, (cx, cy, r) patient-LEFT head) in AP view pixels (standard display:
    patient right on the viewer's left). lat_head: (cx, cy, r) of the superimposed heads in the lateral view.
    shift (P, I, R voxels) moves where the heads are placed relative to the mean training layout (used by re-centring).
    Returns AP_net (I,R), LAT_net (P,I), validity masks, mm/px of each film, and the scale source."""
    lay = layout()
    ap_valid = hip_valid_mask(ap_img) if ap_valid is None else ap_valid
    lat_valid = hip_valid_mask(lat_img) if lat_valid is None else lat_valid
    ap_img, lat_img = RX.fill_invalid(ap_img, ap_valid), RX.fill_invalid(lat_img, lat_valid)
    hr, hl = np.array(lay['head_right_PIR']) + np.asarray(shift), np.array(lay['head_left_PIR']) + np.asarray(shift)
    # AP: view-orientation crop V[I, c] with c = (N-1) - R; complex similarity z_view = a * z_net + b, z = col + 1j*row
    t1, t2 = complex((N - 1) - hr[2], hr[1]), complex((N - 1) - hl[2], hl[1])
    p1, p2 = complex(ap_heads[0][0], ap_heads[0][1]), complex(ap_heads[1][0], ap_heads[1][1])
    a = (p2 - p1) / (t2 - t1)
    if ap_mm_px:                                             # keep the measured tilt, impose the true scale
        a = a / abs(a) * (VOX / ap_mm_px); scale_src = 'given pixel spacing'
    else:
        a = a / abs(a) * (abs(p2 - p1) / (lay['inter_head_mm'] / VOX)); scale_src = f"population inter-head distance {lay['inter_head_mm']:.0f} mm"
    s_ap = VOX / abs(a)                                      # mm per AP film pixel
    b = (p1 + p2) / 2 - a * (t1 + t2) / 2
    rr, cc = np.mgrid[0:N, 0:N].astype(np.float64); z = a * (cc + 1j * rr) + b
    ap_v, ap_ok = _sample(ap_img, z.imag, z.real, 0.5 * (VOX / s_ap - 1))
    ap_ok &= _sample(ap_valid.astype(np.float32), z.imag, z.real, 0)[0] > 0.5
    # LAT: one landmark; scale from AP via the head radius (same physical head in both films)
    r_ap = 0.5 * (ap_heads[0][2] + ap_heads[1][2])
    s_lat = lat_mm_px or s_ap * r_ap / lat_head[2]
    if flip_lat:
        lat_img, lat_valid = lat_img[:, ::-1], lat_valid[:, ::-1]; lat_head = (lat_img.shape[1] - 1 - lat_head[0],) + tuple(lat_head[1:])
    hp, hi = 0.5 * (hr[0] + hl[0]), 0.5 * (hr[1] + hl[1])   # superimposed head centre (P, I)
    k = VOX / s_lat                                          # film px per net voxel
    ys = lat_head[1] + (rr - hi) * k; xs = lat_head[0] + (cc - hp) * k   # view crop W[I, P]
    lat_v, lat_ok = _sample(lat_img, ys, xs, 0.5 * (k - 1))
    lat_ok &= _sample(lat_valid.astype(np.float32), ys, xs, 0)[0] > 0.5
    return (np.ascontiguousarray(ap_v[:, ::-1]), np.ascontiguousarray(lat_v.T), np.ascontiguousarray(ap_ok[:, ::-1]),
            np.ascontiguousarray(lat_ok.T), float(s_ap), float(s_lat), scale_src)

# ---------------------------------------------------------------- models
def device():
    return 'cuda' if torch.cuda.is_available() else ('mps' if torch.backends.mps.is_available() else 'cpu')

def default_ensemble():
    sel = json.load(open(ROOT / 'ml/results_hip.json'))['selected']          # chosen on calibration subjects
    paths = {}
    for p in sorted(CKPT_DIR.glob('*/checkpoints/*.ckpt')):                   # same tag rule as ml/bench_hip.ckpts
        name, stem = p.parts[-3], p.stem
        tag = name + '__' + ('acc=' + stem.split('val_acc=')[1] if 'val_acc=' in stem else 'dice=' + stem.split('val_dice=')[1])
        paths[tag] = (name, p)
    return [(paths[t][0], paths[t][1], t) for t in sel]

_M, _T = {}, {}
def get_models(dev=None):
    dev = dev or device(); out = []
    for name, path, tag in default_ensemble():
        if (path, dev) not in _M:
            m, r = X.load(path, name, dev); assert not r.missing_keys and not r.unexpected_keys; _M[(path, dev)] = m
        out.append((name, _M[(path, dev)]))
    return out

def to_drr_like(img, valid, view, method='translator', dev=None):
    from ml.train_translator import make_net, translate
    w = ROOT / 'ml/translator_hip.pt'; dev = dev or device()
    if method == 'translator' and w.exists():
        if dev not in _T:
            net = make_net(); net.load_state_dict(torch.load(w, map_location='cpu')); _T[dev] = net.to(dev).eval()
        out = translate(_T[dev], img, view)
    else:
        method = 'bgsub_gauss_s18'; out = P.bgsub_gauss(img, 18)
    out = out * ndi.gaussian_filter(valid.astype(np.float32), 1.0)
    return P.mm01(out), method

@torch.no_grad()
def ensemble_prob(ap, lat, models):
    dev = next(models[0][1].parameters()).device
    T = lambda z: torch.from_numpy(np.ascontiguousarray(z, np.float32))[None, None].to(dev)
    ps = [torch.sigmoid(X.predict_logits(m, n, T(ap), T(lat)).float())[0, 0].cpu().numpy() for n, m in models]
    return np.mean(ps, 0), np.std(ps, 0)

def clean_mask(prob, thr=0.5, min_frac=0.05):
    """Keep components >= 5% of the largest (pelvis is one ring, but thin pubic rami may split at 2.25 mm)."""
    m = prob > thr; lab, n = ndi.label(m)
    if n > 1:
        sz = ndi.sum(m, lab, range(1, n + 1)); m = np.isin(lab, 1 + np.where(sz >= min_frac * sz.max())[0])
    return m

def mesh_from_prob(prob, mask):
    from ml.xray_to_stl import mesh_from_prob as mfp
    mesh = mfp(prob, mask, supersample=2, smooth_iters=15, target_faces=150000)
    mesh.vertices *= VOX                                      # voxel units -> mm (RAS)
    return mesh

@dataclass
class Result:
    mesh: object; prob: np.ndarray; mask: np.ndarray; ap_net: np.ndarray; lat_net: np.ndarray
    ap_valid: np.ndarray; lat_valid: np.ndarray; info: dict = field(default_factory=dict)

def reconstruct(ap_path_or_img, lat_path_or_img, ap_heads_rough, lat_head_rough, *, ap_mm_px=None, lat_mm_px=None,
                flip_lat='auto', method='translator', refine=True, make_mesh=True, recentre=3) -> Result:
    """Both films are required. ap_heads_rough = ((cx,cy,r) patient-right head, (cx,cy,r) patient-left head)."""
    from ml.xray_to_stl import reprojection_agreement
    load = lambda x: RX.suppress_overlays(RX.load_gray(x)) if isinstance(x, (str, Path)) else np.asarray(x, np.float32)
    ap, lat = load(ap_path_or_img), load(lat_path_or_img)
    if refine:
        aph = tuple(RX.refine_head_circle(ap, *h)[:3] for h in ap_heads_rough)
        lth = RX.refine_head_circle(lat, *lat_head_rough)[:3]
    else:
        aph, lth = tuple(ap_heads_rough), tuple(lat_head_rough)
    models = get_models(); best = None
    for fl in ([False, True] if flip_lat == 'auto' else [bool(flip_lat)]):
        shift = np.zeros(3); moves = []
        for it in range(recentre + 1):
            a, l, av, lv, s_ap, s_lat, ssrc = to_hip_frame(ap, lat, aph, lth, ap_mm_px, lat_mm_px, flip_lat=fl, shift=shift)
            a_d, used = to_drr_like(a, av, 0, method); l_d, _ = to_drr_like(l, lv, 1, method)
            prob, sd = ensemble_prob(a_d, l_d, models); mask = clean_mask(prob)
            if it == recentre or not mask.any(): break
            # the training frame is centred on the pelvis-label centroid: move the frame so the predicted centroid is central
            d = np.argwhere(mask).mean(0) - (N - 1) / 2
            d = np.clip(d, -12, 12); shift = shift - d; moves.append(np.round(d * VOX, 1).tolist())
            if np.abs(d).max() < 0.5: break
        agree = reprojection_agreement(mask, a_d, l_d, av, lv)
        conf = float(np.mean(np.abs(2 * prob[prob > 0.1] - 1))) if (prob > 0.1).any() else 0.0
        score = conf + 0.5 * (agree['ap_silhouette_dice'] + agree['lat_silhouette_dice'])
        c = dict(flip_lat=fl, a=a_d, l=l_d, av=av, lv=lv, prob=prob, mask=mask, conf=conf, agree=agree, score=score,
                 s_ap=s_ap, s_lat=s_lat, ssrc=ssrc, used=used, moves=moves, shift=shift.tolist(), sd=float(sd[prob > 0.1].mean()) if (prob > 0.1).any() else 0.0)
        if best is None or score > best['score']: best = c
    info = dict(flip_lat=best['flip_lat'], preprocessing=best['used'], confidence=round(best['conf'], 3),
                ensemble_member_sd=round(best['sd'], 3), **best['agree'],
                ap_heads_px=[[round(v, 1) for v in h] for h in aph], lat_head_px=[round(v, 1) for v in lth],
                ap_mm_per_px=round(best['s_ap'], 4), lat_mm_per_px=round(best['s_lat'], 4), scale_source=best['ssrc'],
                recentring_moves_mm=best['moves'],
                ensemble=[t for _, _, t in default_ensemble()], voxel_mm=VOX, field_of_view_mm=drr.HIP_FOV)
    mesh = mesh_from_prob(best['prob'], best['mask']) if make_mesh else None
    return Result(mesh, best['prob'], best['mask'], best['a'], best['l'], best['av'], best['lv'], info)

def export(res: Result, out_dir, case_id, accuracy_reference=None, ap_path=None, lat_path=None):
    import hashlib
    from PIL import Image
    out_dir = Path(out_dir); out_dir.mkdir(parents=True, exist_ok=True); previews = {}
    for key, src in (('ap_preview', ap_path), ('lat_preview', lat_path)):
        if src:
            name = f"{case_id}_{key.split('_')[0]}.png"; Image.open(src).convert('RGB').save(out_dir / name); previews[key] = name
    m = res.mesh.copy(); m.vertices -= [m.centroid[0], m.centroid[1], m.bounds[0, 2]]
    stl = out_dir / f'{case_id}.stl'; m.export(stl)
    meta = {'schema_version': '1.0', 'case_id': case_id, 'anatomy': 'pelvis', 'modality': 'biplanar_xray',
            'source_views': ['AP', 'Lateral'], 'model_name': 'xrayto3D-benchmark hip ensemble (' + ' + '.join(res.info['ensemble']) + ') + clinical->DRR translator',
            'units': 'mm', 'coordinate_frame': 'RAS (x=Right, y=Anterior, z=Superior), z=0 at the most inferior vertex',
            'anatomy_note': 'both hip bones + sacrum as one surface (NAAMII TotalSeg-Hips label), 2.25 mm network voxels',
            'is_synthetic': False, 'fallback_mode': False,
            'extents_mm': [round(float(e), 1) for e in m.extents], 'watertight': bool(m.is_watertight),
            'volume_cm3': round(float(m.volume) / 1000, 1), 'faces': int(len(m.faces)),
            'sha256': hashlib.sha256(stl.read_bytes()).hexdigest(), 'reconstruction_qa': res.info, **previews,
            'accuracy_reference': accuracy_reference or {},
            'notes': ('Approximate, demo-grade. Decision-support prototype, not for clinical use. 3D shape inferred from TWO '
                      'radiographs (AP pelvis + lateral pelvis); a single view is not sufficient. accuracy_reference gives held-out '
                      'DRR and simulated-film Dice, NOT accuracy on this film. Absolute scale: ' + res.info['scale_source'] + '.')}
    (out_dir / f'{case_id}.json').write_text(json.dumps(meta, indent=2))
    return stl, meta

if __name__ == '__main__':
    if sys.argv[1] == 'layout': compute_layout()
