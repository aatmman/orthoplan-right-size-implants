"""Run the full biplanar pipeline on a real AP + LAT pair and write STL/JSON + QA figure."""
import sys, json, warnings, argparse; warnings.filterwarnings('ignore')
from pathlib import Path; sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import numpy as np, matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
from ml import xray_to_stl as XS, real_xray as RX

def qa_figure(res, ap_path, lat_path, out_png):
    f, ax = plt.subplots(2, 4, figsize=(17, 8.5))
    ap = RX.load_gray(ap_path); lat = RX.load_gray(lat_path); i = res.info
    for a, im, h, t in ((ax[0, 0], ap, i['ap_head_px'], 'AP film + fitted head'), (ax[1, 0], lat, i['lat_head_px'], 'LAT film + fitted head')):
        a.imshow(im, cmap='gray'); a.add_patch(plt.Circle(h[:2], h[2], fill=False, color='lime')); a.set_title(t)
    ax[0, 1].imshow(res.ap_net, cmap='gray'); ax[0, 1].set_title('AP -> DRR-like (net frame)')
    ax[1, 1].imshow(res.lat_net, cmap='gray'); ax[1, 1].set_title('LAT -> DRR-like (net frame)')
    ax[0, 2].imshow(res.ap_net, cmap='gray'); ax[0, 2].contour(res.mask.any(0), [.5], colors='r'); ax[0, 2].set_title(f"AP shadow of 3D (sil. Dice {i['ap_silhouette_dice']})")
    ax[1, 2].imshow(res.lat_net, cmap='gray'); ax[1, 2].contour(res.mask.any(2), [.5], colors='r'); ax[1, 2].set_title(f"LAT shadow of 3D (sil. Dice {i['lat_silhouette_dice']})")
    ax[0, 3].imshow(res.prob.max(0), cmap='magma'); ax[0, 3].set_title('ensemble prob MIP (AP)')
    ax[1, 3].imshow(res.prob.max(2), cmap='magma'); ax[1, 3].set_title('ensemble prob MIP (LAT)')
    for a in ax.flat: a.axis('off')
    plt.tight_layout(); plt.savefig(out_png, dpi=80); plt.close()

if __name__ == '__main__':
    pa = argparse.ArgumentParser()
    pa.add_argument('--ap', default='/Users/aatmman/Pictures/Screenshot/ap.png'); pa.add_argument('--lat', default='/Users/aatmman/Pictures/Screenshot/lt.png')
    pa.add_argument('--ap-head', default='75,130,45'); pa.add_argument('--lat-head', default='130,108,50')
    pa.add_argument('--side', default='left'); pa.add_argument('--flip-lat', default='auto'); pa.add_argument('--method', default='translator')
    pa.add_argument('--out', default='ml/out'); pa.add_argument('--case-id', default='clinical_xray_biplanar_femur')
    pa.add_argument('--no-shaft', action='store_true')
    a = pa.parse_args()
    fl = a.flip_lat if a.flip_lat == 'auto' else a.flip_lat.lower() == 'true'
    res = XS.reconstruct(a.ap, a.lat, tuple(map(float, a.ap_head.split(','))), tuple(map(float, a.lat_head.split(','))),
                         side=a.side, flip_lat=fl, method=a.method, extend_shaft=not a.no_shaft)
    bench = json.load(open(Path(__file__).resolve().parent / 'accuracy_reference.json')) if (Path(__file__).resolve().parent / 'accuracy_reference.json').exists() else None
    stl, meta = XS.export(res, a.out, a.case_id, bench, a.ap, a.lat)
    qa_figure(res, a.ap, a.lat, Path(a.out) / f'{a.case_id}_qa.png')
    print(json.dumps({k: meta[k] for k in ('extents_mm', 'watertight', 'volume_cm3', 'faces')}), json.dumps(res.info))
