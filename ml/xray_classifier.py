"""Which X-ray is this? Small CNN: hip vs knee, front (AP) vs side (LAT). 4 classes: hip_ap, hip_lat, knee_ap, knee_lat.

Training images (split by person, never mixed):
  knee   ml/cache/knee/{train,val,test}  DRRs from VSD knee CTs (128 mm field)
  hip    ml/cache/tr       proximal femur: DRR + clinical-style film renders (128 mm field)
         ml/cache/hip_tr2  pelvis:         DRR (288 mm) + clinical-style film renders of the whole 400 mm film
Heavy augmentation (zoom out/in, soft-tissue haze, contrast curve, blur, noise, flips, rotation, burned-in text boxes,
frames) so the network learns the shape of the joint, not the look of a simulated image.

  python ml/xray_classifier.py train 4000   -> ml/models/xray_view_classifier.pt + ml/results_xray_classifier.json
  python ml/xray_classifier.py eval
  python ml/xray_classifier.py predict a.png b.png
"""
import json
import sys
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
from PIL import Image
from scipy import ndimage as ndi

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "ml"))
sys.path.insert(0, str(ROOT))
CLASSES = ["hip_ap", "hip_lat", "knee_ap", "knee_lat"]
SIZE = 128
OUT = ROOT / "ml" / "models" / "xray_view_classifier.pt"
dev = "mps" if torch.backends.mps.is_available() else ("cuda" if torch.cuda.is_available() else "cpu")


# ------------------------------------------------------------------ model
class Net(nn.Module):
    def __init__(self, n=4):
        super().__init__()
        ch = [1, 16, 32, 64, 96, 128]
        layers = []
        for a, b in zip(ch[:-1], ch[1:]):
            layers += [nn.Conv2d(a, b, 3, padding=1, bias=False), nn.BatchNorm2d(b), nn.ReLU(inplace=True), nn.Conv2d(b, b, 3, padding=1, bias=False), nn.BatchNorm2d(b), nn.ReLU(inplace=True), nn.MaxPool2d(2)]
        self.f = nn.Sequential(*layers)
        self.head = nn.Sequential(nn.Dropout(0.3), nn.Linear(ch[-1], n))

    def forward(self, x):
        return self.head(self.f(x).mean((2, 3)))


# ------------------------------------------------------------------ preprocessing (same for training and real films)
def to_square(img: np.ndarray, size=SIZE) -> np.ndarray:
    """Grey image (any size, 0..1) -> size x size: pad the short side with the edge median, resize, stretch 1-99 %."""
    h, w = img.shape
    s = max(h, w)
    fill = float(np.median(np.concatenate([img[0], img[-1], img[:, 0], img[:, -1]])))
    sq = np.full((s, s), fill, np.float32)
    sq[(s - h) // 2:(s - h) // 2 + h, (s - w) // 2:(s - w) // 2 + w] = img
    t = torch.from_numpy(sq)[None, None]
    t = F.interpolate(t, size=(size, size), mode="area")[0, 0].numpy()
    lo, hi = np.percentile(t, 1), np.percentile(t, 99)
    return np.clip((t - lo) / (hi - lo + 1e-6), 0, 1).astype(np.float32)


def load_film(path_or_bytes) -> np.ndarray:
    im = Image.open(path_or_bytes).convert("L")
    im.thumbnail((768, 768))
    return np.asarray(im, np.float32) / 255.0


# ------------------------------------------------------------------ data
def _load():
    import sim_clinical as S  # noqa: F401  (render used below)
    data = {"train": {c: [] for c in CLASSES}, "test": {c: [] for c in CLASSES}}
    for split, dirs in (("train", ["train", "val"]), ("test", ["test"])):
        for d in dirs:
            for f in sorted((ROOT / "ml/cache/knee" / d).glob("*.npz")):
                if split == "train" or f.stem.endswith("_00"):
                    z = np.load(f)
                    data[split]["knee_ap"].append(("drr", z["ap"].astype(np.float32)))
                    data[split]["knee_lat"].append(("drr", np.ascontiguousarray(z["lat"].astype(np.float32).T)))  # network LAT is (P,I): make it upright
    for src in ("tr", "hip_tr2"):
        for f in sorted((ROOT / "ml/cache" / src).glob("*.npz")):
            split = "test" if f.stem.startswith("test_") else "train"
            z = np.load(f)
            for v in ("ap", "lat"):
                up = (lambda a: np.ascontiguousarray(a.T)) if v == "lat" else (lambda a: a)  # network LAT is (P,I): make it upright
                data[split][f"hip_{v}"].append(("drr", up(z[f"drr_{v}"].astype(np.float32))))
                data[split][f"hip_{v}"].append(("film", (up(z[f"{v}_w"].astype(np.float32)), up(z[f"{v}_b"].astype(np.float32)))))
    return data


def _haze(rng, n=SIZE):
    f = ndi.gaussian_filter(rng.normal(0, 1, (n, n)), rng.uniform(12, 30))
    f = (f - f.min()) / (np.ptp(f) + 1e-6)
    return f.astype(np.float32)


def augment(item, rng, train=True):
    import sim_clinical as S
    kind, x = item
    img = S.render(x[0], x[1], rng) if kind == "film" else x.copy()
    img = to_square(img)
    if not train:
        return img
    if kind == "drr" and rng.random() < 0.75:  # soft tissue / scatter that DRRs do not have
        img = np.clip(img * rng.uniform(0.6, 1.0) + _haze(rng) * rng.uniform(0.1, 0.45), 0, None)
    r = rng.random()
    if r < 0.55:  # zoom out: the joint is smaller on a real film
        s = rng.uniform(0.38, 0.95)
        k = max(24, int(SIZE * s))
        small = F.interpolate(torch.from_numpy(img)[None, None], size=(k, k), mode="area")[0, 0].numpy()
        bg = _haze(rng) * rng.uniform(0.05, 0.5) + np.percentile(img, rng.uniform(1, 20))
        y0, x0 = rng.integers(0, SIZE - k + 1, 2)
        bg[y0:y0 + k, x0:x0 + k] = small
        img = bg
    elif r < 0.85:  # zoom in
        s = rng.uniform(0.72, 1.0)
        k = int(SIZE * s)
        y0, x0 = rng.integers(0, SIZE - k + 1, 2)
        img = F.interpolate(torch.from_numpy(np.ascontiguousarray(img[y0:y0 + k, x0:x0 + k]))[None, None], size=(SIZE, SIZE), mode="bilinear", align_corners=False)[0, 0].numpy()
    if rng.random() < 0.5:
        img = img[:, ::-1]
    if rng.random() < 0.2:  # films saved or scanned sideways (same joint, same view)
        img = np.rot90(img, k=int(rng.choice([1, 3])))
    img = ndi.rotate(img, rng.uniform(-12, 12), reshape=False, mode="nearest")
    img = (img - img.min()) / (np.ptp(img) + 1e-6)
    img = np.clip(img, 0, 1) ** rng.uniform(0.55, 1.8)
    img = img * rng.uniform(0.8, 1.15) + rng.uniform(-0.08, 0.08)
    img = ndi.gaussian_filter(img, rng.uniform(0, 1.4)) + rng.normal(0, rng.uniform(0, 0.04), img.shape)
    for _ in range(rng.integers(0, 4) if rng.random() < 0.45 else 0):  # burned-in text / markers
        h, w = rng.integers(3, 10), rng.integers(6, 34)
        y, x0 = rng.integers(0, SIZE - h), rng.integers(0, SIZE - w)
        img[y:y + h, x0:x0 + w] = rng.uniform(0.85, 1.0)
    if rng.random() < 0.25:  # screenshot frame / collimator edge
        b = rng.integers(2, 14)
        val = rng.choice([0.0, 1.0])
        side = rng.integers(0, 4)
        if side == 0: img[:b] = val
        elif side == 1: img[-b:] = val
        elif side == 2: img[:, :b] = val
        else: img[:, -b:] = val
    img = np.clip(img, 0, 1)
    lo, hi = np.percentile(img, 1), np.percentile(img, 99)
    return np.clip((img - lo) / (hi - lo + 1e-6), 0, 1).astype(np.float32)


def norm(img):
    return (img - 0.5) / 0.25


# ------------------------------------------------------------------ train / eval
def train(iters=4000, bs=64):
    data = _load()
    print({c: len(v) for c, v in data["train"].items()}, "test", {c: len(v) for c, v in data["test"].items()}, flush=True)
    torch.manual_seed(0)
    rng = np.random.default_rng(0)
    net = Net().to(dev)
    opt = torch.optim.AdamW(net.parameters(), 2e-3, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, 2e-3, total_steps=iters)
    t0 = time.time()
    for it in range(iters):
        ys = rng.integers(0, 4, bs)
        xs = np.stack([augment(data["train"][CLASSES[y]][rng.integers(len(data["train"][CLASSES[y]]))], rng) for y in ys])
        x = torch.from_numpy(norm(xs))[:, None].to(dev)
        loss = F.cross_entropy(net(x), torch.from_numpy(ys).to(dev), label_smoothing=0.05)
        opt.zero_grad()
        loss.backward()
        opt.step()
        sched.step()
        if it % 250 == 0 or it == iters - 1:
            print(f"it {it} loss {loss.item():.3f} ({time.time() - t0:.0f}s)", flush=True)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    torch.save({"state_dict": net.cpu().state_dict(), "classes": CLASSES, "size": SIZE}, OUT)
    return evaluate(data)


def load_model(path=OUT):
    ck = torch.load(path, map_location="cpu", weights_only=True)
    net = Net(len(ck["classes"]))
    net.load_state_dict(ck["state_dict"])
    return net.eval(), ck["classes"]


@torch.no_grad()
def predict_array(net, classes, img: np.ndarray, tta=True):
    sq = to_square(img)
    xs = [sq, sq[:, ::-1]] if tta else [sq]
    x = torch.from_numpy(norm(np.stack(xs).copy()))[:, None]
    p = net(x).softmax(1).mean(0).numpy()
    i = int(p.argmax())
    joint, view = classes[i].split("_")
    pj = {"hip": float(p[0] + p[1]), "knee": float(p[2] + p[3])}
    pv = {"ap": float(p[0] + p[2]), "lat": float(p[1] + p[3])}
    return {"label": classes[i], "joint": max(pj, key=pj.get), "view": max(pv, key=pv.get), "p_joint": pj, "p_view": pv, "p": {c: float(v) for c, v in zip(classes, p)}}


def evaluate(data=None):
    data = data or _load()
    net, classes = load_model()
    rng = np.random.default_rng(123)
    res = {}
    conf = np.zeros((4, 4), int)
    for ci, c in enumerate(CLASSES):
        for item in data["test"][c]:
            img = augment(item, rng, train=False)
            r = predict_array(net, classes, img)
            conf[ci, CLASSES.index(r["label"])] += 1
    n = conf.sum()
    joint_ok = conf[:2, :2].sum() + conf[2:, 2:].sum()
    view_ok = sum(conf[i, j] for i in range(4) for j in range(4) if i % 2 == j % 2)
    res["simulated_test"] = {"n": int(n), "exact_4class": round(float(np.trace(conf) / n), 4), "joint_accuracy": round(float(joint_ok / n), 4), "view_accuracy": round(float(view_ok / n), 4), "confusion_rows_true_cols_pred": conf.tolist(), "classes": CLASSES}
    # films we have on disk (not training data). Expected labels set by hand from what each film shows.
    films = [
        ("frontend/public/demo-data/clinical_xray_biplanar_femur_ap.png", "hip_ap", "real hip film (screenshot, femur demo case)"),
        ("frontend/public/demo-data/clinical_xray_biplanar_femur_lat.png", "hip_lat", "real hip film (screenshot, femur demo case)"),
        ("ml/data/patient_pelvis_2026-05/pelvis_ap_photo.png", "hip_ap", "real pelvis film (phone photo)"),
        ("ml/data/patient_pelvis_2026-05/femur_lat_right_photo.png", "hip_lat", "real frog-leg hip film (phone photo)"),
        ("ml/data/patient_pelvis_2026-05/femur_lat_left_photo.png", "hip_lat", "real frog-leg hip film (phone photo)"),
        ("demo/films/knee_left_front_AP.png", "knee_ap", "simulated knee film (VSD test person)"),
        ("frontend/public/demo-data/sim_xray_biplanar_knee_019_l_lat.png", "knee_lat", "simulated knee film saved sideways (preview image)"),
        ("demo/films/knee_left_side_LAT.png", "knee_lat", "simulated knee film (VSD test person)"),
        ("demo/films/hip_pelvis_front_AP.png", "hip_ap", "simulated pelvis film (TotalSeg test person)"),
        ("demo/films/hip_pelvis_side_LAT.png", "hip_lat", "simulated pelvis film (TotalSeg test person)"),
    ]
    out = []
    for path, exp, kind in films:
        p = ROOT / path
        if not p.exists():
            continue
        r = predict_array(net, classes, load_film(p))
        out.append({"film": Path(path).name if "patient" not in path else f"patient film ({kind})", "kind": kind, "expected": exp, "predicted": r["label"], "joint_ok": r["joint"] == exp.split("_")[0], "view_ok": r["view"] == exp.split("_")[1], "p_joint": round(r["p_joint"][r["joint"]], 3)})
    res["films_on_disk"] = out
    res["note"] = "Simulated test = held-out people, images made from CT (no augmentation at test). No real knee film was available, so knee accuracy on real films is not measured."
    json.dump(res, open(ROOT / "ml/results_xray_classifier.json", "w"), indent=1)
    print(json.dumps(res, indent=1))
    return res


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "train"
    if cmd == "train":
        train(int(sys.argv[2]) if len(sys.argv) > 2 else 4000)
    elif cmd == "eval":
        evaluate()
    elif cmd == "predict":
        net, classes = load_model()
        for a in sys.argv[2:]:
            print(a, predict_array(net, classes, load_film(a)))
