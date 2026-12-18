// REST API for the portals (/api/v1). Every route except sign-in/sign-up requires a session token,
// and every query is scoped to the caller's organisation and role inside platformDb.js.
import express from "express";
import { issueToken, requireAuth, requireRole, verifyPassword } from "./auth.js";
import * as P from "./platformDb.js";
import * as PC from "./patientCases.js";
import * as RC from "./reconstruct.js";
import { analyzeHistory } from "./intakeAI.js";
import { buildSurgicalPlan, surgicalBrief } from "./surgicalKnowledge.js";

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

  r.patch("/auth/me", auth, wrap((req) => ({ user: P.updateProfile(req.user, req.body || {}) })));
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
  r.post("/invoices/:id/reissue", auth, wrap((req) => { P.reissueInvoice(req.user, req.params.id, req.body?.note); return { ok: true }; }));
  r.post("/inventory/:unit/retire", auth, wrap((req) => { P.retireUnit(req.user, req.params.unit, req.body?.reason); return { ok: true }; }));
  r.get("/inventory", auth, wrap((req) => ({ units: P.listInventory(req.user, req.query), reprocess_limit: P.REPROCESS_LIMIT })));
  r.get("/implants", auth, wrap((req) => ({ implants: P.listImplantRegister(req.user) })));
  r.get("/trace/:lot", auth, wrap((req) => P.traceLot(req.user, req.params.lot)));
  r.get("/recalls", auth, requireRole("manufacturer_ops", "distributor_ops"), wrap(() => ({ recalls: P.listRecalls() })));
  r.post("/recalls", auth, requireRole("manufacturer_ops"), wrap((req) => P.initiateRecall(req.user, req.body?.lot, req.body?.reason)));

  // ---- patient cases (history -> AI analysis -> X-rays -> plan)
  const awrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).then((out) => out !== undefined && res.json(out)).catch(next);
  r.get("/patients", auth, wrap((req) => ({ cases: PC.listPatientCases(req.user, String(req.query.kind || "patient")) })));
  r.post("/patients", auth, wrap((req, res) => { res.status(201); return { case: PC.createPatientCase(req.user, req.body || {}) }; }));
  r.get("/patients/:id", auth, wrap((req) => ({ case: PC.getPatientCase(req.user, req.params.id) })));
  const surgeonOnly = requireRole("surgeon");
  r.patch("/patients/:id", auth, surgeonOnly, wrap((req) => ({ case: PC.updatePatientCase(req.user, req.params.id, req.body || {}) })));
  r.delete("/patients/:id", auth, wrap((req) => { const out = PC.deletePatientCase(req.user, req.params.id); RC.deleteCaseFiles(req.params.id); return out; }));
  // X-ray -> 3D (Hugging Face model service): start a background job, poll its status, fetch the STL files
  r.post("/xray/detect", auth, awrap((req) => RC.detectXray(req.body?.dataUrl)));
  r.post("/patients/:id/reconstruct", auth, surgeonOnly, wrap((req, res) => { res.status(202); return RC.startReconstruction(req.user, req.params.id, req.body || {}); }));
  r.get("/patients/:id/reconstruct", auth, wrap((req) => RC.reconstructionStatus(req.user, req.params.id)));
  r.get("/patients/:id/files/:name", auth, (req, res, next) => {
    try {
      const f = RC.getCaseFile(req.user, req.params.id, req.params.name);
      res.set("Content-Type", f.mime).set("Cache-Control", "private, max-age=3600").send(Buffer.from(f.data));
    } catch (e) { next(e); }
  });
  r.post("/patients/:id/kit-request/cancel", auth, wrap((req) => ({ case: PC.cancelKitRequest(req.user, req.params.id) })));
  r.post("/patients/:id/analyze", auth, surgeonOnly, awrap(async (req) => {
    const c = PC.getPatientCase(req.user, req.params.id);
    const text = req.body?.history_text ?? c.history_text;
    const analysis = await analyzeHistory(text, { age: c.age, sex: c.sex, side: c.side, anatomy: req.body?.anatomy || "auto", complaint: req.body?.complaint });
    const up = { analysis, history_text: text, status: "analysed" };
    if (analysis.anatomy !== "unknown") up.anatomy = analysis.anatomy;
    if (!c.side && analysis.side !== "not stated") up.side = analysis.side;
    if (!c.age && analysis.age) up.age = analysis.age;
    up.procedure = analysis.procedure;
    return { case: PC.updatePatientCase(req.user, req.params.id, up) };
  }));

  r.get("/patients/:id/surgical-plan", auth, wrap((req) => {
    const c = PC.getPatientCase(req.user, req.params.id);
    return { surgical_plan: buildSurgicalPlan(c) };
  }));
  r.post("/patients/:id/surgical-brief", auth, surgeonOnly, awrap(async (req) => {
    const c = PC.getPatientCase(req.user, req.params.id);
    const brief = await surgicalBrief(c);
    if (brief) PC.updatePatientCase(req.user, req.params.id, { plan: { brief: { ...brief, at: new Date().toISOString() } } });
    return { brief };
  }));
  // Kit request from a patient case. Hip stems go through the tracked kit system (stock, QR, returns);
  // knee parts and non-SIGNATURE hip stems are not in the stock system yet, so the list is stored on the case.
  r.post("/patients/:id/kit-request", auth, requireRole("surgeon"), wrap((req, res) => {
    const c = PC.getPatientCase(req.user, req.params.id);
    const b = req.body || {};
    const plan = c.plan || {};
    let kit_id = null;
    if (!b.surgery_at || Number.isNaN(Date.parse(b.surgery_at))) throw Object.assign(new Error("Enter the surgery date and time."), { status: 400 });
    if (plan.hip && (!plan.hip.stem_family || plan.hip.stem_family === "signature")) {
      const sizes = (plan.hip.kit_stems || []).map((s) => Math.round(Number(s)) + 1).filter((x) => x >= 1 && x <= P.FULL_TRAY_UNITS);
      kit_id = P.createKit(req.user, {
        predicted_size: Math.round(Number(plan.hip.stem)) + 1, confidence: "medium", sizes, distributor_id: b.distributor_id,
        surgery_at: b.surgery_at, patient_ref: c.patient_ref, side: c.side, case_id: c.id, procedure: c.procedure || "Primary total hip arthroplasty",
        notes: [`Cups ${(plan.hip.kit_cups || []).join("/")} mm`, `head ${plan.hip.head_mm} mm${plan.hip.head_family_name ? ` (${plan.hip.head_family_name})` : ""}`, String(b.notes || "").trim()].filter(Boolean).join(" · "),
      });
    } else if (!plan.knee && !plan.hip) throw Object.assign(new Error("Save a 3D plan first."), { status: 400 });
    const kit_request = { kit_id, distributor_id: b.distributor_id, surgery_at: b.surgery_at, items: b.items || [], notes: b.notes || "", at: new Date().toISOString(), tracked: !!kit_id };
    res.status(201);
    return { case: PC.updatePatientCase(req.user, req.params.id, { status: "kit_requested", plan: { kit_request } }) };
  }));

  r.get("/analytics", auth, wrap((req) => P.analytics(req.user)));
  r.get("/analytics/demand", auth, requireRole("distributor_ops", "manufacturer_ops"), wrap((req) => P.demandAnalytics(req.user, req.query)));
  return r;
}
