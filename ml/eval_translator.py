"""End-to-end Dice on held-out test subjects: clinical-style render -> {bgsub, translator} -> 3D model."""
import sys, glob, zlib, warnings; warnings.filterwarnings('ignore')
from pathlib import Path; sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import numpy as np, torch
from ml import xrayto3d_models as X, preprocess as P, sim_clinical as S
from ml.train_translator import make_net, translate
from ml.bench_drr import EVAL, dev
from ml.metrics import dice
ROOT = Path(__file__).resolve().parents[1]
MODEL = ('AttentionUnet', 'experiment_log_dir/femur/AttentionUnet/checkpoints/epoch=40-step=4000-val_dice=0.94.ckpt')
if __name__ == '__main__':
    wpath = sys.argv[1] if len(sys.argv) > 1 else 'ml/translator_femur.pt'
    net = make_net(); net.load_state_dict(torch.load(ROOT / wpath, map_location='cpu')); net = net.to(dev).eval()
    m, _ = X.load(ROOT / MODEL[1], MODEL[0], dev)
    from ml.xray_to_stl import get_models, ensemble_prob, clean_mask
    from ml.metrics import surface_metrics
    ens = get_models(dev=dev)
    files = [f for f in sorted(glob.glob(str(ROOT / 'ml/cache/tr/test_*.npz'))) if Path(f).stem.split('_')[1] in EVAL]
    res = {k: [] for k in ('drr', 'raw', 'bgsub40', 'translator', 'drr+ensemble', 'translator+ensemble')}
    sd = {k: [] for k in ('drr+ensemble', 'translator+ensemble')}
    for f in files:
        d = np.load(f)
        for rep in range(2):
            rng = np.random.default_rng(zlib.crc32(f'{f}{rep}'.encode()))
            ap, lat = S.render(d['ap_w'], d['ap_b'], rng), S.render(d['lat_w'], d['lat_b'], rng)
            ins = {'drr': (d['drr_ap'], d['drr_lat']), 'raw': (ap, lat), 'bgsub40': (P.bgsub_gauss(ap, 40), P.bgsub_gauss(lat, 40)),
                   'translator': (translate(net, ap, 0), translate(net, lat, 1))}
            for k, (a, l) in ins.items():
                if k == 'drr' and rep: continue
                T = lambda z: torch.from_numpy(P.mm01(z))[None, None].to(dev)
                with torch.no_grad():
                    pr = torch.sigmoid(X.predict_logits(m, MODEL[0], T(a), T(l)))[0, 0].cpu().numpy() > 0.5
                res[k].append(dice(pr, d['msk']))
                if k in ('drr', 'translator'):
                    pe = clean_mask(ensemble_prob(P.mm01(a), P.mm01(l), ens)[0])
                    res[k + '+ensemble'].append(dice(pe, d['msk'])); sd[k + '+ensemble'].append(surface_metrics(pe, d['msk']))
    import json
    summ = {k: dict(n=len(v), dice=round(float(np.mean(v)) * 100, 2), dice_median=round(float(np.median(v)) * 100, 2)) for k, v in res.items()}
    for k, v in sd.items():
        summ[k].update(hd95_mm=round(float(np.nanmean([x['hd95'] for x in v])), 2), asd_mm=round(float(np.nanmean([x['asd'] for x in v])), 2))
    json.dump(summ, open(ROOT / 'ml/results_clinical_sim.json', 'w'), indent=1)
    for k, v in res.items(): print(f'{k:12s} n={len(v):3d} Dice {np.mean(v)*100:6.2f} (median {np.median(v)*100:.2f}, min {np.min(v)*100:.1f})')
