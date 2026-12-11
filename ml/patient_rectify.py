"""Rectify phone photos of a PACS monitor (keystone correction) using the four corners of the viewer's image frame.
Output size: mean lengths of opposite frame sides (true aspect is unknown from a photo; a few % anisotropy can remain).
Files stay under ml/data/ (git-ignored): these are patient images."""
import sys, json
from pathlib import Path
import numpy as np
from PIL import Image
from skimage.transform import ProjectiveTransform, warp
D = Path(__file__).resolve().parent / 'data' / 'patient_pelvis_2026-05'
CORNERS = {   # TL, TR, BR, BL of the dashed image frame, photo pixels (read off zoomed crops)
    'pelvis_ap': [(47, 15), (1468, 5), (1372, 903), (96, 1083)],
    'femur_lat_right': [(42, 55), (938, 113), (793, 1062), (22, 1118)],
    'femur_lat_left': [(66, 80), (975, 130), (852, 1145), (68, 1185)],
}
if __name__ == '__main__':
    info = {}
    for n, c in CORNERS.items():
        c = np.array(c, float); L = lambda a, b: np.linalg.norm(c[a] - c[b])
        W, H = int(round((L(0, 1) + L(3, 2)) / 2)), int(round((L(0, 3) + L(1, 2)) / 2))
        t = ProjectiveTransform(); t.estimate(np.array([[0, 0], [W - 1, 0], [W - 1, H - 1], [0, H - 1]], float), c)
        im = np.asarray(Image.open(D / f'{n}_photo.png').convert('L'), np.float32) / 255
        out = warp(im, t, output_shape=(H, W), order=1)
        Image.fromarray((out * 255).astype(np.uint8)).save(D / f'{n}.png'); info[n] = dict(size=[W, H]); print(n, W, H)
    json.dump(info, open(D / 'rectified.json', 'w'), indent=1)
