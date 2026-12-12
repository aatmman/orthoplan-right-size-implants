// Keeps the SQLite database files safe on free hosts whose disk is wiped on restart.
// If SUPABASE_URL and SUPABASE_SERVICE_KEY are set: on start, download the last saved copy from
// Supabase Storage (bucket SUPABASE_BUCKET, default "orthoplan-db"); after any change, upload a fresh
// copy (at most every 10 s). Without those variables nothing happens (local use).
import fs from "node:fs";
import path from "node:path";

const URL_ = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const KEY = process.env.SUPABASE_SERVICE_KEY || "";
const BUCKET = process.env.SUPABASE_BUCKET || "orthoplan-db";
export const backupEnabled = !!(URL_ && KEY);
const DATA_DIR = process.env.DATA_DIR || path.resolve(process.cwd(), "..", "data");
const FILES = ["platform.db", "tracking.db"];
const headers = () => ({ Authorization: `Bearer ${KEY}`, apikey: KEY });

export async function restoreFromCloud() {
  if (!backupEnabled) return "off";
  fs.mkdirSync(DATA_DIR, { recursive: true });
  let got = 0;
  for (const f of FILES) {
    try {
      const r = await fetch(`${URL_}/storage/v1/object/${BUCKET}/${f}`, { headers: headers() });
      if (!r.ok) continue;
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > 0) {
        fs.writeFileSync(path.join(DATA_DIR, f), buf);
        for (const ext of ["-wal", "-shm"]) fs.rmSync(path.join(DATA_DIR, f + ext), { force: true });
        got++;
      }
    } catch (e) {
      console.warn(`[backup] restore ${f} failed: ${e.message}`);
    }
  }
  return got ? `restored ${got} file(s)` : "no saved copy yet";
}

let timer = null;
let dbs = [];
export function registerForBackup(name, db) {
  dbs.push({ name, db });
}

async function upload() {
  timer = null;
  for (const { name, db } of dbs) {
    const tmp = path.join(DATA_DIR, `.${name}.snapshot`);
    try {
      fs.rmSync(tmp, { force: true });
      db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`); // consistent copy while the app keeps running
      const body = fs.readFileSync(tmp);
      const r = await fetch(`${URL_}/storage/v1/object/${BUCKET}/${name}`, {
        method: "POST", headers: { ...headers(), "Content-Type": "application/octet-stream", "x-upsert": "true" }, body,
      });
      if (!r.ok) console.warn(`[backup] upload ${name} HTTP ${r.status}`);
    } catch (e) {
      console.warn(`[backup] upload ${name} failed: ${e.message}`);
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  }
}

export function scheduleBackup() {
  if (!backupEnabled || timer) return;
  timer = setTimeout(upload, 10000);
}
