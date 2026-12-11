"""Biplanar (AP + Lateral) clinical radiographs -> 3D proximal femur STL + JSON (schema 1.0).

Pipeline (each stage is measured in ml/README_xray.md):
  1. overlay/frame/collimator masking            (real_xray.suppress_overlays / valid_mask)
  2. femoral-head circle refinement in both views (real_xray.refine_head_circle)
  3. scale to 1 mm/px + shared-height alignment into the NAAMII network frame (real_xray.to_network_frame)
  4. clinical -> DRR appearance translation       (learned 2D U-Net; fallback: Gaussian background subtraction)
  5. probability-averaging ensemble of NAAMII checkpoints (strict-loaded, 0 missing keys)
  6. largest component + hole filling, 0.5 mm supersampled marching cubes, Taubin smoothing
  7. optional shaft extension below the 128 mm field of view from the two silhouettes (labelled as such)
A single radiograph is never enough: both views are required.
"""
from __future__ import annotations
import hashlib, json
from dataclasses import dataclass, field
from pathlib import Path
import numpy as np, torch, trimesh
from scipy import ndimage as ndi
from skimage.measure import marching_cubes
from ml import real_xray as RX, preprocess as P, xrayto3d_models as X

ROOT = Path(__file__).resolve().parents[1]
CKPT_DIR = ROOT / 'experiment_log_dir' / 'femur'
DEFAULT_ENSEMBLE = [   # chosen on calibration subjects, see ml/results_ensemble.json
    ('TwoDPermuteConcat', 'TwoDPermuteConcat/checkpoints/epoch=38-step=3822-val_dice=0.94.ckpt'),
    ('TwoDPermuteConcat', 'TwoDPermuteConcatModel/checkpoints/epoch=36-step=3663-val_loss=0.06-val_acc=0.94.ckpt'),
    ('UNet', 'UNet/checkpoints/epoch=38-step=3822-val_dice=0.93.ckpt'),
    ('AttentionUnet', 'AttentionUnet/checkpoints/epoch=40-step=4000-val_dice=0.94.ckpt'),
]

def device():
    return 'cuda' if torch.cuda.is_available() else ('mps' if torch.backends.mps.is_available() else 'cpu')

_MODELS: dict = {}
def get_models(ensemble=DEFAULT_ENSEMBLE, dev=None):
    dev = dev or device(); out = []
    for name, rel in ensemble:
        key = (rel, dev)
        if key not in _MODELS:
            m, r = X.load(CKPT_DIR / rel, name, dev)
            assert not r.missing_keys and not r.unexpected_keys
            _MODELS[key] = m
        out.append((name, _MODELS[key]))
    return out

_TRANSLATOR = {}
def get_translator(path=ROOT / 'ml' / 'translator_femur.pt', dev=None):
    from ml.train_translator import make_net
    path = Path(path)
    if not path.exists(): return None
    dev = dev or device()
    if (path, dev) not in _TRANSLATOR:
        net = make_net(); net.load_state_dict(torch.load(path, map_location='cpu')); _TRANSLATOR[(path, dev)] = net.to(dev).eval()
    return _TRANSLATOR[(path, dev)]

def to_drr_like(img, valid, view, method='translator'):
    if method == 'translator' and (net := get_translator()) is not None:
        from ml.train_translator import translate
        out = translate(net, img, view)
    else:
        method = 'bgsub_gauss_s40'; out = P.bgsub_gauss(img, 40)
    out = out * ndi.gaussian_filter(valid.astype(np.float32), 1.0)     # outside the film = air (0), like the DRR
    return P.mm01(out), method

@torch.no_grad()
def ensemble_prob(ap, lat, models, tta_shifts=((0, 0),)):
    dev = next(models[0][1].parameters()).device; ps = []
    for name, m in models:
        for dy, dx in tta_shifts:          # small in-plane shifts (same I shift in both views)
            a = np.roll(ap, (dy, dx), (0, 1)); l = np.roll(lat, (dx * 0, dy), (0, 1))
            T = lambda z: torch.from_numpy(np.ascontiguousarray(z, np.float32))[None, None].to(dev)
            p = torch.sigmoid(X.predict_logits(m, name, T(a), T(l)).float())[0, 0].cpu().numpy()
            ps.append(np.roll(p, (-dy, -dx), (1, 2)))
    return np.mean(ps, 0), np.std(ps, 0)

def clean_mask(prob, thr=0.5):
    m = prob > thr; lab, n = ndi.label(m)
    if n > 1: m = lab == 1 + int(np.argmax(ndi.sum(m, lab, range(1, n + 1))))
    return ndi.binary_fill_holes(m)

def reprojection_agreement(mask, ap_drr, lat_drr, ap_valid, lat_valid):
    """How well the 3D shape's shadows match bone in each input (no ground truth on real films):
    Dice between the projected mask and an Otsu bone silhouette of the DRR-like input, inside valid film."""
    from skimage.filters import threshold_otsu
    out = {}
    for k, img, proj, v in (('ap', ap_drr, mask.any(0), ap_valid), ('lat', lat_drr, mask.any(2), lat_valid)):
        sil = ndi.binary_fill_holes(ndi.binary_opening(img > threshold_otsu(img[v]), iterations=2)) & v
        out[f'{k}_silhouette_dice'] = round(float(2 * (sil & proj & v).sum() / ((sil & v).sum() + (proj & v).sum() + 1e-8)), 3)
    return out

def mesh_from_prob(prob, mask, supersample=2, smooth_iters=20, target_faces=90000):
    """Marching cubes on the (masked, lightly smoothed) probability at 0.5 mm, Taubin smoothing.
    Returns a mesh in RAS millimetres (x=Right, y=Anterior, z=Superior), z=0 at the most distal vertex."""
    p = np.where(ndi.binary_dilation(mask, iterations=2), prob, 0).astype(np.float32)
    p = ndi.gaussian_filter(np.pad(p, 4), 0.8)
    if supersample > 1: p = ndi.zoom(p, supersample, order=1)
    sp = 1.0 / supersample
    v, f, _, _ = marching_cubes(p, 0.5, spacing=(sp, sp, sp))
    v -= 4                                             # undo padding (in mm)
    ras = np.c_[v[:, 2], -v[:, 0], -v[:, 1]]           # (P,I,R) voxel axes -> RAS
    mesh = trimesh.Trimesh(ras, f, process=True)
    parts = mesh.split(only_watertight=False)
    if len(parts) > 1: mesh = max(parts, key=lambda q: len(q.faces))
    if len(mesh.faces) > target_faces:
        try:
            import fast_simplification
            v2, f2 = fast_simplification.simplify(mesh.vertices, mesh.faces, 1 - target_faces / len(mesh.faces))
            mesh = trimesh.Trimesh(v2, f2, process=True)
        except ImportError:
            pass
    if not mesh.is_watertight:
        try:
            import pymeshfix
            v2, f2 = pymeshfix.clean_from_arrays(np.array(mesh.vertices, dtype=np.float64), np.array(mesh.faces, dtype=np.int32)); mesh = trimesh.Trimesh(v2, f2, process=True)
        except ImportError:
            trimesh.repair.fill_holes(mesh)
    trimesh.smoothing.filter_taubin(mesh, iterations=smooth_iters)
    if mesh.volume < 0: mesh.invert()
    trimesh.repair.fix_normals(mesh)
    return mesh

@dataclass
class Result:
    mesh: trimesh.Trimesh
    prob: np.ndarray
    mask: np.ndarray
    ap_net: np.ndarray
    lat_net: np.ndarray
    ap_valid: np.ndarray
    lat_valid: np.ndarray
    info: dict = field(default_factory=dict)

def reconstruct(ap_path, lat_path, ap_head_rough, lat_head_rough, *, side='left', flip_lat='auto',
                ap_mm_px=None, lat_mm_px=None, method='translator', ensemble=DEFAULT_ENSEMBLE,
                ap_arc=(150, 390), lat_arc=(170, 370), extend_shaft=True) -> Result:
    """ap_head_rough / lat_head_rough: rough (cx, cy, r) of the femoral head in each image (pixels).
    side: 'left' or 'right' femur (the networks were trained on left femurs; right is mirrored in and out)."""
    ap = RX.suppress_overlays(RX.load_gray(ap_path)); lat = RX.suppress_overlays(RX.load_gray(lat_path))
    aph = RX.refine_head_circle(ap, *ap_head_rough, arc=ap_arc)[:3]
    lth = RX.refine_head_circle(lat, *lat_head_rough, arc=lat_arc)[:3]
    models = get_models(ensemble)
    cands = [False, True] if flip_lat == 'auto' else [bool(flip_lat)]
    best = None
    for fl in cands:
        a, l, av, lv, s_ap, s_lat = RX.to_network_frame(ap, lat, aph, lth, ap_mm_px, lat_mm_px, flip_lat=fl, mirror=(side == 'right'))
        a_d, used = to_drr_like(a, av, 0, method); l_d, _ = to_drr_like(l, lv, 1, method)
        prob, sd = ensemble_prob(a_d, l_d, models)
        mask = clean_mask(prob)
        agree = reprojection_agreement(mask, a_d, l_d, av, lv)
        conf = float(np.mean(np.abs(2 * prob[prob > 0.1] - 1)))            # 1 = fully confident voxels
        score = conf + 0.5 * (agree['ap_silhouette_dice'] + agree['lat_silhouette_dice'])
        cand = dict(flip_lat=fl, a=a_d, l=l_d, av=av, lv=lv, prob=prob, mask=mask, score=score, conf=conf,
                    agree=agree, s_ap=s_ap, s_lat=s_lat, used=used, model_disagreement=float(sd[prob > 0.1].mean()))
        if best is None or score > best['score']: best = cand
        print(f'flip_lat={fl}: confidence={conf:.3f} {agree} score={score:.3f}')
    shaft_stats = {}
    prob_m, mask_m = best['prob'], best['mask']
    if extend_shaft:
        from ml import shaft
        apv, ltv = RX.valid_mask(ap), RX.valid_mask(lat)
        ap_i, lat_i, aph_i, lth_i = RX.fill_invalid(ap, apv), RX.fill_invalid(lat, ltv), aph, lth
        if side == 'right':
            ap_i, apv = ap_i[:, ::-1], apv[:, ::-1]; aph_i = (ap.shape[1] - 1 - aph[0],) + tuple(aph[1:])
        if best['flip_lat']:
            lat_i, ltv = lat_i[:, ::-1], ltv[:, ::-1]; lth_i = (lat.shape[1] - 1 - lth[0],) + tuple(lth[1:])
        try:
            vol, pad, shaft_stats = shaft.extend(best['mask'], ap_i, lat_i, apv, ltv, aph_i, lth_i, best['s_ap'], best['s_lat'])
            prob_m = vol.astype(np.float32); prob_m[pad:pad + 128, :128, pad:pad + 128] = np.where(
                vol[pad:pad + 128, :128, pad:pad + 128] == best['mask'], best['prob'], vol[pad:pad + 128, :128, pad:pad + 128])
            mask_m = vol
        except Exception as e:          # never fail the reconstruction because of the optional extension
            shaft_stats = {'shaft_extension_error': str(e)}
    mesh = mesh_from_prob(prob_m, mask_m)
    if side == 'right':                                  # mirror back to a right femur
        mesh.vertices[:, 0] *= -1; mesh.invert()
    info = dict(flip_lat=best['flip_lat'], preprocessing=best['used'], confidence=round(best['conf'], 3),
                ensemble_member_sd=round(best['model_disagreement'], 3), **best['agree'],
                ap_head_px=[round(x, 1) for x in aph], lat_head_px=[round(x, 1) for x in lth],
                ap_mm_per_px=round(best['s_ap'], 4), lat_mm_per_px=round(best['s_lat'], 4),
                scale_source='given pixel spacing' if ap_mm_px else f'femoral-head radius prior {RX.HEAD_RADIUS_PRIOR_MM} mm',
                ensemble=[n for n, _ in ensemble], side=side, shaft_extension=shaft_stats or None)
    return Result(mesh, best['prob'], best['mask'], best['a'], best['l'], best['av'], best['lv'], info)

def export(res: Result, out_dir, case_id, drr_benchmark: dict | None = None, ap_path=None, lat_path=None):
    out_dir = Path(out_dir); out_dir.mkdir(parents=True, exist_ok=True)
    previews = {}
    for key, src in (('ap_preview', ap_path), ('lat_preview', lat_path)):
        if src:
            from PIL import Image
            name = f"{case_id}_{key.split('_')[0]}.png"; Image.open(src).convert('RGB').save(out_dir / name); previews[key] = name
    m = res.mesh.copy(); m.vertices -= [m.centroid[0], m.centroid[1], m.bounds[0, 2]]
    stl = out_dir / f'{case_id}.stl'; m.export(stl)
    meta = {
        'schema_version': '1.0', 'case_id': case_id, 'anatomy': 'hip_femur', 'modality': 'biplanar_xray',
        'source_views': ['AP', 'Lateral'],
        'model_name': 'xrayto3D-benchmark ensemble (' + ' + '.join(res.info['ensemble']) + ') + clinical->DRR translator',
        'units': 'mm', 'coordinate_frame': 'RAS (x=Right, y=Anterior, z=Superior), z=0 at distal cut',
        'anatomy_note': ('proximal femur from the network (128 mm field of view); shaft below it built from the two '
                         'radiographic silhouettes (elliptical sections), not predicted') if res.info.get('shaft_extension') else '',
        'is_synthetic': False, 'fallback_mode': False,
        'extents_mm': [round(float(e), 1) for e in m.extents], 'watertight': bool(m.is_watertight),
        'volume_cm3': round(float(m.volume) / 1000, 1), 'faces': int(len(m.faces)),
        'sha256': hashlib.sha256(stl.read_bytes()).hexdigest(),
        'reconstruction_qa': res.info, **previews,
        'accuracy_reference': drr_benchmark or {},
        'notes': ('Approximate, demo-grade. Decision-support prototype, not for clinical use. '
                  '3D shape inferred from TWO radiographs (AP + Lateral); a single view is not sufficient. '
                  'Networks were trained on CT-derived DRRs (TotalSegmentator, left proximal femur, 128 mm cube); '
                  'accuracy_reference gives held-out DRR Dice and simulated-clinical Dice, NOT accuracy on this film, '
                  'which has no ground truth. Absolute scale: ' + res.info['scale_source'] + '.'),
    }
    (out_dir / f'{case_id}.json').write_text(json.dumps(meta, indent=2))
    return stl, meta
