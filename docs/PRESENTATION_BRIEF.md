# OrthoPlan — presentation brief

Everything here comes from the project's own files and measured results. If a judge asks for a number that is not
here, the honest answer is "we have not measured that".

**Always say:** approximate, demo-grade. Decision-support prototype, not for clinical use. 3D needs **two** X-rays
(front + side); one X-ray is never enough.

---

## Part 1 — Run everything on your Mac

### Before the presentation
1. Plug in the charger. The models use a lot of power.
2. Close other apps that use ports 4100, 5176, 7861 or 8011 (or an old run of this script).
3. Internet: only the **AI assistant** (chat and surgery briefing) needs it. Everything else works offline.

### Start
Open **Terminal** and run:

```bash
cd /Users/aatmman/Documents/3d && bash scripts/run_local.sh
```

After about 20 seconds it prints four **OK** lines and opens **http://localhost:5176**.
Keep that Terminal window open. **Ctrl+C** in it stops everything.

### Sign in (password for all: `Demo@1234`)

| Role | Email |
|---|---|
| Surgeon | `surgeon@metro.demo` |
| Hospital OT | `ot@metro.demo` |
| Distributor | `ops@westernortho.demo` |
| Manufacturer | `quality@meridian.demo` |

### Demo route (about 6 minutes)
1. **Home page** → problem: trays of 15–30 sizes, 2–3 used.
2. **Surgeon → Patients → DEMO-KNEE-1** → 3D plan & sizes → Auto-align → Surgery plan & kit.
3. **Live Build 3D** (shows the models really run):
   - New patient case → joint **Knee**, side **Left** → X-rays step.
   - Upload `demo/films/knee_left_front_AP.png` as front, `demo/films/knee_left_side_LAT.png` as side.
   - Click: the two outer edges of the femur just above the joint (left and right), then the joint centre on the
     front film, then the joint centre on the side film → **Build 3D** (about 5 seconds) → Continue.
4. **DEMO-HIP-1** → switch Femur / Pelvis in the 3D view → stem + cup → **Auto-align** centres the stem in the bone.
5. **3D templating** (menu) → New 3D study → "Let the X-rays decide" → upload the two knee films → the app labels
   each film ("Looks like: knee · side") and sets the joint → 3D implant fit → **Patient-specific report**
   (bone numbers + chosen implant + STL files for CAD).
6. **Manufacturer → Demand** → India map, heat map, forecast, build plan.

**Hip live build:** files `demo/films/hip_pelvis_front_AP.png` / `_side_LAT.png`. The pelvis builds well (~30 s).
The femur from a *full pelvis* film gets a red "3D check" warning (head comes out too big), because the femur
model was made for films centred on one hip. That warning is the system working honestly; for the femur story,
use DEMO-HIP-1, which was built from real hip films.

### If something fails
- Open the logs folder: `logs/` (geometry.log, models.log, backend.log, frontend.log).
- "Port already in use": an old run is still open. Close that Terminal window, or restart the Mac.
- Build 3D fails: the demo cases (DEMO-KNEE-1, DEMO-HIP-1) still work without it.

---

## Part 2 — The idea in one minute

- **Problem:** hip and knee implants are sent to hospitals in trays of 15–30 sizes, but one surgery uses 2–3.
  The rest travel back, tie up money, need re-sterilising, and add trips.
- **Our answer:** from the patient's **two pre-op X-rays** we build the bone in **3D**, measure it, and pick the
  likely implant size and its neighbours (±1). Combined with each hospital's past usage, we recommend a **small kit**.
  QR tracking of what was used and returned feeds back into the data.
- **Who uses it:** four portals — surgeon, hospital OT, distributor, manufacturer.

---

## Part 3 — Architecture (simple)

```
 Browser (React website, 3D viewer)
        │
        ▼
 Backend API (Node.js + SQLite database)  ──►  AI assistant (Groq / Gemini, over the internet)
        │                         │
        ▼                         ▼
 Geometry & sizing service   X-ray → 3D model service
 (Python, core/)             (Python, PyTorch + MONAI, deploy/model-service/)
```

| Part | What it does | Built with |
|---|---|---|
| Website | Portals, 3D planning, maps and charts | React 18, TypeScript, Vite, Tailwind, three.js |
| Backend | Sign-in, patient cases, kits, inventory, invoices, tracking, demand forecast, AI calls | Node.js, Express, SQLite |
| Geometry service | Bone measurements, implant fit simulation, kit optimiser | Python, FastAPI, trimesh, SciPy |
| Model service | Two X-rays + a few clicks → 3D bone (STL) + measurements | Python, PyTorch, MONAI, SimpleITK, scikit-image |
| AI assistant | Reads history, explains plan, writes the surgery briefing | Groq (Llama 3.3 70B), Gemini 2.5 Flash as backup |

**Flow of one case:** patient history → AI summary → two X-rays → surgeon clicks a few landmarks → Build 3D →
3D plan with real implant sizes and auto-align → surgery plan → kit request → distributor packs it → QR scans at
issue, use and return.

**Online deployment (for later):** website on Vercel, backend on Render, model service on an Oracle Cloud free
server (guide: `docs/MODEL_SERVER_GUIDE.md`).

---

## Part 4 — The 3D models

### The big idea
A normal X-ray is a 2D shadow. With **two** shadows at 90° (front and side), a neural network can learn which 3D
shape makes both shadows. It learns this from CT scans: from each CT we know the true 3D bone, and we can make
**simulated X-rays** from the same CT (called **DRRs**, digitally reconstructed radiographs). So the training pairs
are: two simulated X-rays in → true 3D bone out.

### How the network works (simple)
- Each X-ray is turned into a 128 × 128 image at 1 mm per pixel (12.8 cm field).
- The two images are combined into one 3D block (128 × 128 × 128). In the simplest form each image is "stretched"
  along the direction it was taken from, so every voxel knows what both X-rays saw along its two lines of sight.
- A **3D encoder–decoder network** (U-Net family) turns this block into a 3D map: for each 1 mm voxel, the
  chance that it is bone.
- We cut that map at 0.5, keep the biggest piece, fill holes, and make a surface mesh (marching cubes, smoothed).

### Where the models come from
| Bone | Who trained it | Data | Output |
|---|---|---|---|
| Femur (upper part) | **NAAMII** (research group, NeurIPS 2023 benchmark "xrayto3D") | TotalSegmentator CT scans → DRRs | femur |
| Pelvis | **NAAMII** | TotalSegmentator CT scans → DRRs | left hip bone, right hip bone, sacrum |
| Knee | **Us** | VSD dataset (30 donated bodies, CT) → DRRs | femur, tibia, kneecap |
| Film → DRR "translator" (femur and pelvis) | **Us** | TotalSegmentator training CTs | a cleaned image that looks like a DRR |

### Femur — what we did
1. **Checked every NAAMII femur checkpoint** (12 of them) loads with **0 missing weights**, and rebuilt NAAMII's
   exact simulated X-ray recipe (`ml/drr.py`).
2. **Measured them ourselves** on **40 femurs from 20 people** that are in NAAMII's test set (never trained on):

   | | Dice | HD95 | Avg. surface error |
   |---|---|---|---|
   | Best single model (TwoDPermuteConcat) | 92.5% | 3.47 mm | 1.21 mm |
   | **Our ensemble of 4 models** (average of their probabilities) | **92.95%** | **3.19 mm** | **1.14 mm** |
   | NAAMII paper, best single model (their full test set) | 93.66% | 3.12 mm | — |

3. **Fixed the real-film problem.** Real hospital films do not look like DRRs (soft tissue, other bones, text,
   different contrast). We simulated hospital-style films from CT (all tissue, random contrast curve, blur, noise)
   and measured, on held-out people:

   | How the film is prepared | Dice |
   |---|---|
   | Raw film straight into the model | 41.7% |
   | Simple high-pass filter (old notebook) | 54.5% |
   | **Our translator** | 91.2% |
   | **Translator + ensemble** | **92.2%** (HD95 3.45 mm) |

4. **Real-film pipeline** (`ml/xray_to_stl.py`): mask text and frames → fit the femoral head circle on both films →
   scale to 1 mm/pixel and line up both films at the head height → translator → 4-model ensemble → clean mesh →
   extend the shaft below the 12.8 cm window from the two film outlines (this part is measured, not predicted).

### Pelvis — what we did
NAAMII pelvis models, our selection of 4 (TwoDPermuteConcat, SwinUNETR, UNet, MultiScale2DPermuteConcat), our own
pelvis translator. Held-out TotalSegmentator people:

| Test | Dice | HD95 |
|---|---|---|
| Clean DRRs, 20 people | 86.3% | 6.4 mm |
| Simulated hospital films (network window), 40 | 82.3% | 7.6 mm |
| Simulated **full 40 cm film**, pixel size known, 20 | 72.8% | 12.0 mm |
| Same, pixel size estimated, 20 | 65.8% | 13.3 mm |

The full-film number is lower because the pelvis must first be found and placed in the 28.8 cm network window.
The pipeline predicts, measures where the pelvis came out, re-places the film and predicts again.

### Knee — trained by us
- **Data:** VSD (Zenodo 8302449), 30 donated bodies, CT with hand-traced femur, tibia, kneecap.
  Split **by person**: 21 train, 3 validation, 6 test. 2 knees with metal implants removed → **11 test knees**.
- **Network:** MONAI AttentionUnet (NAAMII design), started from NAAMII's femur weights. Activation changed to
  LeakyReLU because the tibia class kept "dying".
- **Training:** 96³ voxels (1.33 mm) for speed, 16 epochs, batch 4, AdamW, learning rate 5e-4 with warm-up and
  cosine decay; loss = weighted cross-entropy (bone ×4 vs background) + Dice loss; film-style augmentation (contrast
  curve, brightness, blur, noise). About 3.6 hours on an Apple M5 laptop.
- **Results on 11 test knees (simulated X-rays):**

  | Bone | Dice | HD95 | Avg. surface error |
  |---|---|---|---|
  | Femur | 0.785 | 6.2 mm | 1.7 mm |
  | Tibia | 0.701 | 4.9 mm | 1.5 mm |
  | Kneecap | 0.836 | 5.9 mm | 1.6 mm |

- **Implant size check (Orthovasive OURO):** size from predicted bone vs size from true CT bone —
  femur same size 8/11, within 1 size 11/11; tibial tray same 6/11, within 1 size 11/11. The kit carries ±1 sizes,
  so "within 1" is what matters. Most test knees were large, so small sizes are not well tested.
- **Real-film path** (`ml/knee_real.py`), 11 test knees made to look like films: Dice 0.78 / 0.70 / 0.83 with known
  pixel size; 0.75 / 0.66 / 0.75 when the scale comes from the marked condyle width (average 85.9 mm from the
  training knees). Front/back of the side film chosen correctly 11/11.
- **Why lower than the femur:** 21 training people vs ~400 for NAAMII's femur; lower resolution; three touching bones.

### Film check — which joint and which view (trained by us)
- **Job:** when X-rays are uploaded, say hip or knee, and front (AP) or side (lateral). It only *suggests*; the
  surgeon confirms. It also warns if the two films look swapped, or if the films don't match the joint on the case.
- **Network:** small CNN (5 conv blocks, ~0.5 M weights), input 128 × 128 grey image. File `ml/xray_classifier.py`,
  weights `ml/models/xray_view_classifier.pt`.
- **Training data:** the same simulated X-rays used for the 3D models (VSD knees, TotalSeg femur and pelvis), split
  by person, with heavy augmentation (zoom out/in, soft-tissue haze, contrast, blur, noise, burned-in text, frames,
  sideways films).
- **Results:** see `ml/results_xray_classifier.json` (filled from the last run, not typed by hand).
- **Limit:** no real knee film was available, so knee accuracy on real films is not measured.

### What the words mean (if asked)
- **Dice:** overlap between predicted and true bone. 100% = perfect.
- **HD95:** the "near-worst" surface distance (95th percentile), in mm.
- **ASD:** average distance between the two surfaces, in mm.
- **Ensemble:** run several models and average their answers; it is steadier than any one model.
- **DRR:** a simulated X-ray made from a CT.
- **Held-out / test:** people the model never saw during training.

---

## Part 5 — Measurements and sizing logic

### Bone measurements (`core/measure.py`)
- **Femoral head size:** sphere fit on the head surface. On 48 CT femurs: average error **1.05 mm** (max 8.5 mm).
- **Canal width:** width of the inner canal on several slices below the lesser trochanter.
- **Neck-shaft angle:** **reference only.** Correct on full femurs (within 0.1° on test shapes), but on our 12.8 cm
  windows the shaft axis is too short to trust (average error 28° on 48 reconstructions). So it has **zero weight**
  in sizing and the screen says so.
- **Plausibility check:** head outside 36–58 mm or canal outside 8–24 mm → red warning.

### Implant sizes (real Orthovasive catalogue)
- **Hip stem:** SIGNATURE uncemented, sizes 0–8 (real lengths, offsets and product codes from the brochure).
  Picked by **canal width**. Stem widths per size are **estimates** (Orthovasive does not publish them).
- **Femoral head:** separate part, 28 / 32 / 36 mm, fits every stem.
- **Cup:** head size + 4 mm, **an estimate**; the screen asks to confirm on the X-ray.
- **Knee:** OURO femur A–H picked by **front-back depth**, tibial tray 1–7 by **side-to-side width**, limited to
  allowed femur–tray pairs; insert 7–17 mm; kneecap button by width.
- **Auto-align** places the implant by textbook surgical rules (e.g. cup 40° tilt / 15° forward; knee cuts square
  to the leg axis, femur turned 3° outward). Every value has a slider and "Reset to rules".

### Kit logic (`core/kit.py`)
For each hospital: sort sizes by how often they were used → take the smallest set that covers **≥ 95%** of past
cases → add the neighbours (±1) of each as a safety margin. Per patient: predicted size ±1.

### Demand forecast (distributor / manufacturer)
- Monthly total volume forecast with **Holt's linear exponential smoothing**; split into sizes using the share of
  each size over the last 6 months.
- Range shown = ±1.28 standard deviations (an 80% band).
- **Build/reorder plan:** order when stock < demand during the lead time + safety stock
  (safety = 1.65 × weekly SD × √lead time ≈ 95% service level), counting units already in kits or retiring.
- The page **tests itself**: fit on 9 past months, forecast the last 3, show the error.
- **The hospitals and usage history are synthetic** (made up to show the method). Labelled on screen.

---

## Part 6 — The AI assistant and its guardrails
- **Models:** Groq **Llama 3.3 70B** (main), **Gemini 2.5 Flash** (backup), optional MedGemma 4B.
- **Guardrails:**
  1. Names, phone numbers, emails and IDs (MRN, UHID, Aadhaar, ABHA) are removed before any text leaves the server.
  2. The surgery briefing may only use the saved plan; **any number not in the plan is removed** automatically.
  3. A rule engine (not the AI) lists the risks from the history (e.g. diabetes → infection risk).
  4. The AI suggests; the surgeon decides and saves. Labels say "not for clinical use".

---

## Part 7 — Datasets and licences

| Data | Used for | Licence |
|---|---|---|
| TotalSegmentator CT (via NAAMII) | Femur and pelvis models; our translators; our tests | CC BY 4.0 |
| NAAMII xrayto3D code and checkpoints | Network designs and femur/pelvis weights | GPL-3.0 (code) |
| VSD knee CT (Zenodo 8302449) | Our knee model | CC BY-NC-SA 4.0 → **non-commercial only** |
| Orthovasive brochures | Real implant sizes and product codes | Public brochures |
| NPPA (Government of India) | Official knee implant ceiling prices | Public notification |
| Hospitals, usage, people, prices in portals | Demo data | **Synthetic** (made up) |

---

## Part 8 — Likely questions and honest answers

- **"Is this accurate on real X-rays?"** We measured accuracy on simulated films made from CT, where the true 3D
  bone is known. Real films have no true 3D to compare with, so real accuracy is not measured yet; it will be lower.
  The next step is a dataset of real X-rays with matching CTs (e.g. DeepFluoro for the pelvis).
- **"Why two X-rays?"** One X-ray loses all depth. Two at 90° give the model two views to agree on.
- **"Did you train the models?"** Knee: yes, fully. Femur and pelvis: NAAMII's published models; we verified them,
  built the ensemble, and trained the translators that make real films usable (raw 41.7% → 92.2% Dice).
- **"How do you know the size in mm?"** If the film's pixel size is known, we use it. If not, we estimate it from
  an average femoral head (hip) or condyle width (knee). That is an assumption and the app says so.
- **"Why is the neck-shaft angle not used?"** We tested it and it is not reliable on short windows, so we removed
  it from sizing instead of hiding the problem.
- **"Can this be sold?"** Not as is: the knee model's training data is non-commercial, it is not a certified medical
  device, and the stem widths are estimates until Orthovasive shares them.
- **"How much smaller is the kit?"** The full SIGNATURE tray is 9 stems; a patient kit is the predicted size ±1
  (3 stems). Hospital kits are calculated from usage data, which here is synthetic.
- **"What runs where?"** Today, all on this laptop. Online: website on Vercel, backend on Render, models on an
  Oracle Cloud free server.

**Approximate, demo-grade. Decision-support prototype, not for clinical use.**
