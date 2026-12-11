"""Probability-averaging ensembles from cached per-model predictions. Member selection uses the 4
calibration subjects only; reported numbers are on the 20 held-out evaluation subjects (40 femurs)."""
import sys, glob, json, itertools, warnings; warnings.filterwarnings('ignore')
from pathlib import Path; sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import numpy as np
from scipy import ndimage as ndi
from ml.bench_drr import cases, CALIB, EVAL, CACHE
from ml.metrics import dice, surface_metrics
ROOT = Path(__file__).resolve().parents[1]
tags = sorted({Path(f).name.split('__', 1)[1][:-4] for f in glob.glob(str(CACHE / '*__*.npy'))})
def prob(cid, tag): return np.load(CACHE / f'{cid}__{tag}.npy').astype(np.float32) / 255
def score(which, members, post=False, full=False):
    out = []
    for cid, *_ in cases(which):
        p = np.mean([prob(cid, t) for t in members], 0); g = np.load(CACHE / f'{cid}_inp.npz')['msk']
        m = p > 0.5
        if post:
            lab, n = ndi.label(m)
            if n > 1: m = lab == 1 + np.argmax(ndi.sum(m, lab, range(1, n + 1)))
            m = ndi.binary_fill_holes(m)
        r = dict(dice=dice(m, g))
        if full: r.update(surface_metrics(m, g))
        out.append(r)
    return {k: float(np.nanmean([o[k] for o in out])) for k in out[0]}
if __name__ == '__main__':
    print('members available:', tags)
    calib = {t: score(CALIB, [t])['dice'] for t in tags}
    ranked = sorted(tags, key=lambda t: -calib[t]); print('calibration ranking:', [(t, round(calib[t] * 100, 2)) for t in ranked])
    best, best_s = None, -1
    for k in range(2, 6):
        for combo in itertools.combinations(ranked[:7], k):
            s = score(CALIB, list(combo))['dice']
            if s > best_s: best, best_s = list(combo), s
    print('selected on calibration:', best, round(best_s * 100, 2))
    rows = {}
    for t in ranked[:6]: rows[t] = score(EVAL, [t], full=True)
    rows['ENSEMBLE(top-calib)'] = score(EVAL, best, full=True)
    rows['ENSEMBLE(top-calib)+LCC+fill'] = score(EVAL, best, post=True, full=True)
    rows['ENSEMBLE(all-top4-by-calib)'] = score(EVAL, ranked[:4], full=True)
    for k, v in rows.items(): print(f'{k:60s} Dice {v["dice"]*100:6.2f}  HD95 {v["hd95"]:5.2f} mm  ASD {v["asd"]:5.2f} mm')
    json.dump({'selected': best, 'eval': rows, 'calib_single': calib}, open(ROOT / 'ml/results_ensemble.json', 'w'), indent=1)
