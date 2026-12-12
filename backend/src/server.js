import fs from "node:fs";
import path from "node:path";

// Auto-load .env from project root or backend/ using Node's built-in loader (no extra dependency)
for (const envCandidate of [
  path.resolve(process.cwd(), ".env"),
  path.resolve(process.cwd(), "..", ".env"),
]) {
  if (fs.existsSync(envCandidate) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(envCandidate);
  }
}

import express from "express";
import cors from "cors";
import multer from "multer";
import QRCode from "qrcode";

import {
  getDbHealth,
  getUsedSizesForHospital,
  insertTrackingEvent,
  listSimulationPlans,
  listTrackingEvents,
  saveSimulationPlan,
} from "./db.js";
import { isApiKeyConfigured, MODEL_CATALOG, runSurgicalCopilot } from "./aiCopilot.js";
import { platformRouter } from "./platformRoutes.js";
import { seedIfEmpty, db as platformDb } from "./platformDb.js";
import { db as trackingDb } from "./db.js";
import { registerForBackup, scheduleBackup, backupEnabled } from "./cloudBackup.js";

const PORT = Number(process.env.PORT || 4000);
const GEOMETRY_URL = process.env.GEOMETRY_URL || "http://127.0.0.1:8001";
const PRECOMPUTED_DIR = path.resolve(process.cwd(), "..", "data", "precomputed");
const FRONTEND_DIST = path.resolve(process.cwd(), "..", "frontend", "dist");

const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

// CORS: allow the deployed frontend (FRONTEND_ORIGIN, comma-separated) or anything when unset (local dev)
const ORIGINS = (process.env.FRONTEND_ORIGIN || "").split(",").map((s) => s.trim()).filter(Boolean);
app.use(cors(ORIGINS.length ? { origin: ORIGINS } : undefined));
registerForBackup("platform.db", platformDb);
registerForBackup("tracking.db", trackingDb);
app.use((req, res, next) => {
  if (backupEnabled && req.method !== "GET") res.on("finish", () => res.statusCode < 400 && scheduleBackup());
  next();
});
app.use(express.json({ limit: "25mb" }));

if (seedIfEmpty()) console.log("Platform database seeded with synthetic demo organisations and kits.");
app.use("/api/v1", platformRouter());

// Serve precomputed AP/Lateral preview images cleanly
app.use("/api/precomputed-media", express.static(PRECOMPUTED_DIR));

async function proxyJson(url, options = {}) {
  const resp = await fetch(url, options);
  const text = await resp.text();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = { raw: text };
  }
  if (!resp.ok) {
    const err = new Error(parsed.detail || `Upstream ${resp.status}`);
    err.status = resp.status;
    throw err;
  }
  return parsed;
}

// Root message for the API-only deploy (Render). When the built frontend is bundled, it serves "/" instead.
if (!fs.existsSync(FRONTEND_DIST)) app.get("/", (_req, res) => {
  res.json({
    service: "OrthoPlan API",
    status: "ok",
    note: "This is the backend only. Open the website on its frontend address. Health check: /api/health",
  });
});

app.get("/api/health", async (_req, res) => {
  let geometryHealth = { status: "unreachable" };
  try {
    geometryHealth = await proxyJson(`${GEOMETRY_URL}/health`);
  } catch (err) {
    geometryHealth = { status: "error", detail: err.message };
  }
  res.json({
    gateway: "ok",
    node_version: process.version,
    geometry_service: geometryHealth,
    database: getDbHealth(),
    ai_models: MODEL_CATALOG.map((m) => ({
      ...m,
      configured: isApiKeyConfigured(m.envVar),
    })),
  });
});

app.get("/api/cases", async (_req, res, next) => {
  try {
    res.json(await proxyJson(`${GEOMETRY_URL}/cases`));
  } catch (err) {
    next(err);
  }
});

app.get("/api/cases/:caseId/bundle", async (req, res, next) => {
  try {
    const bundle = await proxyJson(`${GEOMETRY_URL}/cases/${encodeURIComponent(req.params.caseId)}/bundle`);
    res.json({
      ...bundle,
      saved_simulations: listSimulationPlans(req.params.caseId, 10),
    });
  } catch (err) {
    next(err);
  }
});

app.post("/api/cases/upload-stl", upload.single("file"), async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No STL file uploaded." });
    }
    const form = new FormData();
    form.append("file", new Blob([req.file.buffer]), req.file.originalname || "upload.stl");
    const resp = await fetch(`${GEOMETRY_URL}/upload-stl`, { method: "POST", body: form });
    const data = await resp.json();
    if (!resp.ok) return res.status(resp.status).json(data);
    res.json({ ...data, saved_simulations: [] });
  } catch (err) {
    next(err);
  }
});

app.get("/api/catalog", async (_req, res, next) => {
  try {
    res.json(await proxyJson(`${GEOMETRY_URL}/catalog`));
  } catch (err) {
    next(err);
  }
});

app.post("/api/simulations/run", async (req, res, next) => {
  try {
    const data = await proxyJson(`${GEOMETRY_URL}/simulate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(req.body),
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

app.post("/api/simulations/save", (req, res) => {
  const saved = saveSimulationPlan(req.body);
  res.json({ saved, history: listSimulationPlans(req.body.case_id, 10) });
});

app.get("/api/simulations", (req, res) => {
  res.json({ simulations: listSimulationPlans(req.query.case_id || null, 20) });
});

app.get("/api/hospitals", async (_req, res, next) => {
  try {
    res.json(await proxyJson(`${GEOMETRY_URL}/hospitals`));
  } catch (err) {
    next(err);
  }
});

app.post("/api/kits/optimize", async (req, res, next) => {
  try {
    const { hospital, target_coverage = 0.95, margin = 1, include_live_events = false } = req.body || {};
    const extra_used_sizes = include_live_events ? getUsedSizesForHospital(hospital) : [];
    const data = await proxyJson(`${GEOMETRY_URL}/kits/optimize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hospital, target_coverage, margin, extra_used_sizes }),
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

app.get("/api/tracking/events", (req, res) => {
  res.json({ events: listTrackingEvents(req.query.hospital || null, 100) });
});

app.post("/api/tracking/events", (req, res, next) => {
  try {
    const created = insertTrackingEvent(req.body);
    res.status(201).json({ event: created });
  } catch (err) {
    err.status = 400;
    next(err);
  }
});

app.post("/api/tracking/qr", async (req, res, next) => {
  try {
    const payload = { schema_version: "1.0", ...(req.body || {}) };
    const dataUrl = await QRCode.toDataURL(JSON.stringify(payload), {
      width: 240,
      margin: 2,
      color: { dark: "#090D16", light: "#FFFFFF" },
    });
    res.json({ qr_data_url: dataUrl, payload });
  } catch (err) {
    next(err);
  }
});

app.get("/api/ai/models", (_req, res) => {
  res.json({
    models: MODEL_CATALOG.map((m) => ({
      ...m,
      configured: isApiKeyConfigured(m.envVar),
    })),
  });
});

app.post("/api/ai/copilot", async (req, res, next) => {
  try {
    const { model = "medgemma", message, history = [], contextSnapshot = {} } = req.body || {};
    if (!message || !String(message).trim()) {
      return res.status(400).json({ error: "Message is required." });
    }
    const result = await runSurgicalCopilot({
      model,
      message: String(message),
      history,
      contextSnapshot,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// Serve built Vite frontend if present
if (fs.existsSync(FRONTEND_DIST)) {
  app.use(express.static(FRONTEND_DIST));
  app.get("*", (req, res, next) => {
    if (req.path.startsWith("/api")) return next();
    res.sendFile(path.join(FRONTEND_DIST, "index.html"));
  });
}

app.use((err, _req, res, _next) => {
  const status = err.status || 500;
  res.status(status).json({ error: err.message || "Internal server error" });
});

app.listen(PORT, () => {
  console.log(`Node.js API Gateway listening on http://127.0.0.1:${PORT} (Geometry RPC: ${GEOMETRY_URL})`);
});

