import React, { useEffect, useState } from "react";
import { AlertTriangle, ArrowLeft, Bot, CheckCircle2, ClipboardList, Loader2, Printer, ShieldCheck, Sparkles, Truck } from "lucide-react";
import { useApi, useSession } from "../session";
import { navigate } from "../router";
import { cx, ErrorNote, fmtDateTime, Loading } from "../ui";
import { AskAssistant } from "./AskAssistant";
import type { PatientCase } from "./data";

interface Step { id: string; title: string; numbers?: string[]; do: string[] }
interface SurgicalPlan {
  kind: "tka" | "tha";
  title: string;
  implants: { part: string; value: string; detail: string }[];
  steps: Step[];
  risks: { risk: string; why: string; avoid: string; fix: string }[];
  have_ready: string[];
  alerts: { level: string; text: string; action: string }[];
  source_note: string;
  labels: string[];
}
interface Brief { text: string; engine: string; model: string | null; flagged: string[]; at?: string }

/** Very small markdown: **bold** headings and "- " bullets. */
function Md({ text }: { text: string }) {
  return (
    <div className="space-y-1.5 text-[13px] leading-relaxed text-ink">
      {text.split(/\n/).map((line, i) => {
        const t = line.trim();
        if (!t) return null;
        const bold = (s: string) => s.split(/\*\*(.+?)\*\*/g).map((p, j) => (j % 2 ? <strong key={j}>{p}</strong> : <React.Fragment key={j}>{p}</React.Fragment>));
        if (/^[-*•]\s/.test(t)) return <div key={i} className="flex gap-2 pl-1"><span className="text-[#1E40AF]">•</span><span>{bold(t.replace(/^[-*•]\s/, ""))}</span></div>;
        if (/^#+\s/.test(t)) return <div key={i} className="pt-1 font-semibold">{bold(t.replace(/^#+\s/, ""))}</div>;
        return <div key={i}>{bold(t)}</div>;
      })}
    </div>
  );
}

export function SurgeryPlan({ c, onCase, onBack }: { c: PatientCase; onCase: (c: PatientCase) => void; onBack: () => void }) {
  const { api, user } = useSession();
  const [sp, setSp] = useState<SurgicalPlan | null>(null);
  const [err, setErr] = useState("");
  const [brief, setBrief] = useState<Brief | null>(c.plan?.brief || null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  useEffect(() => {
    api<{ surgical_plan: SurgicalPlan | null }>(`/patients/${c.id}/surgical-plan`)
      .then((r) => (r.surgical_plan ? setSp(r.surgical_plan) : setErr("Save a 3D plan first.")))
      .catch((e) => setErr(e.message));
  }, [api, c.id, c.updated_at]);
  const makeBrief = async () => {
    setBusy(true);
    try {
      const r = await api<{ brief: Brief }>(`/patients/${c.id}/surgical-brief`, {});
      setBrief(r.brief);
    } catch (e: any) {
      setBrief({ text: `Could not make the briefing: ${e.message}`, engine: "error", model: null, flagged: [] });
    } finally {
      setBusy(false);
    }
  };
  if (err) return <ErrorNote>{err}</ErrorNote>;
  if (!sp) return <Loading label="Building the surgery plan…" />;
  const stepsOpen = (id: string) => open[id] ?? true;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-4">
        <div className="rounded-[12px] border border-line bg-white p-4">
          <div className="flex flex-wrap items-start gap-3">
            <div className="flex-1">
              <div className="text-[11.5px] font-medium uppercase tracking-wide text-ink-muted">Surgery plan</div>
              <div className="font-display text-lg font-semibold text-ink">{sp.title}</div>
            </div>
            <button className="btn btn-ghost btn-sm" onClick={onBack}>
              <ArrowLeft className="h-4 w-4" /> Edit 3D plan
            </button>
            <button className="btn btn-secondary btn-sm" onClick={() => window.print()}>
              <Printer className="h-4 w-4" /> Print
            </button>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {sp.implants.map((i) => (
              <div key={i.part} className="rounded-lg border border-line bg-[#FAFBFD] px-3 py-2">
                <div className="text-[11px] text-ink-muted">{i.part}</div>
                <div className="text-[13.5px] font-semibold text-ink">{i.value}</div>
                <div className="text-[11px] text-ink-secondary">{i.detail}</div>
              </div>
            ))}
          </div>
        </div>

        {!!sp.alerts.length && (
          <div className="rounded-[12px] border border-[#F3E0B5] bg-[#FFFBF2] p-4">
            <div className="mb-2 flex items-center gap-2 text-[13px] font-semibold text-[#92400E]">
              <AlertTriangle className="h-4 w-4" /> This patient's risks (from the history)
            </div>
            <div className="space-y-1.5">
              {sp.alerts.map((a, i) => (
                <div key={i} className="text-[12.5px] text-ink">
                  <span className={cx("mr-1.5 rounded px-1.5 py-0.5 text-[10.5px] font-semibold uppercase", a.level === "red" ? "bg-[#FEE2E2] text-[#B91C1C]" : "bg-[#FEF3C7] text-[#92400E]")}>{a.level}</span>
                  {a.text} — <span className="text-ink-secondary">{a.action}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="rounded-[12px] border border-line bg-white">
          <div className="flex items-center gap-2 border-b border-line px-4 py-2.5 text-[13px] font-semibold text-ink">
            <ClipboardList className="h-4 w-4 text-[#1E40AF]" /> Step by step, with this patient's numbers
          </div>
          <ol className="divide-y divide-line">
            {sp.steps.map((s, i) => (
              <li key={s.id} className="px-4 py-3">
                <button className="flex w-full items-center gap-3 text-left" onClick={() => setOpen((o) => ({ ...o, [s.id]: !stepsOpen(s.id) }))}>
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#1E40AF] font-mono text-[11px] font-semibold text-white">{i + 1}</span>
                  <span className="text-[13.5px] font-semibold text-ink">{s.title}</span>
                </button>
                {stepsOpen(s.id) && (
                  <div className="ml-9 mt-2 space-y-2">
                    {!!s.numbers?.length && (
                      <div className="flex flex-wrap gap-1.5">
                        {s.numbers.map((n) => (
                          <span key={n} className="rounded-md border border-[#BFD0F5] bg-[#F1F5FF] px-2 py-0.5 font-mono text-[12px] text-[#1E3A8A]">
                            {n}
                          </span>
                        ))}
                      </div>
                    )}
                    <ul className="space-y-1 text-[12.5px] text-ink-secondary">
                      {s.do.map((d) => (
                        <li key={d} className="flex gap-2">
                          <span className="text-ink-muted">–</span>
                          {d}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </li>
            ))}
          </ol>
          <div className="border-t border-line px-4 py-2 text-[11px] text-ink-muted">{sp.source_note}</div>
        </div>

        <div className="rounded-[12px] border border-line bg-white">
          <div className="flex items-center gap-2 border-b border-line px-4 py-2.5 text-[13px] font-semibold text-ink">
            <ShieldCheck className="h-4 w-4 text-[#1E40AF]" /> What can go wrong — and what to do
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[12.5px]">
              <thead className="bg-[#FAFBFD] text-left text-[11px] uppercase tracking-wide text-ink-muted">
                <tr>
                  <th className="px-4 py-2">Problem</th>
                  <th className="px-2 py-2">Why it happens</th>
                  <th className="px-2 py-2">Avoid it</th>
                  <th className="px-4 py-2">If it happens</th>
                </tr>
              </thead>
              <tbody>
                {sp.risks.map((r) => (
                  <tr key={r.risk} className="border-t border-line/70 align-top">
                    <td className="px-4 py-2 font-medium text-ink">{r.risk}</td>
                    <td className="px-2 py-2 text-ink-secondary">{r.why}</td>
                    <td className="px-2 py-2 text-ink-secondary">{r.avoid}</td>
                    <td className="px-4 py-2 text-ink-secondary">{r.fix}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="border-t border-line px-4 py-2.5 text-[12.5px] text-ink">
            <span className="font-semibold">Have ready in theatre:</span> {sp.have_ready.join(" · ")}
          </div>
        </div>
      </div>

      <aside className="space-y-4">
        <div className="rounded-[12px] border border-[#D9E3F7] bg-white">
          <div className="flex items-center justify-between border-b border-[#E8EEF8] px-3 py-2 text-[12.5px] font-semibold text-[#1E40AF]">
            <span className="flex items-center gap-2">
              <Bot className="h-4 w-4" /> AI briefing (assistant surgeon)
            </span>
            {user?.role === "surgeon" && <button className="btn btn-primary btn-sm" onClick={makeBrief} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} {brief ? "Redo" : "Make briefing"}
            </button>}
          </div>
          <div className="px-3 py-3">
            {brief ? (
              <>
                <Md text={brief.text} />
                <div className="mt-3 space-y-1 border-t border-line pt-2 text-[10.5px] text-ink-muted">
                  <div>
                    {brief.engine === "ai" ? `Written by ${brief.model}` : "Written by the rule engine (no AI key set)"}
                    {brief.at ? ` · ${fmtDateTime(brief.at)}` : ""}
                  </div>
                  <div>Guardrails: uses only this plan's facts; names removed before sending; any number not in the plan is removed{brief.flagged?.length ? ` (${brief.flagged.length} removed: ${brief.flagged.join(", ")})` : " (none needed)"}.</div>
                </div>
              </>
            ) : (
              <div className="text-[12.5px] text-ink-secondary">A short briefing: what to watch for in this patient, what to have ready, and what to check before surgery — written from the saved plan only.</div>
            )}
          </div>
        </div>
        <KitRequest c={c} onCase={onCase} />
        <AskAssistant
          context={{ activeView: "surgery_plan", rules: "Answer only from this plan and its steps/risks. Say 'not in the plan' when unsure. Decision support only.", case: { procedure: c.procedure, side: c.side, age: c.age }, surgical_plan: sp, plan: c.plan?.knee || c.plan?.hip }}
          suggestions={sp.kind === "tha" ? ["What should I watch for most?", "Which screw length and where?", "What if the hip feels unstable at trial?"] : ["What should I watch for most?", "What if the knee is tight when straight?", "How thick should the kneecap stay?"]}
        />
        <p className="text-[10.5px] leading-snug text-ink-muted">{sp.labels.join(" · ")}. 3D from two X-rays (front + side).</p>
      </aside>
    </div>
  );
}

function KitRequest({ c, onCase }: { c: PatientCase; onCase: (c: PatientCase) => void }) {
  const { api, user } = useSession();
  const { data: orgs } = useApi<{ organizations: { id: string; name: string; city: string }[] }>("/organizations?type=distributor");
  const pad = (n: number) => String(n).padStart(2, "0");
  const d0 = new Date(Date.now() + 4 * 86400000);
  d0.setHours(9, 0, 0, 0);
  const [when, setWhen] = useState(`${d0.getFullYear()}-${pad(d0.getMonth() + 1)}-${pad(d0.getDate())}T09:00`);
  const [dist, setDist] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (!dist && orgs?.organizations.length) setDist(orgs.organizations[0].id);
  }, [orgs, dist]);
  const k = c.plan?.knee;
  const h = c.plan?.hip;
  const items: string[] = k
    ? [`Femoral ${k.family_name} sizes ${(k.kit_femur || []).join(", ")}`, `Tibial trays ${(k.kit_tray || []).join(", ")}`, `Inserts ${(k.kit_inserts || []).join(", ")} mm`, ...(k.patella ? [`Patella button ${k.patella_mm} mm`] : []), k.fixation === "uncemented" ? "No cement" : "Bone cement ×2"]
    : h
      ? [`${h.stem_family_name} stems ${(h.kit_stems || []).join(", ")}`, `${h.cup_family_name} ${(h.kit_cups || []).join(", ")} mm + liners`, `${h.head_family_name} ${h.head_mm} mm (neck −4/0/+4)`, ...((h.numbers?.screws || []).length ? [`Screws 6.5 mm: ${h.numbers.screws.map((s: any) => s.length_mm).join(", ")} mm + spares`] : []), ...(h.stem_fixation === "cemented" ? ["Bone cement ×2, restrictor, centraliser"] : [])]
      : [];
  const req = c.plan?.kit_request;
  const send = async () => {
    setBusy(true);
    setErr("");
    try {
      const r = await api<{ case: PatientCase }>(`/patients/${c.id}/kit-request`, { distributor_id: dist, surgery_at: new Date(when).toISOString(), items, notes });
      onCase(r.case);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  const cancel = async () => {
    if (!window.confirm("Cancel this kit request? If the kit has not been sent yet, its implants go back to stock.")) return;
    setBusy(true);
    setErr("");
    try {
      const r = await api<{ case: PatientCase }>(`/patients/${c.id}/kit-request/cancel`, {});
      onCase(r.case);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rounded-[12px] border border-line bg-white">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2 text-[12.5px] font-semibold text-ink">
        <Truck className="h-4 w-4 text-[#1E40AF]" /> Right-size kit request
      </div>
      <div className="space-y-2.5 px-3 py-3 text-[12.5px]">
        <ul className="space-y-1">
          {items.map((i) => (
            <li key={i} className="flex gap-2 text-ink">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" /> {i}
            </li>
          ))}
        </ul>
        {req ? (
          <div className="rounded-lg border border-[#CFEBDD] bg-[#F3FBF7] px-3 py-2">
            <div className="font-semibold text-ink">Kit requested for {fmtDateTime(req.surgery_at)}</div>
            {(k || h)?.saved_at && req.at && (k || h).saved_at > req.at && <div className="mt-1 rounded bg-[#FFFAEE] px-2 py-1 text-[11.5px] text-[#92400E]">The 3D plan changed after this request. Cancel and send a new request so the kit matches.</div>}
            <div className="text-[11.5px] text-ink-secondary">{req.tracked ? `Tracked kit ${req.kit_id}: stock, QR scans and returns are followed in Kits.` : "Knee parts / this stem family are not in the stock system yet: the list is saved on the case for the distributor."}</div>
            <div className="mt-2 flex flex-wrap gap-2">
              {req.kit_id && (
                <button className="btn btn-secondary btn-sm" onClick={() => navigate("/app/kits", { id: req.kit_id })}>
                  Open kit {req.kit_id}
                </button>
              )}
              {user?.role === "surgeon" && (
                <button className="btn btn-ghost btn-sm text-red-600 hover:bg-red-50" disabled={busy} onClick={cancel}>
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Cancel request
                </button>
              )}
            </div>
            {err && <div className="mt-2 text-[12px] text-danger">{err}</div>}
          </div>
        ) : user?.role !== "surgeon" ? (
          <div className="text-ink-muted">Only the surgeon can request the kit.</div>
        ) : (
          <>
            <label className="block">
              <span className="text-[11.5px] font-medium text-ink-secondary">Surgery date & time</span>
              <input type="datetime-local" className="input mt-1 h-9 w-full" value={when} onChange={(e) => setWhen(e.target.value)} />
            </label>
            <label className="block">
              <span className="text-[11.5px] font-medium text-ink-secondary">Distributor</span>
              <select className="input mt-1 h-9 w-full" value={dist} onChange={(e) => setDist(e.target.value)}>
                {orgs?.organizations.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name} — {o.city}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[11.5px] font-medium text-ink-secondary">Note for the distributor (optional)</span>
              <input className="input mt-1 h-9 w-full" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. need by 7 am" />
            </label>
            {err && <div className="text-[12px] text-danger">{err}</div>}
            <button className="btn btn-primary w-full" onClick={send} disabled={busy || !dist}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Truck className="h-4 w-4" />} Send kit request
            </button>
          </>
        )}
      </div>
    </div>
  );
}
