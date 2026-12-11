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
        <Stat icon={Gauge} label="Kit utilisation" value={fmtPct(a.utilisation_pct)} hint={`${a.units_used} implanted / ${a.units_shipped} shipped (full tray ≈ 3%)`} />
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
        <Panel title="Profile">
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            {[
              ["Name", user!.name],
              ["Email", user!.email],
              ["Organisation", user!.org_name],
              ["Role", user!.title || user!.role],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs text-ink-secondary">{k}</dt>
                <dd className="mt-0.5 text-ink">{v}</dd>
              </div>
            ))}
          </dl>
        </Panel>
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
