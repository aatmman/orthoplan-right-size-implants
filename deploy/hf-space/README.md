---
title: OrthoPlan X-ray to 3D
emoji: 🦴
colorFrom: blue
colorTo: indigo
sdk: docker
app_port: 7860
pinned: false
license: gpl-3.0
short_description: Front + side X-ray to 3D femur, pelvis or knee (demo-grade)
---

# OrthoPlan X-ray to 3D

Turns a **front (AP) and a side (lateral) X-ray of the same patient** into a 3D femur, pelvis or knee (STL),
with the measurements the OrthoPlan planner uses. One X-ray is never enough for 3D.

**Approximate, demo-grade. Decision-support prototype, not for clinical use.**

## API

`POST /reconstruct` (multipart form)

| field | meaning |
|---|---|
| `kind` | `femur`, `pelvis` or `knee` |
| `ap`, `lat` | the two X-ray images (PNG/JPG) |
| `marks` | JSON with the user's marks, in image pixels (see below) |
| `side` | `left` or `right` (femur and knee) |
| `ap_mm_px`, `lat_mm_px` | optional pixel spacing in mm; without it the scale is estimated |
| header `x-api-key` | required if the Space secret `SPACE_API_KEY` is set |

Marks:
- femur: `{"ap_head": "x,y,r", "lat_head": "x,y,r"}` (femoral head circle on each film)
- pelvis: `{"ap_head_right": "x,y,r", "ap_head_left": "x,y,r", "lat_head": "x,y,r"}` (patient's right/left)
- knee: `{"ap_joint": "x,y", "lat_joint": "x,y", "ap_condyles": "x1,y1,x2,y2"}`

Returns JSON: `meta` (measurements, landmarks, quality checks, accuracy reference) and `files` (STL, base64).

## Accuracy (honest numbers)

Measured on held-out test scans with **simulated** films. Real films have no 3D ground truth and will score lower.

- Femur: ensemble Dice 92.9% (40 test femurs, NAAMII protocol); 92.2% on films made to look like hospital films.
- Pelvis: Dice 82.3% on simulated hospital-style films (40 test pelvises).
- Knee: Dice femur 0.79 / tibia 0.70 / kneecap 0.84 on simulated films (11 test knees); 0.75 / 0.66 / 0.75 when the
  scale comes from the marked condyle width instead of a known pixel spacing.

## Licences

- Network code: NAAMII xrayto3D-benchmark (GPL-3.0). Femur and hip weights: NAAMII model zoo.
- Knee weights: trained on VSD (CC BY-NC-SA 4.0), so the knee model is for non-commercial use only.
