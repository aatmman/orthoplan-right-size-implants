// Supabase (Postgres) as the app's database.
//
// How it works (simple version):
//  - Supabase holds the real data, in normal Postgres tables (see supabase/schema.sql).
//  - The backend keeps a fast local working copy in SQLite (node:sqlite) so every route stays simple and synchronous.
//  - On start: if Supabase already has data, the local copy is rebuilt from Supabase. If Supabase is still empty,
//    the local (seeded demo) data is uploaded once.
//  - After every change: only the rows that changed are written to Supabase (upsert), and deleted rows are deleted,
//    within about 2 seconds. A check also runs every 30 s to catch background jobs (e.g. Build 3D).
//  - 3D files (case_files) go to a private Supabase Storage bucket; the case_files table keeps the index.
//  - app_config also lets this Mac publish the address of its X-ray -> 3D model service (see scripts/serve_models_online.sh).
//
// Turn on with SUPABASE_URL + SUPABASE_SERVICE_KEY (the secret / service-role key, server only, never in the frontend).
// DB_MODE=local forces local-only SQLite even when those are set. Without them: local SQLite only, as before.
import crypto from "node:crypto";

const URL_ = (process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
const KEY = (process.env.SUPABASE_SERVICE_KEY || "").trim();
const FILES_BUCKET = process.env.SUPABASE_FILES_BUCKET || "case-files";
export const supabaseConfigured = Boolean(URL_ && KEY);
let enabled = supabaseConfigured && (process.env.DB_MODE || "").toLowerCase() !== "local";

// Parents before children (upserts in this order, deletes in reverse).
const TABLES = [
  { db: "platform", name: "organizations", pk: ["id"] },
  { db: "platform", name: "users", pk: ["id"] },
  { db: "platform", name: "products", pk: ["size_id"] },
  { db: "platform", name: "units", pk: ["id"] },
  { db: "platform", name: "patient_cases", pk: ["id"], chunk: 1 },
  { db: "platform", name: "kit_requests", pk: ["id"] },
  { db: "platform", name: "kit_items", pk: ["id"] },
  { db: "platform", name: "invoices", pk: ["id"] },
  { db: "platform", name: "recalls", pk: ["id"] },
  { db: "platform", name: "events", pk: ["id"] },
  { db: "platform", name: "case_files", pk: ["case_id", "name"], files: true },
  { db: "tracking", name: "preop_simulations", pk: ["id"] },
  { db: "tracking", name: "implant_events", pk: ["id"] },
];

const state = { mode: enabled ? "supabase" : "local", last_sync_at: null, last_error: null, synced_rows: 0, started: false };
const snap = new Map(); // table -> Map(pkKey -> hash)
let dbs = {};
let dirty = false, timer = null, running = null;

export const runtime = { modelUrl: "", modelKey: "", modelSeenAt: null };

const qi = (c) => `"${c.replace(/"/g, '""')}"`;
const sha = (s) => crypto.createHash("sha1").update(s).digest("hex");
const pkKey = (t, r) => JSON.stringify(t.pk.map((c) => r[c]));

function headers(extra = {}) {
  const h = { apikey: KEY, "Content-Type": "application/json", ...extra };
  if (!KEY.startsWith("sb_")) h.Authorization = `Bearer ${KEY}`; // legacy JWT keys also go in Authorization
  return h;
}

async function call(method, url, { body, raw, extra, timeout = 60000 } = {}) {
  const r = await fetch(url, {
    method, headers: headers(extra),
    body: raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  if (!r.ok) {
    const t = (await r.text()).slice(0, 300);
    const err = new Error(`${method} ${url.replace(URL_, "").split("?")[0]} -> HTTP ${r.status}: ${t}`);
    err.status = r.status; err.body = t;
    throw err;
  }
  return r;
}
const rest = (method, q, opts) => call(method, `${URL_}/rest/v1/${q}`, opts);

function columns(t) {
  return dbs[t.db].prepare(`PRAGMA table_info(${qi(t.name)})`).all().map((c) => c.name);
}

function hashRow(t, r) {
  if (t.files) return sha(`${r.mime}|${r.created_at}|${r.data ? sha(Buffer.from(r.data)) : ""}`);
  return sha(JSON.stringify(r));
}

function readLocal(t) {
  const rows = dbs[t.db].prepare(`SELECT * FROM ${qi(t.name)}`).all();
  const m = new Map();
  for (const r of rows) m.set(pkKey(t, r), { row: r, hash: hashRow(t, r) });
  return m;
}

const filePath = (r) => `${encodeURIComponent(r.case_id)}/${encodeURIComponent(r.name)}`;

async function upsertRows(t, rows) {
  if (!rows.length) return;
  if (t.files) {
    for (const r of rows) {
      const p = filePath(r);
      await call("POST", `${URL_}/storage/v1/object/${FILES_BUCKET}/${p}`, {
        raw: Buffer.from(r.data), extra: { "Content-Type": r.mime || "application/octet-stream", "x-upsert": "true" }, timeout: 120000,
      });
      await rest("POST", `case_files?on_conflict=case_id,name`, {
        body: [{ case_id: r.case_id, name: r.name, mime: r.mime, size_bytes: Buffer.from(r.data).length, storage_path: p, created_at: r.created_at }],
        extra: { Prefer: "resolution=merge-duplicates,return=minimal" },
      });
    }
    return;
  }
  const size = t.chunk || 500;
  for (let i = 0; i < rows.length; i += size) {
    await rest("POST", `${t.name}?on_conflict=${t.pk.join(",")}`, {
      body: rows.slice(i, i + size), extra: { Prefer: "resolution=merge-duplicates,return=minimal" }, timeout: 120000,
    });
  }
}

const lit = (v) => (typeof v === "number" ? String(v) : `"${String(v).replace(/(["\\])/g, "\\$1")}"`);

async function deleteRows(t, keys) {
  if (!keys.length) return;
  const vals = keys.map((k) => JSON.parse(k));
  if (t.pk.length === 1) {
    for (let i = 0; i < vals.length; i += 100) {
      const list = vals.slice(i, i + 100).map((v) => lit(v[0])).join(",");
      await rest("DELETE", `${t.name}?${t.pk[0]}=in.(${encodeURIComponent(list)})`, { extra: { Prefer: "return=minimal" } });
    }
    return;
  }
  for (const v of vals) {
    const q = t.pk.map((c, i) => `${c}=eq.${encodeURIComponent(v[i])}`).join("&");
    await rest("DELETE", `${t.name}?${q}`, { extra: { Prefer: "return=minimal" } });
    if (t.files) {
      await call("DELETE", `${URL_}/storage/v1/object/${FILES_BUCKET}`, {
        body: { prefixes: [`${encodeURIComponent(v[0])}/${encodeURIComponent(v[1])}`] },
      }).catch(() => {});
    }
  }
}

// Push local changes to Supabase. Each table's snapshot only moves forward when its writes succeed.
async function pushChanges() {
  let changed = 0;
  const cur = new Map(TABLES.map((t) => [t.name, readLocal(t)]));
  for (const t of TABLES) {
    const now = cur.get(t.name), old = snap.get(t.name) || new Map();
    const ups = [];
    for (const [k, v] of now) if (old.get(k) !== v.hash) ups.push(v);
    if (!ups.length) continue;
    await upsertRows(t, ups.map((v) => v.row));
    for (const [k, v] of now) if (old.get(k) !== v.hash) old.set(k, v.hash);
    snap.set(t.name, old);
    changed += ups.length;
  }
  for (const t of [...TABLES].reverse()) {
    const now = cur.get(t.name), old = snap.get(t.name) || new Map();
    const gone = [...old.keys()].filter((k) => !now.has(k));
    if (!gone.length) continue;
    await deleteRows(t, gone);
    for (const k of gone) old.delete(k);
    changed += gone.length;
  }
  return changed;
}

async function fetchAll(t) {
  const out = [];
  const order = t.pk.map((c) => `${c}.asc`).join(",");
  for (let from = 0; ; from += 1000) {
    const r = await rest("GET", `${t.name}?select=*&order=${order}&offset=${from}&limit=1000`, { timeout: 120000 });
    const rows = await r.json();
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

// Rebuild the local copy from Supabase.
async function pullAll() {
  const data = {};
  for (const t of TABLES) {
    const rows = await fetchAll(t);
    if (t.files) {
      const withData = [];
      for (const r of rows) {
        try {
          const resp = await call("GET", `${URL_}/storage/v1/object/${FILES_BUCKET}/${r.storage_path}`, { timeout: 120000 });
          withData.push({ case_id: r.case_id, name: r.name, mime: r.mime, created_at: r.created_at, data: new Uint8Array(await resp.arrayBuffer()) });
        } catch (e) {
          console.warn(`[db] could not download ${r.storage_path}: ${e.message}`);
        }
      }
      data[t.name] = withData;
    } else data[t.name] = rows;
  }
  for (const which of ["platform", "tracking"]) {
    const h = dbs[which];
    h.exec("PRAGMA foreign_keys = OFF;");
    h.exec("BEGIN");
    try {
      for (const t of TABLES.filter((x) => x.db === which)) {
        const cols = columns(t);
        h.exec(`DELETE FROM ${qi(t.name)}`);
        const stmt = h.prepare(`INSERT INTO ${qi(t.name)} (${cols.map(qi).join(",")}) VALUES (${cols.map(() => "?").join(",")})`);
        for (const r of data[t.name]) stmt.run(...cols.map((c) => (r[c] === undefined ? null : r[c])));
      }
      h.exec("COMMIT");
    } catch (e) {
      h.exec("ROLLBACK");
      throw e;
    } finally {
      h.exec("PRAGMA foreign_keys = ON;");
    }
  }
  let n = 0;
  for (const t of TABLES) {
    const m = new Map();
    for (const [k, v] of readLocal(t)) m.set(k, v.hash);
    snap.set(t.name, m);
    n += m.size;
  }
  return n;
}

async function getConfig(keys) {
  const r = await rest("GET", `app_config?select=key,value,updated_at&key=in.(${keys.join(",")})`);
  const out = {};
  for (const row of await r.json()) out[row.key] = row;
  return out;
}
async function setConfig(key, value) {
  await rest("POST", "app_config?on_conflict=key", {
    body: [{ key, value, updated_at: new Date().toISOString() }],
    extra: { Prefer: "resolution=merge-duplicates,return=minimal" },
  });
}

async function ensureBucket() {
  try {
    await call("POST", `${URL_}/storage/v1/bucket`, { body: { id: FILES_BUCKET, name: FILES_BUCKET, public: false } });
  } catch (e) {
    if (!/already exists|Duplicate|409/i.test(`${e.status} ${e.body}`)) console.warn(`[db] files bucket: ${e.message}`);
  }
}

// Called once at start, after the SQLite tables exist and the demo seed ran.
export async function initDatabase(handles) {
  dbs = handles;
  state.started = true;
  if (supabaseConfigured) refreshRuntime().catch(() => {});
  if (!enabled) return supabaseConfigured ? "local SQLite only (DB_MODE=local)" : "local SQLite only (Supabase not set)";
  try {
    const known = new Set(TABLES.map((t) => t.name));
    for (const [which, h] of Object.entries(dbs)) {
      for (const { name } of h.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all()) {
        if (!known.has(name)) console.warn(`[db] table ${which}.${name} is not synced to Supabase`);
      }
    }
    await ensureBucket();
    const cfg = await getConfig(["db_initialized"]);
    if (cfg.db_initialized?.value === "true") {
      const n = await pullAll();
      state.last_sync_at = new Date().toISOString();
      return `Supabase: loaded ${n} rows`;
    }
    for (const t of TABLES) snap.set(t.name, new Map()); // empty Supabase: upload everything once
    const n = await pushChanges();
    await setConfig("db_initialized", "true");
    state.last_sync_at = new Date().toISOString();
    return `Supabase was empty: uploaded ${n} rows`;
  } catch (e) {
    enabled = false;
    state.mode = "local";
    state.last_error = e.message;
    const hint = /PGRST20|42P01|does not exist|schema cache/i.test(e.message)
      ? " -> run supabase/schema.sql in the Supabase SQL editor first" : "";
    return `Supabase not reachable, running on local SQLite only: ${e.message}${hint}`;
  }
}

async function syncNow() {
  if (!enabled) return;
  if (running) { dirty = true; return running; }
  dirty = false;
  running = (async () => {
    try {
      const n = await pushChanges();
      state.synced_rows += n;
      state.last_sync_at = new Date().toISOString();
      state.last_error = null;
    } catch (e) {
      state.last_error = e.message;
      console.warn(`[db] sync failed (will retry): ${e.message}`);
      dirty = true;
    } finally {
      running = null;
    }
    if (dirty) schedule(state.last_error ? 15000 : 2000);
  })();
  return running;
}

function schedule(ms) {
  if (!enabled || timer) return;
  timer = setTimeout(() => { timer = null; syncNow(); }, ms);
}

export function markChanged() { dirty = true; schedule(1500); }

// Express middleware: any successful write request -> sync soon.
export function syncMiddleware(req, res, next) {
  if (enabled && req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS") {
    res.on("finish", () => { if (res.statusCode < 400) markChanged(); });
  }
  next();
}

export function databaseStatus() {
  return { ...state, mode: enabled ? "supabase" : "local", pending: dirty || Boolean(running) };
}

// The X-ray -> 3D model service address, published by the Mac (scripts/serve_models_online.sh).
async function refreshRuntime() {
  const c = await getConfig(["model_service_url", "model_service_key"]);
  runtime.modelUrl = (c.model_service_url?.value || "").replace(/\/+$/, "");
  runtime.modelKey = c.model_service_key?.value || "";
  runtime.modelSeenAt = c.model_service_url?.updated_at || null;
}

if (supabaseConfigured) {
  setInterval(() => refreshRuntime().catch(() => {}), 20000).unref();
}
setInterval(() => { if (enabled && state.started) { dirty = true; schedule(0); } }, 30000).unref();

// Render/Docker stop the server with SIGTERM: save pending changes first (max ~8 s).
for (const sig of ["SIGTERM", "SIGINT"]) {
  process.once(sig, async () => {
    if (enabled && state.started) {
      await Promise.race([syncNow(), new Promise((r) => setTimeout(r, 8000))]).catch(() => {});
    }
    process.exit(0);
  });
}
