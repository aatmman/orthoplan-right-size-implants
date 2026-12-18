import React from "react";
import { AlertTriangle, ArrowRight, Boxes, CalendarClock, ClipboardCheck, Clock, Gauge, Leaf, Map as MapIcon, PackageCheck, Plus, RefreshCcw, Target, Truck } from "lucide-react";
import { useApi, useSession } from "../session";
import { navigate } from "../router";
import { DemoNote, fmtPct, Loading, PageHeader, Panel, Pill, Stat, StatusBadge, Table, Td } from "../ui";
import { needsAction, SurgeryCell, type Kit } from "./Kits";
import type { PatientCase } from "../patients/data";
import { STATUS_LABEL } from "../patients/data";
import { sizeNo } from "../../utils/sizes";

export interface Analytics {
  kits_total: number;
  kits_completed: number;
  kits_active: number;
  units_shipped: number;
  units_used: number;
  full_tray_equivalent: number;
  units_avoided: number;
  resterilisations_avoided: number;
  utilisation_pct: number | null;
  kit_hit_rate_pct: number | null;
  prediction_exact_pct: number | null;
  prediction_within1_pct: number | null;
  on_time_pct: number | null;
  late_kits: number;
  kits_received: number;
  missing_units: number;
  demand_by_size: { size: number; used: number }[];
  monthly: { month: string; kits: number; units_shipped: number; full_tray_units: number }[];
  inventory_units: number;
  inventory_in_stock: number;
  inventory_at_reprocess_limit: number;
  inventory_expiring_90d: number;
  reprocess_limit: number;
  late_threshold_hours: number;
  full_tray_units: number;
}

const GREETING: Record<string, string> = {
  surgeon: "Your upcoming cases and the kits planned for them.",
  hospital_ops: "Kits arriving, cases today, and returns and invoices waiting on you.",
  distributor_ops: "Requests to fulfil, kits in the field, and stock that needs attention.",
  manufacturer_ops: "Demand, utilisation and field stock across your distribution network.",
};

export function DashboardPage() {
  const { user } = useSession();
  const { data: a } = useApi<Analytics>("/analytics");
  const { data: k } = useApi<{ kits: Kit[] }>("/kits?status=requested,accepted,packed,dispatched,received,used,returned");
  const hospital = user!.role === "surgeon" || user!.role === "hospital_ops";
  const { data: pc } = useApi<{ cases: PatientCase[] }>(hospital ? "/patients" : null);
  if (!a || !k) return <Loading />;
  const role = user!.role;
  const open = [...k.kits].sort((x, y) => x.surgery_at.localeCompare(y.surgery_at));
  const mine = open.filter((x) => needsAction(role, x.status));
  const atRisk = open.filter((x) => {
    const h = (Date.parse(x.surgery_at) - Date.now()) / 3600000;
    return h > 0 && h < 48 && ["requested", "accepted", "packed", "dispatched"].includes(x.status);
  });
  const first = user!.name.replace(/^Dr\.\s*/, "Dr. ").split(" ").slice(0, 2).join(" ");

  return (
    <>
      <PageHeader
        title={`Good ${new Date().getHours() < 12 ? "morning" : new Date().getHours() < 17 ? "afternoon" : "evening"}, ${first}`}
        subtitle={GREETING[role]}
        actions={
          role === "surgeon" ? (
            <button className="btn btn-primary btn-sm" onClick={() => navigate("/app/patients", { new: "1" })}>
              <Plus className="h-4 w-4" /> New patient case
            </button>
          ) : null
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {role === "distributor_ops" ? (
          <>
            <Stat icon={ClipboardCheck} label="Waiting on you" value={mine.length} hint="accept, pack, dispatch or reconcile" tone={mine.length ? "warn" : "default"} onClick={() => navigate("/app/kits")} />
            <Stat icon={Truck} label="Kits in the field" value={open.filter((x) => ["dispatched", "received", "used"].includes(x.status)).length} />
            <Stat icon={RefreshCcw} label="Units at reprocess limit" value={a.inventory_at_reprocess_limit} hint={`≥ ${a.reprocess_limit} cycles — retire or inspect`} tone={a.inventory_at_reprocess_limit ? "bad" : "default"} onClick={() => navigate("/app/inventory")} />
            <Stat icon={CalendarClock} label="Expiring in 90 days" value={a.inventory_expiring_90d} hint="ship these first" tone={a.inventory_expiring_90d ? "warn" : "default"} />
          </>
        ) : role === "manufacturer_ops" ? (
          <>
            <Stat icon={Gauge} label="Kit utilisation" value={fmtPct(a.utilisation_pct)} hint={`${a.units_used} of ${a.units_shipped} units shipped were implanted`} />
            <Stat icon={Leaf} label="Units not shipped vs full trays" value={a.units_avoided.toLocaleString("en-IN")} hint={`${a.kits_completed} completed cases`} tone="good" />
            <Stat icon={Boxes} label="Field stock" value={Math.max(0, a.inventory_units - a.units_used - a.missing_units)} hint={`${a.inventory_in_stock} on distributor shelves, the rest in kits or on hold`} />
            <Stat icon={Target} label="Size prediction within ±1" value={fmtPct(a.prediction_within1_pct)} hint={`exact: ${fmtPct(a.prediction_exact_pct)}`} />
          </>
        ) : (
          <>
            <Stat icon={ClipboardCheck} label={role === "surgeon" ? "Kits needing your input" : "Waiting on you"} value={mine.length} tone={mine.length ? "warn" : "default"} onClick={() => navigate("/app/kits")} />
            <Stat icon={AlertTriangle} label="Surgeries in 48 h, kit not on site" value={atRisk.length} tone={atRisk.length ? "bad" : "good"} />
            <Stat icon={Clock} label="On-time arrivals" value={fmtPct(a.on_time_pct)} hint={`${a.late_kits} of ${a.kits_received} kits were late (arrived < ${a.late_threshold_hours} h before surgery)`} />
            <Stat icon={PackageCheck} label="Re-sterilisations avoided" value={a.resterilisations_avoided.toLocaleString("en-IN")} hint="vs shipping full 9-size SIGNATURE trays" tone="good" />
          </>
        )}
      </div>

      {hospital && pc && (
        <Panel
          className="mt-6"
          title="Patient cases"
          pad={false}
          actions={
            <a href="#/app/patients" className="flex items-center gap-1 text-sm font-medium text-primary hover:underline">
              All cases <ArrowRight className="h-3.5 w-3.5" />
            </a>
          }
        >
          {pc.cases.length === 0 ? (
            <div className="px-5 py-6 text-sm text-ink-secondary">No patient cases yet. {role === "surgeon" && <a className="font-medium text-primary hover:underline" href="#/app/patients?new=1">Start one</a>}</div>
          ) : (
            <Table head={["Case", "Patient", "Joint", "Procedure", "Stage", "Next step"]}>
              {pc.cases.slice(0, 5).map((c) => {
                const next = { intake: "Add history and run AI review", analysed: "Check the AI review, add X-rays", imaging: "Plan in 3D", planned: "Request the kit", kit_requested: "Wait for the kit" }[c.status];
                return (
                  <tr key={c.id} className="cursor-pointer hover:bg-subtle/60" onClick={() => navigate("/app/patients", { id: c.id })}>
                    <Td mono>{c.id}</Td>
                    <Td>{c.patient_ref}</Td>
                    <Td>{c.anatomy === "unknown" ? "—" : c.anatomy}</Td>
                    <Td className="max-w-[260px] truncate">{c.procedure || "—"}</Td>
                    <Td>
                      <Pill tone={c.status === "planned" || c.status === "kit_requested" ? "good" : c.status === "intake" ? "neutral" : "info"}>{STATUS_LABEL[c.status]}</Pill>
                    </Td>
                    <Td className="text-ink-secondary">{next}</Td>
                  </tr>
                );
              })}
            </Table>
          )}
        </Panel>
      )}

      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[1fr_340px]">
        <Panel
          title={mine.length ? "Needs your action" : "Open kits"}
          pad={false}
          actions={
            <a href="#/app/kits" className="flex items-center gap-1 text-sm font-medium text-primary hover:underline">
              All kits <ArrowRight className="h-3.5 w-3.5" />
            </a>
          }
        >
          <Table head={["Kit", "Surgery", role === "distributor_ops" || role === "manufacturer_ops" ? "Hospital" : "Patient", "Sizes", "Status"]} empty="Nothing open right now.">
            {(mine.length ? mine : open).slice(0, 8).map((x) => (
              <tr key={x.id} className="cursor-pointer hover:bg-subtle/60" onClick={() => navigate("/app/kits", { id: x.id })}>
                <Td mono>{x.id}</Td>
                <Td>
                  <SurgeryCell kit={x} />
                </Td>
                <Td>{role === "distributor_ops" || role === "manufacturer_ops" ? x.hospital_name : x.patient_ref}</Td>
                <Td mono>{x.sizes.map(sizeNo).join(" · ")}</Td>
                <Td>
                  <div className="flex gap-1.5">
                    <StatusBadge status={x.status} />
                    {x.late && <Pill tone="bad">Late</Pill>}
                  </div>
                </Td>
              </tr>
            ))}
          </Table>
        </Panel>

        <Panel title="Right-size impact">
          <dl className="space-y-4 text-sm">
            <Row label="Completed cases" value={a.kits_completed} />
            <Row label="Units shipped" value={`${a.units_shipped} (vs ${a.full_tray_equivalent.toLocaleString("en-IN")} with full trays)`} />
            <Row label="Units implanted" value={a.units_used} />
            <Row label="Kit contained the size used" value={fmtPct(a.kit_hit_rate_pct)} />
            <Row label="Units missing / unreturned" value={a.missing_units} />
          </dl>
          <a href="#/app/analytics" className="mt-5 flex items-center gap-1 text-sm font-medium text-primary hover:underline">
            Open analytics <ArrowRight className="h-3.5 w-3.5" />
          </a>
          {(role === "distributor_ops" || role === "manufacturer_ops") && (
            <a href="#/app/demand" className="mt-5 flex items-center gap-3 rounded-xl border border-[#DCE3FF] bg-[#EFF3FA] px-4 py-3.5 text-ink transition hover:-translate-y-px hover:shadow-[0_12px_28px_-12px_rgba(30,64,175,0.3)]">
              <MapIcon className="h-5 w-5 text-[#1E40AF]" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">{role === "manufacturer_ops" ? "Demand & build plan" : "Demand & reorder plan"}</span>
                <span className="block text-xs text-ink-secondary">Size heat map by region and hospital, 3-month forecast</span>
              </span>
              <ArrowRight className="h-4 w-4" />
            </a>
          )}
        </Panel>
      </div>
      <DemoNote />
    </>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line pb-3 last:border-0 last:pb-0">
      <dt className="text-ink-secondary">{label}</dt>
      <dd className="text-right font-medium tabular-nums text-ink">{value}</dd>
    </div>
  );
}
