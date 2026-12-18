// X-ray -> 3D for a patient case, using the OrthoPlan model service on our own server (deploy/model-service).
// The case's two films (front + side) and the surgeon's marks are sent to the service; the returned STL files
// are stored in case_files and the measurements/landmarks on the case (imaging.recon). Runs as a background job
// so a slow free server cannot time out the web request; the page polls the job status.
// Both films are always required: one X-ray cannot give a 3D shape.
import { db, httpError } from "./platformDb.js";
import { getPatientCase } from "./patientCases.js";
import { runtime } from "./supabaseSync.js";

db.exec(`
CREATE TABLE IF NOT EXISTS case_files (
  case_id TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, data BLOB NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY (case_id, name));
`);

// Model service address: MODEL_SERVICE_URL/KEY if set (local run), else the address the Mac published in Supabase.
const SPACE_URL = () => (process.env.MODEL_SERVICE_URL || process.env.HF_SPACE_URL || runtime.modelUrl || "").replace(/\/+$/, "");
const SPACE_KEY = () => (process.env.MODEL_SERVICE_URL || process.env.HF_SPACE_URL ? process.env.MODEL_SERVICE_KEY || process.env.HF_SPACE_KEY || "" : runtime.modelKey);
const now = () => new Date().toISOString();
const jobs = new Map(); // case id -> { state, step, started_at, error }

export function reconstructionConfigured() {
  return Boolean(SPACE_URL());
}

function dataUrlToBlob(dataUrl) {
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(dataUrl || "");
  if (!m) throw httpError(400, "Upload the X-ray image files themselves (demo images cannot be sent).");
  const buf = m[2] ? Buffer.from(m[3], "base64") : Buffer.from(decodeURIComponent(m[3]));
  return new Blob([buf], { type: m[1] || "image/jpeg" });
}

const circle = (c) => (Array.isArray(c) && c.length === 3 && c.every(Number.isFinite) && c[2] > 2 ? c.join(",") : null);
const point = (p) => (Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) ? p.join(",") : null);

/** What to ask the service for, from the case and the marks (all in pixels of the stored images). */
function plan(c, body) {
  const marks = body.marks || {};
  const side = body.side === "right" || body.side === "left" ? body.side : c.side === "right" ? "right" : "left";
  const spacing = { ap_mm_px: Number(body.ap_mm_px) || "", lat_mm_px: Number(body.lat_mm_px) || "" };
  if (c.anatomy === "knee") {
    const m = { ap_joint: point(marks.ap_joint), lat_joint: point(marks.lat_joint) };
    if (!m.ap_joint || !m.lat_joint) throw httpError(400, "Mark the joint-line centre on both films.");
    const cond = Array.isArray(marks.ap_condyles) && marks.ap_condyles.length === 2 ? marks.ap_condyles.flat() : null;
    if (cond && cond.length === 4 && cond.every(Number.isFinite)) m.ap_condyles = cond.join(",");
    else if (!spacing.ap_mm_px) throw httpError(400, "Mark the two condyle edges on the front film (for scale), or give the pixel spacing.");
    return [{ kind: "knee", side, marks: m, ...spacing }];
  }
  if (c.anatomy === "hip" && marks.one_hip) {
    const h = circle(marks.ap_head), lt = circle(marks.lat_head);
    if (!h || !lt) throw httpError(400, "Mark the femoral head on the front film and on the side film.");
    // films show one hip only: the pelvis model needs both hips, so only the femur is built
    return [{ kind: "femur", side, marks: { ap_head: h, lat_head: lt }, ...spacing }];
  }
  if (c.anatomy === "hip") {
    const r = circle(marks.ap_head_right), l = circle(marks.ap_head_left), lt = circle(marks.lat_head);
    if (!r || !l || !lt) throw httpError(400, "Mark both femoral heads on the front film and the head on the side film.");
    return [
      { kind: "femur", side, marks: { ap_head: side === "right" ? r : l, lat_head: lt }, ...spacing },
      { kind: "pelvis", side, marks: { ap_head_right: r, ap_head_left: l, lat_head: lt }, ...spacing },
    ];
  }
  throw httpError(400, "Set the joint (hip or knee) on the case first.");
}

async function callSpace(c, req, prefix) {
  const fd = new FormData();
  fd.set("kind", req.kind);
  fd.set("side", req.side);
  fd.set("case_id", prefix);
  fd.set("marks", JSON.stringify(req.marks));
  fd.set("ap_mm_px", String(req.ap_mm_px || ""));
  fd.set("lat_mm_px", String(req.lat_mm_px || ""));
  fd.set("ap", dataUrlToBlob(c.imaging.ap?.dataUrl), "ap.jpg");
  fd.set("lat", dataUrlToBlob(c.imaging.lat?.dataUrl), "lat.jpg");
  const headers = {};
  if (SPACE_KEY()) headers["x-api-key"] = SPACE_KEY();
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 10 * 60 * 1000);
  try {
    const r = await fetch(`${SPACE_URL()}/reconstruct`, { method: "POST", body: fd, headers, signal: ctl.signal });
    const text = await r.text();
    let j = null;
    try { j = JSON.parse(text); } catch { /* not JSON */ }
    if (!r.ok) throw new Error(j?.detail || `3D service error ${r.status}${r.status === 503 ? " (it may be starting up; try again in a minute)" : ""}`);
    return j;
  } catch (e) {
    if (e.name === "AbortError") throw new Error("The 3D service took too long. Try again.");
    if (e.cause?.code === "ECONNREFUSED" || /fetch failed/.test(String(e.message))) throw new Error("Could not reach the 3D service. It may be asleep; try again in a minute.");
    throw e;
  } finally {
    clearTimeout(t);
  }
}

function saveResult(c, results, extra = {}) {
  const ins = db.prepare(`INSERT OR REPLACE INTO case_files (case_id, name, mime, data, created_at) VALUES (?,?,?,?,?)`);
  db.prepare(`DELETE FROM case_files WHERE case_id = ?`).run(c.id);
  const recon = { made_at: now(), source: "this patient's front + side X-rays", ...extra };
  for (const res of results) {
    for (const [name, b64] of Object.entries(res.files || {})) ins.run(c.id, name, "model/stl", Buffer.from(b64, "base64"), now());
    recon[res.kind] = { case_id: res.case_id, meta: res.meta, files: Object.keys(res.files || {}), seconds: res.seconds };
  }
  const cur = getPatientCaseRaw(c.id);
  const imaging = { ...(JSON.parse(cur.imaging_json || "{}")), recon };
  db.prepare(`UPDATE patient_cases SET imaging_json = ?, updated_at = ? WHERE id = ?`).run(JSON.stringify(imaging), now(), c.id);
}

const getPatientCaseRaw = (id) => db.prepare(`SELECT imaging_json FROM patient_cases WHERE id = ?`).get(id);

/** Ask the model service what one X-ray shows (hip or knee, front or side). Nothing is stored. */
export async function detectXray(dataUrl) {
  if (!reconstructionConfigured()) throw httpError(503, "The X-ray service is not connected (MODEL_SERVICE_URL is not set on the server).");
  const fd = new FormData();
  fd.set("image", dataUrlToBlob(dataUrl), "film.jpg");
  const headers = {};
  if (SPACE_KEY()) headers["x-api-key"] = SPACE_KEY();
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 60 * 1000);
  try {
    const r = await fetch(`${SPACE_URL()}/classify`, { method: "POST", body: fd, headers, signal: ctl.signal });
    const text = await r.text();
    let j = null;
    try {
      j = JSON.parse(text);
    } catch {
      /* not JSON */
    }
    if (!r.ok) throw httpError(r.status === 401 ? 502 : r.status >= 500 ? 502 : r.status, j?.detail || "The X-ray check failed.");
    return j;
  } catch (e) {
    if (e.name === "AbortError") throw httpError(504, "The X-ray check took too long.");
    if (e.status) throw e;
    throw httpError(502, "Could not reach the X-ray service.");
  } finally {
    clearTimeout(t);
  }
}

// Typical seconds per model on the service, updated from real runs (so the progress bar learns this server's speed).
const EST = { knee: 8, femur: 20, pelvis: 45 };
const learn = (kind, sec) => { EST[kind] = Math.round((EST[kind] * 2 + sec) / 3 * 10) / 10; };

export function startReconstruction(user, id, body = {}) {
  if (user.role !== "surgeon") throw httpError(403, "Only the surgeon can build the 3D model.");
  if (!reconstructionConfigured()) throw httpError(503, "The 3D service is not connected yet (MODEL_SERVICE_URL is not set on the server).");
  const c = getPatientCase(user, id);
  if (!c.imaging?.ap?.dataUrl || !c.imaging?.lat?.dataUrl) throw httpError(400, "Add both X-rays first: a front (AP) and a side (lateral) view.");
  const reqs = plan(c, body);
  const oneHip = c.anatomy === "hip" && !!body.marks?.one_hip;
  const cur = jobs.get(id);
  if (cur?.state === "running") throw httpError(409, "3D is already being built for this case.");
  const job = {
    state: "running", step: reqs[0].kind, steps: reqs.map((r) => r.kind), started_at: now(), step_started_at: now(), error: null,
    done: [], estimates: Object.fromEntries(reqs.map((r) => [r.kind, EST[r.kind] || 20])),
  };
  jobs.set(id, job);
  (async () => {
    try {
      const out = [];
      for (const r of reqs) {
        job.step = r.kind;
        job.step_started_at = now();
        const t0 = Date.now();
        out.push(await callSpace(c, r, `${c.id.toLowerCase()}_${r.kind}`));
        const sec = (Date.now() - t0) / 1000;
        job.done.push({ kind: r.kind, seconds: Math.round(sec * 10) / 10 });
        learn(r.kind, sec);
      }
      job.step = "save";
      job.step_started_at = now();
      saveResult(c, out, { one_hip: oneHip });
      job.state = "done";
      job.finished_at = now();
    } catch (e) {
      job.state = "error";
      job.error = String(e.message || e).slice(0, 400);
      job.finished_at = now();
    }
  })();
  return { job };
}

export function reconstructionStatus(user, id) {
  const c = getPatientCase(user, id);
  return { job: jobs.get(id) || null, recon: c.imaging?.recon || null, configured: reconstructionConfigured(), server_time: now() };
}

export function getCaseFile(user, id, name) {
  getPatientCase(user, id); // access check (same hospital)
  const f = db.prepare(`SELECT mime, data FROM case_files WHERE case_id = ? AND name = ?`).get(id, name);
  if (!f) throw httpError(404, "File not found.");
  return f;
}

export function deleteCaseFiles(id) {
  db.prepare(`DELETE FROM case_files WHERE case_id = ?`).run(id);
}
