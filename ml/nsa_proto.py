"""Prototype neck-shaft angle from cross-section centroids (shaft) and the narrowest neck section (neck)."""
import numpy as np, trimesh
from trimesh import intersections as TI



def _frame(n):
    n = n / np.linalg.norm(n)
    ref = np.array([1.0, 0, 0]) if abs(n[0]) < 0.9 else np.array([0, 1.0, 0])
    u = np.cross(n, ref); u /= np.linalg.norm(u); v = np.cross(n, u)
    return u, v


def _loops(segs):
    """Chain 2D segments (n,2,2) into closed loops; return [(area, centroid)] (outer loops only, holes subtracted)."""
    key = lambda p: (round(float(p[0]), 4), round(float(p[1]), 4))
    adj = {}
    for i, (a, b) in enumerate(segs):
        adj.setdefault(key(a), []).append((i, 1)); adj.setdefault(key(b), []).append((i, 0))
    used = np.zeros(len(segs), bool); loops = []
    for i0 in range(len(segs)):
        if used[i0]: continue
        used[i0] = True; pts = [segs[i0][0], segs[i0][1]]; cur = key(segs[i0][1]); start = key(segs[i0][0])
        while cur != start:
            nxt = None
            for j, end in adj.get(cur, []):
                if not used[j]: nxt = (j, end); break
            if nxt is None: break
            j, end = nxt; used[j] = True
            p = segs[j][end]; pts.append(p); cur = key(p)
        if cur == start and len(pts) >= 4:
            P = np.asarray(pts[:-1]); x, y = P[:, 0], P[:, 1]; x1, y1 = np.roll(x, -1), np.roll(y, -1)
            cr = x * y1 - x1 * y; A = cr.sum() / 2
            if abs(A) < 1e-9: continue
            cx = ((x + x1) * cr).sum() / (6 * A); cy = ((y + y1) * cr).sum() / (6 * A)
            loops.append((abs(A), np.array([cx, cy]), P))
    # nest: a loop inside another is a hole (canal); subtract and drop it
    out = []
    for k, (A, c, P) in enumerate(loops):
        inside = any(A2 > A and _pip(c, P2) for m, (A2, c2, P2) in enumerate(loops) if m != k)
        if not inside: out.append([A, c * A, P])
    for k, (A, c, P) in enumerate(loops):
        for o in out:
            if o[0] > A and o[2] is not P and _pip(c, o[2]):
                o[1] = o[1] - c * A; o[0] = o[0] - A; break
    return [(o[0], o[1] / o[0], o[2]) for o in out if o[0] > 0]


def _pip(pt, P):
    x, y = pt; xs, ys = P[:, 0], P[:, 1]; xs1, ys1 = np.roll(xs, -1), np.roll(ys, -1)
    c = ((ys > y) != (ys1 > y)) & (x < (xs1 - xs) * (y - ys) / (ys1 - ys + 1e-12) + xs)
    return bool(c.sum() % 2)


def _sections(mesh, origin, normal, heights):
    """For each height along normal: list of (area, centroid3d) of filled loops."""
    u, v = _frame(normal)
    lines, to3d, _ = TI.mesh_multiplane(mesh, origin, normal, heights)
    out = []
    for segs, h in zip(lines, heights):
        res = []
        if len(segs):
            res = [t for t in _loops(np.asarray(segs)) if t[0] > 1.0]
        out.append(res)
    return out, to3d


def _to3(T, c2):
    return (T @ np.array([c2[0], c2[1], 0.0, 1.0]))[:3]


def shaft_axis(mesh, C, R, iters=4):
    V = np.asarray(mesh.vertices)
    far = V[np.linalg.norm(V - C, axis=1) > 2.4 * R]
    if len(far) < 100: far = V
    o = far.mean(0); _, _, vt = np.linalg.svd(far - o, full_matrices=False); a = vt[0]
    if np.dot(C - o, a) < 0: a = -a          # a points proximal (towards head)
    for _ in range(iters):
        s = (V - o) @ a; lo = s.min(); hC = float((C - o) @ a)
        hs = np.arange(lo + 2.0, hC, 2.0)
        secs, T = _sections(mesh, o, a, hs)
        rows = []
        for (h, sec, Ti) in zip(hs, secs, T):
            if not sec: continue
            area, c, _ = max(sec, key=lambda t: t[0])
            rows.append((h, area, _to3(Ti, c), len(sec)))
        if len(rows) < 4: break
        areas = np.array([r[1] for r in rows])
        nd = max(4, len(rows) // 4)
        base = np.median(areas[:nd])
        P0 = np.array([r[2] for r in rows[:nd]]); o0 = P0.mean(0); _, _, vt0 = np.linalg.svd(P0 - o0, full_matrices=False); a0 = vt0[0]
        keep = []
        for r in rows:
            off = r[2] - o0; res = np.linalg.norm(off - (off @ a0) * a0)
            if len(keep) >= nd and (r[1] > 1.25 * base or r[3] > 1 or res > 1.2): break
            keep.append(r[2])
            if len(keep) >= nd:
                Pk = np.array(keep); o0 = Pk.mean(0); _, _, vt0 = np.linalg.svd(Pk - o0, full_matrices=False); a0 = vt0[0]
        P = np.array(keep); o2 = P.mean(0); _, _, vt = np.linalg.svd(P - o2, full_matrices=False); a2 = vt[0]
        if np.dot(a2, a) < 0: a2 = -a2
        o, a = o2, a2
    return o, a, len(keep)


def neck_axis(mesh, C, R, shaft_o, shaft_a):
    # initial guess: from head centre towards the shaft axis point ~1.3R below the head along the shaft
    foot = shaft_o + (float((C - shaft_o) @ shaft_a) - 1.0 * R) * shaft_a
    n = foot - C; n /= np.linalg.norm(n)        # n points from head into neck
    ds = np.linspace(1.0 * R, 1.75 * R, 8)

    def score(nv):
        nv = nv / np.linalg.norm(nv)
        secs, T = _sections(mesh, C, nv, ds)
        best = None
        for d, sec, Ti in zip(ds, secs, T):
            if not sec: continue
            target = C + d * nv
            t2 = (np.linalg.inv(Ti) @ np.append(target, 1.0))[:2]
            cand = [(a, _to3(Ti, c)) for a, c, P in sec if a > 0.15 * R * R and _pip(t2, P)]
            if not cand: continue
            a, c3 = cand[0]
            if best is None or a < best[0]: best = (a, c3, d)
        return best
    # coarse cone search then refine
    u, v = _frame(n); bestv, bests = n, score(n)
    for rad, steps in [(np.radians(30), 9), (np.radians(10), 7), (np.radians(3), 7)]:
        cu, cv = _frame(bestv); cand = []
        for i in np.linspace(-rad, rad, steps):
            for j in np.linspace(-rad, rad, steps):
                nv = bestv + np.tan(i) * cu + np.tan(j) * cv
                cand.append(nv / np.linalg.norm(nv))
        for nv in cand:
            sc = score(nv)
            if sc is not None and (bests is None or sc[0] < bests[0]): bestv, bests = nv, sc
    iso = bests[1]
    na = iso - C; na /= np.linalg.norm(na)          # neck axis: head centre -> isthmus centroid
    return na, iso, bests[0], bestv


def nsa(mesh, C, R):
    so, sa, nk = shaft_axis(mesh, C, R)
    na, iso, area, nplane = neck_axis(mesh, C, R, so, sa)
    # NSA = angle between (junction -> head) = -na and (junction -> distal shaft) = -sa
    ang = float(np.degrees(np.arccos(np.clip(np.dot(na, sa), -1, 1))))
    return ang, dict(shaft_o=so, shaft_a=sa, neck_a=na, isthmus=iso, n_shaft=nk, isthmus_area=area)
