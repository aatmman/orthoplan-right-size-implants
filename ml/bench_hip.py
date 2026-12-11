"""Benchmark all hip (pelvis) checkpoints on re-generated NAAMII TotalSeg-Hips DRRs of held-out test CTs,
compare per subject with NAAMII's own logged test Dice, and pick a probability-averaging ensemble on
calibration subjects only. Usage: python ml/bench_hip.py"""
import sys, glob, csv, json, itertools, warnings, time
from pathlib import Path
import numpy as np, torch
warnings.filterwarnings('ignore')
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ml import drr, xrayto3d_models as X
from ml.metrics import dice, surface_metrics
from ml.fetch_hip_subset import ordered, OUT as DATA
from scipy import ndimage as ndi

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / 'ml/cache/hip'; CACHE.mkdir(parents=True, exist_ok=True)
SEGS = ('hip_left', 'hip_right', 'sacrum')
dev = 'mps' if torch.backends.mps.is_available() else ('cuda' if torch.cuda.is_available() else 'cpu')

def available():
    return [s for s in ordered('test') if all((DATA / s / f).exists() for f in
            ['ct.nii.gz'] + [f'segmentations/{g}.nii.gz' for g in SEGS])]

SUBS = available(); CALIB, EVAL = SUBS[:4], SUBS[4:]

def ckpts():
    out = []
    for p in sorted(glob.glob(str(ROOT / 'experiment_log_dir/hip/*/checkpoints/*.ckpt'))):
        name = p.split('/hip/')[1].split('/')[0]
        if name in ('TLPredictor', 'CustomAutoEncoder'): continue
        stem = Path(p).stem
        tag = name + '__' + ('acc=' + stem.split('val_acc=')[1] if 'val_acc=' in stem else 'dice=' + stem.split('val_dice=')[1])
        out.append((tag, name, p))
    return out

def naamii_logged():
    """NAAMII's own per-subject test DSC (experiment_log_dir/hip/<model>/evaluation/metric-log.csv)."""
    out = {}
    for f in glob.glob(str(ROOT / 'experiment_log_dir/hip/*/evaluation/metric-log.csv')):
        name = f.split('/hip/')[1].split('/')[0]
        out[name] = {r['subject-id'].split('_')[0]: float(r['DSC']) for r in csv.DictReader(open(f))}
    return out

def inputs(s):
    f = CACHE / f'{s}_inp.npz'
    if not f.exists():
        ap, lat, msk, _ = drr.make_hip_case(DATA / s / 'ct.nii.gz', [DATA / s / f'segmentations/{g}.nii.gz' for g in SEGS])
        np.savez_compressed(f, ap=ap.astype(np.float32), lat=lat.astype(np.float32), msk=msk > 0)
    return np.load(f)

def prob(s, tag): return np.load(CACHE / f'{s}__{tag}.npy').astype(np.float32) / 255

def score(subs, members, post=False, full=True):
    out = []
    for s in subs:
        p = np.mean([prob(s, t) for t in members], 0); g = inputs(s)['msk']; m = p > 0.5
        if post:
            lab, n = ndi.label(m)
            if n > 1: m = lab == 1 + int(np.argmax(ndi.sum(m, lab, range(1, n + 1))))
            m = ndi.binary_fill_holes(m)
        r = dict(dice=dice(m, g))
        if full: r.update(surface_metrics(m, g, spacing=drr.HIP_RES))
        out.append(r)
    return {k: float(np.nanmean([o[k] for o in out])) for k in out[0]}

if __name__ == '__main__':
    print(f'{len(SUBS)} test subjects: calib {CALIB}, eval {len(EVAL)}', flush=True)
    for s in SUBS: inputs(s)
    print('inputs ready', flush=True)
    logged = naamii_logged(); per = {}
    for tag, name, path in ckpts():
        model, r = X.load(path, name, 'cpu'); assert not r.missing_keys and not r.unexpected_keys
        model = model.to(dev).eval(); t0 = time.time(); rows = {}
        for s in SUBS:
            f = CACHE / f'{s}__{tag}.npy'
            if not f.exists():
                d = inputs(s); T = lambda a: torch.from_numpy(a)[None, None].to(dev)
                with torch.no_grad():
                    p = torch.sigmoid(X.predict_logits(model, name, T(d['ap']), T(d['lat'])).float())[0, 0].cpu().numpy()
                np.save(f, (p * 255).round().astype(np.uint8))
            rows[s] = score([s], [tag])
        per[tag] = rows
        ev = [rows[s] for s in EVAL]
        lg = [logged.get(name, {}).get(s) for s in EVAL]; pair = [(r['dice'], l) for r, l in zip(ev, lg) if l is not None]
        cmp = (f' | NAAMII logged on same {len(pair)}: {100*np.mean([l for _, l in pair]):.2f}, ours {100*np.mean([o for o, _ in pair]):.2f}, '
               f'r={np.corrcoef(*zip(*pair))[0, 1]:.2f}') if len(pair) > 2 else ''
        print(f'{tag:45s} Dice {100*np.mean([e["dice"] for e in ev]):.2f} HD95 {np.mean([e["hd95"] for e in ev]):.2f} mm '
              f'ASD {np.mean([e["asd"] for e in ev]):.2f} mm ({time.time()-t0:.0f}s){cmp}', flush=True)
        del model
        if dev == 'mps': torch.mps.empty_cache()
    tags = list(per)
    calib = {t: np.mean([per[t][s]['dice'] for s in CALIB]) for t in tags}
    ranked = sorted(tags, key=lambda t: -calib[t])
    best, best_s = None, -1
    for k in range(2, 6):
        for combo in itertools.combinations(ranked[:7], k):
            sc = score(CALIB, list(combo), full=False)['dice']
            if sc > best_s: best, best_s = list(combo), sc
    print('ensemble selected on calibration subjects:', best, round(100 * best_s, 2))
    ens = score(EVAL, best); ens_post = score(EVAL, best, post=True)
    print(f"ENSEMBLE           Dice {100*ens['dice']:.2f} HD95 {ens['hd95']:.2f} mm ASD {ens['asd']:.2f} mm")
    print(f"ENSEMBLE+LCC+fill  Dice {100*ens_post['dice']:.2f} HD95 {ens_post['hd95']:.2f} mm ASD {ens_post['asd']:.2f} mm")
    single = {t: {k: float(np.mean([per[t][s][k] for s in EVAL])) for k in ('dice', 'hd95', 'asd')} for t in tags}
    naamii = {n: float(np.mean(list(v.values()))) for n, v in logged.items()}
    json.dump({'calib': CALIB, 'eval': EVAL, 'single': single, 'per_subject': per, 'selected': best, 'calib_single': {t: float(v) for t, v in calib.items()},
               'ensemble': ens, 'ensemble_post': ens_post, 'naamii_logged_mean_dsc_full_testset': naamii},
              open(ROOT / 'ml/results_hip.json', 'w'), indent=1)
