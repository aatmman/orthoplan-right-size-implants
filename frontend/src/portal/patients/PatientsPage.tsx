import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bot,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  ImageIcon,
  Loader2,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useSession } from "../session";
import { navigate } from "../router";
import { cx, ErrorNote, fmtDateTime, Loading, Modal, PageHeader, Panel, Pill } from "../ui";
import { type Analysis, DEMO_RECON, demoUrl, type PatientCase, type XrayImage, readHistoryFiles, SAMPLE_HISTORY, STATUS_LABEL } from "./data";
import { KneePlanner } from "./KneePlanner";
import { HipPlanner } from "./HipPlanner";
import { SurgeryPlan } from "./SurgeryPlan";
import { BuildFrom3D, reconOf } from "./recon";

// ---------------------------------------------------------------- list

export function PatientsPage({ params }: { params: URLSearchParams }) {
  const id = params.get("id");
  if (id) return <CaseWorkspace key={id} id={id} />;
  return <PatientList key={params.get("new") || ""} startNew={params.get("new") === "1"} />;
}

function PatientList({ startNew }: { startNew?: boolean }) {
  const { api, user } = useSession();
  const [cases, setCases] = useState<PatientCase[] | null>(null);
  const [err, setErr] = useState("");
  const [creating, setCreating] = useState(!!startNew && user?.role === "surgeon");
  const [q, setQ] = useState("");
  const [joint, setJoint] = useState("");
  const [status, setStatus] = useState("");
  const [editing, setEditing] = useState<PatientCase | null>(null);
  const [deleting, setDeleting] = useState<PatientCase | null>(null);
  const load = () => api<{ cases: PatientCase[] }>("/patients").then((r) => setCases(r.cases)).catch((e) => setErr(e.message));
  useEffect(() => {
    load();
  }, [api]); // eslint-disable-line react-hooks/exhaustive-deps
  const isSurgeon = user?.role === "surgeon";
  const shown = (cases || []).filter((c) => {
    const t = q.trim().toLowerCase();
    if (t && ![c.id, c.patient_ref, c.procedure, c.side].join(" ").toLowerCase().includes(t)) return false;
    if (joint && c.anatomy !== joint) return false;
    if (status && c.status !== status) return false;
    return true;
  });
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        eyebrow="Patients"
        title="Patient cases"
        subtitle="Add the patient's history, let the assistant read it, add the two X-rays, then plan in 3D."
        actions={
          isSurgeon && (
            <button className="btn btn-primary btn-sm" onClick={() => setCreating(true)}>
              <Plus className="h-4 w-4" /> New patient case
            </button>
          )
        }
      />
      {err && <ErrorNote>{err}</ErrorNote>}
      {creating && <NewCaseCard onClose={() => setCreating(false)} />}
      {!!cases?.length && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <input className="input h-9 w-full pl-8" placeholder="Search by ID, patient, procedure…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select className="input h-9 w-36 py-0" value={joint} onChange={(e) => setJoint(e.target.value)} aria-label="Joint">
            <option value="">All joints</option>
            <option value="hip">Hip</option>
            <option value="knee">Knee</option>
            <option value="unknown">Not set</option>
          </select>
          <select className="input h-9 w-40 py-0" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
            <option value="">All stages</option>
            {Object.entries(STATUS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <span className="text-[12px] text-ink-muted">
            {shown.length} of {cases.length}
          </span>
        </div>
      )}
      {!cases ? (
        <Loading />
      ) : cases.length === 0 && !creating ? (
        <Panel>
          <div className="py-10 text-center">
            <ClipboardCheck className="mx-auto h-9 w-9 text-[#1E40AF]" />
            <h3 className="mt-3 font-display text-base font-semibold text-ink">No patient cases yet</h3>
            <p className="mx-auto mt-1 max-w-md text-sm text-ink-secondary">Start with the history. The assistant suggests the procedure, the implants needed and what to check before surgery.</p>
            {isSurgeon && (
              <button className="btn btn-primary btn-sm mt-4" onClick={() => setCreating(true)}>
                <Plus className="h-4 w-4" /> New patient case
              </button>
            )}
          </div>
        </Panel>
      ) : shown.length === 0 ? (
        <Panel>
          <div className="py-8 text-center text-sm text-ink-secondary">
            No case matches these filters.{" "}
            <button className="font-medium text-[#1E40AF] hover:underline" onClick={() => (setQ(""), setJoint(""), setStatus(""))}>
              Clear filters
            </button>
          </div>
        </Panel>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((c) => (
            <div
              key={c.id}
              role="button"
              tabIndex={0}
              onClick={() => navigate("/app/patients", { id: c.id })}
              onKeyDown={(e) => e.key === "Enter" && navigate("/app/patients", { id: c.id })}
              className="group card-hover cursor-pointer rounded-[12px] border border-line bg-white p-4 text-left transition hover:border-[#C7D4EE] hover:shadow-md"
            >
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs text-ink-muted">{c.id}</span>
                {isSurgeon && (
                  <span className="ml-1 flex gap-0.5 opacity-60 transition group-hover:opacity-100">
                    <button className="rounded p-1 text-ink-secondary hover:bg-[#F1F5FF] hover:text-[#1E40AF]" title="Edit details" aria-label={`Edit ${c.patient_ref}`} onClick={(e) => (e.stopPropagation(), setEditing(c))}>
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button className="rounded p-1 text-ink-secondary hover:bg-red-50 hover:text-red-600" title="Delete case" aria-label={`Delete ${c.patient_ref}`} onClick={(e) => (e.stopPropagation(), setDeleting(c))}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </span>
                )}
                <span className="ml-auto">
                  <Pill tone={c.status === "planned" || c.status === "kit_requested" ? "good" : c.status === "intake" ? "neutral" : "info"}>{STATUS_LABEL[c.status]}</Pill>
                </span>
              </div>
              <div className="mt-2 font-display text-[15px] font-semibold text-ink">{c.patient_ref}</div>
              <div className="text-sm text-ink-secondary">
                {[c.age && `${c.age} y`, c.sex, c.side && c.side !== "not stated" && `${c.side} side`].filter(Boolean).join(" · ") || "—"}
              </div>
              <div className="mt-2 line-clamp-2 text-[13px] text-ink">{c.procedure || "Not analysed yet"}</div>
              {(c.anatomy === "hip" || c.anatomy === "knee") && (
                <div className="mt-2 inline-flex rounded-md bg-[#F1F5FF] px-2 py-0.5 text-[11.5px] font-medium text-[#1E40AF]">{c.anatomy === "hip" ? "3D: femur + pelvis · stem + cup" : "3D: femur + tibia + kneecap"}</div>
              )}
              <div className="mt-3 flex items-center gap-3 text-[11.5px] text-ink-muted">
                <span>{c.anatomy !== "unknown" ? c.anatomy.toUpperCase() : "Joint ?"}</span>
                <span>X-rays: {c.has_ap ? "AP ✓" : "AP –"} {c.has_lat ? "LAT ✓" : "LAT –"}</span>
                <span className="ml-auto">{fmtDateTime(c.updated_at)}</span>
              </div>
            </div>
          ))}
        </div>
      )}
      {editing && <EditCaseModal c={editing} onClose={() => setEditing(null)} onSaved={() => (setEditing(null), load())} />}
      {deleting && <DeleteCaseModal c={deleting} onClose={() => setDeleting(null)} onDeleted={() => (setDeleting(null), load())} />}
    </div>
  );
}

export function EditCaseModal({ c, onClose, onSaved }: { c: PatientCase; onClose: () => void; onSaved: (c: PatientCase) => void }) {
  const { api } = useSession();
  const [f, setF] = useState({ patient_ref: c.patient_ref, age: c.age ? String(c.age) : "", sex: c.sex || "", side: c.side && c.side !== "not stated" ? c.side : "", anatomy: c.anatomy || "unknown", procedure: c.procedure || "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const jointChanged = f.anatomy !== c.anatomy && !!(c.plan?.knee || c.plan?.hip);
  const save = async () => {
    setBusy(true);
    setErr("");
    try {
      const r = await api<{ case: PatientCase }>(`/patients/${c.id}`, { ...f, age: f.age || null }, "PATCH");
      onSaved(r.case);
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={`Edit ${c.id}`}
      footer={
        <>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary btn-sm" disabled={busy || !f.patient_ref.trim()} onClick={save}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Save changes
          </button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-medium text-ink-secondary sm:col-span-2">
          Patient ID / initials
          <input className="input mt-1 w-full" value={f.patient_ref} onChange={(e) => setF({ ...f, patient_ref: e.target.value })} autoFocus />
        </label>
        <label className="text-xs font-medium text-ink-secondary">
          Age
          <input className="input mt-1 w-full" type="number" min={1} max={120} value={f.age} onChange={(e) => setF({ ...f, age: e.target.value })} />
        </label>
        <label className="text-xs font-medium text-ink-secondary">
          Sex
          <select className="input mt-1 w-full" value={f.sex} onChange={(e) => setF({ ...f, sex: e.target.value })}>
            <option value="">—</option>
            <option>Female</option>
            <option>Male</option>
            <option>Other</option>
          </select>
        </label>
        <label className="text-xs font-medium text-ink-secondary">
          Side
          <select className="input mt-1 w-full" value={f.side} onChange={(e) => setF({ ...f, side: e.target.value })}>
            <option value="">Not set</option>
            <option value="left">Left</option>
            <option value="right">Right</option>
            <option value="bilateral">Both</option>
          </select>
        </label>
        <label className="text-xs font-medium text-ink-secondary">
          Joint
          <select className="input mt-1 w-full" value={f.anatomy} onChange={(e) => setF({ ...f, anatomy: e.target.value as any })}>
            <option value="unknown">Not set</option>
            <option value="hip">Hip</option>
            <option value="knee">Knee</option>
          </select>
        </label>
        <label className="text-xs font-medium text-ink-secondary sm:col-span-2">
          Procedure
          <input className="input mt-1 w-full" value={f.procedure} onChange={(e) => setF({ ...f, procedure: e.target.value })} placeholder="e.g. Primary total hip replacement (THA)" />
        </label>
      </div>
      {jointChanged && <div className="mt-3 rounded-md border border-[#F3E0B5] bg-[#FFFAEE] px-3 py-2 text-[12.5px] text-ink">This case already has a saved {c.plan?.knee ? "knee" : "hip"} plan. Changing the joint means planning again in step 4.</div>}
      {err && <div className="mt-3"><ErrorNote>{err}</ErrorNote></div>}
    </Modal>
  );
}

export function DeleteCaseModal({ c, onClose, onDeleted }: { c: PatientCase; onClose: () => void; onDeleted: () => void }) {
  const { api } = useSession();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const kit = c.plan?.kit_request;
  const del = async () => {
    setBusy(true);
    setErr("");
    try {
      await api(`/patients/${c.id}`, undefined, "DELETE");
      onDeleted();
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Delete patient case?"
      footer={
        <>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>
            Keep it
          </button>
          <button className="btn btn-sm bg-red-600 text-white hover:bg-red-700 disabled:opacity-50" disabled={busy || typed.trim() !== c.id} onClick={del}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} Delete for good
          </button>
        </>
      }
    >
      <p className="text-sm text-ink">
        <strong>{c.patient_ref}</strong> ({c.id}) and everything in it — history, AI review, X-rays and the 3D plan — will be removed. This cannot be undone.
      </p>
      {(kit || c.status === "kit_requested") && (
        <div className="mt-3 rounded-md border border-[#F3E0B5] bg-[#FFFAEE] px-3 py-2 text-[12.5px] text-ink">
          This case has a kit request{kit?.kit_id ? ` (${kit.kit_id})` : ""}. If the kit has not left the distributor yet, it will be cancelled and its implants go back to stock. A kit already sent or used must be returned first.
        </div>
      )}
      <label className="mt-4 block text-xs font-medium text-ink-secondary">
        Type <span className="font-mono text-ink">{c.id}</span> to confirm
        <input className="input mt-1 w-full font-mono" value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus />
      </label>
      {err && <div className="mt-3"><ErrorNote>{err}</ErrorNote></div>}
    </Modal>
  );
}

function NewCaseCard({ onClose }: { onClose: () => void }) {
  const { api } = useSession();
  const [f, setF] = useState({ patient_ref: "", age: "", sex: "", side: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const create = async () => {
    setBusy(true);
    setErr("");
    try {
      const r = await api<{ case: PatientCase }>("/patients", f);
      navigate("/app/patients", { id: r.case.id });
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  };
  return (
    <Panel title="New patient case" subtitle="Use a hospital ID or initials — not the full name." actions={<button className="btn btn-ghost btn-sm" onClick={onClose}><X className="h-4 w-4" /></button>} className="mb-4">
      <div className="grid gap-3 sm:grid-cols-4">
        <label className="text-xs font-medium text-ink-secondary">
          Patient ID / initials
          <input className="input mt-1 w-full" value={f.patient_ref} onChange={(e) => setF({ ...f, patient_ref: e.target.value })} placeholder="e.g. MRN-30412 or R.K." autoFocus />
        </label>
        <label className="text-xs font-medium text-ink-secondary">
          Age
          <input className="input mt-1 w-full" type="number" value={f.age} onChange={(e) => setF({ ...f, age: e.target.value })} />
        </label>
        <label className="text-xs font-medium text-ink-secondary">
          Sex
          <select className="input mt-1 w-full" value={f.sex} onChange={(e) => setF({ ...f, sex: e.target.value })}>
            <option value="">—</option>
            <option>Female</option>
            <option>Male</option>
            <option>Other</option>
          </select>
        </label>
        <label className="text-xs font-medium text-ink-secondary">
          Side
          <select className="input mt-1 w-full" value={f.side} onChange={(e) => setF({ ...f, side: e.target.value })}>
            <option value="">Let AI find it</option>
            <option value="left">Left</option>
            <option value="right">Right</option>
            <option value="bilateral">Both</option>
          </select>
        </label>
      </div>
      {err && <ErrorNote>{err}</ErrorNote>}
      <div className="mt-4 flex justify-end">
        <button className="btn btn-primary btn-sm" disabled={busy || !f.patient_ref.trim()} onClick={create}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />} Create and add history
        </button>
      </div>
    </Panel>
  );
}

// ---------------------------------------------------------------- workspace

const STEPS = [
  { key: "history", label: "History" },
  { key: "review", label: "AI review" },
  { key: "xrays", label: "X-rays" },
  { key: "plan", label: "3D plan & sizes" },
  { key: "surgery", label: "Surgery plan & kit" },
] as const;
type StepKey = (typeof STEPS)[number]["key"];

function CaseWorkspace({ id }: { id: string }) {
  const { api, user } = useSession();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const isSurgeon = user?.role === "surgeon";
  const [c, setC] = useState<PatientCase | null>(null);
  const [err, setErr] = useState("");
  const [step, setStep] = useState<StepKey>("history");
  const [pendingImages, setPendingImages] = useState<XrayImage[]>([]);
  useEffect(() => {
    api<{ case: PatientCase }>(`/patients/${id}`)
      .then((r) => {
        setC(r.case);
        setStep(r.case.status === "intake" ? "history" : r.case.status === "analysed" ? "review" : r.case.status === "imaging" ? "xrays" : r.case.status === "kit_requested" ? "surgery" : "plan");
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
    history: !!c.history_text,
    review: !!c.analysis,
    xrays: !!(c.imaging.ap && c.imaging.lat),
    plan: c.status === "planned" || c.status === "kit_requested",
    surgery: c.status === "kit_requested",
  };
  return (
    <div className={cx("mx-auto", step === "plan" || step === "surgery" ? "max-w-none" : "max-w-6xl")}>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <button className="btn btn-ghost btn-sm" onClick={() => navigate("/app/patients")}>
          <ArrowLeft className="h-4 w-4" /> Cases
        </button>
        <div>
          <div className="font-display text-lg font-semibold text-ink">
            {c.patient_ref} <span className="font-mono text-xs font-normal text-ink-muted">{c.id}</span>
          </div>
          <div className="text-[12.5px] text-ink-secondary">
            {[c.age && `${c.age} y`, c.sex, c.side && `${c.side} side`, c.procedure].filter(Boolean).join(" · ") || "New case"}
          </div>
        </div>
        {user?.role === "surgeon" && (
          <div className="flex gap-1">
            <button className="btn btn-ghost btn-sm" onClick={() => setEditing(true)} title="Edit patient details">
              <Pencil className="h-4 w-4" /> Edit
            </button>
            <button className="btn btn-ghost btn-sm text-red-600 hover:bg-red-50" onClick={() => setDeleting(true)} title="Delete this case">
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
      {!isSurgeon && <div className="mb-3 rounded-lg border border-[#D9E3F7] bg-[#F7F9FD] px-3 py-2 text-[12.5px] text-ink-secondary">View only. Only the surgeon can change this case. You can look at every step, the 3D plan and the surgery plan.</div>}
      <fieldset disabled={!isSurgeon && step !== "plan" && step !== "surgery"} className="contents">
      {step === "history" && (
        <HistoryStep
          c={c}
          save={save}
          onImages={setPendingImages}
          onAnalysed={(nc) => {
            setC(nc);
            setStep("review");
          }}
        />
      )}
      {step === "review" && c.analysis && <ReviewStep key={c.updated_at} c={c} save={save} onCase={setC} onNext={() => setStep("xrays")} onBack={() => setStep("history")} />}
      {step === "xrays" && <XrayStep c={c} save={save} onCase={setC} pending={pendingImages} onNext={() => setStep("plan")} />}
      </fieldset>
      {step === "plan" && (c.anatomy === "knee" ? <KneePlanner c={c} save={save} readOnly={!isSurgeon} onNext={() => setStep("surgery")} /> : c.anatomy === "hip" ? <HipPlanner c={c} save={save} readOnly={!isSurgeon} onNext={() => setStep("surgery")} /> : <ErrorNote>The joint is not set yet. Add the X-rays (the automatic check sets hip or knee) or pick it with Edit case.</ErrorNote>)}
      {step === "surgery" && <SurgeryPlan c={c} onCase={setC} onBack={() => setStep("plan")} />}
      {editing && <EditCaseModal c={c} onClose={() => setEditing(false)} onSaved={(nc) => (setC(nc), setEditing(false))} />}
      {deleting && <DeleteCaseModal c={c} onClose={() => setDeleting(false)} onDeleted={() => navigate("/app/patients")} />}
    </div>
  );
}

// ---------------------------------------------------------------- step 1: history

function HistoryStep({ c, save, onImages, onAnalysed }: { c: PatientCase; save: (p: Partial<PatientCase>) => Promise<PatientCase>; onImages: (i: XrayImage[]) => void; onAnalysed: (c: PatientCase) => void }) {
  const { api } = useSession();
  const [text, setText] = useState(c.history_text || "");
  const [files, setFiles] = useState(c.files || []);
  const [images, setImages] = useState<XrayImage[]>([]);
  const [busy, setBusy] = useState<"" | "read" | "ai">("");
  const [msgs, setMsgs] = useState<string[]>([]);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const addFiles = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy("read");
    const r = await readHistoryFiles(Array.from(list));
    setBusy("");
    if (r.text) setText((t) => (t ? `${t}\n\n${r.text}` : r.text));
    setFiles((f) => [...f, ...r.info]);
    setImages((i) => {
      const next = [...i, ...r.images];
      onImages(next);
      return next;
    });
    setMsgs([
      ...r.errors,
      ...(r.images.length ? [`Found ${r.images.length} image(s) that may be X-rays — they'll be ready in the X-ray step.`] : []),
    ]);
  };
  const analyse = async () => {
    setBusy("ai");
    setMsgs([]);
    try {
      const extra = images.length ? { imaging: { extra: images } } : {};
      await save({ history_text: text, files, ...extra } as any);
      const r = await api<{ case: PatientCase }>(`/patients/${c.id}/analyze`, { history_text: text });
      onAnalysed(r.case);
    } catch (e: any) {
      setMsgs([e.message]);
    } finally {
      setBusy("");
    }
  };
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
      <Panel title="Patient history" subtitle="Type or paste the history, or drop the patient's file (PDF, text or images). X-ray images inside are picked up automatically.">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            addFiles(e.dataTransfer.files);
          }}
          className={cx("mb-3 flex items-center gap-3 rounded-xl border border-dashed px-4 py-3 transition", drag ? "border-[#1E40AF] bg-[#EEF3FF]" : "border-line bg-[#F8FAFD]")}
        >
          <Upload className="h-5 w-5 text-[#1E40AF]" />
          <div className="flex-1 text-[13px] text-ink-secondary">
            Drop the history file here or{" "}
            <button className="font-medium text-[#1E40AF] underline-offset-2 hover:underline" onClick={() => input.current?.click()}>
              choose files
            </button>
            <div className="text-[11.5px] text-ink-muted">PDF, TXT, JSON, PNG/JPG · several files at once is fine</div>
          </div>
          {busy === "read" && <Loader2 className="h-4 w-4 animate-spin text-[#1E40AF]" />}
          <input ref={input} type="file" multiple hidden accept=".pdf,.txt,.md,.json,.csv,image/*" onChange={(e) => addFiles(e.target.files)} />
        </div>
        {files.length > 0 && (
          <div className="mb-3 flex flex-wrap gap-2">
            {files.map((f, i) => (
              <span key={i} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-white px-2 py-1 text-[12px] text-ink-secondary">
                {f.kind === "image" ? <ImageIcon className="h-3.5 w-3.5" /> : <FileText className="h-3.5 w-3.5" />}
                {f.name}
                {f.images ? <span className="text-ink-muted">· {f.images} img</span> : null}
              </span>
            ))}
          </div>
        )}
        <textarea
          className="input min-h-[300px] w-full font-[450] leading-relaxed"
          placeholder="Complaint, how long, what the X-ray shows, past illnesses, medicines, allergies, BMI…"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {msgs.map((m, i) => (
          <div key={i} className="mt-2 text-[12.5px] text-ink-secondary">
            {m}
          </div>
        ))}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {!text && (
            <button className="btn btn-ghost btn-sm" onClick={() => setText(SAMPLE_HISTORY)}>
              Use a sample history
            </button>
          )}
          <button className="btn btn-primary btn-sm ml-auto" disabled={!text.trim() || !!busy} onClick={analyse}>
            {busy === "ai" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} Analyse with AI
          </button>
        </div>
      </Panel>
      <AssistantCard title="What the assistant will do">
        <ul className="space-y-2">
          <li>Find the joint, side and likely procedure.</li>
          <li>List the implants needed (Orthovasive families) and how each is sized.</li>
          <li>Flag risks: blood thinners, diabetes, metal allergy, weak bone…</li>
          <li>Say which X-rays are needed and what is missing from the history.</li>
        </ul>
        <p className="mt-3 text-[11.5px] text-ink-muted">Names, phone numbers and IDs are removed before any text goes to an outside AI service. The surgeon decides — this is decision support only.</p>
      </AssistantCard>
    </div>
  );
}

// ---------------------------------------------------------------- step 2: AI review

function ReviewStep({ c, save, onCase, onNext, onBack }: { c: PatientCase; save: (p: Partial<PatientCase>) => Promise<PatientCase>; onCase: (c: PatientCase) => void; onNext: () => void; onBack: () => void }) {
  const a = c.analysis as Analysis;
  const { api } = useSession();
  const [anatomy, setAnatomy] = useState(c.anatomy);
  const [side, setSide] = useState(c.side || a.side);
  const [checks, setChecks] = useState<Record<number, boolean>>(c.plan?.checklist || {});
  const [busy, setBusy] = useState(false);
  const reanalyse = async (an: string) => {
    setBusy(true);
    const r = await api<{ case: PatientCase }>(`/patients/${c.id}/analyze`, { anatomy: an });
    setBusy(false);
    onCase(r.case);
  };
  const confirm = async () => {
    setBusy(true);
    await save({ anatomy, side, plan: { checklist: checks } } as any);
    setBusy(false);
    onNext();
  };
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
      <div className="space-y-4">
        <Panel>
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EEF3FF] text-[#1E40AF]">
              <Bot className="h-5 w-5" />
            </div>
            <div className="flex-1">
              <div className="text-[11.5px] font-medium uppercase tracking-wide text-ink-muted">Suggested procedure</div>
              <div className="font-display text-xl font-semibold text-ink">{a.procedure}</div>
              <p className="mt-1 text-sm text-ink-secondary">{a.summary}</p>
              <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-ink-muted">
                <Pill tone="info">{a.engine === "rules" ? "Rule engine" : `Rules + ${a.ai_model}`}</Pill>
                {a.ai_note && <span>{a.ai_note}</span>}
              </div>
            </div>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <label className="text-xs font-medium text-ink-secondary">
              Joint
              <select className="input mt-1 w-full" value={anatomy} onChange={(e) => setAnatomy(e.target.value as any)}>
                <option value="hip">Hip</option>
                <option value="knee">Knee</option>
                <option value="unknown">Not sure — the X-rays will tell</option>
              </select>
            </label>
            <label className="text-xs font-medium text-ink-secondary">
              Side
              <select className="input mt-1 w-full" value={side} onChange={(e) => setSide(e.target.value)}>
                <option value="left">Left</option>
                <option value="right">Right</option>
                <option value="bilateral">Both</option>
                <option value="not stated">Not stated</option>
              </select>
            </label>
            {anatomy !== a.anatomy && anatomy !== "unknown" && (
              <div className="flex items-end">
                <button className="btn btn-secondary btn-sm w-full" disabled={busy} onClick={() => reanalyse(anatomy)}>
                  Re-check as {anatomy}
                </button>
              </div>
            )}
          </div>
        </Panel>

        <Panel title="Implants this case needs" subtitle="Real Orthovasive families. Exact sizes come from the 3D plan.">
          {a.implants.length === 0 ? (
            <div className="text-sm text-ink-secondary">Not enough detail to list implants. Pick the joint above or add more history.</div>
          ) : (
            <div className="divide-y divide-line">
              {a.implants.map((im) => (
                <div key={im.component} className="grid grid-cols-[1fr_auto] gap-2 py-2.5">
                  <div>
                    <div className="text-sm font-medium text-ink">{im.component}</div>
                    <div className="text-[12.5px] text-ink-secondary">{im.family}</div>
                    <div className="text-[11.5px] text-ink-muted">Sized by {im.sized_by}</div>
                  </div>
                  <span className="self-start rounded-md bg-[#F1F4FA] px-2 py-0.5 font-mono text-[12px] text-ink">{im.sizes}</span>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel title="Before surgery" subtitle="Tick as you go. Saved with the case.">
          <div className="grid gap-1.5 sm:grid-cols-2">
            {a.checklist.map((item, i) => (
              <label key={i} className="flex cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 text-[13px] text-ink hover:bg-[#F7F9FC]">
                <input type="checkbox" className="mt-0.5 accent-[#1E40AF]" checked={!!checks[i]} onChange={(e) => setChecks({ ...checks, [i]: e.target.checked })} />
                {item}
              </label>
            ))}
          </div>
        </Panel>
        <div className="flex justify-between">
          <button className="btn btn-ghost btn-sm" onClick={onBack}>
            <ArrowLeft className="h-4 w-4" /> Edit history
          </button>
          <button className="btn btn-primary btn-sm" disabled={busy} onClick={confirm}>
            {anatomy === "unknown" ? "Add X-rays — they will show the joint" : "Confirm and add X-rays"} <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="space-y-4">
        <AssistantCard title={`Risk flags (${a.risk_flags.length})`}>
          {a.risk_flags.length === 0 ? (
            <p>No risks found in the text. That may mean they weren't written down.</p>
          ) : (
            <ul className="space-y-2.5">
              {a.risk_flags.map((f, i) => (
                <li key={i} className="rounded-lg border border-line bg-white p-2.5">
                  <div className="flex items-center gap-1.5 font-medium text-ink">
                    <AlertTriangle className={cx("h-3.5 w-3.5", f.level === "red" ? "text-danger" : "text-warning")} />
                    {f.text}
                    {f.source === "ai" && <span className="ml-auto text-[10px] font-normal text-ink-muted">AI</span>}
                  </div>
                  <div className="mt-0.5 text-[12.5px] text-ink-secondary">{f.action}</div>
                  {f.evidence && <div className="mt-1 text-[11px] italic text-ink-muted">“{f.evidence}”</div>}
                </li>
              ))}
            </ul>
          )}
        </AssistantCard>
        <AssistantCard title="X-rays needed">
          <ul className="list-disc space-y-1 pl-4">
            {a.imaging_needed.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </AssistantCard>
        {(a.missing_info.length > 0 || (a.surgeon_questions || []).length > 0) && (
          <AssistantCard title="Missing from the history">
            <ul className="list-disc space-y-1 pl-4">
              {a.missing_info.map((x) => (
                <li key={x}>{x}</li>
              ))}
              {(a.surgeon_questions || []).map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </AssistantCard>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- step 3: X-rays

export function XrayStep({ c, save, onCase, pending, onNext }: { c: PatientCase; save: (p: Partial<PatientCase>) => Promise<PatientCase>; onCase: (c: PatientCase) => void; pending: XrayImage[]; onNext: () => void }) {
  const pool = useMemo(() => {
    const all = [...(c.imaging.extra || []), ...pending];
    const seen = new Set<string>();
    return all.filter((i) => (seen.has(i.dataUrl.slice(-64)) ? false : (seen.add(i.dataUrl.slice(-64)), true)));
  }, [c.imaging.extra, pending]);
  const [ap, setAp] = useState<XrayImage | undefined>(c.imaging.ap || pool.find((i) => i.view === "ap"));
  const [lat, setLat] = useState<XrayImage | undefined>(c.imaging.lat || pool.find((i) => i.view === "lat"));
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [target, setTarget] = useState<"ap" | "lat">("ap");
  const [extra, setExtra] = useState<XrayImage[]>(pool);
  const { api } = useSession();
  // ---- what do the films show? (small classifier on the model service; a suggestion the surgeon confirms)
  type Det = { joint: "hip" | "knee"; view: "ap" | "lat"; p_joint: Record<string, number>; p_view: Record<string, number> };
  const [det, setDet] = useState<{ ap?: Det | "busy" | "off"; lat?: Det | "busy" | "off" }>({});
  const [autoSet, setAutoSet] = useState<string | null>(null);
  const detect = (k: "ap" | "lat", img?: XrayImage) => {
    if (!img?.dataUrl.startsWith("data:")) return setDet((d) => ({ ...d, [k]: undefined }));
    setDet((d) => ({ ...d, [k]: "busy" }));
    api<Det>("/xray/detect", { dataUrl: img.dataUrl })
      .then((r) => setDet((d) => ({ ...d, [k]: r })))
      .catch(() => setDet((d) => ({ ...d, [k]: "off" })));
  };
  useEffect(() => detect("ap", ap), [ap?.dataUrl]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => detect("lat", lat), [lat?.dataUrl]); // eslint-disable-line react-hooks/exhaustive-deps
  const done = [det.ap, det.lat].filter((x): x is Det => !!x && typeof x === "object");
  const waiting = det.ap === "busy" || det.lat === "busy";
  // judge only once every film that is there has been checked (one film alone can be misleading)
  const guess = done.length && !waiting
    ? (() => {
        const ph = done.reduce((a, d) => a + d.p_joint.hip, 0) / done.length;
        return ph >= 0.5 ? { joint: "hip" as const, p: ph } : { joint: "knee" as const, p: 1 - ph };
      })()
    : null;
  const sure = !!guess && guess.p >= 0.75;
  const apIsLat = typeof det.ap === "object" && det.ap.view === "lat" && det.ap.p_view.lat >= 0.75;
  const latIsAp = typeof det.lat === "object" && det.lat.view === "ap" && det.lat.p_view.ap >= 0.75;
  useEffect(() => {
    // no joint from the history yet: take it from the films
    if (c.anatomy === "unknown" && guess && sure) {
      setAutoSet(guess.joint);
      save({ anatomy: guess.joint } as any);
    }
  }, [guess?.joint, sure, c.anatomy]); // eslint-disable-line react-hooks/exhaustive-deps

  const upload = async (list: FileList | null) => {
    if (!list?.length) return;
    const r = await readHistoryFiles(Array.from(list));
    const imgs = r.images.map((i) => ({ ...i, view: i.view === "unknown" ? target : i.view }));
    setExtra((e) => [...e, ...imgs]);
    for (const i of imgs) (i.view === "lat" ? setLat : setAp)(i);
  };
  const joint = c.anatomy === "knee" ? "knee" : c.anatomy === "hip" ? "hip" : "X-ray";
  const filmsChanged = ap?.dataUrl !== c.imaging.ap?.dataUrl || lat?.dataUrl !== c.imaging.lat?.dataUrl;
  const keepStatus = (): PatientCase["status"] => (["intake", "analysed"].includes(c.status) ? "imaging" : c.status);
  // Save the chosen films; a 3D model made from other films no longer belongs to this case.
  const saveFilms = () => save({ imaging: { ap, lat, extra, ...(filmsChanged ? { recon: null } : {}) }, status: keepStatus() } as any);
  const next = async (useDemo = false, jointPick?: "hip" | "knee") => {
    setBusy(true);
    const jt = jointPick || c.anatomy;
    const recon = jt === "knee" ? DEMO_RECON.knee : DEMO_RECON.pelvis;
    const demo = (v: "ap" | "lat"): XrayImage => ({ name: `Demo ${v.toUpperCase()} (simulated test X-ray)`, dataUrl: demoUrl(`${recon}_${v}.png`), view: v, from: "demo test case" });
    if (useDemo) await save({ ...(jointPick ? { anatomy: jointPick } : {}), imaging: { ap: demo("ap"), lat: demo("lat"), extra, reconstruction: recon, recon: null }, status: keepStatus() } as any);
    else await saveFilms();
    setBusy(false);
    onNext();
  };
  const hasRecon = !!reconOf(c) && !filmsChanged;
  const realFilms = !!ap?.dataUrl.startsWith("data:") && !!lat?.dataUrl.startsWith("data:");
  const slot = (v: "ap" | "lat", img: XrayImage | undefined, set: (i?: XrayImage) => void) => (
    <div className="rounded-xl border border-line bg-white p-3">
      <div className="mb-2 flex items-center justify-between">
        <div className="text-sm font-semibold text-ink">{v === "ap" ? `AP (front) ${joint}` : `Lateral (side) ${joint}`}</div>
        {img && (
          <button className="text-ink-muted hover:text-danger" onClick={() => set(undefined)} title="Remove">
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>
      {img ? (
        <img src={img.dataUrl} alt={v} className="h-64 w-full rounded-lg bg-black object-contain" />
      ) : (
        <button
          onClick={() => {
            setTarget(v);
            input.current?.click();
          }}
          className="flex h-64 w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-line bg-[#F8FAFD] text-sm text-ink-secondary hover:border-[#1E40AF]"
        >
          <Upload className="h-5 w-5 text-[#1E40AF]" /> Add the {v === "ap" ? "front" : "side"} X-ray
        </button>
      )}
      {img && <div className="mt-1.5 truncate text-[11.5px] text-ink-muted">From: {img.from}</div>}
      {img && det[v] && (
        <div className="mt-1 flex items-center gap-1.5 text-[11.5px]">
          {det[v] === "busy" ? (
            <span className="flex items-center gap-1 text-ink-muted">
              <Loader2 className="h-3 w-3 animate-spin" /> Checking what this film shows…
            </span>
          ) : det[v] === "off" ? (
            <span className="text-ink-muted">Automatic film check not available right now. Check the films by eye.</span>
          ) : (
            (() => {
              const d = det[v] as Det;
              const ok = d.view === v;
              return (
                <span className={cx("rounded-full px-2 py-0.5 font-medium", ok ? "bg-[#F1F5FF] text-[#1E40AF]" : "bg-[#FFFAEE] text-[#92400E]")}>
                  Looks like: {d.joint === "hip" ? "hip / pelvis" : "knee"} · {d.view === "ap" ? "front (AP)" : "side (lateral)"} · {Math.round(d.p_joint[d.joint] * 100)}%
                </span>
              );
            })()
          )}
        </div>
      )}
    </div>
  );
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
      <div className="space-y-4">
        <div className="grid gap-4 md:grid-cols-2">
          {slot("ap", ap, setAp)}
          {slot("lat", lat, setLat)}
        </div>
        <input ref={input} type="file" hidden accept="image/*,.pdf" multiple onChange={(e) => upload(e.target.files)} />
        {extra.length > 0 && (
          <Panel title={c.kind === "study" ? "Uploaded images" : "Images found in the patient's files"} subtitle="Click AP or LAT to use one.">
            <div className="flex flex-wrap gap-3">
              {extra.map((i, k) => (
                <div key={k} className="w-36">
                  <img src={i.dataUrl} alt={i.name} className="h-28 w-36 rounded-lg bg-black object-contain" />
                  <div className="mt-1 truncate text-[11px] text-ink-muted">{i.name}</div>
                  <div className="mt-1 flex gap-1">
                    <button className={cx("btn btn-sm flex-1 px-1 py-0.5 text-[11px]", ap?.dataUrl === i.dataUrl ? "btn-primary" : "btn-secondary")} onClick={() => setAp({ ...i, view: "ap" })}>
                      AP
                    </button>
                    <button className={cx("btn btn-sm flex-1 px-1 py-0.5 text-[11px]", lat?.dataUrl === i.dataUrl ? "btn-primary" : "btn-secondary")} onClick={() => setLat({ ...i, view: "lat" })}>
                      LAT
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </Panel>
        )}
        {autoSet && c.anatomy === autoSet && (
          <div className="rounded-lg border border-[#CFEBDD] bg-[#F3FBF7] px-3 py-2 text-[12.5px] text-ink">
            <span>
              Joint set to <b>{autoSet === "hip" ? "hip" : "knee"}</b> from the X-rays ({Math.round((guess?.p || 0) * 100)}% sure). The 3D plan will use the {autoSet} planner.{" "}
            </span>
            <button className="font-medium text-[#1E40AF] hover:underline" onClick={() => (setAutoSet(null), save({ anatomy: autoSet === "hip" ? "knee" : "hip" } as any))}>
              Wrong? Use {autoSet === "hip" ? "knee" : "hip"} instead
            </button>
          </div>
        )}
        {guess && sure && c.anatomy !== "unknown" && c.anatomy !== guess.joint && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#F3E0B5] bg-[#FFFAEE] px-3 py-2 text-[12.5px] text-ink">
            <span className="flex-1">
              These films look like a <b>{guess.joint === "hip" ? "hip / pelvis" : "knee"}</b> ({Math.round(guess.p * 100)}% sure), but the case is set to <b>{c.anatomy}</b>.
              {c.plan?.hip || c.plan?.knee ? " Switching means planning again." : ""}
            </span>
            <button className="btn btn-secondary btn-sm" onClick={() => save({ anatomy: guess.joint } as any)}>
              Switch case to {guess.joint}
            </button>
          </div>
        )}
        {guess && !sure && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-[#F8FAFD] px-3 py-2 text-[12.5px] text-ink-secondary">
            <span className="flex-1">
              The automatic check is not sure which joint these films show ({Math.round(guess.p * 100)}% {guess.joint}). Please check them by eye{c.anatomy === "unknown" ? " and pick the joint" : ""}.
            </span>
            {c.anatomy === "unknown" && (
              <>
                <button className="btn btn-secondary btn-sm" onClick={() => save({ anatomy: "hip" } as any)}>
                  Hip
                </button>
                <button className="btn btn-secondary btn-sm" onClick={() => save({ anatomy: "knee" } as any)}>
                  Knee
                </button>
              </>
            )}
          </div>
        )}
        {(apIsLat || latIsAp) && ap && lat && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#F3E0B5] bg-[#FFFAEE] px-3 py-2 text-[12.5px] text-ink">
            <span className="flex-1">The front and side films may be swapped. Please check by eye.</span>
            <button className="btn btn-secondary btn-sm" onClick={() => (setAp({ ...lat, view: "ap" }), setLat({ ...ap, view: "lat" }))}>
              Swap front / side
            </button>
          </div>
        )}
        {c.anatomy === "unknown" && ap && lat && !guess && !waiting && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-white px-3 py-2 text-[12.5px] text-ink-secondary">
            <span className="flex-1">Which joint do these films show?</span>
            <button className="btn btn-secondary btn-sm" onClick={() => save({ anatomy: "hip" } as any)}>
              Hip
            </button>
            <button className="btn btn-secondary btn-sm" onClick={() => save({ anatomy: "knee" } as any)}>
              Knee
            </button>
          </div>
        )}
        {ap && lat && realFilms && c.anatomy !== "unknown" && <BuildFrom3D c={c} ap={ap} lat={lat} saveFilms={saveFilms} onCase={onCase} onDone={onNext} />}
        <div className="flex justify-end gap-2">
          {!(ap && lat) &&
            (c.anatomy === "unknown" ? (
              <>
                <button className="btn btn-ghost btn-sm" onClick={() => next(true, "hip")}>
                  Try with demo hip X-rays
                </button>
                <button className="btn btn-ghost btn-sm" onClick={() => next(true, "knee")}>
                  Try with demo knee X-rays
                </button>
              </>
            ) : (
              <button className="btn btn-ghost btn-sm" onClick={() => next(true)}>
                Skip — use the demo X-rays
              </button>
            ))}
          <button className="btn btn-primary btn-sm" disabled={busy || !(ap && lat) || c.anatomy === "unknown"} onClick={() => next()}>
            {hasRecon ? "Continue with this patient's 3D" : "Continue to 3D plan"} <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>
      <AssistantCard title="X-ray check">
        <ul className="space-y-1.5">
          <li className="flex gap-2">{ap ? <CheckCircle2 className="h-4 w-4 text-success" /> : <X className="h-4 w-4 text-danger" />} Front (AP) view</li>
          <li className="flex gap-2">{lat ? <CheckCircle2 className="h-4 w-4 text-success" /> : <X className="h-4 w-4 text-danger" />} Side (lateral) view</li>
        </ul>
        <p className="mt-3">Both views are required: 3D cannot be built from one X-ray.</p>
        <p className="mt-2 text-[11.5px] text-ink-muted">
          {hasRecon
            ? "3D built from these films. The planner will use it."
            : "Mark a few points on the films and press Build 3D to make this patient's 3D model. Without it, the planner shows a demo reconstruction made from test X-rays."}
        </p>
      </AssistantCard>
    </div>
  );
}

// ---------------------------------------------------------------- shared

export function AssistantCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-[12px] border border-[#D9E3F7] bg-gradient-to-b from-[#F5F8FF] to-white p-4">
      <div className="mb-2 flex items-center gap-2 text-[12.5px] font-semibold text-[#1E40AF]">
        <Sparkles className="h-4 w-4" /> {title}
      </div>
      <div className="text-[13px] leading-relaxed text-ink-secondary">{children}</div>
    </div>
  );
}
