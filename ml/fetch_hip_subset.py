"""Range-fetch CT + pelvis masks (hip_left, hip_right, sacrum) from TotalSegmentator v1 for NAAMII's hip splits.
Usage: python ml/fetch_hip_subset.py test 24 [femur]  |  python ml/fetch_hip_subset.py train 40   (femur: also femur masks)"""
import csv, re, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from remotezip import RemoteZip
ROOT = Path(__file__).resolve().parent
URL = 'https://zenodo.org/api/records/6802614/files/Totalsegmentator_dataset.zip/content'
OUT = ROOT / 'data' / 'totalseg'
FILES = ['ct.nii.gz', 'segmentations/hip_left.nii.gz', 'segmentations/hip_right.nii.gz', 'segmentations/sacrum.nii.gz']
SPLITS = ROOT / 'third_party/XrayTo3DPreprocess/configs/paths/totalsegmentator_hips'

def hip_split(which):
    f = {'test': 'test', 'train': 'train', 'val': 'val'}[which]
    return [re.search(r'/(s\d{4})/', r['ap']).group(1) for r in csv.DictReader(open(SPLITS / f'TotalSegmentor-hips-DRR-full_{f}.csv'))]

def ordered(which):
    """Subjects whose CT is already on disk first (saves download), then the rest in split order."""
    s = hip_split(which); have = [x for x in s if (OUT / x / 'ct.nii.gz').exists()]
    return have + [x for x in s if x not in have]

def fetch(sid, files=None):
    with RemoteZip(URL) as z:
        for f in files or FILES:
            dst = OUT / sid / f
            if dst.exists() and dst.stat().st_size > 0: continue
            dst.parent.mkdir(parents=True, exist_ok=True); tmp = dst.with_suffix('.part')
            with z.open(f'Totalsegmentator_dataset/{sid}/{f}') as src, open(tmp, 'wb') as o: o.write(src.read())
            tmp.rename(dst)
    return sid

if __name__ == '__main__':
    subs = ordered(sys.argv[1])[:int(sys.argv[2])]
    files = FILES + ['segmentations/femur_left.nii.gz', 'segmentations/femur_right.nii.gz'] if 'femur' in sys.argv[3:] else FILES
    with ThreadPoolExecutor(6) as ex:
        for i, s in enumerate(ex.map(lambda x: fetch(x, files), subs)): print(i + 1, len(subs), s, flush=True)
