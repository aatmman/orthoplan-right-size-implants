// Patient cases: history -> AI analysis -> X-rays -> plan. Scoped to the surgeon's own hospital.
// Images are kept as small data URLs (the browser downsizes them first); fine for a prototype.
// Patient reference should be an ID or initials, not a full name.
import { db, httpError, cancelKit, getKit } from "./platformDb.js";

db.exec(`
CREATE TABLE IF NOT EXISTS patient_cases (
  id TEXT PRIMARY KEY, org_id TEXT NOT NULL, surgeon_id TEXT NOT NULL, patient_ref TEXT NOT NULL,
  age INTEGER, sex TEXT NOT NULL DEFAULT '', side TEXT NOT NULL DEFAULT '', anatomy TEXT NOT NULL DEFAULT 'unknown',
  procedure TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'intake',
  history_text TEXT NOT NULL DEFAULT '', files_json TEXT NOT NULL DEFAULT '[]', analysis_json TEXT,
  imaging_json TEXT NOT NULL DEFAULT '{}', plan_json TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_pc_org ON patient_cases(org_id, updated_at);
`);
// kind: "patient" = full case (history -> AI review -> X-rays -> plan -> kit);
//       "study"   = quick 3D study (X-rays -> 3D -> implant fit), no history needed.
try { db.exec("ALTER TABLE patient_cases ADD COLUMN kind TEXT NOT NULL DEFAULT 'patient'"); } catch { /* already there */ }
const KINDS = ["patient", "study"];

const STATUSES = ["intake", "analysed", "imaging", "planned", "kit_requested"];
const now = () => new Date().toISOString();
const parse = (s, d) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };

function row(r) {
  if (!r) return null;
  return {
    id: r.id, patient_ref: r.patient_ref, age: r.age, sex: r.sex, side: r.side, anatomy: r.anatomy, procedure: r.procedure,
    status: r.status, history_text: r.history_text, files: parse(r.files_json, []), analysis: parse(r.analysis_json, null),
    imaging: parse(r.imaging_json, {}), plan: parse(r.plan_json, null), created_at: r.created_at, updated_at: r.updated_at,
    surgeon_id: r.surgeon_id, kind: r.kind || "patient",
  };
}

function guard(user) {
  if (!["surgeon", "hospital_ops"].includes(user.role)) throw httpError(403, "Patient cases are for hospital users.");
}

export function listPatientCases(user, kind = "patient") {
  guard(user);
  const k = KINDS.includes(kind) ? kind : "patient";
  return db.prepare(`SELECT * FROM patient_cases WHERE org_id = ? AND COALESCE(kind, 'patient') = ? ORDER BY updated_at DESC LIMIT 200`).all(user.org_id, k)
    .map(row).map(({ history_text, imaging, ...r }) => ({ ...r, has_ap: !!imaging.ap, has_lat: !!imaging.lat, scan_modality: imaging.recon?.scan_modality || null }));
}

export function getPatientCase(user, id) {
  guard(user);
  const r = row(db.prepare(`SELECT * FROM patient_cases WHERE id = ? AND org_id = ?`).get(id, user.org_id));
  if (!r) throw httpError(404, "Case not found.");
  return r;
}

export function createPatientCase(user, body = {}) {
  if (user.role !== "surgeon") throw httpError(403, "Only surgeons create patient cases.");
  const kind = body.kind === "study" ? "study" : "patient";
  const ref = String(body.patient_ref || "").trim() || (kind === "study" ? `3D study ${new Date().toISOString().slice(0, 10)}` : "");
  if (!ref) throw httpError(400, "Add a patient ID or initials.");
  const n = db.prepare(`SELECT MAX(CAST(SUBSTR(id, 4) AS INTEGER)) AS m FROM patient_cases`).get().m;
  const id = `PC-${Math.max(1000, n || 0) + 1}`;
  const t = now();
  db.prepare(`INSERT INTO patient_cases (id, org_id, surgeon_id, patient_ref, age, sex, side, anatomy, history_text, files_json, created_at, updated_at, kind)
              VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(id, user.org_id, user.id, ref.slice(0, 40), Number(body.age) || null, String(body.sex || ""), String(body.side || ""),
      String(body.anatomy || "unknown"), String(body.history_text || "").slice(0, 60000), JSON.stringify(body.files || []), t, t, kind);
  return getPatientCase(user, id);
}

export function updatePatientCase(user, id, patch = {}) {
  const cur = getPatientCase(user, id);
  if (patch.patient_ref !== undefined && !String(patch.patient_ref).trim()) throw httpError(400, "Add a patient ID or initials.");
  if (patch.patient_ref !== undefined) patch.patient_ref = String(patch.patient_ref).trim().slice(0, 40);
  if (patch.age !== undefined && patch.age !== null && patch.age !== "" && (Number(patch.age) < 1 || Number(patch.age) > 120)) throw httpError(400, "Age must be between 1 and 120.");
  if (patch.anatomy !== undefined && !["hip", "knee", "unknown"].includes(String(patch.anatomy))) throw httpError(400, "Joint must be hip or knee.");
  const next = { ...cur };
  for (const k of ["patient_ref", "sex", "side", "anatomy", "procedure", "history_text"]) if (patch[k] !== undefined) next[k] = String(patch[k]);
  if (patch.age !== undefined) next.age = Number(patch.age) || null;
  if (patch.files !== undefined) next.files = patch.files;
  if (patch.analysis !== undefined) next.analysis = patch.analysis;
  if (patch.imaging !== undefined) next.imaging = { ...cur.imaging, ...patch.imaging };
  if (patch.plan !== undefined) next.plan = { ...(cur.plan || {}), ...patch.plan };
  if (patch.status !== undefined && STATUSES.includes(patch.status)) next.status = patch.status;
  // a quick 3D study can be turned into a full patient case (not the other way: that would hide a patient)
  if (patch.kind === "patient") next.kind = "patient";
  const size = JSON.stringify(next.imaging).length;
  if (size > 8_000_000) throw httpError(413, "X-ray images are too large. Use smaller files.");
  db.prepare(`UPDATE patient_cases SET patient_ref=?, age=?, sex=?, side=?, anatomy=?, procedure=?, status=?, history_text=?, files_json=?,
              analysis_json=?, imaging_json=?, plan_json=?, updated_at=?, kind=? WHERE id=? AND org_id=?`)
    .run(next.patient_ref, next.age, next.sex, next.side, next.anatomy, next.procedure, next.status, next.history_text,
      JSON.stringify(next.files || []), next.analysis ? JSON.stringify(next.analysis) : null, JSON.stringify(next.imaging || {}),
      next.plan ? JSON.stringify(next.plan) : null, now(), next.kind || "patient", id, user.org_id);
  return getPatientCase(user, id);
}

/** Open tracked kit for this case, if any (so it can be cancelled with the request or the case). */
function openKitOf(user, c) {
  const kid = c.plan?.kit_request?.kit_id;
  if (!kid) return null;
  try {
    const k = getKit(user, kid);
    return ["requested", "accepted", "packed"].includes(k.status) ? k : null;
  } catch { return null; }
}

export function cancelKitRequest(user, id) {
  if (user.role !== "surgeon") throw httpError(403, "Only the surgeon can cancel the kit request.");
  const c = getPatientCase(user, id);
  const req = c.plan?.kit_request;
  if (!req) throw httpError(400, "No kit request on this case.");
  if (req.kit_id) {
    let k = null;
    try { k = getKit(user, req.kit_id); } catch { /* gone */ }
    if (k && !["requested", "accepted", "packed", "cancelled"].includes(k.status)) throw httpError(409, `Kit ${k.id} is already ${k.status}; it can no longer be cancelled here.`);
    if (k && k.status !== "cancelled") cancelKit(user, k.id);
  }
  const plan = { ...(c.plan || {}) };
  delete plan.kit_request;
  db.prepare(`UPDATE patient_cases SET plan_json=?, status=?, updated_at=? WHERE id=? AND org_id=?`).run(JSON.stringify(plan), "planned", now(), id, user.org_id);
  return getPatientCase(user, id);
}

export function deletePatientCase(user, id) {
  if (user.role !== "surgeon") throw httpError(403, "Only the surgeon can delete a case.");
  const c = getPatientCase(user, id);
  const kid = c.plan?.kit_request?.kit_id;
  if (kid) {
    let k = null;
    try { k = getKit(user, kid); } catch { /* gone */ }
    if (k && !["requested", "accepted", "packed", "cancelled", "closed", "reconciled"].includes(k.status)) throw httpError(409, `Kit ${k.id} is ${k.status}. Finish or return it before deleting this case.`);
    if (openKitOf(user, c)) cancelKit(user, kid);
  }
  db.prepare(`DELETE FROM patient_cases WHERE id=? AND org_id=?`).run(id, user.org_id);
  return { ok: true };
}
