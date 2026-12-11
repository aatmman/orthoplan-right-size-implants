import sys, warnings, zlib; warnings.filterwarnings('ignore')
from pathlib import Path; sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import numpy as np
from ml import sim_clinical as S
from ml.bench_drr import cases, CALIB, EVAL, CACHE
for cid, ct, sg, left in cases(CALIB + EVAL):
    f = CACHE / f'{cid}_clin.npz'
    if f.exists(): continue
    ap, lat = S.make_clinical_case(ct, sg, left, np.random.default_rng(zlib.crc32(cid.encode())))
    np.savez_compressed(f, ap=ap, lat=lat); print(cid, flush=True)
