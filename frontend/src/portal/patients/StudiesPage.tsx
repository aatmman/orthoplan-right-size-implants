// 3D templating: quick studies, without a patient history.
// Front + side X-rays -> joint check -> 3D bone -> implant fit (same full simulator as patient cases)
// -> patient-specific report (bone shape + measurements + chosen implant) for a personalised implant.
// A study can be turned into a full patient case later.
import React, { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Box, CheckCircle2, Download, FileText, Plus, Trash2, UserPlus } from "lucide-react";
import { useSession } from "../session";
import { navigate } from "../router";
import { cx, ErrorNote, fmtDateTime, Loading, Modal, Panel } from "../ui";
import { DEMO_RECON, demoUrl, type PatientCase } from "./data";
import { HipPlanner } from "./HipPlanner";
import { KneePlanner } from "./KneePlanner";
import { DeleteCaseModal, XrayStep } from "./PatientsPage";
import { reconOf, useCaseFileUrls } from "./recon";

const NOTE = "Approximate, demo-grade. Decision-support prototype, not for clinical use.";

export function StudiesPage({ params }: { params: URLSearchParams }) {
  const id = params.get("id");
  if (id) return <StudyWorkspace key={id} id={id} />;
  return <StudyList startNew={params.get("new") === "1"} />;
}

// ---------------------------------------------------------------- list

function StudyList({ startNew }: { startNew?: boolean }) {
  const { api, user } = useSession();
  const [list, setList] = useState<PatientCase[] | null>(null);
  const [err, setErr] = useState("");
  const [creating, setCreating] = useState(!!startNew);
  const [deleting, setDeleting] = useState<PatientCase | null>(null);
  const load = () => api<{ cases: PatientCase[] }>("/patients?kind=study").then((r) => setList(r.cases)).catch((e) => setErr(e.message));
  useEffect(() => {
    load();
  }, [api]); // eslint-disable-line react-hooks/exhaustive-deps
  const isSurgeon = user?.role === "surgeon";
  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">3D templating</h1>
          <p className="mt-1 max-w-2xl text-sm text-ink-secondary">
            Quick studies without a patient history: add a front and a side X-ray, get the 3D bone, try implants in the full simulator, and export a
            patient-specific report for a personalised implant. Hip (femur + pelvis) or knee.
          </p>
        </div>
        {isSurgeon && (
          <button className="btn btn-primary btn-sm" onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" /> New 3D study
          </button>
        )}
      </div>
      <div className="mb-4 rounded-lg border border-[#D9E3F7] bg-[#F7F9FD] px-3 py-2 text-[12.5px] text-ink-secondary">
        Need the full workflow (history, AI review, surgery plan, kit)? Use <a className="font-medium text-[#1E40AF] hover:underline" href="#/app/patients">Patients</a>, or turn a study into a patient case from inside it.
      </div>
      {err && <ErrorNote>{err}</ErrorNote>}
      {!list ? (
        <Loading />
      ) : list.length === 0 ? (
        <Panel>
          <div className="py-10 text-center">
            <Box className="mx-auto h-8 w-8 text-[#1E40AF]" />
            <div className="mt-2 font-display text-lg font-semibold text-ink">No 3D studies yet</div>
            <p className="mx-auto mt-1 max-w-md text-sm text-ink-secondary">Start with two X-rays of the same joint: one from the front, one from the side.</p>
            {isSurgeon && (
              <button className="btn btn-primary btn-sm mt-4" onClick={() => setCreating(true)}>
                <Plus className="h-4 w-4" /> New 3D study
              </button>
            )}
          </div>
        </Panel>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((c) => (
            <div key={c.id} className="group rounded-xl border border-line bg-white p-4 shadow-sm transition hover:border-[#1E40AF]/40 hover:shadow-md">
              <button className="block w-full text-left" onClick={() => navigate("/app/plan", { id: c.id })}>
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] text-ink-muted">{c.id}</span>
                  <span className={cx("rounded-full px-2 py-0.5 text-[11px] font-medium", c.status === "planned" ? "bg-[#ECF8F1] text-[#1F7A4D]" : "bg-[#F1F5FF] text-[#1E40AF]")}>
                    {c.status === "planned" ? "Implant fitted" : (c as any).scan_modality ? `3D from ${String((c as any).scan_modality).toUpperCase()}` : c.has_ap && c.has_lat ? "X-rays added" : "Needs X-rays"}
                  </span>
                </div>
                <div className="mt-1.5 font-display text-base font-semibold text-ink">{c.patient_ref}</div>
                <div className="mt-1 text-[12.5px] text-ink-secondary">
                  {c.anatomy === "hip" ? "Hip · femur + pelvis" : c.anatomy === "knee" ? "Knee · femur + tibia + kneecap" : "Joint: from the X-rays"}
                  {c.side && c.side !== "not stated" ? ` · ${c.side}` : ""}
                </div>
                <div className="mt-2 text-[11.5px] text-ink-muted">Updated {fmtDateTime(c.updated_at)}</div>
              </button>
              {isSurgeon && (
                <div className="mt-2 flex justify-end">
                  <button className="btn btn-ghost btn-sm text-red-600 hover:bg-red-50" onClick={() => setDeleting(c)} title="Delete study">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {creating && <NewStudyModal onClose={() => setCreating(false)} />}
      {deleting && <DeleteCaseModal c={deleting} onClose={() => setDeleting(null)} onDeleted={() => (setDeleting(null), load())} />}
    </div>
  );
}

function NewStudyModal({ onClose }: { onClose: () => void }) {
  const { api } = useSession();
  const [f, setF] = useState({ patient_ref: "", anatomy: "unknown", side: "left" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const create = async () => {
    setBusy(true);
    setErr("");
    try {
      const r = await api<{ case: PatientCase }>("/patients", { ...f, kind: "study" });
      navigate("/app/plan", { id: r.case.id });
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  };
  const opt = (v: string, label: string, sub: string) => (
    <button
      key={v}
      type="button"
      onClick={() => setF({ ...f, anatomy: v })}
      className={cx("rounded-lg border p-2.5 text-left transition", f.anatomy === v ? "border-[#1E40AF] bg-[#F1F5FF]" : "border-line hover:border-[#1E40AF]/40")}
    >
      <div className="text-sm font-semibold text-ink">{label}</div>
      <div className="text-[11.5px] text-ink-secondary">{sub}</div>
    </button>
  );
  return (
    <Modal open title="New 3D study" onClose={onClose}>
      <div className="space-y-3">
        <div>
          <div className="mb-1 text-xs font-medium text-ink-secondary">Joint</div>
          <div className="grid gap-2 sm:grid-cols-3">
            {opt("unknown", "Let the X-rays decide", "The film check suggests hip or knee")}
            {opt("hip", "Hip", "Femur stem + pelvis cup")}
            {opt("knee", "Knee", "Femur, tibia, kneecap parts")}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-medium text-ink-secondary">
            Label (optional)
            <input className="input mt-1 w-full" placeholder="e.g. initials or study name" value={f.patient_ref} onChange={(e) => setF({ ...f, patient_ref: e.target.value })} />
          </label>
          <label className="text-xs font-medium text-ink-secondary">
            Side
            <select className="input mt-1 w-full" value={f.side} onChange={(e) => setF({ ...f, side: e.target.value })}>
              <option value="left">Left</option>
              <option value="right">Right</option>
            </select>
          </label>
        </div>
        <p className="text-[12px] text-ink-muted">Use an ID or initials, never a full name. 3D needs two X-rays of the same joint: front (AP) and side (lateral).</p>
        {err && <ErrorNote>{err}</ErrorNote>}
        <div className="flex justify-end gap-2">
          <button className="btn btn-ghost btn-sm" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary btn-sm" disabled={busy} onClick={create}>
            Start <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- workspace

const STEPS = [
  { key: "xrays", label: "X-rays" },
  { key: "plan", label: "3D implant fit" },
  { key: "report", label: "Patient-specific report" },
] as const;
type StepKey = (typeof STEPS)[number]["key"];

function StudyWorkspace({ id }: { id: string }) {
  const { api, user } = useSession();
  const isSurgeon = user?.role === "surgeon";
  const [c, setC] = useState<PatientCase | null>(null);
  const [err, setErr] = useState("");
  const [step, setStep] = useState<StepKey>("xrays");
  const [deleting, setDeleting] = useState(false);
  const [converting, setConverting] = useState(false);
  useEffect(() => {
    api<{ case: PatientCase }>(`/patients/${id}`)
      .then((r) => {
        setC(r.case);
        setStep(r.case.status === "planned" || r.case.status === "kit_requested" ? "plan" : (r.case.imaging.ap && r.case.imaging.lat) || (r.case.imaging as any).recon?.scan_modality ? (r.case.anatomy !== "unknown" ? "plan" : "xrays") : "xrays");
      })
      .catch((e) => setErr(e.message));
  }, [api, id]);
  const save = async (patch: Partial<PatientCase>) => {
    const r = await api<{ case: PatientCase }>(`/patients/${id}`, patch, "PATCH");
    setC(r.case);
    return r.case;
  };
  if (err) return <ErrorNote>{err}</ErrorNote>;
  if (!c) return <Loading />;
  const done: Record<StepKey, boolean> = {
    xrays: (!!(c.imaging.ap && c.imaging.lat) || !!(c.imaging as any).recon?.scan_modality) && c.anatomy !== "unknown", // a CT/MRI study has no films
    plan: !!(c.plan?.hip || c.plan?.knee),
    report: false,
  };
  return (
    <div className={cx("mx-auto", step === "plan" ? "max-w-none" : "max-w-6xl")}>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <button className="btn btn-ghost btn-sm" onClick={() => navigate("/app/plan")}>
          <ArrowLeft className="h-4 w-4" /> Studies
        </button>
        <div>
          <div className="font-display text-lg font-semibold text-ink">
            {c.patient_ref} <span className="font-mono text-xs font-normal text-ink-muted">{c.id}</span>
          </div>
          <div className="text-[12.5px] text-ink-secondary">
            3D study · {c.anatomy === "unknown" ? "joint from the X-rays" : c.anatomy} {c.side ? `· ${c.side}` : ""}
          </div>
        </div>
        {isSurgeon && (
          <div className="flex gap-1">
            <button className="btn btn-ghost btn-sm" onClick={() => setConverting(true)} title="Turn this study into a full patient case">
              <UserPlus className="h-4 w-4" /> Make patient case
            </button>
            <button className="btn btn-ghost btn-sm text-red-600 hover:bg-red-50" onClick={() => setDeleting(true)} title="Delete this study">
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        )}
        <nav className="ml-auto flex items-center gap-1 rounded-xl border border-line bg-white p-1">
          {STEPS.map((s, i) => {
            const reachable = i === 0 || done[STEPS[i - 1].key] || done[s.key];
            return (
              <button
                key={s.key}
                disabled={!reachable}
                title={reachable ? undefined : `Finish "${STEPS[i - 1].label}" first`}
                onClick={() => setStep(s.key)}
                className={cx(
                  "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition",
                  step === s.key ? "bg-[#1E40AF] text-white" : reachable ? "text-ink-secondary hover:bg-[#F1F4FA]" : "cursor-not-allowed text-ink-muted opacity-50",
                )}
              >
                {done[s.key] && step !== s.key ? <CheckCircle2 className="h-3.5 w-3.5 text-success" /> : <span className="font-mono text-[11px] opacity-70">{i + 1}</span>}
                {s.label}
              </button>
            );
          })}
        </nav>
      </div>
      <fieldset disabled={!isSurgeon && step === "xrays"} className="contents">
        {step === "xrays" && <XrayStep c={c} save={save} onCase={setC} pending={[]} onNext={() => setStep("plan")} />}
      </fieldset>
      {step === "plan" &&
        (c.anatomy === "knee" ? (
          <KneePlanner c={c} save={save} readOnly={!isSurgeon} onNext={() => setStep("report")} nextLabel="Next: patient-specific report" />
        ) : c.anatomy === "hip" ? (
          <HipPlanner c={c} save={save} readOnly={!isSurgeon} onNext={() => setStep("report")} nextLabel="Next: patient-specific report" />
        ) : (
          <ErrorNote>The joint is not set yet. Add the two X-rays first: the film check sets hip or knee.</ErrorNote>
        ))}
      {step === "report" && <StudyReport c={c} onBack={() => setStep("plan")} onConvert={() => setConverting(true)} />}
      {deleting && <DeleteCaseModal c={c} onClose={() => setDeleting(false)} onDeleted={() => navigate("/app/plan")} />}
      {converting && (
        <Modal open title="Make this a patient case?" onClose={() => setConverting(false)}>
          <p className="text-sm text-ink-secondary">
            The study moves to <b>Patients</b> with its X-rays, 3D bone and implant plan. You can then add the history, get the AI review, the surgery plan
            and request a kit. This cannot be turned back into a study.
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <button className="btn btn-ghost btn-sm" onClick={() => setConverting(false)}>
              Cancel
            </button>
            <button
              className="btn btn-primary btn-sm"
              onClick={async () => {
                await save({ kind: "patient" } as any);
                navigate("/app/patients", { id: c.id });
              }}
            >
              <UserPlus className="h-4 w-4" /> Make patient case
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- patient-specific report

function download(name: string, text: string, type = "application/json") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function StudyReport({ c, onBack, onConvert }: { c: PatientCase; onBack: () => void; onConvert: () => void }) {
  const recon = reconOf(c);
  const hip = c.anatomy === "hip";
  const parts = hip ? (["femur", "pelvis"] as const) : (["knee"] as const);
  const own = parts.filter((p) => recon?.[p]);
  const ownFiles = own.flatMap((p) => recon![p]!.files.filter((f) => f.endsWith(".stl")));
  const ownUrls = useCaseFileUrls(c.id, ownFiles);
  const [demo, setDemo] = useState<Record<string, any>>({});
  useEffect(() => {
    const need = parts.filter((p) => !recon?.[p]);
    Promise.all(need.map((p) => fetch(demoUrl(`${DEMO_RECON[p]}.json`)).then((r) => r.json()).then((j) => [p, j] as const)))
      .then((pairs) => setDemo(Object.fromEntries(pairs)))
      .catch(() => setDemo({}));
  }, [c.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const plan = hip ? c.plan?.hip : c.plan?.knee;
  const bone = (p: string) => (recon as any)?.[p]?.meta || demo[p] || null;
  const meas = (p: string) => bone(p)?.measurements || null;
  const usedDemo = parts.some((p) => !recon?.[p]);
  const stlLinks: { label: string; href: string; name: string }[] = [];
  for (const p of parts) {
    if (recon?.[p]) for (const f of recon[p]!.files.filter((x) => x.endsWith(".stl"))) ownUrls[f] && stlLinks.push({ label: f, href: ownUrls[f], name: `${c.id}_${f}` });
    else if (hip) stlLinks.push({ label: `${p} (demo bone)`, href: demoUrl(`${DEMO_RECON[p]}.stl`), name: `${c.id}_${p}_demo.stl` });
    else for (const b of ["femur", "tibia", "patella"]) stlLinks.push({ label: `${b} (demo bone)`, href: demoUrl(`${DEMO_RECON.knee}_${b}.stl`), name: `${c.id}_${b}_demo.stl` });
  }
  const report = {
    study: c.id,
    label: c.patient_ref,
    joint: c.anatomy,
    side: c.side,
    made_at: new Date().toISOString(),
    bone_source: usedDemo ? "demo reconstruction (this study's own 3D was not built)" : (recon as any)?.scan_modality ? `built from this study's ${String((recon as any).scan_modality).toUpperCase()} scan (${recon?.source})` : `built from this study's front + side X-rays (${recon?.source || "model service"})`,
    bone_measurements: Object.fromEntries(parts.map((p) => [p, meas(p)])),
    chosen_implant: plan || null,
    notice: (recon as any)?.scan_modality ? "3D from a CT/MRI scan. Implant widths partly estimated (not published by the maker)." : "3D from two X-rays (front + side). One X-ray cannot give a 3D shape. Implant widths partly estimated (not published by the maker).",
    disclaimer: NOTE,
  };
  const rows: [string, string][] = [];
  const m0 = meas(hip ? "femur" : "knee") || {};
  const fmt = (v: any, u = " mm") => (typeof v === "number" && isFinite(v) ? `${Math.round(v * 10) / 10}${u}` : v == null ? "—" : String(v));
  if (hip) {
    rows.push(["Femoral head diameter", fmt(m0.head_diameter_mm)], ["Canal width", fmt(m0.canal_width_mm)], ["Neck-shaft angle", m0.neck_shaft_angle_deg != null ? `${fmt(m0.neck_shaft_angle_deg, "°")} (reference only)` : "—"]);
    if (plan) rows.push(["Stem", `${plan.stem_family_name} size ${plan.stem}`], ["Cup / head", `${plan.cup_od} mm cup · ${plan.head_mm} mm head`], ["Bone around stem (thinnest)", fmt(plan.numbers?.bone_around_stem_min_mm)], ["Canal fill", fmt(plan.numbers?.canal_fill_pct, "%")], ["Leg length / offset change", `${fmt(plan.numbers?.leg_length_change_mm)} / ${fmt(plan.numbers?.offset_change_mm)}`]);
  } else {
    const KL: Record<string, string> = { femur_ap_mm: "Femur front-to-back size", femur_ml_mm: "Femur side-to-side width", tibia_ml_mm: "Tibia side-to-side width", tibia_ap_mm: "Tibia front-to-back size", patella_width_mm: "Kneecap width", patella_thickness_mm: "Kneecap thickness" };
    for (const [k, v] of Object.entries(m0).slice(0, 6)) rows.push([KL[k] || k.replace(/_/g, " "), fmt(v as any, k.endsWith("_mm") ? " mm" : "")]);
    if (plan) rows.push(["Implant", `${plan.family_name}`], ["Femoral part / tray / insert", `${plan.femur} / ${plan.tray} / ${plan.insert_mm} mm`]);
  }
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
      <div className="space-y-4">
        <Panel title="Patient-specific report" subtitle="The bone shape and numbers a designer needs to check or make an implant for this patient.">
          {usedDemo && <div className="mb-3 rounded-lg border border-[#F3E0B5] bg-[#FFFAEE] px-3 py-2 text-[12.5px] text-ink">This study uses the demo bone: its own 3D was not built from its X-rays. Build 3D on the X-ray step for a true patient-specific bone.</div>}
          <table className="w-full text-[13px]">
            <tbody>
              {rows.map(([k, v]) => (
                <tr key={k} className="border-b border-line last:border-0">
                  <td className="py-1.5 pr-3 text-ink-secondary">{k}</td>
                  <td className="py-1.5 text-right font-mono text-ink">{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!plan && <p className="mt-2 text-[12.5px] text-ink-muted">Save a plan in the 3D implant fit step to add the chosen implant.</p>}
        </Panel>
        <Panel title="Files">
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-secondary btn-sm" onClick={() => download(`${c.id}_patient_specific_report.json`, JSON.stringify(report, null, 1))}>
              <FileText className="h-4 w-4" /> Report (JSON)
            </button>
            {stlLinks.map((l) => (
              <a key={l.name} className="btn btn-secondary btn-sm" href={l.href} download={l.name}>
                <Download className="h-4 w-4" /> {l.label}
              </a>
            ))}
            <button className="btn btn-secondary btn-sm" onClick={() => window.print()}>
              Print
            </button>
          </div>
          <p className="mt-2 text-[11.5px] text-ink-muted">STL bone files open in any 3D / CAD tool. {NOTE}</p>
        </Panel>
        <div className="flex justify-between">
          <button className="btn btn-ghost btn-sm" onClick={onBack}>
            <ArrowLeft className="h-4 w-4" /> Back to 3D fit
          </button>
          <button className="btn btn-primary btn-sm" onClick={onConvert}>
            <UserPlus className="h-4 w-4" /> Make patient case (history, surgery plan, kit)
          </button>
        </div>
      </div>
      <Panel title="How this helps a personalised implant">
        <ul className="list-disc space-y-1.5 pl-4 text-[12.5px] text-ink-secondary">
          <li>{usedDemo ? "Once built from this patient's own two X-rays, the 3D bone has this patient's size and shape, not an average." : "The 3D bone comes from this patient's own two X-rays, so its size and shape are this patient's own, not an average."}</li>
          <li>The fit numbers show where a standard size is tight or loose; a designer can change those areas.</li>
          <li>The STL files can go straight into CAD to design or check a custom stem or knee part.</li>
          <li>A custom implant still needs CT and the maker's engineering checks before use.</li>
        </ul>
      </Panel>
    </div>
  );
}
