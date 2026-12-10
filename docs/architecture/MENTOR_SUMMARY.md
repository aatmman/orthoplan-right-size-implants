# Mentor Review — OrthoPlan Architecture Package

Hi [Mentor Name],

I've put together the complete system architecture documentation for **OrthoPlan — Right-Size Implant Kits** under `/docs/architecture/` and would love your quick feedback on it.

### Highlights
- **Dual-Mode 3-Tier Architecture**: React 18 + Three.js (`@react-three/fiber`) SPA → Node.js Express API Gateway (`backend/src/server.js`) → Python FastAPI Geometry & Optimization Microservice (`core/api.py` wrapping `trimesh`, `scipy.spatial.cKDTree`, and `pandas`).
- **Zero-Backend Static Fallback**: Automatically falls back to `localCompute.ts` + `localStorage` when `/api/health` is unreachable so the entire 3D simulator and kit planner run on GitHub Pages.
- **Split-Part 3D Implant Pipeline & Persistence**: `core/simulate.py` and `localCompute.ts` generate separate `stem_body`, `neck_trunnion`, and `femoral_head` meshes for exploded-view inspection, while SQLite WAL (`backend/src/db.js`) mirrors our PostgreSQL production schema (`backend/schema.postgres.sql`).
- **Cascading AI Copilot**: `backend/src/aiCopilot.js` routes live surgical telemetry across Hugging Face (`MedGemma 4B`), Groq (`Llama 3.3 70B` / `Qwen3.8-27B`), and Gemini `2.5 Flash`, with a deterministic surgical rules fallback when no keys are set.

### Files Included
- `docs/architecture/README.md` (C4 Level 1 & Level 2 Mermaid diagrams, core simulation sequence diagram, and security/scalability notes)
- `docs/architecture/ADR-001-tech-stack.md` (Architecture Decision Record for the polyglot stack & static fallback)
- `docs/architecture/system-architecture.drawio` (Editable C4 Level 2 diagram for diagrams.net)

### Specific Feedback I'd Appreciate
1. Does the boundary split between the Node.js BFF gateway and Python FastAPI geometry service look clean for a production hospital rollout?
2. Are there any caching or auth/rate-limiting patterns you'd prioritize first before moving from SQLite WAL to PostgreSQL?

Thanks!
