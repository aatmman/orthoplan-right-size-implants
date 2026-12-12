# Knee X-ray → 3D model: results

**Decision-support prototype, not for clinical use. Approximate, demo-grade.**
Needs two X-rays (front/AP + side/lateral). It never builds 3D from one X-ray.

## What was trained
- Network: MONAI AttentionUnet, NAAMII xrayto3D-benchmark design, started from
  NAAMII's femur checkpoint. ReLU swapped for LeakyReLU(0.01) (stopped the tibia class dying).
- Output: 4 classes (background, femur, tibia, kneecap) in a 128 mm cube around the knee.
- Trained at 96³ (1.33 mm), scored at 128³ (1 mm). 16 passes, about 3.6 h on an Apple M5.
- Weights: `ml/models/knee_attunet_96.pt` (6 MB). Training log: `ml/models/knee_attunet_96_history.json`.
- Code: `ml/fetch_vsd_knee.py`, `ml/knee_prep.py`, `ml/knee_train.py`, `ml/knee_eval.py`.

## Data
- VSD (Zenodo 8302449): 30 donated bodies, CT with hand-traced femur, tibia, kneecap.
- **Licence CC BY-NC-SA 4.0: non-commercial only.** These weights are derived from it,
  so they carry the same limit. Fine for the competition demo, not for a product.
- Split by person: 21 train, 3 check (val), 6 test. Test people never seen in training.
- 2 knees with metal knee replacements removed (z050_R, z063_R). Test = 11 knees.

## Scores on the 11 test knees
Inputs are **simulated X-rays made from the test CTs (DRRs), not real films.**
Real films will score lower; we have no real knee film + CT pair to measure that.

| Bone | Dice (mean ± sd) | HD95 mm | ASD mm |
|---|---|---|---|
| Femur | 0.785 ± 0.042 | 6.2 | 1.7 |
| Tibia | 0.701 ± 0.075 | 4.9 | 1.5 |
| Kneecap | 0.836 ± 0.024 | 5.9 | 1.6 |

Per-knee Dice range: femur 0.72–0.86, tibia 0.59–0.83.

### Implant size check (Orthovasive OURO CR femur A–H, tibial tray 1–7)
Size picked from the predicted bone vs size picked from the true CT bone:

| | Same size | Within 1 size |
|---|---|---|
| Femur (by AP depth) | 8/11 | 11/11 |
| Tibial tray (by ML width) | 6/11 | 11/11 |

Mean size-measure error: femur AP 1.7 mm, femur ML 2.0 mm, tibia ML 2.2 mm (max 8 mm), tibia AP 1.7 mm.

**Caution:** most test knees are large (true femur G/H, tray 5–7), near the top of the range.
So this check says little about small knees (sizes A–D, trays 1–3).

## Why lower than the hip/femur models (~0.93 Dice)
- Only 21 training people (NAAMII femur used ~400 CTs).
- 96³ training for speed on a laptop GPU; the shapes come out blockier.
- Knee is 3 touching bones; the joint gap and tibia are hard from 2 views.

Picture: `docs/img/knee_test_best_worst.png` (best and worst test knee, true vs predicted).
Full numbers: `ml/results_knee.json`.
