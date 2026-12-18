#!/usr/bin/env node
// End-to-end API smoke test for the OrthoPlan backend. Plain Node (18+), no extra packages.
//
//   node scripts/smoke_test.mjs [BASE_URL] [--destructive] [--no-3d]
//
// BASE_URL defaults to http://127.0.0.1:4100. Uses the synthetic demo logins (password Demo@1234,
// or DEMO_PASSWORD). It calls every backend route for each role that should use it, checks that
// other roles are refused (401/403/404, never 500), walks the full kit lifecycle, builds a 3D knee
// from the demo films (front + side), and tries bad input. Things it creates are removed where the
// API allows it (patient cases, kit requests are cancelled). Finished kits, invoices, saved
// simulations and tracking events have no delete API and stay behind (they are labelled "SMOKE").
// --destructive also runs steps that cannot be undone through the API: a recall (quarantines a lot),
// retiring a unit, and registering a new user. Only use it on a throwaway copy of the data.
// Exit code 1 if any check fails.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const BASE = (args.find((a) => !a.startsWith("--")) || "http://127.0.0.1:4100").replace(/\/+$/, "");
const DESTRUCTIVE = args.includes("--destructive");
const SKIP_3D = args.includes("--no-3d");
const PW = process.env.DEMO_PASSWORD || "Demo@1234";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TAG = `SMOKE-${Date.now().toString(36).toUpperCase()}`;

let pass = 0;
const failures = [];
const c = { g: (s) => `\x1b[32m${s}\x1b[0m`, r: (s) => `\x1b[31m${s}\x1b[0m`, d: (s) => `\x1b[2m${s}\x1b[0m`, b: (s) => `\x1b[1m${s}\x1b[0m` };
const section = (t) => console.log(`\n${c.b(t)}`);

function check(name, ok, detail = "") {
  if (ok) {
    pass++;
    console.log(`${c.g("PASS")} ${name}`);
  } else {
    failures.push(`${name}${detail ? ` — ${detail}` : ""}`);
    console.log(`${c.r("FAIL")} ${name}${detail ? c.d(` — ${detail}`) : ""}`);
  }
  return ok;
}

/** One HTTP call. Never throws: network errors come back as status 0. */
async function call(method, p, { token, body, raw, headers = {}, timeout = 60000 } = {}) {
  const h = { ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  let payload = raw;
  if (body !== undefined && raw === undefined) {
    h["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetch(`${BASE}${p}`, { method, headers: h, body: payload, signal: ctl.signal });
    const buf = Buffer.from(await r.arrayBuffer());
    const text = buf.toString("utf8");
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: r.status, json, text, buf, type: r.headers.get("content-type") || "" };
  } catch (e) {
    return { status: 0, json: null, text: String(e.message || e), buf: Buffer.alloc(0), type: "" };
  } finally {
    clearTimeout(t);
  }
}

const brief = (r) => `HTTP ${r.status} ${(r.json?.error || r.json?.detail || r.text || "").toString().slice(0, 160)}`;
/** Expect one of the statuses. */
function expect(name, r, statuses) {
  const list = [].concat(statuses);
  return check(`${name} -> ${list.join("/")}`, list.includes(r.status), brief(r));
}
/** A refusal: 401/403/404/409/400 with a JSON error, never 5xx. */
function denied(name, r, statuses = [401, 403, 404]) {
  const list = [].concat(statuses);
  return check(`${name} refused (${list.join("/")})`, list.includes(r.status) && !!r.json?.error, brief(r));
}
/** Bad input: any 4xx with a JSON error message (not 5xx, not a crash). */
function bad(name, r, allowed = null) {
  const ok = allowed ? [].concat(allowed).includes(r.status) : r.status >= 400 && r.status < 500;
  return check(`${name} -> 4xx`, ok && !!(r.json?.error || r.json?.detail), brief(r));
}
/** Upstream / AI failure is allowed, but it must be a clear JSON error, not a crash. */
function graceful(name, r) {
  const ok = (r.status >= 200 && r.status < 300) || (r.status >= 400 && !!r.json?.error);
  return check(`${name} handled (2xx or JSON error)`, ok, brief(r));
}

const dataUrl = (file) => `data:image/png;base64,${fs.readFileSync(file).toString("base64")}`;
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
const inDays = (d) => new Date(Date.now() + d * 86400000).toISOString();

const ROLES = {
  surgeon: "surgeon@metro.demo",
  ops: "ot@metro.demo",
  dist: "ops@westernortho.demo",
  dist2: "ops@deccansurgical.demo",
  mfr: "quality@meridian.demo",
  surgeon2: "surgeon@district.demo",
};
const T = {};
const U = {};
const cleanup = { cases: new Set(), kits: new Set() };

async function main() {
  console.log(c.b(`OrthoPlan API smoke test -> ${BASE}${DESTRUCTIVE ? " (destructive)" : ""}`));

  // ------------------------------------------------------------------ health
  section("Health");
  {
    const root = await call("GET", "/");
    check("GET / answers", root.status === 200, brief(root));
    const h = await call("GET", "/api/health");
    if (!expect("GET /api/health", h, 200)) throw new Error(`Backend not reachable at ${BASE}`);
    check("health: gateway ok", h.json?.gateway === "ok");
    check("health: geometry service ok", h.json?.geometry_service?.status === "ok", JSON.stringify(h.json?.geometry_service).slice(0, 120));
    check("health: not-for-clinical-use label", /not for clinical use/i.test(h.json?.geometry_service?.disclaimer || ""));
    check("health: biplanar notice", /biplanar/i.test(h.json?.geometry_service?.biplanar_notice || ""));
    const m = await call("GET", "/api/ai/models");
    check("GET /api/ai/models lists models", m.status === 200 && Array.isArray(m.json?.models) && m.json.models.length > 0, brief(m));
    const nf = await call("GET", "/api/v1/does-not-exist");
    check("unknown API route -> 404 (not 500)", nf.status === 404, brief(nf));
  }

  // ------------------------------------------------------------------ auth
  section("Auth");
  {
    const orgs = await call("GET", "/api/v1/auth/organizations");
    check("GET /auth/organizations (public)", orgs.status === 200 && orgs.json?.organizations?.length > 0, brief(orgs));
    check("public org list hides extra fields", orgs.json?.organizations?.every((o) => Object.keys(o).sort().join() === "city,id,name,type"));
    for (const [k, email] of Object.entries(ROLES)) {
      const r = await call("POST", "/api/v1/auth/login", { body: { email, password: PW } });
      if (expect(`login ${k} (${email})`, r, 200)) {
        T[k] = r.json.token;
        U[k] = r.json.user;
      }
      check(`login ${k}: no password hash in response`, !JSON.stringify(r.json || {}).includes("scrypt$"));
    }
    if (!T.surgeon || !T.ops || !T.dist || !T.mfr) throw new Error("Demo logins failed; cannot continue.");
    check("roles are as expected", U.surgeon.role === "surgeon" && U.ops.role === "hospital_ops" && U.dist.role === "distributor_ops" && U.mfr.role === "manufacturer_ops");

    denied("login wrong password", await call("POST", "/api/v1/auth/login", { body: { email: `nobody-${TAG}@x.demo`, password: "wrong-password" } }), 401);
    bad("login empty body", await call("POST", "/api/v1/auth/login", { body: {} }), [400, 401]);
    bad("login huge email", await call("POST", "/api/v1/auth/login", { body: { email: "a".repeat(200000) + "@x.demo", password: "x" } }), [400, 401]);
    bad("login non-string fields", await call("POST", "/api/v1/auth/login", { body: { email: { $ne: 1 }, password: ["x"] } }), [400, 401]);
    bad("login invalid JSON body", await call("POST", "/api/v1/auth/login", { raw: "{not json", headers: { "Content-Type": "application/json" } }), 400);

    denied("GET /auth/me without token", await call("GET", "/api/v1/auth/me"), 401);
    denied("GET /auth/me with bad token", await call("GET", "/api/v1/auth/me", { token: "abc.def.ghi" }), 401);
    denied("GET /auth/me with tampered token", await call("GET", "/api/v1/auth/me", { token: T.surgeon.slice(0, -3) + "xyz" }), 401);
    for (const k of ["surgeon", "ops", "dist", "mfr"]) {
      const r = await call("GET", "/api/v1/auth/me", { token: T[k] });
      check(`GET /auth/me as ${k}`, r.status === 200 && r.json?.user?.email === ROLES[k], brief(r));
    }

    // profile edit, then put it back
    const before = U.ops;
    const p1 = await call("PATCH", "/api/v1/auth/me", { token: T.ops, body: { name: `${before.name} ${TAG}`, title: "Smoke title" } });
    check("PATCH /auth/me updates name", p1.status === 200 && p1.json?.user?.name === `${before.name} ${TAG}`, brief(p1));
    bad("PATCH /auth/me empty name", await call("PATCH", "/api/v1/auth/me", { token: T.ops, body: { name: " " } }), 400);
    const p2 = await call("PATCH", "/api/v1/auth/me", { token: T.ops, body: { name: before.name, title: before.title } });
    check("PATCH /auth/me restores profile", p2.status === 200 && p2.json?.user?.name === before.name && p2.json?.user?.title === before.title, brief(p2));
    denied("PATCH /auth/me without token", await call("PATCH", "/api/v1/auth/me", { body: { name: "X Y" } }), 401);

    // password change round trip
    bad("change-password wrong current", await call("POST", "/api/v1/auth/change-password", { token: T.ops, body: { current_password: "nope", new_password: "Something@123" } }), 400);
    bad("change-password too short", await call("POST", "/api/v1/auth/change-password", { token: T.ops, body: { current_password: PW, new_password: "short" } }), 400);
    bad("change-password missing fields", await call("POST", "/api/v1/auth/change-password", { token: T.ops, body: {} }), 400);
    const tmpPw = `Smoke@${Date.now()}`;
    const cp = await call("POST", "/api/v1/auth/change-password", { token: T.ops, body: { current_password: PW, new_password: tmpPw } });
    expect("change-password to temporary", cp, 200);
    if (cp.status === 200) {
      expect("login with temporary password", await call("POST", "/api/v1/auth/login", { body: { email: ROLES.ops, password: tmpPw } }), 200);
      expect("change-password back to demo password", await call("POST", "/api/v1/auth/change-password", { token: T.ops, body: { current_password: tmpPw, new_password: PW } }), 200);
      expect("login with demo password again", await call("POST", "/api/v1/auth/login", { body: { email: ROLES.ops, password: PW } }), 200);
    }

    // register: validation (creates nothing)
    const hosp = orgs.json.organizations.find((o) => o.type === "hospital");
    const dist = orgs.json.organizations.find((o) => o.type === "distributor");
    bad("register no org", await call("POST", "/api/v1/auth/register", { body: { name: "Smoke Tester", email: `x${TAG}@t.demo`, password: "Smoke@12345" } }), 400);
    bad("register wrong role for org", await call("POST", "/api/v1/auth/register", { body: { name: "Smoke Tester", email: `x${TAG}@t.demo`, password: "Smoke@12345", org_id: dist.id, role: "surgeon" } }), 400);
    bad("register bad email", await call("POST", "/api/v1/auth/register", { body: { name: "Smoke Tester", email: "not-an-email", password: "Smoke@12345", org_id: hosp.id, role: "surgeon" } }), 400);
    bad("register short password", await call("POST", "/api/v1/auth/register", { body: { name: "Smoke Tester", email: `x${TAG}@t.demo`, password: "123", org_id: hosp.id, role: "surgeon" } }), 400);
    bad("register duplicate email", await call("POST", "/api/v1/auth/register", { body: { name: "Smoke Tester", email: ROLES.surgeon, password: "Smoke@12345", org_id: hosp.id, role: "surgeon" } }), 409);
    bad("register org as object", await call("POST", "/api/v1/auth/register", { body: { name: "Smoke Tester", email: `x${TAG}@t.demo`, password: "Smoke@12345", org_id: { a: 1 }, role: "surgeon" } }), 400);
    bad("register empty body", await call("POST", "/api/v1/auth/register", { body: {} }), 400);
    bad("register huge name", await call("POST", "/api/v1/auth/register", { body: { name: "n".repeat(100000), email: ROLES.surgeon, password: "Smoke@12345", org_id: hosp.id, role: "surgeon" } }), [400, 409]);
    if (DESTRUCTIVE) {
      const email = `smoke-${TAG.toLowerCase()}@test.demo`;
      const r = await call("POST", "/api/v1/auth/register", { body: { name: "Smoke Tester", email, password: "Smoke@12345", org_id: hosp.id, role: "hospital_ops" } });
      check("register new user (destructive)", r.status === 201 && !!r.json?.token && r.json?.user?.role === "hospital_ops", brief(r));
      expect("new user can sign in", await call("POST", "/api/v1/auth/login", { body: { email, password: "Smoke@12345" } }), 200);
    }
  }

  // ------------------------------------------------------------------ reference data
  section("Reference data");
  let distributors = [];
  {
    for (const k of ["surgeon", "ops", "dist", "mfr"]) {
      const o = await call("GET", "/api/v1/organizations", { token: T[k] });
      check(`GET /organizations as ${k}`, o.status === 200 && o.json?.organizations?.length > 0, brief(o));
      const p = await call("GET", "/api/v1/products", { token: T[k] });
      check(`GET /products as ${k}`, p.status === 200 && p.json?.products?.length === 9, brief(p));
    }
    const d = await call("GET", "/api/v1/organizations?type=distributor", { token: T.surgeon });
    distributors = d.json?.organizations || [];
    check("GET /organizations?type=distributor", distributors.length > 0 && distributors.every((o) => o.type === "distributor"), brief(d));
    denied("GET /organizations without token", await call("GET", "/api/v1/organizations"), 401);
    denied("GET /products without token", await call("GET", "/api/v1/products"), 401);
    const rec = await call("GET", "/api/v1/kits/recommend?predicted=5&confidence=low", { token: T.surgeon });
    check("GET /kits/recommend predicted 5 low -> 3..7", rec.status === 200 && JSON.stringify(rec.json?.sizes) === "[3,4,5,6,7]", brief(rec));
    const rec2 = await call("GET", "/api/v1/kits/recommend?predicted=abc", { token: T.surgeon });
    check("GET /kits/recommend bad number -> no crash", rec2.status === 200 || (rec2.status === 400 && rec2.json?.error), brief(rec2));
  }
  const myDist = distributors.find((o) => o.id === U.dist.org_id);
  const otherDist = distributors.find((o) => o.id === U.dist2?.org_id);

  // ------------------------------------------------------------------ kit lifecycle
  section("Kit lifecycle (requested -> accepted -> packed -> dispatched -> received -> used -> returned -> reconciled)");
  const kitBody = (extra = {}) => ({ predicted_size: 5, confidence: "medium", distributor_id: myDist.id, surgery_at: inDays(5), patient_ref: `${TAG}-K`, side: "left", notes: "smoke test", ...extra });
  async function newKit(label, extra) {
    const r = await call("POST", "/api/v1/kits", { token: T.surgeon, body: kitBody(extra) });
    check(`create kit ${label}`, r.status === 201 && r.json?.kit?.status === "requested", brief(r));
    if (r.json?.kit?.id) cleanup.kits.add(r.json.kit.id);
    return r.json?.kit;
  }
  async function step(label, token, id, action, body, wantStatus) {
    const r = await call("POST", `/api/v1/kits/${id}/${action}`, { token, body: body || {} });
    check(`${label}: ${action} -> ${wantStatus}`, r.status === 200 && r.json?.kit?.status === wantStatus, brief(r));
    return r.json?.kit;
  }
  {
    denied("create kit as distributor", await call("POST", "/api/v1/kits", { token: T.dist, body: kitBody() }), 403);
    denied("create kit as hospital ops", await call("POST", "/api/v1/kits", { token: T.ops, body: kitBody() }), 403);
    denied("create kit as manufacturer", await call("POST", "/api/v1/kits", { token: T.mfr, body: kitBody() }), 403);
    denied("create kit without token", await call("POST", "/api/v1/kits", { body: kitBody() }), 401);
    bad("create kit size 0", await call("POST", "/api/v1/kits", { token: T.surgeon, body: kitBody({ predicted_size: 0 }) }), 400);
    bad("create kit size 'abc'", await call("POST", "/api/v1/kits", { token: T.surgeon, body: kitBody({ predicted_size: "abc" }) }), 400);
    bad("create kit no distributor", await call("POST", "/api/v1/kits", { token: T.surgeon, body: kitBody({ distributor_id: "NOPE" }) }), 400);
    bad("create kit bad date", await call("POST", "/api/v1/kits", { token: T.surgeon, body: kitBody({ surgery_at: "tomorrow-ish" }) }), 400);
    bad("create kit no patient ref", await call("POST", "/api/v1/kits", { token: T.surgeon, body: kitBody({ patient_ref: "" }) }), 400);
    bad("create kit sizes out of range", await call("POST", "/api/v1/kits", { token: T.surgeon, body: kitBody({ sizes: [0, 99, "x"] }) }), 400);
    bad("create kit distributor as object", await call("POST", "/api/v1/kits", { token: T.surgeon, body: kitBody({ distributor_id: { a: 1 } }) }), 400);
    bad("create kit size as object", await call("POST", "/api/v1/kits", { token: T.surgeon, body: kitBody({ predicted_size: { a: 5 } }) }), 400);
    {
      const r = await call("POST", "/api/v1/kits", { token: T.surgeon, body: kitBody({ case_id: { a: 1 }, procedure: ["x"], notes: { n: 1 }, sizes: [5] }) });
      check("create kit with object fields -> 201 (coerced) or 4xx, never 500", r.status === 201 || (r.status >= 400 && r.status < 500), brief(r));
      if (r.json?.kit?.id) { await call("POST", `/api/v1/kits/${r.json.kit.id}/cancel`, { token: T.surgeon }); }
    }
    bad("create kit empty body", await call("POST", "/api/v1/kits", { token: T.surgeon, body: {} }), 400);
    bad("create kit huge notes", await call("POST", "/api/v1/kits", { token: T.surgeon, body: kitBody({ predicted_size: 99, notes: "x".repeat(1_000_000) }) }), 400);

    // pick sizes the distributor really has in stock (earlier runs, recalls and implants use stock up)
    const inv0 = await call("GET", "/api/v1/inventory?status=in_stock", { token: T.dist });
    const today = new Date().toISOString().slice(0, 10);
    const usable = {};
    for (const u of inv0.json?.units || []) if (u.expiry > today && !u.at_reprocess_limit) usable[u.size_id] = (usable[u.size_id] || 0) + 1;
    const stocked = Object.keys(usable).map(Number).filter((s) => usable[s] >= 3).sort((a, b) => Math.abs(a - 5) - Math.abs(b - 5));
    check("distributor has stock in at least 3 sizes", stocked.length >= 3, JSON.stringify(usable));
    const trio = stocked.slice(0, 3).sort((a, b) => a - b);
    const kitFor = (sizes) => ({ sizes, predicted_size: sizes[Math.floor(sizes.length / 2)] });

    // Kit A: full happy path, invoice approved
    const A = await newKit("A", kitFor(trio));
    if (A) {
      // visibility
      for (const k of ["surgeon", "ops", "dist", "mfr"]) expect(`GET /kits/${A.id} as ${k}`, await call("GET", `/api/v1/kits/${A.id}`, { token: T[k] }), 200);
      denied(`GET /kits/${A.id} as other hospital surgeon`, await call("GET", `/api/v1/kits/${A.id}`, { token: T.surgeon2 }), 404);
      denied(`GET /kits/${A.id} as other distributor`, await call("GET", `/api/v1/kits/${A.id}`, { token: T.dist2 }), 404);
      const lst = await call("GET", "/api/v1/kits?status=requested", { token: T.dist });
      check("distributor sees kit A in requested list", lst.status === 200 && lst.json.kits.some((k) => k.id === A.id), brief(lst));
      const lst2 = await call("GET", "/api/v1/kits", { token: T.dist2 });
      check("other distributor does not see kit A", lst2.status === 200 && !lst2.json.kits.some((k) => k.id === A.id), brief(lst2));

      denied("pack before accept (wrong state)", await call("POST", `/api/v1/kits/${A.id}/pack`, { token: T.dist }), 409);
      denied("accept as surgeon", await call("POST", `/api/v1/kits/${A.id}/accept`, { token: T.surgeon }), 403);
      denied("accept as manufacturer", await call("POST", `/api/v1/kits/${A.id}/accept`, { token: T.mfr }), 403);
      denied("accept as other distributor", await call("POST", `/api/v1/kits/${A.id}/accept`, { token: T.dist2 }), 404);
      await step("A", T.dist, A.id, "accept", null, "accepted");
      denied("accept twice", await call("POST", `/api/v1/kits/${A.id}/accept`, { token: T.dist }), 409);
      denied("pack as hospital ops", await call("POST", `/api/v1/kits/${A.id}/pack`, { token: T.ops }), 403);
      const packed = await step("A", T.dist, A.id, "pack", null, "packed");
      check("A packed 3 units", packed?.items?.length === 3, `items=${packed?.items?.length}`);
      denied("dispatch as surgeon", await call("POST", `/api/v1/kits/${A.id}/dispatch`, { token: T.surgeon }), 403);
      await step("A", T.dist, A.id, "dispatch", null, "dispatched");
      denied("receive as distributor", await call("POST", `/api/v1/kits/${A.id}/receive`, { token: T.dist }), 403);
      denied("receive as other hospital", await call("POST", `/api/v1/kits/${A.id}/receive`, { token: T.surgeon2 }), 404);
      denied("cancel after dispatch", await call("POST", `/api/v1/kits/${A.id}/cancel`, { token: T.surgeon }), 409);
      const recd = await step("A", T.ops, A.id, "receive", { exceptions: { "not-a-unit": "damaged" } }, "received");
      const unitIds = (recd?.items || []).map((i) => i.unit_id);
      check("A received: all 3 units checked in", recd?.items?.every((i) => i.state === "received"));
      bad("usage with no units", await call("POST", `/api/v1/kits/${A.id}/usage`, { token: T.surgeon, body: { used_unit_ids: [] } }), 400);
      bad("usage with unknown unit", await call("POST", `/api/v1/kits/${A.id}/usage`, { token: T.surgeon, body: { used_unit_ids: ["NOPE-1"] } }), 400);
      bad("usage with non-list", await call("POST", `/api/v1/kits/${A.id}/usage`, { token: T.surgeon, body: { used_unit_ids: "x" } }), 400);
      denied("usage as distributor", await call("POST", `/api/v1/kits/${A.id}/usage`, { token: T.dist, body: { used_unit_ids: [unitIds[1]] } }), 403);
      const used = await step("A", T.surgeon, A.id, "usage", { used_unit_ids: [unitIds[1]] }, "used");
      check("A: one unit implanted", used?.units_used === 1, `units_used=${used?.units_used}`);
      denied("return as distributor", await call("POST", `/api/v1/kits/${A.id}/return`, { token: T.dist }), 403);
      await step("A", T.ops, A.id, "return", null, "returned");
      denied("reconcile as hospital", await call("POST", `/api/v1/kits/${A.id}/reconcile`, { token: T.ops }), 403);
      const rw = await call("POST", `/api/v1/kits/${A.id}/reconcile`, { token: T.dist, body: { missing_unit_ids: 5 } });
      check("reconcile with odd missing list -> 200 or 4xx, never 500", rw.status < 500 && rw.status > 0, brief(rw));
      const rec = rw.status === 200 ? rw.json.kit : await step("A", T.dist, A.id, "reconcile", { missing_unit_ids: [] }, "reconciled");
      const invId = rec?.invoice?.id;
      check("A: invoice raised", !!invId && rec.invoice.status === "issued" && rec.invoice.total > 0, JSON.stringify(rec?.invoice || {}).slice(0, 120));
      check("A: event trail has every step", ["requested", "accepted", "packed", "dispatched", "received", "implanted", "returned", "reconciled"].every((t) => rec?.events?.some((e) => e.type === t)));

      // invoices
      for (const k of ["ops", "dist", "mfr"]) {
        const r = await call("GET", "/api/v1/invoices", { token: T[k] });
        check(`GET /invoices as ${k} includes ${invId}`, r.status === 200 && r.json.invoices.some((i) => i.id === invId), brief(r));
      }
      const oi = await call("GET", "/api/v1/invoices", { token: T.surgeon2 });
      check("other hospital does not see the invoice", oi.status === 200 && !oi.json.invoices.some((i) => i.id === invId), brief(oi));
      denied("approve invoice as surgeon", await call("POST", `/api/v1/invoices/${invId}/approve`, { token: T.surgeon }), 403);
      denied("approve invoice as distributor", await call("POST", `/api/v1/invoices/${invId}/approve`, { token: T.dist }), 403);
      denied("approve unknown invoice", await call("POST", `/api/v1/invoices/INV-NOPE/approve`, { token: T.ops }), 404);
      denied("reissue non-disputed invoice", await call("POST", `/api/v1/invoices/${invId}/reissue`, { token: T.dist, body: { note: "x" } }), 409);
      expect("approve invoice as hospital ops", await call("POST", `/api/v1/invoices/${invId}/approve`, { token: T.ops }), 200);
      denied("approve invoice twice", await call("POST", `/api/v1/invoices/${invId}/approve`, { token: T.ops }), 409);

      // implant register and traceability
      const lot = recd.items.find((i) => i.unit_id === unitIds[1])?.lot;
      for (const k of ["ops", "dist", "mfr"]) {
        const r = await call("GET", "/api/v1/implants", { token: T[k] });
        check(`GET /implants as ${k} shows the implanted unit`, r.status === 200 && r.json.implants.some((i) => i.unit_id === unitIds[1]), brief(r));
      }
      for (const k of ["dist", "mfr"]) {
        const r = await call("GET", `/api/v1/trace/${encodeURIComponent(lot)}`, { token: T[k] });
        check(`GET /trace/${lot} as ${k}`, r.status === 200 && r.json.implanted.some((i) => i.patient_ref === `${TAG}-K`), brief(r));
      }
      denied("trace as surgeon", await call("GET", `/api/v1/trace/${encodeURIComponent(lot)}`, { token: T.surgeon }), 403);
      const tn = await call("GET", `/api/v1/trace/${encodeURIComponent("NO-SUCH-LOT")}`, { token: T.mfr });
      check("trace unknown lot -> empty result, no crash", tn.status === 200 && tn.json.units.length === 0, brief(tn));
    }

    // Kit B: invoice disputed, re-issued, approved; one unit missing on return, one damaged on arrival
    const B = await newKit("B", kitFor(trio));
    if (B) {
      await step("B", T.dist, B.id, "accept", null, "accepted");
      const p = await step("B", T.dist, B.id, "pack", null, "packed");
      const ids = (p?.items || []).map((i) => i.unit_id);
      await step("B", T.dist, B.id, "dispatch", null, "dispatched");
      const r = await step("B", T.surgeon, B.id, "receive", { exceptions: { [ids[0]]: "damaged" } }, "received");
      check("B: damaged unit recorded", r?.units_damaged === 1, `damaged=${r?.units_damaged}`);
      bad("B: usage of damaged unit", await call("POST", `/api/v1/kits/${B.id}/usage`, { token: T.surgeon, body: { used_unit_ids: [ids[0]] } }), 400);
      await step("B", T.surgeon, B.id, "usage", { used_unit_ids: [ids[1]] }, "used");
      await step("B", T.surgeon, B.id, "return", null, "returned");
      const rc = await step("B", T.dist, B.id, "reconcile", { missing_unit_ids: [ids[2]] }, "reconciled");
      check("B: one unit missing on return", rc?.units_missing === 1, `missing=${rc?.units_missing}`);
      const inv = rc?.invoice?.id;
      bad("dispute as distributor", await call("POST", `/api/v1/invoices/${inv}/dispute`, { token: T.dist, body: { note: "x" } }), 403);
      expect("dispute invoice as hospital ops", await call("POST", `/api/v1/invoices/${inv}/dispute`, { token: T.ops, body: { note: "Wrong size billed (smoke)" } }), 200);
      denied("reissue as hospital ops", await call("POST", `/api/v1/invoices/${inv}/reissue`, { token: T.ops, body: { note: "x" } }), 403);
      denied("reissue as other distributor", await call("POST", `/api/v1/invoices/${inv}/reissue`, { token: T.dist2, body: { note: "x" } }), 404);
      bad("reissue with no note", await call("POST", `/api/v1/invoices/${inv}/reissue`, { token: T.dist, body: {} }), 400);
      expect("reissue invoice as distributor", await call("POST", `/api/v1/invoices/${inv}/reissue`, { token: T.dist, body: { note: "Corrected (smoke)" } }), 200);
      expect("approve re-issued invoice", await call("POST", `/api/v1/invoices/${inv}/approve`, { token: T.ops }), 200);
    }

    // Kit C: cancelled after packing (units go back to stock)
    const C = await newKit("C", kitFor([trio[0]]));
    if (C) {
      await step("C", T.dist, C.id, "accept", null, "accepted");
      const p = await step("C", T.dist, C.id, "pack", null, "packed");
      const uid = p?.items?.[0]?.unit_id;
      denied("cancel as manufacturer", await call("POST", `/api/v1/kits/${C.id}/cancel`, { token: T.mfr }), 403);
      await step("C", T.ops, C.id, "cancel", null, "cancelled");
      denied("cancel twice", await call("POST", `/api/v1/kits/${C.id}/cancel`, { token: T.surgeon }), 409);
      const inv = await call("GET", `/api/v1/inventory?status=in_stock&size=${trio[0]}`, { token: T.dist });
      check("C: packed unit back in stock after cancel", inv.status === 200 && inv.json.units.some((u) => u.id === uid), brief(inv));
      cleanup.kits.delete(C.id);
    }
    // kit created by the surgeon and cancelled by the distributor while requested
    const D = await newKit("D", {});
    if (D) { await step("D", T.dist, D.id, "cancel", null, "cancelled"); cleanup.kits.delete(D.id); }

    denied("GET unknown kit", await call("GET", "/api/v1/kits/KR-NOPE", { token: T.surgeon }), 404);
    denied("accept unknown kit", await call("POST", "/api/v1/kits/KR-NOPE/accept", { token: T.dist }), 404);
    denied("GET kit with huge id", await call("GET", `/api/v1/kits/${"K".repeat(5000)}`, { token: T.surgeon }), 404);
    const ka = await call("GET", "/api/v1/kits?status=requested&status=accepted", { token: T.dist });
    check("GET /kits?status repeated -> no crash", ka.status === 200 || (ka.status === 400 && ka.json?.error), brief(ka));
    const ks = await call("GET", "/api/v1/kits?status=nonsense,,", { token: T.surgeon });
    check("GET /kits?status=nonsense -> no crash", ks.status === 200 || (ks.status === 400 && ks.json?.error), brief(ks));
    for (const k of ["surgeon", "ops", "dist", "mfr"]) {
      const r = await call("GET", "/api/v1/kits", { token: T[k] });
      check(`GET /kits as ${k}`, r.status === 200 && Array.isArray(r.json?.kits), brief(r));
    }
  }

  // ------------------------------------------------------------------ inventory, recalls
  section("Inventory, QR and recalls");
  {
    for (const k of ["surgeon", "ops", "dist", "mfr"]) {
      const r = await call("GET", "/api/v1/inventory", { token: T[k] });
      check(`GET /inventory as ${k}`, r.status === 200 && Array.isArray(r.json?.units), brief(r));
    }
    const di = await call("GET", "/api/v1/inventory?status=in_stock", { token: T.dist });
    check("distributor sees only own stock", di.json?.units?.every((u) => u.owner_org === U.dist.org_id));
    const bs = await call("GET", "/api/v1/inventory?size=abc&status=zzz", { token: T.dist });
    check("GET /inventory bad filters -> no crash", bs.status === 200 || (bs.status === 400 && bs.json?.error), brief(bs));
    const ia = await call("GET", "/api/v1/inventory?status=in_stock&status=in_kit&size=1&size=2", { token: T.dist });
    check("GET /inventory repeated filters -> no crash", ia.status === 200 || (ia.status === 400 && ia.json?.error), brief(ia));
    const unit = di.json?.units?.[0];
    if (unit) {
      denied("retire as surgeon", await call("POST", `/api/v1/inventory/${unit.id}/retire`, { token: T.surgeon, body: { reason: "x" } }), 403);
      denied("retire as hospital ops", await call("POST", `/api/v1/inventory/${unit.id}/retire`, { token: T.ops, body: { reason: "x" } }), 403);
      denied("retire other distributor's unit", await call("POST", `/api/v1/inventory/${unit.id}/retire`, { token: T.dist2, body: { reason: "x" } }), 403);
      bad("retire with no reason", await call("POST", `/api/v1/inventory/${unit.id}/retire`, { token: T.dist, body: {} }), 400);
      denied("retire unknown unit", await call("POST", `/api/v1/inventory/NOPE/retire`, { token: T.dist, body: { reason: "x" } }), 404);
      if (DESTRUCTIVE) {
        const last = di.json.units[di.json.units.length - 1];
        expect("retire a unit (destructive)", await call("POST", `/api/v1/inventory/${last.id}/retire`, { token: T.dist, body: { reason: `smoke ${TAG}` } }), 200);
        denied("retire same unit twice", await call("POST", `/api/v1/inventory/${last.id}/retire`, { token: T.dist, body: { reason: "x" } }), 409);
      }
    }
    // QR codes
    const qr = await call("POST", "/api/tracking/qr", { body: { kit_id: "KR-1001", unit_id: "U-1" } });
    check("POST /api/tracking/qr makes a PNG data URL", qr.status === 200 && /^data:image\/png;base64,/.test(qr.json?.qr_data_url || "") && qr.json?.payload?.schema_version === "1.0", brief(qr));
    const qrBig = await call("POST", "/api/tracking/qr", { body: { text: "x".repeat(10000) } });
    bad("POST /api/tracking/qr payload too big for a QR", qrBig, [400, 413]);

    // recalls
    for (const k of ["dist", "mfr"]) expect(`GET /recalls as ${k}`, await call("GET", "/api/v1/recalls", { token: T[k] }), 200);
    denied("GET /recalls as surgeon", await call("GET", "/api/v1/recalls", { token: T.surgeon }), 403);
    denied("GET /recalls as hospital ops", await call("GET", "/api/v1/recalls", { token: T.ops }), 403);
    denied("POST /recalls as distributor", await call("POST", "/api/v1/recalls", { token: T.dist, body: { lot: "x", reason: "y" } }), 403);
    denied("POST /recalls as surgeon", await call("POST", "/api/v1/recalls", { token: T.surgeon, body: { lot: "x", reason: "y" } }), 403);
    bad("POST /recalls missing reason", await call("POST", "/api/v1/recalls", { token: T.mfr, body: { lot: "x" } }), 400);
    denied("POST /recalls unknown lot", await call("POST", "/api/v1/recalls", { token: T.mfr, body: { lot: "NO-SUCH-LOT", reason: "smoke" } }), 404);
    bad("POST /recalls reason as object", await call("POST", "/api/v1/recalls", { token: T.mfr, body: { lot: "NO-SUCH-LOT", reason: { a: 1 } } }), [400, 404]);
    bad("POST /recalls lot as object", await call("POST", "/api/v1/recalls", { token: T.mfr, body: { lot: { a: 1 }, reason: "smoke" } }), [400, 404]);
    if (DESTRUCTIVE && unit) {
      const r = await call("POST", "/api/v1/recalls", { token: T.mfr, body: { lot: unit.lot, reason: `smoke ${TAG}` } });
      check("POST /recalls real lot (destructive)", r.status === 200 && r.json?.id && r.json.units_quarantined >= 1, brief(r));
      const l = await call("GET", "/api/v1/recalls", { token: T.mfr });
      check("recall appears in list", l.json?.recalls?.some((x) => x.id === r.json?.id));
    }
  }

  // ------------------------------------------------------------------ analytics
  section("Analytics, demand, forecast, heat map");
  {
    for (const k of ["surgeon", "ops", "dist", "mfr"]) {
      const r = await call("GET", "/api/v1/analytics", { token: T[k] });
      check(`GET /analytics as ${k}`, r.status === 200 && typeof r.json?.kits_total === "number" && r.json?.synthetic === true, brief(r));
    }
    for (const k of ["dist", "mfr"]) {
      for (const m of [3, 6, 12]) {
        const r = await call("GET", `/api/v1/analytics/demand?months=${m}`, { token: T[k] });
        const j = r.json || {};
        const ok = r.status === 200 && j.heatmap && ["region", "city", "hospital"].every((g) => Array.isArray(j.heatmap[g])) && j.heatmap.region.length > 0 && Array.isArray(j.plan) && j.forecast;
        check(`GET /analytics/demand?months=${m} as ${k} (heat map + forecast + plan)`, ok, ok ? "" : `${brief(r)} keys=${Object.keys(j).join(",")}`);
      }
    }
    const odd = await call("GET", "/api/v1/analytics/demand?months=-5", { token: T.mfr });
    check("demand with odd months -> no crash", odd.status === 200, brief(odd));
    denied("demand as surgeon", await call("GET", "/api/v1/analytics/demand", { token: T.surgeon }), 403);
    denied("demand as hospital ops", await call("GET", "/api/v1/analytics/demand", { token: T.ops }), 403);
    denied("analytics without token", await call("GET", "/api/v1/analytics"), 401);
  }

  // ------------------------------------------------------------------ patient cases
  section("Patient cases");
  const kneeAP = dataUrl(path.join(ROOT, "demo/films/knee_left_front_AP.png"));
  const kneeLAT = dataUrl(path.join(ROOT, "demo/films/knee_left_side_LAT.png"));
  let knee = null;
  {
    denied("create case as hospital ops", await call("POST", "/api/v1/patients", { token: T.ops, body: { patient_ref: "X1" } }), 403);
    denied("create case as distributor", await call("POST", "/api/v1/patients", { token: T.dist, body: { patient_ref: "X1" } }), 403);
    denied("list cases as distributor", await call("GET", "/api/v1/patients", { token: T.dist }), 403);
    denied("list cases as manufacturer", await call("GET", "/api/v1/patients", { token: T.mfr }), 403);
    denied("list cases without token", await call("GET", "/api/v1/patients"), 401);
    bad("create case with no patient ref", await call("POST", "/api/v1/patients", { token: T.surgeon, body: { patient_ref: "  " } }), 400);
    const huge = await call("POST", "/api/v1/patients", { token: T.surgeon, body: { patient_ref: `${TAG}${"Z".repeat(100000)}`, history_text: "h".repeat(200000), age: "abc", files: "nope" } });
    check("create case with huge/odd fields -> 201 trimmed or 4xx", (huge.status === 201 && huge.json.case.patient_ref.length <= 40) || (huge.status >= 400 && huge.status < 500), brief(huge));
    if (huge.json?.case?.id) cleanup.cases.add(huge.json.case.id);

    const cr = await call("POST", "/api/v1/patients", { token: T.surgeon, body: { patient_ref: `${TAG}-KNEE`, age: 64, sex: "F", side: "left", anatomy: "knee",
      history_text: "64 year old woman with left knee pain for 6 years, worse on stairs. Varus deformity. Type 2 diabetes on metformin. Takes clopidogrel after a stent. BMI 33." } });
    check("create knee case as surgeon", cr.status === 201 && cr.json?.case?.id && cr.json.case.anatomy === "knee", brief(cr));
    knee = cr.json?.case;
    if (knee) cleanup.cases.add(knee.id);
  }
  if (knee) {
    const id = knee.id;
    for (const k of ["surgeon", "ops"]) {
      const l = await call("GET", "/api/v1/patients", { token: T[k] });
      check(`list cases as ${k} includes new case`, l.status === 200 && l.json.cases.some((x) => x.id === id), brief(l));
      expect(`GET case as ${k}`, await call("GET", `/api/v1/patients/${id}`, { token: T[k] }), 200);
    }
    denied("GET case as other hospital surgeon", await call("GET", `/api/v1/patients/${id}`, { token: T.surgeon2 }), 404);
    denied("GET case as distributor", await call("GET", `/api/v1/patients/${id}`, { token: T.dist }), 403);
    denied("GET unknown case", await call("GET", "/api/v1/patients/PC-999999", { token: T.surgeon }), 404);
    // edit
    denied("PATCH case as hospital ops", await call("PATCH", `/api/v1/patients/${id}`, { token: T.ops, body: { age: 50 } }), 403);
    denied("PATCH case as other hospital surgeon", await call("PATCH", `/api/v1/patients/${id}`, { token: T.surgeon2, body: { age: 50 } }), 404);
    bad("PATCH age 200", await call("PATCH", `/api/v1/patients/${id}`, { token: T.surgeon, body: { age: 200 } }), 400);
    bad("PATCH bad joint", await call("PATCH", `/api/v1/patients/${id}`, { token: T.surgeon, body: { anatomy: "elbow" } }), 400);
    bad("PATCH empty patient ref", await call("PATCH", `/api/v1/patients/${id}`, { token: T.surgeon, body: { patient_ref: "" } }), 400);
    bad("PATCH huge images", await call("PATCH", `/api/v1/patients/${id}`, { token: T.surgeon, body: { imaging: { extra: ["x".repeat(9_000_000)] } } }), 413);
    const ed = await call("PATCH", `/api/v1/patients/${id}`, { token: T.surgeon, body: { age: 65, procedure: "Total knee replacement", status: "bogus" } });
    check("PATCH case edits fields (ignores unknown status)", ed.status === 200 && ed.json.case.age === 65 && ed.json.case.status === "intake", brief(ed));

    // AI history review (rules fallback when no AI key)
    denied("analyze as hospital ops", await call("POST", `/api/v1/patients/${id}/analyze`, { token: T.ops, body: {} }), 403);
    const an = await call("POST", `/api/v1/patients/${id}/analyze`, { token: T.surgeon, body: { anatomy: "knee" }, timeout: 120000 });
    const a = an.json?.case?.analysis;
    check("POST analyze -> analysis with risk flags", an.status === 200 && a && Array.isArray(a.risk_flags) && a.risk_flags.length > 0, brief(an));
    check("analysis keeps the case a knee", an.json?.case?.anatomy === "knee");
    check("analysis carries safety labels", JSON.stringify(a?.labels || {}).length > 2, JSON.stringify(a?.labels || null).slice(0, 100));
    const an2 = await call("POST", `/api/v1/patients/${id}/analyze`, { token: T.surgeon, body: { history_text: "x".repeat(500000) }, timeout: 120000 });
    check("analyze huge history -> handled", an2.status === 200 || (an2.status >= 400 && an2.status < 500 && an2.json?.error), brief(an2));
    await call("PATCH", `/api/v1/patients/${id}`, { token: T.surgeon, body: { anatomy: "knee", history_text: "64F left knee OA, varus." } });

    // X-ray check + imaging upload
    const dAP = await call("POST", "/api/v1/xray/detect", { token: T.surgeon, body: { dataUrl: kneeAP }, timeout: 90000 });
    graceful("POST /xray/detect front film", dAP);
    if (dAP.status === 200) check("detect: front knee film looks like knee", JSON.stringify(dAP.json).toLowerCase().includes("knee"), JSON.stringify(dAP.json).slice(0, 160));
    const dLAT = await call("POST", "/api/v1/xray/detect", { token: T.surgeon, body: { dataUrl: kneeLAT }, timeout: 90000 });
    graceful("POST /xray/detect side film", dLAT);
    bad("xray/detect with no image", await call("POST", "/api/v1/xray/detect", { token: T.surgeon, body: {} }), 400);
    bad("xray/detect with garbage", await call("POST", "/api/v1/xray/detect", { token: T.surgeon, body: { dataUrl: "data:image/png;base64,AAAA" } }));
    denied("xray/detect without token", await call("POST", "/api/v1/xray/detect", { body: { dataUrl: kneeAP } }), 401);

    // Biplanar guardrail: one film is never enough
    const up1 = await call("PATCH", `/api/v1/patients/${id}`, { token: T.surgeon, body: { imaging: { ap: { dataUrl: kneeAP, name: "knee_AP.png" } }, status: "imaging" } });
    expect("upload front film only", up1, 200);
    const marks = { ap_joint: [250, 290], lat_joint: [235, 288], ap_condyles: [[125, 230], [358, 230]] };
    bad("Build 3D with only the front film (biplanar required)", await call("POST", `/api/v1/patients/${id}/reconstruct`, { token: T.surgeon, body: { marks } }), 400);
    const up2 = await call("PATCH", `/api/v1/patients/${id}`, { token: T.surgeon, body: { imaging: { lat: { dataUrl: kneeLAT, name: "knee_LAT.png" } } } });
    check("upload side film", up2.status === 200 && up2.json.case.imaging.ap && up2.json.case.imaging.lat, brief(up2));
    const lc = await call("GET", "/api/v1/patients", { token: T.surgeon });
    check("case list shows both films, without image data", lc.json?.cases?.some((x) => x.id === id && x.has_ap && x.has_lat) && !lc.text.includes(kneeAP.slice(30, 90)));

    denied("Build 3D as hospital ops", await call("POST", `/api/v1/patients/${id}/reconstruct`, { token: T.ops, body: { marks } }), 403);
    bad("Build 3D without marks", await call("POST", `/api/v1/patients/${id}/reconstruct`, { token: T.surgeon, body: {} }), 400);
    bad("Build 3D with bad marks", await call("POST", `/api/v1/patients/${id}/reconstruct`, { token: T.surgeon, body: { marks: { ap_joint: ["a", "b"], lat_joint: "x" } } }), 400);
    bad("Build 3D without scale", await call("POST", `/api/v1/patients/${id}/reconstruct`, { token: T.surgeon, body: { marks: { ap_joint: [250, 290], lat_joint: [235, 288] } } }), 400);
    denied("Build 3D on unknown case", await call("POST", "/api/v1/patients/PC-999999/reconstruct", { token: T.surgeon, body: { marks } }), 404);
    const st0 = await call("GET", `/api/v1/patients/${id}/reconstruct`, { token: T.ops });
    check("GET reconstruct status (before) as hospital ops", st0.status === 200 && st0.json.configured !== undefined, brief(st0));

    if (!SKIP_3D) {
      const go = await call("POST", `/api/v1/patients/${id}/reconstruct`, { token: T.surgeon, body: { marks } });
      if (check("Build 3D (knee, front + side) -> 202", go.status === 202 && go.json?.job?.state === "running", brief(go))) {
        denied("Build 3D again while running", await call("POST", `/api/v1/patients/${id}/reconstruct`, { token: T.surgeon, body: { marks } }), 409);
        let job = null, recon = null;
        const t0 = Date.now();
        while (Date.now() - t0 < 10 * 60 * 1000) {
          await sleep(2000);
          const s = await call("GET", `/api/v1/patients/${id}/reconstruct`, { token: T.surgeon });
          job = s.json?.job; recon = s.json?.recon;
          if (!job || job.state !== "running") break;
        }
        check(`3D job finished (${Math.round((Date.now() - t0) / 1000)} s)`, job?.state === "done", JSON.stringify(job || {}).slice(0, 300));
        const files = recon?.knee?.files || [];
        check("3D result has STL files", files.length > 0, JSON.stringify(recon || {}).slice(0, 200));
        check("3D result records both films as source", /front \+ side/.test(recon?.source || ""));
        if (files[0]) {
          const f = await call("GET", `/api/v1/patients/${id}/files/${encodeURIComponent(files[0])}`, { token: T.ops });
          check(`GET file ${files[0]} is an STL`, f.status === 200 && f.buf.length > 1000 && /stl/.test(f.type), `HTTP ${f.status} ${f.type} ${f.buf.length} bytes`);
          denied("GET file as other hospital", await call("GET", `/api/v1/patients/${id}/files/${encodeURIComponent(files[0])}`, { token: T.surgeon2 }), 404);
          denied("GET file without token", await call("GET", `/api/v1/patients/${id}/files/${encodeURIComponent(files[0])}`), 401);
        }
        denied("GET unknown file", await call("GET", `/api/v1/patients/${id}/files/nope.stl`, { token: T.surgeon }), 404);
        denied("GET file with path trick", await call("GET", `/api/v1/patients/${id}/files/..%2F..%2Fplatform.db`, { token: T.surgeon }), 404);
      }
    }

    // Plan save, surgical plan, brief, kit request (knee: stored on the case)
    const sp0 = await call("GET", `/api/v1/patients/${id}/surgical-plan`, { token: T.surgeon });
    check("GET surgical-plan before plan -> no crash", sp0.status === 200, brief(sp0));
    bad("kit-request before plan saved", await call("POST", `/api/v1/patients/${id}/kit-request`, { token: T.surgeon, body: { surgery_at: inDays(4) } }), 400);
    const kneePlan = { knee: { femur_size: 5, tibia_size: 4, insert_mm: 10, numbers: { hka_deg: 178, femur_valgus_deg: 6 }, saved_at: new Date().toISOString() } };
    const ps = await call("PATCH", `/api/v1/patients/${id}`, { token: T.surgeon, body: { plan: kneePlan, status: "planned" } });
    check("save knee plan", ps.status === 200 && ps.json.case.plan?.knee?.femur_size === 5 && ps.json.case.status === "planned", brief(ps));
    for (const k of ["surgeon", "ops"]) {
      const sp = await call("GET", `/api/v1/patients/${id}/surgical-plan`, { token: T[k] });
      check(`GET surgical-plan as ${k}`, sp.status === 200 && sp.json?.surgical_plan, brief(sp));
    }
    denied("surgical-plan as distributor", await call("GET", `/api/v1/patients/${id}/surgical-plan`, { token: T.dist }), 403);
    denied("surgical-brief as hospital ops", await call("POST", `/api/v1/patients/${id}/surgical-brief`, { token: T.ops }), 403);
    const br = await call("POST", `/api/v1/patients/${id}/surgical-brief`, { token: T.surgeon, timeout: 120000 });
    check("POST surgical-brief (AI or rules)", br.status === 200 && typeof br.json?.brief?.text === "string" && br.json.brief.text.length > 20, brief(br));
    bad("kit-request without date", await call("POST", `/api/v1/patients/${id}/kit-request`, { token: T.surgeon, body: {} }), 400);
    denied("kit-request as hospital ops", await call("POST", `/api/v1/patients/${id}/kit-request`, { token: T.ops, body: { surgery_at: inDays(4) } }), 403);
    const kr = await call("POST", `/api/v1/patients/${id}/kit-request`, { token: T.surgeon, body: { surgery_at: inDays(4), distributor_id: myDist.id, items: ["Femur 5", "Tibia 4"], notes: "smoke" } });
    check("knee kit-request stored on case", kr.status === 201 && kr.json.case.status === "kit_requested" && kr.json.case.plan.kit_request && !kr.json.case.plan.kit_request.tracked, brief(kr));
    denied("cancel kit-request as hospital ops", await call("POST", `/api/v1/patients/${id}/kit-request/cancel`, { token: T.ops }), 403);
    const kc = await call("POST", `/api/v1/patients/${id}/kit-request/cancel`, { token: T.surgeon });
    check("cancel knee kit-request", kc.status === 200 && !kc.json.case.plan.kit_request && kc.json.case.status === "planned", brief(kc));
    bad("cancel kit-request twice", await call("POST", `/api/v1/patients/${id}/kit-request/cancel`, { token: T.surgeon }), 400);
  }

  // hip case: tracked kit from the plan; deleting the case cancels the kit
  {
    const cr = await call("POST", "/api/v1/patients", { token: T.surgeon, body: { patient_ref: `${TAG}-HIP`, age: 70, sex: "M", side: "right", anatomy: "hip" } });
    const hip = cr.json?.case;
    if (check("create hip case", cr.status === 201 && hip?.id, brief(cr))) {
      cleanup.cases.add(hip.id);
      const plan = { hip: { stem_family: "signature", stem_family_name: "SIGNATURE", stem: 4, kit_stems: [3, 4, 5], kit_cups: [50, 52], head_mm: 32, head_family_name: "CoCr", cup_od: 52, saved_at: new Date().toISOString() } };
      expect("save hip plan", await call("PATCH", `/api/v1/patients/${hip.id}`, { token: T.surgeon, body: { plan, status: "planned" } }), 200);
      const kr = await call("POST", `/api/v1/patients/${hip.id}/kit-request`, { token: T.surgeon, body: { surgery_at: inDays(6), distributor_id: myDist.id } });
      const kid = kr.json?.case?.plan?.kit_request?.kit_id;
      check("hip kit-request creates a tracked kit", kr.status === 201 && !!kid, brief(kr));
      if (kid) {
        cleanup.kits.add(kid);
        const k = await call("GET", `/api/v1/kits/${kid}`, { token: T.dist });
        check("tracked kit has sizes stem±1 (ids 4,5,6) and links the case", k.status === 200 && JSON.stringify(k.json.kit.sizes) === "[4,5,6]" && k.json.kit.case_id === hip.id, brief(k) + JSON.stringify(k.json?.kit?.sizes));
        bad("hip kit-request without distributor", await call("POST", `/api/v1/patients/${hip.id}/kit-request`, { token: T.surgeon, body: { surgery_at: inDays(6) } }), 400);
        denied("delete case as hospital ops", await call("DELETE", `/api/v1/patients/${hip.id}`, { token: T.ops }), 403);
        const del = await call("DELETE", `/api/v1/patients/${hip.id}`, { token: T.surgeon });
        check("delete hip case", del.status === 200 && del.json?.ok, brief(del));
        const k2 = await call("GET", `/api/v1/kits/${kid}`, { token: T.surgeon });
        check("deleting the case cancelled its open kit", k2.json?.kit?.status === "cancelled", k2.json?.kit?.status);
        cleanup.kits.delete(kid);
        cleanup.cases.delete(hip.id);
        denied("GET deleted case", await call("GET", `/api/v1/patients/${hip.id}`, { token: T.surgeon }), 404);
      }
    }
  }

  // 3D study -> patient case
  {
    const s = await call("POST", "/api/v1/patients", { token: T.surgeon, body: { kind: "study", anatomy: "knee", side: "left" } });
    const st = s.json?.case;
    if (check("create quick 3D study (no patient ref needed)", s.status === 201 && st?.kind === "study" && st.patient_ref, brief(s))) {
      cleanup.cases.add(st.id);
      const ls = await call("GET", "/api/v1/patients?kind=study", { token: T.surgeon });
      check("study listed under kind=study", ls.json?.cases?.some((x) => x.id === st.id));
      const lp = await call("GET", "/api/v1/patients", { token: T.surgeon });
      check("study not in patient list", !lp.json?.cases?.some((x) => x.id === st.id));
      const bk = await call("GET", "/api/v1/patients?kind=../../etc", { token: T.surgeon });
      check("odd kind filter -> no crash", bk.status === 200, brief(bk));
      const cv = await call("PATCH", `/api/v1/patients/${st.id}`, { token: T.surgeon, body: { kind: "patient", patient_ref: `${TAG}-FROM-STUDY` } });
      check("study -> patient case", cv.status === 200 && cv.json.case.kind === "patient", brief(cv));
      const back = await call("PATCH", `/api/v1/patients/${st.id}`, { token: T.surgeon, body: { kind: "study" } });
      check("patient case cannot turn back into a study", back.status === 200 && back.json.case.kind === "patient", brief(back));
    }
  }

  // ------------------------------------------------------------------ legacy planner endpoints (/api)
  section("Planner (geometry) endpoints");
  {
    const cs = await call("GET", "/api/cases");
    check("GET /api/cases", cs.status === 200 && Array.isArray(cs.json?.cases) && cs.json.cases.length > 0, brief(cs));
    const caseId = cs.json?.cases?.[0]?.case_id;
    if (caseId) {
      const b = await call("GET", `/api/cases/${encodeURIComponent(caseId)}/bundle`);
      check(`GET /api/cases/${caseId}/bundle`, b.status === 200 && Array.isArray(b.json?.saved_simulations), brief(b));
    }
    denied("GET bundle unknown case", await call("GET", "/api/cases/no-such-case/bundle"), [404]);
    const cat = await call("GET", "/api/catalog");
    check("GET /api/catalog", cat.status === 200 && cat.json?.catalog?.length > 0, brief(cat));
    const hs = await call("GET", "/api/hospitals");
    check("GET /api/hospitals", hs.status === 200 && hs.json?.hospitals?.length > 0, brief(hs));
    if (caseId) {
      const sim = await call("POST", "/api/simulations/run", { body: { case_id: caseId, size_id: 4, varus_valgus_deg: 0, anteversion_deg: 12 }, timeout: 120000 });
      check("POST /api/simulations/run", sim.status === 200 && !!sim.json?.simulation?.status, brief(sim));
      const sr = sim.json?.simulation || {};
      const save = await call("POST", "/api/simulations/save", { body: { case_id: caseId, implant_size_id: 4, varus_valgus_deg: 0, anteversion_deg: 12, seating_offset_mm: 0, osteotomy_height_mm: 0,
        neck_offset_mode: "standard", min_outer_wall_mm: sr.min_outer_wall_mm ?? 2, min_endosteal_clearance_mm: sr.min_endosteal_clearance_mm ?? 1, canal_fill_pct: sr.canal_fill_pct ?? 80,
        fit_status: sr.status || "OPTIMAL_FIT", surgeon_approved: false } });
      check("POST /api/simulations/save", save.status === 200 && save.json?.saved?.id && Array.isArray(save.json?.history), brief(save));
      const ls = await call("GET", `/api/simulations?case_id=${encodeURIComponent(caseId)}`);
      check("GET /api/simulations?case_id", ls.status === 200 && ls.json.simulations.some((x) => x.id === save.json?.saved?.id), brief(ls));
    }
    bad("simulations/run without size", await call("POST", "/api/simulations/run", { body: { case_id: caseId } }));
    bad("simulations/run unknown case", await call("POST", "/api/simulations/run", { body: { case_id: "nope", size_id: 3 } }));
    bad("simulations/save empty body", await call("POST", "/api/simulations/save", { body: {} }), 400);
    bad("simulations/save text numbers", await call("POST", "/api/simulations/save", { body: { case_id: "x", implant_size_id: "big", fit_status: "x" } }), 400);
    expect("GET /api/simulations", await call("GET", "/api/simulations"), 200);
    bad("upload-stl with no file", await call("POST", "/api/cases/upload-stl", { raw: new FormData() }), 400);
    {
      const fd = new FormData();
      fd.append("file", new Blob([Buffer.from("this is not an stl")]), "junk.stl");
      bad("upload-stl with junk file", await call("POST", "/api/cases/upload-stl", { raw: fd, timeout: 120000 }));
    }
    const ko = await call("POST", "/api/kits/optimize", { body: { hospital: hs.json?.hospitals?.[0], target_coverage: 0.95, margin: 1, include_live_events: true } });
    check("POST /api/kits/optimize", ko.status === 200, brief(ko));
    bad("kits/optimize no hospital", await call("POST", "/api/kits/optimize", { body: {} }));
    bad("kits/optimize unknown hospital", await call("POST", "/api/kits/optimize", { body: { hospital: "Nowhere" } }));
    const te = await call("POST", "/api/tracking/events", { body: { case_id: `${TAG}-EV`, hospital: hs.json?.hospitals?.[0], implant_size: 4, event_type: "issued", notes: "smoke" } });
    check("POST /api/tracking/events", te.status === 201 && te.json?.event?.id, brief(te));
    const tl = await call("GET", `/api/tracking/events?hospital=${encodeURIComponent(hs.json?.hospitals?.[0] || "")}`);
    check("GET /api/tracking/events?hospital", tl.status === 200 && tl.json.events.some((e) => e.id === te.json?.event?.id), brief(tl));
    bad("tracking event bad type", await call("POST", "/api/tracking/events", { body: { case_id: "x", hospital: "y", implant_size: 4, event_type: "stolen" } }), 400);
    bad("tracking event missing fields", await call("POST", "/api/tracking/events", { body: { event_type: "used" } }), 400);
    bad("tracking event no body", await call("POST", "/api/tracking/events", {}), 400);
  }

  // ------------------------------------------------------------------ AI copilot
  section("AI copilot");
  {
    bad("copilot empty message", await call("POST", "/api/ai/copilot", { body: { message: "  " } }), 400);
    bad("copilot no body", await call("POST", "/api/ai/copilot", {}), 400);
    for (const model of ["medgemma", "groq_llama", "gemini"]) {
      const r = await call("POST", "/api/ai/copilot", { body: { model, message: "Is size 4 safe for this femur?", history: [], contextSnapshot: { activeView: "smoke" } }, timeout: 120000 });
      check(`copilot ${model} answers (live or offline fallback)`, r.status === 200 && typeof r.json?.reply === "string" && r.json.reply.length > 0, `${brief(r)} mode=${r.json?.providerMode}`);
    }
    const odd = await call("POST", "/api/ai/copilot", { body: { message: "hi", history: "not a list", contextSnapshot: "x" }, timeout: 120000 });
    check("copilot odd history/context -> handled", odd.status === 200 || (odd.status === 400 && odd.json?.error), brief(odd));
    const big = await call("POST", "/api/ai/copilot", { body: { message: "q".repeat(300000) }, timeout: 120000 });
    check("copilot huge message -> handled", big.status === 200 || (big.status >= 400 && big.status < 500 && big.json?.error), brief(big));
  }

  // ------------------------------------------------------------------ bad input in general
  section("Bad input");
  {
    const big = await call("POST", "/api/v1/patients", { token: T.surgeon, raw: `{"patient_ref":"${"x".repeat(27 * 1024 * 1024)}"}`, headers: { "Content-Type": "application/json" }, timeout: 120000 });
    bad("body over 25 MB", big, 413);
    bad("wrong content type", await call("POST", "/api/v1/patients", { token: T.surgeon, raw: "patient_ref=x", headers: { "Content-Type": "text/plain" } }), 400);
    const arr = await call("POST", "/api/v1/kits", { token: T.surgeon, body: [1, 2, 3] });
    bad("JSON array as body", arr, 400);
    const nul = await call("POST", "/api/v1/auth/login", { raw: "null", headers: { "Content-Type": "application/json" } });
    bad("JSON null as body", nul, [400, 401]);
    const weird = await call("GET", `/api/v1/patients/${encodeURIComponent("'; DROP TABLE patient_cases;--")}`, { token: T.surgeon });
    denied("SQL-looking id", weird, 404);
    const still = await call("GET", "/api/v1/patients", { token: T.surgeon });
    check("patient table still fine", still.status === 200, brief(still));
  }
}

async function doCleanup() {
  section("Cleanup");
  const tok = T.surgeon;
  if (!tok) return;
  for (const id of cleanup.cases) {
    const r = await call("DELETE", `/api/v1/patients/${id}`, { token: tok });
    check(`delete case ${id}`, r.status === 200 || r.status === 404, brief(r));
  }
  for (const id of cleanup.kits) {
    const k = await call("GET", `/api/v1/kits/${id}`, { token: tok });
    if (["requested", "accepted", "packed"].includes(k.json?.kit?.status)) {
      const r = await call("POST", `/api/v1/kits/${id}/cancel`, { token: tok });
      check(`cancel leftover kit ${id}`, r.status === 200, brief(r));
    }
  }
  console.log(c.d(`Finished kits, invoices, saved simulations and tracking events have no delete API and stay (tagged ${TAG}).`));
}

const started = Date.now();
try {
  await main();
} catch (e) {
  check("test run completed", false, String(e.stack || e).slice(0, 400));
} finally {
  await doCleanup().catch((e) => check("cleanup", false, String(e)));
  const secs = Math.round((Date.now() - started) / 1000);
  console.log(`\n${c.b("SUMMARY")} ${pass} passed, ${failures.length} failed (${pass + failures.length} checks, ${secs} s) against ${BASE}`);
  if (failures.length) {
    console.log(c.r("Failures:"));
    for (const f of failures) console.log(`  - ${f}`);
  }
  process.exitCode = failures.length ? 1 : 0;
}
