"""End-to-end check of ml/knee_real.py (the real-film path of the knee model) on the 11 held-out test knees.

Each test knee's simulated AP and lateral X-rays are turned into film-like images (upscaled 3x, padded, shown in
the standard radiographic orientation, lateral facing the other way), then run through knee_real.reconstruct
exactly as the Hugging Face service does. Compared with the CT ground truth:
  given   - true pixel spacing given
  prior   - scale from marking the true condyle edges (CONDYLE_WIDTH_PRIOR_MM, set from TRAINING knees only)
These are simulated films, not real films. Writes ml/results_knee_films.json.
"""
import json, sys
from pathlib import Path
import numpy as np
from scipy import ndimage as ndi
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ml import knee_real as K

ROOT = Path(__file__).resolve().parents[1]
N = ('femur', 'tibia', 'patella')
dice = lambda a, b: float(2 * (a & b).sum() / (a.sum() + b.sum() + 1e-8))

def main():
    ref = {c['case']: c for c in json.load(open(ROOT / 'ml/results_knee.json'))['cases']}
    cases, tot = [], {'model_on_simulated_inputs': [], 'film_path_true_scale': [], 'film_path_condyle_prior': []}
    for case in sorted(ref):
        d = np.load(ROOT / f'ml/cache/knee/test/{case}_00.npz'); gt = d['msk']; side = 'left' if case.endswith('_L') else 'right'
        s, pad = 3.0, 60
        ap = np.pad(ndi.zoom(d['ap'].astype(np.float32), s, order=1), pad)
        lat = np.pad(ndi.zoom(d['lat'].astype(np.float32).T, s, order=1), pad)
        jx, jy = pad + 63.5 * s, pad + 73.5 * s
        jxa = jx
        if side == 'left':
            ap = ap[:, ::-1]; jxa = ap.shape[1] - 1 - jx
        lat = lat[:, ::-1]; jxl = lat.shape[1] - 1 - jx
        f = gt == 1; low = np.where(f.any((0, 2)))[0][-1]; cols = np.where(f[:, low - 30:low + 1, :].any((0, 1)))[0]
        w = float(cols[-1] - cols[0] + 1)
        r1 = K.reconstruct(ap, lat, (jxa, jy), (jxl, jy), side=side, ap_mm_px=1 / s)
        r2 = K.reconstruct(ap, lat, (jxa, jy), (jxl, jy), side=side, ap_condyles=((0, 0), (w * s, 0)))
        e = [ref[case][f'{n}_dice'] for n in N]
        g = [dice(r1['labels'] == k, gt == k) for k in (1, 2, 3)]
        p = [dice(r2['labels'] == k, gt == k) for k in (1, 2, 3)]
        for k, v in zip(tot, (e, g, p)): tot[k].append(v)
        cases.append({'case': case, 'side': side, 'condyle_width_mm': w, 'orientation_correct': bool(r1['qa']['lat_front_back_swapped']),
                      **{f'{n}_true_scale': round(x, 3) for n, x in zip(N, g)}, **{f'{n}_prior': round(x, 3) for n, x in zip(N, p)}})
        print(case, np.round(e, 3), np.round(g, 3), np.round(p, 3))
    summary = {k: dict(zip(N, np.round(np.mean(v, 0), 3).tolist())) for k, v in tot.items()}
    summary.update(n_test_knees=len(cases), condyle_width_prior_mm=K.CONDYLE_WIDTH_PRIOR_MM,
                   orientation_correct=f"{sum(c['orientation_correct'] for c in cases)}/{len(cases)}",
                   note='simulated films from held-out cadaver CTs, made to look like films; not real films')
    json.dump({'summary': summary, 'cases': cases}, open(ROOT / 'ml/results_knee_films.json', 'w'), indent=1)
    print(json.dumps(summary, indent=1))

if __name__ == '__main__':
    main()
