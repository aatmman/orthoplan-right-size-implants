"""Score the knee model on the held-out test knees (simulated X-rays from CT; not real films).

Per knee and bone: Dice, HD95 and ASD at 1 mm (the prediction is upsampled from the training size).
Sizing: the bone dimensions that drive knee implant choice, from the predicted and the true masks:
  femur ML width and AP depth over the distal 30 mm; tibia ML width and AP depth 5-15 mm below the
  top of the tibia. Each is mapped to the nearest Orthovasive OURO CR femur (by AP) and tibial tray
  (by ML). Agreement between predicted-bone size and true-bone size measures how well the 3D
  reconstruction preserves what sizing needs. It is not a check against the size a surgeon chose.

Usage: python ml/knee_eval.py [split]   (default test) -> ml/results_knee.json, QA images in ml/out/knee/
"""
from __future__ import annotations

import csv
import json
import sys
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ml.knee_train import DATA, OUT as MODEL_DIR, N_CLASS, NAMES, build_model, to_input  # noqa: E402
from ml.metrics import dice, surface_metrics  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
QA = ROOT / 'ml' / 'out' / 'knee'


def load_sizes():
    fem, tib = [], []
    with open(ROOT / 'data/orthovasive/knee_femoral.csv') as f:
        for r in csv.DictReader(f):
            if r['family'].startswith('OURO CR'):
                fem.append((r['size'], float(r['ml_mm']), float(r['ap_mm'])))
    with open(ROOT / 'data/orthovasive/knee_tibial.csv') as f:
        for r in csv.DictReader(f):
            if r['component'].startswith('tibial tray'):
                tib.append((r['size'], float(r['ml_mm']), float(r['ap_mm'])))
    return fem, tib


def extent(m, axis):
    idx = np.where(m.any(axis=tuple(a for a in range(m.ndim) if a != axis)))[0]
    return float(idx[-1] - idx[0] + 1) if len(idx) else 0.0


def dims(msk):
    """msk 128^3 PIR at 1 mm. Returns femur ML/AP and tibia ML/AP in mm."""
    out = {}
    f = msk == 1
    rows = np.where(f.any((0, 2)))[0]
    if len(rows):
        low = rows[-1]                                    # most inferior femur row (I axis increases downward)
        s = f[:, max(0, low - 30):low + 1, :]
        out['femur_ml'] = extent(s, 2); out['femur_ap'] = extent(s, 0)
    t = msk == 2
    rows = np.where(t.any((0, 2)))[0]
    if len(rows):
        top = rows[0]
        s = t[:, top + 5:top + 16, :]
        out['tibia_ml'] = extent(s, 2); out['tibia_ap'] = extent(s, 0)
    return out


def nearest(table, value, col):
    return min(table, key=lambda r: abs(r[col] - value))[0]


def main(split='test'):
    dev = 'mps' if torch.backends.mps.is_available() else 'cpu'
    ck = torch.load(MODEL_DIR / 'best.pt', map_location='cpu', weights_only=False)
    size = ck['size']
    model = build_model(); model.load_state_dict(ck['state_dict']); model = model.to(dev).eval()
    fem_t, tib_t = load_sizes()
    order = [r[0] for r in fem_t], [r[0] for r in tib_t]
    QA.mkdir(parents=True, exist_ok=True)
    rows = []
    for fpath in sorted((DATA / split).glob('*_00.npz')):
        d = np.load(fpath)
        ap = torch.from_numpy(d['ap'].astype(np.float32))[None, None]
        lat = torch.from_numpy(d['lat'].astype(np.float32))[None, None]
        if size != 128:
            ap = F.interpolate(ap, size=(size,) * 2, mode='bilinear', align_corners=True)
            lat = F.interpolate(lat, size=(size,) * 2, mode='bilinear', align_corners=True)
        with torch.no_grad():
            logit = model(to_input(ap.to(dev), lat.to(dev))).float().cpu()
        if size != 128:
            logit = F.interpolate(logit, size=(128,) * 3, mode='trilinear', align_corners=False)
        pred = logit.argmax(1)[0].numpy().astype(np.uint8)
        gt = d['msk']
        rec = {'case': fpath.stem[:-3]}
        for c, name in enumerate(NAMES, 1):
            rec[f'{name}_dice'] = dice(pred == c, gt == c)
            rec.update({f'{name}_{k}': v for k, v in surface_metrics(pred == c, gt == c).items()})
        dp, dg = dims(pred), dims(gt)
        for k in dg:
            rec[f'{k}_pred'] = dp.get(k, float('nan')); rec[f'{k}_true'] = dg[k]
        if 'femur_ap' in dp and 'femur_ap' in dg:
            sp, sg = nearest(fem_t, dp['femur_ap'], 2), nearest(fem_t, dg['femur_ap'], 2)
            rec['femur_size_pred'], rec['femur_size_true'] = sp, sg
            rec['femur_size_steps'] = abs(order[0].index(sp) - order[0].index(sg))
        if 'tibia_ml' in dp and 'tibia_ml' in dg:
            sp, sg = nearest(tib_t, dp['tibia_ml'], 1), nearest(tib_t, dg['tibia_ml'], 1)
            rec['tibia_size_pred'], rec['tibia_size_true'] = sp, sg
            rec['tibia_size_steps'] = abs(order[1].index(sp) - order[1].index(sg))
        rows.append(rec)
        np.savez_compressed(QA / f'{rec["case"]}_pred.npz', pred=pred)
        print(json.dumps({k: (round(v, 3) if isinstance(v, float) else v) for k, v in rec.items()}), flush=True)

    def mean(k):
        v = [r[k] for r in rows if k in r and np.isfinite(r[k])]
        return {'mean': float(np.mean(v)), 'std': float(np.std(v)), 'n': len(v)} if v else None

    summary = {'split': split, 'n_knees': len(rows), 'train_size': size, 'checkpoint_epoch': ck['epoch'],
               'data': 'simulated X-rays (DRRs) from held-out VSD cadaver CTs; not real films'}
    for name in NAMES:
        for m in ('dice', 'hd95', 'asd'):
            summary[f'{name}_{m}'] = mean(f'{name}_{m}')
    for k in ('femur_ml', 'femur_ap', 'tibia_ml', 'tibia_ap'):
        err = [abs(r[f'{k}_pred'] - r[f'{k}_true']) for r in rows if f'{k}_true' in r and np.isfinite(r[f'{k}_pred'])]
        summary[f'{k}_abs_err_mm'] = {'mean': float(np.mean(err)), 'max': float(np.max(err)), 'n': len(err)} if err else None
    for b in ('femur', 'tibia'):
        st = [r[f'{b}_size_steps'] for r in rows if f'{b}_size_steps' in r]
        if st:
            summary[f'{b}_size_same'] = f'{sum(s == 0 for s in st)}/{len(st)}'
            summary[f'{b}_size_within_1'] = f'{sum(s <= 1 for s in st)}/{len(st)}'
    out = {'summary': summary, 'cases': rows}
    (ROOT / 'ml' / f'results_knee{"" if split == "test" else "_" + split}.json').write_text(json.dumps(out, indent=1))
    print(json.dumps(summary, indent=1))


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'test')
