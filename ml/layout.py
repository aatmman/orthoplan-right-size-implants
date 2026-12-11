"""Femoral-head landmark statistics of the NAAMII training frame (network frame, 1 mm voxels, PIR)."""
import numpy as np
from scipy import ndimage as ndi

def fit_sphere(pts):
    A = np.c_[2 * pts, np.ones(len(pts))]; b = (pts ** 2).sum(1)
    c, *_ = np.linalg.lstsq(A, b, rcond=None); r = np.sqrt(c[3] + (c[:3] ** 2).sum())
    return c[:3], r

def head_sphere(msk, r0=22.0):
    """Sphere fit to the femoral head: start 22 mm below the most superior femur voxel, keep surface points
    within a shell around the current sphere, refit (robust to trochanter / neck points)."""
    m = msk.astype(bool); surf = m & ~ndi.binary_erosion(m)
    pts = np.argwhere(surf).astype(float)
    top = pts[pts[:, 1] <= pts[:, 1].min() + 1].mean(0)
    c, r = top + np.array([0, r0, 0]), r0
    for tol in (10, 7, 5, 3, 3):
        d = np.linalg.norm(pts - c, axis=1); sel = pts[np.abs(d - r) < tol]
        sel = sel[sel[:, 1] < c[1] + 0.3 * r]          # head surface above the neck junction
        c, r = fit_sphere(sel)
    return c, r     # centre (P, I, R), radius in voxels (= mm)
