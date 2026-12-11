"""Extend the network's proximal-femur volume down the diaphysis using the two radiographs' shaft
silhouettes (elliptical cross-sections = visual hull). This part is MEASURED from the films, not predicted."""
import numpy as np
from scipy import ndimage as ndi
from ml import real_xray as RX

def track_edges(im, y0, y1, x_init, win=60, step=3, frac=0.5):
    """Per row: shaft centre/width (px) by thresholding the background-corrected profile at frac*peak."""
    sm = ndi.gaussian_filter(im, (4, 1.5)); rows = []; cx = x_init
    for y in range(int(y0), int(y1), step):
        lo, hi = int(max(2, cx - win)), int(min(im.shape[1] - 3, cx + win)); p = sm[y, lo:hi]
        if len(p) < 30: break
        bg = np.interp(np.arange(len(p)), [0, len(p) - 1], [np.percentile(p[:10], 30), np.percentile(p[-10:], 30)]); q = p - bg
        pk = int(np.argmax(ndi.gaussian_filter1d(q, 5))); thr = q[pk] * frac
        l = pk
        while l > 0 and q[l] > thr: l -= 1
        r = pk
        while r < len(q) - 1 and q[r] > thr: r += 1
        c, w = (l + r) / 2 + lo, r - l; rows.append((y, c, w))
        if w > 10: cx = 0.7 * cx + 0.3 * c
    return np.array(rows)

def extend(mask, ap_img, lat_img, ap_valid, lat_valid, ap_head, lat_head, s_ap, s_lat, flip_lat=False,
           length_mm=200, pad=24):
    """mask: (128,128,128) PIR. Returns a taller PIR volume (P, I, R) with the shaft continued."""
    cyA, cyL = ap_head[1], lat_head[1]
    # start tracking 60 mm below the head centre (well inside the net FOV), down to the film's valid bottom
    def rng(cy, s, valid):
        y0 = cy + 60 / s; yb = np.where(valid.any(1))[0].max() - 4
        return y0, min(yb, cy + (RX.HEAD_I * 0 + 60 + length_mm) / s)
    a0, a1 = rng(cyA, s_ap, ap_valid); l0, l1 = rng(cyL, s_lat, lat_valid)
    # initial shaft x = centre of the net mask's lowest rows, mapped back to view pixels
    low = mask[:, 115:125, :]; pr = np.argwhere(low)
    r_c, p_c = pr[:, 2].mean(), pr[:, 0].mean()
    ax = ap_head[0] - (r_c - RX.HEAD_R) / s_ap
    lx = lat_head[0] + (p_c - RX.HEAD_P) / s_lat * (-1 if flip_lat else 1)
    A = track_edges(ap_img, a0, a1, ax); L = track_edges(lat_img, l0, l1, lx)
    I_a = RX.HEAD_I + (A[:, 0] - cyA) * s_ap; R_c = RX.HEAD_R - (A[:, 1] - ap_head[0]) * s_ap; R_w = A[:, 2] * s_ap
    I_l = RX.HEAD_I + (L[:, 0] - cyL) * s_lat; P_c = RX.HEAD_P + (L[:, 1] - lat_head[0]) * s_lat * (-1 if flip_lat else 1); P_w = L[:, 2] * s_lat
    lo, hi = int(np.ceil(max(I_a.min(), I_l.min()))), int(np.floor(min(I_a.max(), I_l.max())))
    ks = np.arange(lo, hi + 1)
    sm = lambda v: ndi.gaussian_filter1d(v, 4, mode='nearest')
    rc, rw = sm(np.interp(ks, I_a, R_c)), sm(np.interp(ks, I_a, R_w)); pc, pw = sm(np.interp(ks, I_l, P_c)), sm(np.interp(ks, I_l, P_w))
    # honour the net's own shaft position/size where they overlap (shift/scale the hull to match the net at the seam)
    seam = [k for k in ks if 105 <= k <= 125]
    if seam:
        idx = [int(k - lo) for k in seam]
        net_r = np.array([np.argwhere(mask[:, k, :])[:, 1].mean() for k in seam]); net_p = np.array([np.argwhere(mask[:, k, :])[:, 0].mean() for k in seam])
        rc += np.mean(net_r - rc[idx]); pc += np.mean(net_p - pc[idx])
    H = hi + 1; S = 128 + 2 * pad
    vol = np.zeros((S, max(H, 128), S), bool); vol[pad:pad + 128, :128, pad:pad + 128] = mask
    P_ax = np.arange(S)[:, None] - pad; R_ax = np.arange(S)[None, :] - pad
    for k, c0, a0_, c2, a2 in zip(ks, pc, pw / 2, rc, rw / 2):
        if k < 118: continue                     # inside the net FOV the network shape is kept
        h = ((P_ax - c0) / a0_) ** 2 + ((R_ax - c2) / a2) ** 2 <= 1.0
        vol[:, k, :] = (vol[:, k, :] & ndi.binary_dilation(h, iterations=3)) | h if k < 128 else h
    stats = dict(shaft_ml_diam_mm=round(float(np.median(rw)), 1), shaft_ap_diam_mm=round(float(np.median(pw)), 1),
                 extended_to_mm_below_head=round(float(H - RX.HEAD_I), 0))
    return vol, pad, stats
