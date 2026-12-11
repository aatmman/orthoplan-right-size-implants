# OrthoPlan: real implants, knee, AI assistant and free deployment

Written 2026-12-11. Sources are linked inline. Decision-support prototype, not for clinical use.

## 1. Orthovasive implant range (the organiser's catalogue)

Orthovasive is the arthroplasty and sports-medicine brand of Biorad Medisys, Pune. The size
tables are saved in `data/orthovasive/` with a source URL on every row.

| Line | What it is | Sizes published |
|---|---|---|
| SIGNATURE stem | Uncemented, HA-coated, double-taper Ti stem, 12/14 taper | 9 sizes (0–8), length 115–170 mm, head offset 38–44 mm |
| AVATAR NX stem | Uncemented, same design family | Sizes 1–7 (6–7 on request), 135° neck angle, 38.5 mm neck length |
| AVATAR NXT stem | Cemented, collarless, polished | Sizes 1, 1.5, 2–5, length 127–149 mm |
| SIGNATURE LRS / Agluna LRS | Revision stem (Agluna = silver-ion surface) | Diameter 12–21 mm × length 200/245/275 mm |
| Cups + liners | Hemispherical Ti cup, UHMWPE/XLPE liner, neutral or 20° hooded | Cup 44–64 mm (2 mm steps); liner ID 28/32/36 by cup size |
| Heads | CoCrMo or BIOLOX delta ceramic | 22.2, 28, 32, 36 mm; neck −4/0/+4/+8 |
| Bipolar | Hemiarthroplasty head | OD 37–53 mm |
| OURO CR / PS, GENIUS CR, EXCEL MPK, GENUIN PS, CONCOR | Total knee systems | Femur A–H (ML 53.7–75 mm, AP 49.8–70.5 mm), tibial tray 1–7 (ML 54.7–81 mm), insert 7–17 mm, patella 26–41 mm |

**What this changes for the app:**
- **Hip stems:** the real primary stem has 9 sizes, not 30. A SIGNATURE tray is 9 stems + 9 cups
  + heads/liners, so the "right-size kit" argument should be made against that tray.
- **Missing for fit simulation:**
  - The brochures give stem length and offset, but not the stem body width at each level, which
    canal fill needs.
  - There are no CAD/STL files on the site.
  - Ask the organisers for stem width profiles (or STLs) and the GENIUS CR femoral dimensions.
  - Until then the stem shape stays parametric, scaled to the published length and offset.
- **Knee sizing is a lookup once AP and ML are measured.** Femur size is chosen on AP (with ML
  as an overhang check), the tray on tibial ML/AP. The compatibility chart then fixes which
  insert pairs are allowed.

## 2. Knee: which model to use

There are no public pretrained weights that rebuild the distal femur and proximal tibia from
AP + lateral knee X-rays under an open licence. What exists:

| Option | Gives | Licence | Use |
|---|---|---|---|
| [ayyp/biplanar-xray-to-3d-femur](https://huggingface.co/ayyp/biplanar-xray-to-3d-femur) | Whole femur from AP + lateral; mechanical axis error ~0.5° on held-out simulated X-rays | CC BY 4.0 | Long-leg films: hip–knee–ankle alignment and the distal femur shape. 2 mm voxels, coarse against the ~3 mm A–H steps, and not tested on real films |
| NAAMII xrayto3D (already in `ml/`) | Training code + simulated X-ray pipeline we already run | GPL-3.0 | Train our own knee model |
| [HFValid](https://zenodo.org/record/7555270) | 101 whole-femur CTs with segmentations | CC BY 4.0 | Ground truth for distal femur |
| TotalSegmentator `appendicular_bones` | Tibia, fibula, patella labels on CT | [Free for non-commercial use only](https://totalsegmentator.com/) | Ground truth for tibia (fine for the competition, not for a product) |
| [Burge et al. 2022](https://www.frontiersin.org/journals/bioengineering-and-biotechnology/articles/10.3389/fbioe.2022.971096/full) | Method: biplanar X-ray → 3D distal femur + proximal tibia → fit each implant size | Paper only | Exact femur size 78%, tibia 81%; within one size 99.7% (78 subjects, MRI ground truth) |

**Recommendation, in two stages:**
1. **Stage 1, fast and measurable: size from the films directly.**
   - Detect landmarks on calibrated AP + lateral knee X-rays:
     - lateral film: femoral AP depth (anterior cortex to posterior condyles);
     - AP film: femoral ML width and tibial plateau ML;
     - lateral film: tibial AP depth.
   - Map those to the OURO/EXCEL tables.
   - A [2026 systematic review](https://pmc.ncbi.nlm.nih.gov/articles/PMC12948347/) reports X-ray models at 86.7% exact femoral size and above 94% within one size.
   - Scale comes from a calibration marker or a fixed magnification factor, as for the hip.
2. **Stage 2: 3D knee for visualisation and fit.**
   - Train an AttentionUnet on knee simulated X-rays with our existing `ml/drr.py` + xrayto3D code.
   - Ground truth: HFValid for the femur, TotalSegmentator tibia labels for the tibia.
   - Then virtually fit each A–H femur and 1–7 tray, as Burge et al. do.
   - Report Dice on held-out CTs separately from any real-film result, as we did for the hip.

## 3. Surgeon AI assistant: free models and APIs

| Choice | What it is | Free? | Fit for us |
|---|---|---|---|
| **MedGemma 2** ([model card](https://developers.google.com/health-ai-developer-foundations/medgemma/model-card), released 3 Dec 2026) | Google's open medical model on Gemma 4; E4B (phone/laptop) and 26B MoE (server); native tool calling (FHIR/SQL/Python calculators) | Weights free under HAI-DEF terms (gated on Hugging Face) | Best medical model we can legally use. 26B needs ~58 GB (≈17 GB at 4-bit), so no free host can run it. E4B at 4-bit (~5 GB) fits a free Hugging Face CPU Space, but slowly |
| Groq API (already wired) | Hosted open models (Llama, gpt-oss, Qwen), very fast | Free tier with rate limits | Primary chat engine for the demo |
| Gemini API (already wired) | Google hosted models | Free tier | Fallback. Google's terms allow free-tier prompts to be used to improve products, so never send identifiable patient data |

**Recommended design:**
- **Groq as the main chat model**, grounded in this case's own data (measurements, the sizing
  result, the fit metrics) and in the Orthovasive brochures as retrieved text. The assistant
  then answers from the catalogue and the plan, not from memory.
- **MedGemma 2 E4B** on a free Hugging Face Space as an optional "medical review" call, where a
  few seconds' delay is acceptable.
- **Gemini as the fallback** when Groq rate-limits.
- **Every answer** keeps the "decision-support, not for clinical use" label and cites which case
  numbers it used.

## 4. Free deployment plan

| Piece | Host | Free-tier facts that matter |
|---|---|---|
| Frontend (Vite/React) | **Vercel** | Static build, global CDN, previews per branch |
| Node API (`backend/`) | **Render** free web service | 512 MB RAM; [sleeps after 15 min idle, ~1 min to wake](https://render.com/docs/free); 750 h/month; **local disk is wiped on every sleep or redeploy**, so SQLite cannot stay |
| Database, sign-in, files | **Supabase** free | [500 MB Postgres, 5 GB egress, 50k monthly users, 2 projects, pauses after 1 week idle](https://supabase.com/pricing); Storage for X-rays/STLs |
| Python geometry core + X-ray→3D models | **Hugging Face Space** (Docker, CPU) | Enough RAM for PyTorch CPU + the 4-model ensemble (Render's 512 MB is not); sleeps when idle |
| AI assistant | Groq / Gemini APIs, MedGemma 2 E4B on its own HF Space | See section 3 |
| Push notifications (optional) | Firebase Cloud Messaging | Only if kit alerts must reach phones; Supabase covers everything else |

**Changes needed before deploying:**
1. **Database:** move `backend/src/db.js` and `platformDb.js` from `node:sqlite` to Postgres.
   - `backend/schema.postgres.sql` already exists; the newer portal tables still need adding to it.
   - Point the backend at Supabase with a connection string kept in Render's secret settings.
2. **Files:** store uploaded X-rays and generated STLs in Supabase Storage (private bucket, signed URLs), not on local disk.
3. **Geometry service:** package `core/` + `ml/` inference as a Dockerfile for the HF Space.
   - Keep the 14 GB model zoo out of it: ship only the 4 ensemble checkpoints (~65 MB) and the film converter.
4. **Config:**
   - Frontend `VITE_API_URL` → Render URL.
   - Render `GEOMETRY_URL` → HF Space URL.
   - CORS limited to the Vercel domain.
5. **Cold starts:** both free hosts sleep. For a demo, wake them a minute before (or ping them on page load) and show a "warming up" state.
6. **Patient data:** free tiers come with no data-protection agreement. Use de-identified or synthetic cases only; the patient films with a name on them must never be uploaded.

**Accounts you need to create:** Vercel, Render, Supabase, Hugging Face, Groq and Google AI Studio.
API keys go into each host's secret settings, never into the repo.
