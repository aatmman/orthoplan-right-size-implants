"""Train a 2D U-Net that maps a clinical-style radiograph crop (128x128, ~1 mm/px, network frame)
to the NAAMII training DRR appearance. Inputs are rendered on the fly with random kVp/LUT/blur/noise
and random geometric jitter. Train split subjects only; evaluated on held-out test subjects."""
import sys, glob, math, time, warnings; warnings.filterwarnings('ignore')
from pathlib import Path; sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import numpy as np, torch, torch.nn.functional as F
from monai.networks.nets import BasicUNet
from ml import sim_clinical as S

ROOT = Path(__file__).resolve().parents[1]; TR = ROOT / 'ml/cache/tr'
dev = 'mps' if torch.backends.mps.is_available() else 'cpu'

def make_net():
    return BasicUNet(spatial_dims=2, in_channels=2, out_channels=1, features=(32, 32, 64, 128, 256, 32))

def translate(net, img, view):
    """img: (128,128) float [0,1]; view 0=AP 1=LAT -> DRR-like (128,128) [0,1]"""
    x = torch.from_numpy(np.ascontiguousarray(img, np.float32))[None, None]
    x = torch.cat([x, torch.full_like(x, float(view))], 1).to(next(net.parameters()).device)
    with torch.no_grad():
        return torch.sigmoid(net(x))[0, 0].float().cpu().numpy()

def affine_batch(x, rng):
    B = x.shape[0]; th = []
    for _ in range(B):
        a = math.radians(rng.uniform(-8, 8)); s = rng.uniform(0.9, 1.1); tx, ty = rng.uniform(-0.12, 0.12, 2)
        th.append([[s * math.cos(a), -s * math.sin(a), tx], [s * math.sin(a), s * math.cos(a), ty]])
    g = F.affine_grid(torch.tensor(th, dtype=torch.float32, device=x.device), x.shape, align_corners=False)
    return F.grid_sample(x, g, align_corners=False, padding_mode='border')

if __name__ == '__main__':
    files = sorted(glob.glob(str(TR / 'train_*.npz')))
    data = [dict(np.load(f)) for f in files]; print('train cases', len(data), flush=True)
    rng = np.random.default_rng(0); torch.manual_seed(0)
    net = make_net().to(dev); opt = torch.optim.AdamW(net.parameters(), 2e-3, weight_decay=1e-4)
    iters = int(sys.argv[1]) if len(sys.argv) > 1 else 3000; bs = 16
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, 2e-3, total_steps=iters)
    t0 = time.time()
    for it in range(iters):
        xs, ys, vs = [], [], []
        for _ in range(bs):
            d = data[rng.integers(len(data))]; v = int(rng.integers(2)); k = 'ap' if v == 0 else 'lat'
            xs.append(S.render(d[f'{k}_w'], d[f'{k}_b'], rng)); ys.append(d[f'drr_{k}']); vs.append(v)
        x = torch.from_numpy(np.stack(xs))[:, None]; y = torch.from_numpy(np.stack(ys).astype(np.float32))[:, None]
        xy = affine_batch(torch.cat([x, y], 1).to(dev), rng); x, y = xy[:, :1], xy[:, 1:]
        y = (y - y.amin((2, 3), keepdim=True)) / (y.amax((2, 3), keepdim=True) - y.amin((2, 3), keepdim=True) + 1e-6)
        vflag = torch.tensor(vs, dtype=torch.float32, device=dev)[:, None, None, None].expand_as(x)
        p = torch.sigmoid(net(torch.cat([x, vflag], 1)))
        gx = lambda t: (t[..., 1:, :] - t[..., :-1, :], t[..., :, 1:] - t[..., :, :-1])
        loss = F.l1_loss(p, y) + sum(F.l1_loss(a, b) for a, b in zip(gx(p), gx(y)))
        opt.zero_grad(); loss.backward(); opt.step(); sched.step()
        if it % 250 == 0 or it == iters - 1:
            print(f'it {it} loss {loss.item():.4f} ({time.time()-t0:.0f}s)', flush=True)
    torch.save(net.state_dict(), ROOT / 'ml/translator_femur.pt'); print('saved')
