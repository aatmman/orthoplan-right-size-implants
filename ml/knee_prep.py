"""Build biplanar knee training data from VSDFullBodyBoneReconstruction (Fischer 2023, CC BY-NC-SA 4.0).

For every knee (left and right, rights mirrored to left as in the NAAMII femur protocol):
  * a 128 mm cube at 1 mm in PIR order (axis0 +P, axis1 +I, axis2 +R), centred 10 mm above the
    joint line so that ~74 mm of distal femur and ~54 mm of proximal tibia are in view;
  * labels from the hand-made Slicer label maps: 1 femur, 2 tibia, 3 patella;
  * simulated AP and lateral X-rays (DRRs) of the CT in that cube, same projector as ml/drr.py.

Training knees also get random pose variants (rotation and shift of the cube), so the network sees
films that are not taken at exactly 0 / 90 degrees. Validation and test knees get one canonical sample.

Usage: python ml/knee_prep.py [n_aug]
Writes ml/cache/knee/<split>/<subject>_<side>_<k>.npz and ml/knee_splits.json.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import SimpleITK as sitk
from scipy import ndimage as ndi

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ml.drr import project  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'ml' / 'data' / 'vsd'
OUT = ROOT / 'ml' / 'cache' / 'knee'
SIZE, RES = 128, 1.0
ABOVE_JOINT = 10.0          # cube centre sits this far above the joint line (mm)
LABELS = {'Femur': 1, 'Tibia': 2, 'Patella': 3}
SEED = 20261211

# PIR array axes expressed in LPS world coordinates (rows), as in ml/drr.pir_grid
PIR = np.array([[0, 1, 0], [0, 0, -1], [-1, 0, 0]], float)


def subjects():
    out = []
    for d in sorted(DATA.iterdir()):
        if not d.is_dir():
            continue
        segs = list(d.glob('*/*_Segmentation.seg.nrrd'))
        # each label map needs its CT: same name without the suffix, or the folder's only CT
        ok = all(s.with_name(s.name.replace('_Segmentation.seg.nrrd', '.nrrd')).exists()
                 or len([p for p in s.parent.glob('*.nrrd') if not p.name.endswith('.seg.nrrd')]) == 1 for s in segs)
        if len(segs) == 2 and ok and not any(d.rglob('*.part')):
            out.append(d.name)
    return out


def splits(subs):
    """Fixed split by subject (both knees of a person stay together)."""
    f = ROOT / 'ml' / 'knee_splits.json'
    if f.exists():
        return json.loads(f.read_text())
    rng = np.random.default_rng(SEED)
    s = sorted(subs)
    rng.shuffle(s)
    sp = {'test': sorted(s[:6]), 'val': sorted(s[6:9]), 'train': sorted(s[9:])}
    f.write_text(json.dumps(sp, indent=1))
    return sp


def read_labels(seg_path):
    """Slicer .seg.nrrd -> (sitk label image with our label values, found names)."""
    r = sitk.ImageFileReader()
    r.SetFileName(str(seg_path))
    r.LoadPrivateTagsOn()
    img = r.Execute()
    keys = img.GetMetaDataKeys()
    names = {}
    i = 0
    while f'Segment{i}_Name' in keys:
        name = img.GetMetaData(f'Segment{i}_Name')
        layer = int(img.GetMetaData(f'Segment{i}_Layer')) if f'Segment{i}_Layer' in keys else 0
        val = int(img.GetMetaData(f'Segment{i}_LabelValue'))
        names[name] = (layer, val)
        i += 1
    arr = sitk.GetArrayFromImage(img)            # (z,y,x) or (z,y,x,layers)
    if arr.ndim == 3:
        arr = arr[..., None]
    out = np.zeros(arr.shape[:3], np.uint8)
    found = {}
    for name, (layer, val) in names.items():
        bone, _, side = name.partition('_')
        if bone in LABELS and side in ('L', 'R'):
            m = arr[..., layer] == val
            # separate sides: L -> LABELS, R -> LABELS + 10
            out[m] = LABELS[bone] + (0 if side == 'L' else 10)
            found[name] = int(m.sum())
    lab = sitk.GetImageFromArray(out)
    lab.SetSpacing(img.GetSpacing())
    lab.SetOrigin(img.GetOrigin())
    lab.SetDirection(img.GetDirection())
    return lab, found


def load_subject(sid):
    """CT volumes with their label maps. In this dataset each CT and its *_Segmentation.seg.nrrd share
    one voxel grid, but the CT header has the x and z axes flipped (shanks above the pelvis). The label
    map header is anatomically right (LPS, feet at lowest z), so the CT takes the label map's geometry."""
    d = DATA / sid
    cts, labs, found = [], [], []
    for seg in sorted(d.glob('*/*_Segmentation.seg.nrrd')):
        ct_path = seg.with_name(seg.name.replace('_Segmentation.seg.nrrd', '.nrrd'))
        if not ct_path.exists():   # some subjects name the CT after the series only
            ct_path = [p for p in seg.parent.glob('*.nrrd') if not p.name.endswith('.seg.nrrd')][0]
        ct = sitk.ReadImage(str(ct_path), sitk.sitkFloat32)
        lab, f = read_labels(seg)
        if ct.GetSize() != lab.GetSize():
            raise ValueError(f'{sid}: CT {ct.GetSize()} and labels {lab.GetSize()} differ')
        ct.CopyInformation(lab)
        cts.append(ct); labs.append(lab); found.append(f)
    return cts, labs, found


def points(lab, value, step=2):
    arr = sitk.GetArrayFromImage(lab)[::step, ::step, ::step]
    zyx = np.argwhere(arr == value) * step
    if len(zyx) == 0:
        return np.zeros((0, 3))
    idx = zyx[:, ::-1].astype(float)               # x,y,z index
    D = np.array(lab.GetDirection()).reshape(3, 3)
    return np.array(lab.GetOrigin()) + (idx * np.array(lab.GetSpacing())) @ D.T


def knee_centre(labs, side):
    """Joint line from the lowest femur and highest tibia voxels (LPS: +z is superior)."""
    off = 0 if side == 'L' else 10
    fem = np.concatenate([points(l, LABELS['Femur'] + off) for l in labs])
    tib = np.concatenate([points(l, LABELS['Tibia'] + off) for l in labs])
    if len(fem) < 100 or len(tib) < 100:
        raise ValueError(f'{side}: femur or tibia missing')
    f_low = fem[fem[:, 2] < fem[:, 2].min() + 8]
    t_top = tib[tib[:, 2] > tib[:, 2].max() - 8]
    joint_z = 0.5 * (np.median(f_low[:, 2]) + np.median(t_top[:, 2]))
    near = np.concatenate([fem[np.abs(fem[:, 2] - joint_z) < 40], tib[np.abs(tib[:, 2] - joint_z) < 40]])
    c = near.mean(0)
    c[2] = joint_z + ABOVE_JOINT
    # Patella_L / Patella_R are swapped in a few subjects: use whichever kneecap sits at this knee
    pats = {o: np.concatenate([points(l, LABELS['Patella'] + o, 1) for l in labs]) for o in (0, 10)}
    dist = {o: np.linalg.norm(p.mean(0) - c) if len(p) > 200 else np.inf for o, p in pats.items()}
    pat_off = min(dist, key=dist.get)
    pat = pats[pat_off] if dist[pat_off] < 80 else np.zeros((0, 3))
    yaw = knee_yaw(fem, joint_z, pat)
    return c, yaw, pat_off


def knee_yaw(fem, joint_z, pat):
    """Rotation of the knee about S-I (degrees; 0 = knee faces world anterior, -y in LPS).
    Uses the posterior condylar axis, the standard femoral rotation reference: the line touching the
    back of both condyles is made parallel to the film. The kneecap only picks which side is front."""
    slab = fem[(fem[:, 2] > joint_z + 3) & (fem[:, 2] < joint_z + 30)][:, :2]
    c = slab.mean(0)
    w, V = np.linalg.eigh(np.cov((slab - c).T))
    ml = V[:, -1]                                   # widest direction = medial-lateral
    ant = np.array([-ml[1], ml[0]])
    ref = (pat[:, :2].mean(0) - c) if len(pat) > 2000 else np.array([0.0, -1.0])
    if ant @ ref < 0:
        ant = -ant
    yaw0 = np.degrees(np.arctan2(ant[0], -ant[1]))

    def gap(deg):
        t = np.deg2rad(deg)
        a = np.array([np.sin(t), -np.cos(t)])       # anterior for this yaw
        m = np.array([np.cos(t), np.sin(t)])        # medial-lateral
        post, side = -(slab - c) @ a, (slab - c) @ m
        return post[side < 0].max() - post[side >= 0].max()

    grid = np.arange(yaw0 - 20, yaw0 + 20.01, 0.5)
    g = np.array([gap(d) for d in grid])
    flips = np.where(np.sign(g[:-1]) != np.sign(g[1:]))[0]
    if len(flips):
        i = flips[np.argmin(np.abs(grid[flips] - yaw0))]
        return float(grid[i] - g[i] * 0.5 / (g[i + 1] - g[i]))
    return float(yaw0)


def yaw_rot(deg):
    a = np.deg2rad(deg)
    return np.array([[np.cos(a), -np.sin(a), 0], [np.sin(a), np.cos(a), 0], [0, 0, 1]])


def rot(ax_deg):
    """Rotation (LPS world) from angles about the S-I, L-R and A-P axes, in degrees."""
    a, b, g = np.deg2rad(ax_deg)
    Rz = np.array([[np.cos(a), -np.sin(a), 0], [np.sin(a), np.cos(a), 0], [0, 0, 1]])   # about S-I
    Rx = np.array([[1, 0, 0], [0, np.cos(b), -np.sin(b)], [0, np.sin(b), np.cos(b)]])   # about L-R (flexion)
    Ry = np.array([[np.cos(g), 0, np.sin(g)], [0, 1, 0], [-np.sin(g), 0, np.cos(g)]])   # about A-P (varus/valgus)
    return Rz @ Rx @ Ry


def grid(centre, R):
    d = R @ PIR.T                     # columns: world direction of each array axis
    origin = centre - d @ np.full(3, (SIZE - 1) / 2 * RES)
    ref = sitk.Image([SIZE] * 3, sitk.sitkFloat32)
    ref.SetSpacing([RES] * 3)
    ref.SetDirection(d.flatten().tolist())
    ref.SetOrigin(origin.tolist())
    return ref


def sample(cts, labs, centre, R, side, pat_off=None):
    ref = grid(centre, R)
    vol = np.full((SIZE,) * 3, -1024.0, np.float32)
    for ct in cts:
        v = sitk.GetArrayFromImage(sitk.Resample(ct, ref, sitk.Transform(), sitk.sitkLinear, -1024.0, sitk.sitkFloat32))
        vol = np.maximum(vol, v)
    off = 0 if side == 'L' else 10
    msk = np.zeros((SIZE,) * 3, np.uint8)
    for lab in labs:
        m = sitk.GetArrayFromImage(sitk.Resample(lab, ref, sitk.Transform(), sitk.sitkNearestNeighbor, 0, sitk.sitkUInt8))
        for name, v in LABELS.items():
            o = pat_off if (name == 'Patella' and pat_off is not None) else off
            msk[(m == v + o) & (msk == 0)] = v
    vol = vol.transpose(2, 1, 0)                 # sitk (z,y,x) -> (P,I,R)
    msk = msk.transpose(2, 1, 0)
    for v in LABELS.values():                    # small unlabeled pockets inside a bone
        filled = ndi.binary_fill_holes(msk == v)
        msk[filled & (msk == 0)] = v
    if side == 'R':                              # mirror right knees to left (axis 2 = R)
        vol, msk = vol[:, :, ::-1].copy(), msk[:, :, ::-1].copy()
    ap = project(vol, 0, sid=1000, source_side=-1)
    lat = project(vol, 2, sid=1000, source_side=-1)
    return ap.astype(np.float16), lat.astype(np.float16), msk


def main(n_aug=24):
    subs = subjects()
    sp = splits(subs) if len(subs) >= 28 else None
    if sp is None:
        print(f'only {len(subs)} subjects complete; waiting for the download'); return
    rng = np.random.default_rng(SEED)
    log = {}
    for split, ids in sp.items():
        if split == 'excluded_knees':
            continue
        (OUT / split).mkdir(parents=True, exist_ok=True)
        for sid in ids:
            if sid not in subs:
                print('missing', sid); continue
            cts, labs, found = load_subject(sid)
            for side in ('L', 'R'):
                if f'{sid}_{side}' in sp.get('excluded_knees', {}):
                    continue
                try:
                    c, yaw, pat_off = knee_centre(labs, side)
                except ValueError as e:
                    print(sid, e); continue
                n = n_aug if split == 'train' else 1
                for k in range(n):
                    f = OUT / split / f'{sid}_{side}_{k:02d}.npz'
                    if f.exists():
                        continue
                    if k == 0:
                        R, shift = yaw_rot(yaw), np.zeros(3)
                    else:
                        R = yaw_rot(yaw) @ rot(rng.uniform([-10, -8, -5], [10, 8, 5]))
                        shift = rng.uniform(-6, 6, 3)
                    ap, lat, msk = sample(cts, labs, c + shift, R, side, pat_off)
                    np.savez_compressed(f, ap=ap, lat=lat, msk=msk)
                allf = {}
                for fd in found:
                    allf.update(fd)
                allf['yaw_deg'] = round(yaw, 1)
                allf['patella_label_used'] = 'same side' if pat_off == (0 if side == 'L' else 10) else 'other side (names swapped in source)'
                log[f'{sid}_{side}'] = allf
            print(split, sid, flush=True)
    (OUT / 'labels_found.json').write_text(json.dumps(log, indent=1))


if __name__ == '__main__':
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 24)
