"""Both femurs from one patient's AP pelvis film + a frog-leg lateral of each hip (phone photos of a PACS screen).

The pelvis model cannot be used here: it needs a true lateral of the pelvis, and these laterals are per-hip
femur views. What these films do support is a biplanar reconstruction of each proximal femur:
  AP  = the shared AP pelvis film (each femur cropped from it around its own head),
  LAT = that side's frog-leg lateral, rotated in-plane so its shaft tilt matches the training data.

Scale: the AP pelvis shows both heads, so AP mm/px comes from the population inter-head distance
(178.1 mm, TotalSeg training CTs, see ml/hip_layout.json) instead of assuming a head size. The lateral is
scaled so its head matches the AP head. All inputs and outputs stay in git-ignored folders (patient data).
"""
import sys, json, warnings; warnings.filterwarnings('ignore')
from pathlib import Path; sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import numpy as np
from PIL import Image
from skimage.transform import rotate
from ml import xray_to_stl as XS, real_xray as RX, hip_real as H, layout as LY
from ml.run_real import qa_figure

ROOT = Path(__file__).resolve().parents[1]
D = ROOT / 'ml' / 'data' / 'patient_pelvis_2026-05'
OUT = ROOT / 'ml' / 'out' / 'patient_pelvis_2026-05'
# rough head circles (cx, cy, r) on the rectified images, checked by eye on contrast-enhanced crops
AP_HEADS = {'right': (400, 640, 62), 'left': (945, 640, 62)}          # patient right = image left (R marker)
LAT_HEADS = {'right': (450, 335, 55), 'left': (282, 405, 55)}
# two points on the shaft centre line of each frog-leg lateral (rectified pixels)
LAT_SHAFT = {'right': ((517, 600), (670, 850)), 'left': ((460, 500), (588, 680))}
TILT = json.load(open(ROOT / 'ml' / 'femur_shaft_tilt.json'))         # training-frame shaft tilt (deg)

def tilt(p, q):   # degrees, + = shaft moves to +x going down
    return float(np.degrees(np.arctan2(q[0] - p[0], q[1] - p[1])))

OFFSETS = (-20, -10, 0, 10, 20)   # deg around the training-mean tilt (training SD 13.4 deg); best self-consistency wins

def lat_variant(side, flip, offset=0):
    """Rotate (and optionally mirror) the lateral so the shaft tilt equals the training mean. Returns path, head."""
    im = RX.load_gray(D / f'femur_lat_{side}.png'); (cx, cy, r) = LAT_HEADS[side]; p, q = LAT_SHAFT[side]
    if flip:
        im = im[:, ::-1]; W = im.shape[1] - 1; cx = W - cx; p, q = (W - p[0], p[1]), (W - q[0], q[1])
    t0 = tilt(p, q); dt = TILT['lat'] + offset - t0                       # CCW rotation (as displayed) adds to the tilt
    rot = rotate(im, dt, center=(cx, cy), order=1, mode='constant', cval=0.0)
    path = OUT / f'lat_{side}_{"flip" if flip else "noflip"}_{offset:+d}.png'
    Image.fromarray((np.clip(rot, 0, 1) * 255).astype(np.uint8)).save(path)
    return path, (cx, cy, r), t0, dt

if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    RX.valid_mask = lambda im, **k: H.hip_valid_mask(im)        # pelvis films: the femur-screenshot mask blanks bright bone
    ap_path = D / 'pelvis_ap.png'; ap = RX.suppress_overlays(RX.load_gray(ap_path))
    heads = {s: RX.refine_head_circle(ap, *AP_HEADS[s], arc=(0, 360))[:3] for s in AP_HEADS}
    inter_px = float(np.hypot(heads['left'][0] - heads['right'][0], heads['left'][1] - heads['right'][1]))
    lay = json.load(open(ROOT / 'ml' / 'hip_layout.json')); s_ap = lay['inter_head_mm'] / inter_px
    print(f'inter-head {inter_px:.1f} px -> AP {s_ap:.4f} mm/px (prior {lay["inter_head_mm"]:.1f} mm)')
    bench = json.load(open(ROOT / 'ml' / 'accuracy_reference.json'))
    summary = dict(ap_mm_per_px=round(s_ap, 4), inter_head_px=round(inter_px, 1), sides={})
    for side in ('right', 'left'):
        best = None
        for flip, off in [(f, o) for f in (False, True) for o in OFFSETS]:
            lat_path, lh, t0, dt = lat_variant(side, flip, off)
            lat = RX.suppress_overlays(RX.load_gray(lat_path))
            lh = RX.refine_head_circle(lat, *lh, arc=(0, 360))[:3]
            s_lat = s_ap * heads[side][2] / lh[2]
            res = XS.reconstruct(ap_path, lat_path, heads[side], lh, side=side, flip_lat=False,
                                 ap_mm_px=s_ap, lat_mm_px=s_lat, ap_arc=(0, 360), lat_arc=(0, 360))
            i = res.info; score = i['confidence'] + 0.5 * (i['ap_silhouette_dice'] + i['lat_silhouette_dice'])
            print(side, 'lat mirrored' if flip else 'lat as filmed', f'tilt {t0:.1f} -> rotate {dt:+.1f} deg',
                  f"conf {i['confidence']} sil AP {i['ap_silhouette_dice']} LAT {i['lat_silhouette_dice']} score {score:.3f}")
            if best is None or score > best[0]: best = (score, flip, res, lat_path, off)
        score, flip, res, lat_path, off = best
        res.info['lat_mirrored'] = flip; res.info['lat_tilt_offset_deg'] = off
        res.info['head_diameter_from_volume_mm'] = round(2 * float(LY.head_sphere(res.mask)[1]), 1)
        res.info['head_diameter_on_ap_film_mm'] = round(2 * heads[side][2] * s_ap, 1); res.info['scale_source'] = f'AP pelvis inter-head distance prior {lay["inter_head_mm"]:.1f} mm'
        cid = f'patient_femur_{side}'
        stl, meta = XS.export(res, OUT, cid, bench, str(ap_path), str(lat_path))
        qa_figure(res, ap_path, lat_path, OUT / f'{cid}_qa.png')
        summary['sides'][side] = dict(score=round(score, 3), stl=str(stl), **{k: meta[k] for k in ('extents_mm', 'watertight', 'volume_cm3')},
                                      **{k: res.info[k] for k in ('lat_mirrored', 'lat_tilt_offset_deg', 'head_diameter_from_volume_mm', 'head_diameter_on_ap_film_mm', 'confidence', 'ap_silhouette_dice', 'lat_silhouette_dice', 'lat_mm_per_px')})
    json.dump(summary, open(OUT / 'summary.json', 'w'), indent=1); print(json.dumps(summary, indent=1))
