import React, { useState } from "react";
import { Clock, Gauge, Leaf, Target } from "lucide-react";
import { useApi, useSession } from "../session";
import { Bars, DemoNote, ErrorNote, Field, fmtPct, Loading, PageHeader, Panel, Stat } from "../ui";
import type { Analytics } from "./Dashboard";
import { SIZE_IDS, sizeNo } from "../../utils/sizes";

export function AnalyticsPage() {
  const { user } = useSession();
  const { data: a } = useApi<Analytics>("/analytics");
  if (!a) return <Loading />;
  const scope = user!.role === "manufacturer_ops" ? "all hospitals and distributors" : user!.role === "distributor_ops" ? "hospitals you supply" : user!.org_name;
  const months = a.monthly.map((m) => ({ label: new Date(`${m.month}-01`).toLocaleDateString("en-IN", { month: "short" }), value: m.units_shipped }));

  return (
    <>
      <PageHeader title="Analytics" subtitle={`Completed cases for ${scope}. Every number is computed from the recorded kit lifecycle, not entered by hand.`} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat icon={Gauge} label="Kit utilisation" value={fmtPct(a.utilisation_pct)} hint={`${a.units_used} implanted / ${a.units_shipped} shipped (full ${a.full_tray_units}-size tray ≈ ${a.full_tray_equivalent ? Math.round((a.units_used / a.full_tray_equivalent) * 100) : Math.round(100 / (a.full_tray_units || 9))}%)`} />
        <Stat icon={Leaf} label="Units not shipped" value={a.units_avoided.toLocaleString("en-IN")} hint={`vs ${a.full_tray_equivalent.toLocaleString("en-IN")} with ${a.full_tray_units}-size trays`} tone="good" />
        <Stat icon={Target} label="Kit contained the size used" value={fmtPct(a.kit_hit_rate_pct)} hint="otherwise an emergency supply was needed" />
        <Stat icon={Clock} label="On-time arrivals" value={fmtPct(a.on_time_pct)} hint={`≥ ${a.late_threshold_hours} h before surgery`} />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Panel title="Units shipped per month">
          <Bars data={months} compare={a.monthly.map((m) => m.full_tray_units)} />
          <div className="mt-3 flex gap-5 text-xs text-ink-secondary">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-primary" /> Right-size kits
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#E4E7EC]" /> Same cases with full trays
            </span>
          </div>
        </Panel>
        <Panel title="Sizes implanted">
          <Bars data={SIZE_IDS.map((id) => ({ label: sizeNo(id), value: a.demand_by_size.find((d) => d.size === id)?.used || 0 }))} />
          <p className="mt-3 text-xs text-ink-secondary">Demand is concentrated in a few mid sizes — the basis for stocking each hospital's kits and the distributor's buffer.</p>
        </Panel>
      </div>

      <Panel title="Size prediction feedback" className="mt-6">
        <div className="grid gap-6 md:grid-cols-[1fr_1.4fr]">
          <div className="grid grid-cols-2 gap-4">
            <Stat label="Predicted exactly" value={fmtPct(a.prediction_exact_pct)} />
            <Stat label="Within ±1 size" value={fmtPct(a.prediction_within1_pct)} />
          </div>
          <p className="text-sm leading-relaxed text-ink-secondary">
            Each recorded implantation is compared with the size predicted at planning time. This closed loop is what lets the kit margin be tuned:
            where ±1 covers nearly every case the kit stays at three sizes, and low-confidence cases are widened to ±2 automatically. Usage history
            here is synthetic, so these rates describe the demo data, not the reconstruction model's real accuracy.
          </p>
        </div>
      </Panel>
      <DemoNote />
    </>
  );
}

export function SettingsPage() {
  const { user, api } = useSession();
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    try {
      await api("/auth/change-password", { current_password: cur, new_password: next });
      setMsg("Password changed.");
      setCur("");
      setNext("");
    } catch (e2) {
      setErr((e2 as Error).message);
    }
  };
  return (
    <>
      <PageHeader title="Account settings" />
      <div className="grid max-w-3xl gap-6">
        <ProfilePanel />
        <Panel title="Change password">
          <form onSubmit={save} className="grid max-w-sm gap-4">
            <Field label="Current password">
              <input className="input" type="password" value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" required />
            </Field>
            <Field label="New password" hint="At least 8 characters.">
              <input className="input" type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" required />
            </Field>
            <ErrorNote>{err}</ErrorNote>
            {msg && <div className="text-sm text-success">{msg}</div>}
            <div>
              <button className="btn btn-primary btn-sm" type="submit">
                Update password
              </button>
            </div>
          </form>
        </Panel>
      </div>
    </>
  );
}

function ProfilePanel() {
  const { user, api, setUser } = useSession();
  const [name, setName] = useState(user!.name);
  const [title, setTitle] = useState(user!.title || "");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const dirty = name !== user!.name || title !== (user!.title || "");
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      const r = await api<{ user: any }>("/auth/me", { name, title }, "PATCH");
      setUser(r.user);
      setMsg("Profile saved.");
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel title="Profile">
      <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
        <Field label="Name">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} required />
        </Field>
        <Field label="Job title">
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Consultant Orthopaedic Surgeon" />
        </Field>
        <Field label="Email" hint="Ask your admin to change the sign-in email.">
          <input className="input bg-subtle" value={user!.email} disabled />
        </Field>
        <Field label="Organisation">
          <input className="input bg-subtle" value={user!.org_name} disabled />
        </Field>
        <div className="flex items-center gap-3 sm:col-span-2">
          <button className="btn btn-primary btn-sm" type="submit" disabled={!dirty || busy}>
            Save profile
          </button>
          {msg && <span className="text-sm text-success">{msg}</span>}
          {err && <span className="text-sm text-danger">{err}</span>}
        </div>
      </form>
    </Panel>
  );
}
