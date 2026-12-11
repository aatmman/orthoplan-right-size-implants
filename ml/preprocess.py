"""Real/clinical radiograph -> NAAMII-DRR-like image (operates on a 128x128, ~1 mm/px crop in network frame)."""
import numpy as np
from scipy import ndimage as ndi
from skimage import exposure, morphology

def mm01(x):
    x = x.astype(np.float32); return (x - x.min()) / (x.max() - x.min() + 1e-8)

def raw(x): return mm01(x)

def highpass(x, sigma=9.5):            # what notebook 02 (FIXED) did
    hp = np.clip(x - ndi.gaussian_filter(x, sigma), 0, None)
    return np.clip(hp / (np.percentile(hp[hp > 0], 99) + 1e-8), 0, 1)

def bgsub_gauss(x, sigma=25):
    return mm01(np.clip(x - ndi.gaussian_filter(x, sigma), 0, None))

def tophat(x, r=25, pre_sigma=0.0):
    """white top-hat: remove smooth soft-tissue baseline while keeping bone plateaus narrower than 2r."""
    xs = ndi.gaussian_filter(x, pre_sigma) if pre_sigma else x
    bg = morphology.opening(xs, morphology.disk(r))
    bg = ndi.gaussian_filter(bg, r / 3)               # smooth the opening's blocky artefacts
    return mm01(np.clip(x - bg, 0, None))

def tophat_gamma(x, r=25, gamma=1.0):
    return tophat(x, r) ** gamma

def clahe_tophat(x, r=25):
    return tophat(exposure.equalize_adapthist(mm01(x), clip_limit=0.01), r)
