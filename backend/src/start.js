// Entry point: restore the saved database (if cloud backup is set up), then start the server.
import fs from "node:fs";
import path from "node:path";
for (const p of [path.resolve(process.cwd(), ".env"), path.resolve(process.cwd(), "..", ".env")]) {
  if (fs.existsSync(p) && typeof process.loadEnvFile === "function") process.loadEnvFile(p);
}
const { restoreFromCloud } = await import("./cloudBackup.js");
console.log(`[backup] ${await restoreFromCloud()}`);
await import("./server.js");
