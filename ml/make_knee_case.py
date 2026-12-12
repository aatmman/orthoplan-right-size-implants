"""Build an app demo case from one held-out VSD test knee: 3D femur/tibia/kneecap from the knee model
(two simulated X-rays in, never one), their sizing dimensions, and the Orthovasive OURO sizes.

Output (data/precomputed and frontend/public/demo-data):
  <case>.json, <case>_femur.stl, <case>_tibia.stl, <case>_patella.stl, <case>_ap.png, <case>_lat.png
Coordinates: RAS mm (x=right, y=anterior, z=superior), centred on the joint line.
Usage: python ml/make_knee_case.py [knee_id]   (default 019_L: a test knee, never seen in training)
"""
from __future__ import annotations

import csv, hashlib, json, shutil, sys
from pathlib import Path

import numpy as np
import trimesh
from PIL import Image
from skimage.measure import marching_cubes

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from ml.knee_eval import dims, load_sizes, nearest  # noqa: E402

NAMES = {1: 'femur', 2: 'tibia', 3: 'patella'}


def mesh(mask):
    v, f, _, _ = marching_cubes(np.pad(mask, 2).astype(np.float32), 0.5)
    v = v - 2
    # PIR index -> RAS mm
    ras = np.c_[v[:, 2], -v[:, 0], -v[:, 1]]
    m = trimesh.Trimesh(ras, f[:, ::-1], process=True)
    trimesh.smoothing.filter_taubin(m, iterations=15)
    if len(m.faces) > 30000:
        import fast_simplification
        v2, f2 = fast_simplification.simplify(m.vertices, m.faces, 1 - 30000 / len(m.faces))
        m = trimesh.Trimesh(v2, f2, process=True)
    return m


def main(knee='019_L'):
    d = np.load(ROOT / f'ml/cache/knee/test/{knee}_00.npz')
    pred = np.load(ROOT / f'ml/out/knee/{knee}_pred.npz')['pred']
    res = json.load(open(ROOT / 'ml/results_knee.json'))
    rec = next(c for c in res['cases'] if c['case'] == knee)
    case = f'sim_xray_biplanar_knee_{knee.lower()}'
    out = build_bundle(pred, d['ap'], d['lat'], case, 'left' if knee.endswith('_L') else 'right',
                       [ROOT / 'data/precomputed', ROOT / 'frontend/public/demo-data'],
                       input_note='simulated X-rays (DRRs) made from a held-out VSD cadaver CT; not real films',
                       is_synthetic=True, gt=d['msk'], rec=rec)
    print(case, out['measurements'], out['sizing']['femur_size'], out['sizing']['tibia_size'])


def build_bundle(pred, ap_img, lat_img, case, side, out_dirs, *, input_note, is_synthetic, gt=None, rec=None, qa=None):
    """pred: 128^3 PIR label volume (1 femur, 2 tibia, 3 patella), left-knee frame. Writes STLs, previews and JSON.
    gt/rec are only known for simulated test knees (CT ground truth)."""
    res = json.load(open(ROOT / 'ml/results_knee.json'))
    fem_t, tib_t = load_sizes()
    meshes = {n: mesh(pred == c) for c, n in NAMES.items() if (pred == c).any()}
    if side == 'right':                     # network frame is a left knee; mirror back (x = patient right)
        for m in meshes.values():
            m.vertices[:, 0] *= -1; m.invert()
    # centre on the joint line (between femur bottom and tibia top)
    zf = meshes['femur'].vertices[:, 2].min(); zt = meshes['tibia'].vertices[:, 2].max()
    cx = np.r_[meshes['femur'].vertices, meshes['tibia'].vertices]
    shift = -np.array([cx[:, 0].mean(), cx[:, 1].mean(), (zf + zt) / 2])
    for m in meshes.values():
        m.apply_translation(shift)
    def slab(m, zlo, zhi):
        v = m.vertices[(m.vertices[:, 2] >= zlo) & (m.vertices[:, 2] <= zhi)]
        return {'min': v.min(0).round(1).tolist(), 'max': v.max(0).round(1).tolist()}
    fz = meshes['femur'].vertices[:, 2].min(); tz = meshes['tibia'].vertices[:, 2].max()
    landmarks = {'femur_distal_30mm': slab(meshes['femur'], fz, fz + 30), 'tibia_top_5_15mm': slab(meshes['tibia'], tz - 15, tz - 5),
                 'femur_lowest_z': round(float(fz), 1), 'tibia_top_z': round(float(tz), 1)}
    dp = dims(pred); dg = dims(gt) if gt is not None else None
    order_f = [r[0] for r in fem_t]; order_t = [r[0] for r in tib_t]
    f_size = nearest(fem_t, dp['femur_ap'], 2); t_size = nearest(tib_t, dp['tibia_ml'], 1)
    comp = {r['femur_size']: r for r in csv.DictReader(open(ROOT / 'data/orthovasive/knee_compatibility_ouro.csv'))}
    prices = {(r['system'], r['component'], r['material_or_feature']): float(r['ceiling_price_inr'])
              for r in csv.DictReader(open(ROOT / 'data/orthovasive/nppa_knee_ceiling_prices.csv'))}

    def bracket(order, s):
        i = order.index(s); return order[max(0, i - 1):i + 2]

    pat = pred == 3
    pat_w = float(np.ptp(np.where(pat.any((0, 1)))[0]) + 1) if pat.any() else None
    out = {
        'schema_version': '1.0', 'case_id': case, 'anatomy': 'knee', 'modality': 'biplanar_xray',
        'source_views': ['AP', 'Lateral'],
        'input_note': input_note,
        'model_name': 'AttentionUnet knee model (NAAMII xrayto3D design, trained on VSD, 96^3)',
        'units': 'mm', 'coordinate_frame': 'RAS (x=Right, y=Anterior, z=Superior), z=0 at joint line',
        'side': side, 'is_synthetic': is_synthetic,
        'labels': ['approximate, demo-grade', 'Decision-support prototype, not for clinical use'],
        'licence': 'Model and data derived from VSD (CC BY-NC-SA 4.0): non-commercial use only',
        'parts': {n: f'{case}_{n}.stl' for n in meshes},
        'measurements': {
            'femur_ap_mm': dp['femur_ap'], 'femur_ml_mm': dp['femur_ml'],
            'tibia_ml_mm': dp['tibia_ml'], 'tibia_ap_mm': dp['tibia_ap'], 'patella_width_mm': pat_w,
        },
        'ground_truth_from_ct': ({'femur_ap_mm': dg['femur_ap'], 'femur_ml_mm': dg['femur_ml'],
                                  'tibia_ml_mm': dg['tibia_ml'], 'tibia_ap_mm': dg['tibia_ap'],
                                  'femur_size': rec['femur_size_true'], 'tibia_size': rec['tibia_size_true']} if dg and rec else None),
        'landmarks': landmarks,
        'reconstruction_qa': ({k: round(rec[k], 3) for k in rec if k.endswith('_dice')} if rec else (qa or {})),
        'sizing': {
            'system': 'Orthovasive OURO CR (cruciate-retaining)',
            'femur_size': f_size, 'femur_bracket': bracket(order_f, f_size),
            'femur_rule': 'nearest OURO femoral AP depth to the bone AP depth over the distal 30 mm',
            'tibia_size': t_size, 'tibia_bracket': bracket(order_t, t_size),
            'tibia_rule': 'nearest tibial tray ML width to the tibia ML width 5-15 mm below its top',
            'allowed_trays_for_femur': comp[f_size]['allowed_trays'], 'insert_codes': comp[f_size]['insert_codes'],
            'insert_thickness_mm': [7, 8, 9, 10, 11, 13, 15, 17], 'patella_dome_mm': 26,
            'femur_table': [{'size': s, 'ml_mm': ml, 'ap_mm': ap} for s, ml, ap in fem_t],
            'tibia_table': [{'size': s, 'ml_mm': ml, 'ap_mm': ap} for s, ml, ap in tib_t],
        },
        'nppa_ceiling_prices_inr': {
            'femoral_component_ti_coated': prices[('Primary', 'Femoral component', 'Titanium alloy (all variants) coated')],
            'femoral_component_cocr': prices[('Primary', 'Femoral component', 'Cobalt chromium (CoCr) alloy and others')],
            'tibial_tray_cocr': prices[('Primary', 'Tibial component / tray', 'Cobalt chromium (CoCr) alloy and others')],
            'insert': prices[('Primary', 'Insert (articulating surface)', 'Any material')],
            'patella': prices[('Primary', 'Patella', 'Any material')],
            'source': 'NPPA S.O. 3869(E), 10 Sep 2024 (kept by later orders to 15 Nov 2026)',
        },
        'accuracy_reference': {'test_knees': 11, 'dice': {k: round(res['summary'][f'{k}_dice']['mean'], 3) for k in NAMES.values()},
                               'femur_size_same': res['summary']['femur_size_same'], 'femur_size_within_1': res['summary']['femur_size_within_1'],
                               'tibia_size_same': res['summary']['tibia_size_same'], 'tibia_size_within_1': res['summary']['tibia_size_within_1'],
                               'note': 'simulated X-rays from held-out cadaver CTs; real films will score lower'},
    }
    for dst in map(Path, out_dirs):
        dst.mkdir(parents=True, exist_ok=True)
        for n, m in meshes.items():
            m.export(dst / f'{case}_{n}.stl')
        for v, img in (('ap', ap_img), ('lat', lat_img)):
            a = np.asarray(img, np.float32); a = (a - a.min()) / (np.ptp(a) + 1e-6)
            Image.fromarray((a * 255).astype(np.uint8)).resize((256, 256)).save(dst / f'{case}_{v}.png')
        out['sha256'] = hashlib.sha256((dst / f'{case}_femur.stl').read_bytes()).hexdigest()
        json.dump(out, open(dst / f'{case}.json', 'w'), indent=1)
    return out


if __name__ == '__main__':
    main(*sys.argv[1:])
