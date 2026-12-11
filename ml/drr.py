"""Re-implementation of the NAAMII TotalSeg-Femur DRR protocol (XrayTo3DPreprocess,
preprocess_totalsegmentor_femur.py) without the ITK DRRSiddonJacobs binary.

Protocol: largest-component femur mask; right femurs mirrored to left; 128 mm cube
(L-R/A-P centred on the femur centroid, S-I from the femur bounding box exactly as upstream);
CT padded with -1024; reoriented to PIR; DRR = line integral of max(HU - 0, 0)
(DRRSiddonJacobs threshold 0), 1.0 mm pixels, 128 x 128, min-max scaled.
Returned images are already in the *network frame*: AP indexes (I,R), LAT indexes (P,I).
"""
from __future__ import annotations
import numpy as np, SimpleITK as sitk, torch, torch.nn.functional as F

SIZE, RES = 128, 1.0


def _lcc(seg):
    cc = sitk.RelabelComponent(sitk.ConnectedComponent(sitk.Cast(seg > 0, sitk.sitkUInt8)), sortByObjectSize=True)
    return sitk.Cast(cc == 1, sitk.sitkUInt8)


def roi_center_phys(ct, seg):
    """Physical centre of the upstream extract_bbox_topleft ROI (ported, including its S-I quirk)."""
    f = sitk.LabelShapeStatisticsImageFilter(); f.Execute(seg)
    bbox = f.GetBoundingBox(1); vs = [int(np.around(SIZE * RES / s)) for s in seg.GetSpacing()]
    cidx = ct.TransformPhysicalPointToIndex(f.GetCentroid(1))
    o, sz = list(bbox[:3]), list(bbox[3:])
    o[0] = int(cidx[0] - vs[0] // 2); o[1] = int(cidx[1] - vs[1] // 2)
    code = sitk.DICOMOrientImageFilter_GetOrientationFromDirectionCosines(seg.GetDirection())
    si = [i for i, c in enumerate(code) if c in 'SI'][0]
    if sz[2] >= vs[2] and code[si] == 'S':
        o[2] = sz[2] - vs[2] + 3
    centre_idx = [o[i] + (vs[i] - 1) / 2 for i in range(3)]
    return np.array(ct.TransformContinuousIndexToPhysicalPoint(centre_idx))


def pir_grid(ct, seg, centre, size=SIZE, res=RES):
    """Resample CT (linear) and seg (nearest) onto a size^3, res-mm PIR grid centred on `centre` (seg may be None)."""
    SIZE, RES = size, res
    # PIR direction: axis0 -> +P, axis1 -> +I(-S), axis2 -> +R(-L)  in LPS world coords
    d = np.array([[0, 1, 0], [0, 0, -1], [-1, 0, 0]], float)      # rows: world dir of each array axis (LPS)
    D = d.T.flatten().tolist()                                       # ITK direction: columns = axis dirs
    origin = centre - d.T @ np.full(3, (SIZE - 1) / 2 * RES)
    ref = sitk.Image([SIZE] * 3, sitk.sitkFloat32); ref.SetSpacing([RES] * 3); ref.SetDirection(D); ref.SetOrigin(origin.tolist())
    ctr = sitk.Resample(ct, ref, sitk.Transform(), sitk.sitkLinear, -1024.0, sitk.sitkFloat32)
    # sitk array is (z,y,x) = (axis2, axis1, axis0) -> transpose to (axis0, axis1, axis2) = P,I,R
    vol = sitk.GetArrayFromImage(ctr).transpose(2, 1, 0)
    if seg is None: return vol, None
    sgr = sitk.Resample(seg, ref, sitk.Transform(), sitk.sitkNearestNeighbor, 0, sitk.sitkUInt8)
    return vol, sitk.GetArrayFromImage(sgr).transpose(2, 1, 0)


def project(vol_hu, axis, sid=None, source_side=-1, device='cpu', thresh=0.0):
    """Line integral of max(HU-thresh,0) along `axis`. sid=None -> parallel beam; otherwise
    point source at `sid` mm from the volume centre on side `source_side` (-1: low index side)."""
    v = torch.from_numpy(np.clip(vol_hu - thresh, 0, None).astype(np.float32)).to(device)
    if sid is None:
        img = v.sum(axis)
    else:
        n = v.shape[axis]; c = (n - 1) / 2
        vv = v.movedim(axis, 0)                                    # depth first
        u = torch.arange(n, device=device, dtype=torch.float32) - c
        uu, ww = torch.meshgrid(u, u, indexing='ij')               # detector plane through centre
        depth = torch.arange(n, device=device, dtype=torch.float32) - c   # sample depths (voxel units)
        src = source_side * sid
        s = (depth - src) / (0 - src)                               # scale of lateral coord at this depth
        a = uu[None] * s[:, None, None]; b = ww[None] * s[:, None, None]
        grid = torch.stack([(b / c), (a / c), (depth[:, None, None].expand_as(a) / c)], -1)[None]   # x=W,y=H,z=D
        img = F.grid_sample(vv[None, None], grid, align_corners=True, padding_mode='zeros')[0, 0].sum(0)
    img = img.cpu().numpy()
    return (img - img.min()) / (img.max() - img.min() + 1e-8)


def make_case(ct_path, seg_path, is_left=True, **proj_kw):
    ct = sitk.ReadImage(str(ct_path), sitk.sitkFloat32); seg = _lcc(sitk.ReadImage(str(seg_path)))
    centre = roi_center_phys(ct, seg)
    vol, msk = pir_grid(ct, seg, centre)
    if not is_left:   # mirror right -> left in voxel space (axis 2 = R); ROI is L-R symmetric about the centroid
        vol, msk = np.ascontiguousarray(vol[:, :, ::-1]), np.ascontiguousarray(msk[:, :, ::-1])
    ap = project(vol, 0, **proj_kw)     # network AP frame (I, R)
    lat = project(vol, 2, **proj_kw)    # network LAT frame (P, I)
    return ap, lat, msk, vol


def read_image(path, pixel=sitk.sitkFloat32):
    """sitk.ReadImage, falling back to nibabel for NIfTI files whose direction cosines are slightly non-orthonormal
    (a few TotalSegmentator v1 files); the direction is orthonormalised by polar decomposition."""
    try:
        return sitk.ReadImage(str(path), pixel)
    except RuntimeError:
        import nibabel as nib
        im = nib.load(str(path)); A = im.affine[:3, :3]; sp = np.linalg.norm(A, axis=0)
        U, _, Vt = np.linalg.svd(A / sp); Dras = U @ Vt
        flip = np.diag([-1, -1, 1]); D = flip @ Dras; o = flip @ im.affine[:3, 3]          # RAS -> LPS
        arr = np.asanyarray(im.dataobj).astype(np.float32 if pixel == sitk.sitkFloat32 else np.uint8)
        img = sitk.GetImageFromArray(arr.transpose(2, 1, 0)); img.SetSpacing(sp.tolist()); img.SetOrigin(o.tolist())
        img.SetDirection(D.flatten().tolist())
        return sitk.Cast(img, pixel)


# ---------------- TotalSeg-Hips protocol (preprocess_totalsegmentor_hip.py + base_transforms) ----------------
HIP_FOV, HIP_NET, HIP_RES = 288, 128, 2.25     # 288 mm cube; DRR 288 px @ 1 mm -> resized to 128; mask @ 2.25 mm

def hip_label(seg_paths):
    """hip_left + hip_right + sacrum combined into label 1 (upstream combine_segmentations, fill_label=1)."""
    segs = [read_image(p, sitk.sitkUInt8) for p in seg_paths]
    out = sitk.Cast(segs[0] > 0, sitk.sitkUInt8)
    for sg in segs[1:]: out = out | sitk.Cast(sg > 0, sitk.sitkUInt8)
    return out

def make_hip_case(ct_path, seg_paths, sid=1000, source_side=-1):
    """Returns AP (I,R), LAT (P,I) at 128 px in the network frame, mask 128^3 @ 2.25 mm (PIR), CT 288^3 @ 1 mm."""
    ct = read_image(ct_path); seg = hip_label(seg_paths)
    f = sitk.LabelShapeStatisticsImageFilter(); f.Execute(seg)
    centre = np.array(f.GetCentroid(1))                       # upstream: ROI origin = centroid index - size//2
    vol, _ = pir_grid(ct, None, centre, HIP_FOV, 1.0)
    _, msk = pir_grid(ct, seg, centre, HIP_NET, HIP_RES)
    def down(img):   # MONAI ResizeD(bilinear, align_corners=True) + ScaleIntensity
        t = torch.from_numpy(img.astype(np.float32))[None, None]
        r = F.interpolate(t, size=(HIP_NET, HIP_NET), mode='bilinear', align_corners=True)[0, 0].numpy()
        return (r - r.min()) / (r.max() - r.min() + 1e-8)
    ap = down(project(vol, 0, sid=sid, source_side=source_side))
    lat = down(project(vol, 2, sid=sid, source_side=source_side))
    return ap, lat, msk, vol
