"""Range-fetch the knee-relevant files of VSDFullBodyBoneReconstruction (Fischer 2023,
Zenodo 10.5281/zenodo.8302449, CT data CC BY-NC-SA 4.0): both CT volumes per subject and the
femur / tibia / patella / fibula surface models. Usage: python ml/fetch_vsd_knee.py"""
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from remotezip import RemoteZip

REC = 'https://zenodo.org/api/records/8302449/files/{}.zip/content'
SUBJECTS = ['z057', 'z019', 'z013', 'z049', 'z046', '023', 'z009', '006', '017', 'z061', '016', '019',
            'z062', 'z063', '010', 'z023', 'z004', 'z064', 'z001', '002', 'z056', 'z042', 'z036', 'z035',
            '015', 'z055', 'z066', 'z027', '014', 'z050']
OUT = Path(__file__).resolve().parent / 'data' / 'vsd'
BONES = ('Femur', 'Tibia', 'Patella', 'Fibula')


def wanted(name: str) -> bool:
    if name.endswith('.json') or name.endswith('.txt'):
        return True
    if name.endswith('_Segmentation.seg.nrrd'):        # hand-made label maps (small)
        return True
    if name.endswith('.nrrd') and not name.endswith('.seg.nrrd'):
        return True
    return '/Models/' in name and Path(name).stem.split('_')[0] in BONES


def fetch(sid, tries=6):
    for attempt in range(tries):
        try:
            return _fetch(sid)
        except Exception as e:  # dropped connections on the large CT files: start that file again
            print(f'{sid}: retry {attempt + 1} after {type(e).__name__}', flush=True)
            time.sleep(5 * (attempt + 1))
    raise RuntimeError(f'{sid}: download failed after {tries} tries')


def _fetch(sid):
    with RemoteZip(REC.format(sid)) as z:
        for info in z.infolist():
            if info.is_dir() or not wanted(info.filename):
                continue
            dst = OUT / info.filename
            if dst.exists() and dst.stat().st_size == info.file_size:
                continue
            dst.parent.mkdir(parents=True, exist_ok=True)
            tmp = dst.with_name(dst.name + '.part')
            with z.open(info.filename) as src, open(tmp, 'wb') as o:
                while chunk := src.read(1 << 22):
                    o.write(chunk)
            tmp.rename(dst)
    return sid


if __name__ == '__main__':
    subs = sys.argv[1:] or SUBJECTS
    with ThreadPoolExecutor(4) as ex:
        for i, s in enumerate(ex.map(fetch, subs)):
            print(i + 1, len(subs), s, flush=True)
