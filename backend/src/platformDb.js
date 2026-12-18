// Platform database: organisations, users, implant units, kit requests and their lifecycle.
// SQLite (node:sqlite) working copy; Supabase Postgres holds the real data when configured (supabaseSync.js, supabase/schema.sql).
// All seeded organisations, people, prices and usage are SYNTHETIC demo data.
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { hashPassword } from "./auth.js";

const DATA_DIR = process.env.DATA_DIR || path.resolve(process.cwd(), "..", "data");
const DB_PATH = process.env.PLATFORM_DB || path.join(DATA_DIR, "platform.db");
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

export const db = new DatabaseSync(DB_PATH);
db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");

db.exec(`
CREATE TABLE IF NOT EXISTS organizations (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL CHECK (type IN ('hospital','distributor','manufacturer')),
  city TEXT NOT NULL DEFAULT '', region TEXT NOT NULL DEFAULT '', synthetic INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES organizations(id), name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE, role TEXT NOT NULL CHECK (role IN ('surgeon','hospital_ops','distributor_ops','manufacturer_ops')),
  title TEXT NOT NULL DEFAULT '', password_hash TEXT NOT NULL, created_at TEXT NOT NULL, last_login_at TEXT);
CREATE TABLE IF NOT EXISTS products (
  size_id INTEGER PRIMARY KEY, size_label TEXT NOT NULL, sku TEXT NOT NULL, system TEXT NOT NULL,
  unit_price_inr INTEGER NOT NULL, supply TEXT NOT NULL DEFAULT 'non_sterile', weight_g INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS units (
  id TEXT PRIMARY KEY, size_id INTEGER NOT NULL REFERENCES products(size_id), lot TEXT NOT NULL, serial TEXT NOT NULL,
  expiry TEXT NOT NULL, owner_org TEXT NOT NULL REFERENCES organizations(id), location_org TEXT NOT NULL REFERENCES organizations(id),
  status TEXT NOT NULL CHECK (status IN ('in_stock','in_kit','implanted','quarantined','missing')),
  reprocess_count INTEGER NOT NULL DEFAULT 0, last_moved_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_units_owner ON units(owner_org, status);
CREATE INDEX IF NOT EXISTS idx_units_lot ON units(lot);
CREATE TABLE IF NOT EXISTS kit_requests (
  id TEXT PRIMARY KEY, hospital_id TEXT NOT NULL REFERENCES organizations(id), distributor_id TEXT NOT NULL REFERENCES organizations(id),
  surgeon_id TEXT NOT NULL REFERENCES users(id), patient_ref TEXT NOT NULL, procedure TEXT NOT NULL, side TEXT NOT NULL,
  surgery_at TEXT NOT NULL, case_id TEXT, predicted_size INTEGER NOT NULL, confidence TEXT NOT NULL,
  sizes_json TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('requested','accepted','packed','dispatched','received','used','returned','reconciled','cancelled')),
  created_at TEXT NOT NULL, accepted_at TEXT, packed_at TEXT, dispatched_at TEXT, received_at TEXT, used_at TEXT,
  returned_at TEXT, reconciled_at TEXT, cancelled_at TEXT);
CREATE INDEX IF NOT EXISTS idx_kits_hospital ON kit_requests(hospital_id, surgery_at);
CREATE INDEX IF NOT EXISTS idx_kits_distributor ON kit_requests(distributor_id, surgery_at);
CREATE TABLE IF NOT EXISTS kit_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kit_id TEXT NOT NULL REFERENCES kit_requests(id), unit_id TEXT NOT NULL REFERENCES units(id),
  size_id INTEGER NOT NULL, state TEXT NOT NULL CHECK (state IN ('packed','received','missing_on_arrival','damaged','used','returned','missing_on_return')));
CREATE INDEX IF NOT EXISTS idx_items_kit ON kit_items(kit_id);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL, kit_id TEXT, unit_id TEXT, org_id TEXT, user_id TEXT,
  type TEXT NOT NULL, message TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_events_kit ON events(kit_id, ts);
CREATE TABLE IF NOT EXISTS invoices (
  id TEXT PRIMARY KEY, kit_id TEXT NOT NULL UNIQUE REFERENCES kit_requests(id), distributor_id TEXT NOT NULL, hospital_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('issued','approved','disputed')), subtotal INTEGER NOT NULL, gst INTEGER NOT NULL,
  total INTEGER NOT NULL, lines_json TEXT NOT NULL, created_at TEXT NOT NULL, approved_at TEXT, dispute_note TEXT);
CREATE TABLE IF NOT EXISTS recalls (
  id TEXT PRIMARY KEY, lot TEXT NOT NULL, reason TEXT NOT NULL, initiated_by TEXT NOT NULL, created_at TEXT NOT NULL,
  units_quarantined INTEGER NOT NULL, units_implanted INTEGER NOT NULL);
`);

try { db.exec("ALTER TABLE organizations ADD COLUMN region TEXT NOT NULL DEFAULT ''"); } catch { /* already there */ }

export const LATE_HOURS = 48;            // AORN: loaner sets in SPD >= 2 working days before surgery
export const REPROCESS_LIMIT = 10;       // demo policy threshold for non-sterile implants (configurable)
// Real Orthovasive product codes for SIGNATURE uncemented stem sizes 0-8 (brochure "Product Code" PDF).
const SIGNATURE_CODES = ["8903209017003", "8903209017010", "8903209017027", "8903209017034", "8903209017041", "8903209017058", "8903209017065", "8903209017072", "8903209017089"];
export const FULL_TRAY_UNITS = 9;        // full Orthovasive SIGNATURE tray: one of every size (0-8). Internal ids 1-9.
export const GST_RATE = 0.12;            // demo rate; check current GST schedule before real use

const iso = (d) => new Date(d).toISOString();
const nowIso = () => new Date().toISOString();
const one = (sql, ...p) => db.prepare(sql).get(...p);
const all = (sql, ...p) => db.prepare(sql).all(...p);
const run = (sql, ...p) => db.prepare(sql).run(...p);

export function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

function tx(fn) {
  db.exec("BEGIN");
  try {
    const r = fn();
    db.exec("COMMIT");
    return r;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

function logEvent({ at, kit_id = null, unit_id = null, user = null, type, message }) {
  run("INSERT INTO events (ts, kit_id, unit_id, org_id, user_id, type, message) VALUES (?,?,?,?,?,?,?)",
    at || nowIso(), kit_id, unit_id, user?.org_id || null, user?.id || null, type, message);
}

// ---------------------------------------------------------------- users
export function publicUser(u) {
  if (!u) return null;
  const org = one("SELECT * FROM organizations WHERE id = ?", u.org_id);
  return { id: u.id, name: u.name, email: u.email, role: u.role, title: u.title, org_id: u.org_id, org_name: org?.name, org_type: org?.type, last_login_at: u.last_login_at };
}
export const getUserById = (id) => one("SELECT * FROM users WHERE id = ?", id);
export const getUserByEmail = (email) => one("SELECT * FROM users WHERE lower(email) = lower(?)", String(email || "").trim());
export const touchLogin = (id) => run("UPDATE users SET last_login_at = ? WHERE id = ?", nowIso(), id);
export const listOrganizations = (type) => (type ? all("SELECT * FROM organizations WHERE type = ? ORDER BY name", type) : all("SELECT * FROM organizations ORDER BY type, name"));

const ROLE_FOR_ORG = { hospital: ["surgeon", "hospital_ops"], distributor: ["distributor_ops"], manufacturer: ["manufacturer_ops"] };

export function updateProfile(user, { name, title } = {}) {
  const n = String(name ?? user.name).trim();
  if (n.length < 2) throw httpError(400, "Enter your name.");
  run("UPDATE users SET name=?, title=? WHERE id=?", n.slice(0, 80), String(title ?? user.title ?? "").trim().slice(0, 80), user.id);
  return publicUser(getUserById(user.id));
}

export function createUser({ name, email, password, org_id, role, title = "" }) {
  const org = one("SELECT * FROM organizations WHERE id = ?", String(org_id ?? ""));
  if (!org) throw httpError(400, "Choose your organisation.");
  if (!ROLE_FOR_ORG[org.type].includes(role)) throw httpError(400, "That role does not exist for this organisation.");
  if (!name || String(name).trim().length < 2) throw httpError(400, "Enter your full name.");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(email || ""))) throw httpError(400, "Enter a valid email address.");
  if (String(password || "").length < 8) throw httpError(400, "Password must be at least 8 characters.");
  if (getUserByEmail(email)) throw httpError(409, "An account with this email already exists.");
  const id = `U${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  run("INSERT INTO users (id, org_id, name, email, role, title, password_hash, created_at) VALUES (?,?,?,?,?,?,?,?)",
    id, org.id, String(name).trim().slice(0, 80), String(email).trim().toLowerCase(), role, String(title ?? "").slice(0, 80), hashPassword(password), nowIso());
  return getUserById(id);
}

export function setPassword(userId, password) {
  if (String(password || "").length < 8) throw httpError(400, "Password must be at least 8 characters.");
  run("UPDATE users SET password_hash = ? WHERE id = ?", hashPassword(password), userId);
}

// ---------------------------------------------------------------- kit sizing
/** Right-size kit for one case: predicted size +/-1, widened to +/-2 when the prediction is low-confidence. */
export function recommendSizes(predicted, confidence) {
  const spread = confidence === "low" ? 2 : 1;
  const sizes = [];
  for (let s = predicted - spread; s <= predicted + spread; s++) if (s >= 1 && s <= FULL_TRAY_UNITS) sizes.push(s);
  return sizes;
}

// ---------------------------------------------------------------- scoping
function kitVisible(user, kit) {
  if (!kit) return false;
  if (user.role === "manufacturer_ops") return true;
  if (user.role === "distributor_ops") return kit.distributor_id === user.org_id;
  return kit.hospital_id === user.org_id;
}

function getKitRaw(id) {
  return one("SELECT * FROM kit_requests WHERE id = ?", id);
}

function decorateKit(k) {
  const items = all("SELECT state, COUNT(*) n FROM kit_items WHERE kit_id = ? GROUP BY state", k.id);
  const count = (s) => items.filter((i) => s.includes(i.state)).reduce((a, i) => a + i.n, 0);
  const hoursBefore = k.received_at ? (Date.parse(k.surgery_at) - Date.parse(k.received_at)) / 3600000 : null;
  const hospital = one("SELECT name FROM organizations WHERE id = ?", k.hospital_id);
  const distributor = one("SELECT name FROM organizations WHERE id = ?", k.distributor_id);
  const surgeon = one("SELECT name FROM users WHERE id = ?", k.surgeon_id);
  const inv = one("SELECT id, status, total FROM invoices WHERE kit_id = ?", k.id);
  return {
    ...k, sizes: JSON.parse(k.sizes_json), hospital_name: hospital?.name, distributor_name: distributor?.name, surgeon_name: surgeon?.name,
    units_total: items.reduce((a, i) => a + i.n, 0), units_used: count(["used"]),
    units_missing: count(["missing_on_arrival", "missing_on_return"]), units_damaged: count(["damaged"]),
    received_hours_before: hoursBefore === null ? null : Math.round(hoursBefore * 10) / 10,
    late: hoursBefore !== null && hoursBefore < LATE_HOURS,
    invoice: inv || null,
  };
}

export function listKits(user, { status, limit = 500 } = {}) {
  let where = "1=1";
  const p = [];
  if (user.role === "distributor_ops") { where = "distributor_id = ?"; p.push(user.org_id); }
  else if (user.role !== "manufacturer_ops") { where = "hospital_id = ?"; p.push(user.org_id); }
  if (status) { const st = String(status).split(","); where += ` AND status IN (${st.map(() => "?").join(",")})`; p.push(...st); }
  return all(`SELECT * FROM kit_requests WHERE ${where} ORDER BY surgery_at DESC LIMIT ${Math.max(1, Math.min(100000, Number(limit) || 500))}`, ...p).map(decorateKit);
}

export function getKit(user, id) {
  const k = getKitRaw(id);
  if (!kitVisible(user, k)) throw httpError(404, "Kit request not found.");
  const items = all(`SELECT i.id, i.unit_id, i.size_id, i.state, u.lot, u.serial, u.expiry, u.reprocess_count, p.size_label, p.unit_price_inr
                     FROM kit_items i JOIN units u ON u.id = i.unit_id JOIN products p ON p.size_id = i.size_id WHERE i.kit_id = ? ORDER BY i.size_id`, id);
  const events = all(`SELECT e.ts, e.type, e.message, u.name AS user_name, o.name AS org_name FROM events e
                      LEFT JOIN users u ON u.id = e.user_id LEFT JOIN organizations o ON o.id = e.org_id WHERE e.kit_id = ? ORDER BY e.ts, e.id`, id);
  const invoice = one("SELECT * FROM invoices WHERE kit_id = ?", id);
  return { ...decorateKit(k), items, events, invoice: invoice ? { ...invoice, lines: JSON.parse(invoice.lines_json) } : null };
}

function requireKit(user, id, allowedStatuses, roles) {
  const k = getKitRaw(id);
  if (!kitVisible(user, k)) throw httpError(404, "Kit request not found.");
  if (roles && !roles.includes(user.role)) throw httpError(403, "Your role cannot perform this action.");
  if (allowedStatuses && !allowedStatuses.includes(k.status)) throw httpError(409, `This kit is ${k.status}; that step is not available now.`);
  return k;
}

// ---------------------------------------------------------------- lifecycle
let kitSeq = null;
function nextKitId() {
  if (kitSeq === null) kitSeq = (one("SELECT COUNT(*) n FROM kit_requests").n || 0) + 1001;
  return `KR-${kitSeq++}`;
}

export function createKit(user, body, at) {
  if (user.role !== "surgeon") throw httpError(403, "Only surgeons can request a kit.");
  const predicted = Number(body.predicted_size);
  if (!Number.isInteger(predicted) || predicted < 1 || predicted > FULL_TRAY_UNITS) throw httpError(400, `Predicted size id must be 1–${FULL_TRAY_UNITS}.`);
  const confidence = ["high", "medium", "low"].includes(body.confidence) ? body.confidence : "medium";
  const dist = one("SELECT * FROM organizations WHERE id = ? AND type = 'distributor'", String(body.distributor_id ?? ""));
  if (!dist) throw httpError(400, "Choose a distributor.");
  if (!body.surgery_at || Number.isNaN(Date.parse(body.surgery_at))) throw httpError(400, "Enter the surgery date and time.");
  if (!body.patient_ref || String(body.patient_ref).trim().length < 3) throw httpError(400, "Enter a patient reference (hospital MRN or case number).");
  const sizes = Array.isArray(body.sizes) && body.sizes.length ? [...new Set(body.sizes.map(Number))].sort((a, b) => a - b) : recommendSizes(predicted, confidence);
  if (!sizes.every((s) => Number.isInteger(s) && s >= 1 && s <= FULL_TRAY_UNITS)) throw httpError(400, `Kit sizes must be size ids 1–${FULL_TRAY_UNITS}.`);
  const id = nextKitId();
  const created = at || nowIso();
  run(`INSERT INTO kit_requests (id, hospital_id, distributor_id, surgeon_id, patient_ref, procedure, side, surgery_at, case_id,
       predicted_size, confidence, sizes_json, notes, status, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?, 'requested', ?)`,
    id, user.org_id, dist.id, user.id, String(body.patient_ref).trim().slice(0, 60), String(body.procedure || "Primary total hip arthroplasty").slice(0, 120),
    body.side === "left" ? "left" : "right", iso(body.surgery_at), body.case_id ? String(body.case_id) : null, predicted, confidence,
    JSON.stringify(sizes), String(body.notes || "").slice(0, 2000), created);
  logEvent({ at: created, kit_id: id, user, type: "requested", message: `Requested sizes ${sizes.join(", ")} (predicted ${predicted}, ${confidence} confidence)` });
  return id;
}

export function acceptKit(user, id, at) {
  const k = requireKit(user, id, ["requested"], ["distributor_ops"]);
  run("UPDATE kit_requests SET status='accepted', accepted_at=? WHERE id=?", at || nowIso(), k.id);
  logEvent({ at, kit_id: k.id, user, type: "accepted", message: "Request accepted" });
}

/** Pick one unit per requested size: first-expiry-first, then fewest reprocess cycles; skips quarantined/over-limit units. */
export function packKit(user, id, at) {
  const k = requireKit(user, id, ["accepted"], ["distributor_ops"]);
  const sizes = JSON.parse(k.sizes_json);
  const today = (at || nowIso()).slice(0, 10);
  return tx(() => {
    const picked = [];
    for (const s of sizes) {
      const u = one(`SELECT * FROM units WHERE owner_org = ? AND location_org = ? AND status = 'in_stock' AND size_id = ?
                     AND expiry > ? AND reprocess_count < ? ORDER BY expiry, reprocess_count LIMIT 1`, k.distributor_id, k.distributor_id, s, today, REPROCESS_LIMIT);
      if (!u) throw httpError(409, `No usable unit of size ${s} in stock. Replenish or adjust the kit.`);
      run("UPDATE units SET status='in_kit', last_moved_at=? WHERE id=?", at || nowIso(), u.id);
      run("INSERT INTO kit_items (kit_id, unit_id, size_id, state) VALUES (?,?,?, 'packed')", k.id, u.id, s);
      picked.push(`${u.serial} (size ${s}, lot ${u.lot})`);
    }
    run("UPDATE kit_requests SET status='packed', packed_at=? WHERE id=?", at || nowIso(), k.id);
    logEvent({ at, kit_id: k.id, user, type: "packed", message: `Packed ${picked.length} units: ${picked.join("; ")}` });
    return picked.length;
  });
}

export function dispatchKit(user, id, at) {
  const k = requireKit(user, id, ["packed"], ["distributor_ops"]);
  const t = at || nowIso();
  tx(() => {
    run("UPDATE kit_requests SET status='dispatched', dispatched_at=? WHERE id=?", t, k.id);
    run("UPDATE units SET location_org=?, last_moved_at=? WHERE id IN (SELECT unit_id FROM kit_items WHERE kit_id=?)", k.hospital_id, t, k.id);
    const h = (Date.parse(k.surgery_at) - Date.parse(t)) / 3600000;
    logEvent({ at: t, kit_id: k.id, user, type: "dispatched", message: `Dispatched ${h.toFixed(0)} h before surgery` });
  });
}

/** Hospital check-in against the manifest. `exceptions`: { unit_id: 'missing_on_arrival' | 'damaged' }. */
export function receiveKit(user, id, exceptions = {}, at) {
  const k = requireKit(user, id, ["dispatched"], ["hospital_ops", "surgeon"]);
  const t = at || nowIso();
  tx(() => {
    const items = all("SELECT * FROM kit_items WHERE kit_id=?", k.id);
    let issues = 0;
    for (const it of items) {
      const st = ["missing_on_arrival", "damaged"].includes(exceptions[it.unit_id]) ? exceptions[it.unit_id] : "received";
      if (st !== "received") issues++;
      run("UPDATE kit_items SET state=? WHERE id=?", st, it.id);
    }
    run("UPDATE kit_requests SET status='received', received_at=? WHERE id=?", t, k.id);
    const h = (Date.parse(k.surgery_at) - Date.parse(t)) / 3600000;
    logEvent({ at: t, kit_id: k.id, user, type: "received",
      message: `Checked in ${items.length - issues}/${items.length} units, ${h.toFixed(1)} h before surgery${h < LATE_HOURS ? " — LATE (under 48 h)" : ""}${issues ? `, ${issues} exception(s)` : ""}` });
  });
}

/** Record what was implanted. Creates the patient–unit link used for recalls and billing. */
export function recordUsage(user, id, usedUnitIds, at) {
  const k = requireKit(user, id, ["received"], ["hospital_ops", "surgeon"]);
  if (!Array.isArray(usedUnitIds) || usedUnitIds.length === 0) throw httpError(400, "Select the implant(s) used.");
  const t = at || nowIso();
  tx(() => {
    const items = all("SELECT * FROM kit_items WHERE kit_id=? AND state='received'", k.id);
    const ok = new Set(items.map((i) => i.unit_id));
    for (const u of usedUnitIds) if (!ok.has(u)) throw httpError(400, `Unit ${u} is not available in this kit.`);
    for (const u of usedUnitIds) {
      run("UPDATE kit_items SET state='used' WHERE kit_id=? AND unit_id=?", k.id, u);
      run("UPDATE units SET status='implanted', last_moved_at=? WHERE id=?", t, u);
      const unit = one("SELECT * FROM units WHERE id=?", u);
      logEvent({ at: t, kit_id: k.id, unit_id: u, user, type: "implanted", message: `Implanted ${unit.serial} (size ${unit.size_id}, lot ${unit.lot}) — patient ${k.patient_ref}` });
    }
    run("UPDATE kit_requests SET status='used', used_at=? WHERE id=?", t, k.id);
  });
}

/** Hospital sends the unused units back. Unused non-sterile units count one more reprocess cycle. */
export function returnKit(user, id, at) {
  const k = requireKit(user, id, ["used"], ["hospital_ops", "surgeon"]);
  const t = at || nowIso();
  tx(() => {
    const items = all("SELECT * FROM kit_items WHERE kit_id=? AND state='received'", k.id);
    for (const it of items) {
      run("UPDATE kit_items SET state='returned' WHERE id=?", it.id);
      run("UPDATE units SET reprocess_count = reprocess_count + 1 WHERE id=?", it.unit_id);
    }
    run("UPDATE kit_requests SET status='returned', returned_at=? WHERE id=?", t, k.id);
    logEvent({ at: t, kit_id: k.id, user, type: "returned", message: `Returned ${items.length} unused unit(s)` });
  });
}

/** Distributor receives the return, confirms units, and the invoice is raised from the shared usage record. */
export function reconcileKit(user, id, missingUnitIds = [], at) {
  const k = requireKit(user, id, ["returned"], ["distributor_ops"]);
  const t = at || nowIso();
  return tx(() => {
    const missing = new Set(Array.isArray(missingUnitIds) ? missingUnitIds : []);
    const items = all("SELECT * FROM kit_items WHERE kit_id=?", k.id);
    for (const it of items) {
      if (it.state === "returned" && missing.has(it.unit_id)) {
        run("UPDATE kit_items SET state='missing_on_return' WHERE id=?", it.id);
        run("UPDATE units SET status='missing', last_moved_at=? WHERE id=?", t, it.unit_id);
      } else if (["returned", "missing_on_arrival", "damaged"].includes(it.state)) {
        const newStatus = it.state === "missing_on_arrival" ? "missing" : it.state === "damaged" ? "quarantined" : "in_stock";
        run("UPDATE units SET status=?, location_org=?, last_moved_at=? WHERE id=?", newStatus, k.distributor_id, t, it.unit_id);
      }
    }
    const used = all(`SELECT i.unit_id, u.serial, u.lot, p.size_label, p.sku, p.unit_price_inr FROM kit_items i JOIN units u ON u.id=i.unit_id
                      JOIN products p ON p.size_id=i.size_id WHERE i.kit_id=? AND i.state='used'`, k.id);
    const lines = used.map((u) => ({ description: `${u.sku} ${u.size_label}`, serial: u.serial, lot: u.lot, qty: 1, unit_price: u.unit_price_inr, amount: u.unit_price_inr }));
    const subtotal = lines.reduce((a, l) => a + l.amount, 0);
    const gst = Math.round(subtotal * GST_RATE);
    const invId = `INV-${k.id.slice(3)}`;
    run(`INSERT INTO invoices (id, kit_id, distributor_id, hospital_id, status, subtotal, gst, total, lines_json, created_at)
         VALUES (?,?,?,?, 'issued', ?,?,?,?,?)`, invId, k.id, k.distributor_id, k.hospital_id, subtotal, gst, subtotal + gst, JSON.stringify(lines), t);
    run("UPDATE kit_requests SET status='reconciled', reconciled_at=? WHERE id=?", t, k.id);
    logEvent({ at: t, kit_id: k.id, user, type: "reconciled",
      message: `Return verified${missing.size ? `, ${missing.size} unit(s) missing` : ", nothing missing"}. Invoice ${invId} raised for ${lines.length} used unit(s)` });
    return invId;
  });
}

export function cancelKit(user, id, at) {
  const k = requireKit(user, id, ["requested", "accepted", "packed"], ["surgeon", "hospital_ops", "distributor_ops"]);
  const t = at || nowIso();
  tx(() => {
    run("UPDATE units SET status='in_stock', last_moved_at=? WHERE id IN (SELECT unit_id FROM kit_items WHERE kit_id=?)", t, k.id);
    run("DELETE FROM kit_items WHERE kit_id=?", k.id);
    run("UPDATE kit_requests SET status='cancelled', cancelled_at=? WHERE id=?", t, k.id);
    logEvent({ at: t, kit_id: k.id, user, type: "cancelled", message: "Request cancelled" });
  });
}

// ---------------------------------------------------------------- invoices
export function listInvoices(user) {
  const col = user.role === "distributor_ops" ? "distributor_id" : user.role === "manufacturer_ops" ? null : "hospital_id";
  const rows = col ? all(`SELECT * FROM invoices WHERE ${col}=? ORDER BY created_at DESC`, user.org_id) : all("SELECT * FROM invoices ORDER BY created_at DESC");
  return rows.map((r) => ({ ...r, lines: JSON.parse(r.lines_json), hospital_name: one("SELECT name FROM organizations WHERE id=?", r.hospital_id)?.name,
    distributor_name: one("SELECT name FROM organizations WHERE id=?", r.distributor_id)?.name,
    patient_ref: one("SELECT patient_ref FROM kit_requests WHERE id=?", r.kit_id)?.patient_ref }));
}

export function decideInvoice(user, id, decision, note = "") {
  if (user.role !== "hospital_ops") throw httpError(403, "Only hospital operations can approve invoices.");
  const inv = one("SELECT * FROM invoices WHERE id=? AND hospital_id=?", id, user.org_id);
  if (!inv) throw httpError(404, "Invoice not found.");
  if (inv.status !== "issued") throw httpError(409, `Invoice is already ${inv.status}.`);
  const status = decision === "dispute" ? "disputed" : "approved";
  run("UPDATE invoices SET status=?, approved_at=?, dispute_note=? WHERE id=?", status, nowIso(), status === "disputed" ? String(note) : null, id);
  logEvent({ kit_id: inv.kit_id, user, type: `invoice_${status}`, message: `Invoice ${id} ${status}${note ? `: ${note}` : ""}` });
}

/** Distributor answers a dispute: fixes the issue offline and re-issues the invoice for approval. */
export function reissueInvoice(user, id, note = "") {
  if (user.role !== "distributor_ops") throw httpError(403, "Only the distributor can re-issue an invoice.");
  const inv = one("SELECT * FROM invoices WHERE id=? AND distributor_id=?", id, user.org_id);
  if (!inv) throw httpError(404, "Invoice not found.");
  if (inv.status !== "disputed") throw httpError(409, "Only a disputed invoice can be re-issued.");
  if (!String(note).trim()) throw httpError(400, "Say what was corrected.");
  run("UPDATE invoices SET status='issued', approved_at=NULL, dispute_note=? WHERE id=?", `Re-issued: ${String(note).trim()} (was: ${inv.dispute_note || "disputed"})`, id);
  logEvent({ kit_id: inv.kit_id, user, type: "invoice_reissued", message: `Invoice ${id} re-issued: ${note}` });
}

/** Take a worn, expired or damaged unit out of use. It can no longer be packed. */
export function retireUnit(user, unitId, reason = "") {
  if (!["distributor_ops", "manufacturer_ops"].includes(user.role)) throw httpError(403, "Only the distributor or manufacturer can retire a unit.");
  const u = one("SELECT * FROM units WHERE id=?", unitId);
  if (!u) throw httpError(404, "Unit not found.");
  if (user.role === "distributor_ops" && u.owner_org !== user.org_id) throw httpError(403, "This unit is not in your stock.");
  if (u.status !== "in_stock") throw httpError(409, `Only units in stock can be retired (this one is ${u.status.replace("_", " ")}).`);
  if (!String(reason).trim()) throw httpError(400, "Give a reason.");
  run("UPDATE units SET status='quarantined', last_moved_at=? WHERE id=?", nowIso(), unitId);
  logEvent({ unit_id: unitId, user, type: "unit_retired", message: `Unit ${u.serial} (lot ${u.lot}) retired: ${reason}` });
}

// ---------------------------------------------------------------- inventory, trace, recalls
export function listInventory(user, { status, size } = {}) {
  let where = "1=1";
  const p = [];
  if (user.role === "distributor_ops") { where = "u.owner_org = ?"; p.push(user.org_id); }
  else if (user.role !== "manufacturer_ops") { where = "u.location_org = ? AND u.status IN ('in_kit','implanted')"; p.push(user.org_id); }
  if (status) { where += " AND u.status = ?"; p.push(String(status)); }
  if (size) { where += " AND u.size_id = ?"; p.push(Number(size)); }
  const today = Date.now();
  return all(`SELECT u.*, p.size_label, p.sku, o.name AS owner_name, l.name AS location_name FROM units u JOIN products p ON p.size_id=u.size_id
              JOIN organizations o ON o.id=u.owner_org JOIN organizations l ON l.id=u.location_org WHERE ${where} ORDER BY u.size_id, u.expiry LIMIT 2000`, ...p)
    .map((u) => ({ ...u, idle_days: Math.max(0, Math.round((today - Date.parse(u.last_moved_at)) / 86400000)),
      days_to_expiry: Math.round((Date.parse(u.expiry) - today) / 86400000),
      at_reprocess_limit: u.reprocess_count >= REPROCESS_LIMIT }));
}

export function listImplantRegister(user) {
  const where = user.role === "manufacturer_ops" ? "1=1" : user.role === "distributor_ops" ? "k.distributor_id = ?" : "k.hospital_id = ?";
  const p = user.role === "manufacturer_ops" ? [] : [user.org_id];
  return all(`SELECT k.id AS kit_id, k.patient_ref, k.side, k.procedure, k.used_at, k.predicted_size, s.name AS surgeon_name, h.name AS hospital_name,
              u.id AS unit_id, u.serial, u.lot, u.size_id, p.sku FROM kit_items i JOIN kit_requests k ON k.id=i.kit_id JOIN units u ON u.id=i.unit_id
              JOIN products p ON p.size_id=u.size_id JOIN users s ON s.id=k.surgeon_id JOIN organizations h ON h.id=k.hospital_id
              WHERE i.state='used' AND ${where} ORDER BY k.used_at DESC LIMIT 1000`, ...p);
}

export function traceLot(user, lot) {
  if (user.role !== "manufacturer_ops" && user.role !== "distributor_ops") throw httpError(403, "Lot tracing is for manufacturer and distributor users.");
  const units = all(`SELECT u.*, o.name AS owner_name, l.name AS location_name FROM units u JOIN organizations o ON o.id=u.owner_org
                     JOIN organizations l ON l.id=u.location_org WHERE u.lot = ? ${user.role === "distributor_ops" ? "AND u.owner_org = ?" : ""} ORDER BY u.serial`,
    ...(user.role === "distributor_ops" ? [lot, user.org_id] : [lot]));
  const implanted = all(`SELECT k.patient_ref, k.used_at, h.name AS hospital_name, s.name AS surgeon_name, u.serial FROM kit_items i
                         JOIN kit_requests k ON k.id=i.kit_id JOIN units u ON u.id=i.unit_id JOIN organizations h ON h.id=k.hospital_id
                         JOIN users s ON s.id=k.surgeon_id WHERE i.state='used' AND u.lot=?`, lot);
  return { lot, units, implanted };
}

export function initiateRecall(user, lot, reason) {
  if (user.role !== "manufacturer_ops") throw httpError(403, "Only the manufacturer can start a recall.");
  if (!lot || !reason || typeof lot !== "string" || !String(reason).trim()) throw httpError(400, "Enter the lot and the reason.");
  reason = String(reason).slice(0, 500);
  const units = all("SELECT * FROM units WHERE lot=?", lot);
  if (!units.length) throw httpError(404, "No units with that lot.");
  return tx(() => {
    const q = run("UPDATE units SET status='quarantined', last_moved_at=? WHERE lot=? AND status IN ('in_stock','in_kit')", nowIso(), lot).changes;
    const implanted = units.filter((u) => u.status === "implanted").length;
    const id = `RC-${Date.now().toString(36).toUpperCase()}`;
    run("INSERT INTO recalls (id, lot, reason, initiated_by, created_at, units_quarantined, units_implanted) VALUES (?,?,?,?,?,?,?)", id, lot, reason, user.id, nowIso(), q, implanted);
    logEvent({ user, type: "recall", message: `Recall ${id} on lot ${lot}: ${q} unit(s) quarantined, ${implanted} implanted patient(s) to notify. Reason: ${reason}` });
    return { id, units_quarantined: q, units_implanted: implanted };
  });
}
export const listRecalls = () => all("SELECT r.*, u.name AS initiated_by_name FROM recalls r LEFT JOIN users u ON u.id = r.initiated_by ORDER BY created_at DESC");
export const listProducts = () => all("SELECT * FROM products ORDER BY size_id");

// ---------------------------------------------------------------- analytics
export function analytics(user) {
  const kits = listKits(user, { limit: 100000 });
  const done = kits.filter((k) => ["used", "returned", "reconciled"].includes(k.status));
  const received = kits.filter((k) => k.received_at);
  const usedRows = done.flatMap((k) => all("SELECT size_id FROM kit_items WHERE kit_id=? AND state='used'", k.id).map((r) => ({ k, size: r.size_id })));
  const hit = usedRows.filter((r) => r.k.sizes.includes(r.size)).length;
  const exact = usedRows.filter((r) => r.size === r.k.predicted_size).length;
  const within1 = usedRows.filter((r) => Math.abs(r.size - r.k.predicted_size) <= 1).length;
  const unitsShipped = done.reduce((a, k) => a + k.units_total, 0);
  const unitsUsed = done.reduce((a, k) => a + k.units_used, 0);
  const demand = {};
  for (const r of usedRows) demand[r.size] = (demand[r.size] || 0) + 1;
  const months = {};
  for (const k of done) {
    const m = (k.used_at || k.surgery_at).slice(0, 7);
    months[m] = months[m] || { month: m, kits: 0, units_shipped: 0, full_tray_units: 0 };
    months[m].kits++; months[m].units_shipped += k.units_total; months[m].full_tray_units += FULL_TRAY_UNITS;
  }
  const inv = listInventory(user);
  const active = kits.filter((k) => ["requested", "accepted", "packed", "dispatched", "received", "used", "returned"].includes(k.status));
  return {
    kits_total: kits.length, kits_completed: done.length, kits_active: active.length,
    units_shipped: unitsShipped, units_used: unitsUsed, full_tray_equivalent: done.length * FULL_TRAY_UNITS,
    units_avoided: done.length * FULL_TRAY_UNITS - unitsShipped,
    resterilisations_avoided: done.length * FULL_TRAY_UNITS - unitsShipped,
    utilisation_pct: unitsShipped ? Math.round((1000 * unitsUsed) / unitsShipped) / 10 : null,
    kit_hit_rate_pct: usedRows.length ? Math.round((1000 * hit) / usedRows.length) / 10 : null,
    prediction_exact_pct: usedRows.length ? Math.round((1000 * exact) / usedRows.length) / 10 : null,
    prediction_within1_pct: usedRows.length ? Math.round((1000 * within1) / usedRows.length) / 10 : null,
    on_time_pct: received.length ? Math.round((1000 * received.filter((k) => !k.late).length) / received.length) / 10 : null,
    late_kits: received.filter((k) => k.late).length, kits_received: received.length,
    missing_units: kits.reduce((a, k) => a + k.units_missing, 0),
    demand_by_size: Object.entries(demand).map(([size, n]) => ({ size: Number(size), used: n })).sort((a, b) => a.size - b.size),
    monthly: Object.values(months).sort((a, b) => a.month.localeCompare(b.month)),
    inventory_units: inv.length,
    inventory_in_stock: inv.filter((u) => u.status === "in_stock").length,
    inventory_at_reprocess_limit: inv.filter((u) => u.at_reprocess_limit && u.status === "in_stock").length,
    inventory_expiring_90d: inv.filter((u) => u.status === "in_stock" && u.days_to_expiry <= 90).length,
    reprocess_limit: REPROCESS_LIMIT, late_threshold_hours: LATE_HOURS, full_tray_units: FULL_TRAY_UNITS,
    synthetic: true,
  };
}

// ---------------------------------------------------------------- demand, heat map & forecast
// Planning parameters (demo defaults; a real deployment would set these per product line).
export const PLAN = {
  manufacturer_lead_weeks: 8,    // build + sterile-packaging lead time
  distributor_lead_weeks: 2,     // replenishment from manufacturer to distributor
  kit_cycle_days: 9,             // a unit is out of stock from packing until it is back and reprocessed
  service_z: 1.65,               // ~95% cycle service level
  horizon_months: 3,
};

const monthKey = (t) => new Date(t).toISOString().slice(0, 7);
function lastMonths(n) {
  // n complete months before the current one, oldest first
  const out = [];
  const d = new Date();
  d.setUTCDate(1);
  for (let i = n; i >= 1; i--) {
    const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
    out.push(x.toISOString().slice(0, 7));
  }
  return out;
}
function nextMonths(n) {
  const out = [];
  const d = new Date();
  for (let i = 0; i < n; i++) out.push(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + i, 1)).toISOString().slice(0, 7));
  return out;
}

/** Holt's linear exponential smoothing; returns h-step forecasts and the one-step residual SD. */
function holt(series, h, alpha = 0.35, beta = 0.15) {
  if (series.length < 2) return { f: Array(h).fill(series[0] || 0), sd: Math.sqrt(series[0] || 1) };
  let level = series[0];
  let trend = (series[Math.min(3, series.length - 1)] - series[0]) / Math.min(3, series.length - 1);
  const res = [];
  for (let t = 1; t < series.length; t++) {
    const pred = level + trend;
    res.push(series[t] - pred);
    const nl = alpha * series[t] + (1 - alpha) * (level + trend);
    trend = beta * (nl - level) + (1 - beta) * trend;
    level = nl;
  }
  const sd = Math.sqrt(res.reduce((a, r) => a + r * r, 0) / Math.max(1, res.length - 1));
  return { f: Array.from({ length: h }, (_, i) => Math.max(0, level + trend * (i + 1))), sd };
}

/** Total-volume forecast x size mix: volume from Holt on monthly totals, mix from the smoothed share of the last 6 months. */
function forecastBySize(monthlyBySize, h) {
  const totals = monthlyBySize.map((r) => r.reduce((a, b) => a + b, 0));
  const { f, sd } = holt(totals, h);
  const recent = monthlyBySize.slice(-6);
  const counts = Array.from({ length: FULL_TRAY_UNITS }, (_, s) => recent.reduce((a, r) => a + r[s], 0));
  const n = counts.reduce((a, b) => a + b, 0);
  // light smoothing toward neighbouring sizes so a size with zero recent use is not forecast at exactly zero
  const share = counts.map((c, s) => (c + 0.25 * ((counts[s - 1] || 0) + (counts[s + 1] || 0)) + 0.05) / (n * 1.5 + 1.5));
  const z = share.reduce((a, b) => a + b, 0);
  const mix = share.map((x) => x / z);
  return { totals: f, totalSd: sd, mix, bySize: f.map((tot) => mix.map((m) => tot * m)) };
}

// Map positions (approximate city centres) for the demand map. Hospitals themselves are synthetic.
const CITY_COORDS = {
  Pune: [18.5204, 73.8567], Satara: [17.6805, 74.0183], Solapur: [17.6599, 75.9064], Nashik: [19.9975, 73.7898],
  Aurangabad: [19.8762, 75.3433], Nagpur: [21.1458, 79.0882], Hyderabad: [17.385, 78.4867], Warangal: [17.9689, 79.5941],
  Vijayawada: [16.5062, 80.648], Visakhapatnam: [17.6868, 83.2185], Mumbai: [19.076, 72.8777],
};
const REGION_COORDS = { Maharashtra: [19.3, 75.5], Telangana: [17.9, 79.0], "Andhra Pradesh": [16.2, 80.6] };

export function demandAnalytics(user, { months = 12 } = {}) {
  if (!["distributor_ops", "manufacturer_ops"].includes(user.role)) throw httpError(403, "Demand analytics are for distributor and manufacturer users.");
  months = [3, 6, 12].includes(Number(months)) ? Number(months) : 12;
  const scope = user.role === "distributor_ops" ? "AND k.distributor_id = ?" : "";
  const p = user.role === "distributor_ops" ? [user.org_id] : [];
  const used = all(`SELECT u.size_id, k.used_at, k.predicted_size, h.id AS hospital_id, h.name AS hospital, h.city, h.region
                    FROM kit_items i JOIN kit_requests k ON k.id = i.kit_id JOIN units u ON u.id = i.unit_id
                    JOIN organizations h ON h.id = k.hospital_id WHERE i.state = 'used' ${scope}`, ...p);
  const allMonths = lastMonths(12);
  const window = new Set(allMonths.slice(-months));

  // heat map rows at three grain levels
  const grains = {};
  for (const g of ["region", "city", "hospital"]) {
    const rows = {};
    for (const r of used) {
      if (!window.has(monthKey(r.used_at))) continue;
      const key = g === "region" ? r.region : g === "city" ? `${r.city}|${r.region}` : r.hospital_id;
      const row = (rows[key] = rows[key] || { key, label: g === "hospital" ? r.hospital : g === "city" ? r.city : r.region,
        sub: g === "hospital" ? `${r.city}, ${r.region}` : g === "city" ? r.region : "", region: r.region, city: r.city, counts: Array(FULL_TRAY_UNITS).fill(0), total: 0, hospitals: new Set() });
      row.counts[r.size_id - 1]++;
      row.total++;
      row.hospitals.add(r.hospital_id);
    }
    grains[g] = Object.values(rows).map((r) => {
      const mean = r.counts.reduce((a, c, i) => a + c * (i + 1), 0) / Math.max(1, r.total);
      const sorted = r.counts.map((c, i) => [c, i + 1]).sort((a, b) => b[0] - a[0]);
      let acc = 0; const core = [];
      for (const [c, s] of sorted) { if (acc >= 0.8 * r.total) break; acc += c; core.push(s); }
      const pos = g === "region" ? REGION_COORDS[r.region] : CITY_COORDS[r.city];
      const jit = g === "hospital" ? (r.key.charCodeAt(r.key.length - 1) % 5) * 0.03 : 0; // hospitals in one city: small offset so markers don't overlap
      return { key: r.key, label: r.label, sub: r.sub, region: r.region, lat: pos ? pos[0] + jit : null, lng: pos ? pos[1] - jit : null, regionTotal: 0, counts: r.counts, total: r.total, hospitals: r.hospitals.size,
        mean_size: Math.round(mean * 10) / 10, core_sizes: core.sort((a, b) => a - b) };
    });
    const regionTotals = {};
    for (const r of grains[g]) regionTotals[r.region] = (regionTotals[r.region] || 0) + r.total;
    grains[g] = grains[g].map(({ regionTotal, ...r }) => r)
      .sort((a, b) => regionTotals[b.region] - regionTotals[a.region] || b.total - a.total);
  }

  // monthly history by size (always the full 12 months, for forecasting)
  const monthly = allMonths.map(() => Array(FULL_TRAY_UNITS).fill(0));
  for (const r of used) {
    const i = allMonths.indexOf(monthKey(r.used_at));
    if (i >= 0) monthly[i][r.size_id - 1]++;
  }
  const h = PLAN.horizon_months;
  const fc = forecastBySize(monthly, h);

  // honest backtest: fit on the first 9 months, forecast the last 3, compare
  const bt = forecastBySize(monthly.slice(0, 9), 3);
  const actual = monthly.slice(9);
  let absErr = 0, act = 0, sizeAbs = 0;
  for (let m = 0; m < 3; m++) {
    const aTot = actual[m].reduce((a, b) => a + b, 0);
    absErr += Math.abs(bt.totals[m] - aTot);
    act += aTot;
    for (let s = 0; s < FULL_TRAY_UNITS; s++) sizeAbs += Math.abs(bt.bySize[m][s] - actual[m][s]);
  }
  const backtest = {
    months: allMonths.slice(9),
    total_wape_pct: act ? Math.round((1000 * absErr) / act) / 10 : null,
    size_wape_pct: act ? Math.round((1000 * sizeAbs) / act) / 10 : null,
    forecast_totals: bt.totals.map((x) => Math.round(x * 10) / 10),
    actual_totals: actual.map((r) => r.reduce((a, b) => a + b, 0)),
  };

  // kit exposure: how often each size travels in a kit (the stock it ties up while out), last 3 months
  const since = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 3, 1)).toISOString();
  const kitsRecent = all(`SELECT k.sizes_json FROM kit_requests k WHERE k.created_at >= ? AND k.status != 'cancelled' ${scope.replace("k.", "k.")}`, since, ...p);
  const exposure = Array(FULL_TRAY_UNITS).fill(0);
  for (const k of kitsRecent) for (const s of JSON.parse(k.sizes_json)) if (s >= 1 && s <= FULL_TRAY_UNITS) exposure[s - 1]++;
  const weeks = 13;

  // stock position
  const stockScope = user.role === "distributor_ops" ? "AND owner_org = ?" : "";
  const today = new Date().toISOString().slice(0, 10);
  const soon = new Date(Date.now() + h * 30 * 86400000).toISOString().slice(0, 10);
  const stockRows = all(`SELECT size_id,
      SUM(CASE WHEN status='in_stock' AND expiry > ? AND reprocess_count < ? THEN 1 ELSE 0 END) usable,
      SUM(CASE WHEN status='in_kit' THEN 1 ELSE 0 END) in_kit,
      SUM(CASE WHEN status='in_stock' AND (expiry <= ? OR reprocess_count >= ?) THEN 1 ELSE 0 END) retiring
      FROM units WHERE status IN ('in_stock','in_kit') ${stockScope} GROUP BY size_id`, soon, REPROCESS_LIMIT - 1, soon, REPROCESS_LIMIT - 1, ...p);
  const stock = Object.fromEntries(stockRows.map((r) => [r.size_id, r]));

  const lead = user.role === "manufacturer_ops" ? PLAN.manufacturer_lead_weeks : PLAN.distributor_lead_weeks;
  const plan = Array.from({ length: FULL_TRAY_UNITS }, (_, s) => {
    const perMonth = fc.bySize.map((m) => m[s]);
    const weekly = perMonth[0] / 4.33;
    // demand variance: Poisson noise on the size plus the total-volume forecast error spread by mix
    const sdWeek = Math.sqrt(weekly + Math.pow((fc.totalSd * fc.mix[s]) / 4.33, 2));
    const leadDemand = weekly * lead;
    const safety = PLAN.service_z * sdWeek * Math.sqrt(lead);
    const inTransit = (exposure[s] / weeks) * (PLAN.kit_cycle_days / 7);   // units out in kits at any time
    const target = Math.ceil(leadDemand + safety + inTransit);
    const st = stock[s + 1] || { usable: 0, in_kit: 0, retiring: 0 };
    const position = st.usable + st.in_kit;
    const horizonDemand = perMonth.reduce((a, b) => a + b, 0);
    // month-by-month build/order quantities: first month restores the target position, later months replace forecast use
    const schedule = perMonth.map((d, i) => (i === 0 ? Math.max(0, Math.ceil(target + d + st.retiring - position)) : Math.round(d)));
    const qty = schedule.reduce((a, b) => a + b, 0);
    const cover = weekly > 0 ? Math.round(((st.usable) / weekly) * 10) / 10 : null;
    return {
      size: s + 1, forecast: perMonth.map((x) => Math.round(x * 10) / 10), forecast_total: Math.round(horizonDemand * 10) / 10,
      weekly_demand: Math.round(weekly * 100) / 100, kit_exposure_per_week: Math.round((exposure[s] / weeks) * 10) / 10,
      safety_stock: Math.ceil(safety), target_stock: target, usable: st.usable, in_kits: st.in_kit, retiring: st.retiring,
      weeks_of_cover: cover, recommended_qty: qty, schedule,
      // when it must be ordered: if usable stock falls below lead-time demand + safety before the next month, order now
      order_by: st.usable < leadDemand + safety ? "now" : st.usable < leadDemand + safety + perMonth[0] ? nextMonths(2)[1] : nextMonths(3)[2],
    };
  });

  const hospitals = new Set(used.map((u) => u.hospital_id)).size;
  return {
    scope: user.role === "distributor_ops" ? user.org_id : "all", window_months: months,
    sizes: Array.from({ length: FULL_TRAY_UNITS }, (_, i) => i + 1),
    heatmap: grains, hospitals,
    history: { months: allMonths, totals: monthly.map((r) => r.reduce((a, b) => a + b, 0)), by_size: monthly },
    forecast: { months: nextMonths(h), totals: fc.totals.map((x) => Math.round(x * 10) / 10),
      low: fc.totals.map((x) => Math.max(0, Math.round((x - 1.28 * fc.totalSd) * 10) / 10)),
      high: fc.totals.map((x) => Math.round((x + 1.28 * fc.totalSd) * 10) / 10),
      method: "Holt linear smoothing on monthly implant volume (α 0.35, β 0.15) × size mix from the last 6 months; 80% band from one-step residuals." },
    backtest, plan,
    params: { ...PLAN, lead_weeks: lead, reprocess_limit: REPROCESS_LIMIT },
    synthetic: true,
  };
}

// ---------------------------------------------------------------- seed (synthetic)
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

export function seedIfEmpty() {
  if (one("SELECT COUNT(*) n FROM organizations").n > 0) return false;
  try {
    return seed();
  } catch (e) {
    // Never leave a half-seeded database behind: the next start would skip seeding.
    for (const t of ["recalls", "invoices", "events", "kit_items", "kit_requests", "units", "products", "users", "organizations"]) db.exec(`DELETE FROM ${t}`);
    kitSeq = null;
    throw e;
  }
}

function seed() {
  const R = rng(20261211);
  const pick = (a) => a[Math.floor(R() * a.length)];
  const catalogCsv = fs.readFileSync(path.join(DATA_DIR, "implant_catalog.csv"), "utf8").trim().split("\n");
  const head = catalogCsv[0].split(",");
  // [id, name, type, city, region]. Hospitals carry a synthetic demand profile: [cases/month, mean size, size SD, distributor].
  const orgs = [
    ["MFR-1", "Meridian Orthopaedics", "manufacturer", "Pune", "Maharashtra"],
    ["DST-1", "Western Ortho Supplies", "distributor", "Pune", "Maharashtra"],
    ["DST-2", "Deccan Surgical Distributors", "distributor", "Hyderabad", "Telangana"],
    ["HSP-1", "Metro Ortho Center", "hospital", "Pune", "Maharashtra"],
    ["HSP-2", "District General Hospital", "hospital", "Satara", "Maharashtra"],
    ["HSP-3", "Regional Trauma Institute", "hospital", "Solapur", "Maharashtra"],
    ["HSP-4", "Riverside Joint Clinic", "hospital", "Nashik", "Maharashtra"],
    ["HSP-5", "Heritage Ortho Institute", "hospital", "Aurangabad", "Maharashtra"],
    ["HSP-6", "Central Bone & Joint Hospital", "hospital", "Nagpur", "Maharashtra"],
    ["HSP-7", "Lakeview Ortho Hospital", "hospital", "Hyderabad", "Telangana"],
    ["HSP-8", "Eastfield Ortho Clinic", "hospital", "Warangal", "Telangana"],
    ["HSP-9", "Delta Multispeciality Hospital", "hospital", "Vijayawada", "Andhra Pradesh"],
    ["HSP-10", "Coastal Care Hospital", "hospital", "Visakhapatnam", "Andhra Pradesh"],
  ];
  const PROFILE = {
    // [cases per month, mean size id, spread, distributor]; ids 1-9 = SIGNATURE sizes 0-8 (synthetic mix)
    "HSP-1": [9, 5.6, 1.0, "DST-1"], "HSP-2": [5, 5.3, 0.9, "DST-1"], "HSP-3": [6, 5.1, 1.1, "DST-2"],
    "HSP-4": [6, 5.5, 1.0, "DST-1"], "HSP-5": [5, 5.2, 1.0, "DST-1"], "HSP-6": [7, 4.9, 1.0, "DST-1"],
    "HSP-7": [10, 4.6, 0.9, "DST-2"], "HSP-8": [4, 4.4, 0.9, "DST-2"], "HSP-9": [6, 4.2, 0.9, "DST-2"], "HSP-10": [5, 4.3, 1.0, "DST-2"],
  };
  const created = nowIso();
  const pw = hashPassword(process.env.DEMO_PASSWORD || "Demo@1234");
  const people = [
    ["u-surg1", "HSP-1", "Dr. Ananya Kulkarni", "surgeon@metro.demo", "surgeon", "Consultant Orthopaedic Surgeon"],
    ["u-surg2", "HSP-2", "Dr. Rohan Patil", "surgeon@district.demo", "surgeon", "Orthopaedic Surgeon"],
    ["u-surg3", "HSP-3", "Dr. Meera Iyer", "surgeon@regional.demo", "surgeon", "Arthroplasty Surgeon"],
    ["u-ops1", "HSP-1", "Sunita Deshpande", "ot@metro.demo", "hospital_ops", "OT & CSSD Coordinator"],
    ["u-ops2", "HSP-2", "Prakash Jadhav", "ot@district.demo", "hospital_ops", "Stores & CSSD In-charge"],
    ["u-ops3", "HSP-3", "Kavita Rao", "ot@regional.demo", "hospital_ops", "OT Manager"],
    ["u-dst1", "DST-1", "Amit Shah", "ops@westernortho.demo", "distributor_ops", "Operations Manager"],
    ["u-dst2", "DST-2", "Farhan Qureshi", "ops@deccansurgical.demo", "distributor_ops", "Branch Manager"],
    ["u-mfr1", "MFR-1", "Neha Joshi", "quality@meridian.demo", "manufacturer_ops", "Supply Chain & Quality Lead"],
  ];
  const extra = { "HSP-4": ["Dr. Sameer Joshi", "Neelam More"], "HSP-5": ["Dr. Arvind Pawar", "Rekha Shinde"], "HSP-6": ["Dr. Kiran Wankhede", "Manoj Thakre"],
    "HSP-7": ["Dr. Lakshmi Reddy", "Srinivas Rao"], "HSP-8": ["Dr. Venkat Naidu", "Padma Goud"], "HSP-9": ["Dr. Harsha Varma", "Anil Kumar"], "HSP-10": ["Dr. Swathi Raju", "Ravi Teja"] };
  for (const [h, [sn, on]] of Object.entries(extra)) {
    const n = h.split("-")[1];
    people.push([`u-surg${n}`, h, sn, `surgeon${n}@hospital.demo`, "surgeon", "Orthopaedic Surgeon"]);
    people.push([`u-ops${n}`, h, on, `ot${n}@hospital.demo`, "hospital_ops", "OT & CSSD Coordinator"]);
  }
  db.exec("BEGIN");
  try {
    for (const o of orgs) run("INSERT INTO organizations (id, name, type, city, region) VALUES (?,?,?,?,?)", ...o);
    for (const p of people) run("INSERT INTO users (id, org_id, name, email, role, title, password_hash, created_at) VALUES (?,?,?,?,?,?,?,?)", ...p, pw, created);
    for (const line of catalogCsv.slice(1)) {
      const c = Object.fromEntries(line.split(",").map((v, i) => [head[i], v]));
      const sid = Number(c.size_id);
      run("INSERT INTO products (size_id, size_label, sku, system, unit_price_inr, supply, weight_g) VALUES (?,?,?,?,?,?,?)",
        sid, c.size_label, SIGNATURE_CODES[sid - 1] || `SIG-${sid - 1}`, "Orthovasive SIGNATURE uncemented stem",
        Math.round(Number(c.unit_cost_usd) * 85 / 100) * 100, "non_sterile", Math.round(140 + sid * 6));
    }
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; }

  // Inventory: each distributor holds 5 units of every size, in 2 lots per size.
  const now = Date.now();
  const day = 86400000;
  let serial = 100000;
  for (const d of ["DST-1", "DST-2"]) {
    for (let s = 1; s <= FULL_TRAY_UNITS; s++) {
      for (let j = 0; j < 5; j++) {
        const lot = `L${d.slice(-1)}${String(s).padStart(2, "0")}${j < 3 ? "A" : "B"}`;
        const expiryDays = j < 3 ? 120 + Math.floor(R() * 700) : 40 + Math.floor(R() * 900);
        const reproc = Math.floor(R() * 9) + (R() < 0.06 ? 4 : 0);
        run("INSERT INTO units (id, size_id, lot, serial, expiry, owner_org, location_org, status, reprocess_count, last_moved_at) VALUES (?,?,?,?,?,?,?, 'in_stock', ?, ?)",
          `UN-${serial}`, s, lot, `SN${serial}`, iso(now + expiryDays * day).slice(0, 10), d, d, reproc, iso(now - Math.floor(R() * 60) * day));
        serial++;
      }
    }
  }

  // History: 12 months of completed cases per hospital, driven through the real lifecycle functions.
  // Volumes have a mild upward trend and a winter peak; sizes follow each hospital's synthetic profile.
  const hospByName = Object.fromEntries(orgs.filter((o) => o[2] === "hospital").map((o) => [o[1], o[0]]));
  const hosp = Object.fromEntries(Object.entries(hospByName).map(([name, id]) => { const n = id.split("-")[1]; return [name, [id, `u-surg${n}`, `u-ops${n}`, PROFILE[id][3]]]; }));
  const gauss = () => { let u = 0, v = 0; while (!u) u = R(); while (!v) v = R(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const poisson = (lam) => { const L = Math.exp(-lam); let k = 0, p = 1; do { k++; p *= R(); } while (p > L); return k - 1; };
  const U = (id) => getUserById(id);
  const restock = (dist, size) => {   // keep history from draining stock: distributor receives a fresh unit
    run("INSERT INTO units (id, size_id, lot, serial, expiry, owner_org, location_org, status, reprocess_count, last_moved_at) VALUES (?,?,?,?,?,?,?, 'in_stock', 0, ?)",
      `UN-${serial}`, size, `L${dist.slice(-1)}${String(size).padStart(2, "0")}C`, `SN${serial}`, iso(now + 800 * day).slice(0, 10), dist, dist, iso(now - 5 * day));
    serial++;
  };
  // Same rule as packKit: in stock, not expired, under the reprocess limit. Keep at least 2 usable per size.
  const ensureStock = (dist, size, atIso) => {
    const usable = one("SELECT COUNT(*) n FROM units WHERE owner_org=? AND location_org=? AND status='in_stock' AND size_id=? AND expiry > ? AND reprocess_count < ?",
      dist, dist, size, atIso.slice(0, 10), REPROCESS_LIMIT).n;
    for (let i = usable; i < 4; i++) restock(dist, size);
  };
  const cases = [];
  for (const [hname, [hid]] of Object.entries(hosp)) {
    const [perMonth, mu, sd] = PROFILE[hid];
    for (let m = 12; m >= 1; m--) {
      const start = new Date(now); start.setUTCDate(1); start.setUTCMonth(start.getUTCMonth() - m); start.setUTCHours(0, 0, 0, 0);
      const month = start.getUTCMonth();
      const season = 1 + 0.18 * Math.cos(((month - 0) / 12) * 2 * Math.PI);   // peak in Dec–Jan, low in Jun–Jul
      const n = poisson(perMonth * season * (1 + 0.012 * (12 - m)));
      for (let i = 0; i < n; i++) {
        const surgery = start.getTime() + Math.floor(R() * 27) * day + 9 * 3600000;
        if (surgery > now - 4 * day) continue;
        cases.push([hname, surgery, Math.min(FULL_TRAY_UNITS, Math.max(1, Math.round(mu + sd * gauss())))]);
      }
    }
  }
  cases.sort((x, y) => x[1] - y[1]);
  const byHosp = { all: cases };
  for (const [, list] of Object.entries(byHosp)) {
    list.forEach(([hname, surgery, used], i) => {
      const [, surg, ops, dist] = hosp[hname];
      const r = R();
      const predicted = Math.min(FULL_TRAY_UNITS, Math.max(1, used + (r < 0.55 ? 0 : r < 0.9 ? (R() < 0.5 ? -1 : 1) : (R() < 0.5 ? -2 : 2))));
      const conf = r < 0.7 ? "high" : r < 0.92 ? "medium" : "low";
      const id = createKit(U(surg), { predicted_size: predicted, confidence: conf, distributor_id: dist, surgery_at: iso(surgery),
        patient_ref: `MRN-${hname.slice(0, 1)}${String(20000 + i * 7)}`, side: R() < 0.5 ? "left" : "right", procedure: R() < 0.8 ? "Primary total hip arthroplasty" : "Hemiarthroplasty" }, iso(surgery - 6 * day));
      acceptKit(U(`u-dst${dist.slice(-1)}`), id, iso(surgery - 5 * day));
      const kit = getKitRaw(id);
      for (const s of JSON.parse(kit.sizes_json)) ensureStock(dist, s, iso(surgery - 4 * day));
      packKit(U(`u-dst${dist.slice(-1)}`), id, iso(surgery - 4 * day));
      const lateCase = R() < 0.15;
      dispatchKit(U(`u-dst${dist.slice(-1)}`), id, iso(surgery - (lateCase ? 1.2 : 3) * day));
      receiveKit(U(ops), id, {}, iso(surgery - (lateCase ? (14 + R() * 18) * 3600000 : (2.2 + R()) * day)));
      let items = all("SELECT * FROM kit_items WHERE kit_id=?", id);
      if (!items.some((it) => it.size_id === used)) {
        // Prediction missed the kit: the distributor rushes the needed size (counts against the kit hit rate).
        restock(dist, used);
        const u = one("SELECT * FROM units WHERE owner_org=? AND status='in_stock' AND size_id=? ORDER BY expiry LIMIT 1", dist, used);
        run("UPDATE units SET status='in_kit', location_org=?, last_moved_at=? WHERE id=?", hosp[hname][0], iso(surgery - 3 * 3600000), u.id);
        run("INSERT INTO kit_items (kit_id, unit_id, size_id, state) VALUES (?,?,?, 'received')", id, u.id, used);
        logEvent({ at: iso(surgery - 3 * 3600000), kit_id: id, unit_id: u.id, user: U(`u-dst${dist.slice(-1)}`), type: "emergency_supply", message: `Emergency supply of size ${used} (outside the kit)` });
        items = all("SELECT * FROM kit_items WHERE kit_id=?", id);
      }
      const usedItem = items.find((it) => it.size_id === used);
      recordUsage(U(ops), id, [usedItem.unit_id], iso(surgery + 2 * 3600000));
      returnKit(U(ops), id, iso(surgery + 1 * day));
      const missing = R() < 0.05 ? [items.find((it) => it.unit_id !== usedItem.unit_id).unit_id] : [];
      reconcileKit(U(`u-dst${dist.slice(-1)}`), id, missing, iso(surgery + 3 * day));
      if (R() < 0.85) run("UPDATE invoices SET status='approved', approved_at=? WHERE kit_id=?", iso(surgery + 6 * day), id);
    });
  }

  // Active pipeline around today, one kit at each stage, so every portal has work to do.
  const H = 3600000;
  const stage = (hospKey, predicted, conf, surgeryInH, upTo, opts = {}) => {
    const [, surg, ops, dist] = hosp[hospKey];
    const dU = U(`u-dst${dist.slice(-1)}`);
    const surgery = now + surgeryInH * H;
    const id = createKit(U(surg), { predicted_size: predicted, confidence: conf, distributor_id: dist, surgery_at: iso(surgery),
      patient_ref: opts.patient || `MRN-${hospKey.slice(0, 1)}${Math.floor(30000 + R() * 9000)}`, side: opts.side || "right",
      case_id: opts.case_id || null, notes: opts.notes || "" }, iso(now - (opts.ageH || 30) * H));
    if (upTo === "requested") return id;
    acceptKit(dU, id, iso(now - 26 * H)); if (upTo === "accepted") return id;
    for (const s of JSON.parse(getKitRaw(id).sizes_json)) ensureStock(dist, s, iso(now));
    packKit(dU, id, iso(now - 24 * H)); if (upTo === "packed") return id;
    dispatchKit(dU, id, iso(now - (opts.dispatchedAgoH || 20) * H)); if (upTo === "dispatched") return id;
    const items = all("SELECT * FROM kit_items WHERE kit_id=?", id);
    receiveKit(U(ops), id, opts.damagedFirst ? { [items[0].unit_id]: "damaged" } : {}, iso(surgery - (opts.receivedBeforeH || 60) * H)); if (upTo === "received") return id;
    recordUsage(U(ops), id, [items.find((it) => it.size_id === (opts.used || predicted)).unit_id], iso(surgery + 2 * H)); if (upTo === "used") return id;
    returnKit(U(ops), id, iso(surgery + 20 * H)); if (upTo === "returned") return id;
    reconcileKit(dU, id, [], iso(surgery + 40 * H)); return id;
  };
  stage("Metro Ortho Center", 6, "high", 100, "requested", { case_id: "clinical_xray_biplanar_femur", side: "left", ageH: 3 });
  stage("Metro Ortho Center", 6, "medium", 75, "accepted");
  stage("Metro Ortho Center", 4, "high", 52, "dispatched", { dispatchedAgoH: 4 });
  stage("Metro Ortho Center", 5, "high", 18, "received", { receivedBeforeH: 21, notes: "Received late — rep delivered evening before" });
  stage("District General Hospital", 6, "low", 6, "received", { receivedBeforeH: 70, damagedFirst: true });
  stage("District General Hospital", 5, "high", -20, "used", { used: 5 });
  stage("Regional Trauma Institute", 6, "medium", -50, "returned", { used: 6 });
  stage("Regional Trauma Institute", 4, "high", -90, "reconciled", { used: 4 });
  stage("Regional Trauma Institute", 7, "medium", 130, "requested", { ageH: 1 });
  return true;
}
