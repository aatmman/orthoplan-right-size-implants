"""Real radiograph (viewing orientation) -> 128x128 network-frame crops aligned to the NAAMII training layout.

Geometry (verified against MONAI PILReader(reverse_indexing) + Image.rotate(90) in XrayTo3DShape):
  AP_net[I, R]  = fliplr(AP view crop)      (view x increasing = patient Left; standard AP display)
  LAT_net[P, I] = transpose(LAT view crop)  (view x increasing = Posterior; FLIP_LAT if the film is the other way)
Both views share the I (vertical) axis, so the femoral-head centre is put on the same row in both.
Scale: 1 net pixel = 1 mm. If the true pixel spacing is unknown it is derived from the fitted head radius
and a population prior (23.3 mm, TotalSeg ground truth); this makes absolute size an ASSUMPTION.
"""
from __future__ import annotations
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

# Training-frame landmarks (mean over NAAMII-protocol ground-truth masks; see ml/layout.py)
HEAD_I, HEAD_R, HEAD_P = 52.3, 85.2, 56.3
HEAD_RADIUS_PRIOR_MM = 23.3

def load_gray(path, border=4):
    im = np.asarray(Image.open(path).convert('L'), np.float32) / 255.0
    return im

def suppress_overlays(im, thr=0.93, grow=2):
    """Burned-in text / frame lines are saturated white: replace them with the local median."""
    m = ndi.binary_dilation(im > thr, iterations=grow)
    if not m.any(): return im
    med = ndi.median_filter(im, 9)
    out = im.copy(); out[m] = med[m]
    m2 = ndi.binary_dilation(out > thr, iterations=grow)       # thick strokes: second pass with larger window
    if m2.any(): out[m2] = ndi.median_filter(out, 21)[m2]
    return out

def valid_mask(im, margin=7, sat=0.82, flat_std=0.035, win=15, min_area=1500):
    """True where the pixel is real anatomy: inside the screenshot frame, and not a flat saturated
    collimator/shield region. Burned-in text is handled by suppress_overlays."""
    ys = np.where(im.mean(1) > 0.05)[0]; xs = np.where(im.mean(0) > 0.05)[0]
    v = np.zeros_like(im, bool)
    v[ys.min() + margin: ys.max() - margin + 1, xs.min() + margin: xs.max() - margin + 1] = True
    mu = ndi.uniform_filter(im, win); sd = np.sqrt(np.clip(ndi.uniform_filter(im ** 2, win) - mu ** 2, 0, None))
    flat = (mu > sat) & (sd < flat_std)
    lab, n = ndi.label(flat)
    if n:
        edge = v & ~ndi.binary_erosion(v, iterations=12)          # collimator / shield regions touch the film edge
        keep = [i for i in range(1, n + 1) if (lab == i).sum() >= min_area and (edge & (lab == i)).any()]
        big = np.isin(lab, keep)
        v &= ~ndi.binary_dilation(big, iterations=4)
    return v

def fill_invalid(im, valid):
    """nearest-valid-pixel fill so filters don't see hard edges at the frame / shield boundary"""
    if valid.all(): return im
    idx = ndi.distance_transform_edt(~valid, return_distances=False, return_indices=True)
    return im[tuple(idx)]

def refine_head_circle(im, cx, cy, r, arc=(0, 360), search=0.3, n=180):
    """Snap a rough head circle to the strongest outward-decreasing edge along radial rays, then LSQ fit."""
    sm = ndi.gaussian_filter(im, 1.5)
    pts = []
    for a in np.deg2rad(np.linspace(arc[0], arc[1], n, endpoint=False)):
        rr = np.linspace(r * (1 - search), r * (1 + search), 60)
        xs, ys = cx + rr * np.cos(a), cy + rr * np.sin(a)
        ok = (xs > 1) & (ys > 1) & (xs < im.shape[1] - 2) & (ys < im.shape[0] - 2)
        if ok.sum() < 20: continue
        prof = ndi.map_coordinates(sm, [ys[ok], xs[ok]], order=1)
        g = -np.gradient(prof)                               # bright inside -> dark outside
        k = int(np.argmax(g))
        if g[k] > 0.002: pts.append((xs[ok][k], ys[ok][k]))
    pts = np.array(pts)
    for _ in range(3):
        A = np.c_[2 * pts, np.ones(len(pts))]; b = (pts ** 2).sum(1)
        c, *_ = np.linalg.lstsq(A, b, rcond=None); rad = np.sqrt(c[2] + c[0] ** 2 + c[1] ** 2)
        res = np.abs(np.linalg.norm(pts - c[:2], axis=1) - rad); pts = pts[res < max(2.0, np.percentile(res, 75))]
    return float(c[0]), float(c[1]), float(rad), pts

def crop_to_net(im, cx, cy, mm_per_px, head_row, head_col, size=128):
    """Resample the view so the head centre (cx,cy) lands at (head_row, head_col) on a 1 mm grid."""
    rows, cols = np.mgrid[0:size, 0:size].astype(np.float32)
    ys = cy + (rows - head_row) / mm_per_px; xs = cx + (cols - head_col) / mm_per_px
    # area-averaging when downsampling: pre-blur by the scale factor
    sig = max(0.0, 0.5 * (1 / mm_per_px - 1)) if mm_per_px < 1 else 0
    src = ndi.gaussian_filter(im, sig) if sig > 0 else im
    out = ndi.map_coordinates(src, [ys, xs], order=1, mode='nearest')
    valid = (ys >= 0) & (ys <= im.shape[0] - 1) & (xs >= 0) & (xs <= im.shape[1] - 1)
    return out, valid

def to_network_frame(ap_img, lat_img, ap_head, lat_head, ap_mm_px=None, lat_mm_px=None, flip_lat=False, mirror=False,
                     ap_valid=None, lat_valid=None):
    """ap_head/lat_head = (cx, cy, r) in view pixels. Returns AP_net (I,R), LAT_net (P,I), validity masks, scales."""
    ap_valid = valid_mask(ap_img) if ap_valid is None else ap_valid
    lat_valid = valid_mask(lat_img) if lat_valid is None else lat_valid
    ap_img, lat_img = fill_invalid(ap_img, ap_valid), fill_invalid(lat_img, lat_valid)
    s_ap = ap_mm_px or HEAD_RADIUS_PRIOR_MM / ap_head[2]
    s_lat = lat_mm_px or HEAD_RADIUS_PRIOR_MM / lat_head[2]
    if mirror:                       # right femur: mirror the AP view so it looks like a left femur
        ap_img = ap_img[:, ::-1]; ap_valid = ap_valid[:, ::-1]; ap_head = (ap_img.shape[1] - 1 - ap_head[0],) + tuple(ap_head[1:])
    if flip_lat:
        lat_img = lat_img[:, ::-1]; lat_valid = lat_valid[:, ::-1]; lat_head = (lat_img.shape[1] - 1 - lat_head[0],) + tuple(lat_head[1:])
    # AP view: col index after fliplr equals R; head at R=HEAD_R  -> in view coords col = 127-HEAD_R
    ap_v, ap_ok = crop_to_net(ap_img, ap_head[0], ap_head[1], s_ap, HEAD_I, 127 - HEAD_R)
    lat_v, lat_ok = crop_to_net(lat_img, lat_head[0], lat_head[1], s_lat, HEAD_I, HEAD_P)
    ap_ok &= crop_to_net(ap_valid.astype(np.float32), ap_head[0], ap_head[1], s_ap, HEAD_I, 127 - HEAD_R)[0] > 0.5
    lat_ok &= crop_to_net(lat_valid.astype(np.float32), lat_head[0], lat_head[1], s_lat, HEAD_I, HEAD_P)[0] > 0.5
    return (np.ascontiguousarray(ap_v[:, ::-1]), np.ascontiguousarray(lat_v.T),
            np.ascontiguousarray(ap_ok[:, ::-1]), np.ascontiguousarray(lat_ok.T), s_ap, s_lat)
