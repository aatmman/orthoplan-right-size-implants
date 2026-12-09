# Implementation Plan (v2): OrthoPlan // Right-Size Implant Kits

## Goal Description
Clinical-grade, offline-capable decision-support workstation for **Right-Size Implant Kits**, engineered with a clean multi-tier architecture suitable for review by **Biorad Medisys (Pune)** AI/ML, orthopaedic R&D, and systems architecture teams.

### Core Capabilities
1. **React 18 + Vite + TypeScript + Three.js (`@react-three/fiber`) Workstation UI:** Dark-slate PACS/CAD interface with tabular monospace telemetry, 4 surgical workflow stages, and mobile responsiveness (`375px` & `1440px`).
2. **Interactive 3D Pre-Op Implant Simulation (`core/simulate.py` + Three.js):** Renders a parametric 3D femoral stem + modular head prosthesis inside the reconstructed femur bone with an interactive **osteotomy cut plane**, **implant size selector (1–30)**, **varus/valgus (`±6°`)**, **anteversion (`-10°` to `+30°`)**, **seating depth (`±8 mm`)**, **neck offset (`standard` / `high +4 mm`)**, and real-time **cortical clearance (`mm`), canal fill (`%`), leg-length/offset deltas, and cortical breach detection**.
3. **Production Multi-Tier Backend & Database Architecture:**
   - **Node.js + Express API Gateway (`backend/`):** Orchestrates `/api/cases`, `/api/simulations`, `/api/kits`, `/api/tracking`, and `/api/ai/copilot`, backed by a PostgreSQL-compatible relational schema (`backend/schema.postgres.sql`) running locally on SQLite WAL (`node:sqlite`) with zero setup.
   - **Python FastAPI Geometry Microservice (`core/api.py`):** Exposes `measure.py`, `simulate.py`, `sizing.py`, and `kit.py` over HTTP so `trimesh`/`numpy`/`scipy` math stays cleanly isolated in Python.
4. **Context-Aware 3-Model Medical AI Copilot (`backend/src/aiCopilot.js`):**
   - Slide-over surgical assistant receiving a live JSON snapshot (`WorkstationStateSnapshot`) of patient measurements, 3D simulator stem clearances, and hospital kit metrics.
   - Supports **Google MedGemma (`google/medgemma-4b-it` via Hugging Face)**, **Meta `Llama-3.3-70B-Versatile` (via Groq)**, and **Google Gemini 2.5 Flash / `BioMistral-7B`**, plus an automatic deterministic offline rules fallback when API keys are unset.
5. **Published Reference Calibration & Offline GPU Notebooks (`notebooks/`):**
   - Biplanar (AP + Lateral) X-ray → 3D (`naamiinepal/xrayto3D-benchmark`) and CT/MRI → 3D (`TotalSegmentator`) run offline on free Kaggle/Colab T4 GPUs and export `.stl` + `.json` bundles (`schema_version: "1.0"`) into `data/precomputed/`.

---

## Multi-Tier System Architecture

```mermaid
flowchart LR
    subgraph Client["Frontend: React 18 + Vite + TypeScript + Three.js (/frontend)"]
        UI["PACS-Style 4-View Workstation\n1. Case & Imaging | 2. 3D Pre-Op Simulator\n3. Sizing Matrix | 4. Kits & Traceability"]
        COP["Slide-Over AI Surgical Copilot\n(Injects Live WorkstationStateSnapshot JSON)"]
    end

    subgraph Gateway["API Gateway: Node.js + Express (/backend)"]
        API["REST API (/api/*)\nValidation, Logging, Rate-Safe AI Router"]
        DB[("Database Layer\nPostgreSQL Schema / Local SQLite WAL\ncases, simulations, implant_events")]
        LLM["3-Model AI Provider Router\n1. Google MedGemma (HF)\n2. Meta Llama-3.3-70B (Groq)\n3. Gemini 2.5 Flash / BioMistral Fallback"]
    end

    subgraph Geometry["Geometry & Optimization Service: Python 3.11 + FastAPI (/core)"]
        M["measure.py + simulate.py\nTrimesh cleanup, 2-pass sphere fit,\n3D stem-vs-cortex KDTree clearance"]
        SK["sizing.py + kit.py\n30-size matcher, >=95% kit solver"]
    end

    UI <-->|HTTP JSON / STL| API
    COP <-->|Live State Snapshot + Chat| API
    API <--> DB
    API <--> LLM
    API <-->|Internal RPC| M & SK
```
