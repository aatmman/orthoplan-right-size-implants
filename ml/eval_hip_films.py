"""End-to-end check of the real-film pelvis path on held-out hip TEST subjects.
For each subject: render a full-size simulated AP pelvis film and a true lateral pelvis film from CT (full body thickness,
random display LUT / blur / noise as in sim_clinical.render), at a random pixel size (0.5-1.0 mm), in-plane tilt (+-6 deg)
and offset. Femoral-head circles are given with deliberate error (+-4 px centre, +-10% radius) and then refined, exactly
as a user's rough clicks would be. The film then goes through hip_real.reconstruct, and the 3D result is scored against
the CT pelvis mask in the network frame. Parallel-beam rendering (no magnification) - real films add that.
Usage: python ml/eval_hip_films.py"""
import sys, json, zlib, warnings; warnings.filterwarnings('ignore')
from pathlib import Path; sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import numpy as np, SimpleITK as sitk
from scipy import ndimage as ndi
from ml import drr, sim_clinical as S, hip_real as H
from ml.bench_hip import EVAL, inputs
from ml.fetch_hip_subset import OUT as DATA
from ml.metrics import dice, surface_metrics
ROOT = Path(__file__).resolve().parents[1]
SEGS = ('hip_left', 'hip_right', 'sacrum')

def components(ct, centre, shape):
    d = np.array([[0, 1, 0], [0, 0, -1], [-1, 0, 0]], float)
    ref = sitk.Image(list(shape), sitk.sitkFloat32); ref.SetSpacing([1.0] * 3); ref.SetDirection(d.T.flatten().tolist())
    ref.SetOrigin((centre - d.T @ ((np.array(shape) - 1) / 2)).tolist())
    v = np.clip(sitk.GetArrayFromImage(sitk.Resample(ct, ref, sitk.Transform(), sitk.sitkLinear, -1000.0, sitk.sitkFloat32)).transpose(2, 1, 0), -1000, 3000)
    return (v + 1000) / 1000, np.clip(v - 100, 0, None) / 1000

def film(img_mm, centre_rc, heads_rc, s, theta, out_shape, rng):
    """img_mm: 1 mm image indexed (row=I, col); returns film at s mm/px rotated by theta, and head positions in film px."""
    H_, W_ = out_shape; c0 = np.array([W_ / 2, H_ / 2]); R = np.array([[np.cos(theta), -np.sin(theta)], [np.sin(theta), np.cos(theta)]])
    yy, xx = np.mgrid[0:H_, 0:W_].astype(float)
    q = np.stack([xx - c0[0], yy - c0[1]], -1) @ R * s                    # film px -> mm (x, y) before rotation (R^-1 = R^T)
    cols, rows = q[..., 0] + centre_rc[1], q[..., 1] + centre_rc[0]
    sig = max(0, 0.5 * (s - 1))
    out = ndi.map_coordinates(ndi.gaussian_filter(img_mm, sig) if sig else img_mm, [rows, cols], order=1, mode='constant', cval=0)
    hp = [tuple(R @ (np.array([hc - centre_rc[1], hr - centre_rc[0]]) / s) + c0) for hr, hc in heads_rc]
    return out.astype(np.float32), hp

def make_films(sid, lay):
    """Simulated full-size AP + lateral pelvis films of one subject, with rough head circles and the true pixel sizes."""
    d = DATA / sid; fems = [d / 'segmentations/femur_right.nii.gz', d / 'segmentations/femur_left.nii.gz']
    if not all(p.exists() for p in fems): return None
    rng = np.random.default_rng(zlib.crc32(sid.encode()))
    ct = drr.read_image(d / 'ct.nii.gz'); seg = drr.hip_label([d / f'segmentations/{g}.nii.gz' for g in SEGS])
    f = sitk.LabelShapeStatisticsImageFilter(); f.Execute(seg); centre = np.array(f.GetCentroid(1))
    (cr, rr), (cl, rl) = H._head_centres_mm(d / 'ct.nii.gz', [d / f'segmentations/{g}.nii.gz' for g in SEGS], fems)
    off = lambda c: (np.asarray(c) - (H.N - 1) / 2) * H.VOX                 # net voxel -> mm offset from centroid (P, I, R)
    E = 400
    # AP film: integrate along P; image rows = I, cols = patient-left (= -R) ; centre index (E-1)/2
    w, b = components(ct, centre, (420, E, E)); apw, apb = w.sum(0), b.sum(0)
    ap_mm = S.render(apw[:, ::-1], apb[:, ::-1], rng)                       # [:, ::-1]: R axis -> patient-left axis
    c_ = (E - 1) / 2; hR, hL = off(cr), off(cl)
    heads_ap = [(c_ + hR[1], c_ - hR[2]), (c_ + hL[1], c_ - hL[2])]        # (row, col) in the 1 mm image
    s_ap = rng.uniform(0.5, 1.0); th = np.deg2rad(rng.uniform(-6, 6)); sh = rng.uniform(-30, 30, 2)
    ap_film, hp_ap = film(ap_mm, (c_ + sh[0], c_ + sh[1]), heads_ap, s_ap, th, (int(380 / s_ap), int(380 / s_ap)), rng)
    # LAT film: integrate along R (both hips superimposed); rows = I, cols = P (x increasing = posterior)
    w, b = components(ct, centre, (E, E, 420)); lw, lb = w.sum(2).T, b.sum(2).T
    lat_mm = S.render(lw, lb, rng)
    hm = 0.5 * (hR + hL); heads_lat = [(c_ + hm[1], c_ + hm[0])]
    s_lat = s_ap * rng.uniform(0.95, 1.05); sh2 = rng.uniform(-30, 30, 2)
    lat_film, hp_lat = film(lat_mm, (c_ + sh2[0], c_ + sh2[1]), heads_lat, s_lat, 0.0, (int(380 / s_lat), int(380 / s_lat)), rng)
    jit = lambda h, s: (float(h[0] + rng.uniform(-4, 4)), float(h[1] + rng.uniform(-4, 4)), float((lay['head_radius_mm'] / s) * rng.uniform(0.9, 1.1)))
    ap_rough = (jit(hp_ap[0], s_ap), jit(hp_ap[1], s_ap)); lat_rough = jit(hp_lat[0], s_lat)
    return dict(ap=ap_film, lat=lat_film, ap_rough=ap_rough, lat_rough=lat_rough, s_ap=float(s_ap), s_lat=float(s_lat),
                tilt_deg=float(np.rad2deg(th)))

if __name__ == '__main__':
    lay = H.layout(); rows = []
    if len(sys.argv) > 2 and sys.argv[1] == 'export':        # python ml/eval_hip_films.py export s0xxx out_dir
        from PIL import Image
        sid, out = sys.argv[2], Path(sys.argv[3]); out.mkdir(parents=True, exist_ok=True); fm = make_films(sid, lay)
        for k in ('ap', 'lat'): Image.fromarray((np.clip(fm[k], 0, 1) * 255).astype(np.uint8)).save(out / f'hip_sim_{k}.png')
        json.dump({k: fm[k] for k in ('ap_rough', 'lat_rough', 's_ap', 's_lat', 'tilt_deg')} | {'subject': sid},
                  open(out / 'hip_sim_films.json', 'w'), indent=1)
        np.savez_compressed(out / f'hip_{sid}_inp.npz', **inputs(sid)); print('exported', sid); sys.exit()
    for sid in EVAL:
        fm = make_films(sid, lay)
        if fm is None: continue
        gt = inputs(sid)['msk']; r = dict(subject=sid, mm_px=round(fm['s_ap'], 3), tilt_deg=round(fm['tilt_deg'], 1))
        for key, kw in (('prior_scale', {}), ('given_spacing', dict(ap_mm_px=fm['s_ap'], lat_mm_px=fm['s_lat']))):
            res = H.reconstruct(fm['ap'], fm['lat'], fm['ap_rough'], fm['lat_rough'], make_mesh=False, **kw)
            sm = surface_metrics(res.mask, gt, spacing=H.VOX)
            r[key] = dict(dice=round(dice(res.mask, gt) * 100, 2), hd95_mm=round(sm['hd95'], 2), flip_chosen=res.info['flip_lat'],
                          sil=(res.info['ap_silhouette_dice'], res.info['lat_silhouette_dice']))
        rows.append(r); print(r, flush=True)
    summ = {k: dict(n=len(rows), dice=round(float(np.mean([r[k]['dice'] for r in rows])), 2),
                    dice_median=round(float(np.median([r[k]['dice'] for r in rows])), 2),
                    hd95_mm=round(float(np.nanmean([r[k]['hd95_mm'] for r in rows])), 2),
                    lat_orientation_correct=int(sum(not r[k]['flip_chosen'] for r in rows))) for k in ('prior_scale', 'given_spacing')}
    print(json.dumps(summ, indent=1))
    med = summ['prior_scale']['dice_median']                  # demo case for the notebook: the subject nearest the median
    demo = min(rows, key=lambda r: abs(r['prior_scale']['dice'] - med))['subject']
    json.dump({'summary': summ, 'cases': rows, 'demo_subject': demo}, open(ROOT / 'ml/results_hip_films.json', 'w'), indent=1)
