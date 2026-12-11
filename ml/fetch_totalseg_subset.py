"""Range-fetch only the needed files of TotalSegmentator v1 (Zenodo 6802614, 28 GB zip)
for the femur benchmark splits: ct.nii.gz + femur_left/right (+ hip_left/right) masks."""
import json, sys, os
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from remotezip import RemoteZip

URL = 'https://zenodo.org/api/records/6802614/files/Totalsegmentator_dataset.zip/content'
OUT = Path(__file__).resolve().parent / 'data' / 'totalseg'
FILES = ['ct.nii.gz', 'segmentations/femur_left.nii.gz', 'segmentations/femur_right.nii.gz',
]

def fetch(sid):
    with RemoteZip(URL) as z:
        for f in FILES:
            dst = OUT / sid / f
            if dst.exists() and dst.stat().st_size > 0: continue
            dst.parent.mkdir(parents=True, exist_ok=True)
            tmp = dst.with_suffix('.part')
            with z.open(f'Totalsegmentator_dataset/{sid}/{f}') as src, open(tmp, 'wb') as o:
                o.write(src.read())
            tmp.rename(dst)
    return sid

if __name__ == '__main__':
    splits = json.load(open(Path(__file__).resolve().parent / 'femur_splits.json'))
    which = sys.argv[1]; n = int(sys.argv[2]) if len(sys.argv) > 2 else None
    subs = splits[which][:n]
    with ThreadPoolExecutor(6) as ex:
        for i, s in enumerate(ex.map(fetch, subs)):
            print(i + 1, len(subs), s, flush=True)
