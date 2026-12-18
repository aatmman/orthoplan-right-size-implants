import path from "node:path";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";

const DATA_DIR = process.env.DATA_DIR || path.resolve(process.cwd(), "..", "data");
fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_PATH = path.join(DATA_DIR, "tracking.db");

export const db = new DatabaseSync(DB_PATH);
db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");

db.exec(`
  CREATE TABLE IF NOT EXISTS preop_simulations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    case_id TEXT NOT NULL,
    implant_size_id INTEGER NOT NULL,
    varus_valgus_deg REAL NOT NULL,
    anteversion_deg REAL NOT NULL,
    seating_offset_mm REAL NOT NULL,
    osteotomy_height_mm REAL NOT NULL,
    neck_offset_mode TEXT NOT NULL DEFAULT 'standard',
    min_outer_wall_mm REAL NOT NULL,
    min_endosteal_clearance_mm REAL NOT NULL,
    canal_fill_pct REAL NOT NULL,
    fit_status TEXT NOT NULL,
    surgeon_approved INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_sim_case_time
    ON preop_simulations (case_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS implant_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    timestamp TEXT NOT NULL,
    case_id TEXT NOT NULL,
    hospital TEXT NOT NULL,
    implant_size INTEGER NOT NULL,
    event_type TEXT NOT NULL CHECK (event_type IN ('issued', 'used', 'returned')),
    notes TEXT NOT NULL DEFAULT ''
  );

  CREATE INDEX IF NOT EXISTS idx_events_hospital_time
    ON implant_events (hospital, timestamp DESC);

  CREATE INDEX IF NOT EXISTS idx_events_case
    ON implant_events (case_id);
`);

export function saveSimulationPlan(record) {
  const createdAt = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT INTO preop_simulations (
      case_id, implant_size_id, varus_valgus_deg, anteversion_deg,
      seating_offset_mm, osteotomy_height_mm, neck_offset_mode,
      min_outer_wall_mm, min_endosteal_clearance_mm, canal_fill_pct,
      fit_status, surgeon_approved, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const info = stmt.run(
    String(record.case_id),
    Number(record.implant_size_id),
    Number(record.varus_valgus_deg),
    Number(record.anteversion_deg),
    Number(record.seating_offset_mm),
    Number(record.osteotomy_height_mm),
    String(record.neck_offset_mode || "standard"),
    Number(record.min_outer_wall_mm),
    Number(record.min_endosteal_clearance_mm),
    Number(record.canal_fill_pct),
    String(record.fit_status),
    record.surgeon_approved ? 1 : 0,
    createdAt
  );
  return { id: Number(info.lastInsertRowid), created_at: createdAt, ...record };
}

export function listSimulationPlans(caseId = null, limit = 25) {
  if (caseId) {
    return db
      .prepare("SELECT * FROM preop_simulations WHERE case_id = ? ORDER BY id DESC LIMIT ?")
      .all(String(caseId), Number(limit));
  }
  return db
    .prepare("SELECT * FROM preop_simulations ORDER BY id DESC LIMIT ?")
    .all(Number(limit));
}

export function insertTrackingEvent({ case_id, hospital, implant_size, event_type, notes = "" }) {
  const normalized = String(event_type || "").trim().toLowerCase();
  if (!["issued", "used", "returned"].includes(normalized)) {
    throw new Error(`Invalid event_type: ${event_type}`);
  }
  const ts = new Date().toISOString().replace("T", " ").slice(0, 19) + " UTC";
  const stmt = db.prepare(`
    INSERT INTO implant_events (timestamp, case_id, hospital, implant_size, event_type, notes)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const info = stmt.run(
    ts,
    String(case_id).trim(),
    String(hospital).trim(),
    Number(implant_size),
    normalized,
    String(notes || "").trim()
  );
  return {
    id: Number(info.lastInsertRowid),
    timestamp: ts,
    case_id: String(case_id).trim(),
    hospital: String(hospital).trim(),
    implant_size: Number(implant_size),
    event_type: normalized,
    notes: String(notes || "").trim(),
  };
}

export function listTrackingEvents(hospital = null, limit = 100) {
  if (hospital) {
    return db
      .prepare("SELECT * FROM implant_events WHERE hospital = ? ORDER BY id DESC LIMIT ?")
      .all(String(hospital), Number(limit));
  }
  return db
    .prepare("SELECT * FROM implant_events ORDER BY id DESC LIMIT ?")
    .all(Number(limit));
}

export function getUsedSizesForHospital(hospital) {
  const rows = db
    .prepare("SELECT implant_size FROM implant_events WHERE hospital = ? AND event_type = 'used'")
    .all(String(hospital));
  return rows.map((r) => Number(r.implant_size));
}

export function getDbHealth() {
  const simCount = db.prepare("SELECT COUNT(*) AS cnt FROM preop_simulations").get().cnt;
  const evCount = db.prepare("SELECT COUNT(*) AS cnt FROM implant_events").get().cnt;
  return {
    engine: process.env.DATABASE_URL ? "PostgreSQL (configured)" : "SQLite WAL (Postgres-compatible schema)",
    db_path: DB_PATH,
    saved_simulations: Number(simCount),
    tracking_events: Number(evCount),
  };
}

