"""Simulate *clinical-style* biplanar radiographs from CT, aligned with the NAAMII network frame,
to measure how well a real-X-ray preprocessing pipeline bridges to the DRR training domain.

Differences from the NAAMII training DRR (which integrates max(HU,0) inside a 128 mm cube):
  - full-thickness Beer-Lambert attenuation of *all* tissue (mu ~ (HU+1000)), so soft tissue,
    fat, and pelvis outside the cube all contribute (AP: whole body depth; LAT: ipsilateral half)
  - random display LUT (window + gamma), detector blur and noise
The 128x128 field of view and the 1 mm pixel grid stay identical, so the GT mask stays valid.
"""
from __future__ import annotations
import numpy as np, SimpleITK as sitk, torch
from scipy import ndimage as ndi
from ml import drr

def full_pir(ct, centre, extent=(400, 128, 128)):
    """Resample CT on a PIR grid that is 128 mm (I) x 128 mm (R) around the ROI centre but `extent[0]` deep in P,
    and for LAT a separate grid wide in R. Returns (ap_vol, lat_vol) in HU with depth axis first-class."""
    d = np.array([[0, 1, 0], [0, 0, -1], [-1, 0, 0]], float); D = d.T.flatten().tolist()
    def grid(shape):
        ref = sitk.Image(list(shape[::-1]) if False else list(shape), sitk.sitkFloat32)
        ref.SetSpacing([1.0] * 3); ref.SetDirection(D)
        ref.SetOrigin((centre - d.T @ ((np.array(shape) - 1) / 2)).tolist())
        r = sitk.Resample(ct, ref, sitk.Transform(), sitk.sitkLinear, -1000.0, sitk.sitkFloat32)
        return sitk.GetArrayFromImage(r).transpose(2, 1, 0)
    return grid((extent[0], 128, 128)), grid((128, 128, extent[0]))

def mu(hu, bone_gain=0.6):
    hu = np.clip(hu, -1000, 3000)
    w = (hu + 1000) / 1000.0                              # water-equivalent density
    bone = np.clip(hu - 100, 0, None) / 1000.0 * bone_gain  # extra photo-electric absorption of bone (kVp-dependent)
    return (w + bone) * 0.02                               # ~0.2 /cm water at ~60 keV, per mm

def clinical_projection(vol_hu, axis, keep=None, rng=None, lut=True):
    rng = rng or np.random.default_rng(0)
    m = mu(vol_hu, rng.uniform(0.3, 1.5))
    if keep is not None:
        sl = [slice(None)] * 3; sl[axis] = keep; m = m[tuple(sl)]
    L = m.sum(axis)                                       # line integral (log domain), 128x128
    if not lut:
        return L
    lo, hi = np.percentile(L, rng.uniform(0, 5)), np.percentile(L, rng.uniform(97, 100))
    x = np.clip((L - lo) / (hi - lo + 1e-6), 0, 1) ** rng.uniform(0.6, 1.6)
    x = ndi.gaussian_filter(x, rng.uniform(0.3, 1.2)) + rng.normal(0, rng.uniform(0.0, 0.02), x.shape)
    return np.clip(x, 0, 1).astype(np.float32)

def make_clinical_case(ct_path, seg_path, is_left=True, rng=None):
    ct = sitk.ReadImage(str(ct_path), sitk.sitkFloat32); seg = drr._lcc(sitk.ReadImage(str(seg_path)))
    centre = drr.roi_center_phys(ct, seg)
    apv, latv = full_pir(ct, centre)
    if not is_left:
        apv, latv = apv[:, :, ::-1], latv[:, :, ::-1]
    ap = clinical_projection(apv, 0, rng=rng)
    # LAT: the ipsilateral half only (contralateral leg is out of the beam in a cross-table lateral).
    # In the mirrored-to-left frame the femur is near the middle of axis 2; body midline is toward +R.
    mid_r = int(np.clip(64 + 60, 0, latv.shape[2]))      # ~6 cm medial of femur centroid ~ pubic midline
    lat = clinical_projection(latv, 2, keep=slice(0, mid_r + (latv.shape[2] - 128) // 2), rng=rng)
    return ap, lat


def line_integral_components(ct_path, seg_path, is_left=True):
    """Pre-LUT components so display/kVp can be randomised on the fly:
    L = 0.02*(Lw + g*Lb) with Lw = sum (HU+1000)/1000, Lb = sum max(HU-100,0)/1000."""
    ct = sitk.ReadImage(str(ct_path), sitk.sitkFloat32); seg = drr._lcc(sitk.ReadImage(str(seg_path)))
    centre = drr.roi_center_phys(ct, seg)
    apv, latv = full_pir(ct, centre)
    if not is_left:
        apv, latv = apv[:, :, ::-1], latv[:, :, ::-1]
    latv = latv[:, :, :124 + (latv.shape[2] - 128) // 2]
    def comp(v, ax):
        h = np.clip(v, -1000, 3000)
        return ((h + 1000) / 1000).sum(ax).astype(np.float32), (np.clip(h - 100, 0, None) / 1000).sum(ax).astype(np.float32)
    (aw, ab), (lw, lb) = comp(apv, 0), comp(latv, 2)
    return dict(ap_w=aw, ap_b=ab, lat_w=lw, lat_b=lb)


def render(w, b, rng):
    """random kVp (bone gain), display window, gamma, blur, noise -> clinical-looking image in [0,1]"""
    L = 0.02 * (w + rng.uniform(0.3, 1.5) * b)
    lo, hi = np.percentile(L, rng.uniform(0, 5)), np.percentile(L, rng.uniform(97, 100))
    x = np.clip((L - lo) / (hi - lo + 1e-6), 0, 1) ** rng.uniform(0.6, 1.6)
    x = ndi.gaussian_filter(x, rng.uniform(0.3, 1.2)) + rng.normal(0, rng.uniform(0.0, 0.02), x.shape)
    return np.clip(x, 0, 1).astype(np.float32)


# ---------------- pelvis (TotalSeg-Hips frame: 288 mm field of view, network 128 px @ 2.25 mm) ----------------
def hip_line_integral_components(ct_path, seg_paths, depth=420, width_px=None):
    """Pre-LUT clinical components for an AP pelvis and a true lateral pelvis film, in the hip network frame
    (AP (I,R), LAT (P,I), 128 px over 288 mm). Full body thickness along the beam (both hips superimposed on LAT)."""
    import torch.nn.functional as F
    ct = drr.read_image(ct_path); seg = drr.hip_label(seg_paths)
    f = sitk.LabelShapeStatisticsImageFilter(); f.Execute(seg); centre = np.array(f.GetCentroid(1))
    d = np.array([[0, 1, 0], [0, 0, -1], [-1, 0, 0]], float); D = d.T.flatten().tolist(); n = drr.HIP_FOV
    def grid(shape):
        ref = sitk.Image(list(shape), sitk.sitkFloat32); ref.SetSpacing([1.0] * 3); ref.SetDirection(D)
        ref.SetOrigin((centre - d.T @ ((np.array(shape) - 1) / 2)).tolist())
        return sitk.GetArrayFromImage(sitk.Resample(ct, ref, sitk.Transform(), sitk.sitkLinear, -1000.0, sitk.sitkFloat32)).transpose(2, 1, 0)
    def comp(v, ax):
        h = np.clip(v, -1000, 3000)
        return ((h + 1000) / 1000).sum(ax), (np.clip(h - 100, 0, None) / 1000).sum(ax)
    def down(img):
        t = torch.from_numpy(np.ascontiguousarray(img, np.float32))[None, None]
        return F.interpolate(t, size=(drr.HIP_NET, drr.HIP_NET), mode='bilinear', align_corners=True)[0, 0].numpy()
    if width_px:   # wide field (e.g. 178 px = 400 mm) on the DRR pixel pitch, centred: central 128 px = the network window
        sp = (n - 1) / (drr.HIP_NET - 1)
        def wgrid(shape, spacing):
            ref = sitk.Image(list(shape), sitk.sitkFloat32); ref.SetSpacing(list(spacing)); ref.SetDirection(D)
            ref.SetOrigin((centre - d.T @ ((np.array(shape) - 1) / 2 * np.array(spacing))).tolist())
            return sitk.GetArrayFromImage(sitk.Resample(ct, ref, sitk.Transform(), sitk.sitkLinear, -1000.0, sitk.sitkFloat32)).transpose(2, 1, 0)
        aw, ab = comp(wgrid((depth, width_px, width_px), (1.0, sp, sp)), 0)
        lw, lb = comp(wgrid((width_px, width_px, depth), (sp, sp, 1.0)), 2)
        return dict(ap_w=aw.astype(np.float32), ap_b=ab.astype(np.float32), lat_w=lw.astype(np.float32), lat_b=lb.astype(np.float32))
    aw, ab = comp(grid((depth, n, n)), 0)
    lw, lb = comp(grid((n, n, depth)), 2)
    # 288 px detector at 1 mm -> 128 px (line integrals are linear, so resample before the display LUT)
    return dict(ap_w=down(aw), ap_b=down(ab), lat_w=down(lw), lat_b=down(lb))
