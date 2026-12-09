# OrthoPlan // Right-Size Implant Kits (Srujana AI)

Clinical-grade decision-support workstation for **patient-specific orthopaedic sizing**, **interactive 3D pre-operative implant simulation**, **per-hospital kit optimization**, and **closed-loop QR/SQLite-to-PostgreSQL traceability**.

> **Clinical Disclaimer:** Decision-support prototype, not for clinical use. All sample reconstructions, catalogs, and hospital histories are explicitly labeled **synthetic / literature-calibrated demo data**.
>
> **Imaging Requirement:** 3D bone reconstruction requires **Biplanar X-rays (AP + Lateral)** or **CT/MRI**. True 3D geometry cannot be reconstructed from a single X-ray.

> **Live Frontend Demo (GitHub Pages):** https://aatmman.github.io/orthoplan-right-size-implants/  
> Runs statically in the browser (via Three.js STL parsing, client-side 3D simulation, kit optimizer, QR PNGs, and `localStorage`) when no backend server is reachable, and automatically switches to **Node.js + FastAPI + SQLite WAL** when run locally.

---

## Documentation & Team Onboarding
- **[Team Fast-Track Guide](docs/TEAM_FASTTRACK_GUIDE.md)** — Real X-ray/CT dataset links, current joint/implant scope (`hip_femur`), and exact extension guide (Knee/Cup, Postgres, AI models).
- **[Implementation Plan (v2)](docs/IMPLEMENTATION_PLAN.md)** — Multi-tier React + Vite + Three.js + Node.js + FastAPI + DB architecture.
- **[Walkthrough](docs/WALKTHROUGH.md)** — Implemented modules and verification summary.

---

## Multi-Tier System Architecture

```
frontend/                         # React 18 + TypeScript + Vite + Tailwind + Three.js (@react-three/fiber)
  └── src/
       ├── views/CaseImagingView.tsx     # Precomputed bundles, paired AP+Lat upload, dataset links
       ├── views/SimulatorView.tsx       # 3D stem-in-bone pre-op simulator (clearance, osteotomy, VV/ant)
       ├── views/SizingMatrixView.tsx    # 30-size catalog, ±1 bracket, Indian morphometry comparison
       ├── views/KitTrackingView.tsx     # >=95% hospital kit optimizer, QR tags, SQLite/Postgres ledger
       └── components/CopilotDrawer.tsx  # Context-aware 3-model AI Surgical Copilot
backend/                          # Node.js + Express API Gateway
  ├── schema.postgres.sql                # Production PostgreSQL DDL (cases, preop_simulations, implant_events)
  └── src/
       ├── server.js                       # REST gateway + .env loader + static dist/ serving + QR PNGs
       ├── db.js                           # SQLite WAL (node:sqlite) mirroring PostgreSQL schema
       └── aiCopilot.js                    # MedGemma (HF) + Llama 3.3 70B (Groq) + Gemini/BioMistral router
core/                             # Python 3.11 FastAPI Geometry & Optimization Microservice
  ├── api.py                             # FastAPI server (:8001)
  ├── measure.py                         # Trimesh cleanup, 2-pass sphere fit, neck-shaft angle, canal width
  ├── simulate.py                        # 3D femoral stem placement + KDTree cortical clearance engine
  ├── sizing.py                          # 30-size matcher, ±1 margin, confidence band
  ├── kit.py                             # >=95% demand solver + operational ROI metrics
  └── tracking.py                        # Python SQLite + QR utilities
notebooks/                        # Offline free GPU (Kaggle / Google Colab T4)
  ├── 02_xray_biplanar_inference.ipynb   # Priority 1: Biplanar AP+Lat -> naamiinepal/xrayto3D-benchmark -> STL
  └── 01_totalsegmentator_to_mesh.ipynb  # Priority 2: CT/MRI -> TotalSegmentator -> marching cubes -> STL
```

---

## Quick Start (Python 3.11 + Node.js)

### 1. Setup & Unit Tests
```bash
python3.11 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
pytest -v

cd backend && npm install && cd ..
cd frontend && npm install && npm run build && cd ..
```

### 2. Optional AI Copilot `.env`
Copy `.env.example` to `.env` in the project root (or `backend/.env`) and add any of `HF_TOKEN`, `GROQ_API_KEY`, or `GEMINI_API_KEY`. Without API keys, OrthoCopilot runs cleanly in **Deterministic Surgical Rules Mode**.

### 3. Run the Application
```bash
# Terminal 1 — Python Geometry & 3D Simulation Service (:8001)
source .venv/bin/activate
uvicorn core.api:app --host 127.0.0.1 --port 8001

# Terminal 2 — Node.js API Gateway & Built React Workstation (:4000)
cd backend && npm start
```
Open **`http://127.0.0.1:4000`** in your browser (or run `cd frontend && npm run dev` on `:5173` during frontend development).
