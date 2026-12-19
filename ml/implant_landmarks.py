"""Find the landmarks the planners use to auto-place implants, and save them in the demo case JSONs.

Knee (sim_xray_biplanar_knee_019_l): distal and posterior condyle points, epicondyles, femoral and tibial
shaft axes, plateau high points, tibial tubercle.
Pelvis (sim_xray_biplanar_pelvis): socket (acetabulum) centre on each side, found by a sphere search in the
free space beside the pelvis. Approximate, demo-grade: these are read off the 3D reconstruction, not measured
on the patient.

Run: .venv-ml/bin/python ml/implant_landmarks.py
"""
import json
from pathlib import Path

import numpy as np
import trimesh
from scipy.spatial import cKDTree

ROOT = Path(__file__).resolve().parents[1]
DIRS = [ROOT / "data/precomputed", ROOT / "frontend/public/demo-data"]


def r(a, n=1):
    return [round(float(x), n) for x in np.asarray(a).ravel()]


def axis_from_slices(V, z0, z1, step=4.0):
    """Line through slice centroids between heights z0..z1 (least squares); returns unit dir pointing up."""
    cs = []
    for z in np.arange(z0, z1, step):
        s = V[(V[:, 2] >= z) & (V[:, 2] < z + step)]
        if len(s) > 30:
            cs.append(s.mean(0))
    cs = np.array(cs)
    c = cs.mean(0)
    _, _, vt = np.linalg.svd(cs - c)
    d = vt[0] / np.linalg.norm(vt[0])
    if d[2] < 0:
        d = -d
    return c, d


def knee(case="sim_xray_biplanar_knee_019_l", base=None):
    j = json.loads((Path(base or DIRS[0]) / f"{case}.json").read_text())
    F = trimesh.load(Path(base or DIRS[0]) / f"{case}_femur.stl").vertices
    T = trimesh.load(Path(base or DIRS[0]) / f"{case}_tibia.stl").vertices
    P = trimesh.load(Path(base or DIRS[0]) / f"{case}_patella.stl").vertices
    side = j["side"]
    msign = 1.0 if side == "left" else -1.0  # RAS: +x = patient's right = medial side of a LEFT knee
    fz0 = F[:, 2].min()
    cx = (F[:, 0].min() + F[:, 0].max()) / 2
    med = F[(F[:, 0] - cx) * msign > 8]
    lat = F[(F[:, 0] - cx) * msign < -8]
    dist_med = med[med[:, 2].argmin()]
    dist_lat = lat[lat[:, 2].argmin()]
    band = lambda A, a, b: A[(A[:, 2] >= fz0 + a) & (A[:, 2] <= fz0 + b)]
    pm, pl = band(med, 0, 30), band(lat, 0, 30)
    post_med, post_lat = pm[pm[:, 1].argmin()], pl[pl[:, 1].argmin()]
    eb = band(F, 12, 40)
    epi_a, epi_b = eb[eb[:, 0].argmin()], eb[eb[:, 0].argmax()]
    epi_med, epi_lat = (epi_b, epi_a) if msign > 0 else (epi_a, epi_b)
    ant = band(F, 40, 60)
    ant_cortex = ant[ant[:, 1].argmax()]
    f_c, f_d = axis_from_slices(F, fz0 + 35, F[:, 2].max() - 2)

    tz1 = T[:, 2].max()
    tcx = (T[:, 0].min() + T[:, 0].max()) / 2
    top = T[T[:, 2] > tz1 - 14]
    tm = top[(top[:, 0] - tcx) * msign > 8]
    tl = top[(top[:, 0] - tcx) * msign < -8]
    plat_med, plat_lat = tm[tm[:, 2].argmax()], tl[tl[:, 2].argmax()]
    tb = T[(T[:, 2] < tz1 - 12) & (T[:, 2] > tz1 - 40)]
    tubercle = tb[tb[:, 1].argmax()]
    pcl = np.array([tcx, top[:, 1].min() + 6, tz1])
    t_c, t_d = axis_from_slices(T, T[:, 2].min() + 2, tz1 - 25)
    pat_post = P[P[:, 1].argmin()]

    tilt = lambda d: float(np.degrees(np.arccos(abs(d[2]))))
    # Only ~40-80 mm of shaft is in view, and its flare biases the fit. If the fit leans more than 8 deg,
    # use the scanner's vertical (CT scans are taken with the leg straight) and say so.
    use = lambda d: r(d, 4) if tilt(d) <= 8 else [0.0, 0.0, 1.0]
    out = {
        "frame": "same as the meshes: RAS, z up, mm",
        "medial_x_sign": msign,
        "femur": {
            "distal_medial": r(dist_med), "distal_lateral": r(dist_lat),
            "posterior_medial": r(post_med), "posterior_lateral": r(post_lat),
            "epicondyle_medial": r(epi_med), "epicondyle_lateral": r(epi_lat),
            "anterior_cortex": r(ant_cortex),
            "axis_point": r(f_c), "axis_dir_fit": r(f_d, 4), "axis_fit_tilt_deg": round(tilt(f_d), 1), "axis_dir": use(f_d),
            "axis_note": "Only a short piece of shaft is in view, so the fitted axis is unreliable (it leaned >8 deg); the scan's vertical is used instead. The hip is not in view, so the mechanical axis is this axis turned by the valgus angle.",
        },
        "tibia": {
            "plateau_medial": r(plat_med), "plateau_lateral": r(plat_lat),
            "tubercle": r(tubercle), "pcl_centre": r(pcl),
            "axis_point": r(t_c), "axis_dir_fit": r(t_d, 4), "axis_fit_tilt_deg": round(tilt(t_d), 1), "axis_dir": use(t_d),
        },
        "patella": {"posterior_point": r(pat_post), "centre": r(P.mean(0)), "thickness_mm": round(float(P[:, 1].max() - P[:, 1].min()), 1)},
        "label": "approximate, demo-grade: read off the 3D reconstruction",
    }
    return case, out


def pelvis(case="sim_xray_biplanar_pelvis", base=None):
    m = trimesh.load(Path(base or DIRS[0]) / f"{case}.stl")
    V = m.vertices
    tree = cKDTree(V)
    vg = m.voxelized(1.5).fill()
    # unit directions on a sphere, to measure how much of a hemisphere the wall around a candidate centre covers
    n = 300
    i = np.arange(n) + 0.5
    phi, th = np.arccos(1 - 2 * i / n), np.pi * (1 + 5**0.5) * i
    D = np.c_[np.cos(th) * np.sin(phi), np.sin(th) * np.sin(phi), np.cos(phi)]
    dtree = cKDTree(D)
    res = {}
    for side, sg in (("right", 1), ("left", -1)):
        G = np.array(np.meshgrid(np.arange(60, 125, 2.5) * sg, np.arange(-40, 60, 2.5), np.arange(30, 120, 2.5), indexing="ij")).reshape(3, -1).T
        G = G[~vg.is_filled(G)]
        d0, _ = tree.query(G)
        keep = (d0 > 12) & (d0 < 30)
        best = None
        for c, rr in zip(G[keep], d0[keep]):
            idx = tree.query_ball_point(c, rr + 5)
            if len(idx) < 20:
                continue
            u = V[idx] - c
            u /= np.linalg.norm(u, axis=1)[:, None]
            hit = np.zeros(n, bool)
            hit[dtree.query(u)[1]] = True
            medial = hit[(D[:, 0] * sg) < -0.2].mean()  # a socket is a cup open to the side: wall all round the medial half
            lateral = hit[(D[:, 0] * sg) > 0.3].mean()  # ... and nothing on the open, lateral side
            sc = medial - 0.7 * lateral
            if best is None or sc > best[0]:
                best = (sc, c, rr, medial)
        sc, c, rr, cov = best
        res[side] = {"socket_centre": r(c), "nearest_wall_mm": round(float(rr), 1), "medial_wall_coverage": round(float(cov), 2)}
        # screw paths in the safe (back-upper) quarter: how much bone lies along each direction from the socket centre
        med, sup, post = np.array([-sg, 0, 0.0]), np.array([0, 0, 1.0]), np.array([0, -1.0, 0])
        paths = []
        for name, w in (("upper-back A", (0.25, 0.9, 0.35)), ("upper-back B", (0.2, 0.75, 0.62)), ("upper", (0.3, 0.95, 0.05))):
            d = w[0] * med + w[1] * sup + w[2] * post
            d /= np.linalg.norm(d)
            ts = np.arange(0, 95, 1.0)
            occ = vg.is_filled(c[None, :] + ts[:, None] * d[None, :])
            paths.append({"name": name, "dir": r(d, 3), "bone_profile": "".join("1" if o else "0" for o in occ), "step_mm": 1})
        res[side]["screw_paths"] = paths
    res["label"] = "approximate, demo-grade: socket centre = the point beside the pelvis whose medial side is most fully walled in by bone (sphere search on the 3D pelvis); check on the AP pelvis X-ray"
    res["inter_socket_distance_mm"] = round(float(np.linalg.norm(np.array(res["right"]["socket_centre"]) - np.array(res["left"]["socket_centre"]))), 1)
    return case, res


def femur_hip(case="clinical_xray_biplanar_femur", base=None):
    """Lesser trochanter tip (for the neck-cut height) on the femur used by the hip planner."""
    j = json.loads((Path(base or DIRS[0]) / f"{case}.json").read_text())
    m = j["measurements"]
    V = trimesh.load(Path(base or DIRS[0]) / f"{case}.stl").vertices
    H, S, E = (np.array(m[k]) for k in ("head_center", "shaft_axis_start", "shaft_axis_end"))
    u = (E - S) / np.linalg.norm(E - S)
    if (H - S) @ u < 0:  # "up" must point from the shaft toward the head (a short femur can give a reversed axis)
        u = -u
    on_axis = lambda P: S + np.outer((P - S) @ u, u)
    nh = H - on_axis(H[None])[0]
    med = nh - (nh @ u) * u
    med /= np.linalg.norm(med)
    post = np.cross(u, med)  # sign checked below: lesser trochanter is posteromedial
    h = (V - S) @ u
    hH = (H - S) @ u
    band = V[(h < hH - 30) & (h > hH - 90)]
    if len(band) < 30:  # short or misshapen femur (e.g. head marks too big): search wider before giving up
        band = V[(h < hH - 15) & (h > hH - 120)]
    found = len(band) >= 10
    if found:
        rad = band - on_axis(band)
        best = None
        for sgn in (1, -1):
            sc = rad @ (0.75 * med + 0.65 * sgn * post)
            i = sc.argmax()
            if best is None or sc[i] > best[0]:
                best = (sc[i], band[i], sgn)
        lt = best[1]
    else:  # no bone there: typical adult position (about 45 mm below the head centre, 15 mm medial), flagged in the label
        lt = on_axis((H - 45 * u)[None])[0] + 15 * med
    return case, {
        "lesser_trochanter_found": bool(found),
        "lesser_trochanter": r(lt),
        "lt_below_head_centre_mm": round(float(hH - (lt - S) @ u), 1),
        "shaft_up": r(u, 4), "medial": r(med, 4),
        "native_offset_mm": round(float(np.linalg.norm(nh - (nh @ u) * u)), 1),
        "label": "approximate, demo-grade: read off the 3D reconstruction" if found else
                 "approximate, demo-grade: the 3D femur has no bone where the lesser trochanter should be, so a typical position is used. Check the head marks and rebuild.",
    }


if __name__ == "__main__":
    for case, data in (knee(), pelvis(), femur_hip()):
        for d in DIRS:
            p = d / f"{case}.json"
            j = json.loads(p.read_text())
            j["auto_align"] = data
            p.write_text(json.dumps(j, indent=2))
        print(case, json.dumps(data, indent=1))
