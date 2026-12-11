"""Benchmark all femur checkpoints on re-generated NAAMII-protocol DRRs of held-out TotalSeg test CTs.
Caches per-case probability volumes (uint8) to ml/cache/ for ensembling."""
import sys, glob, json, warnings, time
from pathlib import Path
import numpy as np, torch
warnings.filterwarnings('ignore')
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ml import drr, xrayto3d_models as X
from ml.metrics import dice, surface_metrics

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'ml/data/totalseg'; CACHE = ROOT / 'ml/cache'; CACHE.mkdir(exist_ok=True)
subs = (ROOT / 'ml/data/complete.txt').read_text().split()
CALIB, EVAL = subs[:4], subs[4:]
dev = 'mps' if torch.backends.mps.is_available() else 'cpu'

def cases(which):
    for s in which:
        for side in ('left', 'right'):
            yield f'{s}_{side}', DATA / s / 'ct.nii.gz', DATA / s / f'segmentations/femur_{side}.nii.gz', side == 'left'

def ckpts():
    out = []
    for p in sorted(glob.glob(str(ROOT / 'experiment_log_dir/femur/*/checkpoints/*.ckpt'))):
        name = p.split('/femur/')[1].split('/')[0]
        if name in ('TLPredictor', 'CustomAutoEncoder'): continue
        tag = name + '|' + Path(p).stem.split('-')[-1].replace('val_', '')
        out.append((tag, name, p))
    return out

if __name__ == '__main__':
    which = CALIB + EVAL
    # 1) DRRs + GT once
    for cid, ct, sg, left in cases(which):
        f = CACHE / f'{cid}_inp.npz'
        if not f.exists():
            ap, lat, msk, _ = drr.make_case(ct, sg, left, sid=1000, source_side=-1)
            np.savez_compressed(f, ap=ap.astype(np.float32), lat=lat.astype(np.float32), msk=(msk > 0))
    print('inputs ready', flush=True)
    variants = [(t, n, p, None) for t, n, p in ckpts()]
    att = [v for v in variants if v[1] == 'AttentionUnet']
    for t, n, p, _ in att:
        for act in ('identity', 'prelu'):
            variants.append((t + f'|merge={act}', n, p, act))
    results = {}
    for tag, name, path, act in variants:
        model, r = X.load(path, name, 'cpu')
        if act == 'identity':
            for m in model.modules():
                if hasattr(m, 'merge') and hasattr(m.merge, 'adn'): m.merge.adn.A = torch.nn.Identity()
        elif act == 'prelu':
            for m in model.modules():
                if hasattr(m, 'merge') and hasattr(m.merge, 'adn'): m.merge.adn.A = torch.nn.PReLU()
        model = model.to(dev).eval(); t0 = time.time(); rows = {}
        for cid, *_ in cases(which):
            d = np.load(CACHE / f'{cid}_inp.npz')
            T = lambda a: torch.from_numpy(a)[None, None].to(dev)
            with torch.no_grad():
                prob = torch.sigmoid(X.predict_logits(model, name, T(d['ap']), T(d['lat'])).float())[0, 0].cpu().numpy()
            if act is None:
                np.save(CACHE / f'{cid}__{tag.replace("|", "__")}.npy', (prob * 255).round().astype(np.uint8))
            pr, gt = prob > 0.5, d['msk']
            rows[cid] = dict(dice=dice(pr, gt), **surface_metrics(pr, gt))
        ev = [rows[c] for c in rows if c.split('_')[0] in EVAL]
        results[tag] = rows
        print(f'{tag:70s} n={len(ev)} Dice {np.mean([e["dice"] for e in ev])*100:.2f} '
              f'HD95 {np.mean([e["hd95"] for e in ev]):.2f} ASD {np.mean([e["asd"] for e in ev]):.2f}  ({time.time()-t0:.0f}s)', flush=True)
        del model; torch.mps.empty_cache() if dev == 'mps' else None
    json.dump(results, open(ROOT / 'ml/results_single_models.json', 'w'), indent=1)
