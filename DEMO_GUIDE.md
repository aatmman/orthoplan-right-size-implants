# OrthoPlan — Team Demonstration Guide

> Share this with everyone who will demo, present, or answer questions. Read sections 1–3 to understand the context, section 4 to understand how it actually works, and sections 6–7 to run the demo.

---

## 0. The one-liner (memorize this)

**"OrthoPlan is an AI-driven pre-operative planning workstation that picks the right femoral stem size *before* the first incision — turning a 30-size implant rack into a verified ±1 sterile kit."**

---

## 1. What OrthoPlan is (context)

OrthoPlan is a web application for **pre-operative planning of hip (femoral) implants**. A surgeon or planner loads a patient's imaging, the system:

1. **Reconstructs 3D femur anatomy** (from biplanar X-ray or CT).
2. **Measures** the key morphometry (head diameter, neck-shaft angle, canal width).
3. **Predicts the best implant size** from a catalog, with a safety bracket.
4. **Simulates the 3D fit** (canal fill, cortical clearance, breach risk).
5. **Optimizes the hospital's sterile implant kit** and issues a QR manifest + report.

It is a **research prototype / hackathon product (SIH 2026)**. Sample data is **synthetic and clearly labeled**. It is **not** a certified diagnostic device.

---

## 2. The problem it solves

- Hospitals ship **25–30 implant sizes** into the OR for every hip arthroplasty.
- **90%+ of those implants go unused** — wasted sterile inventory, re-sterilisation cost, tray logistics.
- Traditional **2D X-ray templating** can't reliably predict **3D canal fit**, so surgeons up-size "just in case" or risk:
  - **Cortical breach** (implant too big → cracks the bone), or
  - **Loosening / subsidence** (implant too small → doesn't grip).

**OrthoPlan's answer:** measure the patient in 3D, match to the catalog numerically, *verify* the fit by simulation, and ship only the sizes that are actually needed (±1 margin).

---

## 3. The mental model (how the stages connect)

```
Patient imaging ──► 3D femur mesh ──► Measurements ──► Size prediction (+±1)
                                                              │
                                                              ▼
                                           3D press-fit simulation (verify)
                                                              │
                                                              ▼
                                    Optimized hospital kit ──► QR + pre-op report
```

Four workflow stages, shown as a stepper in the workstation:

| # | Tab | Stage |
|---|-----|-------|
| 1 | **Case & Imaging** | Load patient imaging / mesh |
| 2 | **3D Pre-Op Simulator** | Place & verify the stem in 3D |
| 3 | **Sizing & Morphometry** | Compare against the catalog |
| 4 | **Kits & Traceability** | Optimize the sterile kit + QR |

Plus a **Pre-Op Report** tab (printable summary). Shortcuts: keys **`1`–`5`** switch tabs, **`Ctrl+K`** opens the command palette.

---

## 4. How it works under the hood

### 4.1 Architecture

| Layer | Tech | Port |
|-------|------|------|
| Frontend | React 18 + TypeScript + Vite 6 + Tailwind CSS | 5173–5175 |
| 3D viewport | `@react-three/fiber` + `three` + `@react-three/drei` | — |
| Motion | `framer-motion` | — |
| Node gateway | Node / Express | 4000 |
| Geometry service | Python FastAPI | 8001 |

**Dual-mode data layer** (`apiClient.ts`) — the app auto-detects:

- **`live_api`** — talks to the Node gateway + Python geometry service (full pipeline).
- **`static_pages`** — if the backend is unavailable, **everything runs in the browser** (no server needed). This is the fallback that makes the demo bullet-proof.

All the "static" math lives in **`frontend/src/utils/localCompute.ts`**.

### 4.2 The catalog (real, from `implant_catalog.csv`)

30 synthetic sizes, calibrated to published Indian / FDA 510(k) ranges:

| Field | Range (Size 01 → 30) |
|-------|----------------------|
| Head Ø | 38.0 → 55.4 mm |
| Neck-shaft angle (NSA) | 124.0° → 137.05° |
| Canal width | 9.5 → 19.65 mm |
| Stem length | 105 → 152.8 mm |
| Unit cost | $420 → $826 |

### 4.3 Measurement (`measureFemurLocal`)

Given a mesh, the algorithm:
- finds the long axis (largest bounding-box extent),
- fits a **cylinder axis** through the diaphysis (shaft),
- least-squares fits a **sphere to the femoral head** → head diameter,
- finds the **neck saddle** → **neck-shaft angle**,
- measures the canal from **5 diaphyseal slabs** (median of the mid-slab diameters) → canal width.

Output is labeled `"approximate, demo-grade"`.

### 4.4 Size prediction (`predictImplantSizeLocal`) — the "AI" core

A **tolerance-weighted nearest-neighbour** match. It compares 3 quantities with a tolerance each and a priority weight each:

| Quantity | Tolerance | Weight |
|----------|-----------|--------|
| Head diameter | 2.0 mm | 0.35 |
| Neck-shaft angle | 4.0° | 0.25 |
| **Canal width** | 1.2 mm | **0.40** ← highest priority (the stem must fit the canal) |

Weighted distance:

```
dist = sqrt( Σ  weight[i] · ((catalog[i] − patient[i]) / tolerance[i])² )
```

Fit score and confidence:

```
fitScore = 100 · e^(−0.38 · dist)          → shown as "% fit"
confidence = High   if dist ≤ 0.7  (or dist ≤ 1.05 with good separation)
             Medium if dist ≤ 2.2
             Low    otherwise
```

It then returns the **±1 safety bracket** (`margin_sizes`) — the predicted size and its immediate neighbours, clamped to the catalog range. This bracket is what becomes the sterile kit.

### 4.5 Fit simulation (`simulateImplantFitLocal`) — the verification step

- Builds the **stem + neck + head** geometry from the catalog row's dimensions.
- Transforms it into the **patient's anatomical frame** (neck-junction origin, plus user controls for **anteversion**, **varus/valgus**, and **seating offset**).
- Computes the **radial outer-wall clearance** between the stem and the *side cortex* vertices.
- `min endosteal clearance = min outer wall − 3.0 mm`.

**Status decision (this drives the colored badges):**

| Status | Trigger |
|--------|---------|
| **CORTICAL_BREACH_RISK** | outer wall < 1.5 mm **or** endosteal clearance < −0.5 mm |
| **TIGHT_PRESS_FIT** | endosteal clearance < 0.8 mm |
| **UNDERSIZED_LOOSE** | canal fill < 72% |
| **OPTIMAL_FIT** | otherwise |

Also computed/warned:
- **Canal fill %** = (catalog canal / patient canal) × 92, clamped 35–130.
- Warning if **leg-length shift > ±5 mm** or **femoral offset shift > ±6 mm**.

### 4.6 Kit optimization (`recommendHospitalKitLocal`)

From **50 historical cases** at *Metro Ortho Center* (`hospital_usage.csv`, sizes 10–19):

1. Rank sizes by usage frequency (ties broken toward the median size).
2. Take the **smallest set of sizes that covers ≥95%** of historical demand (the "core").
3. **Dilate each core size by ±1** (safety margin) → the recommended kit.
4. Report: `sizes shipped 30 → N`, `% reduction`, re-sterilisation cycles saved, tray trips saved.

Because it is "core + ±1 dilation", the shipped kit is a compact contiguous band around the popular sizes — that's what produces the **30 → 8, −73%** headline.

---

## 5. Screen-by-screen

### Landing page
Pitch + 4 capability cards + a **live framed "tablet" preview** of the workstation (real values from the loaded case). Click **Open Workstation** to enter.

### 1. Case & Imaging
Load a preloaded case (biplanar X-ray or CT) or drag-drop a millimeter-scale `.stl`. Preloaded cases: `sample_xray_biplanar_femur`, `sample_ct_totalseg_femur`.

### 2. 3D Pre-Op Simulator
Interactive WebGL femur + stem (black viewport for mesh contrast). Controls:
- Render: **Translucent / Wireframe / Solid**
- Placement: **Seated / Explode**
- **Clearance heatmap** toggle
- Anteversion / varus-valgus / seating offset sliders

### 3. Sizing & Morphometry
Patient vs. catalog morphometry, the **canal-width curve across all 30 sizes**, the predicted size, the ±1 bracket, and the clickable sizing table with fit badges.

### 4. Kits & Traceability
Kit manifest, sizes-before/after + savings, QR tag generation, and the OR **event log** (issued / used / returned).

### Pre-Op Report
Printable one-page summary (imaging → 3D plan → verified kit).

### Extras
- **Command palette** (`Ctrl+K`)
- **OrthoCopilot** drawer — answers questions from the live case context (in static mode it runs a rules-based fallback).
- **Onboarding tour** on first load.

---

## 6. Live demo script (≈7 minutes)

**Pre-flight (BEFORE anyone joins):**
1. Confirm services are up (see section 7). Currently: frontend `:5175`, Node `:4000`, Python `:8001`.
2. Open the landing page and click **Open Workstation** once (warms the first 3D render).
3. Keep the `shots/` screenshots open in a second tab as backup.

**Run of show:**

| Step | Do | Say |
|------|----|----|
| 1. Landing (30s) | Point at the headline, the 3D femur, the floating data cards | "The whole pipeline in one glance — right-size every femoral stem before the first incision." |
| 2. Case & Imaging (60s) | Show the preloaded X-ray + CT cases | "I load the patient — biplanar X-rays here, or a CT reconstruction." |
| 3. 3D Simulator (90s) | Rotate; toggle Translucent→Solid; Explode; turn on the clearance heatmap; drag anteversion | "Real-time contact — you can see exactly where the stem presses the cortex." |
| 4. Sizing & Morphometry (60s) | Show morphometry, the canal curve, the predicted size + ±1 bracket | "The model matches this femur to the catalog and returns a ±1 safety bracket." |
| 5. Kits & Traceability (60s) | Show 30 → 8, −73%, then generate the QR | "And that shrinks the 30-size tray to a verified kit." |
| 6. Pre-Op Report (30s) | Open the report | "Imaging → 3D plan → verified kit, one printable page." |
| 7. Copilot + palette (30s) | `Ctrl+K`, then ask the Copilot a question | "Ask anything about the loaded case; and there's a command palette." |
| Close (15s) | Back to the impact strip | "Sizes shipped 30 → 8, −73% tray footprint, ≥0.8 mm clearance guard, 4 stages imaging → OR." |

**Tip:** If a simulation shows **CORTICAL_BREACH_RISK**, don't hide it — use it. "This is the safety guard: it tells you the default size would breach, so you downsize by 1." Then click the next size down and show it flip to **OPTIMAL_FIT**.

---

## 7. Demo environment & how to run

**Quick check (PowerShell):**
```powershell
foreach ($p in 4000,8001,5175) { "$p : " + (Test-NetConnection 127.0.0.1 -Port $p -InformationLevel Quiet) }
```

**If the frontend isn't running:**
```powershell
cd d:\srjunaa\orthoplan-right-size-implants\frontend
npm install
npm run dev        # note the printed Local URL, e.g. http://localhost:5175
```

**Backend (optional — only for `live_api`):** start the Node gateway (`:4000`) and the Python geometry service (`:8001`). **If they are not running, the app automatically falls back to `static_pages`** (all math in the browser) — so the demo still works.

**Backup screenshots (if anything breaks live):** run from `d:\srjunaa`:
```powershell
node tools/screenshot.cjs http://127.0.0.1:5175
```
→ writes 13 PNGs to `d:\srjunaa\shots\`.

---

## 8. Numbers you can quote

| Metric | Value |
|--------|-------|
| Catalog size | 30 sizes (01–30) |
| Sizes shipped per case | **30 → 8** |
| Sterile tray footprint | **−73.3%** |
| Endosteal clearance guard | **≥ 0.8 mm** |
| Pipeline | **4 stages** (imaging → OR tray QR) |
| Historical planning cases (synthetic) | 50 at *Metro Ortho Center* |
| Canal-fill weighting | Highest-priority match term (0.40) |

> All figures are computed live from the loaded case + catalog. Nothing is hard-coded in the UI.

---

## 9. FAQ — likely questions & answers

- **Is this clinically certified?** No — research prototype for pre-op planning. Sample cases are synthetic and labeled. Not for diagnostic use.
- **Are the numbers real?** They're computed from the loaded case, not hard-coded. The catalog is synthetic but calibrated to published Indian/FDA 510(k) ranges.
- **Where is the "AI"?** A tolerance-weighted nearest-neighbour model with a confidence band — auditable, explainable, not a black box. (Can upgrade to a learned model behind the same interface.)
- **Does it need the internet / a data center?** No. It runs fully in the browser (`static_pages` mode). The backend is optional.
- **Will it work with our implant brand?** Yes — the catalog is just a CSV. Swap in any stem system's dimensions.
- **What about other joints?** Femur-first today; the *measure → match → simulate → kit* loop generalises to tibia/shoulder.
- **How accurate is the measurement?** Labeled "approximate, demo-grade"; the pipeline is what matters and is designed for a production geometry service.

---

## 10. Glossary

| Term | Meaning |
|------|---------|
| **Canal width** | Inner diameter of the marrow cavity where the stem sits |
| **NSA (neck-shaft angle)** | Angle between the femoral neck and shaft |
| **Head Ø** | Diameter of the femoral head sphere |
| **Endosteal clearance** | Bone-wall margin between stem and inner cortex (goal ≥ 0.8 mm) |
| **Canal fill %** | How fully the stem fills the canal (~72–95% is healthy) |
| **±1 bracket** | Predicted size plus its immediate neighbours (the safety kit) |
| **Press-fit** | Reliance on a tight mechanical grip (no cement) |
| **Cortical breach** | The implant cracks/penetrates the bone wall |
| **Anteversion / varus-valgus** | Rotational / tilt placement controls |
| **live_api / static_pages** | Backend mode vs. in-browser mode |

---

## 11. Suggested demo-day roles

| Role | Responsibility |
|------|----------------|
| **Driver** | Controls the screen; follows section 6 exactly |
| **Narrator** | Says the lines; owns the narrative (sections 1–3) |
| **Technical** | Answers the "how" questions (section 4); handles any fallback |
| **Backup** | Has the screenshots + a second device ready |

---

## 12. Troubleshooting

| Symptom | Fix |
|---------|-----|
| 3D stutters | Toggle render mode; or show the screenshots tab |
| Blank page | Confirm the dev server URL; hard-refresh (Ctrl+F5) |
| "Live" API seems slow | Nothing to do — the app falls back to browser compute automatically |
| Wrong port | Use the URL `npm run dev` printed, not an assumed one |
| Need offline | Run `npm run build` + `npm run preview`, or use `static_pages` mode |

---

*OrthoPlan — research prototype. All clinical figures are computed from the loaded case; the catalog and case data are synthetic and labeled for demonstration only.*
