"""Pelvis clinical-film -> NAAMII TotalSeg-Hips DRR translator (same 2D U-Net and training recipe as the femur one).
  python ml/hip_translator.py cache train      # pre-LUT clinical components + DRR target for hip TRAIN-split CTs
  python ml/hip_translator.py cache test       # same for held-out hip TEST subjects
  python ml/hip_translator.py train 5000       # -> ml/translator_hip.pt
  python ml/hip_translator.py eval             # simulated clinical films of held-out subjects -> Dice (ml/results_hip_clinical_sim.json)
"""
import sys, glob, json, math, time, zlib, warnings; warnings.filterwarnings('ignore')
from pathlib import Path; sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import numpy as np, torch, torch.nn.functional as F
from ml import drr, sim_clinical as S, preprocess as P, xrayto3d_models as X
from ml.train_translator import make_net, translate, affine_batch
from ml.fetch_hip_subset import ordered, OUT as DATA
from ml.metrics import dice, surface_metrics
ROOT = Path(__file__).resolve().parents[1]; TR = ROOT / 'ml/cache/hip_tr2'; TR.mkdir(parents=True, exist_ok=True)
WIDE = 178                     # 400 mm field rendered (display LUT over the whole film), network window = central 128 px
C0 = (WIDE - drr.HIP_NET) // 2

def film_render(w, b, rng, jitter=0):
    """Render the whole 400 mm film (random kVp / window / gamma / blur / noise), then cut the 288 mm network window."""
    x = S.render(w, b, rng); o = C0 + (rng.integers(-jitter, jitter + 1, 2) if jitter else np.zeros(2, int))
    return x[o[0]:o[0] + drr.HIP_NET, o[1]:o[1] + drr.HIP_NET]
SEGS = ('hip_left', 'hip_right', 'sacrum')
dev = 'mps' if torch.backends.mps.is_available() else ('cuda' if torch.cuda.is_available() else 'cpu')

def cache(split):
    for s in ordered(split):
        f = TR / f'{split}_{s}.npz'; ct = DATA / s / 'ct.nii.gz'; segs = [DATA / s / f'segmentations/{g}.nii.gz' for g in SEGS]
        if f.exists() or not all(p.exists() for p in [ct] + segs): continue
        try:
            comp = S.hip_line_integral_components(ct, segs, width_px=WIDE)
            ap, lat, msk, _ = drr.make_hip_case(ct, segs)
            np.savez_compressed(f, drr_ap=ap, drr_lat=lat, msk=msk > 0, **comp); print(f.name, flush=True)
        except Exception as e:
            print('skip', s, e, flush=True)

def train(iters):
    data = [dict(np.load(f)) for f in sorted(glob.glob(str(TR / 'train_*.npz')))]; print('train cases', len(data), flush=True)
    rng = np.random.default_rng(0); torch.manual_seed(0)
    net = make_net().to(dev); opt = torch.optim.AdamW(net.parameters(), 2e-3, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, 2e-3, total_steps=iters); t0 = time.time(); bs = 16
    for it in range(iters):
        xs, ys, vs = [], [], []
        for _ in range(bs):
            d = data[rng.integers(len(data))]; v = int(rng.integers(2)); k = 'ap' if v == 0 else 'lat'
            xs.append(film_render(d[f'{k}_w'], d[f'{k}_b'], rng)); ys.append(d[f'drr_{k}']); vs.append(v)
        x = torch.from_numpy(np.stack(xs))[:, None]; y = torch.from_numpy(np.stack(ys).astype(np.float32))[:, None]
        xy = affine_batch(torch.cat([x, y], 1).to(dev), rng); x, y = xy[:, :1], xy[:, 1:]
        y = (y - y.amin((2, 3), keepdim=True)) / (y.amax((2, 3), keepdim=True) - y.amin((2, 3), keepdim=True) + 1e-6)
        vflag = torch.tensor(vs, dtype=torch.float32, device=dev)[:, None, None, None].expand_as(x)
        p = torch.sigmoid(net(torch.cat([x, vflag], 1)))
        gx = lambda t: (t[..., 1:, :] - t[..., :-1, :], t[..., :, 1:] - t[..., :, :-1])
        loss = F.l1_loss(p, y) + sum(F.l1_loss(a, b) for a, b in zip(gx(p), gx(y)))
        opt.zero_grad(); loss.backward(); opt.step(); sched.step()
        if it % 500 == 0 or it == iters - 1: print(f'it {it} loss {loss.item():.4f} ({time.time()-t0:.0f}s)', flush=True)
    torch.save(net.state_dict(), ROOT / 'ml/translator_hip.pt'); print('saved ml/translator_hip.pt')

def evaluate():
    from ml.bench_hip import EVAL, ckpts
    res_json = json.load(open(ROOT / 'ml/results_hip.json')); members = res_json['selected']
    paths = {t: (n, p) for t, n, p in ckpts()}
    models = [(paths[t][0], X.load(paths[t][1], paths[t][0], dev)[0]) for t in members]
    best_single = max(res_json['single'], key=lambda t: res_json['calib_single'][t] if 'calib_single' in res_json else res_json['single'][t]['dice'])
    sm = (paths[best_single][0], X.load(paths[best_single][1], paths[best_single][0], dev)[0])
    net = make_net(); net.load_state_dict(torch.load(ROOT / 'ml/translator_hip.pt', map_location='cpu')); net = net.to(dev).eval()
    T = lambda z: torch.from_numpy(np.ascontiguousarray(P.mm01(z), np.float32))[None, None].to(dev)
    def pred(ms, a, l):
        with torch.no_grad():
            return np.mean([torch.sigmoid(X.predict_logits(m, n, T(a), T(l)).float())[0, 0].cpu().numpy() for n, m in ms], 0)
    files = [f for f in sorted(glob.glob(str(TR / 'test_*.npz'))) if Path(f).stem.split('_')[1] in EVAL]
    res = {k: [] for k in ('drr', 'raw', 'bgsub40', 'translator', 'drr+ensemble', 'translator+ensemble')}; hd = {k: [] for k in res}
    for f in files:
        d = np.load(f)
        for rep in range(2):
            rng = np.random.default_rng(zlib.crc32(f'{f}{rep}'.encode()))
            ap, lat = film_render(d['ap_w'], d['ap_b'], rng), film_render(d['lat_w'], d['lat_b'], rng)
            ins = {'drr': (d['drr_ap'], d['drr_lat']), 'raw': (ap, lat), 'bgsub40': (P.bgsub_gauss(ap, 18), P.bgsub_gauss(lat, 18)),
                   'translator': (translate(net, ap, 0), translate(net, lat, 1))}
            for k, (a, l) in ins.items():
                if k == 'drr' and rep: continue
                pm = pred([sm], a, l) > 0.5; res[k].append(dice(pm, d['msk']))
                if k in ('drr', 'translator'):
                    pe = pred(models, a, l) > 0.5; res[k + '+ensemble'].append(dice(pe, d['msk']))
                    hd[k + '+ensemble'].append(surface_metrics(pe, d['msk'], spacing=drr.HIP_RES)['hd95'])
    summ = {k: dict(n=len(v), dice=round(float(np.mean(v)) * 100, 2)) for k, v in res.items()}
    for k, v in hd.items():
        if v: summ[k]['hd95_mm'] = round(float(np.nanmean(v)), 2)
    summ['single_model'] = best_single; summ['ensemble'] = members
    summ['note'] = 'bgsub40 key = Gaussian background subtraction with sigma 18 px (= 40 mm at 2.25 mm/px)'
    json.dump(summ, open(ROOT / 'ml/results_hip_clinical_sim.json', 'w'), indent=1)
    for k, v in summ.items(): print(k, v)

if __name__ == '__main__':
    cmd = sys.argv[1]
    if cmd == 'cache': cache(sys.argv[2])
    elif cmd == 'train': train(int(sys.argv[2]) if len(sys.argv) > 2 else 5000)
    elif cmd == 'eval': evaluate()
