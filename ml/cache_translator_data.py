"""Cache (pre-LUT clinical components, NAAMII DRR target, GT mask) for translator training/eval."""
import sys, json, warnings; warnings.filterwarnings('ignore')
from pathlib import Path; sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import numpy as np
from ml import sim_clinical as S, drr
ROOT = Path(__file__).resolve().parents[1]; DATA = ROOT / 'ml/data/totalseg'; OUT = ROOT / 'ml/cache/tr'; OUT.mkdir(parents=True, exist_ok=True)
split = sys.argv[1]
subs = json.load(open(ROOT / 'ml/femur_splits.json'))[split]
for s in subs:
    for side in ('left', 'right'):
        ct, sg = DATA / s / 'ct.nii.gz', DATA / s / f'segmentations/femur_{side}.nii.gz'
        f = OUT / f'{split}_{s}_{side}.npz'
        if f.exists() or not (ct.exists() and sg.exists()): continue
        try:
            comp = S.line_integral_components(ct, sg, side == 'left')
            ap, lat, msk, _ = drr.make_case(ct, sg, side == 'left', sid=1000, source_side=-1)
            np.savez_compressed(f, drr_ap=ap, drr_lat=lat, msk=msk > 0, **comp); print(f.name, flush=True)
        except Exception as e:
            print('skip', s, side, e)
