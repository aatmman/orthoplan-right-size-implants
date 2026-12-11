// REST API for the portals (/api/v1). Every route except sign-in/sign-up requires a session token,
// and every query is scoped to the caller's organisation and role inside platformDb.js.
import express from "express";
import { issueToken, requireAuth, requireRole, verifyPassword } from "./auth.js";
import * as P from "./platformDb.js";

export function platformRouter() {
  const r = express.Router();
  const auth = requireAuth(P.getUserById);
  const wrap = (fn) => (req, res, next) => {
    try {
      const out = fn(req, res);
      if (out !== undefined) res.json(out);
    } catch (e) {
      next(e);
    }
  };

  // simple in-memory sign-in throttle: 10 attempts / 10 min per email+IP
  const attempts = new Map();
  const throttled = (key) => {
    const now = Date.now();
    const a = (attempts.get(key) || []).filter((t) => now - t < 600000);
    attempts.set(key, a);
    return a.length >= 10;
  };

  r.get("/auth/organizations", wrap(() => ({ organizations: P.listOrganizations().map(({ id, name, type, city }) => ({ id, name, type, city })) })));

  r.post("/auth/login", wrap((req) => {
    const { email, password } = req.body || {};
    const key = `${String(email).toLowerCase()}|${req.ip}`;
    if (throttled(key)) throw P.httpError(429, "Too many attempts. Wait a few minutes and try again.");
    const user = P.getUserByEmail(email);
    if (!user || !verifyPassword(password, user.password_hash)) {
      attempts.get(key).push(Date.now());
      throw P.httpError(401, "Email or password is incorrect.");
    }
    P.touchLogin(user.id);
    return { token: issueToken(user), user: P.publicUser(P.getUserById(user.id)) };
  }));

  r.post("/auth/register", wrap((req, res) => {
    const user = P.createUser(req.body || {});
    res.status(201);
    return { token: issueToken(user), user: P.publicUser(user) };
  }));

  r.get("/auth/me", auth, wrap((req) => ({ user: P.publicUser(req.user) })));

  r.post("/auth/change-password", auth, wrap((req) => {
    const { current_password, new_password } = req.body || {};
    if (!verifyPassword(current_password, req.user.password_hash)) throw P.httpError(400, "Current password is incorrect.");
    P.setPassword(req.user.id, new_password);
    return { ok: true };
  }));

  // ---- shared reference data
  r.get("/organizations", auth, wrap((req) => ({ organizations: P.listOrganizations(req.query.type) })));
  r.get("/products", auth, wrap(() => ({ products: P.listProducts() })));
  r.get("/kits/recommend", auth, wrap((req) => ({ sizes: P.recommendSizes(Number(req.query.predicted), req.query.confidence), full_tray_units: P.FULL_TRAY_UNITS })));

  // ---- kit lifecycle
  r.get("/kits", auth, wrap((req) => ({ kits: P.listKits(req.user, { status: req.query.status }) })));
  r.get("/kits/:id", auth, wrap((req) => ({ kit: P.getKit(req.user, req.params.id) })));
  r.post("/kits", auth, requireRole("surgeon"), wrap((req, res) => {
    const id = P.createKit(req.user, req.body || {});
    res.status(201);
    return { kit: P.getKit(req.user, id) };
  }));
  const step = (fn) => wrap((req) => {
    fn(req);
    return { kit: P.getKit(req.user, req.params.id) };
  });
  r.post("/kits/:id/accept", auth, step((req) => P.acceptKit(req.user, req.params.id)));
  r.post("/kits/:id/pack", auth, step((req) => P.packKit(req.user, req.params.id)));
  r.post("/kits/:id/dispatch", auth, step((req) => P.dispatchKit(req.user, req.params.id)));
  r.post("/kits/:id/receive", auth, step((req) => P.receiveKit(req.user, req.params.id, req.body?.exceptions || {})));
  r.post("/kits/:id/usage", auth, step((req) => P.recordUsage(req.user, req.params.id, req.body?.used_unit_ids)));
  r.post("/kits/:id/return", auth, step((req) => P.returnKit(req.user, req.params.id)));
  r.post("/kits/:id/reconcile", auth, step((req) => P.reconcileKit(req.user, req.params.id, req.body?.missing_unit_ids || [])));
  r.post("/kits/:id/cancel", auth, step((req) => P.cancelKit(req.user, req.params.id)));

  // ---- billing
  r.get("/invoices", auth, wrap((req) => ({ invoices: P.listInvoices(req.user) })));
  r.post("/invoices/:id/approve", auth, wrap((req) => { P.decideInvoice(req.user, req.params.id, "approve"); return { ok: true }; }));
  r.post("/invoices/:id/dispute", auth, wrap((req) => { P.decideInvoice(req.user, req.params.id, "dispute", req.body?.note); return { ok: true }; }));

  // ---- inventory & traceability
  r.get("/inventory", auth, wrap((req) => ({ units: P.listInventory(req.user, req.query), reprocess_limit: P.REPROCESS_LIMIT })));
  r.get("/implants", auth, wrap((req) => ({ implants: P.listImplantRegister(req.user) })));
  r.get("/trace/:lot", auth, wrap((req) => P.traceLot(req.user, req.params.lot)));
  r.get("/recalls", auth, requireRole("manufacturer_ops", "distributor_ops"), wrap(() => ({ recalls: P.listRecalls() })));
  r.post("/recalls", auth, requireRole("manufacturer_ops"), wrap((req) => P.initiateRecall(req.user, req.body?.lot, req.body?.reason)));

  r.get("/analytics", auth, wrap((req) => P.analytics(req.user)));
  r.get("/analytics/demand", auth, requireRole("distributor_ops", "manufacturer_ops"), wrap((req) => P.demandAnalytics(req.user, req.query)));
  return r;
}
