# ADR-001: Hybrid React/Three.js + Node.js Gateway + Python Geometry Microservice & Static Fallback

- **Status:** Accepted
- **Date:** 2026-12-10
- **Scope:** Full-stack architecture for *OrthoPlan — Right-Size Implant Kits*

---

## Context

OrthoPlan solves two tightly coupled problems in hip arthroplasty:
1. **Interactive 3D Pre-Operative Planning:** Surgeons need a responsive browser-based 3D viewport to inspect femoral anatomy, manipulate stem alignment (varus/valgus, anteversion, seating depth, osteotomy height), view exploded implant components, and detect cortical breach risks in real time.
2. **Scientific Mesh Processing & Hospital Kit Optimization:** Computing least-squares sphere fits, diaphyseal shaft axes, radial cortical clearances (`cKDTree`), and ≥95%-coverage hospital implant tray sets requires mature scientific Python libraries (`trimesh`, `scipy`, `numpy`, `pandas`)—while the demo also needs to run **100% statically on GitHub Pages** with zero server setup.

---

## Decision

We adopted a **3-tier polyglot architecture** paired with a **client-side TypeScript fallback**:

1. **Frontend (`React 18` + `TypeScript` + `Vite` + `Tailwind 3` + `@react-three/fiber` / `Three.js`)**:
   - Chosen for declarative WebGL scene management (split-part exploded views, clipping planes, vertex-colored clearance heatmaps, HTML callouts) and strict compile-time typing (`types.ts`) shared across API and static modes.
2. **API Gateway (`Node.js` + `Express 4.21` + `node:sqlite`)**:
   - Chosen as a lightweight BFF (Backend-for-Frontend) on port `4000` to handle multipart STL uploads (`multer`), serve precomputed X-ray media, generate sterile tray QR codes (`qrcode`), persist plans/events in SQLite WAL, and orchestrate the 3-provider AI Copilot (`HF_TOKEN`, `GROQ_API_KEY`, `GEMINI_API_KEY`) without exposing credentials to the browser.
3. **Geometry & Optimization Service (`Python` + `FastAPI` + `Trimesh` + `SciPy` + `Pandas`)**:
   - Chosen because Python's `trimesh` and `scipy.spatial.cKDTree` provide battle-tested, vectorized 3D mesh loading and nearest-neighbor cortical wall queries that would be brittle to maintain solely in Node.js.
4. **Dual-Mode Storage (`SQLite WAL` mirrored by `schema.postgres.sql` + `localStorage` fallback)**:
   - Local development uses Node's built-in `node:sqlite` (`DatabaseSync`) with zero external DB setup, while `backend/schema.postgres.sql` defines the exact PostgreSQL production target (`JSONB`, `TIMESTAMPTZ`, `BIGSERIAL`).
5. **Static Edge Mode (`apiClient.ts` + `localCompute.ts`)**:
   - When `/api/health` is unreachable (e.g., GitHub Pages), `localCompute.ts` mirrors the Python algorithms in TypeScript/Three.js so every screen—including STL upload, 3D exploded simulation, and kit optimization—works offline in the browser.

---

## Consequences & Trade-Offs

### Benefits
- **Zero-friction deployment & demoability:** Runs identically as a full-stack local workstation (`Node + FastAPI + SQLite`) or as a static GitHub Pages bundle (`.github/workflows/deploy-pages.yml`).
- **Best tool per domain:** WebGL rendering in React/Three.js, HTTP/AI orchestration in Node.js, and vectorized 3D geometry in Python/SciPy.
- **Clean upgrade path to production:** `backend/schema.postgres.sql` already mirrors `backend/src/db.js` tables and indexes.

### Limitations & Mitigations
- **Dual implementation maintenance:** Geometry logic exists in both `core/*.py` and `frontend/src/utils/localCompute.ts`. *Mitigation:* Keep `SimulationResult` and `FemurMeasurements` schemas strictly aligned via `types.ts` and validate Python logic with `pytest` in `/tests`.
- **Single-node SQLite & unauthenticated gateway:** `node:sqlite` and lack of auth are suited for local/prototype use, not multi-hospital production. *Mitigation:* Swap `db.js` to `pg` using `schema.postgres.sql` and place Express behind an OIDC/JWT gateway.
- **Main-thread fallback compute:** In static mode, dense STL clearance scans run on the UI thread. *Mitigation:* Subsample cortex vertices and debounce slider updates (`110 ms`), with an option to offload to a Web Worker if mesh density grows.
