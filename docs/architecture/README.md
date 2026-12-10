# OrthoPlan — Right-Size Implant Kits: System Architecture

## 1. System Overview & Architecture Style

**OrthoPlan** is a pre-operative hip femoral stem planning and hospital kit optimization platform. It follows a **Dual-Mode 3-Tier Service-Oriented Client-Server Architecture** with an **Edge-Resilient Client-Side Compute Fallback**:

1. **Live API Mode (3-Tier Service-Oriented)**:
   - **Presentation Tier**: React 18 + TypeScript + Three.js (`@react-three/fiber`) SPA served by Vite or Express static middleware.
   - **API Gateway Tier**: Node.js (`express`) gateway on port `4000` handling file uploads (`multer`), static media serving, SQLite WAL persistence (`node:sqlite`), QR generation, and cascading LLM Copilot routing.
   - **Geometry & Optimization Microservice**: Python `FastAPI` + `Uvicorn` service on port `8001` wrapping `/core` (`trimesh`, `scipy.spatial.cKDTree`, `numpy`, `pandas`) for 3D morphometry, split-part implant mesh generation, cortical clearance analysis, and hospital kit set-cover optimization.
2. **Static Pages Mode (Client-Side Fallback)**:
   - On startup, `frontend/src/apiClient.ts` probes `/api/health` with a `1200 ms` timeout. When running on GitHub Pages (`.github/workflows/deploy-pages.yml`) or without a backend, it transparently switches to `frontend/src/utils/localCompute.ts`—running Three.js geometry math, 3D stem simulation, CSV kit optimization, and `localStorage` persistence directly in the browser.

---

## 2. C4 Level 1 — System Context Diagram

```mermaid
C4Context
  title System Context — OrthoPlan (Right-Size Implant Kits)

  Person(surgeon, "Orthopaedic Surgeon / Planner", "Reviews biplanar X-ray/CT 3D anatomy, simulates stem fit, and approves pre-op plans.")
  Person(supply, "Hospital Supply & CSSD Manager", "Reviews right-sized implant trays, downloads QR tags, and logs issued/used/returned events.")

  System(orthoplan, "OrthoPlan Workstation", "Pre-op hip stem 3D simulation, anatomical sizing (±1 bracket), and hospital kit optimization platform.")

  System_Ext(hf, "Hugging Face Inference Router", "Hosts google/medgemma-4b-it and BioMistral-7B for medical reasoning (HF_TOKEN).")
  System_Ext(groq, "Groq Cloud LPU API", "Hosts Llama 3.3 70B / Qwen3.8-27B / GPT-OSS-120B for fast surgical telemetry Q&A (GROQ_API_KEY).")
  System_Ext(gemini, "Google Gemini API", "Hosts gemini-2.5-flash for multimodal/structured fallback (GEMINI_API_KEY).")
  System_Ext(ghpages, "GitHub Pages CDN", "Hosts static Vite bundle & demo-data assets for zero-backend browser execution.")

  Rel(surgeon, orthoplan, "Uploads STL/radiographs, adjusts alignment, exports report", "HTTPS / Browser")
  Rel(supply, orthoplan, "Selects hospital, generates QR manifest, logs OR events", "HTTPS / Browser")
  Rel(orthoplan, hf, "Queries MedGemma / BioMistral with live telemetry", "HTTPS / REST / JSON")
  Rel(orthoplan, groq, "Queries open-weights LLMs on fallback/selection", "HTTPS / REST / JSON")
  Rel(orthoplan, gemini, "Queries Gemini 2.5 Flash on fallback", "HTTPS / REST / JSON")
  Rel(ghpages, surgeon, "Delivers static SPA bundle when offline/serverless", "HTTPS / Static Assets")
```

---

## 3. C4 Level 2 — Container & Deployment Diagram

```mermaid
flowchart LR
  %% Layer Styling
  classDef client fill:#EFF4FF,stroke:#2563EB,stroke-width:1.5px,color:#0F172A
  classDef gateway fill:#F0FDFA,stroke:#0D9488,stroke-width:1.5px,color:#0F172A
  classDef core fill:#ECFDF5,stroke:#059669,stroke-width:1.5px,color:#0F172A
  classDef data fill:#FFFBEB,stroke:#D97706,stroke-width:1.5px,color:#0F172A
  classDef external fill:#F8FAFC,stroke:#64748B,stroke-width:1.5px,stroke-dasharray:4 3,color:#0F172A

  subgraph CLIENT["Client Layer (Browser SPA)"]
    direction TB
    UI["OrthoPlan Web App<br/>React 18, TypeScript, Tailwind 3, Framer Motion<br/>4-step clinical workflow, Sizing, Kits & Printable Report"]:::client
    VIEW3D["SurgicalViewport3D (Lazy Chunk)<br/>@react-three/fiber, drei, Three.js<br/>Split-part exploded view, heatmap & cross-section"]:::client
    LOCAL["Static Compute Fallback<br/>apiClient.ts + localCompute.ts<br/>In-browser STL/CSV math & localStorage when offline"]:::client
  end

  subgraph EDGE["Edge / API Gateway (Node.js :4000)"]
    direction TB
    GW["Express API Gateway<br/>Node.js, Express 4.21, Multer, QRCode<br/>Proxies geometry RPC, serves media & static dist"]:::gateway
    COPILOT["OrthoCopilot Router<br/>backend/src/aiCopilot.js<br/>3-model LLM cascade + deterministic rules fallback"]:::gateway
  end

  subgraph CORE["Core Application Services (Python :8001)"]
    direction TB
    FASTAPI["Geometry & Simulation Service<br/>FastAPI 0.115, Uvicorn, Pydantic<br/>Exposes /cases, /upload-stl, /simulate, /kits/optimize"]:::core
    ENGINE["Biomechanics & Kit Engine<br/>core/{measure,sizing,simulate,kit}.py (Trimesh, SciPy cKDTree, Pandas)<br/>Sphere/shaft fit, split stem meshes, 95% kit set-cover"]:::core
  end

  subgraph DATA["Data & Storage Layer (Local Disk)"]
    direction TB
    SQLITE["Tracking & Plan Ledger<br/>SQLite WAL (node:sqlite) / schema.postgres.sql<br/>Tables: preop_simulations, implant_events"]:::data
    FILES["Precomputed & Catalog Store<br/>data/*.csv & data/precomputed/*.stl, *.json, *.png<br/>30-size synthetic catalog, hospital usage, X-rays"]:::data
  end

  subgraph EXT["External AI Services (Optional via .env)"]
    direction TB
    HF["Hugging Face Router<br/>google/medgemma-4b-it, BioMistral-7B<br/>Medical clinical reasoning"]:::external
    GROQ["Groq Cloud LPU<br/>Llama 3.3 70B / Qwen3.8-27B<br/>Low-latency surgical telemetry Q&A"]:::external
    GEMINI["Google Gemini API<br/>gemini-2.5-flash<br/>Multimodal & checklist fallback"]:::external
  end

  %% Connections
  UI -->|"Lazy-loads 3D scene & renders meshes [In-Memory / Props]"| VIEW3D
  UI -->|"Probes /api/health (1.2s); routes API calls [HTTP / REST / JSON]"| GW
  UI -->|"Falls back when /api/health unreachable [In-Memory / JS]"| LOCAL

  GW -->|"Forwards STL & simulation payloads [HTTP / REST / JSON & Multipart]"| FASTAPI
  GW -->|"Reads & writes plans and events [In-Process / SQL]"| SQLITE
  GW -->|"Dispatches copilot prompt + state snapshot [In-Process / JS]"| COPILOT

  FASTAPI -->|"Invokes morphometry, simulation & kit math [In-Process / Python]"| ENGINE
  ENGINE -->|"Reads catalog CSV, usage CSV & STL/JSON [File I/O / Disk]"| FILES

  COPILOT -->|"POST /v1/chat/completions [HTTPS / REST / JSON]"| HF
  COPILOT -->|"POST /openai/v1/chat/completions [HTTPS / REST / JSON]"| GROQ
  COPILOT -->|"POST /v1beta/models/gemini-2.5-flash [HTTPS / REST / JSON]"| GEMINI
```

### Legend
- **Blue (`Client Layer`)**: Browser-executed React UI, lazy-loaded Three.js WebGL viewport, and offline JS compute engine.
- **Teal (`Edge / API Gateway`)**: Node.js Express server (`backend/src/server.js`) handling HTTP ingress, multipart uploads, QR codes, and LLM routing.
- **Green (`Core Application Services`)**: Python FastAPI microservice (`core/api.py`) and scientific geometry/optimization modules (`core/*.py`).
- **Amber (`Data & Storage Layer`)**: SQLite WAL database (`data/tracking.db`) and filesystem datasets (`data/`).
- **Dashed Slate (`External Services`)**: Optional third-party LLM providers configured via `.env`; automatically bypassed by deterministic surgical rules if unconfigured.

---

## 4. Core Request Lifecycle — 3D Simulation & Plan Verification

The following sequence traces the primary clinical workflow: loading or uploading a femur case, running real-time 3D implant fit simulation (with split `stem_body`, `neck_trunnion`, `femoral_head` meshes), and saving the surgeon-approved plan.

```mermaid
sequenceDiagram
  autonumber
  actor Surgeon
  participant SPA as React SPA (App.tsx)
  participant Local as localCompute.ts (Fallback)
  participant GW as Express Gateway (:4000)
  participant Py as FastAPI Geometry (:8001)
  participant Core as core/simulate.py (Trimesh/SciPy)
  participant DB as SQLite WAL (tracking.db)

  Surgeon->>SPA: Selects case or drops .stl mesh & adjusts sliders (VV, Anteversion, Seating)
  SPA->>SPA: Debounces slider input (110 ms)

  alt Live API Mode (/api/health == ok)
    SPA->>GW: POST /api/simulations/run {case_id | stl_base64, size_id, angles, offsets}
    GW->>Py: POST /simulate (proxyJson)
    Py->>Py: Validate SimulateRequest (Pydantic) & lookup size_id in implant_catalog.csv
    alt Missing case_id/stl_base64 or invalid size_id
      Py-->>GW: HTTP 400 / 404 {detail}
      GW-->>SPA: Propagates HTTP error -> Friendly InfoBanner
    else Valid request
      Py->>Core: simulate_implant_fit(mesh, measurements, catalog_row, params)
      Core->>Core: Build split stem_parts, transform to patient frame, query cKDTree outer wall
      Core-->>Py: SimulationResult (status, clearances, stem_vertices, stem_parts)
      Py-->>GW: HTTP 200 {simulation}
      GW-->>SPA: JSON {simulation}
    end
  else Static Pages Mode (Backend unreachable)
    SPA->>Local: simulateImplantFitLocal(mesh, measurements, catalogRow, params)
    Local-->>SPA: SimulationResult (split stem_parts + radial clearance)
  end

  SPA->>Surgeon: Renders 3D Exploded View, Clearance Heatmap & Fit Status Banner

  Surgeon->>SPA: Clicks "Verify & save pre-op plan"
  alt Live API Mode
    SPA->>GW: POST /api/simulations/save {case_id, implant_size_id, clearances, surgeon_approved}
    GW->>DB: INSERT INTO preop_simulations (...)
    DB-->>GW: Row ID & timestamp
    GW-->>SPA: JSON {saved, history}
  else Static Pages Mode
    SPA->>Local: saveStaticSimulation(record) -> browser localStorage
  end
  SPA-->>Surgeon: Shows Toast ("Pre-op plan saved") & updates saved history
```

---

## 5. Security, Scalability & Bottleneck Notes

- **Authentication, Upload Limits & Key Hygiene**:
  - Currently, the workstation operates as a single-tenant local/demo tool without user authentication or per-IP rate limiting on `/api/*`. Production hospital deployment should place Express behind an OIDC/SSO reverse proxy (e.g., Nginx/Envoy with JWT validation) and add `express-rate-limit` on `/api/ai/copilot` and `/api/cases/upload-stl`.
  - Multipart `.stl` uploads are bounded at `25 MB` in memory (`multer.memoryStorage()`), and LLM API keys (`HF_TOKEN`, `GROQ_API_KEY`, `GEMINI_API_KEY`) are read strictly from server-side environment variables and never exposed to the browser bundle.
- **Caching, Indexing & Database Readiness**:
  - SQLite runs in `WAL` journal mode (`PRAGMA journal_mode = WAL;`) with composite indexes on `(case_id, created_at DESC)` and `(hospital, timestamp DESC)` in both `backend/src/db.js` and `backend/schema.postgres.sql`.
  - In `core/api.py`, `implant_catalog.csv`, `hospital_usage.csv`, and STL files are parsed from disk on each `/simulate` or `/kits/optimize` request; caching the parsed DataFrames and pre-built `cKDTree` per `case_id` in memory (`functools.lru_cache`) would eliminate redundant I/O under concurrent load.
- **Frontend Bundle & Compute Bottlenecks**:
  - `SurgicalViewport3D` (Three.js + `@react-three/fiber` + `@react-three/drei`) is code-split via `React.lazy` into a separate `~196 kB` chunk (`~62 kB` gzipped) so the initial landing page loads quickly.
  - In Static Pages Mode, `simulateImplantFitLocal` performs an $O(N \cdot M)$ nearest-neighbor scan on the main UI thread (subsampled by 2); moving that calculation to a Web Worker would keep 60 fps responsiveness on very dense (>50k vertex) user-uploaded STL meshes.
