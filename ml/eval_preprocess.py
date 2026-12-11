import sys, warnings, json; warnings.filterwarnings('ignore')
from pathlib import Path; sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import numpy as np, torch
from ml import xrayto3d_models as X, preprocess as P
from ml.bench_drr import cases, EVAL, CACHE, dev
from ml.metrics import dice
ROOT = Path(__file__).resolve().parents[1]
MODELS = [('AttentionUnet', 'experiment_log_dir/femur/AttentionUnet/checkpoints/epoch=40-step=4000-val_dice=0.94.ckpt'),
          ('MultiScale2DPermuteConcat', 'experiment_log_dir/femur/MultiScale2DPermuteConcat/checkpoints/epoch=20-step=4000-val_dice=0.93.ckpt')]
cands = {'DRR (in-domain reference)': None, 'raw': P.raw, 'notebook_highpass': P.highpass}
for s in (15, 25, 40): cands[f'bgsub_gauss_s{s}'] = (lambda s: lambda x: P.bgsub_gauss(x, s))(s)
for r in (15, 25, 35, 50): cands[f'tophat_r{r}'] = (lambda r: lambda x: P.tophat(x, r))(r)
for g in (0.7, 1.5): cands[f'tophat_r35_g{g}'] = (lambda g: lambda x: P.tophat_gamma(x, 35, g))(g)
cands['clahe_tophat_r35'] = lambda x: P.clahe_tophat(x, 35)
if __name__ == '__main__':
    only = sys.argv[1:] 
    for name, path in MODELS:
        m, _ = X.load(ROOT / path, name, dev)
        for cn, fn in cands.items():
            if only and cn not in only: continue
            ds = []
            for cid, *_ in cases(EVAL):
                g = np.load(CACHE / f'{cid}_inp.npz')
                if fn is None: ap, lat = g['ap'], g['lat']
                else:
                    c = np.load(CACHE / f'{cid}_clin.npz'); ap, lat = fn(c['ap']), fn(c['lat'])
                T = lambda a: torch.from_numpy(P.mm01(a))[None, None].to(dev)
                with torch.no_grad():
                    pr = torch.sigmoid(X.predict_logits(m, name, T(ap), T(lat)))[0, 0].cpu().numpy() > 0.5
                ds.append(dice(pr, g['msk']))
            print(f'{name:26s} {cn:28s} Dice {np.mean(ds)*100:6.2f}  (min {np.min(ds)*100:.1f})', flush=True)
