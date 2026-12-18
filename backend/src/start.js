// Entry point: load .env, create the tables (SQLite working copy), connect Supabase (if set), then start the server.
import fs from "node:fs";
import path from "node:path";
for (const p of [path.resolve(process.cwd(), ".env"), path.resolve(process.cwd(), "..", ".env")]) {
  if (fs.existsSync(p) && typeof process.loadEnvFile === "function") process.loadEnvFile(p);
}
// These modules only create their tables; nothing listens yet.
const platform = await import("./platformDb.js");
await import("./patientCases.js");
await import("./reconstruct.js");
const tracking = await import("./db.js");
if (platform.seedIfEmpty()) console.log("Platform database seeded with synthetic demo organisations and kits.");

const { initDatabase } = await import("./supabaseSync.js");
console.log(`[db] ${await initDatabase({ platform: platform.db, tracking: tracking.db })}`);
await import("./server.js");
