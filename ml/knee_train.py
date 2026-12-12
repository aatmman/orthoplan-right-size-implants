"""Train a biplanar (AP + lateral) X-ray -> 3D knee model on the VSD knee DRRs (ml/knee_prep.py).

Network: MONAI AttentionUnet with the NAAMII xrayto3D configuration (channels 8..128, volume input:
AP repeated along P, lateral repeated along R), 4 output classes (background, femur, tibia, patella).
All layers except the last are initialised from NAAMII's TotalSeg-Femur AttentionUnet checkpoint.

The data is 128 mm at 1 mm; training runs at --size (default 96, i.e. 1.33 mm voxels) because 3D
convolutions on Apple MPS are slow. Validation Dice is computed at the training size; ml/knee_eval.py
scores the test knees at 1 mm.

Usage: python ml/knee_train.py [--size 96] [--epochs 16] [--bs 4]
"""
from __future__ import annotations

import argparse
import json
import math
import sys
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F
from torch.utils.data import DataLoader, Dataset

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ml import xrayto3d_models as X  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'ml' / 'cache' / 'knee'
OUT = ROOT / 'ml' / 'cache' / 'knee_model'
FEMUR_CKPT = ROOT / 'experiment_log_dir/femur/AttentionUnet/checkpoints/epoch=40-step=4000-val_dice=0.94.ckpt'
N_CLASS = 4
NAMES = ['femur', 'tibia', 'patella']


def build_model():
    from monai.networks.nets import AttentionUnet
    m = AttentionUnet(spatial_dims=3, in_channels=2, out_channels=N_CLASS, channels=(8, 16, 32, 64, 128), strides=(2, 2, 2, 2))
    X._patch_attention_unet_merge(m)
    # ReLU -> LeakyReLU: with plain ReLU the 8 top-level features went to exactly zero over the tibia,
    # no gradient reached them and the tibia class never came back (seen twice). LeakyReLU has no
    # weights, so the NAAMII femur initialisation still loads unchanged.
    for name, mod in list(m.named_modules()):
        for child_name, child in list(mod.named_children()):
            if isinstance(child, torch.nn.ReLU):
                setattr(mod, child_name, torch.nn.LeakyReLU(0.01, inplace=False))
    return m


def init_from_femur(model):
    if not FEMUR_CKPT.exists():
        print('femur checkpoint not found; training from scratch'); return 0
    ck = torch.load(str(FEMUR_CKPT), map_location='cpu', weights_only=False)
    sd = {k[len('model.'):] if k.startswith('model.') else k: v for k, v in ck['state_dict'].items()}
    own = model.state_dict()
    keep = {k: v for k, v in sd.items() if k in own and own[k].shape == v.shape}
    model.load_state_dict(keep, strict=False)
    return len(keep)


def to_input(ap, lat):
    """ap (B,1,k,k) indexes (I,R); lat (B,1,k,k) indexes (P,I) -> (B,2,k,k,k) in PIR."""
    k = ap.shape[-1]
    return torch.cat([ap.unsqueeze(2).expand(-1, -1, k, -1, -1), lat.unsqueeze(-1).expand(-1, -1, -1, -1, k)], 1).contiguous()


def augment_film(img, rng):
    """Film-style changes to one DRR (values 0..1): contrast curve, brightness, blur, noise."""
    t = torch.from_numpy(img)[None, None]
    if rng.random() < 0.5:
        k = rng.choice([3, 5]); s = rng.uniform(0.5, 1.2)
        x = torch.arange(k) - k // 2; g = torch.exp(-x.float() ** 2 / (2 * s * s)); g = g / g.sum()
        t = F.conv2d(F.pad(t, (k // 2,) * 4, mode='replicate'), g.view(1, 1, 1, k))
        t = F.conv2d(t, g.view(1, 1, k, 1))
    t = t.clamp(0, 1) ** rng.uniform(0.6, 1.6)
    t = t * rng.uniform(0.85, 1.15) + rng.uniform(-0.08, 0.08)
    t = t + torch.randn_like(t) * rng.uniform(0, 0.03)
    t = (t - t.min()) / (t.max() - t.min() + 1e-6)
    return t[0, 0].numpy()


class Knees(Dataset):
    def __init__(self, split, size, train):
        self.files = sorted((DATA / split).glob('*.npz'))
        self.size, self.train = size, train

    def __len__(self):
        return len(self.files)

    def __getitem__(self, i):
        d = np.load(self.files[i])
        ap, lat, msk = d['ap'].astype(np.float32), d['lat'].astype(np.float32), d['msk']
        if self.train:
            rng = np.random.default_rng()
            ap, lat = augment_film(ap, rng), augment_film(lat, rng)
        ap, lat = torch.from_numpy(ap)[None], torch.from_numpy(lat)[None]
        m = torch.from_numpy(msk.astype(np.int64))
        if self.size != ap.shape[-1]:
            ap = F.interpolate(ap[None], size=(self.size,) * 2, mode='bilinear', align_corners=True)[0]
            lat = F.interpolate(lat[None], size=(self.size,) * 2, mode='bilinear', align_corners=True)[0]
            oh = F.one_hot(m, N_CLASS).permute(3, 0, 1, 2).float()[None]
            m = F.interpolate(oh, size=(self.size,) * 3, mode='trilinear', align_corners=False)[0].argmax(0)
        return ap, lat, m


CE_WEIGHT = torch.tensor([0.5, 2.0, 2.0, 2.0])   # bone errors count more than background errors


def loss_fn(logits, target):
    ce = F.cross_entropy(logits, target, weight=CE_WEIGHT.to(logits.device))
    p = logits.softmax(1)
    oh = F.one_hot(target, N_CLASS).permute(0, 4, 1, 2, 3).float()
    inter = (p * oh).sum((2, 3, 4))[:, 1:]
    den = (p + oh).sum((2, 3, 4))[:, 1:]
    dice = 1 - ((2 * inter + 1) / (den + 1)).mean()
    return ce + dice


@torch.no_grad()
def evaluate(model, loader, dev):
    model.eval()
    scores = []
    for ap, lat, m in loader:
        pred = model(to_input(ap.to(dev), lat.to(dev))).argmax(1).cpu()
        for b in range(pred.shape[0]):
            row = []
            for c in range(1, N_CLASS):
                a, g = pred[b] == c, m[b] == c
                row.append(float(2 * (a & g).sum() / (a.sum() + g.sum() + 1e-6)))
            scores.append(row)
    model.train()
    return np.array(scores).mean(0)


def main():
    ap_ = argparse.ArgumentParser()
    ap_.add_argument('--size', type=int, default=96)
    ap_.add_argument('--epochs', type=int, default=16)
    ap_.add_argument('--bs', type=int, default=4)
    ap_.add_argument('--lr', type=float, default=5e-4)   # 2e-3 made the tibia class collapse at peak lr
    a = ap_.parse_args()
    dev = 'mps' if torch.backends.mps.is_available() else 'cpu'
    OUT.mkdir(parents=True, exist_ok=True)
    torch.manual_seed(0)
    model = build_model()
    n = init_from_femur(model)
    print(f'initialised {n} tensors from the NAAMII femur model', flush=True)
    model = model.to(dev)
    tr = DataLoader(Knees('train', a.size, True), batch_size=a.bs, shuffle=True, num_workers=4, persistent_workers=True, drop_last=True)
    va = DataLoader(Knees('val', a.size, False), batch_size=2, num_workers=2)
    opt = torch.optim.AdamW(model.parameters(), lr=a.lr, weight_decay=1e-4)
    steps = a.epochs * len(tr)
    sched = torch.optim.lr_scheduler.LambdaLR(opt, lambda s: min(1.0, (s + 1) / 100) * 0.5 * (1 + math.cos(math.pi * min(s, steps) / steps)))
    best, hist, t0 = -1.0, [], time.time()
    for ep in range(a.epochs):
        run = 0.0
        for i, (apx, latx, m) in enumerate(tr):
            logits = model(to_input(apx.to(dev), latx.to(dev)))
            loss = loss_fn(logits, m.to(dev))
            opt.zero_grad(set_to_none=True)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step()
            sched.step()
            run += loss.item()
            if i % 25 == 0:
                with torch.no_grad():
                    pr, mm = logits.argmax(1), m.to(dev)
                    d = [float(2 * ((pr == c) & (mm == c)).sum() / ((pr == c).sum() + (mm == c).sum() + 1e-6)) for c in range(1, N_CLASS)]
                print(f'ep {ep} it {i}/{len(tr)} loss {loss.item():.4f} lr {sched.get_last_lr()[0]:.1e} '
                      f'batch dice F/T/P {d[0]:.2f}/{d[1]:.2f}/{d[2]:.2f} {time.time() - t0:.0f}s', flush=True)
        v = evaluate(model, va, dev)
        rec = {'epoch': ep, 'train_loss': run / len(tr), 'val_dice': dict(zip(NAMES, map(float, v))), 'minutes': (time.time() - t0) / 60}
        hist.append(rec)
        print(json.dumps(rec), flush=True)
        score = float(v[:2].mean())          # femur + tibia drive implant sizing
        torch.save({'state_dict': model.state_dict(), 'size': a.size, 'epoch': ep, 'val': rec}, OUT / 'last.pt')
        if score > best:
            best = score
            torch.save({'state_dict': model.state_dict(), 'size': a.size, 'epoch': ep, 'val': rec}, OUT / 'best.pt')
        (OUT / 'history.json').write_text(json.dumps(hist, indent=1))


if __name__ == '__main__':
    main()
