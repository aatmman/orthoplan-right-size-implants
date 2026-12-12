"""Knee: a real front (AP) film + a real side (lateral) film -> 3D femur, tibia and kneecap.

Both films are required: one view cannot give a 3D shape.

How a film is put into the network's frame (the frame the knee model was trained in, see ml/knee_prep.py):
  * a 128 mm square at 1 mm per pixel, centred 10 mm above the joint line;
  * AP image rows run superior -> inferior, columns run along the patient's left-right axis;
  * lateral image is stored transposed (rows = anterior-posterior, columns = superior -> inferior).
The user marks the joint-line centre on each film. Scale comes from the given pixel spacing or, when none is
given, from the femoral condyle width marked on the AP film (population prior, see CONDYLE_WIDTH_PRIOR_MM).
Left/right on the AP film follows the standard radiographic display (patient's right on the viewer's left) and
the knee side the user gives; `ap_mirrored=True` overrides it for a film shown the other way round. Front/back on
the lateral film is found from anatomy: both ways are run and the one where the kneecap exists and lies in front
of the femur is kept (tested on simulated films: the wrong way loses the kneecap almost completely).

Approximate, demo-grade. The knee network was trained on simulated films (DRRs) from 21 people and has NOT
been validated on real films. Decision-support prototype, not for clinical use.
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F
from scipy import ndimage as ndi

from ml import real_xray as RX

ROOT = Path(__file__).resolve().parents[1]
MODEL_PATH = ROOT / 'ml' / 'models' / 'knee_attunet_96.pt'
FOV, ABOVE_JOINT = 128, 10.0
CONDYLE_WIDTH_PRIOR_MM = 85.9      # widest femoral ML width over the distal 30 mm: mean of the 41 training knees (SD 6.0)

_MODEL = {}


def device():
    return 'cuda' if torch.cuda.is_available() else ('mps' if torch.backends.mps.is_available() else 'cpu')


def get_model(dev=None):
    from ml.knee_train import build_model
    dev = dev or device()
    if dev not in _MODEL:
        ck = torch.load(MODEL_PATH, map_location='cpu', weights_only=False)
        m = build_model(); m.load_state_dict(ck['state_dict']); _MODEL[dev] = (m.to(dev).eval(), int(ck['size']))
    return _MODEL[dev]


def window(img, joint_xy, mm_px, above=ABOVE_JOINT, n=FOV):
    """128 mm x 128 mm crop at 1 mm/px, rows superior->inferior, centred `above` mm over the joint point."""
    cx, cy = joint_xy
    cy = cy - above / mm_px
    t = (np.arange(n) - (n - 1) / 2) * 1.0 / mm_px
    rr, cc = np.meshgrid(cy + t, cx + t, indexing='ij')
    valid = (rr >= 0) & (rr <= img.shape[0] - 1) & (cc >= 0) & (cc <= img.shape[1] - 1)
    sm = ndi.gaussian_filter(img, max(0.0, 0.5 / mm_px - 0.5)) if mm_px < 1 else img
    out = ndi.map_coordinates(sm, [rr, cc], order=1, mode='nearest')
    return out.astype(np.float32), valid


def normalise(w, valid):
    v = w[valid] if valid.any() else w.ravel()
    lo, hi = np.percentile(v, 1), np.percentile(v, 99.5)
    out = np.clip((w - lo) / (hi - lo + 1e-6), 0, 1)
    return out * valid


@torch.no_grad()
def predict(ap_net, lat_net):
    """ap_net (I,R) and lat_net (P,I), 128x128 in 0..1 -> (labels 128^3 PIR, max-softmax 128^3)."""
    from ml.knee_train import to_input
    model, size = get_model()
    dev = next(model.parameters()).device
    a = torch.from_numpy(ap_net)[None, None].float(); l = torch.from_numpy(lat_net)[None, None].float()
    if size != FOV:
        a = F.interpolate(a, size=(size,) * 2, mode='bilinear', align_corners=True)
        l = F.interpolate(l, size=(size,) * 2, mode='bilinear', align_corners=True)
    logit = model(to_input(a.to(dev), l.to(dev))).float().cpu()
    if size != FOV:
        logit = F.interpolate(logit, size=(FOV,) * 3, mode='trilinear', align_corners=False)
    p = torch.softmax(logit, 1)[0]
    conf, lab = p.max(0)
    return lab.numpy().astype(np.uint8), conf.numpy()


def clean(lab):
    out = np.zeros_like(lab)
    for c in (1, 2, 3):
        m = lab == c
        if not m.any():
            continue
        cc, n = ndi.label(m)
        if n > 1:
            sizes = ndi.sum(m, cc, range(1, n + 1)); m = cc == (1 + int(np.argmax(sizes)))
        out[ndi.binary_fill_holes(m) & (out == 0)] = c
    return out


def reconstruct(ap_path_or_img, lat_path_or_img, ap_joint, lat_joint, *, side='left', ap_condyles=None,
                ap_mm_px=None, lat_mm_px=None, ap_mirrored=False):
    """ap_joint / lat_joint: (x, y) pixel of the joint-line centre on each film.
    ap_condyles: ((x1, y1), (x2, y2)) the medial and lateral edges of the femoral condyles on the AP film,
    used for scale when no pixel spacing is given. Returns dict with labels, net-frame images and QA."""
    from ml.xray_to_stl import reprojection_agreement
    load = lambda x: RX.suppress_overlays(RX.load_gray(x)) if isinstance(x, (str, Path)) else np.asarray(x, np.float32)
    ap, lat = load(ap_path_or_img), load(lat_path_or_img)
    if ap_mm_px:
        s_ap, src = float(ap_mm_px), 'given pixel spacing'
    elif ap_condyles is not None:
        (x1, y1), (x2, y2) = ap_condyles
        width_px = float(np.hypot(x2 - x1, y2 - y1))
        if width_px < 10:
            raise ValueError('Condyle width is too small: mark the two outer edges of the femoral condyles.')
        s_ap, src = CONDYLE_WIDTH_PRIOR_MM / width_px, f'condyle-width prior {CONDYLE_WIDTH_PRIOR_MM} mm'
    else:
        raise ValueError('Give the pixel spacing or mark the condyle width on the front film.')
    s_lat = float(lat_mm_px) if lat_mm_px else s_ap      # same magnification assumed when not given
    ap_w, ap_v = window(ap, ap_joint, s_ap)
    lat_w, lat_v = window(lat, lat_joint, s_lat)
    ap_w, lat_w = normalise(ap_w, ap_v), normalise(lat_w, lat_v)
    best = None
    # network frame = a left knee with AP columns running toward the patient's right (ml/knee_prep.py);
    # a standard display of a left knee runs the other way, a right knee (mirrored in training) runs the same way
    ap_flip = (side == 'left') != bool(ap_mirrored)
    for ap_flip in (ap_flip,):
        for lat_flip in (False, True):
            a = ap_w[:, ::-1] if ap_flip else ap_w
            av = ap_v[:, ::-1] if ap_flip else ap_v
            l = (lat_w[:, ::-1] if lat_flip else lat_w).T          # display (I, A/P) -> net (P, I)
            lv = (lat_v[:, ::-1] if lat_flip else lat_v).T
            a, l, av, lv = (np.ascontiguousarray(x) for x in (a, l, av, lv))
            lab, conf = predict(a, l)
            lab = clean(lab)
            bone = lab > 0
            if not bone.any():
                continue
            agree = reprojection_agreement(bone, a, l, av, lv)
            c = float(conf[bone].mean())
            have = all((lab == k).sum() > 500 for k in (1, 2))
            pat, fem = lab == 3, lab == 1
            # axis 0 runs posterior: the kneecap must sit in front of (lower axis-0 index than) the femur
            pat_ok = pat.sum() > 3000 and fem.any() and np.argwhere(pat)[:, 0].mean() < np.argwhere(fem)[:, 0].mean()
            score = c + 0.5 * (agree['ap_silhouette_dice'] + agree['lat_silhouette_dice']) + (0.2 if have else 0) + (1.0 if pat_ok else 0)
            cand = dict(lab=lab, a=a, l=l, score=score, conf=c, agree=agree, ap_flip=ap_flip, lat_flip=lat_flip)
            if best is None or score > best['score']:
                best = cand
    if best is None:
        raise RuntimeError('The model found no bone in these films. Check the joint marks and the scale.')
    qa = dict(confidence=round(best['conf'], 3), **best['agree'], side=side, ap_display_mirrored=bool(ap_mirrored),
              lat_front_back_swapped=best['lat_flip'], ap_mm_per_px=round(s_ap, 4), lat_mm_per_px=round(s_lat, 4),
              scale_source=src, field_of_view_mm=FOV,
              note='No ground truth on real films: silhouette Dice only says how well the 3D shadows match the films.')
    return dict(labels=best['lab'], ap_net=best['a'], lat_net=best['l'], qa=qa)
