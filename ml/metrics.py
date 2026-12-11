import numpy as np
from scipy import ndimage as ndi

def dice(a, b):
    a, b = a.astype(bool), b.astype(bool)
    return float(2 * (a & b).sum() / (a.sum() + b.sum() + 1e-8))

def _surface(m):
    return m & ~ndi.binary_erosion(m)

def surface_metrics(pred, gt, spacing=1.0):
    """HD95 and ASD (symmetric, mm) between binary volumes."""
    pred, gt = pred.astype(bool), gt.astype(bool)
    if not pred.any() or not gt.any():
        return dict(hd95=float('nan'), asd=float('nan'))
    sp, sg = _surface(pred), _surface(gt)
    dg = ndi.distance_transform_edt(~sg, sampling=spacing); dp = ndi.distance_transform_edt(~sp, sampling=spacing)
    d1, d2 = dg[sp], dp[sg]
    return dict(hd95=float(max(np.percentile(d1, 95), np.percentile(d2, 95))), asd=float((d1.sum() + d2.sum()) / (len(d1) + len(d2))))
