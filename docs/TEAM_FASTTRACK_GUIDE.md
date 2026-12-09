# Team Fast-Track Guide (Onboarding, Data, Joint Scope & Extensions)

This guide gives every team member (and reviewers from **Biorad Medisys, Pune**) full context on what is built today, where to download real X-ray/CT datasets, which implant/joint type this prototype targets, and exact code touchpoints to extend it.

---

## 1. Project Context & Problem Statement
- **Problem ("Right-Size Implant Kits"):** Orthopaedic implant trays routinely ship **15–30 sizes** per case, yet surgery consumes only **2–3**. Unused implants tie up working capital, add sterile transport weight, and must undergo costly re-sterilisation after every surgery.
- **Solution Loop:**
  1. Reconstruct 3D patient bone geometry offline from **Biplanar X-rays (AP + Lateral)** or **CT/MRI** (never single X-ray).
  2. Measure anatomy (`head diameter`, `neck-shaft angle`, `canal width` — labeled *approximate, demo-grade*).
  3. Simulate implant-on-bone fit in 3D (`Varus/Valgus`, `Anteversion`, `Seating Depth`, `Osteotomy Plane`, `Endosteal Clearance`) to eliminate OR trial-and-error.
  4. Recommend the patient's primary size + `±1` surgical bracket, optimize per-hospital sterile kits (`>= 95%` coverage + margin), and log `issued` / `used` / `returned` events via QR + SQLite/Postgres so kits continuously learn.

---

## 2. Which Joint & Implant Type Is Built Right Now?
Currently, this project is built specifically for **Proximal Femur / Primary Cementless Femoral Stem + Modular Head (Total Hip Arthroplasty)**:
- **Case Sidecar Contract (`data/precomputed/*.json`):** Sets `"anatomy": "hip_femur"`.
- **Anatomical Measurer (`core/measure.py`):** Implements `FemurHipMeasurer` (femoral head sphere fit, neck-shaft angle, femoral canal width).
- **3D Prosthesis Mesh (`core/simulate.py`):** Generates a tapered femoral stem + neck trunnion + spherical femoral head aligned to the femoral shaft and neck junction.
- **Implant Catalog (`data/implant_catalog.csv`):** 30 synthetic sizes (`Size 01`–`Size 30`) calibrated to published **Indian proximal femur morphometry** (mean NSA ~`125°–126°`, vertical head Ø ~`41–42 mm`) and public **FDA 510(k)** cementless stem ranges.

> **Important Honesty Note:** All included `.stl` meshes, hospital histories (3 synthetic Indian hospital archetypes), and catalog rows are explicitly labeled **synthetic / literature-calibrated demo data**—no proprietary Biorad CAD files or patient records are included.

---

## 3. Where to Download Real X-Rays, CT/MRI & Sizing Data

| Need | Source | What to Search / Download |
| :--- | :--- | :--- |
| **Biplanar X-ray → 3D Pipeline** | [`naamiinepal/xrayto3D-benchmark`](https://github.com/naamiinepal/xrayto3D-benchmark) | Sample DRR pairs, preprocessing scripts (`XrayTo3DPreprocess`), and Model Zoo / W&B checkpoint links. |
| **Real Hip / Pelvis X-rays** | [Kaggle Datasets](https://www.kaggle.com/datasets) | Search `"bone fracture multi region"`, `"UNIFESP X-ray body part"`, or `"Smart Hip Diagnosis"`. |
| **Clinical Hip Radiographs** | [Mendeley Data](https://data.mendeley.com/) & [Figshare](https://figshare.com/) | Search `"X-ray images of the hip joints"` (Mendeley) or `"PelviXNet"` (Figshare). |
| **3D CT & MRI Ground Truth** | [Zenodo](https://zenodo.org/) & [TCIA](https://www.cancerimagingarchive.net/) | Search `"TotalSegmentator"` on Zenodo (1,939 CT / 1,200+ MRI) or `"PELVIC-REFERENCE-DATA"` on TCIA. |
| **Stem Dimension References** | [FDA 510(k) Database](https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/cfpmn/pmn.cfm) | Search `"cementless femoral stem"` for public sizing tables in clearance summaries. |

### How Notebook Outputs Connect to the App
1. Run `notebooks/02_xray_biplanar_inference.ipynb` (Priority #1, Biplanar AP + Lateral) or `notebooks/01_totalsegmentator_to_mesh.ipynb` (Priority #2, CT/MRI) on free **Kaggle / Colab T4 GPU**.
2. Export `<case_id>.stl` (units in `mm`) + `<case_id>.json` (`schema_version: "1.0"`).
3. Drop both files into `data/precomputed/` (auto-detected on refresh) **or** upload the `.stl` directly in **View 01 (`Case & Imaging`)**.

---

## 4. How to Extend This Project (Knee, Acetabular Cup, Production DB & More)

### A. Adding Knee Replacement / Acetabular Cup Support
1. **Anatomy Measurer (`core/measure.py`):** Subclass `BaseAnatomyMeasurer` to create `KneeJointMeasurer` (e.g., distal femoral condyle ML/AP width, tibial plateau width, mechanical axis angle) or `AcetabularCupMeasurer` (acetabular dome radius & anteversion).
2. **3D Prosthesis (`core/simulate.py`):** Add a `simulate_knee_fit()` / `simulate_cup_fit()` function returning `SimulationResult` (same vertex/face + clearance contract so `SurgicalViewport3D.tsx` renders it automatically!).
3. **Catalog (`data/`):** Add `data/knee_implant_catalog.csv` and dispatch by `meta.anatomy` inside `core/api.py`.

### B. Connecting Production PostgreSQL & Object Storage
- Production DDL is ready at `backend/schema.postgres.sql` (`cases`, `preop_simulations`, `implant_events`).
- Replace `node:sqlite` queries in `backend/src/db.js` with `pg` (`Pool({ connectionString: process.env.DATABASE_URL })`), and store `.stl` / `.nii.gz` files in S3/MinIO referenced by `stl_object_key`.

### C. Enabling Live Medical AI Copilot Models
- Copy `.env.example` to `.env` at the repo root and set `HF_TOKEN` (`google/medgemma-4b-it`), `GROQ_API_KEY` (`llama-3.3-70b-versatile`), or `GEMINI_API_KEY` (`gemini-2.5-flash`).
- Customize the surgical system instruction in `backend/src/aiCopilot.js` (`buildSystemInstruction`).

### D. Adding Automated CI / Unit Tests
- Add new tests under `tests/` and run `pytest -v` + `cd frontend && npm run build` before pushing.
